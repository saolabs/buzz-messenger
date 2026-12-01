import type { ZaloThread } from "../src/core/zalo.ts";

// Các hàm dưới đây chạy trong thế giới cô lập của trang chat.zalo.me, chỉ dùng giao diện đã vẽ.
// Mỗi hàm phải tự đủ (không dùng biến bên ngoài) vì được chuyển thành chuỗi.

// Trả về null khi hội thoại đang mở không phải của `id`: không bao giờ đọc hay gửi nhầm người.
export function readThread(id: string): ThreadSnapshot | null {
  const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
  const view = document.querySelector("#messageViewScroll");
  if (selected?.getAttribute("anim-data-id") !== id || !view) return null;
  const avatarOf = (root: Element | null) => {
    const src = root?.querySelector(".zavatar img")?.getAttribute("src");
    try {
      const url = new URL(src || "", location.href);
      const official = ["zadn.vn", "zdn.vn"].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
      return src && src.length <= 2048 && url.protocol === "https:" && official ? url.href : undefined;
    } catch { return undefined; }
  };
  // Sticker là ảnh nền của một thẻ div; chỉ nhận ảnh https trên máy chủ của Zalo.
  const stickerOf = (root: Element) => {
    const holder = root.querySelector(".sticker-message, .sticker");
    const match = holder && /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(holder).backgroundImage || "");
    try {
      const url = new URL(match?.[1] || "", location.href);
      const official = ["zadn.vn", "zdn.vn"].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
      return url.protocol === "https:" && official && url.href.length <= 2048 ? url.href : undefined;
    } catch { return undefined; }
  };
  const textOf = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent || "";
    if (!(node instanceof Element)) return "";
    if (node.classList.contains("emoji-sizer")) return `\u0001${node.textContent}\u0001`;
    if (node.tagName === "BR") return "\n";
    return Array.from(node.childNodes, textOf).join("");
  };
  const messages: ThreadSnapshot["messages"] = [];
  let date: string | undefined, sender: string | undefined, avatar: string | undefined;
  for (const node of Array.from(view.querySelectorAll(".chat-date, .chat-item"))) {
    if (node.classList.contains("chat-date")) { date = node.querySelector(".content")?.textContent?.trim(); continue; }
    const mine = node.classList.contains("me");
    const bubble = node.querySelector('[id^="bb_msg_id_"]');
    if (!bubble) continue;
    // Tên và ảnh chỉ vẽ ở tin đầu của một cụm; các tin sau dùng lại.
    if (mine) sender = avatar = undefined;
    else {
      const first = avatarOf(node);
      const label = node.querySelector('[class*="sender-name"]')?.textContent?.trim();
      if (first) { avatar = first; sender = label; } else sender = label || sender;
    }
    const body = node.querySelector(".text-message__container [data-component='text-container']");
    const photo = node.querySelector(".photo-message-v0");
    const file = node.querySelector(".file-message__content-title");
    const kind = body ? "text" : photo ? "photo" : file ? "file" : node.querySelector('[class*="sticker"]') ? "sticker" : "other";
    const blob = photo?.querySelector("img.zimg-el")?.getAttribute("src");
    const caption = photo?.querySelector("[data-component='text-container']");
    const text = body ? textOf(body) : file ? (file.getAttribute("title") || file.textContent || "") : caption ? textOf(caption) : "";
    messages.push({ id: bubble.id.slice("bb_msg_id_".length), mine, kind, text: text.slice(0, 5000), sender, avatar, date,
      image: kind === "sticker" ? stickerOf(node) : undefined,
      photo: kind === "photo" && blob?.startsWith("blob:") ? blob : undefined,
      time: node.querySelector(".card-send-time__sendTime")?.textContent?.trim() || undefined });
  }
  return { id, name: document.querySelector("#chatViewContainer .header-title")?.textContent?.trim() || "",
    avatar: avatarOf(document.querySelector("#ava_chat_box_view")), messages };
}
type ThreadSnapshot = ZaloThread;

// Chờ tới khi hội thoại `id` khác `previous` (chuỗi JSON). null: hội thoại đã đóng/đổi, hoặc không mở được.
function waitForThread(previous: string, id: string, read: (id: string) => unknown): Promise<string | null> {
  return new Promise(resolve => {
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: string | null) => { observer.disconnect(); clearTimeout(scheduled); clearTimeout(deadline); resolve(value); };
    const check = () => {
      scheduled = undefined;
      const thread = read(id);
      if (!thread) { if (previous) finish(null); return; }
      const snapshot = JSON.stringify(thread);
      if (snapshot !== previous) finish(snapshot);
    };
    const observer = new MutationObserver(() => { scheduled ??= setTimeout(check, 200); });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "src"] });
    const deadline = previous ? undefined : setTimeout(() => finish(null), 15000);
    check();
  });
}

// Ô soạn của đúng hội thoại: vị trí để bấm vào và chữ đang có.
function composerState(id: string) {
  const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
  const input = document.querySelector("#richInput");
  if (selected?.getAttribute("anim-data-id") !== id || !input) return null;
  const box = input.getBoundingClientRect();
  return { text: input.textContent || "", x: box.x + box.width / 2, y: box.y + box.height / 2, focused: !!document.activeElement?.closest("#richInput") };
}

// Đưa con trỏ vào ô soạn bằng chính trang, không cần chuột thật (cửa sổ ẩn có thể không vẽ khung hình).
function focusComposer() {
  const input = document.querySelector<HTMLElement>("#richInput");
  const click = (el: Element | null) => el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  click(input?.closest("#chat-input-content-id") ?? input ?? null);
  // Zalo để contenteditable="false" tới khi ô nhận con trỏ; bật sẵn để focus() có tác dụng.
  if (input?.getAttribute("contenteditable") === "false") input.setAttribute("contenteditable", "true");
  input?.focus();
}

// Ảnh trong trang là địa chỉ blob: chỉ dùng được ở đó: thu nhỏ rồi trả về dạng data: để giao diện hiện được.
async function makeThumbnail(src: string): Promise<string> {
  try {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob());
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch { return ""; }
}

export const thumbnailProbe = (src: string) => `(${makeThumbnail.toString()})(${JSON.stringify(src)})`;
export const focusProbe = `(${focusComposer.toString()})()`;
export const threadProbe = (previous: string, id: string) =>
  `(${waitForThread.toString()})(${JSON.stringify(previous)}, ${JSON.stringify(id)}, ${readThread.toString()})`;
export const composerProbe = (id: string) => `(${composerState.toString()})(${JSON.stringify(id)})`;
