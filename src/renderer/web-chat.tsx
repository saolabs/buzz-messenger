import { useContext, useEffect, useRef, useState } from "react";
import { CHAT_PROVIDERS, type WebChatProvider, type WebChatStatus } from "../core/chat-providers.ts";
import { Frame } from "./frame.tsx";
import { useT } from "./i18n.ts";
import { ProviderIcon } from "./provider-icon.tsx";
import { ViewContext } from "./skin.tsx";

export function WebChat({ provider }: { provider: WebChatProvider }) {
  const title = CHAT_PROVIDERS[provider].label;
  const { zoom } = useContext(ViewContext);
  const [status, setStatus] = useState<WebChatStatus>("loading");
  const anchor = useRef<HTMLDivElement>(null);
  const t = useT();

  useEffect(() => {
    document.title = title;
    return window.ym.onWebChatStatus(setStatus);
  }, [title]);

  useEffect(() => {
    const node = anchor.current;
    if (!node) return;
    const layout = () => {
      const { x, y, width, height } = node.getBoundingClientRect();
      window.ym.layoutWebChat({ x, y, width, height });
    };
    const observer = new ResizeObserver(layout);
    observer.observe(node);
    layout();
    return () => observer.disconnect();
  }, [zoom]);

  return (
    <Frame title={title} icon={<ProviderIcon provider={provider} />} menus={[]}>
      <div className="web-chat-actions">
        <button type="button" className="provider-action" onClick={() => window.ym.openWebChatInBrowser()}>{t("providers.browser")}</button>
      </div>
      <div className="web-chat-content" ref={anchor}>
        {status !== "ready" && (
          <div className="web-chat-status">
            <p role={status === "failed" ? "alert" : "status"}>{t(`providers.${status}`, { service: title })}</p>
            {status === "failed" && <button type="button" className="provider-action" onClick={() => window.ym.retryWebChat()}>{t("providers.retry")}</button>}
          </div>
        )}
      </div>
    </Frame>
  );
}
