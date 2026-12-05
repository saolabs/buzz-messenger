import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { zaloText, type ZaloMessage, type ZaloThreadView } from "../core/zalo.ts";
import { Avatar, useAvatar } from "./buddy.tsx";
import { Composer } from "./composer.tsx";
import { Frame, useZoomItems, type Menu } from "./frame.tsx";
import { useT } from "./i18n.ts";
import { DisplayImages, ToolbarButton } from "./im.tsx";
import { ProviderIcon } from "./provider-icon.tsx";
import { Rich, useEmoticons } from "./rich.tsx";
import { Icon, playSound } from "./skin.tsx";

const BUZZ = "BUZZ!!!";
const isBuzzText = (text: string) => /^buzz!+$/i.test(text.trim());
const isBuzz = (message: ZaloMessage) => message.kind === "text" && isBuzzText(message.text);

function ZaloText({ message, emoticons }: { message: ZaloMessage; emoticons: ReturnType<typeof useEmoticons> }) {
  return message.text.split(/(\u0001[^\u0001]+\u0001)/g).map((part, index) => {
    const code = part.slice(1, -1);
    const sprite = part.startsWith("\u0001") && message.emojis && Object.hasOwn(message.emojis, code) ? message.emojis[code] : undefined;
    return sprite ? <span key={index} role="img" aria-label={zaloText(part)} className="zalo-emoji"
      style={{ backgroundImage: `url(${JSON.stringify(sprite.source)})`, backgroundSize: sprite.size, backgroundPosition: sprite.position }} />
      : <Rich key={index} text={zaloText(part)} emoticons={emoticons} />;
  });
}

function ZaloMedia({ message, onView }: { message: ZaloMessage; onView: (src: string, trigger: HTMLButtonElement) => void }) {
  const t = useT();
  const [audio, setAudio] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const openZalo = () => window.ym.openZaloWeb();
  const load = async () => {
    setBusy(true);
    setError(false);
    try {
      if (message.kind === "audio") {
        const source = await window.ym.zaloAudio(message.id);
        if (source) setAudio(source);
        else setError(true);
      } else if (!await window.ym.zaloDownloadFile(message.id)) setError(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  };
  if (message.kind === "text") return null;
  if (message.kind === "file" || message.kind === "audio") {
    const voice = message.kind === "audio";
    const name = voice ? t("im.voice.message") : message.text || t("zalo.file");
    const details = voice ? message.audio?.duration : message.file?.size;
    return <div className="att zalo-media">
      <strong>{name}</strong>{details && <span className="att-note"> {details}</span>}
      {audio ? <audio className="att-audio" src={audio} aria-label={name} controls autoPlay
        onError={() => { setAudio(undefined); setError(true); }}
        onPlay={event => {
          const player = event.currentTarget;
          player.closest(".im-history")?.querySelectorAll("audio").forEach(other => { if (other !== player) other.pause(); });
        }} />
        : voice ? message.audio?.canPlay && <button type="button" className="att-play" disabled={busy} onClick={() => void load()}>{t(busy ? "im.mediaLoading" : "zalo.play")}</button>
          : message.file?.canDownload && <button type="button" className="att-play" disabled={busy} onClick={() => void load()}>{t(busy ? "im.mediaLoading" : "zalo.download")}</button>}
      {error && <span className="att-note" role="status">{t("im.mediaError")}</span>}
      {(error || (voice ? !message.audio?.canPlay : !message.file?.canDownload)) && <button type="button" className="att-play" onClick={openZalo}>{t("zalo.open")}</button>}
    </div>;
  }
  if (message.kind === "photo" && message.images?.length) return (
    <div className="att zalo-media">{message.images.map(src =>
      <button key={src} type="button" className="zalo-photo-button" onClick={event => onView(src, event.currentTarget)}>
        <img className="att-image" src={src} alt={t("zalo.photo")} referrerPolicy="no-referrer" />
      </button>)}</div>
  );
  if (message.kind === "sticker" && message.sticker) {
    const { source, width, height, frames } = message.sticker;
    return <span role="img" aria-label={t("zalo.sticker")} className="att zalo-sticker" style={{
      width, height, backgroundImage: `url(${JSON.stringify(source)})`,
      backgroundSize: frames > 1 ? `${width * frames}px ${height}px` : "contain",
      ...(frames > 1 && { "--sticker-end": `-${width * frames}px`, animation: `zalo-sticker-frames ${frames / 12}s steps(${frames}) infinite` }),
    } as CSSProperties} />;
  }
  return <button type="button" className="att-play" onClick={openZalo}>{t(`zalo.${message.kind}`)}</button>;
}

// Hội thoại đọc từ trang chat.zalo.me mà main đang mở ẩn; gửi cũng đi qua ô soạn của trang đó.
export function ZaloChat() {
  const t = useT();
  const emoticons = useEmoticons();
  const zoomItems = useZoomItems();
  const [view, setView] = useState<ZaloThreadView>({});
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const sendInFlight = useRef(false);
  const [shaking, setShaking] = useState(false);
  const [photo, setPhoto] = useState<{ src: string; trigger: HTMLButtonElement }>();
  const history = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const seen = useRef<Set<string>>(undefined);
  const messages = view.thread?.messages ?? [];
  const name = view.thread?.name || "Zalo";
  const shake = () => {
    playSound("buzz.wav");
    window.ym.buzz();
    setShaking(true);
    setTimeout(() => setShaking(false), 500);
  };

  useEffect(() => {
    let changed = false;
    const off = window.ym.onZaloThread(next => { changed = true; setView(next); });
    void window.ym.zaloThread().then(initial => { if (!changed) setView(initial); });
    return off;
  }, []);

  useEffect(() => {
    if (!view.thread) return;
    // Chỉ tin mới ở cuối mới kêu; tin cũ tải thêm khi cuộn thì không.
    const known = seen.current;
    const last = view.thread.messages.at(-1);
    // Cửa sổ bật vì tin đến (#zaloChat/<id>/incoming): lần đọc đầu có tin cuối của người kia thì cũng kêu một lần.
    const woke = !known && location.hash.endsWith("/incoming");
    if ((known || woke) && last && !last.mine && !known?.has(last.id)) {
      if (isBuzz(last)) shake();
      else playSound("message.wav");
    }
    seen.current = new Set([...known ?? [], ...view.thread.messages.map(message => message.id)]);
  }, [view.thread]);

  useLayoutEffect(() => {
    const el = history.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [view.thread]);

  const send = async (text: string) => {
    if (sendInFlight.current || !view.thread) return false;
    sendInFlight.current = true;
    setSending(true);
    setError(undefined);
    const buzz = isBuzzText(text);
    try {
      const result = await window.ym.zaloSend(buzz ? BUZZ : text);
      if (result.ok) {
        pinned.current = true;
        if (history.current) history.current.scrollTop = history.current.scrollHeight;
        if (buzz) shake();
        return true;
      }
      setError(t(`zalo.send.${result.error ?? "unavailable"}`));
      // Chưa chắc đã gửi hay chưa thì không giữ chữ, tránh bấm Gửi lần nữa thành tin trùng.
      return result.error === "unconfirmed";
    } catch {
      setError(t("zalo.send.unavailable"));
      return false;
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  };

  const avatar = useAvatar(view.thread?.avatar);
  const myAvatar = useAvatar();
  const menus: Menu[] = [
    { label: t("menu.conversation"), items: [{ label: t("zalo.open"), onClick: () => window.ym.openZaloWeb() }, { label: t("menu.closeWindow"), onClick: () => window.ym.close() }] },
    { label: t("menu.edit"), items: [{ label: t("menu.copy"), onClick: () => document.execCommand("copy") }, { label: t("menu.selectAll"), onClick: () => document.execCommand("selectAll") }] },
    { label: t("menu.view"), items: [...zoomItems] },
    { label: t("menu.actions"), items: [{ label: t("menu.buzz"), disabled: !view.thread || sending, onClick: () => void send(BUZZ) }] },
    { label: t("menu.help"), items: [{ label: t("menu.about"), onClick: () => window.ym.showAbout() }] },
  ];

  return (
    <div className={shaking ? "shake" : ""} style={{ height: "100%" }}>
      <Frame title={name} icon={<ProviderIcon provider="zalo" />} menus={menus}>
        <div className="im-toolbar">
          <ToolbarButton icon="images/video.png" w={24} h={31} label={t("im.video")} />
          <ToolbarButton icon="images/voice.png" w={21} h={32} label={t("im.voice")} />
          <div className="tb-spacer" />
          <ToolbarButton icon="IMWindow/Activities.png" w={33} h={31} label={t("zalo.open")} onClick={() => window.ym.openZaloWeb()} />
        </div>
        <div className="im-main">
          <div className="im-left">
            <div className="im-history" ref={history} onScroll={event => {
              const el = event.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}>
              {!view.thread && !view.error && <div className="stamp" role="status">{t("im.loading")}</div>}
              {view.error && <div className="send-error" role="alert">{t("zalo.unavailable")}</div>}
              {messages.map((message, index) => (
                <div key={message.id}>
                  {message.date && message.date !== messages[index - 1]?.date && <div className="stamp">{message.date}</div>}
                  <div className="line" title={message.time}>
                    <span className={`who ${message.mine ? "me" : "them"}`}>{message.mine ? t("im.you") : message.sender ?? name}</span>:{" "}
                    {isBuzz(message) ? <span className="buzz">{BUZZ}</span> : <>
                      <ZaloMedia message={message} onView={(src, trigger) => setPhoto({ src, trigger })} />
                      {message.kind !== "file" && <ZaloText message={message} emoticons={emoticons} />}
                    </>}
                  </div>
                </div>
              ))}
            </div>
            {error && <div className="composer-error send-error" role="alert">{error}</div>}
            <Composer contactId={view.thread?.id} disabled={!view.thread || sending} onSend={send} textOnly maxLength={3000} />
          </div>
          <DisplayImages them={<Avatar src={avatar} size={96} />} me={<Avatar src={myAvatar} size={48} />} />
        </div>
        <div className="im-statusbar"><span className="grow" /><Icon src="images/resize_ctrl.png" w={16} h={16} /></div>
        {photo && <button type="button" className="viewer zalo-viewer" autoFocus aria-label={t("im.closeImage")}
          onClick={() => { setPhoto(undefined); photo.trigger.focus(); }}
          onKeyDown={event => { if (event.key === "Escape") event.currentTarget.click(); }}>
          <img src={photo.src} alt={t("zalo.photo")} referrerPolicy="no-referrer" />
        </button>}
      </Frame>
    </div>
  );
}
