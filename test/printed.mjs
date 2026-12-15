// "As printed" readability (lead L2): the print is one colour, so the shapes must read from light and shadow alone.
// For 10 pairs: a one-colour render at the design eye (real object + reflection + table, each lit by one sun with a
// shadow map, plus ambient light), then a label-free segmentation fixed in advance: within each shape's window (its
// target box grown 15% on every side), the window is split at its Otsu threshold and one side is "the shape" (the
// brighter or the darker side, whichever matches: a shape may read light on dark or dark on light). IoU against the
// target, per view. The sun is the 3D view's as-printed sun (SUN below, the same numbers as viewer.js).
// Also the same with the tops coloured with a marker (dark: 15% of the plastic's brightness; orange: 40%, the view's
// marker look) under soft room light (MARKER_SUN), for comparison. A PROXY: these lights are not the viewer's lights.
// History: the bright-side-only rule (first run, IoU 0.06-0.30) was replaced by either-side after a back-lit mirror
// view read dark on light; SUN was picked by --sweep on the first 5 pairs; the marker light was the third tried
// (az 20/el 60/ambient 0.8 at 40% and 15% gave B min 0.43-0.44). Reports; not graded.
// usage: node test/printed.mjs [out.json] [--sweep]   (--sweep: also try other suns and print the best)
import { writeFileSync } from 'fs';
import { build, LABELS } from '../core.js';
import { shapeMask } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL } from './meshcheck.mjs';
import { camera, render, target, iou, bbox, sub, dot, cross, norm } from './render.mjs';

export const SUN = { az: 0, el: 25, ambient: 0.35 }, MARKER_SUN = { az: 0, el: 60, ambient: 1, k: 0.2 }; // marker: soft room light // az 0: from the eye's side, 180: from behind the object (mirror side)
const PAIRS = [['heart', 'star'], ['circle', 'square'], ['arrowL', 'arrowR'], ['A', 'B'], ['F', 'R'], ['M', 'Z'], ['moon', 'star'], ['smile', 'heart'], ['triangle', 'circle'], ['2', '5']];
const sunDir = ({ az, el }) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)]; }; // toward the sun

function otsu(v) {
  const h = new Float64Array(256); let lo = Infinity, hi = -Infinity;
  for (const x of v) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  if (!(hi > lo)) return hi;
  for (const x of v) h[Math.min(255, Math.floor((x - lo) / (hi - lo) * 256))]++;
  let tot = v.length, sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
  let wB = 0, sB = 0, best = -1, th = 0;
  for (let i = 0; i < 256; i++) { wB += h[i]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += i * h[i]; const mB = sB / wB, mF = (sum - sB) / wF, b = wB * wF * (mB - mF) ** 2; if (b > best) { best = b; th = i; } }
  return lo + (th + 1) / 256 * (hi - lo);
}

export function printedIoU(a, b, sun = SUN, marker = 0) { // marker: the tops' brightness as a share of the plastic's (0: none)
  const mA = shapeMask(a), mB = shapeMask(b), r = build(mA, mB), s = r.scene;
  const obj = readSTL(stl(r.mesh)), T = 600, tris = new Float32Array(obj.length + 18);
  tris.set(obj); tris.set([-T, -T, 0, T, -T, 0, T, T, 0, -T, -T, 0, T, T, 0, -T, T, 0], obj.length); // the table
  const n = tris.length / 9, zero = new Uint8Array(n), L = sunDir(sun);
  const mn = s.mirrorNormal, refl = p => { const d = 2 * ((p[1] - s.mirrorY) * mn[1] + p[2] * mn[2]); return [p[0], p[1] - d * mn[1], p[2] - d * mn[2]]; };
  const reflDir = v => { const d = 2 * dot(v, mn); return [v[0] - d * mn[0], v[1] - d * mn[1], v[2] - d * mn[2]]; };
  const P = (t, k) => [tris[9 * t + 3 * k], tris[9 * t + 3 * k + 1], tris[9 * t + 3 * k + 2]];
  const normal = t => norm(cross(sub(P(t, 1), P(t, 0)), sub(P(t, 2), P(t, 0))));
  // shadow map: a far eye along the sun (nearly parallel rays) over the object's box
  const c = s.center, far = 1e5, sunEye = c.map((x, i) => x + L[i] * far), sc = camera(sunEye, c), span = 1.6 * Math.max(...s.size, 60) / far;
  const sw = { u0: -span, v1: span, px: 2 * span / 700, W: 700, H: 700 }, sm = render(tris, [zero, zero], s, sc, sw).tri;
  const lit = p => { // is world point p (on the real object or table) reached by the sun?
    const d = sub(p, sc.eye), z = dot(d, sc.f), u = dot(d, sc.r) / z, v = dot(d, sc.up) / z;
    const x = Math.floor((u - sw.u0) / sw.px), y = Math.floor((sw.v1 - v) / sw.px);
    if (x < 0 || y < 0 || x >= sw.W || y >= sw.H) return true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { // 3x3 tolerance: a point is lit if any near texel sees its triangle's plane
      const t = sm[(y + dy) * sw.W + x + dx]; if (t < 0 || t >= n) return true;
      const nn = normal(t), q = P(t, 0), hit = dot(sub(q, sc.eye), nn) / dot(sc.f, nn); // depth of that triangle's plane along f (approx.)
      if (dot(d, sc.f) <= hit * (1 + 2e-6) + 0.15) return true;
    }
    return false;
  };
  const { a: pA, b: pB } = r.placement, eye = camera(s.eye, s.aim);
  const out = {};
  for (const [key, m, p] of [['a', mA, pA], ['b', mB, pB]]) {
    const hw = p.sx * m.w / 2, hh = p.sy * m.h / 2, px = 2 * hw / 300;
    const win = { u0: p.uc - hw, v1: p.vc + hh, px, W: 300, H: Math.ceil(2 * hh / px) };
    const tg = target(m, p, win), bb = bbox(tg, win.W), gx = Math.round((bb.x1 - bb.x0) * 0.15), gy = Math.round((bb.y1 - bb.y0) * 0.15);
    const cls = render(tris, [zero, zero], s, eye, win), lum = new Float32Array(win.W * win.H).fill(0);
    for (let y = 0; y < win.H; y++) for (let x = 0; x < win.W; x++) {
      const i = y * win.W + x, t = cls.tri[i];
      if (t < 0) continue;
      const real = t % n, isM = t >= n, q = P(real, 0);
      let nn = normal(real);
      // the eye ray hits the reflected triangle; shade the real point it shows, as seen from the reflected eye
      const u = win.u0 + (x + 0.5) * px, v = win.v1 - (y + 0.5) * px, dir = [0, 1, 2].map(k => u * eye.r[k] + v * eye.up[k] + eye.f[k]);
      const vq = isM ? refl(q) : q, vn = isM ? reflDir(nn) : nn, tt = dot(sub(vq, eye.eye), vn) / dot(dir, vn);
      const vhit = [0, 1, 2].map(k => eye.eye[k] + dir[k] * tt), hit = isM ? refl(vhit) : vhit, viewer = isM ? refl(eye.eye) : eye.eye;
      if (dot(nn, sub(viewer, hit)) < 0) nn = nn.map(c => -c);
      lum[i] = (sun.ambient + (sun.k ?? 1) * Math.max(0, dot(nn, L)) * (lit(hit) ? 1 : 0)) * (marker && r.mesh.labels[real] === LABELS.TOP ? marker : 1);
    }
    const ix = [];
    for (let y = Math.max(0, bb.y0 - gy); y < Math.min(win.H, bb.y1 + gy); y++) for (let x = Math.max(0, bb.x0 - gx); x < Math.min(win.W, bb.x1 + gx); x++) ix.push(y * win.W + x);
    const th = otsu(ix.map(i => lum[i])), seg = new Uint8Array(win.W * win.H), inv = new Uint8Array(win.W * win.H), tw = new Uint8Array(win.W * win.H);
    for (const i of ix) { seg[i] = lum[i] > th ? 1 : 0; inv[i] = 1 - seg[i]; tw[i] = tg[i]; }
    out[key] = Math.max(iou(seg, tw), iou(inv, tw));
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = [];
  for (const [a, b] of PAIRS) {
    const r = printedIoU(a, b), m = printedIoU(a, b, MARKER_SUN, 0.15), o = printedIoU(a, b, MARKER_SUN, 0.4);
    rows.push({ pair: `${a}/${b}`, a: +r.a.toFixed(3), b: +r.b.toFixed(3), marker: { a: +m.a.toFixed(3), b: +m.b.toFixed(3) }, orangeMarker: { a: +o.a.toFixed(3), b: +o.b.toFixed(3) } });
    console.log(`${a}/${b}`.padEnd(16), 'as printed IoU A', r.a.toFixed(3), 'B', r.b.toFixed(3), '| dark marker: A', m.a.toFixed(3), 'B', m.b.toFixed(3), '| orange (40%): A', o.a.toFixed(3), 'B', o.b.toFixed(3));
  }
  const st = f => { const v = rows.map(f); return { min: +Math.min(...v).toFixed(3), mean: +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(3) }; };
  const summary = { sun: SUN, markerSun: MARKER_SUN, asPrinted: { a: st(r => r.a), b: st(r => r.b) }, marker: { a: st(r => r.marker.a), b: st(r => r.marker.b) }, orangeMarker: { a: st(r => r.orangeMarker.a), b: st(r => r.orangeMarker.b) } };
  console.log(JSON.stringify(summary));
  if (process.argv.includes('--sweep')) for (const az of [0, 90, 150, 180, 210]) for (const el of [25, 40, 55, 70, 85]) {
    const sun = { az, el, ambient: SUN.ambient }, v = PAIRS.slice(0, 5).map(([a, b]) => printedIoU(a, b, sun));
    console.log('sweep', JSON.stringify(sun), 'min', Math.min(...v.map(x => Math.min(x.a, x.b))).toFixed(3), 'mean', (v.reduce((s, x) => s + x.a + x.b, 0) / 10).toFixed(3));
  }
  if (process.argv[2] && !process.argv[2].startsWith('--')) writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 1));
}
