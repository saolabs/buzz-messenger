export const ZALO_ROWS = "#conversationListId [anim-data-id]";

// Runs in the isolated world of the official Zalo inbox. It uses only rendered UI.
function waitForInboxChange(previous: string, rowsSelector: string): Promise<string | null> {
  function avatarOf(root: Element | null) {
    const image = root?.querySelector("img");
    const src = image?.currentSrc || image?.getAttribute("src");
    if (!src || src.length > 2048) return undefined;
    try {
      const url = new URL(src, location.href);
      const official = ["zadn.vn", "zdn.vn"].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
      if (url.protocol === "https:" && official && !url.username && !url.password) return url.href;
    } catch { /* An unavailable avatar falls back to the Buzz skin. */ }
  }

  function readInbox() {
    const nav = document.querySelector("nav#sidebarNav");
    if (!nav || !document.querySelector("input#contact-search-input")) return null;
    const profile = nav.querySelector(".nav__tabs__zalo #avatar") ?? nav.querySelector(".nav__tabs__zalo");
    const name = profile?.getAttribute("title")?.trim() || profile?.querySelector("[title]")?.getAttribute("title")?.trim();
    const selected = document.querySelector("#conversationListId .conv-item.selected")?.closest("[anim-data-id]");
    const header = document.querySelector("#chatViewContainer header");
    const headerName = header?.querySelector(".header-title")?.textContent?.replace(/\s+/g, " ").trim();
    const hasOnlineBadge = (scope: Element | null | undefined) => {
      const badge = scope?.querySelector(".zavatar-online");
      return !!badge && !badge.closest("[hidden], [aria-hidden='true']") && getComputedStyle(badge).display !== "none";
    };
    const headerOnline = hasOnlineBadge(header?.querySelector("#ava_chat_box_view"));
    const contacts = Array.from(document.querySelectorAll(rowsSelector)).flatMap(row => {
      const id = row.getAttribute("anim-data-id");
      const name = row.querySelector(".conv-item-title__name")?.textContent.trim();
      if (!id || !name) return [];
      const message = row.querySelector(".conv-message") ?? row.querySelector(".conv-item-body__main");
      const preview = message?.textContent.replace(/\s+/g, " ").trim();
      const avatar = row.querySelector(".conv-item__avatar");
      const online = hasOnlineBadge(avatar)
        || (row === selected && headerOnline && headerName === name.replace(/\s+/g, " "));
      return [{ id, name, status: online ? "online" : "unknown", avatar: avatarOf(avatar),
        unread: !!row.querySelector(".conv-action__unread-v2, .conv-action__unread, .conv-message.unread"), preview }];
    });
    return JSON.stringify({ name, avatar: avatarOf(profile), contacts });
  }

  return new Promise(resolve => {
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      scheduled = undefined;
      const snapshot = readInbox();
      if (snapshot !== null && snapshot !== previous) finish(snapshot);
    };
    const observer = new MutationObserver(() => { scheduled ??= setTimeout(check, 200); });
    const finish = (snapshot: string | null) => {
      observer.disconnect();
      clearTimeout(scheduled);
      clearTimeout(deadline);
      resolve(snapshot);
    };
    observer.observe(document.body, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["src", "srcset", "title", "class", "anim-data-id", "hidden", "aria-hidden"] });
    if (!previous) deadline = setTimeout(() => finish(readInbox()), 15000);
    check();
  });
}

export function zaloInboxProbe(previous: string) {
  return `(${waitForInboxChange.toString()})(${JSON.stringify(previous)}, ${JSON.stringify(ZALO_ROWS)})`;
}
