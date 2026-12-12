// Gelenkpunkte in der 1086 × 362 großen Entwurfsfläche. Die freigestellten
// Teile behalten die doppelte Auflösung der Vorlage auch für das Finale.
function part(source, x, y, w, h, outline) {
  const tile = document.createElement('canvas');
  tile.width = w * 2;
  tile.height = h * 2;
  const g = tile.getContext('2d');
  g.setTransform(2, 0, 0, 2, -2 * x, -2 * y);
  g.clip(new Path2D(outline));
  g.drawImage(source, 0, 0, 1086, 362);
  return ctx => ctx.drawImage(tile, x, y, w, h);
}

function joint(ctx, x, y, radians, draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(radians);
  ctx.translate(-x, -y);
  draw(ctx);
  ctx.restore();
}

function harness(g, from, to, sag) {
  g.beginPath();
  g.moveTo(...from);
  g.quadraticCurveTo((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + sag, ...to);
  g.strokeStyle = '#713509'; g.lineWidth = 5; g.stroke();
  g.strokeStyle = '#f8c963'; g.lineWidth = 2.3; g.stroke();
}

// Unterschenkel drehen sich im lokalen Koordinatensystem des Oberschenkels.
function leg(g, limb, x, y, angle, bend, far) {
  const { hip, knee, upper, lower } = limb;
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  if (far) g.scale(.94, .94);
  g.translate(-hip[0], -hip[1]);
  joint(g, ...knee, bend, lower);
  upper(g);
  g.restore();
}

export function prepareSleigh() {
  const image = new Image();
  image.src = '/art/schlitten.webp';
  return image.decode().then(() => buildRig(image));
}

function buildRig(image) {
  const cut = (...args) => part(image, ...args);
  const carriage = cut(0, 44, 377, 280,
    'M0 45 H89 L112 82 L133 81 L151 97 L188 97 L221 109 L234 126 L213 143 L244 158 L282 151 L292 160 L337 157 L357 177 L355 229 L367 244 L372 254 L379 325 H0Z');
  const face = cut(89, 29, 151, 110,
    'M89 29 H241 V116 L230 125 L211 121 L168 103 L151 104 L136 116 L129 106 L142 82 L89 80Z');
  const arm = cut(143, 99, 150, 69,
    'M147 107 Q159 93 183 110 L215 123 L250 112 L291 120 V139 L282 152 L241 154 L237 168 L200 162 L158 149 Q138 141 147 107Z');
  const hind = {
    hip: [456,204], knee: [426,234],
    upper: cut(413,190,75,53,'M416 230 L437 209 L437 195 L480 194 L477 220 L426 242 L415 241Z'),
    lower: cut(380,224,55,72,'M380 286 L420 228 L433 229 L432 237 L402 297 H380Z')
  };
  const fore = {
    hip: [543,209], knee: [583,212],
    upper: cut(525,193,70,34,'M525 194 L548 198 L599 201 L593 221 L572 218 L531 223Z'),
    lower: cut(534,207,65,66,'M537 253 L558 245 L579 209 H596 L589 233 L551 272 H534Z')
  };
  // Hintere Hufe kommen beim Galopp etwas später unter den Körper.
  const team = [
    { x: 426, y: 0, outline: 'M423 150 L466 146 L526 146 L577 164 L584 190 L568 204 L551 207 L541 221 L477 222 L447 213 L436 193 L438 183 L422 178Z' },
    { x: 654, y: 0, outline: 'M649 149 L698 145 L755 145 L803 166 L812 191 L788 209 L770 222 L700 218 L666 209 L665 188 L648 180Z' },
    { x: 879, y:-6, outline: 'M871 149 L907 142 L987 142 L1035 159 L1033 187 L1019 198 L995 217 L918 224 L894 210 L891 189 L870 185Z' }
  ].map(({ x, y, outline }) => ({
    x, y, body: cut(x - 10, 140, 180, 90, outline),
    head: cut(x + 33, 29, 165, 162, `M${x+30} 27 h166 V${176+y} L${x+153} ${186+y} L${x+96} ${149+y} L${x+44} 135Z`)
  }));

  return function draw(g, time, red, warm) {
    const stride = time * .0068;
    const poses = team.map(({ x, y }, i) => {
      const phase = stride - i * .91;
      const dy = 9 * Math.sin(phase * 2) + 6 * Math.sin(stride * .44 + i) + y;
      const dx = 4 * Math.cos(phase);
      return { x, dx, dy, phase };
    });
    const nod = Math.sin(stride * .54);
    const hand = -5 * nod + 3 * Math.sin(stride * 2);
    const first = poses[0];
    harness(g, [281,135+hand], [first.x+66+first.dx,190+first.dy], 4 + nod * 6);
    harness(g, [275,140+hand], [first.x+66+first.dx,190+first.dy], 29 + nod * 8);
    for (let i = 1; i < team.length; i++) {
      const a = poses[i-1], b = poses[i];
      harness(g, [a.x+149+a.dx,188+a.dy], [b.x+69+b.dx,191+b.dy], 16 + 6 * Math.sin(b.phase));
    }
    team.forEach(({ body, head, y }, i) => {
      const { x, dx, dy, phase } = poses[i];
      g.save();
      g.translate(dx, dy - y);
      const hip = x+31, shoulder = x+116;
      const strideHind = p => -.25 + .69 * Math.cos(p);
      const strideFore = p => -.16 + .57 * Math.cos(p + .53);
      leg(g, hind, hip-5, 204, strideHind(phase-.83), .46 * Math.sin(phase-.83), true);
      leg(g, fore, shoulder-6, 206+y, strideFore(phase-.88), -.68 + .59 * Math.sin(phase-.88), true);
      body(g);
      leg(g, hind, hip, 204, strideHind(phase), .46 * Math.sin(phase), false);
      leg(g, fore, shoulder, 206+y, strideFore(phase), -.68 + .59 * Math.sin(phase), false);
      joint(g, x+130, 158+y, .082 * Math.sin(phase*2-.5), ctx => {
        head(ctx);
        if (i === 2) {
          ctx.globalCompositeOperation = 'lighter';
          const r = 17 + 3 * Math.sin(time * .006);
          ctx.drawImage(red, 1060-r, 114-r, 2*r, 2*r);
        }
      });
      g.restore();
    });
    carriage(g);
    // Dunkle Falten unter dem beweglichen Ärmel.
    g.fillStyle = '#681010';
    g.beginPath(); g.ellipse(190, 133, 49, 26, .21, 0, 2*Math.PI); g.fill();
    joint(g, 175, 101, .057 * nod, face);
    joint(g, 165, 123, hand / 116, arm);
    g.save();
    g.globalCompositeOperation = 'lighter';
    const radius = 44 + 5 * Math.sin(time * .009);
    g.drawImage(warm, 78-radius, 221-radius, radius*2, radius*2);
    g.restore();
  };
}
