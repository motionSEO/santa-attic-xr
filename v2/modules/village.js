// village.js — the view through the window: a snowy low-poly cabin village on a blue winter night, and the ending's
// sleigh pulled by reindeer flying past the moon.
//
// Everything outside lives in ONE group anchored on the window glass (found by name, 'RoundGlass'), facing out of the
// room. Move or resize the window and the whole view follows. Local frame of the group (like a camera looking out):
//   +x = right as seen from inside the room, +y = up, -z = away from the window (d = -z = distance out)
//
// Built for Quest: unlit, flat-shaded, vertex-coloured, everything merged.
//   sky dome (gradient + stars + moon)            1 draw
//   terrain + cabins + pines + village tree        1 draw  (moonlight + haze baked into the vertex colours)
//   string lights / lit windows / lamps            1 draw  (points with soft halos, twinkling in the shader)
//   chimney smoke                                  1 draw
//   sleigh silhouette + glitter trail (ending)     2 draws, hidden until the ending
//
// const v = createVillage(THREE, { root, scene, inside: new THREE.Vector3(1.07, 1.56, 0) });
// v.placePine(x, y0, z) -> null (it would block the view: drop it) or the ground height for a pine at x, z (world)
// v.sleigh()            -> starts the ending flight, returns its length in seconds
export function createVillage(THREE, { root, scene, inside = new THREE.Vector3(), lite = true } = {}) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);   // authored in sRGB, stored linear
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = (a, b) => a + rnd() * (b - a);
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ------------------------------------------------------------------ anchor: the window glass
  root.updateMatrixWorld(true);
  let glass = root.getObjectByName('RoundGlass');
  if (!glass) root.traverse(o => { if (!glass && o.isMesh && /GlassClear/.test(o.material?.name || '')) glass = o; });
  const gb = glass ? new THREE.Box3().setFromObject(glass) : new THREE.Box3(V(-1.15, 0.8, 0), V(-1.1, 2.3, 1));
  const centre = gb.getCenter(V()), gsz = gb.getSize(V());
  // out of the room = along the glass's thin horizontal axis, away from the inside point
  const out = gsz.x < gsz.z ? V(Math.sign(centre.x - inside.x) || -1, 0, 0) : V(0, 0, Math.sign(centre.z - inside.z) || -1);
  const up = V(0, 1, 0), right = V().crossVectors(out, up);
  const group = new THREE.Group(); group.name = 'Village';
  group.position.copy(centre);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, out.clone().negate()));
  scene.add(group); group.updateMatrixWorld(true);
  const toLocal = (p) => group.worldToLocal(p.clone());
  const outGround = root.getObjectByName('OutGround');
  const gy = (outGround ? new THREE.Box3().setFromObject(outGround).max.y : gb.min.y - 0.4) - centre.y;   // outside ground, local y

  // ------------------------------------------------------------------ the old view: off
  // OutBackdrop (flat painted sky) would stand in front of the village. OutGround stays "visible" for Santa's
  // floor raycast outside the door, but draws nothing: the terrain below takes over.
  root.traverse(o => {
    if (o.name === 'OutBackdrop') o.visible = false;
    if (o.isMesh && (o === outGround || /^(OutGround|DoorSnowRamp)/.test(o.name))) {   // (+ the copies room-expand.js adds; keep: not swapped for Lambert)
      o.material = o.material.clone(); o.material.visible = false; o.material.userData.keep = true;
    }
  });

  // ------------------------------------------------------------------ shared look
  const T = { value: 0 };                                       // seconds, one clock for every shader here
  const SKY_H = lin(0.12, 0.2, 0.42), SKY_M = lin(0.04, 0.085, 0.22), SKY_Z = lin(0.008, 0.018, 0.065);   // deep blue night
  const HAZE = SKY_H.clone().lerp(SKY_M, 0.35);
  const MOON = V(-0.14, 0.17, -1).normalize();                   // local direction: ~9.5 deg up, above the mountains, a little left of straight out
  const KEY = V(-0.3, 0.75, -0.55).normalize();                 // moonlight from the moon's side: roofs and snow glow, the walls facing us stay dark
  const MOONLIT = lin(0.58, 0.7, 1.0);
  const haze = (c, p, k = 0.017) => c.lerp(HAZE, (1 - Math.exp(-p.length() * k)) * 0.92);

  // ------------------------------------------------------------------ merged flat-shaded mesh builder
  const pos = [], col = [];
  const _a = V(), _b = V(), _n = V(), _c = new THREE.Color();
  function tri(a, b, c, base, emit = 0, hk = 0) {
    _a.subVectors(b, a); _b.subVectors(c, a); _n.crossVectors(_a, _b).normalize();
    if (emit) _c.copy(base).multiplyScalar(emit);
    else {
      const l = 0.1 + 0.58 * Math.max(0, _n.dot(KEY)) + 0.1 * Math.max(0, _n.y);
      _c.copy(base).multiply(MOONLIT).multiplyScalar(l);
    }
    const m = V().add(a).add(b).add(c).multiplyScalar(1 / 3);
    haze(_c, m, hk || (emit ? 0.012 : 0.017));
    for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); col.push(_c.r, _c.g, _c.b); }
  }
  // any three.js geometry, transformed by M (its winding is already right)
  function geo(g, M, base, emit = 0, jitter = 0) {
    const ng = g.index ? g.toNonIndexed() : g, P = ng.attributes.position, p = [V(), V(), V()];
    for (let i = 0; i < P.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        p[k].fromBufferAttribute(P, i + k);
        if (jitter) p[k].x += Math.sin(p[k].y * 13.1 + p[k].z * 7.3) * jitter, p[k].z += Math.cos(p[k].x * 11.7 + p[k].y * 5.1) * jitter;
        p[k].applyMatrix4(M);
      }
      tri(p[0], p[1], p[2], typeof base === 'function' ? base(p) : base, emit);
    }
    g.dispose(); if (ng !== g) ng.dispose();
  }
  const mtx = (x, y, z, ry = 0, rx = 0, rz = 0, s = 1) =>
    new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(s, s, s));
  const box = (M, x, y, z, sx, sy, sz, c, { rx = 0, ry = 0, rz = 0, emit = 0 } = {}) =>
    geo(new THREE.BoxGeometry(sx, sy, sz), M.clone().multiply(mtx(x, y, z, ry, rx, rz)), c, emit);
  // a flat polygon (convex, listed counter-clockwise as seen from where it faces) - gable ends, window panes
  const fan = (pts, c, emit = 0) => { for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1], c, emit); };

  // ------------------------------------------------------------------ terrain: the house sits a little above the village
  const ground = (x, d) => {
    // v2: the room is on the ground floor: flat snow at the door's level, the village far off on the same plain, so you
    // look out (and up) at a big sky
    let h = gy;
    h += sstep(52, 76, d) * (1.6 + 0.8 * Math.sin(x * 0.07 + 1.3) + 0.5 * Math.sin(x * 0.19 + 0.4));   // low rolling ground far behind
    h += sstep(30, 56, Math.abs(x)) * sstep(14, 40, d) * 2.5;                             // and to the sides
    if (d > 14) h += 0.35 * Math.sin(x * 0.5 + d * 0.3) * Math.sin(d * 0.37 - x * 0.2);
    else if (d > 1) h += 0.12 * Math.sin(x * 1.1 + 0.5) * Math.sin(d * 1.6);                 // soft drifts close by
    return h;
  };
  const SNOW = lin(0.8, 0.86, 0.98), GSNOW = lin(0.4, 0.46, 0.62);   // roofs / the ground (a little darker, so the lights read)
  {
    const ds = [0.25, 1.2, 2.2, 3.2, 4.4, 6, 8, 10, 12, 14, 16, 18, 21, 24, 28, 32, 37, 42, 48, 54, 61, 68, 76];
    const xs = []; for (let x = -60; x <= 60; x += (Math.abs(x) < 12 ? 2 : 4)) xs.push(x);
    const G = ds.map((d, j) => xs.map((x, i) => {
      const jx = (j > 1 && i > 0 && i < xs.length - 1) ? R(-0.3, 0.3) * (xs[i + 1] - x) : 0, jd = (j > 1 && j < ds.length - 1) ? R(-0.25, 0.25) * (ds[j + 1] - d) : 0;
      return V(x + jx, ground(x + jx, d + jd), -(d + jd));
    }));
    for (let j = 0; j < ds.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
      const a = G[j][i], b = G[j][i + 1], c = G[j + 1][i + 1], e = G[j + 1][i];
      const s = GSNOW.clone().multiplyScalar((0.94 + rnd() * 0.08) * (0.72 + 0.28 * sstep(2, 14, -(a.z + e.z) / 2)));   // the house's shadow side close by
      // (a, b nearer the window; winding so the faces look up)
      if ((i + j) & 1) { tri(a, b, c, s); tri(a, c, e, s); } else { tri(a, b, e, s); tri(b, c, e, s); }
    }
  }

  // ------------------------------------------------------------------ lights: points with halos
  const L = { p: [], c: [], t: [] };   // position, colour, [phase, speed, size, mode]  mode 0 steady glow, 1 twinkle, 2 chase
  const BULB = ['#ff3b30', '#ffd34d', '#2ecc71', '#3d8bff', '#ff8a2b', '#fff1c9'].map(h => new THREE.Color(h));
  const WARM = new THREE.Color('#ffc46b');
  function light(p, c, size = 0.16, mode = 1, phase = rnd() * 6.28, speed = R(1.2, 3.2)) {
    const k = Math.exp(-p.length() * 0.012);                     // far lights a little dimmer
    L.p.push(p.x, p.y, p.z); L.c.push(c.r * k, c.g * k, c.b * k); L.t.push(phase, speed, size, mode);
  }
  // a string of bulbs from a to b that sags between hooks (every `hook` metres)
  function string(a, b, scheme, { step = 0.32, sag = 0.09, hook = 1.1, size = 0.3 } = {}) {
    const len = a.distanceTo(b), n = Math.max(2, Math.round(len / step)), hooks = Math.max(1, Math.round(len / hook));
    for (let i = 0; i <= n; i++) {
      const u = i / n, p = a.clone().lerp(b, u), w = (u * hooks) % 1;
      p.y -= sag * 4 * w * (1 - w);
      const c = scheme === 'warm' ? BULB[5] : scheme === 'rg' ? BULB[i % 2 ? 0 : 2] : BULB[i % 5];
      light(p, c, size, scheme === 'warm' ? 1 : 2, i * 0.55, 2.2);
    }
  }

  // ------------------------------------------------------------------ cabins
  const LOG = [lin(0.46, 0.29, 0.17), lin(0.40, 0.24, 0.14)], ROOF = [lin(0.42, 0.12, 0.10), lin(0.16, 0.26, 0.20), lin(0.30, 0.20, 0.14)];
  const STONE = lin(0.48, 0.47, 0.50), DOOR = [lin(0.62, 0.14, 0.12), lin(0.20, 0.36, 0.26), lin(0.34, 0.20, 0.12)], FRAME = lin(0.22, 0.13, 0.08);
  const WIN = lin(1.0, 0.70, 0.36), smoke = [];
  function cabin(x, d, { w = 4, dp = 4.5, h = 2.4, ry = 0, scheme = 'multi', far = false } = {}) {
    const y0 = Math.min(ground(x - w / 2, d), ground(x + w / 2, d), ground(x, d - dp / 2), ground(x, d + dp / 2)) - 0.15;
    const M = mtx(x, y0, -d, ry), P = (px, py, pz) => V(px, py, pz).applyMatrix4(M);
    const rh = w * 0.42, o = 0.38, k = rh / (w / 2), zf = dp / 2, zb = -dp / 2, of = 0.3;
    // log walls: horizontal bands of two browns
    const bands = Math.round(h / 0.32);
    for (let b = 0; b < bands; b++) box(M, 0, (b + 0.5) * h / bands, 0, w + (b & 1 ? 0.06 : 0), h / bands, dp + (b & 1 ? 0.06 : 0), LOG[b & 1]);
    // gable ends
    const gc = LOG[0].clone().multiplyScalar(0.9);
    fan([P(-w / 2, h, zf + 0.03), P(w / 2, h, zf + 0.03), P(0, h + rh, zf + 0.03)], gc);
    fan([P(w / 2, h, zb - 0.03), P(-w / 2, h, zb - 0.03), P(0, h + rh, zb - 0.03)], gc);
    // roof: a dark slab with a thick snow slab on top, each side
    const ang = Math.atan2(rh, w / 2), sl = Math.hypot(w / 2 + o, rh + o * k) + 0.1, rc = ROOF[Math.floor(rnd() * 3)];
    for (const s of [-1, 1]) {
      const cx = s * (w / 2 + o) / 2 - s * 0.05, cy = h + rh - (rh + o * k) / 2;
      box(M, cx, cy + 0.06, 0, sl, 0.14, dp + 2 * of, rc, { rz: -s * ang });
      const n = V(s * Math.sin(ang), Math.cos(ang), 0);
      box(M, cx + n.x * 0.17, cy + 0.06 + n.y * 0.17, 0, sl + 0.04, 0.2, dp + 2 * of + 0.08, SNOW, { rz: -s * ang });
    }
    box(M, 0, h + rh + 0.2, 0, 0.36, 0.16, dp + 2 * of + 0.08, SNOW);  // snow along the ridge
    // chimney + snow cap
    const chx = (rnd() < 0.5 ? -1 : 1) * w * 0.24, chz = R(-dp * 0.25, dp * 0.15);
    box(M, chx, h + rh * 0.75, chz, 0.55, rh * 0.9 + 0.6, 0.55, STONE);
    box(M, chx, h + rh * 1.2 + 0.33, chz, 0.66, 0.14, 0.66, SNOW);
    smoke.push(P(chx, h + rh * 1.2 + 0.45, chz));
    // door + a little roof light over it
    const dc = DOOR[Math.floor(rnd() * 3)], dx = w > 4.3 ? -w * 0.18 : 0;
    fan([P(dx - 0.42, 0.1, zf + 0.05), P(dx + 0.42, 0.1, zf + 0.05), P(dx + 0.42, 1.75, zf + 0.05), P(dx - 0.42, 1.75, zf + 0.05)], FRAME);
    fan([P(dx - 0.34, 0.12, zf + 0.07), P(dx + 0.34, 0.12, zf + 0.07), P(dx + 0.34, 1.68, zf + 0.07), P(dx - 0.34, 1.68, zf + 0.07)], dc);
    light(P(dx, 1.95, zf + 0.25), WARM, 0.55, 0, 0, 0.4);
    // lit windows (frame, warm pane, dark cross)
    const win = (cx, cy, z, ww, wh, nz) => {
      const q = (x0, y0, x1, y1, zz, c, e) => fan(nz > 0 ? [P(x0, y0, zz), P(x1, y0, zz), P(x1, y1, zz), P(x0, y1, zz)]
                                                       : [P(x1, y0, zz), P(x0, y0, zz), P(x0, y1, zz), P(x1, y1, zz)], c, e);
      q(cx - ww / 2 - 0.08, cy - wh / 2 - 0.08, cx + ww / 2 + 0.08, cy + wh / 2 + 0.08, z + nz * 0.05, FRAME);
      q(cx - ww / 2, cy - wh / 2, cx + ww / 2, cy + wh / 2, z + nz * 0.07, WIN, R(1.6, 2.3));
      q(cx - 0.03, cy - wh / 2, cx + 0.03, cy + wh / 2, z + nz * 0.09, FRAME);
      q(cx - ww / 2, cy - 0.03, cx + ww / 2, cy + 0.03, z + nz * 0.09, FRAME);
      fan(nz > 0 ? [P(cx - ww / 2 - 0.14, cy - wh / 2 - 0.08, z + nz * 0.06), P(cx + ww / 2 + 0.14, cy - wh / 2 - 0.08, z + nz * 0.06),
                    P(cx + ww / 2 + 0.14, cy - wh / 2 + 0.02, z + nz * 0.2), P(cx - ww / 2 - 0.14, cy - wh / 2 + 0.02, z + nz * 0.2)] : [], SNOW);   // snow on the sill
      light(P(cx, cy, z + nz * 0.4), WARM, Math.max(ww, wh) * 1.6, 0, rnd() * 6, 0.5);
    };
    const wx = dx ? w * 0.22 : w * 0.3;
    if (dx) win(wx, 1.15, zf, 0.9, 0.75, 1); else { win(-wx, 1.15, zf, 0.65, 0.75, 1); win(wx, 1.15, zf, 0.65, 0.75, 1); }
    if (h > 3) { win(-wx, h - 0.6, zf, 0.6, 0.6, 1); win(wx, h - 0.6, zf, 0.6, 0.6, 1); }
    win(0, h + rh * 0.38, zf, 0.45, 0.45, 1);
    // snow drifts around the foot
    box(M, 0, 0.12, zf + 0.15, w + 0.5, 0.3, 0.5, SNOW); box(M, 0, 0.12, zb - 0.15, w + 0.5, 0.3, 0.5, SNOW);
    box(M, -w / 2 - 0.15, 0.12, 0, 0.5, 0.3, dp, SNOW); box(M, w / 2 + 0.15, 0.12, 0, 0.5, 0.3, dp, SNOW);
    // string lights along the eaves of the gable and both long sides
    if (scheme) {
      const ez = zf + of + 0.08, ey = h - o * k - 0.12;
      string(P(-w / 2 - o, ey, ez), P(0, h + rh + 0.05, ez), scheme);
      string(P(0, h + rh + 0.05, ez), P(w / 2 + o, ey, ez), scheme);
      if (!far) {
        string(P(-w / 2 - o, ey, ez), P(-w / 2 - o, ey, -ez), scheme);
        string(P(w / 2 + o, ey, ez), P(w / 2 + o, ey, -ez), scheme);
      }
    }
  }

  // ------------------------------------------------------------------ pines (low-poly, snow on every tier)
  const PINE = lin(0.10, 0.24, 0.21);
  function pine(x, d, H = R(3, 6), lights = false) {
    const y0 = ground(x, d) - 0.1, tiers = 3, M = mtx(x, y0, -d, rnd() * 6.28);
    box(M, 0, 0.3, 0, 0.25, 0.6, 0.25, LOG[1]);
    for (let t = 0; t < tiers; t++) {
      const r = H * 0.34 * (1 - t * 0.24), y = 0.5 + t * H * 0.24, hh = H * 0.42;
      geo(new THREE.ConeGeometry(r, hh, 7, 1), M.clone().multiply(mtx(0, y + hh / 2, 0, t)),
        (p) => { const ly = p.reduce((s, q) => s + q.y, 0) / 3 - y0; return (ly > y + hh * 0.55) ? SNOW : PINE; });   // white upper half of each tier
    }
    if (lights) {
      for (let i = 0; i < 70; i++) {
        const u = i / 70, a = u * 6.28 * 5.5, r = H * 0.36 * (1 - u) + 0.05;
        const p = V(Math.cos(a) * r, 0.6 + u * H * 0.95, Math.sin(a) * r).applyMatrix4(M); p.z += 0.15;
        light(p, BULB[i % 5], 0.34, 2, i * 0.4, 1.8);
      }
      const top = V(0, 0.6 + H * 0.97, 0).applyMatrix4(M);
      geo(new THREE.OctahedronGeometry(0.32, 0), mtx(top.x, top.y + 0.1, top.z, 0.3, 0, 0, 1), lin(1.0, 0.85, 0.35), 2.4);
      light(top.clone().setY(top.y + 0.1), new THREE.Color('#ffd76a'), 1.6, 0, 0, 0.8);
    }
  }

  // ------------------------------------------------------------------ the village
  //   x: right of the window, d: metres out. The middle of the view is kept for the village tree and the cabins.
  //   (laid out as if close, then spread out and pushed back into the valley: VX / VD)
  const VX = (x) => x * 1.6, VD = (d) => 22 + d * 1.1;
  [[-3.6, 12, { w: 4.2, dp: 4.6, h: 2.4, ry: 0.32, scheme: 'multi' }],
   [5.2, 15, { w: 4.8, dp: 5, h: 2.5, ry: -0.38, scheme: 'warm' }],
   [-9.5, 18, { w: 4, dp: 4, h: 2.3, ry: 0.55, scheme: 'rg' }],
   [-1.2, 24, { w: 4.6, dp: 5, h: 3.4, ry: 0.08, scheme: 'warm' }],
   [9.5, 23, { w: 4, dp: 4.4, h: 2.4, ry: -0.6, scheme: 'multi' }],
   [-7, 29, { w: 4.2, dp: 4.2, h: 2.4, ry: 0.25, scheme: 'multi' }],
   [5, 31, { w: 4.4, dp: 4.6, h: 2.6, ry: -0.15, scheme: 'rg' }],
   [-14, 25, { w: 4.5, dp: 5, h: 2.5, ry: 0.75, scheme: 'warm' }],
   [15, 30, { w: 5, dp: 5, h: 2.6, ry: -0.5, scheme: 'warm' }],
   [-1, 37, { w: 4, dp: 4, h: 2.4, ry: 0.0, scheme: 'multi', far: true }],
   [-12, 38, { w: 4, dp: 4, h: 2.3, ry: 0.35, scheme: 'rg', far: true }],
   [11, 41, { w: 4.2, dp: 4.2, h: 2.4, ry: -0.3, scheme: 'multi', far: true }],
   [-20, 50, { w: 4, dp: 4, h: 2.3, ry: 0.5, scheme: 'warm', far: true }],
   [4, 52, { w: 4, dp: 4, h: 2.3, ry: -0.1, scheme: 'warm', far: true }],
   [22, 47, { w: 4, dp: 4, h: 2.3, ry: -0.6, scheme: null, far: true }]
  ].forEach(([x, d, o]) => cabin(VX(x), VD(d), o));
  pine(VX(2.6), VD(19.5), 6.2, true);                                          // the village Christmas tree
  // snowman by the tree
  { const sx = VX(5), sd = VD(18), y = ground(sx, sd) - 0.05, M = mtx(sx, y, -sd, -0.5);
    for (const [yy, r] of [[0.45, 0.5], [1.12, 0.36], [1.6, 0.25]]) geo(new THREE.IcosahedronGeometry(r, 1), M.clone().multiply(mtx(0, yy, 0)), SNOW);
    box(M, 0, 1.6, 0.25, 0.07, 0.07, 0.2, lin(1, 0.45, 0.1));                      // carrot
    box(M, 0, 1.88, 0, 0.42, 0.06, 0.42, lin(0.08, 0.08, 0.1)); box(M, 0, 2.02, 0, 0.26, 0.26, 0.26, lin(0.08, 0.08, 0.1));
    box(M, 0, 1.38, 0, 0.62, 0.1, 0.5, lin(0.7, 0.1, 0.1)); }
  // lamp posts along the lane through the village
  for (const [x0, d0] of [[0.2, 14], [-0.6, 21], [1.5, 28], [-4.5, 33], [7.2, 26], [-6, 22]]) {
    const x = VX(x0), d = VD(d0), y = ground(x, d), M = mtx(x, y, -d);
    box(M, 0, 1.2, 0, 0.1, 2.4, 0.1, lin(0.1, 0.1, 0.12)); box(M, 0, 2.5, 0, 0.3, 0.32, 0.3, WARM, { emit: 1.8 });
    box(M, 0, 2.72, 0, 0.42, 0.1, 0.42, SNOW);
    light(V(x, y + 2.5, -d), WARM, 1.1, 0, rnd() * 6, 0.6);
  }
  // pines: a few in the village, a forest around it and on the hills
  for (const [x, d] of [[-6.2, 10], [2.2, 10.5], [8.5, 11], [-12, 14], [12.5, 18], [-5.4, 19.5], [-10.5, 31], [9, 35], [-16.5, 21], [17, 24], [-3.5, 33], [3, 42]]) pine(VX(x), VD(d), R(3.5, 5.5));
  for (let i = 0; i < (lite ? 70 : 110); i++) {
    const d = R(30, 76), side = rnd() < 0.5 ? -1 : 1, spread = d > 40 ? 58 : 50;
    const x = rnd() < 0.35 && d > 42 ? R(-spread, spread) : side * R(16 + d * 0.1, spread);
    pine(x, d, R(3.5, 7.5));
  }
  // foreground just outside: a snowy split-rail fence, a sled against it, snow-covered shrubs
  { const FW = lin(0.38, 0.25, 0.16);
    for (let x = -9; x <= 9; x += 2.2) {
      if (x > -4 && x < 2) continue;                                        // (a gap in the middle: the village shows through)
      const d = 2.6 + Math.sin(x * 0.7) * 0.15, y = ground(x, d), M = mtx(x, y, -d, Math.sin(x) * 0.06);
      box(M, 0, 0.55, 0, 0.14, 1.1, 0.14, FW); box(M, 0, 1.14, 0, 0.2, 0.08, 0.2, SNOW);
      box(M, 1.1, 0.75, 0, 2.2, 0.09, 0.08, FW); box(M, 1.1, 0.83, 0, 2.2, 0.06, 0.12, SNOW); box(M, 1.1, 0.4, 0, 2.2, 0.09, 0.08, FW);
    }
    const M = mtx(2.2, ground(2.2, 2.3), -2.3, 0.25);                       // a red sled leaning on the fence
    box(M, 0, 0.45, 0.1, 0.5, 0.95, 0.06, lin(0.7, 0.1, 0.08), { rx: -0.35 }); box(M, -0.24, 0.45, 0.14, 0.05, 1.0, 0.05, lin(0.25, 0.25, 0.28), { rx: -0.35 });
    box(M, 0.24, 0.45, 0.14, 0.05, 1.0, 0.05, lin(0.25, 0.25, 0.28), { rx: -0.35 });
    for (const [x, d, r] of [[-3.4, 4.0, 0.4], [-2.7, 4.3, 0.3], [5.0, 4.1, 0.45], [5.8, 3.7, 0.32], [-6.5, 3.6, 0.4]])
      geo(new THREE.IcosahedronGeometry(r, 1), mtx(x, ground(x, d) + r * 0.45, -d, rnd() * 3, 0, 0, 1).multiply(new THREE.Matrix4().makeScale(1.3, 0.8, 1.1)),
        (p) => p.reduce((s, q) => s + q.y, 0) / 3 > ground(x, d) + r * 0.5 ? SNOW : PINE);
  }
  // far away: a range of snow-capped mountains on the horizon (faceted, moonlit snow above the snow line, dark rock below).
  // Two ridges on an arc 78 / 90 m out; kept low where the moon is, so it always rises clear of them.
  {
    const ROCK = lin(0.2, 0.22, 0.3), ma = Math.atan2(MOON.x, -MOON.z);
    for (const [r, hMax, k0] of [[92, 15, 0.3], [82, 9.5, 2.1]]) {
      const N = 70, A0 = -1.35, A1 = 1.35, base = gy - 1, ridge = [];
      for (let i = 0; i <= N; i++) {
        const a = A0 + (A1 - A0) * i / N, jag = Math.abs(Math.sin(a * 9 + k0)) * 0.6 + Math.abs(Math.sin(a * 23 + k0 * 3)) * 0.4;
        let h = base + 4 + (hMax - base - 4) * (0.35 + 0.65 * jag) * (0.75 + 0.25 * Math.sin(a * 3 + k0));
        h -= (h - base) * 0.45 * Math.exp(-(((a - ma) / 0.09) ** 2));               // a saddle under the moon
        const rr = r + R(-3, 3);
        ridge.push({ top: V(Math.sin(a) * rr, h, -Math.cos(a) * rr), mid: V(Math.sin(a) * (rr - 7), base + (h - base) * R(0.45, 0.62), -Math.cos(a) * (rr - 7)),
                     low: V(Math.sin(a) * (rr - 14), base, -Math.cos(a) * (rr - 14)) });
      }
      const snowLine = base + (hMax - base) * 0.5;
      const cOf = (...p) => (p.reduce((s, q) => s + q.y, 0) / p.length > snowLine ? SNOW : ROCK);
      for (let i = 0; i < N; i++) {
        const A = ridge[i], B = ridge[i + 1];
        // (winding: seen from the window, i.e. from +z towards -z, counter-clockwise)
        tri(A.mid, B.mid, B.top, cOf(A.mid, B.mid, B.top), 0, 0.005); tri(A.mid, B.top, A.top, cOf(A.mid, B.top, A.top), 0, 0.005);
        tri(A.low, B.low, B.mid, ROCK, 0, 0.005); tri(A.low, B.mid, A.mid, ROCK, 0, 0.005);
      }
    }
  }
  // faraway windows on the hills
  for (let i = 0; i < 22; i++) { const d = R(48, 70), x = R(-50, 50); light(V(x, ground(x, d) + R(0.6, 1.8), -d), WARM, R(0.4, 0.8), 0, rnd() * 6, 0.3); }

  const vg = new THREE.BufferGeometry();
  vg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  vg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  vg.computeBoundingSphere();
  const land = new THREE.Mesh(vg, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  land.name = 'VillageLand'; land.matrixAutoUpdate = false; land.raycast = () => {}; group.add(land);

  // ------------------------------------------------------------------ sky dome: blue gradient, stars, moon
  const SKY_R = 100;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uT: T, uH: { value: SKY_H }, uM: { value: SKY_M }, uZ: { value: SKY_Z }, uMoon: { value: MOON } },
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vD; uniform float uT; uniform vec3 uH, uM, uZ, uMoon;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vD); float e = d.y;
        vec3 c = mix(uH, uM, smoothstep(-0.02, 0.22, e)); c = mix(c, uZ, smoothstep(0.22, 0.85, e));
        // stars: one per cell at most, round, twinkling, fewer near the horizon glow
        vec2 g = vec2(atan(d.x, -d.z), asin(clamp(e, -1.0, 1.0))) * 70.0; vec2 cell = floor(g), f = fract(g) - 0.5;
        float r = h(cell); vec2 off = vec2(h(cell + 3.1), h(cell + 7.7)) - 0.5;
        float st = step(0.93, r) * smoothstep(0.2, 0.05, length(f - off * 0.6)) * (0.55 + 0.45 * sin(uT * (1.0 + r * 3.0) + r * 60.0));
        c += vec3(0.75, 0.82, 1.0) * st * smoothstep(0.03, 0.2, e) * (0.4 + 1.2 * step(0.985, r));
        // moon: pale disc with soft shading + two halos
        float m = dot(d, normalize(uMoon)), disk = smoothstep(0.99905, 0.99925, m);
        vec2 mp = vec2(dot(d, normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)))), d.y - uMoon.y) * 40.0;
        float mare = 0.88 + 0.12 * sin(mp.x * 3.0 + 1.0) * sin(mp.y * 2.6) - 0.06 * smoothstep(0.4, 0.0, length(mp - vec2(0.3, 0.2)));
        c = mix(c, vec3(1.25, 1.2, 1.0) * mare, disk);
        c += vec3(0.45, 0.55, 0.8) * (exp((m - 1.0) * 900.0) * 0.35 + exp((m - 1.0) * 60.0) * 0.12) * (1.0 - disk);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.name = 'VillageSky'; sky.renderOrder = -100; sky.raycast = () => {}; sky.frustumCulled = false; group.add(sky);
  const t0 = performance.now();
  let fixedT = null;                                             // (tests: freeze the clock)
  sky.onBeforeRender = () => { T.value = fixedT ?? (performance.now() - t0) / 1000; };

  // ------------------------------------------------------------------ the lights (one Points draw)
  const sizeScale = (mat) => { const v = new THREE.Vector2(); return (r) => { r.getSize(v); mat.uniforms.uScale.value = v.y * 0.5 * r.getPixelRatio(); }; };
  const LV = `uniform float uT, uScale; attribute vec3 aCol; attribute vec4 aTw; varying vec3 vC; varying float vK;
    void main(){
      float b = aTw.w < 0.5 ? 0.85 + 0.15 * sin(uT * aTw.y + aTw.x)
              : aTw.w < 1.5 ? 0.55 + 0.45 * smoothstep(-0.3, 1.0, sin(uT * aTw.y + aTw.x))
              : 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uT * 2.4 - aTw.x), 3.0);
      vC = aCol; vK = b;
      vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = max(3.0, aTw.z * uScale * projectionMatrix[1][1] / -mv.z * (0.8 + 0.3 * b));
    }`;
  const LF = `varying vec3 vC; varying float vK;
    void main(){
      vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
      float core = exp(-r2 * 12.0), halo = exp(-r2 * 3.5) * 0.5 * (1.0 - r2);
      gl_FragColor = vec4((vC * (core * 1.8 + halo) + vec3(1.0) * exp(-r2 * 30.0) * 0.6) * vK, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(L.c, 3));
    g.setAttribute('aTw', new THREE.Float32BufferAttribute(L.t, 4));
    const m = new THREE.ShaderMaterial({ uniforms: { uT: T, uScale: { value: 400 } }, vertexShader: LV, fragmentShader: LF,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const pts = new THREE.Points(g, m); pts.name = 'VillageLights'; pts.renderOrder = 5; pts.frustumCulled = false; pts.raycast = () => {};
    pts.onBeforeRender = sizeScale(m); group.add(pts);
  }

  // ------------------------------------------------------------------ warm light from the room falling on the snow under the window
  {
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    const m = new THREE.ShaderMaterial({ uniforms: { uC: { value: lin(1.0, 0.62, 0.3).multiplyScalar(0.07) } }, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `varying vec2 vU; void main(){ vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uC; varying vec2 vU; void main(){ float r = length(vU * vec2(1.0, 1.3)); gl_FragColor = vec4(uC * smoothstep(1.0, 0.0, r) * smoothstep(1.0, 0.25, r), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    const pool = new THREE.Mesh(g, m); pool.scale.set(Math.max(2.4, gsz.x + gsz.z) * 2.2, 1, 5.5); pool.position.set(0, ground(0, 2.4) + 0.2, -2.4);
    pool.name = 'VillageWindowGlow'; pool.renderOrder = 3; pool.raycast = () => {}; group.add(pool);
  }

  // ------------------------------------------------------------------ chimney smoke: soft puffs rising and drifting (vertex shader)
  {
    const N = lite ? 9 : 14, P = [], A = [];
    for (const s of smoke) for (let i = 0; i < N; i++) { P.push(s.x, s.y, s.z); A.push(i / N, rnd(), rnd() * 6.28, 0); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(A, 4));
    const m = new THREE.ShaderMaterial({ uniforms: { uT: T, uScale: { value: 400 }, uC: { value: HAZE.clone().lerp(new THREE.Color(1, 1, 1), 0.35) } },
      transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uT, uScale; attribute vec4 aS; varying float vA;
        void main(){
          float k = fract(aS.x + uT * (0.07 + aS.y * 0.03));
          vec3 p = position + vec3(k * 2.2 + sin(uT * 0.7 + aS.z) * 0.25 * k, k * 3.2, sin(uT * 0.5 + aS.z) * 0.3 * k);
          vA = smoothstep(0.0, 0.15, k) * (1.0 - k);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.5 + k * 1.6) * uScale * projectionMatrix[1][1] / -mv.z;
        }`,
      fragmentShader: `uniform vec3 uC; varying float vA;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
          gl_FragColor = vec4(uC, exp(-r2 * 3.0) * (1.0 - r2) * vA * 0.32);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const pts = new THREE.Points(g, m); pts.name = 'VillageSmoke'; pts.renderOrder = 4; pts.frustumCulled = false; pts.raycast = () => {};
    pts.onBeforeRender = sizeScale(m); group.add(pts);
  }

  // ================================================================== the ending: Santa's sleigh across the sky
  // A flat silhouette (one mesh): sleigh with Santa and his sack, six reindeer in pairs and Rudolph in front. The legs
  // gallop and the reindeer bob in the vertex shader. A trail of golden glitter falls behind; Rudolph's nose glows red.
  const S2 = { p: [], leg: [], bob: [] };
  let curLeg = [0, 0, 0, 0], curBob = [0, 0];
  const push2 = (x, y) => { S2.p.push(x, y, 0); S2.leg.push(...curLeg); S2.bob.push(...curBob); };
  const tri2 = (a, b, c) => { push2(a[0], a[1]); push2(b[0], b[1]); push2(c[0], c[1]); };
  const poly2 = (pts) => { const v = pts.map(p => new THREE.Vector2(p[0], p[1])); for (const t of THREE.ShapeUtils.triangulateShape(v, [])) tri2(pts[t[0]], pts[t[1]], pts[t[2]]); };
  const ell2 = (cx, cy, rx, ry, rot = 0, n = 14) => { const c = Math.cos(rot), s = Math.sin(rot), P = [];
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, x = Math.cos(a) * rx, y = Math.sin(a) * ry; P.push([cx + x * c - y * s, cy + x * s + y * c]); }
    for (let i = 0; i < n; i++) tri2([cx, cy], P[i], P[(i + 1) % n]); };
  const line2 = (pts, w) => { for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l * w / 2, ny = (x1 - x0) / l * w / 2;
      tri2([x0 - nx, y0 - ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny]); tri2([x0 - nx, y0 - ny], [x1 + nx, y1 + ny], [x0 + nx, y0 + ny]);
      if (i) ell2(x0, y0, w / 2, w / 2, 0, 6); } };
  // sleigh (x forward, y up, the runners at y = 0)
  line2([[-1.35, 0.02], [1.0, 0.0], [1.3, 0.12], [1.48, 0.38], [1.42, 0.6], [1.26, 0.62], [1.22, 0.5]], 0.07);   // runner, curled at the front
  line2([[-0.8, 0.02], [-0.75, 0.3]], 0.07); line2([[0.6, 0.02], [0.55, 0.3]], 0.07);
  poly2([[-1.28, 0.26], [0.95, 0.26], [1.2, 0.4], [1.28, 0.64], [1.08, 0.72], [0.7, 0.56], [-0.55, 0.62], [-1.02, 1.18], [-1.38, 1.14], [-1.4, 0.62]]);
  ell2(-1.0, 1.28, 0.36, 0.46, 0.15); poly2([[-1.12, 1.62], [-0.98, 1.62], [-0.9, 1.86], [-1.2, 1.84]]);                   // sack
  ell2(-0.52, 0.98, 0.4, 0.44); ell2(-0.42, 1.52, 0.2, 0.2); ell2(-0.27, 1.38, 0.15, 0.17, -0.4);                         // Santa: body, head, beard
  poly2([[-0.64, 1.6], [-0.22, 1.64], [-0.5, 1.9], [-0.78, 2.02], [-0.66, 1.84]]); ell2(-0.8, 2.0, 0.08, 0.08, 0, 8);    // hat + pompom
  line2([[-0.42, 1.12], [-0.05, 1.28], [0.3, 1.22]], 0.15);                                                               // arm, holding the reins
  // reindeer: three pairs + Rudolph in front
  const deer = [[2.55, 0.95, 0], [2.85, 1.07, 1], [4.15, 0.95, 2], [4.45, 1.07, 3], [5.75, 0.95, 4], [6.05, 1.07, 5], [7.55, 1.02, 6]];
  line2([[1.3, 0.62], [2.4, 0.9], [7.4, 0.98]], 0.05);                                                                     // traces
  line2([[0.3, 1.22], [1.6, 1.12], [3.2, 1.08], [7.6, 1.08]], 0.035);                                                     // reins
  let nose = [0, 0];
  for (const [dx, dy, k] of deer) {
    curBob = [k * 0.9, 1];
    ell2(dx, dy, 0.6, 0.27, 0.05); line2([[dx + 0.38, dy + 0.06], [dx + 0.62, dy + 0.42]], 0.24);                         // body, neck
    ell2(dx + 0.8, dy + 0.48, 0.2, 0.1, -0.45); poly2([[dx + 0.62, dy + 0.58], [dx + 0.66, dy + 0.52], [dx + 0.5, dy + 0.66]]);   // head, ear
    line2([[dx + 0.7, dy + 0.58], [dx + 0.6, dy + 0.86], [dx + 0.44, dy + 1.0]], 0.04); line2([[dx + 0.63, dy + 0.8], [dx + 0.76, dy + 0.96]], 0.035);
    line2([[dx + 0.53, dy + 0.93], [dx + 0.58, dy + 1.1]], 0.035);                                                         // antlers
    poly2([[dx - 0.56, dy + 0.06], [dx - 0.78, dy + 0.2], [dx - 0.6, dy - 0.04]]);                                        // tail
    if (k === 6) nose = [dx + 0.99, dy + 0.4];
    // legs: pivot at the hip / shoulder, galloping (front pair and back pair out of step)
    for (const [lx, ph, base] of [[0.38, 0, 0.55], [0.26, 0.5, 0.45], [-0.36, 3.14, -0.5], [-0.46, 3.64, -0.4]]) {
      curLeg = [dx + lx, dy - 0.08, ph + k * 0.9, 1];
      const a = base, c = Math.cos(a), s = Math.sin(a), px = dx + lx, py = dy - 0.08;
      const rot = (x, y) => [px + x * c - y * s, py + x * s + y * c];
      line2([rot(0, 0), rot(0.02, -0.3), rot(base > 0 ? -0.1 : 0.12, -0.55)], 0.07);
      curLeg = [0, 0, 0, 0];
    }
    curBob = [0, 0];
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(S2.p, 3));
  sg.setAttribute('aLeg', new THREE.Float32BufferAttribute(S2.leg, 4));
  sg.setAttribute('aBob', new THREE.Float32BufferAttribute(S2.bob, 2));
  const sleighMat = new THREE.ShaderMaterial({
    uniforms: { uT: T, uC: { value: lin(0.012, 0.02, 0.05) }, uA: { value: 1 } }, side: THREE.DoubleSide, transparent: true, fog: false,
    vertexShader: `uniform float uT; attribute vec4 aLeg; attribute vec2 aBob;
      void main(){
        vec3 p = position;
        if (aLeg.w > 0.0) { float a = sin(uT * 9.0 + aLeg.z) * 0.55; vec2 r = p.xy - aLeg.xy; p.xy = aLeg.xy + mat2(cos(a), sin(a), -sin(a), cos(a)) * r; }
        p.y += aBob.y * sin(uT * 9.0 + aBob.x - 0.8) * 0.07;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform vec3 uC; uniform float uA; void main(){ gl_FragColor = vec4(uC, uA);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  });
  const sleigh = new THREE.Mesh(sg, sleighMat); sleigh.name = 'Sleigh'; sleigh.visible = false; sleigh.frustumCulled = false; sleigh.raycast = () => {};
  sleigh.renderOrder = 2; group.add(sleigh);

  // glitter trail (ring buffer, written on the CPU, aged in the shader); point 0 is Rudolph's nose
  const TN = 260, tp = new Float32Array(TN * 3), tb = new Float32Array(TN).fill(-99), tc = new Float32Array(TN * 3);
  for (let i = 0; i < TN; i++) { const c = i ? (rnd() < 0.7 ? new THREE.Color('#ffd98a') : new THREE.Color('#fff4e0')) : new THREE.Color('#ff2a1a'); tc.set([c.r, c.g, c.b], i * 3); }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(tp, 3)); tg.setAttribute('aBirth', new THREE.BufferAttribute(tb, 1)); tg.setAttribute('aCol', new THREE.BufferAttribute(tc, 3));
  const trailMat = new THREE.ShaderMaterial({ uniforms: { uT: T, uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `uniform float uT, uScale; attribute float aBirth; attribute vec3 aCol; varying vec3 vC; varying float vA;
      void main(){
        float age = uT - aBirth, nose = gl_VertexID == 0 ? 1.0 : 0.0;
        vec3 p = position + vec3(0.0, -0.45 * age - 0.25 * age * age, 0.0) * (1.0 - nose);
        vA = nose > 0.5 ? step(age, 0.5) * (0.85 + 0.15 * sin(uT * 12.0)) : clamp(1.0 - age / 2.6, 0.0, 1.0) * (0.55 + 0.45 * sin(uT * 18.0 + aBirth * 77.0));
        vC = aCol;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.5, (nose > 0.5 ? 0.9 : 0.22) * uScale * projectionMatrix[1][1] / -mv.z);
      }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0 || vA <= 0.0) discard;
        gl_FragColor = vec4(vC * (exp(-r2 * 18.0) * 1.8 + exp(-r2 * 4.0) * 0.4) * vA, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const trail = new THREE.Points(tg, trailMat); trail.name = 'SleighTrail'; trail.visible = false; trail.frustumCulled = false; trail.raycast = () => {};
  trail.renderOrder = 6; trail.onBeforeRender = sizeScale(trailMat); group.add(trail);

  // flight path: rises from behind the house on the right (by the door), crosses in front of the moon, and recedes up and left
  const via = MOON.clone().multiplyScalar(32);
  const path = new THREE.CatmullRomCurve3([V(30, gy + 2, -14), V(15, gy + 5, -24), via, V(-16, via.y + 5, -42), V(-38, via.y + 15, -70)], false, 'centripetal');
  const DUR = 13, SCALE = 1.45;
  let flying = -1, ti = 1, lastEmit = 0;
  const _t = V(), _v = V(), _y = V(), _z = V(), _m = new THREE.Matrix4(), _p = V();
  function fly() {
    const now = T.value, k = (now - flying) / DUR;
    if (k >= 1) { sleigh.visible = false; bellsStop(); if (now - flying > DUR + 3) { trail.visible = false; flying = -1; } return; }
    const u = Math.min(1, Math.max(0, k + 0.42 * Math.sin(k * 6.2832) / 6.2832));      // slower while it is in front of the moon
    path.getPointAt(u, _p); path.getTangentAt(u, _t);
    _v.copy(_p).normalize(); _t.addScaledVector(_v, -0.6 * _t.dot(_v)).normalize();     // turn the silhouette a little towards the viewer
    _y.set(0, 1, 0).addScaledVector(_t, -_t.y).normalize(); _z.crossVectors(_t, _y);
    sleigh.matrix.makeBasis(_t, _y, _z).scale(_v.set(SCALE, SCALE, SCALE)).setPosition(_p);
    sleigh.matrixWorldNeedsUpdate = true;
    sleighMat.uniforms.uA.value = sstep(0, 0.04, k) * (1 - sstep(0.9, 1, k));
    // the nose
    const n = V(nose[0], nose[1] + Math.sin(now * 9 + 6 * 0.9 - 0.8) * 0.07, 0).applyMatrix4(sleigh.matrix);
    tp.set([n.x, n.y, n.z], 0); tb[0] = k < 0.92 ? now : tb[0];
    // glitter falls from the runners and the hooves
    const emit = Math.floor((now - lastEmit) * 70);
    if (emit > 0) {
      lastEmit = now;
      for (let e = 0; e < Math.min(emit, 8); e++) {
        const q = V(R(-1.3, 7.6), R(-0.1, 0.5), R(-0.2, 0.2)).applyMatrix4(sleigh.matrix);
        tp.set([q.x, q.y, q.z], ti * 3); tb[ti] = now + R(-0.05, 0); ti = ti + 1 >= TN ? 1 : ti + 1;
      }
    }
    tg.attributes.position.needsUpdate = true; tg.attributes.aBirth.needsUpdate = true;
    bellsAt(_p, k);
  }
  sleigh.matrixAutoUpdate = false;
  sleigh.onBeforeRender = () => {};
  trail.onBeforeRender = ((f) => (r, s, c, g2, m) => { f(r); if (flying >= 0 && lastTick !== T.value) { lastTick = T.value; fly(); } })(trail.onBeforeRender);
  let lastTick = -1;

  // sleigh bells: one jingle-bell track (Sound/SFX/sleigh-bells.mp3, the user's Christmas Bells clip looped to 14 s, embedded as 'bells' in audio.data.js) that plays for the
  // whole flight, from the sleigh's direction, fading in as it rises over the roofs and out as it disappears behind the hills
  let bell = null;
  function bellsStart() {
    try {
      const A = window.Audio3D, c = A?.ctx; if (!c) return;
      A.resume(); bellsStop();
      const g = c.createGain(), pn = A.panner(2, 1), b = bell = { g, pn, s: null };
      g.gain.value = 0; g.connect(pn); pn.connect(c.destination);
      A.decode('bells').then(buf => {
        if (bell !== b) return;
        const s = c.createBufferSource(); s.buffer = buf; s.connect(g); s.start(); b.s = s;
      }).catch(() => {});
    } catch (e) { /* no sound is fine */ }
  }
  function bellsAt(p, k) {
    if (!bell) return;
    try {
      const c = window.Audio3D.ctx;
      const vol = 0.9 * Math.min(1, k / 0.12) * Math.min(1, (1 - k) / 0.25) ** 1.5;      // fade in 1.5 s, out over the last 3 s
      bell.g.gain.setTargetAtTime(Math.max(0, vol), c.currentTime, 0.08);
      window.Audio3D.setPos(bell.pn, group.localToWorld(p.clone().normalize().multiplyScalar(5)));
    } catch (e) { /* no sound is fine */ }
  }
  function bellsStop() {
    const b = bell; bell = null; if (!b) return;
    try { const c = window.Audio3D.ctx; b.g.gain.setTargetAtTime(0, c.currentTime, 0.15); setTimeout(() => { try { b.s?.stop(); b.g.disconnect(); } catch (e) {} }, 1200); } catch (e) {}
  }

  // ------------------------------------------------------------------ api
  const placePine = (x, y0, z) => {
    const l = toLocal(V(x, y0, z)), d = -l.z;
    if (d > 0 && Math.abs(l.x) < 1.6 + d * 0.5) return null;               // keep the view clear
    return ground(l.x, d) + centre.y;
  };
  return {
    group, placePine, sleighDuration: DUR,
    sleigh() { flying = T.value; lastEmit = T.value; tb.fill(-99); sleigh.visible = trail.visible = true; bellsStart(); return DUR; },
    get flying() { return flying >= 0; },
    /** where Santa's laugh from the sleigh is heard: just outside the window (1.5 m out from the glass), drifting a little
     *  left / right and up with the sleigh, so to the player it comes through the window; null when it is not flying */
    sleighAt() {
      if (!(flying >= 0 && sleigh.visible)) return null;
      const d = _p.clone().normalize();
      return group.localToWorld(V(THREE.MathUtils.clamp(d.x * 1.5, -0.9, 0.9), THREE.MathUtils.clamp(d.y * 1.5, 0, 0.6) + 0.2, -1.5));
    },
    debugTime(t) { fixedT = t; }
  };
}
