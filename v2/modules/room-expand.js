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
  // window: 1.5x around its centre; it also moves up a little so its top stays under the wall plate
  const WIN = { c: new THREE.Vector2(0.535, 1.555), to: new THREE.Vector2(0.62, 1.60), s: 1.5 };
  const inWin = (y, z) => z > -0.02 && z < 1.09 && y > 0.70 && y < 2.42;
  const winYZ = (y, z) => [WIN.to.x + (z - WIN.c.x) * WIN.s, WIN.to.y + (y - WIN.c.y) * WIN.s];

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
      if (n === 'WallFrame' && Math.max(ms.x, ms.z) < 0.6) {                      // a timber post: moved, not stretched
        const c = mb.getCenter(new THREE.Vector3());
        if (c.x < -0.75 && c.z > -0.5 && c.z < 1.45) { m.visible = false; continue; }   // the post beside the old window: the curtain hangs there now
        moveWorld(m, new THREE.Vector3(Sx(c.x) - c.x, 0, Wz(c.z) - c.z)); continue; }
      editVerts(m, v => {
      if (n === 'WestWallRound' && v.x < -1.0 && inWin(v.y, v.z)) { const [z, y] = winYZ(v.y, v.z); v.z = z; v.y = y; }
      else v.z = Wz(v.z);
      v.x = Sx(v.x);
    }); } }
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

  // ---- 2b. the door (front wall, right of the window): straight back with the wall, nothing else
  for (const o of [...root.children]) if (/^Door(Frame|Liner)_[LRT]$|^Door(Leaf|Threshold|SnowRamp)$/.test(o.name)) { moveW(o, -D, 0, 0); done.add(o); }

  // ---- 3. the window: moves with the front wall and grows 1.5x; no bars, no snow on the bars, frosted pane
  for (const n of ['ArchMuntin_V1', 'ArchMuntin_V2', 'ArchMuntin_H1', 'ArchMuntin_H2', 'ArchMuntin_H3', 'ArchMuntin_H4', 'ArchMuntin_Spring', 'WindowSnow']) {
    const o = byName(n); if (o) { o.visible = false; done.add(o); } }
  const winScale = ['RoundGlass', 'RoundRing', 'WinSill', 'XmasLights'];                 // reshaped: every vertex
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
  const winMove = ['CTRL_wreath', 'CTRL_garland_window', 'WindowSwitch'];
  for (const n of winMove) { const o = byName(n); if (!o) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), c = bb.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : bb.getCenter(new THREE.Vector3());
    let [z, y] = winYZ(c.y, c.z);
    if (n === 'CTRL_garland_window') { const [, yb] = winYZ(0.775, 0.5); y = yb + (c.y - 0.775); }   // stays on the sill
    moveW(o, -D, y - c.y, z - c.z); }
  // curtains: the rod goes up above the taller window, the curtains get as much longer (from the floor) and move apart a little
  const ROD_Y0 = 2.49, ROD_Y = 2.86, CUR = 1.25;
  for (const o of [...root.children]) {
    if (!/^(Curtain(L|R|Rod|Ring\d+|Tie_L|Tie_R)|Rod(Finial|Bracket)\d)$/.test(o.name)) continue; done.add(o);
    const bb = new THREE.Box3().setFromObject(o), c = bb.getCenter(new THREE.Vector3());
    if (/^Curtain[LR]$/.test(o.name)) {
      editVerts(o, v => { v.y *= ROD_Y / ROD_Y0; });
      const z = WIN.to.x + (c.z - WIN.c.x) * CUR; moveW(o, -D, 0, z - c.z);
    } else if (o.name === 'CurtainRod') {
      editVerts(o, v => { v.z = WIN.to.x + (v.z - WIN.c.x) * CUR; });            // a longer rod
      moveW(o, -D, ROD_Y - ROD_Y0, 0);
    } else if (/^CurtainTie_/.test(o.name)) {
      const z = WIN.to.x + (c.z - WIN.c.x) * CUR; moveW(o, -D, c.y * (ROD_Y / ROD_Y0 - 1), z - c.z);
    } else { const z = WIN.to.x + (c.z - WIN.c.x) * CUR; moveW(o, -D, ROD_Y - ROD_Y0, z - c.z); }
  }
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
  for (const o of [...root.children]) {
    if (done.has(o) || PLAY_AREA.has(o.name) || /^Table\d/.test(o.name) || o.isCamera) continue;
    const bb = new THREE.Box3().setFromObject(o);
    const c = bb.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : bb.getCenter(new THREE.Vector3());
    const [dx, dz] = place(c, bb.isEmpty() ? c.y : bb.min.y);
    if (dx || dz) moveW(o, dx, 0, dz);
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
  const W = 512, H = Math.round(512 * (bb.max.y - bb.min.y) / (bb.max.z - bb.min.z));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // base haze: heavy at the edges, light in the middle (the arch top counts as an edge too)
  const img = x.createImageData(W, H), d = img.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / W, v = 1 - j / H;
    const e = Math.min(u, 1 - u) * 2.0, f = Math.min(v * 1.6, (1 - v) * 1.1);
    const edge = Math.min(e, f);                                  // 0 at the frame .. ~1 in the middle
    const n = rnd();
    const a = Math.max(0.12, Math.min(0.9, 1.05 - edge * 2.2 + (n - 0.5) * 0.14));
    const k = (j * W + i) * 4; d[k] = 225 + n * 25; d[k + 1] = 236 + n * 15; d[k + 2] = 255; d[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
  // ice ferns growing in from the frame
  x.lineCap = 'round';
  const fern = (px, py, ang, len, w, depth) => {
    if (depth > 4 || len < 4) return;
    const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
    x.strokeStyle = `rgba(255,255,255,${0.55 + 0.35 * (4 - depth) / 4})`; x.lineWidth = w;
    x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
    const n = 3 + Math.floor(rnd() * 3);
    for (let s = 1; s <= n; s++) { const t = s / (n + 1), bx = px + (ex - px) * t, by = py + (ey - py) * t;
      fern(bx, by, ang + 0.9 + (rnd() - 0.5) * 0.3, len * (0.42 - t * 0.2), w * 0.6, depth + 1);
      fern(bx, by, ang - 0.9 + (rnd() - 0.5) * 0.3, len * (0.42 - t * 0.2), w * 0.6, depth + 1); }
  };
  for (let s = 0; s < 44; s++) {                                  // from the four sides, pointing inward
    const side = s % 4, t = rnd();
    const [px, py, ang] = side === 0 ? [0, t * H, 0] : side === 1 ? [W, t * H, Math.PI] : side === 2 ? [t * W, H, -Math.PI / 2] : [t * W, 0, Math.PI / 2];
    fern(px, py, ang + (rnd() - 0.5) * 0.9, 60 + rnd() * 110, 3.0, 0);
  }
  // fine sparkle
  for (let s = 0; s < 900; s++) { x.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.4})`; x.fillRect(rnd() * W, rnd() * H, 1.2, 1.2); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ name: 'WindowFrost', map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    color: new THREE.Color().setRGB(0.50, 0.58, 0.74, THREE.LinearSRGBColorSpace), roughness: 0.6, metalness: 0,
    emissive: new THREE.Color().setRGB(0.06, 0.085, 0.15, THREE.LinearSRGBColorSpace), emissiveMap: tex });
}
