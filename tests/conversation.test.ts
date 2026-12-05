import test from "node:test";
import assert from "node:assert/strict";
import { arrivedWhileOnline, ingest, latestId, reconcileInbox } from "../src/core/conversation.ts";
import { emptyState, type InboxScan, type Message } from "../src/core/types.ts";

const scan = (threads: Partial<InboxScan["threads"][number]>[]): InboxScan => ({
  scannedAt: 1,
  coverage: "visible",
  revision: 1,
  threads: threads.map((t, i) => ({ platformId: String(i), name: `N${i}`, url: `https://www.facebook.com/messages/t/${i}/`, unread: false, signature: "s", ...t })),
});
const state = () => {
  const s = emptyState();
  s.accounts.push({ id: "fb", name: "x", platform: "messenger-personal", username: "x", password: "", cookies: [] });
  return s;
};
const msg = (id: string, direction: Message["direction"] = "incoming", timestamp: number | null = null) => ({ id, text: id, direction, timestamp, observedAt: 0 });

test("inbox tạo hội thoại mới, chỉ báo thay đổi khi chữ hiển thị đổi, giữ thứ tự inbox", () => {
  const s = state();
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a" }, { platformId: "b" }])).changed, []);
  assert.equal(s.conversations.length, 2);
  const { changed } = reconcileInbox(s, "fb", scan([{ platformId: "b", signature: "new", preview: "tin mới", avatar: "https://x.fbcdn.net/b.jpg", active: true }, { platformId: "a" }]));
  const b = s.conversations.find((c) => c.platformId === "b")!;
  assert.deepEqual(changed, [b.id]);
  assert.equal(b.avatar, "https://x.fbcdn.net/b.jpg");
  assert.equal(b.active, true);
  assert.deepEqual(s.accounts[0].inboxOrder, ["b", "a"]);
});

test("lần đọc đầu là lịch sử (không báo tin mới); lần sau chỉ trả tin chưa thấy", () => {
  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a" }]));
  const c = s.conversations[0];
  assert.deepEqual(ingest(c, [msg("1"), msg("2", "outgoing")]), []);
  assert.deepEqual(ingest(c, [msg("2", "outgoing"), msg("3")]).map((m) => m.id), ["3"]);
  assert.equal(latestId(c), "3");
});

test("chỉ đưa hội thoại chưa đọc mới thấy vào hàng kiểm tra sau khi lấy mốc inbox", () => {
  const s = state();
  const first = scan([{ platformId: "old", unread: true }]);
  assert.deepEqual(reconcileInbox(s, "fb", first).changed, []);
  const next = scan([{ platformId: "new", unread: true }, { platformId: "read" }, ...first.threads]);
  const { changed, hinted } = reconcileInbox(s, "fb", next, true);
  assert.deepEqual(changed, [s.conversations.find(c => c.platformId === "new")!.id]);
  assert.deepEqual(hinted, []);
  assert.deepEqual(reconcileInbox(s, "fb", next, true).changed, []);
});

test("tin cũ lộ ra khi cuộn được chèn trước tin mới hơn, không nhảy xuống cuối", () => {
  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a" }]));
  const c = s.conversations[0];
  ingest(c, [msg("2"), msg("3")]);
  ingest(c, [msg("1"), msg("2"), msg("3")]);
  assert.deepEqual(c.messages.map((m) => m.id), ["1", "2", "3"]);
});

test("lần đọc sau không còn tệp đính kèm thì bỏ tệp cũ", () => {
  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a" }]));
  const c = s.conversations[0];
  ingest(c, [{ ...msg("1"), attachments: [{ id: "x", kind: "image" as const }] }]);
  ingest(c, [msg("1")]);
  assert.equal(c.messages[0].attachments, undefined);
});

test("chỉ tin đến chưa từng thấy, có giờ gửi từ lúc đăng nhập, mới bật cửa sổ", () => {
  const online = new Date(2026, 9, 20, 22, 15, 40).getTime();
  const at = (h: number, m: number) => new Date(2026, 9, 20, h, m).getTime();
  const m = (id: string, ts: number | null, direction: Message["direction"] = "incoming") => ({ ...msg(id, direction, ts), baseline: false });
  const known = new Set(["old"]);
  // tin cũ (kể cả lần đầu mở hội thoại), tin của mình, tin không rõ giờ: không bật
  assert.equal(arrivedWhileOnline([m("a", at(21, 0)), m("b", at(22, 20), "outgoing"), m("c", null)], known, online), false);
  // tin đã lưu từ trước: không bật
  assert.equal(arrivedWhileOnline([{ ...m("old", at(22, 30)) }], known, online), false);
  // tin đến trong cùng phút đăng nhập (giờ chỉ chính xác tới phút) hoặc sau đó: bật
  assert.equal(arrivedWhileOnline([m("d", at(22, 15))], known, online), true);
  // tin cuối vừa tới chưa có giờ (Messenger ghi giờ theo cụm): bật; nằm giữa hay lần đầu mở hội thoại: không
  assert.equal(arrivedWhileOnline([m("old", at(22, 0)), m("f", null)], known, online), true);
  assert.equal(arrivedWhileOnline([m("f", null), m("old", at(22, 0))], known, online), false);
  assert.equal(arrivedWhileOnline([m("f", null)], new Set(), online), false);
  // chưa đăng nhập: không bật
  assert.equal(arrivedWhileOnline([m("e", at(22, 30))], known, 0), false);
});

test("thời gian tương đối ở cuối dòng xem trước đổi không tính là nội dung đổi", () => {
  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Hẹn mai nhé · 5 phút" }]));
  let r = reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Hẹn mai nhé · 6 phút", signature: "s2" }]));
  assert.deepEqual(r.changed, [], "chỉ thời gian đổi thì không đọc lại");
  assert.deepEqual(r.hinted, []);
  r = reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Hẹn mai nhé · 6 phút", unread: true }]));
  assert.equal(r.changed.length, 1, "chuyển sang chưa đọc thì đọc lại");
  r = reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Ok luôn · Vừa xong", signature: "s3" }]));
  assert.equal(r.hinted.length, 1);
});

test("half-rendered or e2ee-placeholder inbox preview is not a change and keeps the last preview", () => {
  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "chào · 1 phút" }]));
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a" }])).changed, []);
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "· 2 phút" }])).changed, []);
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Không khôi phục được tin nhắn · 2 phút" }])).changed, []);
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "Tin nhắn và cuộc gọi được bảo mật bằng tính năng mã hóa đầu cuối. · 2 phút" }])).changed, []);
  assert.equal(s.conversations[0].inboxPreview, "chào · 1 phút");
  assert.equal(reconcileInbox(s, "fb", scan([{ platformId: "a", preview: "BUZZ!!! · 2 phút" }])).changed.length, 1);
});

test("tên người ngắn ↔ đầy đủ và gợi ý '· Trả lời?' không làm inbox/ tin bị coi là đổi", async () => {
  const { previewMessage, shortNameOf } = await import("../src/core/conversation.ts");
  assert.equal(previewMessage("BUZZ!!! · 12 giờ · Trả lời?"), "BUZZ!!!");
  assert.equal(previewMessage("Bạn: À check tele ấy · Trao đổi thêm?"), "Bạn: À check tele ấy");
  assert.equal(previewMessage("· 14 giờ · Trả lời?"), "");
  assert.equal(shortNameOf("Anh Tuấn", "Hoàng Anh Tuấn"), true);
  assert.equal(shortNameOf("Hoàng Anh", "Hoàng Anh Tuấn"), false);

  const s = state();
  reconcileInbox(s, "fb", scan([{ platformId: "a", name: "Hoàng Anh Tuấn", preview: "Anh Tuấn đã gửi một nhãn dán. · 1 tuần" }]));
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a", name: "Hoàng Anh Tuấn", preview: "Hoàng Anh Tuấn đã gửi một nhãn dán. · 1 tuần" }])).changed, []);
  assert.deepEqual(reconcileInbox(s, "fb", scan([{ platformId: "a", name: "Hoàng Anh Tuấn", preview: "Anh Tuấn đã gửi một nhãn dán. · 1 tuần · Trả lời?" }])).changed, []);
  assert.equal(reconcileInbox(s, "fb", scan([{ platformId: "a", name: "Hoàng Anh Tuấn", preview: "Anh Tuấn: chào · 1 phút" }])).changed.length, 1);

  const c = s.conversations[0];
  const m = { ...msg("1"), sender: { name: "Hoàng Anh Tuấn" } };
  ingest(c, [m]);
  ingest(c, [{ ...m, sender: { name: "Anh Tuấn" } }]);
  assert.equal(c.messages[0].sender?.name, "Hoàng Anh Tuấn");
});

test("bóng ma của tin cũ bị đẩy xuống cuối được bỏ, tin lặp thật trong đoạn đáy được giữ", async () => {
  const { ingestLatest } = await import("../src/core/conversation.ts");
  const msg = (id: string, text: string, direction: "incoming" | "outgoing", timestamp: number | null, extra = {}) =>
    ({ id, text, direction, timestamp, precision: "minute", observedAt: 1, ...extra }) as never;
  const c = {
    id: "c", accountId: "a", platformId: "p", name: "N", url: "u", initialized: true, kind: "direct", discoveredAt: 1,
    messages: [msg("old-ok", "ok nhé", "outgoing", 1000), msg("a", "một", "incoming", 2000), msg("b", "hai", "outgoing", 3000), msg("c", "ba", "incoming", 4000),
      msg("ghost", "ok nhé", "outgoing", null)],
  } as never as Parameters<typeof ingestLatest>[0];
  ingestLatest(c, [msg("a", "một", "incoming", 2000), msg("b", "hai", "outgoing", 3000), msg("c", "ba", "incoming", 4000)]);
  assert.deepEqual(c.messages.map(m => m.id), ["old-ok", "a", "b", "c"]);
  ingestLatest(c, [msg("b", "hai", "outgoing", 3000), msg("c", "ba", "incoming", 4000), msg("again", "ok nhé", "outgoing", 5000)]);
  assert.deepEqual(c.messages.map(m => m.id), ["old-ok", "a", "b", "c", "again"]);
});

test("tin chưa rõ giờ đi theo cụm có giờ trước nó; một tin chưa rõ giờ không làm cả danh sách ngừng được sắp", async () => {
  const { orderByTimestamp } = await import("../src/core/conversation.ts");
  const m = (id: string, timestamp: number | null) => ({ id, timestamp }) as never;
  const ids = (rows: unknown[]) => (rows as { id: string }[]).map(x => x.id);
  assert.deepEqual(ids(orderByTimestamp([m("c", 3000), m("a", 1000), m("a2", null), m("b", 2000)])), ["a", "a2", "b", "c"]);
  assert.deepEqual(ids(orderByTimestamp([m("lead", null), m("b", 2000), m("a", 1000)])), ["lead", "a", "b"]);
  assert.deepEqual(ids(orderByTimestamp([m("x", 1000), m("y", 1000), m("z", 1000)])), ["x", "y", "z"]);
});
