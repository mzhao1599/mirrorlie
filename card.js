// The printable "how to view" card (PNG, 1200 x 1900, about 4 x 6.3 in at 300 dpi) and the 1200 x 630 social card, both
// with a real render from the 3D view.
import { SITE_URL } from './config.js';

const INK = '#17212b', SOFT = '#5a6773', ACC = '#ff6a3d', LINE = '#d5dde4';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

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
  // the render, framed
  const r = await still(view, 1080, 560);
  g.save(); g.beginPath(); g.roundRect(60, 180, 1080, 560, 18); g.clip(); g.drawImage(r, 60, 180); g.restore();
  g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.roundRect(60, 180, 1080, 560, 18); g.stroke();
  // the two targets
  const pics = [[maskA, 'You see', 60], [maskB, 'The mirror shows', 620]];
  for (const [m, label, x] of pics) {
    g.fillStyle = '#f5f7f9'; g.beginPath(); g.roundRect(x, 770, 520, 190, 14); g.fill();
    if (m) g.drawImage(maskPicture(m, ACC, 160), x + 24, 785);
    text(g, label, x + 210, 850, 34, INK, 600);
    text(g, label === 'You see' ? 'straight on' : 'in the mirror behind it', x + 210, 895, 28, SOFT);
  }
  // side view sketch with the real numbers
  const ox = 140, ty = 1360; // table line
  g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(80, ty); g.lineTo(1120, ty); g.stroke();
  const depth = 230, hgt = Math.min(150, depth * s.size[2] / Math.max(1, s.size[1])), gx = ox + 360, mx = gx + depth + 120;
  g.fillStyle = ACC; g.beginPath(); g.moveTo(gx, ty); g.lineTo(gx, ty - hgt * 0.55); g.lineTo(gx + depth, ty - hgt); g.lineTo(gx + depth, ty); g.closePath(); g.fill();
  g.fillStyle = '#3b4650'; g.fillRect(mx, ty - 260, 14, 260);
  text(g, 'mirror', mx + 26, ty - 230, 28, INK, 600);
  text(g, `at least ${cm(s.mirrorHeight)} cm tall`, mx + 26, ty - 195, 26, SOFT);
  text(g, `and ${cm(s.mirrorWidth)} cm wide`, mx + 26, ty - 163, 26, SOFT);
  g.strokeStyle = SOFT; g.lineWidth = 2; g.setLineDash([10, 8]);
  const px = ox, py = ty - 280, aimX = gx + depth * 0.45, aimY = ty - hgt * 0.6;
  g.beginPath(); g.moveTo(px + 40, py + 30); g.lineTo(aimX, aimY); g.stroke(); g.setLineDash([]);
  g.fillStyle = INK; g.beginPath(); g.roundRect(px - 10, py - 40, 50, 90, 8); g.fill(); // the phone
  text(g, `${cm(s.distance)} cm`, (px + aimX) / 2 - 40, (py + aimY) / 2 - 18, 30, INK, 700);
  text(g, `${s.elevation}° down`, px - 20, py + 96, 26, SOFT);
  g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(gx + depth, ty + 26); g.lineTo(mx, ty + 26); g.stroke();
  text(g, `${cm(s.gap)} cm gap`, (gx + depth + mx) / 2, ty + 62, 26, INK, 600, 'center');
  text(g, `object ${cm(s.size[0])} x ${cm(s.size[1])} x ${cm(s.size[2])} cm`, gx + depth / 2, ty + 100, 24, SOFT, 400, 'center');
  // steps
  let y = 1510;
  const steps = [
    'Stand a mirror upright on a table. Put the object in front of it, back edge toward the mirror, with the gap above.',
    'Colour the orange tops with a marker (or print them in a second colour) so the shapes stand out.',
    `Hold the phone about ${cm(s.distance)} cm from the object, looking down at about ${s.elevation}°, centred. Move it slowly until both shapes snap into place.`,
  ];
  steps.forEach((st, i) => { text(g, `${i + 1}.`, 60, y, 28, ACC, 700); y = wrap(g, st, 100, y, 1040, 28, 38) + 8; });
  g.fillStyle = INK; g.fillRect(0, H - 70, W, 70);
  text(g, SITE_URL, 60, H - 24, 30, '#fff', 700);
  text(g, "Idea: Kokichi Sugihara's ambiguous cylinders", W - 60, H - 24, 24, '#c9d2da', 400, 'right');
  return new File([await png(c)], 'mirrorlie-how-to-view.png', { type: 'image/png' });
}

// 1200 x 630 link-preview card: title on the left, the real render on the right
export async function socialCard(view) {
  const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f7f9'; g.fillRect(0, 0, W, H);
  const r = await still(view, 620, 630);
  g.drawImage(r, W - 620, 0);
  text(g, 'Mirror', 64, 220, 96, INK, 800);
  g.font = `800 96px ${FONT}`; const mw = g.measureText('Mirror').width;
  text(g, 'lie', 64 + mw, 220, 96, ACC, 800);
  wrap(g, 'Draw two shapes. Get one 3D-printable object that is the first shape, and the second in a mirror.', 64, 300, 470, 36, 48, '#2b3742');
  text(g, SITE_URL, 64, 560, 32, SOFT, 600);
  return c;
}
