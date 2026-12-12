// Einstellungen: Farbwelt, Animationen, Bibliotheksordner, Senderliste, Tastenkürzel
import { api, esc, icon, toast, confirmDialog, pickFolder, hydrateIcons } from '../ui.js';
import { store, saveSettings, local, setLocal } from '../store.js';
import { mountPanorama } from '../panorama.js';
import { applySettings } from '../main.js';
import { xmasCountdownValue } from '../festive.js';
import { setMode, isCollapsed, setCollapsed, currentZoom, setZoom } from '../controls.js';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const pad2 = (n) => String(n).padStart(2, '0');
const bpmOptions = (cur) => { const v = new Set([...Array.from({ length: 71 }, (_, i) => 60 + i * 2), cur]); return [...v].sort((a, b) => a - b).map((b) => `<option value="${b}" ${b === cur ? 'selected' : ''}>${b} BPM</option>`).join(''); };
const STROBE_MODES = [['strong', 'Auf starken Beats'], ['b1', 'Jeder Schlag'], ['b2', 'Jeder 2. Schlag'], ['b4', 'Jeder 4. Schlag'], ['free', 'Eigene Geschwindigkeit']];
const strobeRow = (p) => {
  const mode = p.strobeMode || 'strong', hz = p.strobeHz || 4;
  return `<div class="setting-row party-strobe"><div>Blitz-Rhythmus<small>Im Takt der Musik oder in eigener Geschwindigkeit · schnelles Blitzen kann für manche Menschen unangenehm sein</small></div>
    <div class="party-bpm-ctl"><select data-strobe-mode aria-label="Blitz-Rhythmus" style="width:226px">${STROBE_MODES.map(([k, n]) => `<option value="${k}" ${k === mode ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span data-strobe-hz-wrap ${mode === 'free' ? '' : 'hidden'}><select data-strobe-hz aria-label="Blitze pro Sekunde" style="width:178px">${[1, 2, 3, 4, 5, 6, 8, 10].map((h) => `<option value="${h}" ${h === hz ? 'selected' : ''}>${h}× pro Sekunde</option>`).join('')}</select></span></div></div>`;
};
const PARTY_FX = [['ball', 'Discokugel', 'Drehende Spiegelkugel mit Lichtpunkten'], ['laser', 'Laser-Show', 'Farbige Laserfächer im Takt'], ['beams', 'Scheinwerfer', 'Schwenkende Lichtkegel'], ['strobe', 'Stroboskop-Blitze', 'Kurze Lichtblitze – Rhythmus darunter wählbar'], ['floor', 'Tanzfläche', 'Leuchtende Tanzfläche unten'], ['fog', 'Bühnennebel', 'Wabernder Nebel'], ['dj', 'DJ-Pult', 'Lautsprecher und Plattenspieler in der Seitenleiste']];

const THEMES = [
  ['aurora', 'Aurora', 'linear-gradient(135deg,#6d28d9,#0891b2,#db2777)'],
  ['sunset', 'Sonnenuntergang', 'linear-gradient(135deg,#be123c,#ea580c,#ca8a04)'],
  ['ozean', 'Ozean', 'linear-gradient(135deg,#0e7490,#047857,#1d4ed8)'],
  ['mitternacht', 'Mitternacht', 'linear-gradient(135deg,#0c0c11,#312e81,#172554)'],
  ['graphit', 'Graphit', 'linear-gradient(135deg,#10141a,#334155 55%,#5eead4)'],
  ['weihnachten', 'Weihnachten', 'linear-gradient(135deg,#7f1d1d,#14532d 55%,#a16207)'],
  ['silvester', 'Silvester', 'linear-gradient(135deg,#1e1b4b,#701a75 50%,#a16207)'],
  ['party', 'Party', 'linear-gradient(135deg,#ff2bd6,#6b21a8 45%,#0891b2 75%,#b6ff2b)'],
];

export async function render(view, _params, signal) {
  const st = await api('/api/state', { signal });
  if (signal?.aborted) return;
  store.settings = st.settings;
  const s = store.settings;

  const xcdRaw = xmasCountdownValue(true);
  const xcd = { on: xcdRaw.on, date: xcdRaw.value.slice(0, 10), time: xcdRaw.value.slice(11, 16) };
  view.innerHTML = `<div class="page settings-page">
    <header class="page-head"><div><h1><span class="grad">Einstellungen</span></h1><p>Gestalte Medina nach deinem Geschmack und lege fest, wo deine Medien liegen.</p></div></header>
    <div class="settings-grid">
      <section class="panel">
        <h3>${icon('sparkles')} Farbwelt</h3><p>Die Farben von Hintergrund und Akzenten.</p>
        <div class="theme-grid">${THEMES.map(([id, n, g]) => `<button aria-pressed="${s.theme === id}" class="theme-opt ${s.theme === id ? 'active' : ''}" data-theme="${id}"><span class="sw" style="background:${g}"></span>${n}</button>`).join('')}</div>
        <div class="setting-row xmas-row" data-xmas-row style="margin-top:16px;border-top:1px solid var(--stroke)" ${s.theme === 'weihnachten' ? '' : 'hidden'}>
          <div>Weihnachts-Countdown<small>Bis wann der Countdown läuft – dann kommt die Bescherung</small></div>
          <div class="xmas-cd">
            <span class="xcd-grp"><select data-xcd="day" aria-label="Tag" style="width:82px">${Array.from({ length: 31 }, (_, i) => `<option value="${pad2(i + 1)}" ${+xcd.date.slice(8, 10) === i + 1 ? 'selected' : ''}>${i + 1}.</option>`).join('')}</select>
            <select data-xcd="month" aria-label="Monat" style="width:132px">${MONTHS.map((m, i) => `<option value="${pad2(i + 1)}" ${+xcd.date.slice(5, 7) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></span>
            <span class="xcd-grp"><select data-xcd="hour" aria-label="Stunde" style="width:106px">${Array.from({ length: 24 }, (_, i) => `<option value="${pad2(i)}" ${+xcd.time.slice(0, 2) === i ? 'selected' : ''}>${pad2(i)} Uhr</option>`).join('')}</select>
            <select data-xcd="min" aria-label="Minute" style="width:84px">${Array.from({ length: 12 }, (_, i) => i * 5).map((m) => `<option value="${pad2(m)}" ${+xcd.time.slice(3, 5) === m ? 'selected' : ''}>:${pad2(m)}</option>`).join('')}</select></span>
            <label class="switch" title="Countdown anzeigen"><input type="checkbox" data-xcd-on ${xcd.on ? 'checked' : ''}><span></span></label>
          </div>
        </div>
        <div class="party-row" data-party-row ${s.theme === 'party' ? '' : 'hidden'}>
          <div class="party-head">Party-Effekte<small>Einzeln an- und abschalten · Party-Bühne über den Knopf oben rechts</small></div>
          <div class="setting-row party-bpm"><div>Eigener Takt<small>Gilt, wenn keine Musik läuft · Bei Musik kommt das Tempo aus der Datei, bei Radio wird es gemessen</small></div>
            <div class="party-bpm-ctl"><select data-party-bpm aria-label="Eigener Takt" style="width:132px">${bpmOptions(s.party?.bpm || 124)}</select>
            <button class="btn small" data-tap title="Mindestens 3-mal im Rhythmus klicken">${icon('music', 'icon-sm')} Takt tippen</button></div></div>
          ${PARTY_FX.map(([k, n, d]) => `<div class="setting-row"><div>${n}<small>${d}</small></div><label class="switch"><input type="checkbox" data-party="${k}" ${s.party?.[k] === false ? '' : 'checked'}><span></span></label></div>${k === 'strobe' ? strobeRow(s.party || {}) : ''}`).join('')}
        </div>
        <div class="setting-row tv-only" style="margin-top:16px;border-top:1px solid var(--stroke)">
          <div>Effekte auf diesem Gerät<small>Nur am Fernseher: „Flüssig“ zeichnet die Effekte sparsamer, damit nichts ruckelt</small></div>
          <select data-perf aria-label="Effekte auf diesem Gerät" style="width:230px"><option value="lite">Flüssig (für Fernseher)</option><option value="full">Volle Qualität</option></select>
        </div>
        <div class="setting-row" data-wrap-row style="margin-top:16px;border-top:1px solid var(--stroke)">
          <div>Darstellung<small>Helles oder dunkles Design – auch über den Knopf oben rechts</small></div>
          <div class="tabs" data-modes>
            <button data-mode-opt="light">${icon('sun', 'icon-sm')} Hell</button>
            <button data-mode-opt="dark">${icon('moon', 'icon-sm')} Dunkel</button>
            <button data-mode-opt="system">${icon('monitor', 'icon-sm')} System</button>
          </div>
        </div>
        <div class="setting-row scene-setting">
          <div>Startbild<small>Panorama auf diesem Gerät</small></div>
          <div class="panoramas" role="group" aria-label="Startbild"></div>
        </div>
        <div class="setting-row" data-pc-only data-zoom-row>
          <div>Ansichtsgröße<small>Alles gleichmäßig größer oder kleiner · Strg + Plus / Minus / 0</small></div>
          <div class="tabs" data-zooms></div>
        </div>
        <div class="setting-row">
          <div>Seitenleiste eingeklappt<small>Nur Symbole zeigen · Strg+B</small></div>
          <label class="switch"><input type="checkbox" data-side ${isCollapsed() ? 'checked' : ''}><span></span></label>
        </div>
        <div class="setting-row">
          <div>Animationen<small>Bewegter Hintergrund, Übergänge und Effekte</small></div>
          <label class="switch"><input type="checkbox" data-anim ${s.animations !== false ? 'checked' : ''}><span></span></label>
        </div>
      </section>

      <div class="settings-more">
      <section class="panel" data-pc-only style="--c1:var(--video-1);--c2:var(--video-2)">
        <h3>${icon('film')} Ordner für Filme &amp; Videos</h3><p>Medina durchsucht diese Ordner samt Unterordnern.</p>
        <div class="folder-list" data-folders="videoFolders"></div>
        <div class="folder-actions"><button class="btn" data-add="videoFolders">${icon('plus')} Ordner hinzufügen</button>
        <button class="btn" data-scan="videos">${icon('refresh')} Neu einlesen</button></div>
        <p class="muted" style="font-size:13px;margin:12px 0 0">${st.counts.videos} Videos in der Bibliothek</p>
        <div class="setting-row" style="margin-top:14px;border-top:1px solid var(--stroke)" data-plex></div>
      </section>

      <section class="panel" data-pc-only style="--c1:var(--music-1);--c2:var(--music-2)">
        <h3>${icon('music')} Ordner für Musik</h3><p>Titel, Interpret und Album werden aus den Dateien gelesen, sonst aus dem Dateinamen („Interpret - Titel“).</p>
        <div class="folder-list" data-folders="musicFolders"></div>
        <div class="folder-actions"><button class="btn" data-add="musicFolders">${icon('plus')} Ordner hinzufügen</button>
        <button class="btn" data-scan="music">${icon('refresh')} Neu einlesen</button></div>
        <p class="muted" style="font-size:13px;margin:12px 0 0">${st.counts.tracks || 0} Musiktitel in der Bibliothek</p>
      </section>

      <section class="panel" data-pc-only style="--c1:var(--photo-1);--c2:var(--photo-2)">
        <h3>${icon('image')} Ordner für Fotos</h3><p>Fotos werden nach Aufnahmedatum sortiert (aus den Bilddaten, sonst Dateidatum).</p>
        <div class="folder-list" data-folders="photoFolders"></div>
        <div class="folder-actions"><button class="btn" data-add="photoFolders">${icon('plus')} Ordner hinzufügen</button>
        <button class="btn" data-scan="photos">${icon('refresh')} Neu einlesen</button></div>
        <p class="muted" style="font-size:13px;margin:12px 0 0">${st.counts.photos} Fotos in der Bibliothek</p>
      </section>

      <section class="panel" data-pc-only data-remote-panel style="--c1:var(--accent-2);--c2:var(--accent-1)">
        <h3>${icon('monitor')} Fernseher</h3><p>Medina auf dem Fernseher (z. B. Samsung-TV) im Browser öffnen – über dein Heimnetz.</p>
        <div class="setting-row"><div>Im Heimnetz freigeben<small>Andere Geräte brauchen einmalig die PIN</small></div>
          <label class="switch"><input type="checkbox" data-remote-on><span></span></label></div>
        <div data-remote-info></div>
      </section>
      <section class="panel" data-pc-only style="--c1:var(--tv-1);--c2:var(--tv-2)">
        <h3>${icon('tv')} Fernsehen</h3><p>${st.counts.channels} Sender in deiner Liste.</p>
        <div class="setting-row"><div>Senderliste zurücksetzen<small>Stellt die mitgelieferten öffentlich-rechtlichen Sender wieder her. Eigene und importierte Sender werden entfernt.</small></div>
          <button class="btn danger small" data-reset-tv>Zurücksetzen</button></div>
      </section>

      <section class="panel">
        <h3>${icon('info')} Tastenkürzel</h3><p>Im Fernseh- und Videoplayer:</p>
        <div class="setting-row"><span>Wiedergabe / Pause</span><span class="kbd">Leertaste</span></div>
        <div class="setting-row"><span>Sender wechseln</span><span><span class="kbd">↑</span> <span class="kbd">↓</span></span></div>
        <div class="setting-row"><span>Kanal direkt wählen</span><span class="kbd">0–9</span></div>
        <div class="setting-row"><span>Senderliste</span><span class="kbd">L</span></div>
        <div class="setting-row"><span>Spulen (Videos)</span><span><span class="kbd">←</span> <span class="kbd">→</span></span></div>
        <div class="setting-row"><span>Vollbild / Stumm</span><span><span class="kbd">F</span> <span class="kbd">M</span></span></div>
        <div class="setting-row"><span>Fotos: Favorit / Drehen / Infos</span><span><span class="kbd">F</span> <span class="kbd">R</span> <span class="kbd">I</span></span></div>
        <div class="setting-row"><span>Schließen</span><span class="kbd">Esc</span></div>
        <div class="setting-row"><span>Seitenleiste ein-/ausklappen</span><span class="kbd">Strg+B</span></div>
        <div class="setting-row"><span>App im Vollbild</span><span class="kbd">F11</span></div>
      </section>

      <section class="panel">
        <h3>${icon('folder')} Über Medina</h3>
        <p>Version 1.0 · Deine Daten bleiben auf diesem Rechner.</p>
        <div class="setting-row"><span>Einstellungen &amp; Bibliothek</span><span class="muted">~/.config/medina</span></div>
        <div class="setting-row"><span>Vorschaubilder</span><span class="muted">~/.cache/medina</span></div>
        <div class="setting-row"><span>TV-Senderlisten</span><span class="muted">iptv-org</span></div>
        <div class="setting-row"><span>Radioverzeichnis</span><span class="muted">radio-browser.info</span></div>
      </section>
      </div>
    </div></div>`;

  mountPanorama(view);
  const markMode = () => view.querySelectorAll('[data-mode-opt]').forEach((b) => b.classList.toggle('active', b.dataset.modeOpt === (store.settings.mode || 'dark')));
  markMode();
  const onMode = () => markMode();
  window.addEventListener('mode:change', onMode);
  view.querySelector('[data-side]').addEventListener('change', (e) => setCollapsed(e.target.checked));
  const onSide = (e) => { view.querySelector('[data-side]').checked = e.detail; };
  window.addEventListener('sidebar:change', onSide);

  const renderFolders = () => {
    for (const key of ['videoFolders', 'musicFolders', 'photoFolders']) {
      const box = view.querySelector(`[data-folders="${key}"]`);
      const list = store.settings[key] || [];
      box.innerHTML = list.length ? list.map((f, i) => `<div class="folder-item">${icon('folder')}<span title="${esc(f)}">${esc(f)}</span>
        <button class="icon-btn" style="width:32px;height:32px" data-remove="${key}" data-i="${i}" title="Entfernen">${icon('x', 'icon-sm')}</button></div>`).join('')
        : '<div class="muted" style="font-size:14px">Noch kein Ordner festgelegt</div>';
      hydrateIcons(box);
    }
  };
  renderFolders();
  // Ansichtsgröße: feste Stufen wie in Sendma; ein per Strg +/- gewählter Zwischenwert erscheint zusätzlich
  const drawZoom = () => {
    const cur = currentZoom();
    const opts = [0.8, 0.9, 1, 1.1, 1.2];
    const list = opts.some((v) => Math.abs(cur - v) < 0.001) ? opts : [...opts, cur].sort((a, b) => a - b);
    view.querySelector('[data-zooms]').innerHTML = list.map((v) => `<button data-zoom-opt="${v}" class="${Math.abs(cur - v) < 0.001 ? 'active' : ''}">${Math.round(v * 100)} %</button>`).join('');
  };
  drawZoom();
  addEventListener('zoom:change', drawZoom);

  view.addEventListener('click', async (e) => {
    const mo = e.target.closest('[data-mode-opt]');
    if (mo) { await setMode(mo.dataset.modeOpt); markMode(); return; }
    const zo = e.target.closest('[data-zoom-opt]');
    if (zo) { setZoom(Number(zo.dataset.zoomOpt)); return; }
    const th = e.target.closest('.theme-opt[data-theme]');
    if (th) {
      await saveSettings({ theme: th.dataset.theme });
      applySettings();
      mountPanorama(view);
      view.querySelectorAll('.theme-opt').forEach((o) => {
        o.classList.toggle('active', o === th);
        o.setAttribute('aria-pressed', String(o === th));
      });
      view.querySelector('[data-xmas-row]').hidden = th.dataset.theme !== 'weihnachten';
      view.querySelector('[data-party-row]').hidden = th.dataset.theme !== 'party';
      return;
    }
    const add = e.target.closest('[data-add]');
    if (add) {
      const key = add.dataset.add;
      const folder = await pickFolder(store.settings[key]?.[0] || st.home);
      if (!folder) return;
      await saveSettings({ [key]: [...(store.settings[key] || []), folder] });
      renderFolders();
      toast('Ordner hinzugefügt – wird jetzt eingelesen');
      return;
    }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const key = rm.dataset.remove;
      const list = [...store.settings[key]];
      const [f] = list.splice(+rm.dataset.i, 1);
      if (!(await confirmDialog('Ordner entfernen?', `„${f}“ wird nicht mehr durchsucht. Die Dateien selbst bleiben unverändert.`, { ok: 'Entfernen' }))) return;
      await saveSettings({ [key]: list });
      renderFolders();
      toast('Ordner entfernt');
      return;
    }
    const sc = e.target.closest('[data-scan]');
    if (sc) { await api(`/api/${sc.dataset.scan}/scan`, { method: 'POST' }); toast('Wird neu eingelesen'); return; }
    if (e.target.closest('[data-reset-tv]')) {
      if (!(await confirmDialog('Senderliste zurücksetzen?', 'Alle eigenen und importierten Sender werden entfernt und die mitgelieferte Liste wiederhergestellt.', { ok: 'Zurücksetzen', danger: true }))) return;
      await api('/api/channels/reset', { method: 'POST' });
      toast('Senderliste wiederhergestellt');
    }
  });
  // --- Plex: Filminfos übernehmen
  let plexTimer = 0, pinTimer = 0, waiting = false, authUrl = '';
  const plexBox = view.querySelector('[data-plex]');
  const renderPlex = (p) => {
    if (!p.connected) {
      plexBox.innerHTML = `<div>Plex<small>${waiting ? `Warte auf deine Bestätigung auf der Plex-Seite im Browser … Nichts geöffnet? <a href="${esc(authUrl)}" target="_blank" rel="noopener" class="plex-link">Plex-Seite öffnen</a>` : 'Titel, Cover, Beschreibung, Bewertung und Besetzung aus deinem Plex-Server übernehmen'}</small></div>
        <button class="btn small" data-plex-connect ${waiting ? 'disabled' : ''}>${icon('external', 'icon-sm')} Mit Plex verbinden</button>`;
    } else {
      const info = p.running ? 'Gleiche mit Plex ab …' : `${p.matched} von ${p.total} Videos mit Plex-Infos`;
      plexBox.innerHTML = `<div>Plex · verbunden mit „${esc(p.server)}“<small>${esc(info)}${p.error ? ' · ' + esc(p.error) : ''}</small></div>
        <div style="display:flex;gap:8px"><button class="btn small" data-plex-sync ${p.running ? 'disabled' : ''}>${icon('refresh', 'icon-sm')} Abgleichen</button>
        <button class="btn small" data-plex-off>Trennen</button></div>`;
    }
    hydrateIcons(plexBox);
    clearTimeout(plexTimer);
    if (p.running) plexTimer = setTimeout(loadPlex, 1500);
  };
  const loadPlex = async () => { try { renderPlex(await api('/api/plex')); } catch { /* ignorieren */ } };
  loadPlex();
  plexBox.addEventListener('click', async (e) => {
    if (e.target.closest('[data-plex-connect]')) {
      try {
        const pin = await api('/api/plex/pin', { method: 'POST' });
        authUrl = pin.authUrl;
        waiting = true; renderPlex({ connected: false });
        window.open(authUrl, '_blank');
        const until = Date.now() + 5 * 60 * 1000;
        const poll = async () => {
          try {
            const r = await api('/api/plex/pin/' + pin.id);
            if (r.done) { waiting = false; toast(`Mit Plex verbunden: ${r.server}`); renderPlex(r); return; }
          } catch (err) { waiting = false; toast(err.message, 'error'); loadPlex(); return; }
          if (Date.now() < until) pinTimer = setTimeout(poll, 2000); else { waiting = false; loadPlex(); toast('Plex-Anmeldung abgelaufen – bitte erneut versuchen', 'error'); }
        };
        pinTimer = setTimeout(poll, 2000);
      } catch (err) { toast(err.message, 'error'); }
    }
    if (e.target.closest('[data-plex-sync]')) { try { renderPlex(await api('/api/plex/sync', { method: 'POST' })); toast('Gleiche mit Plex ab'); } catch (err) { toast(err.message, 'error'); } }
    if (e.target.closest('[data-plex-off]')) {
      if (!(await confirmDialog('Plex trennen?', 'Medina vergisst die Verbindung zu Plex und zeigt die Filme wieder ohne Plex-Infos. In Plex selbst ändert sich nichts.', { ok: 'Trennen' }))) return;
      renderPlex(await api('/api/plex', { method: 'DELETE' })); toast('Plex getrennt');
    }
  });

  // Weihnachts-Countdown speichern (Datum + Uhrzeit, Schalter = an/aus)
  const xcdSave = async () => {
    const v = (k) => view.querySelector(`[data-xcd="${k}"]`).value;
    const on = view.querySelector('[data-xcd-on]').checked;
    const value = `${new Date().getFullYear()}-${v('month')}-${v('day')}T${v('hour')}:${v('min')}`;
    await saveSettings({ xmasCountdown: on ? value : '' });
    toast(on ? `Countdown läuft bis ${+v('day')}. ${MONTHS[+v('month') - 1]}, ${v('hour')}:${v('min')} Uhr` : 'Weihnachts-Countdown ausgeschaltet');
  };
  view.querySelectorAll('[data-xcd], [data-xcd-on]').forEach((el) => el.addEventListener('change', xcdSave));
  // Fernseher / Heimnetz-Freigabe
  const remoteInfo = view.querySelector('[data-remote-info]'), remoteOn = view.querySelector('[data-remote-on]');
  const showRemote = (r) => {
    remoteOn.checked = r.enabled;
    remoteInfo.innerHTML = r.enabled ? `
      <div class="remote-box">
        <div class="rb-row"><span>Adresse am Fernseher</span><b class="rb-url">${esc(r.urls[0] || 'keine Netzadresse gefunden')}</b></div>
        <div class="rb-row"><span>PIN</span><b class="rb-pin">${esc(r.pin)}</b></div>
      </div>
      <ol class="remote-steps"><li>Am Samsung-TV die App <b>Internet</b> öffnen.</li><li>Oben die Adresse eingeben und bestätigen – am besten als Lesezeichen speichern.</li><li>PIN eingeben. Danach mit den Pfeiltasten der Fernbedienung bedienen, OK öffnet, Zurück geht zurück.</li></ol>
      <div class="setting-row"><div>Angemeldete Geräte<small>${r.devices} ${r.devices === 1 ? 'Gerät' : 'Geräte'} verbunden</small></div>
        <div style="display:flex;gap:8px"><button class="btn small" data-remote-pin>Neue PIN</button><button class="btn small" data-remote-out ${r.devices ? '' : 'disabled'}>Alle abmelden</button></div></div>`
      : '<p class="muted" style="font-size:13px;margin:6px 0 0">Ausgeschaltet – Medina ist nur an diesem PC erreichbar.</p>';
  };
  if (!st.client?.remote) {
    api('/api/remote').then(showRemote).catch(() => {});
    remoteOn.addEventListener('change', async () => { showRemote(await api('/api/remote', { method: 'PUT', body: { enabled: remoteOn.checked } })); toast(remoteOn.checked ? 'Medina ist im Heimnetz freigegeben' : 'Freigabe ausgeschaltet'); });
    remoteInfo.addEventListener('click', async (e) => {
      if (e.target.closest('[data-remote-pin]')) { showRemote(await api('/api/remote', { method: 'PUT', body: { newPin: true } })); toast('Neue PIN – angemeldete Geräte müssen sie neu eingeben'); }
      if (e.target.closest('[data-remote-out]')) { showRemote(await api('/api/remote', { method: 'PUT', body: { logoutAll: true } })); toast('Alle Geräte abgemeldet'); }
    });
  }
  // Effekte auf diesem Gerät (nur Fernseher, im Gerät gespeichert)
  const perfSel = view.querySelector('[data-perf]');
  perfSel.value = local('perf', 'lite') === 'full' ? 'full' : 'lite';
  perfSel.addEventListener('change', () => { setLocal('perf', perfSel.value); location.reload(); });
  // Stroboskop: Rhythmus und eigene Geschwindigkeit
  const smSel = view.querySelector('[data-strobe-mode]'), hzSel = view.querySelector('[data-strobe-hz]');
  smSel.addEventListener('change', async () => {
    view.querySelector('[data-strobe-hz-wrap]').hidden = smSel.value !== 'free';
    await saveSettings({ party: { strobeMode: smSel.value } });
  });
  hzSel.addEventListener('change', () => saveSettings({ party: { strobeHz: +hzSel.value } }));
  // eigener Takt: Auswahl oder im Rhythmus tippen
  const bpmSel = view.querySelector('[data-party-bpm]');
  const saveBpm = async (bpm) => { await saveSettings({ party: { bpm } }); };
  bpmSel.addEventListener('change', () => saveBpm(+bpmSel.value));
  const tapBtn = view.querySelector('[data-tap]');
  let taps = [], tapSave = 0;
  tapBtn.addEventListener('click', () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now); if (taps.length > 9) taps.shift();
    if (taps.length < 3) { tapBtn.innerHTML = `${icon('music', 'icon-sm')} Weiter tippen …`; return; }
    const iv = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    const bpm = Math.min(200, Math.max(60, Math.round(60000 / iv)));
    tapBtn.innerHTML = `${icon('music', 'icon-sm')} ${bpm} BPM`;
    bpmSel.innerHTML = bpmOptions(bpm); bpmSel.value = String(bpm); bpmSel.selectedIndex = bpmSel.selectedIndex;
    clearTimeout(tapSave);
    tapSave = setTimeout(() => { saveBpm(bpm); toast(`Eigener Takt: ${bpm} BPM`); tapBtn.innerHTML = `${icon('music', 'icon-sm')} Takt tippen`; taps = []; }, 1500);
  });
  view.querySelectorAll('[data-party]').forEach((el) => el.addEventListener('change', async () => {
    await saveSettings({ party: { [el.dataset.party]: el.checked } });
    applySettings();
  }));
  view.querySelector('[data-anim]').addEventListener('change', async (e) => {
    await saveSettings({ animations: e.target.checked });
    applySettings();
  });
  return () => { clearTimeout(plexTimer); clearTimeout(pinTimer); window.removeEventListener('mode:change', onMode); window.removeEventListener('sidebar:change', onSide); removeEventListener('zoom:change', drawZoom); };
}
