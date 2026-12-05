import { session, shell, WebContentsView, type BrowserWindow } from "electron";
import { allowsWebChatSignInRedirect, allowsWebChatUrl, CHAT_PROVIDERS, type WebChatBounds, type WebChatProvider, type WebChatStatus } from "../src/core/chat-providers.ts";
import type { WebChatInbox } from "../src/core/types.ts";
import { zaloInboxProbe, zaloOpenRowProbe } from "./zalo-inbox.ts";
import { zaloAddContactProbe } from "./zalo-add-contact.ts";
import { audioProbe, composerProbe, downloadProbe, focusProbe, readThreadProbe, submitGuardProbe, thumbnailProbe, threadProbe, type ComposerState, type ZaloPageThread } from "./zalo-thread.ts";
import { normalizeZaloText, zaloText, type ZaloAddContactResult, type ZaloSendResult, type ZaloThread, type ZaloThreadView } from "../src/core/zalo.ts";

export class WebChatWindow {
  private readonly view: WebContentsView;
  private readonly url: string;
  private started = false;
  private inboxReady = false;
  private pendingContactId?: string;
  private watch = 0;
  private shownForTakeover = false;
  private revealedForLogin = false;
  // Mỗi lần trang Zalo chuyển tài liệu (tải lại, đăng nhập lại) tăng một bậc và đánh thức các lượt đọc đang chờ.
  private docVersion = 0;
  private docWaiters = new Set<() => void>();
  private sending = false;
  private thread?: ZaloPageThread;
  private readonly thumbnails = new Map<string, string>();

  static profile(provider: WebChatProvider) {
    return session.fromPartition(`persist:buzz-web-chat-${provider}`);
  }

  constructor(readonly window: BrowserWindow, provider: WebChatProvider, onConnection: (connected: boolean, completedSignIn: boolean, inbox?: WebChatInbox) => void) {
    const config = CHAT_PROVIDERS[provider];
    this.url = config.web.url;
    window.setTitle(config.label);

    const profile = WebChatWindow.profile(provider);
    profile.setPermissionCheckHandler(() => false);
    profile.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    this.view = new WebContentsView({
      // Cửa sổ thường ẩn khi đang chat trong Buzz!: không cho Chromium làm chậm trang.
      webPreferences: { session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const wc = this.view.webContents;
    this.view.setVisible(false);
    window.contentView.addChildView(this.view);

    let completingSignIn = false;
    let documentId = 0;
    const chatOrigin = new URL(this.url).origin;
    wc.on("did-start-navigation", (event) => {
      if (event.isMainFrame && !event.isSameDocument) completingSignIn = false;
    });
    wc.on("will-navigate", (event) => {
      if (!allowsWebChatUrl(provider, event.url)) event.preventDefault();
    });
    wc.on("will-redirect", (event) => {
      if (allowsWebChatUrl(provider, event.url)) return;
      // Zalo completes QR sign-in through dedicated HTTPS redirects before returning to chat.
      if (event.isMainFrame && allowsWebChatSignInRedirect(provider, wc.getURL(), event.url)) {
        completingSignIn = true;
        return;
      }
      event.preventDefault();
    });
    wc.on("did-navigate", (_event, url, httpStatusCode) => {
      documentId++;
      this.docVersion++;
      for (const wake of this.docWaiters) wake();
      this.docWaiters.clear();
      this.inboxReady = false;
      if (this.started) this.revealForLogin();
      const origin = new URL(url).origin;
      const signInSucceeded = completingSignIn && httpStatusCode >= 200 && httpStatusCode < 300 && origin === chatOrigin;
      completingSignIn = false;
      if (signInSucceeded && !window.isDestroyed()) {
        onConnection(true, true);
      } else if (origin === config.web.signInOrigin) {
        onConnection(false, false);
      }
    });
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("did-finish-load", () => {
      const url = wc.getURL();
      if (!allowsWebChatUrl(provider, url)) return;
      this.update("ready");
      if (new URL(url).origin !== chatOrigin) return;
      const currentDocument = documentId;
      const watchInbox = async () => {
        let previous = "";
        while (documentId === currentDocument && !window.isDestroyed()) {
          const snapshot = await this.untilDocumentChanges(wc.executeJavaScriptInIsolatedWorld(1001, [{ code: zaloInboxProbe(previous) }]));
          if (documentId !== currentDocument || window.isDestroyed()) return;
          // Chưa đọc được inbox (Zalo đang đòi kích hoạt lại, đang tải): chờ rồi thử lại thay vì bỏ vòng theo dõi vĩnh viễn.
          if (typeof snapshot !== "string") {
            await new Promise(resolve => setTimeout(resolve, 2000));
            continue;
          }
          previous = snapshot;
          const inbox = JSON.parse(snapshot) as WebChatInbox & { takeover?: boolean };
          if (inbox.takeover) {
            // Zalo đòi kích hoạt lại phiên: đưa cửa sổ Zalo lên để người dùng tự bấm "Kích hoạt".
            this.inboxReady = false;
            if (this.revealedForLogin) {
              this.revealedForLogin = false;
              this.shownForTakeover = true;
              window.setIgnoreMouseEvents(false);
              window.setOpacity(1);
            } else if (!window.isVisible()) { this.shownForTakeover = true; window.showInactive(); }
            this.view.setVisible(true);
            continue;
          }
          if (this.shownForTakeover) { this.shownForTakeover = false; window.hide(); }
          this.concealAfterLogin();
          this.inboxReady = true;
          onConnection(true, false, inbox);
          const pending = this.pendingContactId;
          this.pendingContactId = undefined;
          if (pending) this.openContact(pending);
        }
      };
      void watchInbox().catch(() => undefined);
    });
    wc.on("did-fail-load", (_event, code, _description, _url, mainFrame) => {
      if (mainFrame && code !== -3) this.update("failed");
    });
    wc.on("render-process-gone", () => {
      this.docVersion++;
      for (const wake of this.docWaiters) wake();
      this.docWaiters.clear();
      this.update("failed");
    });
    window.once("closed", () => { if (!wc.isDestroyed()) wc.close(); });
  }

  layout(bounds: WebChatBounds) {
    const zoom = this.window.webContents.getZoomFactor();
    const [width, height] = this.window.getContentSize();
    const x = Math.min(width, Math.max(0, Math.ceil(bounds.x * zoom)));
    const y = Math.min(height, Math.max(0, Math.ceil(bounds.y * zoom)));
    const right = Math.min(width, Math.floor((bounds.x + bounds.width) * zoom));
    const bottom = Math.min(height, Math.floor((bounds.y + bounds.height) * zoom));
    this.view.setBounds({ x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) });
    if (!this.started && right > x && bottom > y) this.load();
  }

  // Zalo Web chỉ hoàn tất đăng nhập khi trang đang hiển thị: cửa sổ ẩn bị kẹt ở "Đang đăng nhập..." sau mỗi lần tải lại.
  // Giữ trang hiển thị bằng cửa sổ trong suốt, không nhận chuột, không giành focus; ẩn lại khi đã có danh sách chat.
  private revealForLogin() {
    if (this.window.isDestroyed() || this.window.isVisible()) return;
    this.revealedForLogin = true;
    this.window.setOpacity(0);
    this.window.setIgnoreMouseEvents(true);
    this.window.showInactive();
    this.view.setVisible(true);
  }

  private concealAfterLogin() {
    if (!this.revealedForLogin || this.window.isDestroyed()) return;
    this.revealedForLogin = false;
    this.window.hide();
    this.window.setIgnoreMouseEvents(false);
    this.window.setOpacity(1);
  }

  load() {
    this.started = true;
    this.update("loading");
    this.revealForLogin();
    void this.view.webContents.loadURL(this.url).catch(() => undefined);
  }

  openInBrowser() {
    void shell.openExternal(this.url).catch(() => undefined);
  }

  async addContact(phone: string): Promise<ZaloAddContactResult> {
    const wc = this.view.webContents;
    if (!this.inboxReady || wc.isDestroyed() || !wc.getURL().startsWith(this.url)) return "unavailable";
    return wc.executeJavaScriptInIsolatedWorld(1001, [{ code: zaloAddContactProbe(phone) }]).catch(() => "unavailable");
  }

  openContact(id: string) {
    if (!this.inboxReady) {
      this.pendingContactId = id;
      return;
    }
    const wc = this.view.webContents;
    void wc.executeJavaScriptInIsolatedWorld(1001, [{ code: zaloOpenRowProbe(id) }]).catch(() => undefined);
  }

  /** Mở hội thoại `id` trên trang Zalo và báo mỗi khi nội dung đổi, cho tới khi mở hội thoại khác hoặc đóng. */
  async watchThread(id: string, onChange: (view: ZaloThreadView) => void) {
    const current = ++this.watch;
    const wc = this.view.webContents;
    this.thread = undefined;
    this.thumbnails.clear();
    this.openContact(id);
    let previous = "";
    while (current === this.watch && !wc.isDestroyed()) {
      // Trang chưa tải xong hoặc vừa chuyển trang: chờ rồi mở lại.
      const snapshot: unknown = this.inboxReady ? await this.untilDocumentChanges(wc.executeJavaScriptInIsolatedWorld(1001, [{ code: threadProbe(previous, id) }]).catch(() => null)) : null;
      if (current !== this.watch) return;
      if (typeof snapshot === "string") {
        previous = snapshot;
        this.thread = JSON.parse(snapshot) as ZaloPageThread;
        onChange({ thread: this.withThumbnails(this.thread) });
        void this.loadThumbnails(current, this.thread, onChange);
        continue;
      }
      previous = "";
      this.thread = undefined;
      onChange({ error: "unavailable" });
      await new Promise(resolve => setTimeout(resolve, 3000));
      if (current === this.watch && !wc.isDestroyed()) this.openContact(id);
    }
  }

  // Lệnh đọc chạy trong tài liệu cũ không bao giờ trả về sau khi trang tải lại: bỏ chờ khi tài liệu đổi để vòng theo dõi mở lại hội thoại.
  private untilDocumentChanges<T>(task: Promise<T>): Promise<T | null> {
    const version = this.docVersion;
    let wake!: () => void;
    const changed = new Promise<null>(resolve => {
      wake = () => resolve(null);
      if (this.docVersion !== version) resolve(null);
      else this.docWaiters.add(wake);
    });
    return Promise.race([task, changed]).finally(() => this.docWaiters.delete(wake));
  }

  private withThumbnails(thread: ZaloPageThread): ZaloThread {
    return { ...thread, messages: thread.messages.map(({ photoSources, audioSource: _audio, ...message }) => {
      const images = photoSources?.flatMap(source => {
        const image = source.startsWith("blob:") ? this.thumbnails.get(source) : source;
        return image ? [image] : [];
      });
      return images?.length ? { ...message, images } : message;
    }) };
  }

  private async loadThumbnails(current: number, thread: ZaloPageThread, onChange: (view: ZaloThreadView) => void) {
    const wc = this.view.webContents;
    const sources = new Set(thread.messages.flatMap(message => message.photoSources?.filter(src => src.startsWith("blob:")) ?? []));
    for (const src of this.thumbnails.keys()) if (!sources.has(src)) this.thumbnails.delete(src);
    const missing = [...sources].filter(src => !this.thumbnails.has(src));
    for (const src of missing) this.thumbnails.set(src, "");
    const notify = () => { if (current === this.watch && this.thread) onChange({ thread: this.withThumbnails(this.thread) }); };
    for (const [index, src] of missing.entries()) {
      if (current !== this.watch || wc.isDestroyed()) return;
      if (!this.thumbnails.has(src)) continue;
      const thumb = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: thumbnailProbe(src) }]).catch(() => "");
      if (current !== this.watch || wc.isDestroyed()) return;
      if (this.thumbnails.has(src) && typeof thumb === "string" && thumb) this.thumbnails.set(src, thumb);
      if ((index + 1) % 4 === 0 || index === missing.length - 1) notify();
    }
  }

  async audio(id: string, messageId: string): Promise<string | undefined> {
    const wc = this.view.webContents;
    if (this.thread?.id !== id || wc.isDestroyed()) return;
    const current = this.watch;
    const data: unknown = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: audioProbe(id, messageId) }]).catch(() => undefined);
    if (current === this.watch && typeof data === "string" && data.startsWith("data:audio/")) return data;
  }

  async downloadFile(id: string, messageId: string): Promise<boolean> {
    const wc = this.view.webContents;
    if (this.thread?.id !== id || wc.isDestroyed()) return false;
    return true === await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: downloadProbe(id, messageId) }]).catch(() => false);
  }

  /** Thôi theo dõi. Tải lại trang để Zalo không tự đánh dấu đã đọc tin đến sau khi cửa sổ chat đã đóng. */
  closeThread() {
    this.watch++;
    this.pendingContactId = undefined;
    this.thread = undefined;
    this.thumbnails.clear();
    if (!this.view.webContents.isDestroyed()) this.load();
  }

  async send(id: string, text: string): Promise<ZaloSendResult> {
    const wc = this.view.webContents;
    if (this.sending || this.thread?.id !== id || wc.isDestroyed()) return { ok: false, error: "unavailable" };
    this.sending = true;
    const current = this.watch;
    const probe = <T,>(code: string): Promise<T> => wc.executeJavaScriptInIsolatedWorld(1001, [{ code }]);
    const composer = () => probe<ComposerState | null>(composerProbe(id));
    const expected = normalizeZaloText(text);
    const pause = () => new Promise(resolve => setTimeout(resolve, 100));
    let submitted = false;
    let attached = false;
    const command = async (method: string, params: object) => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([wc.debugger.sendCommand(method, params),
          new Promise<never>((_resolve, reject) => { deadline = setTimeout(() => reject(new Error("timeout")), 5000); })]);
      } finally { clearTimeout(deadline); }
    };
    const enter = async (modifiers: number) => {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers };
      await command("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r" });
      await command("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
    };
    try {
      const empty = await composer();
      if (!empty || current !== this.watch || wc.debugger.isAttached()) return { ok: false, error: "unavailable" };
      // Đang có chữ gõ dở trên trang Zalo: không đè lên.
      if (normalizeZaloText(empty.text).replace(/\u200b/g, "")) return { ok: false, error: "draft" };
      wc.debugger.attach("1.3");
      attached = true;
      await command("Emulation.setFocusEmulationEnabled", { enabled: true });
      await probe(focusProbe(id));
      const target = await composer();
      if (!target || current !== this.watch) return { ok: false, error: "unavailable" };
      if (!target.focused && target.point) {
        for (const type of ["mousePressed", "mouseReleased"]) await command("Input.dispatchMouseEvent", { type, ...target.point, button: "left", clickCount: 1 });
      }
      const focused = await composer();
      if (!focused?.focused || current !== this.watch) return { ok: false, error: "unavailable" };
      if (normalizeZaloText(focused.text).replace(/\u200b/g, "")) return { ok: false, error: "draft" };
      for (const [index, line] of expected.split("\n").entries()) {
        if (current !== this.watch || !(await composer())?.focused) return { ok: false, error: "unavailable" };
        // Zalo dùng Shift+Enter để chèn ngắt dòng trong cùng một tin.
        if (index) await enter(8);
        if (line) await command("Input.insertText", { text: line });
      }
      const snapshot = await probe<ZaloThread | null>(readThreadProbe(id));
      if (!snapshot || current !== this.watch || !await probe<boolean>(submitGuardProbe(id, expected)) || current !== this.watch) {
        return { ok: false, error: "unavailable" };
      }
      const before = new Set(snapshot.messages.map(message => message.id));
      submitted = true;
      await enter(0);
      for (let attempt = 0; attempt < 80 && current === this.watch; attempt++) {
        await pause();
        const thread = this.thread as ZaloThread | undefined;
        if (thread?.id === id && thread.messages.some(message => message.mine && !before.has(message.id)
          && (normalizeZaloText(message.text) === expected || normalizeZaloText(zaloText(message.text)) === expected))) return { ok: true };
      }
      return { ok: false, error: "unconfirmed" };
    } catch {
      return { ok: false, error: submitted ? "unconfirmed" : "unavailable" };
    } finally {
      this.sending = false;
      if (attached && !wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach();
    }
  }

  private update(status: WebChatStatus) {
    if (this.window.isDestroyed()) return;
    this.view.setVisible(status === "ready");
    this.window.webContents.send("web-chat:status", status);
  }
}
