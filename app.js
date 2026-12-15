// Page wiring: two drawing pads (or presets, or two typed letters) -> core.build -> 3D view, scores, hints, exports.
import { build } from './core.js';
import { RES, emptyMask, strokePaths, fillEnclosed, glyphMask, presetMask, PAIRS, PRESETS, hasGlyph } from './shapes.js';
import { stl, threeMF } from './export.js';
import { saveFile } from './save.js';
import { SITE_URL } from './config.js';

const $ = id => document.getElementById(id);
const BRUSH = 14; // px of the 256 px mask
const state = { size: 80, result: null, view: null, busy: false };
const pads = { a: pad('padA', '#ff6a3d'), b: pad('padB', '#2f7dd8') };

// ---------------------------------------------------------------- pads
// A pad is a base shape (preset or letter) plus strokes drawn on top; strokes may be filled where they close a region.
function pad(id, color) {
  const canvas = $(id), p = { canvas, base: null, strokes: [], live: null, mask: emptyMask(), color };
  const toMask = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * RES, (e.clientY - r.top) / r.height * RES]; };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); p.live = [toMask(e)]; p.strokes.push(p.live); paint(p); e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!p.live) return;
    for (const ev of e.getCoalescedEvents?.() ?? [e]) p.live.push(toMask(ev));
    paint(p);
  });
  const end = () => { if (!p.live) return; p.live = null; refresh(p); schedule(); setHash(''); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  new ResizeObserver(() => paint(p)).observe(canvas);
  return p;
}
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
  const im = new ImageData(RES, RES), [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < RES * RES; i++) { const a = mask.data[i]; if (a > 0) { const o = 4 * i; im.data[o] = r; im.data[o + 1] = g; im.data[o + 2] = b; im.data[o + 3] = Math.round(255 * Math.min(1, a)); } }
  const t = new OffscreenCanvas(RES, RES); t.getContext('2d').putImageData(im, 0, 0);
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
    g.fillStyle = '#9aa6b1'; g.font = `${13 * d}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText('draw here', w / 2, w / 2);
  }
}
function setBase(k, mask) { const p = pads[k]; p.base = mask; p.strokes = []; refresh(p); }
document.addEventListener('click', e => {
  const u = e.target.dataset?.undo, c = e.target.dataset?.clear;
  if (u) { const p = pads[u]; if (p.strokes.length) p.strokes.pop(); else p.base = null; refresh(p); schedule(); setHash(''); }
  if (c) { setBase(c, null); schedule(); setHash(''); }
});
$('fill').addEventListener('change', () => { refresh(pads.a); refresh(pads.b); schedule(); });

// presets and letters
for (const pr of PAIRS) {
  const b = Object.assign(document.createElement('button'), { textContent: pr.label });
  b.addEventListener('click', () => usePair(pr.a, pr.b));
  $('presets').append(b);
}
const shape = n => (n.length === 1 ? glyphMask(n) : presetMask(n));
function usePair(a, b) { setBase('a', shape(a)); setBase('b', shape(b)); $('letters').value = a.length === 1 && b.length === 1 ? a + b : ''; setHash(`a=${a}&b=${b}`); schedule(); }
$('letters').addEventListener('input', e => {
  const t = [...e.target.value.toUpperCase()].filter(hasGlyph).join('').slice(0, 2);
  e.target.value = t;
  if (t.length === 2) usePair(t[0], t[1]);
});
function setHash(h) { if (location.hash.slice(1) !== h) history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); }

// ---------------------------------------------------------------- build + show
$('size').addEventListener('input', e => { state.size = +e.target.value; $('sizeOut').textContent = `${state.size} mm`; schedule(); });
let timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(rebuild, 40); }
function rebuild() {
  clearTimeout(timer);
  const r = build(pads.a.mask, pads.b.mask, { size: state.size });
  state.result = r;
  state.view?.show(r);
  const pct = v => `${Math.round(v * 100)}%`;
  $('scoreA').textContent = pct(r.views.a.score); $('barA').style.width = pct(r.views.a.score);
  $('scoreB').textContent = pct(r.views.b.score); $('barB').style.width = pct(r.views.b.score);
  $('hints').replaceChildren(...r.hints.map(h => Object.assign(document.createElement('li'), { textContent: h })));
  const s = r.scene, mm = v => Math.round(v);
  $('facts').textContent = s ? `Object ${mm(s.size[0])} × ${mm(s.size[1])} × ${mm(s.size[2])} mm (${r.stats.triangles.toLocaleString()} triangles, one closed solid). ` +
    `Mirror ${(s.gap / 10).toFixed(1)} cm behind it; view from ${(s.distance / 10).toFixed(1)} cm, ${s.elevation}° down. Built in ${r.stats.ms} ms.` : '';
  for (const id of ['dlSTL', 'dl3MF', 'dlCard', 'dlClip']) $(id).disabled = !s;
  window.mirrorlie.result = r; window.mirrorlie.builds++;
}

// ---------------------------------------------------------------- exports
const say = t => { $('status').textContent = t; };
const name = () => { const t = $('letters').value; return 'mirrorlie' + (t.length === 2 ? '-' + t.toLowerCase() : ''); };
$('dlSTL').addEventListener('click', () => { saveFile(new Blob([stl(state.result.mesh)], { type: 'model/stl' }), name() + '.stl'); say('STL saved (millimetres).'); });
$('dl3MF').addEventListener('click', async () => { saveFile(new Blob([await threeMF(state.result.mesh, name())], { type: 'model/3mf' }), name() + '.3mf'); say('3MF saved (millimetres, tops in a second colour).'); });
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
    b.onclick = () => navigator.share({ files: [f], text: `One object, two shapes: ${SITE_URL}` }).catch(() => saveFile(f, f.name));
    $('status').append(' ', b);
  } else { saveFile(f, f.name); say(`Clip saved (${(f.size / 1e6).toFixed(1)} MB ${f.name.split('.').pop().toUpperCase()}).`); }
}));
$('toMirror').addEventListener('click', () => state.view?.go(['object', 'mirror']));
$('toEye').addEventListener('click', () => state.view?.go('eye'));
$('toSide').addEventListener('click', () => state.view?.go('side'));

// ---------------------------------------------------------------- start
window.mirrorlie = { state, pads, builds: 0, rebuild };
const h = new URLSearchParams(location.hash.slice(1));
const ok = n => !!n && (n.length === 1 ? hasGlyph(n) : Object.hasOwn(PRESETS, n));
const a0 = h.get('a'), b0 = h.get('b');
if (ok(a0) && ok(b0)) usePair(a0, b0); else usePair('heart', 'star');
rebuild();
import('./viewer.js').then(({ createViewer }) => {
  state.view = createViewer($('view'));
  if (state.result) state.view.show(state.result);
  state.view.go('eye', 1);
  if (new URLSearchParams(location.search).has('og')) showSocial();
  window.mirrorlie.ready = true;
}).catch(e => { console.error(e); $('viewMsg').textContent = 'The 3D view could not load (it needs three.js from cdn.jsdelivr.net). Drawing and downloads still work.'; window.mirrorlie.ready = true; });

// ?og: the page becomes the 1200 x 630 social card (for making og.png with a headless browser screenshot)
async function showSocial() {
  const { socialCard } = await import('./card.js');
  await new Promise(r => setTimeout(r, 300));
  const c = await socialCard(state.view);
  Object.assign(c.style, { position: 'fixed', left: 0, top: 0, width: '1200px', height: '630px', zIndex: 9 });
  document.body.append(c); document.body.style.overflow = 'hidden'; window.mirrorlie.og = true;
}
