// Watertightness of a binary STL, read as bytes (e.g. back from disk). Vertices are welded only when their float32
// coordinates are bit-identical. Checks, edge by edge: every undirected edge in exactly 2 triangles, every directed
// edge exactly once (consistent orientation), no degenerate triangle (repeated vertex or area < 1e-9 mm^2), every
// vertex's triangles form one fan (no pinch points), one shell (faces joined through shared edges), volume > 0.
export function readSTL(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = dv.getUint32(80, true);
  if (bytes.byteLength !== 84 + 50 * n) throw new Error(`STL size ${bytes.byteLength} != 84 + 50 * ${n}`);
  const tris = new Float32Array(9 * n);
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) tris[9 * t + k] = dv.getFloat32(84 + 50 * t + 12 + 4 * k, true);
  return tris;
}

export function checkTris(tris) {
  const n = tris.length / 9, u32 = new Uint32Array(tris.buffer, tris.byteOffset, tris.length);
  const ids = new Map(), F = new Uint32Array(3 * n);
  for (let i = 0; i < 3 * n; i++) {
    const k = `${u32[3 * i]},${u32[3 * i + 1]},${u32[3 * i + 2]}`;
    let v = ids.get(k); if (v === undefined) { v = ids.size; ids.set(k, v); } F[i] = v;
  }
  const nv = ids.size;
  let degenerate = 0, vol = 0;
  for (let t = 0; t < n; t++) {
    const a = F[3 * t], b = F[3 * t + 1], c = F[3 * t + 2];
    const p = i => [tris[9 * t + 3 * i], tris[9 * t + 3 * i + 1], tris[9 * t + 3 * i + 2]];
    const [A, B, C] = [p(0), p(1), p(2)];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const cr = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (a === b || b === c || a === c || Math.hypot(...cr) / 2 < 1e-9) degenerate++;
    vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
  }
  // edges: key = lo * nv + hi (fits in a double for nv < 2^26)
  const und = new Map(), dir = new Map();
  for (let t = 0; t < n; t++) for (let e = 0; e < 3; e++) {
    const a = F[3 * t + e], b = F[3 * t + (e + 1) % 3];
    const ku = Math.min(a, b) * nv + Math.max(a, b), kd = a * nv + b;
    const L = und.get(ku); if (L) L.push(t); else und.set(ku, [t]);
    dir.set(kd, (dir.get(kd) || 0) + 1);
  }
  let edgesNot2 = 0, directedDup = 0;
  for (const L of und.values()) if (L.length !== 2) edgesNot2++;
  for (const c of dir.values()) if (c !== 1) directedDup++;
  // shells: union-find over triangles sharing an edge
  const par = new Int32Array(n).map((_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (const L of und.values()) for (let i = 1; i < L.length; i++) { const a = find(L[0]), b = find(L[i]); if (a !== b) par[a] = b; }
  let shells = 0; for (let t = 0; t < n; t++) if (find(t) === t) shells++;
  // vertex links: around each vertex, the triangles chained through shared edges must form a single cycle
  const around = Array.from({ length: nv }, () => []);
  for (let t = 0; t < n; t++) for (let e = 0; e < 3; e++) around[F[3 * t + e]].push(t);
  let pinched = 0;
  for (let v = 0; v < nv; v++) {
    const ts = around[v]; if (ts.length < 3) { pinched++; continue; }
    const next = new Map(); // directed: in triangle (v, a, b) the fan goes a -> b
    for (const t of ts) { const i = [0, 1, 2].find(k => F[3 * t + k] === v); next.set(F[3 * t + (i + 1) % 3], F[3 * t + (i + 2) % 3]); }
    if (next.size !== ts.length) { pinched++; continue; }
    let start = next.keys().next().value, cur = start, steps = 0;
    do { cur = next.get(cur); steps++; } while (cur !== undefined && cur !== start && steps <= ts.length);
    if (cur !== start || steps !== ts.length) pinched++;
  }
  const watertight = edgesNot2 === 0 && directedDup === 0 && degenerate === 0 && pinched === 0;
  return { triangles: n, vertices: nv, edgesNot2, directedDup, degenerate, pinched, shells, volume: Math.round(vol), ok: watertight && shells === 1 && vol > 0 };
}
