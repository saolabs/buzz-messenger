// Mở hội thoại Zalo trong cửa sổ Buzz!, đọc và gửi trên trang chat.zalo.me giả lập (không đụng mạng, không gửi tin thật).
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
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
<div data-id="btn_Main_AddFrd" class="z--btn--v2">Thêm bạn</div>
<div id="conversationListId">
<div anim-data-id="c1"><div class="conv-item"><span class="conv-item-title__name">Fixture friend</span></div></div>
<div anim-data-id="c2"><div class="conv-item"><span class="conv-item-title__name">Second friend</span></div></div></div>
<main id="chatViewContainer"><header><div id="ava_chat_box_view"></div><div class="header-title">Fixture friend</div></header><div id="messageViewScroll">
<div class="chat-item"><div id="bb_msg_id_1"><div class="text-message__container"><div data-component="text-container"><span class="text">xin chao </span><span class="emoji-sizer">/-heart</span><span class="emoji-sizer" style="background-image:url(/assets/emoji.test.png);background-size:5100% auto;background-position:82% 30%">:b</span></div></div></div></div>
<div class="chat-item"><div id="bb_msg_id_7"><div class="voice-message"><div class="voice-message-normal">00:01</div></div></div></div>
<div class="chat-item"><div id="bb_msg_id_8"><div class="file-message-v2"><div class="file-message__content-title" title="fixture.txt">fixture.txt</div><div class="file-message__content-info-container">7 B</div><a class="file-message__actions download" download="fixture.txt">Tải về</a></div></div></div>
<div class="chat-item"><div id="bb_msg_id_10"><div class="sticker sticker-message" style="width:130px;height:130px;background-image:url(https://zalo-api.zadn.vn/sticker.png);background-position:-130px 0px;background-size:520px 130px"></div></div></div></div>
<div id="richInput" contenteditable="true" style="width:300px;height:40px;white-space:pre-wrap"></div></main>
<script>
window.sent = [];
window.sentTo = [];
window.friendEvents = [];
document.querySelector('[data-id="btn_Main_AddFrd"]').addEventListener('click', () => {
  const modal = document.createElement('div');
  modal.className = 'zl-modal';
  modal.innerHTML = '<div>Thêm bạn (+84)</div><input type="tel" placeholder="Số điện thoại "><button type="button">Tìm kiếm</button><section><div class="zavatar"></div><span>0990 000 000</span><button type="button">Kết bạn</button></section><button type="button">Đóng</button>';
  document.body.append(modal);
  const [search, suggestion, close] = modal.querySelectorAll('button');
  close.onclick = () => modal.remove();
  suggestion.onclick = () => window.friendEvents.push('wrong-suggestion');
  search.onclick = () => {
    const number = modal.querySelector('input').value;
    window.friendEvents.push('lookup:' + number);
    if (number === '0960000000' || number === '0950000000') {
      modal.innerHTML = '<div>Thông tin tài khoản</div><div>Fixture Profile</div><button type="button">Nhắn tin</button><button type="button">Đóng</button>';
      const [message, closeProfile] = modal.querySelectorAll('button');
      message.onclick = () => window.friendEvents.push('wrong-message');
      closeProfile.onclick = () => modal.remove();
      if (number === '0950000000') modal.insertAdjacentHTML('beforeend', '<button type="button">Xóa bạn</button>');
      return;
    }
    if (number !== '0970000000') {
      modal.insertAdjacentHTML('beforeend', '<strong>Không tìm thấy tài khoản</strong>');
      return;
    }
    const profile = document.createElement('div');
    profile.className = 'zl-modal';
    profile.innerHTML = '<h2>Thông tin tài khoản</h2><div class="zavatar"></div><div>Fixture Friend</div><button type="button">Kết bạn</button><button type="button">Đóng</button>';
    document.body.append(profile);
    const [add, closeProfile] = profile.querySelectorAll('button');
    closeProfile.onclick = () => profile.remove();
    add.onclick = () => {
      const confirmation = document.createElement('div');
      confirmation.className = 'zl-modal';
      confirmation.innerHTML = '<h2>Lời mời kết bạn</h2><button type="button">Gửi lời mời</button>';
      document.body.append(confirmation);
      confirmation.querySelector('button').onclick = () => {
        window.friendEvents.push('invited:' + number);
        confirmation.remove();
        add.replaceWith(Object.assign(document.createElement('div'), { textContent: 'Đã gửi lời mời' }));
      };
    };
  };
});
// Ảnh Zalo là blob: trong trang.
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
const photo = document.createElement('div'); photo.className = 'chat-item';
photo.innerHTML = '<div id="bb_msg_id_9"><div class="photo-message-v2"><img class="zimg-el"></div></div>';
photo.querySelector('img').src = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
document.querySelector('#messageViewScroll').append(photo);
const wave = new Uint8Array(16044);
const waveHeader = new DataView(wave.buffer);
for (const [offset, text] of [[0,'RIFF'], [8,'WAVEfmt '], [36,'data']]) wave.set(new TextEncoder().encode(text), offset);
for (const [offset, number] of [[4,16036],[16,16],[24,8000],[28,16000],[40,16000]]) waveHeader.setUint32(offset, number, true);
for (const [offset, number] of [[20,1],[22,1],[32,2],[34,16]]) waveHeader.setUint16(offset, number, true);
document.querySelector('.voice-message-normal').id = URL.createObjectURL(new Blob([wave], { type: 'application/octet-stream' }));
document.querySelector('.file-message__actions.download').href = URL.createObjectURL(new Blob(['fixture'], { type: 'text/plain' }));
const history = document.querySelector('#messageViewScroll');
const composer = document.querySelector('#richInput');
const conversations = { c1: [...history.children], c2: [] };
let selected;
for (const row of document.querySelectorAll('[anim-data-id]')) row.firstElementChild.addEventListener('click', () => {
  const id = row.getAttribute('anim-data-id');
  if (selected === id) return;
  if (selected) conversations[selected] = [...history.children];
  selected = id;
  document.querySelector('.conv-item.selected')?.classList.remove('selected');
  row.firstElementChild.classList.add('selected');
  document.querySelector('.header-title').textContent = row.textContent;
  document.querySelector('#ava_chat_box_view').innerHTML = id === 'c1' ? '<div class="zavatar-online"></div>' : '';
  history.replaceChildren(...conversations[id]);
  composer.textContent = '';
});
window.publish = (id, text) => {
  const item = document.createElement('div'); item.className = 'chat-item me';
  item.innerHTML = '<div id="bb_msg_id_' + id + '"><div class="text-message__container"><div data-component="text-container"></div></div></div>';
  item.querySelector('[data-component]').textContent = text;
  document.querySelector('#messageViewScroll').append(item);
};
document.querySelector('#richInput').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  const text = event.target.innerText;
  window.sent.push(text); window.sentTo.push(selected); event.target.textContent = '';
  if (window.sent.length === 1) window.publish('other-device', 'tin từ thiết bị khác');
  else window.publish(window.sent.length + 1, text);
});
</script>`;

require('../out/main/main.js');
app.whenReady().then(async () => {
  const profile = session.fromPartition('persist:buzz-web-chat-zalo');
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const respond = request => new URL(request.url).pathname.endsWith('.png')
    ? new Response(image, { headers: { 'content-type': 'image/png' } })
    : new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  await profile.protocol.handle('https', respond);
  await session.defaultSession.protocol.handle('https', respond);
  const windows = hash => BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().includes(hash));
  const run = (win, code) => win.webContents.executeJavaScript(code);
  const buddy = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#buddy')), 'home');
  await waitFor(async () => (await run(buddy, 'window.ym?.webChatConnections().then(all => all.zalo?.contacts.length)')) === 2, 'inbox');
  await waitFor(() => run(buddy, "!!document.querySelector('.search-area .add')"), 'add-contact button');
  await run(buddy, "document.querySelector('.search-area .add').click()");
  let addWindow = await waitFor(() => windows('#zaloAddContact')[0], 'separate add-contact window');
  assert.equal(addWindow.getParentWindow(), buddy);
  await waitFor(() => run(addWindow, "document.querySelector('.zalo-add-contact input') === document.activeElement"), 'add-contact window focus');
  assert.equal(await run(addWindow, "document.querySelector('.title-text').textContent"), 'Add Zalo contact');
  assert.equal(await run(buddy, "!!document.querySelector('.zalo-add-contact')"), false);
  assert.equal(await run(buddy, "window.ym.zaloAddContact('0970000000')"), 'unavailable');
  await run(buddy, "document.querySelector('.search-area .add').click()");
  assert.deepEqual(windows('#zaloAddContact').map(win => win.id), [addWindow.id], 'the plus button reuses the open window');
  const submitPhone = async value => {
    await run(addWindow, `{
      const box = document.querySelector('.zalo-add-contact input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${JSON.stringify(value)});
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await run(addWindow, "document.querySelector('.zalo-add-contact').requestSubmit()");
  };
  await submitPhone('123');
  await waitFor(() => run(addWindow, "document.querySelector('.zalo-add-contact input')?.getAttribute('aria-invalid') === 'true'"), 'invalid phone number');
  await submitPhone('+84 970 000 000');
  await waitFor(() => run(addWindow, "/Friend request sent/.test(document.querySelector('.zalo-add-contact [role=status]')?.textContent)"), 'friend request sent');
  await run(addWindow, "document.querySelector('.zalo-add-close').click()");
  await waitFor(() => addWindow.isDestroyed(), 'add-contact window dismissed');
  await run(buddy, "document.querySelector('.search-area .add').click()");
  addWindow = await waitFor(() => windows('#zaloAddContact')[0], 'reopened add-contact window');
  await waitFor(() => run(addWindow, "!!document.querySelector('.zalo-add-contact input')"), 'new form ready');
  await submitPhone('0980000000');
  await waitFor(() => run(addWindow, "/find an account/.test(document.querySelector('.zalo-add-contact [role=status]')?.textContent)"), 'no result');
  await submitPhone('0960000000');
  await waitFor(() => run(addWindow, "/Account found/.test(document.querySelector('.zalo-add-contact [role=status]')?.textContent)"), 'message-only profile reported inline');
  assert.equal(await run(addWindow, "document.querySelector('.zalo-add-contact .dialog-buttons').textContent.trim()"), "Close");
  await submitPhone('0950000000');
  await waitFor(() => run(addWindow, "/already friends/.test(document.querySelector('.zalo-add-contact [role=status]')?.textContent)"), 'explicit existing friendship reported inline');
  await run(addWindow, "document.querySelector('.zalo-add-close').click()");
  const zaloView = BrowserWindow.getAllWindows().flatMap(win => win.contentView.children).find(view => view.webContents?.getURL().startsWith('https://chat.zalo.me'));
  assert.deepEqual(await zaloView.webContents.executeJavaScript('window.friendEvents'), [
    'lookup:0970000000', 'invited:0970000000', 'lookup:0980000000', 'lookup:0960000000', 'lookup:0950000000',
  ]);
  const statuses = () => run(buddy, 'window.ym.webChatConnections().then(all => all.zalo.contacts.map(contact => contact.status))');
  assert.deepEqual(await statuses(), ['unknown', 'unknown']);
  const presenceIcon = file => run(buddy, `document.querySelector('.fl-row .opi .icon')?.style.getPropertyValue('--bg-n').includes('${file}.png')`);
  await waitFor(() => presenceIcon('offline'), 'white presence dot without an online badge');
  assert.equal(await run(buddy, `(() => {
    const row = document.querySelector('.fl-row');
    const bounds = selector => row.querySelector(selector).getBoundingClientRect();
    const avatar = bounds('.avatar'), indicator = bounds('.opi'), name = bounds('.name');
    return avatar.right < indicator.left && indicator.right < name.left
      && Math.abs((indicator.top + indicator.bottom) - (name.top + name.bottom)) < 1
      && indicator.bottom < (avatar.top + avatar.bottom) / 2 + 3;
  })()`), true, 'avatar, status indicator and name follow the reference order and align on the name line');
  await run(buddy, "window.ym.openWebChatContact('zalo', 'c1')");
  const chat = await waitFor(() => windows('#zaloChat/c1')[0], 'chat window');
  assert.equal(await run(chat, "window.ym.zaloAddContact('0970000000')"), 'unavailable');
  const history = () => run(chat, "document.querySelector('.im-history')?.innerText ?? ''");
  await waitFor(async () => (await history()).includes('xin chao'), 'incoming message');
  assert.match(await history(), /Fixture friend.*xin chao ❤️/s);
  await waitFor(() => run(chat, "document.querySelector('.im-history img.att-image')?.src.startsWith('data:image/jpeg')"), 'photo thumbnail');
  assert.match(await run(chat, "document.querySelector('.zalo-emoji')?.style.backgroundImage"), /emoji\.test\.png/);
  assert.match(await run(chat, "document.querySelector('.zalo-sticker')?.style.animation"), /steps\(4\)/);
  await run(chat, "document.querySelector('.zalo-photo-button').click()");
  assert.equal(await run(chat, "!!document.querySelector('.zalo-viewer img')"), true);
  await run(chat, "document.querySelector('.zalo-viewer').click()");
  assert.match(await history(), /fixture\.txt\s+7 B/);
  const downloaded = new Promise((done, reject) => profile.once('will-download', (_event, item) => {
    const path = join(userData, 'fixture.txt');
    item.setSavePath(path);
    item.once('done', (_finished, state) => state === 'completed' ? done(readFileSync(path, 'utf8')) : reject(new Error(state)));
  }));
  await run(chat, "Array.from(document.querySelectorAll('.zalo-media button')).find(el => /Download|Tải về/.test(el.textContent)).click()");
  assert.equal(await downloaded, 'fixture');
  await run(chat, "Array.from(document.querySelectorAll('.zalo-media button')).find(el => /^(Play|Phát)$/.test(el.textContent)).click()");
  await waitFor(() => run(chat, "document.querySelector('.zalo-media audio')?.readyState >= 2"), 'voice player decoded WAV data');
  assert.equal(await run(chat, "window.ym.zaloThread().then(view => view.thread.messages.some(message => message.audioSource || message.photoSources))"), false);
  await waitFor(() => run(chat, "!document.querySelector('.im-input textarea').disabled"), 'composer ready');
  const zalo = BrowserWindow.getAllWindows().flatMap(win => win.contentView.children).find(view => view.webContents?.getURL().startsWith('https://chat.zalo.me'));
  await waitFor(async () => (await statuses())[0] === 'online', 'selected contact online');
  assert.deepEqual(await statuses(), ['online', 'unknown']);
  await waitFor(() => presenceIcon('online'), 'yellow online dot');
  await zalo.webContents.executeJavaScript("document.querySelector('.zavatar-online').hidden = true");
  await waitFor(async () => (await statuses())[0] === 'unknown', 'hidden online badge clears status');
  await waitFor(() => presenceIcon('offline'), 'white dot returns when online badge is hidden');
  await zalo.webContents.executeJavaScript("document.querySelector('.zavatar-online').hidden = false");
  await waitFor(async () => (await statuses())[0] === 'online', 'shown online badge restores status');
  const enterDraft = value => run(chat, `{ const box = document.querySelector('.im-input textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, ${JSON.stringify(value)});
    box.dispatchEvent(new Event('input', { bubbles: true })); }`);
  const text = 'dòng  một\n\ndòng hai 👋';
  await enterDraft(text);
  await waitFor(() => run(chat, "!document.querySelector('.send-button').disabled"), 'send enabled');
  await run(chat, "document.querySelector('.send-button').click()");
  await waitFor(async () => (await history()).includes('tin từ thiết bị khác'), 'unrelated outgoing message');
  await new Promise(done => setTimeout(done, 350));
  assert.equal(await run(chat, "document.querySelector('.im-input textarea').value"), text, 'unrelated outgoing messages do not acknowledge the send');
  await zalo.webContents.executeJavaScript("window.publish(2, window.sent[0])");
  await waitFor(async () => (await history()).includes('dòng hai'), 'sent message');
  await waitFor(() => run(chat, "document.querySelector('.im-input textarea').value === ''"), 'draft cleared');
  const sent = await zalo.webContents.executeJavaScript('window.sent');
  assert.equal(sent.length, 1, 'exactly one message is sent');
  assert.equal(sent[0].replace(/\u00a0/g, ' '), text);
  assert.equal(await run(chat, "!!document.querySelector('.send-error')"), false);

  await zalo.webContents.executeJavaScript("document.querySelector('#richInput').textContent = 'bản nháp trên Zalo'");
  await enterDraft('tin gõ bằng Enter');
  await run(chat, "document.querySelector('.im-input textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await waitFor(() => run(chat, "document.querySelector('.send-error')"), 'Zalo draft warning');
  assert.equal(await run(chat, "document.querySelector('.im-input textarea').value"), 'tin gõ bằng Enter');
  assert.equal(await zalo.webContents.executeJavaScript("document.querySelector('#richInput').textContent"), 'bản nháp trên Zalo');
  await zalo.webContents.executeJavaScript("document.querySelector('#richInput').textContent = ''");
  await run(chat, "document.querySelector('.im-input textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await waitFor(async () => (await history()).includes('tin gõ bằng Enter'), 'Enter sends after retry');
  assert.equal(await zalo.webContents.executeJavaScript('window.sent.length'), 2);
  await waitFor(() => run(chat, "document.querySelector('.im-input textarea').value === ''"), 'first composer ready again');
  await enterDraft('bản nháp chỉ ở cửa sổ một');
  await run(buddy, "window.ym.openWebChatContact('zalo', 'c2')");
  const second = await waitFor(() => windows('#zaloChat/c2')[0], 'second chat window');
  await waitFor(() => run(second, "window.ym.zaloThread().then(view => view.thread?.name === 'Second friend')"), 'second thread');
  await waitFor(async () => (await statuses()).every(status => status === 'unknown'), 'status from prior header is not reused');
  assert.equal(chat.isDestroyed(), false, 'the first chat window stays open');
  assert.match(await history(), /tin gõ bằng Enter/);
  assert.equal(await run(chat, "document.querySelector('.im-input textarea').value"), 'bản nháp chỉ ở cửa sổ một');
  assert.equal(await run(second, "document.querySelector('.im-input textarea').value"), '');
  assert.equal(await run(second, "window.ym.zaloDownloadFile('8')"), false, 'file in the other chat cannot be downloaded');
  assert.equal((await run(second, "window.ym.zaloSend('tin của hội thoại hai')")).ok, true);
  assert.equal((await run(chat, "window.ym.zaloSend('tin của hội thoại một')")).ok, true);
  assert.deepEqual(await zalo.webContents.executeJavaScript('window.sentTo'), ['c1', 'c1', 'c2', 'c1']);
  assert.doesNotMatch(await history(), /tin của hội thoại hai/);
  await run(buddy, "window.ym.openWebChatContact('zalo', 'c1')");
  assert.deepEqual(windows('#zaloChat/c1').map(win => win.id), [chat.id], 'reopening a contact reuses its window');
  second.close();
  assert.equal(chat.isDestroyed(), false, 'closing a chat does not close the other chat');
  console.log('ZALO_CHAT_OK');
  app.exit(0);
}).catch(async error => {
  console.error(error);
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.webContents.getURL().includes('#zaloChat')) console.error('THREAD:', await win.webContents.executeJavaScript('window.ym.zaloThread().then(v => JSON.stringify(v).slice(0, 600))'));
    console.error('CHAT:', await win.webContents.executeJavaScript("document.querySelector('.im-history')?.innerHTML.slice(0, 900)"));
    for (const view of win.contentView.children) if (view.webContents?.getURL().startsWith('https://chat.zalo.me')) console.error('THUMB:', await view.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: "(async () => { try { const src = document.querySelector('img.zimg-el').src; const r = await fetch(src); const b = await r.blob(); const bm = await createImageBitmap(b); return 'ok ' + bm.width + ' ' + src.slice(0,30); } catch (e) { return 'ERR ' + e.message; } })()" }]));
    for (const view of win.contentView.children) if (view.webContents?.getURL().startsWith('https://chat.zalo.me')) console.error('PAGE:', await view.webContents.executeJavaScript("JSON.stringify({sent: window.sent, composer: document.querySelector('#richInput').innerText, markup: document.querySelector('#richInput').innerHTML, items: document.querySelectorAll('.chat-item').length})"));
  }
  app.exit(1);
});
