'use strict';
/* ============ утилиты ============ */
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  mask: '<path d="M3 8c3-2 6-2 9 0 3-2 6-2 9 0v3c0 4-3 7-6 7-2 0-2-2-3-2s-1 2-3 2c-3 0-6-3-6-7z"/><circle cx="8" cy="11.5" r="1.4"/><circle cx="16" cy="11.5" r="1.4"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  download: '<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  reload: '<path d="M20 12a8 8 0 11-2.3-5.7M20 4v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warning: '<path d="M12 3 2 20h20L12 3zM12 9v5M12 17h.01"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'
};
const svg = (n, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const rand = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const host = (u) => { try { return new URL(u).host; } catch { return u; } };

const ENG = {
  google: ['Google', 'https://www.google.com/search?q='],
  ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  yandex: ['Яндекс', 'https://yandex.ru/search/?text='],
  bing: ['Bing', 'https://www.bing.com/search?q=']
};
let storedCfg={};
try { storedCfg=JSON.parse(localStorage.getItem('nova.cfg')||'{}'); } catch { /* restore defaults */ }
const cfg=Object.assign({engine:'google',ultraNewEnv:true,theme:'dark'},storedCfg);
if(!ENG[cfg.engine])cfg.engine='google';
if(!['dark','light','system'].includes(cfg.theme))cfg.theme='dark';
const applyTheme=()=>{const theme=cfg.theme==='system'?(matchMedia('(prefers-color-scheme:light)').matches?'light':'dark'):cfg.theme;document.documentElement.dataset.theme=theme;nova.theme?.(theme).catch(()=>{});};
applyTheme();matchMedia('(prefers-color-scheme:light)').addEventListener('change',()=>{if(cfg.theme==='system')applyTheme();});
const saveCfg = () => localStorage.setItem('nova.cfg', JSON.stringify(cfg));

const MAX_TABS=24;
const S = { tabs: [], active: null, seq: 0, pendingTabs:0, pendingPartitions:new Map(), hydrating:true, sessionReadOnly:false, info: null, incog: null, envs: [], panel: null, dl: new Map(), barTab: null };
const cur = () => S.tabs.find((t) => t.id === S.active) || null;
const startUrl = (mode) => `${S.info.startUrl}?mode=${mode}&se=${cfg.engine}&theme=${document.documentElement.dataset.theme||'dark'}`;
const isStart = (u) => !u || u.startsWith(S.info.startUrl);

function safeWebUrl(raw) {
  if(typeof raw!=='string'||raw.length>8192||raw.includes('\\')||/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(raw)) return null;
  try { const u=new URL(raw); return ['http:','https:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u.href:null; } catch { return null; }
}
function toUrl(t) {
  t = t.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return safeWebUrl(t);
  if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^localhost:\d+/i.test(t) && !/^[\w.-]+\.[\w.-]+:\d+/i.test(t)) return null;
  if (!/\s/.test(t) && /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(t)) return 'https://' + t;
  if (/^localhost(:\d+)?([/?#].*)?$/i.test(t)) return 'http://' + t;
  return ENG[cfg.engine][1] + encodeURIComponent(t);
}

/* ============ мелкие UI-помощники ============ */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

let activeModal=null, vaultEpoch=0;
function modal({ title, text = '', fields = [], ok = 'ОК', cancel = 'Отмена', danger = false, sensitive = false, expires = 0 }) {
  return new Promise((res) => {
    // Resolve the previous modal rather than leaving its awaited action pending.
    activeModal?.close(null);
    const o = $('#overlay'), previous=document.activeElement; o.innerHTML = ''; o.classList.add('on');
    const bg = h('div', 'modal-bg'), m = h('div', 'modal');
    m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','modal-title');
    m.innerHTML = `<h3 id="modal-title">${esc(title)}</h3>${text ? `<p id="modal-description">${esc(text)}</p>` : ''}`;
    if(text)m.setAttribute('aria-describedby','modal-description');
    const inputs = fields.map((f) => {
      const i = h('input', 'field'); i.type = f.type || 'text'; i.placeholder = f.placeholder || ''; i.value = f.value || '';
      i.setAttribute('aria-label',f.label||f.placeholder||title);i.autocomplete = 'off'; m.appendChild(i); return i;
    });
    const act = h('div', 'actions'), c = h('button', 'btn'), k = h('button', 'btn ' + (danger ? 'danger' : 'primary'));
    c.textContent = cancel;k.textContent = ok;
    if (cancel) act.appendChild(c); act.appendChild(k); m.appendChild(act); bg.appendChild(m); o.appendChild(bg);
    const app=$('#app');app.inert=true;
    let closed=false,timer;
    const close = (v) => {
      if(closed)return;closed=true;clearTimeout(timer);if(activeModal?.close===close)activeModal=null;
      inputs.forEach(i=>i.value='');m.textContent='';o.classList.remove('on');o.innerHTML='';app.inert=false;
      if(previous?.isConnected&&!previous.disabled)previous.focus();res(v);
    };
    activeModal={close,sensitive};
    if(expires>0)timer=setTimeout(()=>close(null),expires);
    c.onclick = () => close(null);
    k.onclick = () => close(inputs.length ? inputs.map((i) => i.value) : true);
    bg.onmousedown = (e) => { if (e.target === bg) close(null); };
    m.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault();close(null);return; }
      if (e.key === 'Enter' && inputs.includes(e.target) && !danger) { e.preventDefault();k.click();return; }
      if(e.key==='Tab'){
        const focusable=[...inputs,...(cancel?[c]:[]),k],index=focusable.indexOf(document.activeElement);
        if(e.shiftKey&&index<=0){e.preventDefault();focusable.at(-1).focus();}
        else if(!e.shiftKey&&(index<0||index===focusable.length-1)){e.preventDefault();focusable[0].focus();}
      }
    };
    // Never prime an irreversible action with the default Enter key.
    (danger&&cancel?c:inputs[0]||k).focus();
  });
}

function popupMenu(anchor, items) {
  if(activeModal)return;
  const o = $('#overlay'); o.innerHTML = ''; o.classList.add('on');
  const bg = h('div', 'modal-bg'); bg.style.background = 'transparent'; bg.style.alignItems = 'flex-start'; bg.style.justifyContent = 'flex-start';
  const m = h('div', 'menu'); const r = anchor.getBoundingClientRect();
  m.setAttribute('role','menu');anchor.setAttribute('aria-expanded','true');
  m.style.top = r.bottom + 6 + 'px'; m.style.left = Math.max(8, Math.min(r.left, innerWidth - 272)) + 'px';
  const close = () => { o.classList.remove('on'); o.innerHTML = '';anchor.setAttribute('aria-expanded','false');anchor.focus(); };
  for (const it of items) {
    if(!it){m.appendChild(h('hr'));continue;}
    const b = h('button', '', `${svg(it.icon, 16)}<span>${esc(it.label)}</span>`);
    b.setAttribute('role','menuitem');
    b.onclick = () => { close(); it.fn(); }; m.appendChild(b);
  }
  bg.onmousedown = (e) => { if (e.target === bg) close(); };
  bg.onkeydown = (e) => {
    if(e.key==='Escape'){e.preventDefault();close();}
    if(e.key==='Tab'){close();return;}
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
      e.preventDefault();const buttons=[...m.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
      buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
    }
  };
  bg.appendChild(m); o.appendChild(bg); m.firstChild && m.firstChild.focus();
}

function showBar(t, html, actions) {
  const b = $('#infobar'); b.innerHTML = `<span class="msg">${html}</span>`;
  for (const a of actions) {
    const x = h('button', 'btn' + (a.primary ? ' primary' : '')); x.textContent = a.label;
    x.onclick = () => { hideBar(); if (a.fn) a.fn(); }; b.appendChild(x);
  }
  b.hidden = false; S.barTab = t.id;
}
function hideBar() { $('#infobar').hidden = true; S.barTab = null; }

/* ============ вкладки ============ */
async function refreshEnvs() { S.envs = await nova.envs.list(); }

async function openTab(o = {}) {
  if(S.tabs.length+S.pendingTabs>=MAX_TABS){toast('Закройте одну из вкладок (максимум 24)');return null;}
  S.pendingTabs++;let partition;
  try {
  const mode = ['normal','incognito','ultra'].includes(o.mode)?o.mode:'normal';
  let env = o.env || null;
  if (mode === 'normal') partition = 'persist:nova-main';
  else if (mode === 'incognito') { if (!S.incog) S.incog = 'nova-incog-' + rand(); partition = S.incog; }
  else {
    if (!env) { env = await nova.envs.create(); await refreshEnvs(); }
    partition = 'persist:ultra-' + env.id; nova.envs.touch(env.id);
  }
  S.pendingPartitions.set(partition,(S.pendingPartitions.get(partition)||0)+1);
  await nova.prepare(partition, mode);
  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition);
  const initial = o.url ? safeWebUrl(o.url) : null;
  wv.setAttribute('src', initial || startUrl(mode));
  const t = { id: ++S.seq, mode, env, partition, wv, title: '', url: initial || '', committedUrl:'', failed:false, loading: false, ready: false, wcId: null, fav: null };
  bindWebview(t);
  $('#views').appendChild(wv);
  const at = o.after ? S.tabs.indexOf(o.after) : -1;
  if (at >= 0) S.tabs.splice(at + 1, 0, t); else S.tabs.push(t);
  if (o.activate !== false) activate(t.id); else renderTabs();
  persist();
  return t;
  } catch { toast('Не удалось создать вкладку'); return null; } finally {
    S.pendingTabs--;
    if(partition){
      const remain=(S.pendingPartitions.get(partition)||1)-1;
      if(remain>0)S.pendingPartitions.set(partition,remain);else S.pendingPartitions.delete(partition);
      if(partition===S.incog)void retireIncognito(partition);
    }
  }
}

function bindWebview(t) {
  const wv = t.wv, on = (ev, fn) => wv.addEventListener(ev, fn);
  on('dom-ready', () => { t.ready = true; try { t.wcId = wv.getWebContentsId(); } catch { /* ignore */ } if (t.id === S.active) updateNav(); });
  on('did-start-loading', () => { t.loading = true; t.failed=false; renderTabs(); if (t.id === S.active) updateNav(); });
  on('did-stop-loading', () => { t.loading = false; renderTabs(); if (t.id === S.active) updateNav(); });
  on('page-title-updated', (e) => {
    t.title = e.title; renderTabs();
    if (t.mode === 'normal' && !isStart(t.url)) nova.history.add(t.url, t.title);
  });
  const nav = (e) => {
    if (e.isMainFrame === false) return;
    t.url = e.url;t.committedUrl=e.url;t.failed=false;
    if (t.id === S.active) { setAddr(t); updateNav(); }
    persist();
    if (t.mode === 'normal' && !isStart(e.url)) nova.history.add(e.url, t.title || e.url);
  };
  on('did-navigate', nav); on('did-navigate-in-page', nav);
  // Do not fetch a site's remote favicon from the privileged chrome session.
  on('did-fail-load', (e) => { if(e.isMainFrame&&e.errorCode!==-3){t.failed=true;if(t.id===S.active){updateSiteState(t);toast('Не удалось загрузить страницу: '+e.errorDescription);}} });

}

function activate(id) {
  S.active = id;
  for (const t of S.tabs) t.wv.classList.toggle('active', t.id === id);
  const t = cur();
  if (S.barTab !== id) hideBar();
  setAddr(t); updateBadge(t); updateNav(); renderTabs(); persist();
  if (t && isStart(t.url)) { try { t.wv.focus(); } catch { /* ignore */ } }
}

async function retireIncognito(partition){
  if(!partition||S.incog!==partition||S.pendingPartitions.get(partition)||S.tabs.some(t=>t.partition===partition))return;
  S.incog=null; // stop allocating this partition before awaiting native clear
  try { if(!await nova.incogReset(partition))toast('Не удалось подтвердить очистку временной сессии'); }
  catch { toast('Очистка временной сессии не подтверждена'); }
}

async function closeTab(id) {
  const i = S.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const t = S.tabs[i];
  S.tabs.splice(i, 1); t.wv.remove();
  if(t.mode==='incognito')void retireIncognito(t.partition);
  if (!S.tabs.length) await openTab();
  else if (S.active === id) activate(S.tabs[Math.min(i, S.tabs.length - 1)].id);
  else renderTabs();
  persist();
}

function renderTabs() {
  const box=$('#tabs'),focused=document.activeElement,focusId=focused?.closest?.('.tab')?.dataset.id,focusClose=focused?.classList?.contains('tx');
  const current=new Set(S.tabs.map(t=>String(t.id)));
  for(const node of [...box.children])if(!current.has(node.dataset.id))node.remove();
  for(const t of S.tabs){
    const id=String(t.id);let e=[...box.children].find(n=>n.dataset.id===id);
    if(!e){
      e=h('div','tab');e.dataset.id=id;e.setAttribute('role','tab');
      const ti=h('span','ti'),tt=h('span','tt'),x=h('button','tx',svg('close',12));
      x.onclick=ev=>{ev.stopPropagation();closeTab(t.id);};e.append(ti,tt,x);
      e.onclick=()=>activate(t.id);e.onauxclick=ev=>{if(ev.button===1)closeTab(t.id);};
      e.onkeydown=ev=>{
        if(ev.target!==e)return;
        if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();activate(t.id);}
        else if(['ArrowLeft','ArrowRight','Home','End'].includes(ev.key)){
          ev.preventDefault();const i=S.tabs.indexOf(t),next=ev.key==='Home'?0:ev.key==='End'?S.tabs.length-1:(i+(ev.key==='ArrowRight'?1:-1)+S.tabs.length)%S.tabs.length;
          activate(S.tabs[next].id);box.querySelector('[data-id="'+S.tabs[next].id+'"]')?.focus();
        }else if(ev.key==='Delete'){ev.preventDefault();closeTab(t.id);}
      };
      box.appendChild(e);
    }
    const selected=t.id===S.active,title=t.title||(isStart(t.url)?'Новая вкладка':t.url||'Загрузка…');
    e.className='tab '+t.mode+(selected?' active':'');if(t.mode==='ultra'&&/^#[0-9a-f]{6}$/i.test(t.env?.color||''))e.style.setProperty('--tc',t.env.color);
    e.setAttribute('aria-selected',String(selected));e.tabIndex=selected?0:-1;
    e.title=(t.mode==='ultra'?'Ultra · '+t.env.name:t.mode==='incognito'?'Инкогнито':'')+' '+title;
    const icon=t.loading?'<div class="spin"></div>':svg(t.mode==='normal'?'globe':t.mode==='ultra'?'bolt':'mask',16);
    if(e.firstChild.dataset.icon!==icon){e.firstChild.innerHTML=icon;e.firstChild.dataset.icon=icon;}
    e.children[1].textContent=title;e.lastChild.setAttribute('aria-label','Закрыть '+title);
    e.lastChild.tabIndex=selected?0:-1;
    // Keep the existing DOM order/focus rather than rebuilding the entire strip.
    const expected=box.children[S.tabs.indexOf(t)];if(expected!==e)box.insertBefore(e,expected||null);
  }
  $('#newtab').disabled=S.tabs.length>=MAX_TABS;
  const active=box.querySelector('.active');if(box.dataset.active!==String(S.active)){box.dataset.active=String(S.active);active?.scrollIntoView({block:'nearest',inline:'nearest'});}
  if(focusId&&document.activeElement===document.body){const el=box.querySelector('[data-id="'+focusId+'"]');(focusClose?el?.lastChild:el)?.focus();}
}

function setAddr(t) {
  const a = $('#addr');
  updateSiteState(t);
  if (document.activeElement === a) return;
  a.value = t && !isStart(t.url) ? t.url : '';
}

function updateSiteState(t){
  const b=$('#siteinfo'),label=$('#site-label'),u=t&&!isStart(t.committedUrl)?safeWebUrl(t.committedUrl):null;
  b.classList.remove('safe','insecure');label.textContent='';
  if(t?.failed){b.innerHTML=svg('warning',16);b.classList.add('insecure');b.title='Ошибка загрузки: соединение не подтверждено';}
  else if(t?.loading){b.innerHTML=svg('globe',16);b.title='Загрузка: соединение ещё не подтверждено';}
  else if(!u){b.innerHTML=svg('globe',16);b.title='Локальная стартовая страница';}
  else {const https=new URL(u).protocol==='https:';b.innerHTML=svg(https?'lock':'warning',16);b.classList.add(https?'safe':'insecure');
    b.title=https?'HTTPS — зашифрованное соединение':'HTTP — соединение не зашифровано';if(!https)label.textContent='HTTP';}
  b.setAttribute('aria-label',b.title);
}
function updateBadge(t) {
  const b = $('#badge');
  b.hidden = !t || t.mode === 'normal'; b.classList.remove('clickable');
  if (b.hidden) return;
  if (t.mode === 'incognito') { b.textContent = 'Инкогнито'; b.style.setProperty('--bc', 'var(--incog)'); b.title = 'Локальная временная сессия; не скрывает сетевую активность'; }
  else { b.textContent = 'Ultra · ' + t.env.name; b.style.setProperty('--bc', t.env.color); b.title = 'Изолированная среда. Нажмите, чтобы открыть список сред'; b.classList.add('clickable'); }
}

function updateNav() {
  const t = cur(); let back = false, fwd = false, loading = false;
  if (t) {
    loading = t.loading;
    if (t.ready) { try { back = t.wv.canGoBack(); fwd = t.wv.canGoForward(); } catch { /* ignore */ } }
  }
  $('#back').disabled = !back; $('#fwd').disabled = !fwd;
  $('#reload').innerHTML = svg(loading ? 'close' : 'reload');
  $('#reload').title = loading ? 'Остановить' : 'Обновить (Ctrl+R)';
  $('#reload').setAttribute('aria-label',$('#reload').title);updateSiteState(t);
}

function navigate(u, home = false) {
  const t = cur(); if (!t) return;
  u = home ? startUrl(t.mode) : safeWebUrl(u); if (!u) return;
  try { t.wv.loadURL(u).catch(() => {}); } catch { t.wv.setAttribute('src', u); }
}
function refreshLocalStarts(){
  for(const t of S.tabs)if(t.ready&&!t.loading&&isStart(t.url)&&isStart(t.committedUrl))t.wv.loadURL(startUrl(t.mode)).catch(()=>{});
}
function navigateOrNew(u) {
  const t = cur();
  if (t && t.mode === 'normal') navigate(u); else openTab({ mode: 'normal', url: u });
}

function persist() {
  if (!S.info || S.hydrating || S.sessionReadOnly) return false;
  const keep = S.tabs.filter((t) => t.mode !== 'incognito');
  const a = cur();
  try {
    localStorage.setItem('nova.session', JSON.stringify({
      list: keep.map(t => ({mode:t.mode,env:t.env&&t.env.id,url:isStart(t.url)?null:safeWebUrl(t.url)})),
      active:a?Math.max(0,keep.indexOf(a)):0
    }));
    return true;
  }catch{S.sessionReadOnly=true;toast('Не удалось сохранить список вкладок. Исходная сессия не изменена.');return false;}
}

/* ============ пароли ============ */
async function ensureUnlocked() {
  const epoch=vaultEpoch;
  const stillHere=()=>epoch===vaultEpoch&&S.panel==='vault'&&!document.hidden&&document.hasFocus();
  const finishUnlock=async(ok)=>{if(!stillHere()){await nova.vault.lock();return false;}return ok;};
  const st = await nova.vault.status();if(!stillHere())return false;
  if (!st.available) { toast('Защищённое хранилище системы недоступно'); return false; }
  if (st.unlocked) return true;
  if (!st.hasPin) {
    const r = await modal({ title: 'Создайте PIN', text: 'PIN ограничивает доступ в интерфейсе. Минимум 4 символа.', sensitive:true, fields: [{ type: 'password', placeholder: 'PIN' }, { type: 'password', placeholder: 'Повторите PIN' }], ok: 'Создать' });
    if (!r) return false;
    if (r[0] !== r[1] || r[0].length < 4) { toast('PIN не совпал или короче 4 символов'); return false; }
    if(!stillHere())return false;return finishUnlock(await nova.vault.setPin(r[0]));
  }
  for (let i = 0; i < 3; i++) {
    const r = await modal({ title: 'Введите PIN', sensitive:true, fields: [{ type: 'password', placeholder: 'PIN' }], ok: 'Разблокировать' });
    if (!r) return false;
    if(!stillHere())return false;if(await finishUnlock(await nova.vault.unlock(r[0])))return true;if(!stillHere())return false;
    toast('Неверный PIN');
  }
  return false;
}

/* ============ панели ============ */
const panels = {};
function closePanel(){if(S.panel==='vault'){vaultEpoch++;if(activeModal?.sensitive)activeModal.close(null);void nova.vault.lock().catch(()=>{});}S.panel=null;$('#panel').hidden=true;markSide();}
function panelHeader(title){return '<div class="panel-head"><h2>'+esc(title)+'</h2><button class="icon-btn panel-close" aria-label="Закрыть панель" title="Закрыть">'+svg('close',18)+'</button></div>';}
function showPanel(name) {
  const p = $('#panel');if(!panels[name])return;
  if (S.panel === name) { closePanel();return; }
  if(S.panel==='vault')closePanel();
  S.panel = name; p.hidden = false; markSide(); panels[name](p);
}
function markSide() { document.querySelectorAll('#side [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === S.panel)); }
const rerender = () => { if (S.panel) panels[S.panel]($('#panel')); };
$('#panel').addEventListener('click',e=>{if(e.target.closest('.panel-close'))closePanel();});

panels.history = async (p) => {
  p.innerHTML = `${panelHeader("История")}<p class="sub">Сохраняется только в обычном режиме.</p>
    <input class="field" id="hq" placeholder="Поиск по истории" aria-label="Поиск по истории"><div id="hl"></div>
    <button class="btn danger" id="hclr">Очистить историю</button>`;
  let request=0;
  const load = async () => {
    const input=$('#hq',p),l=$('#hl',p),seq=++request;if(!input||!l)return;const items=await nova.history.list(input.value);if(seq!==request||S.panel!=='history'||!input.isConnected||!l.isConnected)return;l.textContent='';
    if (!items.length) l.innerHTML = '<div class="empty-state">История пока пуста</div>';
    for (const it of items) {
      const r = h('div', 'row link', `<div class="grow"><div class="t1">${esc(it.title)}</div><div class="t2">${esc(it.url)}</div></div>`);
      r.tabIndex=0;r.setAttribute('role','button');r.onclick=()=>{closePanel();navigateOrNew(it.url);};r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();r.click();}};l.appendChild(r);
    }
  };
  $('#hq', p).oninput = load;
  $('#hclr', p).onclick = async () => { if (await modal({ title: 'Очистить историю?', ok: 'Очистить', danger: true })) { if(await nova.history.clear())load();else toast('Не удалось сохранить изменение истории'); } };
  load();
};

panels.downloads = (p) => {
  if(!$('#dl',p))p.innerHTML = panelHeader('Загрузки')+'<p class="sub">Обычные HTTPS-загрузки требуют выбора файла. В приватных вкладках загрузки отключены.</p><div id="dl"></div>';
  const l = $('#dl', p);l.textContent='';
  if (!S.dl.size) l.innerHTML = '<div class="empty-state">Загрузок пока нет</div>';
  for (const d of [...S.dl.values()].reverse()) {
    const pct = d.total>0 ? Math.max(0,Math.min(100,Math.round((d.received/d.total)*100))) : 0;
    const st = d.state === 'completed' ? 'Готово' : d.state === 'progressing' ? (d.total>0?`${pct}%`:'Загрузка…') : d.state === 'interrupted' ? 'Прервано' : 'Отменено';
    l.appendChild(h('div', 'row', `<div class="grow"><div class="t1">${esc(d.name)}</div><div class="t2">${st}</div>${d.state === 'progressing' ? `<div class="bar${d.total>0?'':' indeterminate'}" role="progressbar" aria-label="Ход загрузки"${d.total>0?` aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"`:''}><i style="width:${d.total>0?pct:35}%"></i></div>` : ''}</div>`));
  }
};

panels.envs = async (p) => {
  await refreshEnvs();if(S.panel!=='envs')return;
  p.innerHTML = `${panelHeader('Профили Ultra')}<p class="sub">Каждая среда хранит свои cookie, входы и данные сайтов отдельно. Закрытие вкладки не удаляет среду; входы зависят от сроков cookie сайта. Удалить среду полностью можно здесь.</p>
    <button class="btn primary" id="envnew" style="margin-bottom:12px">Новая среда</button><div id="el"></div>`;
  $('#envnew', p).onclick = () => openTab({ mode: 'ultra' }).then(rerender);
  const l = $('#el', p);
  if (!S.envs.length) l.innerHTML = '<p class="sub">Пока нет сред. Откройте вкладку Ultra Incognito.</p>';
  for (const env of S.envs) {
    const open = S.tabs.filter((t) => t.env && t.env.id === env.id).length;
    const r = h('div', 'row');
    r.innerHTML = `<span class="dot"></span><div class="grow"><div class="t1">${esc(env.name)}</div><div class="t2">${open ? `Открыта вкладок: ${open}` : 'Закрыта, данные сохранены'}</div></div>`;
    const dot=r.querySelector('.dot');if(/^#[0-9a-f]{6}$/i.test(env.color||''))dot.style.setProperty('--c',env.color);
    const a = h('div', 'actions');
    const ob = h('button', 'btn', 'Открыть'); ob.onclick = () => { const ex = S.tabs.find((t) => t.env && t.env.id === env.id); if (ex) activate(ex.id); else openTab({ mode: 'ultra', env }); rerender(); };
    const rb = h('button', 'icon-btn', '✎'); rb.title = 'Переименовать';
    rb.onclick = async () => { const v = await modal({ title: 'Название среды', fields: [{ value: env.name }] }); if (v && v[0].trim()) { const changed=await nova.envs.rename(env.id,v[0]);if(!changed){toast('Не удалось сохранить имя среды');return;} await refreshEnvs(); S.tabs.forEach((t) => { if (t.env && t.env.id === env.id) t.env.name=changed.name; }); renderTabs(); updateBadge(cur()); rerender(); } };
    const db = h('button', 'icon-btn', svg('trash', 16)); db.title = 'Удалить среду полностью';
    db.onclick = async () => {
      if (!(await modal({ title: `Удалить «${env.name}»?`, text: 'Будут очищены cookie, входы и данные сайтов этой среды. Сохранённые записи менеджера паролей останутся. Это нельзя отменить.', ok: 'Удалить', danger: true }))) return;
      for (const t of S.tabs.filter((x) => x.env && x.env.id === env.id)) await closeTab(t.id);
      const result=await nova.envs.remove(env.id);
      if(result===true){await refreshEnvs();toast('Данные среды очищены');}
      else if(result?.cleared)toast('Данные сайтов очищены, но удаление профиля не сохранено. Запись отключена.');
      else toast('Не удалось очистить среду. Повторите после закрытия её вкладок.');
      rerender();
    };
    a.append(ob, rb, db); r.appendChild(a); l.appendChild(r);
  }
};

panels.vault = async (p) => {
  const epoch=vaultEpoch,st=await nova.vault.status();if(epoch!==vaultEpoch||S.panel!=='vault')return;
  p.innerHTML = panelHeader('Сохранённые пароли')+'<p class="sub">Существующие записи сохранены. Автосохранение и автозаполнение отключены до внедрения безопасного выбора вкладки и профиля. PIN ограничивает доступ в интерфейсе; шифрование зависит от хранилища ОС.</p><div id="vb"></div>';
  const b = $('#vb', p);
  if (!st.available) { b.innerHTML = '<p class="sub">Защищённое хранилище системы недоступно на этом устройстве.</p>'; return; }
  if (!st.unlocked) {
    const btn = h('button', 'btn primary'); btn.textContent = st.hasPin ? 'Разблокировать' : 'Создать PIN';
    btn.onclick = async () => { if (await ensureUnlocked()) rerender(); }; b.appendChild(btn); return;
  }
  const lock = h('button', 'btn'); lock.textContent = 'Заблокировать'; lock.style.marginBottom = '12px';
  lock.onclick = async () => { vaultEpoch++;if(activeModal?.sensitive)activeModal.close(null);await nova.vault.lock();rerender(); }; b.appendChild(lock);
  const items = (await nova.vault.list()) || [];if(epoch!==vaultEpoch||S.panel!=='vault'||!b.isConnected)return;
  if (!items.length) b.appendChild(h('p', 'sub', 'Сохранённых паролей нет.'));
  for (const it of items) {
    const r = h('div', 'row', `<div class="grow"><div class="t1">${esc(host(it.origin))}</div><div class="t2">${esc(it.username || 'без имени')}</div></div>`);
    const a = h('div', 'actions');
    const sb = h('button', 'btn', 'Показать');
    sb.onclick = async () => {
      const epoch=vaultEpoch;const pw=await nova.vault.reveal(it.id);
      if(pw==null||epoch!==vaultEpoch||S.panel!=='vault'||document.hidden||!document.hasFocus())return;
      modal({title:host(it.origin),text:`${it.username||''}\n${pw}`,ok:'Закрыть',cancel:'',sensitive:true,expires:15000});
    };
    const db = h('button', 'icon-btn', svg('trash', 16)); db.title = 'Удалить';
    db.onclick = async () => { if (await modal({ title: 'Удалить пароль?', ok: 'Удалить', danger: true })) { if(await nova.vault.remove(it.id))rerender();else toast('Не удалось сохранить изменение'); } };
    a.append(sb, db); r.appendChild(a); b.appendChild(r);
  }
};

panels.settings = (p) => {
  p.innerHTML = `${panelHeader('Настройки')}<p class="sub">TimurBrowser ${esc(S.info.version)}</p>
    <h3>Внешний вид</h3><label for="theme">Тема браузера</label>
    <select class="field" id="theme" style="margin-top:6px">${[['system','Как в системе'],['dark','Тёмная'],['light','Светлая']].map(([k,v])=>`<option value="${k}"${cfg.theme===k?' selected':''}>${v}</option>`).join('')}</select>
    ${S.sessionReadOnly?'<h3>Восстановление вкладок</h3><p class="sub">Исходная сессия не перезаписывается автоматически.</p><button class="btn" id="session-replace">Сохранить текущие вкладки вместо старых</button>':''}
    <h3>Поиск и профили</h3>
    <label for="se">Поисковая система</label>
    <select class="field" id="se" style="margin-top:6px">${Object.entries(ENG).map(([k, v]) => `<option value="${k}"${k === cfg.engine ? ' selected' : ''}>${v[0]}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="une"${cfg.ultraNewEnv ? ' checked' : ''}><span>Ссылки из вкладки Ultra открывать в новой изолированной среде. Касается явно выбранных ссылок. Сайтовые всплывающие окна временно заблокированы; вход через них может не работать.</span></label>
    <p class="sub">Горячие клавиши: Ctrl+T новая вкладка, Ctrl+Shift+N инкогнито, Ctrl+Shift+U Ultra, Ctrl+W закрыть, Ctrl+L адрес, F12 инструменты.</p>`;
  const recovery=$('#session-replace',p);if(recovery)recovery.onclick=async()=>{if(!await modal({title:'Заменить старую сессию?',text:'Список старых вкладок будет заменён текущими. Данные сайтов, история и пароли не очищаются.',ok:'Заменить',danger:true}))return;S.sessionReadOnly=false;if(persist())toast('Текущая сессия сохранена');rerender();};
  $('#theme',p).onchange=e=>{cfg.theme=e.target.value;applyTheme();saveCfg();refreshLocalStarts();};
  $('#se', p).onchange = (e) => { cfg.engine = e.target.value; saveCfg();refreshLocalStarts(); };
  $('#une', p).onchange = (e) => { cfg.ultraNewEnv = e.target.checked; saveCfg(); };
};

/* ============ команды и события ============ */
const newMenu = (anchor) => popupMenu(anchor, [
  { icon: 'plus', label: 'Новая вкладка', fn: () => openTab() },
  { icon: 'mask', label: 'Инкогнито', fn: () => openTab({ mode: 'incognito' }) },
  { icon: 'bolt', label: 'Ultra Incognito (новая среда)', fn: () => openTab({ mode: 'ultra' }) }
]);

function cmd(c) {
  if(activeModal)return;
  const t = cur(), i = S.tabs.indexOf(t);
  switch (c) {
    case 'newtab': openTab(); break;
    case 'newincog': openTab({ mode: 'incognito' }); break;
    case 'newultra': openTab({ mode: 'ultra' }); break;
    case 'close': if (t) closeTab(t.id); break;
    case 'next': if (S.tabs.length) activate(S.tabs[(i + 1) % S.tabs.length].id); break;
    case 'prev': if (S.tabs.length) activate(S.tabs[(i - 1 + S.tabs.length) % S.tabs.length].id); break;
    case 'addr': $('#addr').focus(); break;
    case 'reload': if (t && t.ready) t.wv.reload(); break;
    case 'back': if (t && t.ready && t.wv.canGoBack()) t.wv.goBack(); break;
    case 'forward': if (t && t.ready && t.wv.canGoForward()) t.wv.goForward(); break;
    case 'devtools': if (t && t.ready) t.wv.openDevTools(); break;
  }
}

async function init() {
  S.info = await nova.info();
  await refreshEnvs();
  if(S.info.storageReadOnly)toast('Не удалось проверить локальное хранилище. Автоматическая запись отключена.');

  $('#newtab').innerHTML = svg('plus'); $('#newmenu').innerHTML = svg('chev', 14);
  $('#back').innerHTML = svg('back'); $('#fwd').innerHTML = svg('fwd'); $('#reload').innerHTML = svg('reload'); $('#keybtn').innerHTML = svg('lock');

  $('#homebtn').innerHTML=svg('home');$('#downloadbtn').innerHTML=svg('download');$('#mainmenu').innerHTML=svg('menu');
  $('#siteinfo').innerHTML=svg('globe');
  $('#homebtn').onclick=()=>{const t=cur();if(t)navigate(startUrl(t.mode),true);};
  $('#downloadbtn').onclick=()=>showPanel('downloads');
  $('#mainmenu').onclick=()=>popupMenu($('#mainmenu'),[
    {icon:'plus',label:'Новая вкладка',fn:()=>openTab()},
    {icon:'mask',label:'Инкогнито',fn:()=>openTab({mode:'incognito'})},
    {icon:'bolt',label:'Новый профиль Ultra',fn:()=>openTab({mode:'ultra'})},null,
    {icon:'home',label:'Домашняя страница',fn:()=>{const t=cur();if(t){closePanel();navigate(startUrl(t.mode),true);}}},
    {icon:'clock',label:'История',fn:()=>showPanel('history')},
    {icon:'download',label:'Загрузки',fn:()=>showPanel('downloads')},
    {icon:'layers',label:'Профили Ultra',fn:()=>showPanel('envs')},
    {icon:'lock',label:'Сохранённые пароли',fn:()=>showPanel('vault')},null,
    {icon:'gear',label:'Настройки',fn:()=>showPanel('settings')}
  ]);
  $('#siteinfo').onclick=()=>{
    const t=cur(),u=t&&!t.loading&&!t.failed&&!isStart(t.committedUrl)?safeWebUrl(t.committedUrl):null;
    const text=t?.failed||t?.loading?'Соединение с сайтом ещё не подтверждено.':u?(new URL(u).protocol==='https:'?'HTTPS шифрует соединение, но не гарантирует, что сайт безопасен.':'HTTP не шифрует данные. Не вводите пароли или платёжные данные.')+'\n'+new URL(u).origin:'Стартовая страница хранится локально. Запрос отправляется выбранной поисковой системе только после ввода.';
    modal({title:'Сведения о странице',text,ok:'Закрыть',cancel:''});
  };
  const hideSensitive=()=>{vaultEpoch++;if(activeModal?.sensitive)activeModal.close(null);if(S.panel==='vault')closePanel();else void nova.vault.lock().catch(()=>{});};
  window.addEventListener('blur',hideSensitive);document.addEventListener('visibilitychange',()=>{if(document.hidden)hideSensitive();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&S.panel&&!$('#overlay').classList.contains('on'))closePanel();});

  $('#newtab').onclick = () => openTab();
  $('#newtab').oncontextmenu = (e) => { e.preventDefault(); newMenu($('#newtab')); };
  $('#newmenu').onclick = () => newMenu($('#newtab'));
  $('#back').onclick = () => cmd('back'); $('#fwd').onclick = () => cmd('forward');
  $('#reload').onclick = () => { const t = cur(); if (!t) return; if (t.loading) t.wv.stop(); else cmd('reload'); };
  $('#keybtn').onclick = () => showPanel('vault');
  $('#badge').onclick = () => { const t = cur(); if (t && t.mode === 'ultra') showPanel('envs'); };
  const addr = $('#addr');
  addr.onfocus = () => addr.select();
  addr.onkeydown = (e) => {
    if (e.key === 'Enter') { const u = toUrl(addr.value); addr.blur(); if (u) navigate(u); }
    else if (e.key === 'Escape') { addr.blur(); setAddr(cur()); }
  };
  addr.onblur = () => setAddr(cur());

  nova.on('cmd', cmd);
  nova.on('storage:error',()=>{S.info.storageReadOnly=true;toast('Не удалось подтвердить сохранение локальных данных. Запись отключена.');});
  nova.on('open-tab', ({ wcId, url }) => {
    if(activeModal)return;
    url = safeWebUrl(url);
    const src = S.tabs.find((t) => t.wcId === wcId);
    if (!src || !url) return;
    if (src && src.mode === 'ultra') openTab({ mode: 'ultra', env: cfg.ultraNewEnv ? null : src.env, url, after: src });
    else openTab({ mode: src.mode, url, after: src });
  });
  nova.on('download', (d) => {
    S.dl.set(d.id, d);
    if (d.state === 'completed') toast('Загружено: ' + d.name);
    if (S.panel === 'downloads') panels.downloads($('#panel'));
  });

  const envMap = new Map(S.envs.map(e=>[e.id,e]));
  let checkpoint;
  try{checkpoint=TimurCheckpoint.decode(localStorage.getItem('nova.session'),new Set(envMap.keys()),MAX_TABS,safeWebUrl);}
  catch{checkpoint={entries:[],active:0,writable:false};}
  const opened=[];
  for(const it of checkpoint.entries){
    const t=await openTab({mode:it.mode,env:envMap.get(it.env)||null,url:it.url,activate:false});
    if(t)opened.push({source:it.source,t});else checkpoint.writable=false;
  }
  if(!opened.length)await openTab();
  else activate((opened.find(x=>x.source===checkpoint.active)||opened[0]).t.id);
  S.sessionReadOnly=!checkpoint.writable;
  S.hydrating=false;
  if(S.sessionReadOnly)toast('Восстановлены доступные вкладки. Исходная сессия сохранена; заменить её можно в настройках.');
  else persist();

}

init();
