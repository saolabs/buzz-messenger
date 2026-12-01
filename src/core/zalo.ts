export type ZaloMessage = {
  id: string;
  mine: boolean;
  kind: "text" | "photo" | "file" | "sticker" | "other";
  // Chữ của tin; mã biểu tượng riêng của Zalo nằm giữa hai ký tự \u0001. Với ảnh là chú thích, với tệp là tên tệp.
  text: string;
  sender?: string;
  time?: string;
  date?: string;
  avatar?: string;
  // Sticker: địa chỉ ảnh (chỉ máy chủ của Zalo).
  image?: string;
  // Ảnh: địa chỉ blob: của trang Zalo. Chỉ dùng trong main để tạo ảnh nhỏ (image), không gửi sang giao diện.
  photo?: string;
};
export type ZaloThread = { id: string; name: string; avatar?: string; messages: ZaloMessage[] };
export type ZaloThreadView = { thread?: ZaloThread; error?: "unavailable" };
export type ZaloSendResult = { ok: boolean; error?: "unavailable" | "draft" | "unconfirmed" };

// Mã biểu tượng Zalo không trùng bảng Yahoo; mã còn lại (":)", ":D"…) để bộ mặt cười Yahoo vẽ.
const ZALO_EMOJI: Record<string, string> = {
  "/-strong": "👍", "/-weak": "👎", "/-heart": "❤️", "/-break": "💔", "/-rose": "🌹", "/-fade": "🥀",
  "/-ok": "👌", "/-v": "✌️", "/-thanks": "🙏", "/-punch": "👊", "/-share": "🔁", "/-bd": "🎂", "/-li": "💡",
  "/-beer": "🍺", "/-coffee": "☕", "/-showlove": "😍", "--b": "😎",
};

export const zaloText = (text: string) =>
  text.replace(/\u0001([^\u0001]*)\u0001/g, (_all, code: string) => ZALO_EMOJI[code] ?? code);
