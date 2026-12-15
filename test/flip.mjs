// Handedness (breakit flip check): each view must match its target, not the target's mirror image. For asymmetric
// glyph pairs, upright and leaning mirror: IoU against the target vs against the target flipped left-right.
// usage: node test/flip.mjs   (exit 1 if any IoU < 0.95 or the flipped target scores within 0.2 of it)
import { build, LABELS } from '../core.js';
import { glyphMask } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL } from './meshcheck.mjs';
import { camera, render, target, iou } from './render.mjs';
const flipX = m => { const d = new Float32Array(m.w * m.h); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) d[y * m.w + x] = m.data[y * m.w + (m.w - 1 - x)]; return { w: m.w, h: m.h, data: d }; };
let fails = 0;
for (const lean of [0, 5]) for (const [a, b] of [['R', 'R'], ['F', 'J'], ['Z', 'N'], ['7', 'L']]) {
  const mA = glyphMask(a), mB = glyphMask(b), r = build(mA, mB, { lean }), tris = readSTL(stl(r.mesh));
  const top = Array.from(r.mesh.labels, l => (l === LABELS.TOP ? 1 : 0)), { a: pA, b: pB } = r.placement, s = r.scene;
  const box = p => { const hw = p.sx * 128, hh = p.sy * 128; return [p.uc - hw, p.uc + hw, p.vc - hh, p.vc + hh]; };
  const ba = box(pA), bb = box(pB), px = (ba[1] - ba[0]) / 300;
  const u0 = Math.min(ba[0], bb[0]), u1 = Math.max(ba[1], bb[1]), v0 = Math.min(ba[2], bb[2]), v1 = Math.max(ba[3], bb[3]);
  const win = { u0, v1, px, W: Math.ceil((u1 - u0) / px), H: Math.ceil((v1 - v0) / px) };
  const cls = render(tris, [top, top], s, camera(s.eye, s.aim), win), A = cls.map(x => (x === 2 ? 1 : 0)), B = cls.map(x => (x === 5 ? 1 : 0));
  const v = [iou(A, target(mA, pA, win)), iou(A, target(flipX(mA), pA, win)), iou(B, target(mB, pB, win)), iou(B, target(flipX(mB), pB, win))];
  const pass = v[0] >= 0.95 && v[2] >= 0.95 && v[0] - v[1] > 0.2 && v[2] - v[3] > 0.2;
  if (!pass) fails++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${a}/${b} lean ${lean}: A ${v[0].toFixed(3)} (flipped ${v[1].toFixed(3)}) | B ${v[2].toFixed(3)} (flipped ${v[3].toFixed(3)})`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
