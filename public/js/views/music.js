// Musik: Titel, Alben, Interpreten, Playlists, Lieblingstitel – mit Detailseiten
import { api, esc, icon, el, toast, modal, confirmDialog, promptDialog, menu, menuAt, debounce, hydrateIcons, fmtTime, fmtSize, fmtDate, colorsFor, initials } from '../ui.js';
import { local, setLocal } from '../store.js';
import { viewControl } from '../viewctl.js';
import { playTracks, playNext, addToQueue, currentTrack, isMusicPlaying, coverHtml, getMusicAnalyser } from '../music-player.js';
import { Visualizer, VIZ_STYLES } from '../visualizer.js';
import { enableDropUpload, uploadFiles } from './upload.js';

const NO_ALBUM = 'Einzeltitel';
const albumKey = (t) => `${t.albumArtist || t.artist}\u0001${t.album || NO_ALBUM}`;
const fmtLen = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60} Min.` : `${m} Min.`; };

export async function render(view, params = []) {
  let [tracks, playlists] = await Promise.all([api('/api/music'), api('/api/playlists')]);
  const detail = params[0] && params[1] ? { kind: params[0], id: params.slice(1).join('/') } : null;
  let tab = local('music.tab', 'tracks');
  let sort = local('music.sort', 'artist');
  let query = '';
  let bpmF = local('music.bpm', 'all'); // BPM-Auswahl: all | r:von:bis | e:wert | none
  let shown = []; // aktuell angezeigte Titelliste (für Abspielen/Menüs)

  view.innerHTML = `<div class="page" style="--c1:var(--music-1);--c2:var(--music-2)">
    <header class="page-head">
      <div><h1><span class="grad">Musik</span></h1><p data-sub></p></div>
      <div class="head-actions">
        <label class="search">${icon('search')}<input class="input" type="search" placeholder="Titel, Interpret oder Album suchen …" data-q></label>
        <button class="btn" data-act="scan" title="Musikordner neu einlesen">${icon('refresh')}</button>
        <button class="btn primary" data-act="upload">${icon('upload')} Importieren</button>
        <input type="file" accept="audio/*,.flac,.opus,.m4a,.wma" multiple hidden data-file>
      </div>
    </header>
    <div data-top></div>
    <div data-scan></div>
    <div data-body></div>
  </div>`;
  const top = view.querySelector('[data-top]');
  const body = view.querySelector('[data-body]');

  // ---------------------------------------------------------------- Gruppierungen
  const albums = () => {
    const m = new Map();
    for (const t of tracks) {
      const k = albumKey(t);
      if (!m.has(k)) m.set(k, { key: k, name: t.album || NO_ALBUM, artist: t.albumArtist || t.artist, year: 0, tracks: [] });
      const a = m.get(k);
      a.tracks.push(t);
      if (t.year && (!a.year || t.year < a.year)) a.year = t.year;
    }
    for (const a of m.values()) a.tracks.sort(byTrackNo);
    return [...m.values()].sort((a, b) => a.artist.localeCompare(b.artist, 'de') || a.name.localeCompare(b.name, 'de'));
  };
  const artists = () => {
    const m = new Map();
    for (const t of tracks) {
      const n = t.artist || 'Unbekannter Interpret';
      if (!m.has(n)) m.set(n, { name: n, tracks: [] });
      m.get(n).tracks.push(t);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  };
  const byTrackNo = (a, b) => (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0) || a.title.localeCompare(b.title, 'de');
  const SORTS = {
    artist: (a, b) => a.artist.localeCompare(b.artist, 'de') || (a.album || '').localeCompare(b.album || '', 'de') || byTrackNo(a, b),
    title: (a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }),
    album: (a, b) => (a.album || '~').localeCompare(b.album || '~', 'de') || byTrackNo(a, b),
    added: (a, b) => b.added - a.added,
    plays: (a, b) => (b.plays || 0) - (a.plays || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0),
    lastPlayed: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0),
    duration: (a, b) => (b.duration || 0) - (a.duration || 0),
    bpm: (a, b) => (a.bpm || 999) - (b.bpm || 999) || a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'),
  };
  // ---------------------------------------------------------------- BPM-Auswahl
  const BPM_RANGES = [[0, 109, 'bis 109'], [110, 119, '110–119'], [120, 124, '120–124'], [125, 129, '125–129'], [130, 134, '130–134'], [135, 139, '135–139'], [140, 149, '140–149'], [150, 999, 'ab 150']];
  const bpmOf = (t) => Math.round(t.bpm || 0);
  const matchesBpm = (t) => {
    if (bpmF === 'all') return true;
    const b = bpmOf(t);
    if (bpmF === 'none') return !b;
    if (bpmF.startsWith('e:')) return b === +bpmF.slice(2);
    const [, lo, hi] = bpmF.split(':');
    return b > 0 && b >= +lo && b <= +hi;
  };
  const bpmOptions = () => {
    const cnt = new Map(); let none = 0;
    for (const t of tracks) { const b = bpmOf(t); if (b) cnt.set(b, (cnt.get(b) || 0) + 1); else none++; }
    const opts = [['all', `Alle BPM (${tracks.length})`]];
    for (const [lo, hi, n] of BPM_RANGES) { let c = 0; for (const [b, k] of cnt) if (b >= lo && b <= hi) c += k; if (c) opts.push([`r:${lo}:${hi}`, `Bereich ${n} BPM (${c})`]); }
    for (const b of [...cnt.keys()].sort((x, y) => x - y)) opts.push([`e:${b}`, `Genau ${b} BPM (${cnt.get(b)})`]);
    if (none) opts.push(['none', `Ohne BPM-Angabe (${none})`]);
    if (!opts.some(([k]) => k === bpmF)) bpmF = 'all';
    return opts.map(([k, n]) => `<option value="${k}" ${k === bpmF ? 'selected' : ''}>${n}</option>`).join('');
  };
  const selection = () => tracks.filter(matches).filter(matchesBpm);
  const matches = (t) => {
    if (!query) return true;
    const q = query.toLowerCase();
    return [t.title, t.artist, t.album, t.genre, t.file].some((v) => (v || '').toLowerCase().includes(q));
  };

  // ---------------------------------------------------------------- Bausteine
  function trackRows(list, { numbers = 'index', playlist = null } = {}) {
    shown = list;
    const cur = currentTrack();
    return `<div class="tracklist">${list.map((t, i) => `
      <div class="track-row ${cur && cur.id === t.id ? 'playing' : ''}" data-i="${i}" ${playlist ? 'draggable="true"' : ''} tabindex="0">
        <span class="tr-num"><span class="n">${numbers === 'track' && t.track ? t.track : i + 1}</span><span class="tr-play">${icon('play', 'icon-sm')}</span><span class="tr-bars"><i></i><i></i><i></i></span></span>
        ${coverHtml(t, 'sm')}
        <span class="tr-main"><span class="tr-title">${esc(t.title)}</span><span class="tr-artist">${esc(t.artist)}${t.bpm ? ` · <span class="tr-bpm">${Math.round(t.bpm)} BPM</span>` : ''}</span></span>
        <span class="tr-album">${esc(t.album || '')}</span>
        <span class="tr-plays" title="Wie oft gespielt">${t.plays ? `${t.plays}×` : ''}</span>
        <button class="icon-btn tr-fav ${t.favorite ? 'on' : ''}" data-fav title="${t.favorite ? 'Aus Lieblingstiteln entfernen' : 'Zu Lieblingstiteln'}">${icon(t.favorite ? 'heart-fill' : 'heart', 'icon-sm')}</button>
        <span class="tr-dur">${fmtTime(t.duration)}</span>
        <button class="icon-btn tr-more" data-more title="Mehr">${icon('more', 'icon-sm')}</button>
      </div>`).join('')}</div>`;
  }

  // Titel als Kacheln (Cover, Titel, Interpret) – gleiche Klicks wie in der Liste
  function trackTiles(list) {
    shown = list;
    const cur = currentTrack();
    return `<div class="album-grid stagger">${list.map((t, i) => `
      <div class="card album-card track-tile ${cur && cur.id === t.id ? 'playing' : ''}" data-i="${i}" style="--i:${Math.min(i, 30)}" tabindex="0">
        <div class="ac-art">${coverHtml(t, 'fill')}<span class="play-btn ac-play" title="Abspielen">${icon('play')}</span></div>
        <div class="ac-body"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.bpm ? ` · ${Math.round(t.bpm)} BPM` : ''}</span></div>
        <button class="icon-btn tt-fav ${t.favorite ? 'on' : ''}" data-fav title="${t.favorite ? 'Aus Lieblingstiteln entfernen' : 'Zu Lieblingstiteln'}">${icon(t.favorite ? 'heart-fill' : 'heart', 'icon-sm')}</button>
        <button class="icon-btn tt-more" data-more title="Mehr">${icon('more', 'icon-sm')}</button>
      </div>`).join('')}</div>`;
  }

  // Einheitliche Ansichts-Steuerung je Reiter (Kacheln/Liste + Kachelgröße)
  const vcs = {};
  const vcFor = (k) => vcs[k] || (vcs[k] = viewControl('music.' + k, { size: 190, min: 130, max: 320, view: k === 'tracks' || k === 'favs' ? 'list' : 'grid', onView: () => renderBody() }));
  const syncVc = () => {
    for (const [k, v] of Object.entries(vcs)) if (detail || k !== tab) v.attach(null);
    if (!detail) vcFor(tab).attach(body);
  };

  function emptyLibrary() {
    return `<div class="empty-state"><div class="ei">${icon('music')}</div><h3>Noch keine Musik</h3>
      <p>Lege in den Einstellungen fest, wo deine Musik liegt – oder ziehe Musikdateien einfach hier hinein.</p>
      <div style="display:flex;gap:10px;justify-content:center"><a class="btn primary" href="#/settings">${icon('folder')} Ordner wählen</a><button class="btn" data-act="upload">${icon('upload')} Dateien importieren</button></div></div>`;
  }

  function setSub() {
    const sec = tracks.reduce((s, t) => s + (t.duration || 0), 0);
    view.querySelector('[data-sub]').textContent = tracks.length
      ? `${tracks.length} Titel · ${albums().length} Alben · ${artists().length} Interpreten · ${fmtLen(sec)}`
      : 'Deine Musiksammlung';
  }

  // ---------------------------------------------------------------- Visualisierung im Kopfbereich
  let heroVizStyle = local('music.viz', 'neon');
  const heroViz = new Visualizer();
  let hFreq = null, hWave = null, heroRaf = 0;
  const heroLoop = (now) => {
    heroRaf = requestAnimationFrame(heroLoop);
    const canvas = top.querySelector('.music-hero .hero-viz');
    if (!canvas || document.hidden) return;
    const g = canvas.getContext('2d');
    if (!currentTrack()) { if (canvas.width) g.clearRect(0, 0, canvas.width, canvas.height); return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(canvas.clientWidth * dpr), chh = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== cw || canvas.height !== chh) { canvas.width = cw; canvas.height = chh; }
    const an = getMusicAnalyser();
    let data = null;
    if (an && isMusicPlaying()) {
      if (!hFreq || hFreq.length !== an.analyser.frequencyBinCount) { hFreq = new Uint8Array(an.analyser.frequencyBinCount); hWave = new Uint8Array(an.analyser.fftSize); }
      an.analyser.getByteFrequencyData(hFreq);
      an.analyser.getByteTimeDomainData(hWave);
      data = { freq: hFreq, wave: hWave };
    }
    const cs = getComputedStyle(document.documentElement);
    const colors = [cs.getPropertyValue('--music-1').trim() || '#6366f1', cs.getPropertyValue('--music-2').trim() || '#ec4899'];
    const art = top.querySelector('.mh-art');
    let opts = {};
    if (art) {
      const hr = canvas.getBoundingClientRect(), ar = art.getBoundingClientRect();
      opts = { cx: (ar.left - hr.left + ar.width / 2) * dpr, cy: (ar.top - hr.top + ar.height / 2) * dpr, r: (ar.width / 2 + 4) * dpr };
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    heroViz.draw(heroVizStyle, g, canvas.width, canvas.height, data, colors, now / 1000, opts);
  };
  heroRaf = requestAnimationFrame(heroLoop);

  // ---------------------------------------------------------------- Übersicht mit Reitern
  function renderTop() {
    if (detail) { top.innerHTML = ''; return; }
    const cur = currentTrack();
    top.innerHTML = `
      <section class="music-hero ${cur ? 'has-track' : ''}">
        <canvas class="hero-viz" aria-hidden="true"></canvas>
        ${cur ? `<div class="mh-viz-pick"><select data-mviz data-tip="Art der Klang-Visualisierung">${VIZ_STYLES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>` : ''}
        <div class="mh-art">${cur ? coverHtml(cur, 'xl') : `<span class="cover-art xl" style="--fa:var(--music-1);--fb:var(--music-2)"><span class="ca-fb">${icon('music')}</span></span>`}
          <div class="mh-eq ${isMusicPlaying() ? 'on' : ''}">${Array.from({ length: 5 }, (_, i) => `<span style="--i:${i}"></span>`).join('')}</div></div>
        <div class="mh-text">
          <div class="mh-kicker">${cur ? (isMusicPlaying() ? 'Jetzt läuft' : 'Pausiert') : 'Deine Sammlung'}</div>
          <h2>${cur ? esc(cur.title) : 'Was möchtest du hören?'}</h2>
          <p>${cur ? esc([cur.artist, cur.album].filter(Boolean).join(' · ')) : 'Spiele alles ab, mische zufällig oder stöbere in Alben und Interpreten.'}</p>
          <div class="mh-actions">
            <button class="btn primary" data-act="play-all" ${tracks.length ? '' : 'disabled'}>${icon('play')} ${bpmF === 'all' ? 'Alles abspielen' : `Auswahl abspielen (${selection().length})`}</button>
            <button class="btn" data-act="shuffle-all" ${tracks.length ? '' : 'disabled'}>${icon('shuffle')} ${bpmF === 'all' ? 'Zufallsmix' : 'Auswahl mischen'}</button>
          </div>
        </div>
      </section>
      <div class="toolbar">
        <div class="tabs" data-tabs>
          <button data-tab="tracks">${icon('music', 'icon-sm')} Titel</button>
          <button data-tab="albums">${icon('disc', 'icon-sm')} Alben</button>
          <button data-tab="artists">${icon('user', 'icon-sm')} Interpreten</button>
          <button data-tab="playlists">${icon('list', 'icon-sm')} Playlists</button>
          <button data-tab="favs">${icon('heart', 'icon-sm')} Lieblingstitel</button>
        </div>
        <span class="spacer"></span>
        <select data-bpm data-tip="Nur Titel mit bestimmter BPM-Zahl zeigen und abspielen" ${tab === 'tracks' || tab === 'favs' ? '' : 'hidden'}>${bpmOptions()}</select>
        <select data-sort ${tab === 'tracks' || tab === 'favs' ? '' : 'hidden'}>
          <option value="artist">Nach Interpret</option><option value="title">Nach Titel</option><option value="album">Nach Album</option>
          <option value="added">Zuletzt hinzugefügt</option><option value="plays">Meistgespielt</option><option value="lastPlayed">Zuletzt gehört</option><option value="duration">Längste zuerst</option><option value="bpm">Nach BPM</option>
        </select>
      </div>`;
    top.querySelector('.toolbar').append(vcFor(tab).node);
    top.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const mv = top.querySelector('[data-mviz]');
    if (mv) { mv.value = heroVizStyle; mv.addEventListener('change', () => { heroVizStyle = mv.value; setLocal('music.viz', heroVizStyle); }); }
    const sel = top.querySelector('[data-sort]');
    sel.value = sort;
    sel.addEventListener('change', () => { sort = sel.value; setLocal('music.sort', sort); renderBody(); });
    const bs = top.querySelector('[data-bpm]');
    bs.addEventListener('change', () => { bpmF = bs.value; setLocal('music.bpm', bpmF); renderTop(); renderBody(); });
    hydrateIcons(top);
  }

  function renderBody() {
    syncVc();
    if (!tracks.length && !detail) { body.innerHTML = emptyLibrary(); hydrateIcons(body); return; }
    if (detail) return renderDetail();
    if (tab === 'tracks' || tab === 'favs') {
      let list = tracks.filter(matches).filter(matchesBpm);
      if (tab === 'favs') list = list.filter((t) => t.favorite);
      list.sort(SORTS[sort] || SORTS.artist);
      body.innerHTML = list.length ? (vcFor(tab).state.view === 'grid' ? trackTiles(list) : trackRows(list))
        : `<div class="empty-state"><div class="ei">${icon(tab === 'favs' ? 'heart' : 'search')}</div><h3>${tab === 'favs' ? 'Noch keine Lieblingstitel' : 'Nichts gefunden'}</h3>
          <p>${tab === 'favs' ? 'Tippe bei einem Titel auf das Herz, dann landet er hier.' : 'Versuche einen anderen Suchbegriff.'}</p></div>`;
    } else if (tab === 'albums') {
      const list = albums().filter((a) => !query || a.name.toLowerCase().includes(query.toLowerCase()) || a.artist.toLowerCase().includes(query.toLowerCase()));
      body.innerHTML = `<div class="album-grid stagger">${list.map((a, i) => `
        <div class="card album-card" data-album="${esc(a.key)}" style="--i:${i}">
          <div class="ac-art">${coverHtml(a.tracks[0], 'fill')}<button class="play-btn ac-play" data-play-album="${esc(a.key)}" title="Album abspielen">${icon('play')}</button></div>
          <div class="ac-body"><b>${esc(a.name)}</b><span>${esc(a.artist)}${a.year ? ` · ${a.year}` : ''} · ${a.tracks.length} ${a.tracks.length === 1 ? 'Titel' : 'Titel'}</span></div>
        </div>`).join('')}</div>`;
    } else if (tab === 'artists') {
      const list = artists().filter((a) => !query || a.name.toLowerCase().includes(query.toLowerCase()));
      body.innerHTML = `<div class="artist-grid stagger">${list.map((a, i) => {
        const [fa, fb] = colorsFor(a.name);
        const al = new Set(a.tracks.map(albumKey)).size;
        return `<div class="artist-card" data-artist="${esc(a.name)}" style="--i:${i}">
          <div class="art-circle" style="--fa:${fa};--fb:${fb}"><span class="art-ini">${esc(initials(a.name))}</span><img src="/api/music/${a.tracks[0].id}/cover" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()"></div>
          <b>${esc(a.name)}</b><span>${a.tracks.length} Titel · ${al} ${al === 1 ? 'Album' : 'Alben'}</span></div>`;
      }).join('')}</div>`;
    } else if (tab === 'playlists') {
      body.innerHTML = `<div class="album-grid stagger">
        <div class="card album-card new-pl" data-new-pl style="--i:0"><div class="ac-art"><span class="cover-art fill" style="--fa:#2a2550;--fb:#1b1838"><span class="ca-fb">${icon('plus')}</span></span></div>
          <div class="ac-body"><b>Neue Playlist</b><span>Eigene Zusammenstellung</span></div></div>
        ${playlists.map((pl, i) => {
          const ts = pl.tracks.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
          const sec = ts.reduce((s, t) => s + (t.duration || 0), 0);
          const mosaic = ts.slice(0, 4);
          return `<div class="card album-card" data-pl="${pl.id}" style="--i:${i + 1}">
            <div class="ac-art">${mosaic.length >= 4 ? `<div class="pl-mosaic">${mosaic.map((t) => coverHtml(t, 'fill')).join('')}</div>` : mosaic.length ? coverHtml(mosaic[0], 'fill') : `<span class="cover-art fill" style="--fa:var(--music-1);--fb:var(--music-2)"><span class="ca-fb">${icon('list')}</span></span>`}
              ${ts.length ? `<button class="play-btn ac-play" data-play-pl="${pl.id}" title="Playlist abspielen">${icon('play')}</button>` : ''}</div>
            <div class="ac-body"><b>${esc(pl.name)}</b><span>${ts.length} Titel${sec ? ` · ${fmtLen(sec)}` : ''}</span></div></div>`;
        }).join('')}</div>`;
    }
    hydrateIcons(body);
  }

  // ---------------------------------------------------------------- Detailseiten
  function detailHead({ art, kicker, title, sub, list, extra = '' }) {
    return `<a class="link back-link" href="#/music">${icon('arrow-left', 'icon-sm')} Zurück zur Musik</a>
      <section class="music-detail">
        <div class="md-art">${art}</div>
        <div class="md-text"><div class="mh-kicker">${esc(kicker)}</div><h2>${esc(title)}</h2><p>${sub}</p>
          <div class="mh-actions">
            <button class="btn primary" data-act="d-play" ${list.length ? '' : 'disabled'}>${icon('play')} Abspielen</button>
            <button class="btn" data-act="d-shuffle" ${list.length ? '' : 'disabled'}>${icon('shuffle')} Zufällig</button>
            <button class="btn" data-act="d-queue" ${list.length ? '' : 'disabled'}>${icon('list-plus')} Zur Warteschlange</button>
            ${extra}
          </div></div>
      </section>`;
  }
  let detailList = [];
  function renderDetail() {
    if (detail.kind === 'album') {
      const a = albums().find((x) => x.key === detail.id);
      if (!a) { body.innerHTML = `<div class="empty-state"><h3>Album nicht gefunden</h3></div>`; return; }
      detailList = a.tracks;
      const sec = a.tracks.reduce((s, t) => s + (t.duration || 0), 0);
      body.innerHTML = detailHead({ art: coverHtml(a.tracks[0], 'xl'), kicker: 'Album', title: a.name, list: a.tracks,
        sub: `<a class="link" href="#/music/artist/${encodeURIComponent(a.artist)}">${esc(a.artist)}</a>${a.year ? ` · ${a.year}` : ''} · ${a.tracks.length} Titel · ${fmtLen(sec)}` })
        + trackRows(a.tracks, { numbers: 'track' });
    } else if (detail.kind === 'artist') {
      const ar = artists().find((x) => x.name === detail.id);
      if (!ar) { body.innerHTML = `<div class="empty-state"><h3>Interpret nicht gefunden</h3></div>`; return; }
      const list = ar.tracks.slice().sort(SORTS.album);
      detailList = list;
      const als = albums().filter((a) => a.tracks.some((t) => t.artist === ar.name));
      const [fa, fb] = colorsFor(ar.name);
      body.innerHTML = detailHead({
        art: `<div class="art-circle xl" style="--fa:${fa};--fb:${fb}"><span class="art-ini">${esc(initials(ar.name))}</span><img src="/api/music/${ar.tracks[0].id}/cover" alt="" onload="this.classList.add('ok')" onerror="this.remove()"></div>`,
        kicker: 'Interpret', title: ar.name, list, sub: `${list.length} Titel · ${als.length} ${als.length === 1 ? 'Album' : 'Alben'}` })
        + (als.length ? `<div class="section-head" style="margin-top:8px"><h2><span class="bar"></span>Alben</h2></div>
          <div class="album-grid" style="margin-bottom:26px">${als.map((a) => `<div class="card album-card" data-album="${esc(a.key)}">
            <div class="ac-art">${coverHtml(a.tracks[0], 'fill')}<button class="play-btn ac-play" data-play-album="${esc(a.key)}" title="Album abspielen">${icon('play')}</button></div>
            <div class="ac-body"><b>${esc(a.name)}</b><span>${a.year ? a.year + ' · ' : ''}${a.tracks.length} Titel</span></div></div>`).join('')}</div>` : '')
        + `<div class="section-head"><h2><span class="bar"></span>Alle Titel</h2></div>` + trackRows(list);
    } else if (detail.kind === 'playlist') {
      const pl = playlists.find((x) => x.id === detail.id);
      if (!pl) { body.innerHTML = `<div class="empty-state"><h3>Playlist nicht gefunden</h3></div>`; return; }
      const list = pl.tracks.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
      detailList = list;
      const sec = list.reduce((s, t) => s + (t.duration || 0), 0);
      const art = list.length >= 4 ? `<div class="pl-mosaic xl">${list.slice(0, 4).map((t) => coverHtml(t, 'fill')).join('')}</div>`
        : list.length ? coverHtml(list[0], 'xl') : `<span class="cover-art xl" style="--fa:var(--music-1);--fb:var(--music-2)"><span class="ca-fb">${icon('list')}</span></span>`;
      body.innerHTML = detailHead({ art, kicker: 'Playlist', title: pl.name, list, sub: `${list.length} Titel${sec ? ` · ${fmtLen(sec)}` : ''}`,
        extra: `<button class="btn" data-act="pl-rename">${icon('edit')} Umbenennen</button><button class="btn danger" data-act="pl-delete">${icon('trash')} Löschen</button>` })
        + (list.length ? trackRows(list, { playlist: pl }) + '<p class="muted" style="margin-top:14px">Tipp: Titel per Ziehen umsortieren.</p>'
          : `<div class="empty-state"><div class="ei">${icon('list')}</div><h3>Noch leer</h3><p>Füge Titel über das Menü „⋮“ → „Zu Playlist …“ hinzu.</p></div>`);
    }
    hydrateIcons(body);
  }

  function renderAll() { setSub(); renderTop(); renderBody(); }
  renderAll();

  async function reload() {
    [tracks, playlists] = await Promise.all([api('/api/music'), api('/api/playlists')]);
    renderAll();
  }

  // ---------------------------------------------------------------- Menüs und Dialoge
  async function addToPlaylist(list, anchorEl, x, y) {
    const items = playlists.map((pl) => ({ label: pl.name, icon: 'list', action: async () => {
      Object.assign(pl, await api('/api/playlists/' + pl.id, { method: 'PUT', body: { add: list.map((t) => t.id) } }));
      toast(list.length === 1 ? `„${list[0].title}“ zu „${pl.name}“ hinzugefügt` : `${list.length} Titel zu „${pl.name}“ hinzugefügt`);
    } }));
    items.push('-', { label: 'Neue Playlist …', icon: 'plus', action: async () => {
      const name = await promptDialog('Neue Playlist', { label: 'Name der Playlist', placeholder: 'z. B. Lieblingssongs', ok: 'Anlegen' });
      if (!name) return;
      playlists.push(await api('/api/playlists', { method: 'POST', body: { name, tracks: list.map((t) => t.id) } }));
      toast(`Playlist „${name}“ angelegt`);
      if (tab === 'playlists') renderBody();
    } });
    if (anchorEl) menuAt(anchorEl, items); else menu(x, y, items);
  }

  function trackMenu(t, list, i) {
    const inPlaylist = detail?.kind === 'playlist' ? playlists.find((x) => x.id === detail.id) : null;
    return [
      { label: 'Abspielen', icon: 'play', action: () => playTracks(list, i) },
      { label: 'Als Nächstes spielen', icon: 'skip-forward', action: () => playNext(t) },
      { label: 'Zur Warteschlange', icon: 'list-plus', action: () => addToQueue([t]) },
      { label: 'Zu Playlist …', icon: 'list', action: () => setTimeout(() => addToPlaylist([t], null, lastMenuPos.x, lastMenuPos.y)) },
      { label: t.favorite ? 'Aus Lieblingstiteln entfernen' : 'Zu Lieblingstiteln', icon: 'heart', action: () => toggleFav(t) },
      '-',
      ...(t.album ? [{ label: 'Zum Album', icon: 'disc', action: () => { location.hash = '#/music/album/' + encodeURIComponent(albumKey(t)); } }] : []),
      { label: 'Zum Interpreten', icon: 'user', action: () => { location.hash = '#/music/artist/' + encodeURIComponent(t.artist); } },
      { label: 'Angaben bearbeiten', icon: 'edit', action: () => editTrack(t) },
      { label: 'Infos', icon: 'info', action: () => infoTrack(t) },
      { label: 'Im Ordner zeigen', icon: 'folder-open', action: () => api(`/api/videos/${t.id}/reveal`, { method: 'POST' }).catch((e) => toast(e.message, 'error')) },
      '-',
      ...(inPlaylist ? [{ label: 'Aus dieser Playlist entfernen', icon: 'x', action: async () => {
        Object.assign(inPlaylist, await api('/api/playlists/' + inPlaylist.id, { method: 'PUT', body: { remove: [t.id] } }));
        renderBody(); toast('Aus der Playlist entfernt');
      } }] : []),
      { label: 'In den Papierkorb', icon: 'trash', danger: true, action: async () => {
        if (!(await confirmDialog('In den Papierkorb verschieben?', `„${t.title}“ wird in den Papierkorb deines Systems verschoben. Von dort kannst du die Datei wiederherstellen.`, { ok: 'In den Papierkorb', danger: true }))) return;
        try { await api('/api/music/' + t.id, { method: 'DELETE' }); toast('In den Papierkorb verschoben'); await reload(); } catch (e) { toast(e.message, 'error'); }
      } },
    ];
  }
  let lastMenuPos = { x: innerWidth / 2, y: innerHeight / 2 };

  async function toggleFav(t) {
    try {
      Object.assign(t, await api('/api/music/' + t.id, { method: 'PUT', body: { favorite: !t.favorite } }));
      const cur = currentTrack();
      if (cur && cur.id === t.id) cur.favorite = t.favorite;
      toast(t.favorite ? `„${t.title}“ ist jetzt ein Lieblingstitel` : `„${t.title}“ aus Lieblingstiteln entfernt`);
      renderBody();
      window.dispatchEvent(new CustomEvent('music:change', { detail: { track: currentTrack() } }));
    } catch (e) { toast(e.message, 'error'); }
  }

  function editTrack(t) {
    const m = modal(`<h2>Angaben bearbeiten</h2><p class="sub">${esc(t.file)} – Die Änderungen speichert Medina in seiner Bibliothek; die Datei selbst bleibt unverändert.</p>
      <form class="form">
        <label class="field">Titel<input class="input" name="title" value="${esc(t.title)}" required></label>
        <div class="two">
          <label class="field">Interpret<input class="input" name="artist" value="${esc(t.artist)}" list="mu-artists"></label>
          <label class="field">Album<input class="input" name="album" value="${esc(t.album || '')}" list="mu-albums"></label>
        </div>
        <div class="two">
          <label class="field">Album-Interpret<input class="input" name="albumArtist" value="${esc(t.albumArtist || '')}" list="mu-artists"></label>
          <label class="field">Genre<input class="input" name="genre" value="${esc(t.genre || '')}" list="mu-genres"></label>
        </div>
        <div class="two">
          <label class="field">Jahr<input class="input" name="year" value="${t.year || ''}" inputmode="numeric"></label>
          <label class="field">Titelnummer<input class="input" name="track" value="${t.track || ''}" inputmode="numeric"></label>
        </div>
        <datalist id="mu-artists">${[...new Set(tracks.map((x) => x.artist))].map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
        <datalist id="mu-albums">${[...new Set(tracks.map((x) => x.album).filter(Boolean))].map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
        <datalist id="mu-genres">${[...new Set(tracks.map((x) => x.genre).filter(Boolean))].map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
        <div class="actions"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${icon('check')} Speichern</button></div>
      </form>`, { wide: true });
    m.root.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.year = parseInt(f.year, 10) || 0;
      f.track = parseInt(f.track, 10) || 0;
      try { Object.assign(t, await api('/api/music/' + t.id, { method: 'PUT', body: f })); m.close(); toast('Gespeichert'); renderAll(); } catch (err) { toast(err.message, 'error'); }
    });
  }

  function infoTrack(t) {
    modal(`<h2>${esc(t.title)}</h2><p class="sub">${esc(t.artist)}${t.album ? ' · ' + esc(t.album) : ''}</p>
      <div class="lb-info" style="width:auto;background:none;border:0;padding:0"><dl>
        <dt>Datei</dt><dd>${esc(t.file)}</dd>
        <dt>Ordner</dt><dd>${esc(t.folder)}</dd>
        <dt>Länge</dt><dd>${fmtTime(t.duration)}</dd>
        <dt>Format</dt><dd>${esc(t.codec || '–')}${t.bitrate ? ` · ${t.bitrate} kbit/s` : ''}${t.sampleRate ? ` · ${(t.sampleRate / 1000).toLocaleString('de-DE')} kHz` : ''}</dd>
        <dt>Wiedergabe</dt><dd>${t.direct ? 'direkt' : 'wird beim Abspielen umgewandelt'}</dd>
        ${t.genre ? `<dt>Genre</dt><dd>${esc(t.genre)}</dd>` : ''}
        ${t.year ? `<dt>Jahr</dt><dd>${t.year}</dd>` : ''}
        <dt>Gespielt</dt><dd>${t.plays || 0}×${t.lastPlayed ? `, zuletzt ${fmtDate(t.lastPlayed)}` : ''}</dd>
        <dt>Größe</dt><dd>${fmtSize(t.size)}</dd>
        <dt>Hinzugefügt</dt><dd>${fmtDate(t.added)}</dd>
      </dl></div>
      <div class="actions"><button class="btn primary" data-close>Schließen</button></div>`);
  }

  // ---------------------------------------------------------------- Ereignisse
  view.querySelector('[data-q]').addEventListener('input', debounce((e) => {
    query = e.target.value.trim();
    if (detail && query) { location.hash = '#/music'; return; }
    renderBody();
  }, 150));
  const fileInput = view.querySelector('[data-file]');
  fileInput.addEventListener('change', async () => {
    if (!fileInput.files.length) return;
    await uploadFiles([...fileInput.files], 'music');
    fileInput.value = '';
    await api('/api/music/scan', { method: 'POST' });
    pollScan(true);
  });

  view.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { tab = tb.dataset.tab; setLocal('music.tab', tab); renderTop(); renderBody(); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'upload') return fileInput.click();
      if (a === 'scan') { await api('/api/music/scan', { method: 'POST' }); toast('Musik wird neu eingelesen'); setTimeout(() => pollScan(true), 300); return; }
      if (a === 'play-all' || a === 'shuffle-all') {
        const list = bpmF === 'all' ? tracks.slice() : selection();
        if (!list.length) return toast('Keine Titel in dieser Auswahl');
        if (a === 'play-all') return playTracks(list.sort(bpmF === 'all' ? SORTS.artist : (SORTS[sort] || SORTS.artist)), 0, { shuffle: false });
        return playTracks(list, Math.floor(Math.random() * list.length), { shuffle: true });
      }
      if (a === 'd-play') return playTracks(detailList, 0, { shuffle: false });
      if (a === 'd-shuffle') return playTracks(detailList, Math.floor(Math.random() * detailList.length), { shuffle: true });
      if (a === 'd-queue') return addToQueue(detailList);
      if (a === 'pl-rename' || a === 'pl-delete') {
        const pl = playlists.find((x) => x.id === detail.id);
        if (a === 'pl-rename') {
          const n = await promptDialog('Playlist umbenennen', { label: 'Name', value: pl.name });
          if (n) { Object.assign(pl, await api('/api/playlists/' + pl.id, { method: 'PUT', body: { name: n } })); renderBody(); }
        } else if (await confirmDialog('Playlist löschen?', `„${pl.name}“ wird gelöscht. Die Musikdateien bleiben erhalten.`, { ok: 'Löschen', danger: true })) {
          await api('/api/playlists/' + pl.id, { method: 'DELETE' }); toast('Playlist gelöscht'); location.hash = '#/music';
        }
        return;
      }
    }
    if (e.target.closest('[data-new-pl]')) {
      const name = await promptDialog('Neue Playlist', { label: 'Name der Playlist', placeholder: 'z. B. Lieblingssongs', ok: 'Anlegen' });
      if (name) { playlists.push(await api('/api/playlists', { method: 'POST', body: { name } })); renderBody(); toast(`Playlist „${name}“ angelegt`); }
      return;
    }
    const pa = e.target.closest('[data-play-album]');
    if (pa) { e.stopPropagation(); const al = albums().find((x) => x.key === pa.dataset.playAlbum); if (al) playTracks(al.tracks, 0, { shuffle: false }); return; }
    const pp = e.target.closest('[data-play-pl]');
    if (pp) { const pl = playlists.find((x) => x.id === pp.dataset.playPl); const ts = pl.tracks.map((id) => tracks.find((t) => t.id === id)).filter(Boolean); playTracks(ts, 0, { shuffle: false }); return; }
    const al = e.target.closest('[data-album]');
    if (al) { location.hash = '#/music/album/' + encodeURIComponent(al.dataset.album); return; }
    const ar = e.target.closest('[data-artist]');
    if (ar) { location.hash = '#/music/artist/' + encodeURIComponent(ar.dataset.artist); return; }
    const pl = e.target.closest('[data-pl]');
    if (pl) { location.hash = '#/music/playlist/' + pl.dataset.pl; return; }

    const row = e.target.closest('.track-row, .track-tile');
    if (!row) return;
    const i = +row.dataset.i;
    const t = shown[i];
    if (e.target.closest('[data-fav]')) return toggleFav(t);
    const mb = e.target.closest('[data-more]');
    if (mb) { const r = mb.getBoundingClientRect(); lastMenuPos = { x: r.left, y: r.bottom + 6 }; return menuAt(mb, trackMenu(t, shown, i)); }
    const cur = currentTrack();
    if (cur && cur.id === t.id) { document.getElementById('mb-play').click(); return; }
    playTracks(shown, i, { shuffle: false });
  });
  view.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.track-row, .track-tile')) e.target.click(); });
  view.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.track-row, .track-tile');
    if (row) {
      e.preventDefault();
      lastMenuPos = { x: e.clientX, y: e.clientY };
      const i = +row.dataset.i;
      menu(e.clientX, e.clientY, trackMenu(shown[i], shown, i));
      return;
    }
    const al = e.target.closest('[data-album]');
    if (al) {
      e.preventDefault();
      const a = albums().find((x) => x.key === al.dataset.album);
      menu(e.clientX, e.clientY, [
        { label: 'Album abspielen', icon: 'play', action: () => playTracks(a.tracks, 0, { shuffle: false }) },
        { label: 'Zufällig abspielen', icon: 'shuffle', action: () => playTracks(a.tracks, 0, { shuffle: true }) },
        { label: 'Zur Warteschlange', icon: 'list-plus', action: () => addToQueue(a.tracks) },
        { label: 'Zu Playlist …', icon: 'list', action: () => setTimeout(() => addToPlaylist(a.tracks, null, e.clientX, e.clientY)) },
        { label: 'Album öffnen', icon: 'disc', action: () => al.click() },
      ]);
    }
  });

  // Reihenfolge in Playlists per Ziehen
  let dragI = null;
  body.addEventListener('dragstart', (e) => { const r = e.target.closest('.track-row[draggable]'); if (r) { dragI = +r.dataset.i; r.classList.add('dragging'); } });
  body.addEventListener('dragend', (e) => { e.target.closest?.('.track-row')?.classList.remove('dragging'); });
  body.addEventListener('dragover', (e) => {
    if (dragI === null) return;
    e.preventDefault();
    const over = e.target.closest('.track-row');
    const drag = body.querySelector('.track-row.dragging');
    if (!over || !drag || over === drag) return;
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(drag, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
  });
  body.addEventListener('drop', async (e) => {
    if (dragI === null || detail?.kind !== 'playlist') return;
    e.preventDefault();
    dragI = null;
    const ids = [...body.querySelectorAll('.track-row')].map((r) => shown[+r.dataset.i].id);
    const pl = playlists.find((x) => x.id === detail.id);
    Object.assign(pl, await api('/api/playlists/' + pl.id, { method: 'PUT', body: { tracks: ids } }));
    renderBody();
    toast('Reihenfolge gespeichert');
  });

  // Einlesen beobachten
  let pollTimer = 0;
  async function pollScan(force = false) {
    const st = await api('/api/state');
    const s = st.scan.music;
    const box = view.querySelector('[data-scan]');
    if (!box) return;
    if (s && s.running) {
      box.innerHTML = `<div class="panel" style="margin-bottom:20px;padding:14px 18px">Lese Musik ein … ${s.done} von ${s.found}<div class="progress-line"><div style="width:${s.found ? (s.done / s.found) * 100 : 5}%"></div></div></div>`;
      pollTimer = setTimeout(() => pollScan(true), 1000);
    } else {
      box.innerHTML = '';
      if (force) await reload();
    }
  }
  pollScan();

  const onMusic = () => {
    const cur = currentTrack();
    view.querySelectorAll('.track-row, .track-tile').forEach((r) => r.classList.toggle('playing', !!(cur && shown[+r.dataset.i]?.id === cur.id)));
    if (!detail) {
      const hero = top.querySelector('.music-hero');
      if (hero) renderTop();
    }
  };
  window.addEventListener('music:change', onMusic);
  const stopDrop = enableDropUpload('music', 'Musik hier ablegen', async () => { await api('/api/music/scan', { method: 'POST' }); pollScan(true); });
  return () => { clearTimeout(pollTimer); stopDrop(); window.removeEventListener('music:change', onMusic); cancelAnimationFrame(heroRaf); };
}
