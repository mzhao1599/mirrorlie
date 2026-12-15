// Share clip: a 6 s vertical video of the orbit that reveals the mirror (side view -> the phone's spot -> tilt up to
// the reflection -> both), with the site address burned in, in the 3D view's look (as printed, or the marker look,
// labelled). Same approach as Blockshot's share.js: MP4 (H.264) via
// WebCodecs + mp4-muxer (MIT, pinned) where the browser has it, else MediaRecorder (WebM or MP4) in real time, else a
// zip of PNG frames. Returns a File.
import { SITE_URL } from './config.js';
import { zip } from './zip.js';

const MUXER = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs';
const FPS = 30, SECONDS = 6, W = 720, H = 1280, MARKER = 'Marker on the top edge';
const yieldTask = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

// camera path and captions over k in [0, 1]
const STEPS = [ // [until k, from, to, caption]
  [0.27, 'side', 'object', 'Draw two shapes...'],
  [0.45, 'object', 'object', 'Look at the object: one shape.'],
  [0.68, 'object', 'mirror', 'Look in the mirror...'],
  [0.82, 'mirror', 'mirror', '...the other shape.'],
  [1.00, 'mirror', 'eye', 'One object. Real math.'],
];
function stepAt(k) { let a = 0; for (const s of STEPS) { if (k <= s[0]) return [s, (k - a) / (s[0] - a)]; a = s[0]; } return [STEPS[STEPS.length - 1], 1]; }

function painter(view) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  return { canvas: c, path: (k, aspect) => { const [s, t] = stepAt(k); return view.lerpShot(view.shot(s[1], aspect), view.shot(s[2], aspect), view.ease(t)); },
    paint(gl, k) {
      g.drawImage(gl, 0, 0, W, H);
      const [s] = stepAt(k);
      g.font = '600 46px system-ui, -apple-system, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffffffe0'; const tw = g.measureText(s[3]).width + 56;
      g.beginPath(); g.roundRect((W - tw) / 2, 70, tw, 84, 42); g.fill();
      g.fillStyle = '#17212b'; g.fillText(s[3], W / 2, 113);
      g.font = '700 40px system-ui, -apple-system, "Segoe UI", sans-serif';
      const uw = g.measureText(SITE_URL).width + 60;
      g.fillStyle = '#17212bd0'; g.beginPath(); g.roundRect((W - uw) / 2, H - 150, uw, 78, 39); g.fill();
      g.fillStyle = '#fff'; g.fillText(SITE_URL, W / 2, H - 111);
      if (view.look === 'marker') { // the coloured tops are the card's marker step, not how a print comes out
        g.font = '600 30px system-ui, -apple-system, "Segoe UI", sans-serif'; const lw = g.measureText(MARKER).width + 36;
        g.fillStyle = '#ffffffd0'; g.beginPath(); g.roundRect((W - lw) / 2, 176, lw, 52, 26); g.fill();
        g.fillStyle = '#17212b'; g.fillText(MARKER, W / 2, 203);
      }
    } };
}

async function viaWebCodecs(view, p, onProgress) {
  if (!globalThis.VideoEncoder) return null;
  const muxerP = import(MUXER); muxerP.catch(() => {}); // fetch while the codecs are probed
  let cfg = null;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
    const c = { codec, width: W, height: H, framerate: FPS, bitrate: 4e6, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { cfg = c; break; } } catch {}
  }
  if (!cfg) return null;
  const { Muxer, ArrayBufferTarget } = await muxerP;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset', video: { codec: 'avc', width: W, height: H, frameRate: FPS } });
  let err = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { err = e; } });
  try {
    enc.configure(cfg);
    const n = FPS * SECONDS;
    await view.capture({ width: W, height: H, frames: n, path: p.path, onFrame: async (gl, i) => {
      p.paint(gl, i / (n - 1));
      const f = new VideoFrame(p.canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(f, { keyFrame: i % FPS === 0 }); f.close();
      while (enc.encodeQueueSize > 4 && !err) await yieldTask();
      if (err) throw err;
      onProgress((i + 1) / n);
    } });
    await enc.flush();
  } finally { if (enc.state !== 'closed') enc.close(); }
  muxer.finalize();
  return new File([muxer.target.buffer], 'mirrorlie.mp4', { type: 'video/mp4' });
}

async function viaRecorder(view, p, onProgress) {
  if (!globalThis.MediaRecorder || !p.canvas.captureStream) return null;
  const type = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  if (!type) return null;
  const stream = p.canvas.captureStream(0), track = stream.getVideoTracks()[0];
  const push = track.requestFrame ? () => track.requestFrame() : stream.requestFrame ? () => stream.requestFrame() : () => {};
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const done = new Promise(r => { rec.onstop = r; });
  rec.start();
  const n = FPS * SECONDS, t0 = performance.now();
  try {
    await view.capture({ width: W, height: H, frames: n, path: p.path, onFrame: async (gl, i) => {
      p.paint(gl, i / (n - 1)); push(); onProgress((i + 1) / n);
      const wait = t0 + (i + 1) * 1000 / FPS - performance.now(); // real time: the recorder stamps frames as they come
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
    } });
  } finally { rec.stop(); await done; track.stop(); }
  const bare = type.split(';')[0];
  return new File(parts, bare === 'video/mp4' ? 'mirrorlie.mp4' : 'mirrorlie.webm', { type: bare });
}

async function viaFrames(view, p, onProgress) { // last resort: 12 PNG frames in a zip
  const files = [], n = 12;
  await view.capture({ width: W, height: H, frames: n, path: p.path, onFrame: async (gl, i) => {
    p.paint(gl, i / (n - 1));
    const b = await new Promise(r => p.canvas.toBlob(r, 'image/png'));
    files.push({ name: `mirrorlie-${String(i + 1).padStart(2, '0')}.png`, data: new Uint8Array(await b.arrayBuffer()), store: true });
    onProgress((i + 1) / n);
  } });
  return new File([await zip(files)], 'mirrorlie-frames.zip', { type: 'application/zip' });
}

export async function makeClip(view, onProgress = () => {}) {
  const p = painter(view);
  for (const how of [viaWebCodecs, viaRecorder, viaFrames]) {
    try { const f = await how(view, p, onProgress); if (f && f.size) return f; }
    catch (e) { console.warn('mirrorlie: clip via', how.name, 'failed:', e); }
  }
  throw new Error('This browser cannot make the clip.');
}
