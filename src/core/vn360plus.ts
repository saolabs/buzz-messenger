export const VN360PLUS_ORIGIN = "https://vn360plus.com";

export type VnPerson = { username: string; name: string; status: string; avatar_url: string; blog_url: string };
export type VnMessage = {
  id: number;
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
export type VnCursor = { before?: number; after?: number };

export function mergeVnMessages(current: VnMessage[], incoming: VnMessage[]) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
}
