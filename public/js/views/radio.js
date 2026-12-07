// Radio: Sender entdecken (radio-browser.info), Favoriten, zuletzt gehört, eigene Sender
import { api, esc, icon, toast, modal, confirmDialog, menu, menuAt, debounce, hydrateIcons, colorsFor, initials, setIcon } from '../ui.js';
import { playStation, currentStation, radioState, toggleFav, isFav, refreshFavs, stopRadio, getAnalyser } from '../radio-player.js';
import { Visualizer, VIZ_STYLES } from '../visualizer.js';
import { store, local, setLocal, saveSettings } from '../store.js';

const GENRES = [
  ['Pop', 'pop', '#ec4899', '#8b5cf6'], ['Rock', 'rock', '#ef4444', '#f97316'], ['Elektronisch', 'electronic', '#06b6d4', '#6366f1'],
  ['Hip-Hop', 'hip hop', '#f59e0b', '#ef4444'], ['Jazz', 'jazz', '#a855f7', '#0ea5e9'], ['Klassik', 'classical', '#14b8a6', '#84cc16'],
  ['Schlager', 'schlager', '#f43f5e', '#fbbf24'], ['Nachrichten', 'news', '#3b82f6', '#22d3ee'], ['Chillout', 'chillout', '#10b981', '#3b82f6'],
  ['80er', '80s', '#d946ef', '#f97316'], ['90er', '90s', '#8b5cf6', '#ec4899'], ['Oldies', 'oldies', '#eab308', '#a16207'],
  ['Metal', 'metal', '#52525b', '#dc2626'], ['Lounge', 'lounge', '#0d9488', '#a78bfa'], ['Country', 'country', '#ca8a04', '#ea580c'], ['Kinder', 'kids', '#22c55e', '#facc15'],
];
const COUNTRIES = [['DE', 'Deutschland'], ['AT', 'Österreich'], ['CH', 'Schweiz'], ['', 'Weltweit'], ['GB', 'Großbritannien'], ['US', 'USA'], ['FR', 'Frankreich'], ['IT', 'Italien'], ['ES', 'Spanien'], ['NL', 'Niederlande'], ['TR', 'Türkei'], ['PL', 'Polen'], ['GR', 'Griechenland']];

export async function render(view) {
  let tab = local('radio.tab', 'discover');
  let country = store.settings?.radioCountry ?? 'DE';
  let genre = '';
  let query = '';
  let offset = 0;
  let results = [];
  let saved = [];
  let recent = [];

  view.innerHTML = `<div class="page" style="--c1:var(--radio-1);--c2:var(--radio-2)">
    <header class="page-head">
      <div><h1><span class="grad">Radio</span></h1><p>Sender aus aller Welt – live, mit Titelanzeige und Klang-Visualisierung.</p></div>
      <div class="head-actions">
        <div class="tabs" data-tabs><button data-tab="discover">Entdecken</button><button data-tab="favs">Favoriten</button><button data-tab="recent">Zuletzt gehört</button></div>
        <button class="btn primary" data-act="add">${icon('plus')} Eigener Sender</button>
      </div>
    </header>
    <section class="radio-hero" data-hero></section>
    <div data-body></div>
  </div>`;
  const body = view.querySelector('[data-body]');
  const hero = view.querySelector('[data-hero]');

  // Kopfbereich: Visualisierung im Hintergrund (bleibt bestehen), Inhalt wird bei Änderungen neu gezeichnet
  let vizStyle = local('radio.viz', 'neon');
  hero.innerHTML = `<canvas class="hero-viz" aria-hidden="true"></canvas><div class="rh-content"></div>
    <div class="rh-viz-pick" hidden><select data-viz data-tip="Art der Klang-Visualisierung">${VIZ_STYLES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>`;
  const heroContent = hero.querySelector('.rh-content');
  const vizSel = hero.querySelector('[data-viz]');
  vizSel.value = vizStyle;
  vizSel.addEventListener('change', () => { vizStyle = vizSel.value; setLocal('radio.viz', vizStyle); });

  function renderHero() {
    const s = currentStation();
    const [a, b] = colorsFor(s?.name || 'Medina');
    heroContent.innerHTML = s ? `
      <div class="vinyl ${radioState.playing ? 'playing' : ''}">${s.favicon ? `<img src="${esc(s.favicon)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>
      <div style="flex:1;min-width:0"><div class="rb-live"><span class="dot"></span>${radioState.playing ? 'JETZT LÄUFT' : 'PAUSIERT'}</div>
        <h2>${esc(s.name)}</h2><p>${radioState.title ? '♪ ' + esc(radioState.title) : esc((s.tags || []).join(' · ') || s.country || '')}</p></div>
      <button class="play-btn big" data-hero-play>${icon(radioState.playing ? 'pause' : 'play')}</button>`
      : `<div class="vinyl" style="background:repeating-radial-gradient(circle,#111 0 2px,#1c1c1c 2px 4px)"></div>
      <div><h2>Was möchtest du hören?</h2><p>Wähle ein Genre, suche nach einem Sender oder starte einen deiner Favoriten.</p></div>`;
    hero.style.background = s ? `linear-gradient(120deg, ${a}55, ${b}33)` : '';
    hero.classList.toggle('has-station', !!s);
    hero.querySelector('.rh-viz-pick').hidden = !s;
    hydrateIcons(heroContent);
    heroContent.querySelector('[data-hero-play]')?.addEventListener('click', () => document.getElementById('rb-play').click());
  }

  // Zeichenschleife für die Visualisierung
  const viz = new Visualizer();
  const canvas = hero.querySelector('.hero-viz');
  const g2 = canvas.getContext('2d');
  let freqArr = null, waveArr = null, vizRaf = 0;
  const vizLoop = (now) => {
    vizRaf = requestAnimationFrame(vizLoop);
    if (document.hidden || !currentStation()) { if (canvas.width) g2.clearRect(0, 0, canvas.width, canvas.height); return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(canvas.clientWidth * dpr), chh = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== cw || canvas.height !== chh) { canvas.width = cw; canvas.height = chh; }
    const an = getAnalyser();
    let data = null;
    if (an && radioState.playing) {
      if (!freqArr || freqArr.length !== an.analyser.frequencyBinCount) { freqArr = new Uint8Array(an.analyser.frequencyBinCount); waveArr = new Uint8Array(an.analyser.fftSize); }
      an.analyser.getByteFrequencyData(freqArr);
      an.analyser.getByteTimeDomainData(waveArr);
      data = { freq: freqArr, wave: waveArr };
    }
    const cs = getComputedStyle(document.documentElement);
    const colors = [cs.getPropertyValue('--radio-1').trim() || '#7f5cff', cs.getPropertyValue('--radio-2').trim() || '#19e3ff'];
    const vinyl = heroContent.querySelector('.vinyl');
    let opts = {};
    if (vinyl) {
      const hr = hero.getBoundingClientRect(), vr = vinyl.getBoundingClientRect();
      opts = { cx: (vr.left - hr.left + vr.width / 2) * dpr, cy: (vr.top - hr.top + vr.height / 2) * dpr, r: (vr.width / 2 + 4) * dpr };
    }
    g2.setTransform(1, 0, 0, 1, 0, 0);
    viz.draw(vizStyle, g2, canvas.width, canvas.height, data, colors, now / 1000, opts);
  };
  vizRaf = requestAnimationFrame(vizLoop);

  function stationCard(s, i) {
    const [a, b] = colorsFor(s.name);
    const playing = currentStation() && (currentStation().uuid ? currentStation().uuid === s.uuid : currentStation().url === s.url);
    const fav = isFav(s);
    // vollständige Angaben als Tooltip (Name wird in der Karte oft abgeschnitten)
    const tipLines = [s.name, [s.country || s.countrycode, s.language].filter(Boolean).join(' · '), (s.tags || []).join(' · '),
      [s.codec, s.bitrate ? `${s.bitrate} kbit/s` : ''].filter(Boolean).join(' · ')].filter((l) => l && l.trim());
    return `<div class="card station ${playing ? 'playing' : ''}" data-i="${i}" style="--i:${i}" tabindex="0" data-tip="${esc(tipLines.join('\n'))}">
      <div class="cover" style="--fa:${a};--fb:${b}">
        ${s.favicon ? `<img src="${esc(s.favicon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=letter>${esc(initials(s.name))}</span>'">` : `<span class="letter">${esc(initials(s.name))}</span>`}
        <div class="bars">${[0, 1, 2, 3].map((k) => `<span style="--i:${k};height:${30 + k * 15}%"></span>`).join('')}</div>
      </div>
      <div class="info"><div class="name">${esc(s.name)}</div>
        <div class="tags">${esc([s.countrycode || s.country, ...(s.tags || []).slice(0, 3)].filter(Boolean).join(' · '))}${s.bitrate ? ` · ${s.bitrate} kbit/s` : ''}</div></div>
      <div class="actions">
        <button class="icon-btn ${fav ? 'on' : ''}" data-fav title="Favorit">${icon(fav ? 'heart-fill' : 'heart', 'icon-sm')}</button>
        <button class="icon-btn" data-more title="Mehr">${icon('more', 'icon-sm')}</button>
      </div></div>`;
  }

  let currentList = [];
  function renderList(list, { more = false, emptyHtml = '' } = {}) {
    currentList = list;
    const html = list.length ? `<div class="grid-stations stagger">${list.map(stationCard).join('')}</div>
      ${more ? `<div style="text-align:center;margin-top:24px"><button class="btn" data-more-results>${icon('chevron-down')} Mehr Sender laden</button></div>` : ''}` : emptyHtml;
    return html;
  }

  async function renderDiscover(append = false) {
    if (!append) {
      body.innerHTML = `<div class="toolbar">
          <label class="search" style="flex:1;max-width:460px">${icon('search')}<input class="input" type="search" placeholder="Sender, Stadt oder Stil suchen …" data-q value="${esc(query)}"></label>
          <select data-country>${COUNTRIES.map(([c, n]) => `<option value="${c}" ${c === country ? 'selected' : ''}>${n}</option>`).join('')}</select>
        </div>
        <div class="genre-grid stagger">${GENRES.map(([n, t, a, b], i) => `<button class="genre ${genre === t ? 'active' : ''}" data-genre="${esc(t)}" style="--ga:${a};--gb:${b};--i:${i}">${esc(n)}</button>`).join('')}</div>
        <div class="section-head"><h2><span class="bar"></span><span data-title></span></h2></div>
        <div data-results><div class="grid-stations">${Array.from({ length: 12 }, () => '<div class="skeleton" style="height:88px"></div>').join('')}</div></div>`;
      hydrateIcons(body);
      body.querySelector('[data-q]').addEventListener('input', debounce((e) => { query = e.target.value.trim(); offset = 0; loadResults(); }, 400));
      body.querySelector('[data-country]').addEventListener('change', (e) => {
        country = e.target.value; offset = 0; loadResults();
        saveSettings({ radioCountry: country }).catch(() => {});
      });
    }
    await loadResults(append);
  }

  async function loadResults(append = false) {
    const box = body.querySelector('[data-results]');
    const title = body.querySelector('[data-title]');
    const cName = (COUNTRIES.find(([c]) => c === country) || [, 'Weltweit'])[1];
    const gName = (GENRES.find((g) => g[1] === genre) || [''])[0];
    title.textContent = query ? `Suche: „${query}“` : `${gName ? gName + ' – ' : 'Beliebt – '}${cName}`;
    const p = new URLSearchParams({ limit: '60', offset: String(offset) });
    if (country) p.set('country', country);
    if (genre) p.set('tag', genre);
    if (query) p.set('name', query);
    try {
      const list = await api('/api/radio/browse?' + p);
      results = append ? [...results, ...list] : list;
      box.innerHTML = renderList(results, {
        more: list.length === 60,
        emptyHtml: `<div class="empty-state"><div class="ei">${icon('radio')}</div><h3>Keine Sender gefunden</h3><p>Versuche einen anderen Suchbegriff, ein anderes Land oder Genre.</p></div>`,
      });
      hydrateIcons(box);
    } catch (e) {
      box.innerHTML = `<div class="empty-state"><div class="ei">${icon('wifi')}</div><h3>Radioverzeichnis nicht erreichbar</h3><p>${esc(e.message)}</p><button class="btn primary" data-retry>Erneut versuchen</button></div>`;
      hydrateIcons(box);
      box.querySelector('[data-retry]').onclick = () => loadResults();
    }
  }

  async function renderFavs() {
    saved = await api('/api/radio/stations');
    const favs = saved.filter((s) => s.favorite);
    body.innerHTML = renderList(favs, {
      emptyHtml: `<div class="empty-state"><div class="ei">${icon('heart')}</div><h3>Noch keine Favoriten</h3><p>Tippe bei einem Sender auf das Herz, dann landet er hier – und auf deiner Startseite.</p><button class="btn primary" data-tab="discover">${icon('search')} Sender entdecken</button></div>`,
    });
    hydrateIcons(body);
  }
  async function renderRecent() {
    const h = await api('/api/home');
    recent = h.recentStations;
    body.innerHTML = renderList(recent, {
      emptyHtml: `<div class="empty-state"><div class="ei">${icon('clock')}</div><h3>Noch nichts gehört</h3><p>Hier erscheinen die Sender, die du zuletzt gehört hast.</p></div>`,
    });
    hydrateIcons(body);
  }

  function showTab(t) {
    tab = t;
    setLocal('radio.tab', t);
    view.querySelectorAll('[data-tabs] button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    if (t === 'discover') renderDiscover();
    else if (t === 'favs') renderFavs();
    else renderRecent();
  }

  renderHero();
  await refreshFavs();
  showTab(tab);

  // --- Ereignisse
  view.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) return showTab(tb.dataset.tab);
    if (e.target.closest('[data-act="add"]')) return editStation(null);
    const g = e.target.closest('[data-genre]');
    if (g) {
      genre = genre === g.dataset.genre ? '' : g.dataset.genre;
      offset = 0;
      body.querySelectorAll('[data-genre]').forEach((x) => x.classList.toggle('active', x.dataset.genre === genre));
      return loadResults();
    }
    if (e.target.closest('[data-more-results]')) { offset += 60; return loadResults(true); }
    const card = e.target.closest('.station');
    if (!card) return;
    const s = currentList[+card.dataset.i];
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      try {
        const on = await toggleFav(s);
        favBtn.classList.toggle('on', on);
        setIcon(favBtn, on ? 'heart-fill' : 'heart');
        if (tab === 'favs' && !on) renderFavs();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const more = e.target.closest('[data-more]');
    if (more) return stationMenu(s, (items) => menuAt(more, items));
    const cs = currentStation();
    if (cs && (cs.uuid ? cs.uuid === s.uuid : cs.url === s.url)) document.getElementById('rb-play').click();
    else playStation(s);
  });
  view.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.station');
    if (!card) return;
    e.preventDefault();
    stationMenu(currentList[+card.dataset.i], (items) => menu(e.clientX, e.clientY, items));
  });
  view.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.station')) e.target.click(); });

  function stationMenu(s, show) {
    const savedEntry = () => saved.find((x) => (s.uuid && x.uuid === s.uuid) || x.url === s.url) || (s.id ? s : null);
    const items = [
      { label: 'Abspielen', icon: 'play', action: () => playStation(s) },
      { label: isFav(s) ? 'Aus Favoriten entfernen' : 'Zu Favoriten', icon: 'heart', action: async () => { await toggleFav(s); showTab(tab); } },
    ];
    if (s.homepage) items.push({ label: 'Webseite des Senders', icon: 'globe', action: () => window.open(s.homepage, '_blank', 'noopener') });
    items.push({ label: 'Stream-Adresse kopieren', icon: 'external', action: () => navigator.clipboard.writeText(s.url).then(() => toast('Adresse kopiert')) });
    if (tab === 'favs' && savedEntry()) {
      items.push('-', { label: 'Bearbeiten', icon: 'edit', action: () => editStation(savedEntry()) });
      items.push({ label: 'Entfernen', icon: 'trash', danger: true, action: async () => {
        if (!(await confirmDialog('Sender entfernen?', `„${s.name}“ wird aus deinen Sendern entfernt.`, { ok: 'Entfernen', danger: true }))) return;
        await api('/api/radio/stations/' + savedEntry().id, { method: 'DELETE' });
        if (currentStation()?.url === s.url) stopRadio();
        await refreshFavs(); renderFavs();
      } });
    }
    show(items);
  }

  function editStation(s) {
    const m = modal(`<h2>${s ? 'Sender bearbeiten' : 'Eigenen Sender hinzufügen'}</h2>
      <p class="sub">Trage die Stream-Adresse ein (MP3, AAC, M3U8 oder PLS).</p>
      <form class="form">
        <label class="field">Name<input class="input" name="name" required value="${esc(s?.name || '')}"></label>
        <label class="field">Stream-Adresse<input class="input" name="url" type="url" required value="${esc(s?.url || '')}" placeholder="https://…/stream.mp3"></label>
        <label class="field">Logo-Adresse (optional)<input class="input" name="favicon" value="${esc(s?.favicon || '')}"></label>
        <label class="field">Stichworte (mit Komma getrennt)<input class="input" name="tags" value="${esc((s?.tags || []).join(', '))}" placeholder="pop, regional"></label>
        <div class="actions"><button type="button" class="btn" data-test>${icon('play')} Probehören</button><span style="flex:1"></span><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">${icon('check')} Speichern</button></div>
      </form>`);
    const read = () => {
      const f = Object.fromEntries(new FormData(m.root.querySelector('form')));
      f.tags = f.tags.split(',').map((t) => t.trim()).filter(Boolean);
      return f;
    };
    m.root.querySelector('[data-test]').addEventListener('click', () => {
      const f = read();
      if (!/^https?:\/\//.test(f.url)) return toast('Bitte eine gültige Adresse eingeben', 'error');
      playStation({ ...f, name: f.name || 'Test' });
    });
    m.root.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const f = read();
        if (s) await api('/api/radio/stations/' + s.id, { method: 'PUT', body: f });
        else await api('/api/radio/stations', { method: 'POST', body: { ...f, favorite: true } });
        m.close(); await refreshFavs(); showTab('favs'); toast('Sender gespeichert');
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  // Wiedergabe-Änderungen widerspiegeln
  const onChange = () => {
    renderHero();
    const cs = currentStation();
    view.querySelectorAll('.station').forEach((c) => {
      const s = currentList[+c.dataset.i];
      c.classList.toggle('playing', !!(cs && s && (cs.uuid ? cs.uuid === s.uuid : cs.url === s.url)));
    });
  };
  window.addEventListener('radio:change', onChange);
  return () => { window.removeEventListener('radio:change', onChange); cancelAnimationFrame(vizRaf); };
}
