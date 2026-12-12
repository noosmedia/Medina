// Festliche Farbwelten für Medina
// Weihnachten: Schneefall in vier Tiefen mit Wind und Tiefenunschärfe, Winterlandschaft mit Hütte und Baum,
//              Lichterkette am oberen Rand, Schneehauben auf Karten (CSS)
// Silvester:   Feuerwerk über einer Stadtsilhouette, Glitzer, Konfetti beim Klick,
//              Countdown bis Mitternacht mit großem Finale
// Alles wird mit vorberechneten Bildchen (Sprites) gezeichnet – kein teures shadowBlur (WebKitGTK).
// Läuft nicht, solange der Player offen ist, das Fenster verdeckt ist oder Animationen aus sind.
import { prepareSleigh } from './sleigh.js';
import { store, local } from './store.js';
import { icon } from './ui.js';
import { getAnalyser, radioState, currentStation } from './radio-player.js';
import { getMusicAnalyser, isMusicPlaying, currentTrack } from './music-player.js';

let kind = null;              // 'xmas' | 'nye' | 'party' | null
let playerOpen = () => false;
let back = null, bctx = null, front = null, fctx = null, lights = null, overlay = null;
let W = 0, H = 0, DPR = 1, light = false, raf = 0, last = 0, paused = false, frontDirty = false;
let sideW = 248;
const mouse = { x: -9999, y: -9999 };
const now = () => Date.now() + (Number(local('fx.timeShift', 0)) || 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const TAU = Math.PI * 2;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- Sprites
function sprite(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  return c;
}
function glow(rgb, size = 32, core = 0.14, mid = 0.35) {
  return sprite(size, (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(core, `rgba(${rgb},1)`);
    gr.addColorStop(0.42, `rgba(${rgb},${mid})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
}
function starSprite(rgb, size = 40) {
  return sprite(size, (g, s) => {
    const r = s / 2;
    const gr = g.createRadialGradient(r, r, 0, r, r, r * 0.5);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, `rgba(${rgb},.8)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.translate(r, r);
    for (let i = 0; i < 2; i++) {
      const l = g.createLinearGradient(-r, 0, r, 0);
      l.addColorStop(0, `rgba(${rgb},0)`); l.addColorStop(0.5, 'rgba(255,255,255,.95)'); l.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = l; g.fillRect(-r, -0.9, s, 1.8);
      g.rotate(Math.PI / 2);
    }
  });
}
// ================================================================ Weihnachten
const X = {};
const XMAS_LIGHTS = ['255,70,70', '255,196,70', '90,170,255', '80,230,120', '255,120,210'];

// Die unregelmäßigen Schneeflocken nur einmal zuschneiden und weichzeichnen.
// Kleine Vorlagen reduzieren das Flimmern entfernter Flocken bei langsamer Bewegung.
function prepareSnow() {
  if (X.snow || X.loading) return;
  const atlas = new Image();
  X.loading = true;
  atlas.onerror = () => { X.loading = false; };
  atlas.onload = () => {
    const cell = atlas.naturalWidth / 4;
    X.snow = Array.from({ length: 16 }, (_, i) => {
      const sharp = sprite(48, (g, n) => {
        g.imageSmoothingQuality = 'high';
        g.drawImage(atlas, i % 4 * cell, Math.floor(i / 4) * cell, cell, cell, 0, 0, n, n);
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = 'rgba(255,255,255,.55)';
        g.fillRect(0, 0, n, n);
      });
      const small = sprite(14, (g, n) => {
        g.imageSmoothingQuality = 'high';
        g.drawImage(sharp, 0, 0, n, n);
      });
      // Diffuses Licht an den Rändern, ohne Filter im Animationsdurchlauf.
      const lens = (source, samples, radius) => sprite(48, (g, n) => {
        g.globalAlpha = 1 / samples;
        g.globalCompositeOperation = 'lighter';
        for (let k = 0; k < samples; k++) {
          const r = Math.sqrt(k / samples) * radius, a = k * 2.4;
          g.drawImage(source, r * Math.cos(a), r * Math.sin(a), n, n);
        }
      });
      return { small, sharp: lens(sharp, 9, 2.8), soft: lens(small, 24, 7) };
    });
    X.loading = false;
    if (kind === 'xmas' && paused) frame(performance.now(), 0, 0);
  };
  atlas.src = '/art/flocken.webp';
}

function newFlake(z, focus) {
  return {
    x: rnd(0, W), y: rnd(-16, H + 16), z, focus, texture: Math.floor(rnd(0, 16)),
    size: rnd(10, 17) * z, alpha: focus === 'soft' ? rnd(.23, .48) : rnd(.53, .96),
    fall: rnd(.78, 1.52) * z, vx: 0, phase: rnd(0, TAU), flutter: rnd(.017, .053),
    rot: rnd(0, TAU), spin: rnd(-.026, .026)
  };
}

function snowLayer(count, min, max, focus) {
  return Array.from({ length: Math.round(count * X.density) }, () => newFlake(rnd(min, max), focus));
}

function snowfall(g, flakes, t, f, expire = false) {
  if (!X.snow || !flakes.length) return;
  // Eine Windfront durchzieht das Bild. Jede Flocke folgt ihr mit eigener Trägheit.
  const wind = .19 + Math.sin(t * .00049) * .54 + Math.sin(t * .00113 + 1) * .25;
  for (let i = flakes.length - 1; i >= 0; i--) {
    const fl = flakes[i];
    fl.phase += fl.flutter * f;
    const wave = Math.sin(fl.phase);
    const eddy = Math.sin(fl.y * .009 - fl.x * .003 - t * .0015);
    fl.vx += ((wind + .32 * eddy + .43 * wave) * fl.z - fl.vx) * .062 * f;
    fl.x += fl.vx * f;
    if (fl.life !== undefined) {
      fl.life -= f;
      if (fl.life <= 0) { flakes.splice(i, 1); continue; }
      fl.alpha = Math.min(.95, fl.life / 26);
    }
    if (fl.lift) {
      fl.y += fl.lift * f;
      fl.lift *= Math.pow(.96, f);
    }
    fl.y += fl.fall * (1 + .14 * eddy + .17 * wave) * f;
    fl.rot += (fl.spin + .014 * wave) * f;
    if (fl.y > H + 24) {
      if (expire) { flakes.splice(i, 1); continue; }
      fl.y = -24; fl.x = rnd(0, W);
    }
    if (fl.x < -24) fl.x += W + 48;
    if (fl.x > W + 24) fl.x -= W + 48;
    const dx = fl.x - mouse.x, dy = fl.y - mouse.y;
    const fade = Math.min(1, .32 + (dx * dx + dy * dy) / 8500);
    const c = Math.cos(fl.rot) * DPR, sn = Math.sin(fl.rot) * DPR;
    const tilt = .78 + .22 * Math.cos(fl.phase * 1.47);
    g.globalAlpha = fl.alpha * fade * (.76 + .24 * tilt);
    g.setTransform(c, sn, -sn * tilt, c * tilt, fl.x * DPR, fl.y * DPR);
    g.drawImage(X.snow[fl.texture][fl.focus], -fl.size / 2, -fl.size / 2, fl.size, fl.size);
  }
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1;
}

// Kleine Schneeverwehungen entstehen nur beim Anheben einer Karte.
// Die Geometrie wird beim Betreten gelesen, nie im Animationsdurchlauf.
function liftPowder(card) {
  if (kind !== 'xmas' || paused || !X.snow || reduceMotion.matches ||
      store.settings?.animations === false || card.closest('.as-list') || X.burst.length > 68) return;
  const { left, width, top } = card.getBoundingClientRect();
  const dir = mouse.x < left + width / 2 ? -1 : 1;
  for (let i = 0; i < 16; i++) {
    const fl = newFlake(rnd(.32, .76), 'small');
    fl.x = left + width * (dir < 0 ? rnd(.04, .32) : rnd(.68, .96));
    fl.y = top - rnd(0, 5);
    fl.vx = dir * rnd(.6, 2.7);
    fl.lift = -rnd(.7, 2.3);
    fl.life = rnd(21, 54);
    X.burst.push(fl);
  }
}

document.addEventListener('pointerover', (e) => {
  if (kind !== 'xmas' || e.pointerType === 'touch') return;
  const card = e.target.closest?.('.tile');
  if (card && !card.contains(e.relatedTarget)) liftPowder(card);
});
document.addEventListener('focusin', (e) => {
  if (kind === 'xmas' && e.target.matches('.tile:focus-visible')) liftPowder(e.target);
});

// Nordlicht als eigene Ebene: einmal gezeichnet, Bewegung nur per CSS (kostet beim Zeichnen nichts)
let auroraEl = null;
function buildAurora() {
  auroraEl?.remove(); auroraEl = null;
  if (light || kind !== 'xmas') return;
  auroraEl = document.createElement('div');
  auroraEl.id = 'fx-aurora';
  auroraEl.setAttribute('aria-hidden', 'true');
  [0, 1].forEach((i) => { const c = auroraRibbon(i); c.className = 'ribbon r' + i; auroraEl.append(c); });
  document.getElementById('bg').after(auroraEl);
}
// Nordlicht: ein Vorhang aus senkrechten Lichtstreifen, einmal vorberechnet
function auroraRibbon(i, w = Math.round(W * 1.6), h = Math.round(H * 0.5)) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const p = [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)];
  const col = i ? ['110,255,200', '70,180,255', '170,100,255'] : ['80,255,160', '40,210,190', '150,90,255'];
  for (let x = 0; x < w; x += 2) {
    const yc = h * 0.66 + Math.sin(x * 0.0035 + p[0]) * h * 0.13 + Math.sin(x * 0.011 + p[1]) * h * 0.05;
    const hh = h * (0.3 + 0.3 * Math.pow(Math.sin(x * 0.006 + p[2]), 2));
    const fade = Math.min(1, x / (w * .22), (w - x) / (w * .22));
    g.globalAlpha = fade * fade;
    const k = 0.25 + 0.75 * Math.pow(Math.sin(x * 0.012 + p[3]), 2) * (0.6 + 0.4 * Math.sin(x * 0.05));
    const gr = g.createLinearGradient(0, yc, 0, yc - hh);
    gr.addColorStop(0, `rgba(${col[0]},0)`); gr.addColorStop(0.06, `rgba(${col[0]},${0.75 * k})`);
    gr.addColorStop(0.35, `rgba(${col[1]},${0.35 * k})`); gr.addColorStop(1, `rgba(${col[2]},0)`);
    g.fillStyle = gr; g.fillRect(x, yc - hh, 2, hh + 4);
  }
  return c;
}

// Die Flugbahn gibt Höhe, Neigung und Tiefe vor. Leuchtpunkte und Schweif
// folgen den Ankerpunkten an Nase und Kufe auch beim Flug nach links.
function sleighStep(g, sl, t, trail, big) {
  const p = (t - sl.t0) / sl.dur;
  if (p >= 1) return false;
  if (!X.drawSleigh) return true;
  const phase = p * Math.PI;
  const width = Math.min(W * (big ? .48 : .22), big ? 690 : 370) * (.8 + .2 * Math.sin(phase));
  const h = width / 3;
  const x = W / 2 + sl.dir * (p - .5) * (W + width * 1.4);
  const y = sl.y - Math.sin(phase) * Math.min(H * .044, 46) + Math.sin(phase * 4) * 9
    + Math.sin(t * .0034) * 3;
  const tilt = -.08 * Math.cos(phase) + .043 * Math.cos(phase * 4) + .019 * Math.sin(t * .0068);
  g.save();
  g.translate(x, y);
  g.scale(sl.dir, 1);
  g.rotate(tilt);
  g.translate(-width / 2, -h / 2);
  g.scale(width / 1086, h / 362);
  X.drawSleigh(g, t, X.lightSpr['255,70,70'], X.warm);
  g.restore();
  const tx = x - sl.dir * width * .46;
  const ty = y + h * .34 - width * .46 * Math.sin(tilt);
  for (let k = 0; k < (big ? 4 : 2); k++) trail.push({ x: tx + rnd(-3, 3), y: ty + rnd(-3, 3), vx: -sl.dir * rnd(.2, 1.1), vy: rnd(-.2, .6), life: rnd(900, 1700), max: 1700, s: rnd(5, 12) * (big ? 1.6 : 1) });
  return true;
}
function drawTrail(g, trail, f, dt) {
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  for (let i = trail.length - 1; i >= 0; i--) {
    const p = trail[i];
    p.x += p.vx * f; p.y += p.vy * f; p.vy += 0.01 * f; p.life -= dt;
    if (p.life <= 0) { trail[i] = trail[trail.length - 1]; trail.pop(); continue; }
    g.globalAlpha = Math.min(1, p.life / p.max * 1.4);
    g.drawImage(X.star, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
}
// Beim Finale verwirbelt der Luftzug des Schlittens zusätzlichen Schnee.
function snowBurst(x, y, n) {
  if (kind !== 'xmas') return;
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), sp = rnd(1.5, 9);
    const fl = newFlake(rnd(.75, 1.65), 'sharp');
    Object.assign(fl, { x, y, vx: Math.cos(a) * sp, lift: Math.sin(a) * sp - 2 });
    X.burst.push(fl);
  }
}

function xmasInit() {
  prepareSnow();
  X.lightSpr = Object.fromEntries(XMAS_LIGHTS.map((c) => [c, glow(c, 32, 0.16, 0.45)]));
  X.warm = glow('255,190,90', 64, 0.1, 0.3);
  X.star = starSprite('255,215,120', 44);
  if (!X.drawSleigh && !X.loadingSleigh) {
    X.loadingSleigh = prepareSleigh().then(draw => { X.drawSleigh = draw; })
      .catch(error => console.error('Schlitten', error))
      .finally(() => { X.loadingSleigh = null; });
  }
  X.moon?.remove();
  X.moon = sprite(220, (g, s) => {
    const r = s / 2;
    const halo = g.createRadialGradient(r, r, 20, r, r, r);
    halo.addColorStop(0, light ? 'rgba(255,255,255,.5)' : 'rgba(255,248,220,.28)');
    halo.addColorStop(1, 'rgba(255,248,220,0)');
    g.fillStyle = halo; g.fillRect(0, 0, s, s);
    const m = g.createRadialGradient(r - 8, r - 8, 4, r, r, 30);
    m.addColorStop(0, '#fffdf2'); m.addColorStop(1, light ? '#f3eedb' : '#e9e1c3');
    g.fillStyle = m; g.beginPath(); g.arc(r, r, 30, 0, TAU); g.fill();
    g.fillStyle = 'rgba(180,170,140,.18)';
    [[-9, -6, 6], [8, 4, 8], [-4, 12, 4], [12, -10, 3.5]].forEach(([x, y, rr]) => { g.beginPath(); g.arc(r + x, r + y, rr, 0, TAU); g.fill(); });
  });
  X.moon.id = 'fx-moon';
  X.moon.setAttribute('aria-hidden', 'true');
  document.getElementById('bg').after(X.moon);
  X.density = Math.min(1.65, Math.max(.45, W * H / (1440 * 920))) *
    (document.documentElement.classList.contains('fx-lite') ? .6 : 1);
  X.far = snowLayer(265, .36, .69, 'small');
  X.mid = snowLayer(135, .62, 1.1, 'sharp');
  X.close = snowLayer(134, .78, 1.42, 'sharp');
  X.near = snowLayer(21, 1.6, 2.8, 'soft');
  X.extra = [];
  X.shoot = []; X.nextShoot = performance.now() + rnd(3000, 8000);
  X.nextSleigh = performance.now() + rnd(4500, 7500);
  X.burst = [];
  buildAurora();
  X.trailF = [];
  X.sleighFront = null;
}
function xmasFrame(t, f) {
  lightFrame(t);
  const g = bctx;
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  // Sternschnuppen
  if (!light && t > X.nextShoot) { X.shoot.push({ x: rnd(W * 0.35, W), y: rnd(0, H * 0.28), vx: -rnd(9, 14), vy: rnd(3, 5.5), life: 900, max: 900 }); X.nextShoot = t + rnd(5000, 13000); }
  for (let i = X.shoot.length - 1; i >= 0; i--) {
    const sh = X.shoot[i];
    sh.x += sh.vx * f; sh.y += sh.vy * f; sh.life -= f * 16.7;
    if (sh.life <= 0) { X.shoot.splice(i, 1); continue; }
    const k = Math.sin(Math.PI * (1 - sh.life / sh.max));
    const gr = g.createLinearGradient(sh.x, sh.y, sh.x - sh.vx * 9, sh.y - sh.vy * 9);
    gr.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = gr; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sh.x, sh.y); g.lineTo(sh.x - sh.vx * 9, sh.y - sh.vy * 9); g.stroke();
    g.globalAlpha = k; g.drawImage(X.star, sh.x - 8, sh.y - 8, 16, 16); g.globalAlpha = 1;
  }
  snowfall(g, X.far, t, f);
  // Licht in den Fenstern und an den Laternen des Winterpanoramas.
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  for (const [x, y] of [[.885,.65],[.864,.75],[.91,.75],[.911,.864],[.635,.915],[.793,.694]]) {
    g.globalAlpha = .5 + Math.sin(t * .003 + x * 78) * .18;
    g.drawImage(X.warm, W * x - 27, H - W / 3 * (1 - y) - 27, 54, 54);
  }
  g.globalCompositeOperation = 'source-over';
  snowfall(g, X.mid, t, f);
}

// ---------------------------------------------------------------- Lichterkette
// Alle Lampen teilen eine schmale Fläche. Fassung, Glas und Streulicht werden
// einmal je Farbe gerastert, anschließend ändert sich nur noch die Helligkeit.
function buildLights() {
  lights?.remove();
  lights = makeCanvas('fx-lights');
  lights.width = Math.round(W * DPR);
  lights.height = Math.round(66 * DPR);
  X.lamps = [];
  const wire = document.createElement('canvas');
  wire.width = lights.width;
  wire.height = lights.height;
  const g = wire.getContext('2d');
  g.scale(DPR, DPR);
  const bulbs = XMAS_LIGHTS.map(rgb => sprite(Math.ceil(88 * DPR), (ctx, n) => {
    ctx.translate(n/2, n/2);
    ctx.scale(n/88, n/88);
    ctx.globalAlpha = .68;
    ctx.drawImage(glow(rgb, 88, .09, .2), -33, -33, 66, 66);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#304339';
    ctx.fillRect(-3, -10, 6, 5);
    const glass = ctx.createRadialGradient(-1.5, -2, .4, 0, 0, 7);
    glass.addColorStop(0, '#fff');
    glass.addColorStop(.22, '#fff9e9');
    glass.addColorStop(.61, 'rgb(' + rgb + ')');
    glass.addColorStop(1, 'rgba(' + rgb + ',.8)');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.ellipse(0, 0, 5, 6.5, 0, 0, TAU); ctx.fill();
  }));
  const segs = Math.max(4, Math.round(W / 190)), sw = W / segs;
  g.strokeStyle = light ? '#2c4a37' : '#18301f';
  g.lineWidth = 2.2;
  g.beginPath();
  for (let j = 0; j < segs; j++) {
    g.moveTo(j * sw, -3);
    g.quadraticCurveTo((j + .5) * sw, 27, (j + 1) * sw, -3);
    for (let i = 0; i < 5; i++) {
      const u = (i + .5) / 5;
      const x = (j + u) * sw, y = 60 * u * (1 - u) - 3;
      g.fillStyle = '#283b34';
      g.fillRect(x-3, y, 6, 6);
      X.lamps.push({ x, y: y+10, bulb: bulbs[i], phase: (j*5+i)*.56, rate: rnd(.00175,.00285) });
    }
  }
  g.stroke();
  X.wire = wire;
  document.body.append(lights);
}
function lightFrame(t) {
  const g = lights.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, 66);
  g.drawImage(X.wire, 0, 0, W, 66);
  for (const l of X.lamps) {
    g.globalAlpha = 1 - .68 * Math.max(0, Math.sin(l.phase + t * l.rate)) ** 2;
    g.drawImage(l.bulb, l.x - 44, l.y - 44, 88, 88);
  }
  g.globalAlpha = 1;
}

// ================================================================ Silvester
const PAL = ['255,70,90', '255,200,80', '90,255,140', '80,170,255', '190,110,255', '255,110,210', '255,246,230', '90,240,255', '255,140,50'];
const N = { glitter: [], spr: {}, flash: {}, star: null, queue: [], nextLaunch: 0 };

class Fireworks {
  constructor() { this.rockets = []; this.parts = []; this.flashes = []; }
  get busy() { return this.rockets.length + this.parts.length + this.flashes.length > 0; }
  launch(x, y0, ty, big = false) {
    const G = 0.05;
    const v = Math.sqrt(2 * G * Math.max(80, y0 - ty));
    this.rockets.push({ x, y: y0, vx: rnd(-0.45, 0.45), vy: -v, c: pick(PAL), big });
  }
  spark(x, y, vx, vy, c, life, drag, g, s, tw = false) {
    this.parts.push({ x, y, vx, vy, c, life, max: life, drag, g, s, tw });
  }
  explode(x, y, c, big) {
    const m = big ? 1.6 : 1.25;
    const r = Math.random();
    this.flashes.push({ x, y, a: 1, c, r: (big ? 300 : 200) });
    if (r < 0.32) { // Kugel
      const n = Math.round(110 * m), sp = rnd(2.6, 3.8) * m;
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, ph = Math.random() * TAU, q = Math.sqrt(1 - u * u);
        this.spark(x, y, q * Math.cos(ph) * sp, q * Math.sin(ph) * sp, c, rnd(1100, 1700), 0.975, 0.035, 2.2);
      }
    } else if (r < 0.48) { // Ring
      const n = Math.round(70 * m), sp = rnd(3, 3.8) * m, tilt = rnd(0.35, 1), rot = rnd(0, TAU);
      const c2 = pick(PAL);
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, vx = Math.cos(a) * sp, vy = Math.sin(a) * sp * tilt;
        this.spark(x, y, vx * Math.cos(rot) - vy * Math.sin(rot), vx * Math.sin(rot) + vy * Math.cos(rot), c, rnd(1200, 1600), 0.972, 0.03, 2.2);
      }
      for (let i = 0; i < 26; i++) { const a = rnd(0, TAU), s = rnd(0.3, 1.2); this.spark(x, y, Math.cos(a) * s, Math.sin(a) * s, c2, rnd(900, 1300), 0.97, 0.03, 2); }
    } else if (r < 0.68) { // Goldregen (Trauerweide)
      const n = Math.round(95 * m), sp = rnd(2, 2.9) * m;
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, ph = Math.random() * TAU, q = Math.sqrt(1 - u * u);
        this.spark(x, y, q * Math.cos(ph) * sp, q * Math.sin(ph) * sp, '255,200,80', rnd(2600, 3500), 0.984, 0.018, 1.8, true);
      }
    } else if (r < 0.84) { // zweifarbig
      const n = Math.round(120 * m), sp = rnd(2.8, 3.9) * m, c2 = pick(PAL);
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, ph = Math.random() * TAU, q = Math.sqrt(1 - u * u), k = i % 2 ? 1 : 0.55;
        this.spark(x, y, q * Math.cos(ph) * sp * k, q * Math.sin(ph) * sp * k, i % 2 ? c : c2, rnd(1100, 1600), 0.975, 0.035, 2.2);
      }
    } else { // Knister-Blitze
      const n = Math.round(100 * m), sp = rnd(1.8, 3.2) * m;
      for (let i = 0; i < n; i++) {
        const a = rnd(0, TAU), s = sp * Math.sqrt(Math.random());
        this.spark(x, y, Math.cos(a) * s, Math.sin(a) * s, '255,246,230', rnd(1500, 2300), 0.975, 0.025, 1.8, true);
      }
    }
  }
  update(f, dt) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.vy += 0.05 * f; r.x += r.vx * f; r.y += r.vy * f;
      this.spark(r.x + rnd(-1, 1), r.y + 4, rnd(-0.3, 0.3), rnd(0.4, 1.2), '255,190,110', rnd(250, 480), 0.94, 0.02, 1.4);
      if (r.vy >= -0.55) { this.explode(r.x, r.y, r.c, r.big); this.rockets.splice(i, 1); }
    }
    const P = this.parts;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      const d = Math.pow(p.drag, f);
      p.vx *= d; p.vy = p.vy * d + p.g * f;
      p.x += p.vx * f; p.y += p.vy * f;
      p.life -= dt;
      if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) { const fl = this.flashes[i]; fl.a -= dt / 380; if (fl.a <= 0) this.flashes.splice(i, 1); }
  }
  draw(g) {
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (const fl of this.flashes) {
      g.globalAlpha = fl.a * (light ? 0.25 : 0.42);
      g.drawImage(N.flash[fl.c], fl.x - fl.r, fl.y - fl.r, fl.r * 2, fl.r * 2);
    }
    // Funken gleicher Farbe und Helligkeitsstufe werden gemeinsam gezeichnet (wenige Aufrufe statt Hunderte)
    const groups = new Map();
    for (const p of this.parts) {
      let a = Math.min(1, (p.life / p.max) * 1.7);
      if (p.tw && Math.random() < 0.45) a *= 0.15;
      if (a < 0.05) continue;
      const key = p.c + '|' + (a > 0.7 ? 2 : a > 0.38 ? 1 : 0);
      let group = groups.get(key);
      if (!group) {
        group = { head: new Path2D(), tail: new Path2D(), c: p.c, alpha: a > .7 ? 1 : a > .38 ? .6 : .28 };
        groups.set(key, group);
      }
      // Der Schweif folgt der Flugbahn mit Schwerkraft und Luftwiderstand.
      const age = (p.max - p.life) / 16.667;
      const span = Math.min(age, p.max > 2500 ? 23 : p.s * 6);
      const length = span * (1 + (1 - p.drag) * span * .5);
      group.tail.moveTo(p.x, p.y);
      group.tail.quadraticCurveTo(p.x - p.vx * length * .5, p.y - p.vy * length * .5,
        p.x - p.vx * length, p.y - p.vy * length + p.g * span * span * .5);
      const streak = Math.min(age, 3.4);
      group.head.moveTo(p.x - p.vx * streak, p.y - p.vy * streak);
      group.head.lineTo(p.x, p.y);
    }
    g.lineCap = 'round';
    for (const { c, alpha: al, head: path, tail } of groups.values()) {
      g.strokeStyle = `rgb(${c})`;
      g.globalAlpha = al * .35; g.lineWidth = 1.05; g.stroke(tail);
      g.globalAlpha = al * .22; g.lineWidth = 5; g.stroke(path);
      g.globalAlpha = al; g.lineWidth = 1.65; g.stroke(path);
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.globalAlpha = al * 0.55; g.lineWidth = 0.8; g.stroke(path);
    }
    for (const r of this.rockets) {
      g.globalAlpha = 1;
      g.drawImage(N.spr['255,190,110'], r.x - 7, r.y - 7, 14, 14);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
}
let fwBack = null, fwFront = null;

function nyeInit() {
  N.spr = Object.fromEntries([...PAL, '255,190,110'].map((c) => [c, glow(c, 32, 0.14, 0.4)]));
  N.flash = Object.fromEntries(PAL.map((c) => [c, glow(c, 128, 0.02, 0.18)]));
  N.star = starSprite('255,215,120', 40);
  fwBack = new Fireworks();
  fwFront = fwFront || new Fireworks();
  N.glitter = Array.from({ length: Math.round(80 * Math.max(0.5, (W * H) / (1440 * 920))) }, () => ({
    x: rnd(0, W), y: rnd(0, H * 0.75), ph: rnd(0, TAU), sp: rnd(0.0007, 0.0022), s: rnd(10, 22),
  }));
  N.queue.length = 0;
  N.nextLaunch = 0;
}

function nyeFrame(t, f, dt) {
  const g = bctx;
  g.clearRect(0, 0, W, H);
  // Glitzer am Himmel
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  for (const s of N.glitter) {
    const k = Math.pow(Math.max(0, Math.sin(t * s.sp + s.ph)), 10);
    if (k < 0.02) continue;
    g.globalAlpha = k * 0.9;
    g.drawImage(N.star, s.x - s.s / 2, s.y - s.s / 2, s.s, s.s);
  }
  g.globalCompositeOperation = 'source-over';
  // Raketen starten
  if (t >= N.nextLaunch) {
    const n = Math.random() < 0.2 ? (3 + (Math.random() * 3 | 0)) : 1;
    for (let i = 0; i < n; i++) N.queue.push({ at: t + i * rnd(120, 260) });
    N.nextLaunch = t + rnd(700, 1900) + (n > 1 ? 900 : 0);
  }
  for (let i = N.queue.length - 1; i >= 0; i--) {
    if (N.queue[i].at > t) continue;
    N.queue.splice(i, 1);
    fwBack.launch(rnd(Math.max(sideW + 40, W * 0.08), W * 0.96), H - W * .055, rnd(H * 0.1, H * 0.46), Math.random() < 0.18);
  }
  fwBack.update(f, dt);
  fwBack.draw(g);
  g.globalAlpha = 1;
  // Positionslichter der drei höchsten Türme.
  for (const [x, y] of [[.691,.307],[.805,.443],[.933,.324]]) {
    g.globalAlpha = .5 + .5 * Math.sin(t * .003 + 51 * x);
    g.drawImage(N.spr['255,70,90'], W * x - 7, H - W / 3 * (1 - y) - 7, 14, 14);
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- Konfetti
const CONF = ['#f5c451', '#fde68a', '#ffffff', '#e879f9', '#38bdf8', '#fb7185', '#a3e635', '#c7c7d1'];
let confetti = [], clickFlash = [];
function burst(x, y, n = 36) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + rnd(-1.15, 1.15), sp = rnd(4.5, 11);
    const life = rnd(1500, 2500);
    confetti.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, w: rnd(5, 9), h: rnd(8, 14), rot: rnd(0, TAU), vr: rnd(-0.25, 0.25),
      ph: rnd(0, TAU), vph: rnd(0.12, 0.32), c: pick(CONF), life, max: life, round: Math.random() < 0.22 });
  }
  clickFlash.push({ x, y, a: 1 });
  frontDirty = true;
}
function rain(n = 160) {
  for (let i = 0; i < n; i++) {
    const life = rnd(4000, 6500);
    confetti.push({ x: rnd(0, W), y: rnd(-H * 0.6, -10), vx: rnd(-1, 1), vy: rnd(1, 3), w: rnd(5, 9), h: rnd(8, 14), rot: rnd(0, TAU), vr: rnd(-0.2, 0.2),
      ph: rnd(0, TAU), vph: rnd(0.1, 0.28), c: pick(CONF), life, max: life, round: Math.random() < 0.22 });
  }
  frontDirty = true;
}

// ---------------------------------------------------------------- vordere Ebene
function frontFrame(t, f, dt) {
  if (kind === 'xmas' && t > X.nextSleigh && !X.sleighFront && finaleUntil < now()) {
    X.sleighFront = { t0: t, dur: rnd(11500, 14500), y: Math.max(137, Math.min(H * .172, 172)), dir: pick([-1, 1]) };
    X.nextSleigh = t + rnd(60000, 95000);
  }
  const snow = kind === 'xmas' && store.settings?.animations !== false && !reduceMotion.matches;
  const busy = snow || confetti.length || clickFlash.length || (fwFront && fwFront.busy) || (kind === 'xmas' && (X.burst.length || X.sleighFront || X.trailF?.length)) || finaleUntil > now();
  if (!busy && !frontDirty) return;
  const g = fctx;
  g.clearRect(0, 0, W, H);
  frontDirty = !!busy;
  if (kind === 'xmas') {
    if (X.sleighFront || X.trailF.length) {
      // Auf Unterseiten hinter den Bedienelementen fliegen. Vor dem
      // Startpanorama bleiben Schlitten und Lichtspur rechts der Navigation.
      const finale = !!X.sleighFront?.finale;
      const sky = panorama?.visible || finale ? g : bctx;
      sky.save();
      if (sky === g) {
        sky.beginPath();
        sky.rect(sideW, 0, W - sideW, H);
        sky.clip();
      }
      if (X.sleighFront && !sleighStep(sky, X.sleighFront, t, X.trailF, finale)) X.sleighFront = null;
      drawTrail(sky, X.trailF, f, dt);
      sky.restore();
    }
    if (snow) {
      snowfall(g, X.close, t, f);
      if (X.boostUntil > now() && X.extra.length < 145) {
        for (let i = 0; i < 5; i++) {
          const fl = newFlake(rnd(.9, 1.7), 'sharp');
          fl.y = rnd(-60, -10);
          X.extra.push(fl);
        }
      }
      snowfall(g, X.extra, t, f, true);
      snowfall(g, X.burst, t, f, true);
      snowfall(g, X.near, t, f);
    }
    g.globalAlpha = 1;
  }
  if (kind === 'nye' && finaleUntil > now() && Math.random() < 0.11 * f) {
    fwFront.launch(rnd(sideW + 40, W - 40), H + 10, rnd(H * 0.08, H * 0.5), Math.random() < 0.5);
  }
  if (fwFront && fwFront.busy) { fwFront.update(f, dt); fwFront.draw(g); }
  if (clickFlash.length && N.spr['255,200,80']) {
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (let i = clickFlash.length - 1; i >= 0; i--) {
      const c = clickFlash[i]; c.a -= dt / 260;
      if (c.a <= 0) { clickFlash.splice(i, 1); continue; }
      const s = 90 * (1.4 - c.a * 0.4);
      g.globalAlpha = c.a * 0.7;
      g.drawImage(N.spr['255,200,80'], c.x - s / 2, c.y - s / 2, s, s);
    }
    g.globalCompositeOperation = 'source-over';
  }
  for (let i = confetti.length - 1; i >= 0; i--) {
    const p = confetti[i];
    const d = Math.pow(0.962, f);
    p.vx *= d; p.vy = Math.min(p.vy * d + 0.3 * f, 3.4);
    p.ph += p.vph * f; p.rot += p.vr * f;
    p.x += (p.vx + Math.sin(p.ph) * 0.9) * f; p.y += p.vy * f;
    p.life -= dt;
    if (p.life <= 0 || p.y > H + 30) { confetti[i] = confetti[confetti.length - 1]; confetti.pop(); continue; }
    const sy = Math.cos(p.ph), c = Math.cos(p.rot), s = Math.sin(p.rot);
    g.globalAlpha = Math.min(1, p.life / 400) * (0.55 + 0.45 * Math.abs(sy));
    g.fillStyle = p.c;
    g.setTransform(DPR * c, DPR * s, -DPR * s * sy, DPR * c * sy, DPR * p.x, DPR * p.y);
    if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2, 0, TAU); g.fill(); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
  }
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- Countdown + Finale (Silvester und Weihnachten)
let cdTimer = 0, armedTarget = 0, finaleUntil = 0, overlayHide = 0, sideCount = null, sideDeco = null;
const DAY = 864e5;
const nextNewYear = (n) => new Date(new Date(n).getFullYear() + 1, 0, 1).getTime();
const isNewYearsDay = (n) => { const d = new Date(n); return d.getMonth() === 0 && d.getDate() === 1; };
const pad = (v) => String(v).padStart(2, '0');
const parseLocal = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v || ''); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN; };

// Gespeicherter Weihnachts-Termin; Standard: Heiligabend 18:00 Uhr des laufenden Jahres
export function xmasCountdownValue(withState = false) {
  const v = store.settings?.xmasCountdown;
  const def = `${new Date(now()).getFullYear()}-12-24T18:00`;
  if (withState) return { on: v !== '', value: v ? v : def };
  return v === undefined || v === null ? def : v;
}
// Zustand des Countdowns: { target } läuft noch, { greet } Ziel erreicht (Grußanzeige), null = keiner
function cdState(n) {
  if (kind === 'nye') return isNewYearsDay(n) ? { greet: true } : { target: nextNewYear(n) };
  if (kind === 'xmas') {
    let t = parseLocal(xmasCountdownValue());
    if (isNaN(t)) return null;
    while (n > t + 2 * DAY) { const d = new Date(t); d.setFullYear(d.getFullYear() + 1); t = d.getTime(); } // vorbei → nächstes Jahr
    return n >= t ? { greet: true, target: t } : { target: t };
  }
  return null;
}
const split = (left) => ({ d: Math.floor(left / DAY), h: Math.floor(left / 36e5) % 24, m: Math.floor(left / 6e4) % 60, s: Math.floor(left / 1e3) % 60 });

// Das Panorama nutzt dieselbe Uhr wie der Hintergrund. Nur die transparenten
// Lichteffekte bewegen sich. Die Motive selbst bleiben als WebP im CSS.
let panorama = null;
const visiblePanorama = new IntersectionObserver(([entry]) => {
  if (panorama?.canvas === entry.target) panorama.visible = entry.isIntersecting;
});

function removePanorama() {
  visiblePanorama.disconnect();
  panorama?.canvas.remove();
  panorama = null;
}

function preparePanorama(hero) {
  if (panorama?.canvas.parentElement === hero) return;
  removePanorama();
  if (!kind) return;
  const canvas = makeCanvas('fx-panorama');
  // Fester Bildraum für alle Motive im Format 3:1, auch bei WebKit-Zoom.
  const scale = document.documentElement.classList.contains('fx-lite') ? .65 : 1;
  canvas.width = 1200 * scale;
  canvas.height = 400 * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  hero.prepend(canvas);
  visiblePanorama.observe(canvas);
  panorama = { canvas, ctx, visible: true };
  if (kind === 'nye') {
    panorama.show = new Fireworks();
    panorama.reflection = document.createElement('canvas');
    panorama.reflection.width = 600;
    panorama.reflection.height = 144;
    panorama.show.explode(535, 135, '255,200,80', false);
    for (let i = 0; i < 10; i++) panorama.show.update(2, 33);
    panorama.next = 0;
  }
  if (kind === 'xmas') {
    panorama.curtain = auroraRibbon(1, 960, 150);
    panorama.mist = glow('192,214,238', 48, .01, .5);
    panorama.lights = Array.from({ length: 64 }, () => {
      const h = Math.sqrt(Math.random());
      return { x: 600 + rnd(-82, 82) * h, y: 120 + 194 * h, phase: rnd(0, TAU), speed: rnd(.0016, .0038) };
    });
  }
  drawPanorama(performance.now(), 0, 0);
}

function drawPanorama(t, f, dt) {
  if (!panorama) return;
  const { canvas, ctx: g, visible } = panorama;
  if (!canvas.isConnected) { removePanorama(); return; }
  if (!visible || PF.stage || !canvas.parentElement.classList.contains('automatic')) return;
  g.clearRect(0, 0, 1200, 400);
  g.save();
  g.globalCompositeOperation = 'lighter';
  if (kind === 'xmas') {
    // Das Polarlicht wandert über den Bergkamm. Die Fenster beleuchten
    // den Schnee, der Rauch folgt dem langsamen Wind über den beiden Dächern.
    const phase = t * .00045;
    g.globalAlpha = .52 + .18 * Math.sin(phase);
    g.drawImage(panorama.curtain, 126 + 49 * Math.sin(phase), -6, 960, 145);
    for (const [x, y] of [[368,286], [498,289], [712,265], [782,282], [833,282], [601,325]]) {
      const r = x === 601 ? 112 : 41;
      g.globalAlpha = .44 + .09 * Math.sin(phase * 9 + x) + .065 * Math.cos(phase * 15 + y);
      g.drawImage(X.warm, x - r, y - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
    for (const [x, y] of [[307,173], [858,181]]) {
      for (let i = 0; i < 14; i++) {
        const u = (i / 14 + t / 5800 + x * .01) % 1;
        const r = 9 + 35 * u;
        const drift = u * (30 * Math.sin(phase - u) + 10 * Math.cos(9 * u + phase * 3));
        g.globalAlpha = .13 * (1 - u);
        g.drawImage(panorama.mist, x + drift - r, y - 93 * u - r, r * 2, r * 2);
      }
    }
    g.globalCompositeOperation = 'lighter';
    for (const l of panorama.lights) {
      const k = Math.max(0, Math.sin(l.phase + t * l.speed)) ** 5;
      if (k < .04) continue;
      g.globalAlpha = k;
      g.drawImage(X.warm, l.x - 12, l.y - 12, 24, 24);
      g.drawImage(X.star, l.x - 8, l.y - 8, 16, 16);
    }
    const size = 68 + 12 * Math.sin(t * .002);
    g.globalAlpha = .8;
    g.drawImage(X.star, 600 - size / 2, 93 - size / 2, size, size);
  } else if (kind === 'nye') {
    const show = panorama.show;
    if (t >= panorama.next) {
      show.launch(rnd(425, 750), 280, rnd(74, 155));
      panorama.next = t + rnd(1030, 1720);
    }
    show.update(f, dt);
    show.draw(g);
    // Spiegelung des tatsächlichen Feuerwerks in leicht versetzten Wasserstreifen.
    const water = panorama.reflection.getContext('2d');
    // Die Reflexion verblasst einen Moment später als der Funke am Himmel.
    water.globalCompositeOperation = 'destination-out';
    water.fillStyle = 'rgba(0,0,0,.32)';
    water.fillRect(0, 0, 600, 144);
    water.globalCompositeOperation = 'source-over';
    water.drawImage(canvas, 0, 0, canvas.width, canvas.height * .72, 0, 0, 600, 144);
    g.globalAlpha = .38;
    for (let y = 0; y < 72; y += 3) {
      const dx = (2 + y * .11) * Math.sin(y * 2.8 + t * .003);
      g.drawImage(panorama.reflection, 0, 139 - y * 1.9, 600, 4, dx, 323 + y, 1200, 2);
    }
  } else if (kind === 'party') {
    if (partyOn('beams')) {
      for (let i = 0; i < 4; i++) {
        g.save();
        g.translate(i % 2 ? 895 : 305, 342);
        g.rotate(Math.PI + (i % 2 ? -.65 : .65) + Math.sin(t * .001 + i * 1.8) * .46);
        g.globalAlpha = .44 + B.pulse * .4;
        g.drawImage(PF.cone[PAL_P[(i + Math.floor(B.count / 8)) % PAL_P.length]], -86, 0, 172, 490);
        g.restore();
      }
    }
    if (partyOn('ball')) drawMirrorBall(g, 600, 161, 96, t);
  }
  g.restore();
}

function drawMirrorBall(g, x, y, radius, t) {
  const r = radius * (1 + B.pulse * .035);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = .36 + B.pulse * .34;
  g.drawImage(PF.spot[PAL_P[0]], x - r * 2.6, y - 2 * r, 4 * r, 4 * r);
  g.drawImage(PF.spot[PAL_P[1]], x - r * 1.5, y - 2 * r, 4 * r, 4 * r);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.strokeStyle = '#b3c8ed99'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - r * .9); g.stroke();
  const frame = PF.ball[Math.floor(t / 44) % PF.ball.length];
  g.drawImage(frame, x - r, y - r, 2 * r, 2 * r);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const a = Math.max(0, Math.sin(t * .003 + i * 2.4)) ** 7;
    if (a < .05) continue;
    const size = r * (.42 + .48 * a);
    g.globalAlpha = a;
    g.drawImage(PF.star, x + Math.cos(i * 2.34) * r * .58 - size / 2, y + Math.sin(i * 3.7) * r * .58 - size / 2, size, size);
  }
  g.restore();
}


export function decorateHero(root = document) {
  const hero = root.querySelector?.('.hero');
  if (!hero) { removePanorama(); PF.eqBars = []; return; }
  preparePanorama(hero);
  hero.querySelector('.fx-count')?.remove();
  hero.classList.remove('has-count');
  if (kind === 'party') { partyHero(hero); return; }
  if (!kind || !cdState(now())) return;
  const el = document.createElement('div');
  el.className = 'fx-count ' + kind;
  hero.append(el);
  hero.classList.add('has-count');
  renderCount(el, true);
}
function renderCount(el, full) {
  if (kind === 'party') return;
  const n = now(), st = cdState(n);
  if (!st) { el.parentElement?.classList.remove('has-count'); el.remove(); return; }
  if (st.greet) {
    if (!full && el.classList.contains('hny')) return;
    el.classList.add('hny');
    el.innerHTML = kind === 'nye'
      ? `<div class="nc-title">Frohes neues Jahr</div><div class="nc-year">${new Date(n).getFullYear()}</div><div class="nc-sub">Alles Gute, viel Glück und Gesundheit!</div>`
      : `<div class="nc-title">Frohe</div><div class="nc-year">Weihnachten</div><div class="nc-sub">Ein frohes Fest und schöne Bescherung!</div>`;
    return;
  }
  const { d, h, m, s } = split(Math.max(0, st.target - n));
  if (full || el.classList.contains('hny') || el.dataset.target !== String(st.target)) {
    el.classList.remove('hny');
    el.dataset.target = String(st.target);
    const title = kind === 'nye' ? `Countdown bis <b>${new Date(st.target).getFullYear()}</b>` : 'Countdown bis zur <b>Bescherung</b>';
    const sub = kind === 'nye' ? 'Silvester · 31. Dezember · 24:00 Uhr'
      : new Date(st.target).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + new Date(st.target).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    el.innerHTML = `<div class="nc-title">${title}</div>
      <div class="nc-boxes">${['d:Tage', 'h:Std', 'm:Min', 's:Sek'].map((x) => { const [k, l] = x.split(':'); return `<div class="nc-box" data-box="${k}"><b data-u="${k}">00</b><span>${l}</span></div>`; }).join('')}</div>
      <div class="nc-sub">${sub}</div>`;
  }
  const set = (k, v) => { const b = el.querySelector(`[data-u="${k}"]`); if (b && b.textContent !== v) { b.textContent = v; const box = b.parentElement; box.classList.remove('tick'); void box.offsetWidth; box.classList.add('tick'); } };
  set('d', String(d)); set('h', pad(h)); set('m', pad(m)); set('s', pad(s));
}

// Seitenleiste: Mini-Countdown unter den Einstellungen und festliche Szene über „Einstellungen“
function buildSide() {
  PF.lastText = null;
  sideCount?.remove(); sideDeco?.remove();
  sideCount = sideDeco = null;
  if (!kind) return;
  const bottom = document.querySelector('.sidebar .nav-bottom');
  if (bottom) {
    sideCount = document.createElement('div');
    sideCount.className = 'side-count ' + kind;
    bottom.append(sideCount);
    sideDeco = document.createElement('div');
    sideDeco.className = 'side-deco ' + kind;
    sideDeco.setAttribute('aria-hidden', 'true');
    if (kind === 'party') {
      if (partyOn('dj')) {
        sideDeco.innerHTML = '<i class="cone"></i><i class="cone"></i><span class="dj-meter"><i></i><i></i></span><i class="disc-l"></i><i class="disc-r"></i>';
        PF.djEls = { cones: [...sideDeco.querySelectorAll('.cone')], meters: [...sideDeco.querySelectorAll('.dj-meter i')] };
      } else { PF.djEls = null; sideDeco.classList.add('empty'); }
    } else sideDeco.innerHTML = sideSparkles();
    bottom.before(sideDeco);
  }
  updateSide();
}
// Funkelnde Punkte über dem (statischen) Bild – eigene Elemente, damit nur Deckkraft/Lage animiert wird
function sideSparkles() {
  const pt = (x, y, c, sz, cls = 'tw') => `<i class="${cls}" style="left:${(x / 220 * 100).toFixed(1)}%;top:${(y / 110 * 100).toFixed(1)}%;--c:${c};--s:${sz}px;--d:${(-Math.random() * 2.4).toFixed(2)}s"></i>`;
  if (kind === 'xmas') {
    return [[53,18],[44,41],[65,51],[30,67],[174,46],[182,58],[194,72],[69,69]].map(([x,y]) => pt(x, y, '#ffe8b5', 3)).join('')
      + pt(163, 84, '#ffc24a', 24, 'tw glow');
  }
  return [[84,47],[96,50],[88,54],[127,47],[137,52],[131,56]].map(([x,y]) => pt(x, y, '#fff3bf', 2, 'bub')).join('')
    + pt(110, 17, '#fde68a', 30, 'tw star');
}

function updateSide() {
  if (!sideCount) return;
  if (kind === 'party') { updateParty(); return; }
  const n = now(), st = cdState(n);
  if (!st) { sideCount.hidden = true; return; }
  sideCount.hidden = false;
  let html, full;
  if (st.greet) {
    full = kind === 'nye' ? 'Frohes neues Jahr!' : 'Frohe Weihnachten!';
    html = `<b class="sc-long">${full}</b><b class="sc-short">${kind === 'nye' ? new Date(n).getFullYear() : 'Frohes<br>Fest'}</b>`;
  } else {
    const { d, h, m, s } = split(Math.max(0, st.target - n));
    const label = kind === 'nye' ? 'Neujahr in' : 'Bescherung in';
    const long = `${d ? d + ' T ' : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
    full = `${label} ${d ? d + (d === 1 ? ' Tag ' : ' Tagen ') : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
    html = `<span class="sc-l">${label}</span><b class="sc-long">${long}</b><b class="sc-short">${d ? d + ' T' : pad(h) + ':' + pad(m)}</b>`;
  }
  sideCount.dataset.tipSide = full;
  if (sideCount.innerHTML !== html) sideCount.innerHTML = html;
}

function cdTick() {
  if (kind === 'party') { updateParty(); return; }
  const n = now(), st = cdState(n);
  document.querySelectorAll('.fx-count').forEach((el) => renderCount(el, false));
  if (st && !document.querySelector('.fx-count') && panorama) decorateHero(document);
  updateSide();
  if (st && !st.greet) armedTarget = st.target;
  else if (armedTarget > n) armedTarget = 0; // Termin wurde geändert
  if (!armedTarget) return;
  const left = armedTarget - n;
  if (left > 0 && left <= 10500 && !playerOpen()) showBigCount(Math.ceil(left / 1000));
  if (left <= 0) {
    armedTarget = 0;
    if (left > -60000) (kind === 'nye' ? finale(new Date(n).getFullYear()) : xmasFinale());
  }
}
function ensureOverlay() {
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'fx-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  document.body.append(overlay);
  return overlay;
}
function showBigCount(v) {
  const o = ensureOverlay();
  if (o.dataset.v === String(v)) return;
  o.dataset.v = String(v);
  o.innerHTML = `<div class="fx-big ${kind}">${v}</div>`;
  o.classList.add('show');
}
function finale(year) {
  const o = ensureOverlay();
  o.dataset.v = 'hny';
  o.innerHTML = `<div class="nye-hny"><small>Frohes neues Jahr</small><b>${year}</b></div>`;
  o.classList.add('show');
  finaleUntil = now() + 45000;
  for (let i = 0; i < 6; i++) setTimeout(() => fwFront?.launch(rnd(sideW + 60, W - 60), H + 10, rnd(H * 0.1, H * 0.4), true), i * 180);
  rain(220);
  clearTimeout(overlayHide);
  overlayHide = setTimeout(() => { o.classList.remove('show'); o.dataset.v = ''; setTimeout(() => { if (!o.classList.contains('show')) o.innerHTML = ''; }, 500); }, 14000);
  document.querySelectorAll('.fx-count').forEach((el) => renderCount(el, true));
}
function xmasFinale() {
  const o = ensureOverlay();
  o.dataset.v = 'xmas';
  o.innerHTML = `<div class="xmas-hny"><small>Frohe</small><b>Weihnachten</b><span>Schöne Bescherung!</span></div>`;
  o.classList.add('show');
  finaleUntil = now() + 40000;
  X.boostUntil = now() + 30000;
  snowBurst(W / 2 + sideW / 2, H * 0.45, 170);
  setTimeout(() => snowBurst(rnd(sideW + 150, W * 0.45), H * 0.35, 90), 1400);
  setTimeout(() => snowBurst(rnd(W * 0.6, W - 150), H * 0.3, 90), 2600);
  X.sleighFront = { t0: performance.now(), dur: 9000, y: H * 0.26, finale: true, dir: 1 };
  clearTimeout(overlayHide);
  overlayHide = setTimeout(() => { o.classList.remove('show'); o.dataset.v = ''; setTimeout(() => { if (!o.classList.contains('show')) o.innerHTML = ''; }, 500); }, 14000);
  document.querySelectorAll('.fx-count').forEach((el) => renderCount(el, true));
  frontDirty = true;
}

// ---------------------------------------------------------------- Aufbau
function sizeCanvas(c, ctx) {
  c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
function resize() {
  W = innerWidth; H = innerHeight;
  // Flüssig-Modus (Fernseher): volle Schärfe, aber nicht über 1 (halbe Auflösung war zu pixelig)
  DPR = document.documentElement.classList.contains('fx-lite') ? 1 : Math.min(2, devicePixelRatio || 1);
  sideW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) || 248;
  if (back) sizeCanvas(back, bctx);
  if (front) sizeCanvas(front, fctx);
}
function makeCanvas(id) {
  const c = document.createElement('canvas');
  c.id = id; c.setAttribute('aria-hidden', 'true');
  return c;
}
function setup() {
  back = makeCanvas('fx-back');
  front = makeCanvas('fx-front');
  document.getElementById('bg').after(back);
  document.body.append(front);
  bctx = back.getContext('2d');
  fctx = front.getContext('2d');
  resize();
  build();
  last = 0;
  frame(performance.now(), 0, 0); // erstes Bild sofort (auch wenn Animationen aus sind)
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
  buildSide();
  armedTarget = 0; clearInterval(cdTimer); cdTimer = setInterval(cdTick, 250);
}
function build() {
  if (kind === 'xmas') { xmasInit(); buildLights(); } else { lights?.remove(); lights = null; }
  if (kind === 'nye') nyeInit();
  if (kind === 'party') partyInit();
}
function teardown() {
  removePanorama();
  clearTimeout(resizeTimer);
  paused = false;
  frontDirty = false;
  N.queue.length = 0;
  fwBack = null;
  cancelAnimationFrame(raf); raf = 0;
  clearInterval(cdTimer); cdTimer = 0;
  stopStage();
  clearInterval(TM.timer); TM.timer = 0; TM.key = ''; TM.an = null;
  [X.moon, back, front, lights, overlay, sideCount, sideDeco, auroraEl, PF.fogEl, PF.strobeEl, PF.btn].forEach((e) => e?.remove());
  back = front = lights = overlay = sideCount = sideDeco = auroraEl = PF.fogEl = PF.strobeEl = PF.btn = PF.djEls = null;
  PF.eqBars = [];
  confetti = []; clickFlash = []; fwFront = null; finaleUntil = 0;
  document.documentElement.classList.remove('fx-paused');
  document.querySelectorAll('.fx-count').forEach((e) => { e.parentElement?.classList.remove('has-count'); e.remove(); });
}
function frame(t, f, dt) {
  if (kind === 'xmas') xmasFrame(t, f); else if (kind === 'nye') nyeFrame(t, f, dt); else if (kind === 'party') partyFrame(t, f, dt);
  drawPanorama(t, f, dt);
  frontFrame(t, f, dt);
}
function loop(t) {
  raf = requestAnimationFrame(loop);
  const p = document.hidden || playerOpen() || !document.getElementById('lightbox').hidden || store.settings?.animations === false || reduceMotion.matches;
  if (p !== paused) { paused = p; document.documentElement.classList.toggle('fx-paused', p); }
  if (p) {
    last = 0;
    if (TM.timer) { clearInterval(TM.timer); TM.timer = 0; TM.key = ''; }
    if (PF.strobeEl && PF.strobeA) { PF.strobeEl.style.opacity = '0'; PF.strobeA = 0; }
    return;
  }
  // Auf dem Desktop dem Display folgen. Die Zeitbasis bleibt in Millisekunden.
  if (last && t - last < (document.documentElement.classList.contains('fx-lite') ? 30 : 14)) return;
  const dt = last ? Math.min(66, t - last) : 16.667;
  last = t;
  frame(t, dt / 16.667, dt);
}

let resizeTimer = 0;
addEventListener('resize', () => {
  if (!kind) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { resize(); build(); frame(performance.now(), 0, 0); }, 150);
});
addEventListener('mode:change', () => {
  if (!kind) return;
  const nextLight = document.documentElement.dataset.mode === 'light';
  if (light === nextLight) return;
  light = nextLight;
  build();
  frame(performance.now(), 0, 0);
});
addEventListener('sidebar:change', () => {
  sideW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) || 248;
});
addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
document.addEventListener('pointerdown', (e) => {
  if (kind !== 'nye' || reduceMotion.matches || e.button !== 0 || playerOpen() || store.settings?.animations === false) return;
  if (!e.target.closest?.('button, a, .card, .tile, .chip, .theme-opt, .track-row, .track-tile, [data-nav], [role="button"]')) return;
  if (e.target.closest('input, select, .player, .lightbox, .modal-back')) return;
  burst(e.clientX, e.clientY);
}, true);

// Einstieg: wird von applySettings() aufgerufen
export function initFestive(opts = {}) { if (opts.isPlayerOpen) playerOpen = opts.isPlayerOpen; }
export function applyFestive() {
  const root = document.documentElement;
  const th = root.dataset.theme;
  const k = th === 'weihnachten' ? 'xmas' : th === 'silvester' ? 'nye' : th === 'party' ? 'party' : null;
  light = root.dataset.mode === 'light';
  root.classList.toggle('fx-xmas', k === 'xmas');
  root.classList.toggle('fx-nye', k === 'nye');
  root.classList.toggle('fx-party', k === 'party');
  if (k !== kind) {
    teardown();
    kind = k;
    if (kind) setup();
  } else if (kind === 'party') { buildPartyDom(); buildSide(); frame(performance.now(), 0, 16.7); }
  decorateHero(document);
}


// ================================================================ Party
// Takt: läuft Radio/Musik in Medina, kommt er aus der Klanganalyse; sonst eigener Takt (124 BPM).
const PAL_P = ['255,43,214', '34,229,255', '182,255,43', '150,80,255', '255,140,40', '60,120,255', '255,50,90'];
const B = { freq: null, avg: 0, prev: 0, last: 0, count: 0, pulse: 0, bass: 0, mid: 0, high: 0, level: 0.4, beat: false, beats: [], bpm: 124, src: '' };
const PF = { cone: {}, spot: {}, ball: [], fogEl: null, strobeEl: null, stageEl: null, stage: false, lastStrobe: 0, spots: [], eqBars: [], djEls: null, btn: null };
const partyOn = (k) => store.settings?.party?.[k] !== false;

// Tempo-Messung (Radio, Titel ohne BPM-Angabe): 100 Messungen/s der Bass-Energie (Wellenform, nicht das
// geglättete Spektrum), Einsatz-Kurve über 6 s, Tempo per Autokorrelation; Taktuhr richtet sich an echten Schlägen aus.
const TM = { an: null, key: '', env: new Float32Array(700), tms: new Float64Array(700), idx: 0, n: 0, lastT: 0, lp: 0, prevE: 0, mean: 0, vr: 0, lastOnset: 0, synced: 0, ests: [], lastEst: 0, timer: 0, wave: null };
function tmReset(an, key) {
  TM.an = an; TM.key = key; TM.n = 0; TM.idx = 0; TM.ests = []; TM.lastEst = 0; TM.lastT = 0; TM.mean = 0; TM.vr = 0; TM.lastOnset = 0; TM.synced = 0;
  B.next = 0; B.measured = 0;
}
function tmSample() {
  const an = TM.an;
  if (!an) return;
  const now = performance.now();
  if (!TM.wave || TM.wave.length !== an.fftSize) TM.wave = new Uint8Array(an.fftSize);
  an.getByteTimeDomainData(TM.wave);
  // Tiefpass (~150 Hz) → Bass-Energie
  let lp = TM.lp, e = 0;
  for (let i = 0; i < TM.wave.length; i++) { lp += 0.02 * ((TM.wave[i] - 128) - lp); e += lp * lp; }
  TM.lp = lp; e = Math.sqrt(e / TM.wave.length);
  const flux = Math.max(0, e - TM.prevE); TM.prevE = e;
  // Wert mit Zeitstempel speichern (der Timer läuft nicht exakt alle 10 ms – gerechnet wird mit der echten Zeit)
  TM.env[TM.idx] = flux; TM.tms[TM.idx] = now; TM.idx = (TM.idx + 1) % TM.env.length; TM.n = Math.min(TM.n + 1, TM.env.length);
  // Einsatz (Bassschlag) erkennen
  TM.mean = TM.mean * 0.97 + flux * 0.03; TM.vr = TM.vr * 0.97 + (flux - TM.mean) ** 2 * 0.03;
  const P = 60000 / (B.bpm || 124);
  if (flux > TM.mean + 1.6 * Math.sqrt(TM.vr) && flux > 0.4 && now - TM.lastOnset > P * 0.45) TM.lastOnset = now;
}
function tmEstimate() {
  const N = TM.n, L = TM.env.length;
  if (N < 400) return 0;
  const e = new Float32Array(N);
  let m = 0;
  for (let i = 0; i < N; i++) { e[i] = TM.env[(TM.idx - N + i + L) % L]; m += e[i]; }
  m /= N; for (let i = 0; i < N; i++) e[i] -= m;
  const dtm = (TM.tms[(TM.idx - 1 + L) % L] - TM.tms[(TM.idx - N + L) % L]) / (N - 1); // echter Abstand je Messung (ms)
  if (!(dtm > 2 && dtm < 40)) return 0;
  const toLag = (bpm) => 60000 / bpm / dtm;
  const lo = Math.floor(toLag(200)), hi = Math.ceil(toLag(60)), r = [];
  let bl = 0, best = -Infinity;
  for (let lag = Math.max(2, lo - 1); lag <= hi + 1; lag++) {
    let sum = 0; for (let i = lag; i < N; i++) sum += e[i] * e[i - lag];
    r[lag] = sum / (N - lag);
    if (lag >= lo && lag <= hi && r[lag] > best) { best = r[lag]; bl = lag; }
  }
  if (best <= 0) return 0;
  const refine = (l) => { const y0 = r[l - 1] ?? r[l], y2 = r[l + 1] ?? r[l], den = y0 - 2 * r[l] + y2; return den ? l + 0.5 * (y0 - y2) / den : l; };
  // halbes/doppeltes Tempo: nur hier zählt, welches Tempo für Tanzmusik naheliegt
  let pickLag = bl, pickScore = -Infinity;
  for (const f of [0.5, 1, 2]) {
    const l = Math.round(bl * f);
    if (!r[l] || l < lo || l > hi) continue;
    let mx = l; for (const c of [l - 1, l + 1]) if (r[c] > r[mx]) mx = c;
    const bpm = 60000 / (mx * dtm), w = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.7) ** 2);
    const sc = r[mx] * w;
    if (sc > pickScore) { pickScore = sc; pickLag = mx; }
  }
  return 60000 / (refine(pickLag) * dtm);
}

function audioFrame(t, dt) {
  let an = null, src = '', key = '';
  if (radioState.playing) { const a = getAnalyser(); if (a) { an = a.analyser; src = 'radio'; key = 'r:' + (currentStation()?.uuid || currentStation()?.url || ''); } }
  if (!an && isMusicPlaying()) { const a = getMusicAnalyser(); if (a) { an = a.analyser; src = 'music'; key = 'm:' + (currentTrack()?.id || ''); } }
  B.src = src;
  // Messung starten/stoppen, bei Sender- oder Titelwechsel neu beginnen
  if (key !== TM.key || (an && !TM.timer && store.settings?.animations !== false && !reduceMotion.matches)) {
    tmReset(an, key);
    clearInterval(TM.timer); TM.timer = 0;
    if (an && !reduceMotion.matches && store.settings?.animations !== false) TM.timer = setInterval(tmSample, 10);
  }
  const own = Math.min(200, Math.max(60, store.settings?.party?.bpm || 124));
  const tag = src === 'music' ? +(currentTrack()?.bpm || 0) : 0;
  if (an && !tag && t - TM.lastEst > 1000) {
    TM.lastEst = t;
    const est = tmEstimate();
    if (est) { TM.ests.push(est); if (TM.ests.length > 7) TM.ests.shift(); B.measured = [...TM.ests].sort((x, y) => x - y)[TM.ests.length >> 1]; }
  }
  // Tempo-Quelle: Datei-Angabe > Messung > eigener Takt
  B.bpmSrc = tag ? 'tag' : an ? (B.measured ? 'measured' : 'measuring') : 'own';
  B.bpm = tag || (an && B.measured) || own;
  const P = 60000 / B.bpm;
  // Taktuhr; an echten Bassschlägen ausrichten
  if (!B.next || B.next < t - 2 * P) B.next = t + 20;
  if (an && TM.lastOnset && TM.lastOnset !== TM.synced) {
    TM.synced = TM.lastOnset;
    let err = (TM.lastOnset - (B.next - P)) % P; if (err > P / 2) err -= P; if (err < -P / 2) err += P;
    B.next += err * 0.35;
  }
  let beat = false;
  if (t >= B.next) { beat = true; B.last = t; while (B.next <= t) B.next += P; }
  // Pegel für die Effekte
  if (an) {
    if (!B.freq || B.freq.length !== an.frequencyBinCount) B.freq = new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(B.freq);
    const f = B.freq, sum = (x, y) => { let v = 0; for (let i = x; i < y; i++) v += f[i]; return v / ((y - x) * 255); };
    B.bass = sum(1, 6); B.mid = sum(6, 60); B.high = sum(60, Math.min(220, f.length));
    B.level = B.level * 0.75 + Math.min(1, B.bass * 0.7 + B.mid * 0.6) * 0.25;
  } else {
    B.bass = Math.max(0.15, B.bass - dt / 500); B.mid = 0.35 + 0.1 * Math.sin(t / 900); B.high = 0.3; B.level = 0.5;
  }
  if (beat) { B.count++; B.pulse = 1; if (!an) B.bass = 0.9; }
  B.pulse = Math.max(0, B.pulse - dt / 280);
  B.beat = beat;
}

function partyInit() {
  if (PF.ball.length) { buildPartyDom(); return; }
  PF.cone = Object.fromEntries(PAL_P.map((c) => [c, sprite(256, (g, s) => {
    // weicher Lichtkegel: Spitze oben, nach unten breiter und schwächer
    for (let k = 0; k < 6; k++) {
      const w = 0.12 + k * 0.08, gr = g.createLinearGradient(0, 0, 0, s);
      gr.addColorStop(0, `rgba(${c},${0.32 - k * 0.04})`); gr.addColorStop(0.55, `rgba(${c},${0.12 - k * 0.015})`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(s / 2 - 2, 0); g.lineTo(s / 2 + 2, 0); g.lineTo(s / 2 + s * w, s); g.lineTo(s / 2 - s * w, s); g.closePath(); g.fill();
    }
  })]));
  PF.spot = Object.fromEntries([...PAL_P, '255,255,255'].map((c) => [c, glow(c, 32, 0.2, 0.5)]));
  PF.head = glow('255,255,255', 64, 0.08, 0.3);
  // Spiegel und Lichtkegel sind unabhängig von der Fenstergröße.
  const R = 116;
  PF.ball = Array.from({ length: 24 }, (_, fi) => sprite(R * 2 + 8, (g, s) => {
    const cx = s / 2, cy = s / 2;
    const base = g.createRadialGradient(cx - R * 0.35, cy - R * 0.35, 4, cx, cy, R);
    base.addColorStop(0, '#879ebf'); base.addColorStop(.65, '#211437'); base.addColorStop(1, '#bdbfe4');
    g.fillStyle = base; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    const rows = 24, cols = 48, off = fi / 24 * (TAU / cols);
    for (let r = 0; r < rows; r++) {
      const la0 = -Math.PI / 2 + (r / rows) * Math.PI, la1 = la0 + Math.PI / rows;
      for (let c = 0; c < cols; c++) {
        const lo = c / cols * TAU + off, lo1 = lo + TAU / cols * .92;
        if (Math.cos(lo) < 0 && Math.cos(lo1) < 0) continue;
        const p = (la, lon) => [cx + Math.sin(lon) * Math.cos(la) * R, cy + Math.sin(la) * R];
        const q = [p(la0 + .006, lo), p(la0 + .006, lo1), p(la1 - .006, lo1), p(la1 - .006, lo)];
        // Spiegelung des Bühnenlichts am Normalenvektor jeder Facette.
        // Der letzte Rotationsschritt schließt nahtlos am ersten an.
        const lat = (la0 + la1) / 2, lon = (lo + lo1) / 2;
        const nx = Math.sin(lon) * Math.cos(lat), ny = Math.sin(lat), nz = Math.cos(lon) * Math.cos(lat);
        const rx = 2 * nx * nz, ry = 2 * ny * nz, rz = 2 * nz * nz - 1;
        const strip = (.5 + .5 * Math.sin(rx * 17 + ry * 9 + rz * 3)) ** 4;
        const pink = Math.max(0, -.87 * rx - .42 * ry + .24 * rz) ** 3;
        const cyan = Math.max(0, .93 * rx + .3 * ry + .19 * rz) ** 3;
        const glint = Math.max(0, -.32 * rx - .83 * ry + .46 * rz) ** 12;
        const v = 12 + strip * 115 + glint * 225 + 34 * (1 - ny);
        g.fillStyle = `rgb(${v + pink * 250},${v + cyan * 211},${v + (pink + cyan) * 195 + 27})`;
        g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
      }
    }
    const hl = g.createRadialGradient(cx - R * 0.4, cy - R * 0.45, 0, cx - R * 0.4, cy - R * 0.45, R * 0.6);
    hl.addColorStop(0, 'rgba(255,255,255,.55)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
  }));
  PF.spots = Array.from({ length: 70 }, () => ({ lon: rnd(0, TAU), lat: rnd(-0.85, 0.95), s: rnd(5, 12), c: Math.random() < 0.55 ? '255,255,255' : pick(PAL_P) }));
  PF.star = starSprite('255,255,255', 36);
  buildPartyDom();
}

function buildPartyDom() {
  // Nebel: eigene Ebene, nur per CSS bewegt
  PF.fogEl?.remove(); PF.fogEl = null;
  if (partyOn('fog')) {
    PF.fogEl = document.createElement('div');
    PF.fogEl.id = 'fx-fog'; PF.fogEl.setAttribute('aria-hidden', 'true');
    [0, 1].forEach((i) => {
      const c = document.createElement('canvas'); c.width = Math.round(W * 1.5); c.height = Math.round(H * 0.5); c.className = 'fog f' + i;
      const g = c.getContext('2d');
      for (let k = 0; k < 70; k++) {
        const x = rnd(0, c.width), y = rnd(c.height * 0.25, c.height), r = rnd(60, 200);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const col = i ? '200,170,255' : '170,220,255';
        gr.addColorStop(0, `rgba(${col},${rnd(0.05, 0.1)})`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      PF.fogEl.append(c);
    });
    back.after(PF.fogEl);
  }
  // Stroboskop: Blitz-Ebene, nur Deckkraft wird animiert
  PF.strobeEl?.remove(); PF.strobeEl = null;
  if (partyOn('strobe')) {
    PF.strobeEl = document.createElement('div');
    PF.strobeEl.id = 'fx-strobe'; PF.strobeEl.setAttribute('aria-hidden', 'true');
    document.body.append(PF.strobeEl);
  }
  // Knopf „Party-Bühne“ oben rechts (gleiches Bauteil wie die anderen Kopfknöpfe)
  PF.btn?.remove(); PF.btn = null;
  const top = document.querySelector('.top-actions');
  if (top) {
    PF.btn = document.createElement('button');
    PF.btn.className = 'icon-btn'; PF.btn.id = 'fx-stage-btn'; PF.btn.title = 'Party-Bühne (Vollbild-Lichtshow)';
    PF.btn.innerHTML = icon('sparkles');
    PF.btn.addEventListener('click', () => startStage());
    top.prepend(PF.btn);
  }
}

// ---------------------------------------------------------------- Party zeichnen
function partyFrame(t, f, dt) {
  audioFrame(t, dt || 16.7);
  const g = bctx, left = PF.stage ? 0 : sideW, cw = W - left, cxm = left + cw / 2;
  const hueIdx = Math.floor(B.count / 4) % PAL_P.length;
  const col = (k) => PAL_P[(hueIdx + k) % PAL_P.length];
  const lv = Math.min(1, B.level * 0.8 + B.pulse * 0.45);
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';

  // Scheinwerfer (Moving Heads) von unten und oben
  if (partyOn('beams')) {
    const n = PF.stage ? 6 : 5;
    const len = H * 1.25;
    for (let i = 0; i < n; i++) {
      const fromTop = i % 2 === 1;
      const x = left + cw * (i + 0.5) / n, y = fromTop ? -10 : H + 10;
      const pat = Math.floor(B.count / 16) % 3;
      let ang = pat === 0 ? Math.sin(t * 0.0006 + i * 1.3) * 0.55 : pat === 1 ? Math.sin(t * 0.0011 + (i % 2) * Math.PI) * 0.45 : ((cxm - x) / cw) * 1.1 + Math.sin(t * 0.0018 + i) * 0.12;
      ang += (B.pulse - 0.5) * 0.04;
      const rot = (fromTop ? 0 : Math.PI) + ang * (fromTop ? -1 : 1);
      const c = col(i), wdt = 260 + lv * 160;
      g.globalAlpha = Math.min(1, 0.35 + lv * 0.75);
      const cs = Math.cos(rot), sn = Math.sin(rot);
      g.setTransform(DPR * cs, DPR * sn, -DPR * sn, DPR * cs, DPR * x, DPR * y);
      g.drawImage(PF.cone[c], -wdt / 2, 0, wdt, len);
      g.setTransform(DPR, 0, 0, DPR, 0, 0);
      g.globalAlpha = 0.6 + B.pulse * 0.4;
      g.drawImage(PF.spot[c], x - 22, y - 22, 44, 44);
    }
  }

  // Laser-Show
  if (partyOn('laser')) {
    const pat = Math.floor(B.count / 8) % 4;
    const paths = new Map();
    const ray = (c, x0, y0, a, L) => { let p = paths.get(c); if (!p) { p = new Path2D(); paths.set(c, p); } p.moveTo(x0, y0); p.lineTo(x0 + Math.sin(a) * L, y0 + Math.cos(a) * L); };
    const L = Math.hypot(W, H);
    const ex = cxm, ey = PF.stage ? -6 : 0;
    if (pat === 0) { const sp = Math.sin(t * 0.0009) * 0.6; for (let k = 0; k < 14; k++) ray(col(2), ex, ey, sp + (k / 13 - 0.5) * 1.8, L); }
    else if (pat === 1) { for (let k = 0; k < 4; k++) ray(col(k % 2 ? 0 : 2), ex, ey, Math.sin(t * 0.0024 + k * 1.7) * 1.0, L); }
    else if (pat === 2) {
      const a = Math.sin(t * 0.0012) * 0.5;
      for (let k = 0; k < 8; k++) { ray(col(1), left + 20, ey, 0.25 + a + k * 0.09, L); ray(col(3), W - 20, ey, -0.25 - a - k * 0.09, L); }
    } else { const r0 = t * 0.0004; for (let k = 0; k < 18; k++) ray(col(k % 2 ? 2 : 0), cxm, H * 0.42, r0 + k / 18 * TAU, L); }
    const flick = 0.55 + 0.45 * Math.max(B.pulse, 0.4);
    g.lineCap = 'round';
    for (const [c, p] of paths) {
      g.strokeStyle = `rgb(${c})`;
      g.globalAlpha = 0.14 * flick; g.lineWidth = 7; g.stroke(p);
      g.globalAlpha = 0.85 * flick; g.lineWidth = 1.6; g.stroke(p);
      g.strokeStyle = 'rgba(255,255,255,1)'; g.globalAlpha = 0.6 * flick; g.lineWidth = 0.6; g.stroke(p);
    }
  }

  // Discokugel mit Lichtpunkten
  if (partyOn('ball')) {
    const bx = cxm, by = PF.stage ? H * .175 : 84;
    const rot = t * 0.00035;
    for (const sp of PF.spots) {
      const a = sp.lon + rot, z = Math.cos(a);
      if (z < -0.1) continue;
      const x = cxm + Math.sin(a) * cw * 0.75, y = by + (sp.lat + 0.25) * H * 0.8;
      g.globalAlpha = Math.min(1, (z + 0.1) * 1.4) * (0.5 + lv * 0.5);
      const s = sp.s * (1 + B.pulse * 0.3);
      g.drawImage(PF.spot[sp.c === '255,255,255' ? sp.c : col(PAL_P.indexOf(sp.c))], x - s, y - s * 0.75, s * 2, s * 1.5);
    }
    if (PF.stage || !panorama?.visible || !panorama.canvas.parentElement?.classList.contains('automatic')) {
      drawMirrorBall(g, bx, by, PF.stage ? Math.min(150, H * .15) : 52, t);
    }
  }

  // Tanzfläche (LED-Kacheln in Perspektive)
  if (partyOn('floor')) {
    const fh = Math.min(H * 0.26, 250), y0 = H - fh, R = 7, C = 12;
    const rowY = (r) => y0 + fh * (Math.pow(r / R, 1.7) * 0.85 + (r / R) * 0.15);
    const rowW = (y) => cw * 0.7 + cw * 0.9 * ((y - y0) / fh);
    const pat = Math.floor(B.count / 8) % 4, groups = new Map();
    for (let r = 0; r < R; r++) {
      const ya = rowY(r), yb = rowY(r + 1), wa = rowW(ya), wb = rowW(yb);
      for (let c = 0; c < C; c++) {
        let v, ci;
        if (pat === 0) { v = (r + c + B.count) % 2 ? 1 : 0.15; ci = (r + c) % 3; }
        else if (pat === 1) { v = 0.5 + 0.5 * Math.sin(c * 0.9 - t * 0.006 + r * 0.4); ci = c % 3; }
        else if (pat === 2) { const d = Math.hypot(c - C / 2 + 0.5, (r - R) * 1.4); v = Math.max(0.12, 1 - Math.abs(d - (t - B.last) * 0.012) * 0.6); ci = Math.floor(d) % 3; }
        else { v = Math.abs(Math.sin(r * 12.9898 + c * 78.233 + B.count * 3.1)) % 1 > 0.6 ? 1 : 0.12; ci = (r * 7 + c) % 3; }
        const a = v * (0.3 + lv * 0.7);
        if (a < 0.08) continue;
        const key = col(ci * 2) + '|' + (a > 0.66 ? 2 : a > 0.33 ? 1 : 0);
        let p = groups.get(key); if (!p) { p = new Path2D(); groups.set(key, p); }
        const xa0 = cxm - wa / 2 + wa * c / C, xa1 = cxm - wa / 2 + wa * (c + 1) / C;
        const xb0 = cxm - wb / 2 + wb * c / C, xb1 = cxm - wb / 2 + wb * (c + 1) / C;
        const gap = 1.2;
        p.moveTo(xa0 + gap, ya + gap); p.lineTo(xa1 - gap, ya + gap); p.lineTo(xb1 - gap, yb - gap); p.lineTo(xb0 + gap, yb - gap); p.closePath();
      }
    }
    for (const [key, p] of groups) {
      const [c, b] = key.split('|');
      g.fillStyle = `rgb(${c})`; g.globalAlpha = b === '2' ? 0.75 : b === '1' ? 0.45 : 0.22;
      g.fill(p);
    }
    g.globalCompositeOperation = 'source-over';
    const sh = g.createLinearGradient(0, y0, 0, H);
    sh.addColorStop(0, light ? 'rgba(255,255,255,.55)' : 'rgba(5,2,12,.65)'); sh.addColorStop(0.35, 'rgba(5,2,12,0)');
    g.globalAlpha = 1; g.fillStyle = sh; g.fillRect(left, y0 - 2, cw, fh + 2);
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

  // Stroboskop: im Takt (jeder / 2. / 4. Schlag, starke Beats) oder in eigener Geschwindigkeit
  if (PF.strobeEl) {
    const sp = store.settings?.party || {}, mode = sp.strobeMode || 'strong';
    let fire = false, period = 60000 / B.bpm;
    if (store.settings?.animations !== false && !reduceMotion.matches) {
      if (mode === 'free') { period = 1000 / Math.min(10, Math.max(1, sp.strobeHz || 4)); fire = t - PF.lastStrobe >= period; }
      else if (B.beat) {
        if (mode === 'b1') fire = true;
        else if (mode === 'b2') { fire = B.count % 2 === 0; period *= 2; }
        else if (mode === 'b4') { fire = B.count % 4 === 0; period *= 4; }
        else fire = t - PF.lastStrobe > 450 && (B.count % 4 === 0 || (B.src && B.bass > 0.82));
      }
    }
    if (fire) { PF.lastStrobe = mode === 'free' && t - PF.lastStrobe < 2 * period ? PF.lastStrobe + period : t; PF.strobeA = PF.stage ? 0.42 : 0.28; PF.strobeDecay = Math.min(130, period * 0.55); }
    PF.strobeEl.style.opacity = PF.strobeA > 0.01 ? PF.strobeA.toFixed(3) : '0';
    PF.strobeA = Math.max(0, (PF.strobeA || 0) - (dt || 16.7) / (PF.strobeDecay || 130) * 0.42);
  }
  // Nebel und Seitenleiste mitpulsieren lassen (nur Deckkraft/Größe → billig)
  if (PF.fogEl) PF.fogEl.style.opacity = (0.55 + lv * 0.45).toFixed(2);
  if (PF.djEls) {
    const sc = (1 + B.pulse * 0.14).toFixed(3);
    PF.djEls.cones.forEach((e) => { e.style.transform = `scale(${sc})`; });
    PF.djEls.meters.forEach((e, i) => { e.style.transform = `scaleY(${Math.min(1, (i ? B.mid * 1.6 : B.bass * 1.2) + B.pulse * 0.25).toFixed(3)})`; });
  }
  if (!PF.stage && panorama?.visible && PF.eqBars.length && PF.eqBars[0].isConnected) {
    const fq = B.freq;
    PF.eqBars.forEach((e, i) => {
      let v;
      if (B.src && fq) { const a = Math.floor(Math.pow(i / PF.eqBars.length, 1.6) * 180) + 1; v = fq[a] / 255; }
      else v = 0.25 + 0.5 * Math.abs(Math.sin(t * 0.004 + i * 0.7)) * (0.5 + B.pulse * 0.5);
      e.style.transform = `scaleY(${Math.max(0.06, v).toFixed(3)})`;
    });
  }
}

// ---------------------------------------------------------------- Party: Anzeige „Läuft gerade“
function nowPlaying() {
  if (B.src === 'radio') { const st = currentStation(); return { label: 'Radio', title: radioState.title || st?.name || 'Radio', sub: radioState.title && st?.name ? st.name : '' }; }
  if (B.src === 'music') { const tr = currentTrack(); return { label: 'Musik', title: tr?.title || 'Musik', sub: tr?.artist || '' }; }
  return { label: 'Party-Takt', title: 'Eigener Takt', sub: '' };
}
function partyHero(hero) {
  const el = document.createElement('div');
  el.className = 'fx-count party';
  el.innerHTML = `<div class="nc-title">Party-Modus</div>
    <div class="pt-now"><span class="pt-src"></span><b class="pt-title"></b><small class="pt-sub"></small></div>
    <div class="pt-eq">${'<i></i>'.repeat(24)}</div>
    <div class="pt-row"><span class="pt-bpm"></span><button class="btn primary" data-stage>${icon('sparkles', 'icon-sm')} Party-Bühne starten</button></div>`;
  el.querySelector('[data-stage]').addEventListener('click', () => startStage());
  hero.append(el);
  hero.classList.add('has-count');
  PF.lastText = null;
  PF.eqBars = [...el.querySelectorAll('.pt-eq i')];
  updateParty();
}
const bpmText = () => {
  const v = Math.round(B.bpm);
  if (B.bpmSrc === 'tag') return { v, how: 'aus der Datei' };
  if (B.bpmSrc === 'measured') return { v, how: 'gemessen' };
  if (B.bpmSrc === 'measuring') return { v, how: 'wird gemessen …' };
  return { v, how: 'eigener Takt' };
};
function updateParty() {
  const np = nowPlaying(), bt = bpmText();
  const key = JSON.stringify([np, bt]);
  if (PF.lastText === key) return;
  PF.lastText = key;
  document.querySelectorAll('.fx-count.party').forEach((el) => {
    el.querySelector('.pt-src').textContent = np.label === 'Party-Takt' ? 'Eigener Takt' : 'Läuft gerade · ' + np.label;
    el.querySelector('.pt-title').textContent = np.label === 'Party-Takt' ? 'Starte Radio oder Musik' : np.title;
    el.querySelector('.pt-sub').textContent = np.label === 'Party-Takt' ? 'Die Lichter folgen dann deinem Beat.' : np.sub;
    el.querySelector('.pt-bpm').innerHTML = `<b>${bt.v}</b> BPM <small>${bt.how}</small>`;
  });
  if (PF.stageEl) {
    PF.stageEl.querySelector('.st-src').textContent = `${np.label === 'Party-Takt' ? 'Eigener Takt' : np.label} · ${bt.v} BPM`;
    const stt = PF.stageEl.querySelector('.st-title'); stt.textContent = np.label === 'Party-Takt' ? 'Let’s Party!' : np.title;
    stt.classList.toggle('long', stt.textContent.length > 26);
    PF.stageEl.querySelector('.st-sub').textContent = np.label === 'Party-Takt' ? 'Starte Radio oder Musik – die Lichter tanzen im Takt' : np.sub;
  }
  if (sideCount) {
    const label = np.label === 'Party-Takt' ? 'Eigener Takt' : `${np.label} · ${bt.how}`;
    const html = `<span class="sc-l">${label}</span><b class="sc-long">${bt.v} BPM</b><b class="sc-short">${bt.v}</b>`;
    if (sideCount.innerHTML !== html) sideCount.innerHTML = html;
    sideCount.dataset.tipSide = `${np.label === 'Party-Takt' ? 'Eigener Takt' : np.label + ': ' + np.title} · ${bt.v} BPM (${bt.how})`;
  }
}

// ---------------------------------------------------------------- Party-Bühne (Vollbild-Lichtshow)
function startStage() {
  PF.lastText = null;
  if (PF.stage || kind !== 'party') return;
  PF.stage = true;
  document.documentElement.classList.add('party-stage');
  PF.stageEl = document.createElement('div');
  PF.stageEl.id = 'fx-stage';
  PF.stageEl.innerHTML = `<div class="st-box"><div class="st-src"></div><div class="st-title"></div><div class="st-sub"></div></div>
    <button class="btn st-exit" data-exit>${icon('x', 'icon-sm')} Bühne beenden <span class="kbd">Esc</span></button>`;
  PF.stageEl.querySelector('[data-exit]').addEventListener('click', stopStage);
  document.body.append(PF.stageEl);
  document.documentElement.requestFullscreen?.().catch(() => {});
  updateParty();
}
function stopStage() {
  if (!PF.stage) return;
  PF.stage = false;
  document.documentElement.classList.remove('party-stage');
  PF.stageEl?.remove(); PF.stageEl = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
document.addEventListener('keydown', (e) => { if (PF.stage && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopStage(); } }, true);
document.addEventListener('fullscreenchange', () => { if (PF.stage && !document.fullscreenElement) stopStage(); });
