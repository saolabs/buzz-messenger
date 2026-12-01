// Mở hội thoại Zalo trong cửa sổ Buzz!, đọc và gửi trên trang chat.zalo.me giả lập (không đụng mạng, không gửi tin thật).
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { app, BrowserWindow, session } = require('electron');

app.setAppPath(resolve(__dirname, '..'));
const userData = mkdtempSync(join(tmpdir(), 'buzz-zalo-chat-'));
app.setPath('userData', userData);
writeFileSync(join(userData, 'settings.json'), JSON.stringify({ webChatSessions: ['zalo'] }));
setTimeout(() => { console.error('Zalo chat integration timed out'); app.exit(1); }, 45000);
async function waitFor(probe, label) {
  for (let i = 0; i < 200; i++) {
    const value = await probe();
    if (value) return value;
    await new Promise(done => setTimeout(done, 50));
  }
  throw new Error(`Expected state did not appear: ${label}`);
}

const page = `<nav id="sidebarNav"><div class="nav__tabs__zalo"></div></nav><input id="contact-search-input">
<div id="conversationListId"><div anim-data-id="c1"><div class="conv-item" onclick="this.classList.add('selected')">
<span class="conv-item-title__name">Fixture friend</span></div></div></div>
<main id="chatViewContainer"><div class="header-title">Fixture friend</div><div id="messageViewScroll">
<div class="chat-item"><div id="bb_msg_id_1"><div class="text-message__container"><div data-component="text-container"><span class="text">xin chao </span><span class="emoji-sizer">/-heart</span></div></div></div></div></div>
<div id="richInput" contenteditable="true" style="width:300px;height:40px"></div></main>
<script>
window.sent = [];
// Ảnh Zalo là blob: trong trang.
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
const photo = document.createElement('div'); photo.className = 'chat-item';
photo.innerHTML = '<div id="bb_msg_id_9"><div class="photo-message-v0"><img class="zimg-el"></div></div>';
photo.querySelector('img').src = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
document.querySelector('#messageViewScroll').append(photo);
document.querySelector('#richInput').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  const text = event.target.innerText;
  window.sent.push(text); event.target.textContent = '';
  const item = document.createElement('div'); item.className = 'chat-item me';
  item.innerHTML = '<div id="bb_msg_id_' + (window.sent.length + 1) + '"><div class="text-message__container"><div data-component="text-container"></div></div></div>';
  item.querySelector('[data-component]').textContent = text;
  document.querySelector('#messageViewScroll').append(item);
});
</script>`;

require('../out/main/main.js');
app.whenReady().then(async () => {
  const profile = session.fromPartition('persist:buzz-web-chat-zalo');
  await profile.protocol.handle('https', () => new Response(page, { headers: { 'content-type': 'text/html' } }));
  const windows = hash => BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().includes(hash));
  const run = (win, code) => win.webContents.executeJavaScript(code);
  const buddy = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#buddy')), 'home');
  await waitFor(async () => (await run(buddy, 'window.ym?.webChatConnections().then(all => all.zalo?.contacts.length)')) === 1, 'inbox');
  await run(buddy, "window.ym.openWebChatContact('zalo', 'c1')");
  const chat = await waitFor(() => windows('#zaloChat/c1')[0], 'chat window');
  const history = () => run(chat, "document.querySelector('.im-history')?.innerText ?? ''");
  await waitFor(async () => (await history()).includes('xin chao'), 'incoming message');
  assert.match(await history(), /Fixture friend.*xin chao ❤️/s);
  await waitFor(() => run(chat, "document.querySelector('.im-history img.att-image')?.src.startsWith('data:image/jpeg')"), 'photo thumbnail');
  await waitFor(() => run(chat, "!document.querySelector('.im-input textarea').disabled"), 'composer ready');
  const text = 'dòng một\ndòng hai';
  await run(chat, `{ const box = document.querySelector('.im-input textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, ${JSON.stringify(text)});
    box.dispatchEvent(new Event('input', { bubbles: true })); }`);
  await waitFor(() => run(chat, "!document.querySelector('.send-button').disabled"), 'send enabled');
  await run(chat, "document.querySelector('.send-button').click()");
  await waitFor(async () => (await history()).includes('dòng hai'), 'sent message');
  await waitFor(() => run(chat, "document.querySelector('.im-input textarea').value === ''"), 'draft cleared');
  const zalo = BrowserWindow.getAllWindows().flatMap(win => win.contentView.children).find(view => view.webContents?.getURL().startsWith('https://chat.zalo.me'));
  const sent = await zalo.webContents.executeJavaScript('window.sent');
  assert.equal(sent.length, 1, 'exactly one message is sent');
  assert.deepEqual(sent[0].split('\n').filter(Boolean), ['dòng một', 'dòng hai']);
  assert.equal(await run(chat, "!!document.querySelector('.send-error')"), false);
  console.log('ZALO_CHAT_OK');
  app.exit(0);
}).catch(async error => {
  console.error(error);
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.webContents.getURL().includes('#zaloChat')) console.error('THREAD:', await win.webContents.executeJavaScript('window.ym.zaloThread().then(v => JSON.stringify(v).slice(0, 600))'));
    console.error('CHAT:', await win.webContents.executeJavaScript("document.querySelector('.im-history')?.innerHTML.slice(0, 900)"));
    for (const view of win.contentView.children) if (view.webContents?.getURL().startsWith('https://chat.zalo.me')) console.error('THUMB:', await view.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: "(async () => { try { const src = document.querySelector('img.zimg-el').src; const r = await fetch(src); const b = await r.blob(); const bm = await createImageBitmap(b); return 'ok ' + bm.width + ' ' + src.slice(0,30); } catch (e) { return 'ERR ' + e.message; } })()" }]));
    for (const view of win.contentView.children) if (view.webContents?.getURL().startsWith('https://chat.zalo.me')) console.error('PAGE:', await view.webContents.executeJavaScript("JSON.stringify({sent: window.sent, composer: document.querySelector('#richInput').textContent, items: document.querySelectorAll('.chat-item').length})"));
  }
  app.exit(1);
});
