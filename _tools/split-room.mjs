// room.ktx2.glb -> room part + "extras" part, raw (no re-encoding: draco blobs and KTX2 images are copied byte for byte).
// The extras are the old drawer cabinet (MaterialDrawer) and paper roll rack (PaperRollRack) on the bookshelf: the conveyor game
// (conveyor/index.html) removes both right after loading, so it no longer downloads them. The older root pages that still use them
// (index.html, drawer-test.html) load room-extras.glb.js too, which puts them back under BookShelf (window.withRoomExtras).
// usage: node split-room.mjs <in.glb> <room-out.glb> <extras-out.glb>
import fs from 'fs';
const [, , inp, roomOut, extrasOut] = process.argv;
const EXTRAS = ['MaterialDrawer', 'PaperRollRack'], PARENT = 'BookShelf';
const buf = fs.readFileSync(inp), jl = buf.readUInt32LE(12), J = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'));
const binStart = 20 + jl + 8, BIN = buf.slice(binStart, binStart + buf.readUInt32LE(20 + jl));
const clone = o => JSON.parse(JSON.stringify(o));
const extraIdx = EXTRAS.map(n => { const i = J.nodes.findIndex(x => x.name === n); if (i < 0) throw Error('no node ' + n); return i; });
const parentIdx = J.nodes.findIndex(x => x.name === PARENT);
if (!extraIdx.every(i => (J.nodes[parentIdx].children || []).includes(i))) throw Error(EXTRAS + ' must be children of ' + PARENT);

// write a GLB holding the given scenes (arrays of root node indices of J); every reference is followed and renumbered
function subset(sceneRoots, dropNodes, out) {
  const keep = { nodes: new Map(), meshes: new Map(), materials: new Map(), textures: new Map(), images: new Map(), samplers: new Map(), accessors: new Map(), bufferViews: new Map(), cameras: new Map() };
  const add = (k, i) => { if (i == null) return null; if (!keep[k].has(i)) keep[k].set(i, keep[k].size); return keep[k].get(i); };
  const texRefs = o => { const r = []; (function w(x) { if (!x || typeof x !== 'object') return; for (const [k, v] of Object.entries(x)) { if (/Texture$/.test(k) && v && typeof v.index === 'number') r.push(v); else w(v); } })(o); return r; };
  const walkNode = i => { if (dropNodes.has(i)) return; add('nodes', i); const n = J.nodes[i];
    if (n.mesh != null) add('meshes', n.mesh); if (n.camera != null) add('cameras', n.camera); (n.children || []).forEach(walkNode); };
  sceneRoots.forEach(s => s.forEach(walkNode));
  for (const m of keep.meshes.keys()) for (const p of J.meshes[m].primitives) {
    Object.values(p.attributes).forEach(a => add('accessors', a)); if (p.indices != null) add('accessors', p.indices);
    (p.targets || []).forEach(t => Object.values(t).forEach(a => add('accessors', a)));
    const d = p.extensions?.KHR_draco_mesh_compression; if (d) add('bufferViews', d.bufferView);
    if (p.material != null) add('materials', p.material); }
  for (const m of keep.materials.keys()) texRefs(J.materials[m]).forEach(t => add('textures', t.index));
  for (const t of keep.textures.keys()) { const T = J.textures[t]; add('images', T.source ?? T.extensions?.KHR_texture_basisu?.source); if (T.sampler != null) add('samplers', T.sampler); }
  for (const i of keep.images.keys()) add('bufferViews', J.images[i].bufferView);
  for (const a of keep.accessors.keys()) { const A = J.accessors[a]; if (A.bufferView != null) add('bufferViews', A.bufferView); if (A.sparse) { add('bufferViews', A.sparse.indices.bufferView); add('bufferViews', A.sparse.values.bufferView); } }
  const list = k => [...keep[k].entries()].sort((a, b) => a[1] - b[1]).map(([o]) => clone(J[k][o]));
  const g = clone(J); for (const k of Object.keys(keep)) if (J[k]) g[k] = list(k); else delete g[k];
  const R = (k, i) => keep[k].get(i);
  g.nodes.forEach(n => { if (n.children) { n.children = n.children.filter(c => keep.nodes.has(c)).map(c => R('nodes', c)); if (!n.children.length) delete n.children; }
    if (n.mesh != null) n.mesh = R('meshes', n.mesh); if (n.camera != null) n.camera = R('cameras', n.camera); });
  g.meshes.forEach(m => m.primitives.forEach(p => { for (const k in p.attributes) p.attributes[k] = R('accessors', p.attributes[k]); if (p.indices != null) p.indices = R('accessors', p.indices);
    (p.targets || []).forEach(t => { for (const k in t) t[k] = R('accessors', t[k]); });
    const d = p.extensions?.KHR_draco_mesh_compression; if (d) d.bufferView = R('bufferViews', d.bufferView); if (p.material != null) p.material = R('materials', p.material); }));
  g.materials.forEach(m => texRefs(m).forEach(t => t.index = R('textures', t.index)));
  g.textures.forEach(t => { if (t.source != null) t.source = R('images', t.source); if (t.extensions?.KHR_texture_basisu) t.extensions.KHR_texture_basisu.source = R('images', t.extensions.KHR_texture_basisu.source); if (t.sampler != null) t.sampler = R('samplers', t.sampler); });
  g.images.forEach(im => im.bufferView = R('bufferViews', im.bufferView));
  g.accessors.forEach(a => { if (a.bufferView != null) a.bufferView = R('bufferViews', a.bufferView); if (a.sparse) { a.sparse.indices.bufferView = R('bufferViews', a.sparse.indices.bufferView); a.sparse.values.bufferView = R('bufferViews', a.sparse.values.bufferView); } });
  g.scenes = sceneRoots.map((s, k) => ({ ...clone(J.scenes[k] || {}), nodes: s.filter(i => keep.nodes.has(i)).map(i => R('nodes', i)) }));
  g.scene = 0;
  // drop lights the kept nodes no longer use? lights are few and tiny: keep them all
  const parts = []; let off = 0;
  g.bufferViews.forEach((bv, k) => { const src = J.bufferViews[[...keep.bufferViews.entries()].find(([, n]) => n === k)[0]];
    const data = BIN.slice(src.byteOffset || 0, (src.byteOffset || 0) + src.byteLength);
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    bv.byteOffset = off; bv.buffer = 0; parts.push(data); off += data.length; });
  const tail = (4 - (off % 4)) % 4; if (tail) { parts.push(Buffer.alloc(tail)); off += tail; }
  g.buffers = [{ byteLength: off }];
  // extensions actually used
  const s = JSON.stringify(g); g.extensionsUsed = (J.extensionsUsed || []).filter(e => s.includes('"' + e + '"'));
  g.extensionsRequired = (J.extensionsRequired || []).filter(e => g.extensionsUsed.includes(e));
  let js = Buffer.from(JSON.stringify(g), 'utf8'); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const binBuf = Buffer.concat(parts), total = 28 + js.length + binBuf.length;
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binBuf.length, 0); bh.writeUInt32LE(0x004E4942, 4);
  fs.writeFileSync(out, Buffer.concat([head, jh, js, bh, binBuf]));
  console.log(out, (total / 1048576).toFixed(2), 'MB,', g.nodes.length, 'nodes,', g.meshes.length, 'meshes,', g.images.length, 'images');
}
subset(J.scenes.map(s => s.nodes || []), new Set(extraIdx), roomOut);
subset([extraIdx], new Set(), extrasOut);
