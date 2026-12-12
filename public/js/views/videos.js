// Filme & Videos: Bibliothek, Kategorien, Suche, Bearbeiten, Import
import { api, renderBatches, esc, icon, el, toast, modal, confirmDialog, menu, menuAt, debounce, hydrateIcons, fmtTime, fmtDuration, fmtSize, fmtDate } from '../ui.js';
import { openPlayer } from '../player.js';
import { local, setLocal } from '../store.js';
import { viewControl } from '../viewctl.js';
import { enableDropUpload, uploadFiles } from './upload.js';

const compareTitles = new Intl.Collator('de', { numeric: true }).compare;
const CATEGORIES = ['Film', 'Serie', 'Doku', 'Clip', 'Sonstiges'];

// Plex-Infos (sofern mit Plex verbunden und der Film dort gefunden wurde)
const thumbUrl = (v) => `/api/videos/${v.id}/thumb${v.plex ? '?p=' + v.plex.key : ''}`;
// Cover aus Plex (so wie in Plex eingestellt); die Zahl am Ende ändert sich, wenn das Cover in Plex gewechselt wird
const posterUrl = (v) => `/api/videos/${v.id}/poster?p=${encodeURIComponent(v.plex.key + '-' + (v.plex.thumb || '').split('/').pop())}`;
const addedTime = (v) => (v.plex?.addedAt ? v.plex.addedAt * 1000 : v.added);
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('de-DE');
function plexRating(p) {
  if (!p) return '';
  if (p.audienceRating) return p.audienceSource === 'Rotten Tomatoes' ? `${Math.round(p.audienceRating * 10)} % Publikum` : `★ ${num(p.audienceRating)}${p.audienceSource ? ' ' + p.audienceSource : ''}`;
  if (p.rating) return p.ratingSource === 'Rotten Tomatoes' ? `${Math.round(p.rating * 10)} % Kritiker` : `★ ${num(p.rating)}${p.ratingSource ? ' ' + p.ratingSource : ''}`;
  return '';
}
const fsk = (r) => (r ? (/^de\//i.test(r) ? 'FSK ' + r.replace(/^de\//i, '') : r) : '');

// Videokarte (auch auf der Startseite genutzt)
export function videoCard(v, i, list, onChange) {
  const pct = v.duration && v.position ? Math.min(100, (v.position / v.duration) * 100) : 0;
  const poster = !!v.plex?.thumb;
  const card = el(`<div class="card video-card ${poster ? 'poster-card' : ''}" tabindex="0">
    <div class="thumb">
      <img src="${poster ? posterUrl(v) : thumbUrl(v)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity=0">
      <span class="cat">${esc(v.category || 'Video')}</span>
      ${v.watched ? `<span class="seen">${icon('check')}</span>` : ''}
      ${v.duration ? `<span class="dur">${fmtTime(v.duration)}</span>` : ''}
      ${v.favorite ? `<span class="fav-mark">${icon('heart-fill', 'icon-sm')}</span>` : ''}
      ${pct > 1 && !v.watched ? `<div class="progress" style="width:${pct}%"></div>` : ''}
      <div class="hover-play"><span>${icon('play')}</span></div>
    </div>
    <div class="body">
      <div style="min-width:0"><div class="t">${esc(v.title)}</div>
        <div class="s">${pct > 1 && !v.watched ? `noch ${fmtDuration(v.duration - v.position)}` : (v.plex ? [v.plex.year || '', (v.plex.genres || [])[0] || '', fsk(v.plex.contentRating)] : [v.height ? v.height + 'p' : '', v.folderName]).filter(Boolean).map(esc).join(' · ')}</div></div>
      <span class="list-meta">${v.watched ? `<span class="lm-seen">${icon('check', 'icon-sm')} gesehen</span>` : ''}${v.duration ? `<span>${fmtTime(v.duration)}</span>` : ''}</span>
      <button class="icon-btn more" title="Mehr">${icon('more', 'icon-sm')}</button>
    </div></div>`);
  card.addEventListener('click', (e) => {
    if (e.target.closest('.more')) return menuAt(e.target.closest('.more'), videoMenu(v, list, onChange));
    openPlayer({ kind: 'video', videos: list, index: list.indexOf(v), onClose: onChange });
  });
  card.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(e.clientX, e.clientY, videoMenu(v, list, onChange)); });
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter') card.click(); });
  return card;
}

function videoMenu(v, list, onChange = () => location.reload()) {
  const upd = async (body, msg) => {
    try { Object.assign(v, await api('/api/videos/' + v.id, { method: 'PUT', body })); toast(msg); onChange(); } catch (e) { toast(e.message, 'error'); }
  };
  return [
    { label: v.position > 30 && !v.watched ? `Fortsetzen (${fmtTime(v.position)})` : 'Abspielen', icon: 'play', action: () => openPlayer({ kind: 'video', videos: list, index: list.indexOf(v), onClose: onChange }) },
    ...(v.position > 30 ? [{ label: 'Von Anfang an', icon: 'rewind', action: async () => { await upd({ position: 0 }, 'Zurückgesetzt'); openPlayer({ kind: 'video', videos: list, index: list.indexOf(v), onClose: onChange }); } }] : []),
    // wie Plex: weitere Fassungen desselben Films wählbar
    ...(v.versions?.length > 1 ? v.versions.map((f, i) => ({ label: `Fassung abspielen: ${f.label || f.file}${i === 0 ? ' (Standard)' : ''}`, icon: 'film',
      action: () => { const item = { ...v, id: f.id, parts: undefined, duration: f.duration, direct: f.direct, position: 0, watched: false }; openPlayer({ kind: 'video', videos: [item], index: 0, onClose: onChange }); } })) : []),
    { label: v.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'heart', action: () => upd({ favorite: !v.favorite }, v.favorite ? 'Aus Favoriten entfernt' : 'Zu Favoriten hinzugefügt') },
    { label: v.watched ? 'Als ungesehen markieren' : 'Als gesehen markieren', icon: 'check', action: () => upd({ watched: !v.watched, position: 0 }, 'Gespeichert') },
    { label: 'Bearbeiten', icon: 'edit', action: () => editVideo(v, onChange) },
    { label: 'Infos', icon: 'info', action: () => infoVideo(v) },
    '-',
    { label: 'Im externen Player öffnen', icon: 'external', action: () => api(`/api/videos/${v.id}/external`, { method: 'POST' }).then((r) => toast(`Geöffnet mit ${r.player}`)).catch((e) => toast(e.message, 'error')) },
    { label: 'Im Ordner zeigen', icon: 'folder-open', action: () => api(`/api/videos/${v.id}/reveal`, { method: 'POST' }).catch((e) => toast(e.message, 'error')) },
    '-',
    { label: 'In den Papierkorb', icon: 'trash', danger: true, action: async () => {
      if (!(await confirmDialog('In den Papierkorb verschieben?', `„${v.title}“ wird in den Papierkorb deines Systems verschoben. Von dort kannst du die Datei wiederherstellen.`, { ok: 'In den Papierkorb', danger: true }))) return;
      try { await api('/api/videos/' + v.id, { method: 'DELETE' }); const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); toast('In den Papierkorb verschoben'); onChange(); } catch (e) { toast(e.message, 'error'); }
    } },
  ];
}

function editVideo(v, onChange) {
  const m = modal(`<h2>Video bearbeiten</h2><p class="sub">${esc(v.file)}</p>
    <form class="form">
      <label class="field">Titel<input class="input" name="title" value="${esc(v.title)}" required></label>
      <div class="two">
        <label class="field">Kategorie<select name="category" style="width:100%">${CATEGORIES.map((c) => `<option ${c === v.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="field">Bewertung<select name="rating" style="width:100%">${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${r === (v.rating || 0) ? 'selected' : ''}>${r ? '★'.repeat(r) : 'keine'}</option>`).join('')}</select></label>
      </div>
      <label class="field">Schlagworte (mit Komma getrennt)<input class="input" name="tags" value="${esc((v.tags || []).join(', '))}" placeholder="Urlaub, Familie, Action"></label>
      <label class="field">Beschreibung<textarea name="description" rows="3">${esc(v.description || '')}</textarea></label>
      <div class="actions"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${icon('check')} Speichern</button></div>
    </form>`);
  m.root.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    f.tags = f.tags.split(',').map((t) => t.trim()).filter(Boolean);
    f.rating = +f.rating;
    try { Object.assign(v, await api('/api/videos/' + v.id, { method: 'PUT', body: f })); m.close(); toast('Gespeichert'); onChange && onChange(); } catch (err) { toast(err.message, 'error'); }
  });
}

function infoVideo(v) {
  const p = v.plex;
  const list = (a, n = 6) => (a || []).slice(0, n).map(esc).join(', ');
  const plexPart = p ? `<div class="plex-info">
      <img class="plex-poster" src="${posterUrl(v)}" alt="" onerror="this.remove()">
      <div class="plex-text">
        ${p.tagline ? `<p class="plex-tagline">${esc(p.tagline)}</p>` : ''}
        <p class="plex-meta">${[p.year, fsk(p.contentRating), list(p.genres, 3), fmtDuration(p.duration || v.duration), plexRating(p)].filter(Boolean).map((x) => `<span>${x}</span>`).join('')}</p>
        ${p.summary ? `<p class="plex-summary">${esc(p.summary)}</p>` : ''}
        <dl>
          ${p.originalTitle && p.originalTitle !== p.title ? `<dt>Originaltitel</dt><dd>${esc(p.originalTitle)}</dd>` : ''}
          ${p.directors?.length ? `<dt>Regie</dt><dd>${list(p.directors)}</dd>` : ''}
          ${p.writers?.length ? `<dt>Drehbuch</dt><dd>${list(p.writers)}</dd>` : ''}
          ${p.roles?.length ? `<dt>Besetzung</dt><dd>${p.roles.slice(0, 10).map((r) => esc(r.name) + (r.role ? ` <span class="muted">(${esc(r.role)})</span>` : '')).join(', ')}</dd>` : ''}
          ${p.studio ? `<dt>Studio</dt><dd>${esc(p.studio)}</dd>` : ''}
          ${p.countries?.length ? `<dt>Land</dt><dd>${list(p.countries)}</dd>` : ''}
          ${p.library ? `<dt>Plex-Bibliothek</dt><dd>${esc(p.library)}</dd>` : ''}
          ${p.collections?.length ? `<dt>Sammlung</dt><dd>${list(p.collections)}</dd>` : ''}
          ${p.rating && p.audienceRating ? `<dt>Kritiker</dt><dd>${p.ratingSource === 'Rotten Tomatoes' ? Math.round(p.rating * 10) + ' %' : num(p.rating)} ${esc(p.ratingSource)}</dd>` : ''}
        </dl>
      </div></div><h3 class="plex-tech">Datei</h3>` : '';
  modal(`<h2>${esc(v.title)}</h2><p class="sub">${esc(v.file)}</p>${plexPart}
    <div class="lb-info" style="width:auto;background:none;border:0;padding:0"><dl>
      <dt>Ordner</dt><dd>${esc(v.folder)}</dd>
      ${v.parts?.length > 1 ? `<dt>Teile</dt><dd>${v.parts.map((x, i) => `${i + 1}. ${esc(x.file)}`).join('<br>')}</dd>` : ''}
      ${v.versions?.length > 1 ? `<dt>Fassungen</dt><dd>${v.versions.map((x) => `${esc(x.label)} – ${esc(x.file)}`).join('<br>')}</dd>` : ''}
      <dt>Länge</dt><dd>${fmtDuration(v.duration) || '–'}</dd>
      <dt>Auflösung</dt><dd>${v.width ? `${v.width} × ${v.height}` : '–'}</dd>
      <dt>Video / Ton</dt><dd>${esc(v.vcodec || '–')} / ${esc(v.acodec || '–')}</dd>
      <dt>Wiedergabe</dt><dd>${v.direct ? 'direkt im Player' : 'wird beim Abspielen umgewandelt'}</dd>
      <dt>Größe</dt><dd>${fmtSize(v.size)}</dd>
      <dt>Hinzugefügt</dt><dd>${fmtDate(v.added)}</dd>
      ${v.tags?.length ? `<dt>Schlagworte</dt><dd>${v.tags.map(esc).join(', ')}</dd>` : ''}
    </dl></div>
    <div class="actions"><button class="btn primary" data-close>Schließen</button></div>`, p ? { wide: true } : {});
}

export async function render(view, _params, signal) {
  let videos = await api('/api/videos', { signal });
  if (signal?.aborted) return;
  let filter = local('videos.filter', 'Alle');
  let sort = local('videos.sort', 'added');
  let folder = '';
  let query = '';

  view.innerHTML = `<div class="page" style="--c1:var(--video-1);--c2:var(--video-2)">
    <header class="page-head">
      <div><h1><span class="grad">Filme &amp; Videos</span></h1><p data-sub></p></div>
      <div class="head-actions">
        <label class="search">${icon('search')}<input class="input" type="search" placeholder="Titel suchen …" data-q></label>
        <button class="btn" data-act="scan">${icon('refresh')} Neu einlesen</button>
        <button class="btn primary" data-act="upload">${icon('upload')} Importieren</button>
        <input type="file" accept="video/*,.mkv,.avi" multiple hidden data-file>
      </div>
    </header>
    <div data-feature></div>
    <div class="chips" data-chips></div>
    <div class="toolbar">
      <select data-sort>
        <option value="added">Neueste zuerst</option><option value="title">Titel A–Z</option>
        <option value="lastPlayed">Zuletzt angesehen</option><option value="duration">Längste zuerst</option><option value="rating">Beste Bewertung</option>
      </select>
      <select data-folder></select>
      <span class="spacer"></span><span class="muted" data-count></span>
    </div>
    <div data-scan></div>
    <div data-grid></div>
  </div>`;
  const grid = view.querySelector('[data-grid]');
  view.querySelector('[data-sort]').value = sort;
  const vc = viewControl('videos', { size: 180, min: 120, max: 320 });
  view.querySelector('.toolbar').append(vc.node);
  vc.attach(grid);

  const filtered = () => {
    let list = [...videos];
    if (filter === 'Weiterschauen') list = list.filter((v) => v.position > 30 && !v.watched);
    else if (filter === 'Favoriten') list = list.filter((v) => v.favorite);
    else if (filter === 'Ungesehen') list = list.filter((v) => !v.watched && !(v.position > 30));
    else if (filter !== 'Alle') list = list.filter((v) => v.category === filter);
    if (folder) list = list.filter((v) => v.folder === folder);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((v) => v.title.toLowerCase().includes(q) || (v.plex?.originalTitle || '').toLowerCase().includes(q) || (v.tags || []).some((t) => t.toLowerCase().includes(q)) || v.file.toLowerCase().includes(q));
    }
    const by = {
      added: (a, b) => addedTime(b) - addedTime(a) || compareTitles(a.sortTitle || a.title, b.sortTitle || b.title),
      title: (a, b) => compareTitles(a.sortTitle || a.title, b.sortTitle || b.title),
      lastPlayed: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0),
      duration: (a, b) => (b.duration || 0) - (a.duration || 0),
      rating: (a, b) => (b.rating || 0) - (a.rating || 0),
    }[sort];
    return list.sort(by);
  };

  let stopFeature;
  function renderFeature() {
    stopFeature?.();
    const box = view.querySelector('[data-feature]');
    let cont, newest;
    for (const v of videos) {
      if (v.position > 30 && !v.watched && (!cont || v.lastPlayed > cont.lastPlayed)) cont = v;
      if (v.category === 'Film' && (!newest || v.added > newest.added)) newest = v;
    }
    const pick = cont || newest || videos[0];
    if (!pick) { box.innerHTML = ''; return; }
    box.innerHTML = `<section class="feature">
      <canvas class="bgimg" aria-hidden="true"></canvas>
      <div class="content"><div class="kicker">${cont ? 'Weiterschauen' : 'Empfehlung'}</div>
        <h2>${esc(pick.title)}</h2>
        <p>${(pick.plex ? [pick.plex.year || '', fsk(pick.plex.contentRating), (pick.plex.genres || []).slice(0, 2).join(', '), fmtDuration(pick.duration), plexRating(pick.plex)] : [pick.category, fmtDuration(pick.duration), pick.height ? pick.height + 'p' : '']).filter(Boolean).map(esc).join(' · ')}${cont ? ` – noch ${fmtDuration(pick.duration - pick.position)}` : ''}</p>
        ${pick.plex?.summary ? `<p class="feature-summary">${esc(pick.plex.summary)}</p>` : ''}
        <div class="actions"><button class="btn primary" data-feat-play>${icon('play')} ${cont ? 'Fortsetzen' : 'Abspielen'}</button>
        <button class="btn" data-feat-info>${icon('info')} Infos</button></div></div></section>`;
    hydrateIcons(box);
    stopFeature = kenBurns(box.querySelector('canvas.bgimg'), thumbUrl(pick));
    box.querySelector('[data-feat-play]').onclick = () => openPlayer({ kind: 'video', videos: [pick], index: 0, onClose: reload });
    box.querySelector('[data-feat-info]').onclick = () => infoVideo(pick);
  }

  function renderChips() {
    const count = (f) => f === 'Alle' ? videos.length : f === 'Weiterschauen' ? videos.filter((v) => v.position > 30 && !v.watched).length
      : f === 'Favoriten' ? videos.filter((v) => v.favorite).length : f === 'Ungesehen' ? videos.filter((v) => !v.watched && !(v.position > 30)).length
        : videos.filter((v) => v.category === f).length;
    const chips = ['Alle', 'Weiterschauen', 'Favoriten', 'Ungesehen', ...CATEGORIES].filter((f) => f === 'Alle' || count(f) > 0 || f === filter);
    view.querySelector('[data-chips]').innerHTML = chips.map((f) => `<button class="chip ${f === filter ? 'active' : ''}" data-f="${f}">${esc(f)} <span class="n">${count(f)}</span></button>`).join('');
    const folders = [...new Set(videos.map((v) => v.folder).filter(Boolean))].sort();
    const fs = view.querySelector('[data-folder]');
    fs.innerHTML = `<option value="">Alle Ordner</option>` + folders.map((f) => `<option value="${esc(f)}" ${f === folder ? 'selected' : ''}>${esc(f.split('/').slice(-2).join('/'))}</option>`).join('');
    fs.hidden = folders.length < 2;
    const hours = Math.round(videos.reduce((s, v) => s + (v.duration || 0), 0) / 3600);
    view.querySelector('[data-sub]').textContent = videos.length ? `${videos.length} Titel · ${hours} Stunden Laufzeit` : 'Deine eigene Film- und Videosammlung';
  }

  let stopGrid;
  function renderGrid() {
    stopGrid?.();
    const list = filtered();
    view.querySelector('[data-count]').textContent = `${list.length} ${list.length === 1 ? 'Titel' : 'Titel'}`;
    if (!videos.length) {
      grid.innerHTML = `<div class="empty-state"><div class="ei">${icon('film')}</div><h3>Noch keine Videos</h3>
        <p>Lege in den Einstellungen fest, in welchen Ordnern deine Filme liegen – oder ziehe Videodateien einfach hier hinein.</p>
        <div style="display:flex;gap:10px;justify-content:center"><a class="btn primary" href="#/settings">${icon('folder')} Ordner wählen</a><button class="btn" data-act="upload">${icon('upload')} Dateien importieren</button></div></div>`;
      hydrateIcons(grid);
      return;
    }
    if (!list.length) { grid.innerHTML = `<div class="empty-state"><div class="ei">${icon('search')}</div><h3>Nichts gefunden</h3><p>Ändere Filter oder Suchbegriff.</p></div>`; hydrateIcons(grid); return; }
    const wrap = el(`<div class="grid-videos ${list.some((v) => v.plex?.thumb) ? 'posters' : ''}"></div>`);
    grid.replaceChildren(wrap);
    stopGrid = renderBatches(list.length, (from, to) => {
      const batch = document.createDocumentFragment();
      for (let i = from; i < to; i++) batch.append(videoCard(list[i], i, list, reload));
      wrap.append(batch);
      return wrap.lastElementChild;
    }, 28);
  }

  async function reload() {
    if (disposed) return;
    videos = await api('/api/videos');
    if (disposed) return;
    renderFeature(); renderChips(); renderGrid();
  }
  renderFeature(); renderChips(); renderGrid();

  // Einlesefortschritt anzeigen
  let pollTimer = 0, disposed = false;
  async function pollScan(force = false) {
    if (disposed) return;
    clearTimeout(pollTimer);
    const st = await api('/api/state');
    if (disposed) return;
    const s = st.scan.videos;
    const box = view.querySelector('[data-scan]');
    if (s.running) {
      box.innerHTML = `<div class="panel" style="margin-bottom:20px;padding:14px 18px">Lese Videos ein … ${s.done} von ${s.found}<div class="progress-line"><div style="width:${s.found ? (s.done / s.found) * 100 : 5}%"></div></div></div>`;
      pollTimer = setTimeout(() => pollScan(true), 1000);
    } else {
      box.innerHTML = '';
      if (force) { await reload(); }
    }
  }
  pollScan();

  // --- Ereignisse
  view.querySelector('[data-q]').addEventListener('input', debounce((e) => { query = e.target.value.trim(); renderGrid(); }, 150));
  view.querySelector('[data-sort]').addEventListener('change', (e) => { sort = e.target.value; setLocal('videos.sort', sort); renderGrid(); });
  view.querySelector('[data-folder]').addEventListener('change', (e) => { folder = e.target.value; renderGrid(); });
  view.querySelector('[data-chips]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    filter = b.dataset.f; setLocal('videos.filter', filter);
    renderChips(); renderGrid();
  });
  const fileInput = view.querySelector('[data-file]');
  fileInput.addEventListener('change', async () => {
    if (!fileInput.files.length) return;
    await uploadFiles([...fileInput.files], 'videos');
    fileInput.value = '';
    await api('/api/videos/scan', { method: 'POST' });
    pollScan(true);
  });
  view.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'upload') fileInput.click();
    if (a.dataset.act === 'scan') { await api('/api/videos/scan', { method: 'POST' }); toast('Bibliothek wird neu eingelesen'); setTimeout(() => pollScan(true), 300); }
  });
  const stopDrop = enableDropUpload('videos', 'Videos hier ablegen', async () => {
    await api('/api/videos/scan', { method: 'POST' });
    pollScan(true);
  });

  return () => { disposed = true; clearTimeout(pollTimer); stopGrid?.(); stopFeature?.(); stopDrop(); };
}

// Langsamer Zoom des Plakats (24 s vor und zurück, 105 % → 118 %) auf einer Zeichenfläche:
// WebKit rundet ein bewegtes <img> auf ganze Bildpunkte (gemessen: Sprünge vor und zurück = Zittern),
// die Zeichenfläche zeichnet Bruchteile von Bildpunkten weich.
function kenBurns(cv, src) {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const img = new Image();
  img.src = src;
  const T = 24000;
  const ease = (x) => 0.5 - Math.cos(Math.PI * x) / 2;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => document.documentElement.classList.contains('no-anim') || motion.matches;
  let raf = 0, visible = false, disposed = false;
  function schedule() {
    if (!disposed && !raf && visible && img.naturalWidth) raf = requestAnimationFrame(frame);
  }
  const size = new ResizeObserver(([entry]) => {
    const dpr = devicePixelRatio || 1;
    cv.width = Math.round(entry.contentRect.width * dpr);
    cv.height = Math.round(entry.contentRect.height * dpr);
    schedule();
  });
  const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); });
  size.observe(cv);
  visibility.observe(cv);
  img.onload = schedule;
  motion.addEventListener('change', schedule);
  function frame(now) {
    raf = 0;
    if (!visible || disposed) return;
    if (!still()) schedule();
    const W = cv.width, H = cv.height;
    if (!W || !H || document.hidden || !document.getElementById('player').hidden) return;
    let s = 1, t = 0;
    if (!still()) { const ph = (now / T) % 2; const p = ease(ph < 1 ? ph : 2 - ph); s = 1.05 + 0.13 * p; t = -0.02 * p; }
    const cover = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * cover, dh = img.naturalHeight * cover;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(t * W, t * H); // wie CSS scale(s) translate(t)
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  }
  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    size.disconnect();
    visibility.disconnect();
    motion.removeEventListener('change', schedule);
  };
}
