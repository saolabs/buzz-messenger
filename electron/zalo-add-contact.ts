import { normalizeZaloPhone, type ZaloAddContactResult } from "../src/core/zalo.ts";

// Runs in Zalo Web's isolated world. Only the visible, official add-friend UI is used.
async function addContact(phone: string, normalizePhone: typeof normalizeZaloPhone): Promise<ZaloAddContactResult> {
  const visible = (element: Element) =>
    element.getClientRects().length > 0 && !element.closest("[hidden], [aria-hidden='true']");
  const text = (value?: string | null) => value?.replace(/\s+/g, " ").trim().toLocaleLowerCase() ?? "";
  const roots = () => Array.from(document.querySelectorAll<HTMLElement>(".zl-modal")).filter(visible);
  const controls = (scope: HTMLElement, labels: string[]) => Array.from(scope.querySelectorAll<HTMLElement>(
    "button, [role='button'], .z--btn--v2, .z-btn, a, [data-translate-inner]",
  )).filter(control => {
    if (!visible(control) || control.closest(":disabled, [aria-disabled='true'], [data-disabled='true'], .--disabled")) return false;
    return [control.textContent, control.getAttribute("title"), control.getAttribute("aria-label")].some(label => labels.includes(text(label)));
  }).flatMap(control => {
    const button = control.closest<HTMLElement>("button, [role='button'], .z--btn--v2, .z-btn, a");
    return button && scope.contains(button) ? [button] : [];
  }).filter((control, i, all) => all.indexOf(control) === i);
  const one = <T,>(items: T[]) => items.length === 1 ? items[0] : undefined;
  const wait = async <T,>(read: () => T | undefined, timeout: number): Promise<T | undefined> => {
    const deadline = Date.now() + timeout;
    do {
      const value = read();
      if (value !== undefined) return value;
      await new Promise(resolve => setTimeout(resolve, 60));
    } while (Date.now() < deadline);
  };
  const close = (scope: HTMLElement) => {
    if (!scope.isConnected || !visible(scope)) return;
    const button = one(controls(scope, ["đóng", "close", "hủy", "cancel", ""]))
      ?? scope.querySelector<HTMLElement>(".zl-modal__close, [data-translate-title='STR_CLOSE'], [icon='outline-close']");
    if (button && visible(button)) button.click();
  };
  if (location.origin !== "https://chat.zalo.me" || !document.querySelector("#sidebarNav") || !document.querySelector("#contact-search-input")) {
    return "unavailable";
  }
  if (roots().length) return "review";
  const opener = one(Array.from(document.querySelectorAll<HTMLElement>("[data-id='btn_Main_AddFrd']")).filter(visible));
  if (!opener) return "unavailable";
  opener.click();
  const findForm = () => {
    const modal = one(roots());
    if (!modal) return;
    const input = one(Array.from(modal.querySelectorAll<HTMLInputElement>(
      "input[type='tel'], input[placeholder], input[data-translate-placeholder]",
    )).filter(el => visible(el) && (el.type === "tel" || /^(số điện thoại|phone number)\s*$/.test(text(el.placeholder)))));
    return input && { modal, input };
  };
  const form = await wait(findForm, 2000);
  if (!form) return "review";
  const { modal, input } = form;
  // The observed dialog defaults to Việt Nam. Let Zalo handle a different country selection.
  if (!modal.textContent?.includes("+84")) return "review";
  const addLabels = ["kết bạn", "thêm bạn", "add friend", "add as friend"];
  const confirmLabels = ["gửi lời mời", "gửi lời mời kết bạn", "send request", "send friend request"];
  const oldControls = new Set(controls(modal, addLabels));
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setValue || !normalizePhone(phone)) return "invalid";
  setValue.call(input, phone);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const search = await wait(() => input.value === phone && one(controls(modal, ["tìm kiếm", "search"])) || undefined, 1800);
  if (!search || !modal.isConnected) return "review";
  search.click();

  const matchesPhone = (scope: HTMLElement) => Array.from(scope.textContent?.matchAll(/(?:\(\+84\)|\+84)?[\d(). -]{9,22}/g) ?? [])
    .some(match => {
      const digits = match[0].replace(/\D/g, "");
      return normalizePhone(digits) === phone || (digits.startsWith("840") && digits.slice(2) === phone);
    });
  const hasLabel = (scope: HTMLElement, names: string[]) => {
    if (controls(scope, names).length) return true;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (names.includes(text(node.textContent)) && node.parentElement && visible(node.parentElement)) return true;
    }
    return false;
  };
  const states = (scope: HTMLElement) => {
    if (hasLabel(scope, ["đã gửi lời mời", "thu hồi lời mời", "request sent", "cancel request"])) return "pending";
    if (hasLabel(scope, ["đã là bạn bè", "xóa bạn", "xoá bạn", "hủy kết bạn", "already friends", "unfriend"])) return "already";
    if (/không tìm thấy|no results found|couldn.t find/.test(text(scope.innerText))) return "notFound";
  };
  const profileTitles = ["thông tin tài khoản", "account information", "profile information"];
  const messageLabels = ["nhắn tin", "message", "send message"];
  let messageOnly: { profile: HTMLElement; since: number } | undefined;
  const result = await wait(() => {
    if (input.isConnected && input.value !== phone) return { state: "review" } as const;
    // The official profile can open in a new dialog or replace the lookup dialog.
    const profiles = roots().filter(el => (el !== modal || !input.isConnected || !visible(input))
      && hasLabel(el, profileTitles));
    if (profiles.length > 1) return;
    const profile = one(profiles);
    if (profile) {
      const state = states(profile);
      if (state) return { state, scope: profile } as const;
      const add = one(controls(profile, addLabels));
      if (add) return { scope: profile, add } as const;
      if (controls(profile, addLabels).length === 0 && hasLabel(profile, messageLabels)) {
        if (messageOnly?.profile !== profile) messageOnly = { profile, since: Date.now() };
        // Wait briefly for remaining profile actions to render before classifying a message-only result.
        if (Date.now() - messageOnly.since >= 700) return { state: "found", scope: profile } as const;
      } else messageOnly = undefined;
      return;
    }
    messageOnly = undefined;
    if (!visible(modal)) return;
    const results = controls(modal, addLabels).flatMap(add => {
      if (oldControls.has(add)) return [];
      for (let scope = add.parentElement; scope && scope !== modal && !scope.contains(input); scope = scope.parentElement) {
        const avatars = scope.querySelectorAll(".zavatar").length;
        if (avatars > 1) break;
        if (avatars === 1 && matchesPhone(scope) && one(controls(scope, addLabels)) === add) return [{ scope, add }];
      }
      return [];
    });
    const found = one(results);
    if (found) return found;
    if (states(modal) === "notFound") return { state: "notFound", scope: modal } as const;
  }, 6500);
  if (!result) return "review";
  if ("state" in result) {
    if (result.scope) close(result.scope);
    if (result.scope && result.scope !== modal) close(modal);
    return result.state ?? "review";
  }
  if (!visible(result.add) || !visible(result.scope) || (input.isConnected && input.value !== phone)) return "review";
  const previous = new Set(roots());
  result.add.click();
  const sent = await wait(() => {
    const confirmation = one(roots().filter(root => !previous.has(root)));
    if (confirmation) {
      const submit = one(controls(confirmation, [...confirmLabels, ...addLabels]));
      const heading = text(confirmation.querySelector(".zl-modal__title, h2, h3")?.textContent ?? confirmation.innerText?.split("\n")[0]);
      if (submit && [...confirmLabels, ...addLabels, "lời mời kết bạn", "friend request"].includes(heading)) {
        submit.click();
        previous.add(confirmation);
      }
    }
    const state = states(result.scope);
    return state === "pending" || (state === "already" && visible(result.scope)) ? "sent" : undefined;
  }, 4500);
  if (sent) {
    if (result.scope !== modal && roots().includes(result.scope)) close(result.scope);
    close(modal);
  }
  return sent ?? "unconfirmed";
}

export const zaloAddContactProbe = (phone: string) =>
  `(${addContact.toString()})(${JSON.stringify(phone)}, ${normalizeZaloPhone.toString()})`;
