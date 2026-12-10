// Drawer module: the apothecary drawer chest (drawer.zip) on the making desk. Six drawers, in order
// Cedarwood, Rosewood, Ginger, Cinnamon (top row) and Vanilla Bean, Fir Needles (bottom row); each holds one ingredient.
// Hands: close the fist (or pinch) on a drawer's brass bail and pull towards you, then reach in and take what lies inside.
// Mouse: click a drawer (modules/flow.js).  The old "MaterialDrawer" cabinet of the room is replaced by this chest, under the same
// name, so the rest of the page (placement, conveyor ride-out) keeps working.  Needs herbs.js (input hub) and drawer-chest.data.js.
// Classic script (not an ES module) so double-clicking the html (file://) works.
const DRAWER_SCRIPT_URL = document.currentScript?.src || location.href;
window.drawersReady = (async () => {
const THREE = await import('three');
const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
await window.herbsReady;

// ---- settings (edit freely)
const CHEST_SCALE = 0.42;   // the asset is 1.2 m wide; 0.42 -> about 50 cm on the desk
const LABELS = [["Cedarwood", "Rosewood", "Ginger", "Cinnamon"], ["Vanilla Bean", "Fir Needles"]];
const REACH = 0.07;         // fist/palm to bail distance that counts as holding it
const SNAP_SHUT = 0.15;     // released below this opening (0..1) -> it closes by itself
const _v = new THREE.Vector3();
const DATA = window.DRAWER_CHEST_DATA || {};

/* ---- shared paper texture (white background keyed out) + Post font ---- */
const paperReady = { canvas: null, onReady: [] };
{
  let font = Promise.resolve();
  try { const f = new FontFace('Post', 'url(' + new URL('Post.otf', DRAWER_SCRIPT_URL).href + ')'); document.fonts.add(f); font = f.load().catch(() => {}); } catch (e) {}
  const img = new Image();
  img.onload = async () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      const mn = Math.min(px[i], px[i + 1], px[i + 2]);
      px[i + 3] = Math.round(px[i + 3] * Math.max(0, Math.min(1, (248 - mn) / 30)));
    }
    g.putImageData(d, 0, 0);
    await font;
    paperReady.canvas = c;
    paperReady.onReady.forEach((f) => f());
  };
  if (DATA.paper) img.src = DATA.paper;
}

/* ---- drawer sound: one file holds both parts, played as a 3D sound at the drawer ----
   open = 0.00–1.95 s (wooden slide)   close = 3.10–4.25 s (slide + thump at ~3.65 s) */
let soundBuf = null;
function drawerSound(pos, closing) {
  const A = window.Audio3D; if (!A || !DATA.sound) return;
  const ctx = A.ctx;
  if (!soundBuf) soundBuf = ctx.decodeAudioData(Uint8Array.from(atob(DATA.sound), c => c.charCodeAt(0)).buffer);
  soundBuf.then(buf => {
    const [start, end] = closing ? [3.1, 4.25] : [0.0, 1.95];
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = A.panner(0.5, 1.6);
    src.buffer = buf; A.setPos(p, pos); src.connect(g).connect(p).connect(ctx.destination);
    const t0 = ctx.currentTime + (closing ? 0.0 : 0.02), dur = end - start, vol = 0.9;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.setValueAtTime(vol, t0 + dur - 0.12); g.gain.linearRampToValueAtTime(0, t0 + dur);
    src.start(t0, start, dur);
  }).catch(() => {});
}

/* =====================================================================
   createDrawerChest(options) -> { object, drawers }   (from drawer.zip; the open/close animation lives in DrawerSet below)
   Wide, low apothecary-style chest: small drawers on top, wide drawers below,
   each with a torn paper name tag and a brass bail pull.  Front = +z, origin = bottom centre, metres.
   ===================================================================== */
function createDrawerChest({
  width = 1.2, height = 0.46, depth = 0.34,           // m — big desktop/sideboard size
  layout = [                                          // rows top -> bottom: relative height + drawer labels
    { h: 0.5, labels: ["Cedarwood", "Rosewood", "Ginger", "Cinnamon"] },
    { h: 0.5, labels: ["Vanilla Bean", "Fir Needles"] },
  ],
  woodColor = "#6e3418",   // darker, aged walnut
} = {}) {
  const root = new THREE.Group(); root.name = "DrawerChest";

  /* ---- wood grain texture (warm reddish brown, like the photo) ---- */
  function woodTex(base, vertical = false) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = base; g.fillRect(0, 0, 512, 256);
    // broad colour variation
    for (let i = 0; i < 8; i++) {
      const grd = g.createLinearGradient(0, Math.random() * 256, 0, Math.random() * 256);
      grd.addColorStop(0, "rgba(0,0,0,0)"); grd.addColorStop(0.5, Math.random() < 0.5 ? "rgba(60,20,5,.12)" : "rgba(255,190,130,.08)"); grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
    }
    // fine grain lines (denser, darker for old wood)
    for (let i = 0; i < 190; i++) {
      const y = Math.random() * 256, a = 0.04 + Math.random() * 0.12;
      g.strokeStyle = `rgba(50,18,4,${a})`; g.lineWidth = 0.4 + Math.random() * 1.6;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= 512; x += 24) g.lineTo(x, y + Math.sin(x * 0.008 + i * 0.7) * 4 + Math.sin(x * 0.03) * 0.8);
      g.stroke();
    }
    // ---- vintage wear ----
    // knots
    for (let i = 0; i < 2; i++) {
      const x = Math.random() * 512, y = Math.random() * 256, r = 6 + Math.random() * 8;
      const k = g.createRadialGradient(x, y, 1, x, y, r * 2);
      k.addColorStop(0, "rgba(30,10,2,.55)"); k.addColorStop(0.5, "rgba(40,15,4,.2)"); k.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = k; g.beginPath(); g.ellipse(x, y, r * 2.4, r, 0, 0, 7); g.fill();
    }
    // fine scratches (light) and dings (dark)
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 512, y = Math.random() * 256, l = 6 + Math.random() * 40, a = (Math.random() - 0.5) * 0.8;
      g.strokeStyle = `rgba(255,215,170,${0.05 + Math.random() * 0.12})`; g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(20,8,2,${0.15 + Math.random() * 0.3})`; g.beginPath(); g.arc(Math.random() * 512, Math.random() * 256, 0.6 + Math.random() * 1.6, 0, 7); g.fill(); }
    // each box face maps the whole texture: rub the edges lighter (worn finish) with grime just inside
    const edge = (x0, y0, x1, y1, col) => { const e = g.createLinearGradient(x0, y0, x1, y1); e.addColorStop(0, col); e.addColorStop(1, "rgba(0,0,0,0)"); return e; };
    const E = 26;
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
      [0, 0, 0, E, 0, 0, 512, E], [0, 256, 0, 256 - E, 0, 256 - E, 512, E],
      [0, 0, E, 0, 0, 0, E, 256], [512, 0, 512 - E, 0, 512 - E, 0, E, 256],
    ]) {
      g.fillStyle = edge(x0, y0, x1, y1, "rgba(30,10,2,.35)"); g.fillRect(rx, ry, rw, rh);           // grime
      g.fillStyle = edge(x0, y0, x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3, "rgba(230,170,110,.35)"); g.fillRect(rx, ry, rw, rh);   // rubbed edge
    }
    // patchy faded finish
    for (let i = 0; i < 5; i++) {
      const x = Math.random() * 512, y = Math.random() * 256, r = 40 + Math.random() * 80;
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, "rgba(200,140,90,.10)"); f.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = f; g.fillRect(0, 0, 512, 256);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (vertical) { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; }
    return t;
  }
  const wood = new THREE.MeshStandardMaterial({ map: woodTex(woodColor), roughness: 0.72 });
  const woodV = new THREE.MeshStandardMaterial({ map: woodTex(woodColor, true), roughness: 0.72 });
  // every drawer front gets its own worn texture so the wear isn't repeated
  const frontMat = () => new THREE.MeshStandardMaterial({ map: woodTex("#7c3c1c"), roughness: 0.68 });
  const inner = new THREE.MeshStandardMaterial({ color: 0xb98a5e, roughness: 0.95 });
  const shadowWood = new THREE.MeshStandardMaterial({ color: 0x2a1206, roughness: 1 });
  const brass = new THREE.MeshStandardMaterial({ color: 0x7e6a48, metalness: 0.8, roughness: 0.58 });   // tarnished antique brass

  const BASE = 0.088;                                   // bracket-foot base height
  const body = new THREE.Group(); body.position.y = BASE; root.add(body);
  // every board gets softly rounded edges (R) instead of sharp box corners
  const box = (w, h, d, mat, x, y, z, parent = body, rMax = 0.006) => {
    const r = Math.max(0.0004, Math.min(rMax, Math.min(w, h, d) * 0.45));
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  };

  /* ---- carcass: thick sides/top/bottom with a face frame ---- */
  const T = 0.022, FRAME = 0.018;
  // moulded top: thick overhanging slab with a big round edge, a step, and a cove strip under it
  box(width + 0.05, 0.026, depth + 0.035, wood, 0, height + 0.013, 0.008, body, 0.011);
  box(width + 0.026, 0.01, depth + 0.02, wood, 0, height - 0.003, 0.004, body, 0.004);
  {
    const cove = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, width + 0.012, 16, 1, false, 0, Math.PI / 2), wood);
    cove.rotation.z = Math.PI / 2; cove.position.set(0, height - 0.008, depth / 2 - 0.002); cove.castShadow = true; body.add(cove);
  }
  box(width, T, depth, wood, 0, T / 2, 0);                          // bottom
  box(T, height, depth, woodV, -width / 2 + T / 2, height / 2, 0);  // sides
  box(T, height, depth, woodV, width / 2 - T / 2, height / 2, 0);
  box(width - 2 * T, height - 2 * T, 0.01, shadowWood, 0, height / 2, -depth / 2 + 0.005);   // back (dark)
  // recessed panels on both sides
  for (const e of [-1, 1]) {
    box(0.006, height * 0.7, depth * 0.72, woodV, e * (width / 2 + 0.001), height / 2, 0.01, body, 0.003);
    box(0.004, height * 0.62, depth * 0.64, frontMat(), e * (width / 2 + 0.004), height / 2, 0.01, body, 0.002);
  }
  // top face-frame rail closes the gap above the top drawers
  box(width - 2 * T, FRAME, depth - 0.012, wood, 0, height - T - FRAME / 2, 0.006);
  const innerW = width - 2 * T, innerH = height - 2 * T - FRAME;
  const totalRel = layout.reduce((s, r) => s + r.h, 0);
  const drawers = [];

  /* ---- paper name tag labels (torn paper + Post font) ---- */
  const PAPER_ASPECT = 668 / 2000;
  const labelSets = [];   // { canvas, tex, text } redrawn once the paper + font are ready
  function drawPaperLabel(L) {
    const c = L.canvas, g = c.getContext("2d"), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    if (!paperReady.canvas) return;
    g.drawImage(paperReady.canvas, 0, 0, W, H);
    let size = H * 0.56;
    const setFont = () => {
      g.font = `${size}px "Post", "Malgun Gothic", sans-serif`;
      g.letterSpacing = `${-size * 0.03}px`;   // tracking -3%
    };
    setFont();
    const mw = g.measureText(L.text).width;
    if (mw > W * 0.78) { size *= (W * 0.78) / mw; setFont(); }
    g.textAlign = "center"; g.textBaseline = "middle";
    g.save(); g.globalCompositeOperation = "multiply"; g.globalAlpha = 0.92; g.fillStyle = "#3b2412";
    g.fillText(L.text, W / 2, H * 0.5); g.restore();   // sits higher = more space underneath
    g.globalCompositeOperation = "destination-in"; g.drawImage(paperReady.canvas, 0, 0, W, H);
    g.globalCompositeOperation = "source-over"; g.letterSpacing = "0px";
    L.tex.needsUpdate = true;
  }
  function paperLabel(text, width) {
    const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = Math.round(1024 * PAPER_ASPECT);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const L = { canvas, tex, text }; labelSets.push(L); drawPaperLabel(L);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width * PAPER_ASPECT),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.35, roughness: 0.95 }));
    m.receiveShadow = true;
    return m;
  }
  paperReady.onReady.push(() => labelSets.forEach(drawPaperLabel));

  // Georgian bail pull: two round rosettes with posts, and a swan-neck bail hanging from a pivot.
  // returns { group, pivot } — rotate pivot.rotation.x (negative = swing up/out)
  const BAIL_REST = -0.06;
  function bailPull(parent, zFront, scale = 1) {
    const g = new THREE.Group(); g.position.z = zFront; g.scale.setScalar(scale); parent.add(g);
    const SP = 0.036;                                   // half distance between posts
    for (const e of [-1, 1]) {
      const ros = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.003, 24), brass);
      ros.rotation.x = Math.PI / 2; ros.position.set(e * SP, 0, 0.0015); ros.castShadow = true; g.add(ros);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0018, 8, 24), brass);
      ring.position.set(e * SP, 0, 0.003); g.add(ring);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.012, 10), brass);
      post.rotation.x = Math.PI / 2; post.position.set(e * SP, 0, 0.008); g.add(post);
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 12, 8), brass);
      nut.position.set(e * SP, 0, 0.0135); g.add(nut);
    }
    // bail pivots on the axis through both post tips
    const pivot = new THREE.Group(); pivot.position.z = 0.0135; pivot.rotation.x = BAIL_REST; g.add(pivot);
    const P = (x, y) => new THREE.Vector3(x, y, 0);
    const curve = new THREE.CatmullRomCurve3([
      P(-SP + 0.003, 0), P(-SP + 0.004, -0.008), P(-0.024, -0.017), P(-0.012, -0.024),
      P(0, -0.0255), P(0.012, -0.024), P(0.024, -0.017), P(SP - 0.004, -0.008), P(SP - 0.003, 0),
    ]);
    const bail = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.0026, 10, false), brass);
    bail.castShadow = true; pivot.add(bail);
    return { group: g, pivot };
  }
  // oval keyhole escutcheon
  const keyholeMat = new THREE.MeshStandardMaterial({ color: 0x0c0602, roughness: 1 });
  function escutcheon(parent, zFront, scale = 1) {
    const g = new THREE.Group(); g.position.z = zFront; g.scale.setScalar(scale); parent.add(g);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.0025, 28), brass);
    plate.rotation.x = Math.PI / 2; plate.scale.set(1, 1, 1.45); plate.position.z = 0.00125; g.add(plate);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0012, 6, 28), brass);
    rim.scale.set(1, 1.45, 1); rim.position.z = 0.0026; g.add(rim);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.003, 16), keyholeMat); hole.position.set(0, 0.003, 0.0027); g.add(hole);
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.0022, 0.008), keyholeMat); slot.position.set(0, -0.002, 0.0027); g.add(slot);
    return g;
  }

  let yTop = height - T - FRAME;
  layout.forEach((row, r) => {
    const rowH = innerH * (row.h / totalRel);
    const cy = yTop - rowH / 2;
    // horizontal face-frame rail under this row (except the last)
    if (r < layout.length - 1) box(innerW, FRAME, depth - 0.012, wood, 0, yTop - rowH, 0.006);
    const n = row.labels.length;
    const colW = innerW / n;
    for (let c = 0; c < n; c++) {
      const cx = -innerW / 2 + colW * (c + 0.5);
      // vertical stile between drawers
      if (c > 0) box(FRAME, rowH, depth - 0.012, woodV, -innerW / 2 + colW * c, cy, 0.006);
      const gap = 0.006;
      const dw = colW - FRAME - gap, dh = rowH - FRAME - gap, dd = depth - 0.04;
      const d = new THREE.Group(); d.position.set(cx, cy, 0); body.add(d);
      const zF = depth / 2 - 0.004;               // drawer front sits flush, slightly inset
      // front with soft bevelled edge look
      const front = frontMat();
      const frontMesh = box(dw, dh, 0.018, front, 0, 0, zF - 0.009, d); frontMesh.name = 'DrawerFront';
      box(dw - 0.01, dh - 0.01, 0.002, front, 0, 0, zF + 0.001, d);
      // cock-bead moulding: a thin rounded bead framing the drawer front (like Georgian chests)
      const BEAD = 0.0038;
      for (const [len, x, y, rotZ] of [
        [dw, 0, dh / 2 - BEAD, Math.PI / 2], [dw, 0, -dh / 2 + BEAD, Math.PI / 2],
        [dh, -dw / 2 + BEAD, 0, 0], [dh, dw / 2 - BEAD, 0, 0],
      ]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(BEAD, BEAD, len, 10), front);
        b.rotation.z = rotZ; b.position.set(x, y, zF + 0.001); b.castShadow = true; d.add(b);
      }
      // drawer box
      const bh = dh - 0.065, bz = zF - 0.018 - dd / 2;   // box sits lower so it doesn't peek through the gap
      box(dw - 0.012, 0.008, dd, inner, 0, -dh / 2 + 0.008, bz, d);
      box(0.008, bh, dd, inner, -dw / 2 + 0.01, -dh / 2 + 0.008 + bh / 2, bz, d);
      box(0.008, bh, dd, inner, dw / 2 - 0.01, -dh / 2 + 0.008 + bh / 2, bz, d);
      box(dw - 0.012, bh, 0.008, inner, 0, -dh / 2 + 0.008 + bh / 2, zF - 0.018 - dd, d);
      // hardware: frame sits a bit above centre, pull below (like the photo)
      // paper name tag stuck on a little crooked, cup pull underneath
      // one paper tag on top, one bail pull centred underneath it
      const hs = Math.min(1.3, Math.max(0.85, dw / 0.32));           // hardware scale follows drawer width
      const tag = paperLabel("- " + row.labels[c], Math.min(dw * 0.9, 0.36));
      tag.position.set((Math.random() - 0.5) * 0.006, dh * 0.19, zF + 0.0025);
      tag.rotation.z = (Math.random() - 0.5) * 0.06;
      tag.name = 'NameTag'; d.add(tag);
      const pull = bailPull(d, zF + 0.002, hs);
      pull.group.position.set(0, -dh * 0.1, zF + 0.002);
      const bails = [pull.pivot]; pull.pivot.children[0].name = 'Drawer_Knob';
      // old drawers never sit perfectly: a few mm proud and a hair crooked
      d.rotation.z = (Math.random() - 0.5) * 0.008;
      d.userData = { index: drawers.length, label: row.labels[c], travel: dd * 0.7, rest: Math.random() * 0.004, bails,
        front: frontMesh, tag, knob: pull.pivot.children[0],
        knobLocal: new THREE.Vector3(0, -dh * 0.1 - 0.02 * hs, zF + 0.002 + 0.0135 * hs),          // where a hand closes on the bail (drawer space)
        floor: { y: -dh / 2 + 0.012, z: bz, w: dw - 0.032, d: dd - 0.016, wall: bh } };           // inside of the drawer box: things lie here
      d.traverse((o) => { if (o.isMesh) o.userData.drawer = d; });
      drawers.push(d);
    }
    yTop -= rowH;
  });

  /* ---- Western details: turned bun feet, ogee plinth, fluted pilasters, dentils, carved shell ---- */
  {
    const P = (x, y) => new THREE.Vector2(x, y);
    // ogee plinth moulding (lathe-like profile swept along the front & sides via stacked rounded boxes)
    box(width + 0.04, 0.016, depth + 0.026, wood, 0, BASE - 0.008, 0.003, root, 0.007);
    box(width + 0.024, 0.014, depth + 0.016, wood, 0, BASE - 0.023, 0.003, root, 0.006);
    box(width + 0.032, 0.01, depth + 0.02, wood, 0, BASE - 0.035, 0.003, root, 0.004);
    // turned bun feet (classic English/Dutch chest feet)
    const bun = new THREE.LatheGeometry([
      P(0.001, 0), P(0.022, 0.0), P(0.03, 0.006), P(0.036, 0.016), P(0.037, 0.024), P(0.033, 0.032),
      P(0.024, 0.036), P(0.02, 0.039), P(0.026, 0.042), P(0.026, 0.046), P(0.001, 0.046),
    ], 32);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const f = new THREE.Mesh(bun, wood); f.castShadow = f.receiveShadow = true;
      f.position.set(x * (width / 2 - 0.02), 0, z * (depth / 2 - 0.02)); root.add(f);
    }

    // fluted half-columns set INTO the front edge of each side board, running full height
    // from a square base block on the bottom board to a square capital under the top
    const colY0 = 0.0, colY1 = height - 0.028;       // stops just under the dentil/top
    const CR = 0.0105;                                // fits inside the 22 mm side board
    for (const e of [-1, 1]) {
      const px = e * (width / 2 - T / 2), pz = depth / 2 - 0.002;
      const col = new THREE.Group(); col.position.set(px, 0, pz); body.add(col);
      const BLK = 0.034;                              // base & capital block height
      box(T + 0.006, BLK, 0.016, wood, 0, colY0 + BLK / 2, 0.004, col, 0.003);                 // base block
      box(T + 0.008, 0.008, 0.019, wood, 0, colY0 + BLK + 0.004, 0.004, col, 0.003);            // base cap moulding
      box(T + 0.006, BLK, 0.016, wood, 0, colY1 - BLK / 2, 0.004, col, 0.003);                 // capital block
      box(T + 0.008, 0.008, 0.019, wood, 0, colY1 - BLK - 0.004, 0.004, col, 0.003);            // capital necking
      const shaftH = colY1 - colY0 - 2 * BLK - 0.016;
      const shaftY = colY0 + BLK + 0.008 + shaftH / 2;
      // half-cylinder shaft (front half only) so it reads as part of the board, not stuck on
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(CR, CR, shaftH, 24, 1, false, -Math.PI / 2, Math.PI), wood);
      shaft.position.set(0, shaftY, 0.002); shaft.castShadow = true; col.add(shaft);
      for (let k = 0; k < 5; k++) {                   // flutes across the visible face
        const ang = (k / 4 - 0.5) * Math.PI * 0.8;
        const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, shaftH - 0.02, 6), shadowWood);
        fl.position.set(Math.sin(ang) * (CR - 0.0006), shaftY, 0.002 + Math.cos(ang) * (CR - 0.0006)); col.add(fl);
      }
    }

    // dentil moulding: a row of small blocks under the top front edge
    const DN = Math.floor((width - 2 * T - 0.03) / 0.026);   // stops short of the corner columns
    for (let i = 0; i < DN; i++) {
      const x = -((DN - 1) * 0.026) / 2 + i * 0.026;
      box(0.014, 0.012, 0.012, wood, x, height - 0.012, depth / 2 + 0.008, body, 0.002);
    }
    box(width - 2 * T - 0.012, 0.006, 0.01, wood, 0, height - 0.021, depth / 2 + 0.008, body, 0.002);

    // carved scallop shell in the centre of the plinth
    const shell = new THREE.Group(); shell.position.set(0, BASE - 0.022, depth / 2 + 0.017); root.add(shell);
    const ribs = 9;
    for (let i = 0; i < ribs; i++) {
      const a = Math.PI * (0.12 + 0.76 * (i / (ribs - 1)));
      const rib = new THREE.Mesh(new THREE.CapsuleGeometry(0.0032, 0.03, 4, 8), wood);
      rib.position.set(Math.cos(a) * 0.017, Math.sin(a) * 0.017 - 0.004, 0);
      rib.rotation.z = a - Math.PI / 2; rib.castShadow = true; shell.add(rib);
    }
    const hinge = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), wood); hinge.position.set(0, -0.005, 0.002); shell.add(hinge);
    // carved C-scrolls either side of the shell
    for (const e of [-1, 1]) {
      const sc = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0026, 8, 20, Math.PI * 1.4), wood);
      sc.position.set(e * 0.042, 0.0, 0); sc.rotation.z = e > 0 ? Math.PI * 0.8 : -Math.PI * 0.2; sc.scale.x = e; shell.add(sc);
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.0024, 0.03, 4, 8), wood);
      tail.position.set(e * 0.062, -0.004, 0); tail.rotation.z = Math.PI / 2 + e * 0.15; shell.add(tail);
    }
  }

  return { object: root, drawers, BAIL_REST };
}

function countMeshes(o) { let n = 0; o.traverse(x => { if (x.isMesh) n++; }); return n; }
// merge every plain mesh under `root` (skipping the subtrees in `skip` and the meshes in `keep`) by material, in root's space
function mergeStatic(root, skip, keep) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), victims = [];
  const walk = (o) => {
    for (const c of o.children) {
      if (skip.has(c)) continue;
      if (c.isMesh && !c.isSkinnedMesh && !c.isInstancedMesh && !keep.has(c) && !Array.isArray(c.material) && c.visible && !c.children.length) {
        const g = c.geometry, key = c.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? 'i' : 'n') + '|' + c.castShadow + c.receiveShadow;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(c);
      } else walk(c);
    }
  };
  walk(root);
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geos = list.map(m => { const g = m.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k]; return g; });
    const merged = mergeGeometries(geos, false); if (!merged) continue;
    const m = new THREE.Mesh(merged, list[0].material); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.name = 'Merged_' + (list[0].material.name || 'mat');
    root.add(m); victims.push(...list); geos.forEach(g => g.dispose());
  }
  for (const v of victims) v.removeFromParent();
}

class DrawerSet {
  /** @param root object that contains the old cabinet node "MaterialDrawer" (replaced)  @param garden HerbGarden (pinch/fist input hub) */
  constructor(root, scene, garden, { scale = CHEST_SCALE } = {}) {
    this.garden = garden; this.drawers = []; this.grabs = new Map();
    const chest = this.chest = createDrawerChest({ layout: LABELS.map(labels => ({ h: 0.5, labels })) });
    // the cabinet node: same name as the room's old cabinet, its drawers facing -z like the old one (index.html turns it to the player)
    const cab = this.cab = new THREE.Group(); cab.name = 'MaterialDrawer';
    const turn = new THREE.Group(); turn.rotation.y = Math.PI; turn.scale.setScalar(scale); turn.add(chest.object); cab.add(turn);
    const old = root.getObjectByName('MaterialDrawer');
    root.updateMatrixWorld(true);
    if (old) {                                          // stand on the old cabinet's bottom centre, then the old one goes
      const b = new THREE.Box3().setFromObject(old), at = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
      old.removeFromParent(); old.traverse(o => { o.name = o.name && o.name + '_old'; });
      root.add(cab); cab.position.copy(root.worldToLocal(at));
    } else root.add(cab);
    cab.updateMatrixWorld(true);
    this.dirL = new THREE.Vector3(0, 0, -1);            // drawers slide out along -z in cabinet space
    this.scale = scale;
    chest.drawers.forEach((g, i) => {
      const u = g.userData;
      g.name = 'Drawer' + String(i + 2).padStart(3, '0');            // Drawer002..007 (modules/flow.js maps them to L.drawers in this order)
      const slot = new THREE.Group(); slot.name = g.name + '_contents'; g.add(slot);   // whatever lives in this drawer: on its floor
      slot.position.set(0, u.floor.y, u.floor.z);
      const closedKnob = cab.worldToLocal(g.localToWorld(u.knobLocal.clone()));
      this.drawers.push({ name: g.name, label: u.label, group: g, parts: [{ o: u.front }, { o: u.knob }, { o: u.tag }], closedKnob, slot,
        travel: u.travel * scale, floor: u.floor, t: 0, bail: 0 });
    });
    garden.extras.push(this);                          // join the input hub (grab / drop / update)
    // v2 optimisation: the chest was ~220 draw calls (every board, rail, screw and label its own mesh). Merge the meshes that
    // move together and share a material: the body into one mesh per material, each drawer likewise (its front, knob and tag
    // stay separate: they are raycast / looked up by name)
    try {
      const keep = new Set(), moving = new Set(chest.drawers);
      for (const d of this.drawers) { for (const p of d.parts) p.o && keep.add(p.o); moving.add(d.slot); }
      const n0 = countMeshes(chest.object);
      mergeStatic(chest.object, moving, keep);
      for (const d of this.drawers) mergeStatic(d.group, new Set([d.slot]), keep);
      console.info('drawer chest meshes', n0, '->', countMeshes(chest.object));
    } catch (e) { console.warn('drawer merge', e); }
  }

  // the cabinet can be moved / turned after it is made (conveyor table): positions are kept in cabinet space and turned to world here
  get box() { return new THREE.Box3().setFromObject(this.cab); }
  get center() { return this.box.getCenter(new THREE.Vector3()); }
  // a point on the chest's top surface, u = -1..1 from its Cedarwood end to its Fir-Needles end (seen from the front), world space
  topPoint(u = 0) { this.chest.object.updateWorldMatrix(true, false); const p = this.chest.object.localToWorld(new THREE.Vector3(u * 0.6, 0, 0)); p.y = new THREE.Box3().setFromObject(this.chest.object).max.y; return p; }   // (the chest itself: not what stands on it)
  worldDir() { return this.dirL.clone().transformDirection(this.cab.matrixWorld); }
  knobPos(d) { return this.cab.localToWorld(d.closedKnob.clone()).addScaledVector(this.worldDir(), d.travel * d.t); }
  // a point on the floor inside drawer d (u, v in -1..1 across / along it), in world space
  floorPoint(d, u = 0, v = 0) { d.group.updateWorldMatrix(true, false); return d.group.localToWorld(new THREE.Vector3(u * d.floor.w / 2, d.floor.y, d.floor.z + v * d.floor.d / 2)); }

  // ---- called by HerbGarden (closed fist / mouse press)
  tryGrab(s) {
    let best = null, bd = Infinity;
    for (const d of this.drawers) {
      if ([...this.grabs.values()].some(g => g.d === d)) continue;
      const k = this.knobPos(d);
      const dist = s.id === 'mouse' ? this.garden.ray.ray.distanceToPoint(k) * 2 : s.hold.distanceTo(k);   // mouse: distance to the view ray
      if (dist < bd) { bd = dist; best = d; }
    }
    if (!best || bd > (s.id === 'mouse' ? 0.07 : REACH)) return false;
    this.grabs.set(s, { d: best, t0: best.t, p0: s.hold.clone() }); return true;
  }
  drop(s) {
    const g = this.grabs.get(s); this.grabs.delete(s);
    if (g) g.d.shut = g.d.t < SNAP_SHUT;
  }

  update(dt) {
    const held = new Set();
    for (const [s, g] of this.grabs) {
      g.d.t = THREE.MathUtils.clamp(g.t0 + _v.copy(s.hold).sub(g.p0).dot(this.worldDir()) / g.d.travel, 0, 1); g.d.shut = false; held.add(g.d);
    }
    const LIFT = -1.3;                                  // bail swung up and out, as if grabbed
    for (const d of this.drawers) {
      if (d.shut) d.t = Math.max(0, d.t - dt * 0.9);
      if ((d.cool = (d.cool || 0) - dt) < 0) {          // 3D sound when a drawer starts to open / reaches shut
        if (!d.isOpen && d.t > 0.04) { d.isOpen = true; d.cool = 0.5; drawerSound(this.knobPos(d), false); }
        else if (d.isOpen && d.t < 0.01) { d.isOpen = false; d.cool = 0.5; drawerSound(this.knobPos(d), true); }
      }
      const u = d.group.userData;
      d.group.position.z = u.rest + d.t * u.travel;
      // the bail lifts while the drawer is held or moving, then drops back and taps the wood
      const moving = held.has(d) || Math.abs(d.t - (d.tPrev ?? d.t)) > 1e-4; d.tPrev = d.t;
      if (moving) { d.bail += (LIFT - d.bail) * Math.min(1, dt * 14); d.drop = 0; }
      else { d.drop = (d.drop || 0) + dt; if (d.drop === dt) d.bail0 = d.bail; d.bail = d.bail0 * Math.exp(-d.drop * 6) * Math.abs(Math.cos(d.drop * 11)); }
      for (const p of u.bails) p.rotation.x = this.chest.BAIL_REST + d.bail;
    }
  }
}
window.DrawerSet = DrawerSet;
window.createDrawerChest = createDrawerChest;
})();
