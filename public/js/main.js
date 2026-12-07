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
import { initControls, applyMode, Controls } from './controls.js';
import { initFestive, applyFestive, decorateHero } from './festive.js';
import { initTvMode } from './tvmode.js';

const routes = { '': home, home, tv, radio, music, videos, photos, settings };
let cleanup = null;
let navToken = 0;

export function applySettings() {
  const s = store.settings;
  document.documentElement.dataset.theme = s.theme || 'aurora';
  document.documentElement.classList.toggle('no-anim', s.animations === false);
  applyMode();
  background.refreshColors();
  applyFestive();
}

async function navigate() {
  const token = ++navToken;
  if (isPlayerOpen()) closePlayer();
  const lb = $('#lightbox');
  if (!lb.hidden) lb.querySelector('[data-lb="close"]')?.click();
  document.querySelectorAll('.modal-back, .menu').forEach((m) => m.remove());
  Controls.close();
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, ...rest] = hash.split('/');
  const mod = routes[name] || home;
  const navName = routes[name] ? (name || 'home') : 'home';
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navName));
  const view = $('#view');
  const doRender = async () => {
    if (cleanup) { try { cleanup(); } catch { /* ignorieren */ } }
    cleanup = null;
    view.innerHTML = '';
    view.scrollTop = 0;
    const page = document.createElement('div');
    view.append(page);
    try {
      const c = await mod.render(page, rest.map(decodeURIComponent));
      if (token !== navToken) { if (typeof c === 'function') c(); return; }
      cleanup = typeof c === 'function' ? c : null;
    } catch (e) {
      console.error(e);
      page.innerHTML = `<div class="empty-state"><h3>Da ist etwas schiefgelaufen</h3><p>${e.message}</p></div>`;
    }
    hydrateIcons(view);
    decorateHero(view);
  };
  if (document.startViewTransition && store.settings.animations !== false && !isPlayerOpen()) {
    document.startViewTransition(() => doRender());
  } else doRender();
}

// ---------------------------------------------------------------- Uhr
function tickClock() {
  const now = new Date();
  $('#clock').innerHTML = `<div class="t">${now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</div>
    <div class="d">${now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
}

// ---------------------------------------------------------------- Animierter Hintergrund (Aurora)
const background = (() => {
  const canvas = $('#bg');
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, colors = [], bgColor = '#07061a', raf = 0, last = 0, light = false;
  const blobs = Array.from({ length: 5 }, (_, i) => ({
    x: Math.random(), y: Math.random(), r: 0.35 + Math.random() * 0.3,
    sx: (Math.random() - 0.5) * 0.00004, sy: (Math.random() - 0.5) * 0.00004, ph: Math.random() * Math.PI * 2, c: i % 4,
  }));
  const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.2 + 0.2, ph: Math.random() * 6.28, sp: 0.0006 + Math.random() * 0.0015 }));
  function resize() {
    const scale = document.documentElement.classList.contains('fx-lite') ? 0.3 : 0.5;
    w = canvas.width = Math.round(innerWidth * scale);
    h = canvas.height = Math.round(innerHeight * scale);
  }
  function refreshColors() {
    const cs = getComputedStyle(document.documentElement);
    colors = ['--blob-1', '--blob-2', '--blob-3', '--blob-4'].map((v) => cs.getPropertyValue(v).trim() || '#6d28d9');
    bgColor = getComputedStyle(document.body).backgroundColor || '#07061a';
    light = document.documentElement.dataset.mode === 'light';
    draw(performance.now(), true);
  }
  function draw(t, force) {
    // Flüssig-Modus (Fernseher): langsamer Hintergrund braucht nur ~10 Bilder/s
    if (!force && t - last < (document.documentElement.classList.contains('fx-lite') ? 100 : 33)) return;
    const dt = Math.min(120, t - last);
    last = t;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    const k = light ? 0.55 : 1;
    for (const b of blobs) {
      b.x += b.sx * dt; b.y += b.sy * dt;
      if (b.x < -0.1 || b.x > 1.1) b.sx *= -1;
      if (b.y < -0.1 || b.y > 1.1) b.sy *= -1;
      const pulse = 1 + Math.sin(t / 4000 + b.ph) * 0.12;
      const R = Math.max(w, h) * b.r * pulse;
      const g = ctx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, R);
      g.addColorStop(0, hexA(colors[b.c], 0.42 * k));
      g.addColorStop(0.5, hexA(colors[b.c], 0.12 * k));
      g.addColorStop(1, hexA(colors[b.c], 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (light) return;
    for (const s of stars) {
      const a = 0.25 + Math.sin(t * s.sp + s.ph) * 0.25;
      ctx.fillStyle = `rgba(255,255,255,${Math.max(0, a)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, 6.283);
      ctx.fill();
    }
  }
  function hexA(hex, a) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
    if (!m) return `rgba(109,40,217,${a})`;
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
  }
  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (document.hidden || isPlayerOpen() || store.settings?.animations === false) return;
    draw(t);
  }
  addEventListener('resize', () => { resize(); draw(performance.now(), true); });
  addEventListener('mode:change', () => { refreshColors(); requestAnimationFrame(() => refreshColors()); });
  resize();
  return { start: () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); }, refreshColors };
})();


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
  dispatchEvent(new Event('resize')); // Hintergrund-Auflösung ggf. für den Flüssig-Modus neu setzen
  if (store.state?.client?.remote) document.documentElement.classList.add('remote-client');
  applySettings();
  background.start();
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
