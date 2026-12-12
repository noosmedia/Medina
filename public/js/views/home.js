// Startseite: Begrüßung, Bereichskacheln, Weiterschauen, Lieblingssender, neue Fotos
import { api, esc, icon, logoHtml, countUp, fmtTime, relTime } from '../ui.js';
import { mountPanorama } from '../panorama.js';
import { openPlayer } from '../player.js';
import { playStation } from '../radio-player.js';
import { openLightbox } from './photos.js';
import { videoCard } from './videos.js';
import { playTracks, coverHtml } from '../music-player.js';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 14) return 'Mahlzeit';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export async function render(view, _params, signal) {
  const d = await api('/api/home', { signal });
  if (signal?.aborted) return;
  const c = d.counts;
  const resume = d.continueWatching[0];
  const stations = d.favStations.length ? d.favStations : d.recentStations;
  view.innerHTML = `<div class="page home">
    <section class="hero">
      <div class="welcome">
        <div class="hero-greet"><i aria-hidden="true"></i>Deine Medienzentrale</div>
        <h1><span>${greeting()}</span></h1>
        ${resume ? `<p>${esc(resume.title)} · ${fmtTime(resume.position)}</p>` : ''}
        <div class="hero-links">
          ${resume ? `<button data-resume>${icon('play')} Weiterschauen</button>`
            : `<a href="#/tv">${icon('tv')} Live-TV</a>`}
          ${stations.length ? `<button data-st="0" title="Radio abspielen"><i data-icon="radio"></i><span>${esc(stations[0].name)}</span></button>`
            : `<a href="#/radio">${icon('radio')} Radio entdecken</a>`}
        </div>
      </div>
      <div class="panoramas" role="group" aria-label="Startbild"></div>
    </section>

    <section class="section library">
      <div class="section-head"><h2>Meine Mediathek</h2></div>
      <div class="tiles">
        ${tile('tv', 'Fernsehen', c.channels, 'Sender')}
        ${tile('radio', 'Radio', c.stations, 'Sender')}
        ${tile('music', 'Musik', c.tracks || 0, 'Titel')}
        ${tile('videos', 'Filme & Videos', c.videos, 'Titel')}
        ${tile('photos', 'Fotos', c.photos, c.photos === 1 ? 'Bild' : 'Bilder')}
      </div>
    </section>

    ${d.continueWatching.length ? `<section class="section" style="--c1:var(--video-1);--c2:var(--video-2)">
      <div class="section-head"><h2><span class="bar"></span>Weiterschauen</h2><a href="#/videos">Alle Videos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row" data-row="continue"></div></section>` : ''}

    ${d.favChannels.length ? `<section class="section" style="--c1:var(--tv-1);--c2:var(--tv-2)">
      <div class="section-head"><h2><span class="bar"></span>Lieblingssender</h2><a href="#/tv">Alle Sender ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row">${d.favChannels.map((ch, i) => `<button class="card mini" data-ch="${i}">
        <div class="logo">${logoHtml(ch.name, ch.logo)}</div><div class="name">${esc(ch.name)}</div><span class="live-badge">LIVE</span></button>`).join('')}</div></section>` : ''}

    ${(d.favStations.length || d.recentStations.length) ? `<section class="section" style="--c1:var(--radio-1);--c2:var(--radio-2)">
      <div class="section-head"><h2><span class="bar"></span>${d.favStations.length ? 'Deine Radiosender' : 'Zuletzt gehört'}</h2><a href="#/radio">Zum Radio ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row">${stations.map((s, i) => `<button class="card mini" data-st="${i}">
        <div class="logo">${logoHtml(s.name, s.favicon)}</div><div class="name">${esc(s.name)}</div><span class="muted" style="font-size:12px">${esc((s.tags || [])[0] || s.country || 'Radio')}</span></button>`).join('')}</div></section>` : ''}

    ${(d.recentTracks?.length || d.newTracks?.length) ? `<section class="section" style="--c1:var(--music-1);--c2:var(--music-2)">
      <div class="section-head"><h2><span class="bar"></span>${d.recentTracks.length ? 'Zuletzt gehörte Musik' : 'Neu in deiner Musik'}</h2><a href="#/music">Zur Musik ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row">${(d.recentTracks.length ? d.recentTracks : d.newTracks).map((t, i) => `<button class="card mini music-mini" data-tr="${i}">
        ${coverHtml(t, 'fill')}<div class="name">${esc(t.title)}</div><span class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%">${esc(t.artist)}</span></button>`).join('')}</div></section>` : ''}

    ${d.recentPhotos.length ? `<section class="section" style="--c1:var(--photo-1);--c2:var(--photo-2)">
      <div class="section-head"><h2><span class="bar"></span>Neueste Fotos</h2><a href="#/photos">Alle Fotos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="mosaic">${d.recentPhotos.slice(0, 10).map((p, i) => `<button class="photo" aria-label="Foto ${i + 1} öffnen" data-ph="${i}">
        <img src="/api/photos/${p.id}/thumb" alt="" loading="lazy" onload="this.classList.add('loaded')" style="transform:rotate(${p.rotation || 0}deg)"></button>`).join('')}</div></section>` : ''}

    ${d.newVideos.length ? `<section class="section" style="--c1:var(--video-1);--c2:var(--video-2)">
      <div class="section-head"><h2><span class="bar"></span>Neu in deiner Sammlung</h2><a href="#/videos">Alle Videos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row" data-row="new"></div></section>` : ''}

    ${d.history.length ? `<section class="section">
      <div class="section-head"><h2><span class="bar"></span>Verlauf</h2></div>
      <div class="panel" style="padding:10px 18px">${d.history.slice(0, 8).map((h) => `<div class="setting-row">
        <span style="display:flex;gap:12px;align-items:center">${icon({ tv: 'tv', radio: 'radio', video: 'film', music: 'music' }[h.type] || 'clock')}<span>${esc(h.title)}</span></span>
        <span class="muted">${relTime(h.at)}</span></div>`).join('')}</div></section>` : ''}

    ${!c.videos && !c.photos && !c.tracks ? `<section class="setup-strip" data-pc-only>
      ${icon('folder')}<div><h3>Eigene Medien hinzufügen</h3>
      <p>Wähle die Ordner für deine Filme, Musik und Fotos aus.</p></div>
      <a class="btn" href="#/settings">Ordner einrichten ${icon('chevron-right', 'icon-sm')}</a></section>` : ''}
  </div>`;

  mountPanorama(view);
  if (!document.documentElement.classList.contains('no-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    countUp(view);
  }

  const fillRow = (name, list) => {
    const row = view.querySelector(`[data-row="${name}"]`);
    if (!row) return;
    list.forEach((v, i) => {
      const card = videoCard(v, i, list);
      card.classList.add('wide-card');
      row.append(card);
    });
  };
  fillRow('continue', d.continueWatching);
  fillRow('new', d.newVideos);
  const rows = enableRowNavigation(view);

  view.addEventListener('click', (e) => {
    if (e.target.closest('[data-resume]')) return openPlayer({ kind: 'video', videos: d.continueWatching, index: 0 });
    const ch = e.target.closest('[data-ch]');
    if (ch) return openPlayer({ kind: 'tv', channels: d.favChannels, index: +ch.dataset.ch });
    const st = e.target.closest('[data-st]');
    if (st) return playStation(stations[+st.dataset.st]);
    const tr = e.target.closest('[data-tr]');
    if (tr) { const list = d.recentTracks.length ? d.recentTracks : d.newTracks; return playTracks(list, +tr.dataset.tr, { shuffle: false }); }
    const ph = e.target.closest('[data-ph]');
    if (ph) return openLightbox(d.recentPhotos, +ph.dataset.ph);
  });
  return () => rows.disconnect();
}

// Nur überbreite Reihen bekommen Blättertasten. Auf Größenwechsel und Zoom reagieren.
function enableRowNavigation(view) {
  function update(row) {
    const controls = row.previousElementSibling.querySelector('.row-buttons');
    const end = row.scrollWidth - row.clientWidth;
    controls.hidden = end <= 1;
    controls.firstElementChild.disabled = row.scrollLeft <= 1;
    controls.lastElementChild.disabled = row.scrollLeft >= end - 1;
  }
  const observer = new ResizeObserver((entries) => entries.forEach(({ target }) => update(target)));
  for (const row of view.querySelectorAll('.row')) {
    const head = row.previousElementSibling;
    const label = head.querySelector('h2').textContent;
    const controls = document.createElement('div');
    controls.className = 'row-buttons';
    controls.hidden = true;
    for (const dir of [-1, 1]) {
      const button = document.createElement('button');
      button.className = 'icon-btn';
      button.title = label + (dir < 0 ? ' zurück' : ' weiter');
      button.innerHTML = icon(dir < 0 ? 'chevron-left' : 'chevron-right', 'icon-sm');
      button.onclick = () => row.scrollBy({ left: dir * row.clientWidth * .85 });
      controls.append(button);
    }
    head.append(controls);
    row.addEventListener('scroll', () => update(row), { passive: true });
    observer.observe(row);
  }
  return observer;
}

function tile(route, title, count, unit) {
  return `<a class="tile" href="#/${route}" data-area="${route}">
    <span class="tile-art" aria-hidden="true"></span>
    <div><h3>${title}</h3><p><span data-count="${count}">${count.toLocaleString('de-DE')}</span> ${unit}</p></div>
    ${icon('chevron-right', 'icon-sm')}
  </a>`;
}

export { fmtTime };
