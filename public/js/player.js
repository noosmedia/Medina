// Vollbild-Wiedergabe für Fernsehsender (HLS) und eigene Videos
import { api, $, esc, fmtTime, logoHtml, setIcon, toast, rangeFill, hydrateIcons } from './ui.js';
import { local, setLocal } from './store.js';
import { pauseRadio } from './radio-player.js';
import { setContextProvider } from './controls.js';

let P = null; // DOM-Referenzen
let hls = null;
let cur = null; // aktueller Zustand
let idleTimer = 0;
let saveTimer = 0;
let osdTimer = 0;
let numBuf = '', numTimer = 0;

export const isPlayerOpen = () => !!cur;

export function initPlayer() {
  P = {
    root: $('#player'), video: $('#player-video'), loading: $('#player-loading'), error: $('#player-error'),
    name: $('#pl-name'), kicker: $('#pl-kicker'), topActions: $('#pl-top-actions'),
    play: $('#pl-play'), mute: $('#pl-mute'), vol: $('#pl-vol'), full: $('#pl-full'), pip: $('#pl-pip'),
    prev: $('#pl-prev'), next: $('#pl-next'), back: $('#pl-back'), fwd: $('#pl-fwd'), list: $('#pl-list'),
    quality: $('#pl-quality'), subs: $('#pl-subs'), zap: $('#zap'), osd: $('#osd'),
    track: $('#pl-track'), fill: $('#pl-fill'), buf: $('#pl-buf'), knob: $('#pl-knob'), time: $('#pl-time'), dur: $('#pl-dur'),
  };
  const v = P.video;
  v.volume = local('volume.player', 1);
  v.muted = local('muted.player', false);
  P.vol.value = v.volume;
  rangeFill(P.vol);

  $('#pl-close').addEventListener('click', closePlayer);
  P.play.addEventListener('click', togglePlay);
  v.addEventListener('click', togglePlay);
  v.addEventListener('dblclick', toggleFull);
  P.full.addEventListener('click', toggleFull);
  if (!document.pictureInPictureEnabled) P.pip.hidden = true; // im eigenen Medina-Fenster nicht verfügbar
  P.pip.addEventListener('click', async () => {
    try { document.pictureInPictureElement ? await document.exitPictureInPicture() : await v.requestPictureInPicture(); } catch { toast('Bild im Bild ist hier nicht möglich', 'error'); }
  });
  P.mute.addEventListener('click', () => { v.muted = !v.muted; });
  P.vol.addEventListener('input', () => { v.volume = +P.vol.value; v.muted = false; });
  v.addEventListener('volumechange', () => {
    setIcon(P.mute, v.muted || v.volume === 0 ? 'volume-x' : 'volume');
    setLocal('volume.player', v.volume); setLocal('muted.player', v.muted);
  });
  v.addEventListener('play', () => setIcon(P.play, 'pause'));
  v.addEventListener('pause', () => setIcon(P.play, 'play'));
  v.addEventListener('waiting', () => P.loading.classList.remove('hide'));
  v.addEventListener('playing', () => { P.loading.classList.add('hide'); P.error.hidden = true; });
  v.addEventListener('canplay', () => P.loading.classList.add('hide'));
  v.addEventListener('timeupdate', updateTime);
  v.addEventListener('progress', updateTime);
  v.addEventListener('ended', () => {
    if (cur?.kind !== 'video') return;
    saveProgress(true);
    // mehrteiliger Film (wie in Plex): nächsten Teil direkt anschließen
    if (cur.part < parts().length - 1) { cur.part++; startPart(0); return; }
    step(1, true);
  });
  v.addEventListener('error', () => onMediaError());

  P.prev.addEventListener('click', () => step(-1));
  P.next.addEventListener('click', () => step(1));
  P.back.addEventListener('click', () => seekBy(-10));
  P.fwd.addEventListener('click', () => seekBy(30));
  P.list.addEventListener('click', toggleZap);
  P.quality.addEventListener('change', () => { if (hls) hls.currentLevel = +P.quality.value; });
  P.subs.addEventListener('click', () => {
    setLocal('subs.tv', !local('subs.tv', true));
    applySubs();
    showOsd(local('subs.tv', true) ? 'Untertitel an' : 'Untertitel aus');
  });

  // Zeitleiste
  let dragging = false;
  const seekFromEvent = (e) => {
    const r = P.track.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    return p * duration();
  };
  P.track.addEventListener('pointerdown', (e) => { dragging = true; P.track.setPointerCapture(e.pointerId); previewSeek(seekFromEvent(e)); });
  P.track.addEventListener('pointermove', (e) => { if (dragging) previewSeek(seekFromEvent(e)); });
  P.track.addEventListener('pointerup', (e) => { if (!dragging) return; dragging = false; seekTo(seekFromEvent(e)); });

  P.root.addEventListener('pointermove', wake);
  document.addEventListener('keydown', onKey);
}

// ---------------------------------------------------------------- Öffnen
// opts: { kind: 'tv', channels, index } oder { kind: 'video', videos, index }
export function openPlayer(opts) {
  pauseRadio();
  window.dispatchEvent(new CustomEvent('medina:exclusive', { detail: 'video' }));
  cur = { ...opts, offset: 0, transcoding: false, part: 0 };
  P.root.hidden = false;
  P.root.classList.toggle('live', opts.kind === 'tv');
  P.root.classList.toggle('kind-video', opts.kind === 'video');
  P.zap.hidden = true;
  document.body.style.overflow = 'hidden';
  setContextProvider(() => contextItems());
  load();
  wake();
}

function load() {
  const v = P.video;
  stopMedia();
  P.error.hidden = true;
  P.loading.classList.remove('hide');
  P.quality.hidden = true;
  P.subs.hidden = true;
  if (cur.kind === 'tv') {
    const ch = cur.channels[cur.index];
    P.name.textContent = ch.name;
    P.kicker.innerHTML = `<span class="live-badge">LIVE</span><span>${esc(ch.group || 'Fernsehen')}</span><span>Kanal ${cur.index + 1}</span>`;
    P.topActions.innerHTML = '';
    showOsd(`${ch.logo ? `<img src="${esc(ch.logo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span>${cur.index + 1} · ${esc(ch.name)}</span>`);
    playHls('/api/hls?url=' + encodeURIComponent(ch.url));
    api(`/api/channels/${ch.id}/watched`, { method: 'POST' }).catch(() => {});
    if (!P.zap.hidden) renderZap();
  } else {
    const item = cur.videos[cur.index];
    P.name.textContent = item.title;
    P.kicker.innerHTML = `<span>${esc(item.category || 'Video')}</span>${item.height ? `<span>${item.height}p</span>` : ''}`;
    P.topActions.innerHTML = `<button class="icon-btn" title="Im externen Player öffnen" data-ext><i data-icon="external"></i></button>`;
    hydrateIcons(P.topActions);
    P.topActions.querySelector('[data-ext]').onclick = () => {
      api(`/api/videos/${item.id}/external`, { method: 'POST' }).then((r) => toast(`Geöffnet mit ${r.player}`)).catch((e) => toast(e.message, 'error'));
      closePlayer();
    };
    const start = item.position > 30 && !item.watched ? item.position : 0;
    if (start) toast(`Fortgesetzt bei ${fmtTime(start)}`);
    const at = locate(start);
    cur.part = at.part;
    startPart(at.local, true);
    clearInterval(saveTimer);
    saveTimer = setInterval(() => saveProgress(), 10000);
  }
  updateTime();
}

// Teile eines Films (CD1, CD2 …); ein normaler Film ist ein einziger Teil
function parts() {
  const item = cur.videos[cur.index];
  return item.parts?.length ? item.parts : [{ id: item.id, duration: item.duration, direct: item.direct }];
}
const partStart = (i) => parts().slice(0, i).reduce((t, p) => t + (p.duration || 0), 0);
// Gesamtzeit → Teil + Zeit innerhalb des Teils
function locate(t) {
  const ps = parts();
  for (let i = 0; i < ps.length; i++) {
    const s0 = partStart(i);
    if (t < s0 + (ps[i].duration || 0) || i === ps.length - 1) return { part: i, local: Math.max(0, t - s0) };
  }
  return { part: 0, local: 0 };
}
function startPart(local, first = false) {
  const ps = parts(), item = cur.videos[cur.index], part = ps[cur.part];
  cur.transcoding = part.direct === false;
  P.kicker.innerHTML = `<span>${esc(item.category || 'Video')}</span>${item.height ? `<span>${item.height}p</span>` : ''}${ps.length > 1 ? `<span>Teil ${cur.part + 1} von ${ps.length}</span>` : ''}`;
  if (!first && ps.length > 1) showOsd(`Teil ${cur.part + 1} von ${ps.length}`);
  setVideoSource(local);
  api(`/api/videos/${part.id}`, { method: 'PUT', body: { ...(first ? { played: true } : {}), position: local } }).catch(() => {});
}

function setVideoSource(start) {
  const id = parts()[cur.part].id;
  const v = P.video;
  stopVod();
  if (cur.transcoding) {
    cur.offset = start;
    if (window.Hls && window.Hls.isSupported()) return playVod(id, start);
    v.src = `/api/videos/${id}/transcode?t=${start.toFixed(1)}`; // Rückfall ohne HLS
  } else {
    cur.offset = 0;
    v.src = `/api/videos/${id}/file`;
    if (start) v.addEventListener('loadedmetadata', () => { v.currentTime = start; }, { once: true });
  }
  v.play().catch(() => {});
}

// Umgewandelte Filme: der Server schreibt kurze HLS-Stücke, hls.js holt sie und hält bis zu 2 Minuten Vorrat
let vod = null; // { sid, hls, token }
let vodToken = 0;
function stopVod() {
  vodToken++;
  if (!vod) return;
  const { hls: h, url } = vod;
  vod = null;
  try { h && h.destroy(); } catch { /* ignorieren */ }
  const sid = /\/api\/vod\/([0-9a-f]+)\//.exec(url || '')?.[1];
  if (sid) api(`/api/vod/${sid}`, { method: 'DELETE' }).catch(() => {});
}
async function playVod(id, start) {
  const v = P.video, token = vodToken;
  v.removeAttribute('src');
  P.loading.classList.remove('hide');
  let url;
  try { ({ url } = await api(`/api/videos/${id}/vod?t=${start.toFixed(1)}`, { method: 'POST' })); }
  catch (e) { if (token === vodToken) showError('Wiedergabe nicht möglich', e.message); return; }
  if (token !== vodToken || !cur) { api(`/api/vod/${/\/api\/vod\/([0-9a-f]+)\//.exec(url)[1]}`, { method: 'DELETE' }).catch(() => {}); return; }
  const h = new window.Hls({
    enableWorker: true, startPosition: 0, maxBufferLength: 120, maxMaxBufferLength: 180, backBufferLength: 60,
    manifestLoadingMaxRetry: 6, levelLoadingMaxRetry: 6, fragLoadingMaxRetry: 6,
  });
  vod = { hls: h, url };
  let retries = 0;
  h.on(window.Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
  h.on(window.Hls.Events.ERROR, (_, data) => {
    if (!data.fatal || !vod || vod.hls !== h) return;
    if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && retries < 3) { retries++; h.recoverMediaError(); return; }
    if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && retries < 3) { retries++; h.startLoad(); return; }
    showError('Wiedergabe nicht möglich', 'Die Umwandlung dieses Films ist abgebrochen. „Erneut versuchen“ startet sie an der aktuellen Stelle neu.');
  });
  h.loadSource(url);
  h.attachMedia(v);
}
// wie weit die laufende Umwandlung schon ist (Sekunden ab ihrer Startstelle)
const vodReady = () => vod?.hls?.levels?.[0]?.details?.totalduration || 0;

function playHls(src) {
  const v = P.video;
  if (window.Hls && window.Hls.isSupported()) {
    hls = new window.Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30, maxBufferLength: 30 });
    hls.on(window.Hls.Events.MANIFEST_PARSED, (_, data) => {
      v.play().catch(() => {});
      const levels = hls.levels || [];
      if (levels.length > 1) {
        P.quality.innerHTML = `<option value="-1">Automatisch</option>` + levels.map((l, i) => `<option value="${i}">${l.height ? l.height + 'p' : Math.round((l.bitrate || 0) / 1000) + ' kbit/s'}</option>`).join('');
        P.quality.value = '-1';
        P.quality.hidden = false;
      }
    });
    // Untertitel, die der Sender mitschickt: Knopf zeigen, gemerkte Wahl anwenden
    hls.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED, () => applySubs());
    hls.on(window.Hls.Events.SUBTITLE_TRACK_SWITCH, () => { if (!local('subs.tv', true) && hls.subtitleTrack !== -1) hls.subtitleTrack = -1; });
    let retries = 0;
    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && retries < 2) { retries++; hls.startLoad(); return; }
      if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && retries < 2) { retries++; hls.recoverMediaError(); return; }
      showError('Sender nicht verfügbar', 'Der Stream antwortet gerade nicht. Vielleicht ist der Sender nur zeitweise oder nur in bestimmten Regionen verfügbar.');
    });
    hls.loadSource(src);
    hls.attachMedia(v);
  } else {
    v.src = src;
    v.play().catch(() => {});
  }
}

function applySubs() {
  const tracks = hls?.subtitleTracks || [];
  P.subs.hidden = !tracks.length;
  if (!tracks.length) return;
  const on = local('subs.tv', true);
  P.subs.classList.toggle('on', on);
  P.subs.title = on ? 'Untertitel ausschalten' : 'Untertitel einschalten';
  hls.subtitleDisplay = on;
  if (!on) hls.subtitleTrack = -1;
  else if (hls.subtitleTrack === -1) {
    const d = tracks.findIndex((t) => t.default);
    hls.subtitleTrack = d >= 0 ? d : 0;
  }
}

function onMediaError() {
  if (!cur || vod) return; // umgewandelte Filme: hls.js meldet Fehler selbst
  if (!P.video.getAttribute('src') && !hls) return; // Quelle wurde absichtlich entfernt
  if (cur.kind === 'video' && !cur.transcoding) {
    // Format nicht direkt abspielbar → vom Server umwandeln lassen
    cur.transcoding = true;
    const at = P.video.currentTime || 0;
    toast('Format wird umgewandelt – einen Moment …');
    setVideoSource(at > 30 ? at : 0);
    return;
  }
  if (cur.kind === 'tv' && hls) return; // HLS meldet Fehler selbst
  showError('Wiedergabe nicht möglich', cur.kind === 'video' ? 'Diese Datei kann nicht abgespielt werden. Versuche es mit dem externen Player.' : 'Der Stream konnte nicht geladen werden.');
}

function showError(title, text) {
  P.loading.classList.add('hide');
  P.error.hidden = false;
  P.error.innerHTML = `<h3>${esc(title)}</h3><p>${esc(text)}</p><div style="display:flex;gap:10px;justify-content:center">
    <button class="btn" data-retry>Erneut versuchen</button>${cur.kind === 'tv' && cur.channels.length > 1 ? '<button class="btn primary" data-next>Nächster Sender</button>' : ''}</div>`;
  P.error.querySelector('[data-retry]').onclick = () => load();
  const n = P.error.querySelector('[data-next]');
  if (n) n.onclick = () => step(1);
}

function stopMedia() {
  if (hls) { try { hls.destroy(); } catch { /* ignorieren */ } hls = null; }
  stopVod();
  const v = P.video;
  v.pause();
  v.removeAttribute('src');
  v.load();
}

export function closePlayer() {
  if (!cur) return;
  if (cur.kind === 'video') saveProgress();
  clearInterval(saveTimer);
  stopMedia();
  if (document.fullscreenElement === P.root) document.exitFullscreen().catch(() => {});
  setContextProvider(null);
  const onClose = cur.onClose;
  cur = null;
  P.root.hidden = true;
  document.body.style.overflow = '';
  onClose && onClose();
}

// ---------------------------------------------------------------- Steuerung
function togglePlay() {
  const v = P.video;
  if (v.paused) v.play().catch(() => {}); else v.pause();
  showOsd(v.paused ? '❚❚ Pause' : '▶ Wiedergabe');
}
function toggleFull() {
  if (document.fullscreenElement === P.root) document.exitFullscreen().catch(() => {});
  else P.root.requestFullscreen().catch(() => {});
}
// Vollbild-Knopf zeigt, was ein Klick bewirkt: ganzer Monitor ↔ zurück ins Fenster
function updateFullIcon() {
  const on = document.fullscreenElement === P.root;
  setIcon(P.full, on ? 'minimize' : 'maximize');
  const t = on ? 'Vollbild beenden (F)' : 'Vollbild (F)';
  P.full.title = t; P.full.dataset.tip = t;
}
document.addEventListener('fullscreenchange', () => { if (P) updateFullIcon(); });
function contextItems() {
  const v = P.video;
  const items = [
    { label: v.paused ? 'Wiedergabe' : 'Pause', icon: v.paused ? 'play' : 'pause', key: 'Leertaste', action: togglePlay },
    { label: v.muted ? 'Ton an' : 'Stumm', icon: v.muted ? 'volume' : 'volume-x', key: 'M', action: () => { v.muted = !v.muted; } },
  ];
  if (cur.kind === 'tv') {
    items.push({ label: 'Nächster Sender', icon: 'chevron-down', key: '↓', action: () => step(1) });
    items.push({ label: 'Vorheriger Sender', icon: 'chevron-up', key: '↑', action: () => step(-1) });
    items.push({ label: P.zap.hidden ? 'Senderliste zeigen' : 'Senderliste ausblenden', icon: 'list', key: 'L', action: toggleZap });
  } else {
    items.push({ label: '10 Sekunden zurück', icon: 'rewind', key: '←', action: () => seekBy(-10) });
    items.push({ label: '30 Sekunden vor', icon: 'forward', key: '→', action: () => seekBy(30) });
  }
  items.push({ label: document.fullscreenElement === P.root ? 'Player-Vollbild beenden' : 'Player im Vollbild', icon: 'maximize', key: 'F', action: toggleFull });
  if (document.pictureInPictureEnabled) items.push({ label: 'Bild im Bild', icon: 'pip', action: () => P.pip.click() });
  items.push('-', { label: 'Player schließen', icon: 'x', key: 'Esc', action: closePlayer });
  return items;
}
function step(dir, auto = false) {
  if (!cur) return;
  const list = cur.kind === 'tv' ? cur.channels : cur.videos;
  if (list.length < 2) { if (auto) closePlayer(); return; }
  if (cur.kind === 'video') saveProgress();
  let i = cur.index + dir;
  if (cur.kind === 'video' && auto && i >= list.length) { closePlayer(); return; }
  cur.index = (i + list.length) % list.length;
  load();
}
function duration() {
  if (!cur) return 0;
  if (cur.kind === 'video') return cur.videos[cur.index].duration || P.video.duration || 0;
  return P.video.duration || 0;
}
const localTime = () => (cur?.offset || 0) + (P.video.currentTime || 0);
function currentTime() { return cur?.kind === 'video' ? partStart(cur.part) + localTime() : localTime(); }
function seekTo(t) {
  if (!cur || cur.kind !== 'video') return;
  t = Math.max(0, Math.min(duration() - 1, t));
  const at = locate(t);
  if (at.part !== cur.part) { saveProgress(); cur.part = at.part; startPart(at.local); }
  // umgewandelt: innerhalb des schon umgewandelten Teils direkt springen, sonst ab der Stelle neu umwandeln
  else if (cur.transcoding && vod && at.local >= cur.offset && at.local < cur.offset + vodReady() - 2) P.video.currentTime = at.local - cur.offset;
  else if (cur.transcoding) setVideoSource(at.local);
  else P.video.currentTime = at.local;
  updateTime();
}
function seekBy(d) { seekTo(currentTime() + d); showOsd(`${d > 0 ? '+' : ''}${d} s`); }
function previewSeek(t) {
  const d = duration() || 1;
  P.fill.style.width = (t / d * 100) + '%';
  P.knob.style.left = (t / d * 100) + '%';
  P.time.textContent = fmtTime(t);
}
function updateTime() {
  if (!cur || cur.kind !== 'video') return;
  const d = duration();
  const t = currentTime();
  P.time.textContent = fmtTime(t);
  P.dur.textContent = fmtTime(d);
  const pct = d ? (t / d) * 100 : 0;
  P.fill.style.width = pct + '%';
  P.knob.style.left = pct + '%';
  // Vorlade-Balken: nur bei umgewandelten Filmen (hls.js meldet den Vorrat genau); bei direkt
  // abgespielten Dateien meldet WebKit immer den ganzen Film – dort kein Balken
  const v = P.video;
  if (!vod || !d || !v.buffered.length) { P.buf.style.width = '0%'; return; }
  let end = 0;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 1) end = Math.max(end, v.buffered.end(i));
  P.buf.style.width = Math.min(100, ((partStart(cur.part) + cur.offset + end) / d) * 100) + '%';
}
function saveProgress(finished = false) {
  if (!cur || cur.kind !== 'video') return;
  const item = cur.videos[cur.index], part = parts()[cur.part];
  // gespeichert wird je Teil; der Server rechnet den Fortschritt des ganzen Films daraus
  const pos = finished ? part.duration || localTime() : localTime();
  if (!pos) return;
  item.position = partStart(cur.part) + pos;
  api(`/api/videos/${part.id}`, { method: 'PUT', body: { position: pos } }).then((u) => { item.watched = u.watched; }).catch(() => {});
}

function showOsd(html) {
  P.osd.innerHTML = html;
  P.osd.classList.add('show');
  clearTimeout(osdTimer);
  osdTimer = setTimeout(() => P.osd.classList.remove('show'), 1800);
}

function wake() {
  P.root.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (cur && !P.video.paused && P.zap.hidden) P.root.classList.add('idle'); }, 3200);
}

// ---------------------------------------------------------------- Senderliste im Player
function toggleZap() {
  P.zap.hidden = !P.zap.hidden;
  if (!P.zap.hidden) renderZap();
}
function renderZap() {
  P.zap.innerHTML = cur.channels.map((c, i) => `<div class="zi ${i === cur.index ? 'cur' : ''}" data-i="${i}">
    <span class="znum">${i + 1}</span><span class="zl">${logoHtml(c.name, c.logo)}</span><span class="zn">${esc(c.name)}</span></div>`).join('');
  P.zap.onclick = (e) => {
    const it = e.target.closest('.zi');
    if (it) { cur.index = +it.dataset.i; load(); }
  };
  P.zap.querySelector('.cur')?.scrollIntoView({ block: 'center' });
}

function onKey(e) {
  if (!cur) return;
  if (e.target.matches('input, textarea, select') && e.key !== 'Escape') return;
  wake();
  const k = e.key;
  if (k === 'Escape') {
    if (!P.zap.hidden) { P.zap.hidden = true; return; }
    if (document.fullscreenElement) return;
    closePlayer();
  } else if (k === ' ' || k === 'k') { e.preventDefault(); togglePlay(); }
  else if (k === 'f') toggleFull();
  else if (k === 'm') P.video.muted = !P.video.muted;
  else if (k === 'l' && cur.kind === 'tv') toggleZap();
  else if (k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); if (cur.kind === 'tv') step(-1); else changeVol(0.05); }
  else if (k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); if (cur.kind === 'tv') step(1); else changeVol(-0.05); }
  else if (k === 'ArrowLeft') { if (cur.kind === 'video') seekBy(-10); else changeVol(-0.05); }
  else if (k === 'ArrowRight') { if (cur.kind === 'video') seekBy(30); else changeVol(0.05); }
  else if (k === '+') changeVol(0.05);
  else if (k === '-') changeVol(-0.05);
  else if (/^\d$/.test(k) && cur.kind === 'tv') {
    numBuf += k;
    showOsd(`Kanal ${numBuf}`);
    clearTimeout(numTimer);
    numTimer = setTimeout(() => {
      const n = parseInt(numBuf, 10) - 1;
      numBuf = '';
      if (n >= 0 && n < cur.channels.length) { cur.index = n; load(); }
    }, 1100);
  }
}
function changeVol(d) {
  const v = P.video;
  v.volume = Math.max(0, Math.min(1, v.volume + d));
  v.muted = false;
  P.vol.value = v.volume;
  P.vol.dispatchEvent(new Event('input'));
  showOsd(`🔊 ${Math.round(v.volume * 100)} %`);
}
