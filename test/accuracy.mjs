// Accuracy at the true finite eye. For 10 pairs: build, write the STL, read it back from disk, render it and its
// mirror image with test/render.mjs from the design eye (~32.5 cm, 45 degrees down) and compare with each target at its
// designed place in the photo (no fitting: a mirror flip, a squash or a shift all lose IoU). Also from 30, 35 and
// 45 cm along the same line of sight, where the picture scales, so there the target gets one uniform scale + shift.
// Also checks the core's readability score against the rendered stray-wall area on two weak pairs.
// usage: node test/accuracy.mjs [out.json] [scratch dir]   (exit 1 if any design-eye IoU < 0.95)
import { writeFileSync, readFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { build, LABELS } from '../core.js';
import { shapeMask, ringsMask } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL, checkTris } from './meshcheck.mjs';
import { camera, render, target, iou, bbox } from './render.mjs';

const OUT = process.argv[2], DIR = process.argv[3] || join(tmpdir(), 'mirrorlie-acc');
mkdirSync(DIR, { recursive: true });
const PAIRS = [['heart', 'star'], ['circle', 'square'], ['arrowL', 'arrowR'], ['A', 'B'], ['F', 'R'], ['M', 'Z'], ['moon', 'star'], ['smile', 'heart'], ['triangle', 'circle'], ['2', '5']];
// weak pairs: one shape has slices the other lacks, so the object needs fins that the other view sees as walls
const disc = (x, r) => Array.from({ length: 64 }, (_, i) => [x + r * Math.cos(i * Math.PI / 32), r * Math.sin(i * Math.PI / 32)]);
const CUSTOM = { twoDots: () => ringsMask([disc(-1.4, 0.6), disc(1.4, 0.6)]), bar: () => ringsMask([[[-0.5, -1], [0.5, -1], [0.5, 1], [-0.5, 1]]]) };
const mask = n => (CUSTOM[n] ? CUSTOM[n]() : shapeMask(n));
const WEAK = [['twoDots', 'circle'], ['square', 'twoDots'], ['heart', 'star']];
const rows = [];
let fails = 0;

function measure(a, b) {
  const mA = mask(a), mB = mask(b), r = build(mA, mB);
  const file = join(DIR, `${a}_${b}.stl`);
  writeFileSync(file, stl(r.mesh));
  const tris = readSTL(new Uint8Array(readFileSync(file)));
  const check = checkTris(tris);
  const kindOf = fin => r.mesh.labels.map(l => (l === LABELS.TOP ? 1 : l === fin ? 2 : 0));
  const kind = [kindOf(LABELS.FIN_B), kindOf(LABELS.FIN_A)]; // view A sees B-only fins; the mirror sees A-only fins
  const { a: pA, b: pB } = r.placement, s = r.scene;
  // window: both placed boxes plus a border; ~400 px across shape A
  const box = p => { const hw = p.sx * (mA.w + mB.w) / 4, hh = p.sy * (mA.h + mB.h) / 4; return [p.uc - hw, p.uc + hw, p.vc - hh, p.vc + hh]; };
  const ba = box(pA), bb = box(pB), px = (ba[1] - ba[0]) / 400;
  const u0 = Math.min(ba[0], bb[0]) - 30 * px, u1 = Math.max(ba[1], bb[1]) + 30 * px, v0 = Math.min(ba[2], bb[2]) - 30 * px, v1 = Math.max(ba[3], bb[3]) + 30 * px;
  const win = { u0, v1, px, W: Math.ceil((u1 - u0) / px), H: Math.ceil((v1 - v0) / px) };
  const tA = target(mA, pA, win), tB = target(mB, pB, win);
  const at = dist => {
    const k = dist / s.distance, eye = s.eye.map((e, i) => s.aim[i] + (e - s.aim[i]) * k);
    const cls = render(tris, kind, s, camera(eye, s.aim), win);
    const sel = c => cls.map(x => (x === c ? 1 : 0));
    const A = sel(2), B = sel(5);
    if (dist === s.distance) return { a: iou(A, tA), b: iou(B, tB), A, B, cls };
    const fitted = (R, T, p, mask) => { // one uniform scale + shift: bbox centres aligned, scale from bbox size
      const br = bbox(R, win.W), bt = bbox(T, win.W);
      const sc = ((br.x1 - br.x0) + (br.y1 - br.y0)) / ((bt.x1 - bt.x0) + (bt.y1 - bt.y0));
      const fit = { s: sc, ru: u0 + (br.x0 + br.x1) / 2 * px, rv: v1 - (br.y0 + br.y1) / 2 * px, cu: u0 + (bt.x0 + bt.x1) / 2 * px, cv: v1 - (bt.y0 + bt.y1) / 2 * px };
      return iou(R, target(mask, p, win, fit));
    };
    return { a: fitted(A, tA, pA, mA), b: fitted(B, tB, pB, mB) };
  };
  const d = at(s.distance), near = at(300), mid = at(350), far = at(450);
  return { r, check, d, near, mid, far, win, tA, tB };
}

for (const [a, b] of PAIRS) {
  const { r, check, d, near, mid, far } = measure(a, b);
  const row = { pair: `${a}/${b}`, designDistanceMM: +r.scene.distance.toFixed(1), iouA: +d.a.toFixed(4), iouB: +d.b.toFixed(4),
    at300: { a: +near.a.toFixed(3), b: +near.b.toFixed(3) }, at350: { a: +mid.a.toFixed(3), b: +mid.b.toFixed(3) }, at450: { a: +far.a.toFixed(3), b: +far.b.toFixed(3) },
    score: { a: +r.views.a.score.toFixed(3), b: +r.views.b.score.toFixed(3) }, watertight: check.ok, shells: check.shells,
    sizeMM: r.scene.size.map(v => +v.toFixed(1)), mirrorGapMM: +r.scene.gap.toFixed(1), buildMs: r.stats.ms };
  rows.push(row);
  const pass = d.a >= 0.95 && d.b >= 0.95 && check.ok;
  if (!pass) fails++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${row.pair.padEnd(16)} eye ${row.designDistanceMM} mm  IoU A ${row.iouA} B ${row.iouB} | 30cm ${row.at300.a}/${row.at300.b} | 35cm ${row.at350.a}/${row.at350.b} | 45cm ${row.at450.a}/${row.at450.b} | score ${row.score.a}/${row.score.b}`);
}
// the readability score against the render: 1 - score estimates the fin wall area a view shows, per target area
const weak = [];
for (const [a, b] of WEAK) {
  const { r, d, tA, tB } = measure(a, b);
  const frac = (c, T) => { let n = 0, t = 0; for (let i = 0; i < T.length; i++) { if (T[i]) t++; if (d.cls[i] === c) n++; } return n / t; };
  const row = { pair: `${a}/${b}`, score: { a: +r.views.a.score.toFixed(3), b: +r.views.b.score.toFixed(3) },
    estimatedFinShare: { a: +r.views.a.fins.toFixed(3), b: +r.views.b.fins.toFixed(3) }, renderedFinShare: { a: +frac(3, tA).toFixed(3), b: +frac(6, tB).toFixed(3) }, iou: { a: +d.a.toFixed(3), b: +d.b.toFixed(3) }, hints: r.hints };
  weak.push(row);
  console.log(`weak ${row.pair.padEnd(15)} score ${row.score.a}/${row.score.b}  estimated fin share ${row.estimatedFinShare.a}/${row.estimatedFinShare.b}  rendered fin share ${row.renderedFinShare.a}/${row.renderedFinShare.b}  IoU ${row.iou.a}/${row.iou.b}`);
}
const min = k => Math.min(...rows.map(r => r[k]));
const worst = k => Math.min(...rows.map(r => Math.min(r[k].a, r[k].b)));
const summary = { pairs: rows.length, minIoU_A: min('iouA'), minIoU_B: min('iouB'), worstAt300: worst('at300'), worstAt350: worst('at350'), worstAt450: worst('at450'), fails };
console.log(JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, rows, weak }, null, 1));
process.exit(fails ? 1 : 0);
