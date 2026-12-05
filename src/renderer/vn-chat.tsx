import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { mergeVnMessages, type VnMessage, type VnSend, type VnSession } from "../core/vn360plus.ts";
import { AUDIBLES } from "../core/uploads.ts";
import { Avatar, statusIcon, useAvatar } from "./buddy.tsx";
import { Composer } from "./composer.tsx";
import { Frame, useZoomItems, type Menu } from "./frame.tsx";
import { ProviderIcon } from "./provider-icon.tsx";
import { DisplayImages, ToolbarButton } from "./im.tsx";
import { useLang, useT } from "./i18n.ts";
import { Rich, useEmoticons } from "./rich.tsx";
import { Icon, mediaUrl, playSound, Slice } from "./skin.tsx";

const BUZZ = "BUZZ!!!";
// Gõ tay "buzz!!!" cũng là BUZZ, như cửa sổ Messenger.
const isBuzzText = (text: string) => /^buzz!+$/i.test(text.trim());

// Âm thanh đã có sẵn trong app, tin chỉ mang mã. Mã lạ (máy chủ mới thêm) thì chỉ hiện tên.
const audibleFile = (id?: string) => AUDIBLES.find(a => a.id === id)?.file;
function playAudible(id?: string) {
  const file = audibleFile(id);
  if (file) void new Audio(mediaUrl(file)).play().catch(() => {});
  else playSound("message.wav");
}

// Ảnh riêng tư: main tải kèm mã đăng nhập. Chiều cao giữ trước theo kích thước máy chủ báo để lịch sử không nhảy.
function VnImage({ id, image, onView }: { id: number; image: { width: number; height: number }; onView: (src: string) => void }) {
  const t = useT();
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let canceled = false;
    setFailed(false);
    window.ym.vnImage(id).then(loaded => { if (!canceled) setSrc(loaded); }, () => { if (!canceled) setFailed(true); });
    return () => { canceled = true; };
  }, [id, retry]);
  if (failed) return <span className="att att-note">{t("im.imageFailed")} <button className="load-more" onClick={() => setRetry(n => n + 1)}>{t("providers.retry")}</button></span>;
  const scale = Math.min(1, 240 / Math.max(image.width, image.height, 1));
  const size = { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
  return <div className="att">{src
    ? <img className="att-image" src={src} alt={t("im.image")} style={{ ...size, height: "auto", aspectRatio: `${image.width} / ${image.height}` }} onClick={() => onView(src)} />
    : <div className="att-image" style={size} role="status" aria-label={t("im.image")} />}</div>;
}

export function useVnSession() {
  const [session, setSession] = useState<VnSession>({ phase: "loading" });
  useEffect(() => {
    let changed = false;
    const unsubscribe = window.ym.onVnSession(next => { changed = true; setSession(next); });
    void window.ym.vnSession().then(initial => { if (!changed) setSession(initial); });
    return () => { changed = true; unsubscribe(); };
  }, []);
  return session;
}

export function vnErrorKey(error: string) {
  switch (error) {
    case "invalid": return "vn360plus.invalid";
    case "expired": return "vn360plus.expired";
    case "rateLimited": return "vn360plus.rateLimited";
    case "storage": return "vn360plus.storage";
    default: return "vn360plus.unavailable";
  }
}

// incoming: cửa sổ bật vì tin đến → tin chưa đọc của bạn trong lần tải đầu cũng rung/kêu như tin mới.
export function VnChat({ username, incoming = false }: { username: string; incoming?: boolean }) {
  const t = useT();
  const lang = useLang();
  const session = useVnSession();
  const signedIn = session.phase === "signedIn";
  const friend = signedIn && session.friends.find(person => person.username === username);
  const target = friend ? friend.last_message?.id : undefined;
  const [messages, setMessages] = useState<VnMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [older, setOlder] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [retry, setRetry] = useState(0);
  const latest = useRef(0);
  const initialized = useRef(false);
  const pending = useRef(new Map<string, VnSend>());
  const [viewing, setViewing] = useState<string>();
  useEffect(() => {
    if (!viewing) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setViewing(undefined);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [viewing]);
  const [shaking, setShaking] = useState(false);
  const emoticons = useEmoticons();
  const zoomItems = useZoomItems();
  const shake = () => {
    playSound("buzz.wav");
    window.ym.buzz();
    setShaking(true);
    setTimeout(() => setShaking(false), 500);
  };
  const sending = useRef(false);
  const readThrough = useRef(0);
  const history = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const preserveOffset = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!friend || (initialized.current && (target ?? 0) <= latest.current)) return;
    let canceled = false;
    const isIncoming = incoming;
    const fetchMessages = async () => {
      try {
        let cursor = latest.current;
        do {
          const incoming = await window.ym.vnMessages(cursor ? { after: cursor } : {});
          if (canceled) return;
          if (!initialized.current) setOlder(incoming.length === 50);
          const first = !initialized.current;
          const fresh = incoming.filter(message => message.id > latest.current && message.from === username && (!first || !message.read_at));
          if ((!first || isIncoming) && fresh.length) {
            const buzz = fresh.some(message => message.type === "buzz");
            if (buzz) shake();
            else {
              const audible = fresh.findLast(message => message.type === "audible");
              if (audible) playAudible(audible.sound?.id);
              else playSound("message.wav");
            }
          }
          const next = incoming.at(-1)?.id ?? cursor;
          latest.current = Math.max(latest.current, next);
          setMessages(all => mergeVnMessages(all, incoming));
          initialized.current = true;
          if (next <= cursor || incoming.length < 50) break;
          cursor = next;
        } while (cursor < (target ?? 0));
        setLoadError(false);
      } catch { if (!canceled) setLoadError(true); }
      finally { if (!canceled) setLoading(false); }
    };
    void fetchMessages();
    return () => { canceled = true; };
  }, [Boolean(friend), target, retry, session.error, username]);

  const unread = messages.findLast(message => message.from === username && !message.read_at)?.id;
  useEffect(() => {
    const mark = () => {
      if (!document.hasFocus() || !unread || unread <= readThrough.current) return;
      readThrough.current = unread;
      void window.ym.vnRead(unread).catch(() => { if (readThrough.current === unread) readThrough.current = 0; });
    };
    mark();
    window.addEventListener("focus", mark);
    return () => window.removeEventListener("focus", mark);
  }, [unread]);

  useLayoutEffect(() => {
    const el = history.current;
    if (!el) return;
    if (preserveOffset.current !== undefined) {
      el.scrollTop = el.scrollHeight - preserveOffset.current;
      preserveOffset.current = undefined;
    } else if (pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const loadOlder = async () => {
    const before = messages[0]?.id;
    if (!before || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const batch = await window.ym.vnMessages({ before });
      const el = history.current;
      if (batch.length && el) preserveOffset.current = el.scrollHeight - el.scrollTop;
      setMessages(all => mergeVnMessages(all, batch));
      setOlder(batch.length === 50);
      setLoadError(false);
    } catch { setLoadError(true); }
    finally { setLoadingOlder(false); }
  };

  const send = (text: string) => isBuzzText(text) ? post("buzz", "") : post("text", text.trim());
  const post = async (type: VnSend["type"], content: string): Promise<boolean> => {
    if (!friend || sending.current || (type !== "buzz" && !content)) return false;
    sending.current = true;
    setSendError(false);
    // Gửi lại cùng nội dung sau lỗi dùng lại client_id, máy chủ không tạo tin trùng.
    const key = JSON.stringify([type, content]);
    const message = pending.current.get(key) ?? { type, body: content, client_id: crypto.randomUUID() };
    pending.current.set(key, message);
    try {
      const sent = await window.ym.vnSend(message);
      pinned.current = true;
      setMessages(all => mergeVnMessages(all, [sent]));
      pending.current.delete(key);
      if (type === "buzz") shake();
      else if (type === "audible") playAudible(content);
      return true;
    } catch { setSendError(true); return false; }
    finally { sending.current = false; }
  };

  const sendImage = async (file: File, id: string): Promise<boolean> => {
    if (!friend || sending.current) return false;
    sending.current = true;
    setSendError(false);
    try {
      const sent = await window.ym.vnSendImage({ bytes: await file.arrayBuffer(), client_id: id });
      pinned.current = true;
      setMessages(all => mergeVnMessages(all, [sent]));
      return true;
    } catch { setSendError(true); return false; }
    finally { sending.current = false; }
  };

  const avatar = useAvatar((friend && friend.avatar_url) || undefined);
  const myAvatar = useAvatar((session.phase === "signedIn" && session.me.avatar_url) || undefined);
  const name = friend ? friend.name : username;
  const me = session.phase === "signedIn" ? session.me : undefined;
  const status = friend && friend.online ? "online" as const : "offline" as const;
  const last = messages.findLast(message => message.from === username);
  const clock = (at: string) => new Date(at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const menus: Menu[] = [
    { label: t("menu.conversation"), items: [{ label: t("menu.closeWindow"), onClick: () => window.ym.close() }] },
    { label: t("menu.edit"), items: [{ label: t("menu.copy"), onClick: () => document.execCommand("copy") }, { label: t("menu.selectAll"), onClick: () => document.execCommand("selectAll") }] },
    { label: t("menu.view"), items: [...zoomItems] },
    { label: t("menu.actions"), items: [{ label: t("menu.buzz"), disabled: !friend, onClick: () => void send(BUZZ) }] },
    { label: t("menu.help"), items: [{ label: t("menu.about"), onClick: () => window.ym.showAbout() }] },
  ];

  return (
    <div className={shaking ? "shake" : ""} style={{ height: "100%" }}>
      <Frame title={`${name} (${t(`status.${status}`)})`} icon={<ProviderIcon provider="vn360plus" announce />} menus={menus}>
        <div className="im-toolbar">
          <ToolbarButton icon="images/video.png" w={24} h={31} label={t("im.video")} />
          <ToolbarButton icon="images/voice.png" w={21} h={32} label={t("im.voice")} />
          <div className="tb-spacer" />
          <ToolbarButton icon="IMWindow/IMTheme.png" w={43} h={30} label={t("im.imvironment")} />
          <ToolbarButton icon="IMWindow/Activities.png" w={33} h={31} label={t("im.activities")} />
          <ToolbarButton icon="IMWindow/PhotoShare.png" w={32} h={28} label={t("im.photos")} />
        </div>
        <div className="im-friendbar">
          <Icon src={statusIcon(status)} w={10} h={10} />
          <span>{name}</span>
          <span className="friend-msg">{friend ? friend.status : ""}</span>
          <Slice src="IMWindow/btn_bkgnd_invis_on_normal.png" n={8} states={[-1, 2, 1]} m={[3, 3, 3, 3]} className="btn hot small-btn" title={t("notYet")}>
            <Icon src="images/addbuddy_clr.png" n={8} states={[0, 2, 1]} w={13} h={13} /> {t("im.addUser")}
          </Slice>
          <Slice src="IMWindow/btn_bkgnd_invis_on_normal.png" n={8} states={[-1, 2, 1]} m={[3, 3, 3, 3]} className="btn hot small-btn" title={t("notYet")}>
            <Icon src="images/ignorebuddy.png" n={8} states={[0, 2, 1]} w={13} h={13} /> {t("im.ignoreUser")}
          </Slice>
        </div>
        <div className="im-toggle">
          <button className="hot"><Icon src="IMWindow/im_view_toggle.png" n={8} states={[0, 2, 1]} w={23} h={12} /></button>
          <div className="bevel" />
        </div>
        <div className="im-main">
          <div className="im-left">
            <div className="im-history" ref={history} onScroll={event => {
              const el = event.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}>
              {loading && <div className="stamp" role="status">{t("im.loading")}</div>}
              {loadError && <div className="send-error" role="alert">{t("vn360plus.unavailable")} <button className="load-more" onClick={() => setRetry(n => n + 1)}>{t("providers.retry")}</button></div>}
              {older && messages.length > 0 && <div className="history-more"><button className="load-more" disabled={loadingOlder} onClick={() => void loadOlder()}>{t(loadingOlder ? "im.loadingHistory" : "im.loadHistory")}</button></div>}
              {messages.map(message => (
                <div key={message.id} className="line" data-message-id={message.id} title={clock(message.sent_at)}>
                  <span className={`who ${message.from === username ? "them" : "me"}`}>{message.from === username ? name : me?.name ?? t("im.you")}</span>:{" "}
                  {message.type === "buzz" ? <span className="buzz">{BUZZ}</span> : message.type === "audible" && audibleFile(message.sound?.id)
                    ? <button className="att-play" onClick={() => playAudible(message.sound?.id)}>{message.body}</button>
                    : message.type === "image" && message.image
                    ? <VnImage id={message.id} image={message.image} onView={setViewing} />
                    : <Rich text={message.body} emoticons={emoticons} />}
                </div>
              ))}
              {sendError && <div className="send-error" role="alert">{t("vn360plus.sendFailed")}</div>}
            </div>
            <Composer contactId={friend ? username : undefined} disabled={!friend} onSend={send} onAudible={id => post("audible", id)} onImage={sendImage} textOnly maxLength={2000} />
          </div>
          <DisplayImages them={<Avatar src={avatar} size={96} />} me={<Avatar src={myAvatar} size={48} />} />
        </div>
        {viewing && (
          <div className="viewer" onClick={() => setViewing(undefined)} title={t("im.closeImage")}><img src={viewing} alt="" /></div>
        )}
        <div className="im-statusbar">
          {last && <>{t("im.last", { t: clock(last.sent_at) })}</>}
          <span className="grow" />
          <Icon src="images/resize_ctrl.png" w={16} h={16} />
        </div>
      </Frame>
    </div>
  );
}
