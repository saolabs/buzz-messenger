const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { app, BrowserWindow, safeStorage } = require('electron');

app.setAppPath(resolve(__dirname, '..'));
const userData = mkdtempSync(join(tmpdir(), 'buzz-vn360plus-'));
app.setPath('userData', userData);
const secure = join(userData, 'secure');
const variant = process.argv.find(arg => ['--known-no-vn', '--legacy-vault', '--restore-vn'].includes(arg));
const timeout = setTimeout(() => { console.error('VN360Plus fixture timed out'); app.exit(1); }, 20000);
const me = { username: 'test', name: 'Test User', status: '', avatar_url: '', blog_url: '' };
if (variant === '--restore-vn') {
  require('tsx/cjs');
  const { randomBytes } = require('node:crypto');
  const { seal } = require('../src/core/crypto.ts');
  const { LOCAL_KEY, LOCAL_VAULT } = require('../electron/vault.ts');
  const key = randomBytes(32);
  const data = { version: 1, accounts: [], conversations: [], vn360plus: {
    origin: 'https://vn360plus.com', device: 'Buzz-fixture', login: me.username,
    remember: true, autoSignIn: true, token: 'fixture-token', expires_at: '2099-01-01T00:00:00Z',
  } };
  mkdirSync(secure);
  writeFileSync(join(secure, LOCAL_KEY), key, { mode: 0o600 });
  writeFileSync(join(secure, LOCAL_VAULT), seal(JSON.stringify(data), key), { mode: 0o600 });
} else if (variant) {
  mkdirSync(secure);
  writeFileSync(join(secure, 'key.secure'), 'legacy wrapped key');
  writeFileSync(join(secure, 'data.vault'), 'legacy encrypted data');
  if (variant === '--known-no-vn') writeFileSync(join(userData, 'settings.json'), JSON.stringify({ vnHasSavedSignIn: false }));
}
safeStorage.isEncryptionAvailable = safeStorage.encryptString = safeStorage.decryptString = () => {
  throw new Error('Buzz vault must never request OS secure storage');
};
const peer = { ...me, username: 'friend', name: 'Test Friend' };
const messages = [{ id: 1, from: 'friend', to: 'test', type: 'text', body: 'Fixture greeting', client_id: null, sent_at: '2026-11-28T10:00:00Z', read_at: null }];
const requests = [];
let failSend = true;
let uploaded;
global.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, 'https://vn360plus.com');
  assert.equal(options.redirect, 'error');
  const headers = new Headers(options.headers);
  const body = options.body instanceof FormData ? Object.fromEntries(options.body) : options.body && JSON.parse(options.body);
  if (/\/images\/\d+$/.test(url.pathname)) return new Response(uploaded);
  const method = options.method ?? 'GET';
  requests.push({ path: url.pathname + url.search, method, clientId: body?.client_id });
  if (url.pathname === '/api/chat/token' && method === 'POST') {
    assert.equal(body.login, 'test');
    assert.equal(body.password, 'fixture-password');
    assert.ok(body.device.startsWith('Buzz-'));
    return Response.json({ data: { token: 'fixture-token', expires_at: '2099-01-01T00:00:00Z', me } });
  }
  assert.equal(headers.get('Authorization'), 'Bearer fixture-token');
  if (method === 'DELETE') return Response.json({ data: true });
  if (url.pathname.endsWith('/me')) return Response.json({ data: me });
  if (url.pathname.endsWith('/friends')) return Response.json({ data: [{ ...peer, unread: 1, last_message: messages.at(-1) }] });
  if (url.pathname.endsWith('/read')) return Response.json({ data: { updated: 1 } });
  if (url.pathname.endsWith('/messages') && method === 'GET') return Response.json({ data: messages.filter(message => message.id > Number(url.searchParams.get('after') ?? 0)) });
  if (url.pathname.endsWith('/messages') && method === 'POST') {
    let sent = messages.find(message => message.client_id === body.client_id);
    if (!sent) {
      if (body.type === 'image') {
        uploaded = await body.image.arrayBuffer();
        body.image = { url: 'https://vn360plus.com/api/chat/images/1', width: 1920, height: 1200 };
      }
      sent = { ...body, id: messages.length + 1, from: 'test', to: 'friend', sent_at: '2026-11-28T10:00:05Z', read_at: null };
      messages.push(sent);
    }
    if (failSend) { failSend = false; return new Response(null, { status: 503 }); }
    return Response.json({ data: sent });
  }
  throw new Error(`Unexpected fixture request ${method} ${url.pathname}`);
};

require('../out/main/main.js');
async function waitFor(probe) {
  for (let i = 0; i < 120; i++) {
    const result = await probe();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('VN360Plus expected state did not appear');
}
app.whenReady().then(async () => {
  const home = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#buddy')));
  if (variant === '--restore-vn') {
    await waitFor(() => home.webContents.executeJavaScript(`document.querySelector('.fl-row .name')?.textContent === 'Test Friend'`));
    assert.ok(!requests.some(request => request.method === 'POST'));
    await home.webContents.executeJavaScript(`[...document.querySelectorAll('.provider-tabs button')].find(button => button.textContent === 'Messenger').click()`);
    await waitFor(() => home.webContents.executeJavaScript(`document.querySelector('.provider-tabs [aria-selected=true]')?.textContent === 'Messenger'
      && !!document.querySelector('.provider-tab-panel .login-form input[type=password]')
      && document.querySelector('.me-name .name')?.textContent === 'Test User'`));
    assert.ok(BrowserWindow.getAllWindows().every(win => !win.webContents.getURL().endsWith('#messenger')));
    clearTimeout(timeout);
    console.log('VN360PLUS_SAVED_SESSION_RESTORED');
    return app.exit(0);
  }
  await waitFor(() => home.webContents.executeJavaScript(`window.ym.vnSession().then(session => session.phase === 'signedOut')`));
  await waitFor(() => home.webContents.executeJavaScript(`!!document.querySelector('.login-form') && !document.querySelector('.login-form').disabled`));
  assert.equal(await home.webContents.executeJavaScript(`!!document.querySelector('.vault-form') || typeof window.ym.unlockVault !== 'undefined'`), false);
  if (variant) {
    assert.equal(readFileSync(join(secure, 'key.secure'), 'utf8'), 'legacy wrapped key');
    assert.equal(readFileSync(join(secure, 'data.vault'), 'utf8'), 'legacy encrypted data');
    clearTimeout(timeout);
    console.log('VN360PLUS_STARTUP_VAULT_OK', variant);
    return app.exit(0);
  }
  assert.equal(await home.webContents.executeJavaScript(`window.ym.session()`), null);
  assert.equal(requests.length, 0, 'startup must not send credentials without a saved token');
  await waitFor(() => home.webContents.executeJavaScript(`!document.querySelector('.login-form')?.disabled && !!document.querySelector('.login-form')`));
  await home.webContents.executeJavaScript(`{
    const inputs = document.querySelectorAll('.login-form > label input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [input, value] of [[inputs[0], 'test'], [inputs[1], 'fixture-password']]) {
      set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('.login-checks input').click();
  }`);
  await home.webContents.executeJavaScript(`document.querySelector('.login-btn').click()`);
  await waitFor(() => home.webContents.executeJavaScript(`document.querySelector('.fl-row .name')?.textContent === 'Test Friend'`));
  assert.equal(await home.webContents.executeJavaScript(`window.ym.vnSession().then(value => JSON.stringify(value).includes('fixture-token'))`), false);
  assert.equal(await home.webContents.executeJavaScript(`window.ym.vnSession().then(value => JSON.stringify(value).includes('fixture-password'))`), false);
  assert.ok(!readFileSync(join(app.getPath('userData'), 'secure', 'local.vault')).includes('fixture-password'));
  await home.webContents.executeJavaScript(`document.querySelector('.fl-row').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  const chat = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#vnChat/friend')));
  await waitFor(() => chat.webContents.executeJavaScript(`document.querySelector('.im-history')?.textContent.includes('Fixture greeting')`));
  await chat.webContents.executeJavaScript(`const box = document.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Hello fixture'); box.dispatchEvent(new Event('input', { bubbles: true }));`);
  await waitFor(() => chat.webContents.executeJavaScript(`!document.querySelector('.send-button').disabled`));
  await chat.webContents.executeJavaScript(`document.querySelector('.send-button').click()`);
  await waitFor(() => chat.webContents.executeJavaScript(`!!document.querySelector('[role=alert]')`));
  await chat.webContents.executeJavaScript(`document.querySelector('.send-button').click()`);
  await waitFor(() => chat.webContents.executeJavaScript(`document.querySelector('.im-history')?.textContent.includes('Hello fixture')`));
  assert.equal(messages.filter(message => message.body === 'Hello fixture').length, 1);
  const sends = requests.filter(request => request.method === 'POST' && request.path.endsWith('/messages'));
  assert.equal(sends[0].clientId, sends[1].clientId);
  // Ảnh: tệp sai bị chặn trong app, ảnh lớn được thu nhỏ trước khi gửi.
  const posts = () => requests.filter(request => request.method === 'POST' && request.path.endsWith('/messages')).length;
  const before = posts();
  await chat.webContents.executeJavaScript(`(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 4000, height: 2500 });
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 3000; i++) { ctx.fillStyle = 'hsl(' + Math.random() * 360 + ' 70% 60%)'; ctx.fillRect(Math.random() * 4000, Math.random() * 2500, 150, 150); }
    const photo = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.95));
    const files = new DataTransfer();
    files.items.add(new File([photo], 'photo.jpg'));
    files.items.add(new File(['<?php'], 'fake.png', { type: 'image/png' }));
    const gif = new Uint8Array(2 * 1024 * 1024 + 1);
    gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    files.items.add(new File([gif], 'big.gif', { type: 'image/gif' }));
    const picker = document.querySelector('.file-picker');
    picker.files = files.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => chat.webContents.executeJavaScript(`document.querySelectorAll('.queued-file').length === 1 && document.querySelector('.composer-error')?.textContent.includes('fake.png') && document.querySelector('.composer-error').textContent.includes('big.gif')`));
  assert.equal(posts(), before, 'nothing may be uploaded before Send');
  assert.equal(await chat.webContents.executeJavaScript(`window.ym.vnSendImage({ bytes: new TextEncoder().encode('<?php').buffer, client_id: 'x' }).then(() => 'sent', () => 'refused')`), 'refused');
  await chat.webContents.executeJavaScript(`document.querySelector('.send-button').click()`);
  await waitFor(() => chat.webContents.executeJavaScript(`document.querySelector('img.att-image')?.naturalWidth === 1920 && !document.querySelector('.queued-file')`));
  assert.equal(posts(), before + 1);
  assert.ok(uploaded.byteLength < 2 * 1024 * 1024);
  assert.equal(Buffer.from(uploaded).subarray(8, 12).toString(), 'WEBP');
  if (process.env.BUZZ_SCREENSHOT) writeFileSync(process.env.BUZZ_SCREENSHOT, (await chat.webContents.capturePage()).toPNG());
  await home.webContents.executeJavaScript(`window.ym.vnSignOut()`);
  await waitFor(() => chat.isDestroyed());
  assert.ok(requests.some(request => request.method === 'DELETE' && request.path === '/api/chat/token'));
  await waitFor(() => home.webContents.executeJavaScript(`document.querySelector('.login-form > label input')?.value === 'test'`));
  assert.equal(await home.webContents.executeJavaScript(`document.querySelector('.login-form input[type=password]').value`), '');
  clearTimeout(timeout);
  console.log('VN360PLUS_INTEGRATION_OK');
  app.exit(0);
}).catch(error => { console.error(error.stack); clearTimeout(timeout); app.exit(1); });
