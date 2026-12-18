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
const cfg = Object.assign({ engine: 'google', ultraNewEnv: true }, JSON.parse(localStorage.getItem('nova.cfg') || '{}'));
const saveCfg = () => localStorage.setItem('nova.cfg', JSON.stringify(cfg));

const S = { tabs: [], active: null, seq: 0, info: null, incog: null, envs: [], panel: null, dl: new Map(), barTab: null };
const cur = () => S.tabs.find((t) => t.id === S.active) || null;
const startUrl = (mode) => `${S.info.startUrl}?mode=${mode}&se=${cfg.engine}`;
const isStart = (u) => !u || u.startsWith(S.info.startUrl);

function toUrl(t) {
  t = t.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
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

function modal({ title, text = '', fields = [], ok = 'ОК', cancel = 'Отмена', danger = false }) {
  return new Promise((res) => {
    const o = $('#overlay'); o.innerHTML = ''; o.classList.add('on');
    const bg = h('div', 'modal-bg'); const m = h('div', 'modal');
    m.innerHTML = `<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}`;
    const inputs = fields.map((f) => {
      const i = h('input', 'field'); i.type = f.type || 'text'; i.placeholder = f.placeholder || ''; i.value = f.value || '';
      i.autocomplete = 'off'; m.appendChild(i); return i;
    });
    const act = h('div', 'actions');
    const c = h('button', 'btn'); c.textContent = cancel;
    const k = h('button', 'btn ' + (danger ? 'danger' : 'primary')); k.textContent = ok;
    if (cancel) act.appendChild(c); act.appendChild(k); m.appendChild(act); bg.appendChild(m); o.appendChild(bg);
    const close = (v) => { o.classList.remove('on'); o.innerHTML = ''; res(v); };
    c.onclick = () => close(null);
    k.onclick = () => close(inputs.length ? inputs.map((i) => i.value) : true);
    bg.onmousedown = (e) => { if (e.target === bg) close(null); };
    m.onkeydown = (e) => { if (e.key === 'Enter') k.click(); if (e.key === 'Escape') close(null); };
    (inputs[0] || k).focus();
  });
}

function popupMenu(anchor, items) {
  const o = $('#overlay'); o.innerHTML = ''; o.classList.add('on');
  const bg = h('div', 'modal-bg'); bg.style.background = 'transparent'; bg.style.alignItems = 'flex-start'; bg.style.justifyContent = 'flex-start';
  const m = h('div', 'menu'); const r = anchor.getBoundingClientRect();
  m.style.top = r.bottom + 6 + 'px'; m.style.left = Math.max(8, Math.min(r.left, innerWidth - 250)) + 'px';
  const close = () => { o.classList.remove('on'); o.innerHTML = ''; };
  for (const it of items) {
    const b = h('button', '', `${svg(it.icon, 16)}<span>${esc(it.label)}</span>`);
    b.onclick = () => { close(); it.fn(); }; m.appendChild(b);
  }
  bg.onmousedown = (e) => { if (e.target === bg) close(); };
  bg.onkeydown = (e) => { if (e.key === 'Escape') close(); };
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
  const mode = o.mode || 'normal';
  let env = o.env || null, partition;
  if (mode === 'normal') partition = 'persist:nova-main';
  else if (mode === 'incognito') { if (!S.incog) S.incog = 'nova-incog-' + rand(); partition = S.incog; }
  else {
    if (!env) { env = await nova.envs.create(); await refreshEnvs(); }
    partition = 'persist:ultra-' + env.id; nova.envs.touch(env.id);
  }
  await nova.prepare(partition, mode);
  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition); wv.setAttribute('allowpopups', '');
  wv.setAttribute('src', o.url || startUrl(mode));
  const t = { id: ++S.seq, mode, env, partition, wv, title: '', url: o.url || '', loading: false, ready: false, wcId: null, fav: null };
  bindWebview(t);
  $('#views').appendChild(wv);
  const at = o.after ? S.tabs.indexOf(o.after) : -1;
  if (at >= 0) S.tabs.splice(at + 1, 0, t); else S.tabs.push(t);
  if (o.activate !== false) activate(t.id); else renderTabs();
  persist();
  return t;
}

function bindWebview(t) {
  const wv = t.wv, on = (ev, fn) => wv.addEventListener(ev, fn);
  on('dom-ready', () => { t.ready = true; try { t.wcId = wv.getWebContentsId(); } catch { /* ignore */ } if (t.id === S.active) updateNav(); });
  on('did-start-loading', () => { t.loading = true; renderTabs(); if (t.id === S.active) updateNav(); });
  on('did-stop-loading', () => { t.loading = false; renderTabs(); if (t.id === S.active) updateNav(); });
  on('page-title-updated', (e) => {
    t.title = e.title; renderTabs();
    if (t.mode === 'normal' && !isStart(t.url)) nova.history.add(t.url, t.title);
  });
  const nav = (e) => {
    if (e.isMainFrame === false) return;
    t.url = e.url;
    if (t.id === S.active) { setAddr(t); updateNav(); }
    persist();
    if (t.mode === 'normal' && !isStart(e.url)) nova.history.add(e.url, t.title || e.url);
  };
  on('did-navigate', nav); on('did-navigate-in-page', nav);
  on('page-favicon-updated', (e) => { if (t.mode === 'normal' && e.favicons && e.favicons[0]) { t.fav = e.favicons[0]; renderTabs(); } });
  on('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3 && t.id === S.active) toast('Не удалось загрузить страницу: ' + e.errorDescription); });
  on('ipc-message', (e) => {
    if (e.channel === 'pw-submit') onPwSubmit(t, e.args[0]);
    else if (e.channel === 'pw-need') onPwNeed(t, e.args[0]);
  });
}

function activate(id) {
  S.active = id;
  for (const t of S.tabs) t.wv.classList.toggle('active', t.id === id);
  const t = cur();
  if (S.barTab !== id) hideBar();
  setAddr(t); updateBadge(t); updateNav(); renderTabs(); persist();
  if (t && isStart(t.url)) { try { t.wv.focus(); } catch { /* ignore */ } }
}

async function closeTab(id) {
  const i = S.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const t = S.tabs[i];
  S.tabs.splice(i, 1); t.wv.remove();
  if (t.mode === 'incognito' && !S.tabs.some((x) => x.mode === 'incognito')) { const p = S.incog; S.incog = null; nova.incogReset(p); }
  if (!S.tabs.length) await openTab();
  else if (S.active === id) activate(S.tabs[Math.min(i, S.tabs.length - 1)].id);
  else renderTabs();
  persist();
}

function renderTabs() {
  const box = $('#tabs'); box.textContent = '';
  for (const t of S.tabs) {
    const e = h('div', `tab ${t.mode}${t.id === S.active ? ' active' : ''}`);
    e.setAttribute('role', 'tab');
    if (t.mode === 'ultra') e.style.setProperty('--tc', t.env.color);
    const label = t.mode === 'ultra' ? `Ultra · ${t.env.name}` : t.mode === 'incognito' ? 'Инкогнито' : '';
    const title = t.title || (isStart(t.url) ? 'Новая вкладка' : t.url || 'Загрузка…');
    e.title = label ? `${label}\n${title}` : title;
    let icon;
    if (t.loading) icon = '<div class="spin"></div>';
    else if (t.mode === 'normal') icon = t.fav ? `<img src="${esc(t.fav)}" alt="">` : svg('globe', 16);
    else icon = svg(t.mode === 'ultra' ? 'bolt' : 'mask', 16);
    e.innerHTML = `<span class="ti">${icon}</span><span class="tt">${esc(title)}</span>`;
    const x = h('button', 'tx', svg('close', 12)); x.setAttribute('aria-label', 'Закрыть вкладку');
    x.onclick = (ev) => { ev.stopPropagation(); closeTab(t.id); };
    e.appendChild(x);
    e.onclick = () => activate(t.id);
    e.onauxclick = (ev) => { if (ev.button === 1) closeTab(t.id); };
    box.appendChild(e);
  }
}

function setAddr(t) {
  const a = $('#addr');
  if (document.activeElement === a) return;
  a.value = t && !isStart(t.url) ? t.url : '';
}

function updateBadge(t) {
  const b = $('#badge');
  b.hidden = !t || t.mode === 'normal'; b.classList.remove('clickable');
  if (b.hidden) return;
  if (t.mode === 'incognito') { b.textContent = 'Инкогнито'; b.style.setProperty('--bc', 'var(--incog)'); b.title = 'История и cookie удалятся после закрытия'; }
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
}

function navigate(u) {
  const t = cur(); if (!t || !u) return;
  try { t.wv.loadURL(u).catch(() => {}); } catch { t.wv.setAttribute('src', u); }
}
function navigateOrNew(u) {
  const t = cur();
  if (t && t.mode === 'normal') navigate(u); else openTab({ mode: 'normal', url: u });
}

function persist() {
  if (!S.info) return;
  const keep = S.tabs.filter((t) => t.mode !== 'incognito');
  const a = cur();
  localStorage.setItem('nova.session', JSON.stringify({
    list: keep.map((t) => ({ mode: t.mode, env: t.env && t.env.id, url: isStart(t.url) ? null : t.url || null })),
    active: a ? Math.max(0, keep.indexOf(a)) : 0
  }));
}

/* ============ пароли ============ */
async function ensureUnlocked() {
  const st = await nova.vault.status();
  if (!st.available) { toast('Защищённое хранилище системы недоступно'); return false; }
  if (st.unlocked) return true;
  if (!st.hasPin) {
    const r = await modal({ title: 'Создайте PIN', text: 'PIN защищает доступ к паролям. Минимум 4 символа.', fields: [{ type: 'password', placeholder: 'PIN' }, { type: 'password', placeholder: 'Повторите PIN' }], ok: 'Создать' });
    if (!r) return false;
    if (r[0] !== r[1] || r[0].length < 4) { toast('PIN не совпал или короче 4 символов'); return false; }
    return nova.vault.setPin(r[0]);
  }
  for (let i = 0; i < 3; i++) {
    const r = await modal({ title: 'Введите PIN', fields: [{ type: 'password', placeholder: 'PIN' }], ok: 'Разблокировать' });
    if (!r) return false;
    if (await nova.vault.unlock(r[0])) return true;
    toast('Неверный PIN');
  }
  return false;
}

async function onPwSubmit(t, { origin, username, password }) {
  if (t.mode === 'incognito' || !password) return;
  const st = await nova.vault.check(origin, username, password);
  if (st === 'same') return;
  const upd = st === 'update';
  showBar(t, `${svg('lock', 16)} ${upd ? 'Обновить' : 'Сохранить'} пароль для <b>${esc(host(origin))}</b>${username ? ` (${esc(username)})` : ''}?`, [
    { label: upd ? 'Обновить' : 'Сохранить', primary: true, fn: async () => {
      if (!(await ensureUnlocked())) return;
      if (await nova.vault.save(origin, username, password, t.env && t.env.id)) toast('Пароль сохранён');
    } },
    { label: 'Не сейчас' }
  ]);
}

async function onPwNeed(t, { origin }) {
  const r = await nova.vault.find(origin);
  if (!r.count) return;
  const fill = (it) => t.wv.send('pw-fill', { username: it.username, password: it.password });
  if (!r.locked) return fill(r.item);
  showBar(t, `${svg('lock', 16)} Есть сохранённый пароль для <b>${esc(host(origin))}</b>`, [
    { label: 'Заполнить', primary: true, fn: async () => {
      if (!(await ensureUnlocked())) return;
      const r2 = await nova.vault.find(origin); if (r2.item) fill(r2.item);
    } },
    { label: 'Скрыть' }
  ]);
}

/* ============ панели ============ */
const panels = {};
function showPanel(name) {
  const p = $('#panel');
  if (S.panel === name) { S.panel = null; p.hidden = true; markSide(); return; }
  S.panel = name; p.hidden = false; markSide(); panels[name](p);
}
function markSide() { document.querySelectorAll('#side [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === S.panel)); }
const rerender = () => { if (S.panel) panels[S.panel]($('#panel')); };

panels.history = async (p) => {
  p.innerHTML = `<h2>История</h2><p class="sub">Сохраняется только в обычном режиме.</p>
    <input class="field" id="hq" placeholder="Поиск по истории"><div id="hl"></div>
    <button class="btn danger" id="hclr">Очистить историю</button>`;
  const load = async () => {
    const items = await nova.history.list($('#hq', p).value); const l = $('#hl', p); l.textContent = '';
    if (!items.length) l.innerHTML = '<p class="sub">Пока пусто.</p>';
    for (const it of items) {
      const r = h('div', 'row link', `<div class="grow"><div class="t1">${esc(it.title)}</div><div class="t2">${esc(it.url)}</div></div>`);
      r.onclick = () => navigateOrNew(it.url); l.appendChild(r);
    }
  };
  $('#hq', p).oninput = load;
  $('#hclr', p).onclick = async () => { if (await modal({ title: 'Очистить историю?', ok: 'Очистить', danger: true })) { await nova.history.clear(); load(); } };
  load();
};

panels.downloads = (p) => {
  p.innerHTML = '<h2>Загрузки</h2><p class="sub">Файлы сохраняются туда, куда вы укажете.</p><div id="dl"></div>';
  const l = $('#dl', p);
  if (!S.dl.size) l.innerHTML = '<p class="sub">Загрузок пока нет.</p>';
  for (const d of [...S.dl.values()].reverse()) {
    const pct = d.total ? Math.round((d.received / d.total) * 100) : 0;
    const st = d.state === 'completed' ? 'Готово' : d.state === 'progressing' ? `${pct}%` : 'Отменено';
    l.appendChild(h('div', 'row', `<div class="grow"><div class="t1">${esc(d.name)}</div><div class="t2">${st}</div>${d.state === 'progressing' ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}</div>`));
  }
};

panels.envs = async (p) => {
  await refreshEnvs();
  p.innerHTML = `<h2>Среды Ultra</h2><p class="sub">Каждая среда хранит свои cookie, входы и данные сайтов отдельно. Закрытие вкладки не удаляет среду: входы остаются. Удалить среду полностью можно здесь.</p>
    <button class="btn primary" id="envnew" style="margin-bottom:12px">Новая среда</button><div id="el"></div>`;
  $('#envnew', p).onclick = () => openTab({ mode: 'ultra' }).then(rerender);
  const l = $('#el', p);
  if (!S.envs.length) l.innerHTML = '<p class="sub">Пока нет сред. Откройте вкладку Ultra Incognito.</p>';
  for (const env of S.envs) {
    const open = S.tabs.filter((t) => t.env && t.env.id === env.id).length;
    const r = h('div', 'row');
    r.innerHTML = `<span class="dot" style="--c:${env.color}"></span><div class="grow"><div class="t1">${esc(env.name)}</div><div class="t2">${open ? `Открыта вкладок: ${open}` : 'Закрыта, данные сохранены'}</div></div>`;
    const a = h('div', 'actions');
    const ob = h('button', 'btn', 'Открыть'); ob.onclick = () => { const ex = S.tabs.find((t) => t.env && t.env.id === env.id); if (ex) activate(ex.id); else openTab({ mode: 'ultra', env }); rerender(); };
    const rb = h('button', 'icon-btn', '✎'); rb.title = 'Переименовать';
    rb.onclick = async () => { const v = await modal({ title: 'Название среды', fields: [{ value: env.name }] }); if (v && v[0].trim()) { await nova.envs.rename(env.id, v[0]); await refreshEnvs(); S.tabs.forEach((t) => { if (t.env && t.env.id === env.id) t.env.name = v[0].trim().slice(0, 40); }); renderTabs(); updateBadge(cur()); rerender(); } };
    const db = h('button', 'icon-btn', svg('trash', 16)); db.title = 'Удалить среду полностью';
    db.onclick = async () => {
      if (!(await modal({ title: `Удалить «${env.name}»?`, text: 'Будут стёрты cookie, входы, кэш и все данные этой среды. Это нельзя отменить.', ok: 'Удалить', danger: true }))) return;
      for (const t of S.tabs.filter((x) => x.env && x.env.id === env.id)) await closeTab(t.id);
      await nova.envs.remove(env.id); toast('Среда удалена'); rerender();
    };
    a.append(ob, rb, db); r.appendChild(a); l.appendChild(r);
  }
};

panels.vault = async (p) => {
  const st = await nova.vault.status();
  p.innerHTML = '<h2>Пароли</h2><p class="sub">Зашифрованы средствами системы. Доступ по PIN. В режиме «Инкогнито» пароли не сохраняются.</p><div id="vb"></div>';
  const b = $('#vb', p);
  if (!st.available) { b.innerHTML = '<p class="sub">Защищённое хранилище системы недоступно на этом устройстве.</p>'; return; }
  if (!st.unlocked) {
    const btn = h('button', 'btn primary'); btn.textContent = st.hasPin ? 'Разблокировать' : 'Создать PIN';
    btn.onclick = async () => { if (await ensureUnlocked()) rerender(); }; b.appendChild(btn); return;
  }
  const lock = h('button', 'btn'); lock.textContent = 'Заблокировать'; lock.style.marginBottom = '12px';
  lock.onclick = async () => { await nova.vault.lock(); rerender(); }; b.appendChild(lock);
  const items = (await nova.vault.list()) || [];
  if (!items.length) b.appendChild(h('p', 'sub', 'Сохранённых паролей нет.'));
  for (const it of items) {
    const r = h('div', 'row', `<div class="grow"><div class="t1">${esc(host(it.origin))}</div><div class="t2">${esc(it.username || 'без имени')}</div></div>`);
    const a = h('div', 'actions');
    const sb = h('button', 'btn', 'Показать');
    sb.onclick = async () => { const pw = await nova.vault.reveal(it.id); if (pw != null) modal({ title: host(it.origin), text: `${it.username || ''}\n${pw}`, ok: 'Закрыть', cancel: '' }); };
    const db = h('button', 'icon-btn', svg('trash', 16)); db.title = 'Удалить';
    db.onclick = async () => { if (await modal({ title: 'Удалить пароль?', ok: 'Удалить', danger: true })) { await nova.vault.remove(it.id); rerender(); } };
    a.append(sb, db); r.appendChild(a); b.appendChild(r);
  }
};

panels.settings = (p) => {
  p.innerHTML = `<h2>Настройки</h2><p class="sub">Nova ${esc(S.info.version)}</p>
    <label for="se">Поисковая система</label>
    <select class="field" id="se" style="margin-top:6px">${Object.entries(ENG).map(([k, v]) => `<option value="${k}"${k === cfg.engine ? ' selected' : ''}>${v[0]}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="une"${cfg.ultraNewEnv ? ' checked' : ''}><span>Ссылки из вкладки Ultra открывать в новой изолированной среде. Выключите, если не работает вход через всплывающие окна (Google, Apple и т.п.): тогда ссылка откроется в той же среде.</span></label>
    <p class="sub">Горячие клавиши: Ctrl+T новая вкладка, Ctrl+Shift+N инкогнито, Ctrl+Shift+U Ultra, Ctrl+W закрыть, Ctrl+L адрес, F12 инструменты.</p>`;
  $('#se', p).onchange = (e) => { cfg.engine = e.target.value; saveCfg(); };
  $('#une', p).onchange = (e) => { cfg.ultraNewEnv = e.target.checked; saveCfg(); };
};

/* ============ команды и события ============ */
const newMenu = (anchor) => popupMenu(anchor, [
  { icon: 'plus', label: 'Новая вкладка', fn: () => openTab() },
  { icon: 'mask', label: 'Инкогнито', fn: () => openTab({ mode: 'incognito' }) },
  { icon: 'bolt', label: 'Ultra Incognito (новая среда)', fn: () => openTab({ mode: 'ultra' }) }
]);

function cmd(c) {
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

  $('#newtab').innerHTML = svg('plus'); $('#newmenu').innerHTML = svg('chev', 14);
  $('#back').innerHTML = svg('back'); $('#fwd').innerHTML = svg('fwd'); $('#reload').innerHTML = svg('reload'); $('#keybtn').innerHTML = svg('lock');

  const side = [
    ['home', 'home', 'Домашняя страница', () => { const t = cur(); if (t) navigate(startUrl(t.mode)); }],
    ['incog', 'mask', 'Инкогнито', () => openTab({ mode: 'incognito' })],
    ['ultra', 'bolt', 'Ultra Incognito', () => openTab({ mode: 'ultra' })],
    ['history', 'clock', 'История'], ['downloads', 'download', 'Загрузки'],
    ['envs', 'layers', 'Среды Ultra'], ['vault', 'lock', 'Пароли'], null, ['settings', 'gear', 'Настройки']
  ];
  for (const s of side) {
    if (!s) { $('#side').appendChild(h('div', 'sp')); continue; }
    const b = h('button', 'icon-btn', svg(s[1], 20)); b.title = s[2]; b.setAttribute('aria-label', s[2]);
    if (s[3]) b.onclick = s[3]; else { b.dataset.p = s[0]; b.onclick = () => showPanel(s[0]); }
    $('#side').appendChild(b);
  }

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
  nova.on('open-tab', ({ wcId, url }) => {
    const src = S.tabs.find((t) => t.wcId === wcId);
    if (src && src.mode === 'ultra') openTab({ mode: 'ultra', env: cfg.ultraNewEnv ? null : src.env, url, after: src });
    else openTab({ mode: src ? src.mode : 'normal', url, after: src || undefined });
  });
  nova.on('download', (d) => {
    S.dl.set(d.id, d);
    if (d.state === 'completed') toast('Загружено: ' + d.name);
    if (S.panel === 'downloads') panels.downloads($('#panel'));
  });

  let ss = null;
  try { ss = JSON.parse(localStorage.getItem('nova.session')); } catch { /* ignore */ }
  const envMap = new Map(S.envs.map((e) => [e.id, e]));
  const opened = [];
  for (const it of (ss && ss.list) || []) {
    if (it.mode === 'ultra') { const env = envMap.get(it.env); if (env) opened.push(await openTab({ mode: 'ultra', env, url: it.url, activate: false })); }
    else if (it.mode === 'normal') opened.push(await openTab({ mode: 'normal', url: it.url, activate: false }));
  }
  if (!opened.length) await openTab();
  else activate(opened[Math.min((ss && ss.active) || 0, opened.length - 1)].id);
}

init();
