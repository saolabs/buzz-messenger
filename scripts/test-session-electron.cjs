const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, BrowserWindow, WebContentsView } = require('electron');
require('tsx/cjs');
const { MessengerService } = require('../electron/messenger-service.ts');

app.setPath('userData', mkdtempSync(join(tmpdir(), 'buzz-session-fixture-')));
const timeout = setTimeout(() => { console.error('Session integration timed out'); app.exit(1); }, 20000);
const origin = 'https://www.facebook.com';
const cookie = { domain: '.facebook.com', name: 'c_user', value: '123', path: '/', secure: true, httpOnly: true, sameSite: 'lax' };
const account = { id: 'fb', platform: 'messenger-personal', name: 'Fixture', username: 'fixture', password: '', remember: true, autoSignIn: true, facebookUserId: '123', cookies: [cookie] };
const inbox = '<div role="grid" aria-label="Chats"><a href="/messages/t/1/"><span dir="auto">Fixture</span></a></div>';
const login = `<form><input name="email"><input name="pass" type="password"><button>Log in</button></form>
<script>window.submits = 0; document.querySelector('form').onsubmit = event => { event.preventDefault(); window.submits++; };</script>`;

app.whenReady().then(async () => {
  const state = { version: 1, accounts: [account], conversations: [] };
  const vault = { read: () => structuredClone(state), mutate: async fn => fn(state) };
  const host = new BrowserWindow({ show: false });
  let onSignedIn;
  const signedIn = new Promise(resolve => { onSignedIn = resolve; });
  const service = new MessengerService(vault, host, {
    session(view) { if (view.phase === 'signedIn') onSignedIn(); },
    contacts() {}, conversation() {}, incoming() {},
  });
  service.refreshProfile = async () => {};
  const browsers = service.browsers;
  const session = await browsers.accountSession(account);
  await session.protocol.handle('https', request => new Response(new URL(request.url).pathname === '/messages/' ? inbox : login, {
    headers: { 'content-type': 'text/html' },
  }));

  service.start();
  await signedIn;
  assert.equal(service.sessionView().phase, 'signedIn', 'startup must resume the saved HttpOnly cookie without a password');
  assert.equal(browsers.loginAttempts.size, 0);

  const loginView = new WebContentsView({ webPreferences: { session, backgroundThrottling: false } });
  const wc = loginView.webContents;
  await wc.loadURL(`${origin}/login.php`);
  state.accounts[0].password = 'fake-password';
  await browsers.login(wc, account);
  assert.equal(await wc.executeJavaScript('window.submits'), 0, 'a login form cannot override an existing session cookie');

  await session.cookies.set({ url: origin, ...cookie, value: '456' });
  await browsers.login(wc, account);
  assert.equal(await wc.executeJavaScript('window.submits'), 0, 'a cookie for a different user requires manual verification');

  await session.cookies.remove(origin, 'c_user');
  const sessionUser = browsers.facebookSessionUser.bind(browsers);
  let checks = 0;
  browsers.facebookSessionUser = async contents => {
    if (contents === wc && ++checks === 2) await session.cookies.set({ url: origin, ...cookie });
    return sessionUser(contents);
  };
  await browsers.login(wc, account);
  assert.equal(await wc.executeJavaScript('window.submits'), 0, 'a cookie acquired just before submitting must cancel the attempt');
  browsers.facebookSessionUser = sessionUser;

  await session.cookies.remove(origin, 'c_user');
  await browsers.login(wc, account);
  await browsers.login(wc, account);
  assert.equal(await wc.executeJavaScript('window.submits'), 1, 'a real login form without a session submits once');

  wc.close();
  await service.shutdown();
  host.destroy();
  clearTimeout(timeout);
  console.log('SESSION_INTEGRATION_OK');
  app.exit(0);
}).catch(error => { console.error(error.stack); clearTimeout(timeout); app.exit(1); });
