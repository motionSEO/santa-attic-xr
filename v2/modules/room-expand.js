// v2: the attic, wider. Seen from the player (standing at x 1.07, z 0, facing -x):
//   front wall (window + door, x -1.10)  ->  FRONT metres further away (-x)
//   left wall  (+z, 1.73)                ->  SIDE metres further out (+z)
//   right wall (-z, -1.51)               ->  SIDE metres further out (-z)
//   back wall  (x 2.72)                  ->  stays where it is
// The room is ONE baked glTF, so nothing is re-modelled: the wall / floor / roof meshes are stretched vertex by vertex in world
// space, things that belong to a wall move with it, and the play area (desk, shelf, rug, ...) is not touched at all.
// - The log pattern on the walls is painted in world space (index.html, logWall), so stretched walls keep the same 22 cm logs.
// - Floor planks and roof rafters are not stretched sideways: the gap the front wall leaves is filled with copies of the
//   planks / rafters next to it, so their width and spacing stay the same. Along their length they just get longer.
// - The gable roof keeps its ridge and gets a little flatter (its eaves follow the side walls), so it stays one clean plane.
// Also: the window grows 1.5x, its checkered bars (muntins) and the snow on them are gone, and the pane is frosted glass.
export const ROOM_X = { FRONT: 0.994, SIDE: 1.0 };   // FRONT = exactly 4 floor planks (0.2485 m each), so the floor tiles seamlessly

export function expandRoom(THREE, root, PLAY_AREA) {
  const D = ROOM_X.FRONT, SD = ROOM_X.SIDE;
  const XS = -0.26;                  // front split: things in front of it move -D (falls between two rafters / on a plank seam)
  const Z0 = 0.06;                   // the roof ridge (z)
  const WALL_L = 1.73, WALL_R = -1.51;
  const kL = (WALL_L + SD - Z0) / (WALL_L - Z0), kR = (Z0 - WALL_R + SD) / (Z0 - WALL_R);
  const Mz = z => z >= Z0 ? Z0 + (z - Z0) * kL : Z0 + (z - Z0) * kR;           // roof / ceiling: linear on each side of the ridge
  const Wz = z => z > 1.45 ? z + SD : z < -1.45 ? z - SD : z;                   // walls / floor: only what is at the side walls moves
  const Sx = x => x < XS ? x - D : x;
  // window: about 2x wider (0.97 -> 2.0 m) and 1.25x taller (1.57 -> 1.96 m) around its centre (moved a little up and left)
  const WIN = { c: new THREE.Vector2(0.535, 1.555), to: new THREE.Vector2((WALL_L + WALL_R) / 2, 1.62), sz: 2.06, sy: 1.25, half: 0.485 };
  const inWin = (y, z) => z > -0.02 && z < 1.09 && y > 0.70 && y < 2.42;
  const winYZ = (y, z) => [WIN.to.x + (z - WIN.c.x) * WIN.sz, WIN.to.y + (y - WIN.c.y) * WIN.sy];
  // curtains / rod parts keep their distance to the nearer window edge (old edges z 0.05 and 1.02)
  const edgeR = WIN.to.x - WIN.half * WIN.sz, edgeL = WIN.to.x + WIN.half * WIN.sz;
  const curZ = z => z < WIN.c.x ? edgeR + (z - 0.05) : edgeL + (z - 1.02);
  // door: from the front wall (right of the window) to the far (front) end of the right wall, turned to face into the room
  const DOOR_OLD = new THREE.Vector3(-1.10 - D + 0.005, 0, -0.92), DOOR_NEW = new THREE.Vector3(-1.35, 0, WALL_R - SD);
  const DOOR_M = new THREE.Matrix4().makeTranslation(DOOR_NEW.x, 0, DOOR_NEW.z)
    .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-DOOR_OLD.x, 0, -DOOR_OLD.z));

  const DOOR_W = 1.15, DOOR_H = 2.0;                // the door opening (was 0.69 x 1.75): Santa is 1.75 m, 0.98 m across with his arms tucked
  const V = new THREE.Vector3();
  const editVerts = (o, fn) => {                       // fn(worldVec) edits in place
    o.updateWorldMatrix(true, false);
    o.geometry = o.geometry.clone();
    const P = o.geometry.attributes.position, inv = o.matrixWorld.clone().invert();
    for (let i = 0; i < P.count; i++) { V.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); fn(V); V.applyMatrix4(inv); P.setXYZ(i, V.x, V.y, V.z); }
    P.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
  };
  const meshes = o => { const a = []; o.traverse(m => { if (m.isMesh) a.push(m); }); return a; };
  const moveW = (o, dx, dy, dz) => { o.position.x += dx; o.position.y += dy; o.position.z += dz; };   // root children: root space = world
  const moveWorld = (o, d) => { const w = o.getWorldPosition(new THREE.Vector3()).add(d); o.position.copy(o.parent.worldToLocal(w)); o.updateMatrixWorld(true); };
  const done = new Set();
  const byName = n => root.getObjectByName(n);
  root.updateMatrixWorld(true);

  // ---- 1. structure: walls + floor (only what is at a wall moves), roof + ceiling beams (stretched about the ridge)
  const WALLS = ['RoomShell', 'Cube', 'Cube022', 'WestWallRound', 'WallFrame'];
  for (const n of WALLS) { const o = byName(n); if (!o) continue; done.add(o);
    for (const m of meshes(o)) {
      const mb = new THREE.Box3().setFromObject(m), ms = mb.getSize(new THREE.Vector3());
      if (n === 'WallFrame' && mb.getCenter(new THREE.Vector3()).z < -1.45) { m.visible = false; continue; }   // (rails behind the right wall)
      if (n === 'WallFrame' && Math.max(ms.x, ms.z) < 0.6) {                      // a timber post: moved, not stretched
        const c = mb.getCenter(new THREE.Vector3());
        if (c.x < -0.75 && c.z > -0.5 && c.z < 1.45) { m.visible = false; continue; }   // the post beside the old window: the curtain hangs there now
        if (c.z < -1.45) { m.visible = false; continue; }                                // behind the right wall: would show in the new door
        moveWorld(m, new THREE.Vector3(Sx(c.x) - c.x, 0, Wz(c.z) - c.z)); continue; }
      editVerts(m, v => {
      if (n === 'WestWallRound' && v.x < -1.0 && inWin(v.y, v.z)) { const [z, y] = winYZ(v.y, v.z); v.z = z; v.y = y; }
      else if (n === 'WestWallRound' && v.x < -1.0 && v.z > -0.62 && v.z < -0.52 && v.y < 1.8) v.z = -1.25;   // the old door opening: closed up (the window comes over here)
      else v.z = Wz(v.z);
      v.x = Sx(v.x);
    }); } }
  // the front wall's two flat faces were one fan of triangles around the old window and door openings. With the window
  // grown and centred, some of those triangles ran across the top of the glass (seen as a dark slanted band through the
  // frost). The faces are rebuilt: the wall rectangle with the window arch as its only hole (UVs fitted to the old ones).
  { const w = byName('WestWallRound'); if (w && w.isMesh && w.geometry.index) {
    w.updateWorldMatrix(true, false);
    const g = w.geometry, P = g.attributes.position, UV = g.attributes.uv, I = Array.from(g.index.array), inv = w.matrixWorld.clone().invert();
    const W = i => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(w.matrixWorld);
    const keep = [], side = { in: new Map(), out: new Map() }, tri = new THREE.Triangle(), nrm = new THREE.Vector3();
    for (let t = 0; t < I.length; t += 3) { const v = I.slice(t, t + 3), p = v.map(W);
      tri.set(...p).getNormal(nrm);
      if (Math.abs(nrm.x) > 0.99 && p[0].x < -1.5) { const s = Math.abs(p[0].x - (-2.09 - (D - 0.994))) < 0.03 ? side.in : side.out; v.forEach((i, k) => s.set(i, p[k])); }
      else keep.push(...v); }
    const fit = m => {                                 // uv = a z + b y + c, least squares
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bu = [0, 0, 0], bv = [0, 0, 0];
      for (const [i, p] of m) { const r = [p.z, p.y, 1]; for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) A[a][b] += r[a] * r[b]; bu[a] += r[a] * UV.getX(i); bv[a] += r[a] * UV.getY(i); } }
      const M = new THREE.Matrix3().set(...A[0], ...A[1], ...A[2]).invert(), cu = new THREE.Vector3(...bu).applyMatrix3(M), cv = new THREE.Vector3(...bv).applyMatrix3(M);
      return (z, y) => [cu.x * z + cu.y * y + cu.z, cv.x * z + cv.y * y + cv.z]; };
    if (UV && side.in.size > 8 && side.out.size > 8) {
      const pts = [...side.out.values()], zs = pts.map(p => p.z), ys = pts.map(p => p.y);
      const z0 = Math.min(...zs), z1 = Math.max(...zs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const hole = [], seen = new Set();
      for (const p of pts) { const k = p.z.toFixed(3) + ',' + p.y.toFixed(3);
        if (p.z > edgeR - 0.1 && p.z < edgeL + 0.1 && p.y > 0.3 && !seen.has(k)) { seen.add(k); hole.push(new THREE.Vector2(p.z, p.y)); } }
      const hc = hole.reduce((a, q) => a.add(q), new THREE.Vector2()).divideScalar(hole.length);
      hole.sort((a, b) => Math.atan2(a.y - hc.y, a.x - hc.x) - Math.atan2(b.y - hc.y, b.x - hc.x));
      const outer = [new THREE.Vector2(z0, y0), new THREE.Vector2(z1, y0), new THREE.Vector2(z1, y1), new THREE.Vector2(z0, y1)];
      const faces = THREE.ShapeUtils.triangulateShape(outer, [hole]), all = outer.concat(hole), flip = w.matrixWorld.determinant() < 0;
      const pos = [], nor = [], uvs = [], idx = [];
      for (const [m, sgn] of [[side.in, 1], [side.out, -1]]) {
        const x = [...m.values()][0].x, f = fit(m), base = (P.count + pos.length / 3);
        for (const q of all) { V.set(x, q.y, q.x).applyMatrix4(inv); pos.push(V.x, V.y, V.z); const nl = new THREE.Vector3(sgn, 0, 0).transformDirection(inv); nor.push(nl.x, nl.y, nl.z); uvs.push(...f(q.x, q.y)); }
        for (const [a, b, c] of faces) { const A2 = all[a], B2 = all[b], C2 = all[c];
          const cross = (B2.x - A2.x) * (C2.y - A2.y) - (B2.y - A2.y) * (C2.x - A2.x);   // in (z, y): + means normal -x
          if (((cross > 0) === (sgn < 0)) !== flip) idx.push(base + a, base + b, base + c); else idx.push(base + a, base + c, base + b); } }
      for (const [k, a] of Object.entries(g.attributes)) {
        const add = k === 'position' ? pos : k === 'normal' ? nor : (k === 'uv' || k === 'uv1') ? uvs : null;
        const arr = new a.array.constructor(a.array.length + all.length * 2 * a.itemSize); arr.set(a.array);
        if (add) arr.set(add, a.array.length);
        g.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize, a.normalized)); }
      g.setIndex(keep.concat(idx)); g.computeBoundingBox(); g.computeBoundingSphere();
    } } }
  const ROOF = /^(RoofGable|RidgeBeam|Rafter_[SN]\d|Collar\d|CabinCeiling)$/;
  const rafters = [];
  for (const o of [...root.children]) { if (!ROOF.test(o.name)) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), cx = (bb.min.x + bb.max.x) / 2, narrow = bb.max.x - bb.min.x < 0.3;
    if (narrow) {                                      // a rafter / collar: stretched in z, moved (not stretched) in x
      for (const m of meshes(o)) editVerts(m, v => { v.z = Mz(v.z); });
      if (cx < XS) moveW(o, -D, 0, 0); else if (cx < XS + D) rafters.push(o);
    } else for (const m of meshes(o)) editVerts(m, v => { v.z = Mz(v.z); v.x = Sx(v.x); });
  }
  // the roof's front gable end (a triangle beyond the front wall) started at the eaves, 2.07 m: it filled the top of the window.
  // Its two low corners go up along the roof to the wall top (2.96 m), so it only closes the space above the wall.
  { const r = byName('RoofGable'); if (r && r.isMesh) {
    const N = r.geometry.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(r.matrixWorld), n = new THREE.Vector3(), i0 = { i: 0 };
    const top = 3.90, eave = 2.07, wallTop = 2.96;
    editVerts(r, v => { const i = i0.i++;
      if (!N) return; n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      if (Math.abs(n.x) > 0.9 && v.x < -1.3 && v.y < eave + 0.05) { v.z = Z0 + (v.z - Z0) * (top - wallTop) / (top - eave); v.y = wallTop; } });
  } }
  { const r = byName('CeilRidge'); if (r) r.visible = false; }      // the long round log along the ceiling: removed (asked for)
  for (const o of rafters) { const c = o.clone(); c.name = o.name + '_x'; moveW(c, -D, 0, 0); root.add(c); }   // fill the gap
  // floor: 135 plank boxes of 24 vertices. Planks in front of the split move -D, the 4 planks behind it are copied into the gap
  { const f = byName('Cube007'); if (f) { done.add(f);
    editVerts(f, v => { v.z = Wz(v.z); });
    const g = f.geometry, P = g.attributes.position, idx = g.index, B = 24, nb = P.count / B;
    const okBlocks = idx && Number.isInteger(nb) && (() => { for (let i = 0; i < idx.count; i++) { const b = Math.floor(idx.getX(i) / B), t = Math.floor(i / 36); if (b !== t) return false; } return true; })();
    f.updateWorldMatrix(true, false);
    const inv = f.matrixWorld.clone().invert(), toW = i => V.fromBufferAttribute(P, i).applyMatrix4(f.matrixWorld);
    const cxOf = b => { let s = 0; for (let i = 0; i < B; i++) s += toW(b * B + i).x; return s / B; };
    const plankSplit = XS + 0.03;                    // a seam between two planks (centres every 0.2485 m)
    if (okBlocks) {
      const copy = [];
      for (let b = 0; b < nb; b++) { const cx = cxOf(b); if (cx < plankSplit) for (let i = 0; i < B; i++) { toW(b * B + i).x -= D; V.applyMatrix4(inv); P.setXYZ(b * B + i, V.x, V.y, V.z); }
        else if (cx < plankSplit + D) copy.push(b); }
      // append the copies (every attribute), shifted -D in world x
      const n0 = P.count, nAdd = copy.length * B, attrs = {};
      for (const [k, a] of Object.entries(g.attributes)) { const arr = new a.array.constructor((n0 + nAdd) * a.itemSize); arr.set(a.array); attrs[k] = arr;
        copy.forEach((b, j) => arr.set(a.array.subarray(b * B * a.itemSize, (b + 1) * B * a.itemSize), (n0 + j * B) * a.itemSize)); }
      for (const [k, arr] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(arr, g.attributes[k].itemSize, g.attributes[k].normalized));
      const P2 = g.attributes.position;
      for (let i = n0; i < n0 + nAdd; i++) { V.fromBufferAttribute(P2, i).applyMatrix4(f.matrixWorld); V.x -= D; V.applyMatrix4(inv); P2.setXYZ(i, V.x, V.y, V.z); }
      const I = new Uint32Array(idx.count + copy.length * 36); I.set(idx.array);
      copy.forEach((b, j) => { for (let t = 0; t < 36; t++) I[idx.count + j * 36 + t] = idx.getX(b * 36 + t) - b * B + n0 + j * B; });
      g.setIndex(new THREE.BufferAttribute(I, 1));
    } else editVerts(f, v => { v.x = Sx(v.x); });     // (unexpected layout: stretch instead)
    g.computeBoundingBox(); g.computeBoundingSphere();
  } }

  // ---- 2. the fireplace corner (front-left): hearth, chimney and what stands on the mantel move with both walls
  for (const n of ['Fire', 'ChimneyStack', 'ChimneyFlash', 'Cylinder001', 'Torus013', 'CTRL_garland', 'CTRL_baubles', 'CTRL_stock_red', 'CTRL_stock_cream', 'HearthFire']) {
    const o = byName(n); if (o && o.parent === root) { moveW(o, -D, 0, SD); done.add(o); } }

  // the fireplace 1.5x, grown out of its corner (against the front and left walls) into the room. The flame, embers, crackle and
  // Santa's chimney stop are taken from its logs later (index.html), so they follow.
  { const F = byName('Fire'); if (F) { root.updateMatrixWorld(true);
    const fb = new THREE.Box3().setFromObject(F), P = new THREE.Vector3(fb.min.x, 0, fb.max.z), k = 1.5;
    const M = new THREE.Matrix4().makeTranslation(P.x, 0, P.z).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(-P.x, 0, -P.z));
    for (const n of ['Fire', 'ChimneyStack', 'ChimneyFlash', 'Cylinder001', 'Torus013', 'CTRL_garland', 'CTRL_baubles', 'CTRL_stock_red', 'CTRL_stock_cream', 'HearthFire']) {
      const o = byName(n); if (o && o.parent === root) o.applyMatrix4(M); } } }
  // where the chimney goes through the sloped ceiling: a timber collar lying on the roof slope around the stack (a wide frame on the
  // ceiling and a narrower one stepped down below it), so the stack meets the ceiling in a frame instead of just piercing it
  { const st = byName('ChimneyStack'), wf = byName('WallFrame'); let tm = null; wf?.traverse(m => { if (!tm && m.isMesh) tm = m.material; });
    if (st && tm) { root.updateMatrixWorld(true);
      const a = Math.atan2(3.90 - 2.07, Mz(1.87) - Z0), roofY = z => 3.90 - (z - Z0) * Math.tan(a);
      // the column is turned a little (its node is rotated) and wider at the hood: frame the column's own cross-section, in its own axes
      const ex = new THREE.Vector3(1, 0, 0).transformDirection(st.matrixWorld); ex.y = 0; ex.normalize();
      const U = ex, W2 = new THREE.Vector3(-ex.z, 0, ex.x), SP = st.geometry.attributes.position;
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let i = 0; i < SP.count; i++) { V.fromBufferAttribute(SP, i).applyMatrix4(st.matrixWorld); if (V.y < 1.95 || V.y > 4.5) continue;   // the column, above the hood's taper
        const u = V.x * U.x + V.z * U.z, v = V.x * W2.x + V.z * W2.z; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const N = new THREE.Vector3(0, Math.cos(a), Math.sin(a));                      // roof normal (pointing down into the room is -N)
      const at = (u, v) => U.clone().multiplyScalar(u).add(W2.clone().multiplyScalar(v));
      const g = new THREE.Group(); g.name = 'ChimneyCollar';
      const ring = (w, th, drop) => {
        // a board along the direction d (U or W2), centred at (u, v), lying on the ceiling slope just under it
        const board = (d, len, u, v) => {
          const X = d.clone().addScaledVector(N, -d.dot(N)).normalize(), Z = new THREE.Vector3().crossVectors(X, N).normalize();
          const m = new THREE.Mesh(new THREE.BoxGeometry(len, th, w), tm); m.castShadow = m.receiveShadow = true;
          const c = at(u, v); c.y = roofY(c.z); c.addScaledVector(N, -(th / 2 + drop));
          m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, N, Z)); m.position.copy(c); g.add(m); };
        const k = 1 / Math.max(0.3, Math.abs(Math.cos(a)));                       // boards running down the slope are longer
        const LU = (u1 - u0 + 2 * w) * (Math.abs(U.z) > 0.5 ? k : 1), LV = (v1 - v0 + 2 * w) * (Math.abs(W2.z) > 0.5 ? k : 1);
        board(U, LU, (u0 + u1) / 2, v0 - w / 2); board(U, LU, (u0 + u1) / 2, v1 + w / 2);
        board(W2, LV, u0 - w / 2, (v0 + v1) / 2); board(W2, LV, u1 + w / 2, (v0 + v1) / 2);
      };
      ring(0.10, 0.05, 0.0); ring(0.06, 0.035, 0.035);
      root.add(g); done.add(g); } }

  // ---- 2b. the door: to the front end of the right wall (turned 90 deg). The old opening in the front wall is closed up;
  // the right wall gets an opening. Santa's way in and out is worked out from the door leaf (modules/flow.js).
  { const leaf = byName('DoorLeaf'); if (leaf) leaf.quaternion.identity();       // closed (its pivot is the hinge)
    const parts = [...root.children].filter(o => /^Door(Frame|Liner)_[LRT]$|^Door(Leaf|Threshold|SnowRamp)$/.test(o.name));
    parts.forEach(o => moveW(o, -D, 0, 0)); root.updateMatrixWorld(true);
    // bigger, so Santa (1.75 m, ~0.98 m across with his arms tucked) walks straight through facing ahead: 0.69 x 1.75 -> DOOR_W x DOOR_H.
    // Done in the old (front wall) frame where the parts are unrotated: posts move out, bars / leaf / sill / ramp get wider,
    // posts and the leaf get taller, the top bars move up. The knobs keep their size.
    const lf = byName('DoorLeaf'), lt = byName('DoorLiner_T');
    if (lf && lt) {
      const lb0 = new THREE.Box3().setFromObject(lf), W0 = lb0.max.z - lb0.min.z, H0 = new THREE.Box3().setFromObject(lt).min.y, zc = (lb0.min.z + lb0.max.z) / 2;
      const dW = DOOR_W - W0, dH = DOOR_H - H0;
      for (const o of parts) {
        const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), dz = c.z - zc;
        const wide = sz.z > W0 * 0.8, tall = sz.y > H0 * 0.8, low = /Threshold|SnowRamp/.test(o.name);
        const sZ = wide ? (sz.z + dW) / sz.z : 1, sY = tall && !low ? (sz.y + dH) / sz.y : 1;
        const t = new THREE.Vector3(c.x, tall && !low ? b.min.y + sz.y * sY / 2 : low ? c.y : c.y + dH, wide ? c.z : zc + Math.sign(dz) * (Math.abs(dz) + dW / 2));
        o.position.set(t.x - (c.x - o.position.x), t.y - sY * (c.y - o.position.y), t.z - sZ * (c.z - o.position.z));
        o.scale.multiply(new THREE.Vector3(1, sY, sZ));
        if (o === lf) for (const k of o.children) if (/Knob/.test(k.name)) k.scale.multiply(new THREE.Vector3(1, 1 / sY, 1 / sZ));
      }
      // the knobs (children of the leaf) at the latch edge, opposite the hinge (the leaf's origin), 9 cm in, 0.95 m up
      // (here, before the door is turned onto the right wall, the leaf's width runs along world z)
      lf.updateMatrixWorld(true); lf.geometry.computeBoundingBox();
      const gb = lf.geometry.boundingBox.clone().applyMatrix4(lf.matrixWorld), hz = lf.getWorldPosition(new THREE.Vector3()).z;
      const latch = Math.abs(gb.max.z - hz) > Math.abs(gb.min.z - hz) ? gb.max.z : gb.min.z, kz = latch - Math.sign(latch - hz) * 0.09;
      for (const k of lf.children) if (/Knob/.test(k.name)) {
        const kb = new THREE.Box3().setFromObject(k), c = kb.getCenter(new THREE.Vector3()), w = k.getWorldPosition(new THREE.Vector3());
        w.z += kz - c.z; w.y += 0.95 - c.y;
        k.position.copy(lf.worldToLocal(w));
      } }
    for (const o of parts) { o.updateMatrix(); o.applyMatrix4(DOOR_M); done.add(o); }
    if (leaf) leaf.userData.closedQ = leaf.quaternion.clone();
    root.updateMatrixWorld(true);
    const lb = new THREE.Box3(); ['DoorLiner_L', 'DoorLiner_R', 'DoorLiner_T'].forEach(n => { const o = byName(n); if (o) lb.expandByObject(o); });
    // the right wall (one quad of RoomShell): taken out and rebuilt around the opening
    const rs = byName('RoomShell'), wz = WALL_R - SD;
    if (rs && !lb.isEmpty()) {
      const g = rs.geometry, P = g.attributes.position, UV = g.attributes.uv, I = g.index ? Array.from(g.index.array) : [...Array(P.count).keys()];
      const W = i => V.fromBufferAttribute(P, i).applyMatrix4(rs.matrixWorld).clone();
      const isR = i => Math.abs(W(i).z - wz) < 0.02, keep = [], corners = [];
      for (let t = 0; t < I.length; t += 3) { const tri = I.slice(t, t + 3); if (tri.every(isR)) tri.forEach(i => corners.push(i)); else keep.push(...tri); }
      if (corners.length && UV) {
        g.setIndex(keep); g.computeBoundingBox(); g.computeBoundingSphere();
        const pts = [...new Set(corners)].map(i => ({ p: W(i), uv: new THREE.Vector2(UV.getX(i), UV.getY(i)) }));
        const x0 = Math.min(...pts.map(q => q.p.x)), x1 = Math.max(...pts.map(q => q.p.x)), y0 = Math.min(...pts.map(q => q.p.y)), y1 = Math.max(...pts.map(q => q.p.y));
        const near = (x, y) => pts.reduce((a, q) => (Math.hypot(q.p.x - x, q.p.y - y) < Math.hypot(a.p.x - x, a.p.y - y) ? q : a)).uv;
        const c00 = near(x0, y0), c10 = near(x1, y0), c01 = near(x0, y1), c11 = near(x1, y1);
        const uvAt = (x, y) => { const u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0);
          return c00.clone().multiplyScalar((1 - u) * (1 - v)).add(c10.clone().multiplyScalar(u * (1 - v))).add(c01.clone().multiplyScalar((1 - u) * v)).add(c11.clone().multiplyScalar(u * v)); };
        const hx0 = lb.min.x, hx1 = lb.max.x, hy = lb.max.y, pos = [], uvs = [];
        const rect = (ax, bx, ay, by) => { for (const [x, y] of [[ax, ay], [bx, ay], [bx, by], [ax, ay], [bx, by], [ax, by]]) { pos.push(x, y, wz); const t = uvAt(x, y); uvs.push(t.x, t.y); } };
        rect(x0, hx0, y0, y1); rect(hx1, x1, y0, y1); rect(hx0, hx1, hy, y1);
        const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ng.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        if (g.attributes.uv1) ng.setAttribute('uv1', ng.attributes.uv.clone());
        ng.computeVertexNormals();
        const wall = new THREE.Mesh(ng, rs.material); wall.name = 'RightWallDoor'; wall.receiveShadow = true; root.add(wall); done.add(wall);
      }
    }
    // (the old opening in the front wall is closed in the wall mesh itself, section 1)
    const c022 = byName('Cube022'); if (c022) c022.visible = false;               // a wall slab behind the right wall: it would fill the opening
  }

  // ---- 3. the window: moves with the front wall and grows 1.5x; no bars, no snow on the bars, frosted pane
  for (const n of ['ArchMuntin_V1', 'ArchMuntin_V2', 'ArchMuntin_H1', 'ArchMuntin_H2', 'ArchMuntin_H3', 'ArchMuntin_H4', 'ArchMuntin_Spring', 'WindowSnow']) {
    const o = byName(n); if (o) { o.visible = false; done.add(o); } }
  const winScale = ['RoundGlass', 'RoundRing', 'WinSill'];                 // reshaped: every vertex
  for (const n of winScale) { const o = byName(n); if (!o) continue; done.add(o);
    for (const m of meshes(o)) {
      const mb = new THREE.Box3().setFromObject(m), ms = mb.getSize(new THREE.Vector3());
      if (Math.max(ms.x, ms.y, ms.z) < 0.1) {                                    // a bulb: moved along, not made bigger
        const c = mb.getCenter(new THREE.Vector3()), [z, y] = winYZ(c.y, c.z); moveWorld(m, new THREE.Vector3(-D, y - c.y, z - c.z)); continue; }
      editVerts(m, v => { const [z, y] = winYZ(v.y, v.z);
      v.z = z; v.x -= D; if (n !== 'WinSill') v.y = y; }); } }                   // the sill keeps its thickness (moved below)
  { // the sill: a flat board, put under the new glass bottom
    const s = byName('WinSill'); if (s) { const bb = new THREE.Box3().setFromObject(s), [, yb] = winYZ(0.775, 0.5); moveW(s, 0, yb - bb.max.y, 0); } }
  // things hanging on the window / its wall keep their place relative to the window (moved, not resized)
  const winMove = ['CTRL_garland_window', 'WindowSwitch'];
  for (const n of winMove) { const o = byName(n); if (!o) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), c = bb.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : bb.getCenter(new THREE.Vector3());
    let [z, y] = winYZ(c.y, c.z);
    if (n === 'CTRL_garland_window') { const [, yb] = winYZ(0.775, 0.5); y = yb + (c.y - 0.775); }   // stays on the sill
    moveW(o, -D, y - c.y, z - c.z); }
  // curtains: the rod goes up above the taller window, the curtains get as much longer (from the floor) and move apart a little
  const ROD_Y0 = 2.49, ROD_Y = 2.86;
  for (const o of [...root.children]) {
    if (!/^(Curtain(L|R|Rod|Ring\d+|Tie_L|Tie_R)|Rod(Finial|Bracket)\d)$/.test(o.name)) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), c = bb.getCenter(new THREE.Vector3());
    if (/^Curtain[LR]$/.test(o.name)) {
      editVerts(o, v => { v.y *= ROD_Y / ROD_Y0; });
      moveW(o, -D, 0, curZ(c.z) - c.z);
    } else if (o.name === 'CurtainRod') {
      editVerts(o, v => { v.z = curZ(v.z); });                                     // a longer rod
      moveW(o, -D, ROD_Y - ROD_Y0, 0);
    } else if (/^CurtainTie_/.test(o.name)) {
      moveW(o, -D, c.y * (ROD_Y / ROD_Y0 - 1), curZ(c.z) - c.z);
    } else moveW(o, -D, ROD_Y - ROD_Y0, curZ(c.z) - c.z);
  }
  // the wreath hangs at the top centre of the window, on the frame (not in the middle of the glass)
  { const w = byName('CTRL_wreath'); if (w) { done.add(w); const bb = new THREE.Box3().setFromObject(w), c = bb.getCenter(new THREE.Vector3());
    const [zc] = winYZ(0, WIN.c.x), top = winYZ(2.34, 0)[1];                     // glass top
    moveW(w, (-1.10 - D + 0.10) - c.x, (top - 0.03 - (bb.max.y - bb.min.y) / 2) - c.y, zc - c.z); } }
  // the string of lights: no longer across the middle of the glass, but along the top of the arch, just outside the frame.
  // Same bulbs and sockets (so the halos in index.html still find them by name), new wire.
  { const X = byName('XmasLights'); if (X) { done.add(X); X.updateMatrixWorld(true);
    const ring = new THREE.Box3(); const rr = byName('RoundRing'); if (rr) ring.setFromObject(rr);
    const zc = (ring.min.z + ring.max.z) / 2, A = (ring.max.z - ring.min.z) / 2 + 0.05;
    const ys = winYZ(1.88, 0)[1], B = ring.max.y - ys + 0.05, xw = -1.10 - D + 0.035;   // arch spring (old 1.88 m), radius just outside the frame
    const arc = t => new THREE.Vector3(xw, ys + B * Math.sin(t), zc + A * Math.cos(t));
    const kids = X.children.filter(c => c.isMesh), bulbs = kids.filter(c => /^XmasBulb_/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
    const sockOf = b => kids.find(c => /Socket/i.test(c.name) && c.name.replace(/\D/g, '') === b.name.replace(/\D/g, ''));
    const n = bulbs.length, t0 = -0.12, t1 = Math.PI + 0.12, anchors = [];
    bulbs.forEach((b, i) => {
      const t = t0 + (t1 - t0) * (n > 1 ? i / (n - 1) : 0.5), a = arc(t); anchors.push(a);
      const s = sockOf(b), bc = new THREE.Box3().setFromObject(b).getCenter(new THREE.Vector3());
      const sc = s ? new THREE.Box3().setFromObject(s).getCenter(new THREE.Vector3()) : null;
      const top = sc ? new THREE.Vector3(bc.x, Math.max(bc.y, sc.y) + 0.012, bc.z) : bc.clone().setY(bc.y + 0.03);
      const d = a.clone().sub(top);                                              // the socket's top goes onto the wire
      moveWorld(b, d); if (s) moveWorld(s, d);
      const glow = X.children.find(c => /^XmasGlow_/.test(c.name) && c.name.replace(/\D/g, '') === b.name.replace(/\D/g, '')); if (glow) moveWorld(glow, d);
    });
    // wire: sags a little between the sockets
    const pts = []; anchors.forEach((a, i) => { pts.push(a); if (i < anchors.length - 1) pts.push(a.clone().lerp(anchors[i + 1], 0.5).setY((a.y + anchors[i + 1].y) / 2 - 0.035)); });
    const old = kids.find(c => /Wire/i.test(c.name));
    if (old && pts.length > 1) { const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 8, 0.004, 5, false), old.material);
      wire.name = 'XmasWindowWire'; root.add(wire); done.add(wire); old.visible = false; }
    kids.filter(c => !/^XmasBulb_|Socket|Wire/i.test(c.name)).forEach(c => { c.visible = false; });   // (anything else of the old string)
  } }
  const glass = byName('RoundGlass');
  if (glass) glass.material = frostedGlass(THREE, glass);

  // ---- 4. everything else (not the play area): by where it is
  //   hanging from the ceiling / rafters (bottom above 1.4 m): follows the roof (z) and the room's length (x, linear to the player)
  //   at the front wall: moves with it; at a side wall: moves with it; standing free on the floor: stays
  const XL = 1.07, kx = (XL - (-1.10) + D) / (XL - (-1.10));
  const Lx = x => x >= XL ? x : XL + (x - XL) * kx;
  const place = (c, minY) => {
    const elevated = minY > 1.4;
    const dx = c.x < -0.75 ? -D : elevated ? Lx(c.x) - c.x : 0;
    const dz = elevated ? Mz(c.z) - c.z : c.z > 1.3 ? SD : c.z < -1.15 ? -SD : 0;
    return [dx, dz];
  };
  // the string of bulbs along the right wall (GarN_*: bulbs + their point lights) hung ~40 cm in front of the wall already, and
  // following the roof (below) left it ~67 cm out, floating mid-air. It goes flush onto the wall (as far off it as the left
  // wall's string, 6 cm) and a little higher, so it runs above the door's top trim (2.07 m) instead of across it.
  const GAR_R = { z: WALL_R - SD + 0.06, dy: 0.15 };
  for (const o of [...root.children]) {
    if (!/^GarN_/.test(o.name)) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), c = bb.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : bb.getCenter(new THREE.Vector3());
    moveW(o, Lx(c.x) - c.x, GAR_R.dy, GAR_R.z - c.z);
  }
  for (const o of [...root.children]) {
    if (done.has(o) || PLAY_AREA.has(o.name) || /^Table\d/.test(o.name) || o.isCamera) continue;
    const bb = new THREE.Box3().setFromObject(o);
    const c = bb.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : bb.getCenter(new THREE.Vector3());
    const [dx, dz] = place(c, bb.isEmpty() ? c.y : bb.min.y);
    if (dx || dz) moveW(o, dx, 0, dz);
  }
  // ---- 5. outside the new door (the player's right): snow ground, night sky, and pines (index.html instances its fir model onto every
  // OutPine spot, so copies of the front pines turned 90 deg give the same forest on this side)
  { const g0 = byName('OutGround'), sky = byName('OutBackdrop');
    if (g0) { const gr = new THREE.Mesh(new THREE.PlaneGeometry(34, 20).rotateX(-Math.PI / 2), g0.material);
      gr.name = 'OutGroundR'; gr.position.set(0, new THREE.Box3().setFromObject(g0).max.y, WALL_R - SD - 0.08 - 10); root.add(gr); }
    if (sky) { const b = new THREE.Mesh(new THREE.PlaneGeometry(70, 16), sky.material); b.name = 'OutBackdrop'; b.position.set(0, 6, -24); root.add(b); }
    root.updateMatrixWorld(true);
    // each copy stands as far from the right wall as its original stands from the front wall
    let k = 100; const pq = new THREE.Quaternion(), ps = new THREE.Vector3(), pp = new THREE.Vector3();
    root.traverse(o => { if (!/^OutPine\d+$/.test(o.name) || +o.name.slice(7) >= 100) return; const bb = new THREE.Box3().setFromObject(o), c = bb.getCenter(new THREE.Vector3());
      const c2 = o.clone(); c2.name = 'OutPine' + (k++); o.matrixWorld.decompose(pp, pq, ps); c2.position.copy(pp); c2.quaternion.copy(pq); c2.scale.copy(ps);
      c2.position.x += (c.z * 1.2 - 0.5) - c.x; c2.position.z += (WALL_R - SD - 0.8 - (-1.10 - D - c.x)) - c.z; root.add(c2); });
  }
  root.updateMatrixWorld(true);
  // for things index.html places by hand (Blender area lights, the snowman on the coat rack)
  return { map: (p) => { const [dx, dz] = place(p, p.y); return p.clone().add(new THREE.Vector3(dx, 0, dz)); }, D, SD };
}

// frosted window pane: a canvas texture laid over the glass by its own (z, y) extent. Thick frost creeps in from the frame
// and the corners (fern-like ice crystals); the middle stays clear enough to see the snowy night through it.
function frostedGlass(THREE, glass) {
  glass.updateWorldMatrix(true, false);
  const g = glass.geometry = glass.geometry.clone(), P = g.attributes.position, bb = new THREE.Box3().setFromObject(glass), V = new THREE.Vector3();
  const uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) { V.fromBufferAttribute(P, i).applyMatrix4(glass.matrixWorld);
    uv[i * 2] = (V.z - bb.min.z) / (bb.max.z - bb.min.z); uv[i * 2 + 1] = (V.y - bb.min.y) / (bb.max.y - bb.min.y); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // transparent things are drawn far-to-near by their ORIGIN, and the pane's origin was the room's (0,0,0): it counted as nearer
  // than Santa's speech bubble and the guide panels and was drawn over them. Put its origin in the middle of the pane.
  if (glass.parent) { const c = bb.getCenter(new THREE.Vector3()), inv = glass.parent.matrixWorld.clone().invert();
    g.applyMatrix4(glass.matrixWorld); g.translate(-c.x, -c.y, -c.z); g.applyMatrix4(new THREE.Matrix4().extractRotation(inv));
    const ps = new THREE.Vector3().setFromMatrixScale(glass.parent.matrixWorld); g.scale(1 / ps.x, 1 / ps.y, 1 / ps.z);
    glass.position.copy(c.applyMatrix4(inv)); glass.quaternion.identity(); glass.scale.set(1, 1, 1); glass.updateMatrixWorld(true);
    g.computeBoundingBox(); g.computeBoundingSphere(); }
  // natural window frost: a noisy frost "front" creeping in from the frame (thick at the edges and corners, almost clear in the
  // middle), grainy crystal texture inside it, and feathery ice ferns growing along curving paths with soft side barbs
  const W = 1024, H = Math.round(1024 * (bb.max.y - bb.min.y) / (bb.max.z - bb.min.z));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const PM = new Uint8Array(512); for (let i = 0; i < 256; i++) PM[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [PM[i], PM[j]] = [PM[j], PM[i]]; } for (let i = 0; i < 256; i++) PM[i + 256] = PM[i];
  const fade = t => t * t * (3 - 2 * t), hv = (i, j) => PM[PM[i & 255] + (j & 255)] / 255;
  const vn = (u, v) => { const i = Math.floor(u), j = Math.floor(v), fu = fade(u - i), fv = fade(v - j);
    return (hv(i, j) * (1 - fu) + hv(i + 1, j) * fu) * (1 - fv) + (hv(i, j + 1) * (1 - fu) + hv(i + 1, j + 1) * fu) * fv; };
  const fbm = (u, v, o = 5) => { let s = 0, a = 0.5, f = 1; for (let k = 0; k < o; k++) { s += a * vn(u * f, v * f); a *= 0.5; f *= 2.03; } return s; };
  // 1. the frost body: how far in from the frame the frost reaches is itself noisy, so the edge of the frost is ragged and lobed
  const img = x.createImageData(W, H), d = img.data, S = 1 / 90;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = 1 - j / H;
    const e = Math.min(u, 1 - u) * W / H, f = Math.min(v * 0.9, (1 - v) * 1.4);         // distance to the frame (in window heights)
    const edge = Math.min(e, f);
    const warp = fbm(i * S * 0.6 + 7.1, j * S * 0.6 + 3.3, 4);
    const reach = 0.10 + 0.22 * fbm(i * S * 0.35, j * S * 0.35, 3) + 0.06 * Math.sin(warp * 6.0);   // ragged frost front
    const body = 1 - fade(Math.min(1, Math.max(0, (edge - reach * 0.35) / reach)));
    const grain = fbm(i * S * 6 + warp * 3, j * S * 6 - warp * 3, 3);                  // fine crystal grain
    const a = Math.min(0.85, 0.04 + body * (0.35 + 0.5 * grain * grain) + (grain - 0.5) * 0.05);
    const k = (j * W + i) * 4, w = 228 + grain * 27;
    d[k] = w - 6; d[k + 1] = w; d[k + 2] = 255; d[k + 3] = Math.max(0, a) * 255;
  }
  x.putImageData(img, 0, 0);
  // 2. feathery ferns: each one a curving path (its heading wanders), barbs on both sides that curve too and get shorter
  //    toward the tip; drawn thin and soft, many overlapping, so they read as ice rather than lines
  x.lineCap = 'round'; x.lineJoin = 'round';
  const walk = (px, py, ang, len, step, bend) => { const pts = [[px, py]]; let a = ang, b = (rnd() - 0.5) * bend;
    for (let t = 0; t < len; t += step) { b += (rnd() - 0.5) * bend * 0.5; b *= 0.92; a += b; px += Math.cos(a) * step; py += Math.sin(a) * step; pts.push([px, py, a]); } return pts; };
  const stroke = (pts, w, al) => { x.strokeStyle = `rgba(250,252,255,${al})`; x.lineWidth = w; x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]); x.stroke(); };
  const fern = (px, py, ang, len, w, depth) => {
    const spine = walk(px, py, ang, len, 3, 0.10); stroke(spine, w, 0.62 - depth * 0.14);
    if (depth >= 2) return;
    for (let k = 2; k < spine.length - 1; k += 2 + Math.floor(rnd() * 2)) {
      const [bx, by, a] = spine[k], t = k / spine.length, bl = len * (0.34 - 0.26 * t) * (0.7 + rnd() * 0.5);
      for (const side of [-1, 1]) if (rnd() < 0.85) fern(bx, by, a + side * (0.75 + rnd() * 0.35), bl, w * 0.55, depth + 1);
    }
  };
  // where a fern starts: along the frame, more of them low down and in the corners; they grow inward
  for (let n = 0; n < 70; n++) {
    const side = rnd(); let px, py, ang;
    if (side < 0.35) { px = rnd() * W; py = H; ang = -Math.PI / 2; }                  // bottom
    else if (side < 0.6) { px = 0; py = H * (0.25 + 0.75 * rnd()); ang = 0; }          // left
    else if (side < 0.85) { px = W; py = H * (0.25 + 0.75 * rnd()); ang = Math.PI; }   // right
    else { px = rnd() * W; py = 0; ang = Math.PI / 2; }                                 // top (the arch)
    fern(px, py, ang + (rnd() - 0.5) * 1.2, 90 + rnd() * 200, 3.2, 0);
  }
  // 3. a soften pass (slight blur of the whole layer) and tiny glints
  const sv = document.createElement('canvas'); sv.width = W; sv.height = H; const sx = sv.getContext('2d');
  sx.filter = 'blur(0.7px)'; sx.drawImage(cv, 0, 0); x.clearRect(0, 0, W, H); x.drawImage(sv, 0, 0);
  for (let n = 0; n < 1400; n++) { const gx = rnd() * W, gy = rnd() * H, e = Math.min(gx / W, 1 - gx / W, gy / H, 1 - gy / H);
    if (rnd() > e * 3) { x.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.5})`; x.fillRect(gx, gy, 1.5, 1.5); } }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ name: 'WindowFrost', map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    color: new THREE.Color().setRGB(0.50, 0.58, 0.74, THREE.LinearSRGBColorSpace), roughness: 0.6, metalness: 0,
    emissive: new THREE.Color().setRGB(0.06, 0.085, 0.15, THREE.LinearSRGBColorSpace), emissiveMap: tex });
}
