export const CHAT_PROVIDERS = {
  messenger: { label: "Messenger" },
  zalo: {
    label: "Zalo",
    web: {
      url: "https://chat.zalo.me/",
      signInOrigin: "https://id.zalo.me",
      signInRedirectOrigins: ["https://jr.zaloapp.com", "https://jr.chat.zalo.me"],
      origins: ["https://chat.zalo.me", "https://id.zalo.me"],
    },
  },
} as const;

export type ChatProvider = keyof typeof CHAT_PROVIDERS;
export type WebChatProvider = { [K in ChatProvider]: typeof CHAT_PROVIDERS[K] extends { web: object } ? K : never }[ChatProvider];
export type WebChatStatus = "loading" | "ready" | "failed";
export type WebChatBounds = { x: number; y: number; width: number; height: number };

export const CHAT_PROVIDER_IDS = Object.keys(CHAT_PROVIDERS) as ChatProvider[];

export function isWebChatProvider(value: unknown): value is WebChatProvider {
  return CHAT_PROVIDER_IDS.some(id => id === value && "web" in CHAT_PROVIDERS[id]);
}

export function allowsWebChatUrl(provider: WebChatProvider, value: string) {
  try {
    const url = new URL(value);
    const { origins } = CHAT_PROVIDERS[provider].web;
    return url.protocol === "https:" && !url.username && !url.password && origins.some(origin => origin === url.origin);
  } catch {
    return false;
  }
}

export function allowsWebChatSignInRedirect(provider: WebChatProvider, source: string, destination: string) {
  const { signInOrigin, signInRedirectOrigins } = CHAT_PROVIDERS[provider].web;
  try {
    const from = new URL(source);
    const to = new URL(destination);
    if (from.protocol !== "https:" || to.protocol !== "https:" || to.username || to.password) return false;
    return from.origin === signInOrigin && signInRedirectOrigins.some(origin => origin === to.origin);
  } catch {
    return false;
  }
}
