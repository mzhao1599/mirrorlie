// Thin-area hint (breakit R4): the hint is driven by the share of the printed tops (plan view) narrower than 0.8 mm,
// not by the shortest tooth. Ordinary pairs at 40-160 mm stay quiet; stripes and columns too thin to print are named.
// usage: node test/thin.mjs   (exit 1 on any failure)
import { build } from '../core.js';
import { shapeMask, emptyMask, strokePaths, RES } from '../shapes.js';
const box = (thick, gap, vertical) => { const m = emptyMask(); for (let y = 40; y < 216; y++) for (let x = 40; x < 216; x++) if (((vertical ? x : y) - 40) % (thick + gap) < thick) m.data[y * RES + x] = 1; return m; };
const scribble = () => strokePaths(emptyMask(), [[[60, 60], [200, 70], [80, 200], [190, 190]]], 14);
const hinted = r => r.hints.some(h => /thinner than 0.8 mm/.test(h));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
for (const size of [40, 80, 160]) for (const [a, b] of [['heart', 'star'], ['A', 'B'], ['W', 'M'], ['smile', 'heart'], ['scribble', 'O']]) {
  const r = build(a === 'scribble' ? scribble() : shapeMask(a), shapeMask(b), { size });
  ok(!hinted(r) && r.stats.thinShare < 0.05, `${size} mm ${a}/${b}: thin share ${(100 * r.stats.thinShare).toFixed(1)}%, no hint (shortest tooth ${r.stats.thinnest.toFixed(2)} mm)`);
}
for (const [name, a, b, size] of [['2 px columns / O', box(2, 8, true), shapeMask('O'), 40], ['2 px columns / O', box(2, 8, true), shapeMask('O'), 80], ['3 px columns x2', box(3, 9, true), box(3, 9, true), 40], ['2 px stripes / O', box(2, 10, false), shapeMask('O'), 40]]) {
  const r = build(a, b, { size }), h = r.hints.find(h => /thinner/.test(h)) || '';
  ok(hinted(r) && !/bigger size/i.test(h), `${size} mm ${name}: thin share ${(100 * r.stats.thinShare).toFixed(1)}%, hint "${h}"`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
