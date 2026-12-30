'use strict';
const { app, BrowserWindow, ipcMain, session, safeStorage, dialog, Menu, clipboard, webContents } = require('electron');
const path = require('path');
const crypto = require('crypto');
const { palettes: THEMES, has: hasTheme } = require('./renderer/themes');
const VaultFields = require('./renderer/vault-fields');
const { BookmarkRepository, canonicalBookmarkUrl, titleFromPage } = require('./bookmarks');
const { ProfileStore, selectLegacyRoot, verifyLegacyRoot } = require('./state-store');
const { pathToFileURL } = require('url');
const { webUrl, exactLocalPage, partitionMode, trustedChrome, sameHost, permissionOrigin, safeDownloadName, stripLegacyFingerprint } = require('./security');

// Keep existing data identities (package name, appId and Electron partition
// names). Never pass a redirected child to Chromium or silently open a blank
// replacement profile. Generic local error only, no profile paths disclosed.
function profileStartupBlocked(){
  try{dialog.showErrorBox('TimurBrowser','Не удалось подтвердить расположение существующих данных. Браузер не запущен; перенос и удаление профилей не выполнялись.');}catch{/* no UI available */}
  app.exit(1);
}
let profile=null;
app.setName('nova-browser');
try{
  profile=selectLegacyRoot(app.getPath('appData'));
  verifyLegacyRoot(profile);
  app.setPath('userData',profile.root);
  verifyLegacyRoot(profile);
  if(!app.requestSingleInstanceLock()){profile=null;app.exit(0);}
  else app.setAppUserModelId('app.nova.browser');
}catch{profile=null;profileStartupBlocked();}
// Do not initialize runtime handlers, sessions or a window on blocked startup,
// even if a platform returns from exit() in its own shutdown path.
if(profile){

const START_URL = pathToFileURL(path.join(__dirname, 'renderer', 'start.html')).href;
const CHROME_URL = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
const LOGO_URL = pathToFileURL(path.join(__dirname, 'renderer', 'logo.png')).href;
const ENV_COLORS = ['#7c5cff', '#22d3ee', '#f59e0b', '#10b981', '#ef4444', '#ec4899', '#3b82f6', '#84cc16'];

let win = null;
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

/* ------------------------------ хранилище ------------------------------ */
let data = { history: [], envs: [], envSeq: 0, pin: null, vault: { salt: null, items: [] } };
let storageReadOnly = false;
const store = new ProfileStore(profile.root,profile.rootId);
const bookmarks=BookmarkRepository.forProfile(profile);
function load() {
  let loaded;
  try { loaded = store.read(); }
  catch { storageReadOnly=true; return; }
  if(loaded===undefined)return;
  if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded) ||
      !Array.isArray(loaded.history) || !Array.isArray(loaded.envs) ||
      !loaded.vault || !Array.isArray(loaded.vault.items) ||
      loaded.history.some(x=>!x||typeof x.url!=='string'||(x.title!=null&&typeof x.title!=='string')) ||
      loaded.envs.some(x=>!x||typeof x.id!=='string'||!/^([0-9a-f]{12})$/.test(x.id)||typeof x.name!=='string') ||
      new Set(loaded.envs.map(x=>x.id)).size!==loaded.envs.length ||
      loaded.vault.items.some(x=>!x||typeof x!=='object'||typeof x.pw!=='string') ||
      (loaded.pin!=null && (!/^[0-9a-f]{32}$/i.test(loaded.pin.salt||'')||!/^([0-9a-f]{64})$/i.test(loaded.pin.hash||'')))) {
    storageReadOnly=true;return;
  }
  data = { ...data, ...loaded };
  const migrated={...data,vault:{...data.vault,items:data.vault.items.map(x=>({...x}))}};
  if (stripLegacyFingerprint(migrated)) save(migrated);
}
function save(next) {
  if(storageReadOnly)return false;
  try { store.write(next);data=next;return true; }
  catch { return storageFailure(); }
}

function storageFailure(){storageReadOnly=true;send('storage:error');console.error('save failed');return false;}

/* ------------------------- изоляция и защита сессий ------------------------- */
const TRACKERS = ['doubleclick.net', 'google-analytics.com', 'googletagmanager.com', 'googlesyndication.com',
  'googleadservices.com', 'facebook.net', 'scorecardresearch.com', 'hotjar.com', 'adnxs.com', 'criteo.com',
  'taboola.com', 'outbrain.com', 'mc.yandex.ru', 'amplitude.com', 'segment.io', 'mixpanel.com', 'quantserve.com',
  'adsrvr.org', 'rubiconproject.com', 'pubmatic.com', 'openx.net', 'moatads.com'];
const isTracker = (h) => TRACKERS.some((t) => h === t || h.endsWith('.' + t));
const PERM_NAMES = { geolocation: 'ваше местоположение', notifications: 'показывать уведомления', audio: 'микрофон', video: 'камеру' };
const prepared = new Map();
const retiring = new Set();
const pendingGuestSessions = new WeakMap();
const guestModes = new WeakMap();
const guestOwners = new WeakMap();
const findStates = new WeakMap();
let activeFindGuest=null,activeFindGuestId=null,activeFindEpoch=0,findPanelActive=false;
function stopGuestFind(wc){
  if(!wc||!findStates.has(wc))return;
  findStates.delete(wc);
  try{if(!wc.isDestroyed())wc.stopFindInPage('clearSelection');}catch{/* guest already gone */}
}
function closeGuestFind(wc,restore=false){
  stopGuestFind(wc);
  if(wc===activeFindGuest&&findPanelActive){findPanelActive=false;send('find:closed',{wcId:activeFindGuestId,epoch:activeFindEpoch,restore});}
}
function ownedGuest(id){
  if(!Number.isSafeInteger(id)||id<=0||!win||win.isDestroyed())return null;
  try{const wc=webContents.fromId(id);return wc&&!wc.isDestroyed()&&wc.getType()==='webview'&&guestModes.has(wc)&&guestOwners.get(wc)===win.webContents&&wc.hostWebContents===win.webContents?wc:null;}catch{return null;}
}
// Exact Electron 45.8.2 isolated mode was tested with native same-origin peers
// and a fresh process. Never use default/origin mode or renderer-side zoom.
const ZOOM_STEPS=[50,67,80,90,100,110,125,150,175,200];
function nativeZoom(wc,action){
  if(!wc||wc!==activeFindGuest||!win?.isFocused()||!win.isVisible()||
    !['get','in','out','reset'].includes(action))return null;
  try{
    if(wc.getZoomMode()!=='isolated'||wc.isLoadingMainFrame()||
      (!webUrl(wc.getURL())&&!exactLocalPage(wc.getURL(),START_URL)))return null;
    const raw=wc.getZoomFactor();
    // A native out-of-band value is unsupported; never silently normalize
    // another setting or force it back into our interval. Tiny epsilon is
    // only for native floating-point representation at the two endpoints.
    if(!Number.isFinite(raw)||raw<0.5-1e-6||raw>2+1e-6)return null;
    const current=Math.round(raw*100);
    if(action==='get')return current;
    const target=action==='reset'?100:action==='in'?(ZOOM_STEPS.find(x=>x>current)??200):([...ZOOM_STEPS].reverse().find(x=>x<current)??50);
    if(Math.abs(raw-target/100)>0.001)wc.setZoomFactor(target/100);
    const actual=wc.getZoomFactor();
    return wc.getZoomMode()==='isolated'&&Number.isFinite(actual)&&Math.abs(actual-target/100)<0.001?target:null;
  }catch{return null;}
}


// Only NORMAL guests acquire bookmark navigation state. No private/Ultra URL
// is collected by this feature. A one-use confirmation is bound to the exact
// native committed document, current active chrome selection and window focus.
const bookmarkNav=new WeakMap();
let bookmarkActivation=0,pendingBookmark=null;
function invalidateBookmarkActivation(){bookmarkActivation++;pendingBookmark=null;}
function invalidateBookmarkGuest(wc){if(pendingBookmark?.wc===wc)pendingBookmark=null;}
function beginBookmarkNav(wc,url,sameDocument=false){
  const n=bookmarkNav.get(wc);if(!n)return;
  invalidateBookmarkGuest(wc);n.epoch++;n.pending=true;n.initial=false;n.expected=canonicalBookmarkUrl(url);
  if(!sameDocument)n.committed=null;
}
function redirectBookmarkNav(wc,url){
  const n=bookmarkNav.get(wc);if(n?.pending){n.expected=canonicalBookmarkUrl(url);n.initial=false;}
}
function commitBookmarkNav(wc,url,httpCode,inPage=false){
  const n=bookmarkNav.get(wc);if(!n)return;
  const canonical=canonicalBookmarkUrl(url);
  if(!canonical){n.pending=false;n.initial=false;n.committed=null;n.expected=null;return;}
  if(n.pending&&!n.initial&&n.expected!==canonical)return;
  if(inPage){
    if(!n.committed||new URL(n.committed).origin!==new URL(canonical).origin)return;
  }else if(!n.pending||!Number.isInteger(httpCode)||httpCode<100||httpCode>599){
    n.pending=false;n.initial=false;n.committed=null;n.expected=null;return;
  }
  try{if(canonicalBookmarkUrl(wc.getURL())!==canonical)return;}catch{return;}
  invalidateBookmarkGuest(wc);n.epoch++;n.pending=false;n.initial=false;n.expected=null;n.committed=canonical;
}
function failBookmarkNav(wc,url){
  const n=bookmarkNav.get(wc);if(!n||!n.pending)return;
  const canonical=canonicalBookmarkUrl(url);
  if(n.expected&&canonical!==n.expected)return; // unrelated late failure
  invalidateBookmarkGuest(wc);n.epoch++;n.pending=false;n.initial=false;n.expected=null;n.committed=null;
}
function currentNormalBookmarkGuest(id,epoch,activation=null){
  const wc=ownedGuest(id);
  if(!wc||wc!==activeFindGuest||guestModes.get(wc)!=='normal'||epoch!==activeFindEpoch||
    !win?.isFocused()||!win.isVisible()||(activation!==null&&activation!==bookmarkActivation))return null;
  return wc;
}
function committedBookmark(wc){
  const n=bookmarkNav.get(wc);
  if(!n||n.pending||!n.committed)return null;
  try{
    if(wc.isLoadingMainFrame()||canonicalBookmarkUrl(wc.getURL())!==n.committed)return null;
    return {url:n.committed,epoch:n.epoch,title:titleFromPage(wc.getTitle(),n.committed)};
  }catch{return null;}
}

const permissionGrants = new WeakMap();
let permissionPending = false;
let downloadPending = false;
let dlSeq = 0;

function harden(partition, mode) {
  if(retiring.has(partition))throw Error('Профиль закрывается');
  if (prepared.has(partition)) return;
  if (partitionMode(partition) !== mode) throw Error('Несоответствие режима сессии');
  prepared.set(partition, mode);
  const ses = session.fromPartition(partition);
  const strict = mode !== 'normal';

  // Permission grant lives only in this guest, on this exact committed
  // HTTPS origin; navigation and destruction invalidate it.
  ses.setPermissionCheckHandler((wc, perm, origin, details) => {
    if (!wc || guestModes.get(wc) !== mode || details?.isMainFrame !== true || !win?.isFocused() || !wc.isFocused()) return false;
    const canonical = permissionOrigin(wc.getURL(), details);
    if (!canonical || canonical !== origin) return false;
    if (perm === 'fullscreen' || perm === 'clipboard-sanitized-write') return !!win?.isFocused() && wc.isFocused();
    const key = perm === 'media' ? details.mediaType : perm;
    return !!PERM_NAMES[key] && permissionGrants.get(wc)?.has(canonical + ':' + key) === true;
  });
  ses.setPermissionRequestHandler(async (wc, perm, cb, details) => {
    if (!wc || guestModes.get(wc) !== mode || details?.isMainFrame !== true) return cb(false);
    const origin = permissionOrigin(wc.getURL(), details);
    if (!origin || !win?.isFocused() || !wc.isFocused()) return cb(false);
    if (perm === 'fullscreen' || perm === 'clipboard-sanitized-write') return cb(true);
    const types = perm === 'media' ? [...new Set(Array.isArray(details.mediaTypes) ? details.mediaTypes : [])] : [perm];
    if (!types.length || types.some(type => !PERM_NAMES[type] || (perm === 'media' && !['audio','video'].includes(type))) || permissionPending) return cb(false);
    const keys = types.map(type => origin + ':' + type);
    const grants = permissionGrants.get(wc) || new Set();
    permissionGrants.set(wc, grants);
    if (keys.every(key => grants.has(key))) return cb(true);
    permissionPending = true;
    let allow = false;
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Разрешить до перехода', 'Запретить'], defaultId: 1, cancelId: 1,
        message: `${origin} запрашивает доступ: ${types.map(type => PERM_NAMES[type]).join(', ')}`
      });
      allow = response === 0 && !wc.isDestroyed() && !!win?.isFocused() && wc.isFocused() && permissionGrants.get(wc) === grants &&
        permissionOrigin(wc.getURL(), details) === origin;
      if (allow) keys.forEach(key => grants.add(key));
    } catch { allow = false; } finally { permissionPending = false; }
    try { cb(allow); } catch { /* document already destroyed */ }
  });
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  // Один обработчик на сессию: блок file://, трекеры (в приватных режимах)
  ses.webRequest.onBeforeRequest((d, cb) => {
    if (d.url.startsWith('file:') && !exactLocalPage(d.url, START_URL) && !exactLocalPage(d.url, LOGO_URL)) return cb({ cancel: true });
    if (strict) {
      try { if (isTracker(new URL(d.url).hostname)) return cb({ cancel: true }); } catch { /* ignore */ }
    }
    cb({});
  });

  if (strict) {
    // Сторонние cookie отключены: ни принимаем, ни отправляем
    const thirdParty = (d) => {
      if (d.resourceType === 'mainFrame') return false;
      return !d.webContents || d.webContents.isDestroyed() || !sameHost(d.url, d.webContents.getURL());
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

  // Never extend a website's session cookie expiry.
  ses.on('will-download', (event, item, wc) => {
    // Private downloads are not supported; normal downloads require a native
    // file destination chosen by the user, from the focused guest only.
    if (mode !== 'normal' || guestModes.get(wc) !== mode || !win?.isFocused() ||
        !wc?.isFocused() || webUrl(wc.getURL())?.protocol !== 'https:' || webUrl(item.getURL())?.protocol !== 'https:' ||
        (item.getURLChain?.() || []).some(url => webUrl(url)?.protocol !== 'https:') || downloadPending) {
      event.preventDefault(); return;
    }
    downloadPending = true;
    try {
      const target = dialog.showSaveDialogSync(win, {
        title: 'Сохранить файл · '+webUrl(item.getURL()).hostname, defaultPath: path.join(app.getPath('downloads'), safeDownloadName(item.getFilename()))
      });
      if (!target || wc.isDestroyed() || !win?.isFocused() || !wc.isFocused()) { event.preventDefault(); return; }
      item.setSavePath(target);
    } catch { event.preventDefault(); return; } finally { downloadPending = false; }
    const id = ++dlSeq;
    const push = (state) => send('download', { id, name: item.getFilename(), received: item.getReceivedBytes(), total: item.getTotalBytes(), state });
    push('progressing');
    item.on('updated', (_ev, st) => {
      if ((item.getURLChain?.() || []).some(url=>webUrl(url)?.protocol !== 'https:')) { item.cancel(); return; }
      push(st);
    });
    item.once('done', (_ev, st) => push(st));
  });
}

/* ------------------------------ окно ------------------------------ */
let windowStartupFailed=false;
function windowStartupBlocked(){
  if(windowStartupFailed)return;
  windowStartupFailed=true;
  // This is fatal local chrome startup, not normal window closure. Do not
  // leave a hidden process holding the single-instance lock or disclose paths.
  try{dialog.showErrorBox('TimurBrowser','Не удалось открыть интерфейс браузера. Приложение завершит работу; переустановка и очистка данных не выполняются.');}catch{/* no UI available */}
  app.exit(1);
}
function createWindow() {
  if(windowStartupFailed)return;
  try{verifyLegacyRoot(profile);}catch{profileStartupBlocked();return;}
  try{openChromeWindow();}catch{windowStartupBlocked();}
}
function openChromeWindow(){
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 560, minHeight: 540, show: false,
    backgroundColor: '#161d2a', title: 'TimurBrowser',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1e2736', symbolColor: '#e7eefb', height: 44 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true
    }
  });
  win.setMenuBarVisibility(false);
  win.on('blur',()=>{unlockedUntil=0;invalidateBookmarkActivation();});
  win.on('hide',()=>{unlockedUntil=0;invalidateBookmarkActivation();});
  win.on('minimize',()=>{unlockedUntil=0;closeGuestFind(activeFindGuest);invalidateBookmarkActivation();});
  const opening=win;
  opening.once('ready-to-show',()=>{if(!windowStartupFailed&&win===opening&&!opening.isDestroyed())opening.show();});
  // Electron returns a Promise for the local chrome load. A legitimate close
  // or replacement may abort it; only a still-live original window is fatal.
  void Promise.resolve(opening.loadFile(path.join(__dirname,'renderer','index.html'))).catch(()=>{
    if(win===opening&&!opening.isDestroyed())windowStartupBlocked();
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-redirect', (e) => e.preventDefault());
  win.webContents.on('will-frame-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-attach-webview', (e, wp, params) => {
    const partition = params.partition;
    const mode = partitionMode(partition);
    if (!mode || retiring.has(partition) || prepared.get(partition) !== mode ||
        (mode === 'ultra' && !data.envs.some(x => partition === 'persist:ultra-' + x.id)) ||
        (!webUrl(params.src) && !exactLocalPage(params.src, START_URL))) return e.preventDefault();
    const guestSession=session.fromPartition(partition);
    pendingGuestSessions.set(guestSession,(pendingGuestSessions.get(guestSession)||0)+1);
    // Guest pages have no preload, no IPC bridge, no access to the vault.
    delete wp.preload;
    delete wp.preloadURL;
    wp.nodeIntegration = false; wp.nodeIntegrationInSubFrames = false; wp.nodeIntegrationInWorker = false;
    wp.contextIsolation = true; wp.sandbox = true; wp.webSecurity = true;
    wp.allowRunningInsecureContent = false; wp.webviewTag = false;
    // Set before first navigation, so no change can touch the shared origin map.
    wp.zoomMode='isolated';wp.zoomFactor=1;
    // Main process denies all real popup creation and only opens approved links.
    delete params.allowpopups;

  });
  win.webContents.on('did-attach-webview', (_e, wc) => {
    const ses=wc.session;
    const pending=(pendingGuestSessions.get(ses)||1)-1;
    if(pending>0)pendingGuestSessions.set(ses,pending);else pendingGuestSessions.delete(ses);
    const entry=[...prepared.entries()].find(([partition])=>session.fromPartition(partition)===ses);
    if(!entry||retiring.has(entry[0])){wc.close();return;}
    guestModes.set(wc,entry[1]);guestOwners.set(wc,win.webContents);
    if(entry[1]==='normal')bookmarkNav.set(wc,{epoch:0,pending:true,initial:true,expected:null,committed:null});
  });
}

const allowedUrl = (u) => !!webUrl(u) || exactLocalPage(u, START_URL) || u === 'about:blank';

app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'webview') return;
  wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('did-start-navigation', (event, _url, isInPlace, isMainFrame) => {
    if((event.isMainFrame??isMainFrame)!==false){closeGuestFind(wc);if(!(event.isSameDocument??isInPlace))permissionGrants.delete(wc);}
    if((event.isMainFrame??isMainFrame)===true)beginBookmarkNav(wc,event.url??_url,event.isSameDocument??isInPlace);
  });
  wc.on('did-redirect-navigation',(event,url,_inPlace,isMainFrame)=>{if((event.isMainFrame??isMainFrame)===true)redirectBookmarkNav(wc,event.url??url);});
  wc.on('did-navigate',(_event,url,httpCode)=>commitBookmarkNav(wc,url,httpCode));
  wc.on('did-navigate-in-page',(_event,url,isMainFrame)=>{if(isMainFrame===true)commitBookmarkNav(wc,url,null,true);});
  wc.on('did-fail-load',(_event,_code,_description,url,isMainFrame)=>{if(isMainFrame===true)failBookmarkNav(wc,url);});
  wc.on('render-process-gone',()=>{const n=bookmarkNav.get(wc);if(n){invalidateBookmarkGuest(wc);n.epoch++;n.pending=false;n.initial=false;n.expected=null;n.committed=null;}});
  wc.on('destroyed', () => {invalidateBookmarkGuest(wc);bookmarkNav.delete(wc);closeGuestFind(wc);if(activeFindGuest===wc){activeFindGuest=null;activeFindGuestId=null;activeFindEpoch=0;findPanelActive=false;invalidateBookmarkActivation();}permissionGrants.delete(wc);guestModes.delete(wc);guestOwners.delete(wc);});
  wc.on('found-in-page',(_event,result)=>{
    const state=findStates.get(wc);
    if(wc!==activeFindGuest||!findPanelActive||!state||!result?.finalUpdate||result.requestId!==state.requestId||!Number.isSafeInteger(result.matches)||result.matches<0)return;
    const ordinal=result.matches===0?0:result.activeMatchOrdinal;
    if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>result.matches)return;
    state.final=true;state.matches=result.matches;
    send('find:result',{wcId:wc.id,generation:state.generation,epoch:state.epoch,requestId:state.requestId,matches:result.matches,index:ordinal});
  });
  wc.on('before-input-event',(event,input)=>{
    if(wc!==activeFindGuest||!win?.isFocused()||!win.isVisible()||input.type!=='keyDown'||input.isAutoRepeat)return;
    const key=String(input.key||'').toLowerCase();let command=null;
    // Route the common keyboard-only recovery actions from the exact focused
    // guest to trusted browser chrome. Plain Tab and unrelated Escape remain
    // web page inputs, and the renderer retains its modal guard.
    if(wc.isFocused()&&key==='l'&&(input.control||input.meta)&&!input.shift&&!input.alt)command='addr';
    else if(wc.isFocused()&&key==='tab'&&input.control&&!input.meta&&!input.alt)command=input.shift?'prev':'next';
    else if(key==='t'&&(input.control||input.meta)&&input.shift&&!input.alt)command='reopen';
    else if((input.control||input.meta)&&!input.alt&&['+','='].includes(key))command='zoomin';
    else if((input.control||input.meta)&&!input.alt&&!input.shift&&key==='-')command='zoomout';
    else if((input.control||input.meta)&&!input.alt&&!input.shift&&key==='0')command='zoomreset';
    else if(key==='d'&&(input.control||input.meta)&&!input.alt&&!input.shift){
      // A stale active selection is not sufficient to intercept guest input.
      if(ownedGuest(wc.id)!==wc||!wc.isFocused())return;
      command=guestModes.get(wc)==='normal'&&committedBookmark(wc)?'bookmark':'bookmark-unavailable';
    }
    else if(key==='f'&&(input.control||input.meta)&&!input.alt&&!input.shift)command='find';
    else if(findPanelActive&&!input.control&&!input.meta&&!input.alt&&key==='f3')command=input.shift?'findprev':'findnext';
    else if(findPanelActive&&key==='escape'&&!input.control&&!input.meta&&!input.alt)command='findclose';
    if(command){event.preventDefault();if(command==='findclose')closeGuestFind(wc,true);else send('cmd',command);}
  });
  wc.on('will-attach-webview', (event) => event.preventDefault());

  const guard = (e, url) => { if (!allowedUrl(typeof url === 'string' ? url : e.url)) e.preventDefault(); };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.on('will-frame-navigate', guard);
  wc.on('context-menu', (_ev, p) => {
    const t = [];
    const nh = wc.navigationHistory;
    if (webUrl(p.linkURL) && guestModes.has(wc)) {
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
      { label: 'Вернуть закрытую обычную вкладку', accelerator: 'CmdOrCtrl+Shift+T', click: c('reopen') },
      { label: 'Следующая вкладка', accelerator: 'Ctrl+Tab', click: c('next') },
      { label: 'Предыдущая вкладка', accelerator: 'Ctrl+Shift+Tab', click: c('prev') },
      { label: 'Адресная строка', accelerator: 'CmdOrCtrl+L', click: c('addr') },
      { label: 'Добавить обычную закладку', accelerator: 'CmdOrCtrl+D', click: c('bookmark') },
      { label: 'Найти на странице', accelerator: 'CmdOrCtrl+F', click: c('find') },
      { label: 'Следующее совпадение', accelerator: 'F3', click: c('findnext') },
      { label: 'Предыдущее совпадение', accelerator: 'Shift+F3', click: c('findprev') },
      { label: 'Увеличить масштаб вкладки', accelerator: 'CmdOrCtrl+Plus', click: c('zoomin') },
      { label: 'Уменьшить масштаб вкладки', accelerator: 'CmdOrCtrl+-', click: c('zoomout') },
      { label: 'Сбросить масштаб вкладки', accelerator: 'CmdOrCtrl+0', click: c('zoomreset') },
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
function chromeHandle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!win || win.isDestroyed() || !trustedChrome(event.sender, event.senderFrame, win.webContents, CHROME_URL)) {
      throw Error('Непроверенный источник команды');
    }
    return handler(event, ...args);
  });
}

chromeHandle('chrome:theme', (_event, theme) => {
  if(!hasTheme(theme))return false;
  const p=THEMES[theme];win.setTitleBarOverlay({color:p.colors.bg2,symbolColor:p.colors.txt,height:44});
  return true;
});
chromeHandle('app:info', () => ({ startUrl: START_URL, version: app.getVersion(), platform: process.platform, storageReadOnly }));

// Search operates exclusively on the trusted chrome-selected attached guest.
// Electron 45.8.2 maps findNext to Blink new_session (true only initially).
chromeHandle('guest:active',(_e,id,open,epoch)=>{
  if(typeof open!=='boolean'||(id===null&&open)||!Number.isSafeInteger(epoch)||epoch<0||open&&epoch===0)return false;
  const wc=ownedGuest(id);if(id!==null&&!wc)return false;
  if(wc!==activeFindGuest||epoch!==activeFindEpoch)invalidateBookmarkActivation();
  if(wc!==activeFindGuest||open!==true||epoch!==activeFindEpoch)stopGuestFind(activeFindGuest);
  activeFindGuest=wc;activeFindGuestId=wc?id:null;activeFindEpoch=epoch;findPanelActive=!!wc&&open===true;
  return id===null?open===false:!!wc&&typeof open==='boolean';
});
// Only a renderer-proven terminal error can request this narrow operation.
// Independently verify the selected guest's exact current and immediately
// previous native history entries in one synchronous main-process turn.
chromeHandle('guest:recover-back',(_e,id,failed,target)=>{
  const wc=ownedGuest(id);
  if(!wc||wc!==activeFindGuest||!win?.isFocused()||!win.isVisible()||!webUrl(failed)||(!webUrl(target)&&!exactLocalPage(target,START_URL))||failed===target)return false;
  try{
    if(wc.isLoadingMainFrame()||wc.getURL()!==failed)return false;
    const nh=wc.navigationHistory,index=nh?.getActiveIndex();
    if(!Number.isSafeInteger(index)||index<1||!nh.canGoBack()||nh.getEntryAtIndex(index)?.url!==failed||nh.getEntryAtIndex(index-1)?.url!==target)return false;
    nh.goBack();return true;
  }catch{return false;}
});
chromeHandle('guest:zoom',(_e,id,action)=>nativeZoom(ownedGuest(id),action));
chromeHandle('bookmark:prepare',(_e,id,epoch)=>{
  pendingBookmark=null;
  const wc=currentNormalBookmarkGuest(id,epoch),committed=wc?committedBookmark(wc):null;
  if(!committed)return {ok:false,reason:'unavailable'};
  if(bookmarks.readOnly)return {ok:false,reason:'storage'};
  const token=crypto.randomBytes(16).toString('hex');
  pendingBookmark={token,wc,epoch,activation:bookmarkActivation,navEpoch:committed.epoch,url:committed.url,expires:Date.now()+30000};
  return {ok:true,token,url:committed.url,title:committed.title};
});
chromeHandle('bookmark:cancel',(_e,token)=>{
  if(pendingBookmark?.token===token)pendingBookmark=null;
  return true;
});
chromeHandle('bookmark:add',(_e,token,title,confirmed)=>{
  const p=pendingBookmark;if(!p||typeof token!=='string'||p.token!==token)return {ok:false,reason:'stale'};
  pendingBookmark=null; // one use even on failure
  if(confirmed!==true||Date.now()>=p.expires||p.wc.isDestroyed())return {ok:false,reason:'stale'};
  const wc=currentNormalBookmarkGuest(p.wc.id,p.epoch,p.activation),c=wc?committedBookmark(wc):null;
  if(wc!==p.wc||!c||c.epoch!==p.navEpoch||c.url!==p.url)return {ok:false,reason:'stale'};
  return bookmarks.add(p.url,title);
});
chromeHandle('bookmark:list',(_e,id,epoch,q)=>{
  if(!currentNormalBookmarkGuest(id,epoch))return {ok:false,reason:'unavailable'};
  const result=bookmarks.list(q);return result.ok?{...result,activation:bookmarkActivation}:result;
});
chromeHandle('bookmark:edit',(_e,id,epoch,activation,entryId,revision,title,confirmed)=>{
  if(confirmed!==true||!Number.isSafeInteger(activation)||!currentNormalBookmarkGuest(id,epoch,activation))return {ok:false,reason:'stale'};
  return bookmarks.edit(entryId,revision,title);
});
chromeHandle('bookmark:remove',(_e,id,epoch,activation,entryId,revision,confirmed)=>{
  if(confirmed!==true||!Number.isSafeInteger(activation)||!currentNormalBookmarkGuest(id,epoch,activation))return {ok:false,reason:'stale'};
  return bookmarks.remove(entryId,revision);
});

chromeHandle('guest:stop-find',(_e,id,epoch)=>{
  const wc=ownedGuest(id);if(!wc||!Number.isSafeInteger(epoch)||epoch<1)return false;
  const state=findStates.get(wc);if(state&&state.epoch!==epoch)return false;
  stopGuestFind(wc);return true;
});
chromeHandle('guest:find',(_e,id,query,direction,generation,epoch)=>{
  const wc=ownedGuest(id);
  if(!wc||wc!==activeFindGuest||!findPanelActive||epoch!==activeFindEpoch||!win.isVisible()||!win.isFocused()||
    typeof query!=='string'||!query.length||query.length>256||/[\x00-\x1f\x7f]/u.test(query)||
    !['initial','next','prev'].includes(direction)||!Number.isSafeInteger(generation)||generation<1)return null;
  const existing=findStates.get(wc);
  if(direction==='initial')stopGuestFind(wc);
  else if(!existing||existing.query!==query||!existing.final||existing.matches<1)return null;
  try{
    const requestId=wc.findInPage(query,{forward:direction!=='prev',findNext:direction==='initial',matchCase:false});
    // Chromium 156 starts FindRequestManager at -1 then increments: ID 0 is valid.
    if(!Number.isSafeInteger(requestId)||requestId<0){wc.stopFindInPage('clearSelection');findStates.delete(wc);return null;}
    findStates.set(wc,{query,generation,epoch,requestId,final:false,matches:0});return requestId;
  }catch{try{wc.stopFindInPage('clearSelection');}catch{}findStates.delete(wc);return null;}
});


chromeHandle('session:prepare', (_e, partition, mode) => {
  if (retiring.has(partition) || partitionMode(partition) !== mode || (mode === 'ultra' && !data.envs.some(x => partition === 'persist:ultra-' + x.id))) throw Error('Непроверенная сессия');
  harden(partition, mode);
  return true;
});

function liveSession(ses){return (pendingGuestSessions.get(ses)||0)>0||webContents.getAllWebContents().some(wc=>!wc.isDestroyed()&&wc.session===ses);}
async function waitSessionClosed(ses,timeout=2000){
  const expires=Date.now()+timeout;
  while(liveSession(ses)&&Date.now()<expires)await new Promise(r=>setTimeout(r,25));
  return !liveSession(ses);
}
async function clearSession(ses){
  await ses.clearStorageData();await ses.clearCache();await ses.clearAuthCache();await ses.clearHostResolverCache();
}
chromeHandle('incog:reset', async (_e, partition) => {
  if (partitionMode(partition) !== 'incognito' || prepared.get(partition) !== 'incognito' || retiring.has(partition)) return false;
  // Retire before any await. The old partition is never reused even if
  // clearing fails, and pending guest attach is denied by the main process.
  retiring.add(partition);
  const ses = session.fromPartition(partition);
  try {
    if(!await waitSessionClosed(ses))return false;
    await clearSession(ses);prepared.delete(partition);return true;
  }catch{return false;}
});

/* Ultra-среды */
chromeHandle('env:list', () => data.envs);
chromeHandle('env:create', () => {
  if(storageReadOnly)throw Error('Локальные данные доступны только для чтения');
  const nums = data.envs.map(e=>Number(e.name.match(/(\d+)$/)?.[1])).filter(n=>Number.isSafeInteger(n)&&n>=0&&n<Number.MAX_SAFE_INTEGER);
  const seq=Number.isSafeInteger(data.envSeq)&&data.envSeq>=0&&data.envSeq<Number.MAX_SAFE_INTEGER?data.envSeq:0;
  const env = {
    id: crypto.randomBytes(6).toString('hex'),
    name: `Среда ${(nums.length ? nums.reduce((a,b)=>Math.max(a,b),0) : 0) + 1}`,
    color: ENV_COLORS[seq % ENV_COLORS.length],
    created: Date.now(), last: Date.now()
  };
  if(!save({...data,envSeq:seq+1,envs:[...data.envs,env]}))throw Error('Не удалось сохранить профиль');
  return env;
});
chromeHandle('env:rename', (_e, id, name) => {
  if(storageReadOnly||typeof name!=='string'||!name.trim())return false;
  const env=data.envs.find(x=>x.id===id);if(!env)return false;
  const next={...env,name:name.trim().slice(0,40)};
  return save({...data,envs:data.envs.map(x=>x===env?next:x)})?next:false;
});
chromeHandle('env:touch', (_e, id) => {
  if(storageReadOnly)return false;
  const env=data.envs.find(x=>x.id===id);if(!env)return false;
  return save({...data,envs:data.envs.map(x=>x===env?{...env,last:Date.now()}:x)});
});
chromeHandle('env:remove', async (_e, id) => {
  if (storageReadOnly || typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id) || !data.envs.some(x => x.id === id)) return false;
  const partition = 'persist:ultra-' + id;
  if(retiring.has(partition))return false;
  retiring.add(partition);
  const ses = session.fromPartition(partition);
  try {
    if(!await waitSessionClosed(ses)){retiring.delete(partition);return false;}
    try{store.checkExpected();}catch{retiring.delete(partition);return storageFailure();}
    await clearSession(ses);
  } catch { retiring.delete(partition);return false; }
  // Existing vault entries are independent of this cleanup; never silently
  // delete them or recursively remove an open Chromium profile directory.
  prepared.delete(partition);
  return save({...data,envs:data.envs.filter(x=>x.id!==id)})?true:{cleared:true,saved:false};
});

/* История (только обычный режим) */
chromeHandle('history:add', (_e, url, title) => {
  if(storageReadOnly||!webUrl(url))return false;
  const safeTitle=typeof title==='string'&&title?title.slice(0,8192):null;
  const history=data.history[0]?.url===url
    ? [{...data.history[0],title:safeTitle||data.history[0].title||url},...data.history.slice(1)]
    : [{url,title:safeTitle||url,ts:Date.now()},...data.history].slice(0,2000);
  return save({...data,history});
});
chromeHandle('history:list', (_e, q) => {
  const s = String(q || '').toLowerCase();
  return data.history.filter((x) => !s || x.url.toLowerCase().includes(s) || (x.title || '').toLowerCase().includes(s)).slice(0, 300);
});
chromeHandle('history:clear', () => save({...data,history:[]}));

/* Менеджер паролей: только ручной ввод в доверенном chrome, ОС шифрует секрет. */
let unlockedUntil = 0, failedPins = 0, pinCooldown = 0, vaultRevision=0;
function vaultAvailable(){
  try{return !storageReadOnly&&safeStorage.isEncryptionAvailable()&&(process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text');}
  catch{return false;}
}
const vaultWindow=()=>!!win&&!win.isDestroyed()&&win.isFocused()&&win.isVisible();
const unlocked=()=>vaultAvailable()&&vaultWindow()&&Date.now()<unlockedUntil;
const touchUnlock=()=>{unlockedUntil=Date.now()+10*60*1000;};
const hashPin=(pin,salt)=>crypto.scryptSync(String(pin),Buffer.from(salt,'hex'),32).toString('hex');
const failure=reason=>({ok:false,reason});
// Legacy HTTP origins remain viewable, but never expose embedded credentials
// or a legacy path/query in the list. Malformed entries remain preserved.
const legacyOrigin=raw=>VaultFields.displayText(raw,VaultFields.LIMITS.origin)!==null?webUrl(raw)?.origin||null:null;
const uniqueEntry=(id,revision)=>{
  if(!VaultFields.validId(id)||revision!==vaultRevision)return null;
  const matches=data.vault.items.filter(x=>x.id===id);
  if(matches.length!==1)return null;
  const entry=matches[0];
  return legacyOrigin(entry.origin)!==null&&VaultFields.displayText(entry.username,1024)!==null?entry:null;
};
function manualVaultWrite(mode,id,revision,origin,username,password,confirmed){
  if(confirmed!==true)return failure('confirmation');
  if(!unlocked())return failure('locked');
  const fields=VaultFields.validate(origin,username,password);if(!fields.ok)return fields;
  try{
    const old=mode==='edit'?uniqueEntry(id,revision):null;
    if(mode==='edit'&&!old)return failure('stale');
    if(mode==='add'&&data.vault.items.length>=VaultFields.LIMITS.entries)return failure('capacity');
    const sameIdentity=old&&VaultFields.canonicalOrigin(old.origin)===fields.origin&&old.username===fields.username;
    // Never auto-replace another record. An unchanged legacy identity is still
    // editable by its unique ID, even if another old record happens to match.
    if(!sameIdentity&&data.vault.items.some(x=>x!==old&&VaultFields.canonicalOrigin(x.origin)===fields.origin&&x.username===fields.username))return failure('duplicate');
    if(!unlocked())return failure('locked');
    let encrypted;
    try{encrypted=safeStorage.encryptString(fields.password);}catch{return failure('encryption');}
    if(!Buffer.isBuffer(encrypted)||!encrypted.length||encrypted.length>65536)return failure('encryption');
    const pw=encrypted.toString('base64');
    const newId=old?.id||crypto.randomBytes(16).toString('hex');
    if(!old&&data.vault.items.some(x=>x.id===newId))return failure('storage');
    const item={...(old||{}),id:newId,origin:fields.origin,username:fields.username,pw,ts:Date.now()};
    const items=old?data.vault.items.map(x=>x===old?item:x):[...data.vault.items,item];
    if(!unlocked())return failure('locked');
    if(!save({...data,vault:{...data.vault,items}}))return failure('storage');
    vaultRevision++;return {ok:true};
  }finally{fields.password='';password='';} // Drop references; JS strings cannot be guaranteed zeroized.
}
chromeHandle('vault:status',()=>{
  const ready=unlocked();return {available:vaultAvailable(),hasPin:!!data.pin,unlocked:ready,expiresAt:ready?unlockedUntil:0};
});
chromeHandle('vault:setPin',(_e,pin)=>{
  if(!vaultAvailable()||!vaultWindow()||data.pin||typeof pin!=='string'||pin.length<4||pin.length>128)return false;
  const salt=crypto.randomBytes(16).toString('hex');
  if(!save({...data,pin:{salt,hash:hashPin(pin,salt)}}))return false;
  touchUnlock();return true;
});
chromeHandle('vault:unlock',(_e,pin)=>{
  if(!vaultAvailable()||!vaultWindow()||!data.pin||typeof pin!=='string'||pin.length>128||Date.now()<pinCooldown)return false;
  const a=Buffer.from(hashPin(pin,data.pin.salt),'hex'),b=Buffer.from(data.pin.hash,'hex');
  if(a.length===b.length&&crypto.timingSafeEqual(a,b)){failedPins=0;touchUnlock();return true;}
  if(++failedPins>=5){pinCooldown=Date.now()+60000;failedPins=0;}
  return false;
});
chromeHandle('vault:lock',()=>{unlockedUntil=0;return true;});
chromeHandle('vault:list',()=>{
  if(!unlocked())return null;
  const counts=new Map();
  for(const entry of data.vault.items)if(VaultFields.validId(entry.id))counts.set(entry.id,(counts.get(entry.id)||0)+1);
  return data.vault.items.map(entry=>{
    const origin=legacyOrigin(entry.origin),username=VaultFields.displayText(entry.username,1024);
    const modifiable=counts.get(entry.id)===1&&origin!==null&&username!==null;
    return {id:modifiable?entry.id:null,origin:origin||'',username:username||'',ts:Number.isSafeInteger(entry.ts)?entry.ts:0,revision:vaultRevision,modifiable};
  });
});
chromeHandle('vault:add',(_e,origin,username,password,confirmed)=>manualVaultWrite('add',null,null,origin,username,password,confirmed));
chromeHandle('vault:edit',(_e,id,revision,origin,username,password,confirmed)=>manualVaultWrite('edit',id,revision,origin,username,password,confirmed));
chromeHandle('vault:reveal',(_e,id,revision)=>{
  if(!unlocked())return null;
  const it=uniqueEntry(id,revision);if(!it)return null;
  try{return safeStorage.decryptString(Buffer.from(it.pw,'base64'));}catch{return null;}
});
chromeHandle('vault:remove',(_e,id,revision,confirmed)=>{
  if(confirmed!==true||!unlocked())return false;
  const old=uniqueEntry(id,revision);if(!old)return false;
  if(!save({...data,vault:{...data.vault,items:data.vault.items.filter(x=>x!==old)}}))return false;
  vaultRevision++;return true;
});

/* ------------------------------ запуск ------------------------------ */
app.on('certificate-error', (event, _wc, _url, _error, _cert, callback) => { event.preventDefault(); callback(false); });
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  try{verifyLegacyRoot(profile);}catch{profileStartupBlocked();return;}
  load(); bookmarks.load(); buildMenu(); createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!windowStartupFailed&&process.platform !== 'darwin') app.quit(); });
}
