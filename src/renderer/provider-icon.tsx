import { CHAT_PROVIDERS, type ChatProvider } from "../core/chat-providers.ts";
import type { ReactNode } from "react";
const zaloIcon = new URL("./zalo.png", import.meta.url).href;
const vn360plusIcon = new URL("./vn360plus.svg", import.meta.url).href;

// VN360Plus không nằm trong CHAT_PROVIDERS (không phải web chat) nhưng vẫn có tab và icon riêng.
export type IconProvider = ChatProvider | "vn360plus";

const icons: Record<IconProvider, ReactNode> = {
  vn360plus: <img src={vn360plusIcon} alt="" />,
  messenger: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#0866ff" d="M12 1a11 10.4 0 0 0-7 18.4V23l3.4-1.9c1.1.4 2.3.6 3.6.6a11 10.4 0 1 0 0-20.7Z" />
      <path fill="#fff" d="m5.7 14.5 4.2-5.2c.4-.5.9-.6 1.4-.2l2.1 1.6 3.6-2.1c.6-.4 1.2.2.8.8l-4.2 5.2c-.4.5-.9.6-1.4.2l-2.1-1.6-3.6 2.1c-.6.4-1.2-.2-.8-.8Z" />
    </svg>
  ),
  zalo: <img src={zaloIcon} alt="" />,
};

export function ProviderIcon({ provider, announce = false }: { provider: IconProvider; announce?: boolean }) {
  return <span className="provider-icon" role={announce ? "img" : undefined} aria-label={announce ? (provider === "vn360plus" ? "VN360Plus" : CHAT_PROVIDERS[provider].label) : undefined} aria-hidden={announce ? undefined : true}>{icons[provider]}</span>;
}
