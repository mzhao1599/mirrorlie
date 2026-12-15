// Multi-touch and mouse-button check for the drawing pads (breakit R3). Run in the page's console (or a browser tool's
// JS runner) once the page has loaded; it returns { pass, ... }. Synthetic pointer ids are not "active" pointers, so
// setPointerCapture is stubbed first (the 47f7ccf page throws on it otherwise and the bug never shows).
// Expected: a right click draws nothing; a second finger landing mid-stroke neither starts a stroke nor ends the first.
(() => {
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  const ml = window.mirrorlie, c = document.getElementById('padB'), r = c.getBoundingClientRect(), p = ml.pads.b;
  const ev = (type, id, x, y, button = 0) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x * r.width, clientY: r.top + y * r.height, button, buttons: 1, bubbles: true, cancelable: true }));
  let s0 = p.strokes.length;
  ev('pointerdown', 7, 0.5, 0.5, 2); ev('pointerup', 7, 0.5, 0.5, 2);
  const rightClickStrokes = p.strokes.length - s0;
  s0 = p.strokes.length;
  ev('pointerdown', 1, 0.1, 0.1); ev('pointermove', 1, 0.2, 0.1);
  ev('pointerdown', 2, 0.9, 0.9); ev('pointermove', 2, 0.8, 0.9); ev('pointerup', 2, 0.8, 0.9);
  ev('pointermove', 1, 0.4, 0.1); ev('pointerup', 1, 0.4, 0.1);
  const added = p.strokes.slice(s0), first = added[0] || [];
  const pass = rightClickStrokes === 0 && added.length === 1 && first.length >= 3 && first.every(([, y]) => y < 64);
  return { pass, rightClickStrokes, strokesAdded: added.length, firstStroke: first.map(q => q.map(Math.round)) };
})();
