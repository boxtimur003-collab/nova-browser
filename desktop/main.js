'use strict';
const { app, BrowserWindow, ipcMain, session, safeStorage, dialog, Menu, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('app.nova.browser');

const START_URL = pathToFileURL(path.join(__dirname, 'renderer', 'start.html')).href;
const START_DIR = START_URL.slice(0, START_URL.lastIndexOf('/') + 1);
const PARTITION_RE = /^(persist:nova-main|persist:ultra-[0-9a-f]{12}|nova-incog-[0-9a-f]{12})$/;
const ENV_COLORS = ['#7c5cff', '#22d3ee', '#f59e0b', '#10b981', '#ef4444', '#ec4899', '#3b82f6', '#84cc16'];

let win = null;
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

/* ------------------------------ хранилище ------------------------------ */
let data = { history: [], envs: [], envSeq: 0, pin: null, vault: { salt: null, items: [] } };
const dataFile = () => path.join(app.getPath('userData'), 'nova-data.json');
function load() {
  try { data = { ...data, ...JSON.parse(fs.readFileSync(dataFile(), 'utf8')) }; } catch { /* первый запуск */ }
  if (!data.vault || !data.vault.salt) data.vault = { salt: crypto.randomBytes(16).toString('hex'), items: [] };
}
function save() {
  try {
    const tmp = dataFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, dataFile());
  } catch (e) { console.error('save failed', e); }
}

/* ------------------------- изоляция и защита сессий ------------------------- */
const TRACKERS = ['doubleclick.net', 'google-analytics.com', 'googletagmanager.com', 'googlesyndication.com',
  'googleadservices.com', 'facebook.net', 'scorecardresearch.com', 'hotjar.com', 'adnxs.com', 'criteo.com',
  'taboola.com', 'outbrain.com', 'mc.yandex.ru', 'amplitude.com', 'segment.io', 'mixpanel.com', 'quantserve.com',
  'adsrvr.org', 'rubiconproject.com', 'pubmatic.com', 'openx.net', 'moatads.com'];
const isTracker = (h) => TRACKERS.some((t) => h === t || h.endsWith('.' + t));
const reg = (h) => h.split('.').slice(-2).join('.');
const topHost = (wc) => { try { return new URL(wc.getURL()).hostname; } catch { return ''; } };
const PERM_NAMES = { media: 'камеру или микрофон', geolocation: 'ваше местоположение', notifications: 'показывать уведомления', midi: 'MIDI-устройства' };
const prepared = new Set();
let dlSeq = 0;

function harden(partition, mode) {
  if (prepared.has(partition)) return;
  prepared.add(partition);
  const ses = session.fromPartition(partition);
  const strict = mode !== 'normal';

  ses.setPermissionCheckHandler((wc, perm) => perm === 'fullscreen' || perm === 'clipboard-sanitized-write');
  ses.setPermissionRequestHandler(async (wc, perm, cb, details) => {
    if (['fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(perm)) return cb(true);
    if (!PERM_NAMES[perm]) return cb(false);
    let host = '';
    try { host = new URL(details.requestingUrl).host; } catch { /* ignore */ }
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Разрешить', 'Запретить'], defaultId: 1, cancelId: 1,
      message: `${host} запрашивает доступ: ${PERM_NAMES[perm]}`
    });
    cb(response === 0);
  });

  // Один обработчик на сессию: блок file://, трекеры (в приватных режимах)
  ses.webRequest.onBeforeRequest((d, cb) => {
    if (d.url.startsWith('file:') && !d.url.startsWith(START_DIR)) return cb({ cancel: true });
    if (strict) {
      try { if (isTracker(new URL(d.url).hostname)) return cb({ cancel: true }); } catch { /* ignore */ }
    }
    cb({});
  });

  if (strict) {
    // Сторонние cookie отключены: ни принимаем, ни отправляем
    const thirdParty = (d) => {
      if (d.resourceType === 'mainFrame' || !d.webContents) return false;
      try { return reg(new URL(d.url).hostname) !== reg(topHost(d.webContents)); } catch { return false; }
    };
    ses.webRequest.onHeadersReceived((d, cb) => {
      if (!thirdParty(d)) return cb({});
      const h = { ...d.responseHeaders };
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'set-cookie') delete h[k];
      cb({ responseHeaders: h });
    });
    ses.webRequest.onBeforeSendHeaders((d, cb) => {
      if (!thirdParty(d)) return cb({});
      const h = { ...d.requestHeaders };
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'cookie') delete h[k];
      cb({ requestHeaders: h });
    });
  }

  if (mode === 'ultra') {
    // Ultra запоминает среду: сессионные cookie превращаем в постоянные (30 дней), чтобы входы пережили перезапуск
    ses.cookies.on('changed', (_ev, c, cause, removed) => {
      if (removed || !c.session || cause !== 'explicit') return;
      const url = `${c.secure ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}${c.path}`;
      const ck = { url, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
        sameSite: c.sameSite, expirationDate: Date.now() / 1000 + 60 * 60 * 24 * 30 };
      if (!c.hostOnly) ck.domain = c.domain;
      ses.cookies.set(ck).catch(() => {});
    });
  }

  ses.on('will-download', (_e, item) => {
    const id = ++dlSeq;
    const push = (state) => send('download', { id, name: item.getFilename(), received: item.getReceivedBytes(), total: item.getTotalBytes(), state });
    push('progressing');
    item.on('updated', (_ev, st) => push(st));
    item.once('done', (_ev, st) => push(st));
  });
}

/* ------------------------------ окно ------------------------------ */
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 820, minHeight: 540, show: false,
    backgroundColor: '#0b0820', title: 'Nova',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0d0a24', symbolColor: '#cdbfff', height: 44 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true
    }
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-attach-webview', (e, wp, params) => {
    if (!PARTITION_RE.test(params.partition || '')) return e.preventDefault();
    delete wp.preloadURL;
    wp.preload = path.join(__dirname, 'webview-preload.js');
    wp.nodeIntegration = false; wp.nodeIntegrationInSubFrames = false;
    wp.contextIsolation = true; wp.sandbox = true; wp.webSecurity = true;
    wp.allowRunningInsecureContent = false;
    params.allowpopups = true;
  });
}

const allowedUrl = (u) => /^https?:/i.test(u) || u.startsWith(START_URL) || u === 'about:blank';

app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'webview') return;
  wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) send('open-tab', { wcId: wc.id, url });
    return { action: 'deny' };
  });
  const guard = (e, url) => { if (!allowedUrl(url)) e.preventDefault(); };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.on('context-menu', (_ev, p) => {
    const t = [];
    const nh = wc.navigationHistory;
    if (p.linkURL) {
      t.push({ label: 'Открыть ссылку в новой вкладке', click: () => send('open-tab', { wcId: wc.id, url: p.linkURL }) },
        { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
    }
    if (p.mediaType === 'image') t.push({ label: 'Копировать изображение', click: () => wc.copyImageAt(p.x, p.y) });
    if (p.isEditable) {
      t.push({ label: 'Вырезать', enabled: p.editFlags.canCut, click: () => wc.cut() },
        { label: 'Копировать', enabled: p.editFlags.canCopy, click: () => wc.copy() },
        { label: 'Вставить', enabled: p.editFlags.canPaste, click: () => wc.paste() });
    } else if (p.selectionText) t.push({ label: 'Копировать', click: () => wc.copy() });
    t.push({ type: 'separator' },
      { label: 'Назад', enabled: nh ? nh.canGoBack() : wc.canGoBack(), click: () => (nh ? nh.goBack() : wc.goBack()) },
      { label: 'Вперёд', enabled: nh ? nh.canGoForward() : wc.canGoForward(), click: () => (nh ? nh.goForward() : wc.goForward()) },
      { label: 'Обновить', click: () => wc.reload() }, { type: 'separator' },
      { label: 'Исследовать элемент', click: () => wc.inspectElement(p.x, p.y) });
    Menu.buildFromTemplate(t).popup({ window: win });
  });
});

function buildMenu() {
  const c = (n) => () => send('cmd', n);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Файл', submenu: [
      { label: 'Новая вкладка', accelerator: 'CmdOrCtrl+T', click: c('newtab') },
      { label: 'Инкогнито', accelerator: 'CmdOrCtrl+Shift+N', click: c('newincog') },
      { label: 'Ultra Incognito', accelerator: 'CmdOrCtrl+Shift+U', click: c('newultra') },
      { label: 'Закрыть вкладку', accelerator: 'CmdOrCtrl+W', click: c('close') },
      { label: 'Следующая вкладка', accelerator: 'Ctrl+Tab', click: c('next') },
      { label: 'Предыдущая вкладка', accelerator: 'Ctrl+Shift+Tab', click: c('prev') },
      { label: 'Адресная строка', accelerator: 'CmdOrCtrl+L', click: c('addr') },
      { label: 'Обновить', accelerator: 'CmdOrCtrl+R', click: c('reload') },
      { label: 'Назад', accelerator: 'Alt+Left', click: c('back') },
      { label: 'Вперёд', accelerator: 'Alt+Right', click: c('forward') },
      { label: 'Инструменты разработчика', accelerator: 'F12', click: c('devtools') },
      { label: 'Выход', accelerator: 'CmdOrCtrl+Q', role: 'quit' }
    ] },
    { label: 'Правка', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
  ]));
}

/* ------------------------------ IPC ------------------------------ */
ipcMain.handle('app:info', () => ({ startUrl: START_URL, version: app.getVersion(), platform: process.platform }));

ipcMain.handle('session:prepare', (_e, partition, mode) => {
  if (!PARTITION_RE.test(partition)) throw new Error('bad partition');
  harden(partition, ['normal', 'incognito', 'ultra'].includes(mode) ? mode : 'ultra');
  return true;
});

ipcMain.handle('incog:reset', async (_e, partition) => {
  if (!/^nova-incog-[0-9a-f]{12}$/.test(partition)) return false;
  const ses = session.fromPartition(partition);
  await ses.clearStorageData(); await ses.clearCache(); await ses.clearHostResolverCache();
  return true;
});

/* Ultra-среды */
ipcMain.handle('env:list', () => data.envs);
ipcMain.handle('env:create', () => {
  const nums = data.envs.map((e) => parseInt((e.name.match(/(\d+)$/) || [])[1], 10)).filter(Boolean);
  const env = {
    id: crypto.randomBytes(6).toString('hex'),
    name: `Среда ${(nums.length ? Math.max(...nums) : 0) + 1}`,
    color: ENV_COLORS[data.envSeq++ % ENV_COLORS.length],
    created: Date.now(), last: Date.now()
  };
  data.envs.push(env); save();
  return env;
});
ipcMain.handle('env:rename', (_e, id, name) => {
  const env = data.envs.find((x) => x.id === id);
  if (env && typeof name === 'string' && name.trim()) { env.name = name.trim().slice(0, 40); save(); }
  return env || null;
});
ipcMain.handle('env:touch', (_e, id) => { const env = data.envs.find((x) => x.id === id); if (env) { env.last = Date.now(); save(); } return true; });
ipcMain.handle('env:remove', async (_e, id) => {
  if (!/^[0-9a-f]{12}$/.test(id)) return false;
  data.envs = data.envs.filter((x) => x.id !== id);
  data.vault.items = data.vault.items.filter((x) => x.env !== id);
  save();
  const ses = session.fromPartition('persist:ultra-' + id);
  await ses.clearStorageData(); await ses.clearCache(); await ses.clearAuthCache();
  setTimeout(() => fs.rm(path.join(app.getPath('userData'), 'Partitions', 'ultra-' + id), { recursive: true, force: true }, () => {}), 2000);
  return true;
});

/* История (только обычный режим) */
ipcMain.handle('history:add', (_e, url, title) => {
  if (!/^https?:/i.test(url)) return false;
  const h = data.history;
  if (h[0] && h[0].url === url) h[0].title = title || h[0].title;
  else h.unshift({ url, title: title || url, ts: Date.now() });
  if (h.length > 2000) h.length = 2000;
  save();
  return true;
});
ipcMain.handle('history:list', (_e, q) => {
  const s = String(q || '').toLowerCase();
  return data.history.filter((x) => !s || x.url.toLowerCase().includes(s) || (x.title || '').toLowerCase().includes(s)).slice(0, 300);
});
ipcMain.handle('history:clear', () => { data.history = []; save(); return true; });

/* Менеджер паролей: шифрование через хранилище ОС (DPAPI на Windows), доступ по PIN */
let unlockedUntil = 0;
const unlocked = () => Date.now() < unlockedUntil;
const touchUnlock = () => { unlockedUntil = Date.now() + 10 * 60 * 1000; };
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), Buffer.from(salt, 'hex'), 32).toString('hex');
const fp = (o, u, p) => crypto.createHmac('sha256', Buffer.from(data.vault.salt, 'hex')).update(`${o}\0${u}\0${p}`).digest('hex');
const dec = (it) => safeStorage.decryptString(Buffer.from(it.pw, 'base64'));
const okOrigin = (o) => /^https:\/\/[^/\s]+$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);

ipcMain.handle('vault:status', () => ({ available: safeStorage.isEncryptionAvailable(), hasPin: !!data.pin, unlocked: unlocked() }));
ipcMain.handle('vault:setPin', (_e, pin) => {
  if (data.pin || String(pin).length < 4) return false;
  const salt = crypto.randomBytes(16).toString('hex');
  data.pin = { salt, hash: hashPin(pin, salt) }; save(); touchUnlock();
  return true;
});
ipcMain.handle('vault:unlock', (_e, pin) => {
  if (!data.pin) return false;
  const a = Buffer.from(hashPin(pin, data.pin.salt), 'hex'), b = Buffer.from(data.pin.hash, 'hex');
  if (crypto.timingSafeEqual(a, b)) { touchUnlock(); return true; }
  return false;
});
ipcMain.handle('vault:lock', () => { unlockedUntil = 0; return true; });
ipcMain.handle('vault:list', () => (unlocked() ? data.vault.items.map(({ id, origin, username, ts }) => ({ id, origin, username, ts })) : null));
ipcMain.handle('vault:reveal', (_e, id) => {
  if (!unlocked()) return null;
  const it = data.vault.items.find((x) => x.id === id);
  return it ? dec(it) : null;
});
ipcMain.handle('vault:check', (_e, o, u, p) => {
  const same = data.vault.items.find((x) => x.origin === o && x.username === u);
  if (!same) return 'new';
  return same.fp === fp(o, u, p) ? 'same' : 'update';
});
ipcMain.handle('vault:save', (_e, o, u, p, env) => {
  if (!unlocked() || !safeStorage.isEncryptionAvailable() || !okOrigin(o) || !p) return false;
  const pw = safeStorage.encryptString(p).toString('base64');
  const it = data.vault.items.find((x) => x.origin === o && x.username === u);
  if (it) Object.assign(it, { pw, fp: fp(o, u, p), ts: Date.now() });
  else data.vault.items.push({ id: crypto.randomBytes(6).toString('hex'), origin: o, username: u, pw, fp: fp(o, u, p), ts: Date.now(), env: env || null });
  save(); touchUnlock();
  return true;
});
ipcMain.handle('vault:find', (_e, o) => {
  const items = data.vault.items.filter((x) => x.origin === o).sort((a, b) => b.ts - a.ts);
  if (!items.length) return { count: 0 };
  if (!unlocked()) return { count: items.length, locked: true };
  return { count: items.length, item: { username: items[0].username, password: dec(items[0]) } };
});
ipcMain.handle('vault:remove', (_e, id) => {
  if (!unlocked()) return false;
  data.vault.items = data.vault.items.filter((x) => x.id !== id); save();
  return true;
});

/* ------------------------------ запуск ------------------------------ */
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  load(); buildMenu(); createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
