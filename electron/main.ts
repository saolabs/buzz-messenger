import { app, BrowserWindow, ipcMain, Menu, nativeImage, protocol, screen, shell } from "electron";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { TEXT_SIZES, ZOOMS, type ContactView, type ConversationView, type SessionView, type SignIn, type WebChatInbox } from "../src/core/types.ts";
import { MessengerService } from "./messenger-service.ts";
import { Vault } from "./vault.ts";
import { runStartupSmoke } from "./startup-smoke.ts";
import { Uploads } from "./uploads.ts";
import { AUDIBLES } from "../src/core/uploads.ts";
import { refuseImage } from "../src/core/vn-image.ts";
import { showAboutWindow } from "./about.ts";
import { CHAT_PROVIDER_IDS, CHAT_PROVIDERS, isWebChatProvider, type WebChatBounds, type WebChatProvider } from "../src/core/chat-providers.ts";
import { WebChatWindow } from "./web-chat-window.ts";
import { normalizeZaloPhone, zaloArrivals, type ZaloAddContactResult, type ZaloSendResult, type ZaloThreadView } from "../src/core/zalo.ts";
import { Vn360Plus, vn360plusOrigin } from "./vn360plus.ts";
import type { VnCredentials, VnCursor, VnId, VnImageSend, VnSend, VnSession } from "../src/core/vn360plus.ts";

// Smoke runs use an isolated profile and never start the Messenger service.
const smokeTest = process.argv.includes("--smoke-test");
if (smokeTest) {
  const profile = process.env.BUZZ_SMOKE_USER_DATA;
  if (!profile || !isAbsolute(profile)) throw new Error("Smoke test requires an absolute BUZZ_SMOKE_USER_DATA path.");
  app.setPath("userData", profile);
}

// Tài nguyên runtime nằm trong resources/ym; electron-builder copy cùng bộ này ra ngoài app.asar.
const ROOT = app.isPackaged ? join(process.resourcesPath, "ym") : join(app.getAppPath(), "resources/ym");
const SKINS = join(ROOT, "skins");
// Skin khác chỉ ghi đè một phần lên bộ ảnh nền Default. Riêng "Default" của Y!M 10 thực tế là giao diện tím
// (preview trùng Purple, thư mục Default thiếu khung cửa sổ; nút trong Default là trắng-xanh khác ảnh chụp gốc)
// → Default đọc Purple trước rồi mới tới ảnh nền.
const chainOf = (skin: string) => (skin === "Default" ? ["Purple", "Default"] : [skin, "Default", "Purple"]);
const SETTINGS = join(app.getPath("userData"), "settings.json");
const SECURE_DIRECTORY = join(app.getPath("userData"), "secure");

type Settings = { skin: string; lang: string; zoom: number; textSize: number; tabbed: boolean; webChatSessions?: WebChatProvider[] };
// zoom: Y!M gốc thiết kế cho màn hình 96dpi (chữ 11px) — nhỏ so với app hiện nay, nên mặc định phóng 125%.
// Hệ số này nhân thêm vào scale của hệ điều hành (Electron đã tự xử lý 125–200% của Win/Mac).
const DEFAULTS: Settings = { skin: "Purple", lang: "en", zoom: 1.25, textSize: 0.92, tabbed: false };
const settings: Settings = (() => {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(SETTINGS, "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
})();

protocol.registerSchemesAsPrivileged([
  { scheme: "ymres", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// ymres://skin/<Skin>/<file>?n=<số trạng thái>&i=<trạng thái>&y=&h=  → PNG đã cắt đúng trạng thái
// ymres://media/<file>                                                → file gốc (gif động, wav, xml)
const MIME: Record<string, string> = { png: "image/png", gif: "image/gif", bmp: "image/bmp", wav: "audio/wav", xml: "text/xml", svg: "image/svg+xml" };
const cropCache = new Map<string, Buffer>();
function serve(request: Request): Response {
  const url = new URL(request.url);
  const parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  let file: string | undefined;
  if (url.host === "media") file = join(ROOT, "Media", ...parts);
  if (url.host === "skin") {
    const [skin, ...rest] = parts;
    file = chainOf(skin).map((s) => join(SKINS, s, ...rest)).find(existsSync);
  }
  if (!file || !file.startsWith(ROOT) || !existsSync(file)) return new Response("not found", { status: 404 });
  const n = Number(url.searchParams.get("n") ?? 1);
  if (n === 1 && !url.searchParams.has("h")) {
    // Renderer (http://localhost khi dev) fetch emoticons.xml → cần header CORS.
    const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
    return new Response(new Uint8Array(readFileSync(file)), {
      headers: { "content-type": MIME[ext] ?? "application/octet-stream", "access-control-allow-origin": "*" },
    });
  }

  const key = file + url.search;
  let png = cropCache.get(key);
  if (!png) {
    const img = nativeImage.createFromPath(file);
    const { width, height } = img.getSize();
    const stateH = Math.floor(height / n);
    const y = stateH * Number(url.searchParams.get("i") ?? 0) + Number(url.searchParams.get("y") ?? 0);
    png = img.crop({ x: 0, y, width, height: Number(url.searchParams.get("h") ?? stateH) }).toPNG();
    cropCache.set(key, png);
  }
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
}

function load(win: BrowserWindow, view: string) {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${view}`);
  else win.loadFile(join(__dirname, "../renderer/index.html"), { hash: view });
}

// Kích thước cửa sổ ở zoom 100%: rộng, cao, rộng tối thiểu, cao tối thiểu.
const BASE_SIZE = {
  buddy: [300, 640, 230, 400],
  messenger: [400, 540, 300, 440],
  im: [540, 500, 380, 330],
  webChat: [1080, 690, 720, 490],
  zaloAddContact: [345, 220, 300, 200],
} as const;
type View = keyof typeof BASE_SIZE;
const views = new Map<BrowserWindow, View>();

function scaledSize(view: View, zoom: number) {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  const [w, h, mw, mh] = BASE_SIZE[view].map((v) => Math.round(v * zoom));
  return { width: Math.min(w, sw), height: Math.min(h, sh), minWidth: Math.min(mw, sw), minHeight: Math.min(mh, sh) };
}

// Icon "B!" (scripts/brand_logo.py + render-icon.mjs); bản đóng gói electron-builder tự gắn icon riêng từng hệ điều hành.
const ICON = join(ROOT, "icon.png");

function createWindow(view: View, inactive = false, route: string = view, showOnReady = true, parent?: BrowserWindow) {
  const size = scaledSize(view, settings.zoom);
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    ...size,
    ...(view === "buddy" ? { x: area.x + area.width - size.width, y: area.y + Math.round((area.height - size.height) / 2) } : {}),
    ...(existsSync(ICON) ? { icon: ICON } : {}),
    frame: false,
    ...(parent && { parent, minimizable: false, maximizable: false }),
    backgroundColor: "#f9f9f2",
    show: false,
    webPreferences: { preload: join(__dirname, "../preload/preload.js"), sandbox: true, zoomFactor: settings.zoom },
  });
  views.set(win, view);
  win.on("closed", () => views.delete(win));
  if (showOnReady) win.once("ready-to-show", () => (inactive ? win.showInactive() : win.show()));
  load(win, route);
  return win;
}

// Đổi zoom: phóng nội dung và co giãn cửa sổ theo cùng tỉ lệ, giữ nguyên kích thước người dùng đã kéo.
function applyZoom(from: number, to: number) {
  for (const [win, view] of views) {
    const { minWidth, minHeight } = scaledSize(view, to);
    const [w, h] = win.getSize();
    win.setMinimumSize(minWidth, minHeight);
    if (!win.isMaximized() && !win.isFullScreen()) {
      const { width: sw, height: sh } = screen.getDisplayMatching(win.getBounds()).workAreaSize;
      win.setSize(Math.min(Math.round((w * to) / from), sw), Math.min(Math.round((h * to) / from), sh));
    }
    win.webContents.setZoomFactor(to);
  }
}

let buddyWin: BrowserWindow | null = null;
let messengerWin: BrowserWindow | null = null;
let zaloAddContactWin: BrowserWindow | undefined;
let messengerStartup: Promise<void> | undefined;
let restoringProviders = !smokeTest;
const webChats = new Map<WebChatProvider, WebChatWindow>();
const connectedWebChats = new Map<WebChatProvider, WebChatInbox>();
function openZaloAddContactWindow(parent: BrowserWindow) {
  if (zaloAddContactWin && !zaloAddContactWin.isDestroyed()) {
    if (zaloAddContactWin.isMinimized()) zaloAddContactWin.restore();
    zaloAddContactWin.show();
    zaloAddContactWin.focus();
    return;
  }
  const win = createWindow("zaloAddContact", false, "zaloAddContact", true, parent);
  zaloAddContactWin = win;
  win.setTitle(settings.lang === "vi" ? "Thêm liên hệ Zalo" : "Add Zalo contact");
  const { x, y, width, height } = parent.getBounds();
  const [w, h] = win.getSize();
  const area = screen.getDisplayMatching(parent.getBounds()).workArea;
  win.setPosition(
    Math.max(area.x, Math.min(Math.round(x + (width - w) / 2), area.x + area.width - w)),
    Math.max(area.y, Math.min(Math.round(y + (height - h) / 2), area.y + area.height - h)),
  );
  win.once("closed", () => { if (zaloAddContactWin === win) zaloAddContactWin = undefined; });
}
const vnChats = new Map<string, BrowserWindow>();

function showHome() {
  if (!buddyWin || buddyWin.isDestroyed()) return;
  if (buddyWin.isMinimized()) buddyWin.restore();
  buddyWin.show();
  buddyWin.focus();
}

function openMessengerWindow() {
  if (messengerWin && !messengerWin.isDestroyed()) {
    if (messengerWin.isMinimized()) messengerWin.restore();
    messengerWin.show();
    messengerWin.focus();
    return;
  }
  const win = createWindow("messenger");
  messengerWin = win;
  win.setTitle("Messenger");
  win.once("closed", () => {
    messengerWin = null;
    if (service?.sessionView().phase === "signingIn") void service.cancelSignIn().catch(() => undefined);
  });
  win.once("ready-to-show", () => setImmediate(() => {
    if (!buddyWin || buddyWin.isDestroyed() || win.isDestroyed()) return;
    void startMessenger(buddyWin);
  }));
}

// Cửa sổ chat bật vì có tin đến (focus=false): hiện nhưng không cướp focus, nháy thanh tác vụ (như cửa sổ Messenger).
function flashIncoming(win: BrowserWindow, created: boolean) {
  if (!created) {
    if (!win.isFocused()) win.flashFrame(true);
    return;
  }
  win.once("ready-to-show", () => { if (!win.isDestroyed() && !win.isFocused()) win.flashFrame(true); });
}

// woken: bật vì tin đến. focus=true + woken = BUZZ → đưa cửa sổ lên trước và giành focus.
function openVnChat(username: string, focus = true, woken = false) {
  const existing = vnChats.get(username);
  if (existing && !existing.isDestroyed()) {
    if (!focus) return flashIncoming(existing, false);
    if (existing.isMinimized()) existing.restore();
    existing.show();
    existing.focus();
    return;
  }
  const win = createWindow("im", !focus, `vnChat/${encodeURIComponent(username)}${woken ? "/incoming" : ""}`);
  win.setTitle("VN360Plus");
  if (woken && !focus) flashIncoming(win, true);
  vnChats.set(username, win);
  win.once("closed", () => { if (vnChats.get(username) === win) vnChats.delete(username); });
}

// Nhiều cửa sổ Buzz! dùng chung phiên Zalo Web. Chỉ hội thoại được chọn cập nhật trực tiếp.
type ZaloChatWindow = { win: BrowserWindow; id: string; view: ZaloThreadView };
type ZaloSelection = {
  chat: ZaloChatWindow;
  web: WebChatWindow;
  live: boolean;
  ready: Promise<boolean>;
  resolve: (ready: boolean) => void;
};
const zaloChats = new Map<number, ZaloChatWindow>();
let activeZalo: ZaloSelection | undefined;
let pendingZaloFocus: ZaloChatWindow | undefined;
let zaloActionInProgress = false;
// Danh sách hội thoại Zalo ở lượt inbox trước, để nhận ra tin đến mới.
let zaloInboxSeen: ContactView[] | undefined;

function selectZaloChat(chat: ZaloChatWindow) {
  if (chat.win.isDestroyed()) return;
  openWebChat("zalo", false);
  const web = webChats.get("zalo")!;
  if (activeZalo?.chat === chat && activeZalo.web === web) return activeZalo;
  activeZalo?.resolve(false);
  let resolve!: (ready: boolean) => void;
  const ready = new Promise<boolean>(done => { resolve = done; });
  const selection: ZaloSelection = { chat, web, live: false, ready, resolve };
  activeZalo = selection;
  void web.watchThread(chat.id, view => {
    if (activeZalo !== selection) return;
    selection.live = !!view.thread;
    selection.resolve(selection.live);
    if (chat.win.isDestroyed()) return;
    // Giữ lịch sử đã đọc nếu mất kết nối khi quay lại cửa sổ.
    chat.view = { thread: view.thread ?? chat.view.thread, error: view.error };
    chat.win.webContents.send("zalo:thread", chat.view);
  });
  return selection;
}

function focusZaloChat(chat: ZaloChatWindow) {
  if (zaloActionInProgress) pendingZaloFocus = chat;
  else selectZaloChat(chat);
}

function closeZaloSelection() {
  const selection = activeZalo;
  activeZalo = undefined;
  selection?.resolve(false);
  if (selection && !selection.web.window.isDestroyed()) selection.web.closeThread();
}

async function runExclusiveZaloAction<T>(fallback: T, action: () => T | Promise<T>): Promise<T> {
  if (zaloActionInProgress) return fallback;
  zaloActionInProgress = true;
  try {
    return await action();
  } finally {
    zaloActionInProgress = false;
    const next = pendingZaloFocus;
    pendingZaloFocus = undefined;
    if (next && !next.win.isDestroyed()) selectZaloChat(next);
    else if (activeZalo?.chat.win.isDestroyed()) closeZaloSelection();
  }
}

function runZaloAction<T>(chat: ZaloChatWindow, fallback: T, action: (web: WebChatWindow) => T | Promise<T>): Promise<T> {
  return runExclusiveZaloAction(fallback, async () => {
    const selection = selectZaloChat(chat);
    if (!selection || (!selection.live && !await selection.ready) || activeZalo !== selection || chat.win.isDestroyed()) return fallback;
    return action(selection.web);
  });
}

function openZaloChat(id: string, focus = true, woken = false) {
  const existing = [...zaloChats.values()].find(chat => chat.id === id);
  if (existing) {
    if (!focus) return flashIncoming(existing.win, false);
    if (existing.win.isMinimized()) existing.win.restore();
    existing.win.show();
    existing.win.focus();
    focusZaloChat(existing);
    return;
  }
  const win = createWindow("im", !focus, `zaloChat/${encodeURIComponent(id)}${woken ? "/incoming" : ""}`);
  win.setTitle("Zalo");
  if (woken && !focus) flashIncoming(win, true);
  const previous = [...zaloChats.values()].at(-1)?.win;
  if (previous) {
    const { x, y } = previous.getBounds();
    const area = screen.getDisplayMatching(previous.getBounds()).workArea;
    win.setPosition(Math.min(x + 24, area.x + area.width - 120), Math.min(y + 24, area.y + area.height - 90));
  }
  const state: ZaloChatWindow = { win, id, view: {} };
  const windowId = win.id;
  zaloChats.set(windowId, state);
  win.on("focus", () => focusZaloChat(state));
  win.once("closed", () => {
    zaloChats.delete(windowId);
    if (pendingZaloFocus === state) pendingZaloFocus = undefined;
    if (activeZalo?.chat === state && !zaloActionInProgress) closeZaloSelection();
  });
  // Bật vì tin đến: không giành phiên Zalo Web khỏi cửa sổ Zalo khác đang dùng; cửa sổ này tải khi được bấm vào.
  if (focus || !activeZalo || activeZalo.chat.win.isDestroyed()) focusZaloChat(state);
}

function zaloChatFor(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win && e.sender === win.webContents && e.senderFrame === e.sender.mainFrame) return zaloChats.get(win.id);
}

function openWebChat(provider: WebChatProvider, show = true, checked?: () => void) {
  const existing = webChats.get(provider);
  if (existing && !existing.window.isDestroyed()) {
    if (show) {
      if (existing.window.isMinimized()) existing.window.restore();
      existing.window.show();
      existing.window.focus();
    }
    checked?.();
    return;
  }
  const win = createWindow("webChat", false, `webChat/${provider}`, show);
  const chat = new WebChatWindow(win, provider, (connected, completedSignIn, inbox) => {
    const changed = connected !== connectedWebChats.has(provider);
    if (connected) connectedWebChats.set(provider, inbox ?? connectedWebChats.get(provider) ?? { contacts: [] });
    else connectedWebChats.delete(provider);
    // Tin Zalo đến mới → bật cửa sổ chat với người đó (lượt inbox đầu chỉ ghi mốc).
    if (provider === "zalo") {
      if (!connected) zaloInboxSeen = undefined;
      else if (inbox) {
        const arrivals = zaloArrivals(zaloInboxSeen, inbox.contacts);
        zaloInboxSeen = inbox.contacts;
        for (const id of arrivals) openZaloChat(id, /^buzz!+$/i.test(inbox.contacts.find(c => c.id === id)?.preview?.trim() ?? ""), true);
      }
    }
    if ((changed || inbox) && buddyWin && !buddyWin.isDestroyed()) {
      buddyWin.webContents.send("web-chat:connections", Object.fromEntries(connectedWebChats));
    }
    const saved = Array.isArray(settings.webChatSessions) ? settings.webChatSessions.filter(isWebChatProvider) : [];
    if (connected !== saved.includes(provider)) {
      settings.webChatSessions = connected ? [...saved, provider] : saved.filter(id => id !== provider);
      try { writeFileSync(SETTINGS, JSON.stringify(settings)); } catch { /* The active session remains usable without preferences. */ }
    }
    checked?.();
    if (connected && win.isVisible() && (completedSignIn || changed)) {
      win.hide();
      showHome();
    }
  });
  webChats.set(provider, chat);
  win.once("closed", () => {
    webChats.delete(provider);
    if (activeZalo?.web === chat) closeZaloSelection();
    checked?.();
  });
}

async function restoreWebChats(host: BrowserWindow) {
  const saved = settings.webChatSessions;
  const candidates = Array.isArray(saved)
    ? saved.filter(isWebChatProvider)
    : CHAT_PROVIDER_IDS.filter(isWebChatProvider);
  await Promise.allSettled(candidates.map(async provider => {
    if (!Array.isArray(saved)) {
      const url = CHAT_PROVIDERS[provider].web.url;
      const cookies = await WebChatWindow.profile(provider).cookies.get({ url });
      if (!cookies.length) return;
    }
    if (!host.isDestroyed()) await new Promise<void>(checked => openWebChat(provider, false, checked));
  }));
}

function embeddedChatFor(event: Electron.IpcMainEvent) {
  if (event.senderFrame !== event.sender.mainFrame) return;
  return [...webChats.values()].find(chat => !chat.window.isDestroyed() && chat.window.webContents === event.sender);
}
// Cửa sổ chat: mặc định mỗi người một cửa sổ riêng (imWindows); bật "tabbed" thì gom vào tabWin.
// Người đã tách ra cửa sổ riêng thì luôn mở ở cửa sổ đó, kể cả khi đang ở chế độ tab.
const imWindows = new Map<string, BrowserWindow>();
let tabWin: BrowserWindow | null = null;
const imReady = new WeakMap<BrowserWindow, Promise<void>>();

function newImWindow(inactive = false) {
  const others = [...views].filter(([w, v]) => v === "im" && !w.isDestroyed()).map(([w]) => w);
  const win = createWindow("im", inactive);
  // Cửa sổ đóng → thôi đọc định kỳ những người trong cửa sổ đó.
  const wcId = win.webContents.id;
  win.on("closed", () => service?.watch([], wcId));
  // Xếp so le so với cửa sổ chat mở gần nhất để không chồng khít.
  const last = others.at(-1);
  if (last) {
    const [x, y] = last.getPosition();
    win.setPosition(x + 24, y + 24);
  }
  // Chờ renderer báo đã đăng ký lắng nghe (nó còn phải đọc settings trước khi vẽ), không phải did-finish-load.
  imReady.set(
    win,
    new Promise((resolve) => {
      const ready = (e: Electron.IpcMainEvent) => {
        if (e.sender !== win.webContents) return;
        ipcMain.off("im:ready", ready);
        resolve();
      };
      ipcMain.on("im:ready", ready);
    }),
  );
  return win;
}

// focus=false: tin đến từ người chưa mở cửa sổ → bật cửa sổ nhưng không cướp focus, nháy thanh tác vụ (như Y!M).
function openIm(contactId: string, separate = !settings.tabbed, focus = true) {
  let win = imWindows.get(contactId);
  if (!win || win.isDestroyed()) {
    if (separate) {
      const w = newImWindow(!focus);
      imWindows.set(contactId, w);
      w.on("closed", () => imWindows.get(contactId) === w && imWindows.delete(contactId));
      win = w;
    } else {
      if (!tabWin || tabWin.isDestroyed()) {
        const w = newImWindow(!focus);
        w.on("closed", () => tabWin === w && (tabWin = null));
        tabWin = w;
      }
      win = tabWin;
    }
  }
  const target = win;
  imReady.get(target)!.then(() => {
    target.webContents.send("im:open", contactId, focus);
    if (!focus) {
      if (!target.isFocused()) target.flashFrame(true);
      return;
    }
    if (target.isMinimized()) target.restore();
    target.focus();
  });
}

// BUZZ!: rung cửa sổ như Y!M gốc (~0.5s), giữ nguyên vị trí cuối.
function shake(win: BrowserWindow) {
  if (win.isMaximized() || win.isFullScreen()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  const [x, y] = win.getPosition();
  const offsets = [[-8, 0], [8, -4], [-6, 4], [6, -2], [-4, 2], [4, 0], [-2, 0], [0, 0]];
  offsets.forEach(([dx, dy], i) => setTimeout(() => !win.isDestroyed() && win.setPosition(x + dx, y + dy), i * 55));
}

ipcMain.handle("settings:get", () => ({
  ...settings,
  skins: existsSync(SKINS) ? readdirSync(SKINS).filter((s) => !s.startsWith(".")) : [],
}));
ipcMain.on("settings:set", (_e, patch: Partial<Settings>) => {
  if (typeof patch.skin === "string") settings.skin = patch.skin;
  if (typeof patch.lang === "string") settings.lang = patch.lang;
  if (typeof patch.tabbed === "boolean") settings.tabbed = patch.tabbed;
  if (typeof patch.textSize === "number" && TEXT_SIZES.includes(patch.textSize)) settings.textSize = patch.textSize;
  if (typeof patch.zoom === "number" && ZOOMS.includes(patch.zoom) && patch.zoom !== settings.zoom) {
    applyZoom(settings.zoom, patch.zoom);
    settings.zoom = patch.zoom;
  }
  writeFileSync(SETTINGS, JSON.stringify(settings));
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send("settings:changed", settings);
});
ipcMain.on("win:minimize", (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
ipcMain.on("win:maximize", (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
});
ipcMain.on("win:close", (e) => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.on("win:buzz", (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) shake(w);
});
ipcMain.on("app:about", (e) => {
  const parent = BrowserWindow.fromWebContents(e.sender);
  if (parent) showAboutWindow(parent, app.getVersion(), settings.lang, ICON);
});
ipcMain.on("im:open", (_e, contactId: string) => openIm(contactId));
ipcMain.on("im:detach", (_e, contactId: string) => openIm(contactId, true));
ipcMain.handle("providers:restoring", e => isHomeSender(e) && restoringProviders);
ipcMain.on("provider:open", (e, provider: unknown) => {
  if (!isHomeSender(e)) return;
  if (provider === "messenger") openMessengerWindow();
  else if (isWebChatProvider(provider)) openWebChat(provider);
});
ipcMain.on("web-chat:layout", (e, bounds: WebChatBounds | null) => {
  const chat = embeddedChatFor(e);
  if (chat && bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) chat.layout(bounds);
});
ipcMain.on("web-chat:retry", (e) => embeddedChatFor(e)?.load());
ipcMain.on("web-chat:browser", (e) => embeddedChatFor(e)?.openInBrowser());
ipcMain.handle("web-chat:connections", (e) => isHomeSender(e) ? Object.fromEntries(connectedWebChats) : {});
ipcMain.on("web-chat:open-contact", (e, provider: unknown, id: unknown) => {
  if (!isHomeSender(e) || !isWebChatProvider(provider) || typeof id !== "string" ||
      !connectedWebChats.get(provider)?.contacts.some(contact => contact.id === id)) return;
  openZaloChat(id);
});
ipcMain.handle("zalo:thread", e => zaloChatFor(e)?.view ?? {});
ipcMain.on("zalo:open-add-contact", e => {
  if (isHomeSender(e) && buddyWin && connectedWebChats.has("zalo")) openZaloAddContactWindow(buddyWin);
});
ipcMain.handle("zalo:add-contact", (e, phone: unknown): Promise<ZaloAddContactResult> | ZaloAddContactResult => {
  if (!isZaloAddContactSender(e) || !connectedWebChats.has("zalo")) return "unavailable";
  const number = typeof phone === "string" && normalizeZaloPhone(phone);
  if (!number) return "invalid";
  const web = webChats.get("zalo");
  if (!web || web.window.isDestroyed()) return "unavailable";
  return runExclusiveZaloAction<ZaloAddContactResult>("busy", () => web.addContact(number));
});
ipcMain.on("zalo:show-add-contact-web", e => {
  if (isZaloAddContactSender(e)) openWebChat("zalo");
});
ipcMain.handle("zalo:audio", (e, messageId: unknown) => {
  const chat = zaloChatFor(e);
  if (chat && typeof messageId === "string" && messageId.length <= 256) return runZaloAction(chat, undefined, web => web.audio(chat.id, messageId));
});
ipcMain.handle("zalo:download-file", (e, messageId: unknown) => {
  const chat = zaloChatFor(e);
  if (!chat || typeof messageId !== "string" || messageId.length > 256) return false;
  return runZaloAction(chat, false, web => web.downloadFile(chat.id, messageId));
});
ipcMain.handle("zalo:send", (e, text: unknown) => {
  const chat = zaloChatFor(e);
  if (!chat || typeof text !== "string" || !text.trim() || text.length > 3000) return { ok: false, error: "unavailable" };
  return runZaloAction<ZaloSendResult>(chat, { ok: false, error: "unavailable" }, web => web.send(chat.id, text.trim()));
});
ipcMain.on("zalo:openWeb", e => {
  const chat = zaloChatFor(e);
  if (!chat) return;
  focusZaloChat(chat);
  openWebChat("zalo");
});

// ---- Messenger thật ----
let service: MessengerService | null = null;
let vaultOpening: Promise<Vault> | undefined;
let messengerStorageError = false;
let vn: Vn360Plus | undefined;
let vnStarting: Promise<Vn360Plus | undefined> | undefined;
let vnSignInRequest = 0;
let vnStartupState: VnSession = { phase: "loading" };
const broadcast = (channel: string, ...args: unknown[]) => {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, ...args);
};
const messengerStorageFailure: SessionView = {
  phase: "signedOut", username: "", remember: false, autoSignIn: false, hasPin: false, autoPin: false, error: "vault",
};
ipcMain.handle("ym:session", () => service?.sessionView() ?? (messengerStorageError ? messengerStorageFailure : null));
ipcMain.on("ym:prepareSignIn", e => {
  if (isHomeSender(e) && buddyWin) void startMessenger(buddyWin);
});
ipcMain.on("ym:signIn", (e, input: SignIn) => {
  if ((isMessengerSender(e) || isHomeSender(e)) && typeof input?.username === "string" && typeof input.password === "string") {
    uploads.clear();
    void service?.signIn(input);
  }
});
ipcMain.on("ym:signOut", (e) => { if (isMessengerSender(e)) { uploads.clear(); void service?.signOut(); } });
ipcMain.on("ym:cancelSignIn", (e) => { if (isMessengerSender(e) || isHomeSender(e)) { uploads.clear(); void service?.cancelSignIn(); } });
ipcMain.on("ym:setDisplayName", (_e, name: string) => typeof name === "string" && void service?.setDisplayName(name));
ipcMain.on("ym:showMessenger", () => service?.showMessenger());
ipcMain.on("ym:openInMessenger", (_e, id: string) => typeof id === "string" && service?.openInMessenger(id));
ipcMain.handle("ym:startCall", (e, id: string, kind: unknown) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !views.has(win) || e.senderFrame !== e.sender.mainFrame || typeof id !== "string" || (kind !== "voice" && kind !== "video"))
    return { ok: false, error: "invalid" };
  return service?.startCall(id, kind) ?? { ok: false, error: "Messenger chưa sẵn sàng." };
});
ipcMain.handle("ym:contacts", () => service?.contacts() ?? []);
ipcMain.handle("ym:groupMembers", (e, id: unknown, cursor: unknown) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || views.get(win) !== "im" || e.senderFrame !== e.sender.mainFrame || typeof id !== "string" || (cursor !== undefined && (typeof cursor !== "string" || !/^\d+$/.test(cursor))))
    return { ok: false, error: "Yêu cầu thành viên nhóm không hợp lệ." };
  return service?.groupMembers(id, cursor as string | undefined) ?? { ok: false, error: "Messenger chưa sẵn sàng." };
});
ipcMain.handle("ym:openGroupMember", async (e, id: unknown, memberId: unknown) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || views.get(win) !== "im" || e.senderFrame !== e.sender.mainFrame || typeof id !== "string" || typeof memberId !== "string" || !/^\d{1,30}$/.test(memberId) || !service)
    return { ok: false, error: "Thành viên nhóm không hợp lệ." };
  const result = await service.openGroupMember(id, memberId);
  if (!result.id) return { ok: false, error: result.error };
  if (win.isDestroyed()) return { ok: false, error: "Cửa sổ nhóm đã đóng." };
  openIm(result.id);
  return { ok: true };
});
type IpcSender = Electron.IpcMainEvent | Electron.IpcMainInvokeEvent;
function isHomeSender(e: IpcSender) {
  return e.senderFrame === e.sender.mainFrame && buddyWin?.webContents === e.sender;
}
function isZaloAddContactSender(e: IpcSender) {
  return e.senderFrame === e.sender.mainFrame && zaloAddContactWin?.webContents === e.sender;
}
function isMessengerSender(e: IpcSender) {
  return e.senderFrame === e.sender.mainFrame && messengerWin?.webContents === e.sender;
}
function vnChatFriend(e: IpcSender) {
  if (e.senderFrame === e.sender.mainFrame) {
    for (const [username, win] of vnChats)
      if (!win.isDestroyed() && win.webContents === e.sender) return username;
  }
  throw new Error("Hội thoại VN360Plus không hợp lệ.");
}
const validMessageId = (id: unknown): id is VnId =>
  (typeof id === "number" && Number.isSafeInteger(id) && id > 0) || (typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
ipcMain.handle("vn:session", () => vn?.session() ?? vnStartupState);
ipcMain.handle("vn:signIn", async (e, input: VnCredentials | undefined) => {
  if (!isHomeSender(e) || typeof input?.login !== "string" || !input.login.trim() || input.login.length > 200 ||
      typeof input.password !== "string" || input.password.length > 255) return;
  const request = ++vnSignInRequest;
  const service = await startVn360Plus();
  if (request === vnSignInRequest && !e.sender.isDestroyed()) {
    await service?.signIn({ login: input.login, password: input.password, remember: input.remember === true, autoSignIn: input.autoSignIn === true });
  }
});
ipcMain.on("vn:cancelSignIn", (e) => {
  if (!isHomeSender(e)) return;
  vnSignInRequest++;
  vn?.cancelSignIn();
});
ipcMain.on("vn:register", (e) => {
  if (!isHomeSender(e)) return;
  try {
    const origin = vn360plusOrigin(app.isPackaged, process.env.BUZZ_VN360PLUS_ORIGIN);
    void shell.openExternal(new URL("/dang-ky", origin).href).catch(() => undefined);
  } catch {
    // An invalid development origin must never open an external URL.
  }
});
ipcMain.handle("vn:signOut", async (e) => { if (isHomeSender(e)) await vn?.signOut(); });
ipcMain.on("vn:openChat", (e, input: unknown) => {
  if (isHomeSender(e) && typeof input === "string" && vn?.hasFriend(input)) openVnChat(input);
});
ipcMain.handle("vn:messages", (e, cursor: VnCursor | null) => {
  const username = vnChatFriend(e);
  if (!vn || (cursor?.before !== undefined && !validMessageId(cursor.before)) ||
      (cursor?.after !== undefined && !validMessageId(cursor.after))) throw new Error("Không tải được lịch sử VN360Plus.");
  return vn.messages(username, { before: cursor?.before, after: cursor?.after });
});
ipcMain.handle("vn:send", (e, input: VnSend | undefined) => {
  const username = vnChatFriend(e);
  if (!vn || (input?.type !== "text" && input?.type !== "buzz" && input?.type !== "audible") || typeof input.body !== "string" ||
      input.body.length > 2000 || (input.type === "text" && !input.body.trim()) ||
      (input.type === "audible" && !AUDIBLES.some(a => a.id === input.body)) ||
      typeof input.client_id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(input.client_id)) throw new Error("Tin nhắn VN360Plus không hợp lệ.");
  return vn.send(username, { type: input.type, body: input.body, client_id: input.client_id });
});
ipcMain.handle("vn:sendImage", (e, input: VnImageSend | undefined) => {
  const username = vnChatFriend(e);
  // Kiểm tra lại trước khi có byte nào rời máy, không tin renderer.
  if (!vn || !(input?.bytes instanceof ArrayBuffer) || refuseImage(new Uint8Array(input.bytes)) ||
      typeof input.client_id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(input.client_id)) throw new Error("Ảnh VN360Plus không hợp lệ.");
  return vn.sendImage(username, { bytes: input.bytes, client_id: input.client_id });
});
ipcMain.handle("vn:image", (e, id: unknown) => {
  vnChatFriend(e);
  if (!vn || !validMessageId(id)) throw new Error("Ảnh VN360Plus không hợp lệ.");
  return vn.image(id);
});
ipcMain.handle("vn:read", async (e, upTo: unknown) => {
  const username = vnChatFriend(e);
  if (vn && validMessageId(upTo)) await vn.markRead(username, upTo);
});
ipcMain.handle("ym:searchContacts", (e, query: unknown) => {
  if ((!isMessengerSender(e) && !isHomeSender(e)) || typeof query !== "string" || query.length > 100) return { ok: false, contacts: [], error: "Tên tìm kiếm không hợp lệ (tối đa 100 ký tự)." };
  return service?.searchContacts(query) ?? { ok: false, contacts: [], error: "Messenger chưa sẵn sàng." };
});
ipcMain.handle("ym:openSearchContact", async (e, id: unknown) => {
  if ((!isMessengerSender(e) && !isHomeSender(e)) || typeof id !== "string" || !service) return { ok: false, error: "Liên hệ không hợp lệ." };
  const result = await service.openSearchContact(id);
  if (!result.id) return { ok: false, error: result.error };
  openIm(result.id);
  return { ok: true };
});
ipcMain.handle("ym:loadMore", () => service?.loadMore() ?? { ok: false, added: 0, error: "Messenger chưa sẵn sàng." });
ipcMain.handle("ym:loadHistory", (e, id: unknown) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !views.has(win) || e.senderFrame !== e.sender.mainFrame || typeof id !== "string")
    return { ok: false, added: 0, error: "invalid" };
  return service?.loadHistory(id) ?? { ok: false, added: 0, error: "Messenger chưa sẵn sàng." };
});
ipcMain.handle("ym:attachment", (_e, id: string, messageId: string, attachmentId: string) =>
  [id, messageId, attachmentId].every((x) => typeof x === "string") ? (service?.attachment(id, messageId, attachmentId) ?? { error: "not-ready" }) : { error: "invalid" },
);
// Bấm ảnh đại diện của mình → mở trang cá nhân Facebook trong trình duyệt mặc định.
ipcMain.on("ym:openProfile", () => void shell.openExternal("https://www.facebook.com/me"));
ipcMain.handle("ym:setPin", (_e, pin: string | null, auto: boolean) =>
  pin === null || pin === "" || (typeof pin === "string" && /^\d{6}$/.test(pin)) ? (service?.setPin(pin, auto === true) ?? { ok: false }) : { ok: false },
);
ipcMain.handle("ym:conversation", (_e, id: string) => service?.conversation(id) ?? null);
ipcMain.on("ym:seen", (_e, id: string) => typeof id === "string" && service?.seen(id));
ipcMain.on("ym:watch", (e, ids: string[]) => Array.isArray(ids) && service?.watch(ids.filter((x) => typeof x === "string"), e.sender.id));
ipcMain.handle("ym:send", (_e, id: string, text: string) =>
  typeof text === "string" && text.trim() && text.length <= 5000 ? service?.send(id, text) : { ok: false, error: "invalid" },
);

const uploads = new Uploads();
const composerSender = (e: Electron.IpcMainInvokeEvent) => {
  const wc = e.sender;
  const win = BrowserWindow.fromWebContents(wc);
  return !!win && views.get(win) === "im" && e.senderFrame === wc.mainFrame && new URL(wc.getURL()).hash === "#im";
};
ipcMain.handle("ym:stageFiles", async (e, id: string, paths: string[]) => {
  if (!composerSender(e) || typeof id !== "string" || !service?.conversation(id)) return { error: "Hội thoại không hợp lệ." };
  try { return { files: await uploads.stage(e.sender.id, id, paths) }; }
  catch (error) { return { error: error instanceof Error ? error.message : "Không đọc được tệp." }; }
});
ipcMain.handle("ym:stageAudible", async (e, id: string, audibleId: string) => {
  const audible = AUDIBLES.find(a => a.id === audibleId);
  if (!composerSender(e) || !audible || typeof id !== "string" || !service?.conversation(id)) return { error: "Âm thanh không hợp lệ." };
  return { files: await uploads.stage(e.sender.id, id, [join(ROOT, "Media", audible.file)]) };
});
ipcMain.on("ym:discardFiles", (e, ids: string[]) => {
  if (Array.isArray(ids) && ids.every(id => typeof id === "string")) uploads.discard(e.sender.id, ids);
});
ipcMain.handle("ym:sendFiles", async (e, id: string, ids: string[], text: string) => {
  if (!composerSender(e) || typeof id !== "string" || typeof text !== "string" || text.length > 5000 || !service)
    return { ok: false, error: "Yêu cầu gửi tệp không hợp lệ." };
  let claimed = false;
  try {
    const files = await uploads.claim(e.sender.id, id, ids);
    claimed = true;
    const result = await service.sendFiles(id, files, text.trim());
    uploads.finish(ids, !!result.attempted);
    return result;
  } catch (error) {
    if (claimed) uploads.finish(ids, false);
    return { ok: false, error: error instanceof Error ? error.message : "Không gửi được tệp." };
  }
});
app.on("web-contents-created", (_e, wc) => wc.once("destroyed", () => uploads.discard(wc.id)));
app.on("before-quit", () => uploads.clear());

function openVault() {
  return vaultOpening ??= Vault.open(SECURE_DIRECTORY).catch(error => {
    vaultOpening = undefined;
    throw error;
  });
}

function publishVnState(state: VnSession) {
  broadcast("vn:session", state);
  if (state.phase === "signedOut")
    for (const win of vnChats.values()) if (!win.isDestroyed()) win.close();
}

function startVn360Plus(): Promise<Vn360Plus | undefined> {
  if (vnStarting) return vnStarting;
  if (vn) return Promise.resolve(vn);
  vnStarting = (async () => {
    try {
      const origin = vn360plusOrigin(app.isPackaged, process.env.BUZZ_VN360PLUS_ORIGIN);
      const vault = await openVault();
      vn = new Vn360Plus(vault, origin, publishVnState, undefined, (username, buzz) => openVnChat(username, buzz, true));
      await vn.start();
      return vn;
    } catch {
      vn = undefined;
      vnStartupState = { phase: "signedOut", error: "storage" };
      publishVnState(vnStartupState);
    }
  })().finally(() => { vnStarting = undefined; });
  return vnStarting;
}

function startMessenger(host: BrowserWindow, background = false): Promise<void> {
  if (service) return Promise.resolve();
  if (messengerStartup) return background ? messengerStartup : messengerStartup.then(() => startMessenger(host));
  messengerStorageError = false;
  messengerStartup = startService(host, background).finally(() => { messengerStartup = undefined; });
  return messengerStartup;
}

async function startService(host: BrowserWindow, background: boolean) {
  let vault: Vault;
  try {
    vault = await openVault();
  } catch {
    messengerStorageError = true;
    broadcast("ym:session", messengerStorageFailure);
    return;
  }
  if (host.isDestroyed()) return;
  let messengerConnected = false;
  const next = new MessengerService(vault, host, {
    session: (s: SessionView) => {
      broadcast("ym:session", s);
      const connected = s.phase === "signedIn";
      if (connected && !messengerConnected && messengerWin?.isVisible()) {
        messengerWin.hide();
        showHome();
      }
      messengerConnected = connected;
    },
    contacts: (c: ContactView[]) => broadcast("ym:contacts", c),
    conversation: (id: string, view: ConversationView) => broadcast("ym:conversation", id, view),
    incoming: (id: string) => openIm(id, undefined, false),
  });
  if (background && !next.canRestore()) return;
  service = next;
  broadcast("ym:session", next.sessionView());
  try {
    await next.start(background);
  } catch {
    await next.cancelSignIn().catch(() => undefined);
  }
}

app.whenReady().then(() => {
  protocol.handle("ymres", serve);
  // Menu mặc định của Electron có Zoom riêng (⌘+) không lưu vào settings → thay bằng menu tối thiểu.
  // macOS vẫn cần Edit menu để ⌘C/⌘V hoạt động trong ô nhập; Win/Linux không cần menu.
  Menu.setApplicationMenu(
    process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null,
  );
  if (process.platform === "darwin" && !app.isPackaged && existsSync(ICON)) app.dock?.setIcon(ICON);
  buddyWin = createWindow("buddy");
  buddyWin.on("closed", () => app.quit());
  if (smokeTest) runStartupSmoke(buddyWin);
  else {
    const host = buddyWin;
    host.once("ready-to-show", () => setImmediate(() => {
      if (host.isDestroyed()) return;
      let timer: ReturnType<typeof setTimeout>;
      const deadline = new Promise<void>(resolve => { timer = setTimeout(resolve, 8_000); });
      const connections = Promise.allSettled([
        restoreWebChats(host),
        startVn360Plus(),
        startMessenger(host, true),
      ]);
      void Promise.race([connections, deadline]).finally(() => {
        clearTimeout(timer);
        restoringProviders = false;
        if (!host.isDestroyed()) host.webContents.send("providers:restored");
      });
    }));
  }
});
app.on("activate", () => {
  if (!buddyWin || buddyWin.isDestroyed() || buddyWin.webContents.isLoading()) return;
  showHome();
});
let quitting = false;
app.on("before-quit", (e) => {
  vn?.stop();
  if (quitting || !service) return;
  // Chờ xóa mật khẩu/ phiên (khi không chọn Remember) rồi mới thoát.
  e.preventDefault();
  quitting = true;
  void service.shutdown().finally(() => app.quit());
});
app.on("window-all-closed", () => app.quit());
