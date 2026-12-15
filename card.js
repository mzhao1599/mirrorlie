// The printable "how to view" card (PNG, 1200 x 1900, about 4 x 6.3 in at 300 dpi) and the 1200 x 630 social card, both
// with a real render from the 3D view.
import { SITE_URL } from './config.js';

const INK = '#17212b', SOFT = '#5a6773', ACC = '#c2410c', LINE = '#d5dde4';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const MARKER = 'Marker on the top edge';

function text(g, s, x, y, size, color = INK, weight = 400, align = 'left') {
  g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y);
}
function wrap(g, s, x, y, maxW, size, lh, color = INK, weight = 400) {
  g.font = `${weight} ${size}px ${FONT}`;
  let line = '';
  for (const w of s.split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { text(g, line, x, y, size, color, weight); y += lh; line = w; } else line = t;
  }
  if (line) { text(g, line, x, y, size, color, weight); y += lh; }
  return y;
}
// a mask as a small picture, shape in `color`
export function maskPicture(mask, color, size) {
  const c = document.createElement('canvas'); c.width = mask.w; c.height = mask.h;
  const g = c.getContext('2d'), im = g.createImageData(mask.w, mask.h), [r, gg, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < mask.data.length; i++) { const a = mask.data[i]; im.data.set([r, gg, b, Math.round(255 * Math.min(1, a))], 4 * i); }
  g.putImageData(im, 0, 0);
  const o = document.createElement('canvas'); o.width = o.height = size;
  o.getContext('2d').drawImage(c, 0, 0, size, size);
  return o;
}
async function still(view, w, h, name = 'eye') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  await view.capture({ width: w, height: h, frames: 1, path: (k, aspect) => view.shot(name, aspect), onFrame: gl => c.getContext('2d').drawImage(gl, 0, 0) });
  return c;
}
const png = c => new Promise(r => c.toBlob(r, 'image/png'));

export async function viewCard(view, result, maskA, maskB) {
  const W = 1200, H = 1900, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), s = result.scene, cm = v => (v / 10).toFixed(1).replace(/\.0$/, '');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  text(g, 'Mirrorlie: how to view your object', 60, 96, 52, INK, 700);
  text(g, `Made for a phone ${cm(s.distance)} cm away, looking down at ${s.elevation}°.`, 60, 146, 30, SOFT);
  // the render, framed, with the look it shows
  const r = await still(view, 1080, 500);
  g.save(); g.beginPath(); g.roundRect(60, 175, 1080, 500, 18); g.clip(); g.drawImage(r, 60, 175); g.restore();
  g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.roundRect(60, 175, 1080, 500, 18); g.stroke();
  const tag = view.look === 'marker' ? `${MARKER} (step 2)` : 'As printed, one colour';
  g.font = `600 24px ${FONT}`; const tw = g.measureText(tag).width + 28;
  g.fillStyle = '#ffffffe0'; g.beginPath(); g.roundRect(76, 191, tw, 40, 8); g.fill(); text(g, tag, 90, 219, 24, INK, 600);
  // the two targets
  const pics = [[maskA, 'You see', 60], [maskB, 'The mirror shows', 620]];
  for (const [m, label, x] of pics) {
    g.fillStyle = '#f5f7f9'; g.beginPath(); g.roundRect(x, 695, 520, 170, 14); g.fill();
    if (m) g.drawImage(maskPicture(m, ACC, 140), x + 24, 710);
    text(g, label, x + 190, 770, 34, INK, 600);
    text(g, label === 'You see' ? 'straight on' : 'in the mirror behind it', x + 190, 815, 28, SOFT);
  }
  sideSketch(g, result, 80, 890, 1040, 400);
  // a true-size ruler: at 300 dpi (the card printed 4 x 6.3 in) this bar is 5 cm
  const bar = 5 / 2.54 * 300, ry = 1345;
  g.fillStyle = INK; g.fillRect(60, ry, bar, 8);
  for (let k = 0; k <= 5; k++) g.fillRect(60 + k * bar / 5 - 1.5, ry - (k % 5 ? 14 : 24), 3, k % 5 ? 14 : 24);
  text(g, '5 cm', 60 + bar + 16, ry + 8, 26, INK, 700);
  wrap(g, `Printed at 4 × 6.3 in, this bar is 5 cm: the phone goes about ${(s.distance / 50).toFixed(1).replace(/\.0$/, '')} bars from the object.`, 60, ry + 52, 1080, 24, 32, SOFT);
  // steps
  let y = 1460;
  const lean = s.lean ? `Lean a mirror back ${s.lean}° (its top away from the object): with your phone held flat against the mirror, a level app (iPhone: Measure, Level) should read ${s.lean}°.`
    : 'Stand a mirror exactly upright: with your phone held flat against the mirror, a level app (iPhone: Measure, Level) should read 0°.';
  const steps = [
    `${lean} Put the object ${cm(s.gap)} cm in front of it, the arrow on its base pointing at the mirror.`,
    'Optional: colour the top faces with a dark marker. In one colour the shapes only show in a low light from behind you; marked tops read in any light.',
    `Hold the phone ${cm(s.distance)} cm from the object (30 to 45 cm still works), looking down at about ${s.elevation}°, centred. Move it slowly until both shapes snap into place.`,
  ];
  steps.forEach((st, i) => { text(g, `${i + 1}.`, 60, y, 27, ACC, 700); y = wrap(g, st, 100, y, 1040, 27, 35) + 8; });
  g.fillStyle = INK; g.fillRect(0, H - 70, W, 70);
  text(g, SITE_URL, 60, H - 24, 30, '#fff', 700);
  text(g, "Idea: Kokichi Sugihara's ambiguous cylinders", W - 60, H - 24, 24, '#c9d2da', 400, 'right');
  return new File([await png(c)], 'mirrorlie-how-to-view.png', { type: 'image/png' });
}

// Side view to scale (y across, z up) in the box (x, y, w, h): table, the object's outline, the mirror at its lean, the
// phone at the design eye and its line of sight. Every length comes from the scene and the mesh.
function sideSketch(g, result, bx, by, bw, bh) {
  const s = result.scene, P = result.mesh.positions, th = s.lean * Math.PI / 180, mh = s.mirrorHeight;
  const mTop = [s.mirrorY + Math.sin(th) * mh, Math.cos(th) * mh];
  const y0 = s.eye[1] - 30, y1 = Math.max(mTop[0], s.mirrorY) + 60, z1 = Math.max(s.eye[2], mTop[1]) + 20;
  const k = Math.min(bw / (y1 - y0), (bh - 40) / z1), X = y => bx + (y - y0) * k, Y = z => by + bh - 40 - z * k;
  // the object's outline: highest point per y bin
  const n = 120, top = new Float32Array(n), ya = s.center[1] - s.size[1] / 2, step = s.size[1] / n;
  for (let i = 0; i < P.length; i += 3) { const b = Math.min(n - 1, Math.max(0, Math.floor((P[i + 1] - ya) / step))); top[b] = Math.max(top[b], P[i + 2]); }
  g.fillStyle = '#d9d0c3'; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(X(ya), Y(0));
  for (let b = 0; b < n; b++) { g.lineTo(X(ya + b * step), Y(top[b])); g.lineTo(X(ya + (b + 1) * step), Y(top[b])); }
  g.lineTo(X(ya + s.size[1]), Y(0)); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, Y(0)); g.lineTo(bx + bw, Y(0)); g.stroke(); // table
  g.strokeStyle = '#3b4650'; g.lineWidth = 10; g.beginPath(); g.moveTo(X(s.mirrorY), Y(0)); g.lineTo(X(mTop[0]), Y(mTop[1])); g.stroke(); // mirror
  text(g, s.lean ? `mirror, leaning back ${s.lean}°` : 'mirror, upright', X(mTop[0]) + 20, Y(mTop[1]) + 8, 24, INK, 600);
  text(g, `at least ${(mh / 10).toFixed(0)} cm tall, ${(s.mirrorWidth / 10).toFixed(0)} cm wide`, X(mTop[0]) + 20, Y(mTop[1]) + 38, 22, SOFT);
  // phone and line of sight
  const e = [X(s.eye[1]), Y(s.eye[2])], a = [X(s.aim[1]), Y(s.aim[2])];
  g.strokeStyle = ACC; g.lineWidth = 3; g.setLineDash([12, 9]); g.beginPath(); g.moveTo(...e); g.lineTo(...a); g.stroke(); g.setLineDash([]);
  g.save(); g.translate(...e); g.rotate(Math.atan2(a[1] - e[1], a[0] - e[0]) + Math.PI / 2); g.fillStyle = INK; g.beginPath(); g.roundRect(-34, -9, 68, 18, 5); g.fill(); g.restore();
  text(g, 'hold here', e[0] + 30, e[1] - 26, 26, INK, 700);
  text(g, `${(s.distance / 10).toFixed(0)} cm, ${s.elevation}° down`, (e[0] + a[0]) / 2 + 22, (e[1] + a[1]) / 2 - 8, 26, ACC, 700);
  text(g, `${(s.gap / 10).toFixed(1)} cm gap`, (X(ya + s.size[1]) + X(s.mirrorY)) / 2, Y(0) + 32, 22, INK, 600, 'center');
  text(g, 'side view, to scale', bx + bw, by + bh - 4, 20, SOFT, 400, 'right');
}

// 1200 x 630 link-preview card: title on the left, the real render on the right
export async function socialCard(view) {
  const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f7f9'; g.fillRect(0, 0, W, H);
  const r = await still(view, 620, 630);
  g.drawImage(r, W - 620, 0);
  if (view.look === 'marker') { // the coloured tops are the marker step, not how a print comes out
    g.font = `600 22px ${FONT}`; const lw = g.measureText(MARKER).width + 26;
    g.fillStyle = '#ffffffe0'; g.beginPath(); g.roundRect(W - 620 + 16, 16, lw, 38, 8); g.fill(); text(g, MARKER, W - 620 + 29, 42, 22, INK, 600);
  }
  text(g, 'Mirror', 64, 220, 96, INK, 800);
  g.font = `800 96px ${FONT}`; const mw = g.measureText('Mirror').width;
  text(g, 'lie', 64 + mw, 220, 96, ACC, 800);
  wrap(g, 'Draw two shapes. Get one 3D-printable object that is the first shape, and the second in a mirror.', 64, 300, 470, 36, 48, '#2b3742');
  text(g, SITE_URL, 64, 560, 32, SOFT, 600);
  return c;
}
