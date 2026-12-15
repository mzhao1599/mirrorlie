// Page wiring: two drawing pads (or presets, or two typed letters) -> core.build -> 3D view, scores, hints, exports.
// The whole design (shapes, strokes, size, mirror lean, fill) lives in the URL hash, so a shared link rebuilds it.
import { build } from './core.js';
import { RES, emptyMask, strokePaths, fillEnclosed, glyphMask, presetMask, PAIRS, PRESETS, hasGlyph } from './shapes.js';
import { stl, threeMF } from './export.js';
import { saveFile } from './save.js';
import { SITE_URL } from './config.js';

const $ = id => document.getElementById(id);
const BRUSH = 14; // px of the 256 px mask
const state = { size: 80, lean: 0, result: null, view: null, busy: false };
const pads = { a: pad('padA', '#ff6a3d'), b: pad('padB', '#2f7dd8') };

// ---------------------------------------------------------------- pads
// A pad is a base shape (preset or letter) plus strokes drawn on top; strokes may be filled where they close a region.
// One pointer draws at a time (a second finger or a palm is ignored), and only the main mouse button draws.
function pad(id, color) {
  const canvas = $(id), p = { canvas, base: null, baseName: '', strokes: [], live: null, liveId: null, mask: emptyMask(), color };
  const toMask = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * RES, (e.clientY - r.top) / r.height * RES]; };
  canvas.addEventListener('pointerdown', e => {
    if (p.live || e.button !== 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    p.liveId = e.pointerId; p.live = [toMask(e)]; p.strokes.push(p.live); paint(p); e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!p.live || e.pointerId !== p.liveId) return;
    const evs = e.getCoalescedEvents?.() ?? [];
    for (const ev of evs.length ? evs : [e]) p.live.push(toMask(ev));
    paint(p);
  });
  const end = e => { if (!p.live || e.pointerId !== p.liveId) return; p.strokes[p.strokes.length - 1] = tidy(p.live); p.live = null; p.liveId = null; edited(p); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  new ResizeObserver(() => paint(p)).observe(canvas);
  return p;
}
// a hand edit: the letters box no longer names the drawing
function edited(p) { refresh(p); $('letters').value = ''; schedule(); syncHash(); }
function refresh(p) {
  const m = p.base ? { w: RES, h: RES, data: p.base.data.slice() } : emptyMask();
  if (p.strokes.length) {
    const s = strokePaths(emptyMask(), p.strokes, BRUSH);
    if ($('fill').checked) fillEnclosed(s);
    for (let i = 0; i < m.data.length; i++) m.data[i] = Math.max(m.data[i], s.data[i]);
  }
  p.mask = m; p.pic = picture(m, p.color); paint(p);
}
// the mask as a coloured RES x RES canvas, made once per change, not on every pointer move
function picture(mask, color) {
  const t = document.createElement('canvas'); t.width = t.height = RES;
  const g = t.getContext('2d'), im = g.createImageData(RES, RES), [r, gg, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < RES * RES; i++) { const a = mask.data[i]; if (a > 0) { const o = 4 * i; im.data[o] = r; im.data[o + 1] = gg; im.data[o + 2] = b; im.data[o + 3] = Math.round(255 * Math.min(1, a)); } }
  g.putImageData(im, 0, 0);
  return t;
}
function paint(p) {
  const c = p.canvas, d = Math.min(devicePixelRatio, 2), w = Math.round(c.clientWidth * d);
  if (!w) return;
  if (c.width !== w) { c.width = c.height = w; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, w); g.imageSmoothingEnabled = true;
  if (p.pic) g.drawImage(p.pic, 0, 0, w, w);
  const live = p.live; // the stroke being drawn, before it is rasterised
  if (live) {
    g.strokeStyle = p.color; g.lineWidth = BRUSH * w / RES; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); live.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, x * w / RES, y * w / RES)); if (live.length === 1) g.lineTo(live[0][0] * w / RES + 0.01, live[0][1] * w / RES); g.stroke();
  }
  if (!p.base && !p.strokes.length) {
    g.fillStyle = '#5a6773'; g.font = `${13 * d}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText('draw here', w / 2, w / 2);
  }
}
function setBase(k, name) { const p = pads[k]; p.baseName = name || ''; p.base = name ? shape(name) : null; p.strokes = []; refresh(p); }
document.addEventListener('click', e => {
  const u = e.target.dataset?.undo, c = e.target.dataset?.clear;
  if (u) { const p = pads[u]; if (p.strokes.length) p.strokes.pop(); else { p.base = null; p.baseName = ''; } edited(p); }
  if (c) { setBase(c, null); edited(pads[c]); }
});
$('fill').addEventListener('change', () => { refresh(pads.a); refresh(pads.b); schedule(); syncHash(); });

// presets and letters
for (const pr of PAIRS) {
  const b = Object.assign(document.createElement('button'), { textContent: pr.label });
  b.addEventListener('click', () => usePair(pr.a, pr.b));
  $('presets').append(b);
}
const shape = n => (n.length === 1 ? glyphMask(n) : presetMask(n));
const okName = n => !!n && (n.length === 1 ? hasGlyph(n) : Object.hasOwn(PRESETS, n));
function usePair(a, b) { setBase('a', a); setBase('b', b); $('letters').value = a.length === 1 && b.length === 1 ? a + b : ''; syncHash(); schedule(); }
$('letters').addEventListener('input', e => {
  const t = [...e.target.value.toUpperCase()].filter(hasGlyph).join('').slice(0, 2);
  e.target.value = t;
  if (t.length === 2) usePair(t[0], t[1]);
});

// ---------------------------------------------------------------- the hash: a=<shape>&sa=<strokes>&b=..&sb=..&s=80&l=0&f=1
// strokes: base64url bytes, per stroke a 2-byte point count then x, y per point (0-255), points closer than 2 px dropped
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
// a finished stroke as the hash stores it (whole pixels, points at least 2 px apart), so a shared link is exact
function tidy(st) {
  const pts = [];
  for (const [x, y] of st) { const q = [Math.max(0, Math.min(255, Math.round(x))), Math.max(0, Math.min(255, Math.round(y)))], l = pts[pts.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) >= 2) pts.push(q); }
  return pts;
}
function packStrokes(strokes) {
  const out = [];
  for (const pts of strokes) out.push(pts.length >> 8, pts.length & 255, ...pts.flat()); // strokes are tidy (end())
  return out.length ? b64(out) : '';
}
function unpackStrokes(s) {
  const d = unb64(s), out = [];
  for (let i = 0; i + 1 < d.length;) { const n = (d[i] << 8) | d[i + 1]; i += 2; const st = []; for (let k = 0; k < n && i + 1 < d.length; k++, i += 2) st.push([d[i], d[i + 1]]); if (st.length) out.push(st); }
  return out;
}
let lastHash = null;
function syncHash() {
  const h = new URLSearchParams();
  for (const k of ['a', 'b']) { const p = pads[k]; if (p.baseName) h.set(k, p.baseName); const s = packStrokes(p.strokes); if (s) h.set('s' + k, s); }
  if (state.size !== 80) h.set('s', state.size);
  if (state.lean) h.set('l', state.lean);
  if (!$('fill').checked) h.set('f', '0');
  const t = h.toString();
  lastHash = t;
  if (location.hash.slice(1) !== t) history.replaceState(null, '', t ? '#' + t : location.pathname + location.search);
}
// rebuild everything from the hash (on load, and when the address bar's hash is edited); true if it held a design
function loadHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  let any = false;
  if (h.has('f')) $('fill').checked = h.get('f') !== '0';
  for (const k of ['a', 'b']) {
    const n = h.get(k), s = h.get('s' + k);
    const p = pads[k];
    p.baseName = okName(n) ? n : ''; p.base = p.baseName ? shape(p.baseName) : null;
    try { p.strokes = s ? unpackStrokes(s) : []; } catch { p.strokes = []; }
    refresh(p);
    if (pads[k].baseName || pads[k].strokes.length) any = true;
  }
  const n = +h.get('s');
  setSize(Number.isFinite(n) && n >= 40 && n <= 160 ? Math.round(n / 5) * 5 : 80);
  const l = +h.get('l');
  setLean(Number.isFinite(l) ? Math.max(0, Math.min(10, Math.round(l))) : 0);
  const a = pads.a.baseName, b = pads.b.baseName;
  $('letters').value = a.length === 1 && b.length === 1 && !pads.a.strokes.length && !pads.b.strokes.length ? a + b : '';
  return any;
}
addEventListener('hashchange', () => { if (location.hash.slice(1) !== lastHash) { loadHash(); syncHash(); schedule(); } });

// ---------------------------------------------------------------- build + show
function setSize(v) { state.size = v; $('size').value = v; $('sizeOut').textContent = `${v} mm`; }
function setLean(v) { state.lean = v; $('lean').value = v; $('leanOut').textContent = v ? `${v}° back` : 'upright'; }
$('size').addEventListener('input', e => { setSize(+e.target.value); schedule(); syncHash(); });
$('lean').addEventListener('input', e => { setLean(+e.target.value); schedule(); syncHash(); });
let timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(rebuild, 40); }
function rebuild() {
  clearTimeout(timer);
  const r = build(pads.a.mask, pads.b.mask, { size: state.size, lean: state.lean });
  state.result = r;
  state.view?.show(r);
  const pct = v => `${Math.round(v * 100)}%`;
  $('scoreA').textContent = pct(r.views.a.score); $('barA').style.width = pct(r.views.a.score);
  $('scoreB').textContent = pct(r.views.b.score); $('barB').style.width = pct(r.views.b.score);
  $('hints').replaceChildren(...r.hints.map(h => Object.assign(document.createElement('li'), { textContent: h })));
  const s = r.scene, mm = v => Math.round(v), cm = v => (v / 10).toFixed(1);
  $('facts').textContent = s ? `Object ${mm(s.size[0])} × ${mm(s.size[1])} × ${mm(s.size[2])} mm (${r.stats.triangles.toLocaleString()} triangles, one closed solid). ` +
    `Mirror ${cm(s.gap)} cm behind it${s.lean ? `, leaning back ${s.lean}° (the base is a wedge to match)` : ', exactly upright'}; view from ${cm(s.distance)} cm, ${s.elevation}° down. ` +
    `The arrow in the base points at the mirror. Built in ${r.stats.ms} ms.` : '';
  $('distA').textContent = s ? `${cm(s.distance)} cm (made for)` : '';
  for (const id of ['dlSTL', 'dl3MF', 'dlCard', 'dlClip']) $(id).disabled = !s;
  window.mirrorlie.result = r; window.mirrorlie.builds++;
}

// ---------------------------------------------------------------- exports
const say = t => { $('status').textContent = t; };
const name = () => { const t = $('letters').value; return 'mirrorlie' + (t.length === 2 ? '-' + t.toLowerCase() : ''); };
$('dlSTL').addEventListener('click', () => { saveFile(new Blob([stl(state.result.mesh)], { type: 'model/stl' }), name() + '.stl'); say('STL saved (millimetres).'); });
$('dl3MF').addEventListener('click', async () => {
  saveFile(new Blob([await threeMF(state.result.mesh, name())], { type: 'model/3mf' }), name() + '.3mf');
  say('3MF saved (millimetres). The top faces are tagged as a second material; many slicers ignore that, so plan on the marker step.');
});
async function withView(label, fn) {
  if (!state.view?.ready) { say('The 3D view is not loaded, so this needs a reload.'); return; }
  if (state.busy) return;
  state.busy = true;
  try { await fn(); } catch (e) { console.error(e); say(`Could not make the ${label}: ${e.message || e}`); }
  finally { state.busy = false; }
}
$('dlCard').addEventListener('click', () => withView('card', async () => {
  say('Making your card…');
  const { viewCard } = await import('./card.js');
  const f = await viewCard(state.view, state.result, pads.a.mask, pads.b.mask);
  saveFile(f, f.name); say('Card saved: print it and keep it with the object.');
}));
$('dlClip').addEventListener('click', () => withView('clip', async () => {
  const { makeClip } = await import('./share.js');
  const f = await makeClip(state.view, k => say(`Making your clip… ${Math.round(k * 100)}%`));
  window.mirrorlie.clip = { type: f.type, size: f.size, name: f.name };
  if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer: coarse)').matches) {
    say('Clip ready.');
    const b = Object.assign(document.createElement('button'), { className: 'go', textContent: 'Share the clip' });
    // a cancelled share sheet is an AbortError: nothing to do. Only a real failure falls back to saving the file.
    b.onclick = () => navigator.share({ files: [f], text: `One object, two shapes: ${SITE_URL}` }).catch(e => { if (e?.name !== 'AbortError') saveFile(f, f.name); });
    $('status').append(' ', b);
  } else { saveFile(f, f.name); say(`Clip saved (${(f.size / 1e6).toFixed(1)} MB ${f.name.split('.').pop().toUpperCase()}).`); }
}));
$('toMirror').addEventListener('click', () => state.view?.go(['object', 'mirror']));
$('toEye').addEventListener('click', () => state.view?.go('eye'));
$('toSide').addEventListener('click', () => state.view?.go('side'));
for (const b of document.querySelectorAll('[data-dist]')) b.addEventListener('click', () => state.view?.go(b.dataset.dist === 'design' ? 'eye' : `eye@${b.dataset.dist}`));
function setLook(look) {
  state.view?.setLook(look);
  for (const b of document.querySelectorAll('[data-look]')) b.setAttribute('aria-pressed', String(b.dataset.look === look));
  $('lookTag').hidden = look !== 'marker';
}
for (const b of document.querySelectorAll('[data-look]')) b.addEventListener('click', () => setLook(b.dataset.look));

// ---------------------------------------------------------------- start
window.mirrorlie = { state, pads, builds: 0, rebuild };
if (!loadHash()) usePair('heart', 'star');
syncHash();
rebuild();
import('./viewer.js').then(({ createViewer }) => {
  state.view = createViewer($('view'));
  if (state.result) state.view.show(state.result);
  state.view.go('eye', 1);
  const og = new URLSearchParams(location.search).has('og');
  if (og) showSocial();
  // the hook, once: from the object to its reflection and back to the phone's view
  else if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => state.view.go(['object', 'mirror', 'eye']), 500);
  window.mirrorlie.ready = true;
}).catch(e => { console.error(e); $('viewMsg').textContent = 'The 3D view could not load (it needs three.js from cdn.jsdelivr.net). Drawing and downloads still work.'; window.mirrorlie.ready = true; });

// ?og: the page becomes the 1200 x 630 social card (for making og.png with a headless browser screenshot)
async function showSocial() {
  const { socialCard } = await import('./card.js');
  setLook('marker'); // the hook in one picture; socialCard labels it
  await new Promise(r => setTimeout(r, 300));
  const c = await socialCard(state.view);
  Object.assign(c.style, { position: 'fixed', left: 0, top: 0, width: '1200px', height: '630px', zIndex: 9 });
  document.body.append(c); document.body.style.overflow = 'hidden'; window.mirrorlie.og = true;
}
