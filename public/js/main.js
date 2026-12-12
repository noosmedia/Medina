// Medina – Start der Oberfläche, Navigation, Hintergrund
import { api, hydrateIcons, $, $$, toast, modal, esc, icon } from './ui.js';
import { store } from './store.js';
import * as home from './views/home.js';
import * as tv from './views/tv.js';
import * as radio from './views/radio.js';
import * as music from './views/music.js';
import * as videos from './views/videos.js';
import * as photos from './views/photos.js';
import * as settings from './views/settings.js';
import { initRadioBar } from './radio-player.js';
import { initMusicBar } from './music-player.js';
import { initPlayer, isPlayerOpen, closePlayer } from './player.js';
import { initControls, applyMode, applyZoom, Controls } from './controls.js';
import { initFestive, applyFestive, decorateHero } from './festive.js';
import { setAmbient } from './ambient.js';
import { initTvMode } from './tvmode.js';

const routes = { '': home, home, tv, radio, music, videos, photos, settings };
let cleanup = null;
let loading;

export function applySettings() {
  const s = store.settings;
  document.documentElement.dataset.theme = s.theme || 'aurora';
  document.documentElement.classList.toggle('no-anim', s.animations === false);
  applyMode();
  applyZoom(s.zoom);
  setAmbient(document.documentElement.dataset.theme);
  applyFestive();
}

async function navigate() {
  loading?.abort();
  loading = new AbortController();
  const { signal } = loading;
  if (isPlayerOpen()) closePlayer();
  const lb = $('#lightbox');
  if (!lb.hidden) lb.querySelector('[data-lb="close"]')?.click();
  document.querySelectorAll('.modal-back, .menu').forEach((m) => m.remove());
  Controls.close();
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, ...rest] = hash.split('/');
  const mod = routes[name] || home;
  const navName = routes[name] ? (name || 'home') : 'home';
  $$('[data-nav]').forEach((a) => {
    a.setAttribute('aria-label', a.dataset.tipSide);
    if (a.classList.toggle('active', a.dataset.nav === navName)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const view = $('#view');
  // Während des Ladens bleibt der aktuelle Bereich sichtbar. Erst die fertige
  // Ansicht einhängen, damit auch langsame Quellen keinen Leerframe erzeugen.
  const page = document.createElement('div');
  page.dataset.area = navName;
  let dispose;
  try {
    dispose = await mod.render(page, rest.map(decodeURIComponent), signal);
  } catch (e) {
    if (signal.aborted) return;
    console.error(e);
    page.innerHTML = `<div class="empty-state"><h3>Da ist etwas schiefgelaufen</h3><p>${esc(e.message)}</p></div>`;
  }
  if (signal.aborted) {
    if (typeof dispose === 'function') dispose();
    return;
  }
  loading = null;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = typeof dispose === 'function' ? dispose : null;
  hydrateIcons(page);
  view.replaceChildren(page);
  view.scrollTo({ top: 0, behavior: 'instant' });
  decorateHero(page);
}

// ---------------------------------------------------------------- Uhr
function tickClock() {
  const now = new Date();
  const clock = $('#clock');
  const minute = Math.floor(now.getTime() / 60000);
  if (clock.dataset.minute === String(minute)) return;
  clock.dataset.minute = minute;
  clock.innerHTML = `<div class="t">${now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</div>
    <div class="d">${now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
}

// ---------------------------------------------------------------- Fenster auf den Fernseher übertragen
async function initCast() {
  window.medinaToast = (msg) => toast(msg); // für das Fenster (bin/medina-app.py)
  const btn = $('#cast-btn');
  if (!btn) return;
  const mark = (on) => { btn.classList.toggle('on', on); btn.title = on ? 'Übertragung zum Fernseher läuft – klicken zum Beenden' : 'Auf Fernseher übertragen'; };
  try { mark((await api('/api/cast')).running); } catch { /* übers Netz gesperrt */ }
  btn.addEventListener('click', async () => {
    const st = await api('/api/cast');
    if (st.running) { mark(false); await api('/api/cast/stop', { method: 'POST' }); toast('Übertragung zum Fernseher beendet'); return; }
    btn.disabled = true;
    try {
      const r = await api('/api/cast/start', { method: 'POST' });
      mark(true);
      modal(`<h2>${icon('cast')} Übertragung läuft</h2>
        <p class="sub">Nur dieses Medina-Fenster wird mit Ton auf den Fernseher übertragen – nicht dein Bildschirm. Am Fernseher kommt es ein paar Sekunden später an.</p>
        <div class="remote-box"><div class="rb-row"><span>Am Fernseher öffnen</span><b class="rb-url">${esc(r.urls[0] || '')}</b></div>
        <div class="rb-row"><span>PIN (falls gefragt)</span><b class="rb-pin">${esc(r.pin)}</b></div></div>
        <ol class="remote-steps"><li>Am Samsung-TV die App <b>Internet</b> öffnen und die Adresse eingeben – am besten als Lesezeichen speichern.</li><li>Bedient wird hier am PC. Zum Beenden oben rechts noch einmal auf das Übertragen-Symbol klicken.</li></ol>
        <div class="actions"><button class="btn primary" data-close>Alles klar</button></div>`);
    } catch (e) { toast(e.message, 'error'); mark(false); }
    btn.disabled = false;
  });
}

// ---------------------------------------------------------------- Start
async function boot() {
  hydrateIcons();
  try {
    const st = await api('/api/state');
    store.settings = st.settings;
    store.state = st;
  } catch (e) {
    toast('Server nicht erreichbar: ' + e.message, 'error');
    store.settings = { theme: 'aurora', animations: true };
  }
  initControls();
  initFestive({ isPlayerOpen });
  initTvMode({ isPlayerOpen, closePlayer });
  if (store.state?.client?.remote) document.documentElement.classList.add('remote-client');
  applySettings();
  tickClock();
  setInterval(tickClock, 15000);
  initRadioBar();
  initMusicBar();
  initPlayer();
  initCast();
  addEventListener('hashchange', navigate);
  navigate();
}
boot();
