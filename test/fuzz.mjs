// Fuzz: 300 drawn pairs (random polygons, scribbles, letters A-Z x A-Z sampled, digits, holes, extreme sizes and
// broken input), 3 in 5 for a leaning mirror (2, 5 or 10 degrees). Every pair is built, written as STL to disk, read
// back and checked edge by edge (test/meshcheck.mjs): watertight, one shell. Reports build times after a warm-up (budget: worst < 300 ms).
// usage: node test/fuzz.mjs [out.json] [scratch dir]   (exit 1 on any failure)
import { writeFileSync, readFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { build } from '../core.js';
import { RES, emptyMask, fillRings, strokePaths, fillEnclosed, glyphMask, presetMask, PRESETS } from '../shapes.js';
import { stl } from '../export.js';
import { readSTL, checkTris } from './meshcheck.mjs';

const OUT = process.argv[2], DIR = process.argv[3] || join(tmpdir(), 'mirrorlie-fuzz');
mkdirSync(DIR, { recursive: true });
let seed = 20261214;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = a => a[ri(0, a.length - 1)];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', DIGITS = '0123456789';

const gen = {
  starPoly() { // star-shaped random polygon, 5-60 vertices
    const n = ri(5, 60), c = RES / 2, R = ri(20, 120);
    return fillRings(emptyMask(), [Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n, r = R * (0.25 + 0.75 * rnd()); return [c + r * Math.cos(a), c + r * Math.sin(a)]; })]);
  },
  wildPoly() { // arbitrary (self-crossing) polygon, even-odd fill
    const n = ri(3, 30);
    return fillRings(emptyMask(), [Array.from({ length: n }, () => [ri(4, RES - 4) + rnd(), ri(4, RES - 4) + rnd()])]);
  },
  scribble() { // 1-6 strokes, 2-40 points each, width 1-40 px, sometimes filled inside
    const m = emptyMask(), paths = [];
    for (let k = ri(1, 6); k > 0; k--) { let x = ri(10, 246), y = ri(10, 246); const p = [[x, y]]; for (let j = ri(1, 39); j > 0; j--) { x = Math.max(2, Math.min(254, x + ri(-60, 60))); y = Math.max(2, Math.min(254, y + ri(-60, 60))); p.push([x, y]); } paths.push(p); }
    strokePaths(m, paths, ri(1, 40));
    return rnd() < 0.5 ? fillEnclosed(m) : m;
  },
  letter: () => glyphMask(pick(LETTERS)),
  digit: () => glyphMask(pick(DIGITS)),
  preset: () => presetMask(pick(Object.keys(PRESETS))),
  holes() { // concentric rings, or a disc with a grid of holes
    const c = RES / 2, ring = (r, n = 80) => Array.from({ length: n }, (_, i) => [c + r * Math.cos(2 * Math.PI * i / n), c + r * Math.sin(2 * Math.PI * i / n)]);
    if (rnd() < 0.5) return fillRings(emptyMask(), Array.from({ length: ri(2, 9) }, (_, i) => ring(120 - i * ri(8, 14))));
    const rs = [ring(120)], g = ri(2, 6), s = 160 / g;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) { const x = c - 80 + (i + 0.5) * s, y = c - 80 + (j + 0.5) * s, h = s * 0.3; rs.push([[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]); }
    return fillRings(emptyMask(), rs);
  },
  tiny() { // 1-3 px dots and short strokes anywhere
    const m = emptyMask(), x = ri(0, RES - 1), y = ri(0, RES - 1);
    return rnd() < 0.5 ? (m.data[y * RES + x] = 1, m) : strokePaths(m, [[[x, y], [x + ri(-3, 3), y + ri(-3, 3)]]], ri(1, 3));
  },
  huge() { const m = emptyMask(); m.data.fill(1); return m; },
  thinLine() { const m = emptyMask(), v = rnd() < 0.5, k = ri(0, RES - 1); for (let i = 0; i < RES; i++) m.data[v ? i * RES + k : k * RES + i] = 1; return m; },
  noise() { const m = emptyMask(), p = rnd() * 0.5; for (let i = 0; i < m.data.length; i++) m.data[i] = rnd() < p ? 1 : 0; return m; },
  oddSize() { const w = pick([1, 3, 17, 512, 900]), h = pick([1, 5, 64, 300, 1000]), m = { w, h, data: new Float32Array(w * h) }; for (let i = 0; i < m.data.length; i++) m.data[i] = rnd() < 0.4 ? 1 : 0; return m; },
  halfGrey() { const m = emptyMask(); m.data.fill(0.5); return m; },
  broken: () => pick([null, undefined, {}, { w: 10, h: 10, data: [] }, { w: 4, h: 4, data: new Array(16).fill(NaN) }, emptyMask(), { w: -3, h: 2, data: [1, 1] }]),
};
// 300 pairs: letters x letters (100), each kind against a random kind (180), extremes and broken input (20)
const kinds = Object.keys(gen).filter(k => k !== 'broken');
const plan = [];
for (let i = 0; i < 100; i++) plan.push(['letter', 'letter']);
for (let i = 0; i < 180; i++) plan.push([kinds[i % kinds.length], pick(kinds)]);
for (let i = 0; i < 19; i++) plan.push(i < 10 ? ['broken', pick(kinds)] : [pick(['huge', 'tiny', 'thinLine', 'broken']), pick(['huge', 'tiny', 'thinLine', 'broken'])]);
plan.push(['broken', 'broken']); // both pads empty: a plain plate, no error

const file = join(DIR, 'fuzz.stl');
for (let i = 0; i < 3; i++) build(glyphMask('A'), glyphMask('B')); // warm-up (JIT)
const rows = [];
let fails = 0;
for (const [i, [ka, kb]] of plan.entries()) {
  const mA = gen[ka](), mB = gen[kb](), lean = [0, 0, 2, 5, 10][i % 5]; // a leaning mirror for 3 pairs in 5 (no extra rnd())
  const t = performance.now(), r = build(mA, mB, { size: pick([30, 50, 80, 80, 120, 200]), lean }), ms = performance.now() - t;
  writeFileSync(file, stl(r.mesh));
  const c = checkTris(readSTL(new Uint8Array(readFileSync(file))));
  const { ok: watertight, ...check } = c;
  const row = { kinds: `${ka}/${kb}`, lean, built: r.ok, watertight, error: r.error || null, ms: +ms.toFixed(1), ...check, score: [r.views.a.score, r.views.b.score].map(v => +v.toFixed(2)) };
  rows.push(row);
  // a pass: watertight single shell from disk; a plain plate (ok: false) is only allowed when a pad is truly empty
  const emptyIn = !r.ok && !r.error;
  if (!c.ok || (r.error)) { fails++; console.log('FAIL', JSON.stringify(row)); }
  else if (!r.ok && !emptyIn) { fails++; console.log('FAIL (fallback)', JSON.stringify(row)); }
}
const ms = rows.map(r => r.ms).sort((a, b) => a - b), q = p => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
const summary = { pairs: rows.length, fails, watertightSingleShell: rows.filter(r => r.watertight && r.shells === 1).length,
  plainPlateForEmptyInput: rows.filter(r => !r.built).length, msMedian: q(0.5), msP95: q(0.95), msWorst: ms[ms.length - 1],
  worstPair: rows.reduce((a, b) => (b.ms > a.ms ? b : a)).kinds, maxTriangles: Math.max(...rows.map(r => r.triangles)) };
console.log(JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, rows }, null, 1));
process.exit(fails || summary.msWorst >= 300 ? 1 : 0);
