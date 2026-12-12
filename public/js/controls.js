// Eigene Bedienelemente im App-Design – ersetzen alle Standardflächen des Browsers:
// Tooltips, Auswahlfelder, Vorschlagslisten, Dateiauswahl, Pflichtfeld-Hinweise, Rechtsklickmenü.
// Dazu: Seitenleiste ein-/ausklappen, Vollbild, Hell/Dunkel.
import { $, $$, esc, icon, menu, toast, setIcon, popupRoot, overlayOpen } from './ui.js';
import { store, saveSettings, local, setLocal } from './store.js';

// ================================================================ Tooltips
export const Tip = {
  el: null, target: null, timer: 0,
  init() {
    this.el = document.createElement('div');
    this.el.className = 'tip-pop';
    this.el.setAttribute('role', 'tooltip');
    document.body.appendChild(this.el);
    // auf Betreten und Bewegen reagieren: so erscheint der Tooltip auch wieder,
    // wenn nach dem Scrollen die Maus auf demselben Element ruht und nur leicht bewegt wird
    const consider = (e) => {
      const t = e.target.closest?.('[title], [data-tip], [data-tip-side]');
      if (!t) return;
      convertTitle(t);
      const text = t.dataset.tip || (document.documentElement.matches('.side-collapsed, .side-narrow') ? t.dataset.tipSide : '');
      if (!text) return;
      if (t === this.target && (this.timer || this.el.classList.contains('show'))) return;
      this.target = t;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.timer = 0; this.show(t, text); }, 280);
    };
    document.addEventListener('mouseover', consider);
    document.addEventListener('mousemove', consider, { passive: true });
    document.addEventListener('mouseout', (e) => { if (this.target && !this.target.contains(e.relatedTarget)) this.hide(); });
    document.addEventListener('mousedown', () => this.hide());
    document.addEventListener('keydown', () => this.hide());
    document.addEventListener('scroll', () => this.hide(), true);
    // neue Elemente sofort umstellen, damit nie der Standard-Tooltip erscheint
    new MutationObserver((ms) => ms.forEach((m) => {
      if (m.type === 'attributes') { convertTitle(m.target); return; }
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        convertTitle(n);
        n.querySelectorAll('[title]').forEach(convertTitle);
      });
    })).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
    $$('[title]').forEach(convertTitle);
  },
  show(t, text, opts = {}) {
    if (!t.isConnected) return;
    const el = this.el;
    if (el.parentNode !== popupRoot()) popupRoot().appendChild(el);
    el.textContent = text;
    el.className = 'tip-pop' + (opts.error ? ' error' : '') + (overlayOpen() ? ' force-dark' : '');
    const r = t.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const side = !opts.error && t.dataset.tipSide && !t.dataset.tip;
    let x, y;
    if (side) {
      x = r.right + 14; y = r.top + r.height / 2 - h / 2;
      el.classList.add('side');
    } else {
      x = Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
      y = r.bottom + 10;
      if (y + h > innerHeight - 8) { y = r.top - h - 10; el.classList.add('above'); }
      el.style.setProperty('--ax', `${r.left + r.width / 2 - x}px`);
    }
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    requestAnimationFrame(() => el.classList.add('show'));
  },
  hide() { clearTimeout(this.timer); this.timer = 0; this.target = null; this.el?.classList.remove('show'); },
};
function convertTitle(n) {
  if (!n.hasAttribute || !n.hasAttribute('title')) return;
  const v = n.getAttribute('title');
  n.removeAttribute('title');
  if (!v) return;
  n.dataset.tip = v;
  if (!n.getAttribute('aria-label') && !n.textContent.trim()) n.setAttribute('aria-label', v);
}

// ================================================================ Auswahlfelder, Vorschläge, Dateiauswahl
export const Controls = {
  menuEl: null, openFor: null, box: null, keys: null, outside: null,
  enhance(root = document) {
    $$('select:not([data-enh])', root).forEach((s) => this.select(s));
    $$('input[list]:not([data-enh])', root).forEach((i) => this.suggest(i));
    $$('input[type=file]:not([data-enh]):not([hidden])', root).forEach((i) => this.file(i));
    $$('input:not([data-ac]), textarea:not([data-ac])', root).forEach((i) => {
      i.dataset.ac = '1';
      if (!['checkbox', 'range', 'file', 'radio'].includes(i.type)) i.setAttribute('autocomplete', 'off');
    });
  },

  select(sel) {
    sel.dataset.enh = '1';
    const box = document.createElement('div');
    box.className = 'sel';
    box.tabIndex = 0;
    box.setAttribute('role', 'combobox');
    box.style.cssText = sel.getAttribute('style') || '';
    box.innerHTML = `<span class="sel-val"></span>${icon('chevron-down', 'sel-chev')}`;
    sel.style.display = 'none';
    sel.after(box);
    if (sel.dataset.tip) box.dataset.tip = sel.dataset.tip;
    if (sel.id) box.dataset.for = sel.id;
    const sync = () => {
      const o = sel.options[sel.selectedIndex];
      box.querySelector('.sel-val').textContent = o ? o.textContent : '';
      box.hidden = sel.hidden;
    };
    // auch programmatisch gesetzte Werte anzeigen
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(sel, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); sync(); } });
    const di = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
    Object.defineProperty(sel, 'selectedIndex', { configurable: true, get() { return di.get.call(this); }, set(v) { di.set.call(this, v); sync(); } });
    sel.addEventListener('change', sync);
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    sync();
    box.addEventListener('click', () => this.open(box, [...sel.options].map((o) => o.textContent), sel.selectedIndex, (i) => {
      if (i !== sel.selectedIndex) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }));
    box.addEventListener('keydown', (e) => {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); box.click(); }
    });
  },

  // Vorschlagsliste statt <datalist>
  suggest(inp) {
    inp.dataset.enh = '1';
    const dl = document.getElementById(inp.getAttribute('list'));
    inp.removeAttribute('list');
    const all = dl ? [...dl.options].map((o) => o.value) : [];
    const show = () => {
      const q = inp.value.trim().toLowerCase();
      const list = all.filter((v) => !q || v.toLowerCase().includes(q)).slice(0, 12);
      if (!list.length) { if (this.openFor === inp) this.close(); return; }
      this.open(inp, list, -1, (i) => { inp.value = list[i]; inp.dispatchEvent(new Event('input', { bubbles: true })); }, { keepFocus: true, force: true });
    };
    inp.addEventListener('focus', show);
    inp.addEventListener('input', (e) => { if (e.isTrusted) show(); });
    inp.addEventListener('blur', () => setTimeout(() => { if (this.openFor === inp) this.close(); }, 120));
  },

  // Knopf im App-Design statt „Datei auswählen“
  file(inp) {
    inp.dataset.enh = '1';
    const wrap = document.createElement('div');
    wrap.className = 'file-pick';
    wrap.innerHTML = `<button type="button" class="btn small">${icon('folder-open')} Datei wählen</button><span class="file-name">Keine Datei gewählt</span>`;
    inp.after(wrap);
    inp.style.display = 'none';
    wrap.querySelector('button').addEventListener('click', () => inp.click());
    inp.addEventListener('change', () => {
      wrap.querySelector('.file-name').textContent = inp.files.length ? [...inp.files].map((f) => f.name).join(', ') : 'Keine Datei gewählt';
    });
  },

  open(anchor, labels, current, onPick, opts = {}) {
    if (this.openFor === anchor && !opts.force) { this.close(); return; }
    this.close();
    const m = document.createElement('div');
    m.className = 'sel-menu' + (overlayOpen() ? ' force-dark' : '');
    m.setAttribute('role', 'listbox');
    m.innerHTML = labels.map((l, i) => `<div class="sel-opt ${i === current ? 'on' : ''}" data-i="${i}" role="option">${esc(l)}${i === current ? icon('check', 'icon-sm') : ''}</div>`).join('');
    popupRoot().appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.minWidth = r.width + 'px';
    const h = Math.min(m.scrollHeight, 340);
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    m.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    requestAnimationFrame(() => m.classList.add('show'));
    anchor.classList.add('open');
    this.menuEl = m; this.openFor = anchor;
    let idx = current;
    const mark = () => $$('.sel-opt', m).forEach((o, i) => { o.classList.toggle('hover', i === idx); if (i === idx) o.scrollIntoView({ block: 'nearest' }); });
    const pick = (i) => { onPick(i); this.close(); if (!opts.keepFocus) anchor.focus(); };
    m.addEventListener('mousedown', (e) => { e.preventDefault(); const o = e.target.closest('.sel-opt'); if (o) pick(+o.dataset.i); });
    this.keys = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this.close(); if (!opts.keepFocus) anchor.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); idx = Math.min(labels.length - 1, idx + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); idx = Math.max(0, idx - 1); mark(); }
      else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); e.stopPropagation(); pick(idx); }
      else if (e.key === 'Tab') this.close();
    };
    document.addEventListener('keydown', this.keys, true);
    this.outside = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) this.close(); };
    setTimeout(() => document.addEventListener('mousedown', this.outside), 0);
  },
  close() {
    if (!this.menuEl) return;
    const m = this.menuEl;
    m.classList.remove('show');
    setTimeout(() => m.remove(), 150);
    this.openFor?.classList.remove('open');
    document.removeEventListener('keydown', this.keys, true);
    document.removeEventListener('mousedown', this.outside);
    this.menuEl = this.openFor = null;
  },
};

// ================================================================ Hinweise bei Pflichtfeldern (statt Browser-Blase)
function initValidation() {
  document.addEventListener('invalid', (e) => {
    e.preventDefault();
    const f = e.target;
    const v = f.validity;
    let msg = 'Bitte prüfe diese Eingabe';
    if (v.valueMissing) msg = 'Bitte fülle dieses Feld aus';
    else if (v.typeMismatch && f.type === 'url') msg = 'Bitte eine gültige Adresse eingeben (beginnt mit https://)';
    else if (v.typeMismatch && f.type === 'email') msg = 'Bitte eine gültige E-Mail-Adresse eingeben';
    // nur das erste ungültige Feld des Formulars anzeigen
    const form = f.form;
    if (form && form.querySelector(':invalid') !== f) return;
    f.focus();
    f.classList.add('field-error');
    Tip.show(f, msg, { error: true });
    const clear = () => { f.classList.remove('field-error'); Tip.hide(); f.removeEventListener('input', clear); };
    f.addEventListener('input', clear);
    setTimeout(() => { if (Tip.el.classList.contains('error')) Tip.hide(); }, 3500);
  }, true);
}

// ================================================================ Seitenleiste, Vollbild, Hell/Dunkel
export function setCollapsed(on) {
  document.documentElement.classList.toggle('side-collapsed', on);
  setLocal('sidebar.collapsed', on);
  $('#side-toggle').setAttribute('aria-expanded', String(!on));
  Tip.hide();
  window.dispatchEvent(new CustomEvent('sidebar:change', { detail: on }));
}
export const isCollapsed = () => document.documentElement.classList.contains('side-collapsed');

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => toast('Vollbild ist hier nicht möglich', 'error'));
}
function updateFullBtn() {
  const on = !!document.fullscreenElement;
  const b = $('#full-btn');
  if (!b) return;
  setIcon(b, on ? 'shrink' : 'expand');
  b.dataset.tip = on ? 'Vollbild beenden (F11)' : 'Vollbild (F11)';
}

const media = window.matchMedia('(prefers-color-scheme: light)');
export const effectiveMode = () => {
  const m = store.settings?.mode || 'dark';
  return m === 'system' ? (media.matches ? 'light' : 'dark') : m;
};
export function applyMode() {
  const mode = effectiveMode();
  document.documentElement.dataset.mode = mode;
  setLocal('mode', mode);
  document.documentElement.style.colorScheme = mode;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', mode);
  const b = $('#mode-btn');
  if (b) {
    setIcon(b, mode === 'light' ? 'moon' : 'sun');
    b.dataset.tip = mode === 'light' ? 'Dunkles Design einschalten' : 'Helles Design einschalten';
  }
  window.dispatchEvent(new CustomEvent('mode:change', { detail: mode }));
}
export async function setMode(mode) {
  store.settings.mode = mode;
  applyMode();
  try { await saveSettings({ mode }); } catch (e) { toast(e.message, 'error'); }
}
export const toggleMode = () => setMode(effectiveMode() === 'light' ? 'dark' : 'light');

// ================================================================ Rechtsklickmenü
let extraItems = null; // (e) => [] – vom Player oder der Fotoansicht gesetzt
export function setContextProvider(fn) { extraItems = fn; }

function copyText(t) {
  const done = () => toast('In die Zwischenablage kopiert');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done, () => fallbackCopy(t, done));
  else fallbackCopy(t, done);
}
function fallbackCopy(t, done) {
  const ta = document.createElement('textarea');
  ta.value = t; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { toast('Kopieren nicht möglich', 'error'); }
  ta.remove();
}

function contextItems(e) {
  const t = e.target;
  const out = [];
  const field = t.closest('input:not([type=checkbox]):not([type=range]):not([type=file]), textarea');
  const sel = String(window.getSelection() || '');
  if (field) {
    const ro = field.readOnly || field.disabled;
    out.push({ label: 'Ausschneiden', icon: 'scissors', key: 'Strg+X', off: ro, action: () => { field.focus(); document.execCommand('cut'); } });
    out.push({ label: 'Kopieren', icon: 'copy', key: 'Strg+C', action: () => { field.focus(); document.execCommand('copy'); } });
    out.push({ label: 'Einfügen', icon: 'clipboard', key: 'Strg+V', off: ro, action: async () => {
      field.focus();
      try {
        const txt = await navigator.clipboard.readText();
        field.setRangeText(txt, field.selectionStart, field.selectionEnd, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      } catch { toast('Einfügen bitte mit Strg+V', 'error'); }
    } });
    out.push({ label: 'Alles auswählen', icon: 'check', key: 'Strg+A', action: () => { field.focus(); field.select(); } });
    out.push('-');
  } else if (sel.trim()) {
    out.push({ label: 'Kopieren', icon: 'copy', key: 'Strg+C', action: () => copyText(sel) });
    out.push('-');
  }
  if (extraItems) {
    const more = extraItems(e);
    if (more?.length) { out.push(...more, '-'); return out.concat(generalItems(true)); }
  }
  const nav = t.closest('.sidebar a[data-nav]');
  if (nav) {
    out.push({ label: `„${nav.textContent.trim()}“ öffnen`, icon: 'chevron-right', action: () => { location.hash = nav.getAttribute('href'); } });
    out.push('-');
  }
  return out.concat(generalItems(false));
}
function generalItems(overlay) {
  const light = effectiveMode() === 'light';
  const items = [];
  if (!overlay) {
    items.push({ label: 'Zurück', icon: 'arrow-left', key: 'Alt+←', off: history.length < 2, action: () => history.back() });
    items.push({ label: 'Seite neu laden', icon: 'refresh', key: 'F5', action: () => location.reload() });
  }
  items.push({ label: light ? 'Dunkles Design' : 'Helles Design', icon: light ? 'moon' : 'sun', action: toggleMode });
  if (!overlay) items.push({ label: isCollapsed() ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen', icon: 'chev', key: 'Strg+B', action: () => setCollapsed(!isCollapsed()) });
  items.push({ label: document.fullscreenElement ? 'Vollbild beenden' : 'Vollbild', icon: document.fullscreenElement ? 'shrink' : 'expand', key: 'F11', action: toggleFullscreen });
  return items;
}

function initContextMenu() {
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return; // eine Karte hat schon ihr eigenes Menü geöffnet
    e.preventDefault();
    Tip.hide(); Controls.close();
    menu(e.clientX, e.clientY, contextItems(e));
  });
}

// ================================================================ Start
export function initControls() {
  Tip.init();
  initValidation();
  initContextMenu();
  Controls.enhance();
  // Zähler, Uhr und Titelwechsel benötigen keinen neuen Formular-Scan.
  new MutationObserver(records => {
    const roots = new Set();
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1 || !node.isConnected) continue;
      if (node.matches('input,select,textarea')) roots.add(node.parentElement);
      else if (node.querySelector('input,select,textarea')) roots.add(node);
    }
    for (const root of roots) Controls.enhance(root);
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('scroll', (e) => { if (!Controls.menuEl?.contains(e.target)) Controls.close(); }, true);
  window.addEventListener('resize', () => Controls.close());

  const narrow = matchMedia('(max-width: 980px)');
  const syncWidth = () => document.documentElement.classList.toggle('side-narrow', narrow.matches);
  narrow.addEventListener('change', syncWidth);
  syncWidth();
  setCollapsed(local('sidebar.collapsed', false));
  $('#side-toggle').addEventListener('click', () => setCollapsed(!isCollapsed()));
  $('#full-btn').addEventListener('click', toggleFullscreen);
  $('#mode-btn').addEventListener('click', toggleMode);
  document.addEventListener('fullscreenchange', updateFullBtn);
  updateFullBtn();
  media.addEventListener('change', () => { if (store.settings?.mode === 'system') applyMode(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); }
    else if (e.key === 'F5' || (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'r')) { e.preventDefault(); location.reload(); } // im eigenen Fenster gibt es kein eingebautes Neuladen
    else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); setCollapsed(!isCollapsed()); }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && ['+', '=', '-', '0'].includes(e.key) && !store.state?.client?.remote) {
      e.preventDefault();
      const cur = currentZoom();
      let z = 1;
      if (e.key === '-') z = [...ZOOM_STEPS].reverse().find((v) => v < cur - 0.001) ?? ZOOM_STEPS[0];
      else if (e.key !== '0') z = ZOOM_STEPS.find((v) => v > cur + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
      setZoom(z);
      toast(`Ansichtsgröße ${Math.round(z * 100)} %`);
    }
  });
}

// Ansichtsgröße (wie in Sendma): im Medina-Fenster über den Zoom von WebKit (wie Strg+/- in Chrome), im Browser am PC per CSS.
// Am Fernseher (Fernzugriff) bleibt die Ansicht unverändert.
// Gespeichert bleibt der tatsächliche WebKit-/CSS-Faktor, auch bei älteren Profilen.
// Nur die Auswahl und Tastenkürzel arbeiten relativ zur neuen Standardgröße.
const BASE_ZOOM = 0.9;
export const ZOOM_STEPS = [0.7, 0.8, 0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3, 1.5];
export function currentZoom() {
  return (Number(store.settings?.zoom) || BASE_ZOOM) / BASE_ZOOM;
}
let lastZoom = null;
export function applyZoom(z) {
  if (store.state?.client?.remote) return;
  z = Number(z) || BASE_ZOOM;
  if (z === lastZoom) return;
  lastZoom = z;
  const h = window.webkit?.messageHandlers?.medina;
  if (h) h.postMessage(JSON.stringify({ zoom: z }));
  else document.documentElement.style.zoom = z === 1 ? '' : String(z);
}
export function setZoom(relativeZoom) {
  const z = Number((relativeZoom * BASE_ZOOM).toFixed(4));
  if (store.settings) store.settings.zoom = z; // sofort gültig (schnelles Strg+/- und Markierung in den Einstellungen)
  saveSettings({ zoom: z });
  applyZoom(z);
  dispatchEvent(new Event('zoom:change'));
}
