// Mirrorlie geometry core. Two masks in, one closed solid out: from the eye (a phone held `distance` mm from the aim
// point, `elevation` degrees down) the solid's slanted tops read as shape A; in a mirror standing behind it they read as
// shape B. Pure ES module (no DOM): runs in browsers and node. build() never throws.
//
// World: x right, y away from the eye toward the mirror, z up; the aim point starts at the origin.
// The exact construction. The eye E and its mirror image E' (the mirror is the plane y = mirrorY) lie on one line
// parallel to y. Every plane through that line (a "slice") holds both eyes, so the slices are epipolar planes: in the
// photo they are the lines that fan out from the vanishing point of y, and a point in a slice is seen by both eyes
// inside that slice. Within one slice the problem is 2D: a point is fixed by tau_A (its slope as seen from E, where
// shape A wants it) and tau_B (its slope from E', where shape B wants it). Pairing A's i-th run from the top with B's
// i-th run from the bottom gives a front rim F and a back rim U; the straight top F->U covers exactly that run in both
// views and faces both eyes. Walls drop from the rims inside the slice to a flat plate. Slices are thin wedges; the
// steps between neighbouring wedges lie in slice planes, which both eyes see edge-on, so they never show.
// Mesh: per slice the solid is a heightfield over y on a common plate, so the whole solid is one closed manifold
// (one shell) built face by face with no boolean operations: strips along each slice's profile, "stair" faces in the
// planes between slices (the region between the two neighbouring profiles), ends and a flat bottom. Profile points sit
// on a 1/2048 mm grid (crossings on 1/4096 mm), so every vertex is exact in float32 and no two vertices collapse.

export const DEFAULTS = {
  size: 80,        // mm: longest side of the footprint
  distance: 320,   // mm: eye to aim point (325 scored best, 320 kept for margin: 30 cm collapses past 330). Picked for 10 letter pairs seen from 30, 35 and 45 cm (test/distance.mjs at
                   // 400 px): worst IoU 0.82 (330: 0.81, 335: 0.71, 350: 0.42). Closer than ~29 cm falls off a cliff.
  elevation: 45,   // degrees the phone looks down
  plate: 2,        // mm base plate thickness
  minWall: 1.5,    // mm from the plate to the lowest top
  margin: 3,       // mm of plate around the shapes
  gap: 12,         // mm, at least, from the object's back edge to the mirror
  lean: 0,         // degrees the mirror leans back (top away from the object), 0-10
  columns: 240,    // slices across the shapes
  maxAspect: 1.6,  // shape height / width beyond this is squashed (the shape gets wider)
  minAspect: 0.2,
};

const ARROW_LIP = 1;                                 // mm of plate behind the arrow recess
const arrowLen = o => clamp(o.size * 0.08, 3, 8);     // mm, the arrow's length (pointing at the mirror)
const HU = 4096;                                     // mesh grid unit: 1/4096 mm
const even = mm => 2 * Math.round(mm * HU / 2);      // profile knots: even units (1/2048 mm)
const KEY_OFF = 2 ** 20, KEY_T = 2 ** 21, KEY_J = 2 ** 42;
const BASE = 0, WALL = 1, TOP = 2, SIDE = 3, FIN_A = 4, FIN_B = 5; // triangle labels (FIN_*: walls of one-shape teeth)
export const LABELS = { BASE, WALL, TOP, SIDE, FIN_A, FIN_B };

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const now = () => (globalThis.performance?.now?.() ?? Date.now());
const num = (x, d, a, b) => (Number.isFinite(+x) ? clamp(+x, a, b) : d);

// ---------------------------------------------------------------- masks
// mask: { w, h, data } coverage in [0, 1], row 0 at the top. Returns a clean copy plus its extent, or null if empty.
export function maskInfo(m) {
  if (!m || !(m.w >= 1) || !(m.h >= 1) || !m.data || m.data.length < m.w * m.h) return null;
  if (Math.max(m.w, m.h) > 512) m = shrink(m, Math.ceil(Math.max(m.w, m.h) / 512));
  const w = m.w | 0, h = m.h | 0, data = new Float32Array(w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  const rows = [];
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) {
      const v = +m.data[y * w + x], c = v > 0 ? (v < 1 ? v : 1) : 0; // NaN -> 0
      data[y * w + x] = c;
      if (c >= 0.5) { if (a < 0) a = x; b = x; }
    }
    if (a >= 0) { rows.push(y, a, b + 1); x0 = Math.min(x0, a); x1 = Math.max(x1, b + 1); y0 = Math.min(y0, y); y1 = y + 1; }
  }
  if (x1 < 0) return null;
  return { w, h, data, rows, x0, x1, y0, y1, bw: x1 - x0, bh: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

function shrink(m, f) { // box-average by an integer factor
  const w = Math.ceil(m.w / f), h = Math.ceil(m.h / f), data = new Float32Array(w * h);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const v = +m.data[y * m.w + x]; if (v > 0) data[((y / f) | 0) * w + ((x / f) | 0)] += Math.min(1, v) / (f * f); }
  return { w, h, data };
}

// Image placement of a mask: u = uc + (mx - cx) sx, v = vc - (my - cy) sy  (u, v: tangent-plane photo coordinates)
function boxPlace(info, uc, vc, width, o) {
  const asp = info.bh / info.bw, a = clamp(asp, o.minAspect, o.maxAspect);
  return { uc, vc, sx: width / info.bw, sy: width * a / info.bh, cx: info.cx, cy: info.cy, w: width, h: width * a, stretch: Math.max(asp / a, a / asp) };
}
function phiRange(info, p, E) {
  let lo = Infinity, hi = -Infinity;
  const r = info.rows;
  for (let k = 0; k < r.length; k += 3) {
    for (const my of [r[k], r[k] + 1]) for (const mx of [r[k + 1], r[k + 2]]) {
      const u = p.uc + (mx - p.cx) * p.sx, v = p.vc - (my - p.cy) * p.sy, f = Math.atan2(u, E.s - v * E.c);
      if (f < lo) lo = f; if (f > hi) hi = f;
    }
  }
  return [lo, hi];
}

// Runs of a placed mask along the slice line u = (s - v c) q, as [tauLo, tauHi] pairs (tau grows upward in the photo).
function runsOnLine(info, p, q, E, out) {
  out.length = 0; out.simplified = false;
  const { w, h, data } = info, k = Math.sqrt(1 + q * q), STEP = 0.5;
  const myA = info.y0 - 1, myB = info.y1 + 1;
  // mx(my) is linear in my
  const vAt = my => p.vc - (my - p.cy) * p.sy, mxAt = my => p.cx + ((E.s - vAt(my) * E.c) * q - p.uc) / p.sx;
  const mx0 = mxAt(myA), dmx = mxAt(myA + STEP) - mx0;
  if (!Number.isFinite(mx0) || !Number.isFinite(dmx)) return out;
  let prev = -0.5, inAt = 0, my = myA, mx = mx0;
  const n = Math.ceil((myB - myA) / STEP);
  for (let i = 0; i <= n; i++, my += STEP, mx += dmx) {
    // bilinear coverage at (mx, my); pixel centres at i + 0.5
    const fx = mx - 0.5, fy = my - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    let g = -0.5;
    if (ix >= -1 && ix < w && iy >= -1 && iy < h) {
      const r0 = iy >= 0 ? iy * w : -1, r1 = iy + 1 < h ? (iy + 1) * w : -1;
      const a = r0 >= 0 && ix >= 0 ? data[r0 + ix] : 0, b = r0 >= 0 && ix + 1 < w ? data[r0 + ix + 1] : 0;
      const c = r1 >= 0 && ix >= 0 ? data[r1 + ix] : 0, d = r1 >= 0 && ix + 1 < w ? data[r1 + ix + 1] : 0;
      g = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty - 0.5;
    }
    if ((g >= 0) !== (prev >= 0)) {
      const at = my - STEP * g / (g - prev); // crossing in my
      if (g >= 0) inAt = at;
      else if (at - inAt > 0.35) out.push(tauOf(vAt(at), E, k), tauOf(vAt(inAt), E, k)); // [lo, hi]: my grows downward
    }
    prev = g;
  }
  // very fine detail: close the smallest gaps. Runs are top-first, so the gap below run i is out[2i] - out[2i + 3]
  out.simplified = out.length > 2 * MAX_RUNS;
  while (out.length > 2 * MAX_RUNS) {
    let i = 0;
    for (let k = 1; 2 * k + 3 < out.length; k++) if (out[2 * k] - out[2 * k + 3] < out[2 * i] - out[2 * i + 3]) i = k;
    out[2 * i] = out[2 * i + 2]; out.splice(2 * i + 2, 2);
  }
  return out;
}
const MAX_RUNS = 8;
const tauOf = (v, E, k) => (E.c + v * E.s) / ((E.s - v * E.c) * k);
// photo point of slice angle phi and slope tau (for areas)
const uvOf = (phi, tau, E) => {
  const d = tau * E.c + E.s * Math.cos(phi);
  return [Math.sin(phi) / d, (tau * E.s - E.c * Math.cos(phi)) / d];
};
function cellArea(f0, f1, t0, t1, E) {
  const p = [uvOf(f0, t0, E), uvOf(f1, t0, E), uvOf(f1, t1, E), uvOf(f0, t1, E)];
  let a = 0;
  for (let i = 0; i < 4; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % 4]; a += x0 * y1 - x1 * y0; }
  return Math.abs(a) / 2;
}

// ---------------------------------------------------------------- pairing
// A runs top-first, B runs bottom-first; with unequal counts the fewer runs are split in proportion to the runs they
// meet (any split is exact; proportional keeps the teeth even). kind: 0 both, 1 A only (B edge-on), 2 B only.
function pairRuns(A, B, degA, degB, out) {
  out.length = 0;
  const na = A.length / 2, nb = B.length / 2;
  if (!na && !nb) return out;
  const a = [], b = [];
  for (let i = 0; i < na; i++) a.push([A[2 * i], A[2 * i + 1]]);
  for (let i = 0; i < nb; i++) b.push([B[2 * i], B[2 * i + 1]]);
  a.sort((x, y) => y[0] - x[0]); b.sort((x, y) => x[0] - y[0]);
  if (!nb) { for (const r of a) out.push([r[0], r[1], degB, degB, 1]); return out; }
  if (!na) { for (const r of b) out.push([degA, degA, r[0], r[1], 2]); return out; }
  if (na === nb) { a.forEach((r, i) => out.push([r[0], r[1], b[i][0], b[i][1], 0])); return out; }
  const fewA = na < nb, F = fewA ? a : b, M = fewA ? b : a, m = F.length, k = M.length;
  const cum = rs => { const c = [0]; for (const r of rs) c.push(c[c.length - 1] + r[1] - r[0]); return c.map(x => x / c[c.length - 1]); };
  const cf = cum(F), cm = cum(M), g = [0];
  for (let i = 1; i < k; i++) {
    const mid = (cm[i] + cm[i + 1]) / 2;
    let t = 0; while (t < m - 1 && cf[t + 1] <= mid) t++;
    g.push(clamp(t, Math.max(g[i - 1], m - 1 - (k - 1 - i)), Math.min(g[i - 1] + 1, m - 1)));
  }
  const sub = [];
  for (let j = 0; j < m; j++) {
    const idx = []; for (let i = 0; i < k; i++) if (g[i] === j) idx.push(i);
    const [lo, hi] = F[j], tot = idx.reduce((s, i) => s + M[i][1] - M[i][0], 0);
    let acc = 0;
    for (const i of idx) {
      const w0 = acc / tot; acc += M[i][1] - M[i][0]; const w1 = i === idx[idx.length - 1] ? 1 : acc / tot;
      // A is split from its top down, B from its bottom up (the pairing order of each)
      sub.push(fewA ? [hi - w1 * (hi - lo), hi - w0 * (hi - lo)] : [lo + w0 * (hi - lo), lo + w1 * (hi - lo)]);
    }
  }
  for (let i = 0; i < k; i++) {
    const ra = fewA ? sub[i] : M[i], rb = fewA ? M[i] : sub[i];
    out.push([ra[0], ra[1], rb[0], rb[1], 0]);
  }
  return out;
}

// ---------------------------------------------------------------- solve (rims, no mesh)
function solve(ctx, WI, Ym) {
  const { o, E, iA, iB } = ctx, sA = iA || iB, sB = iB || iA;
  const pA = boxPlace(sA, 0, 0, WI, o);
  const [a0, a1] = phiRange(sA, pA, E);
  const yB = 2 * Ym - E.yA, tauT = yB / E.Hc;                 // the virtual aim point, seen in the mirror
  const vcB = (tauT * E.s - E.c) / (E.s + tauT * E.c);
  let ucB = 0, WB = WI * (E.s - vcB * E.c) / E.s, pB = boxPlace(sB, ucB, vcB, WB, o);
  for (let it = 0; it < 5; it++) {                             // match B's fan-angle range to A's
    let [b0, b1] = phiRange(sB, pB, E);
    WB *= (a1 - a0) / Math.max(1e-9, b1 - b0); pB = boxPlace(sB, ucB, vcB, WB, o);
    [b0, b1] = phiRange(sB, pB, E);
    ucB += ((a0 + a1) / 2 - (b0 + b1) / 2) * (E.s - vcB * E.c); pB = boxPlace(sB, ucB, vcB, WB, o);
  }
  const [b0, b1] = phiRange(sB, pB, E);
  const d = (a1 - a0) / o.columns, mc = Math.max(2, Math.round(o.columns * o.margin / o.size));
  const f0 = Math.min(a0, b0) - mc * d, N = clamp(Math.ceil((Math.max(a1, b1) + mc * d - f0) / d), 4, 1000);
  const cols = [], rA = [], rB = [];
  let degA = Infinity, degB = Infinity, simplified = false;
  for (let i = 0; i < N; i++) {
    const phi = f0 + (i + 0.5) * d, q = Math.tan(phi);
    const ra = iA ? runsOnLine(iA, pA, q, E, rA).slice() : [], rb = iB ? runsOnLine(iB, pB, q, E, rB).slice() : [];
    if (rA.simplified || rB.simplified) simplified = true;
    for (let k = 0; k < ra.length; k += 2) degA = Math.min(degA, ra[k]);
    for (let k = 0; k < rb.length; k += 2) degB = Math.min(degB, rb[k]);
    cols.push({ phi, ra, rb, teeth: [] });
  }
  if (!Number.isFinite(degA)) degA = tauOf(pA.vc - sA.bh / 2 * pA.sy, E, 1);
  if (!Number.isFinite(degB)) degB = tauOf(pB.vc - sB.bh / 2 * pB.sy, E, 1);
  let tMin = Infinity, tMax = -Infinity, zMin = Infinity, zMax = -Infinity, n = 0;
  const pr = [];
  for (const col of cols) {
    const cphi = Math.cos(col.phi);
    for (const [aL, aH, bL, bH, kind] of pairRuns(col.ra, col.rb, degA, degB, pr)) {
      const s1 = (yB - E.yA) / (aL + bH), s2 = (yB - E.yA) / (aH + bL);
      const tooth = { tF: E.yA + aL * s1, zF: E.Hc - s1 * cphi, tU: E.yA + aH * s2, zU: E.Hc - s2 * cphi, kind, aL, aH, bL, bH };
      if (!(tooth.tU > tooth.tF) || !Number.isFinite(tooth.zF + tooth.zU)) continue;
      col.teeth.push(tooth); n++;
      tMin = Math.min(tMin, tooth.tF); tMax = Math.max(tMax, tooth.tU);
      zMin = Math.min(zMin, tooth.zF, tooth.zU); zMax = Math.max(zMax, tooth.zF, tooth.zU);
    }
    col.teeth.reverse(); // front (small t) first
  }
  if (!n) { tMin = -o.size / 4; tMax = o.size / 4; zMin = zMax = 0; }
  const T0 = tMin - o.margin, T1 = tMax + o.margin + arrowLen(o) + ARROW_LIP, zP = zMin - o.minWall, zBot = zP - o.plate;
  // the real object must not hide the reflected tops: in each slice the object's highest point in the photo stays
  // below the lowest reflected top
  let sepOK = true;
  for (const col of cols) {
    if (!col.rb.length) continue;
    const cphi = Math.cos(col.phi);
    let top = (T1 - E.yA) * cphi / (E.Hc - zP), low = Infinity;
    for (const t of col.teeth) { if (t.kind !== 2) top = Math.max(top, t.aH); if (t.kind !== 1) low = Math.min(low, t.bL); }
    if (low < top + 0.015) { sepOK = false; break; }
  }
  const L = Math.max((E.Hc - zBot) * (Math.tan(f0 + N * d) - Math.tan(f0)), T1 - T0);
  return { pA, pB, cols, f0, d, N, degA, degB, yB, Ym, simplified, T0, T1, zP, zBot, zMax, L, n, ok: sepOK && T1 + o.gap <= Ym, sepOK };
}

// ---------------------------------------------------------------- profiles
// A profile is one slice's top boundary from (T0, zP) to (T1, zP): plate segments, walls, tooth tops.
// knots: distinct t with left/right limits zl, zr (a wall where they differ).
// A tooth of kind 3 is the arrow recess in the plate (its floor and walls are BASE).
function profileKnots(teeth, T0, T1, zP) {
  const ks = [{ t: T0, zl: zP, zr: zP, wl: BASE, top: false }];
  const finLab = k => (k === 1 ? FIN_A : k === 2 ? FIN_B : k === 3 ? BASE : WALL);
  let prev = null;
  for (const th of teeth) {
    const last = ks[ks.length - 1];
    if (th.tF === last.t) { last.zr = th.zF; last.wl = finLab(last.zl > last.zr ? prev.kind : th.kind); }
    else ks.push({ t: th.tF, zl: zP, zr: th.zF, wl: finLab(th.kind), top: false });
    ks[ks.length - 1].top = th.kind !== 3; // the segment after this knot is a tooth top
    ks.push({ t: th.tU, zl: th.zU, zr: zP, wl: finLab(th.kind), top: false });
    prev = th;
  }
  ks.push({ t: T1, zl: zP, zr: zP, wl: BASE, top: false });
  return ks;
}
// opposite walls at the same t in neighbouring slices would meet along an edge shared by four faces: move one
function separateWalls(prevKs, ks) {
  const at = new Map(prevKs.map(k => [k.t, k]));
  const clash = (k, t) => {
    const p = at.get(t);
    if (!p || p.zl === p.zr || k.zl === k.zr || Math.sign(p.zr - p.zl) === Math.sign(k.zr - k.zl)) return false;
    return Math.max(Math.min(p.zl, p.zr), Math.min(k.zl, k.zr)) < Math.min(Math.max(p.zl, p.zr), Math.max(k.zl, k.zr));
  };
  for (let i = 1; i < ks.length - 1; i++) {
    const k = ks[i];
    if (!clash(k, k.t)) continue;
    for (const dt of [2, -2, 4, -4, 6, -6, 8, -8]) {
      const t = k.t + dt;
      if (t >= ks[i - 1].t + 2 && t <= ks[i + 1].t - 2 && !clash(k, t)) { k.t = t; break; }
    }
  }
}
function profileFromKnots(ks) {
  const V = [], segs = [], knots = [];
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i], kn = { t: k.t, zl: k.zl, zr: k.zr, vseg: -1, nseg: -1 };
    if (i > 0) segs.push({ a: V.length - 1, b: V.length, vert: false, label: ks[i - 1].top ? TOP : BASE });
    V.push([k.t, k.zl]);
    if (k.zl !== k.zr) { kn.vseg = segs.length; segs.push({ a: V.length - 1, b: V.length, vert: true, label: k.wl }); V.push([k.t, k.zr]); }
    kn.nseg = i < ks.length - 1 ? segs.length : -1;
    knots.push(kn);
  }
  return { V, segs, knots };
}
const evalSeg = (P, s, t) => { const [ta, za] = P.V[P.segs[s].a], [tb, zb] = P.V[P.segs[s].b]; return za + (zb - za) * (t - ta) / (tb - ta); };

// ---------------------------------------------------------------- mesh
function makeMesh(cols, qs, T0, T1, zP, zBot, Hc, W) {
  const pos = [], idx = [], lab = [], keys = new Map();
  const vert = (j, t, z) => {
    const key = j * KEY_J + (t + KEY_OFF) * KEY_T + (z + KEY_OFF);
    let i = keys.get(key);
    if (i === undefined) {
      i = pos.length / 3; keys.set(key, i);
      const tm = t / HU, zm = z === zBot ? W.table(tm) : z / HU; // bottom vertices sit on the table, in their slice plane
      pos.push((Hc - zm) * qs[j], tm * W.ct + zm * W.st, zm * W.ct - tm * W.st - W.lift);
    }
    return i;
  };
  const tri = (a, b, c, l) => { idx.push(a, b, c); lab.push(l); };
  const N = cols.length;
  const bottom = profileFromKnots([{ t: T0, zl: zBot, zr: zBot }, { t: T1, zl: zBot, zr: zBot }]);
  const profs = cols.map(c => c.prof);
  // extras[j]: per plane j, inserted points per segment, for the profile on each side ('L' = slice j-1, 'R' = slice j)
  const exL = [], exR = [];
  for (let j = 0; j <= N; j++) {
    const L = j === 0 ? bottom : profs[j - 1], R = j === N ? bottom : profs[j];
    const eL = L.segs.map(() => []), eR = R.segs.map(() => []);
    arrange(j, L, R, eL, eR, vert, tri);
    exL.push(eL); exR.push(eR);
  }
  // strips: each slice's closed cross-section loop swept from plane i to plane i+1 (material on the right of travel)
  const zip = (i, A, B, label, vertSeg) => { // A at plane i, B at plane i+1; points [t, z] along the segment
    const par = vertSeg ? p => p[1] : p => p[0];
    const a0 = par(A[0]), a1 = par(A[A.length - 1]), sgn = a1 > a0 ? 1 : -1;
    const ia = A.map(p => vert(i, p[0], p[1])), ib = B.map(p => vert(i + 1, p[0], p[1]));
    let x = 0, y = 0;
    while (x < A.length - 1 || y < B.length - 1) {
      if (y === B.length - 1 || (x < A.length - 1 && sgn * par(A[x + 1]) <= sgn * par(B[y + 1]))) { tri(ia[x], ib[y], ia[x + 1], label); x++; }
      else { tri(ia[x], ib[y], ib[y + 1], label); y++; }
    }
  };
  for (let i = 0; i < N; i++) {
    const P = profs[i], eLeft = exR[i], eRight = exL[i + 1];
    for (let s = 0; s < P.segs.length; s++) {
      const sg = P.segs[s], a = P.V[sg.a], b = P.V[sg.b];
      zip(i, [a, ...eLeft[s], b], [a, ...eRight[s], b], sg.label, sg.vert);
    }
    // bottom (traversed T1 -> T0), front end (up at T0), back end (down at T1)
    const bl = i === 0 ? exL[0][0] : [], br = i === N - 1 ? exR[N][0] : [];
    zip(i, [[T1, zBot], ...bl.slice().reverse(), [T0, zBot]], [[T1, zBot], ...br.slice().reverse(), [T0, zBot]], BASE, false);
    zip(i, [[T0, zBot], [T0, zP]], [[T0, zBot], [T0, zP]], BASE, true);
    zip(i, [[T1, zP], [T1, zBot]], [[T1, zP], [T1, zBot]], BASE, true);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), labels: new Uint8Array(lab) };
}

// The face in plane j between profile L (slice j-1, or the bottom) and R (slice j, or the bottom). Where L is higher
// the face looks toward +j, else toward -j. Records the points each profile needs on its edge in this plane.
function arrange(j, L, R, eL, eR, vert, tri) {
  const ts = [...new Set([...L.knots.map(k => k.t), ...R.knots.map(k => k.t)])].sort((a, b) => a - b);
  const n = ts.length;
  // insertion order inside a segment must follow t: the point at ts[k] is pushed after the crossing of slab (k-1, k)
  const Ls = { zl: [], zr: [], seg: [], wall: [] }, Rs = { zl: [], zr: [], seg: [], wall: [] };
  const sides = [[L, eL, Ls], [R, eR, Rs]].map(([P]) => ({ P, pi: 0, cur: -1 }));
  const step = (st, S, ex, k) => {
    const kn = st.P.knots[st.pi];
    if (kn && kn.t === ts[k]) { S.zl[k] = kn.zl; S.zr[k] = kn.zr; S.wall[k] = kn.vseg; st.cur = kn.nseg; st.pi++; }
    else { const z = Math.round(evalSeg(st.P, st.cur, ts[k])); S.zl[k] = S.zr[k] = z; S.wall[k] = -1; S.later = [ex[st.cur], [ts[k], z]]; }
    S.seg[k] = st.cur;
  };
  const flush = S => { if (S.later) { S.later[0].push(S.later[1]); S.later = null; } }; // after this slab's crossing
  const inside = (v, a, b) => v > Math.min(a, b) && v < Math.max(a, b);
  const chainUp = vs => [...new Set(vs)].sort((a, b) => a - b);
  const rightSide = new Array(n), leftSide = new Array(n);
  for (let k = 0; k < n; k++) {
    step(sides[0], Ls, eL, k); step(sides[1], Rs, eR, k);
    const Ll = Ls.zl[k], Lr = Ls.zr[k], Rl = Rs.zl[k], Rr = Rs.zr[k];
    if (Ls.wall[k] >= 0) for (const v of (Lr > Ll ? [Rl, Rr].sort((a, b) => a - b) : [Rl, Rr].sort((a, b) => b - a))) if (inside(v, Ll, Lr) && !eL[Ls.wall[k]].some(p => p[1] === v)) eL[Ls.wall[k]].push([ts[k], v]);
    if (Rs.wall[k] >= 0) for (const v of (Rr > Rl ? [Ll, Lr].sort((a, b) => a - b) : [Ll, Lr].sort((a, b) => b - a))) if (inside(v, Rl, Rr) && !eR[Rs.wall[k]].some(p => p[1] === v)) eR[Rs.wall[k]].push([ts[k], v]);
    if (Ls.wall[k] >= 0 && Rs.wall[k] >= 0 && Math.sign(Lr - Ll) !== Math.sign(Rr - Rl) &&
        Math.max(Math.min(Ll, Lr), Math.min(Rl, Rr)) < Math.min(Math.max(Ll, Lr), Math.max(Rl, Rr))) throw new Error('opposite walls meet');
    leftSide[k] = chainUp([Ll, Rl, ...[Lr, Rr].filter(v => inside(v, Ll, Rl))]);
    rightSide[k] = chainUp([Lr, Rr, ...[Ll, Rl].filter(v => inside(v, Lr, Rr))]);
    if (k === 0) { flush(Ls); flush(Rs); continue; }
    // slab between ts[k-1] and ts[k]
    const ta = ts[k - 1], tb = ts[k], d0 = Ls.zr[k - 1] - Rs.zr[k - 1], d1 = Ll - Rl;
    if (d0 === 0 && d1 === 0) { flush(Ls); flush(Rs); continue; }
    if ((d0 >= 0 && d1 >= 0) || (d0 <= 0 && d1 <= 0)) { face(j, ta, rightSide[k - 1], tb, leftSide[k], d0 + d1 > 0 ? 1 : -1, vert, tri); flush(Ls); flush(Rs); continue; }
    const tc = clamp(Math.round(ta + (tb - ta) * d0 / (d0 - d1)), ta + 1, tb - 1);
    const zc = Math.round((evalSeg(L, Ls.seg[k - 1], tc) + evalSeg(R, Rs.seg[k - 1], tc)) / 2);
    eL[Ls.seg[k - 1]].push([tc, zc]); eR[Rs.seg[k - 1]].push([tc, zc]);
    face(j, ta, rightSide[k - 1], tc, [zc], Math.sign(d0), vert, tri);
    face(j, tc, [zc], tb, leftSide[k], Math.sign(d1), vert, tri);
    flush(Ls); flush(Rs);
  }
  // inserted points on vertical segments were pushed in travel order; knot/crossing points are in t order already
}
// zipper between two vertical chains (z ascending) at ta < tb in plane j; sgn +1: normal toward +j
function face(j, ta, A, tb, B, sgn, vert, tri) {
  const pa = A.length > 1 ? z => (z - A[0]) / (A[A.length - 1] - A[0]) : () => 0.5;
  const pb = B.length > 1 ? z => (z - B[0]) / (B[B.length - 1] - B[0]) : () => 0.5;
  const out = (p, q, r) => { // p, q, r: [t, z]
    const cr = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const v = [p, q, r].map(x => vert(j, x[0], x[1]));
    if (cr * sgn > 0) tri(v[0], v[1], v[2], SIDE); else tri(v[0], v[2], v[1], SIDE);
  };
  let x = 0, y = 0;
  while (x < A.length - 1 || y < B.length - 1) {
    if (y === B.length - 1 || (x < A.length - 1 && pa(A[x + 1]) <= pb(B[y + 1]))) { out([ta, A[x]], [ta, A[x + 1]], [tb, B[y]]); x++; }
    else { out([ta, A[x]], [tb, B[y]], [tb, B[y + 1]]); y++; }
  }
}

// ---------------------------------------------------------------- build
export function build(maskA, maskB, options = {}) {
  const t0 = now();
  try {
    const r = buildInner(maskA, maskB, options);
    r.stats.ms = Math.round((now() - t0) * 10) / 10;
    return r;
  } catch (err) {
    const r = fallback(options, String(err && err.message || err));
    r.stats.ms = Math.round((now() - t0) * 10) / 10;
    return r;
  }
}

function options(o) {
  o = o || {};
  const d = DEFAULTS;
  return {
    size: num(o.size, d.size, 30, 240), distance: num(o.distance, d.distance, 150, 800), elevation: num(o.elevation, d.elevation, 25, 65),
    plate: num(o.plate, d.plate, 0.6, 10), minWall: num(o.minWall, d.minWall, 0.4, 10), margin: num(o.margin, d.margin, 0.5, 20),
    gap: num(o.gap, d.gap, 2, 200), columns: Math.round(num(o.columns, d.columns, 24, 600)),
    maxAspect: num(o.maxAspect, d.maxAspect, 1, 4), minAspect: num(o.minAspect, d.minAspect, 0.05, 1),
    lean: num(o.lean, d.lean, 0, 10),
  };
}

// A mirror leaning back by lean degrees: in a frame turned by lean about x (its y axis along the mirror's normal) the
// mirror is upright again and the eye looks down (elevation - lean), so the construction below is unchanged. Only the
// bottom differs: the table is tilted in that frame, so the bottom vertices are moved down onto it (the plate becomes
// a wedge, up to depth * tan(lean) thicker at the front). W turns frame points to the world (table at z = 0).
function buildInner(maskA, maskB, opts) {
  const o = options(opts);
  const el = Math.max(15, o.elevation - o.lean) * Math.PI / 180, c = Math.cos(el), s = Math.sin(el);
  const E = { c, s, D: o.distance, Hc: o.distance * s, yA: -o.distance * c };
  const iA = maskInfo(maskA), iB = maskInfo(maskB), hints = [];
  if (!iA && !iB) return fallback(o, null, ['Draw a shape in both pads (or pick a preset) to make your object.']);
  if (!iA) hints.push('The first pad ("what you see") is empty, so straight on you will only see walls.');
  if (!iB) hints.push('The mirror pad is empty, so the mirror will only show walls. Draw the second shape.');
  const ctx = { o, E, iA, iB };
  // design scale: the shapes' size in the photo (WI) and the mirror distance are solved so the footprint is o.size
  let WI = 0.55 * o.size / E.D, Ym = 0.9 * o.size, r = null;
  for (let pass = 0; pass < 3; pass++) {
    for (let it = 0; it < 12; it++) {
      r = solve(ctx, WI, Ym);
      if (r.ok) break;
      Ym = Math.max(Ym * 1.2, r.T1 + o.gap + 1);
    }
    if (pass < 2 && r.L > 0) WI *= o.size / r.L;
  }
  if (!r.sepOK) hints.push('The object is tall for this pair and may hide part of the reflection. Hold the phone a little higher.');
  // exact scale: the whole scene scales together (eye distance too), so both views stay exact
  const k = o.size / r.L;
  const Hc = E.Hc * k, yA = E.yA * k, yB = r.yB * k, Ym2 = r.Ym * k;
  const zP = even((r.zP + o.minWall) * k - o.minWall), zBot = zP - even(o.plate);
  const qs = [], rects = [];
  for (let j = 0; j <= r.N; j++) qs.push(Math.tan(r.f0 + j * r.d));
  const back = o.margin + arrowLen(o) + ARROW_LIP, T0 = even((r.T0 + o.margin) * k - o.margin), T1 = even((r.T1 - back) * k + back);
  // the arrow (breakit R9): a 1 mm deep triangular recess in the plate's back margin, pointing at the mirror, so the
  // object can't be set down turned around. Per column: from aT0 back to aT0 + length * (1 - |x - centre| / half width).
  const R = Hc - zP / HU, xMid = R * (qs[0] + qs[r.N]) / 2, aLen = arrowLen(o), aT0 = T1 - even(ARROW_LIP + aLen);
  const aDeep = zP - even(Math.min(1, o.plate / 2));
  let thin = Infinity, prevKs = null;
  for (const [j, col] of r.cols.entries()) {
    const teeth = [];
    for (const th of col.teeth) {
      let tF = even(th.tF * k), tU = even(th.tU * k);
      const last = teeth[teeth.length - 1];
      if (last && tF < last.tU) tF = last.tU;
      if (tU < tF + 2) continue;
      thin = Math.min(thin, (tU - tF) / HU);
      rects.push(j, tF / HU, tU / HU);
      teeth.push({ tF, zF: Math.max(zP + 2, even(th.zF * k)), tU, zU: Math.max(zP + 2, even(th.zU * k)), kind: th.kind });
    }
    const rel = Math.abs(R * (qs[j] + qs[j + 1]) / 2 - xMid) / (0.8 * aLen), aT1 = aT0 + even(aLen * (1 - rel));
    if (rel < 1 && aT1 - aT0 >= HU / 2 && (!teeth.length || teeth[teeth.length - 1].tU < aT0 - HU)) teeth.push({ tF: aT0, zF: aDeep, tU: aT1, zU: aDeep, kind: 3 });
    const ks = profileKnots(teeth, T0, T1, zP);
    if (prevKs) separateWalls(prevKs, ks);
    prevKs = ks;
    col.prof = profileFromKnots(ks);
  }
  // frame -> world: turn by lean about x, then lift so the table (the frame line through the back bottom edge, sloping
  // up toward the mirror by lean) is z = 0
  const th = o.lean * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th), tb = T1 / HU, zb = zBot / HU;
  const lift = -tb * st + zb * ct;
  const W = { ct, st, lift, table: t => zb - (tb - t) * st / ct, yz: (t, z) => [t * ct + z * st, -t * st + z * ct - lift] };
  const mesh = makeMesh(r.cols, qs, T0, T1, zP, zBot, Hc, W);
  // readability per view: fins (teeth that serve only the other view) show as stray walls
  let areaA = 0, areaB = 0, clutA = 0, clutB = 0;
  for (const col of r.cols) {
    const f0 = col.phi - r.d / 2, f1 = col.phi + r.d / 2, cphi = Math.cos(col.phi);
    for (let i = 0; i < col.ra.length; i += 2) areaA += cellArea(f0, f1, col.ra[i], col.ra[i + 1], E);
    for (let i = 0; i < col.rb.length; i += 2) areaB += cellArea(f0, f1, col.rb[i], col.rb[i + 1], E);
    for (const t of col.teeth) {
      if (t.kind === 2) clutA += cellArea(f0, f1, (t.tF - E.yA) * cphi / (E.Hc - r.zP), t.aL, E);
      if (t.kind === 1) clutB += cellArea(f0, f1, (r.yB - t.tU) * cphi / (E.Hc - r.zP), t.bL, E);
    }
  }
  const score = (area, clut) => (area > 0 ? clamp(1 - clut / area, 0, 1) : 0);
  const views = { a: { score: iA ? score(areaA, clutA) : 0, fins: areaA ? clutA / areaA : 0 }, b: { score: iB ? score(areaB, clutB) : 0, fins: areaB ? clutB / areaB : 0 } };
  const weak = (v, me, other) => {
    if (v.score >= 0.85) return;
    v.hint = `The ${me} is weaker (${Math.round(v.score * 100)}%): ${other} has parts with nothing of the other shape straight above or below them, ` +
      `and those parts show up here as stray walls. Make both shapes about the same width, or fill the gaps.`;
    hints.push(v.hint);
  };
  if (iA && iB) { weak(views.a, 'straight-on view', 'the mirror shape'); weak(views.b, 'mirror view', 'your first shape'); }
  if (iA && r.pA.stretch > 1.05) hints.push(`The first shape is very ${iA.bh > iA.bw ? 'tall and thin' : 'wide and flat'}, so it was stretched ${r.pA.stretch.toFixed(1)}x to fit.`);
  if (iB && r.pB.stretch > 1.05) hints.push(`The mirror shape is very ${iB.bh > iB.bw ? 'tall and thin' : 'wide and flat'}, so it was stretched ${r.pB.stretch.toFixed(1)}x to fit.`);
  if (r.simplified) hints.push('Very fine detail (many thin stripes stacked up) was simplified so the object stays printable.');
  const thinShare = thinArea(rects, qs, Hc - zP / HU, 0.8);
  if (thinShare > 0.05) hints.push(`About ${Math.round(thinShare * 100)}% of the raised tops are thinner than 0.8 mm and may not print cleanly. Draw with bolder strokes.`);
  // scene, in table coordinates (table at z = 0)
  const P = (x, t, z) => [x, ...W.yz(t, z)];
  const eye = P(0, yA, Hc), aim = P(0, 0, 0);
  const footY = (Ym2 + st * lift) / ct;
  let mirTop = 0, mirX = 0;
  for (const col of r.cols) for (const t of col.teeth) if (t.kind !== 1) { // where the eye's ray to each reflected top meets the mirror
    const sp = (Ym2 - yA) / t.bH, z = W.yz(Ym2, Hc - sp * Math.cos(col.phi))[1];
    mirTop = Math.max(mirTop, z / ct); mirX = Math.max(mirX, Math.abs(sp * Math.sin(col.phi)));
  }
  const xs = mesh.positions;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, height = 0;
  for (let i = 0; i < xs.length; i += 3) { x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i]); y0 = Math.min(y0, xs[i + 1]); y1 = Math.max(y1, xs[i + 1]); height = Math.max(height, xs[i + 2]); }
  return {
    ok: true, hints, views, mesh,
    scene: {
      eye, aim, distance: Math.hypot(eye[1] - aim[1], eye[2] - aim[2]), elevation: o.elevation, lean: o.lean,
      // the mirror: its foot line on the table is y = mirrorY; normal toward the object (leaning back: tipped up)
      mirrorY: footY, mirrorNormal: [0, -ct, st],
      gap: (Ym2 - tb) / ct, mirrorHeight: mirTop + 5, mirrorWidth: Math.max(2 * mirX, x1 - x0) + 20,
      size: [x1 - x0, y1 - y0, height], center: [(x0 + x1) / 2, (y0 + y1) / 2, 0],
    },
    placement: { a: r.pA, b: r.pB },  // where each shape sits in the photo (tangent-plane u, v); see maskToPhoto
    stats: { columns: r.N, teeth: r.cols.reduce((n, c) => n + c.teeth.length, 0), triangles: mesh.labels.length, vertices: mesh.positions.length / 3, thinnest: Number.isFinite(thin) ? thin : null, thinShare, scale: k },
  };
}

// Share of the raised footprint (plan view) narrower than `min` mm in any direction: the tops are rasterised (cells of
// min / 5, coarser only past 400k cells) and opened with a square of side min; what the opening removes is too thin to print well.
// rects: per tooth (column j, front t, back t) in mm; column j spans x = R * qs[j] .. R * qs[j + 1].
function thinArea(rects, qs, R, min) {
  if (!rects.length) return 0;
  let x0 = Infinity, x1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (let i = 0; i < rects.length; i += 3) {
    const a = R * qs[rects[i]], b = R * qs[rects[i] + 1];
    x0 = Math.min(x0, a, b); x1 = Math.max(x1, a, b); t0 = Math.min(t0, rects[i + 1]); t1 = Math.max(t1, rects[i + 2]);
  }
  const c = Math.max(min / 5, Math.sqrt((x1 - x0) * (t1 - t0) / 4e5)), r = Math.max(1, Math.round((min / c - 1) / 2));
  const W = Math.ceil((x1 - x0) / c) + 2 * r + 2, H = Math.ceil((t1 - t0) / c) + 2 * r + 2, on = new Uint8Array(W * H);
  for (let i = 0; i < rects.length; i += 3) {
    const a = R * qs[rects[i]], b = R * qs[rects[i] + 1];
    const xa = Math.round((Math.min(a, b) - x0) / c) + r + 1, xb = Math.round((Math.max(a, b) - x0) / c) + r + 1;
    const ya = Math.round((rects[i + 1] - t0) / c) + r + 1, yb = Math.round((rects[i + 2] - t0) / c) + r + 1;
    for (let y = ya; y < yb; y++) on.fill(1, y * W + xa, y * W + xb);
  }
  // square erosion then dilation, each as two 1D sliding-window passes (all / any within r cells)
  const pass = (src, all, horiz, r) => {
    const out = new Uint8Array(W * H), n = horiz ? W : H, m = horiz ? H : W, at = (u, v) => (horiz ? v * W + u : u * W + v);
    for (let v = 0; v < m; v++) {
      let cnt = 0;
      for (let u = 0; u < Math.min(n, r); u++) cnt += src[at(u, v)];
      for (let u = 0; u < n; u++) {
        if (u + r < n) cnt += src[at(u + r, v)];
        if (u - r - 1 >= 0) cnt -= src[at(u - r - 1, v)];
        const span = Math.min(n - 1, u + r) - Math.max(0, u - r) + 1;
        out[at(u, v)] = all ? (cnt === span ? 1 : 0) : (cnt > 0 ? 1 : 0);
      }
    }
    return out;
  };
  const opened = pass(pass(pass(pass(on, true, true, r), true, false, r), false, true, r + 1), false, false, r + 1); // + 1: stair steps between slices are not thin
  let raised = 0, thin = 0;
  for (let i = 0; i < on.length; i++) if (on[i]) { raised++; if (!opened[i]) thin++; }
  return raised ? thin / raised : 0;
}

// A plain plate: the safe answer for empty input or an internal error. Still a closed solid.
function fallback(o, err, hints) {
  o = options(o);
  const w = o.size, d = o.size * 0.6, h = o.plate, P = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return {
    ok: false, error: err || null, hints: hints || ['Something went wrong with this pair. Try drawing it again, a bit bolder.'],
    views: { a: { score: 0 }, b: { score: 0 } },
    mesh: { positions: new Float32Array(P.flat().map((v, i) => (i % 3 === 0 ? v - w / 2 : i % 3 === 1 ? v - d / 2 : v))), indices: new Uint32Array(F.flat()), labels: new Uint8Array(12) },
    scene: null, placement: null, stats: { columns: 0, teeth: 0, triangles: 12, vertices: 8, thinnest: null },
  };
}

// Photo point (u, v) of mask pixel coordinates (mx, my) under a placement, and back. For tests and the card.
export const maskToPhoto = (p, mx, my) => [p.uc + (mx - p.cx) * p.sx, p.vc - (my - p.cy) * p.sy];
export const photoToMask = (p, u, v) => [p.cx + (u - p.uc) / p.sx, p.cy - (v - p.vc) / p.sy];
