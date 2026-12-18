'use strict';
// Работает внутри каждой страницы (только в главном фрейме): ловит формы входа
// и подставляет сохранённые пароли. Страница не видит ничего из этого кода.
const { ipcRenderer } = require('electron');

const secure = () => location.protocol === 'https:' || location.hostname === 'localhost';
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const pws = () => [...document.querySelectorAll('input[type=password]')].filter(vis);

function userFor(pw) {
  const scope = pw.form || document;
  let user = null;
  for (const i of scope.querySelectorAll('input')) {
    if (i === pw) break;
    const t = (i.type || 'text').toLowerCase();
    if (vis(i) && (t === 'text' || t === 'email' || t === 'tel')) user = i;
  }
  return user;
}

let last = '';
function snap() {
  if (!secure()) return;
  for (const p of pws()) {
    if (!p.value) continue;
    const u = userFor(p);
    const key = (u ? u.value : '') + '\u0000' + p.value;
    if (key !== last) {
      last = key;
      ipcRenderer.sendToHost('pw-submit', { origin: location.origin, username: u ? u.value : '', password: p.value });
    }
    return;
  }
}

document.addEventListener('submit', snap, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter') snap(); }, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button,input[type=submit],[role=button]');
  if (b && (b.matches('[type=submit]') || /log|sign|войти|вход|continue|next|submit|далее|продолж/i.test(b.textContent || b.value || ''))) snap();
}, true);

function setVal(el, v) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

ipcRenderer.on('pw-fill', (_e, c) => {
  const p = pws()[0];
  if (!p) return;
  const u = userFor(p);
  if (u && c.username) setVal(u, c.username);
  setVal(p, c.password);
});

let asked = false;
function ask() {
  if (asked || !secure() || !pws().length) return;
  asked = true;
  ipcRenderer.sendToHost('pw-need', { origin: location.origin });
}
window.addEventListener('DOMContentLoaded', () => {
  ask();
  new MutationObserver(ask).observe(document.documentElement, { childList: true, subtree: true });
});
