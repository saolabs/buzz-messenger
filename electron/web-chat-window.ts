import { session, shell, WebContentsView, type BrowserWindow } from "electron";
import { allowsWebChatSignInRedirect, allowsWebChatUrl, CHAT_PROVIDERS, type WebChatBounds, type WebChatProvider, type WebChatStatus } from "../src/core/chat-providers.ts";
import type { WebChatInbox } from "../src/core/types.ts";
import { zaloInboxProbe, ZALO_ROWS } from "./zalo-inbox.ts";
import { composerProbe, focusProbe, thumbnailProbe, threadProbe } from "./zalo-thread.ts";
import type { ZaloSendResult, ZaloThread, ZaloThreadView } from "../src/core/zalo.ts";

export class WebChatWindow {
  private readonly view: WebContentsView;
  private readonly url: string;
  private started = false;
  private inboxReady = false;
  private pendingContactId?: string;
  private watch = 0;
  private sending = false;
  private thread?: ZaloThread;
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
      this.inboxReady = false;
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
          const snapshot = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: zaloInboxProbe(previous) }]);
          if (typeof snapshot !== "string" || documentId !== currentDocument || window.isDestroyed()) return;
          previous = snapshot;
          this.inboxReady = true;
          onConnection(true, false, JSON.parse(snapshot) as WebChatInbox);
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
    wc.on("render-process-gone", () => this.update("failed"));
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

  load() {
    this.started = true;
    this.update("loading");
    void this.view.webContents.loadURL(this.url).catch(() => undefined);
  }

  openInBrowser() {
    void shell.openExternal(this.url).catch(() => undefined);
  }

  openContact(id: string) {
    if (!this.inboxReady) {
      this.pendingContactId = id;
      return;
    }
    const wc = this.view.webContents;
    void wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `{
      const row = Array.from(document.querySelectorAll(${JSON.stringify(ZALO_ROWS)})).find(row => row.getAttribute('anim-data-id') === ${JSON.stringify(id)});
      row?.querySelector('.conv-item')?.click();
    }` }]).catch(() => undefined);
  }

  /** Mở hội thoại `id` trên trang Zalo và báo mỗi khi nội dung đổi, cho tới khi mở hội thoại khác hoặc đóng. */
  async watchThread(id: string, onChange: (view: ZaloThreadView) => void) {
    const current = ++this.watch;
    const wc = this.view.webContents;
    this.thread = undefined;
    this.openContact(id);
    let previous = "";
    while (current === this.watch && !wc.isDestroyed()) {
      // Trang chưa tải xong hoặc vừa chuyển trang: chờ rồi mở lại.
      const snapshot: unknown = this.inboxReady ? await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: threadProbe(previous, id) }]).catch(() => null) : null;
      if (current !== this.watch) return;
      if (typeof snapshot === "string") {
        previous = snapshot;
        this.thread = JSON.parse(snapshot) as ZaloThread;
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

  private withThumbnails(thread: ZaloThread): ZaloThread {
    // Địa chỉ blob: chỉ có nghĩa trong trang Zalo nên không đưa sang giao diện.
    return { ...thread, messages: thread.messages.map(({ photo, ...message }) =>
      photo && this.thumbnails.get(photo) ? { ...message, image: this.thumbnails.get(photo) } : message) };
  }

  private async loadThumbnails(current: number, thread: ZaloThread, onChange: (view: ZaloThreadView) => void) {
    const wc = this.view.webContents;
    const missing = thread.messages.flatMap(message => message.photo && !this.thumbnails.has(message.photo) ? [message.photo] : []).slice(-12);
    for (const src of missing) {
      this.thumbnails.set(src, "");
      const thumb = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: thumbnailProbe(src) }]).catch(() => "");
      if (current !== this.watch || wc.isDestroyed()) return;
      if (typeof thumb === "string" && thumb) this.thumbnails.set(src, thumb); else this.thumbnails.delete(src);
    }
    if (missing.length && current === this.watch && this.thread) onChange({ thread: this.withThumbnails(this.thread) });
  }

  /** Thôi theo dõi. Tải lại trang để Zalo không tự đánh dấu đã đọc tin đến sau khi cửa sổ chat đã đóng. */
  closeThread() {
    this.watch++;
    this.thread = undefined;
    this.thumbnails.clear();
    if (!this.view.webContents.isDestroyed()) this.load();
  }

  async send(id: string, text: string): Promise<ZaloSendResult> {
    const wc = this.view.webContents;
    if (this.sending || this.thread?.id !== id || wc.isDestroyed()) return { ok: false, error: "unavailable" };
    this.sending = true;
    const composer = async () => await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: composerProbe(id) }]) as { text: string; x: number; y: number; focused: boolean } | null;
    const compact = (value: string) => value.replace(/[\s\u200b]/g, "");
    const pause = () => new Promise(resolve => setTimeout(resolve, 100));
    let submitted = false;
    try {
      const empty = await composer();
      if (!empty) return { ok: false, error: "unavailable" };
      // Đang có chữ gõ dở trên trang Zalo: không đè lên.
      if (compact(empty.text)) return { ok: false, error: "draft" };
      if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
      // Lệnh nào treo (cửa sổ ẩn không phản hồi) thì dừng hẳn thay vì chờ mãi.
      const command = (method: string, params: object) => Promise.race([wc.debugger.sendCommand(method, params),
        new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("timeout")), 5000))]);
      await command("Emulation.setFocusEmulationEnabled", { enabled: true });
      await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: focusProbe }]);
      await pause();
      if (!(await composer())?.focused) {
        for (const type of ["mousePressed", "mouseReleased"]) await command("Input.dispatchMouseEvent", { type, x: empty.x, y: empty.y, button: "left", clickCount: 1 });
        await pause();
      }
      const lines = text.split("\n");
      for (const [index, line] of lines.entries()) {
        // Shift+Enter xuống dòng; Enter trơn sẽ gửi mất nửa tin.
        if (index) for (const type of ["keyDown", "keyUp"]) await command("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8, ...(type === "keyDown" ? { text: "\r" } : {}) });
        if (line) await command("Input.insertText", { text: line });
      }
      await pause();
      const typed = await composer();
      if (!typed || compact(typed.text) !== compact(text)) return { ok: false, error: "unavailable" };
      const before = new Set(this.thread?.messages.map(message => message.id));
      submitted = true;
      for (const type of ["keyDown", "keyUp"]) await command("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
      for (let attempt = 0; attempt < 80; attempt++) {
        await pause();
        const thread = this.thread as ZaloThread | undefined;
        if (thread?.id === id && thread.messages.some(message => message.mine && !before.has(message.id)) && !compact((await composer())?.text ?? "x")) return { ok: true };
      }
      return { ok: false, error: "unconfirmed" };
    } catch {
      return { ok: false, error: submitted ? "unconfirmed" : "unavailable" };
    } finally {
      this.sending = false;
      if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach();
    }
  }

  private update(status: WebChatStatus) {
    if (this.window.isDestroyed()) return;
    this.view.setVisible(status === "ready");
    this.window.webContents.send("web-chat:status", status);
  }
}
