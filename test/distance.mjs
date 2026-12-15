// How core.DEFAULTS.distance was picked (lead L3): for each solve distance D, 10 letter pairs are built and seen from
// 300, 350 and 450 mm (along the line of sight; away from the design eye the target gets one uniform scale + shift, as
// in accuracy.mjs). Prints the worst IoU per D. usage: DS="300 330 350" node test/distance.mjs [out.json]   (not graded)
import { build, LABELS } from '../core.js';
import { shapeMask } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL } from './meshcheck.mjs';
import { camera, render, target, iou, bbox } from './render.mjs';
const PAIRS = (process.env.PAIRS || 'AB FR MZ 25 RK ES WN HG 73 QP').split(' ');
const DS = (process.env.DS || '300 310 320 330 340 350 360 370 380 400').split(' ').map(Number);
function at(r, mA, mB, dist) {
  const tris = readSTL(stl(r.mesh)), top = Array.from(r.mesh.labels, l => (l === LABELS.TOP ? 1 : 0));
  const { a: pA, b: pB } = r.placement, s = r.scene;
  const box = p => { const hw = p.sx * (mA.w + mB.w) / 4, hh = p.sy * (mA.h + mB.h) / 4; return [p.uc - hw, p.uc + hw, p.vc - hh, p.vc + hh]; };
  const ba = box(pA), bb = box(pB), px = (ba[1] - ba[0]) / +(process.env.RES || 400); // 400: accuracy.mjs
  const u0 = Math.min(ba[0], bb[0]) - 30 * px, u1 = Math.max(ba[1], bb[1]) + 30 * px, v0 = Math.min(ba[2], bb[2]) - 30 * px, v1 = Math.max(ba[3], bb[3]) + 30 * px;
  const win = { u0, v1, px, W: Math.ceil((u1 - u0) / px), H: Math.ceil((v1 - v0) / px) };
  const tA = target(mA, pA, win), tB = target(mB, pB, win);
  const k = dist / s.distance, eye = s.eye.map((e, i) => s.aim[i] + (e - s.aim[i]) * k);
  const cls = render(tris, [top, top], s, camera(eye, s.aim), win);
  const A = cls.map(x => (x === 2 ? 1 : 0)), B = cls.map(x => (x === 5 ? 1 : 0));
  const fitted = (R, T, p, mask) => { const br = bbox(R, win.W), bt = bbox(T, win.W);
    const sc = ((br.x1 - br.x0) + (br.y1 - br.y0)) / ((bt.x1 - bt.x0) + (bt.y1 - bt.y0));
    return iou(R, target(mask, p, win, { s: sc, ru: u0 + (br.x0 + br.x1) / 2 * px, rv: v1 - (br.y0 + br.y1) / 2 * px, cu: u0 + (bt.x0 + bt.x1) / 2 * px, cv: v1 - (bt.y0 + bt.y1) / 2 * px })); };
  return Math.abs(dist - s.distance) < 0.5 ? [iou(A, tA), iou(B, tB)] : [fitted(A, tA, pA, mA), fitted(B, tB, pB, mB)];
}
const out = [];
for (const D of DS) {
  let worst = 1, w = '', per = {};
  for (const pr of PAIRS) {
    const mA = shapeMask(pr[0]), mB = shapeMask(pr[1]), r = build(mA, mB, { distance: D });
    for (const v of [300, 350, 450]) { const [a, b] = at(r, mA, mB, v); per[`${pr}@${v}`] = [+a.toFixed(3), +b.toFixed(3)]; if (Math.min(a, b) < worst) { worst = Math.min(a, b); w = `${pr}@${v}${a < b ? 'A' : 'B'}`; } }
  }
  const byDist = [300, 350, 450].map(v => Math.min(...PAIRS.map(p => Math.min(...per[`${p}@${v}`]))).toFixed(3));
  console.log(`D ${D}: worst ${worst.toFixed(3)} (${w}); min at 30/35/45 cm: ${byDist.join(' / ')}`);
  out.push({ D, worst: +worst.toFixed(4), worstAt: w, minAt: { 300: +byDist[0], 350: +byDist[1], 450: +byDist[2] }, per });
}
if (process.argv[2]) (await import('fs')).writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
