import { useEffect, useId, useRef, useState } from "react";
import { CHAT_PROVIDER_IDS, CHAT_PROVIDERS, type ChatProvider } from "../core/chat-providers.ts";
import type { ContactView, SignIn, Status, WebChatConnections } from "../core/types.ts";
import { ContactList, Login, MePanel, PinDialog, SearchBar, SkinPicker, Updates, useContacts, useSession } from "./buddy.tsx";
import { Frame, useZoomItems, type Menu } from "./frame.tsx";
import { LANGS, useLang, useT, type Lang } from "./i18n.ts";
import { ProviderIcon } from "./provider-icon.tsx";
import { Icon, Slice } from "./skin.tsx";
import { useVnSession, vnErrorKey } from "./vn-chat.tsx";

const HOME_PROVIDERS = ["vn360plus", ...CHAT_PROVIDER_IDS] as const;
type HomeProvider = "vn360plus" | ChatProvider;
type ContactFilter = "all" | HomeProvider;
const providerName = (provider: HomeProvider) => provider === "vn360plus" ? "VN360Plus" : CHAT_PROVIDERS[provider].label;

function ProviderTabs({ selected, connected, panelId, onSelect }: {
  selected?: HomeProvider;
  connected: Record<HomeProvider, boolean>;
  panelId: string;
  onSelect: (provider: HomeProvider) => void;
}) {
  const t = useT();
  return (
    <div className="fl-tabs provider-tabs" role="tablist" aria-label={t("providers.label")} onKeyDown={event => {
      const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
      const current = tabs.indexOf(event.target as HTMLButtonElement);
      let next: number;
      switch (event.key) {
        case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
        case "ArrowRight": next = (current + 1) % tabs.length; break;
        case "Home": next = 0; break;
        case "End": next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      tabs[next]?.focus();
    }}>
      {HOME_PROVIDERS.map((provider, index) => {
        const active = selected === provider;
        return (
          <Slice key={provider} src={index === 0 ? "FriendList/TabLeft.png" : "FriendList/TabRight.png"} n={8}
            states={active ? [4, 6, 5] : [0, 2, 1]} m={[7, 11, 17, 9]} className="provider-tab-skin btn">
            <button type="button" role="tab" id={`${panelId}-${provider}`} aria-selected={active} aria-controls={panelId}
              tabIndex={active || (!selected && index === 0) ? 0 : -1} onClick={() => onSelect(provider)}
              className={`fl-tab${active ? " checked" : ""}`}
              title={t(connected[provider] ? "providers.showContacts" : "providers.connect", { service: providerName(provider) })}>
              <ProviderIcon provider={provider} />
              <span className="provider-tab-label">{provider === "vn360plus" ? "VN 360 Plus" : providerName(provider)}</span>
            </button>
          </Slice>
        );
      })}
    </div>
  );
}

function ProfilePicker({ selected, connected, onSelect }: {
  selected: HomeProvider;
  connected: Record<HomeProvider, boolean>;
  onSelect: (provider: HomeProvider) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const closePicker = () => { setOpen(false); trigger.current?.focus(); };
  return (
    <div className="me-profile-picker" ref={root} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (open && event.key === "Escape") { event.stopPropagation(); closePicker(); }
    }}>
      <button type="button" className="profile-picker-toggle" ref={trigger} aria-label={t("me.chooseProfile")}
        title={t("me.chooseProfile")} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>
        <Icon src="images/single_arrow_down.png" w={7} h={5} className="profile-picker-arrow" />
      </button>
      {open && <div id={id} className="menu-popup profile-picker-menu" role="group" aria-label={t("me.chooseProfile")}>
        {HOME_PROVIDERS.map(provider => (
          <button type="button" key={provider} className="menu-row profile-picker-option" aria-pressed={selected === provider}
            disabled={!connected[provider]} onClick={() => { onSelect(provider); closePicker(); }}>
            <span className="menu-check" aria-hidden="true">{selected === provider ? "✓" : ""}</span>
            <ProviderIcon provider={provider} />
            <span>{providerName(provider)}</span>
            {!connected[provider] && <span className="profile-picker-unavailable">{t("me.profileDisconnected")}</span>}
          </button>
        ))}
      </div>}
    </div>
  );
}

export function HomeWindow({ skins }: { skins: string[] }) {
  const t = useT();
  const lang = useLang();
  const zoomItems = useZoomItems();
  const session = useVnSession();
  const messenger = useSession();
  const [webConnections, setWebConnections] = useState<WebChatConnections>({});
  const [requestedFilter, setRequestedFilter] = useState<ContactFilter>();
  const [lastConnected, setLastConnected] = useState<HomeProvider>();
  const [restoring, setRestoring] = useState(true);
  const [profileProvider, setProfileProvider] = useState<HomeProvider>();
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState(false);
  const [status, setStatus] = useState<Status>("online");
  const [tab, setTab] = useState<"contacts" | "updates">("contacts");
  const [queries, setQueries] = useState<Partial<Record<ContactFilter, string>>>({});
  const [picker, setPicker] = useState(false);
  const [pinDialog, setPinDialog] = useState(false);
  const submission = useRef(0);
  const panelId = useId();
  const signedIn = session.phase === "signedIn";
  const messengerConnected = messenger?.phase === "signedIn";
  const contactsFromMessenger = useContacts(messengerConnected);
  const zalo = webConnections.zalo;
  const connected = { vn360plus: signedIn, messenger: messengerConnected, zalo: !!zalo };
  const connectedProviders = HOME_PROVIDERS.filter(provider => connected[provider]);
  const fallback = lastConnected && connected[lastConnected] ? lastConnected : connectedProviders[0];
  const filter = requestedFilter === "all" || (requestedFilter && connected[requestedFilter]) ? requestedFilter : fallback;
  const visibleProfile = profileProvider && connected[profileProvider] ? profileProvider : filter === "all" ? connectedProviders[0] : filter;
  const loginProvider = visibleProfile && (requestedFilter === "vn360plus" || requestedFilter === "messenger") && !connected[requestedFilter]
    ? requestedFilter : undefined;
  const selectedTab = loginProvider ?? (filter === "all" ? undefined : filter);
  const addContact = selectedTab === "zalo" && connected.zalo ? window.ym.openZaloAddContact : undefined;
  useEffect(() => {
    let changed = false;
    const unsubscribe = window.ym.onWebChatConnections(connections => { changed = true; setWebConnections(connections); });
    void window.ym.webChatConnections().then(connections => { if (!changed) setWebConnections(connections); });
    return () => { changed = true; unsubscribe(); };
  }, []);
  useEffect(() => {
    let current = true;
    const unsubscribe = window.ym.onProvidersRestored(() => setRestoring(false));
    void window.ym.restoringProviders().then(pending => { if (current && !pending) setRestoring(false); });
    return () => { current = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (filter && filter !== "all") setLastConnected(filter);
  }, [filter]);
  const signIn = async ({ username, password, remember, autoSignIn }: SignIn) => {
    if (submitting || session.error === "storage") return;
    const run = ++submission.current;
    setSubmitting(true);
    setLocalError(false);
    try { await window.ym.vnSignIn({ login: username, password, remember, autoSignIn }); }
    catch { if (submission.current === run) setLocalError(true); }
    finally { if (submission.current === run) setSubmitting(false); }
  };
  const cancel = () => {
    submission.current++;
    setSubmitting(false);
    window.ym.vnCancelSignIn();
  };
  const menus: Menu[] = [
    {
      label: t("menu.messenger"),
      items: [
        ...(signedIn ? [{ label: t("vn360plus.signOut"), onClick: () => void window.ym.vnSignOut().catch(() => setLocalError(true)) }] : []),
        { label: t("menu.skin"), onClick: () => setPicker(true) },
        ...Object.entries(LANGS).map(([key, label]) => ({ label, checked: key === lang, onClick: () => window.ym.setSettings({ lang: key as Lang }) })),
        "-",
        { label: t("menu.exit"), onClick: () => window.ym.close() },
      ],
    },
    ...(visibleProfile ? [
      { label: t("menu.view"), items: [
        { label: t("providers.allContacts"), checked: !loginProvider && filter === "all" && tab === "contacts", onClick: () => {
          setRequestedFilter("all");
          setTab("contacts");
        } },
        { label: t(tab === "contacts" ? "tab.updates" : "tab.contacts"), onClick: () => {
          setRequestedFilter(filter);
          setTab(tab === "contacts" ? "updates" : "contacts");
        } },
        "-" as const,
        ...zoomItems,
      ] },
      { label: t("menu.contacts"), items: [{ label: t("menu.addContact"), disabled: !addContact, onClick: addContact }, { label: t("menu.addGroup"), disabled: true }] },
      { label: t("menu.actions"), items: [{ label: t("menu.sendIm"), disabled: true }] },
    ] : []),
    { label: t("menu.help"), items: [{ label: t("menu.about"), onClick: () => window.ym.showAbout() }] },
  ];
  const selectProvider = (provider: HomeProvider) => {
    if (provider === "messenger" && !visibleProfile) {
      window.ym.openChatProvider(provider);
      return;
    }
    setRequestedFilter(provider);
    setTab("contacts");
    setPinDialog(false);
    if (!connected.messenger && provider === "messenger") window.ym.prepareMessengerSignIn();
    if (!connected.zalo && provider === "zalo") window.ym.openChatProvider(provider);
  };
  const providers = (
    <div className="provider-bar" role="group" aria-label={t("providers.label")}>
      {CHAT_PROVIDER_IDS.map(provider => (
        <button key={provider} type="button" onClick={() => selectProvider(provider)}
          title={t("providers.connect", { service: providerName(provider) })}>
          <ProviderIcon provider={provider} />{providerName(provider)}
        </button>
      ))}
    </div>
  );
  const error = localError ? "unavailable" : session.error;
  const preferences = session.preferences;
  const vnContacts: ContactView[] = signedIn ? session.friends.map(friend => ({
    id: friend.username,
    name: friend.name,
    status: "offline",
    unread: friend.unread > 0,
    preview: friend.last_message?.type === "buzz" ? "BUZZ!!!" : friend.last_message?.body,
  })) : [];
  const contacts = { vn360plus: vnContacts, messenger: contactsFromMessenger ?? [], zalo: zalo?.contacts ?? [] };
  const openContact = { vn360plus: window.ym.openVnChat, messenger: undefined, zalo: (id: string) => window.ym.openWebChatContact("zalo", id) };
  const query = queries[filter ?? "all"] ?? "";
  const directory = (provider: HomeProvider, embedded = false) => tab === "contacts" ? (
    <ContactList key={provider} contacts={contacts[provider]} query={query} loading={provider === "messenger" && !contactsFromMessenger}
      onOpen={openContact[provider]} embedded={embedded} />
  ) : <Updates contacts={contacts[provider]} onOpen={openContact[provider]} embedded={embedded} />;
  const directoryHeader = (provider: HomeProvider, grouped = false) => (
    <div className="provider-list-header">
      <span className="provider-list-title">
        {grouped && <ProviderIcon provider={provider} />}
        {grouped ? providerName(provider) : `${t(`tab.${tab}`)} · ${providerName(provider)}`}
      </span>
      {provider !== "vn360plus" && <button type="button" className="provider-action" onClick={() => window.ym.openChatProvider(provider)}>
        {t("providers.openWindow", { service: providerName(provider) })}
      </button>}
    </div>
  );
  const name = visibleProfile === "messenger" ? messenger?.displayName ?? messenger?.username : visibleProfile === "vn360plus" && signedIn ? session.me.name : zalo?.name;
  const avatar = visibleProfile === "messenger" ? messenger?.avatar : visibleProfile === "vn360plus" && signedIn ? session.me.avatar_url || undefined : zalo?.avatar;
  const vnLogin = (
    <Login
      key={preferences?.username ?? ""}
      session={{
        phase: submitting || (!restoring && session.phase === "signingIn") ? "signingIn" : "signedOut",
        username: preferences?.username ?? "",
        remember: preferences?.remember ?? false,
        autoSignIn: preferences?.autoSignIn ?? false,
      }}
      savedPassword={preferences?.hasSavedSignIn}
      idHint={t("vn360plus.login")}
      errorText={error && t(vnErrorKey(error))}
      onInvisible={value => setStatus(value ? "offline" : "online")}
      signIn={input => void signIn(input)}
      cancel={cancel}
      afterButton={(!visibleProfile || restoring) && (
        <div className="login-providers">
          {!visibleProfile && providers}
          {restoring && <div className="login-restore-status" role="status">{t("providers.restoring")}</div>}
        </div>
      )}
      accountLinks={<>
        <button type="button" onClick={() => window.ym.vnRegister()}>{t("vn360plus.signUp")}</button>
        <button type="button" disabled title={t("vn360plus.forgotUnavailable")}>{t("vn360plus.forgot")}</button>
      </>}
    />
  );
  const messengerLogin = messenger ? (
    <Login key={messenger.username} messenger inline session={messenger} onInvisible={value => setStatus(value ? "offline" : "online")}
      onPin={() => setPinDialog(true)} />
  ) : <div className="login" role="status">{t("providers.loading", { service: "Messenger" })}</div>;

  return (
    <Frame main menus={menus} onSkinButton={() => setPicker(!picker)}>
      {visibleProfile && filter ? (
        <>
          <MePanel name={name || providerName(visibleProfile)} avatar={avatar} status={status} onStatus={setStatus}
            profilePicker={<ProfilePicker selected={visibleProfile} connected={connected} onSelect={setProfileProvider} />} />
          <ProviderTabs selected={selectedTab} connected={connected} panelId={panelId} onSelect={selectProvider} />
          <div id={panelId} className="provider-tab-panel" role={selectedTab ? "tabpanel" : "region"}
            aria-labelledby={selectedTab ? `${panelId}-${selectedTab}` : undefined} aria-label={selectedTab ? undefined : t("providers.allContacts")}>
          {signedIn && error && <div role="alert" className="login-error">{t(vnErrorKey(error))}</div>}
          {loginProvider === "messenger" ? messengerLogin : loginProvider === "vn360plus" ? vnLogin : (
            <>
              {filter !== "all" && directoryHeader(filter)}
              {tab === "contacts" && <SearchBar query={query} onAdd={addContact} onQuery={value => setQueries(current => ({ ...current, [filter]: value }))} />}
              {filter === "all" ? (
                <div className="fl-box provider-directory">
                  {connectedProviders.map(provider => (
                    <section key={provider} aria-label={providerName(provider)}>
                      {directoryHeader(provider, true)}
                      {directory(provider, true)}
                    </section>
                  ))}
                </div>
              ) : directory(filter)}
            </>
          )}
          </div>
        </>
      ) : vnLogin}
      {pinDialog && messenger && loginProvider === "messenger" && <PinDialog session={messenger} onClose={() => setPinDialog(false)} />}
      {picker && <SkinPicker skins={skins} onClose={() => setPicker(false)} />}
    </Frame>
  );
}
