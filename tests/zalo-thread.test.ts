import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { downloadFile, guardSubmit, readThread } from "../electron/zalo-thread.ts";
import { normalizeZaloText, zaloText } from "../src/core/zalo.ts";

// Khung rút gọn theo cấu trúc thật của chat.zalo.me (lấy 02/12/2026, đã che nội dung).
const item = (id: number, me: boolean, content: string, head = "") => `<div class="chat-item flx chat-item-audit ${me ? "me" : ""}">${head}
  <div class="chat-content"><div id="bb_msg_id_${id}" class="chat-message ${me ? "me" : ""}"><div class="message-content-view">${content}
  <div class="reaction-emoji-list"><span class="emoji-sizer">/-strong</span></div></div></div></div></div>`;
const text = (value: string) => `<div class="text-message__container"><div data-component="message-text-content"><span data-component="text-container">${value}</span></div></div>`;

test("reads the open Zalo conversation and refuses any other one", () => {
  const { window } = new JSDOM(`<div id="conversationListId"><div anim-data-id="7"><div class="conv-item selected"></div></div></div>
    <main id="chatViewContainer"><div id="ava_chat_box_view"><div class="zavatar"><img src="https://s1-ava-talk.zadn.vn/a.jpg"></div></div><div class="header-title">Bạn</div>
    <div id="messageViewScroll"><div class="chat-date"><span class="content">Hôm nay</span></div>
    ${item(1, false, text('<span class="text">chào </span><span class="emoji-sizer">/-heart</span><a class="text-is-link">https://a.vn</a>'),
      '<div class="zavatar"><img src="https://s1-ava-talk.zadn.vn/b.jpg"></div>')}
    ${item(2, false, '<div class="photo-message-v2"><img class="zimg-el" src="blob:https://chat.zalo.me/abc"><img class="zimg-el" src="https://photo.zadn.vn/a.jpg"><img class="zimg-el" src="blob:https://example.test/private"></div>')}
    ${item(4, true, '<div class="sticker-message-content-wrapper"><div class="sticker sticker-message" style="background-image: url(&quot;https://zalo-api.zadn.vn/s.png&quot;)"></div></div>')}
    ${item(5, true, '<div class="sticker-message"></div>')}
    ${item(3, true, '<div class="file-message__content-title" title="bao-cao.pdf">bao</div><div class="file-message__content-info-container">1.51 MB</div><a class="file-message__actions download"></a><span class="card-send-time__sendTime">10:05</span>')}
    ${item(6, false, '<div class="voice-message"><div class="voice-message-normal" id="blob:https://chat.zalo.me/voice">00:04</div></div>')}
    </div></main>`, { url: "https://chat.zalo.me/" });
  Object.assign(globalThis, { document: window.document, location: window.location, Element: window.Element, getComputedStyle: window.getComputedStyle.bind(window) });
  assert.equal(readThread("8"), null);
  const thread = readThread("7")!;
  assert.equal(thread.name, "Bạn");
  assert.deepEqual(thread.messages.map(m => [m.id, m.mine, m.kind, zaloText(m.text), m.date, m.time]), [
    ["1", false, "text", "chào ❤️https://a.vn", "Hôm nay", undefined],
    ["2", false, "photo", "", "Hôm nay", undefined],
    ["4", true, "sticker", "", "Hôm nay", undefined],
    ["5", true, "sticker", "", "Hôm nay", undefined],
    ["3", true, "file", "bao-cao.pdf", "Hôm nay", "10:05"],
    ["6", false, "audio", "", "Hôm nay", undefined],
  ]);
  assert.equal(thread.messages.find(m => m.id === "4")?.sticker?.source, "https://zalo-api.zadn.vn/s.png");
  assert.equal(thread.messages.find(m => m.id === "5")?.sticker, undefined);
  assert.deepEqual(thread.messages[1].photoSources, ["blob:https://chat.zalo.me/abc", "https://photo.zadn.vn/a.jpg"]);
  assert.equal(thread.messages[1].avatar, "https://s1-ava-talk.zadn.vn/b.jpg");
  assert.deepEqual(thread.messages.find(m => m.id === "3")?.file, { size: "1.51 MB", canDownload: true });
  assert.equal(thread.messages.find(m => m.id === "6")?.audioSource, "blob:https://chat.zalo.me/voice");
  assert.deepEqual(thread.messages.find(m => m.id === "6")?.audio, { duration: "00:04", canPlay: true });
  let downloads = 0;
  const link = window.document.querySelector(".download")!;
  link.addEventListener("click", () => downloads++);
  assert.equal(downloadFile("8", "3"), false);
  link.setAttribute("href", "https://example.test/external");
  assert.equal(downloadFile("7", "3"), false);
  link.removeAttribute("href");
  assert.equal(downloadFile("7", "3"), true);
  assert.equal(downloads, 1);
  window.close();
});

test("checks the recipient and text again when Enter reaches the Zalo page", () => {
  const { window } = new JSDOM('<textarea id="composer"></textarea>');
  Object.assign(globalThis, { window, document: window.document });
  const input = window.document.querySelector("textarea")!;
  input.focus();
  let selected = "7";
  let text = "chào mọi người";
  const read = (id: string) => selected === id ? { text, focused: true } : null;
  const pressEnter = () => input.dispatchEvent(new window.KeyboardEvent("keydown", {
    key: "Enter", bubbles: true, cancelable: true,
  }));

  assert.equal(guardSubmit("7", text, read, normalizeZaloText), true);
  selected = "8";
  assert.equal(pressEnter(), false);
  selected = "7";
  assert.equal(guardSubmit("7", text, read, normalizeZaloText), true);
  text = "chàomọi người";
  assert.equal(pressEnter(), false);
  assert.equal(guardSubmit("7", text, read, normalizeZaloText), true);
  assert.equal(pressEnter(), true);
  window.close();
});
