const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { app, BrowserWindow, screen, session, shell } = require('electron');

const repo = resolve(__dirname, '..');
app.setAppPath(repo);
const userData = mkdtempSync(join(tmpdir(), 'buzz-web-chat-'));
app.setPath('userData', userData);
const restoreZalo = process.argv.includes('--restore-zalo');
const resumeZalo = process.argv.includes('--resume-zalo');
const messengerFirst = process.argv.includes('--messenger-first');
const expiredMessenger = process.argv.includes('--expired-messenger');
const messengerAccount = { id: 'fb', name: 'Fixture', username: 'fixture', password: expiredMessenger ? 'test-only-password' : '', platform: 'messenger-personal', remember: true, autoSignIn: true, facebookUserId: '123', cookies: [
  { domain: '.facebook.com', name: 'c_user', value: '123', path: '/', secure: true, httpOnly: true, sameSite: 'lax' },
] };
if (messengerFirst || expiredMessenger) {
  require('tsx/cjs');
  const { randomBytes } = require('node:crypto');
  const { seal } = require('../src/core/crypto.ts');
  const { LOCAL_KEY, LOCAL_VAULT } = require('../electron/vault.ts');
  const key = randomBytes(32);
  const directory = join(userData, 'secure');
  mkdirSync(directory);
  writeFileSync(join(directory, LOCAL_KEY), key, { mode: 0o600 });
  const state = { version: 1, accounts: [messengerAccount], conversations: [] };
  writeFileSync(join(directory, LOCAL_VAULT), seal(JSON.stringify(state), key), { mode: 0o600 });
}
if (restoreZalo) writeFileSync(join(userData, 'settings.json'), JSON.stringify({ webChatSessions: ['zalo'] }));
const openedLinks = [];
shell.openExternal = async url => { openedLinks.push(url); };
const timeout = setTimeout(() => { console.error('Web chat integration timed out'); app.exit(1); }, 20000);
const sleep = () => new Promise(resolve => setTimeout(resolve, 50));
async function waitFor(probe) {
  for (let i = 0; i < 120; i++) {
    const value = await probe();
    if (value) return value;
    await sleep();
  }
  throw new Error('Expected web chat state did not appear');
}

require('../out/main/main.js');
app.whenReady().then(async () => {
  const profile = session.fromPartition('persist:buzz-web-chat-zalo');
  await session.defaultSession.protocol.handle('https', request => {
    if (new URL(request.url).hostname !== 'fixture-avatar.zadn.vn') return new Response(null, { status: 404 });
    return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2kAAAAASUVORK5CYII=', 'base64'),
      { headers: { 'content-type': 'image/png' } });
  });
  const requests = [];
  let finishSavedZaloCheck;
  const savedZaloCheck = new Promise(resolve => { finishSavedZaloCheck = resolve; });
  await profile.protocol.handle('https', async request => {
    const url = new URL(request.url);
    requests.push(url.hostname);
    const html = body => new Response(body, { headers: { 'content-type': 'text/html' } });
    if (url.hostname === 'id.zalo.me' && url.pathname === '/approved') return Response.redirect('https://jr.zaloapp.com/fixture');
    if (url.hostname === 'jr.zaloapp.com') return Response.redirect('https://jr.chat.zalo.me/fixture');
    if (url.hostname === 'jr.chat.zalo.me') return Response.redirect('https://chat.zalo.me/inbox');
    if (url.hostname === 'chat.zalo.me' && url.pathname === '/inbox') return html(`<h1>Test inbox</h1><nav id="sidebarNav">
      <div class="nav__tabs__zalo"><div id="avatar" title="Zalo Test User"><img src="https://fixture-avatar.zadn.vn/user.png"></div></div></nav><input id="contact-search-input">
      <div id="conversationListId"><div anim-data-id="fixture-contact"><div class="conv-item" onclick="this.dataset.opened = 'true'">
        <div class="conv-item__avatar"><img src="https://fixture-avatar.zadn.vn/contact.png"></div>
        <span class="conv-item-title__name">Zalo fixture contact</span><span class="conv-message">Fixture message</span>
      </div></div></div>`);
    if (url.hostname === 'chat.zalo.me') {
      if (restoreZalo) await savedZaloCheck;
      if (restoreZalo || resumeZalo || (await profile.cookies.get({url: url.origin, name: 'fixture'})).length) return Response.redirect('https://chat.zalo.me/inbox');
      return Response.redirect('https://id.zalo.me/account');
    }
    return html('<h1>Test Zalo sign-in</h1><a href="https://not-zalo.invalid/">External</a><a href="https://jr.zaloapp.com/fixture">Direct</a><a href="/approved">Continue</a>');
  });
  const messengerRequests = [];
  if (messengerFirst || expiredMessenger) {
    await session.fromPartition('ym-fb', { cache: false }).protocol.handle('https', request => {
      const pathname = new URL(request.url).pathname;
      messengerRequests.push(pathname);
      if (expiredMessenger && pathname === '/messages/') return Response.redirect('https://www.facebook.com/login.php');
      if (expiredMessenger) return new Response(
        '<form method="post" action="/submit-fixture"><input name="email"><input name="pass" type="password"><button type="submit">Log in</button></form>',
        { headers: { 'content-type': 'text/html', 'set-cookie': 'c_user=; Max-Age=0; Domain=.facebook.com; Path=/; Secure' } },
      );
      return new Response(
        '<div role="grid" aria-label="Chats"><a href="/messages/t/1/"><span dir="auto">Fixture contact</span></a></div>',
        { headers: { 'content-type': 'text/html' } },
      );
    });
  }

  const buddy = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#buddy')));
  const buttons = `Array.from(document.querySelectorAll('.provider-bar button, .provider-tabs button'))`;
  const clickProvider = provider => buddy.webContents.executeJavaScript(`${buttons}.find(button => button.textContent === ${JSON.stringify(provider)}).click()`);
  const openProviderWindow = () => buddy.webContents.executeJavaScript(`document.querySelector('.provider-list-header button').click()`);
  const showAll = async () => {
    await buddy.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.menubar-btn')).find(menu => menu.textContent === 'View')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
    const item = `Array.from(document.querySelectorAll('.menubar .menu-row')).find(item => item.textContent === 'All contacts')`;
    await waitFor(() => buddy.webContents.executeJavaScript(`!!${item}`));
    await buddy.webContents.executeJavaScript(`${item}.click()`);
  };
  const isSelected = provider => buddy.webContents.executeJavaScript(`
    document.querySelector('.provider-tabs button[aria-selected=true]')?.textContent === ${JSON.stringify(provider)}
    && document.querySelector('.provider-list-title')?.textContent.endsWith(${JSON.stringify(provider)})
  `);
  const windows = () => BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().endsWith('#webChat/zalo'));
  const zaloContactVisible = () => buddy.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.fl-row .name')).some(row => row.textContent === 'Zalo fixture contact')`);
  if (restoreZalo || resumeZalo) {
    if (restoreZalo) {
      await waitFor(() => buddy.webContents.executeJavaScript(`(() => {
        const form = document.querySelector('.login-form');
        const status = document.querySelector('.login-restore-status');
        const buttons = document.querySelector('.login-providers .provider-bar');
        return form && !form.disabled && form.querySelector('.login-btn').textContent === 'Sign In'
          && status && buttons && status.getBoundingClientRect().top >= buttons.getBoundingClientRect().bottom;
      })()`));
      finishSavedZaloCheck();
    }
    if (resumeZalo) {
      await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('.login-form') && !!document.querySelector('.provider-bar')`));
      await clickProvider('Zalo');
    }
    await waitFor(zaloContactVisible);
    assert.equal(await buddy.webContents.executeJavaScript(`!!document.querySelector('.login-restore-status')`), false);
    assert.equal(windows()[0].isVisible(), false);
    assert.deepEqual(await buddy.webContents.executeJavaScript(`${buttons}.map(button => button.textContent)`), ['VN 360 Plus', 'Messenger', 'Zalo']);
    clearTimeout(timeout);
    console.log('ZALO_SESSION_RESTORES_HOME_OK');
    return app.exit(0);
  }
  const messengerWindows = () => BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().endsWith('#messenger'));
  if (expiredMessenger) {
    await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('.login-form') && window.ym.session().then(value => value?.phase === 'signedOut')`));
    assert.ok(messengerRequests.includes('/messages/'), 'the saved cookie was checked in the background');
    assert.ok(!messengerRequests.includes('/submit-fixture'), 'background restoration does not submit saved credentials');
    assert.ok(BrowserWindow.getAllWindows().filter(win => win !== buddy).every(win => !win.isVisible()));
    const startupLogin = () => buddy.webContents.executeJavaScript(`!!document.querySelector('.login-providers .provider-bar') && !document.querySelector('.provider-tabs')`);
    assert.equal(await startupLogin(), true);
    await clickProvider('Messenger');
    const messenger = await waitFor(() => messengerWindows()[0]);
    await waitFor(() => messenger.webContents.executeJavaScript(`!!document.querySelector('.messenger-login .login-form input[type=password]')`));
    assert.equal(await startupLogin(), true, 'the main sign-in screen stays in its original layout');
    clearTimeout(timeout);
    console.log('SIGNED_OUT_HOME_KEEPS_ORIGINAL_LOGIN_OK');
    return app.exit(0);
  }
  if (messengerFirst) {
    await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('.search-area') && !document.querySelector('.login-form')`));
    assert.equal(messengerWindows().length, 0, 'startup restores the inbox without creating a sign-in window');
    assert.deepEqual(await buddy.webContents.executeJavaScript(`${buttons}.map(button => button.textContent)`), ['VN 360 Plus', 'Messenger', 'Zalo']);
    await waitFor(() => isSelected('Messenger'));
    assert.equal(await buddy.webContents.executeJavaScript(`document.querySelectorAll('.fl-tabs').length`), 1);
    assert.ok(await buddy.webContents.executeJavaScript(`(() => {
      const tab = document.querySelector('.provider-tabs [aria-selected=true]');
      tab.focus();
      tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return document.activeElement?.textContent === 'Zalo';
    })()`));
    await clickProvider('Zalo');
    const zalo = await waitFor(() => windows()[0]);
    await waitFor(() => zalo.isVisible());
    assert.equal(await buddy.webContents.executeJavaScript(`!!document.querySelector('.search-area')`), true);
    const zaloView = await waitFor(() => zalo.contentView.children.find(child => child.webContents && child.webContents !== zalo.webContents));
    await waitFor(() => zaloView.webContents.getURL() === 'https://id.zalo.me/account' && !zaloView.webContents.isLoading());
    await zaloView.webContents.executeJavaScript(`document.querySelector('a[href="/approved"]').click()`);
    await waitFor(zaloContactVisible);
    await waitFor(() => isSelected('Zalo'));
    await showAll();
    await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('.provider-directory')`));
    assert.deepEqual(await buddy.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.provider-list-title'), title => title.textContent)`), ['Messenger', 'Zalo']);
    assert.ok(await buddy.webContents.executeJavaScript(`document.querySelector('section[aria-label="Messenger"] .fl-row .name')?.textContent === 'Fixture contact'
      && document.querySelector('section[aria-label="Zalo"] .fl-row .name')?.textContent === 'Zalo fixture contact'`));
    await clickProvider('Zalo');
    await waitFor(() => isSelected('Zalo'));
    assert.ok(await buddy.webContents.executeJavaScript(`(() => {
      const panel = document.querySelector('.me-panel').getBoundingClientRect();
      const avatar = document.querySelector('.me-avatar img').getBoundingClientRect();
      const toggle = document.querySelector('.profile-picker-toggle');
      const button = toggle.getBoundingClientRect();
      const style = getComputedStyle(toggle);
      return panel.height === 59 && Math.abs(button.left - avatar.left) < 2 && Math.abs(button.bottom - avatar.bottom) < 2
        && style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.borderTopColor === 'rgba(0, 0, 0, 0)';
    })()`), 'the compact profile picker sits in the avatar corner without increasing header height');
    await buddy.webContents.executeJavaScript(`document.querySelector('.menubar-btn').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
    await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('.menubar .menu-popup')`));
    assert.ok(await buddy.webContents.executeJavaScript(`(() => {
      const arrow = document.querySelector('.profile-picker-arrow').getBoundingClientRect();
      const front = document.elementFromPoint(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2);
      return document.querySelector('.menubar .menu-popup').contains(front);
    })()`), 'the main menu covers the avatar arrow');
    await buddy.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    await waitFor(() => buddy.webContents.executeJavaScript(`!document.querySelector('.menubar .menu-popup')`));
    await buddy.webContents.executeJavaScript(`document.querySelector('.profile-picker-toggle').click()`);
    assert.deepEqual(await buddy.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.profile-picker-option'), button => button.disabled)`), [true, false, false]);
    assert.ok(await buddy.webContents.executeJavaScript(`(() => {
      const option = document.querySelector('.profile-picker-option:not(:disabled)');
      const { x, y, width, height } = option.getBoundingClientRect();
      return option.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })()`), 'the profile menu is above the contact tabs');
    await buddy.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.profile-picker-option')).find(button => button.textContent.includes('Messenger')).click()`);
    await waitFor(() => buddy.webContents.executeJavaScript(`!document.querySelector('.profile-picker-menu') && document.querySelector('.me-name .name')?.textContent !== 'Zalo Test User'`));
    assert.equal(await isSelected('Zalo'), true, 'the profile menu leaves the contact list on Zalo');
    assert.equal(await zaloContactVisible(), true);
    await clickProvider('Messenger');
    await waitFor(() => isSelected('Messenger'));
    assert.equal(await zaloContactVisible(), false);
    assert.equal(messengerWindows().length, 0, 'switching lists does not open a provider window');
    await clickProvider('Zalo');
    await waitFor(zaloContactVisible);
    assert.ok(await buddy.webContents.executeJavaScript(`document.querySelector('.me-name .name')?.textContent !== 'Zalo Test User'`));
    await buddy.webContents.executeJavaScript(`document.querySelector('.profile-picker-toggle').click()`);
    await buddy.webContents.executeJavaScript(`document.querySelector('.profile-picker-toggle').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('.profile-picker-toggle')?.getAttribute('aria-expanded') === 'false'`));
    assert.equal(zalo.isVisible(), false);
    clearTimeout(timeout);
    console.log('MESSENGER_OPENS_HOME_OK');
    return app.exit(0);
  }
  await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('.login-logo')?.naturalWidth > 0`));
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelectorAll('.login-checks input[type=checkbox]').length`), 3);
  assert.equal(await buddy.webContents.executeJavaScript(`!!document.querySelector('.login-links')`), true);
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelector('.login-links button').textContent`), 'Create a VN360Plus account');
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelector('.login-links button:nth-child(2)').disabled`), true);
  await buddy.webContents.executeJavaScript(`document.querySelector('.login-links button').click()`);
  await waitFor(() => openedLinks.length === 1);
  assert.equal(openedLinks[0], 'https://vn360plus.com/dang-ky');
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelector('.login-providers .provider-bar').getBoundingClientRect().top >= document.querySelector('.login-btn').getBoundingClientRect().bottom`), true);
  assert.equal(await buddy.webContents.executeJavaScript(`window.ym.session()`), null, 'startup must not start Messenger');
  await clickProvider('Zalo');

  const win = await waitFor(() => windows()[0]);
  const view = await waitFor(() => win.contentView.children.find(child => child.webContents && child.webContents !== win.webContents));
  const web = view.webContents;
  await waitFor(() => web.getURL() === 'https://id.zalo.me/account' && !web.isLoading());
  await waitFor(() => win.isVisible());
  await waitFor(() => win.webContents.executeJavaScript(`!document.querySelector('.web-chat-status')`));
  assert.ok(await win.webContents.executeJavaScript(`document.querySelector('.web-chat-actions button').getBoundingClientRect().bottom <= document.querySelector('.web-chat-content').getBoundingClientRect().top`));
  await win.webContents.executeJavaScript(`document.querySelector('.web-chat-actions button').click()`);
  await waitFor(() => openedLinks.length === 2);
  assert.equal(openedLinks[1], 'https://chat.zalo.me/');
  assert.equal(web.session, profile);
  assert.notEqual(web.session, buddy.webContents.session);
  assert.equal(await web.executeJavaScript('typeof window.ym'), 'undefined');
  assert.equal(await win.webContents.executeJavaScript(`document.querySelector('.title-icon img')?.naturalWidth > 0 && document.querySelector('.title-text')?.textContent === 'Zalo'`), true);
  assert.ok(view.getBounds().y > 0 && view.getBounds().height > 0);
  const priorWidth = view.getBounds().width;
  const [width, height] = win.getSize();
  win.setSize(width - 100, height);
  await waitFor(() => view.getBounds().width < priorWidth);
  await clickProvider('Zalo');
  assert.equal(windows().length, 1);

  await web.executeJavaScript(`document.querySelector('a').click(); window.open('https://not-zalo.invalid/')`, true);
  await sleep();
  assert.equal(web.getURL(), 'https://id.zalo.me/account');
  assert.ok(!requests.includes('not-zalo.invalid'));
  await web.executeJavaScript(`document.querySelector('a[href="https://jr.zaloapp.com/fixture"]').click()`);
  assert.equal(web.getURL(), 'https://id.zalo.me/account');
  assert.ok(!requests.includes('jr.zaloapp.com'));
  await web.executeJavaScript(`document.querySelector('a[href="/approved"]').click()`);
  await waitFor(() => web.getURL() === 'https://chat.zalo.me/inbox' && !web.isLoading());
  assert.equal(win.isVisible(), false, 'the sign-in window hides after successful sign-in');
  await waitFor(zaloContactVisible);
  await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('.me-name .name')?.textContent === 'Zalo Test User'
    && document.querySelector('.me-avatar img')?.src === 'https://fixture-avatar.zadn.vn/user.png'
    && document.querySelector('.me-avatar img')?.naturalWidth > 0
    && document.querySelector('.fl-row .avatar')?.src === 'https://fixture-avatar.zadn.vn/contact.png'
    && document.querySelector('.fl-row .avatar')?.naturalWidth > 0
    && document.querySelector('.fl-row .msg')?.textContent === 'Fixture message'`));
  await web.executeJavaScript(`document.querySelector('.conv-message').textContent = 'New fixture message'`);
  await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('.fl-row .msg')?.textContent === 'New fixture message'`));
  assert.deepEqual(await buddy.webContents.executeJavaScript(`${buttons}.map(button => button.textContent)`), ['VN 360 Plus', 'Messenger', 'Zalo']);
  await clickProvider('VN 360 Plus');
  await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('.login-form') && !document.querySelector('.login-providers')`));
  await clickProvider('Zalo');
  await waitFor(zaloContactVisible);
  assert.equal(await web.executeJavaScript(`document.querySelector('h1').textContent`), 'Test inbox');
  assert.ok(requests.includes('jr.zaloapp.com'));
  assert.ok(requests.includes('jr.chat.zalo.me'));
  const requestCount = requests.length;
  await openProviderWindow();
  await waitFor(() => win.isVisible());
  assert.equal(windows()[0], win);
  assert.equal(web.getURL(), 'https://chat.zalo.me/inbox');
  assert.equal(requests.length, requestCount, 'reopening the window reuses the loaded inbox');
  await buddy.webContents.executeJavaScript(`document.querySelector('.fl-row').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await waitFor(() => web.executeJavaScript(`document.querySelector('.conv-item').dataset.opened === 'true'`));
  await profile.cookies.set({ url: 'https://chat.zalo.me/', name: 'fixture', value: 'saved' });
  await new Promise(resolve => { web.once('destroyed', resolve); win.close(); });
  assert.equal((await profile.cookies.get({ name: 'fixture' }))[0].value, 'saved');
  await openProviderWindow();
  const reopened = await waitFor(() => windows()[0]);
  const reopenedView = await waitFor(() => reopened.contentView.children.find(child => child.webContents && child.webContents !== reopened.webContents));
  await waitFor(() => reopenedView.webContents.getURL() === 'https://chat.zalo.me/inbox' && !reopenedView.webContents.isLoading());
  assert.equal(reopened.isVisible(), true, 'an existing session opens directly and stays visible');

  await clickProvider('Messenger');
  const inlineLogin = `.provider-tab-panel .login`;
  await waitFor(() => buddy.webContents.executeJavaScript(`!!document.querySelector('${inlineLogin} input[type=password]')`));
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelector('.provider-tabs [aria-selected=true]')?.textContent`), 'Messenger');
  assert.equal(await buddy.webContents.executeJavaScript(`!!document.querySelector('.me-panel')`), true, 'the connected profile stays visible');
  const { width: availableWidth, height: availableHeight } = screen.getPrimaryDisplay().workAreaSize;
  const zoom = buddy.webContents.getZoomFactor();
  const expectedSize = (w, h) => [Math.min(Math.round(w * zoom), availableWidth), Math.min(Math.round(h * zoom), availableHeight)];
  assert.deepEqual(buddy.getSize(), expectedSize(300, 640));
  assert.equal(messengerWindows().length, 0, 'selecting Messenger does not open a separate sign-in window');
  assert.equal(await buddy.webContents.executeJavaScript(`document.querySelector('${inlineLogin} .login-links span').textContent`), 'Get a new Facebook account');
  assert.ok(await buddy.webContents.executeJavaScript(`document.querySelector('${inlineLogin} .login-form > label').textContent.trim() === 'Email or phone number'
    && document.querySelector('${inlineLogin} .login-logo')?.naturalWidth > 0
    && document.querySelectorAll('${inlineLogin} .login-checks input').length === 3`));
  assert.ok(await buddy.webContents.executeJavaScript(`(() => {
    const login = document.querySelector('${inlineLogin}');
    const submit = login.querySelector('.login-btn');
    return login.scrollWidth <= login.clientWidth && submit.getBoundingClientRect().bottom <= login.getBoundingClientRect().bottom;
  })()`), 'the sign-in form fits the shared tab panel');
  await buddy.webContents.executeJavaScript(`document.querySelector('${inlineLogin} .login-btn').click()`);
  await waitFor(() => buddy.webContents.executeJavaScript(`document.querySelector('${inlineLogin} .login-error')?.textContent.includes('Please enter')`));

  await buddy.webContents.executeJavaScript(`window.ym.openIm('fixture')`);
  const im = await waitFor(() => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('#im')));
  await waitFor(() => im.webContents.executeJavaScript(`!!document.querySelector('.title-icon [aria-label="Messenger"]')`));
  clearTimeout(timeout);
  console.log('WEB_CHAT_INTEGRATION_OK: providers, title icons, embedded navigation, layout, session isolation, window reuse');
  app.exit(0);
}).catch(error => { console.error(error.stack); clearTimeout(timeout); app.exit(1); });
