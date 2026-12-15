// Print files from a core.js mesh (millimetres, z up, table at z = 0): binary STL and 3MF (unit="millimeter",
// the tops in a second colour for slicers that read 3MF base materials). Pure, runs in node too.
import { zip } from './zip.js';
import { LABELS } from './core.js';

export function stl(mesh, title = 'mirrorlie') {
  const { positions: P, indices: I } = mesh, n = I.length / 3;
  const buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  const head = new TextEncoder().encode(`${title} - binary STL, millimetres`.slice(0, 80));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < n; t++) {
    const a = I[3 * t] * 3, b = I[3 * t + 1] * 3, c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const v of [nx, ny, nz]) { dv.setFloat32(o, v, true); o += 4; }
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, P[i + k], true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

export async function threeMF(mesh, title = 'mirrorlie') {
  const { positions: P, indices: I, labels: Lb } = mesh, r = v => String(Math.round(v * 1e5) / 1e5);
  const vs = [], ts = [];
  for (let i = 0; i < P.length; i += 3) vs.push(`<vertex x="${r(P[i])}" y="${r(P[i + 1])}" z="${r(P[i + 2])}"/>`);
  for (let t = 0; t < I.length / 3; t++) ts.push(`<triangle v1="${I[3 * t]}" v2="${I[3 * t + 1]}" v3="${I[3 * t + 2]}"${Lb[t] === LABELS.TOP ? ' pid="1" p1="1"' : ''}/>`);
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${esc(title)}</metadata>
<metadata name="Application">maxzhao.us/mirrorlie</metadata>
<resources>
<basematerials id="1"><base name="Body" displaycolor="#EEEAE2"/><base name="Tops" displaycolor="#FF6A3D"/></basematerials>
<object id="2" type="model" pid="1" pindex="0" name="${esc(title)}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>
</resources>
<build><item objectid="2"/></build>
</model>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
    { name: '3D/3dmodel.model', data: model },
  ]);
}
