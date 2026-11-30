import { session, shell, WebContentsView, type BrowserWindow } from "electron";
import { allowsWebChatSignInRedirect, allowsWebChatUrl, CHAT_PROVIDERS, type WebChatBounds, type WebChatProvider, type WebChatStatus } from "../src/core/chat-providers.ts";
import type { WebChatInbox } from "../src/core/types.ts";
import { zaloInboxProbe, ZALO_ROWS } from "./zalo-inbox.ts";

export class WebChatWindow {
  private readonly view: WebContentsView;
  private readonly url: string;
  private started = false;
  private inboxReady = false;
  private pendingContactId?: string;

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
      webPreferences: { session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false },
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

  private update(status: WebChatStatus) {
    if (this.window.isDestroyed()) return;
    this.view.setVisible(status === "ready");
    this.window.webContents.send("web-chat:status", status);
  }
}
