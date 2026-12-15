// Independent check of what the eye sees: a z-buffer rasteriser (no code shared with core.js's construction) draws
// the solid and its mirror image from a pinhole eye, and reports which pixels show a real top
// (view A) and which show a reflected top (view B). Photo coordinates are tangent-plane (u, v) like core.js.
import { photoToMask } from '../core.js';

export function camera(eye, aim) {
  const f = norm(sub(aim, eye)), r = norm(cross(f, [0, 0, 1])), up = cross(r, f);
  return { eye, f, r, up };
}
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };

// tris: Float32Array of 9 floats per triangle; kind[0] / kind[1]: per triangle 0 other, 1 top, 2 fin, for the real
// object and for its reflection. mirror: the plane y = mirror (a number), or a scene ({ mirrorY, mirrorNormal }: the
// plane through the foot line (y = mirrorY, z = 0) with that unit normal). win: { u0, v1, px, W, H } (left edge, top
// edge, pixel size, width, height). Returns per-pixel class: 0 nothing, 1 + kind for the real object, 4 + kind for the
// reflection; cls.tri holds the triangle index per pixel (-1 none; + n for the reflection).
export function render(tris, kind, mirror, cam, win) {
  const { W, H } = win, depth = new Float32Array(W * H), cls = new Uint8Array(W * H), tri = new Int32Array(W * H).fill(-1);
  const n = tris.length / 9, my = typeof mirror === 'number' ? mirror : mirror.mirrorY, mn = typeof mirror === 'number' ? [0, 1, 0] : mirror.mirrorNormal;
  for (const mirrored of [false, true]) for (let t = 0; t < n; t++) {
    const sx = [], sy = [], iz = [];
    for (let k = 0; k < 3; k++) {
      let x = tris[9 * t + 3 * k], y = tris[9 * t + 3 * k + 1], z = tris[9 * t + 3 * k + 2];
      if (mirrored) { const d = 2 * ((y - my) * mn[1] + z * mn[2]); x -= d * mn[0]; y -= d * mn[1]; z -= d * mn[2]; }
      const d = [x - cam.eye[0], y - cam.eye[1], z - cam.eye[2]], zc = dot(d, cam.f);
      if (!(zc > 1e-6)) { sx.length = 0; break; }
      sx.push((dot(d, cam.r) / zc - win.u0) / win.px); sy.push((win.v1 - dot(d, cam.up) / zc) / win.px); iz.push(1 / zc);
    }
    if (sx.length < 3) continue;
    const area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (!area) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...sx))), x1 = Math.min(W - 1, Math.ceil(Math.max(...sx)));
    const y0 = Math.max(0, Math.floor(Math.min(...sy))), y1 = Math.min(H - 1, Math.ceil(Math.max(...sy)));
    const c = mirrored ? 4 + kind[1][t] : 1 + kind[0][t];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((sx[1] - px) * (sy[2] - py) - (sx[2] - px) * (sy[1] - py)) / area;
      const w1 = ((sx[2] - px) * (sy[0] - py) - (sx[0] - px) * (sy[2] - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * iz[0] + w1 * iz[1] + w2 * iz[2], i = y * W + x; // 1/depth is linear on screen
      if (z > depth[i]) { depth[i] = z; cls[i] = c; tri[i] = mirrored ? n + t : t; }
    }
  }
  cls.tri = tri;
  return cls;
}

// target mask in the same window: coverage of the placed mask >= 0.5 (bilinear, like core.js samples it)
export function target(mask, p, win, fit = null) {
  const { W, H } = win, out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let u = win.u0 + (x + 0.5) * win.px, v = win.v1 - (y + 0.5) * win.px;
    if (fit) { u = fit.cu + (u - fit.ru) / fit.s; v = fit.cv + (v - fit.rv) / fit.s; }
    const [mx, my] = photoToMask(p, u, v);
    out[y * W + x] = bilinear(mask, mx, my) >= 0.5 ? 1 : 0;
  }
  return out;
}
function bilinear(m, x, y) {
  const fx = x - 0.5, fy = y - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const g = (i, j) => (i >= 0 && j >= 0 && i < m.w && j < m.h ? m.data[j * m.w + i] : 0);
  return (g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty;
}
export function iou(a, b) {
  let i = 0, u = 0;
  for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++; }
  return u ? i / u : 0;
}
export function bbox(m, W) {
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % W, y = (i - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, x1: x1 + 1, y0, y1: y1 + 1 };
}
