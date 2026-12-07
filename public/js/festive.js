// Festliche Farbwelten für Medina
// Weihnachten: Schneefall in drei Tiefen (weicht dem Mauszeiger aus), Winterlandschaft mit Hütte und Baum,
//              Lichterkette am oberen Rand, Schneehauben auf Karten (CSS)
// Silvester:   Feuerwerk über einer Stadtsilhouette, Glitzer, Konfetti beim Klick,
//              Countdown bis Mitternacht mit großem Finale
// Alles wird mit vorberechneten Bildchen (Sprites) gezeichnet – kein teures shadowBlur (WebKitGTK).
// Läuft nicht, solange der Player offen ist, das Fenster verdeckt ist oder Animationen aus sind.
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
function flakeSprites(rgb) {
  const soft = sprite(32, (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.45, `rgba(${rgb},.75)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const crystal = sprite(48, (g, s) => {
    g.translate(s / 2, s / 2);
    g.strokeStyle = `rgba(${rgb},.95)`; g.lineWidth = 2.2; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(0, -20);
      g.moveTo(0, -9); g.lineTo(-6, -15); g.moveTo(0, -9); g.lineTo(6, -15);
      g.moveTo(0, -15); g.lineTo(-4, -19); g.moveTo(0, -15); g.lineTo(4, -19);
      g.stroke();
    }
    g.fillStyle = `rgba(${rgb},1)`; g.beginPath(); g.arc(0, 0, 3, 0, TAU); g.fill();
  });
  const bokeh = sprite(96, (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, r * 0.15, r, r, r);
    gr.addColorStop(0, `rgba(${rgb},.5)`); gr.addColorStop(0.68, `rgba(${rgb},.32)`);
    gr.addColorStop(0.84, `rgba(${rgb},.48)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  return { soft, crystal, bokeh };
}

// ================================================================ Weihnachten
const X = { far: [], mid: [], near: [], spr: null, scene: null, sh: 0, moon: null, treeLights: [], windows: [], smoke: [],
  sparkles: [], chimney: null, starTop: null, lightSpr: {}, warm: null, smokeSpr: null, star: null, hillY: null };
const XMAS_LIGHTS = ['255,70,70', '255,196,70', '90,170,255', '80,230,120', '255,120,210'];

function newFlake(layer) {
  const f = { x: rnd(0, W), y: rnd(-H, H), ph: rnd(0, TAU), sw: rnd(0.4, 1.2), rot: rnd(0, TAU), vr: rnd(-0.02, 0.02) };
  if (layer === 'far') Object.assign(f, { z: rnd(0.2, 0.45), r: rnd(1, 2.3), vy: rnd(0.25, 0.55), a: rnd(0.35, 0.7), t: 'soft' });
  else {
    const cr = Math.random() < 0.28;
    Object.assign(f, { z: rnd(0.55, 0.95), r: cr ? rnd(5, 9) : rnd(2.4, 4.6), vy: rnd(0.6, 1.25), a: rnd(0.6, 0.95), t: cr ? 'crystal' : 'soft' });
  }
  return f;
}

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
function auroraRibbon(i) {
  const w = Math.round(W * 1.6), h = Math.round(H * 0.5);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const p = [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)];
  const col = i ? ['110,255,200', '70,180,255', '170,100,255'] : ['80,255,160', '40,210,190', '150,90,255'];
  for (let x = 0; x < w; x += 2) {
    const yc = h * 0.66 + Math.sin(x * 0.0035 + p[0]) * h * 0.13 + Math.sin(x * 0.011 + p[1]) * h * 0.05;
    const hh = h * (0.3 + 0.3 * Math.pow(Math.sin(x * 0.006 + p[2]), 2));
    const k = 0.25 + 0.75 * Math.pow(Math.sin(x * 0.012 + p[3]), 2) * (0.6 + 0.4 * Math.sin(x * 0.05));
    const gr = g.createLinearGradient(0, yc, 0, yc - hh);
    gr.addColorStop(0, `rgba(${col[0]},0)`); gr.addColorStop(0.06, `rgba(${col[0]},${0.75 * k})`);
    gr.addColorStop(0.35, `rgba(${col[1]},${0.35 * k})`); gr.addColorStop(1, `rgba(${col[2]},0)`);
    g.fillStyle = gr; g.fillRect(x, yc - hh, 2, hh + 4);
  }
  return c;
}

// Rentierschlitten als Silhouette (dir 1 = nach rechts)
function reindeer(g, x, y, u, ph) {
  g.beginPath(); g.ellipse(x, y, 1.9 * u, 0.72 * u, 0, 0, TAU); g.fill();
  g.beginPath(); g.moveTo(x + 1.1 * u, y - 0.4 * u); g.lineTo(x + 2.2 * u, y - 1.7 * u); g.lineTo(x + 2.75 * u, y - 1.45 * u); g.lineTo(x + 1.8 * u, y + 0.15 * u); g.closePath(); g.fill();
  g.beginPath(); g.ellipse(x + 2.8 * u, y - 1.72 * u, 0.62 * u, 0.33 * u, 0.25, 0, TAU); g.fill();
  g.lineWidth = Math.max(1, u * 0.14);
  g.beginPath();
  g.moveTo(x + 2.4 * u, y - 2 * u); g.lineTo(x + 1.9 * u, y - 3.1 * u);
  g.moveTo(x + 2.15 * u, y - 2.55 * u); g.lineTo(x + 2.65 * u, y - 3 * u);
  g.moveTo(x + 1.95 * u, y - 3 * u); g.lineTo(x + 1.35 * u, y - 3.3 * u);
  g.moveTo(x - 1.8 * u, y - 0.3 * u); g.lineTo(x - 2.4 * u, y - 0.7 * u);
  g.stroke();
  const a = Math.sin(ph) * 0.9, b = Math.sin(ph + Math.PI) * 0.9, L = 1.5 * u;
  g.lineWidth = Math.max(1, u * 0.22);
  g.beginPath();
  [[1.2, 0.6 + a], [0.8, 0.3 + b], [-1.2, -0.6 + b], [-0.8, -0.3 + a]].forEach(([dx, ang]) => {
    g.moveTo(x + dx * u, y + 0.4 * u); g.lineTo(x + dx * u + Math.sin(ang) * L, y + 0.4 * u + Math.cos(ang) * L);
  });
  g.stroke();
}
function drawSleigh(g, x, y, s, t, dir, col) {
  const u = 9 * s;
  g.setTransform(DPR * dir, 0, 0, DPR, DPR * x, DPR * y);
  g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
  const deer = [0, 1, 2].map((i) => ({ x: 7 * u + i * 5.4 * u, y: -1.3 * u + Math.sin(t * 0.012 + i * 1.3) * 0.5 * u }));
  deer.forEach((d, i) => reindeer(g, d.x, d.y, u, t * 0.018 + i * 1.1));
  g.lineWidth = Math.max(1, u * 0.1);
  g.beginPath(); g.moveTo(2.6 * u, -1.5 * u);
  deer.forEach((d) => g.lineTo(d.x + 1.5 * u, d.y - 0.5 * u));
  g.stroke();
  g.beginPath();
  g.moveTo(-3 * u, -2.6 * u); g.quadraticCurveTo(-3.4 * u, -0.2 * u, -1.8 * u, 0); g.lineTo(2 * u, 0);
  g.quadraticCurveTo(3 * u, -0.3 * u, 2.8 * u, -1.6 * u); g.lineTo(-0.5 * u, -1.4 * u); g.lineTo(-1.2 * u, -2.4 * u); g.closePath(); g.fill();
  g.lineWidth = Math.max(1, u * 0.18);
  g.beginPath(); g.moveTo(-3 * u, 0.9 * u); g.lineTo(2.6 * u, 0.9 * u); g.quadraticCurveTo(3.7 * u, 0.9 * u, 3.4 * u, -0.1 * u);
  g.moveTo(-1.5 * u, 0); g.lineTo(-1.5 * u, 0.9 * u); g.moveTo(1.4 * u, 0); g.lineTo(1.4 * u, 0.9 * u); g.stroke();
  g.beginPath(); g.arc(-0.6 * u, -2.3 * u, 1 * u, 0, TAU); g.fill();
  g.beginPath(); g.arc(-0.35 * u, -3.6 * u, 0.55 * u, 0, TAU); g.fill();
  g.beginPath(); g.moveTo(-1 * u, -3.85 * u); g.lineTo(-0.05 * u, -4 * u); g.lineTo(-1.5 * u, -4.9 * u); g.closePath(); g.fill();
  g.beginPath(); g.arc(-2.2 * u, -2.9 * u, 1.1 * u, 0, TAU); g.fill();
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const lead = deer[2];
  return { nx: x + dir * (lead.x + 3.35 * u), ny: y + lead.y - 1.75 * u, tx: x - dir * 3 * u, ty: y + 0.9 * u };
}
function sleighStep(g, sl, t, col, trail, big) {
  const p = (t - sl.t0) / sl.dur;
  if (p >= 1) return false;
  const x = sl.dir > 0 ? -280 + (W + 560) * p : W + 280 - (W + 560) * p;
  const y = sl.y - Math.sin(p * Math.PI) * H * 0.06 + Math.sin(t * 0.004) * 3;
  const pos = drawSleigh(g, x, y, sl.s, t, sl.dir, col);
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  g.globalAlpha = 0.9;
  const ns = 10 * sl.s;
  g.drawImage(X.lightSpr['255,70,70'], pos.nx - ns, pos.ny - ns, ns * 2, ns * 2);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  for (let k = 0; k < (big ? 4 : 2); k++) trail.push({ x: pos.tx + rnd(-3, 3), y: pos.ty + rnd(-3, 3), vx: -sl.dir * rnd(0.2, 1.1), vy: rnd(-0.2, 0.6), life: rnd(900, 1700), max: 1700, s: rnd(5, 12) * (big ? 1.6 : 1) });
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
// Sternenregen beim Weihnachts-Finale
function starBurst(x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), sp = rnd(1.5, 9) * Math.sqrt(Math.random() * 0.7 + 0.3);
    const cr = Math.random() < 0.3;
    X.burst.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, rot: rnd(0, TAU), vr: rnd(-0.08, 0.08), life: rnd(2500, 4500), max: 4500, s: cr ? rnd(12, 22) : rnd(10, 28), cr });
  }
  frontDirty = true;
}

function xmasInit() {
  const col = light ? '140,165,210' : '255,255,255';
  X.spr = flakeSprites(col);
  X.lightSpr = Object.fromEntries(XMAS_LIGHTS.map((c) => [c, glow(c, 32, 0.16, 0.45)]));
  X.warm = glow('255,190,90', 64, 0.1, 0.3);
  X.star = starSprite('255,215,120', 44);
  X.smokeSpr = sprite(48, (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
    const c = light ? '150,160,180' : '190,200,220';
    gr.addColorStop(0, `rgba(${c},.35)`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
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
  const area = Math.max(0.5, (W * H) / (1440 * 920)) * (document.documentElement.classList.contains('fx-lite') ? 0.65 : 1);
  X.far = Array.from({ length: Math.round(170 * area) }, () => newFlake('far'));
  X.mid = Array.from({ length: Math.round(80 * area) }, () => newFlake('mid'));
  X.extra = [];
  X.shoot = []; X.nextShoot = performance.now() + rnd(3000, 8000);
  X.sleigh = null; X.nextSleigh = performance.now() + rnd(12000, 25000);
  X.trail = []; X.burst = [];
  buildAurora();
  X.near = [];
  xmasScene();
}

function xmasScene() {
  const sh = Math.round(Math.min(340, Math.max(190, H * 0.36)));
  X.sh = sh;
  const c = document.createElement('canvas');
  c.width = Math.round(W * DPR); c.height = Math.round(sh * DPR);
  const g = c.getContext('2d');
  g.scale(DPR, DPR);
  const P = light
    ? { m1: '#c9d5ea', m2: '#b3c3de', peak: 'rgba(255,255,255,.95)', hill: '#a9bcd6', tree: '#2f5f50', treeSnow: '#ffffff', d1: '#ffffff', d2: '#dfe8f6', wood: '#6b4a34', roof: '#4a3226' }
    : { m1: '#1b2944', m2: '#131e35', peak: 'rgba(205,220,245,.75)', hill: '#0c1527', tree: '#07160f', treeSnow: 'rgba(214,226,248,.92)', d1: 'rgba(205,218,242,.78)', d2: 'rgba(120,140,180,.55)', wood: '#22150e', roof: '#140c08' };

  const ridge = (base, amp, seg, col) => {
    const pts = []; const n = Math.max(6, Math.round(W / seg));
    for (let i = 0; i <= n; i++) pts.push([i / n * W, base - Math.abs(Math.sin(i * 1.7 + amp)) * amp * rnd(0.6, 1)]);
    const top = Math.min(...pts.map((p) => p[1]));
    const gr = g.createLinearGradient(0, top, 0, top + amp * 0.9);
    gr.addColorStop(0, P.peak); gr.addColorStop(0.28, col); gr.addColorStop(1, col);
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, sh);
    pts.forEach(([x, y], i) => { if (i === 0) g.lineTo(x, y); else { const [px, py] = pts[i - 1]; g.quadraticCurveTo(px + (x - px) * 0.5, Math.min(py, y) - 8, x, y); } });
    g.lineTo(W, sh); g.closePath(); g.fill();
  };
  ridge(sh * 0.5, sh * 0.32, 230, P.m1);
  ridge(sh * 0.66, sh * 0.2, 150, P.m2);

  // Hügel mit Tannen
  const hillY = (x) => sh * 0.7 + Math.sin(x / W * TAU * 1.2 + 0.6) * 12 + Math.sin(x / 140) * 5;
  X.hillY = hillY;
  g.fillStyle = P.hill;
  g.beginPath(); g.moveTo(0, sh);
  for (let x = 0; x <= W; x += 8) g.lineTo(x, hillY(x));
  g.lineTo(W, sh); g.closePath(); g.fill();

  const tree = (x, y, s, col, snow) => {
    const tiers = s > 100 ? 5 : 3;
    g.fillStyle = col;
    g.fillRect(x - s * 0.035, y - s * 0.12, s * 0.07, s * 0.14);
    const tierH = s * 0.88 / (tiers * 0.62 + 0.38);
    for (let i = 0; i < tiers; i++) {
      const tw = s * (0.6 - i * (0.42 / tiers)), ty = y - s * 0.1 - i * tierH * 0.62, th = tierH;
      // Zweige mit gezackter Unterkante
      g.fillStyle = col;
      g.beginPath(); g.moveTo(x, ty - th); g.lineTo(x + tw / 2, ty);
      const z = Math.max(3, Math.round(tw / 9));
      for (let k = z; k >= 0; k--) g.lineTo(x - tw / 2 + tw * k / z, ty - (k % 2 ? s * 0.025 : 0));
      g.closePath(); g.fill();
      // Schnee: feine Kante unten und kleine Haube oben
      g.strokeStyle = snow; g.lineWidth = Math.min(2, Math.max(1, s * 0.014)); g.lineCap = 'round';
      g.beginPath(); g.moveTo(x - tw * 0.46, ty - s * 0.012); g.quadraticCurveTo(x, ty - s * 0.045, x + tw * 0.46, ty - s * 0.012); g.stroke();
      g.fillStyle = snow;
      g.beginPath(); g.moveTo(x, ty - th); g.lineTo(x + tw * 0.13, ty - th * 0.66);
      g.quadraticCurveTo(x, ty - th * 0.6, x - tw * 0.13, ty - th * 0.66); g.closePath(); g.fill();
    }
    return y - s * 0.1 - (tiers - 1) * tierH * 0.62 - tierH;
  };
  const cabinX = W * 0.8, bigTreeX = W * 0.91;
  for (let x = rnd(-10, 10); x < W + 20; x += rnd(16, 38)) {
    if (Math.abs(x - cabinX) < 60 || Math.abs(x - bigTreeX) < 50) continue;
    const s = rnd(26, 64) * (0.8 + Math.sin(x * 0.013) * 0.25);
    tree(x, hillY(x) + rnd(2, 10), s, P.tree, P.treeSnow);
  }

  // Hütte mit warmen Fenstern
  const cy = hillY(cabinX) + 6, cw = 70, ch = 40;
  g.fillStyle = P.wood; g.fillRect(cabinX - cw / 2, cy - ch, cw, ch);
  g.fillStyle = P.wood; g.fillRect(cabinX + 14, cy - ch - 34, 10, 22); // Kamin
  g.fillStyle = P.roof;
  g.beginPath(); g.moveTo(cabinX - cw / 2 - 10, cy - ch + 2); g.lineTo(cabinX, cy - ch - 32); g.lineTo(cabinX + cw / 2 + 10, cy - ch + 2); g.closePath(); g.fill();
  g.fillStyle = P.treeSnow;
  g.beginPath(); g.moveTo(cabinX - cw / 2 - 12, cy - ch + 1); g.lineTo(cabinX, cy - ch - 35); g.lineTo(cabinX + cw / 2 + 12, cy - ch + 1);
  g.lineTo(cabinX + cw / 2 + 6, cy - ch + 5); g.quadraticCurveTo(cabinX + 22, cy - ch - 12, cabinX, cy - ch - 26);
  g.quadraticCurveTo(cabinX - 22, cy - ch - 12, cabinX - cw / 2 - 6, cy - ch + 5); g.closePath(); g.fill();
  g.fillRect(cabinX + 13, cy - ch - 37, 12, 4);
  X.windows = [[cabinX - 21, cy - ch + 13], [cabinX + 9, cy - ch + 13]].map(([x, y]) => {
    g.fillStyle = '#ffc861'; g.fillRect(x, y, 13, 12);
    g.fillStyle = P.roof; g.fillRect(x + 5.8, y, 1.4, 12); g.fillRect(x, y + 5.4, 13, 1.4);
    return { x: x + 6.5, y: y + 6, ph: rnd(0, TAU) };
  });
  g.fillStyle = P.roof; g.fillRect(cabinX - 4, cy - 18, 9, 18);
  X.chimney = { x: cabinX + 19, y: cy - ch - 38 };

  // großer Weihnachtsbaum mit Lichtern
  const by = hillY(bigTreeX) + 8, bs = Math.min(170, sh * 0.62);
  const topY = tree(bigTreeX, by, bs, light ? '#295646' : '#0e2a1d', P.treeSnow);
  X.treeLights = [];
  for (let k = 0; k < 30; k++) {
    const t = (k + 0.5) / 30;
    const yy = by - bs * 0.12 - t * bs * 0.74;
    const half = (1 - t) * bs * 0.27 + 2;
    X.treeLights.push({ x: bigTreeX + Math.sin(t * Math.PI * 7) * half * 0.92, y: yy, c: XMAS_LIGHTS[k % XMAS_LIGHTS.length], ph: rnd(0, TAU), sp: rnd(0.0015, 0.004) });
  }
  X.starTop = { x: bigTreeX, y: topY };

  // Schneeverwehung vorne
  const gr = g.createLinearGradient(0, sh - 50, 0, sh);
  gr.addColorStop(0, P.d1); gr.addColorStop(1, P.d2);
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, sh);
  for (let x = 0; x <= W; x += 10) g.lineTo(x, sh - 30 - Math.sin(x / 190 + 1) * 12 - Math.sin(x / 63) * 4);
  g.lineTo(W, sh); g.closePath(); g.fill();
  X.sparkles = Array.from({ length: Math.round(W / 30) }, () => {
    const x = rnd(0, W);
    return { x, y: sh - rnd(4, 26 + Math.sin(x / 190 + 1) * 10), ph: rnd(0, TAU), sp: rnd(0.0008, 0.002), s: rnd(8, 16) };
  });
  X.smoke = Array.from({ length: 9 }, (_, i) => ({ age: i / 9, dx: rnd(-6, 6) }));
  X.scene = c;
}

function xmasFrame(t, f) {
  const g = bctx;
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  const top = H - X.sh;
  g.globalAlpha = 1;
  g.drawImage(X.moon, W * 0.86 - 110, H * 0.15 - 110);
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
  // Schlitten vor dem Mond (ab und zu)
  if (!X.sleigh && t > X.nextSleigh && !(finaleUntil > now())) X.sleigh = { t0: t, dur: rnd(11000, 15000), y: H * rnd(0.11, 0.2), s: rnd(0.55, 0.75), dir: Math.random() < 0.5 ? 1 : -1 };
  if (X.sleigh && !sleighStep(g, X.sleigh, t, light ? 'rgba(60,70,100,.85)' : 'rgba(6,10,24,.94)', X.trail, false)) { X.sleigh = null; X.nextSleigh = t + rnd(45000, 90000); }
  drawTrail(g, X.trail, f, f * 16.7);
  const wind = Math.sin(t / 9000) * 0.55 + Math.sin(t / 3100 + 1) * 0.22;
  const step = (fl, push) => {
    fl.x += (wind * fl.z * 1.5 + Math.sin(t * 0.001 * fl.sw + fl.ph) * 0.32 * fl.z) * f;
    fl.y += fl.vy * f;
    fl.rot += fl.vr * f;
    if (push) {
      const dx = fl.x - mouse.x, dy = fl.y - mouse.y, d2 = dx * dx + dy * dy;
      if (d2 < 10000 && d2 > 1) { const d = Math.sqrt(d2), p = (1 - d / 100) * 3.2 * f; fl.x += dx / d * p; fl.y += dy / d * p * 0.6; }
    }
    if (fl.y > H + 50) { fl.y = -50; fl.x = rnd(0, W); }
    if (fl.x < -60) fl.x = W + 50; else if (fl.x > W + 60) fl.x = -50;
  };
  const draw = (ctx, fl) => {
    ctx.globalAlpha = fl.a;
    if (fl.t === 'crystal') {
      const s = fl.r * 2.4;
      const c = Math.cos(fl.rot), sn = Math.sin(fl.rot);
      ctx.setTransform(DPR * c, DPR * sn, -DPR * sn, DPR * c, DPR * fl.x, DPR * fl.y);
      ctx.drawImage(X.spr.crystal, -s / 2, -s / 2, s, s);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    } else {
      const s = fl.r * 2;
      ctx.drawImage(fl.t === 'bokeh' ? X.spr.bokeh : X.spr.soft, fl.x - fl.r, fl.y - fl.r, s, s);
    }
  };
  for (const fl of X.far) { step(fl, false); draw(g, fl); }
  g.globalAlpha = 1;
  g.drawImage(X.scene, 0, top, W, X.sh);

  // Fenster flackern, Kaminrauch, Baumlichter, Stern, Glitzer im Schnee
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  for (const w of X.windows) {
    g.globalAlpha = 0.55 + Math.sin(t * 0.004 + w.ph) * 0.1 + Math.sin(t * 0.013 + w.ph * 2) * 0.06;
    g.drawImage(X.warm, w.x - 32, top + w.y - 32);
  }
  for (const l of X.treeLights) {
    const a = 0.45 + Math.max(0, Math.sin(t * l.sp + l.ph)) * 0.55;
    g.globalAlpha = a;
    g.drawImage(X.lightSpr[l.c], l.x - 9, top + l.y - 9, 18, 18);
  }
  const sp = 1 + Math.sin(t * 0.003) * 0.15;
  g.globalAlpha = 0.95;
  g.drawImage(X.star, X.starTop.x - 22 * sp, top + X.starTop.y - 22 * sp, 44 * sp, 44 * sp);
  for (const s of X.sparkles) {
    const k = Math.pow(Math.max(0, Math.sin(t * s.sp + s.ph)), 8);
    if (k < 0.02) continue;
    g.globalAlpha = k;
    g.drawImage(X.star, s.x - s.s / 2, top + s.y - s.s / 2, s.s, s.s);
  }
  g.globalCompositeOperation = 'source-over';
  for (const p of X.smoke) {
    p.age += 0.0022 * f;
    if (p.age > 1) { p.age -= 1; p.dx = rnd(-6, 6); }
    const s = 10 + p.age * 46;
    g.globalAlpha = (1 - p.age) * 0.8;
    g.drawImage(X.smokeSpr, X.chimney.x + p.dx * p.age + wind * 30 * p.age - s / 2, top + X.chimney.y - p.age * 90 - s / 2, s, s);
  }
  for (const fl of X.mid) { step(fl, true); draw(g, fl); }
  // Schneegestöber beim Finale
  const boost = X.boostUntil > now();
  if (boost && X.extra.length < 200) for (let k = 0; k < 5; k++) { const fl = newFlake('mid'); fl.y = rnd(-60, -10); fl.vy *= 1.6; X.extra.push(fl); }
  for (let i = X.extra.length - 1; i >= 0; i--) {
    const fl = X.extra[i], py = fl.y;
    step(fl, true);
    if (fl.y < py - 100 && !boost) { X.extra.splice(i, 1); continue; }
    draw(g, fl);
  }
  g.globalAlpha = 1;
  // große, unscharfe Flocken ganz vorne
  for (const fl of X.near) step(fl, true);
  frontDirty = true;
}

// ---------------------------------------------------------------- Lichterkette
function buildLights() {
  lights?.remove();
  lights = document.createElement('div');
  lights.id = 'fx-lights';
  lights.setAttribute('aria-hidden', 'true');
  const sag = 15, y0 = -3;
  const segs = Math.max(4, Math.round(W / 190));
  const sw = W / segs;
  let path = '', html = '', idx = 0;
  for (let s = 0; s < segs; s++) {
    const x0 = s * sw, x1 = x0 + sw;
    path += `M${x0.toFixed(1)} ${y0} Q${(x0 + sw / 2).toFixed(1)} ${y0 + sag * 2} ${x1.toFixed(1)} ${y0} `;
    const n = 5;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = x0 + sw * t;
      const y = y0 + 4 * sag * t * (1 - t);
      const ang = Math.atan((4 * sag * (1 - 2 * t)) / sw) * 180 / Math.PI * 0.7;
      const c = XMAS_LIGHTS[idx % XMAS_LIGHTS.length];
      const dur = rnd(2.2, 3.6).toFixed(2);
      const delay = (-((idx * 0.21) % dur) - rnd(0, 0.4)).toFixed(2);
      html += `<i class="bulb" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--c:rgb(${c});--t:${dur}s;--d:${delay}s;transform:rotate(${ang.toFixed(1)}deg)"></i>`;
      idx++;
    }
  }
  lights.innerHTML = `<svg width="${W}" height="40" viewBox="0 0 ${W} 40"><path d="${path}" fill="none" stroke="${light ? '#2c4a37' : '#18301f'}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="${path}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width=".8" transform="translate(0,-.8)"/></svg>${html}`;
  document.body.append(lights);
}

// ================================================================ Silvester
const PAL = ['255,70,90', '255,200,80', '90,255,140', '80,170,255', '190,110,255', '255,110,210', '255,246,230', '90,240,255', '255,140,50'];
const N = { city: null, cityH: 0, beacons: [], glitter: [], spr: {}, flash: {}, star: null, queue: [], nextLaunch: 0 };

class Fireworks {
  constructor() { this.rockets = []; this.parts = []; this.flashes = []; }
  get busy() { return this.rockets.length + this.parts.length + this.flashes.length > 0; }
  launch(x, y0, ty, big = false) {
    const G = 0.05;
    const v = Math.sqrt(2 * G * Math.max(80, y0 - ty));
    this.rockets.push({ x, y: y0, vx: rnd(-0.45, 0.45), vy: -v, c: pick(PAL), big });
  }
  spark(x, y, vx, vy, c, life, drag, g, s, tw = false) {
    this.parts.push({ x, y, px: x, py: y, vx, vy, c, life, max: life, drag, g, s, tw });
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
      p.px = p.x; p.py = p.y;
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
      let path = groups.get(key);
      if (!path) { path = new Path2D(); groups.set(key, path); }
      path.moveTo(p.x - p.vx * 3, p.y - p.vy * 3); path.lineTo(p.x, p.y);
    }
    g.lineCap = 'round';
    for (const [key, path] of groups) {
      const [c, b] = key.split('|');
      const al = b === '2' ? 1 : b === '1' ? 0.6 : 0.28;
      g.strokeStyle = `rgb(${c})`;
      g.globalAlpha = al * 0.3; g.lineWidth = 5; g.stroke(path);
      g.globalAlpha = al; g.lineWidth = 1.8; g.stroke(path);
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
  nyeCity();
  N.nextLaunch = 0;
}

function nyeCity() {
  const ch = Math.round(Math.min(270, Math.max(150, H * 0.28)));
  N.cityH = ch;
  const c = document.createElement('canvas');
  c.width = Math.round(W * DPR); c.height = Math.round(ch * DPR);
  const g = c.getContext('2d');
  g.scale(DPR, DPR);
  // Lichtschein der Stadt über dem Horizont
  const haze = g.createLinearGradient(0, 0, 0, ch);
  haze.addColorStop(0, 'rgba(140,70,180,0)'); haze.addColorStop(0.6, light ? 'rgba(200,150,230,.18)' : 'rgba(140,70,180,.16)'); haze.addColorStop(1, light ? 'rgba(230,180,120,.25)' : 'rgba(255,170,90,.12)');
  g.fillStyle = haze; g.fillRect(0, 0, W, ch);
  const body = light ? ['#4b3f6b', '#3a3157'] : ['#0b0918', '#05040c'];
  N.beacons = [];
  const towerX = W * 0.63;
  const building = (x, bw, bh) => {
    const gr = g.createLinearGradient(0, ch - bh, 0, ch);
    gr.addColorStop(0, body[0]); gr.addColorStop(1, body[1]);
    g.fillStyle = gr; g.fillRect(x, ch - bh, bw, bh);
    for (let wy = ch - bh + 6; wy < ch - 6; wy += 9) {
      for (let wx = x + 4; wx < x + bw - 4; wx += 7) {
        const r = Math.random();
        if (r < 0.26) { g.fillStyle = `rgba(255,${rnd(190, 225) | 0},${rnd(110, 150) | 0},${rnd(0.45, 0.95).toFixed(2)})`; g.fillRect(wx, wy, 3, 4); }
        else if (r < 0.32) { g.fillStyle = `rgba(150,195,255,${rnd(0.35, 0.7).toFixed(2)})`; g.fillRect(wx, wy, 3, 4); }
      }
    }
  };
  let x = -10;
  while (x < W) {
    const bw = rnd(26, 84);
    let bh = rnd(0.22, 0.78) * ch;
    if (Math.random() < 0.1) bh = rnd(0.8, 0.95) * ch;
    if (Math.abs(x + bw / 2 - towerX) < 30) bh *= 0.5;
    building(x, bw, bh);
    if (bh > ch * 0.7) N.beacons.push({ x: x + bw / 2, y: ch - bh - 2, ph: rnd(0, TAU) });
    x += bw + rnd(-4, 3);
  }
  // Fernsehturm
  const tc = light ? '#3a3157' : '#06050d';
  g.fillStyle = tc;
  g.fillRect(towerX - 4, ch * 0.08, 8, ch * 0.92);
  g.beginPath(); g.moveTo(towerX - 14, ch); g.lineTo(towerX - 4, ch * 0.5); g.lineTo(towerX + 4, ch * 0.5); g.lineTo(towerX + 14, ch); g.fill();
  g.beginPath(); g.arc(towerX, ch * 0.3, 14, 0, TAU); g.fill();
  g.fillRect(towerX - 1.2, -2, 2.4, ch * 0.1);
  for (let i = -2; i <= 2; i++) { g.fillStyle = 'rgba(255,215,140,.85)'; g.fillRect(towerX + i * 5 - 1, ch * 0.3 - 1, 2, 2); }
  N.beacons.push({ x: towerX, y: 0, ph: 0 });
  N.city = c;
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
    fwBack.launch(rnd(Math.max(sideW + 40, W * 0.08), W * 0.96), H - N.cityH * 0.3, rnd(H * 0.1, H * 0.46), Math.random() < 0.18);
  }
  fwBack.update(f, dt);
  fwBack.draw(g);
  g.globalAlpha = 1;
  g.drawImage(N.city, 0, H - N.cityH, W, N.cityH);
  g.globalCompositeOperation = light ? 'source-over' : 'lighter';
  for (const b of N.beacons) {
    const on = Math.sin(t * 0.004 + b.ph) > 0.2;
    if (!on) continue;
    g.globalAlpha = 0.9;
    g.drawImage(N.spr['255,70,90'], b.x - 7, H - N.cityH + b.y - 7, 14, 14);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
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
  const busy = confetti.length || clickFlash.length || (fwFront && fwFront.busy) || (kind === 'xmas' && (X.burst.length || X.sleighFront || X.trailF?.length)) || finaleUntil > now();
  if (!busy && !frontDirty) return;
  const g = fctx;
  g.clearRect(0, 0, W, H);
  frontDirty = !!busy;
  if (kind === 'xmas') {
    X.trailF = X.trailF || [];
    if (X.sleighFront && !sleighStep(g, X.sleighFront, performance.now(), 'rgba(255,222,150,.96)', X.trailF, true)) X.sleighFront = null;
    drawTrail(g, X.trailF, f, dt);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (let i = X.burst.length - 1; i >= 0; i--) {
      const p = X.burst[i];
      const d = Math.pow(0.972, f);
      p.vx *= d; p.vy = p.vy * d + 0.035 * f; p.x += p.vx * f; p.y += p.vy * f; p.rot += p.vr * f; p.life -= dt;
      if (p.life <= 0) { X.burst[i] = X.burst[X.burst.length - 1]; X.burst.pop(); continue; }
      const a = Math.min(1, p.life / p.max * 1.6) * (0.75 + 0.25 * Math.sin(p.life * 0.02));
      g.globalAlpha = a;
      if (p.cr) {
        const c = Math.cos(p.rot), sn = Math.sin(p.rot);
        g.globalCompositeOperation = 'source-over';
        g.setTransform(DPR * c, DPR * sn, -DPR * sn, DPR * c, DPR * p.x, DPR * p.y);
        g.drawImage(X.spr.crystal, -p.s / 2, -p.s / 2, p.s, p.s);
        g.setTransform(DPR, 0, 0, DPR, 0, 0);
        g.globalCompositeOperation = light ? 'source-over' : 'lighter';
      } else g.drawImage(X.star, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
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

export function decorateHero(root = document) {
  const hero = root.querySelector?.('.hero');
  if (!hero) return;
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

// Seitenleiste: Mini-Countdown unter der Uhr und festliche Szene über „Einstellungen“
function buildSide() {
  sideCount?.remove(); sideDeco?.remove();
  sideCount = sideDeco = null;
  if (!kind) return;
  const clock = document.getElementById('clock');
  if (clock) { sideCount = document.createElement('div'); sideCount.className = 'side-count ' + kind; clock.after(sideCount); }
  const bottom = document.querySelector('.sidebar .nav-bottom');
  if (bottom) {
    sideDeco = document.createElement('div');
    sideDeco.className = 'side-deco ' + kind;
    sideDeco.setAttribute('aria-hidden', 'true');
    if (kind === 'party') {
      if (partyOn('dj')) {
        sideDeco.innerHTML = DJ_HTML;
        PF.djEls = { cones: [...sideDeco.querySelectorAll('.cone')], meters: [...sideDeco.querySelectorAll('.dj-meter i')] };
      } else { PF.djEls = null; sideDeco.classList.add('empty'); }
    } else sideDeco.innerHTML = (kind === 'xmas' ? SNOWMAN_SVG : CHAMPAGNE_SVG) + sideSparkles();
    bottom.before(sideDeco);
  }
  updateSide();
}
// Funkelnde Punkte über dem (statischen) Bild – eigene Elemente, damit nur Deckkraft/Lage animiert wird
function sideSparkles() {
  const pt = (x, y, c, sz, cls = 'tw') => `<i class="${cls}" style="left:${(x / 220 * 100).toFixed(1)}%;top:${(y / 110 * 100).toFixed(1)}%;--c:${c};--s:${sz}px;--d:${(-Math.random() * 2.4).toFixed(2)}s"></i>`;
  if (kind === 'xmas') {
    return [[27, 50, '#ff4d4d'], [35, 60, '#ffd166'], [22, 66, '#5ab0ff'], [40, 68, '#ff7ad9'], [58, 66, '#5dfc8f']].map(([x, y, c]) => pt(x, y, c, 4)).join('')
      + [[20, 18], [96, 10], [196, 22], [64, 34]].map(([x, y]) => pt(x, y, '#ffffff', 3)).join('')
      + pt(100, 56.5, '#ffcf70', 14, 'tw glow');
  }
  return [[81, 58], [84, 62], [79, 64], [139, 58], [136, 62], [141, 64]].map(([x, y]) => pt(x, y, '#fffbe6', 3, 'bub')).join('')
    + pt(110, 22, '#fde68a', 22, 'tw star');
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
  const n = now(), st = cdState(n);
  document.querySelectorAll('.fx-count').forEach((el) => renderCount(el, false));
  if (kind === 'party') { updateSide(); return; }
  if (st && !document.querySelector('.fx-count')) decorateHero(document);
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
  starBurst(W / 2 + sideW / 2, H * 0.45, 170);
  setTimeout(() => starBurst(rnd(sideW + 150, W * 0.45), H * 0.35, 90), 1400);
  setTimeout(() => starBurst(rnd(W * 0.6, W - 150), H * 0.3, 90), 2600);
  X.sleighFront = { t0: performance.now(), dur: 9000, y: H * 0.26, s: 1.7, dir: 1 };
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
  cancelAnimationFrame(raf); raf = 0;
  clearInterval(cdTimer); cdTimer = 0;
  stopStage();
  clearInterval(TM.timer); TM.timer = 0; TM.key = ''; TM.an = null;
  [back, front, lights, overlay, sideCount, sideDeco, auroraEl, PF.fogEl, PF.strobeEl, PF.btn].forEach((e) => e?.remove());
  back = front = lights = overlay = sideCount = sideDeco = auroraEl = PF.fogEl = PF.strobeEl = PF.btn = PF.djEls = null;
  PF.eqBars = [];
  confetti = []; clickFlash = []; fwFront = null; finaleUntil = 0;
  document.documentElement.classList.remove('fx-paused');
  document.querySelectorAll('.fx-count').forEach((e) => { e.parentElement?.classList.remove('has-count'); e.remove(); });
}
function frame(t, f, dt) {
  if (kind === 'xmas') xmasFrame(t, f); else if (kind === 'nye') nyeFrame(t, f, dt); else if (kind === 'party') partyFrame(t, f, dt);
  frontDirty = true;
  frontFrame(t, f, dt);
}
function loop(t) {
  raf = requestAnimationFrame(loop);
  const p = document.hidden || playerOpen() || store.settings?.animations === false;
  if (p !== paused) { paused = p; document.documentElement.classList.toggle('fx-paused', p); }
  if (p) { last = 0; return; }
  if (last && t - last < 30) return; // höchstens ~30 Bilder/s (wie der Hintergrund)
  const dt = last ? Math.min(66, t - last) : 33;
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
  requestAnimationFrame(() => { light = document.documentElement.dataset.mode === 'light'; build(); frame(performance.now(), 0, 0); });
});
addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
document.addEventListener('pointerdown', (e) => {
  if (kind !== 'nye' || e.button !== 0 || playerOpen() || store.settings?.animations === false) return;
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
  if (key !== TM.key) {
    tmReset(an, key);
    clearInterval(TM.timer); TM.timer = 0;
    if (an) TM.timer = setInterval(tmSample, 10);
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
  PF.cone = Object.fromEntries(PAL_P.map((c) => [c, sprite(256, (g, s) => {
    // weicher Lichtkegel: Spitze oben, nach unten breiter und schwächer
    const c2 = document.createElement('canvas'); c2.width = 256; c2.height = 256;
    for (let k = 0; k < 6; k++) {
      const w = 0.12 + k * 0.08, gr = g.createLinearGradient(0, 0, 0, s);
      gr.addColorStop(0, `rgba(${c},${0.32 - k * 0.04})`); gr.addColorStop(0.55, `rgba(${c},${0.12 - k * 0.015})`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(s / 2 - 2, 0); g.lineTo(s / 2 + 2, 0); g.lineTo(s / 2 + s * w, s); g.lineTo(s / 2 - s * w, s); g.closePath(); g.fill();
    }
  })]));
  PF.spot = Object.fromEntries([...PAL_P, '255,255,255'].map((c) => [c, glow(c, 32, 0.2, 0.5)]));
  PF.head = glow('255,255,255', 64, 0.08, 0.3);
  // Discokugel: 16 vorberechnete Drehstufen
  const R = 40;
  PF.ball = Array.from({ length: 16 }, (_, fi) => sprite(R * 2 + 8, (g, s) => {
    const cx = s / 2, cy = s / 2;
    const base = g.createRadialGradient(cx - R * 0.35, cy - R * 0.35, 4, cx, cy, R);
    base.addColorStop(0, '#d9dce6'); base.addColorStop(0.6, '#6b7080'); base.addColorStop(1, '#1d1f28');
    g.fillStyle = base; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    const rows = 12, cols = 24, off = fi / 16 * (TAU / cols);
    for (let r = 0; r < rows; r++) {
      const la0 = -Math.PI / 2 + (r / rows) * Math.PI, la1 = la0 + Math.PI / rows;
      for (let c = 0; c < cols; c++) {
        const lo = c / cols * TAU + off, lo1 = lo + TAU / cols * 0.86;
        if (Math.cos(lo) < 0 && Math.cos(lo1) < 0) continue;
        const p = (la, lon) => [cx + Math.sin(lon) * Math.cos(la) * R, cy + Math.sin(la) * R];
        const q = [p(la0 + 0.02, lo), p(la0 + 0.02, lo1), p(la1 - 0.02, lo1), p(la1 - 0.02, lo)];
        const hash = Math.abs(Math.sin(r * 12.9898 + c * 78.233) * 43758.5453) % 1;
        const lit = Math.cos(lo + 0.6) * 0.5 + 0.5 - (r / rows) * 0.25;
        const v = Math.round(90 + 150 * Math.max(0, Math.min(1, lit * 0.7 + hash * 0.45)));
        g.fillStyle = `rgb(${v},${v},${Math.min(255, v + 12)})`;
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
    const bx = cxm, by = PF.stage ? H * 0.16 : 92;
    const rot = t * 0.00035;
    for (const sp of PF.spots) {
      const a = sp.lon + rot, z = Math.cos(a);
      if (z < -0.1) continue;
      const x = cxm + Math.sin(a) * cw * 0.75, y = by + (sp.lat + 0.25) * H * 0.8;
      g.globalAlpha = Math.min(1, (z + 0.1) * 1.4) * (0.5 + lv * 0.5);
      const s = sp.s * (1 + B.pulse * 0.3);
      g.drawImage(PF.spot[sp.c === '255,255,255' ? sp.c : col(PAL_P.indexOf(sp.c))], x - s, y - s * 0.75, s * 2, s * 1.5);
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.strokeStyle = light ? 'rgba(60,60,80,.6)' : 'rgba(200,200,220,.5)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(bx, 0); g.lineTo(bx, by - 44); g.stroke();
    const fr = PF.ball[Math.floor(t / 70) % 16];
    g.drawImage(fr, bx - fr.width / 2, by - fr.height / 2);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (let k = 0; k < 3; k++) {
      const ph = t * 0.003 + k * 2.1, a = Math.pow(Math.max(0, Math.sin(ph)), 6);
      if (a < 0.05) continue;
      g.globalAlpha = a;
      g.drawImage(PF.star, bx - 30 + k * 22 - 18, by - 22 + k * 14 - 18, 36, 36);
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
    if (store.settings?.animations !== false) {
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
  if (PF.eqBars.length && PF.eqBars[0].isConnected) {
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
  document.querySelectorAll('.fx-count.party').forEach((el) => {
    el.querySelector('.pt-src').textContent = np.label === 'Party-Takt' ? 'Eigener Takt' : 'Läuft gerade · ' + np.label;
    el.querySelector('.pt-title').textContent = np.label === 'Party-Takt' ? 'Starte Radio oder Musik' : np.title;
    el.querySelector('.pt-sub').textContent = np.label === 'Party-Takt' ? 'Ohne Musik laufen die Lichter im eigenen Takt (einstellbar unter Einstellungen → Party-Effekte)' : np.sub;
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

const DJ_HTML = `<div class="dj">
  <div class="dj-spk"><i class="cone"></i><i class="tweet"></i></div>
  <div class="dj-desk">
    <div class="dj-tt"><i class="plat"></i><i class="arm"></i></div>
    <div class="dj-mix"><div class="dj-meter"><i></i></div><div class="dj-meter"><i></i></div><i class="fader"></i></div>
    <div class="dj-tt"><i class="plat"></i><i class="arm"></i></div>
  </div>
  <div class="dj-spk"><i class="cone"></i><i class="tweet"></i></div>
</div>`;

// ---------------------------------------------------------------- Bilder für die Seitenleiste
const SNOWMAN_SVG = `<svg viewBox="0 0 220 110" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="sd-snow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bccbe8"/></linearGradient>
  <radialGradient id="sd-ball" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bfcde9"/></radialGradient>
  <radialGradient id="sd-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffcf70" stop-opacity=".75"/><stop offset="1" stop-color="#ffcf70" stop-opacity="0"/></radialGradient>
</defs>
<g><circle cx="20" cy="18" r="1.4" fill="#fff"/><circle cx="96" cy="10" r="1.1" fill="#fde68a"/><circle cx="196" cy="22" r="1.3" fill="#fff"/><circle cx="64" cy="34" r="1" fill="#fff"/></g>
<g fill="#0f2a1e">
  <polygon points="30,30 43,54 37,54 48,74 12,74 23,54 17,54"/>
  <polygon points="56,46 65,62 61,62 69,76 43,76 51,62 47,62"/>
</g>
<g fill="#eef3ff"><polygon points="30,30 34,38 30,36 26,38"/><polygon points="56,46 59,52 56,51 53,52"/><path d="M14 73 Q30 69 46 73 L46 75 L14 75Z"/></g>
<g><circle cx="27" cy="50" r="1.6" fill="#ff4d4d"/><circle cx="35" cy="60" r="1.6" fill="#ffd166"/><circle cx="22" cy="66" r="1.6" fill="#5ab0ff"/><circle cx="40" cy="68" r="1.6" fill="#ff7ad9"/><circle cx="58" cy="66" r="1.4" fill="#5dfc8f"/></g>
<circle cx="100" cy="66" r="26" fill="url(#sd-glow)"/>
<rect x="98.6" y="56" width="2.8" height="30" fill="#2a2f3d"/><rect x="93" y="50" width="14" height="13" rx="2" fill="#2a2f3d"/><rect x="95.5" y="52.5" width="9" height="8" rx="1" fill="#ffd27a"/>
<path d="M0 110 V88 C30 78 60 84 90 81 C120 77 150 83 180 79 C200 77 212 82 220 84 V110Z" fill="url(#sd-snow)"/>
<rect x="66" y="72" width="18" height="14" rx="2" fill="#dc2626"/><rect x="73.5" y="72" width="3" height="14" fill="#fbbf24"/><rect x="66" y="77.5" width="18" height="3" fill="#fbbf24"/>
<path d="M75 72 q-5 -6 -8 -2 q2 3 8 2 q5 -6 8 -2 q-2 3 -8 2" fill="#fbbf24"/>
<rect x="114" y="76" width="13" height="11" rx="2" fill="#16a34a"/><rect x="119.2" y="76" width="2.6" height="11" fill="#fef3c7"/>
<circle cx="168" cy="74" r="17" fill="url(#sd-ball)"/><circle cx="168" cy="50" r="12.5" fill="url(#sd-ball)"/><circle cx="168" cy="31" r="9.5" fill="url(#sd-ball)"/>
<rect x="158" y="20" width="20" height="3" rx="1" fill="#1b1b24"/><rect x="161.5" y="7" width="13" height="14" rx="1.5" fill="#1b1b24"/><rect x="161.5" y="16.5" width="13" height="2.6" fill="#c81e3a"/>
<circle cx="164.5" cy="29.5" r="1.3" fill="#1b1b24"/><circle cx="171.5" cy="29.5" r="1.3" fill="#1b1b24"/>
<path d="M168 32.2 L178.5 34.2 L168 35.2Z" fill="#f97316"/>
<g fill="#1b1b24"><circle cx="164" cy="36.8" r=".8"/><circle cx="166.4" cy="37.8" r=".8"/><circle cx="169.6" cy="37.8" r=".8"/><circle cx="172" cy="36.8" r=".8"/></g>
<path d="M158 41 Q168 46 178 41 L178 44.6 Q168 49.6 158 44.6Z" fill="#dc2626"/><path d="M173 44 L176.5 59 L171.8 59 L170 45Z" fill="#b91c1c"/>
<g fill="#1b1b24"><circle cx="168" cy="49" r="1.4"/><circle cx="168" cy="55" r="1.4"/><circle cx="168" cy="69" r="1.6"/></g>
<path d="M157 49 L140 39 M145 42 L142 36 M179 49 L196 41 M191 43.5 L195 37" stroke="#5b3a24" stroke-width="2" stroke-linecap="round" fill="none"/>
</svg>`;

const CHAMPAGNE_SVG = `<svg viewBox="0 0 220 110" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="sd-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b8"/><stop offset="1" stop-color="#e0a92e"/></linearGradient>
  <radialGradient id="sd-spark" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".3" stop-color="#fde68a" stop-opacity=".8"/><stop offset="1" stop-color="#fde68a" stop-opacity="0"/></radialGradient>
</defs>
<g>
  <rect x="30" y="20" width="5" height="8" rx="1" fill="#e879f9" transform="rotate(25 32 24)"/><rect x="180" y="30" width="5" height="8" rx="1" fill="#38bdf8" transform="rotate(-30 182 34)"/>
  <rect x="58" y="60" width="4" height="7" rx="1" fill="#fde68a" transform="rotate(60 60 63)"/><rect x="160" y="70" width="4" height="7" rx="1" fill="#fb7185" transform="rotate(-50 162 73)"/>
  <circle cx="45" cy="44" r="2.2" fill="#a3e635"/><circle cx="172" cy="52" r="2.2" fill="#fde68a"/><circle cx="196" cy="16" r="1.8" fill="#fff"/><circle cx="20" cy="70" r="1.8" fill="#38bdf8"/>
</g>
<g transform="translate(96 104) rotate(-17)">
  <path d="M-11 -84 L11 -84 L7.5 -40 Q0 -31 -7.5 -40 Z" fill="rgba(255,255,255,.12)" stroke="currentColor" stroke-width="1.4"/>
  <path d="M-10.2 -72 L10.2 -72 L7.5 -40 Q0 -31 -7.5 -40 Z" fill="url(#sd-gold)"/>
  
  <rect x="-1.3" y="-35" width="2.6" height="33" fill="currentColor"/><ellipse cx="0" cy="-1" rx="11" ry="2.6" fill="currentColor"/>
</g>
<g transform="translate(124 104) rotate(17)">
  <path d="M-11 -84 L11 -84 L7.5 -40 Q0 -31 -7.5 -40 Z" fill="rgba(255,255,255,.12)" stroke="currentColor" stroke-width="1.4"/>
  <path d="M-10.2 -72 L10.2 -72 L7.5 -40 Q0 -31 -7.5 -40 Z" fill="url(#sd-gold)"/>
  
  <rect x="-1.3" y="-35" width="2.6" height="33" fill="currentColor"/><ellipse cx="0" cy="-1" rx="11" ry="2.6" fill="currentColor"/>
</g>
<path d="M110 8 L112 20 L124 22 L112 24 L110 36 L108 24 L96 22 L108 20Z" fill="#fff"/>
</svg>`;

