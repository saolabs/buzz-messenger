import { createRoot } from "react-dom/client";
import { MessengerWindow } from "./buddy.tsx";
import { HomeWindow } from "./home.tsx";
import { ImWindow } from "./im.tsx";
import { LangContext } from "./i18n.ts";
import { useEffect } from "react";
import { ZOOMS } from "../core/types.ts";
import { isWebChatProvider } from "../core/chat-providers.ts";
import { SkinContext, useSettings, useSkinColors, ViewContext } from "./skin.tsx";
import "./styles.css";
import { WebChat } from "./web-chat.tsx";
import { VnChat } from "./vn-chat.tsx";
import { ZaloChat } from "./zalo-chat.tsx";
import { ZaloAddContact } from "./zalo-add-contact.tsx";

function App() {
  const { settings, skins } = useSettings();
  useSkinColors(settings?.skin ?? null);
  const zoom = settings?.zoom ?? 1.25;
  // Ctrl/⌘ + / - / 0: phóng to, thu nhỏ, về 125% (giống trình duyệt).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const i = ZOOMS.indexOf(zoom);
      const next = e.key === "=" || e.key === "+" ? ZOOMS[i + 1] : e.key === "-" ? ZOOMS[i - 1] : e.key === "0" ? 1.25 : undefined;
      if (next === undefined && !["=", "+", "-", "0"].includes(e.key)) return;
      e.preventDefault();
      if (next !== undefined) window.ym.setSettings({ zoom: next });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);
  if (!settings) return null;
  document.documentElement.lang = settings.lang;
  document.documentElement.style.setProperty("--ts", String(settings.textSize));
  const [view, provider, flag] = location.hash.slice(1).split("/");
  const webChat = view === "webChat" && isWebChatProvider(provider);
  return (
    <SkinContext value={settings.skin}>
      <ViewContext value={{ zoom, textSize: settings.textSize, tabbed: settings.tabbed }}>
        <LangContext value={settings.lang}>
          {view === "im" ? <ImWindow /> : view === "messenger" ? <MessengerWindow skins={skins} /> : view === "vnChat" && provider ? <VnChat username={decodeURIComponent(provider)} incoming={flag === "incoming"} /> : view === "zaloChat" ? <ZaloChat /> : view === "zaloAddContact" ? <ZaloAddContact /> : webChat ? <WebChat provider={provider} /> : <HomeWindow skins={skins} />}
        </LangContext>
      </ViewContext>
    </SkinContext>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
