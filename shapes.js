// Shapes as coverage masks ({ w, h, data }, row 0 at the top) for core.js: presets, letters and digits from a small
// built-in stroke font (the same glyphs in the page and in node tests), drawn strokes, and fill-inside. Pure, no DOM.
export const RES = 256;
export const emptyMask = (w = RES, h = RES) => ({ w, h, data: new Float32Array(w * h) });

// Even-odd fill of polygon rings (pixel coordinates), anti-aliased: SS sub-rows, exact span coverage across x.
export function fillRings(m, rings, SS = 4) {
  const { w, h, data } = m, edges = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    if (a[1] !== b[1]) edges.push(a[0], a[1], b[0], b[1]);
  }
  const xs = [];
  for (let y = 0; y < h; y++) for (let k = 0; k < SS; k++) {
    const yy = y + (k + 0.5) / SS;
    xs.length = 0;
    for (let e = 0; e < edges.length; e += 4) {
      const y0 = edges[e + 1], y1 = edges[e + 3];
      if ((yy >= y0) !== (yy >= y1)) xs.push(edges[e] + (yy - y0) * (edges[e + 2] - edges[e]) / (y1 - y0));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = Math.max(0, xs[i]), b = Math.min(w, xs[i + 1]);
      if (b <= a) continue;
      const ia = Math.floor(a), ib = Math.floor(b), row = y * w;
      if (ia === ib) { data[row + ia] += (b - a) / SS; continue; }
      data[row + ia] += (ia + 1 - a) / SS;
      for (let x = ia + 1; x < ib; x++) data[row + x] += 1 / SS;
      if (ib < w) data[row + ib] += (b - ib) / SS;
    }
  }
  for (let i = 0; i < data.length; i++) if (data[i] > 1) data[i] = 1;
  return m;
}

// Round-capped strokes of width `width` px along polylines (pixel coordinates); coverage is the max over segments.
export function strokePaths(m, paths, width) {
  const { w, h, data } = m, r = width / 2;
  for (const pts of paths) {
    const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
    for (const [[ax, ay], [bx, by]] of segs) {
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r + 1));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r + 1));
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, t = L2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / L2)) : 0;
        const d = Math.hypot(px - t * dx, py - t * dy), c = r + 0.5 - d;
        if (c > 0) { const i = y * w + x, v = c > 1 ? 1 : c; if (v > data[i]) data[i] = v; }
      }
    }
  }
  return m;
}

// Fill every region the strokes close off (anything not reachable from the border through empty pixels).
export function fillEnclosed(m) {
  const { w, h, data } = m, seen = new Uint8Array(w * h), st = [];
  const push = i => { if (!seen[i] && data[i] < 0.5) { seen[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) {
    const i = st.pop(), x = i % w, y = (i - x) / w;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w);
  }
  for (let i = 0; i < data.length; i++) if (!seen[i] && data[i] < 1) data[i] = 1;
  return m;
}

// Fit rings (math coordinates, y up) into a mask with a border, keeping the aspect ratio.
export function ringsMask(rings, res = RES, pad = 12) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = (res - 2 * pad) / Math.max(x1 - x0, y1 - y0, 1e-9), ox = (res - (x1 - x0) * k) / 2, oy = (res - (y1 - y0) * k) / 2;
  return fillRings(emptyMask(res, res), rings.map(r => r.map(([x, y]) => [ox + (x - x0) * k, res - oy - (y - y0) * k])));
}

const circ = (n, f) => Array.from({ length: n }, (_, i) => f(2 * Math.PI * i / n));
const ring = (cx, cy, rx, ry, n = 96, a0 = 0) => circ(n, t => [cx + rx * Math.cos(t + a0), cy + ry * Math.sin(t + a0)]);
const reversed = r => r.slice().reverse();
export const PRESETS = {
  heart: () => [circ(240, t => [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)])],
  star: () => [Array.from({ length: 10 }, (_, k) => { const r = k % 2 ? 0.4 : 1, a = Math.PI / 2 + k * Math.PI / 5; return [r * Math.cos(a), r * Math.sin(a)]; })],
  circle: () => [ring(0, 0, 1, 1, 160)],
  square: () => [[[0, 0], [1, 0], [1, 1], [0, 1]]],
  triangle: () => [[[0, 0], [1, 0], [0.5, 0.9]]],
  diamond: () => [[[0, 0.7], [0.5, 0], [1, 0.7], [0.5, 1.4]]],
  ring: () => [ring(0, 0, 1, 1, 160), reversed(ring(0, 0, 0.55, 0.55, 120))],
  arrowL: () => [[[0, 0.5], [0.45, 1], [0.45, 0.7], [1, 0.7], [1, 0.3], [0.45, 0.3], [0.45, 0]]],
  arrowR: () => [[[1, 0.5], [0.55, 0], [0.55, 0.3], [0, 0.3], [0, 0.7], [0.55, 0.7], [0.55, 1]]],
  arrowU: () => [[[0.5, 1], [1, 0.55], [0.7, 0.55], [0.7, 0], [0.3, 0], [0.3, 0.55], [0, 0.55]]],
  arrowD: () => [[[0.5, 0], [0, 0.45], [0.3, 0.45], [0.3, 1], [0.7, 1], [0.7, 0.45], [1, 0.45]]],
  smile: () => [ring(0, 0, 1, 1, 160), reversed(ring(-0.35, 0.3, 0.14, 0.2, 40)), reversed(ring(0.35, 0.3, 0.14, 0.2, 40)),
    reversed([...circ(40, t => [0.55 * Math.cos(Math.PI + t / 2), -0.1 + 0.5 * Math.sin(Math.PI + t / 2)]), ...circ(40, t => [0.55 * Math.cos(-t / 2), -0.1 + 0.25 * Math.sin(-t / 2)])])],
};
// moon: the outer arc of the unit circle, then back along the inner edge of the bite
PRESETS.moon = () => {
  const out = [], inn = [];
  for (let i = 0; i <= 120; i++) { const t = 0.84 + (2 * Math.PI - 1.68) * i / 120; out.push([Math.cos(t), Math.sin(t)]); }
  for (let i = 0; i <= 120; i++) { const t = 1.95 - 3.9 * i / 120; inn.push([0.62 + 0.8 * Math.cos(Math.PI - t), 0.8 * Math.sin(Math.PI - t)]); }
  return [[...out, ...inn.reverse()]];
};
export const presetMask = name => ringsMask(PRESETS[name]());

// Stroke font: x in [0, 4], y in [0, 6] (y up). Arcs are expanded to points.
const arc = (cx, cy, rx, ry, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
const GLYPHS = {
  A: [[[0, 0], [2, 6], [4, 0]], [[0.75, 2.2], [3.25, 2.2]]],
  B: [[[0, 3], [0, 6], [2.4, 6], ...arc(2.4, 4.5, 1.3, 1.5, 90, -90, 12), [0, 3]], [[0, 3], [2.6, 3], ...arc(2.6, 1.5, 1.4, 1.5, 90, -90, 12), [0, 0], [0, 3]]],
  C: [arc(2.1, 3, 2.1, 3, 45, 315, 32)],
  D: [[[0, 0], [0, 6], [1.6, 6], ...arc(1.6, 3, 2.4, 3, 90, -90, 24), [0, 0]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
  F: [[[4, 6], [0, 6], [0, 0]], [[0, 3], [3, 3]]],
  G: [[...arc(2.1, 3, 2.1, 3, 50, 360, 32), [2.4, 3]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[2, 0], [2, 6]], [[0.8, 6], [3.2, 6]], [[0.8, 0], [3.2, 0]]],
  J: [[[4, 6], [4, 1.9], ...arc(2, 1.9, 2, 1.9, 0, -180, 16)]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2]], [[1.4, 3.4], [4, 0]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 2.4], [4, 6], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [arc(2, 3, 2, 3, 0, 360, 40)],
  P: [[[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.5, 1.6, 1.5, 90, -90, 14), [0, 3]]],
  Q: [arc(2, 3, 2, 3, 0, 360, 40), [[2.4, 1.4], [4.2, -0.4]]],
  R: [[[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.5, 1.6, 1.5, 90, -90, 14), [0, 3]], [[2, 3], [4, 0]]],
  S: [[...arc(2, 4.5, 1.9, 1.5, 20, 270, 18), ...arc(2, 1.5, 2, 1.5, 90, -160, 18)]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 2], ...arc(2, 2, 2, 2, 180, 360, 16), [4, 6]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  W: [[[0, 6], [1, 0], [2, 4], [3, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
  Z: [[[0, 6], [4, 6], [0, 0], [4, 0]]],
  0: [arc(2, 3, 1.9, 3, 0, 360, 40)],
  1: [[[0.9, 4.7], [2.3, 6], [2.3, 0]], [[0.8, 0], [3.8, 0]]],
  2: [[...arc(2, 4.2, 1.9, 1.8, 160, -20, 16), [0, 0], [4, 0]]],
  3: [[...arc(2, 4.6, 1.7, 1.4, 150, -90, 16), ...arc(2, 1.6, 2, 1.6, 90, -150, 16)]],
  4: [[[3, 0], [3, 6], [0, 1.8], [4, 1.8]]],
  5: [[[3.8, 6], [0.4, 6], [0.2, 3.4], ...arc(2, 1.9, 2, 1.9, 125, -145, 20)]],
  6: [[[3.4, 5.7], ...arc(2.2, 3, 2.2, 3, 70, 180, 10), ...arc(2, 1.9, 2, 1.9, 180, 540, 32)]],
  7: [[[0, 6], [4, 6], [1.4, 0]]],
  8: [arc(2, 4.6, 1.6, 1.4, -90, 270, 28), arc(2, 1.6, 2, 1.6, 90, 450, 28)],
  9: [[...arc(2, 4.1, 2, 1.9, 0, 360, 32), [4, 2], ...arc(2, 2, 2, 2, 0, -120, 10)]],
};
export const GLYPH_CHARS = Object.keys(GLYPHS).join('');
export const hasGlyph = ch => Object.hasOwn(GLYPHS, String(ch).toUpperCase());
export function glyphMask(ch, res = RES, weight = 1.15) {
  const g = GLYPHS[String(ch).toUpperCase()];
  if (!g) return emptyMask(res, res);
  const pad = 14, k = (res - 2 * pad) / (6 + weight), ox = (res - 4 * k) / 2, oy = pad + weight * k / 2;
  return strokePaths(emptyMask(res, res), g.map(p => p.map(([x, y]) => [ox + x * k, res - oy - y * k])), weight * k);
}

export const PAIRS = [
  { id: 'heart-star', label: 'heart / star', a: 'heart', b: 'star' },
  { id: 'circle-square', label: 'circle / square', a: 'circle', b: 'square' },
  { id: 'arrows', label: 'arrow left / right', a: 'arrowL', b: 'arrowR' },
  { id: 'moon-star', label: 'moon / star', a: 'moon', b: 'star' },
  { id: 'smile-heart', label: 'smile / heart', a: 'smile', b: 'heart' },
];
export const shapeMask = name => (PRESETS[name] ? presetMask(name) : glyphMask(name));
