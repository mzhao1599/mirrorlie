// Mirror lean (breakit R1): a mirror leaning back 2-10 degrees, with the object built for that lean ({ lean }), must
// read as exactly as an upright one. For each pair and lean: build, write the STL, read it back, check it is
// watertight, render it and its reflection in the leaning mirror (test/render.mjs, plane from scene.mirrorY and
// scene.mirrorNormal) from the design eye, and compare with the targets (no fitting). Also prints what an object built
// for an upright mirror shows in the leaning one (the failure the option fixes; not graded).
// usage: node test/lean.mjs [out.json]   (exit 1 if any IoU < 0.95 or any mesh is not one closed shell)
import { writeFileSync } from 'fs';
import { build, LABELS } from '../core.js';
import { shapeMask } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL, checkTris } from './meshcheck.mjs';
import { camera, render, target, iou } from './render.mjs';

const PAIRS = [['heart', 'star'], ['M', 'Z'], ['F', 'R'], ['A', 'B'], ['2', '5']], LEANS = [0, 2, 5, 10];
const rows = [];
let fails = 0;
// IoU of the rendered tops (real: A, reflected: B) against the targets, for object r seen in mirror m
function look(r, m, mA, mB) {
  const tris = readSTL(stl(r.mesh)), check = checkTris(tris);
  const top = Array.from(r.mesh.labels, l => (l === LABELS.TOP ? 1 : 0));
  const { a: pA, b: pB } = r.placement, s = r.scene;
  const box = p => { const hw = p.sx * mA.w / 2, hh = p.sy * mA.h / 2; return [p.uc - hw, p.uc + hw, p.vc - hh, p.vc + hh]; };
  const ba = box(pA), bb = box(pB), px = (ba[1] - ba[0]) / 300;
  const u0 = Math.min(ba[0], bb[0]) - 0.05, u1 = Math.max(ba[1], bb[1]) + 0.05, v0 = Math.min(ba[2], bb[2]) - 0.05, v1 = Math.max(ba[3], bb[3]) + 0.1;
  const win = { u0, v1, px, W: Math.ceil((u1 - u0) / px), H: Math.ceil((v1 - v0) / px) };
  const cls = render(tris, [top, top], m, camera(s.eye, s.aim), win);
  return { a: iou(cls.map(x => (x === 2 ? 1 : 0)), target(mA, pA, win)), b: iou(cls.map(x => (x === 5 ? 1 : 0)), target(mB, pB, win)), check };
}
for (const [a, b] of PAIRS) {
  const mA = shapeMask(a), mB = shapeMask(b), upright = build(mA, mB);
  for (const lean of LEANS) {
    const r = build(mA, mB, { lean }), got = look(r, r.scene, mA, mB);
    const wrong = look(upright, { mirrorY: upright.scene.mirrorY, mirrorNormal: r.scene.mirrorNormal }, mA, mB);
    const pass = got.a >= 0.95 && got.b >= 0.95 && got.check.ok && got.check.shells === 1 && r.ok;
    if (!pass) fails++;
    const row = { pair: `${a}/${b}`, lean, iouA: +got.a.toFixed(4), iouB: +got.b.toFixed(4), watertight: got.check.ok, shells: got.check.shells,
      uprightObjectInThisMirror: { a: +wrong.a.toFixed(3), b: +wrong.b.toFixed(3) }, wedgeMM: +(r.scene.size[1] * Math.tan(lean * Math.PI / 180)).toFixed(1), gapMM: +r.scene.gap.toFixed(1) };
    rows.push(row);
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${row.pair.padEnd(11)} lean ${String(lean).padStart(2)}°  IoU A ${row.iouA} B ${row.iouB}  shells ${row.shells}  | object built for upright: A ${row.uprightObjectInThisMirror.a} B ${row.uprightObjectInThisMirror.b}`);
  }
}
const summary = { rows: rows.length, minIoU_A: Math.min(...rows.map(r => r.iouA)), minIoU_B: Math.min(...rows.map(r => r.iouB)), fails };
console.log(JSON.stringify(summary));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 1));
process.exit(fails ? 1 : 0);
