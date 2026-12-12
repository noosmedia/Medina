// Gemeinsame Bausteine: Symbole, Server-Aufrufe, Dialoge, Meldungen, Formatierung

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  tv: '<rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="m8 2.5 4 3.5 4-3.5"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.48M7.76 16.24a6 6 0 0 1 0-8.48M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  'heart-fill': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="currentColor"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  volume: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>',
  'volume-x': '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="m22 9-6 6M16 9l6 6"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7M19 12H5"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-up': '<path d="m18 15-6-6-6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'skip-back': '<path d="M19 20 9 12l10-8z" fill="currentColor"/><path d="M5 19V5"/>',
  'skip-forward': '<path d="m5 4 10 8-10 8z" fill="currentColor"/><path d="M19 5v14"/>',
  rewind: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15.5" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">10</text>',
  forward: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15.5" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">30</text>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  subtitles: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 12h4M12 12h6M6 15.5h8M16 15.5h2"/>',
  pip: '<rect x="2" y="4" width="20" height="16" rx="2.5"/><rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>',
  edit: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  'folder-open': '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  star: '<path d="M11.5 2.3a.6.6 0 0 1 1 0l2.8 5.7 6.3.9a.6.6 0 0 1 .3 1l-4.5 4.4 1 6.3a.6.6 0 0 1-.8.6L12 18.3l-5.6 2.9a.6.6 0 0 1-.8-.6l1-6.3-4.5-4.4a.6.6 0 0 1 .3-1l6.3-.9z"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.5 0 4.8 1 6.5 2.6L21 8"/><path d="M21 3v5h-5"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  album: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18"/><path d="M11 8h6M11 12h6"/>',
  slideshow: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path d="m10 7 5 3-5 3z" fill="currentColor"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14 0M1.4 9a16 16 0 0 1 21.2 0M8.5 16.1a6 6 0 0 1 7 0M12 20h.01"/>',
  sort: '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  'repeat-one': '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>',
  disc: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'list-plus': '<path d="M11 12H3M16 6H3M16 18H3M18 9v6M21 12h-6"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  shrink: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18"/><path d="m15 9-3 3 3 3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
  cast: '<path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><circle cx="2.5" cy="19.5" r=".6" fill="currentColor"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5" fill="currentColor"/>',
};

export function icon(name, cls = '') {
  return `<i data-icon="${name}" class="${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg></i>`;
}
export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]:empty').forEach((el) => {
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[el.dataset.icon] || ''}</svg>`;
  });
}
export function setIcon(el, name) {
  const i = el.matches('i[data-icon]') ? el : el.querySelector('i[data-icon]');
  if (!i) return;
  i.dataset.icon = name;
  i.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
}

// ---------------------------------------------------------------- Server
export async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {}, signal: opts.signal };
  if (opts.body !== undefined) { o.body = JSON.stringify(opts.body); o.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch(path, o); } catch (error) {
    if (opts.signal?.aborted) throw error;
    throw new Error('Keine Verbindung zum Medina-Server. Bitte Medina neu starten.');
  }
  let data = null;
  try { data = await r.json(); } catch (error) {
    if (opts.signal?.aborted) throw error;
  }
  if (!r.ok) throw new Error((data && data.error) || `Fehler ${r.status}`);
  return data;
}

// ---------------------------------------------------------------- HTML-Hilfen
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const $ = (s, r = document) => r.querySelector(s);
// Ort für Menüs, Tooltips, Dialoge: im Element-Vollbild (Player, Diashow) dort, sonst im Dokument
export function overlayOpen() {
  return !document.getElementById('player')?.hidden || !document.getElementById('lightbox')?.hidden;
}
export function popupRoot() {
  const f = document.fullscreenElement;
  return f && f !== document.documentElement ? f : document.body;
}
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const PALETTE = [
  ['#ff5e62', '#ff9966'], ['#7f5cff', '#19e3ff'], ['#ff3d9a', '#ffb347'], ['#12d6a0', '#c4f25a'],
  ['#f472b6', '#8b5cf6'], ['#22d3ee', '#3b82f6'], ['#fbbf24', '#f97316'], ['#a78bfa', '#ec4899'],
  ['#34d399', '#06b6d4'], ['#fb7185', '#f59e0b'],
];
export function colorsFor(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export function initials(name) {
  const w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
}
export function logoHtml(name, url) {
  const [a, b] = colorsFor(name);
  const fb = `<div class="logo-fallback" style="--fa:${a};--fb:${b}">${esc(initials(name))}</div>`;
  if (!url) return fb;
  return `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML=this.dataset.fb" data-fb="${esc(fb)}">`;
}

// ---------------------------------------------------------------- Formatierung
export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} Std. ${m} Min.` : `${m} Min.`;
}
export function fmtSize(b) {
  if (!b) return '–';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toLocaleString('de-DE', { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`;
}
export const fmtDate = (t, opts = { day: '2-digit', month: 'long', year: 'numeric' }) => new Date(t).toLocaleDateString('de-DE', opts);
export function relTime(t) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'gerade eben';
  if (d < 3600) return `vor ${Math.floor(d / 60)} Min.`;
  if (d < 86400) return `vor ${Math.floor(d / 3600)} Std.`;
  if (d < 86400 * 7) return `vor ${Math.floor(d / 86400)} Tag${Math.floor(d / 86400) > 1 ? 'en' : ''}`;
  return fmtDate(t, { day: '2-digit', month: 'short', year: 'numeric' });
}

// ---------------------------------------------------------------- Meldungen
export function toast(msg, type = 'ok') {
  const t = el(`<div class="toast ${type}"><span class="ti">${icon(type === 'error' ? 'x' : 'check')}</span><span>${esc(msg)}</span></div>`);
  const box = $('#toasts');
  if (box.parentNode !== popupRoot()) popupRoot().append(box);
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, type === 'error' ? 5200 : 3000);
}

// ---------------------------------------------------------------- Dialoge
export function modal(html, { wide = false, onClose } = {}) {
  const back = el(`<div class="modal-back"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey, true);
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  (popupRoot() === document.body ? $('#modal-root') : popupRoot()).append(back);
  const first = back.querySelector('input, textarea, select');
  if (first) setTimeout(() => first.focus(), 50);
  return { root: back.firstElementChild, close };
}

export function confirmDialog(title, text, { ok = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><p class="sub">${esc(text)}</p>
      <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`,
      { onClose: () => { if (!done) resolve(false); } });
    m.root.querySelector('[data-ok]').addEventListener('click', () => { done = true; m.close(); resolve(true); });
  });
}

export function promptDialog(title, { label = '', value = '', ok = 'Speichern', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><form class="form"><label class="field">${esc(label)}<input class="input" name="v" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>
      <div class="actions"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${esc(ok)}</button></div></form>`,
      { onClose: () => { if (!done) resolve(null); } });
    m.root.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault(); done = true;
      const v = m.root.querySelector('input').value.trim();
      m.close(); resolve(v);
    });
  });
}

// Kontextmenü an einer Position
let closeMenu = null;
export function menu(x, y, items) {
  if (closeMenu) closeMenu();
  // doppelte und abschließende Trennlinien entfernen
  const list = items.filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'));
  const m = el(`<div class="menu ${overlayOpen() ? 'force-dark' : ''}" role="menu"></div>`);
  for (const it of list) {
    if (it === '-') { m.append(el('<hr>')); continue; }
    const b = el(`<button class="${it.danger ? 'danger' : ''}" role="menuitem" ${it.off ? 'disabled' : ''}>${icon(it.icon || 'chevron-right')}<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}</button>`);
    b.addEventListener('click', () => { close(); it.action(); });
    m.append(b);
  }
  popupRoot().append(m);
  // echte Größe messen (offsetWidth/-Height), nicht die durch die Einblend-Animation verzerrte
  const mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - mw - 10)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - mh - 10)) + 'px';
  const btns = [...m.querySelectorAll('button:not([disabled])')];
  let idx = -1;
  const onDown = (e) => { if (!m.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
      btns[idx].focus();
    }
  };
  const onScroll = (e) => { if (!m.contains(e.target)) close(); };
  function close() {
    m.remove();
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('blur', close);
    if (closeMenu === close) closeMenu = null;
  }
  closeMenu = close;
  setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', close);
  });
  return m;
}
export function menuAt(btn, items) {
  const r = btn.getBoundingClientRect();
  const m = menu(r.left, r.bottom + 6, items);
  // unten kein Platz → oberhalb des Knopfs aufklappen
  if (r.bottom + 6 + m.offsetHeight > innerHeight - 10) m.style.top = Math.max(8, r.top - m.offsetHeight - 6) + 'px';
  return m;
}

// Alle fünf Zähler teilen sich eine Animation. Nur geänderte Werte schreiben.
const numberFormat = new Intl.NumberFormat('de-DE');
export function countUp(root, ms = 640) {
  const counters = [...root.querySelectorAll('[data-count]')].map(node => ({
    node, to: Number(node.dataset.count), value: -1
  }));
  let start;
  function step(now) {
    if (!root.isConnected) return;
    start ??= now;
    const p = Math.min(1, (now - start) / ms);
    const ease = 1 - (1 - p) ** 3;
    for (const item of counters) {
      const value = Math.round(item.to * ease);
      if (value === item.value) continue;
      item.value = value;
      item.node.textContent = numberFormat.format(value);
    }
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

export function rangeFill(input) {
  const upd = () => input.style.setProperty('--p', `${(input.value - input.min) / (input.max - input.min) * 100}%`);
  input.addEventListener('input', upd);
  upd();
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Ordner-Auswahl über den Server
export function pickFolder(start) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h2>Ordner wählen</h2><p class="sub">Wähle den Ordner, den Medina durchsuchen soll.</p>
      <div class="fs-places"></div><div class="fs-path"></div><div class="fs-list"></div>
      <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>Diesen Ordner nehmen</button></div>`,
      { wide: true, onClose: () => { if (!done) resolve(null); } });
    let cur = start;
    const load = async (p) => {
      try {
        const d = await api('/api/fs?path=' + encodeURIComponent(p || ''));
        cur = d.path;
        m.root.querySelector('.fs-path').textContent = d.path;
        m.root.querySelector('.fs-places').innerHTML = d.places.map((pl) => `<button class="chip" data-p="${esc(pl)}">${icon('folder', 'icon-sm')}${esc(pl.split('/').pop() || pl)}</button>`).join('')
          + (d.network || []).map((n) => `<button class="chip" data-p="${esc(n.path)}" title="Netzlaufwerk: ${esc(n.name)}">${icon('globe', 'icon-sm')}${esc(n.name)}</button>`).join('');
        const list = m.root.querySelector('.fs-list');
        list.innerHTML = (d.parent ? `<button data-p="${esc(d.parent)}">${icon('arrow-left')} <span>Übergeordneter Ordner</span></button>` : '')
          + d.dirs.map((n) => `<button data-p="${esc(d.path.replace(/\/$/, '') + '/' + n)}">${icon('folder')} <span>${esc(n)}</span></button>`).join('')
          + (d.dirs.length ? '' : '<div class="muted" style="padding:14px">Keine Unterordner</div>');
      } catch (e) { toast(e.message, 'error'); }
    };
    m.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]');
      if (b) load(b.dataset.p);
    });
    m.root.querySelector('[data-ok]').addEventListener('click', () => { done = true; m.close(); resolve(cur); });
    load(start);
  });
}

// Große Sammlungen bleiben als vollständige Datenliste verfügbar. Nur die
// DOM-Knoten entstehen in Abschnitten, jeweils kurz vor dem sichtbaren Ende.
export function renderBatches(total, append, size = 36) {
  let index = 0, stopped = false;
  const observer = new IntersectionObserver(entries => {
    if (!stopped && entries.some(e => e.isIntersecting)) next();
  }, { root: document.getElementById('view'), rootMargin: '720px 0px' });
  function next() {
    observer.disconnect();
    const end = Math.min(total, index + size);
    const last = append(index, end);
    index = end;
    if (index < total && last) observer.observe(last);
  }
  next();
  return () => { stopped = true; observer.disconnect(); };
}
