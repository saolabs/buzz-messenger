export type ZaloSprite = {
  source: string;
  size: string;
  position: string;
};
export type ZaloSticker = { source: string; width: number; height: number; frames: number };

export type ZaloMessage = {
  id: string;
  mine: boolean;
  kind: "text" | "photo" | "file" | "sticker" | "audio" | "other";
  // Chữ của tin; mã biểu tượng riêng của Zalo nằm giữa hai ký tự \u0001. Với ảnh là chú thích, với tệp là tên tệp.
  text: string;
  sender?: string;
  time?: string;
  date?: string;
  avatar?: string;
  emojis?: Record<string, ZaloSprite>;
  images?: string[];
  sticker?: ZaloSticker;
  file?: { size?: string; canDownload: boolean };
  audio?: { duration?: string; canPlay: boolean };
};
export type ZaloThread = { id: string; name: string; avatar?: string; messages: ZaloMessage[] };
export type ZaloThreadView = { thread?: ZaloThread; error?: "unavailable" };
export type ZaloSendResult = { ok: boolean; error?: "unavailable" | "draft" | "unconfirmed" };
export type ZaloAddContactResult = "sent" | "pending" | "already" | "found" | "notFound" | "invalid" | "busy" | "unavailable" | "review" | "unconfirmed";

export function normalizeZaloPhone(input: string): string | undefined {
  if (input.length > 32 || !/^[+\d\s().-]+$/.test(input)) return;
  const compact = input.replace(/[\s().-]/g, "");
  const number = compact.replace(/^\+?84/, "0");
  if (/^0[1-9]\d{8}$/.test(number)) return number;
}

export function normalizeZaloText(text: string) {
  return text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
}

// Mã biểu tượng Zalo không trùng bảng Yahoo; mã còn lại (":)", ":D"…) để bộ mặt cười Yahoo vẽ.
const ZALO_EMOJI: Record<string, string> = {
  "/-strong": "👍", "/-weak": "👎", "/-heart": "❤️", "/-break": "💔", "/-rose": "🌹", "/-fade": "🥀",
  "/-ok": "👌", "/-v": "✌️", "/-thanks": "🙏", "/-punch": "👊", "/-share": "🔁", "/-bd": "🎂", "/-li": "💡",
  "/-beer": "🍺", "/-coffee": "☕", "/-showlove": "😍", "--b": "😎",
};

export const zaloText = (text: string) =>
  text.replace(/\u0001([^\u0001]*)\u0001/g, (_all, code: string) => ZALO_EMOJI[code] ?? code);
