// Klang-Visualisierungen für Hintergründe (z. B. Kopfbereich des laufenden Radiosenders)
// Jede Instanz hält ihren eigenen Zustand (geglättete Werte, Spitzen, Partikel).

export const VIZ_STYLES = [
  ['classic', 'Einfache Balken'],
  ['neon', 'Neon-Balken'],
  ['mirror', 'Spiegel-Equalizer'],
  ['scope', 'Oszilloskop'],
  ['spectrum', 'Spektrum'],
  ['ring', 'Ring um die Platte'],
  ['particles', 'Partikelsturm'],
  ['tunnel', 'Lichttunnel'],
  ['aurora', 'Polarlicht'],
  ['led', 'LED-Anzeige'],
  ['off', 'Aus'],
];

export function hexA(hex, a) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(hex).trim());
  if (!m) return `rgba(127,92,255,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}
function mix(c1, c2, p) {
  const a = /^#?(..)(..)(..)$/.exec(c1.trim()), b = /^#?(..)(..)(..)$/.exec(c2.trim());
  if (!a || !b) return c1;
  const ch = (i) => Math.round(parseInt(a[i], 16) * (1 - p) + parseInt(b[i], 16) * p);
  return `rgb(${ch(1)},${ch(2)},${ch(3)})`;
}

export class Visualizer {
  constructor() {
    this.smooth = [];   // geglättete Bandwerte
    this.peaks = [];    // fallende Spitzen-Kappen
    this.parts = [];    // Partikel
    this.rings = [];    // Tunnel-Ringe
    this.lastBass = 0;
    this.style = null;
  }

  // Frequenzen auf n Bänder (logarithmisch verteilt) und weich glätten
  bands(freq, n, live, t) {
    if (this.smooth.length !== n) { this.smooth = new Array(n).fill(0); this.peaks = new Array(n).fill(0); this.floor = new Array(n).fill(0.3); this.ceil = new Array(n).fill(0.6); }
    const usable = Math.floor((freq?.length || 1) * 0.72);
    for (let i = 0; i < n; i++) {
      let v;
      if (live) {
        const a = Math.floor(Math.pow(i / n, 1.7) * usable);
        const b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.7) * usable));
        let s = 0;
        for (let k = a; k < b; k++) s += freq[k];
        v = s / (b - a) / 255;
        // automatische Aussteuerung je Band: üblichen Pegel (floor) und jüngste Spitzen (ceil) mitführen
        // und nur die Abweichung zeigen – so bewegt sich jede Musik, auch laute, komprimierte
        this.floor[i] += (v - this.floor[i]) * 0.025;
        this.ceil[i] = Math.max(v, this.ceil[i] - 0.0022);
        const lo = this.floor[i] * 0.78;
        const norm = Math.max(0, Math.min(1, (v - lo) / Math.max(0.1, this.ceil[i] - lo)));
        v = 0.04 + Math.pow(norm, 1.25) * 0.94;
      } else v = 0.05 + 0.035 * Math.sin(t * 1.4 + i * 0.32);
      const cur = this.smooth[i];
      this.smooth[i] = v > cur ? cur + (v - cur) * 0.55 : cur + (v - cur) * 0.14; // schneller Anstieg, weiches Abklingen
      this.peaks[i] = Math.max(this.smooth[i], this.peaks[i] - 0.008);
    }
    return this.smooth;
  }

  draw(style, g, w, h, data, colors, t, opts = {}) {
    const [c1, c2] = colors;
    const live = !!data;
    if (style !== this.style) { this.style = style; this.parts = []; this.rings = []; g.clearRect(0, 0, w, h); }
    // Stile mit Bewegungsschleier: altes Bild nur teilweise ausblenden
    const trails = style === 'scope' || style === 'particles' || style === 'tunnel' || style === 'ring';
    if (trails) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = `rgba(0,0,0,${style === 'particles' ? 0.16 : style === 'ring' ? 0.35 : 0.22})`;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    } else g.clearRect(0, 0, w, h);
    if (style === 'off') return;

    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    // Bass direkt aus den tiefsten Frequenzen (eigene Glättung, damit die Balken-Glättung erhalten bleibt)
    let rawBass = 0.06 + 0.03 * Math.sin(t * 1.3);
    if (live) { let s = 0; const k = Math.max(4, Math.floor(data.freq.length * 0.012)); for (let i = 1; i <= k; i++) s += data.freq[i]; rawBass = Math.pow(s / k / 255, 1.6); }
    this.bassS = (this.bassS || 0) + (rawBass - (this.bassS || 0)) * (rawBass > (this.bassS || 0) ? 0.6 : 0.12);
    const bass = this.bassS;
    const kick = Math.max(0, bass - this.lastBass);
    this.lastBass = bass;

    // Einfache Balken haben keinen Leuchtschein → direkt zeichnen
    if (style === 'classic') { g.save(); this.classic(g, w, h, data, live, t, grad); g.restore(); return; }

    // Alle anderen Stile: Formen scharf auf eine eigene Ebene zeichnen (ohne shadowBlur je Form –
    // das rechnet WebKitGTK auf dem Prozessor und war bei >100 Formen × 60 Bildern/s sehr teuer).
    // Der Leuchtschein entsteht danach EINMAL pro Bild aus verkleinerten Kopien der Ebene.
    const L = this.layer(w, h);
    L.clearRect(0, 0, w, h);
    L.save();
    if (style === 'neon') this.neon(L, w, h, data, live, t, c1, c2, grad);
    else if (style === 'mirror') this.mirror(L, w, h, data, live, t, c1, c2);
    else if (style === 'scope') this.scope(L, w, h, data, live, t, c1, c2, grad);
    else if (style === 'spectrum') this.spectrum(L, w, h, data, live, t, c1, c2, grad);
    else if (style === 'ring') this.ring(L, w, h, data, live, t, c1, c2, { ...opts, mainCtx: g }, bass);
    else if (style === 'particles') this.particles(L, w, h, live, t, c1, c2, opts, bass, kick);
    else if (style === 'tunnel') this.tunnel(L, w, h, live, t, c1, c2, opts, bass, kick);
    else if (style === 'aurora') this.aurora(L, w, h, data, live, t, c1, c2);
    else if (style === 'led') this.led(L, w, h, data, live, t, c1, c2);
    L.restore();
    // Leuchtschein: auf 1/4 und 1/10 verkleinern, weich wieder vergrößern (wirkt wie ein Weichzeichner)
    const s1 = this.small1, s2 = this.small2;
    s1.g.clearRect(0, 0, s1.c.width, s1.c.height);
    s1.g.drawImage(this.layerCanvas, 0, 0, s1.c.width, s1.c.height);
    s2.g.clearRect(0, 0, s2.c.width, s2.c.height);
    s2.g.drawImage(s1.c, 0, 0, s2.c.width, s2.c.height);
    g.save();
    g.imageSmoothingEnabled = true;
    g.globalCompositeOperation = 'lighter';
    // bei Stilen mit Schleier bleibt der Schein mehrere Bilder stehen → schwächer auftragen
    const k = trails ? 0.4 : 1;
    g.globalAlpha = 0.75 * k; g.drawImage(s2.c, 0, 0, w, h);
    g.globalAlpha = 0.6 * k; g.drawImage(s1.c, 0, 0, w, h);
    // scharfe Formen darüber (bei Stilen mit Schleier additiv wie bisher)
    g.globalCompositeOperation = trails ? 'lighter' : 'source-over';
    g.globalAlpha = 1; g.drawImage(this.layerCanvas, 0, 0);
    g.restore();
  }

  // Zeichenebene und Leuchtschein-Puffer passend zur Größe bereitstellen
  layer(w, h) {
    if (!this.layerCanvas) {
      const mk = () => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d') }; };
      const l = mk(); this.layerCanvas = l.c; this.layerCtx = l.g;
      this.small1 = mk(); this.small2 = mk();
      // shadowBlur auf der Ebene wirkungslos machen – der Schein kommt aus dem gemeinsamen Schritt oben
      Object.defineProperty(this.layerCtx, 'shadowBlur', { get: () => 0, set: () => {} });
    }
    if (this.layerCanvas.width !== w || this.layerCanvas.height !== h) {
      this.layerCanvas.width = w; this.layerCanvas.height = h;
      this.small1.c.width = Math.max(1, Math.round(w / 4)); this.small1.c.height = Math.max(1, Math.round(h / 4));
      this.small2.c.width = Math.max(1, Math.round(w / 10)); this.small2.c.height = Math.max(1, Math.round(h / 10));
    }
    return this.layerCtx;
  }

  // einfache, ruhige Balken (das ursprüngliche Aussehen der Radio-Leiste)
  classic(g, w, h, data, live, t, grad) {
    const bars = 96, bw = w / bars;
    g.fillStyle = grad;
    for (let i = 0; i < bars; i++) {
      let v;
      if (live) v = data.freq[Math.floor((i / bars) * data.freq.length * 0.85)] / 255;
      else v = 0.04;
      const bh = Math.max(2, v * h * 0.95);
      g.globalAlpha = 0.25 + v * 0.6;
      g.fillRect(i * bw + 1, h - bh, bw - 2, bh);
    }
  }

  // Neon-Balken mit fallenden Spitzen und Spiegelung
  neon(g, w, h, data, live, t, c1, c2, grad) {
    const n = Math.max(32, Math.min(96, Math.floor(w / 18)));
    const v = this.bands(data?.freq, n, live, t);
    const base = h * 0.78, bw = w / n, bwid = bw * 0.58;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const x = i * bw + (bw - bwid) / 2;
      const bh = Math.max(3, v[i] * base * 0.95);
      const col = mix(c1, c2, i / n);
      const lg = g.createLinearGradient(0, base - bh, 0, base);
      lg.addColorStop(0, col); lg.addColorStop(1, hexA(c1, 0.35));
      g.shadowColor = col; g.shadowBlur = 16 + v[i] * 20;
      g.fillStyle = lg;
      g.globalAlpha = 0.55 + v[i] * 0.45;
      rr(g, x, base - bh, bwid, bh, Math.min(4, bwid / 2));
      // Spitzen-Kappe
      const py = base - this.peaks[i] * base * 0.95 - 6;
      g.globalAlpha = 0.9; g.fillStyle = '#ffffff'; g.shadowColor = col; g.shadowBlur = 12;
      rr(g, x, py, bwid, 3, 1.5);
      // Spiegelung
      g.shadowBlur = 0;
      const rg = g.createLinearGradient(0, base, 0, base + bh * 0.5);
      rg.addColorStop(0, hexA(c2, 0.28)); rg.addColorStop(1, hexA(c2, 0));
      g.fillStyle = rg; g.globalAlpha = 1;
      rr(g, x, base + 3, bwid, bh * 0.5, Math.min(4, bwid / 2));
    }
  }

  // symmetrischer Equalizer aus der Mitte heraus, nach links und rechts gespiegelt
  mirror(g, w, h, data, live, t, c1, c2) {
    const half = Math.max(20, Math.min(56, Math.floor(w / 36)));
    const v = this.bands(data?.freq, half, live, t);
    const bw = w / (half * 2), bwid = bw * 0.56;
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < half * 2; k++) {
      const i = k < half ? half - 1 - k : k - half;
      const val = v[i];
      const bh = Math.max(4, val * h * 0.86);
      const x = k * bw + (bw - bwid) / 2;
      const col = mix(c2, c1, i / half);
      g.shadowColor = col; g.shadowBlur = 14 + val * 24;
      const lg = g.createLinearGradient(0, (h - bh) / 2, 0, (h + bh) / 2);
      lg.addColorStop(0, hexA(c1, 0.2)); lg.addColorStop(0.5, col); lg.addColorStop(1, hexA(c1, 0.2));
      g.fillStyle = lg; g.globalAlpha = 0.5 + val * 0.5;
      rr(g, x, (h - bh) / 2, bwid, bh, bwid / 2);
    }
  }

  // leuchtendes Oszilloskop mit Nachleuchten
  scope(g, w, h, data, live, t, c1, c2, grad) {
    const arr = live ? data.wave : null;
    g.globalCompositeOperation = 'lighter';
    g.lineJoin = 'round';
    const layers = [[6, 0.18, 1.25], [3, 0.55, 1], [1.4, 1, 1]];
    for (const [lw, alpha, gain] of layers) {
      g.lineWidth = lw; g.strokeStyle = grad; g.globalAlpha = alpha;
      g.shadowColor = c2; g.shadowBlur = 22;
      g.beginPath();
      const N = 240;
      for (let i = 0; i <= N; i++) {
        const x = (i / N) * w;
        const env = Math.sin((i / N) * Math.PI); // an den Rändern ausklingen
        let y;
        if (arr) y = h / 2 + ((arr[Math.floor((i / N) * (arr.length - 1))] - 128) / 128) * h * 0.55 * gain * env;
        else y = h / 2 + Math.sin(i * 0.1 + t * 2.2) * h * 0.05 * env;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
  }

  // weiche Klangkurve, gespiegelt nach oben und unten
  spectrum(g, w, h, data, live, t, c1, c2, grad) {
    const n = 72;
    const v = this.bands(data?.freq, n, live, t);
    const mid = h * 0.62;
    const path = (sign, scale) => {
      g.beginPath();
      g.moveTo(0, mid);
      const pts = v.map((val, i) => [(i / (n - 1)) * w, mid - sign * Math.max(2, val * h * scale)]);
      g.lineTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        g.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      }
      g.lineTo(w, mid);
    };
    const fillUp = g.createLinearGradient(0, 0, 0, mid);
    fillUp.addColorStop(0, hexA(c2, 0.85)); fillUp.addColorStop(1, hexA(c1, 0.15));
    path(1, 0.6); g.closePath(); g.fillStyle = fillUp; g.globalAlpha = 0.85; g.fill();
    g.globalCompositeOperation = 'lighter';
    path(1, 0.6); g.strokeStyle = grad; g.lineWidth = 2.5; g.shadowColor = c2; g.shadowBlur = 18; g.globalAlpha = 1; g.stroke();
    g.shadowBlur = 0; g.globalCompositeOperation = 'source-over';
    const fillDown = g.createLinearGradient(0, mid, 0, h);
    fillDown.addColorStop(0, hexA(c1, 0.35)); fillDown.addColorStop(1, hexA(c1, 0));
    path(-1, 0.32); g.closePath(); g.fillStyle = fillDown; g.globalAlpha = 0.8; g.fill();
  }

  // Strahlen rund um die Schallplatte, leicht rotierend, Bass lässt sie glühen
  ring(g, w, h, data, live, t, c1, c2, opts, bass) {
    const cx = opts.cx ?? w / 2, cy = opts.cy ?? h / 2;
    const r0 = (opts.r ?? Math.min(w, h) * 0.3) * (1 + bass * 0.08);
    const n = 120;
    const v = this.bands(data?.freq, n / 2, live, t);
    // weicher Hintergrundschein: direkt auf die sichtbare Fläche (wie bisher), nicht auf die Leucht-Ebene
    const bg = opts.mainCtx || g;
    const glow = bg.createRadialGradient(cx, cy, r0 * 0.7, cx, cy, r0 * (2 + bass * 2.5));
    glow.addColorStop(0, hexA(c2, 0.3 + bass * 0.4)); glow.addColorStop(1, hexA(c1, 0));
    bg.save(); bg.globalCompositeOperation = 'source-over'; bg.fillStyle = glow; bg.fillRect(0, 0, w, h); bg.restore();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const val = v[i < n / 2 ? i : n - 1 - i];
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2 + t * 0.12;
      const len = 4 + val * Math.max(w, h) * 0.22;
      const col = mix(c1, c2, i < n / 2 ? i / (n / 2) : (n - i) / (n / 2));
      g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 10;
      g.globalAlpha = 0.35 + val * 0.65; g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      g.lineTo(cx + Math.cos(ang) * (r0 + len), cy + Math.sin(ang) * (r0 + len));
      g.stroke();
    }
  }

  // Partikel fliegen aus der Platte heraus, Bassschläge lösen Schübe aus
  particles(g, w, h, live, t, c1, c2, opts, bass, kick) {
    const cx = opts.cx ?? w / 2, cy = opts.cy ?? h / 2;
    const spawn = live ? Math.floor(2 + bass * 10 + kick * 160) : 1;
    for (let i = 0; i < spawn && this.parts.length < 700; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (0.6 + Math.random() * 1.8) * (1 + bass * 4 + kick * 14);
      this.parts.push({ x: cx + Math.cos(ang) * 40, y: cy + Math.sin(ang) * 40, vx: Math.cos(ang) * sp * 1.6, vy: Math.sin(ang) * sp, life: 1, size: 1 + Math.random() * 2.4, col: Math.random() < 0.5 ? c1 : c2 });
    }
    g.globalCompositeOperation = 'lighter';
    const boost = 1 + bass * 1.5;
    this.parts = this.parts.filter((p) => {
      p.x += p.vx * boost; p.y += p.vy * boost;
      p.vx *= 1.012; p.vy *= 1.012;
      p.life -= 0.009;
      if (p.life <= 0 || p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) return false;
      g.globalAlpha = Math.min(1, p.life * 1.4);
      g.fillStyle = p.col; g.shadowColor = p.col; g.shadowBlur = 8;
      g.beginPath(); g.arc(p.x, p.y, p.size * (0.6 + bass), 0, Math.PI * 2); g.fill();
      return true;
    });
  }

  // Lichtringe wachsen aus der Platte nach außen, jeder Bassschlag erzeugt einen neuen
  tunnel(g, w, h, live, t, c1, c2, opts, bass, kick) {
    const cx = opts.cx ?? w / 2, cy = opts.cy ?? h / 2;
    const last = this.rings[this.rings.length - 1];
    if ((live && kick > 0.035) || !last || last.r > 70) this.rings.push({ r: 30, a: 0.5 + Math.min(0.5, kick * 8), col: this.rings.length % 2 ? c1 : c2 });
    g.globalCompositeOperation = 'lighter';
    this.rings = this.rings.filter((rg) => {
      rg.r += 2.2 + rg.r * 0.018 + bass * 6;
      rg.a *= 0.985;
      if (rg.r > Math.hypot(w, h) || rg.a < 0.02) return false;
      g.strokeStyle = rg.col; g.shadowColor = rg.col; g.shadowBlur = 20;
      g.globalAlpha = rg.a; g.lineWidth = 2 + rg.r * 0.012;
      g.beginPath(); g.ellipse(cx, cy, rg.r * 1.6, rg.r, 0, 0, Math.PI * 2); g.stroke();
      return true;
    });
  }

  // wehende Lichtvorhänge, deren Höhe der Musik folgt
  aurora(g, w, h, data, live, t, c1, c2) {
    const n = 40;
    const v = this.bands(data?.freq, n, live, t);
    g.globalCompositeOperation = 'lighter';
    const layers = [[c1, 0, 0.9], [c2, 1.7, 0.75], [mix(c1, c2, 0.5), 3.1, 0.6]];
    for (const [col, ph, k] of layers) {
      g.beginPath();
      const pts = [];
      for (let i = 0; i <= 160; i++) {
        const x = (i / 160) * w;
        // weich zwischen den Bändern überblenden (Kosinus), damit keine Treppenstufen entstehen
        const fpos = (i / 160) * (n - 1), i0 = Math.floor(fpos), i1 = Math.min(n - 1, i0 + 1), f = (1 - Math.cos((fpos - i0) * Math.PI)) / 2;
        const val = v[i0] * (1 - f) + v[i1] * f;
        const y = h * 0.9 - (h * 0.18 + val * h * 0.75 * k) - Math.sin(i * 0.06 + t * 0.9 + ph) * h * 0.08 - Math.sin(i * 0.021 + t * 0.4 + ph) * h * 0.06;
        pts.push([x, y]);
      }
      g.moveTo(0, h);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(w, h);
      g.closePath();
      const fill = g.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, hexA(col, 0));
      fill.addColorStop(0.35, hexA(col, 0.38));
      fill.addColorStop(1, hexA(col, 0.04));
      g.fillStyle = fill; g.globalAlpha = 1; g.fill();
      // leuchtende Kante
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = hexA(col, 0.9); g.lineWidth = 2; g.shadowColor = col; g.shadowBlur = 18; g.stroke();
      g.shadowBlur = 0;
    }
  }

  // LED-Raster wie bei einer Stereoanlage, mit Spitzen-Punkt
  led(g, w, h, data, live, t, c1, c2) {
    const cols = Math.max(24, Math.min(80, Math.floor(w / 20)));
    const rows = Math.max(8, Math.floor(h / 15));
    const v = this.bands(data?.freq, cols, live, t);
    const cw = w / cols, rh = h / rows, rad = Math.min(cw, rh) * 0.32;
    for (let c = 0; c < cols; c++) {
      const lit = Math.round(v[c] * rows);
      const peak = Math.min(rows - 1, Math.round(this.peaks[c] * rows));
      for (let r = 0; r < rows; r++) {
        const pos = r / rows;
        const col = pos > 0.82 ? '#ff4d6d' : pos > 0.6 ? '#ffd166' : mix(c1, c2, c / cols);
        const on = r < lit || r === peak;
        g.fillStyle = col;
        g.globalAlpha = on ? 0.95 : 0.07;
        g.shadowColor = col; g.shadowBlur = on ? 10 : 0;
        g.beginPath(); g.arc(c * cw + cw / 2, h - r * rh - rh / 2, rad, 0, Math.PI * 2); g.fill();
      }
    }
  }
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  g.fill();
}

// Kopfbereich und Wiedergabeleiste nutzen denselben Audioknoten. Die Messdaten
// werden pro Bild nur einmal abgeholt, die Darstellungsstile bleiben unabhängig.
const samples = new WeakMap();
function spectrum(node, now) {
  if (!node) return null;
  let data = samples.get(node);
  if (!data || data.wave.length !== node.fftSize) {
    data = { freq: new Uint8Array(node.frequencyBinCount), wave: new Uint8Array(node.fftSize) };
    samples.set(node, data);
  }
  if (data.time !== now) {
    node.getByteFrequencyData(data.freq);
    node.getByteTimeDomainData(data.wave);
    data.time = now;
  }
  return data;
}

const visible = new Set();
let frameId = 0;
function paintVisualizers(now) {
  frameId = 0;
  if (!document.hidden && document.getElementById('lightbox').hidden && document.getElementById('player').hidden) {
    for (const draw of visible) draw(now);
  }
  if (visible.size) frameId = requestAnimationFrame(paintVisualizers);
}

export function mountVisualizer(canvas, { kind, anchor, style, source, inset = 4 }) {
  const g = canvas.getContext('2d');
  const viz = new Visualizer();
  let dirty = true, onscreen = false, dpr, colors, opts;
  const invalidate = () => { dirty = true; };
  function measure() {
    dpr = Math.min(2, devicePixelRatio || 1);
    const cs = getComputedStyle(document.documentElement);
    colors = [1, 2].map(i => cs.getPropertyValue(`--${kind}-${i}`).trim());
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    opts = {};
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      // Die gedrehte Schallplatte hat ein veränderliches Außenrechteck, aber einen festen Radius.
      opts = { cx: (a.left - rect.left + a.width / 2) * dpr, cy: (a.top - rect.top + a.height / 2) * dpr,
        r: (anchor.offsetWidth / 2 + inset) * dpr };
    }
    dirty = false;
  }
  function draw(now) {
    if (dirty || dpr !== Math.min(2, devicePixelRatio || 1)) measure();
    if (canvas.width && canvas.height) {
      viz.draw(style(), g, canvas.width, canvas.height, spectrum(source(), now), colors, now / 1000, opts);
    }
  }
  function sync() {
    if (onscreen && style() !== 'off') {
      visible.add(draw);
      if (!frameId) frameId = requestAnimationFrame(paintVisualizers);
    } else {
      visible.delete(draw);
      if (style() === 'off') g.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  const intersection = new IntersectionObserver(([entry]) => { onscreen = entry.isIntersecting; sync(); });
  const sizes = new ResizeObserver(invalidate);
  sizes.observe(canvas);
  if (anchor) sizes.observe(anchor);
  intersection.observe(canvas);
  addEventListener('mode:change', invalidate);
  addEventListener('resize', invalidate);
  return {
    sync,
    stop() {
      visible.delete(draw);
      sizes.disconnect();
      intersection.disconnect();
      removeEventListener('mode:change', invalidate);
      removeEventListener('resize', invalidate);
      g.clearRect(0, 0, canvas.width, canvas.height);
    }
  };
}
