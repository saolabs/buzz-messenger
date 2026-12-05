import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContactView } from "../src/core/types.ts";
import { vnArrivals, vnLatestIds, type VnFriend } from "../src/core/vn360plus.ts";
import { zaloArrivals } from "../src/core/zalo.ts";

const friend = (username: string, id: number | null, from = username, unread = 1): VnFriend => ({
  username, name: username, status: "", avatar_url: "", blog_url: "", unread,
  last_message: id === null ? null : { id, from, to: from === username ? "me" : username, type: "text", body: "hi", client_id: null, sent_at: "", read_at: null },
});

test("VN360Plus: chỉ tin mới do bạn gửi, còn chưa đọc, sau lượt đọc đầu mới bật cửa sổ", () => {
  const first = [friend("an", 5), friend("binh", 3, "me", 0)];
  assert.deepEqual(vnArrivals(undefined, first), []);
  const seen = vnLatestIds(first);
  assert.deepEqual(vnArrivals(seen, first), []);
  assert.deepEqual(vnArrivals(seen, [friend("an", 6), friend("binh", 4, "me", 0)]), ["an"]);
  assert.deepEqual(vnArrivals(seen, [friend("an", 6, "an", 0)]), []);
  assert.deepEqual(vnArrivals(seen, [friend("chi", 1)]), ["chi"]);
  assert.deepEqual(vnArrivals(seen, [friend("an", null, "an", 0)]), []);
});

const contact = (id: string, unread: boolean, preview: string): ContactView => ({ id, name: id, status: "unknown", unread, preview });

test("Zalo: bật cửa sổ khi hội thoại vừa chưa đọc hoặc xem trước đổi, bỏ tin mình gửi và lượt đầu", () => {
  const first = [contact("a", true, "cũ"), contact("b", false, "xin chào")];
  assert.deepEqual(zaloArrivals(undefined, first), []);
  assert.deepEqual(zaloArrivals(first, first), []);
  assert.deepEqual(zaloArrivals(first, [contact("a", true, "mới"), contact("b", true, "alo")]), ["a", "b"]);
  assert.deepEqual(zaloArrivals(first, [contact("b", true, "Bạn: alo")]), []);
  assert.deepEqual(zaloArrivals(first, [contact("c", true, "hi")]), ["c"]);
  assert.deepEqual(zaloArrivals(first, [contact("b", false, "đổi")]), []);
});
