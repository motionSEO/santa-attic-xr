// room.glb geometry diet for the bookshelf + Christmas rug: their meshes are simplified (meshoptimizer, borders locked, UV/normal
// aware, absolute error: rug 1.5 mm, shelf parts 0.4 mm). Textures, materials, node names/transforms and every other mesh stay
// byte-for-byte the same: only the draco blobs of the simplified primitives are replaced.
// usage (run on BOTH files after a new Blender export, or run it on room.glb before "room.glb 변경후_실행.bat"):
//   node simplify-room.mjs ../room.glb ../room.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import fs from 'fs';
import { mat4, vec3 } from 'gl-matrix';
await MeshoptSimplifier.ready;
const [, , inp, outp] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(inp); const root = doc.getRoot();
// per top node: absolute world-space error (m), weights for [nx,ny,nz,u,v], smooth = rebuild normals (merge flat-shading splits)
const CFG = { ChristmasRug: { err: +process.env.RUG_ERR || 0.0015, w: [0.05, 0.05, 0.05, 0.5, 0.5], smooth: true },
              BookShelf:   { err: +process.env.SHELF_ERR || 0.0004, w: [0.02, 0.02, 0.02, 0.3, 0.3], smooth: false } };
let before = 0, after = 0; const report = [], results = [], done = new Set();
for (const [top, cfg] of Object.entries(CFG)) {
  const t = root.listNodes().find(n => n.getName() === top);
  t.traverse(node => {
    const mesh = node.getMesh(); if (!mesh) return;
    const ws = node.getWorldMatrix(); const sc = Math.max(Math.hypot(ws[0], ws[1], ws[2]), Math.hypot(ws[4], ws[5], ws[6]), Math.hypot(ws[8], ws[9], ws[10]));
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0');
      const sem = prim.listSemantics(); if (sem.some(s => !['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(s))) { console.log('skip (attrs)', node.getName(), sem); continue; }
      const n0 = P.getCount(), idx0 = prim.getIndices() ? prim.getIndices().getArray() : Uint32Array.from({ length: n0 }, (_, i) => i);
      const tri0 = idx0.length / 3; before += tri0;
      if (tri0 < 100) { after += tri0; continue; }
      // weld: identical position+uv (+normal unless smoothing)
      const map = new Map(), remap = new Uint32Array(n0), pos = [], nrm = [], uv = []; const a = [], b = [], c = [];
      for (let i = 0; i < n0; i++) {
        P.getElement(i, a); N ? N.getElement(i, b) : b.splice(0, 3, 0, 1, 0); U ? U.getElement(i, c) : c.splice(0, 2, 0, 0);
        const k = a.map(x => x.toFixed(6)).join() + '|' + c.map(x => x.toFixed(6)).join() + (cfg.smooth ? '' : '|' + b.map(x => x.toFixed(4)).join());
        let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(...a); nrm.push(...b); uv.push(...c); } remap[i] = j;
      }
      const idx = Uint32Array.from(idx0, i => remap[i]); const nv = pos.length / 3;
      const posF = new Float32Array(pos), attr = new Float32Array(nv * 5);
      for (let i = 0; i < nv; i++) { attr.set(nrm.slice(i * 3, i * 3 + 3), i * 5); attr.set(uv.slice(i * 2, i * 2 + 2), i * 5 + 3); }
      const [out, e] = MeshoptSimplifier.simplifyWithAttributes(idx, posF, 3, attr, 5, cfg.w, null, 3, cfg.err / sc, ['ErrorAbsolute', 'LockBorder']);
      const tri1 = out.length / 3;
      if (tri1 > tri0 * 0.9) { after += tri0; report.push([node.getName(), tri0, tri0, 'kept']); continue; }   // not worth it
      // compact
      const used = new Map(), np = [], nn = [], nu = [];
      const oi = Uint32Array.from(out, v => { let j = used.get(v); if (j === undefined) { j = used.size; used.set(v, j); np.push(...pos.slice(v * 3, v * 3 + 3)); nn.push(...nrm.slice(v * 3, v * 3 + 3)); nu.push(...uv.slice(v * 2, v * 2 + 2)); } return j; });
      if (cfg.smooth) {   // area-weighted vertex normals
        nn.fill(0); for (let f = 0; f < oi.length; f += 3) { const [i0, i1, i2] = [oi[f], oi[f + 1], oi[f + 2]]; const p0 = np.slice(i0 * 3, i0 * 3 + 3), p1 = np.slice(i1 * 3, i1 * 3 + 3), p2 = np.slice(i2 * 3, i2 * 3 + 3);
          const cr = vec3.cross([], vec3.sub([], p1, p0), vec3.sub([], p2, p0)); for (const i of [i0, i1, i2]) for (let k = 0; k < 3; k++) nn[i * 3 + k] += cr[k]; }
        for (let i = 0; i < nn.length; i += 3) { const l = Math.hypot(nn[i], nn[i + 1], nn[i + 2]) || 1; nn[i] /= l; nn[i + 1] /= l; nn[i + 2] /= l; }
      }
      const pi = mesh.listPrimitives().indexOf(prim);
      if (!done.has(mesh)) { done.add(mesh); results.push({ node: node.getName(), prim: pi, pos: new Float32Array(np), nrm: N ? new Float32Array(nn) : null, uv: U ? new Float32Array(nu) : null, idx: oi }); }
      after += tri1; report.push([node.getName(), tri0, tri1, (e * sc * 1000).toFixed(2) + 'mm']);
    }
  });
}
for (const r of report) console.log(r.join('\t'));
console.log('target tris', before, '->', after);
// ---- surgery on the raw GLB: only the draco blobs of the simplified primitives are replaced, every other byte stays as it was
const E = await draco3d.createEncoderModule();
const buf = fs.readFileSync(inp); const jl = buf.readUInt32LE(12); const j = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'));
const binStart = 20 + jl + 8, bin = buf.slice(binStart, binStart + buf.readUInt32LE(20 + jl));
const newBV = new Map();
function encode(r) {
  const enc = new E.Encoder(), mb = new E.MeshBuilder(), m = new E.Mesh();
  const nv = r.pos.length / 3, nf = r.idx.length / 3;
  mb.AddFacesToMesh(m, nf, new Uint32Array(r.idx));
  const ids = { POSITION: mb.AddFloatAttribute(m, E.POSITION, nv, 3, r.pos) };
  if (r.nrm) ids.NORMAL = mb.AddFloatAttribute(m, E.NORMAL, nv, 3, r.nrm);
  if (r.uv) ids.TEXCOORD_0 = mb.AddFloatAttribute(m, E.TEX_COORD, nv, 2, r.uv);
  enc.SetAttributeQuantization(E.POSITION, 14); enc.SetAttributeQuantization(E.NORMAL, 10); enc.SetAttributeQuantization(E.TEX_COORD, 12);
  enc.SetSpeedOptions(5, 5); enc.SetEncodingMethod(E.MESH_EDGEBREAKER_ENCODING);
  const out = new E.DracoInt8Array(), len = enc.EncodeMeshToDracoBuffer(m, out);
  const data = Buffer.alloc(len); for (let i = 0; i < len; i++) data[i] = out.GetValue(i);
  E.destroy(out); E.destroy(m); E.destroy(mb); E.destroy(enc);
  return { data, ids, nv, nf };
}
for (const r of results) {
  const node = j.nodes.find(n => n.name === r.node), p = j.meshes[node.mesh].primitives[r.prim], d = p.extensions.KHR_draco_mesh_compression;
  const { data, ids, nv, nf } = encode(r);
  newBV.set(d.bufferView, data); d.attributes = {}; for (const [k, v] of Object.entries(ids)) d.attributes[k] = v;
  for (const k of Object.keys(p.attributes)) { const a = j.accessors[p.attributes[k]]; a.count = nv; }
  const pa = j.accessors[p.attributes.POSITION], mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.pos.length; i++) { mn[i % 3] = Math.min(mn[i % 3], r.pos[i]); mx[i % 3] = Math.max(mx[i % 3], r.pos[i]); } pa.min = mn; pa.max = mx;
  const ia = j.accessors[p.indices]; ia.count = nf * 3; ia.componentType = nv < 65536 ? 5123 : 5125;
}
const parts = []; let off = 0;
j.bufferViews.forEach((bv, k) => {
  const data = newBV.get(k) || bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
  bv.byteOffset = off; bv.byteLength = data.length; parts.push(data); off += data.length;
});
const tail = (4 - (off % 4)) % 4; if (tail) { parts.push(Buffer.alloc(tail)); off += tail; }
j.buffers[0].byteLength = off;
let js = Buffer.from(JSON.stringify(j), 'utf8'); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const binBuf = Buffer.concat(parts), total = 28 + js.length + binBuf.length;
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binBuf.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(outp, Buffer.concat([head, jh, js, bh, binBuf]));
console.log('wrote', outp, buf.length, '->', total);
