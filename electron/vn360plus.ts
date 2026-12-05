import { randomUUID } from "node:crypto";
import { VN360PLUS_ORIGIN, vnArrivals, vnLatestIds, type VnId, type VnCredentials, type VnCursor, type VnFriend, type VnImageSend, type VnMessage, type VnPerson, type VnSavedSignIn, type VnSend, type VnSession } from "../src/core/vn360plus.ts";
import { sniffImage, VN_IMAGE_MAX } from "../src/core/vn-image.ts";
import type { Vault } from "./vault.ts";

type Token = { token: string; expires_at: string | null };
const FRIENDS_INTERVAL = 5_000;

function validToken(saved?: VnSavedSignIn): Token | undefined {
  if (!saved?.token || (saved.expires_at && Date.parse(saved.expires_at) <= Date.now())) return;
  return { token: saved.token, expires_at: saved.expires_at ?? null };
}

function withoutToken(saved: VnSavedSignIn): VnSavedSignIn {
  return { ...saved, token: undefined, expires_at: undefined };
}

class VnApiError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); }
}

// Origin overrides are for development against the local VN360Plus project.
export function vn360plusOrigin(packaged: boolean, override?: string) {
  if (packaged || !override) return VN360PLUS_ORIGIN;
  const url = new URL(override);
  if (!/^https?:$/.test(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("BUZZ_VN360PLUS_ORIGIN phải là origin loopback khi phát triển.");
  return url.origin;
}

export class Vn360Plus {
  private state: VnSession = { phase: "loading" };
  private saved?: VnSavedSignIn;
  private token?: string;
  private run = 0;
  private timer?: ReturnType<typeof setTimeout>;
  // Mốc tin cuối của từng bạn ở lượt đọc trước; undefined = chưa đọc lượt nào từ lúc đăng nhập.
  private seen?: Map<string, VnId | null>;

  constructor(
    private vault: Vault,
    private origin: string,
    private notify: (state: VnSession) => void,
    private request: typeof fetch = fetch,
    // Có tin đến mới từ một bạn → bật cửa sổ chat với người đó.
    private incoming: (username: string, buzz: boolean) => void = () => {},
  ) {}

  session() { return this.state; }

  async start() {
    const run = this.run;
    const saved = this.vault.read().vn360plus;
    if (saved?.origin !== this.origin) return this.update({ phase: "signedOut" });
    const remember = saved.remember ?? Boolean(saved.token);
    this.saved = { ...saved, remember, autoSignIn: remember && (saved.autoSignIn ?? Boolean(saved.token)) };
    if (!this.saved.autoSignIn || (!validToken(this.saved) && !this.saved.password)) return this.update({ phase: "signedOut" });
    this.update({ phase: "signingIn" });
    await this.connect(run, this.saved, validToken(this.saved));
  }

  async signIn({ login, password, remember, autoSignIn }: VnCredentials) {
    if (this.state.phase !== "signedOut") return;
    const username = login.trim();
    const saved = this.saved;
    const sameUser = username.toLowerCase() === saved?.login?.toLowerCase();
    const previousToken = !password && sameUser ? validToken(saved) : undefined;
    const secret = password || (sameUser ? saved?.password : undefined);
    if (!secret && !previousToken) return this.update({ phase: "signedOut", error: "invalid" });
    const run = ++this.run;
    clearTimeout(this.timer);
    this.update({ phase: "signingIn" });
    const profile = { origin: this.origin, device: saved?.device ?? `Buzz-${randomUUID()}`, login: username, password: secret, remember, autoSignIn: remember && autoSignIn };
    if (!remember && saved?.remember) {
      try { await this.persist(run, { origin: this.origin, device: profile.device }); }
      catch { if (run === this.run) this.update({ phase: "signedOut", error: "storage" }); return; }
    }
    if (run === this.run) await this.connect(run, profile, previousToken);
  }

  cancelSignIn() {
    if (this.state.phase !== "loading" && this.state.phase !== "signingIn") return;
    this.stop();
    this.update({ phase: "signedOut" });
  }

  async signOut() {
    const run = ++this.run;
    clearTimeout(this.timer);
    const token = this.token;
    this.token = undefined;
    const saved = this.saved;
    let storageError = false;
    if (saved) await this.persist(run, withoutToken(saved)).catch(() => { storageError = true; });
    if (run === this.run) this.update({ phase: "signedOut", error: storageError ? "storage" : undefined });
    if (token) await this.api("/token", { method: "DELETE" }, token).catch(() => undefined);
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
  }

  hasFriend(username: string) {
    return this.state.phase === "signedIn" && this.state.friends.some(friend => friend.username === username);
  }

  messages(username: string, cursor: VnCursor) {
    const query = new URLSearchParams();
    if (cursor.before !== undefined) query.set("before", String(cursor.before));
    if (cursor.after !== undefined) query.set("after", String(cursor.after));
    const search = query.size ? `?${query}` : "";
    return this.authorized<VnMessage[]>(`${this.friendPath(username)}/messages${search}`);
  }

  send(username: string, message: VnSend) {
    return this.authorized<VnMessage>(`${this.friendPath(username)}/messages`, { method: "POST", body: JSON.stringify(message) });
  }

  sendImage(username: string, { bytes, client_id }: VnImageSend) {
    const type = sniffImage(new Uint8Array(bytes)) ?? "application/octet-stream";
    const form = new FormData();
    form.set("type", "image");
    form.set("client_id", client_id);
    form.set("image", new Blob([bytes], { type }), `image.${type.slice(6).replace("jpeg", "jpg")}`);
    return this.authorized<VnMessage>(`${this.friendPath(username)}/messages`, { method: "POST", body: form });
  }

  // Ảnh riêng tư: cần mã đăng nhập nên main tải rồi đưa cho cửa sổ dạng data:, mã không rời main.
  image(id: VnId) {
    return this.authorized<string>(`/images/${id}`, undefined, async response => {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const mime = sniffImage(bytes);
      if (!mime || bytes.length > VN_IMAGE_MAX) throw new Error("invalid chat image");
      return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
    });
  }

  async markRead(username: string, upTo: VnId) {
    const result = await this.authorized<{ updated: number }>(`${this.friendPath(username)}/read`, { method: "POST", body: JSON.stringify({ up_to: upTo }) });
    const friend = this.state.phase === "signedIn" && this.state.friends.find(person => person.username === username);
    if (friend && friend.unread && friend.last_message && (friend.last_message.id === upTo || (typeof friend.last_message.id === "number" && typeof upTo === "number" && friend.last_message.id <= upTo)) && result.updated > 0 && this.state.phase === "signedIn")
      this.update({ ...this.state, friends: this.state.friends.map(person => person === friend ? { ...person, unread: 0 } : person) });
    return result;
  }

  private friendPath(username: string) {
    if (!this.hasFriend(username)) throw new Error("not-friend");
    return `/friends/${encodeURIComponent(username)}`;
  }

  private async connect(run: number, profile: VnSavedSignIn, remembered?: Token) {
    let token = remembered;
    let issued = false;
    try {
      let me: VnPerson | undefined;
      if (token) {
        try { me = await this.api<VnPerson>("/me", undefined, token.token); }
        catch (error) {
          if (!(error instanceof VnApiError) || error.status !== 401 || !profile.password) throw error;
          token = undefined;
        }
      }
      if (run !== this.run) return;
      if (!token && profile.login && profile.password) {
        token = await this.api<Token>("/token", { method: "POST", body: JSON.stringify({ login: profile.login, password: profile.password, device: profile.device }) });
        if (!token?.token || typeof token.token !== "string") throw new Error("invalid token response");
        issued = true;
        if (run === this.run) me = await this.api<VnPerson>("/me", undefined, token.token);
      }
      if (run !== this.run) return;
      if (!token || !me) throw new VnApiError(401);
      const saved = profile.remember ? { ...profile, login: profile.login ?? me.username, ...token } : { origin: this.origin, device: profile.device };
      await this.persist(run, saved).catch(() => { throw new Error("storage"); });
      if (run !== this.run) return;
      this.token = token.token;
      this.seen = undefined;
      this.update({ phase: "signedIn", me, friends: [] });
      await this.refreshFriends(run);
    } catch (error) {
      if (run === this.run) {
        let code = this.errorCode(error);
        if (code === "expired" && this.saved?.token === remembered?.token && this.saved)
          await this.persist(run, withoutToken(this.saved)).catch(() => { code = "storage"; });
        if (run === this.run) this.update({ phase: "signedOut", error: code });
      }
    } finally {
      if (issued && token && this.token !== token.token) void this.api("/token", { method: "DELETE" }, token.token).catch(() => undefined);
    }
  }

  private async refreshFriends(run: number) {
    try {
      const friends = await this.authorized<VnFriend[]>("/friends");
      if (run === this.run && this.state.phase === "signedIn") {
        const arrivals = vnArrivals(this.seen, friends);
        this.seen = vnLatestIds(friends);
        this.update({ ...this.state, friends, error: undefined });
        for (const username of arrivals) this.incoming(username, friends.find(f => f.username === username)?.last_message?.type === "buzz");
      }
    } catch (error) {
      if (run === this.run && this.state.phase === "signedIn") this.update({ ...this.state, error: this.errorCode(error) });
    } finally {
      if (run === this.run && this.state.phase === "signedIn")
        this.timer = setTimeout(() => void this.refreshFriends(run), FRIENDS_INTERVAL);
    }
  }

  private async authorized<T>(path: string, options?: RequestInit, read?: (response: Response) => Promise<T>): Promise<T> {
    const token = this.token;
    if (!token) throw new VnApiError(401);
    const run = this.run;
    try {
      const result = await this.api<T>(path, options, token, read);
      if (run !== this.run) throw new Error("stale-session");
      return result;
    } catch (error) {
      if (run === this.run && error instanceof VnApiError && (error.status === 401 || error.status === 403)) {
        const saved = this.saved;
        this.token = undefined;
        clearTimeout(this.timer);
        const expired = ++this.run;
        let storageError = false;
        if (saved) await this.persist(expired, withoutToken(saved)).catch(() => { storageError = true; });
        if (expired === this.run) this.update({ phase: "signedOut", error: storageError ? "storage" : "expired" });
      }
      throw error;
    }
  }

  private async persist(run: number, profile: VnSavedSignIn) {
    await this.vault.mutate(state => {
      if (run === this.run) state.vn360plus = profile;
    });
    if (run === this.run) this.saved = profile;
  }

  private async api<T>(path: string, options?: RequestInit, token?: string, read?: (response: Response) => Promise<T>): Promise<T> {
    const form = options?.body instanceof FormData;
    const response = await this.request(`${this.origin}/api/chat${path}`, {
      ...options,
      redirect: "error",
      headers: { Accept: "application/json", ...(options?.body && !form ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(form || read ? 60_000 : 10_000),
    });
    if (!response.ok) throw new VnApiError(response.status);
    if (read) return read(response);
    const result = await response.json() as { data: T };
    if (!result || !("data" in result)) throw new Error("invalid chat response");
    return result.data;
  }

  private errorCode(error: unknown) {
    if (error instanceof Error && error.message === "storage") return "storage";
    if (error instanceof VnApiError) {
      if (error.status === 401 || error.status === 403) return "expired";
      if (error.status === 422) return "invalid";
      if (error.status === 429) return "rateLimited";
    }
    return "unavailable";
  }

  private update(state: VnSession) {
    if (this.saved?.remember) state = { ...state, preferences: {
      username: this.saved.login ?? "",
      remember: true,
      autoSignIn: this.saved.autoSignIn === true,
      hasSavedSignIn: Boolean(this.saved.password || validToken(this.saved)),
    } };
    if (JSON.stringify(this.state) === JSON.stringify(state)) return;
    this.state = state;
    this.notify(state);
  }
}
