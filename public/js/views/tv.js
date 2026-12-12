// Fernsehen: Senderübersicht, Favoriten, Gruppen, Import, Bearbeiten, Sortieren
import { api, renderBatches, esc, icon, logoHtml, toast, modal, confirmDialog, menu, debounce, hydrateIcons, setIcon } from '../ui.js';
import { viewControl } from '../viewctl.js';
import { openPlayer } from '../player.js';
import { local, setLocal } from '../store.js';

const PRESETS = [
  { name: 'Deutschland', url: 'https://iptv-org.github.io/iptv/countries/de.m3u', n: 286 },
  { name: 'Österreich', url: 'https://iptv-org.github.io/iptv/countries/at.m3u', n: 104 },
  { name: 'Schweiz', url: 'https://iptv-org.github.io/iptv/countries/ch.m3u', n: 124 },
  { name: 'Deutschsprachig', url: 'https://iptv-org.github.io/iptv/languages/deu.m3u', n: 326 },
  { name: 'Nachrichten (weltweit)', url: 'https://iptv-org.github.io/iptv/categories/news.m3u', n: 1069 },
  { name: 'Musik (weltweit)', url: 'https://iptv-org.github.io/iptv/categories/music.m3u', n: 786 },
  { name: 'Dokus (weltweit)', url: 'https://iptv-org.github.io/iptv/categories/documentary.m3u', n: 244 },
  { name: 'Kinder (weltweit)', url: 'https://iptv-org.github.io/iptv/categories/kids.m3u', n: 452 },
];

export async function render(view, _params, signal) {
  let channels = await api('/api/channels', { signal });
  if (signal?.aborted) return;
  let filter = local('tv.filter', 'Favoriten');
  let query = '';
  if (filter === 'Favoriten' && !channels.some((c) => c.favorite)) filter = 'Alle';

  view.innerHTML = `<div class="page" style="--c1:var(--tv-1);--c2:var(--tv-2)">
    <header class="page-head">
      <div><h1><span class="grad">Fernsehen</span></h1><p>Live-TV mit einem Klick. Mit <span class="kbd">↑</span> <span class="kbd">↓</span> schaltest du im Player um, Zifferntasten wählen den Kanal.</p></div>
      <div class="head-actions">
        <label class="search">${icon('search')}<input class="input" type="search" placeholder="Sender suchen …" data-q></label>
        <button class="btn" data-act="check" title="Prüft, welche Sender erreichbar sind">${icon('wifi')} Prüfen</button>
        <button class="btn" data-act="import">${icon('download')} Liste importieren</button>
        <button class="btn primary" data-act="add">${icon('plus')} Sender</button>
      </div>
    </header>
    <div class="toolbar tv-filters" data-chips></div>
    <div data-grid></div>
  </div>`;
  const grid = view.querySelector('[data-grid]');
  const chipsEl = view.querySelector('[data-chips]');
  const vc = viewControl('tv', { size: 190, min: 140, max: 320 });
  vc.attach(grid);

  // Kategorien eines Senders: „Comedy;Kids“ gehört zu Comedy UND Kids; Doppelte zusammenfassen
  const ALIAS = { Shop: 'Shopping', Undefined: 'Sonstige', '': 'Sonstige' };
  const catsOf = (c) => [...new Set(String(c.group || '').split(';').map((x) => x.trim()).map((x) => ALIAS[x] ?? x))];
  const groups = () => {
    const m = new Map();
    for (const c of channels) if (!c.hidden) for (const g of catsOf(c)) m.set(g, (m.get(g) || 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === 'Sonstige') - (b[0] === 'Sonstige') || a[0].localeCompare(b[0], 'de'));
  };
  // gemerkte Kategorie gibt es nicht mehr (z. B. alte Kombi „Comedy;Kids“) → Alle zeigen
  if (!['Favoriten', 'Alle', 'Offline', 'Ausgeblendet'].includes(filter) && !groups().some(([g]) => g === filter)) filter = 'Alle';
  const visible = () => {
    let list = channels.filter((c) => !c.hidden);
    if (filter === 'Favoriten') list = list.filter((c) => c.favorite);
    else if (filter === 'Offline') list = channels.filter((c) => c.online === false);
    else if (filter === 'Ausgeblendet') list = channels.filter((c) => c.hidden);
    else if (filter !== 'Alle') list = list.filter((c) => catsOf(c).includes(filter));
    if (query) { const q = query.toLowerCase(); list = list.filter((c) => c.name.toLowerCase().includes(q)); }
    return list;
  };

  function renderChips() {
    const fav = channels.filter((c) => c.favorite).length;
    const off = channels.filter((c) => c.online === false).length;
    const hid = channels.filter((c) => c.hidden).length;
    // eine Zeile: zwei Schnellknöpfe + Auswahlmenü für alle Kategorien (und Offline/Ausgeblendet)
    const chip = (n, c, ic) => `<button class="chip ${filter === n ? 'active' : ''}" data-f="${esc(n)}">${icon(ic, 'icon-sm')}${esc(n)} <span class="n">${c}</span></button>`;
    const extra = [...(off ? [['Offline', off]] : []), ...(hid ? [['Ausgeblendet', hid]] : [])];
    const inMenu = filter !== 'Favoriten' && filter !== 'Alle';
    chipsEl.innerHTML = chip('Favoriten', fav, 'heart') + chip('Alle', channels.length - hid, 'grid')
      + `<select data-cat class="${inMenu ? 'active' : ''}" title="Nach Kategorie filtern"><option value="" ${inMenu ? '' : 'selected'}>Kategorie wählen …</option>`
      + groups().map(([g, n]) => `<option value="${esc(g)}" ${filter === g ? 'selected' : ''}>${esc(g)} (${n})</option>`).join('')
      + extra.map(([g, n]) => `<option value="${esc(g)}" ${filter === g ? 'selected' : ''}>${esc(g)} (${n})</option>`).join('')
      + `</select><span class="spacer"></span><span class="muted" data-count></span>`;
    chipsEl.append(vc.node);
    chipsEl.querySelector('[data-cat]').addEventListener('change', (e) => { if (!e.target.value) return; filter = e.target.value; setLocal('tv.filter', filter); refresh(); });
  }

  let stopGrid;
  function renderGrid() {
    stopGrid?.();
    const list = visible();
    const cnt = chipsEl.querySelector('[data-count]');
    if (cnt) cnt.textContent = `${list.length} Sender`;
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><div class="ei">${icon('tv')}</div>
        <h3>${query ? 'Kein Sender gefunden' : filter === 'Favoriten' ? 'Noch keine Lieblingssender' : 'Keine Sender'}</h3>
        <p>${filter === 'Favoriten' ? 'Markiere Sender mit dem Herz, dann erscheinen sie hier – in deiner eigenen Reihenfolge.' : 'Importiere eine Senderliste oder füge eigene Sender hinzu.'}</p>
        <button class="btn primary" data-act="import">${icon('download')} Liste importieren</button></div>`;
      hydrateIcons(grid);
      return;
    }
    const draggable = filter === 'Favoriten' && !query;
    grid.innerHTML = `<div class="grid-channels"></div>${draggable ? '<p class="muted" style="margin-top:18px">Tipp: Ziehe die Karten, um die Reihenfolge deiner Favoriten zu ändern.</p>' : ''}`;
    const channelsGrid = grid.firstElementChild;
    stopGrid = renderBatches(list.length, (from, to) => {
      channelsGrid.insertAdjacentHTML('beforeend', list.slice(from, to).map((c, i) => `
      <div class="card channel" data-id="${c.id}" ${draggable ? 'draggable="true"' : ''} tabindex="0">
        <button class="icon-btn fav-toggle ${c.favorite ? 'on' : ''}" data-fav title="Favorit">${icon(c.favorite ? 'heart-fill' : 'heart', 'icon-sm')}</button>
        <div class="logo">${logoHtml(c.name, c.logo)}</div>
        <span class="play-overlay">${icon('play')}</span>
        <div class="name">${esc(c.name)}</div>
        <div class="meta"><span class="num">${from + i + 1}</span>
          <span style="display:flex;gap:8px;align-items:center">${c.online === undefined ? '' : `<span class="status-dot ${c.online ? 'ok' : 'bad'}" title="${c.online ? 'erreichbar' : 'nicht erreichbar'}"></span>`}
          <span>${esc(c.group || '')}</span></span></div>
      </div>`).join(''));
      return channelsGrid.lastElementChild;
    }, 48);
    hydrateIcons(grid);
  }
  const refresh = () => { renderChips(); renderGrid(); };
  refresh();

  // --- Ereignisse
  view.querySelector('[data-q]').addEventListener('input', debounce((e) => { query = e.target.value.trim(); renderGrid(); }, 150));
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    filter = b.dataset.f;
    setLocal('tv.filter', filter);
    refresh();
  });

  view.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'add') return editChannel(null);
      if (act.dataset.act === 'import') return importDialog();
      if (act.dataset.act === 'check') return checkAll(act);
    }
    const card = e.target.closest('.channel');
    if (!card) return;
    const ch = channels.find((c) => c.id === card.dataset.id);
    if (e.target.closest('[data-fav]')) {
      ch.favorite = !ch.favorite;
      await api('/api/channels/' + ch.id, { method: 'PUT', body: { favorite: ch.favorite } });
      const b = e.target.closest('[data-fav]');
      b.classList.toggle('on', ch.favorite);
      setIcon(b, ch.favorite ? 'heart-fill' : 'heart');
      renderChips();
      toast(ch.favorite ? `„${ch.name}“ ist jetzt ein Lieblingssender` : `„${ch.name}“ aus Favoriten entfernt`);
      return;
    }
    const list = visible();
    openPlayer({ kind: 'tv', channels: list, index: list.findIndex((c) => c.id === ch.id) });
  });
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.channel')) e.target.click();
  });
  view.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.channel');
    if (!card) return;
    e.preventDefault();
    const ch = channels.find((c) => c.id === card.dataset.id);
    menu(e.clientX, e.clientY, [
      { label: 'Ansehen', icon: 'play', action: () => card.click() },
      { label: ch.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'heart', action: () => card.querySelector('[data-fav]').click() },
      { label: 'Bearbeiten', icon: 'edit', action: () => editChannel(ch) },
      ch.hidden ? { label: 'Wieder einblenden', icon: 'eye', action: async () => { await api('/api/channels/' + ch.id, { method: 'PUT', body: { hidden: false } }); ch.hidden = false; refresh(); } } : { label: 'Ausblenden', icon: 'eye', action: async () => { await api('/api/channels/' + ch.id, { method: 'PUT', body: { hidden: true } }); ch.hidden = true; refresh(); toast('Sender ausgeblendet – unter „Ausgeblendet“ wieder einblendbar'); } },
      '-',
      { label: 'Löschen', icon: 'trash', danger: true, action: () => removeChannel(ch) },
    ]);
  });

  // Ziehen & Ablegen für Favoriten-Reihenfolge
  let dragId = null;
  grid.addEventListener('dragstart', (e) => { const c = e.target.closest('.channel'); if (c) { dragId = c.dataset.id; c.style.opacity = '.4'; } });
  grid.addEventListener('dragend', (e) => { const c = e.target.closest('.channel'); if (c) c.style.opacity = ''; });
  grid.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const over = e.target.closest('.channel');
    const drag = grid.querySelector(`[data-id="${dragId}"]`);
    if (!over || over === drag) return;
    const r = over.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    over.parentNode.insertBefore(drag, after ? over.nextSibling : over);
  });
  grid.addEventListener('drop', async (e) => {
    if (!dragId) return;
    e.preventDefault();
    dragId = null;
    const favIds = [...grid.querySelectorAll('.channel')].map((c) => c.dataset.id);
    const moved = new Set(favIds);
    const rest = channels.filter(c => !moved.has(c.id)).sort((a, b) => a.order - b.order).map(c => c.id);
    const ids = [...favIds, ...rest];
    await api('/api/channels/reorder', { method: 'POST', body: { ids } });
    const byId = new Map(channels.map(c => [c.id, c]));
    ids.forEach((id, i) => { byId.get(id).order = i; });
    channels.sort((a, b) => a.order - b.order);
    renderGrid();
    toast('Reihenfolge gespeichert');
  });

  // --- Dialoge
  function editChannel(ch) {
    const groupsList = [...new Set(channels.map((c) => c.group).filter(Boolean))];
    const m = modal(`<h2>${ch ? 'Sender bearbeiten' : 'Sender hinzufügen'}</h2>
      <p class="sub">Trage die Adresse eines Live-Streams ein (z. B. eine .m3u8-Adresse).</p>
      <form class="form">
        <label class="field">Name<input class="input" name="name" required value="${esc(ch?.name || '')}"></label>
        <label class="field">Stream-Adresse<input class="input" name="url" required type="url" value="${esc(ch?.url || '')}" placeholder="https://…/index.m3u8"></label>
        <label class="field">Logo-Adresse (optional)<input class="input" name="logo" value="${esc(ch?.logo || '')}" placeholder="https://…/logo.png"></label>
        <label class="field">Gruppe<input class="input" name="group" list="tv-groups" value="${esc(ch?.group || 'Eigene Sender')}"><datalist id="tv-groups">${groupsList.map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
        <div class="actions">${ch?.hidden ? '<button type="button" class="btn" data-unhide>Wieder einblenden</button>' : ''}<button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${icon('check')} Speichern</button></div>
      </form>`);
    m.root.querySelector('[data-unhide]')?.addEventListener('click', async () => {
      await api('/api/channels/' + ch.id, { method: 'PUT', body: { hidden: false } }); ch.hidden = false; m.close(); refresh();
    });
    m.root.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      try {
        if (ch) Object.assign(ch, await api('/api/channels/' + ch.id, { method: 'PUT', body }));
        else channels.push(await api('/api/channels', { method: 'POST', body }));
        m.close(); refresh(); toast('Gespeichert');
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  async function removeChannel(ch) {
    if (!(await confirmDialog('Sender löschen?', `„${ch.name}“ wird aus deiner Senderliste entfernt.`, { ok: 'Löschen', danger: true }))) return;
    await api('/api/channels/' + ch.id, { method: 'DELETE' });
    channels = channels.filter((c) => c.id !== ch.id);
    refresh();
    toast('Sender gelöscht');
  }

  function importDialog() {
    const m = modal(`<h2>Senderliste importieren</h2>
      <p class="sub">Frei empfangbare Sender aus der offenen Sammlung <b>iptv-org</b>, eine eigene Adresse oder eine M3U-Datei. Doppelte Sender werden übersprungen.</p>
      <div class="genre-grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">${PRESETS.map((p, i) => {
        const g = [['#ff5e62', '#ff9966'], ['#f43f5e', '#fb923c'], ['#dc2626', '#f472b6'], ['#7c3aed', '#22d3ee'], ['#0ea5e9', '#6366f1'], ['#ec4899', '#a855f7'], ['#10b981', '#06b6d4'], ['#f59e0b', '#ef4444']][i];
        return `<button class="genre" style="--ga:${g[0]};--gb:${g[1]};height:76px;font-size:15px" data-preset="${i}">${esc(p.name)}<small style="position:absolute;top:10px;left:14px;font-size:11px;opacity:.85;font-family:Inter">ca. ${p.n} Einträge</small></button>`;
      }).join('')}</div>
      <form class="form">
        <label class="field">Eigene Listen-Adresse (M3U)<input class="input" name="url" type="url" placeholder="https://…/playlist.m3u"></label>
        <label class="field">… oder M3U-Datei<input class="input" name="file" type="file" accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl"></label>
        <label class="field">Gruppe für importierte Sender (optional)<input class="input" name="group" placeholder="z. B. Österreich – leer lassen für Gruppen aus der Liste"></label>
        <div class="actions"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${icon('download')} Importieren</button></div>
      </form>`, { wide: true });
    const doImport = async (body, label) => {
      const btns = m.root.querySelectorAll('button');
      btns.forEach((b) => (b.disabled = true));
      toast(`Importiere ${label} …`);
      try {
        const r = await api('/api/channels/import', { method: 'POST', body });
        channels = await api('/api/channels');
        m.close();
        filter = 'Alle'; setLocal('tv.filter', filter);
        refresh();
        toast(`${r.added} neue Sender importiert (${r.total - r.added} schon vorhanden)`);
      } catch (err) { toast(err.message, 'error'); btns.forEach((b) => (b.disabled = false)); }
    };
    m.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-preset]');
      if (!b) return;
      const p = PRESETS[+b.dataset.preset];
      const group = m.root.querySelector('[name=group]').value.trim();
      doImport({ url: p.url, group: group || undefined }, p.name);
    });
    m.root.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const file = f.get('file');
      const group = f.get('group').trim() || undefined;
      if (file && file.size) doImport({ text: await file.text(), group }, file.name);
      else if (f.get('url')) doImport({ url: f.get('url'), group }, 'Liste');
      else toast('Bitte eine Adresse oder Datei angeben', 'error');
    });
  }

  async function checkAll(btn) {
    btn.disabled = true;
    const label = btn.innerHTML;
    btn.innerHTML = `${icon('refresh')} Prüfe ${channels.length} Sender …`;
    try {
      const res = await api('/api/channels/check', { method: 'POST', body: {} });
      channels.forEach((c) => { if (c.id in res) c.online = res[c.id]; });
      const off = Object.values(res).filter((v) => !v).length;
      toast(off ? `${off} von ${channels.length} Sendern antworten gerade nicht` : 'Alle Sender sind erreichbar');
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    btn.disabled = false;
    btn.innerHTML = label;
  }
  return () => stopGrid?.();
}
