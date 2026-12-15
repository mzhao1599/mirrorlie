// 3D view: the solid on a table in front of a real planar mirror (three.js Reflector renders the reflection from the
// mirrored camera, so what you see in it is the true mirror image). Orbit with mouse or finger. Camera moves:
// 'eye' (the phone's spot: object and reflection), 'object' (shape A), 'mirror' (shape B), 'side' (a scrambled look).
// World from core.js (x right, y toward the mirror, z up, mm) maps to three as (x, z, -y).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { LABELS } from './core.js';

const W3 = (p, k = 1) => new THREE.Vector3(p[0] * k, p[2] * k, -p[1] * k);
const COLORS = { [LABELS.TOP]: 0xff6a3d, [LABELS.BASE]: 0xd9d0c3, default: 0xf1ece4 };
const LINEAR = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, new THREE.Color().setHex(v).convertSRGBToLinear()]));
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

export function createViewer(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9eef2);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8f80, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-120, 400, 260); scene.add(sun);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0xcaa883, roughness: 0.9 }));
  table.rotation.x = -Math.PI / 2; table.position.y = -0.05; scene.add(table);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.48; controls.minDistance = 60; controls.maxDistance = 1500;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75 });
  let body = null, mirror = null, frame = null, info = null, raf = 0, anim = null, busy = false;

  const draw = () => {
    raf = 0;
    if (anim) { const k = Math.min(1, (performance.now() - anim.t0) / anim.ms); apply(lerpShot(anim.from, anim.to, ease(k))); if (k >= 1) { const done = anim.done; anim = null; done?.(); } else want(); }
    else if (controls.update()) want();
    renderer.render(scene, camera);
  };
  const want = () => { if (!busy) raf ||= requestAnimationFrame(draw); };
  controls.addEventListener('change', want);
  controls.addEventListener('start', () => { anim = null; });
  const fit = () => {
    if (busy) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); want();
  };
  new ResizeObserver(fit).observe(host);

  // camera shots: { pos: Vector3, target: Vector3, fov }
  const apply = s => { camera.position.copy(s.pos); controls.target.copy(s.target); camera.fov = s.fov; camera.updateProjectionMatrix(); camera.lookAt(s.target); };
  const lerpShot = (a, b, k) => ({ pos: a.pos.clone().lerp(b.pos, k), target: a.target.clone().lerp(b.target, k), fov: a.fov + (b.fov - a.fov) * k });
  const current = () => ({ pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov });
  function shot(name, aspect = camera.aspect) {
    const s = info.scene, eye = W3(s.eye), aim = W3(s.aim), pA = info.placement.a, pB = info.placement.b;
    // the photo direction (u, v) from the eye: f + u r + v up, with r = x and up = r x f
    const f = new THREE.Vector3().subVectors(aim, eye).normalize(), r = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3().crossVectors(r, f);
    const toward = (u, v) => eye.clone().add(f.clone().add(r.clone().multiplyScalar(u)).add(up.clone().multiplyScalar(v)).multiplyScalar(s.distance));
    const fovFor = (h, w) => 2 * Math.atan(Math.max(h, w / aspect) / 2) * 180 / Math.PI;
    if (name === 'object') return { pos: eye, target: toward(pA.uc, pA.vc), fov: fovFor(pA.h * 1.5, pA.w * 1.5) };
    if (name === 'mirror') return { pos: eye, target: toward(pB.uc, pB.vc), fov: fovFor(pB.h * 1.6, pB.w * 1.6) };
    if (name === 'eye') {
      const top = pB.vc + pB.h * 0.75, bot = pA.vc - pA.h * 0.75;
      return { pos: eye, target: toward(0, (top + bot) / 2), fov: fovFor((top - bot) * 1.08, Math.max(pA.w, pB.w) * 1.4) };
    }
    // 'side': up and to the right, where the tops look scrambled
    const c = W3(s.center), d = s.distance * 1.05;
    return { pos: c.clone().add(new THREE.Vector3(d * 0.72, d * 0.42, d * 0.2)), target: c.clone().add(new THREE.Vector3(0, s.size[2] * 0.4, -s.gap * 0.6)), fov: 32 };
  }

  function show(result) {
    info = result;
    if (body) { scene.remove(body); body.geometry.dispose(); }
    const { positions: P, indices: I, labels: L } = result.mesh, n = I.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = I[i] * 3; pos[3 * i] = P[v]; pos[3 * i + 1] = P[v + 2]; pos[3 * i + 2] = -P[v + 1];
      const c = LINEAR[L[(i / 3) | 0]] ?? LINEAR.default; col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    body = new THREE.Mesh(g, mat); scene.add(body);
    const s = result.scene;
    if (!s) { want(); return; }
    const mw = Math.max(s.mirrorWidth * 1.4, s.size[0] * 2.2, 160), mh = Math.max(s.mirrorHeight * 1.25, 120);
    if (mirror) { scene.remove(mirror, frame); mirror.geometry.dispose(); mirror.dispose?.(); frame.geometry.dispose(); frame.material.dispose(); }
    const dpr = renderer.getPixelRatio();
    mirror = new Reflector(new THREE.PlaneGeometry(mw, mh), { color: 0xc8d0d8, textureWidth: 1024 * dpr, textureHeight: 1024 * dpr * mh / mw, clipBias: 0.003 });
    mirror.position.set(0, mh / 2, -s.mirrorY);
    frame = new THREE.Mesh(new THREE.BoxGeometry(mw + 8, mh + 8, 4), new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.6 }));
    frame.position.set(0, mh / 2, -s.mirrorY - 2.2);
    scene.add(mirror, frame);
    want();
  }

  // move the camera to a named shot (or a list of shots one after another)
  function go(names, ms = 1300) {
    if (!info?.scene) return Promise.resolve();
    const list = [].concat(names);
    return new Promise(res => {
      const next = () => { const n = list.shift(); if (!n) return res(); anim = { from: current(), to: shot(n), t0: performance.now(), ms, done: next }; want(); };
      next();
    });
  }

  // Render frames off the page's size: path(k in [0,1]) -> shot; onFrame(canvas, i, n) may be async.
  async function capture({ width, height, frames, path, onFrame }) {
    busy = true; anim = null;
    const keep = current(), size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
    try {
      renderer.setPixelRatio(1); renderer.setSize(width, height, false);
      camera.aspect = width / height;
      for (let i = 0; i < frames; i++) {
        apply(path(frames > 1 ? i / (frames - 1) : 0, width / height));
        renderer.render(scene, camera);
        await onFrame(renderer.domElement, i, frames);
      }
    } finally {
      renderer.setPixelRatio(ratio); renderer.setSize(size.x, size.y, false);
      camera.aspect = size.x / size.y; apply(keep); busy = false; want();
    }
  }
  return { show, go, shot, capture, lerpShot, ease, get ready() { return !!info?.scene; } };
}
