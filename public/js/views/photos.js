// Fotos: Zeitleiste, Favoriten, Alben, Ordner, Mehrfachauswahl, Vollbildansicht, Diashow
import { api, renderBatches, esc, icon, el, $, toast, modal, confirmDialog, promptDialog, menu, menuAt, debounce, hydrateIcons, fmtDate, fmtSize, colorsFor, rangeFill } from '../ui.js';
import { local, setLocal } from '../store.js';
import { viewControl } from '../viewctl.js';
import { enableDropUpload, uploadFiles } from './upload.js';
import { setContextProvider } from '../controls.js';

const ALBUM_COLORS = [['#12d6a0', '#c4f25a'], ['#8b5cf6', '#22d3ee'], ['#ff5e62', '#ff9966'], ['#ec4899', '#f59e0b'], ['#3b82f6', '#06b6d4'], ['#a855f7', '#ec4899']];

export async function render(view, params = [], signal) {
  let [photos, albums] = await Promise.all([api('/api/photos', { signal }), api('/api/albums', { signal })]);
  if (signal?.aborted) return;
  let tab = params[0] === 'album' ? 'album' : local('photos.tab', 'all');
  let albumId = params[0] === 'album' ? params[1] : null;
  let folder = '';
  let query = '';
  const selected = new Set();
  let size = local('photos.size', 180);
  let shown = [];
  let stopPhotos;

  view.innerHTML = `<div class="page" style="--c1:var(--photo-1);--c2:var(--photo-2)">
    <header class="page-head">
      <div><h1><span class="grad" data-title>Fotos</span></h1><p data-sub></p></div>
      <div class="head-actions">
        <label class="search">${icon('search')}<input class="input" type="search" placeholder="Dateiname, Kamera, Ordner …" data-q></label>
        <button class="btn" data-act="slideshow">${icon('slideshow')} Diashow</button>
        <button class="btn" data-act="scan" title="Ordner neu einlesen">${icon('refresh')}</button>
        <button class="btn primary" data-act="upload">${icon('upload')} Importieren</button>
        <input type="file" accept="image/*" multiple hidden data-file>
      </div>
    </header>
    <div class="toolbar">
      <button class="btn" data-back hidden>${icon('arrow-left', 'icon-sm')} <span></span></button>
      <div class="tabs" data-tabs>
        <button data-tab="all">Alle Fotos</button><button data-tab="favs">Favoriten</button><button data-tab="albums">Alben</button><button data-tab="folders">Ordner</button>
      </div>
      <span class="spacer"></span>
    </div>
    <div data-selectbar></div>
    <div data-scan></div>
    <div data-content></div>
  </div>`;
  const content = view.querySelector('[data-content]');
  // einheitliche Ansichts-Steuerung (gleich wie in Fernsehen, Filme, Musik); bisherige Größe übernehmen
  const vc = viewControl('photos', { size, min: 110, max: 320 });
  view.querySelector('.toolbar').append(vc.node);
  vc.attach(content);

  const albumById = (id) => albums.find((a) => a.id === id);
  let folderScroll = 0; // Scrollstand der Ordnerübersicht, damit „Zurück“ an derselben Stelle landet
  const sortByDate = (list) => list.sort((a, b) => b.taken - a.taken);

  function currentList() {
    let list = photos;
    if (tab === 'favs') list = list.filter((p) => p.favorite);
    if (tab === 'album') list = list.filter((p) => p.albums.includes(albumId));
    if (folder) list = list.filter((p) => p.folder === folder);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.camera || '').toLowerCase().includes(q) || (p.folderName || '').toLowerCase().includes(q) || (p.caption || '').toLowerCase().includes(q));
    }
    return sortByDate([...list]);
  }

  function setHead() {
    const back = view.querySelector('[data-back]');
    back.hidden = !(tab === 'album' || folder);
    back.querySelector('span').textContent = tab === 'album' ? 'Alle Alben' : 'Alle Ordner';
    const t = view.querySelector('[data-title]');
    const sub = view.querySelector('[data-sub]');
    view.querySelectorAll('[data-tabs] button').forEach((b) => b.classList.toggle('active', b.dataset.tab === (tab === 'album' ? 'albums' : tab)));
    if (tab === 'album') {
      const a = albumById(albumId);
      t.textContent = a ? a.name : 'Album';
      sub.innerHTML = `<a class="link" href="#/photos">${icon('arrow-left', 'icon-sm')} Alle Alben</a> · ${photos.filter((p) => p.albums.includes(albumId)).length} Fotos`;
      hydrateIcons(sub);
    } else if (folder) {
      t.textContent = folder.split('/').pop();
      sub.innerHTML = `<a class="link" href="#" data-clear-folder>${icon('arrow-left', 'icon-sm')} Alle Ordner</a> · ${esc(folder)}`;
      hydrateIcons(sub);
    } else {
      t.textContent = 'Fotos';
      const years = new Set(photos.map((p) => new Date(p.taken).getFullYear()));
      sub.textContent = photos.length ? `${photos.length.toLocaleString('de-DE')} Fotos · ${albums.length} Alben · ${years.size} ${years.size === 1 ? 'Jahr' : 'Jahre'}` : 'Deine Erinnerungen an einem Ort';
    }
  }

  function photoTile(p, i) {
    return `<div class="photo ${selected.has(p.id) ? 'selected' : ''}" data-id="${p.id}" data-i="${i}">
      <img src="/api/photos/${p.id}/thumb" alt="" loading="lazy" decoding="async" onload="this.classList.add('loaded')" ${p.rotation ? `style="rotate:${p.rotation}deg"` : ''}>
      <span class="ph-check" data-check>${icon('check', 'icon-sm')}</span>
      ${p.favorite ? `<span class="ph-fav">${icon('heart-fill', 'icon-sm')}</span>` : ''}
      <span class="ph-info"><b>${esc(p.name)}</b><span>${fmtDate(p.taken)}${p.width ? ` · ${p.width} × ${p.height}` : ''} · ${fmtSize(p.size)}</span></span>
    </div>`;
  }

  function renderTimeline() {
    shown = currentList();
    if (!photos.length) {
      content.innerHTML = `<div class="empty-state"><div class="ei">${icon('image')}</div><h3>Noch keine Fotos</h3>
        <p>Lege in den Einstellungen fest, wo deine Fotos liegen – oder ziehe Bilder einfach hier hinein.</p>
        <div style="display:flex;gap:10px;justify-content:center"><a class="btn primary" href="#/settings">${icon('folder')} Ordner wählen</a><button class="btn" data-act="upload">${icon('upload')} Fotos importieren</button></div></div>`;
      hydrateIcons(content);
      return;
    }
    if (!shown.length) {
      content.innerHTML = `<div class="empty-state"><div class="ei">${icon(tab === 'favs' ? 'heart' : tab === 'album' ? 'album' : 'search')}</div>
        <h3>${tab === 'favs' ? 'Noch keine Lieblingsfotos' : tab === 'album' ? 'Dieses Album ist leer' : 'Nichts gefunden'}</h3>
        <p>${tab === 'favs' ? 'Markiere Fotos mit dem Herz in der Vollbildansicht oder über die Auswahl.' : tab === 'album' ? 'Wähle unter „Alle Fotos“ Bilder aus (Haken oben links) und füge sie diesem Album hinzu.' : 'Ändere den Suchbegriff.'}</p></div>`;
      hydrateIcons(content);
      return;
    }
    // Auch ein einzelner großer Monat wird in mehreren Schritten aufgebaut.
    const groups = [];
    let key;
    shown.forEach((p, index) => {
      const d = new Date(p.taken);
      const month = d.getFullYear() * 12 + d.getMonth();
      if (month !== key) {
        groups.push({ label: d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), start: index, count: 0 });
        key = month;
      }
      groups[groups.length - 1].count++;
    });
    const wrap = el('<div class="photo-groups"></div>');
    content.replaceChildren(wrap);
    let gi = 0, grid;
    stopPhotos = renderBatches(shown.length, (from, to) => {
      while (from < to) {
        const group = groups[gi];
        if (from === group.start) {
          const section = el(`<section class="photo-group"><h3>${esc(group.label)} <small>${group.count} ${group.count === 1 ? 'Foto' : 'Fotos'}</small></h3>
            <div class="grid-photos"></div></section>`);
          grid = section.lastElementChild;
          wrap.append(section);
        }
        const end = Math.min(group.start + group.count, to);
        grid.insertAdjacentHTML('beforeend', shown.slice(from, end).map((photo, i) => photoTile(photo, from + i)).join(''));
        from = end;
        if (end === group.start + group.count) gi++;
      }
      return grid.lastElementChild;
    }, 48);
  }

  function renderAlbums() {
    const cover = (a) => {
      const c = (a.cover && photos.find((p) => p.id === a.cover)) || sortByDate(photos.filter((p) => p.albums.includes(a.id)))[0];
      return c ? `<img src="/api/photos/${c.id}/thumb" alt="" loading="lazy">` : `<span class="empty">${esc(a.name.slice(0, 1).toUpperCase())}</span>`;
    };
    content.innerHTML = `<div class="albums">
      <div class="card album" data-new-album><div class="stack" style="--fa:#2a2550;--fb:#1b1838">${icon('plus')}</div><div class="body"><b>Neues Album</b><span>Fotos sammeln</span></div></div>
      ${albums.map((a, i) => {
        const [fa, fb] = ALBUM_COLORS[i % ALBUM_COLORS.length];
        const n = photos.filter((p) => p.albums.includes(a.id)).length;
        return `<div class="card album" data-album="${a.id}"><div class="stack" style="--fa:${fa};--fb:${fb}">${cover(a)}</div>
          <div class="body" style="display:flex;align-items:center;gap:8px"><div style="flex:1;min-width:0"><b>${esc(a.name)}</b><span>${n} ${n === 1 ? 'Foto' : 'Fotos'}</span></div>
          <button class="icon-btn" data-album-more title="Mehr">${icon('more', 'icon-sm')}</button></div></div>`;
      }).join('')}</div>`;
    hydrateIcons(content);
  }

  function renderFolders() {
    const map = new Map();
    for (const p of photos) { if (!map.has(p.folder)) map.set(p.folder, []); map.get(p.folder).push(p); }
    const list = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'));
    if (!list.length) { renderTimeline(); return; }
    content.innerHTML = `<div class="albums">${list.map(([f, ps], i) => {
      const c = sortByDate([...ps])[0];
      const [fa, fb] = colorsFor(f);
      return `<div class="card album" data-folder="${esc(f)}"><div class="stack" style="--fa:${fa};--fb:${fb}"><img src="/api/photos/${c.id}/thumb" alt="" loading="lazy"></div>
        <div class="body"><b>${icon('folder', 'icon-sm')} ${esc(f.split('/').pop())}</b><span>${ps.length} Fotos · ${esc(f.split('/').slice(-3, -1).join('/'))}</span></div></div>`;
    }).join('')}</div>`;
    hydrateIcons(content);
  }

  function renderSelectbar() {
    const box = view.querySelector('[data-selectbar]');
    content.classList.toggle('selecting', selected.size > 0);
    if (!selected.size) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="selectbar"><b>${selected.size} ausgewählt</b>
      <button class="btn small" data-sel="favorite">${icon('heart')} Favorit</button>
      <button class="btn small" data-sel="album">${icon('album')} Zu Album</button>
      ${tab === 'album' ? `<button class="btn small" data-sel="removeAlbum">${icon('x')} Aus Album entfernen</button><button class="btn small" data-sel="cover">${icon('image')} Als Titelbild</button>` : ''}
      <button class="btn small" data-sel="all">${icon('check')} Alle</button>
      <button class="btn small danger" data-sel="trash">${icon('trash')} Papierkorb</button>
      <button class="btn small" data-sel="clear">${icon('x')} Auswahl aufheben</button></div>`;
    hydrateIcons(box);
  }

  function renderContent() {
    stopPhotos?.();
    setHead();
    if (tab === 'albums') renderAlbums();
    else if (tab === 'folders' && !folder) renderFolders();
    else renderTimeline();
    renderSelectbar();
  }
  renderContent();

  async function reload() {
    if (disposed) return;
    [photos, albums] = await Promise.all([api('/api/photos'), api('/api/albums')]);
    if (disposed) return;
    renderContent();
  }

  // Einlesen beobachten
  let pollTimer = 0, disposed = false;
  async function pollScan(force = false) {
    if (disposed) return;
    clearTimeout(pollTimer);
    const st = await api('/api/state');
    if (disposed) return;
    const s = st.scan.photos;
    const box = view.querySelector('[data-scan]');
    if (!box) return;
    if (s.running) {
      box.innerHTML = `<div class="panel" style="margin-bottom:20px;padding:14px 18px">Lese Fotos ein … ${s.done.toLocaleString('de-DE')} von ${s.found.toLocaleString('de-DE')}<div class="progress-line"><div style="width:${s.found ? (s.done / s.found) * 100 : 5}%"></div></div></div>`;
      pollTimer = setTimeout(() => pollScan(true), 1000);
    } else {
      box.innerHTML = '';
      if (force) await reload();
    }
  }
  pollScan();

  // --- Ereignisse
  view.querySelector('[data-q]').addEventListener('input', debounce((e) => { query = e.target.value.trim(); if (tab === 'albums' || (tab === 'folders' && !folder)) tab = 'all'; renderContent(); }, 200));

  const fileInput = view.querySelector('[data-file]');
  fileInput.addEventListener('change', async () => {
    if (!fileInput.files.length) return;
    await uploadFiles([...fileInput.files], 'photos');
    fileInput.value = '';
    await api('/api/photos/scan', { method: 'POST' });
    pollScan(true);
  });

  view.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) {
      if (location.hash.startsWith('#/photos/album')) { setLocal('photos.tab', tb.dataset.tab); location.hash = '#/photos'; return; }
      const fromFolder = !!folder && tb.dataset.tab === 'folders';
      tab = tb.dataset.tab; folder = ''; selected.clear(); setLocal('photos.tab', tab); renderContent();
      if (fromFolder) $('#view').scrollTop = folderScroll;
      return;
    }
    const bk = e.target.closest('[data-back]');
    if (bk) {
      if (tab === 'album') { setLocal('photos.tab', 'albums'); location.hash = '#/photos'; return; }
      folder = ''; renderContent(); $('#view').scrollTop = folderScroll; return;
    }
    if (e.target.closest('[data-clear-folder]')) { e.preventDefault(); folder = ''; renderContent(); $('#view').scrollTop = folderScroll; return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'upload') return fileInput.click();
      if (act.dataset.act === 'scan') { await api('/api/photos/scan', { method: 'POST' }); toast('Fotos werden neu eingelesen'); setTimeout(() => pollScan(true), 300); return; }
      if (act.dataset.act === 'slideshow') {
        const list = tab === 'albums' || (tab === 'folders' && !folder) ? sortByDate([...photos]) : currentList();
        if (!list.length) return toast('Keine Fotos für eine Diashow', 'error');
        return openLightbox(list, 0, { slideshow: true, albums, onChange: reload });
      }
    }
    const sel = e.target.closest('[data-sel]');
    if (sel) return selectionAction(sel.dataset.sel, sel);
    if (e.target.closest('[data-new-album]')) {
      const name = await promptDialog('Neues Album', { label: 'Name des Albums', placeholder: 'z. B. Urlaub 2026', ok: 'Anlegen' });
      if (name) { albums.push(await api('/api/albums', { method: 'POST', body: { name } })); renderAlbums(); toast(`Album „${name}“ angelegt`); }
      return;
    }
    const am = e.target.closest('[data-album-more]');
    if (am) {
      const a = albumById(am.closest('[data-album]').dataset.album);
      return menuAt(am, [
        { label: 'Umbenennen', icon: 'edit', action: async () => { const n = await promptDialog('Album umbenennen', { label: 'Name', value: a.name }); if (n) { Object.assign(a, await api('/api/albums/' + a.id, { method: 'PUT', body: { name: n } })); renderAlbums(); } } },
        { label: 'Diashow', icon: 'slideshow', action: () => { const l = sortByDate(photos.filter((p) => p.albums.includes(a.id))); if (l.length) openLightbox(l, 0, { slideshow: true, albums, onChange: reload }); } },
        '-',
        { label: 'Album löschen', icon: 'trash', danger: true, action: async () => {
          if (!(await confirmDialog('Album löschen?', `Das Album „${a.name}“ wird gelöscht. Die Fotos selbst bleiben erhalten.`, { ok: 'Löschen', danger: true }))) return;
          await api('/api/albums/' + a.id, { method: 'DELETE' }); await reload(); toast('Album gelöscht');
        } },
      ]);
    }
    const ab = e.target.closest('[data-album]');
    if (ab) { location.hash = '#/photos/album/' + ab.dataset.album; return; }
    const fb = e.target.closest('[data-folder]');
    if (fb) { folderScroll = $('#view').scrollTop; folder = fb.dataset.folder; tab = 'folders'; renderContent(); $('#view').scrollTop = 0; return; }

    const ph = e.target.closest('.photo');
    if (!ph) return;
    const id = ph.dataset.id;
    if (e.target.closest('[data-check]') || selected.size || e.ctrlKey || e.metaKey) {
      selected.has(id) ? selected.delete(id) : selected.add(id);
      ph.classList.toggle('selected', selected.has(id));
      renderSelectbar();
      return;
    }
    openLightbox(shown, +ph.dataset.i, { albums, onChange: () => renderContent() });
  });

  view.addEventListener('contextmenu', (e) => {
    const ph = e.target.closest('.photo[data-id]');
    if (!ph) return;
    e.preventDefault();
    const p = photos.find((x) => x.id === ph.dataset.id);
    if (!p) return;
    const toggleSel = () => { selected.has(p.id) ? selected.delete(p.id) : selected.add(p.id); ph.classList.toggle('selected', selected.has(p.id)); renderSelectbar(); };
    menu(e.clientX, e.clientY, [
      { label: 'Öffnen', icon: 'eye', action: () => openLightbox(shown, +ph.dataset.i, { albums, onChange: () => renderContent() }) },
      { label: selected.has(p.id) ? 'Auswahl aufheben' : 'Auswählen', icon: 'check', key: 'Strg+Klick', action: toggleSel },
      { label: p.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'heart', action: async () => {
        Object.assign(p, await api('/api/photos/' + p.id, { method: 'PUT', body: { favorite: !p.favorite } }));
        toast(p.favorite ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt'); renderContent();
      } },
      { label: 'Zu Album …', icon: 'album', action: () => { selected.clear(); selected.add(p.id); renderSelectbar(); view.querySelector('[data-sel="album"]')?.click(); } },
      { label: 'Diashow ab hier', icon: 'slideshow', action: () => openLightbox(shown, +ph.dataset.i, { slideshow: true, albums, onChange: () => renderContent() }) },
      { label: 'Im Ordner zeigen', icon: 'folder-open', action: () => api(`/api/videos/${p.id}/reveal`, { method: 'POST' }).catch((err) => toast(err.message, 'error')) },
    ]);
  });

  async function selectionAction(a, btn) {
    const ids = [...selected];
    if (a === 'clear') { selected.clear(); renderContent(); return; }
    if (a === 'all') { shown.forEach((p) => selected.add(p.id)); content.querySelectorAll('.photo').forEach((n) => n.classList.add('selected')); renderSelectbar(); return; }
    if (a === 'favorite') {
      const allFav = ids.every((id) => photos.find((p) => p.id === id)?.favorite);
      await api('/api/photos/bulk', { method: 'POST', body: { ids, action: allFav ? 'unfavorite' : 'favorite' } });
      toast(allFav ? 'Aus Favoriten entfernt' : `${ids.length} Fotos zu Favoriten hinzugefügt`);
    }
    if (a === 'album') {
      const items = albums.map((al) => ({ label: al.name, icon: 'album', action: async () => {
        await api('/api/photos/bulk', { method: 'POST', body: { ids, action: 'addAlbum', album: al.id } });
        toast(`${ids.length} Fotos zu „${al.name}“ hinzugefügt`); selected.clear(); await reload();
      } }));
      items.push('-', { label: 'Neues Album …', icon: 'plus', action: async () => {
        const name = await promptDialog('Neues Album', { label: 'Name des Albums', ok: 'Anlegen' });
        if (!name) return;
        const al = await api('/api/albums', { method: 'POST', body: { name } });
        await api('/api/photos/bulk', { method: 'POST', body: { ids, action: 'addAlbum', album: al.id } });
        toast(`Album „${name}“ mit ${ids.length} Fotos angelegt`); selected.clear(); await reload();
      } });
      menuAt(btn, items);
      return;
    }
    if (a === 'removeAlbum') { await api('/api/photos/bulk', { method: 'POST', body: { ids, action: 'removeAlbum', album: albumId } }); toast('Aus Album entfernt'); }
    if (a === 'cover') { await api('/api/albums/' + albumId, { method: 'PUT', body: { cover: ids[0] } }); toast('Titelbild gesetzt'); }
    if (a === 'trash') {
      if (!(await confirmDialog('In den Papierkorb?', `${ids.length} Foto${ids.length === 1 ? '' : 's'} werden in den Papierkorb deines Systems verschoben.`, { ok: 'In den Papierkorb', danger: true }))) return;
      const r = await api('/api/photos/bulk', { method: 'POST', body: { ids, action: 'trash' } });
      toast(`${r.changed} Fotos in den Papierkorb verschoben`);
    }
    selected.clear();
    await reload();
  }

  const stopDrop = enableDropUpload('photos', 'Fotos hier ablegen', async () => { await api('/api/photos/scan', { method: 'POST' }); pollScan(true); });
  return () => { disposed = true; clearTimeout(pollTimer); stopDrop(); stopPhotos?.(); };
}

// ================================================================ Vollbildansicht
export function openLightbox(list, index, { slideshow = false, albums = null, onChange } = {}) {
  const lb = $('#lightbox');
  let i = index;
  let showInfo = local('photos.info', true);
  let timer = 0;
  let playing = slideshow;
  let albumList = albums;
  let changed = false;
  if (!albumList) api('/api/albums').then((a) => { albumList = a; if (showInfo) renderInfo(); }).catch(() => {});

  lb.hidden = false;
  lb.innerHTML = `<div class="lb-stage">
      <div class="lb-backdrop"></div>
      <img class="main" alt="">
      <div class="lb-top">
        <button class="icon-btn big" data-lb="close" title="Schließen (Esc)">${icon('arrow-left')}</button>
        <div class="title"><b data-t></b><span data-d></span></div>
        <button class="icon-btn" data-lb="fav" title="Favorit (F)">${icon('heart')}</button>
        <button class="icon-btn" data-lb="rotate" title="Drehen (R)">${icon('rotate')}</button>
        <button class="icon-btn" data-lb="play" title="Diashow (Leertaste)">${icon('play')}</button>
        <button class="icon-btn" data-lb="open" title="Original öffnen">${icon('external')}</button>
        <button class="icon-btn" data-lb="info" title="Infos (I)">${icon('info')}</button>
        <button class="icon-btn" data-lb="trash" title="In den Papierkorb (Entf)">${icon('trash')}</button>
      </div>
      <button class="icon-btn lb-nav prev" data-lb="prev" title="Zurück (←)">${icon('chevron-left')}</button>
      <button class="icon-btn lb-nav next" data-lb="next" title="Weiter (→)">${icon('chevron-right')}</button>
      <div class="lb-strip"></div>
    </div>
    <aside class="lb-info"></aside>`;
  const img = lb.querySelector('img.main');
  const info = lb.querySelector('.lb-info');

  function fitRotation(p) {
    const r = ((p.rotation || 0) % 360 + 360) % 360;
    img.style.rotate = r + 'deg';
    if (r === 90 || r === 270) { img.style.maxWidth = 'calc(100vh - 140px)'; img.style.maxHeight = 'calc(100vw - 500px)'; }
    else { img.style.maxWidth = ''; img.style.maxHeight = ''; }
  }

  function show() {
    const p = list[i];
    if (!p) return close();
    // Blättern: neues Bild sofort zeigen; weiche Einblend-Animation nur in der Diashow
    img.src = `/api/photos/${p.id}/file`;
    if (playing) {
      for (const animation of img.getAnimations()) {
        if (animation.animationName === 'kb-slide') animation.currentTime = 0;
      }
    }
    fitRotation(p);
    lb.querySelector('.lb-backdrop').style.backgroundImage = `url(/api/photos/${p.id}/thumb)`;
    lb.querySelector('[data-t]').textContent = p.name;
    lb.querySelector('[data-d]').textContent = `${fmtDate(p.taken, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${i + 1} / ${list.length}`;
    const fav = lb.querySelector('[data-lb="fav"]');
    fav.classList.toggle('on', !!p.favorite);
    fav.innerHTML = icon(p.favorite ? 'heart-fill' : 'heart');
    lb.querySelector('[data-lb="play"]').innerHTML = icon(playing ? 'pause' : 'play');
    // Vorschaustreifen um das aktuelle Bild
    const from = Math.max(0, i - 12), to = Math.min(list.length, i + 13);
    const strip = lb.querySelector('.lb-strip');
    strip.innerHTML = list.slice(from, to).map((q, k) => `<img src="/api/photos/${q.id}/thumb" data-go="${from + k}" class="${from + k === i ? 'cur' : ''}" alt="">`).join('');
    // nur den Streifen bewegen – scrollIntoView verschob sonst die ganze Ansicht, wenn der Streifen nicht scrollen kann
    const cur = strip.querySelector('.cur');
    if (cur) strip.scrollLeft = cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2;
    // nächstes und voriges Bild vorladen und schon entschlüsseln, damit Blättern sofort geht
    for (const q of [list[i + 1], list[i - 1]]) {
      if (!q) continue;
      const pre = new Image(); pre.src = `/api/photos/${q.id}/file`;
      pre.decode?.().catch(() => {});
    }
    info.hidden = !showInfo || playing;
    if (showInfo) renderInfo();
    lb.classList.toggle('slideshow', playing);
    schedule();
  }

  function renderInfo() {
    const p = list[i];
    if (!p) return;
    info.innerHTML = `<h3 style="font-size:18px">Informationen</h3>
      <dl>
        <dt>Datum</dt><dd>${fmtDate(p.taken, { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</dd>
        ${p.camera ? `<dt>Kamera</dt><dd>${esc(p.camera)}</dd>` : ''}
        ${p.width ? `<dt>Größe</dt><dd>${p.width} × ${p.height} Pixel</dd>` : ''}
        <dt>Datei</dt><dd>${fmtSize(p.size)}</dd>
        <dt>Ordner</dt><dd>${esc(p.folder)}</dd>
      </dl>
      <label class="field">Beschreibung<textarea rows="3" data-caption placeholder="Notiz zu diesem Foto …">${esc(p.caption || '')}</textarea></label>
      <div><div class="muted" style="font-size:13px;margin-bottom:8px">Alben</div>
        <div class="chips" style="margin:0">${(albumList || []).map((a) => `<button class="chip ${p.albums.includes(a.id) ? 'active' : ''}" data-alb="${a.id}">${esc(a.name)}</button>`).join('') || '<span class="muted" style="font-size:13px">Noch keine Alben angelegt</span>'}
        <button class="chip" data-alb-new>${icon('plus', 'icon-sm')} Neu</button></div></div>`;
    info.querySelector('[data-caption]').addEventListener('change', async (e) => {
      p.caption = e.target.value; changed = true;
      await api('/api/photos/' + p.id, { method: 'PUT', body: { caption: p.caption } });
      toast('Beschreibung gespeichert');
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => { i = (i + 1) % list.length; show(); }, 6500);
  }
  function go(d) { i = (i + d + list.length) % list.length; show(); }
  async function update(body) {
    const p = list[i];
    Object.assign(p, await api('/api/photos/' + p.id, { method: 'PUT', body }));
    changed = true;
  }
  function close() {
    clearTimeout(timer);
    lb.hidden = true;
    lb.innerHTML = '';
    lb.classList.remove('slideshow');
    document.removeEventListener('keydown', onKey, true);
    setContextProvider(null);
    if (document.fullscreenElement === lb) document.exitFullscreen().catch(() => {});
    if (changed && onChange) onChange();
  }
  async function trashCurrent() {
    const p = list[i];
    if (!(await confirmDialog('In den Papierkorb?', `„${p.name}“ wird in den Papierkorb deines Systems verschoben.`, { ok: 'In den Papierkorb', danger: true }))) return;
    try {
      await api('/api/photos/' + p.id, { method: 'DELETE' });
      list.splice(i, 1); changed = true;
      toast('In den Papierkorb verschoben');
      if (!list.length) return close();
      if (i >= list.length) i = list.length - 1;
      show();
    } catch (e) { toast(e.message, 'error'); }
  }
  function togglePlay() {
    playing = !playing;
    if (playing) lb.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement === lb) document.exitFullscreen().catch(() => {});
    show();
  }

  lb.onclick = async (e) => {
    const go_ = e.target.closest('[data-go]');
    if (go_) { i = +go_.dataset.go; show(); return; }
    const alb = e.target.closest('[data-alb]');
    if (alb) {
      const p = list[i];
      const id = alb.dataset.alb;
      await update({ albums: p.albums.includes(id) ? p.albums.filter((x) => x !== id) : [...p.albums, id] });
      renderInfo(); return;
    }
    if (e.target.closest('[data-alb-new]')) {
      const name = await promptDialog('Neues Album', { label: 'Name des Albums', ok: 'Anlegen' });
      if (!name) return;
      const a = await api('/api/albums', { method: 'POST', body: { name } });
      albumList = [...(albumList || []), a];
      if (albums) albums.push(a);
      await update({ albums: [...list[i].albums, a.id] });
      renderInfo(); toast(`Zu „${name}“ hinzugefügt`); return;
    }
    const b = e.target.closest('[data-lb]');
    if (!b) { if (playing && e.target === img) togglePlay(); return; }
    const a = b.dataset.lb;
    if (a === 'close') close();
    if (a === 'prev') go(-1);
    if (a === 'next') go(1);
    if (a === 'play') togglePlay();
    if (a === 'open') window.open(`/api/photos/${list[i].id}/file`, '_blank');
    if (a === 'info') { showInfo = !showInfo; setLocal('photos.info', showInfo); info.hidden = !showInfo; if (showInfo) renderInfo(); }
    if (a === 'fav') { await update({ favorite: !list[i].favorite }); show(); }
    if (a === 'rotate') { await update({ rotation: ((list[i].rotation || 0) + 90) % 360 }); fitRotation(list[i]); }
    if (a === 'trash') trashCurrent();
  };

  function onKey(e) {
    if (document.querySelector('.modal-back')) return;
    if (e.target.matches('textarea, input')) { if (e.key === 'Escape') e.target.blur(); return; }
    const k = e.key;
    if (k === 'Escape') { e.stopPropagation(); if (playing) togglePlay(); else close(); }
    else if (k === 'ArrowRight') go(1);
    else if (k === 'ArrowLeft') go(-1);
    else if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'f') lb.querySelector('[data-lb="fav"]').click();
    else if (k === 'r') lb.querySelector('[data-lb="rotate"]').click();
    else if (k === 'i') lb.querySelector('[data-lb="info"]').click();
    else if (k === 'Delete') trashCurrent();
  }
  document.addEventListener('keydown', onKey, true);
  const clickLb = (a) => () => lb.querySelector(`[data-lb="${a}"]`)?.click();
  setContextProvider(() => [
    { label: 'Nächstes Foto', icon: 'chevron-right', key: '→', action: () => go(1) },
    { label: 'Vorheriges Foto', icon: 'chevron-left', key: '←', action: () => go(-1) },
    { label: list[i]?.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'heart', key: 'F', action: clickLb('fav') },
    { label: 'Drehen', icon: 'rotate', key: 'R', action: clickLb('rotate') },
    { label: playing ? 'Diashow anhalten' : 'Diashow starten', icon: 'slideshow', key: 'Leertaste', action: togglePlay },
    { label: 'Infos ein/aus', icon: 'info', key: 'I', action: clickLb('info') },
    { label: 'Original öffnen', icon: 'external', action: clickLb('open') },
    '-',
    { label: 'In den Papierkorb', icon: 'trash', danger: true, key: 'Entf', action: trashCurrent },
    { label: 'Schließen', icon: 'x', key: 'Esc', action: close },
  ]);

  // Wischen auf Touch-Geräten
  let sx = null;
  lb.ontouchstart = (e) => { sx = e.touches[0].clientX; };
  lb.ontouchend = (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); sx = null; };

  if (slideshow) lb.requestFullscreen?.().catch(() => {});
  show();
}
