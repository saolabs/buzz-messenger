import type { ZaloAddContactResult, ZaloSendResult, ZaloThreadView } from "./zalo.ts";
import type { ChatProvider, WebChatBounds, WebChatProvider, WebChatStatus } from "./chat-providers.ts";
import type { FileSendResult, StagedFile } from "./uploads.ts";
import type { VnCredentials, VnCursor, VnId, VnMessage, VnSavedSignIn, VnImageSend, VnSend, VnSession } from "./vn360plus.ts";
// Kiểu dữ liệu Messenger lấy từ master-chat (bộ đọc DOM, vault) + kiểu cho giao diện Y!M.
export type Platform = "messenger-personal";

export type Account = {
  id: string;
  name: string;
  platform: Platform;
  username: string;
  password: string;
  recoveryPin?: string;
  autoRestorePin?: boolean;
  pinAutoFillBlocked?: boolean;
  pinRestorePending?: boolean;
  cookies: unknown[];
  facebookUserId?: string;
  inboxInitialized?: boolean;
  inboxOrder?: string[];
  // Y!M: "Remember my ID & password" / "Sign in automatically"
  remember?: boolean;
  autoSignIn?: boolean;
  // Tên hiển thị do người dùng tự đặt (như Y!M) — ưu tiên hơn tên Facebook
  displayName?: string;
  // Họ tên + avatar Facebook đọc từ cột trái trang chủ
  facebookName?: string;
  avatar?: string;
};

export type Attachment = {
  id: string;
  kind: "image" | "audio";
  // Sticker của Messenger (role=img ảnh nền) — hiện nhỏ hơn ảnh thường
  sticker?: boolean;
  source?: string;
  label?: string;
  analysis?: string;
  error?: string;
  analyzedAt?: number;
};

export type Message = {
  id: string;
  // Beta: internal Messenger ID, while id retains the existing local/DOM identity.
  platformMessageId?: string;
  aliasIds?: string[];
  sender?: { id?: string; name: string; nickname?: string };
  legacyFingerprintId?: string;
  text: string;
  direction: "incoming" | "outgoing" | "system";
  timestamp: number | null;
  observedAt: number;
  baseline: boolean;
  identity?: "platform" | "fingerprint";
  precision?: "exact" | "minute";
  attachments?: Attachment[];
};

export type Conversation = {
  id: string;
  accountId: string;
  platformId: string;
  name: string;
  url: string;
  messages: Message[];
  kind?: "direct" | "group";
  group?: GroupInfo;
  groupIdentityVersion?: 1;
  groupRepairBackup?: { createdAt: number; messages: Message[] };
  groupIdentityBackup?: { createdAt: number; messages: Message[] };
  // Encrypted with the conversation; retained before repairing legacy aliases.
  messageRepairBackup?: { createdAt: number; messages: Message[] };
  initialized: boolean;
  discoveredAt?: number;
  lastInboxSignature?: string;
  inboxPreview?: string;
  inboxUnread?: boolean;
  avatar?: string;
  active?: boolean | null;
};

export type DOMProfile = {
  version: 1;
  platform: Platform;
  verified: boolean;
  threadSelector: string;
  threadIdAttribute: string;
  messageSelector: string;
  messageIdAttribute: string;
  textSelector: string;
  directionAttribute: string;
  incomingValue: string;
  outgoingValue: string;
  timestampAttribute: string;
  composerSelector: string;
  sendSelector: string;
  listSelector: string;
  linkSelector: string;
};

export type State = {
  version: 1;
  accounts: Account[];
  conversations: Conversation[];
  vn360plus?: VnSavedSignIn;
};
export const emptyState = (): State => ({ version: 1, accounts: [], conversations: [] });

export type BrowserTab = {
  id: string;
  accountId: string;
  title: string;
  url: string;
  detached: boolean;
  status: string;
};

export type InboxThread = {
  platformId: string;
  name: string;
  url: string;
  unread: boolean;
  signature: string;
  preview?: string;
  avatar?: string;
  // Chấm xanh "đang hoạt động" trên avatar; null khi giao diện không cho biết.
  active?: boolean | null;
};

export type InboxScan = {
  threads: InboxThread[];
  scannedAt: number;
  coverage: "partial" | "visible";
  revision: number;
};

// ---- giao diện ----
export type Status = "online" | "busy" | "idle" | "offline";

export type ContactView = {
  id: string;
  kind?: "direct" | "group";
  memberCount?: number;
  searchResult?: boolean;
  name: string;
  status: Status | "unknown";
  avatar?: string;
  preview?: string;
  unread: boolean;
};

export type SessionView = {
  phase: "signedOut" | "signingIn" | "signedIn";
  username: string;
  remember: boolean;
  autoSignIn: boolean;
  displayName?: string;
  avatar?: string;
  // ID Facebook của mình — để nhận ra mình trong thông báo hệ thống ($PARTICIPANT_FIRST_NAME(id))
  userId?: string;
  // Đã lưu PIN Messenger chưa (không bao giờ gửi chính mã PIN ra giao diện)
  hasPin: boolean;
  autoPin: boolean;
  // Trạng thái/ lỗi đăng nhập để hiện trên màn hình đăng nhập
  status?: string;
  error?: string;
};

export type SignIn = { username: string; password: string; remember: boolean; autoSignIn: boolean };

export type GroupMember = { id: string; name: string; nickname?: string; avatar?: string; role: "admin" | "member" | "unknown"; isSelf: boolean };
export type GroupInfo = { members: GroupMember[]; memberCount?: number; complete: boolean; nextCursor?: string; updatedAt: number };
export type GroupMembersResult = { ok: boolean; group?: GroupInfo; error?: string };
export type ConversationView = { contact: ContactView; messages: Message[]; group?: GroupInfo; error?: string };
export type LoadMoreResult = { ok: boolean; added: number; error?: string };
export type ContactSearchResult = { ok: boolean; contacts: ContactView[]; error?: string };
export type CallKind = "voice" | "video";

export type Settings = { skin: string; lang: "vi" | "en"; zoom: number; textSize: number; tabbed: boolean };
export const ZOOMS = [1, 1.25, 1.5, 1.75, 2];
// Cỡ chữ (nhân thêm trên zoom): nhỏ / vừa / lớn / rất lớn.
export const TEXT_SIZES = [0.85, 0.92, 1, 1.1];

export type WebChatInbox = { contacts: ContactView[]; name?: string; avatar?: string };
export type WebChatConnections = Partial<Record<WebChatProvider, WebChatInbox>>;

export type Bridge = {
  platform: string;
  minimize(): void;
  maximize(): void;
  close(): void;
  buzz(): void;
  showAbout(): void;
  openIm(contactId: string): void;
  openChatProvider(provider: ChatProvider): void;
  layoutWebChat(bounds: WebChatBounds): void;
  retryWebChat(): void;
  openWebChatInBrowser(): void;
  onWebChatStatus(cb: (status: WebChatStatus) => void): () => void;
  restoringProviders(): Promise<boolean>;
  onProvidersRestored(cb: () => void): () => void;
  webChatConnections(): Promise<WebChatConnections>;
  onWebChatConnections(cb: (connections: WebChatConnections) => void): () => void;
  openWebChatContact(provider: WebChatProvider, id: string): void;
  zaloThread(): Promise<ZaloThreadView>;
  openZaloAddContact(): void;
  zaloAddContact(phone: string): Promise<ZaloAddContactResult>;
  showZaloAddContactWeb(): void;
  onZaloThread(cb: (view: ZaloThreadView) => void): () => void;
  zaloAudio(messageId: string): Promise<string | undefined>;
  zaloDownloadFile(messageId: string): Promise<boolean>;
  zaloSend(text: string): Promise<ZaloSendResult>;
  openZaloWeb(): void;
  vnSession(): Promise<VnSession>;
  onVnSession(cb: (session: VnSession) => void): () => void;
  vnSignIn(credentials: VnCredentials): Promise<void>;
  vnCancelSignIn(): void;
  vnRegister(): void;
  vnSignOut(): Promise<void>;
  openVnChat(username: string): void;
  vnMessages(cursor: VnCursor): Promise<VnMessage[]>;
  vnSend(message: VnSend): Promise<VnMessage>;
  vnSendImage(image: VnImageSend): Promise<VnMessage>;
  vnImage(id: VnId): Promise<string>;
  vnRead(upTo: VnId): Promise<void>;
  detachIm(contactId: string): void;
  onImOpen(cb: (contactId: string, focus: boolean) => void): () => void;
  getSettings(): Promise<Settings & { skins: string[] }>;
  setSettings(patch: Partial<Settings>): void;
  onSettings(cb: (settings: Settings) => void): () => void;
  // Messenger thật
  session(): Promise<SessionView | null>;
  prepareMessengerSignIn(): void;
  onSession(cb: (s: SessionView) => void): () => void;
  signIn(input: SignIn): void;
  signOut(): void;
  cancelSignIn(): void;
  showMessenger(): void;
  // pin: 6 số = lưu mới, "" = xóa, null = giữ PIN cũ và chỉ đổi lựa chọn tự nhập
  setPin(pin: string | null, auto: boolean): Promise<{ ok: boolean }>;
  setDisplayName(name: string): void;
  contacts(): Promise<ContactView[]>;
  searchContacts(query: string): Promise<ContactSearchResult>;
  openSearchContact(id: string): Promise<{ ok: boolean; error?: string }>;
  // Buddy list cuộn tới đáy → quét inbox sâu hơn để hiện thêm người.
  loadMore(): Promise<LoadMoreResult>;
  loadHistory(contactId: string): Promise<LoadMoreResult>;
  groupMembers(contactId: string, cursor?: string): Promise<GroupMembersResult>;
  openGroupMember(contactId: string, memberId: string): Promise<{ ok: boolean; error?: string }>;
  // Ảnh/ âm thanh trong tin (base64) — dùng khi nguồn không tải trực tiếp được.
  attachment(contactId: string, messageId: string, attachmentId: string): Promise<{ kind: "image" | "audio"; mimeType: string; data: string } | { error: string }>;
  openProfile(): void;
  // Mở đúng hội thoại trong một cửa sổ Messenger thật (gọi điện, thả cảm xúc… mà app chưa có)
  openInMessenger(contactId: string): void;
  startCall(contactId: string, kind: CallKind): Promise<{ ok: boolean; error?: string }>;
  onContacts(cb: (c: ContactView[]) => void): () => void;
  // Cửa sổ chat báo đang hiển thị những người nào để main đọc tin định kỳ.
  watch(contactIds: string[]): void;
  // Người dùng đang nhìn hội thoại (cửa sổ chat có focus, đúng tab) → đánh dấu đã xem trên Messenger.
  seen(contactId: string): void;
  conversation(contactId: string): Promise<ConversationView | null>;
  onConversation(cb: (contactId: string, view: ConversationView) => void): () => void;
  send(contactId: string, text: string): Promise<{ ok: boolean; error?: string }>;
  stageFiles(contactId: string, files: File[]): Promise<{ files?: StagedFile[]; error?: string }>;
  stageAudible(contactId: string, audibleId: string): Promise<{ files?: StagedFile[]; error?: string }>;
  discardFiles(ids: string[]): void;
  sendFiles(contactId: string, ids: string[], text: string): Promise<FileSendResult>;
};

declare global {
  interface Window {
    ym: Bridge;
  }
}
