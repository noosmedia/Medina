// Radio-Wiedergabe mit Leiste, Klang-Visualisierer und „Jetzt läuft“-Anzeige
import { api, $, esc, setIcon, toast, rangeFill, initials, colorsFor, menuAt } from './ui.js';
import { Visualizer, VIZ_STYLES } from './visualizer.js';
import { local, setLocal } from './store.js';

const audio = new Audio();
audio.crossOrigin = 'anonymous';
audio.preload = 'none';

let station = null;
let hls = null;
let ctx = null, analyser = null, freq = null, gainNode = null;
let npTimer = 0;
let favUuids = new Set();
let vizRaf = 0;
export const radioState = { title: '', playing: false };

export const currentStation = () => station;
export const getAnalyser = () => (analyser ? { analyser, freq } : null);

function emit() { window.dispatchEvent(new CustomEvent('radio:change', { detail: { station, playing: radioState.playing, title: radioState.title } })); }

export function initRadioBar() {
  audio.volume = local('volume.radio', 0.8);
  const vol = $('#rb-vol');
  vol.value = audio.volume;
  rangeFill(vol);
  vol.addEventListener('input', () => { audio.volume = +vol.value; audio.muted = false; setLocal('volume.radio', audio.volume); });
  $('#rb-mute').addEventListener('click', () => { audio.muted = !audio.muted; });
  audio.addEventListener('volumechange', () => setIcon($('#rb-mute'), audio.muted ? 'volume-x' : 'volume'));
  $('#rb-play').addEventListener('click', () => (audio.paused ? resumeRadio() : pauseRadio()));
  $('#rb-stop').addEventListener('click', stopRadio);
  $('#rb-fav').addEventListener('click', toggleFavCurrent);
  // Visualisierung der Leiste wählen (eigene Einstellung, unabhängig vom Radio-Kopfbereich)
  $('#rb-viz').addEventListener('click', (e) => {
    menuAt(e.currentTarget, VIZ_STYLES.map(([k, n]) => ({
      label: n, icon: k === barVizStyle ? 'check' : (k === 'off' ? 'x' : 'none'),
      action: () => { barVizStyle = k; setLocal('radio.barViz', k); updateVizBtn(); },
    })));
  });
  updateVizBtn();
  audio.addEventListener('playing', () => { radioState.playing = true; setIcon($('#rb-play'), 'pause'); emit(); });
  audio.addEventListener('pause', () => { radioState.playing = false; setIcon($('#rb-play'), 'play'); emit(); });
  audio.addEventListener('error', () => {
    if (!station || hls) return;
    if (!audio.getAttribute('src')) return;
    toast(`„${station.name}“ ist gerade nicht erreichbar`, 'error');
    stopRadio();
  });
  refreshFavs();
  // Musik übernimmt die Leiste unten → Radio beenden; Videos/TV → Radio nur pausieren
  window.addEventListener('medina:exclusive', (e) => { if (e.detail === 'music') { if (station) stopRadio(); } else if (e.detail !== 'radio') pauseRadio(); });
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', resumeRadio);
    navigator.mediaSession.setActionHandler('pause', pauseRadio);
    navigator.mediaSession.setActionHandler('stop', stopRadio);
  }
}

export async function refreshFavs() {
  try {
    const list = await api('/api/radio/stations');
    favUuids = new Set(list.filter((s) => s.favorite).map((s) => s.uuid || s.url));
    updateFavBtn();
  } catch { /* ignorieren */ }
  return favUuids;
}
export const isFav = (s) => favUuids.has(s.uuid || s.url);

export async function toggleFav(s) {
  const key = s.uuid || s.url;
  if (favUuids.has(key)) {
    const list = await api('/api/radio/stations');
    const saved = list.find((x) => (s.uuid && x.uuid === s.uuid) || x.url === s.url);
    if (saved) await api('/api/radio/stations/' + saved.id, { method: 'DELETE' });
    favUuids.delete(key);
    toast(`„${s.name}“ aus Favoriten entfernt`);
  } else {
    await api('/api/radio/stations', { method: 'POST', body: { ...s, favorite: true } });
    favUuids.add(key);
    toast(`„${s.name}“ zu Favoriten hinzugefügt`);
  }
  updateFavBtn();
  emit();
  return favUuids.has(key);
}
function toggleFavCurrent() { if (station) toggleFav(station).catch((e) => toast(e.message, 'error')); }
function updateFavBtn() {
  const b = $('#rb-fav');
  if (!b || !station) return;
  const on = isFav(station);
  b.classList.toggle('on', on);
  setIcon(b, on ? 'heart-fill' : 'heart');
}

function ensureAudioGraph() {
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

export function playStation(s) {
  window.dispatchEvent(new CustomEvent('medina:exclusive', { detail: 'radio' }));
  station = { ...s };
  radioState.title = '';
  if (hls) { hls.destroy(); hls = null; }
  audio.crossOrigin = 'anonymous';
  ensureAudioGraph();
  const isHls = s.hls || /\.m3u8(\?|$)/i.test(s.url);
  if (isHls && window.Hls && window.Hls.isSupported()) {
    hls = new window.Hls();
    hls.loadSource('/api/hls?url=' + encodeURIComponent(s.url));
    hls.attachMedia(audio);
    hls.on(window.Hls.Events.ERROR, (_, d) => { if (d.fatal) { toast(`„${s.name}“ ist gerade nicht erreichbar`, 'error'); stopRadio(); } });
  } else {
    audio.src = '/api/stream?url=' + encodeURIComponent(s.url);
  }
  audio.play().catch(() => {});
  showBar();
  api('/api/radio/played', { method: 'POST', body: s }).catch(() => {});
  pollNowPlaying();
  emit();
}

export function pauseRadio() {
  if (audio.paused) return;
  muteNow();            // sofort still, ohne Nachlauf aus dem Tonpuffer
  audio.pause();
  setIcon($('#rb-play'), 'play'); // Knopf sofort umschalten, nicht erst auf das Ereignis warten
}
export function resumeRadio() {
  if (!station) return;
  window.dispatchEvent(new CustomEvent('medina:exclusive', { detail: 'radio' }));
  ensureAudioGraph();
  // Live-Stream: neu verbinden, damit es nicht verzögert weiterläuft
  if (!hls) audio.src = '/api/stream?url=' + encodeURIComponent(station.url);
  audio.play().catch(() => {});
}
export function stopRadio() {
  muteNow();
  audio.pause();
  if (hls) { hls.destroy(); hls = null; }
  audio.removeAttribute('src');
  audio.load();
  station = null;
  radioState.playing = false;
  clearInterval(npTimer);
  $('#radiobar').hidden = true;
  document.body.classList.remove('has-radio');
  cancelAnimationFrame(vizRaf);
  emit();
}

function showBar() {
  const bar = $('#radiobar');
  bar.hidden = false;
  document.body.classList.add('has-radio');
  const [a, b] = colorsFor(station.name);
  const cover = $('#rb-cover');
  cover.style.background = `linear-gradient(135deg, ${a}, ${b})`;
  cover.innerHTML = station.favicon
    ? `<img src="${esc(station.favicon)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.textContent='${esc(initials(station.name))}'">`
    : esc(initials(station.name));
  $('#rb-name').textContent = station.name;
  $('#rb-title').textContent = (station.tags || []).slice(0, 3).join(' · ') || station.country || 'Live-Radio';
  updateFavBtn();
  updateMediaSession();
  cancelAnimationFrame(vizRaf);
  drawViz();
}

function updateMediaSession() {
  if (!('mediaSession' in navigator) || !station) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: radioState.title || station.name, artist: radioState.title ? station.name : 'Medina Radio',
    artwork: station.favicon ? [{ src: station.favicon }] : [],
  });
}

function pollNowPlaying() {
  clearInterval(npTimer);
  const s = station;
  const fetchNp = async () => {
    if (!station || station !== s) return;
    try {
      const np = await api('/api/radio/nowplaying?url=' + encodeURIComponent(s.url));
      if (station !== s) return;
      if (np.title && np.title !== radioState.title) {
        radioState.title = np.title;
        $('#rb-title').textContent = '♪ ' + np.title;
        updateMediaSession();
        emit();
      }
    } catch { /* ignorieren */ }
  };
  fetchNp();
  npTimer = setInterval(fetchNp, 20000);
}

// Visualisierung hinter der Radio-Leiste (gleiche Stile wie im Radio-Kopfbereich)
let barVizStyle = local('radio.barViz', 'classic');
const barViz = new Visualizer();
let barFreq = null, barWave = null;
function updateVizBtn() {
  const b = $('#rb-viz');
  if (!b) return;
  const name = (VIZ_STYLES.find(([k]) => k === barVizStyle) || [, ''])[1];
  b.classList.toggle('on', barVizStyle !== 'off');
  b.dataset.tip = barVizStyle === 'off' ? 'Visualisierung: aus – zum Einschalten klicken' : `Visualisierung: ${name} – ändern oder ausschalten`;
}
function drawViz() {
  const c = $('#radio-viz');
  const g = c.getContext('2d');
  const render = (now) => {
    vizRaf = requestAnimationFrame(render);
    if (document.hidden) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    let data = null;
    if (analyser && radioState.playing) {
      if (!barFreq || barFreq.length !== analyser.frequencyBinCount) { barFreq = new Uint8Array(analyser.frequencyBinCount); barWave = new Uint8Array(analyser.fftSize); }
      analyser.getByteFrequencyData(barFreq);
      analyser.getByteTimeDomainData(barWave);
      data = { freq: barFreq, wave: barWave };
    }
    const cs = getComputedStyle(document.documentElement);
    const colors = [cs.getPropertyValue('--radio-1').trim() || '#7f5cff', cs.getPropertyValue('--radio-2').trim() || '#19e3ff'];
    // Mittelpunkt für Ring/Partikel/Tunnel: das Senderlogo links in der Leiste
    const cover = $('#rb-cover');
    let opts = {};
    if (cover) {
      const br = c.getBoundingClientRect(), cr = cover.getBoundingClientRect();
      opts = { cx: (cr.left - br.left + cr.width / 2) * dpr, cy: (cr.top - br.top + cr.height / 2) * dpr, r: (cr.width / 2 + 2) * dpr };
    }
    barViz.draw(barVizStyle, g, w, h, data, colors, (now || performance.now()) / 1000, opts);
  };
  render();
}
