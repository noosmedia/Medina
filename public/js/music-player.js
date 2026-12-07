// Musik-Wiedergabe: Leiste mit Zeitleiste, Warteschlange, Zufall, Wiederholen, Visualisierer
import { api, $, esc, fmtTime, setIcon, toast, rangeFill, icon, colorsFor, initials, hydrateIcons, menuAt } from './ui.js';
import { Visualizer, VIZ_STYLES } from './visualizer.js';
import { local, setLocal } from './store.js';

const audio = new Audio();
audio.preload = 'auto';

let queue = [];          // Titel-Objekte
let order = [];          // Abspielreihenfolge (Indizes in queue)
let pos = -1;            // Position in order
let shuffle = local('music.shuffle', false);
let repeat = local('music.repeat', 'off'); // off | all | one
let transcoding = false;
let ctx = null, analyser = null, freq = null, vizRaf = 0, gainNode = null;
let countedId = null;

export const currentTrack = () => (pos >= 0 ? queue[order[pos]] : null);
export const isMusicPlaying = () => !audio.paused && !!currentTrack();
export const getQueue = () => order.slice(pos).map((i) => queue[i]);
export const getMusicAnalyser = () => (analyser ? { analyser } : null);

function emit() { window.dispatchEvent(new CustomEvent('music:change', { detail: { track: currentTrack(), playing: !audio.paused } })); }
export function claimAudio(source) { window.dispatchEvent(new CustomEvent('medina:exclusive', { detail: source })); }

export function initMusicBar() {
  audio.volume = local('volume.music', 0.85);
  const vol = $('#mb-vol');
  vol.value = audio.volume;
  rangeFill(vol);
  vol.addEventListener('input', () => { audio.volume = +vol.value; audio.muted = false; setLocal('volume.music', audio.volume); });
  $('#mb-mute').addEventListener('click', () => { audio.muted = !audio.muted; });
  audio.addEventListener('volumechange', () => setIcon($('#mb-mute'), audio.muted || audio.volume === 0 ? 'volume-x' : 'volume'));
  $('#mb-play').addEventListener('click', togglePlay);
  $('#mb-prev').addEventListener('click', prev);
  $('#mb-next').addEventListener('click', () => next(true));
  $('#mb-close').addEventListener('click', stopMusic);
  $('#mb-shuffle').addEventListener('click', () => setShuffle(!shuffle));
  $('#mb-repeat').addEventListener('click', () => setRepeat({ off: 'all', all: 'one', one: 'off' }[repeat]));
  $('#mb-fav').addEventListener('click', toggleFavCurrent);
  // Visualisierung der Musik-Leiste wählen (eigene Einstellung, unabhängig vom Kopfbereich der Musikseite)
  $('#mb-viz').addEventListener('click', (e) => {
    menuAt(e.currentTarget, VIZ_STYLES.map(([k, n]) => ({
      label: n, icon: k === barVizStyle ? 'check' : (k === 'off' ? 'x' : 'none'),
      action: () => { barVizStyle = k; setLocal('music.barViz', k); updateVizBtn(); },
    })));
  });
  updateVizBtn();
  $('#mb-queue').addEventListener('click', toggleQueue);
  audio.addEventListener('play', () => { setIcon($('#mb-play'), 'pause'); emit(); });
  audio.addEventListener('pause', () => { setIcon($('#mb-play'), 'play'); emit(); });
  audio.addEventListener('timeupdate', updateTime);
  audio.addEventListener('loadedmetadata', updateTime);
  audio.addEventListener('ended', () => { if (repeat === 'one') { audio.currentTime = 0; audio.play().catch(() => {}); } else next(false); });
  audio.addEventListener('error', () => {
    const t = currentTrack();
    if (!t || !audio.getAttribute('src')) return;
    if (!transcoding) { transcoding = true; audio.src = `/api/music/${t.id}/transcode`; audio.play().catch(() => {}); return; }
    toast(`„${t.title}“ lässt sich nicht abspielen – weiter zum nächsten Titel`, 'error');
    next(false);
  });

  // Zeitleiste
  const track = $('#mb-track');
  let dragging = false;
  const at = (e) => { const r = track.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  track.addEventListener('pointerdown', (e) => { dragging = true; track.setPointerCapture(e.pointerId); paintSeek(at(e)); });
  track.addEventListener('pointermove', (e) => { if (dragging) paintSeek(at(e)); });
  track.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    const d = duration();
    if (d && !transcoding) audio.currentTime = at(e) * d;
    else if (transcoding) toast('In umgewandelten Titeln kann nicht gesprungen werden', 'error');
  });

  window.addEventListener('medina:exclusive', (e) => { if (e.detail !== 'music') pauseMusic(); });
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('previoustrack', prev);
    ms.setActionHandler('nexttrack', () => next(true));
  }
  setShuffle(shuffle, true);
  setRepeat(repeat, true);
}

// ---------------------------------------------------------------- Abspielen
export function playTracks(list, startIndex = 0, opts = {}) {
  if (!list.length) return;
  queue = list.slice();
  if (opts.shuffle !== undefined) setShuffle(opts.shuffle, true);
  buildOrder(startIndex);
  start();
}
export function playNext(t) {
  if (!currentTrack()) return playTracks([t]);
  queue.push(t);
  order.splice(pos + 1, 0, queue.length - 1);
  toast(`„${t.title}“ wird als Nächstes gespielt`);
  renderQueue();
}
export function addToQueue(list) {
  if (!currentTrack()) return playTracks(list);
  for (const t of list) { queue.push(t); order.push(queue.length - 1); }
  toast(list.length === 1 ? `„${list[0].title}“ zur Warteschlange hinzugefügt` : `${list.length} Titel zur Warteschlange hinzugefügt`);
  renderQueue();
}

function buildOrder(startIndex) {
  order = queue.map((_, i) => i);
  if (shuffle) {
    order = order.filter((i) => i !== startIndex);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    order.unshift(startIndex);
  }
  pos = shuffle ? 0 : startIndex;
}

function start() {
  const t = currentTrack();
  if (!t) return;
  claimAudio('music');
  ensureGraph();
  transcoding = t.direct === false;
  audio.src = transcoding ? `/api/music/${t.id}/transcode` : `/api/music/${t.id}/file`;
  audio.play().catch(() => {});
  countedId = null;
  showBar();
  renderQueue();
  emit();
}

function togglePlay() {
  if (!currentTrack()) return;
  if (audio.paused) { claimAudio('music'); ensureGraph(); audio.play().catch(() => {}); } else pauseMusic();
}
export function pauseMusic() {
  if (audio.paused) return;
  muteNow();            // sofort still, ohne Nachlauf aus dem Tonpuffer
  audio.pause();
  setIcon($('#mb-play'), 'play'); // Knopf sofort umschalten
}
function prev() {
  if (audio.currentTime > 4 && !transcoding) { audio.currentTime = 0; return; }
  if (pos > 0) { pos--; start(); } else if (repeat === 'all' && order.length) { pos = order.length - 1; start(); } else { audio.currentTime = 0; }
}
function next(manual) {
  if (pos < order.length - 1) { pos++; start(); return; }
  if (repeat === 'all') { if (shuffle) buildOrder(order[0]); else pos = 0; start(); return; }
  // Ende der Liste
  audio.pause();
  audio.currentTime = 0;
  if (manual) toast('Ende der Warteschlange');
  emit();
}
export function stopMusic() {
  muteNow();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  queue = []; order = []; pos = -1;
  $('#musicbar').hidden = true;
  $('#mb-queue-panel').hidden = true;
  document.body.classList.remove('has-music');
  cancelAnimationFrame(vizRaf);
  emit();
}

function setShuffle(on, silent) {
  shuffle = on;
  setLocal('music.shuffle', on);
  $('#mb-shuffle').classList.toggle('on', on);
  $('#mb-shuffle').dataset.tip = on ? 'Zufallswiedergabe aus' : 'Zufallswiedergabe an';
  if (!silent && currentTrack()) {
    const cur = order[pos];
    buildOrder(cur);
    renderQueue();
    toast(on ? 'Zufallswiedergabe an' : 'Zufallswiedergabe aus');
  }
}
function setRepeat(mode, silent) {
  repeat = mode;
  setLocal('music.repeat', mode);
  const b = $('#mb-repeat');
  b.classList.toggle('on', mode !== 'off');
  setIcon(b, mode === 'one' ? 'repeat-one' : 'repeat');
  b.dataset.tip = { off: 'Wiederholen: aus', all: 'Wiederholen: alle Titel', one: 'Wiederholen: dieser Titel' }[mode];
  if (!silent) toast(b.dataset.tip);
}

async function toggleFavCurrent() {
  const t = currentTrack();
  if (!t) return;
  try {
    Object.assign(t, await api('/api/music/' + t.id, { method: 'PUT', body: { favorite: !t.favorite } }));
    updateFav();
    toast(t.favorite ? 'Zu Lieblingstiteln hinzugefügt' : 'Aus Lieblingstiteln entfernt');
    emit();
  } catch (e) { toast(e.message, 'error'); }
}
function updateFav() {
  const t = currentTrack();
  const b = $('#mb-fav');
  if (!t) return;
  b.classList.toggle('on', !!t.favorite);
  setIcon(b, t.favorite ? 'heart-fill' : 'heart');
}

// ---------------------------------------------------------------- Anzeige
export function coverHtml(t, cls = '') {
  const [a, b] = colorsFor(t.album || t.artist || t.title);
  return `<span class="cover-art ${cls}" style="--fa:${a};--fb:${b}"><span class="ca-fb">${icon('music')}</span><img src="/api/music/${t.id}/cover" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()"></span>`;
}

function showBar() {
  const t = currentTrack();
  $('#musicbar').hidden = false;
  document.body.classList.add('has-music');
  $('#mb-cover').innerHTML = coverHtml(t);
  $('#mb-title').textContent = t.title;
  $('#mb-artist').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
  updateFav();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || '', artwork: [{ src: `/api/music/${t.id}/cover`, sizes: '500x500', type: 'image/jpeg' }] });
  }
  cancelAnimationFrame(vizRaf);
  drawViz();
}

const duration = () => currentTrack()?.duration || audio.duration || 0;
function paintSeek(p) {
  $('#mb-fill').style.width = p * 100 + '%';
  $('#mb-knob').style.left = p * 100 + '%';
  $('#mb-time').textContent = fmtTime(p * duration());
}
function updateTime() {
  const d = duration();
  const t = audio.currentTime || 0;
  $('#mb-time').textContent = fmtTime(t);
  $('#mb-dur').textContent = fmtTime(d);
  const p = d ? t / d : 0;
  $('#mb-fill').style.width = p * 100 + '%';
  $('#mb-knob').style.left = p * 100 + '%';
  // nach 20 Sekunden als „gespielt“ zählen
  const cur = currentTrack();
  if (cur && t > 20 && countedId !== cur.id) {
    countedId = cur.id;
    api(`/api/music/${cur.id}/played`, { method: 'POST' }).then((u) => Object.assign(cur, u)).catch(() => {});
  }
}

function toggleQueue() {
  const p = $('#mb-queue-panel');
  p.hidden = !p.hidden;
  $('#mb-queue').classList.toggle('on', !p.hidden);
  if (!p.hidden) renderQueue();
}
function renderQueue() {
  const p = $('#mb-queue-panel');
  if (!p || p.hidden) return;
  const items = order.map((qi, k) => ({ t: queue[qi], k })).slice(Math.max(0, pos - 2));
  p.innerHTML = `<div class="q-head"><b>Warteschlange</b><span class="muted">${order.length - pos - 1} folgen</span></div>
    <div class="q-list">${items.map(({ t, k }) => `<div class="q-item ${k === pos ? 'cur' : ''} ${k < pos ? 'done' : ''}" data-k="${k}">
      ${coverHtml(t, 'sm')}<div class="q-text"><div class="q-t">${esc(t.title)}</div><div class="q-a">${esc(t.artist)}</div></div>
      <span class="q-d">${fmtTime(t.duration)}</span>${k > pos ? `<button class="icon-btn q-rm" data-rm="${k}" title="Aus der Warteschlange entfernen">${icon('x', 'icon-sm')}</button>` : ''}</div>`).join('')}</div>`;
  hydrateIcons(p);
  p.onclick = (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { order.splice(+rm.dataset.rm, 1); renderQueue(); return; }
    const it = e.target.closest('[data-k]');
    if (it && +it.dataset.k !== pos) { pos = +it.dataset.k; start(); }
  };
  p.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- Visualisierer
function ensureGraph() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); unmute(); return; }
  try {
    ctx = new AudioContext();
    const src = ctx.createMediaElementSource(audio);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.75;
    // mehr Spielraum nach oben, damit laute, komprimierte Musik nicht ständig am Anschlag ist
    analyser.minDecibels = -88;
    analyser.maxDecibels = -8;
    freq = new Uint8Array(analyser.frequencyBinCount);
    // Lautstärkeglied am Ende: beim Pausieren sofort stumm, statt den Tonpuffer auslaufen zu lassen
    gainNode = ctx.createGain();
    src.connect(analyser);
    analyser.connect(gainNode);
    gainNode.connect(ctx.destination);
  } catch { ctx = null; analyser = null; gainNode = null; }
}
function muteNow() {
  if (gainNode && ctx) { gainNode.gain.cancelScheduledValues(ctx.currentTime); gainNode.gain.setValueAtTime(0, ctx.currentTime); }
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}
function unmute() {
  if (gainNode && ctx) { gainNode.gain.cancelScheduledValues(ctx.currentTime); gainNode.gain.setValueAtTime(1, ctx.currentTime); }
}
// Visualisierung hinter der Musik-Leiste (gleiche Stile wie beim Radio)
let barVizStyle = local('music.barViz', 'classic');
const barViz = new Visualizer();
let barFreq = null, barWave = null;
function updateVizBtn() {
  const b = $('#mb-viz');
  if (!b) return;
  const name = (VIZ_STYLES.find(([k]) => k === barVizStyle) || [, ''])[1];
  b.classList.toggle('on', barVizStyle !== 'off');
  b.dataset.tip = barVizStyle === 'off' ? 'Visualisierung: aus – zum Einschalten klicken' : `Visualisierung: ${name} – ändern oder ausschalten`;
}
function drawViz() {
  const c = $('#music-viz');
  const g = c.getContext('2d');
  const render = (now) => {
    vizRaf = requestAnimationFrame(render);
    if (document.hidden) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    let data = null;
    if (analyser && !audio.paused) {
      if (!barFreq || barFreq.length !== analyser.frequencyBinCount) { barFreq = new Uint8Array(analyser.frequencyBinCount); barWave = new Uint8Array(analyser.fftSize); }
      analyser.getByteFrequencyData(barFreq);
      analyser.getByteTimeDomainData(barWave);
      data = { freq: barFreq, wave: barWave };
    }
    const cs = getComputedStyle(document.documentElement);
    const colors = [cs.getPropertyValue('--music-1').trim() || '#6366f1', cs.getPropertyValue('--music-2').trim() || '#ec4899'];
    // Mittelpunkt für Ring/Partikel/Tunnel: das Cover links in der Leiste
    const cover = $('#mb-cover');
    let opts = {};
    if (cover) {
      const br = c.getBoundingClientRect(), cr = cover.getBoundingClientRect();
      opts = { cx: (cr.left - br.left + cr.width / 2) * dpr, cy: (cr.top - br.top + cr.height / 2) * dpr, r: (cr.width / 2 + 2) * dpr };
    }
    barViz.draw(barVizStyle, g, w, h, data, colors, (now || performance.now()) / 1000, opts);
  };
  render();
}
