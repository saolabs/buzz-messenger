export const VN360PLUS_ORIGIN = "https://vn360plus.com";

export type VnPerson = { username: string; name: string; status: string; avatar_url: string; blog_url: string };
// Máy chủ Rust trả id dạng UUID (chuỗi); bản PHP cũ trả số. Chỉ so bằng nhau, không so lớn/nhỏ.
export type VnId = number | string;
export type VnMessage = {
  id: VnId;
  from: string;
  to: string;
  type: "text" | "buzz" | "audible" | "image";
  body: string;
  // Tin audible: âm thanh dùng chung, tin chỉ mang mã.
  sound?: { id: string; name: string; url: string };
  image?: { url: string; width: number; height: number };
  client_id: string | null;
  sent_at: string;
  read_at: string | null;
};
export type VnFriend = VnPerson & { online?: boolean; unread: number; last_message: VnMessage | null };
export type VnSignInPreferences = { username: string; remember: boolean; autoSignIn: boolean; hasSavedSignIn: boolean };
export type VnSession = (
  | { phase: "loading" | "signedOut" | "signingIn"; error?: string }
  | { phase: "signedIn"; me: VnPerson; friends: VnFriend[]; error?: string }
) & { preferences?: VnSignInPreferences };
export type VnCredentials = { login: string; password: string; remember: boolean; autoSignIn: boolean };
export type VnSavedSignIn = {
  origin: string;
  device: string;
  login?: string;
  password?: string;
  remember?: boolean;
  autoSignIn?: boolean;
  token?: string;
  expires_at?: string | null;
};
export type VnSend = { type: "text" | "buzz" | "audible"; body: string; client_id: string };
export type VnImageSend = { bytes: ArrayBuffer; client_id: string };
export type VnCursor = { before?: VnId; after?: VnId };

// Thứ tự theo giờ gửi; id số (bản PHP) hoặc UUID chỉ dùng để phân thắng bại khi cùng giờ.
const compareVn = (a: VnMessage, b: VnMessage) =>
  a.sent_at < b.sent_at ? -1 : a.sent_at > b.sent_at ? 1
    : typeof a.id === "number" && typeof b.id === "number" ? a.id - b.id : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;

export function mergeVnMessages(current: VnMessage[], incoming: VnMessage[]) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort(compareVn);
}

// Mốc tin cuối của từng bạn sau mỗi lượt đọc danh sách bạn.
export function vnLatestIds(friends: VnFriend[]) {
  return new Map<string, VnId | null>(friends.map(friend => [friend.username, friend.last_message?.id ?? null]));
}

// Bạn có tin đến mới so với lượt đọc trước: tin cuối khác mốc, do chính họ gửi, còn chưa đọc → bật cửa sổ.
// Lượt đầu sau đăng nhập (chưa có mốc) chỉ ghi mốc, không bật cửa sổ cho tin chưa đọc từ trước.
export function vnArrivals(previous: Map<string, VnId | null> | undefined, friends: VnFriend[]): string[] {
  if (!previous) return [];
  return friends
    .filter(friend => friend.unread > 0 && friend.last_message?.from === friend.username && friend.last_message.id !== (previous.get(friend.username) ?? null))
    .map(friend => friend.username);
}
