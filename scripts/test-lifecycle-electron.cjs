// Offline regressions for released WebContentsView wrappers and chat closure.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..');
const fromRepo = require('node:module').createRequire(path.join(repo, 'package.json'));
const { app, BrowserWindow, WebContentsView } = fromRepo('electron');
fromRepo('tsx/cjs');
const { Browsers } = require(path.join(repo, 'electron/browser.ts'));
const { MessengerService } = require(path.join(repo, 'electron/messenger-service.ts'));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-lifecycle-fixture-')));
const timer = setTimeout(() => { console.error('Lifecycle integration timeout'); app.exit(1); }, 20000);
process.on('uncaughtException', error => { console.error(error.stack); app.exit(1); });

app.whenReady().then(async () => {
  const account = { id: 'fb', name: 'Fixture', platform: 'messenger-personal', cookies: [] };
  const c = { id: 'fixture', accountId: 'fb', platformId: '123', name: 'Fixture', url: 'https://www.facebook.com/messages/t/123/', initialized: true, messages: [] };
  const state = { version: 1, accounts: [account], conversations: [c] };
  const vault = { read: () => structuredClone(state), mutate: async fn => fn(state) };
  const host = new BrowserWindow({ show: false });
  const browsers = new Browsers(host, vault, () => {}, () => {});
  const service = new MessengerService(vault, host, { session() {}, contacts() {}, conversation() {}, incoming() {} });
  service.browsers = browsers;
  service.read = async () => true;

  // Electron can release this property before a parent's `closed` callback.
  browsers.liveViews.set(c.id, { webContents: undefined });
  const chat = new BrowserWindow({ show: false });
  const sender = chat.webContents.id;
  service.watch([c.id], sender);
  assert.doesNotThrow(() => browsers.unwatch(c.id), 'a released wrapper must be safe to clean up');
  browsers.liveViews.set(c.id, { webContents: undefined });
  chat.once('closed', () => service.watch([], sender));
  assert.doesNotThrow(() => chat.destroy(), 'closing a chat with a released live view must not crash');
  assert.equal(browsers.liveViews.has(c.id), false);
  assert.equal(service.watchers.has(sender), false, 'a closed chat must release its subscription');
  assert.doesNotThrow(() => browsers.unwatch(c.id), 'repeated cleanup must be harmless');

  // Exercise the actual view-creation path without loading any external page.
  browsers.protect = (wc, a) => browsers.pageAccounts.set(wc, a.id);
  browsers.assertSession = async () => {};
  browsers.preparePage = async () => {};
  browsers.native = async () => true;
  browsers.waitForNativeRead = async () => ({ messages: [] });
  browsers.enrichFromBeta = async (_wc, _c, read) => read;
  await browsers.readLiveConversation(c);
  const original = browsers.liveViews.get(c.id);
  const originalContents = original.webContents;
  const originalDestroyed = new Promise(resolve => originalContents.once('destroyed', resolve));
  originalContents.close();
  await originalDestroyed;
  assert.equal(browsers.liveViews.has(c.id), false, 'a destroyed view must leave the live-view registry');
  assert.doesNotThrow(() => browsers.unwatch(c.id));
  await browsers.readLiveConversation(c);
  assert.notEqual(browsers.liveViews.get(c.id), original, 'reopening must create a usable replacement');

  // A late destroy event for the old view must not delete its replacement.
  const closingView = browsers.liveViews.get(c.id);
  const closingContents = closingView.webContents;
  const closingDestroyed = new Promise(resolve => closingContents.once('destroyed', resolve));
  const replacementView = new WebContentsView({ webPreferences: { sandbox: true } });
  const replacement = replacementView.webContents;
  browsers.pageAccounts.set(replacement, account.id);
  browsers.liveViews.set(c.id, replacementView);
  closingContents.close();
  await closingDestroyed;
  assert.equal(browsers.liveViews.get(c.id), replacementView);
  const replacementDestroyed = new Promise(resolve => replacement.once('destroyed', resolve));
  browsers.liveViews.set('released-at-sign-out', { webContents: undefined });
  await browsers.signOut(account.id, true);
  await replacementDestroyed;
  assert.equal(replacement.isDestroyed(), true);
  assert.equal(browsers.liveViews.size, 0);

  const finalView = new WebContentsView({ webPreferences: { sandbox: true } });
  const finalContents = finalView.webContents;
  const finalDestroyed = new Promise(resolve => finalContents.once('destroyed', resolve));
  browsers.liveViews.set('remaining', finalView);
  browsers.liveViews.set('released-at-shutdown', { webContents: undefined });
  assert.doesNotThrow(() => browsers.shutdown());
  await finalDestroyed;
  assert.equal(finalContents.isDestroyed(), true);
  assert.equal(browsers.liveViews.size, 0);
  assert.doesNotThrow(() => browsers.shutdown(), 'shutdown must be idempotent');
  host.destroy();
  clearTimeout(timer);
  console.log('LIFECYCLE_INTEGRATION_OK: chat close, released view, repeated cleanup, native destroy, reopen, replacement ownership, sign-out and shutdown');
  app.exit(0);
}).catch(error => { console.error(error.stack); clearTimeout(timer); app.exit(1); });
