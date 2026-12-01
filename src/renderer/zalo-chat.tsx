import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
const isBuzz = (message: ZaloMessage) => message.kind === "text" && /^buzz!+$/i.test(message.text.trim());

// Hội thoại đọc từ trang chat.zalo.me mà main đang mở ẩn; gửi cũng đi qua ô soạn của trang đó.
export function ZaloChat() {
  const t = useT();
  const emoticons = useEmoticons();
  const zoomItems = useZoomItems();
  const [view, setView] = useState<ZaloThreadView>({});
  const [error, setError] = useState<string>();
  const [shaking, setShaking] = useState(false);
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
    if (known && last && !last.mine && !known.has(last.id)) {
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
    setError(undefined);
    const result = await window.ym.zaloSend(isBuzz({ kind: "text", text } as ZaloMessage) ? BUZZ : text);
    if (result.ok) { pinned.current = true; if (/^buzz!+$/i.test(text.trim())) shake(); return true; }
    setError(t(`zalo.send.${result.error ?? "unavailable"}`));
    // Chưa chắc đã gửi hay chưa thì không giữ chữ, tránh bấm Gửi lần nữa thành tin trùng.
    return result.error === "unconfirmed";
  };

  const avatar = useAvatar(view.thread?.avatar);
  const myAvatar = useAvatar();
  const menus: Menu[] = [
    { label: t("menu.conversation"), items: [{ label: t("zalo.open"), onClick: () => window.ym.openZaloWeb() }, { label: t("menu.closeWindow"), onClick: () => window.ym.close() }] },
    { label: t("menu.edit"), items: [{ label: t("menu.copy"), onClick: () => document.execCommand("copy") }, { label: t("menu.selectAll"), onClick: () => document.execCommand("selectAll") }] },
    { label: t("menu.view"), items: [...zoomItems] },
    { label: t("menu.actions"), items: [{ label: t("menu.buzz"), disabled: !view.thread, onClick: () => void send(BUZZ) }] },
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
                      {message.image && (message.kind === "sticker" || message.kind === "photo")
                        ? <img className="att-image" src={message.image} alt={t(`zalo.${message.kind}`)} style={{ maxWidth: message.kind === "sticker" ? 120 : 240 }} onClick={() => window.ym.openZaloWeb()} />
                        : message.kind !== "text" && <button className="att-play" onClick={() => window.ym.openZaloWeb()}>{t(`zalo.${message.kind}`)}</button>}{" "}
                      <Rich text={zaloText(message.text)} emoticons={emoticons} />
                    </>}
                  </div>
                </div>
              ))}
              {error && <div className="send-error" role="alert">{error}</div>}
            </div>
            <Composer contactId={view.thread?.id} disabled={!view.thread} onSend={send} textOnly maxLength={3000} />
          </div>
          <DisplayImages them={<Avatar src={avatar} size={96} />} me={<Avatar src={myAvatar} size={48} />} />
        </div>
        <div className="im-statusbar"><span className="grow" /><Icon src="images/resize_ctrl.png" w={16} h={16} /></div>
      </Frame>
    </div>
  );
}
