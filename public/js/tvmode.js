// TV-Modus: Bedienung mit der Fernbedienung (Pfeiltasten springen zum nächsten Element, OK öffnet, Zurück geht zurück)
// Schaltet sich in Fernseher-Browsern (Samsung Tizen, LG webOS, Android TV, Fire TV) automatisch ein; ?tv=1 / ?tv=0 erzwingt es.
import { local, setLocal } from './store.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), [tabindex]:not([tabindex="-1"]), .sel, .card, .tile, .theme-opt, .switch, .track-row, .station, .genre, .photo';
let enabled = false;
let isPlayerOpen = () => false, closePlayer = () => {};

export function initTvMode(opts = {}) {
  if (opts.isPlayerOpen) isPlayerOpen = opts.isPlayerOpen;
  if (opts.closePlayer) closePlayer = opts.closePlayer;
  const q = new URLSearchParams(location.search).get('tv');
  if (q === '1') setLocal('tvMode', true);
  if (q === '0') setLocal('tvMode', false);
  const auto = /Tizen|SMART-TV|SmartTV|SMARTTV|Web0S|WebOS|NetCast|HbbTV|Android TV|AFT[A-Z]|CrKey|BRAVIA/i.test(navigator.userAgent);
  enabled = q === '1' || (q !== '0' && (local('tvMode', null) ?? auto));
  if (!enabled) return;
  document.documentElement.classList.add('tv-mode');
  // Flüssig-Modus nur am Fernseher: Effekte sparsamer zeichnen (am PC ohne Wirkung)
  if (local('perf', 'lite') !== 'full') document.documentElement.classList.add('fx-lite');
  document.addEventListener('keydown', onKey, true); // vor den Auswahlfeldern, damit Pfeile springen statt Menüs zu öffnen
  // Samsung: Farb-/Medientasten der Fernbedienung anmelden (nur in Tizen-Apps verfügbar, im Browser still ignoriert)
  try { window.tizen?.tvinputdevice?.registerKeyBatch?.(['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop']); } catch { /* nicht verfügbar */ }
}
export const isTvMode = () => enabled;
export const isLite = () => document.documentElement.classList.contains('fx-lite');

const visible = (el) => {
  if (!el.isConnected || el.closest('[hidden], .sel select')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
};
function scope() {
  // offene Menüs/Dialoge haben Vorrang
  const menu = [...document.querySelectorAll('.menu')].filter(visible).pop();
  if (menu) return menu;
  const modal = [...document.querySelectorAll('.modal-back')].pop();
  if (modal) return modal;
  const lb = document.getElementById('lightbox');
  if (lb && !lb.hidden) return lb;
  return document;
}
function candidates(root) {
  const all = [...root.querySelectorAll(FOCUSABLE)].filter(visible);
  // Elemente, die nur andere fokussierbare Elemente umschließen, weglassen (z. B. Label um Schalter)
  return all.filter((el) => !all.some((o) => o !== el && el.contains(o) && !el.matches('.card, .tile, .track-row, .station, .genre, .photo, .theme-opt')));
}
function focusEl(el) {
  if (!el) return;
  if (el.tabIndex < 0 && !el.matches('a[href], button, input')) el.tabIndex = 0;
  el.focus({ preventScroll: true });
  const r = el.getBoundingClientRect();
  if (r.top < 70 || r.bottom > innerHeight - 30) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
function move(dir) {
  const root = scope();
  const list = candidates(root);
  if (!list.length) return;
  const cur = document.activeElement && list.includes(document.activeElement) ? document.activeElement : null;
  if (!cur) { focusEl(list.find((el) => el.closest('#view')) || list[0]); return; }
  const a = cur.getBoundingClientRect();
  const acx = a.left + a.width / 2, acy = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur || el.contains(cur) || cur.contains(el)) continue;
    const b = el.getBoundingClientRect();
    const bcx = b.left + b.width / 2, bcy = b.top + b.height / 2;
    let main, side;
    if (dir === 'right') { if (b.left < a.right - 10 && bcx - acx < a.width * 0.5) continue; main = Math.max(0, b.left - a.right); side = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) ? Math.abs(bcy - acy) : 0; }
    else if (dir === 'left') { if (b.right > a.left + 10 && acx - bcx < a.width * 0.5) continue; main = Math.max(0, a.left - b.right); side = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) ? Math.abs(bcy - acy) : 0; }
    else if (dir === 'down') { if (b.top < a.bottom - 10 && bcy - acy < a.height * 0.5) continue; main = Math.max(0, b.top - a.bottom); side = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right)) ? Math.abs(bcx - acx) : 0; }
    else { if (b.bottom > a.top + 10 && acy - bcy < a.height * 0.5) continue; main = Math.max(0, a.top - b.bottom); side = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right)) ? Math.abs(bcx - acx) : 0; }
    const score = main + side * 2.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) focusEl(best);
}
function onKey(e) {
  if ([...document.querySelectorAll('.sel-menu')].some(visible)) return; // offenes Auswahlmenü steuert sich selbst
  if (isPlayerOpen() && !document.querySelector('.menu')) {
    // im Player: Zurück schließt, sonst übernimmt der Player die Tasten
    if (e.keyCode === 10009 || e.key === 'XF86Back' || e.key === 'BrowserBack') { e.preventDefault(); closePlayer(); }
    return;
  }
  const t = e.target;
  const typing = t.matches?.('input[type=text], input[type=search], input:not([type]), textarea');
  const dirs = { ArrowRight: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up' };
  if (dirs[e.key] && !(typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
    if (t.matches?.('input[type=range]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return; // Regler bedienen
    e.preventDefault(); e.stopPropagation();
    move(dirs[e.key]);
    return;
  }
  if (e.key === 'Enter' && !typing) {
    const el = document.activeElement;
    if (el && el !== document.body && !el.matches('a[href], button, input, select')) { e.preventDefault(); e.stopPropagation(); el.click(); }
    else if (el?.matches('input[type=checkbox]')) { e.preventDefault(); el.click(); }
    return;
  }
  if (e.keyCode === 10009 || e.key === 'XF86Back' || e.key === 'BrowserBack') {
    e.preventDefault();
    if (document.querySelector('.menu, .modal-back') || document.documentElement.classList.contains('party-stage')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    const lb = document.getElementById('lightbox');
    if (lb && !lb.hidden) { lb.querySelector('[data-lb="close"]')?.click(); return; }
    if (['', '#', '#/', '#/home'].includes(location.hash)) return; // Startseite: nicht zurück zur Anmeldung
    history.back();
  }
}
