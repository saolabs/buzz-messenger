import { normalizeZaloText, type ZaloMessage, type ZaloSprite, type ZaloThread } from "../src/core/zalo.ts";

type PageMessage = ZaloMessage & { photoSources?: string[]; audioSource?: string };
export type ZaloPageThread = Omit<ZaloThread, "messages"> & { messages: PageMessage[] };

// Các hàm dưới đây chạy trong thế giới cô lập của trang chat.zalo.me, chỉ dùng giao diện đã vẽ.
// Mỗi hàm phải tự đủ (không dùng biến bên ngoài) vì được chuyển thành chuỗi.

// Trả về null khi hội thoại đang mở không phải của `id`: không bao giờ đọc hay gửi nhầm người.
export function readThread(id: string): ZaloPageThread | null {
  const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
  const view = document.querySelector("#messageViewScroll");
  if (selected?.getAttribute("anim-data-id") !== id || !view) return null;
  const officialUrl = (src?: string | null, blob = false) => {
    if (!src || src.length > 4096) return undefined;
    try {
      const url = new URL(src, location.href);
      if (blob && url.protocol === "blob:" && url.origin === location.origin) return url.href;
      const official = ["zadn.vn", "zdn.vn"].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
      return url.protocol === "https:" && official && !url.username && !url.password ? url.href : undefined;
    } catch { return undefined; }
  };
  const avatarOf = (root: Element | null) => officialUrl(root?.querySelector(".zavatar img")?.getAttribute("src"));
  const backgroundUrl = (style: CSSStyleDeclaration) =>
    /^url\((?:"([^"]+)"|'([^']+)'|([^()]+))\)$/.exec(style.backgroundImage)?.slice(1).find(Boolean);
  const textOf = (node: Node, emojis: Record<string, ZaloSprite>): string => {
    if (node.nodeType === 3) return node.textContent || "";
    if (!(node instanceof Element)) return "";
    if (node.classList.contains("emoji-sizer")) {
      const code = node.textContent?.replace(/\u200b/g, "").trim();
      if (!code) return "";
      const style = getComputedStyle(node);
      const source = backgroundUrl(style);
      // Chỉ tải đúng ảnh sprite công khai mà Zalo dùng cho emoji trong dòng tin.
      if (source && source.length <= 1024 && URL.canParse(source, location.href)) {
        const url = new URL(source, location.href);
        if (url.origin === location.origin && /^\/assets\/emoji(?:[._-][\w-]+)*\.png$/i.test(url.pathname)
          && /^\d+(?:\.\d+)?%(?: (?:auto|\d+(?:\.\d+)?%))?$/.test(style.backgroundSize)
          && /^\d+(?:\.\d+)?% \d+(?:\.\d+)?%$/.test(style.backgroundPosition)) {
          emojis[code] = { source: url.href, size: style.backgroundSize, position: style.backgroundPosition };
        }
      }
      return `\u0001${code}\u0001`;
    }
    if (node.tagName === "BR") return "\n";
    return Array.from(node.childNodes, child => textOf(child, emojis)).join("");
  };
  const messages: ZaloPageThread["messages"] = [];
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
    const body = bubble.querySelector(".text-message__container [data-component='text-container']");
    const photos = bubble.querySelectorAll(".photo-message-v0, .photo-message-v2, [id^='image-mCntr_']");
    const file = bubble.querySelector(".file-message__content-title");
    const voice = bubble.querySelector(".voice-message, audio");
    const stickerHolder = bubble.querySelector(".sticker-message, .sticker");
    const kind = photos.length ? "photo" : file ? "file" : voice ? "audio" : stickerHolder ? "sticker" : body ? "text" : "other";
    const photoSources = [...new Set(Array.from(photos).flatMap(photo => Array.from(photo.querySelectorAll("img.zimg-el, img[data-z-element-type='image']")).flatMap(img => {
      const source = officialUrl((img as HTMLImageElement).currentSrc || img.getAttribute("src"), true);
      return source ? [source] : [];
    })))];
    const stickerStyle = stickerHolder && getComputedStyle(stickerHolder);
    const stickerImage = stickerStyle && officialUrl(backgroundUrl(stickerStyle));
    const stickerWidth = parseFloat(stickerStyle?.width || "") || 130;
    const stickerHeight = parseFloat(stickerStyle?.height || "") || 130;
    const frameCount = parseFloat(stickerStyle?.backgroundSize || "") / stickerWidth;
    const audioSource = voice ? officialUrl(voice.querySelector(".voice-message-normal[id]")?.id, true)
      ?? officialUrl(bubble.querySelector("audio[src], audio source[src]")?.getAttribute("src"), true) : undefined;
    const emojis: Record<string, ZaloSprite> = Object.create(null);
    const caption = photos[0]?.querySelector("[data-component='text-container']");
    const text = file ? (file.getAttribute("title") || file.textContent || "").trim() : body || caption ? textOf((body ?? caption)!, emojis) : "";
    messages.push({ id: bubble.id.slice("bb_msg_id_".length), mine, kind, text: text.slice(0, 5000), sender, avatar, date,
      emojis: Object.keys(emojis).length ? emojis : undefined,
      photoSources: photoSources.length ? photoSources : undefined,
      sticker: stickerImage ? { source: stickerImage, width: Math.min(130, stickerWidth), height: Math.min(130, stickerHeight),
        frames: stickerStyle?.backgroundSize.endsWith("px") && Number.isInteger(frameCount) && frameCount > 1 && frameCount <= 120 ? frameCount : 1 } : undefined,
      file: file ? {
        size: bubble.querySelector(".file-message__content-info-container")?.textContent?.match(/\b\d+(?:[.,]\d+)?\s*(?:[kmgt]i?b|b|bytes?)\b/i)?.[0],
        canDownload: !!bubble.querySelector(".file-message__actions.download, a[data-translate-title='STR_DOWNLOAD_FILE']"),
      } : undefined,
      audio: voice ? { duration: voice.textContent?.match(/\b\d{1,2}:\d{2}\b/)?.[0], canPlay: !!audioSource } : undefined,
      audioSource,
      time: node.querySelector(".card-send-time__sendTime")?.textContent?.trim() || undefined });
  }
  return { id, name: document.querySelector("#chatViewContainer .header-title")?.textContent?.trim() || "",
    avatar: avatarOf(document.querySelector("#ava_chat_box_view")), messages };
}
export type ComposerState = { text: string; focused: boolean; point?: { x: number; y: number } };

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
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "src", "srcset", "id", "style"] });
    const deadline = previous ? undefined : setTimeout(() => finish(null), 15000);
    check();
  });
}

// Ô soạn của đúng hội thoại: vị trí để bấm vào và chữ đang có.
function composerState(id: string): ComposerState | null {
  const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
  const input = document.querySelector<HTMLElement>("#richInput");
  if (selected?.getAttribute("anim-data-id") !== id || !input) return null;
  const box = input.getBoundingClientRect();
  return { text: input.innerText ?? input.textContent ?? "", focused: document.activeElement === input && input.isContentEditable,
    point: box.width && box.height ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined };
}

// Đưa con trỏ vào ô soạn bằng chính trang, không cần chuột thật (cửa sổ ẩn có thể không vẽ khung hình).
function focusComposer(id: string, read: typeof composerState) {
  if (!read(id)) return;
  const input = document.querySelector<HTMLElement>("#richInput")!;
  (input.closest("#chat-input-content-id") ?? input).dispatchEvent(new MouseEvent("click", { bubbles: true }));
  if (read(id) && input.isConnected) input.focus();
}

// Chặn Enter nếu trang đã đổi hội thoại, ô nhập hoặc nội dung sau khi nhận lệnh gửi.
export function guardSubmit(id: string, text: string, read: (id: string) => ComposerState | null, normalize: typeof normalizeZaloText) {
  const input = document.activeElement;
  const ready = () => {
    const composer = read(id);
    return document.activeElement === input && composer?.focused && normalize(composer.text) === text;
  };
  if (!ready()) return false;
  const listener = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    window.removeEventListener("keydown", listener, true);
    clearTimeout(expiry);
    if (event.target !== input || !ready()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  const expiry = setTimeout(() => window.removeEventListener("keydown", listener, true), 5500);
  window.addEventListener("keydown", listener, true);
  return true;
}

// Ảnh trong trang là địa chỉ blob: chỉ dùng được ở đó: thu nhỏ rồi trả về dạng data: để giao diện hiện được.
async function makeThumbnail(src: string): Promise<string> {
  try {
    const bitmap = await createImageBitmap(await (await fetch(src, { signal: AbortSignal.timeout(7000) })).blob());
    try {
      const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    } finally { bitmap.close(); }
  } catch { return ""; }
}

async function readAudio(id: string, messageId: string, read: typeof readThread): Promise<string | undefined> {
  const src = read(id)?.messages.find(message => message.id === messageId)?.audioSource;
  if (!src) return;
  try {
    const response = await fetch(src, { redirect: "error", signal: AbortSignal.timeout(10000) });
    const limit = 16 * 1024 * 1024;
    if (!response.ok || Number(response.headers.get("content-length")) > limit || !response.body) return;
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); return; }
      chunks.push(new Uint8Array(value));
    }
    if (!size) return;
    const blob = new Blob(chunks);
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const signature = String.fromCharCode(...header);
    let mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!mime || !/^audio\//.test(mime)) {
      if (signature.startsWith("RIFF") && signature.slice(8) === "WAVE") mime = "audio/wav";
      else if (signature.startsWith("OggS")) mime = "audio/ogg";
      else if (signature.slice(4, 8) === "ftyp") mime = "audio/mp4";
      else if (signature.startsWith("ID3") || (header[0] === 0xff && (header[1] & 0xe6) >= 0xe2)) mime = "audio/mpeg";
      else if (header[0] === 0xff && (header[1] & 0xf6) === 0xf0) mime = "audio/aac";
      else if (signature.startsWith("\x1a\x45\xdf\xa3")) mime = "audio/webm";
    }
    if (!mime || !/^audio\/(?:mpeg|mp3|wav|x-wav|ogg|opus|mp4|x-m4a|aac|webm|flac)$/.test(mime)) return;
    return await new Promise(resolve => {
      const file = new FileReader();
      file.onload = () => resolve(typeof file.result === "string" ? file.result : undefined);
      file.onerror = () => resolve(undefined);
      file.readAsDataURL(blob.slice(0, size, mime));
    });
  } catch { return undefined; }
}

export function downloadFile(id: string, messageId: string) {
  const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
  if (selected?.getAttribute("anim-data-id") !== id) return false;
  const bubble = document.getElementById(`bb_msg_id_${messageId}`);
  if (!bubble?.closest("#messageViewScroll .chat-item") || !bubble.querySelector(".file-message__content-title")) return false;
  const button = bubble.querySelector<HTMLElement>(".file-message__actions.download, a[data-translate-title='STR_DOWNLOAD_FILE']");
  if (!button || button.matches(":disabled, [aria-disabled='true']")) return false;
  const target = button.getAttribute("href");
  if (target && target !== "#") {
    const url = URL.parse(target, location.href);
    const localBlob = url?.protocol === "blob:" && url.origin === location.origin;
    const official = url?.protocol === "https:" && !url.username && !url.password && /(?:^|\.)(?:zadn|zdn)\.vn$/.test(url.hostname);
    if (!button.hasAttribute("download") || (!localBlob && !official)) return false;
  }
  button.click();
  return true;
}

export const thumbnailProbe = (src: string) => `(${makeThumbnail.toString()})(${JSON.stringify(src)})`;
export const audioProbe = (id: string, messageId: string) =>
  `(${readAudio.toString()})(${JSON.stringify(id)}, ${JSON.stringify(messageId)}, ${readThread.toString()})`;
export const downloadProbe = (id: string, messageId: string) =>
  `(${downloadFile.toString()})(${JSON.stringify(id)}, ${JSON.stringify(messageId)})`;
export const focusProbe = (id: string) => `(${focusComposer.toString()})(${JSON.stringify(id)}, ${composerState.toString()})`;
export const threadProbe = (previous: string, id: string) =>
  `(${waitForThread.toString()})(${JSON.stringify(previous)}, ${JSON.stringify(id)}, ${readThread.toString()})`;
export const composerProbe = (id: string) => `(${composerState.toString()})(${JSON.stringify(id)})`;
export const submitGuardProbe = (id: string, text: string) =>
  `(${guardSubmit.toString()})(${JSON.stringify(id)}, ${JSON.stringify(text)}, ${composerState.toString()}, ${normalizeZaloText.toString()})`;
export const readThreadProbe = (id: string) => `(${readThread.toString()})(${JSON.stringify(id)})`;
