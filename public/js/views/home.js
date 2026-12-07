// Startseite: Begrüßung, Bereichskacheln, Weiterschauen, Lieblingssender, neue Fotos
import { api, esc, icon, logoHtml, countUp, attachGlow, fmtTime, relTime } from '../ui.js';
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

export async function render(view) {
  const d = await api('/api/home');
  const c = d.counts;
  view.innerHTML = `<div class="page">
    <section class="hero">
      <div class="hero-greet">${greeting()}</div>
      <h1>Willkommen in <span>Medina</span></h1>
      <p>Deine Medienzentrale – Fernsehen, Radio, Musik, Filme und Fotos an einem Ort. Wähle einen Bereich oder mach da weiter, wo du aufgehört hast.</p>
      <div class="hero-stats">
        <div class="stat"><b data-count="${c.channels}">0</b><span>TV-Sender</span></div>
        <div class="stat"><b data-count="${c.stations}">0</b><span>Lieblingsradios</span></div>
        <div class="stat"><b data-count="${c.tracks || 0}">0</b><span>Musiktitel</span></div>
        <div class="stat"><b data-count="${c.videos}">0</b><span>Filme &amp; Videos</span></div>
        <div class="stat"><b data-count="${c.photos}">0</b><span>Fotos</span></div>
      </div>
    </section>

    <div class="tiles stagger">
      ${tile('#/tv', 'tv', 'Fernsehen', 'Live-TV & Sender verwalten', c.channels + ' Sender', 'var(--tv-1)', 'var(--tv-2)', 0)}
      ${tile('#/radio', 'radio', 'Radio', 'Sender aus aller Welt', c.stations + ' Favoriten', 'var(--radio-1)', 'var(--radio-2)', 1)}
      ${tile('#/music', 'music', 'Musik', 'Alben, Playlists & mehr', (c.tracks || 0) + ' Titel', 'var(--music-1)', 'var(--music-2)', 2)}
      ${tile('#/videos', 'film', 'Filme & Videos', 'Deine Sammlung', c.videos + ' Titel', 'var(--video-1)', 'var(--video-2)', 3)}
      ${tile('#/photos', 'image', 'Fotos', 'Erinnerungen & Alben', c.photos + ' Bilder', 'var(--photo-1)', 'var(--photo-2)', 4)}
    </div>

    ${d.continueWatching.length ? `<section class="section" style="--c1:var(--video-1);--c2:var(--video-2)">
      <div class="section-head"><h2><span class="bar"></span>Weiterschauen</h2><a href="#/videos">Alle Videos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row stagger" data-row="continue"></div></section>` : ''}

    ${d.favChannels.length ? `<section class="section" style="--c1:var(--tv-1);--c2:var(--tv-2)">
      <div class="section-head"><h2><span class="bar"></span>Lieblingssender</h2><a href="#/tv">Alle Sender ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row stagger">${d.favChannels.map((ch, i) => `<div class="card mini" data-ch="${i}" style="--i:${i}">
        <div class="logo">${logoHtml(ch.name, ch.logo)}</div><div class="name">${esc(ch.name)}</div><span class="live-badge">LIVE</span></div>`).join('')}</div></section>` : ''}

    ${(d.favStations.length || d.recentStations.length) ? `<section class="section" style="--c1:var(--radio-1);--c2:var(--radio-2)">
      <div class="section-head"><h2><span class="bar"></span>${d.favStations.length ? 'Deine Radiosender' : 'Zuletzt gehört'}</h2><a href="#/radio">Zum Radio ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row stagger">${(d.favStations.length ? d.favStations : d.recentStations).map((s, i) => `<div class="card mini" data-st="${i}" style="--i:${i}">
        <div class="logo">${logoHtml(s.name, s.favicon)}</div><div class="name">${esc(s.name)}</div><span class="muted" style="font-size:12px">${esc((s.tags || [])[0] || s.country || 'Radio')}</span></div>`).join('')}</div></section>` : ''}

    ${(d.recentTracks?.length || d.newTracks?.length) ? `<section class="section" style="--c1:var(--music-1);--c2:var(--music-2)">
      <div class="section-head"><h2><span class="bar"></span>${d.recentTracks.length ? 'Zuletzt gehörte Musik' : 'Neu in deiner Musik'}</h2><a href="#/music">Zur Musik ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row stagger">${(d.recentTracks.length ? d.recentTracks : d.newTracks).map((t, i) => `<div class="card mini music-mini" data-tr="${i}" style="--i:${i}">
        ${coverHtml(t, 'fill')}<div class="name">${esc(t.title)}</div><span class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%">${esc(t.artist)}</span></div>`).join('')}</div></section>` : ''}

    ${d.recentPhotos.length ? `<section class="section" style="--c1:var(--photo-1);--c2:var(--photo-2)">
      <div class="section-head"><h2><span class="bar"></span>Neueste Fotos</h2><a href="#/photos">Alle Fotos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="mosaic stagger">${d.recentPhotos.slice(0, 10).map((p, i) => `<div class="photo" data-ph="${i}" style="--i:${i}">
        <img src="/api/photos/${p.id}/thumb" alt="" loading="lazy" onload="this.classList.add('loaded')" style="transform:rotate(${p.rotation || 0}deg)"></div>`).join('')}</div></section>` : ''}

    ${d.newVideos.length ? `<section class="section" style="--c1:var(--video-1);--c2:var(--video-2)">
      <div class="section-head"><h2><span class="bar"></span>Neu in deiner Sammlung</h2><a href="#/videos">Alle Videos ${icon('chevron-right', 'icon-sm')}</a></div>
      <div class="row stagger" data-row="new"></div></section>` : ''}

    ${d.history.length ? `<section class="section">
      <div class="section-head"><h2><span class="bar"></span>Verlauf</h2></div>
      <div class="panel" style="padding:10px 18px">${d.history.slice(0, 8).map((h) => `<div class="setting-row">
        <span style="display:flex;gap:12px;align-items:center">${icon({ tv: 'tv', radio: 'radio', video: 'film', music: 'music' }[h.type] || 'clock')}<span>${esc(h.title)}</span></span>
        <span class="muted">${relTime(h.at)}</span></div>`).join('')}</div></section>` : ''}

    ${!c.videos && !c.photos && !c.tracks && !d.favStations.length ? `<section class="section"><div class="empty-state">
      <div class="ei">${icon('sparkles')}</div><h3>Los geht’s!</h3>
      <p>Schalte direkt ins Fernsehen, entdecke Radiosender oder lege in den Einstellungen fest, wo deine Filme und Fotos liegen.</p>
      <a class="btn primary" href="#/settings">${icon('folder')} Ordner einrichten</a></div></section>` : ''}
  </div>`;

  view.querySelectorAll('[data-count]').forEach((n) => countUp(n, +n.dataset.count));
  attachGlow(view);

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

  view.addEventListener('click', (e) => {
    const ch = e.target.closest('[data-ch]');
    if (ch) return openPlayer({ kind: 'tv', channels: d.favChannels, index: +ch.dataset.ch });
    const st = e.target.closest('[data-st]');
    if (st) return playStation((d.favStations.length ? d.favStations : d.recentStations)[+st.dataset.st]);
    const tr = e.target.closest('[data-tr]');
    if (tr) { const list = d.recentTracks.length ? d.recentTracks : d.newTracks; return playTracks(list, +tr.dataset.tr, { shuffle: false }); }
    const ph = e.target.closest('[data-ph]');
    if (ph) return openLightbox(d.recentPhotos, +ph.dataset.ph);
  });
}

function tile(href, ic, title, sub, count, c1, c2, i) {
  return `<a class="tile" href="${href}" style="--c1:${c1};--c2:${c2};--i:${i}">
    <span class="tile-count">${esc(count)}</span>
    <span class="tile-icon">${icon(ic)}</span>
    <div><h3>${esc(title)}</h3><p>${esc(sub)}</p></div>
    <span class="tile-deco">${icon(ic)}</span>
  </a>`;
}

export { fmtTime };
