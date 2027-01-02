'use strict';
/* ============ утилиты ============ */
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = {
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  reopen: '<path d="M4 10V4m0 6h6M4 10a8 8 0 1 1-1 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.3"/><path d="m15 15 5 5"/>',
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
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warning: '<path d="M12 3 2 20h20L12 3zM12 9v5M12 17h.01"/>',
  edit: '<path d="M4 20l4.8-1 11-11a1.8 1.8 0 0 0 0-2.6l-1.6-1.6a1.8 1.8 0 0 0-2.6 0l-11 11L4 20zM14 6l4 4"/>',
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
cfg.theme=TimurThemes.preference(cfg.theme);
const systemLight=matchMedia('(prefers-color-scheme:light)');
const applyTheme=()=>{const theme=TimurThemes.resolved(cfg.theme,systemLight.matches);TimurThemes.apply(document.documentElement,theme);void Promise.resolve(nova.theme?.(theme)).catch(()=>{});};
applyTheme();systemLight.addEventListener('change',()=>{if(cfg.theme==='system'){applyTheme();if(S.info)refreshLocalStarts();}});
const saveCfg = () => localStorage.setItem('nova.cfg', JSON.stringify(cfg));
// Commit search and link-scope preferences only after storage accepts the
// complete replacement. An unavailable store must not change live behavior.
function savePreference(key,value){
  if(key==='engine' ? !Object.hasOwn(ENG,value) : key!=='ultraNewEnv'||typeof value!=='boolean')return false;
  if(cfg[key]===value)return true;
  try{localStorage.setItem('nova.cfg',JSON.stringify({...cfg,[key]:value}));}catch{return false;}
  cfg[key]=value;return true;
}

const MAX_TABS=24,MAX_CLOSED_TABS=10;
// Memory of explicitly closed ordinary pages only. Never serialize or send
// this stack to main/guest processes; opening a page is a new user navigation.
const closedOrdinary=[];let reopening=false,reopenContextEpoch=0,retryFocusEpoch=0,emptyRecoveryEpoch=0;
function rememberClosed(t){
  if(S.hydrating||t.mode!=='normal'||!t.ready||t.mainPending||t.failed||isStart(t.committedUrl))return;
  const url=safeWebUrl(t.committedUrl);if(!url)return;
  closedOrdinary.push({url});
  if(closedOrdinary.length>MAX_CLOSED_TABS)closedOrdinary.shift();
}
async function reopenClosed(){
  if(activeModal||$('#overlay').classList.contains('on')||reopening||S.hydrating)return;
  const entry=closedOrdinary.at(-1);
  if(!entry){toast('Нет закрытых обычных вкладок');return;}
  if(S.tabs.length+S.pendingTabs>=MAX_TABS){toast('Закройте одну из вкладок (максимум 24)');return;}
  const url=safeWebUrl(entry.url);if(!url)return;
  reopening=true;
  const source=cur(),epoch=reopenContextEpoch;
  const stillHere=()=>!activeModal&&!$('#overlay').classList.contains('on')&&!document.hidden&&cur()===source&&reopenContextEpoch===epoch&&closedOrdinary.includes(entry);
  try{
    const t=await openTab({mode:'normal',url,after:source,beforeCreate:stillHere});
    if(!t)return;
    const index=closedOrdinary.indexOf(entry);if(index>=0)closedOrdinary.splice(index,1);
    if(cur()===t)$('#tabs .tab.active')?.focus();
  }finally{reopening=false;}
}

const S = { tabs: [], active: null, seq: 0, pendingTabs:0, pendingPartitions:new Map(), hydrating:true, sessionReadOnly:false, info: null, incog: null, envs: [], panel: null, dl: new Map(), barTab: null };
const cur = () => S.tabs.find((t) => t.id === S.active) || null;
const startUrl = (mode) => `${S.info.startUrl}?mode=${mode}&se=${cfg.engine}&theme=${document.documentElement.dataset.theme||'dark'}`;
const isStart = (u) => {if(!u)return true;try{const a=new URL(u),b=new URL(S.info.startUrl);return a.protocol===b.protocol&&a.host===b.host&&a.pathname===b.pathname;}catch{return false;}};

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
  // A dotted Unicode hostname is also an address. Return URL's canonical
  // IDNA form through the existing credential/protocol/control-character gate.
  const idn = /^([\p{L}\p{N}\p{M}-]+(?:\.[\p{L}\p{N}\p{M}-]+)+)(?::\d+)?(?:[/?#].*)?$/u.exec(t);
  if (!/\s/.test(t) && idn && /[^\x00-\x7f]/u.test(idn[1])) {
    const url = safeWebUrl('https://' + t);
    if (url) return url;
  }
  if (/^localhost(:\d+)?([/?#].*)?$/i.test(t)) return 'http://' + t;
  return ENG[cfg.engine][1] + encodeURIComponent(t);
}

/* ============ мелкие UI-помощники ============ */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

let activeModal=null,activeMenu=null,vaultEpoch=0,vaultExpiryTimer=null;
function usableFocus(el){return !!el&&el!==document.body&&el!==document.documentElement&&el.isConnected&&!el.disabled&&!el.closest?.('[hidden],[inert]')&&el.getClientRects().length>0;}
function onScreenGuest(t=cur()){return !!t?.ready&&!t.failed&&!t.mainPending&&t.wv?.classList.contains('active');}
function focusActiveSurface(){const t=cur();if(onScreenGuest(t)){try{t.wv.focus();return;}catch{}}
  const tab=$('#tabs .active');if(usableFocus(tab))tab.focus();else $('#mainmenu').focus();}
function restoreChromeFocus(el){if(usableFocus(el)&&(!el.closest?.('webview')||el===cur()?.wv)){el.focus();return;}focusActiveSurface();}
function modal({ title, text = '', fields = [], ok = 'ОК', cancel = 'Отмена', danger = false, safeDefault=false, sensitive = false, expires = 0 }) {
  return new Promise((res) => {
    // Resolve the previous modal rather than leaving its awaited action pending.
    reopenContextEpoch++;closeFind(false);activeMenu?.close(false);activeModal?.close(null);
    const o = $('#overlay'), previous=document.activeElement; o.innerHTML = ''; o.classList.add('on');
    const bg = h('div', 'modal-bg'), m = h('div', 'modal');
    m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','modal-title');
    m.innerHTML = `<h3 id="modal-title">${esc(title)}</h3>${text ? `<p id="modal-description">${esc(text)}</p>` : ''}`;
    if(text)m.setAttribute('aria-describedby','modal-description');
    const inputs = fields.map((f) => {
      const i = h('input', 'field'); i.type = f.type || 'text'; i.placeholder = f.placeholder || ''; i.value = f.value || '';
      i.setAttribute('aria-label',f.label||f.placeholder||title);i.autocomplete='off';
      if(Number.isSafeInteger(f.maxLength)&&f.maxLength>0)i.maxLength=f.maxLength;
      if(sensitive){i.autocapitalize='off';i.spellcheck=false;}
      if(f.label){const label=h('label','modal-field-label');label.textContent=f.label;label.appendChild(i);m.appendChild(label);}else m.appendChild(i);return i;
    });
    const act = h('div', 'actions'), c = h('button', 'btn'), k = h('button', 'btn ' + (danger ? 'danger' : 'primary'));
    c.textContent = cancel;k.textContent = ok;
    if (cancel) act.appendChild(c); act.appendChild(k); m.appendChild(act); bg.appendChild(m); o.appendChild(bg);
    const app=$('#app');app.inert=true;
    let closed=false,timer;
    const close = (v) => {
      if(closed)return;closed=true;clearTimeout(timer);if(activeModal?.close===close)activeModal=null;
      inputs.forEach(i=>i.value='');m.textContent='';o.classList.remove('on');o.innerHTML='';app.inert=false;
      restoreChromeFocus(previous);res(v);
    };
    activeModal={close,sensitive};
    if(expires>0)timer=setTimeout(()=>close(null),expires);
    c.onclick = () => close(null);
    k.onclick = () => close(inputs.length ? inputs.map((i) => i.value) : true);
    bg.onmousedown = (e) => { if (e.target === bg) close(null); };
    m.onkeydown = (e) => {
      if (inputs.includes(e.target) && (e.isComposing || e.keyCode === 229) && (e.key === 'Enter' || e.key === 'Escape')) { e.stopPropagation();return; }
      if (e.key === 'Escape') { e.preventDefault();close(null);return; }
      if (e.key === 'Enter' && inputs.includes(e.target) && !danger) { e.preventDefault();k.click();return; }
      if(e.key==='Tab'){
        const focusable=[...inputs,...(cancel?[c]:[]),k],index=focusable.indexOf(document.activeElement);
        if(e.shiftKey&&index<=0){e.preventDefault();focusable.at(-1).focus();}
        else if(!e.shiftKey&&(index<0||index===focusable.length-1)){e.preventDefault();focusable[0].focus();}
      }
    };
    // Never prime an irreversible action with the default Enter key.
    ((danger||safeDefault)&&cancel?c:inputs[0]||k).focus();
  });
}

function popupMenu(anchor, items) {
  if(activeModal)return;
  reopenContextEpoch++;activeMenu?.close(false);
  const o = $('#overlay'); o.innerHTML = ''; o.classList.add('on');
  const bg = h('div', 'modal-bg'); bg.style.background = 'transparent'; bg.style.alignItems = 'flex-start'; bg.style.justifyContent = 'flex-start';
  const m = h('div', 'menu'); const r = anchor.getBoundingClientRect();
  m.setAttribute('role','menu');anchor.setAttribute('aria-expanded','true');
  m.style.top=r.bottom+6+'px';m.style.maxHeight=Math.max(80,innerHeight-r.bottom-14)+'px';m.style.left=Math.max(8,Math.min(r.left,innerWidth-272))+'px';
  const close = (restore=true) => {if(activeMenu?.close!==close)return;activeMenu=null;o.classList.remove('on');o.innerHTML='';anchor.setAttribute('aria-expanded','false');if(restore)restoreChromeFocus(anchor);};
  activeMenu={close,anchor};
  for (const it of items) {
    if(!it){m.appendChild(h('hr'));continue;}
    if(it.zoom){m.appendChild(makeZoomRow());continue;}
    const b = h('button', '', `${svg(it.icon, 16)}<span>${esc(it.label)}</span>`);
    b.setAttribute('role','menuitem');
    b.onclick = () => { close(); it.fn(); }; m.appendChild(b);
  }
  bg.onmousedown = (e) => { if (e.target === bg) close(); };
  bg.onkeydown = (e) => {
    if(e.key==='Escape'){e.preventDefault();close();}
    if(e.key==='Tab'){close();return;}
    const zoomRow=e.target.closest?.('.zoom-row');
    if(zoomRow&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();const controls=[...zoomRow.querySelectorAll('button:not(:disabled)')],i=controls.indexOf(document.activeElement);
      controls[(i+(e.key==='ArrowRight'?1:-1)+controls.length)%controls.length]?.focus();return;
    }
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
      e.preventDefault();const buttons=[...m.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(document.activeElement);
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

/* ============ масштаб текущей вкладки ============ */
// The UI never serializes a zoom level. The only source of truth is the
// native isolated WebContents; unavailable mode is explicitly shown.
function zoomEligible(t){
  return !!t?.ready&&!t.failed&&!t.mainPending&&Number.isSafeInteger(t.wcId)&&!!nativeTarget(t.committedUrl);
}
async function requestZoom(t,action,menuRow=null){
  const context=reopenContextEpoch;
  const stillHere=()=>!activeModal&&!document.hidden&&cur()===t&&zoomEligible(t)&&reopenContextEpoch===context&&
    (menuRow?menuRow.isConnected&&$('#overlay').contains(menuRow):!$('#overlay').classList.contains('on'));
  if(!stillHere())return null;
  const ready=await syncFindGuest();
  if(!ready||!stillHere())return null;
  const value=await Promise.resolve(nova.zoomGuest?.(t.wcId,action)).catch(()=>null);
  return stillHere()&&Number.isSafeInteger(value)&&value>=50&&value<=200?value:null;
}
let zoomFeedback=0;
async function shortcutZoom(action){
  if(activeModal||$('#overlay').classList.contains('on'))return;
  const t=cur(),context=reopenContextEpoch,feedback=++zoomFeedback;
  const value=await requestZoom(t,action);
  if(feedback!==zoomFeedback||cur()!==t||activeModal||document.hidden||reopenContextEpoch!==context)return;
  toast(value===null?'Масштаб вкладки недоступен':'Масштаб вкладки: '+value+'%');
}
function makeZoomRow(){
  const t=cur(),row=h('div','zoom-row'),label=h('span','zoom-label','Масштаб'),controls=h('div','zoom-controls');
  row.setAttribute('role','group');row.setAttribute('aria-label','Масштаб текущей вкладки');
  const minus=h('button','zoom-step',svg('minus',16)),reset=h('button','zoom-reset','—'),plus=h('button','zoom-step',svg('plus',16));
  for(const [button,name] of [[minus,'Уменьшить масштаб вкладки'],[reset,'Сбросить масштаб вкладки'],[plus,'Увеличить масштаб вкладки']]){
    button.setAttribute('role','menuitem');button.setAttribute('aria-label',name);button.title=name;button.disabled=true;
  }
  minus.title+=' (Ctrl+-)';plus.title+=' (Ctrl++)';reset.title+=' (Ctrl+0)';
  reset.setAttribute('aria-live','polite');controls.append(minus,reset,plus);row.append(label,controls);
  let busy=false;
  async function update(action){
    if(busy||!row.isConnected)return;
    busy=true;row.setAttribute('aria-busy','true');
    const value=await requestZoom(t,action,row);
    if(!row.isConnected)return;
    busy=false;row.setAttribute('aria-busy','false');
    reset.textContent=value===null?'—':value+'%';
    reset.setAttribute('aria-label',value===null?'Масштаб вкладки недоступен':'Сбросить масштаб вкладки, сейчас '+value+'%');
    row.title=value===null?'Масштаб вкладки недоступен':'Масштаб только этой вкладки, до её закрытия';
    for(const button of [minus,reset,plus])button.disabled=value===null;
    if(value===null)label.textContent='Недоступен';else label.textContent='Масштаб';
  }
  minus.onclick=()=>void update('out');reset.onclick=()=>void update('reset');plus.onclick=()=>void update('in');
  queueMicrotask(()=>void update('get'));
  return row;
}

/* ============ поиск на текущей странице ============ */
// Queries and results live only in this transient chrome state.
const F={open:false,tab:null,previous:null,epoch:0,generation:0,requestId:null,pendingResult:null,timer:null,requesting:false,matches:0,query:''};
function syncFindGuest(){
  const t=cur(),id=t?.ready&&Number.isSafeInteger(t.wcId)?t.wcId:null;
  return Promise.resolve(nova.activeGuest?.(id,!!id&&F.open&&F.tab===t,F.epoch)).catch(()=>false);
}
function findStatus(text='',busy=false,matches=0){
  $('#find-count').textContent=text;$('#find-count').title=text;
  $('#find-panel').setAttribute('aria-busy',String(busy));
  $('#find-prev').disabled=$('#find-next').disabled=busy||!matches;
}
function closeFind(restore=true){
  if(!F.open)return;
  const previous=F.previous,id=F.tab?.wcId,epoch=F.epoch;
  clearTimeout(F.timer);Object.assign(F,{open:false,tab:null,previous:null,epoch:F.epoch+1,generation:F.generation+1,requestId:null,pendingResult:null,timer:null,requesting:false,matches:0,query:''});
  $('#find-input').value='';$('#find-panel').hidden=true;findStatus();
  if(id)void Promise.resolve(nova.stopFind?.(id,epoch)).catch(()=>{});
  void syncFindGuest();
  if(restore&&!activeModal&&!$('#overlay').classList.contains('on')){
    restoreChromeFocus(previous);
  }
}
function openFind(){
  if(activeModal||$('#overlay').classList.contains('on'))return;
  const t=cur();if(!t?.ready||t.failed||t.mainPending||!Number.isSafeInteger(t.wcId))return;
  if(F.open){$('#find-input').focus();$('#find-input').select();return;}
  if(S.panel)closePanel(false);
  F.open=true;F.epoch++;F.tab=t;F.previous=document.activeElement;
  $('#find-panel').hidden=false;findStatus();$('#find-input').focus();void syncFindGuest();
}
function currentFind(tab,generation){return F.open&&F.tab===tab&&cur()===tab&&F.generation===generation;}
function receiveFind(result){
  if(!F.open||result?.wcId!==F.tab?.wcId||result.epoch!==F.epoch||result.generation!==F.generation||!Number.isSafeInteger(result.requestId)||result.requestId<0)return;
  if(F.requestId===null){F.pendingResult=result;return;}
  if(result.requestId!==F.requestId||!Number.isSafeInteger(result.matches)||result.matches<0||!Number.isSafeInteger(result.index)||result.index<0||result.index>result.matches)return;
  F.requesting=false;F.matches=result.matches;
  findStatus(result.matches?result.index+' из '+result.matches:'Нет совпадений',false,F.matches);
}
async function issueFind(direction,generation,query){
  const t=F.tab;if(!currentFind(t,generation)||!query)return;
  F.timer=null;F.requesting=true;F.requestId=null;F.pendingResult=null;findStatus('Поиск…',true);
  const ready=await syncFindGuest();if(!currentFind(t,generation))return;
  const requestId=ready?await Promise.resolve(nova.findGuest?.(t.wcId,query,direction,generation,F.epoch)).catch(()=>null):null;
  if(!currentFind(t,generation))return;
  if(!Number.isSafeInteger(requestId)||requestId<0){
    F.requesting=false;F.matches=0;F.pendingResult=null;findStatus('Поиск недоступен');return;
  }
  F.requestId=requestId;if(F.pendingResult){const result=F.pendingResult;F.pendingResult=null;receiveFind(result);}
}
function scheduleFind(){
  if(!F.open)return;
  clearTimeout(F.timer);const generation=++F.generation;
  F.query=$('#find-input').value.slice(0,256);F.requestId=null;F.pendingResult=null;F.requesting=false;F.matches=0;F.timer=null;
  void Promise.resolve(nova.stopFind?.(F.tab.wcId,F.epoch)).catch(()=>{});
  if(!F.query){findStatus();return;}
  findStatus('Поиск…',true);
  F.timer=setTimeout(()=>void issueFind('initial',generation,F.query),140);
}
function stepFind(direction){
  if(!F.open||!F.query)return;
  if(F.timer!==null){clearTimeout(F.timer);void issueFind('initial',F.generation,F.query);return;}
  if(F.requesting||!F.matches)return;
  void issueFind(direction,++F.generation,F.query);
}

/* ============ вкладки ============ */
async function refreshEnvs() { S.envs = await nova.envs.list(); }

async function openTab(o = {}) {
  if(S.tabs.length+S.pendingTabs>=MAX_TABS){toast('Закройте одну из вкладок (максимум 24)');return null;}
  S.pendingTabs++;let partition,reserved=false;
  try {
  const mode = ['normal','incognito','ultra'].includes(o.mode)?o.mode:'normal';
  let env = o.env || null;
  if (mode === 'normal') partition = 'persist:nova-main';
  else if (mode === 'incognito') { if(o.expectedPartition&&S.incog!==o.expectedPartition)return null; if (!S.incog) S.incog = 'nova-incog-' + rand(); partition = S.incog; }
  else {
    if(o.expectedPartition&&!env)return null;
    if (!env) { env = await nova.envs.create(); await refreshEnvs(); }
    partition = 'persist:ultra-' + env.id; nova.envs.touch(env.id);
  }
  if(o.expectedPartition&&partition!==o.expectedPartition)return null;
  S.pendingPartitions.set(partition,(S.pendingPartitions.get(partition)||0)+1);reserved=true;
  await nova.prepare(partition, mode);
  if(o.beforeCreate&&!o.beforeCreate())return null;
  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition);
  const initial = o.url ? safeWebUrl(o.url) : null;
  wv.setAttribute('src', initial || startUrl(mode));
  const t = { id: ++S.seq, mode, env, partition, wv, title: '', url: initial || '', committedUrl:'', failed:false, loading: false, ready: false, wcId: null, fav: null };
  TimurNavigation.begin(t,initial||startUrl(mode),true);
  bindWebview(t);
  $('#views').appendChild(wv);
  const at = o.after ? S.tabs.indexOf(o.after) : -1;
  if (at >= 0) S.tabs.splice(at + 1, 0, t); else S.tabs.push(t);
  // Explicit ordinary chrome requests can finish native preparation out of
  // order. Create the tab, but keep the user's intervening selection.
  const activateNow=o.activate!==false&&(!o.activateWhen||!cur()||o.activateWhen());
  if (activateNow) activate(t.id); else renderTabs();
  persist();
  return t;
  } catch { toast('Не удалось создать вкладку'); return null; } finally {
    S.pendingTabs--;
    if(reserved){
      const remain=(S.pendingPartitions.get(partition)||1)-1;
      if(remain>0)S.pendingPartitions.set(partition,remain);else S.pendingPartitions.delete(partition);
      if(partition===S.incog)void retireIncognito(partition);
    }
  }
}

let ordinaryOpenIntent=0;
function openOrdinaryFromChrome(){
  // An inadmissible extra click at capacity must not supersede a real request.
  if(S.tabs.length+S.pendingTabs>=MAX_TABS)return openTab();
  const intent=++ordinaryOpenIntent,context=reopenContextEpoch;
  return openTab({activateWhen:()=>intent===ordinaryOpenIntent&&context===reopenContextEpoch});
}

function nativeTarget(raw){return safeWebUrl(raw)||(raw&&isStart(raw)?raw:null);}
function redrawNavigation(t){if(!S.tabs.includes(t))return;renderTabs();if(t.id===S.active){setAddr(t);updateNav();}}
function recordNavigation(t,target,inPage=false,title=null){
  if(!TimurNavigation.commit(t,target,inPage))return false;
  if(F.tab===t)closeFind(false);
  if(!inPage)t.title=typeof title==='string'?title:'';
  redrawNavigation(t);persist();
  if(t.mode==='normal'&&!isStart(t.committedUrl)&&safeWebUrl(t.committedUrl))nova.history.add(t.committedUrl,t.title||t.committedUrl);
  return true;
}

function bindWebview(t) {
  const wv=t.wv,on=(ev,fn)=>wv.addEventListener(ev,e=>{if(S.tabs.includes(t)&&t.wv===wv)fn(e);});
  on('dom-ready',()=>{try{const id=wv.getWebContentsId();if(t.wcId!==null&&t.wcId!==id){if(TimurNavigation.quarantineRawStop(t,null)&&F.tab===t)closeFind(false);redrawNavigation(t);return;}t.wcId=id;t.ready=true;}catch{return;}if(!reconcileExplicit(t,wv))reconcileRaw(t,wv);if(t.id===S.active){updateNav();void syncFindGuest();}});
  on('did-start-navigation',e=>{
    if(e.isMainFrame!==true)return;
    if(TimurNavigation.explicitCurrent(t,t.navGeneration)){
      if(!ownedGuest(t,wv,t.explicitLoadGuestId))return;
      if(TimurNavigation.explicitStart(t,t.navGeneration,nativeTarget(e.url)))observeExplicit(t,wv);
      return; // unrelated/duplicate starts cannot replace an explicit pending generation
    }
    if(!TimurNavigation.rawAllowed(t)||t.ready&&!ownedGuest(t,wv,t.wcId))return;
    if(F.tab===t)closeFind(false);
    if(t.mainPending&&!t.expectedStart&&!t.awaitingMainStart)return; // raw start cannot replace unresolved generation
    if(TimurNavigation.started(t,nativeTarget(e.url)))redrawNavigation(t);
  });
  on('did-redirect-navigation',e=>{
    if(e.isMainFrame!==true)return;
    if(TimurNavigation.explicitCurrent(t,t.navGeneration)){
      if(ownedGuest(t,wv,t.explicitLoadGuestId)&&TimurNavigation.explicitRedirect(t,t.navGeneration,nativeTarget(e.url)))observeExplicit(t,wv);
      return;
    }
    if(!TimurNavigation.rawAllowed(t)||t.errorBackPending||t.ready&&!ownedGuest(t,wv,t.wcId))return;
    if(TimurNavigation.redirect(t,nativeTarget(e.url)))redrawNavigation(t);
  });
  on('did-start-loading',()=>{if(!t.failed){t.loading=true;observeExplicit(t,wv);redrawNavigation(t);}});
  on('did-stop-loading',()=>{
    const reconciled=reconcileExplicit(t,wv)||reconcileRaw(t,wv);
    const snap=inspectGuest(t,wv,t.wcId);
    if(!reconciled&&!t.errorBackPending&&TimurNavigation.quarantineRawStop(t,snap)){if(F.tab===t)closeFind(false);}
    else if(snap)t.loading=snap.loading;
    redrawNavigation(t);
  });
  on('page-title-updated',e=>{
    if(t.failed||t.mainPending||!TimurNavigation.rawAllowed(t))return;
    const snap=inspectGuest(t,wv,t.wcId);if(!snap||snap.loading!==false||snap.actual!==t.committedUrl)return;
    t.title=typeof snap.title==='string'?snap.title:'';renderTabs();
    if(t.mode==='normal'&&!isStart(t.committedUrl)&&safeWebUrl(t.committedUrl))nova.history.add(t.committedUrl,t.title);
  });
  const nav=(e,inPage=false)=>{
    if(e.isMainFrame===false)return;
    const target=nativeTarget(e.url);
    if(TimurNavigation.explicitCurrent(t,t.navGeneration)){
      if((!inPage||e.isMainFrame===true)&&ownedGuest(t,wv,t.explicitLoadGuestId)&&TimurNavigation.explicitCommitEvidence(t,t.navGeneration,target))reconcileExplicit(t,wv);
      return;
    }
    if(TimurNavigation.rawAllowed(t)&&(!t.ready||ownedGuest(t,wv,t.wcId))&&(!inPage||e.isMainFrame===true)&&TimurNavigation.rawEvidence(t,target,inPage))reconcileRaw(t,wv);
  };
  on('did-navigate',e=>nav(e));on('did-navigate-in-page',e=>nav(e,true));
  on('did-fail-load',e=>{
    if(e.isMainFrame!==true)return;
    if(TimurNavigation.explicitCurrent(t,t.navGeneration)){
      if(ownedGuest(t,wv,t.explicitLoadGuestId)&&TimurNavigation.explicitFailureEvidence(t,t.navGeneration,nativeTarget(e.validatedURL),e.errorCode))reconcileExplicit(t,wv);
      return;
    }
    if(!TimurNavigation.rawAllowed(t)||t.ready&&!ownedGuest(t,wv,t.wcId))return;
    if(t.errorBackPending&&t.attemptedUrl===nativeTarget(e.validatedURL)&&Number.isInteger(e.errorCode)&&e.errorCode<0&&e.errorCode!==-3)TimurNavigation.retireRaw(t);
    if(TimurNavigation.fail(t,nativeTarget(e.validatedURL),e.errorCode)){if(F.tab===t)closeFind(false);t.title='';redrawNavigation(t);}
  });
}

function activate(id,saveSession=true) {
  const changed=S.active!==id;
  if(changed){reopenContextEpoch++;closeFind(false);if(S.panel==='vault'||S.panel==='bookmarks'||S.panel==='tabsearch')closePanel(false);else if(bookmarkAdding&&activeModal?.sensitive)activeModal.close(null);}
  S.active = id;
  for (const t of S.tabs) t.wv.classList.toggle('active', t.id === id);
  const t = cur();
  if (S.barTab !== id) hideBar();
  setAddr(t,changed); updateBadge(t); updateNav(); renderTabs(); if(saveSession)persist();void syncFindGuest();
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
  // A keyboard close must not leave the roving tab strip without focus.
  // Only restore when focus belonged to the ordinary tab that is removed.
  const closedHadStripFocus=t.mode==='normal'&&document.activeElement?.closest?.('#tabs .tab')?.dataset.id===String(id);
  clearExplicitLoad(t);
  if(F.tab===t)closeFind(false);
  if(S.active===id)reopenContextEpoch++;
  t.wv.remove(); S.tabs.splice(i,1);rememberClosed(t);
  if(t.mode==='incognito')void retireIncognito(t.partition);
  if (!S.tabs.length) {
    // The last guest is already gone. Clear its chrome immediately, even
    // while native preparation of the replacement is still pending.
    if(document.activeElement===$('#addr'))$('#addr').blur();
    activate(null,false);
    // Commit the deliberate close before asynchronous replacement preparation.
    // If the app exits meanwhile, startup opens a blank rather than a closed page.
    persist();
    // Explicit address navigation from an empty window supersedes an
    // automatic blank replacement, regardless of native preparation order.
    const recovery=++emptyRecoveryEpoch;
    const replacement=await openTab({beforeCreate:()=>!S.tabs.length&&emptyRecoveryEpoch===recovery});
    // If native preparation fails, the empty window is recoverable by keyboard.
    // Keep an intervening user focus/selection and normal closed-tab history.
    if(!replacement&&!S.tabs.length&&!usableFocus(document.activeElement))$('#newtab').focus();
  }
  else {
    if (S.active === id) activate(S.tabs[Math.min(i, S.tabs.length - 1)].id);
    else renderTabs();
    if(closedHadStripFocus)$('#tabs .tab.active')?.focus();
  }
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
    const selected=t.id===S.active,title=t.failed?'Ошибка загрузки':t.title||(isStart(t.url)?'Новая вкладка':t.url||'Загрузка…');
    e.className='tab '+t.mode+(selected?' active':'');
    // Keep typed mode labels legible on every palette. The independent
    // workspace color remains an identifying dot in its list.
    e.style.removeProperty('--tc');
    e.setAttribute('aria-selected',String(selected));e.tabIndex=selected?0:-1;
    e.title=(t.mode==='ultra'?'Ultra · '+t.env.name:t.mode==='incognito'?'Инкогнито':'')+' '+title;
    const icon=t.failed?svg('warning',16):t.loading?'<div class="spin"></div>':svg(t.mode==='normal'?'globe':t.mode==='ultra'?'bolt':'mask',16);
    if(e.firstChild.dataset.icon!==icon){e.firstChild.innerHTML=icon;e.firstChild.dataset.icon=icon;}
    e.children[1].textContent=title;e.lastChild.setAttribute('aria-label','Закрыть '+title);
    e.lastChild.tabIndex=selected?0:-1;
    // Keep the existing DOM order/focus rather than rebuilding the entire strip.
    const expected=box.children[S.tabs.indexOf(t)];if(expected!==e)box.insertBefore(e,expected||null);
  }
  $('#newtab').disabled=S.tabs.length>=MAX_TABS;
  const active=box.querySelector('.active');if(box.dataset.active!==String(S.active)){box.dataset.active=String(S.active);active?.scrollIntoView({block:'nearest',inline:'nearest'});}
  if(focusId&&document.activeElement===document.body){const el=box.querySelector('[data-id="'+focusId+'"]');(focusClose?el?.lastChild:el)?.focus();}
  if(S.panel==='tabsearch')refreshTabSearch?.();
}

function setAddr(t,changedTab=false) {
  const a = $('#addr');
  updateSiteState(t);
  const editing=document.activeElement===a;
  // Same-tab navigation must not overwrite live typing. A different active
  // tab, however, must never inherit the previous tab's unsubmitted address.
  if(editing&&!changedTab)return;
  a.value = t && !isStart(t.url) ? t.url : '';
  if(editing&&changedTab)a.select();
}

function verifiedLive(t){
  return !!t&&TimurNavigation.verifiedCommitted(t,inspectGuest(t,t.wv,t.wcId),t.wcId);
}
function updateSiteState(t){
  const b=$('#siteinfo'),label=$('#site-label'),u=t&&!isStart(t.committedUrl)?safeWebUrl(t.committedUrl):null;
  b.classList.remove('safe','insecure');label.textContent='';
  if(t?.failed){b.innerHTML=svg('warning',16);b.classList.add('insecure');b.title='Ошибка загрузки: соединение не подтверждено';}
  else if(t?.loading||t?.mainPending){b.innerHTML=svg('globe',16);b.title='Загрузка: соединение ещё не подтверждено';}
  else if(!verifiedLive(t)){b.innerHTML=svg('globe',16);b.title='Соединение с сайтом не подтверждено';}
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
  else { b.textContent = 'Ultra · ' + t.env.name; b.style.setProperty('--bc','var(--ultra)'); b.title = 'Изолированная среда. Нажмите, чтобы открыть список сред'; b.classList.add('clickable'); }
}

function updateNav() {
  const t = cur(); let back = false, fwd = false, loading = false;
  if (t) {
    loading = t.loading||t.mainPending;
    if (t.ready&&TimurNavigation.nativeCommandAllowed(t,inspectGuest(t,t.wv,t.wcId),t.wcId)) { try { back = (!t.failed||!!t.provenFailure&&t.provenFailure.actual===t.provenFailure.target&&!!nova.recoverBack)&&t.wv.canGoBack(); fwd = !t.failed&&t.wv.canGoForward(); } catch { /* ignore */ } }
  }
  $('#back').disabled = !back; $('#fwd').disabled = !fwd;
  $('#reload').innerHTML = svg(loading ? 'close' : 'reload');
  $('#reload').title = loading ? 'Остановить' : 'Обновить (Ctrl+R)';
  $('#reload').setAttribute('aria-label',$('#reload').title);updateSiteState(t);updateLoadError(t,back);
  const bookmarkAdd=$('#bookmark-add');if(S.panel==='bookmarks'&&bookmarkAdd)bookmarkAdd.disabled=bookmarkAdd.dataset.readOnly==='true'||!canBookmark(t);
}

function updateLoadError(t,back){
  const show=!!t?.failed;$('#load-error').hidden=!show;$('#views').classList.toggle('load-failed',show);
  const retry=$('#error-retry'),target=show?safeWebUrl(t.failedUrl):null,mode=target?retryMode(t,target):'unavailable';
  retry.textContent=mode==='fresh'?'Повторить в новой вкладке':'Повторить';
  retry.title=mode==='fresh'?'Предыдущая загрузка не подтверждена. Исходная вкладка останется открытой.':'Повторить загрузку';
  retry.disabled=!show||mode==='unavailable'||!!t?.retryOpening;$('#error-back').disabled=!show||!back;
}
// A short post-Promise watchdog can ONLY fail, never authorize a commit.
const EXPLICIT_COMMIT_GRACE_MS=4000;
function clearExplicitLoad(t,verified=false){clearTimeout(t.explicitCommitTimer);t.explicitCommitTimer=null;TimurNavigation.clearExplicit(t,verified);}
function ownedGuest(t,wv,guestId){
  if(!t||!S.tabs.includes(t)||t.wv!==wv||!t.ready||!Number.isSafeInteger(guestId)||guestId<=0||t.wcId!==guestId)return false;
  try{return wv.getWebContentsId()===guestId;}catch{return false;}
}
function inspectGuest(t,wv,guestId){
  if(!ownedGuest(t,wv,guestId))return null;
  try{const actual=nativeTarget(wv.getURL()),loading=wv.isLoadingMainFrame()!==false;let title=null;try{title=wv.getTitle();}catch{}return {ready:true,guestId,actual,loading,title};}catch{return null;}
}
function observeExplicit(t,wv){
  if(!TimurNavigation.explicitCurrent(t,t.navGeneration))return null;
  const snapshot=inspectGuest(t,wv,t.explicitLoadGuestId);if(!snapshot)return null;
  TimurNavigation.explicitObserve(t,t.navGeneration,snapshot.actual,snapshot.loading);return snapshot;
}
function reconcileExplicit(t,wv){
  const snapshot=observeExplicit(t,wv);if(!snapshot)return false;
  const terminal=TimurNavigation.provenTerminalFailure(t,t.navGeneration,snapshot);
  if(terminal){
    const token=t.explicitAttempt;
    clearExplicitLoad(t,true);t.attemptedUrl=terminal.target;
    if(!TimurNavigation.fail(t,terminal.target,terminal.code))return false;
    t.provenFailure={...terminal,generation:token.generation};redrawNavigation(t);return true;
  }
  const target=TimurNavigation.authorizeExplicitCommit(t,t.navGeneration,snapshot);if(!target)return false;
  t.loading=false;if(!recordNavigation(t,target,false,snapshot.title))return false;
  clearExplicitLoad(t,true);redrawNavigation(t);return true;
}
function reconcileRaw(t,wv){
  const snapshot=inspectGuest(t,wv,t.wcId),ev=TimurNavigation.rawFinal(t,snapshot,t.wcId);
  if(!ev)return false;t.loading=false;return recordNavigation(t,ev.target,ev.inPage,snapshot.title);
}
function cancelRaw(t,wv){
  const target=t.attemptedUrl;
  if(t.mainPending)TimurNavigation.retireRaw(t);
  else t.retiredOverflow=true;
  TimurNavigation.cancel(t); // revoke before callbacks; raw quarantine prevents stale native commit
  try{wv.stop();}catch{}
  /* A raw operation has no Promise identity. Even an idle old URL cannot prove that a late native commit is impossible. */
  TimurNavigation.begin(t,target);TimurNavigation.fail(t,target,-1);
  redrawNavigation(t);
}
function cancelExplicit(t,wv,stopNative=false){
  clearExplicitLoad(t);
  // Native stop lacks a completion receipt; keep the error surface until a new explicit proof.
  TimurNavigation.fail(t,t.attemptedUrl,-1);
  if(stopNative)try{wv.stop();}catch{} // generation revoked before native stop callbacks
  redrawNavigation(t);
}
function navigateTab(t,target){
  if(!t||!S.tabs.includes(t)||!target||t.errorBackPending)return;
  const wv=t.wv,before=inspectGuest(t,wv,t.wcId);if(!before){toast('Вкладка ещё не готова. Повторите действие.');return;}
  // Already verified same document is a no-op, not an ambiguous same-URL load. Reload remains explicit Ctrl+R/toolbar.
  if(!t.mainPending&&!t.failed&&before.loading===false&&before.actual===target&&t.committedUrl===target){try{wv.focus();}catch{}return;}
  if(F.tab===t)closeFind(false);
  clearTimeout(t.explicitCommitTimer);t.explicitCommitTimer=null;
  const token=TimurNavigation.beginExplicit(t,target,before.guestId,before.actual),generation=token.generation;redrawNavigation(t);
  const current=()=>S.tabs.includes(t)&&t.wv===wv&&TimurNavigation.explicitCurrent(t,generation);
  const fail=error=>{
    const rejection=TimurNavigation.decodeGuestLoadFailure(token,error),rejectionCode=rejection?.code,aborted=rejectionCode===-3;
    TimurNavigation.explicitPromise(token,aborted?'aborted':'failed',rejectionCode,rejection?.target);
    if(!current()){if(S.tabs.includes(t)&&t.wv===wv)reconcileExplicit(t,wv);return;}
    if(aborted){cancelExplicit(t,wv);return;}
    if(reconcileExplicit(t,wv))return;
    t.explicitCommitTimer=setTimeout(()=>{
      if(!current())return;clearExplicitLoad(t);
      if(TimurNavigation.fail(t,t.attemptedUrl,Number.isInteger(rejectionCode)&&rejectionCode<0&&rejectionCode!==-3?rejectionCode:-1))redrawNavigation(t);
    },EXPLICIT_COMMIT_GRACE_MS);
  };
  const success=()=>{
    TimurNavigation.explicitPromise(token,'resolved');
    if(!current()){if(S.tabs.includes(t)&&t.wv===wv)reconcileExplicit(t,wv);return;}
    if(reconcileExplicit(t,wv))return; // identical gate for early/late/redirect commits
    t.explicitCommitTimer=setTimeout(()=>{
      if(!current()||!TimurNavigation.awaitingExplicit(t))return;
      clearExplicitLoad(t);if(TimurNavigation.fail(t,t.attemptedUrl,-1))redrawNavigation(t);
    },EXPLICIT_COMMIT_GRACE_MS);
  };
  try{Promise.resolve(wv.loadURL(target)).then(success,fail);}
  catch{fail(null);} // do not bypass the owned Promise by falling back to src
}
function navigate(u,home=false){const t=cur();if(!t)return;navigateTab(t,home?startUrl(t.mode):safeWebUrl(u));}
function retryMode(t,target){return TimurNavigation.retryDisposition(t,target,inspectGuest(t,t.wv,t.wcId),t.wcId);}
async function retryFailed(allowFresh=false){
  const t=cur(),u=t?.failed?safeWebUrl(t.failedUrl):null;
  if(!u||t.retryOpening)return;
  const mode=retryMode(t,u);
  if(mode==='same'){navigateTab(t,u);try{t.wv.focus();}catch{}return;}
  if(mode!=='fresh')return;
  // Ctrl+R does not silently create another tab; only the explicitly labeled
  // user action can choose this recovery. The old guest is still quarantined.
  if(!allowFresh){toast('Выберите «Повторить в новой вкладке».');return;}
  const generation=t.navGeneration,wv=t.wv,partition=t.partition,scope=t.mode,env=t.env,envId=env?.id,epoch=reopenContextEpoch,focusEpoch=retryFocusEpoch;
  if(!['normal','incognito','ultra'].includes(scope)||typeof partition!=='string'||
     scope==='normal'&&partition!=='persist:nova-main'||
     scope==='incognito'&&partition!==S.incog||
     scope==='ultra'&&(!envId||partition!=='persist:ultra-'+envId))return;
  const stillHere=()=>!document.hidden&&document.hasFocus()&&reopenContextEpoch===epoch&&retryFocusEpoch===focusEpoch&&cur()===t&&S.tabs.includes(t)&&t.wv===wv&&t.navGeneration===generation&&t.failed===true&&t.failedUrl===u&&t.mode===scope&&t.partition===partition&&t.env?.id===envId&&retryMode(t,u)==='fresh';
  t.retryOpening=true;redrawNavigation(t);
  try{
    if(!stillHere())return;
    await openTab({mode:scope,env,url:u,after:t,expectedPartition:partition,beforeCreate:stillHere});
  }finally{t.retryOpening=false;redrawNavigation(t);}
}
function nativeErrorBack(t){
  const before=inspectGuest(t,t.wv,t.wcId),proof=t.provenFailure,target=nativeTarget(t.committedUrl);
  if(cur()!==t||!t.failed||!proof||proof.generation!==t.navGeneration||!target||!proof.target||!proof.actual||proof.actual!==proof.target||!TimurNavigation.nativeCommandAllowed(t,before,t.wcId)||before.actual!==proof.actual||!nova.recoverBack)return;
  const wv=t.wv,generation=TimurNavigation.begin(t,target,true);const request={generation,accepted:false};t.errorBackPending=request;redrawNavigation(t);
  const current=()=>S.tabs.includes(t)&&t.wv===wv&&t.mainPending&&t.navGeneration===generation&&t.errorBackPending===request;
  const deny=()=>{if(current()){TimurNavigation.retireRaw(t);TimurNavigation.fail(t,target,-1);t.errorBackPending=null;redrawNavigation(t);}};
  const timer=setTimeout(deny,EXPLICIT_COMMIT_GRACE_MS);
  Promise.resolve().then(()=>current()?nova.recoverBack(before.guestId,proof.target,target):false).then(ok=>{
    if(!current()){clearTimeout(timer);return;}
    if(ok!==true){clearTimeout(timer);deny();return;}
    request.accepted=true;
    if(reconcileRaw(t,wv))clearTimeout(timer);
  },()=>{clearTimeout(timer);deny();});
}
function nativeHistory(t,kind){
  if(!t?.ready||!TimurNavigation.nativeCommandAllowed(t,inspectGuest(t,t.wv,t.wcId),t.wcId))return;
  if(t.failed){if(kind==='back')nativeErrorBack(t);return;}
  try{
    if(kind==='back'&&!t.wv.canGoBack()||kind==='forward'&&!t.wv.canGoForward())return;
    if(F.tab===t)closeFind(false);
    const fromError=t.failed;clearExplicitLoad(t);TimurNavigation.begin(t,null,false,true);redrawNavigation(t);
    if(kind==='back')t.wv.goBack();else t.wv.goForward();
    if(fromError)try{t.wv.focus();}catch{}
  }catch{cancelRaw(t,t.wv);}
}
function reloadCurrent(){const t=cur();if(!t?.ready||t.mainPending)return;if(t.failed){retryFailed();return;}if(!TimurNavigation.nativeCommandAllowed(t,inspectGuest(t,t.wv,t.wcId),t.wcId))return;const u=nativeTarget(t.committedUrl);if(!u)return;if(F.tab===t)closeFind(false);clearExplicitLoad(t);TimurNavigation.begin(t,u,true);redrawNavigation(t);try{t.wv.reload();}catch{cancelRaw(t,t.wv);}}
function refreshLocalStarts(){
  for(const t of S.tabs)if(t.ready&&!t.loading&&!t.mainPending&&!t.failed&&isStart(t.url)&&isStart(t.committedUrl))navigateTab(t,startUrl(t.mode));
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
function clearVaultExpiry(){clearTimeout(vaultExpiryTimer);vaultExpiryTimer=null;}
const vaultStillHere=(epoch,box=null)=>epoch===vaultEpoch&&S.panel==='vault'&&!document.hidden&&document.hasFocus()&&(!box||box.isConnected);
async function lockVaultView(){
  const epoch=++vaultEpoch;clearVaultExpiry();if(activeModal?.sensitive)activeModal.close(null);
  if(S.panel==='vault')$('#panel').replaceChildren();
  await Promise.resolve(nova.vault.lock()).catch(()=>false);
  if(vaultStillHere(epoch))rerender();
}
function armVaultExpiry(status,epoch,box){
  clearVaultExpiry();
  if(!Number.isFinite(status.expiresAt)||status.expiresAt<=0)return;
  vaultExpiryTimer=setTimeout(()=>{if(vaultStillHere(epoch,box))void lockVaultView();},Math.max(1,status.expiresAt-Date.now()));
}
async function ensureUnlocked(){
  const epoch=vaultEpoch,stillHere=()=>vaultStillHere(epoch);
  const finishUnlock=async(ok)=>{if(!stillHere()){await Promise.resolve(nova.vault.lock()).catch(()=>false);return false;}return ok;};
  const st=await Promise.resolve(nova.vault.status()).catch(()=>null);if(!stillHere())return false;
  if(!st?.available){toast('Защищённое хранилище системы недоступно');return false;}
  if(st.unlocked)return true;
  if(!st.hasPin){
    const r=await modal({title:'Создайте PIN',text:'PIN ограничивает доступ в интерфейсе. Минимум 4 символа.',sensitive:true,fields:[{type:'password',placeholder:'PIN'},{type:'password',placeholder:'Повторите PIN'}],ok:'Создать'});
    if(!r)return false;
    try{
      if(r[0]!==r[1]||r[0].length<4||r[0].length>128){toast('PIN должен совпадать и содержать от 4 до 128 символов');return false;}
      if(!stillHere())return false;
      return finishUnlock(await Promise.resolve(nova.vault.setPin(r[0])).catch(()=>false));
    }finally{r.fill('');}
  }
  for(let i=0;i<3;i++){
    const r=await modal({title:'Введите PIN',sensitive:true,fields:[{type:'password',placeholder:'PIN'}],ok:'Разблокировать'});
    if(!r)return false;
    try{
      if(!stillHere())return false;
      if(await finishUnlock(await Promise.resolve(nova.vault.unlock(r[0])).catch(()=>false)))return true;
      if(!stillHere())return false;
    }finally{r.fill('');}
    toast('Неверный PIN');
  }
  return false;
}
const vaultMessages={
  origin:'Укажите HTTPS-адрес сайта без пути, параметров и логина, например https://example.com.',
  username:'Имя пользователя слишком длинное или содержит недопустимые символы.',
  password:'Введите пароль от 1 до 1024 символов без переноса строки.',
  duplicate:'Такая запись уже существует. Выберите её в списке и нажмите «Редактировать».',
  stale:'Список записей изменился. Откройте запись заново.',
  locked:'Хранилище заблокировано. Разблокируйте его снова.',
  capacity:'Достигнут предел новых записей. Существующие пароли сохранены.',
  encryption:'Не удалось зашифровать пароль. Запись не изменена.',
  storage:'Не удалось сохранить изменение. Исходная запись не изменена.',
  confirmation:'Сохранение не подтверждено.'
};
async function manualPassword(box,item=null){
  const epoch=vaultEpoch,stillHere=()=>vaultStillHere(epoch,box);
  if(!stillHere())return;
  const F=TimurVaultFields,editing=!!item;
  // Editing pre-fills only non-secret identity; the new password must be
  // typed/pasted by the user. We never decrypt the old secret for an edit.
  const values=await modal({
    title:editing?'Редактировать пароль':'Добавить пароль',
    text:'Ручная запись в локальное хранилище ОС. Автосохранение и автозаполнение сайтов выключены. Пароль: до 1024 символов.',
    sensitive:true,expires:120000,ok:'Продолжить',
    fields:[
      {label:'Сайт (HTTPS)',placeholder:'https://example.com',value:editing?F.canonicalOrigin(item.origin)||'':''},
      {label:'Имя пользователя (если есть)',placeholder:'Имя пользователя',value:editing&&F.validUsername(item.username)?item.username:''},
      {label:editing?'Новый пароль':'Пароль',type:'password',placeholder:editing?'Введите новый пароль':'Введите пароль'}
    ]
  });
  if(!values)return;
  let fields;
  try{if(!stillHere())return;fields=F.validate(values[0],values[1],values[2]);}
  finally{values.fill('');}
  if(!fields?.ok){if(fields)toast(vaultMessages[fields.reason]||'Проверьте данные');return;}
  try{
    const confirmed=await modal({title:editing?'Заменить запись?':'Добавить запись?',
      text:'Сайт: '+fields.origin+'\nПользователь: '+(fields.username?'«'+fields.username+'»':'без имени')+'\nПароль не отображается. '+(editing?'Старая зашифрованная запись будет заменена только после успешного сохранения.':'Пароль будет сохранён только локально.'),
      ok:editing?'Заменить':'Добавить',danger:editing,safeDefault:true,sensitive:true,expires:30000});
    if(!confirmed||!stillHere())return;
    let result=null;
    try{result=await(editing?
      nova.vault.edit(item.id,item.revision,fields.origin,fields.username,fields.password,true):
      nova.vault.add(fields.origin,fields.username,fields.password,true));}catch{/* Generic visible error; never log secret input. */}
    if(!stillHere())return;
    if(result?.ok){toast(editing?'Запись изменена':'Пароль сохранён');rerender();}
    else{toast(vaultMessages[result?.reason]||'Не удалось сохранить пароль');if(result?.reason==='stale'||result?.reason==='locked')rerender();}
  }finally{fields.password='';}
}

/* ============ панели ============ */
const panels = {};
let panelEpoch=0,panelReturn=null;
function closePanel(restore=true){
  if(!S.panel)return;
  const opener=panelReturn,p=$('#panel');
  if(S.panel==='vault'){vaultEpoch++;clearVaultExpiry();if(activeModal?.sensitive)activeModal.close(null);p.replaceChildren();void Promise.resolve(nova.vault.lock()).catch(()=>{});}
  if(S.panel==='bookmarks'&&activeModal?.sensitive)activeModal.close(null);
  if(S.panel==='history')historyView=null;
  if(S.panel==='tabsearch')refreshTabSearch=null;
  panelEpoch++;S.panel=null;panelReturn=null;p.hidden=true;p.textContent='';p.removeAttribute('aria-labelledby');p.removeAttribute('aria-busy');markSide();
  if(restore)restoreChromeFocus(opener);
}
function panelHeader(title){return '<div class="panel-head"><h2 id="panel-heading">'+esc(title)+'</h2><button class="icon-btn panel-close" aria-label="Закрыть панель" title="Закрыть">'+svg('close',18)+'</button></div>';}
function focusPanel(p,name){const target=name==='history'?$('#hq',p)||$('.panel-close',p):name==='bookmarks'?$('#bookmark-search',p)||$('.panel-close',p):name==='tabsearch'?$('#tab-search',p)||$('.panel-close',p):$('.panel-close',p);if(usableFocus(target))target.focus();}
function renderPanel(name,focus=false,loading=false){
  const p=$('#panel'),epoch=++panelEpoch,previous=document.activeElement,wasInPanel=p.contains(previous);
  if(loading){p.innerHTML='<div class="empty-state" role="status">Загрузка…</div>';p.removeAttribute('aria-labelledby');}
  p.setAttribute('aria-busy','true');
  Promise.resolve().then(()=>{if(epoch===panelEpoch&&S.panel===name)return panels[name](p,epoch);}).then(()=>{
    if(epoch!==panelEpoch||S.panel!==name)return;
    p.removeAttribute('aria-busy');if($('#panel-heading',p))p.setAttribute('aria-labelledby','panel-heading');
    const active=document.activeElement;
    // Do not steal focus if the user moved elsewhere while async metadata loaded.
    if(focus&&(active===previous||active===document.body||!usableFocus(active)))focusPanel(p,name);
    else if(!focus&&wasInPanel&&!previous.isConnected)focusPanel(p,name);
  }).catch(()=>{
    if(epoch!==panelEpoch||S.panel!==name)return;
    p.innerHTML=panelHeader('Панель браузера')+'<p class="empty-state" role="status">Не удалось открыть панель. Повторите попытку.</p>';
    p.removeAttribute('aria-busy');p.setAttribute('aria-labelledby','panel-heading');if(document.activeElement===previous||document.activeElement===document.body)focusPanel(p,name);
  });
}
function showPanel(name) {
  const p=$('#panel');if(!panels[name])return;
  if(name==='bookmarks'&&cur()?.mode!=='normal'){toast('Закладки доступны только в обычных вкладках');return;}
  if(name==='tabsearch'&&!normalTabForSearch(cur())){toast('Поиск вкладок доступен только в обычном режиме');return;}
  if(S.panel===name){closePanel();return;}
  const opener=S.panel?panelReturn:F.open?F.previous:document.activeElement;
  closeFind(false);if(S.panel)closePanel(false);
  panelReturn=usableFocus(opener)?opener:$('#mainmenu');S.panel=name;p.hidden=false;markSide();renderPanel(name,true,true);
}
function markSide() { document.querySelectorAll('#side [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === S.panel)); }
const rerender=()=>{if(S.panel)renderPanel(S.panel);};
$('#panel').addEventListener('click',e=>{if(e.target.closest('.panel-close'))closePanel();});

/* Ordinary live tab search: chrome-only, no private scope, history or IPC. */
function normalTabForSearch(t){
  return !!t&&t.mode==='normal'&&t.partition==='persist:nova-main'&&Number.isSafeInteger(t.id)&&t.id>0;
}
function tabSearchRows(tabs,source,query){
  if(!normalTabForSearch(source)||!tabs.includes(source))return [];
  const q=typeof query==='string'?query.slice(0,256).trim().toLowerCase():'';
  const rows=[];
  for(const tab of tabs){
    if(!normalTabForSearch(tab))continue;
    const verified=verifiedLive(tab),u=verified?safeWebUrl(tab.committedUrl):null;
    const site=u?new URL(u).host:'';
    const cleanTitle=typeof tab.title==='string'?tab.title.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,160):'';
    const title=tab.failed?'Ошибка загрузки':u?(cleanTitle||site):verified&&isStart(tab.committedUrl)?'Новая вкладка':tab.loading||tab.mainPending?'Загрузка…':'Вкладка';
    if(q&&!title.toLowerCase().includes(q)&&!site.toLowerCase().includes(q))continue;
    rows.push({tab,title,site,current:tab===source});
  }
  return rows;
}
let refreshTabSearch=null;
panels.tabsearch=(p,renderEpoch=panelEpoch)=>{
  const source=cur();if(!normalTabForSearch(source))return;
  p.innerHTML=panelHeader('Найти вкладку')+'<p class="sub">Только открытые обычные вкладки. Поиск по заголовку и сайту, без истории и приватных профилей.</p><input class="field bookmark-search" id="tab-search" type="search" aria-label="Поиск по открытым вкладкам" placeholder="Название или сайт" maxlength="256" autocomplete="off" spellcheck="false"><p id="tab-search-status" class="sub" role="status" aria-live="polite"></p><div id="tab-search-list"></div>';
  const input=$('#tab-search',p),list=$('#tab-search-list',p),status=$('#tab-search-status',p);
  const stillHere=()=>renderEpoch===panelEpoch&&S.panel==='tabsearch'&&cur()===source&&normalTabForSearch(source)&&input.isConnected&&!document.hidden;
  let results=[],signature=null;
  const choose=(row)=>{
    if(!stillHere()||!document.hasFocus()||!row||!results.includes(row)||!S.tabs.includes(row.tab)||!normalTabForSearch(row.tab))return;
    closePanel(false);activate(row.tab.id);$('#tabs .tab.active')?.focus();
  };
  refreshTabSearch=()=>{
    if(!stillHere())return;
    const next=tabSearchRows(S.tabs,source,input.value);
    const key=JSON.stringify(next.map(row=>[row.tab.id,row.title,row.site,row.current]));
    if(signature===key)return;
    const focus=document.activeElement,focusedId=list.contains(focus)?focus.dataset.tabId:null;
    results=next;signature=key;list.replaceChildren();status.textContent=next.length?'Найдено: '+next.length:'Ничего не найдено';
    for(const row of next){
      const button=h('button','row link'),grow=h('span','grow'),name=h('span','t1'),detail=h('span','t2');
      button.type='button';button.dataset.tabId=String(row.tab.id);name.textContent=row.title;
      detail.textContent=[row.site,row.current?'Текущая вкладка':''].filter(Boolean).join(' · ');
      grow.append(name,detail);button.append(grow);button.onclick=()=>choose(row);list.appendChild(button);
    }
    if(focusedId){const replacement=[...list.children].find(button=>button.dataset.tabId===focusedId);(replacement||input).focus();}
  };
  input.oninput=refreshTabSearch;
  input.onkeydown=e=>{
    if((e.isComposing||e.keyCode===229)&&(e.key==='Enter'||e.key==='Escape')){e.stopPropagation();return;}
    if(e.key==='Enter'){e.preventDefault();choose(results[0]);}
  };
  refreshTabSearch();
};

/* Ordinary bookmarks: explicit local save, no private tab capture or suggestions. */
const bookmarkMessages={unavailable:'Закладки доступны только для обычных страниц.',stale:'Страница или список изменились. Повторите действие.',storage:'Не удалось подтвердить сохранение. Закладки доступны только для чтения.',capacity:'Достигнут предел закладок.',duplicate:'Эта страница уже в закладках.',invalid:'Проверьте название закладки.'};
const bookmarkNotice=result=>toast(bookmarkMessages[result?.reason]||'Не удалось выполнить действие с закладкой');
function canBookmark(t){return verifiedLive(t)&&t.mode==='normal'&&!isStart(t.committedUrl)&&!!safeWebUrl(t.committedUrl)&&t.committedUrl.length<=4096&&Number.isSafeInteger(t.wcId);}
let bookmarkAdding=false;
async function addBookmark(){
  const t=cur();
  if(bookmarkAdding||activeModal||$('#overlay').classList.contains('on'))return;
  if(!canBookmark(t)){bookmarkNotice({reason:'unavailable'});return;}
  bookmarkAdding=true;let token=null;
  try{
    closeFind(false);
    if(S.panel&&S.panel!=='bookmarks')closePanel();
    const nav=t.navGeneration,epoch=F.epoch;
    const stillHere=()=>cur()===t&&canBookmark(t)&&t.navGeneration===nav&&F.epoch===epoch&&!document.hidden&&document.hasFocus();
    const ready=await syncFindGuest();if(!ready||!stillHere())return;
    const prepared=await nova.bookmarks.prepare(t.wcId,epoch);
    if(!prepared?.ok){bookmarkNotice(prepared);return;}
    token=prepared.token;
    if(!stillHere()||!safeWebUrl(prepared.url))return;
    const values=await modal({title:'Добавить закладку',text:'Адрес: '+prepared.url+'\nЗакладка сохранится только в обычном локальном списке.',fields:[{placeholder:'Название закладки',value:prepared.title||''}],ok:'Сохранить',sensitive:true,expires:25000});
    if(!values||!stillHere())return;
    const title=values[0];if(typeof title!=='string'||!title.trim()||title.length>256){bookmarkNotice({reason:'invalid'});return;}
    const result=await nova.bookmarks.add(token,title,true);token=null;
    if(!stillHere())return;
    if(result?.ok){toast('Закладка сохранена');if(S.panel==='bookmarks')rerender();}
    else bookmarkNotice(result);
  }catch{toast('Не удалось выполнить действие с закладкой');}
  finally{if(token)await Promise.resolve(nova.bookmarks?.cancel(token)).catch(()=>{});bookmarkAdding=false;}
}
panels.bookmarks=async(p,renderEpoch=panelEpoch)=>{
  const source=cur();if(source?.mode!=='normal')return;
  p.innerHTML=panelHeader('Закладки')+'<p class="sub">Сохранённые вручную страницы обычного режима. Никаких внешних запросов для списка.</p><button class="btn primary" id="bookmark-add">Добавить текущую страницу</button><input class="field bookmark-search" id="bookmark-search" aria-label="Поиск по закладкам" placeholder="Поиск по закладкам" maxlength="256"><p id="bookmark-status" class="sub" role="status" aria-live="polite"></p><div id="bookmark-list"></div>';
  const list=$('#bookmark-list',p),search=$('#bookmark-search',p),status=$('#bookmark-status',p),add=$('#bookmark-add',p);
  const stillHere=()=>renderEpoch===panelEpoch&&S.panel==='bookmarks'&&source===cur()&&source.mode==='normal'&&list.isConnected&&!document.hidden;
  let request=0;
  add.disabled=!canBookmark(source);add.onclick=()=>void addBookmark();
  async function load(){
    const seq=++request,q=search.value;status.textContent='';list.replaceChildren();
    try{
      const ready=await syncFindGuest();if(!ready||!stillHere()||seq!==request){if(stillHere()&&seq===request)status.textContent='Закладки недоступны.';return;}
      const epoch=F.epoch,result=await nova.bookmarks.list(source.wcId,epoch,q);
      if(!stillHere()||seq!==request||epoch!==F.epoch)return;
      if(!result?.ok){status.textContent='Закладки недоступны.';return;}
      add.dataset.readOnly=String(!!result.readOnly);add.disabled=result.readOnly||!canBookmark(source);
      if(result.readOnly)status.textContent='Файл закладок доступен только для чтения. Исходные данные не перезаписываются.';
      if(!result.items.length){list.appendChild(h('p','empty-state',q?'Ничего не найдено':'Закладок пока нет. Нажмите Ctrl+D на обычной странице.'));return;}
      const valid=()=>stillHere()&&epoch===F.epoch&&seq===request&&document.hasFocus();
      for(const item of result.items){
        const row=h('div','row bookmark-row'),open=h('button','bookmark-open'),title=h('span','t1'),url=h('span','t2'),actions=h('div','actions');
        title.textContent=item.title;url.textContent=item.url;open.title=item.url;open.setAttribute('aria-label','Открыть закладку '+item.title);open.append(title,url);
        open.onclick=()=>{const u=safeWebUrl(item.url);if(valid()&&u){closePanel();navigate(u);}};
        const edit=h('button','icon-btn',svg('edit',16)),remove=h('button','icon-btn',svg('trash',16));
        edit.title='Изменить название';edit.setAttribute('aria-label','Изменить название '+item.title);
        remove.title='Удалить закладку';remove.setAttribute('aria-label','Удалить закладку '+item.title);
        edit.disabled=remove.disabled=!!result.readOnly;
        edit.onclick=async()=>{
          if(!valid())return;
          const values=await modal({title:'Изменить название',text:item.url,fields:[{placeholder:'Название закладки',value:item.title}],ok:'Сохранить',sensitive:true});
          if(!values||!valid())return;
          try{const answer=await nova.bookmarks.edit(source.wcId,epoch,result.activation,item.id,result.revision,values[0],true);if(!stillHere())return;if(answer?.ok)toast('Название сохранено');else bookmarkNotice(answer);await load();}catch{bookmarkNotice(null);}
        };
        remove.onclick=async()=>{
          if(!valid()||!await modal({title:'Удалить закладку?',text:item.title+'\n'+item.url,ok:'Удалить',danger:true,sensitive:true})||!valid())return;
          try{const answer=await nova.bookmarks.remove(source.wcId,epoch,result.activation,item.id,result.revision,true);if(!stillHere())return;if(answer?.ok)toast('Закладка удалена');else bookmarkNotice(answer);await load();}catch{bookmarkNotice(null);}
        };
        actions.append(edit,remove);row.append(open,actions);list.appendChild(row);
      }
    }catch{if(stillHere()&&seq===request)status.textContent='Закладки недоступны.';}
  }
  search.oninput=()=>void load();await load();
};

let historyClearPending=false,historyView=null;
panels.history = async (p) => {
  p.innerHTML = `${panelHeader("История")}<p class="sub">Сохраняется только в обычном режиме.</p>
    <input class="field" id="hq" placeholder="Поиск по истории" aria-label="Поиск по истории"><div id="hl"></div>
    <button class="btn danger" id="hclr">Очистить историю</button><p class="sub" id="history-clear-status" role="status"></p>`;
  const input=$('#hq',p),l=$('#hl',p),clear=$('#hclr',p),clearStatus=$('#history-clear-status',p);
  let request=0;
  const stillHere=()=>S.panel==='history'&&input.isConnected&&l.isConnected;
  const load = async () => {
    const seq=++request,q=input.value;
    if(!stillHere())return;
    const valid=()=>seq===request&&stillHere()&&!historyClearPending;
    if(historyClearPending){
      l.replaceChildren(h('div','empty-state','Очистка истории…'));l.firstElementChild.setAttribute('role','status');return;
    }
    // Pending searches must not leave the previous query's rows actionable.
    l.replaceChildren();l.appendChild(h('div','empty-state','Загрузка истории…'));
    l.firstElementChild.setAttribute('role','status');
    try{
      const items=await nova.history.list(q);
      if(!valid())return;
      l.replaceChildren();
      if(!items.length){l.appendChild(h('div','empty-state',q.trim()?'Ничего не найдено':'История пока пуста'));return;}
      for(const it of items){
        const r=h('button','row link',`<span class="grow"><span class="t1">${esc(it.title)}</span><span class="t2">${esc(it.url)}</span></span>`);
        r.type='button';r.onclick=()=>{if(!valid())return;closePanel(false);navigateOrNew(it.url);};l.appendChild(r);
      }
    }catch{
      if(valid()){l.replaceChildren(h('div','empty-state','Не удалось загрузить историю. Повторите поиск.'));l.firstElementChild.setAttribute('role','status');}
    }
  };
  const syncClear=(failed=false)=>{
    if(!stillHere())return;
    input.disabled=clear.disabled=historyClearPending;
    clearStatus.textContent=failed?'Не удалось сохранить изменение истории':'';
    void load();
  };
  historyView=syncClear;
  input.oninput = load;
  clear.onclick = async () => {
    if(historyClearPending||!stillHere())return;
    if(!await modal({title:'Очистить историю?',text:'Также очистится временный список закрытых вкладок.',ok:'Очистить',danger:true})||historyClearPending||!stillHere())return;
    // Do not lose the temporary closed-tab list if native persistence fails.
    // Keep entries closed after this confirmation independent of this request.
    const committedEntries=new Set(closedOrdinary);
    historyClearPending=true;syncClear();
    let saved=false;
    try{saved=await nova.history.clear()===true;}catch{}
    if(saved){
      for(let i=closedOrdinary.length-1;i>=0;i--)if(committedEntries.has(closedOrdinary[i]))closedOrdinary.splice(i,1);
    }
    historyClearPending=false;
    if(historyView)historyView(!saved);
    else if(!saved)toast('Не удалось сохранить изменение истории');
  };
  syncClear();
};

// Render a single changing row without recreating the whole download history.
function downloadRow(d){
  const pct = d.total>0 ? Math.max(0,Math.min(100,Math.round((d.received/d.total)*100))) : 0;
  const st = d.state === 'completed' ? 'Готово' : d.state === 'progressing' ? (d.total>0?`${pct}%`:'Загрузка…') : d.state === 'interrupted' ? 'Прервано' : 'Отменено';
  const row=h('div', 'row', `<div class="grow"><div class="t1">${esc(d.name)}</div><div class="t2">${st}</div>${d.state === 'progressing' ? `<div class="bar${d.total>0?'':' indeterminate'}" role="progressbar" aria-label="Ход загрузки"${d.total>0?` aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"`:''}><i style="width:${d.total>0?pct:35}%"></i></div>` : ''}</div>`);
  row.id='download-row-'+d.id;
  return row;
}
panels.downloads = (p) => {
  if(!$('#dl',p))p.innerHTML = panelHeader('Загрузки')+'<p class="sub">Обычные HTTPS-загрузки требуют выбора файла. В приватных вкладках загрузки отключены.</p><div id="dl"></div>';
  const l = $('#dl', p);l.textContent='';
  if (!S.dl.size) l.innerHTML = '<div class="empty-state">Загрузок пока нет</div>';
  for (const d of [...S.dl.values()].reverse()) l.appendChild(downloadRow(d));
};
function updateDownloadRow(p,d){
  const l=$('#dl',p);if(!l){panels.downloads(p);return;}
  const row=downloadRow(d),existing=document.getElementById(row.id);
  if(existing?.parentElement===l){existing.replaceWith(row);return;}
  if(l.firstElementChild?.classList.contains('empty-state'))l.replaceChildren();
  l.prepend(row);
}

panels.envs = async (p,epoch=panelEpoch) => {
  await refreshEnvs();if(epoch!==panelEpoch||S.panel!=='envs')return;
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
    const rb = h('button', 'icon-btn', '✎'); rb.title = 'Переименовать';rb.setAttribute('aria-label','Переименовать среду '+env.name);
    rb.onclick = async () => { const v = await modal({ title: 'Название среды', fields: [{ value: env.name }] }); if (v && v[0].trim()) { const changed=await nova.envs.rename(env.id,v[0]);if(!changed){toast('Не удалось сохранить имя среды');return;} await refreshEnvs(); S.tabs.forEach((t) => { if (t.env && t.env.id === env.id) t.env.name=changed.name; }); renderTabs(); updateBadge(cur()); rerender(); } };
    const db = h('button', 'icon-btn', svg('trash', 16)); db.title = 'Удалить среду полностью';db.setAttribute('aria-label','Удалить среду '+env.name);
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

panels.vault=async(p,renderEpoch=panelEpoch)=>{
  const epoch=vaultEpoch;const st=await Promise.resolve(nova.vault.status()).catch(()=>null);
  if(renderEpoch!==panelEpoch||epoch!==vaultEpoch||S.panel!=='vault')return;
  clearVaultExpiry();
  p.innerHTML=panelHeader('Сохранённые пароли')+'<p class="sub">Добавляйте пароли вручную. Они шифруются хранилищем ОС; PIN ограничивает доступ в интерфейсе. Автосохранение и автозаполнение выключены.</p><div id="vb"></div>';
  const b=$('#vb',p);
  if(!st?.available){b.innerHTML='<p class="sub">Защищённое хранилище системы недоступно на этом устройстве.</p>';return;}
  if(!st.unlocked){
    const btn=h('button','btn primary');btn.textContent=st.hasPin?'Разблокировать':'Создать PIN';
    btn.onclick=async()=>{if(await ensureUnlocked())rerender();};b.appendChild(btn);return;
  }
  armVaultExpiry(st,epoch,b);
  const toolbar=h('div','actions vault-toolbar'),add=h('button','btn primary','Добавить пароль'),lock=h('button','btn','Заблокировать');
  add.onclick=()=>void manualPassword(b);lock.onclick=()=>void lockVaultView();toolbar.append(add,lock);b.appendChild(toolbar);
  const items=await Promise.resolve(nova.vault.list()).catch(()=>null);
  if(renderEpoch!==panelEpoch||epoch!==vaultEpoch||S.panel!=='vault'||!b.isConnected)return;
  if(!Array.isArray(items)){void lockVaultView();return;}
  if(!items.length)b.appendChild(h('p','sub','Сохранённых паролей нет.'));
  for(const it of items){
    const r=h('div','row'),grow=h('div','grow'),site=h('div','t1'),user=h('div','t2');
    site.textContent=it.origin?host(it.origin):'Старая запись без сведений';site.title=it.origin||'';
    user.textContent=it.username||'без имени';user.title=it.username||'';grow.append(site,user);r.appendChild(grow);
    if(!it.modifiable){const note=h('span','sub','Сохранена');note.title='Старые сведения не позволяют однозначно выбрать запись. Данные не изменены.';r.appendChild(note);b.appendChild(r);continue;}
    const a=h('div','actions');
    const sb=h('button','btn','Показать');
    sb.onclick=async()=>{
      const current=vaultEpoch;let pw=await Promise.resolve(nova.vault.reveal(it.id,it.revision)).catch(()=>null);
      try{
        if(!vaultStillHere(current,b))return;
        if(typeof pw!=='string'){toast('Не удалось показать пароль. Разблокируйте хранилище снова.');return;}
        await modal({title:host(it.origin),text:(it.username||'без имени')+'\n'+pw,ok:'Закрыть',cancel:'',sensitive:true,expires:15000});
      }finally{pw=null;}
    };
    const eb=h('button','icon-btn',svg('edit',16));eb.title='Редактировать';eb.setAttribute('aria-label','Редактировать пароль для '+host(it.origin));eb.onclick=()=>void manualPassword(b,it);
    const db=h('button','icon-btn',svg('trash',16));db.title='Удалить';db.setAttribute('aria-label','Удалить пароль для '+host(it.origin));
    db.onclick=async()=>{
      const current=vaultEpoch;
      if(!await modal({title:'Удалить пароль?',text:'Сайт: '+it.origin+'\nПользователь: '+(it.username||'без имени'),ok:'Удалить',danger:true,sensitive:true,expires:30000})||!vaultStillHere(current,b))return;
      const ok=await Promise.resolve(nova.vault.remove(it.id,it.revision,true)).catch(()=>false);
      if(!vaultStillHere(current,b))return;
      if(ok)rerender();else toast('Не удалось подтвердить удаление. Запись не изменена.');
    };
    a.append(sb,eb,db);r.appendChild(a);b.appendChild(r);
  }
};

function themeSample(id){
  const sample=h('span','theme-sample');sample.setAttribute('aria-hidden','true');
  TimurThemes.apply(sample,id);
  const title=h('span','theme-sample-title'),dot=h('i'),tab=h('i'),body=h('span','theme-sample-body'),line=h('i'),accent=h('i');
  title.append(dot,tab);body.append(line,accent);sample.append(title,body);
  return sample;
}
function renderThemePicker(p){
  const grid=$('#theme-grid',p),status=$('#theme-status',p);
  for(const opt of TimurThemes.options){
    const card=h('label','theme-card'),radio=h('input','theme-radio');
    radio.type='radio';radio.name='browser-theme';radio.value=opt.id;radio.checked=cfg.theme===opt.id;
    radio.setAttribute('aria-label',opt.label);
    const preview=h('span','theme-preview');
    if(opt.id==='system')preview.append(themeSample('dark'),themeSample('light'));
    else preview.append(themeSample(opt.id));
    const name=h('span','theme-name');name.textContent=opt.label;
    const mark=h('span','theme-mark');mark.innerHTML='<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg>';
    card.append(radio,preview,name,mark);grid.appendChild(card);
    radio.onchange=()=>{
      if(!radio.checked)return;
      const previous=cfg.theme,next=TimurThemes.preference(radio.value);
      if(next===previous)return;
      cfg.theme=next;
      try{saveCfg();}catch{cfg.theme=previous;const prior=[...grid.querySelectorAll('input')].find(x=>x.value===previous);if(prior)prior.checked=true;toast('Не удалось сохранить оформление');return;}
      applyTheme();refreshLocalStarts();status.textContent='Выбрана тема: '+opt.label;
    };
  }
}
panels.settings = (p) => {
  p.innerHTML = `${panelHeader('Настройки')}<p class="sub">TimurBrowser ${esc(S.info.version)}</p>
    <h3>Внешний вид</h3><fieldset id="theme" class="theme-picker"><legend>Тема браузера</legend><p class="sub theme-note">Спокойные цвета интерфейса и новой вкладки. Сами сайты не перекрашиваются.</p><div id="theme-grid" class="theme-grid"></div><span id="theme-status" class="visually-hidden" role="status" aria-live="polite"></span></fieldset>
    ${S.sessionReadOnly?'<h3>Восстановление вкладок</h3><p class="sub">Исходная сессия не перезаписывается автоматически.</p><button class="btn" id="session-replace">Сохранить текущие вкладки вместо старых</button>':''}
    <h3>Поиск и профили</h3>
    <label for="se">Поисковая система</label>
    <select class="field" id="se" style="margin-top:6px">${Object.entries(ENG).map(([k, v]) => `<option value="${k}"${k === cfg.engine ? ' selected' : ''}>${v[0]}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="une"${cfg.ultraNewEnv ? ' checked' : ''}><span>Ссылки из вкладки Ultra открывать в новой изолированной среде. Касается явно выбранных ссылок. Сайтовые всплывающие окна временно заблокированы; вход через них может не работать.</span></label>
    `;
  const recovery=$('#session-replace',p);if(recovery)recovery.onclick=async()=>{if(!await modal({title:'Заменить старую сессию?',text:'Список старых вкладок будет заменён текущими. Данные сайтов, история и пароли не очищаются.',ok:'Заменить',danger:true}))return;S.sessionReadOnly=false;if(persist())toast('Текущая сессия сохранена');rerender();};
  renderThemePicker(p);
  const engine=$('#se', p),ultra=$('#une', p);
  engine.onchange=()=>{
    const previous=cfg.engine;
    if(!savePreference('engine',engine.value)){engine.value=cfg.engine;toast('Не удалось сохранить поисковую систему. Предыдущая настройка оставлена без изменений.');return;}
    if(cfg.engine!==previous)refreshLocalStarts();
  };
  ultra.onchange=()=>{
    if(!savePreference('ultraNewEnv',ultra.checked)){ultra.checked=Boolean(cfg.ultraNewEnv);toast('Не удалось сохранить настройку Ultra. Предыдущая настройка оставлена без изменений.');}
  };
};

/* ============ справка по существующим командам ============ */
// The guide is read-only. Add new entries only alongside working handlers.
const SHORTCUTS=[
  ['Вкладки',[
    ['Новая вкладка','Ctrl + T'],['Инкогнито','Ctrl + Shift + N'],['Отдельный профиль Ultra','Ctrl + Shift + U'],
    ['Закрыть вкладку','Ctrl + W'],['Вернуть закрытую обычную вкладку','Ctrl + Shift + T'],
    ['Следующая вкладка','Ctrl + Tab'],['Предыдущая вкладка','Ctrl + Shift + Tab'],
    ['Выбор вкладки в полосе вкладок','← / →, Home / End']
  ]],['Навигация',[
    ['Адресная строка','Ctrl + L'],['Добавить обычную закладку','Ctrl + D'],['Обновить','Ctrl + R'],['Назад','Alt + ←'],['Вперёд','Alt + →']
  ]],['Поиск на странице',[
    ['Открыть поиск','Ctrl + F'],['Следующее совпадение','Enter / F3'],['Предыдущее совпадение','Shift + Enter / Shift + F3']
  ]],['Управление интерфейсом',[
    ['Следующий элемент','Tab'],['Предыдущий элемент','Shift + Tab'],['Закрыть открытый поиск, меню или панель','Esc'],
    ['Увеличить / уменьшить масштаб вкладки','Ctrl + + / Ctrl + −'],['Сбросить масштаб вкладки','Ctrl + 0'],['Инструменты разработчика','F12']
  ]]
];
panels.shortcuts=(p)=>{
  p.innerHTML=panelHeader('Горячие клавиши')+'<p class="sub">Сочетания для Windows. Поиск, вкладки и настройки доступны с клавиатуры.</p>';
  for(const [group,items] of SHORTCUTS){
    const header=h('h3');header.textContent=group;
    const dl=h('dl','shortcut-list');
    for(const [label,keys] of items){
      const row=h('div','shortcut-row'),dt=h('dt'),dd=h('dd'),kbd=h('kbd');
      dt.textContent=label;kbd.textContent=keys;dd.append(kbd);row.append(dt,dd);dl.append(row);
    }
    p.append(header,dl);
  }
  const note=h('p','sub');note.textContent='Enter и Shift + Enter переключают совпадения, когда открыт поиск на странице. Инкогнито и Ultra из списка закрытых вкладок не восстанавливаются.';p.append(note);
};

/* ============ команды и события ============ */
const newMenu = (anchor) => popupMenu(anchor, [
  { icon: 'plus', label: 'Новая вкладка', fn: () => openOrdinaryFromChrome() },
  { icon: 'mask', label: 'Инкогнито', fn: () => openTab({ mode: 'incognito' }) },
  { icon: 'bolt', label: 'Ultra Incognito (новая среда)', fn: () => openTab({ mode: 'ultra' }) }
]);

function cmd(c) {
  if(activeModal)return;
  activeMenu?.close(false);
  const t = cur(), i = S.tabs.indexOf(t);
  switch (c) {
    case 'bookmark': void addBookmark();break;
    case 'bookmark-unavailable': bookmarkNotice({reason:'unavailable'});break;
    case 'zoomin': void shortcutZoom('in');break;
    case 'zoomout': void shortcutZoom('out');break;
    case 'zoomreset': void shortcutZoom('reset');break;
    case 'reopen': void reopenClosed();break;
    case 'find': openFind();break;
    case 'findclose': closeFind();break;
    case 'findnext': stepFind('next');break;
    case 'findprev': stepFind('prev');break;
    case 'newtab': openOrdinaryFromChrome(); break;
    case 'newincog': openTab({ mode: 'incognito' }); break;
    case 'newultra': openTab({ mode: 'ultra' }); break;
    case 'close': if (t) closeTab(t.id); break;
    case 'next': case 'prev': {
      if(!S.tabs.length)break;
      if(S.panel)closePanel(false);closeFind(false);if(document.activeElement===$('#addr'))$('#addr').blur();
      const target=S.tabs[(i+(c==='next'?1:-1)+S.tabs.length)%S.tabs.length];activate(target.id);
      $('#tabs .active')?.focus();break;
    }
    case 'addr': if(S.panel)closePanel(false);closeFind(false);$('#addr').focus();$('#addr').select();break;
    case 'reload': reloadCurrent();break;
    case 'back': nativeHistory(t,'back');break;
    case 'forward': nativeHistory(t,'forward');break;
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
  $('#siteinfo').innerHTML=svg('globe');$('.load-error-icon').innerHTML=svg('warning',26);
  $('#find-prev').innerHTML=svg('chev');$('#find-prev').style.transform='rotate(180deg)';
  $('#find-next').innerHTML=svg('chev');$('#find-close').innerHTML=svg('close');
  $('#find-prev').onclick=()=>stepFind('prev');$('#find-next').onclick=()=>stepFind('next');$('#find-close').onclick=()=>closeFind();
  $('#find-input').oninput=scheduleFind;
  $('#find-input').onkeydown=e=>{
    if((e.isComposing||e.keyCode===229)&&(e.key==='Enter'||e.key==='Escape')){e.stopPropagation();return;}
    if(e.key==='Enter'){e.preventDefault();e.stopPropagation();stepFind(e.shiftKey?'prev':'next');}
  };
  $('#error-retry').onclick=()=>void retryFailed(true);$('#error-back').onclick=()=>cmd('back');
  $('#homebtn').onclick=()=>{const t=cur();if(t)navigate(startUrl(t.mode),true);};
  $('#downloadbtn').onclick=()=>showPanel('downloads');
  $('#mainmenu').onclick=()=>popupMenu($('#mainmenu'),[
    {icon:'plus',label:'Новая вкладка',fn:()=>openOrdinaryFromChrome()},
    {icon:'reopen',label:'Вернуть закрытую вкладку',fn:()=>void reopenClosed()},
    {icon:'mask',label:'Инкогнито',fn:()=>openTab({mode:'incognito'})},
    {icon:'bolt',label:'Новый профиль Ultra',fn:()=>openTab({mode:'ultra'})},null,
    {icon:'home',label:'Домашняя страница',fn:()=>{const t=cur();if(t){closePanel();navigate(startUrl(t.mode),true);}}},
    {icon:'search',label:'Найти на странице',fn:openFind},
    {icon:'layers',label:'Найти вкладку',fn:()=>showPanel('tabsearch')},
    {zoom:true},
    {icon:'bookmark',label:'Закладки',fn:()=>showPanel('bookmarks')},
    {icon:'clock',label:'История',fn:()=>showPanel('history')},
    {icon:'download',label:'Загрузки',fn:()=>showPanel('downloads')},
    {icon:'layers',label:'Профили Ultra',fn:()=>showPanel('envs')},
    {icon:'lock',label:'Сохранённые пароли',fn:()=>showPanel('vault')},null,
    {icon:'gear',label:'Настройки',fn:()=>showPanel('settings')},
    {icon:'info',label:'Горячие клавиши',fn:()=>showPanel('shortcuts')}
  ]);
  $('#siteinfo').onclick=()=>{
    const t=cur(),verified=verifiedLive(t),u=verified&&!isStart(t.committedUrl)?safeWebUrl(t.committedUrl):null;
    const text=!verified?'Соединение с сайтом ещё не подтверждено.':u?(new URL(u).protocol==='https:'?'HTTPS шифрует соединение, но не гарантирует, что сайт безопасен.':'HTTP не шифрует данные. Не вводите пароли или платёжные данные.')+'\n'+new URL(u).origin:'Стартовая страница хранится локально. Запрос отправляется выбранной поисковой системе только после ввода.';
    modal({title:'Сведения о странице',text,ok:'Закрыть',cancel:''});
  };
  const hideSensitive=()=>{vaultEpoch++;retryFocusEpoch++;if(activeModal?.sensitive)activeModal.close(null);if(S.panel==='vault')closePanel(false);else{if(S.panel==='bookmarks'||S.panel==='tabsearch')closePanel(false);void nova.vault.lock().catch(()=>{});}};
  window.addEventListener('blur',hideSensitive);document.addEventListener('visibilitychange',()=>{if(document.hidden){hideSensitive();closeFind(false);}});
  document.addEventListener('keydown',e=>{
    if(activeModal||$('#overlay').classList.contains('on'))return;
    // Let IME confirmation/cancellation finish without invoking chrome shortcuts.
    if((e.isComposing||e.keyCode===229)&&(e.key==='Enter'||e.key==='Escape'))return;
    if(e.key.toLowerCase()==='t'&&(e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey){e.preventDefault();if(!e.repeat)void reopenClosed();}
    else if((e.ctrlKey||e.metaKey)&&!e.altKey&&['+','='].includes(e.key)){e.preventDefault();if(!e.repeat)void shortcutZoom('in');}
    else if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key==='-'){e.preventDefault();if(!e.repeat)void shortcutZoom('out');}
    else if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key==='0'){e.preventDefault();if(!e.repeat)void shortcutZoom('reset');}
    else if(e.key.toLowerCase()==='d'&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){e.preventDefault();if(!e.repeat)void addBookmark();}
    else if(e.key.toLowerCase()==='f'&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){e.preventDefault();openFind();}
    else if(F.open&&e.key==='Escape'){e.preventDefault();closeFind();}
    else if(F.open&&e.key==='F3'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();stepFind(e.shiftKey?'prev':'next');}
    else if(e.key==='Escape'&&S.panel){e.preventDefault();closePanel();}
  });

  $('#newtab').onclick = () => openOrdinaryFromChrome();
  $('#newtab').oncontextmenu = (e) => { e.preventDefault(); newMenu($('#newtab')); };
  $('#newmenu').onclick = () => newMenu($('#newmenu'));
  $('#back').onclick = () => cmd('back'); $('#fwd').onclick = () => cmd('forward');
  $('#reload').onclick = () => { const t = cur(); if (!t) return; if(t.loading||t.mainPending){if(F.tab===t)closeFind(false);const explicit=TimurNavigation.explicitCurrent(t,t.navGeneration);if(explicit)cancelExplicit(t,t.wv,true);else cancelRaw(t,t.wv);}else cmd('reload'); };
  $('#keybtn').onclick = () => showPanel('vault');
  $('#badge').onclick = () => { const t = cur(); if (t && t.mode === 'ultra') showPanel('envs'); };
  const addr = $('#addr');
  addr.onfocus = () => addr.select();
  addr.onkeydown = (e) => {
    // Enter/Escape can confirm or cancel an IME composition, not navigation.
    // Let the IME handle them, but keep the keystroke out of chrome shortcuts.
    if ((e.isComposing || e.keyCode === 229) && (e.key === 'Enter' || e.key === 'Escape')) {
      e.stopPropagation();
      return;
    }
    if (e.key === 'Enter') {
      const u=toUrl(addr.value);addr.blur();if(!u)return;
      if(cur())navigate(u);
      else {
        const request=++emptyRecoveryEpoch;
        void openTab({mode:'normal',url:u,beforeCreate:()=>!S.tabs.length&&emptyRecoveryEpoch===request});
      }
    }
    else if (e.key === 'Escape') { e.preventDefault();addr.blur();setAddr(cur());focusActiveSurface(); }
  };
  addr.onblur = () => setAddr(cur());

  nova.on('cmd', cmd);
  nova.on('find:result',receiveFind);
  nova.on('find:closed',result=>{if(F.open&&result?.wcId===F.tab?.wcId&&result.epoch===F.epoch)closeFind(result.restore===true);});
  nova.on('storage:error',()=>{S.info.storageReadOnly=true;if(S.panel==='vault')closePanel();toast('Не удалось подтвердить сохранение локальных данных. Запись отключена.');});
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
    if (S.panel === 'downloads') updateDownloadRow($('#panel'),d);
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
