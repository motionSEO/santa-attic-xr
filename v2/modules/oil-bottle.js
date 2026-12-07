// Ingredient bottles from the oil-bottle-pack asset (oil-bottle-pack/index.html), as a reusable module:
// a frosted glass bottle with a rounded-square ("squircle") body easing into a round neck, the contents an airbrushed
// colour shell clipped by a level plane that stays level (and sloshes a little) as the bottle moves, a cork stopper and,
// for coconut oil, a leaf floating under the surface. Powders use the same bottle with the pack's matte grain shader.
// The pack's front label is replaced by the paper name tag (modules/nametag-v2, Post font), wrapped around the body.
//
// makeOilBottle(key, { S }) -> THREE.Group, origin at the bottle's centre (like the pack), sized by S (metres per pack unit).
//   userData: base (centre -> bottom), box (local hit box), kind ('liquid' | 'powder'), setCapOpen(bool), fill (0..1)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createNameTag } from './nametag-v2/nametag.js';

// ---------------------------------------------------------------- presets (the pack's coconut + game ingredients in its style)
export const OIL_PRESETS = {
  coconut: { tag: 'Coconut Oil', A: [1.0, 0.98, 0.9], B: [1.0, 0.77, 0.38], blobs: [[1.0, 0.99, 0.94], [1.0, 0.8, 0.46], [1.0, 0.88, 0.74]], item: 'leaf' },
  benzoin: { tag: 'Benzoin', A: [1.0, 0.86, 0.6], B: [0.8, 0.45, 0.14], blobs: [[0.62, 0.28, 0.06], [0.96, 0.62, 0.26], [1.0, 0.8, 0.52]] },
  fairy:    { tag: 'Fairy Sugar', A: [1.0, 0.95, 0.98], B: [1.0, 0.8, 0.9], blobs: [[1, 0.95, 0.98], [1, 0.82, 0.9], [1, 0.9, 0.95]], powder: true },
  stardust: { tag: 'Star Dust', A: [0.88, 0.93, 1.0], B: [0.64, 0.75, 1.0], blobs: [[0.88, 0.93, 1], [0.66, 0.76, 1], [0.8, 0.86, 1]], powder: true },
  turmeric: { tag: 'Turmeric', A: [1.0, 0.84, 0.34], B: [0.9, 0.6, 0.06], blobs: [[1, 0.84, 0.34], [0.9, 0.6, 0.06], [0.96, 0.72, 0.2]], powder: true },
};
const NB = 8;

// the pack's "가벼운 모드" everywhere: real glass (transmission) re-draws the whole room into a texture every frame just for
// the bottles (it nearly doubled the draw calls and triangles), so the glass is a see-through frosted shell instead.
// ?glass in the address turns the transmission glass back on, to compare.
const LITE = !/[?&]glass\b/.test(location.search);

// ---------------------------------------------------------------- geometry (the pack's loft, unchanged)
const squareness = y => THREE.MathUtils.lerp(4.6, 2, THREE.MathUtils.smoothstep(y, 0.45, 1.0));
function loft(pts, { smooth = true, scale = 1, sy = 1, seg = 40 } = {}) {   // 40 x 44 (the pack: 96 x 90): a 10 cm bottle looks the same, ~4x fewer triangles
  let ps = pts.map(([r, y]) => new THREE.Vector2(r * scale, y * sy));
  if (smooth) ps = new THREE.SplineCurve(ps).getPoints(44);
  ps = ps.map(p => new THREE.Vector2(Math.max(p.x, 0.0005), p.y));
  const pos = [];
  for (const p of ps) {
    const e = 2 / squareness(p.y / sy);
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      pos.push(p.x * Math.sign(c) * Math.abs(c) ** e, p.y, p.x * Math.sign(s) * Math.abs(s) ** e);
    }
  }
  const row = seg + 1;
  const build = flip => {
    const ix = [];
    for (let j = 0; j < ps.length - 1; j++) for (let i = 0; i < seg; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (flip) ix.push(a, b, c, b, d, c); else ix.push(a, c, b, b, c, d);
    }
    return ix;
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(build(false));
  g.computeVertexNormals();
  const m = Math.floor(ps.length / 2) * row + Math.floor(seg / 8);
  const px = g.attributes.position.getX(m), pz = g.attributes.position.getZ(m);
  if (px * g.attributes.normal.getX(m) + pz * g.attributes.normal.getZ(m) < 0) { g.setIndex(build(true)); g.computeVertexNormals(); }
  g.rotateY(Math.PI / 2);
  return g;
}
const GLASS = [[0, -1.25], [0.62, -1.25], [0.8, -1.22], [0.88, -1.12], [0.88, -0.6], [0.88, 0.5], [0.84, 0.68], [0.66, 0.82], [0.46, 0.93], [0.35, 1.02], [0.32, 1.18], [0.38, 1.24], [0.39, 1.33], [0.34, 1.38], [0.28, 1.36]];
const OIL = [[0, -1.15], [0.6, -1.15], [0.8, -1.13], [0.84, -1.04], [0.84, 0.5], [0.8, 0.68], [0.62, 0.82], [0.43, 0.93], [0.32, 1.02], [0.29, 1.18], [0.28, 1.3]];
let _geo = null;
const geos = () => _geo || (_geo = { glass: loft(GLASS), wall: loft(GLASS, { scale: 0.93 }), oil: loft(OIL, { scale: 0.95 }) });

// ---------------------------------------------------------------- materials
function frost(mat, k, key) {     // soft grey-blue fresnel outline at the glass edge
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      `{ float fr = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${k[0].toFixed(2)}); outgoingLight = mix(outgoingLight, vec3(0.5, 0.56, 0.7), fr * ${k[1].toFixed(2)}); }\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => key + (LITE ? '-lite' : '');
  return mat;
}
function newGlass() {                                                       // the pack's glass, one per bottle (each bottle gets its own light)
  const glass = frost(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.9, ior: 1.4, roughness: 0.4, metalness: 0, specularIntensity: 0.6 }), [2.8, 0.95], 'frost');
  glass.depthWrite = false;
  // without the transmission pass (performance) the pack's own "가벼운 모드" glass (40 % opaque, same frost outline);
  // Its sheen comes from the pack's RoomEnvironment reflections (envMapIntensity 0.7), here dimmed with the room's light (below).
  // a light cool tint stands in for the frost the transmission pass would blur in (matched against ?glass in the room).
  if (LITE) { glass.transmission = 0; glass.transparent = true; glass.opacity = 0.42; glass.color.setHex(0xc8d4ea); glass.roughness = 0.3; }
  glass.userData.env = 0.7;
  return glass;
}
// the pack's reflections: a small RoomEnvironment (PMREM, made once, shared by every bottle and the snow globe)
let _env = null;
export function roomEnv(renderer) { return _env || (_env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture); }
let _mats = null;
function glassMats() {
  if (_mats) return _mats;
  const glass = frost(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.9, ior: 1.4, roughness: 0.4, metalness: 0, specularIntensity: 0.6 }), [2.8, 0.95], 'frost');
  const wall = frost(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.4, ior: 1.4, roughness: 0.22, metalness: 0 }), [2.2, 0.75], 'wall');
  for (const m of [glass, wall]) m.depthWrite = false;                         // what is inside (oil, glitter) is never hidden by its own glass
  if (LITE) { glass.transmission = 0; glass.transparent = true; glass.opacity = 0.28; }   // thin enough that the colours inside stay rich
  return (_mats = { glass, wall });
}
function corkTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#dcbc8c'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 128, y = Math.random() * 128, r = 0.4 + Math.random() * 1.2;
    g.fillStyle = Math.random() < 0.55 ? `rgba(120,80,40,${0.2 + Math.random() * 0.35})` : `rgba(255,236,200,${0.2 + Math.random() * 0.3})`;
    g.beginPath(); g.ellipse(x, y, r * 1.5, r, Math.random() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let _cork = null;
const corkParts = () => _cork || (_cork = {
  geo: new THREE.LatheGeometry([[0, -0.38], [0.24, -0.38], [0.27, -0.1], [0.3, 0.1], [0.31, 0.14], [0.41, 0.16], [0.43, 0.22], [0.43, 0.36], [0.39, 0.4], [0, 0.4]].map(([r, y]) => new THREE.Vector2(r, y)), 32),
  map: corkTexture(),
});

function oilMaterial(P, plane, side = THREE.DoubleSide, shared = null) {
  const rng = (seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; })(P.tag.length * 977 + P.tag.charCodeAt(0));
  const U = shared || {
    uA: { value: new THREE.Vector3().fromArray(P.A) }, uB: { value: new THREE.Vector3().fromArray(P.B) },
    uBlob: { value: Array.from({ length: NB }, (_, i) => { const a = i < 6 ? (rng() - 0.5) * 2.8 : rng() * Math.PI * 2; return new THREE.Vector4(Math.sin(a) * 0.72, -1.05 + rng() * 1.5, Math.cos(a) * 0.72, 0.4 + rng() * 0.22); }) },
    uBC: { value: Array.from({ length: NB }, (_, i) => new THREE.Vector3().fromArray(P.blobs[i % 3])) },
    uPlane: { value: new THREE.Vector4(0, 1, 0, 0) },   // world-space level plane (normal, constant); the shader works in pack units
    uS: { value: 1 },
    uPowder: { value: P.powder ? 1 : 0 },
  };
  const m = new THREE.MeshBasicMaterial({ side, toneMapped: false, depthWrite: false });
  m.clippingPlanes = [plane];
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', 'varying vec3 vLocal; varying vec3 vW;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLocal; varying vec3 vW; uniform vec4 uPlane; uniform float uPowder; uniform float uS;
uniform vec3 uA; uniform vec3 uB; uniform vec4 uBlob[${NB}]; uniform vec3 uBC[${NB}];
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 oilCol(vec3 p) {
  float t = clamp((p.y + 1.15) / 2.4, 0.0, 1.0);
  vec3 col = mix(uB, uA, t);
  float dist = (uPlane.w - dot(uPlane.xyz, vW)) / uS;                // depth below the surface, in pack units
  if (uPowder > 0.5) {
    float g1 = h21(floor(p.xz * 48.0) + floor(p.y * 48.0) * 29.0);
    float g2 = h21(floor(p.xz * 130.0) + floor(p.y * 130.0) * 41.0);
    col *= 0.9 + 0.12 * g1 + 0.06 * g2;
    col = mix(col, vec3(1.0, 0.97, 0.95), step(0.985, g2) * 0.5);
    col = mix(col, vec3(1.0, 0.95, 0.93), (1.0 - smoothstep(0.0, 0.07, dist)) * 0.3);
    return pow(clamp(col, 0.0, 1.0), vec3(2.2));
  }
  for (int i = 0; i < ${NB}; i++) {
    vec3 d = p - uBlob[i].xyz;
    float w = exp(-dot(d, d) / (uBlob[i].w * uBlob[i].w));
    col = mix(col, uBC[i], clamp(w * 0.9, 0.0, 1.0));
  }
  col = mix(col, vec3(1.0, 0.99, 0.92), (1.0 - smoothstep(0.0, 0.09, dist)) * 0.6);
  float n = h21(floor(p.xz * 150.0) + floor(p.y * 150.0) * 37.0);
  col += (n - 0.5) * 0.04;
  return pow(clamp(col, 0.0, 1.0), vec3(2.2));
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = oilCol(vLocal);');
  };
  m.customProgramCacheKey = () => 'oil-bottle-contents';
  m.userData.U = U;
  return m;
}

// ---------------------------------------------------------------- the floating leaf (coconut)
function leafGeometry(len, wid) {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.bezierCurveTo(wid, len * 0.2, wid * 0.9, len * 0.75, 0, len);
  sh.bezierCurveTo(-wid * 0.9, len * 0.75, -wid, len * 0.2, 0, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1, curveSegments: 14 });
  g.translate(0, -len / 2, -0.006);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 0.35 * p.getY(i) * p.getY(i));
  g.rotateX(Math.PI / 2); g.computeVertexNormals();
  return g;
}
const ITEMS = {
  leaf: () => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(leafGeometry(0.95, 0.24), new THREE.MeshLambertMaterial({ color: 0x35a853, side: THREE.DoubleSide })));
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.86), new THREE.MeshLambertMaterial({ color: 0x1f7a3a }));
    rib.position.y = 0.004; g.add(rib);
    return g;
  },
};

// ---------------------------------------------------------------- name tag wrapped round the body
// the tag's flat plane is bent onto the squircle cross-section of the body: x along the tag = arc length round the
// glass from the front (+z), so it hugs the flat front and curls round onto both sides.
function wrapOnBody(tag, rOut, yCentre) {
  const e = 2 / 4.6, N = 400, pts = [], arc = [0];
  for (let i = 0; i <= N; i++) {                                              // front (+z) to the back (-z) going round +x
    const th = (i / N) * Math.PI, s = Math.sin(th), c = Math.cos(th);
    pts.push([rOut * Math.sign(s) * Math.abs(s) ** e, rOut * Math.sign(c) * Math.abs(c) ** e]);
    if (i) arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const at = d => {                                                           // point at arc length d >= 0
    let i = 1; while (i < N && arc[i] < d) i++;
    const k = (d - arc[i - 1]) / Math.max(arc[i] - arc[i - 1], 1e-9), a = pts[i - 1], b = pts[i];
    const x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k;
    return [x, z];
  };
  const p = tag.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), [px, pz] = at(Math.abs(x)), sx = Math.sign(x) || 1;
    p.setXYZ(i, px * sx, y + yCentre, pz);
  }
  p.needsUpdate = true; tag.geometry.computeVertexNormals(); tag.geometry.computeBoundingSphere(); tag.geometry.computeBoundingBox();
}

// ---------------------------------------------------------------- the room's light, shone on from outside
// The asset's own shaders stay as they are. Each bottle measures the light that reaches its spot in the room (the scene's
// ambient / hemisphere light + the nearby lamps, with their colour, falloff and direction, the same way three.js lights
// a surface) and that light is laid over the finished colour of its contents, glass outline and name tag, like a lamp
// shining on it. So it is warm and dim where the room is, and brighter on the side that faces a lamp.
let _lights = null, _lightsAt = 0;
const _lp = new THREE.Vector3(), _ld = new THREE.Vector3(), _lt = new THREE.Vector3(), _lc = new THREE.Color(), _dirSum = new THREE.Vector3();
function sceneLights(scene) {
  const now = performance.now();
  if (!_lights || now - _lightsAt > 2000) { _lights = []; scene.traverse(o => { if (o.isLight) _lights.push(o); }); _lightsAt = now; }
  return _lights;
}
const shown = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
function roomLightAt(scene, p, U) {
  const amb = U.uRoomAmb.value.setRGB(0, 0, 0), key = U.uRoomKey.value.setRGB(0, 0, 0); _dirSum.set(0, 0, 0);
  let keyW = 0;
  for (const l of sceneLights(scene)) {
    if (!shown(l) || !l.intensity) continue;
    if (l.isAmbientLight) { amb.add(_lc.copy(l.color).multiplyScalar(l.intensity)); continue; }
    if (l.isHemisphereLight) { amb.add(_lc.copy(l.color).lerp(l.groundColor, 0.4).multiplyScalar(l.intensity)); continue; }
    let att = 1;
    if (l.isDirectionalLight) { _ld.copy(l.getWorldPosition(_lp)).sub(l.target.getWorldPosition(_lt)).normalize(); }
    else if (l.isPointLight || l.isSpotLight) {
      _ld.copy(l.getWorldPosition(_lp)).sub(p); const d = _ld.length(); _ld.divideScalar(d || 1);
      if (l.distance > 0) att = Math.pow(THREE.MathUtils.clamp(1 - Math.pow(d / l.distance, 4), 0, 1), 2);
      att /= Math.max(Math.pow(d, l.decay), 0.01);
      if (l.isSpotLight) {
        const sd = l.getWorldPosition(_lt).sub(l.target.getWorldPosition(_lp)).normalize();   // target -> lamp
        att *= THREE.MathUtils.smoothstep(_ld.dot(sd), Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));   // inside the cone
      }
    } else continue;
    if (att <= 0) continue;
    _lc.copy(l.color).multiplyScalar(l.intensity * att); key.add(_lc);
    const w = _lc.r + _lc.g + _lc.b; _dirSum.addScaledVector(_ld, w); keyW += w;
  }
  // lamps on opposite sides don't share one direction: the part of their light that cancels out lights the bottle evenly
  const focus = keyW > 0 ? Math.min(_dirSum.length() / keyW, 1) : 0;
  amb.add(_lc.copy(key).multiplyScalar(0.5 * (1 - focus)));
  key.multiplyScalar(focus);
  U.uRoomDir.value.copy(_dirSum).normalize();
  amb.multiplyScalar(1 / Math.PI); key.multiplyScalar(1 / Math.PI);          // three.js: Lambert diffuse = albedo x light / pi
}
const roomUniforms = () => ({ uRoomAmb: { value: new THREE.Color(1, 1, 1) }, uRoomKey: { value: new THREE.Color(0, 0, 0) }, uRoomDir: { value: new THREE.Vector3(0, 1, 0) } });
// add the light on top of a material's own shader (whatever its onBeforeCompile already does, it still does)
function roomLit(mat, U, onlyRim = false) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoomN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoomN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoomN; uniform vec3 uRoomAmb; uniform vec3 uRoomKey; uniform vec3 uRoomDir;\nvec3 roomLight() { return uRoomAmb + uRoomKey * max(dot(normalize(vRoomN), uRoomDir), 0.0); }');
    if (onlyRim) sh.fragmentShader = sh.fragmentShader.replace('vec3(0.5, 0.56, 0.7)', 'vec3(0.5, 0.56, 0.7) * roomLight()');   // the glass itself is already lit by the room
    else sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= roomLight();\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => prevKey() + '|room' + (onlyRim ? 'R' : '');
  return mat;
}

// ---------------------------------------------------------------- the bottle
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _n = new THREE.Vector3();
export function makeOilBottle(key = 'coconut', { S = 0.056, fill = 0.85, tag = true } = {}) {
  const P = OIL_PRESETS[key] || OIL_PRESETS.coconut, G = geos(), M = glassMats();
  const g = new THREE.Group(); g.name = 'Bottle_' + key;
  const inner = new THREE.Group(); inner.scale.setScalar(S); g.add(inner);    // the pack's units inside, metres outside

  // contents first (drawn under the glass)
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  // the shell's far (inside) wall first, then its near wall: one double-sided draw without depth writes let whichever
  // triangle came later win, which showed as a saw-tooth of light and dark once the bottle was tipped (pouring)
  const oilMat = oilMaterial(P, plane, THREE.FrontSide), oil = new THREE.Mesh(G.oil, oilMat); oil.name = 'BottleContents';
  const backMat = oilMaterial(P, plane, THREE.BackSide, oilMat.userData.U), back = new THREE.Mesh(G.oil, backMat); back.name = 'BottleContentsBack';
  back.renderOrder = 0.5; oil.renderOrder = 0.6; inner.add(back, oil);        // after the room (0), before the leaf inside (1)
  const RU = roomUniforms();                                                  // this bottle's share of the room's light
  for (const m of [oilMat, backMat]) { roomLit(m, RU); m.toneMapped = true; }   // and the room's colour grading (AgX), like everything around it
  const glassMat = roomLit(newGlass(), RU, true);
  const glass = new THREE.Mesh(G.glass, glassMat); glass.name = 'BottleGlass'; inner.add(glass);
  if (!LITE) { const wall = new THREE.Mesh(G.wall, M.wall); wall.name = 'BottleWall'; inner.add(wall); }

  // the level plane: horizontal through the fill height, tipped by a damped slosh as the bottle is moved
  const st = { t: performance.now(), sx: 0, sz: 0, vx: 0, vz: 0, prev: null, pv: new THREE.Vector3(), item: null };
  const lvl = -1.15 + fill * 1.95;
  back.onBeforeRender = (renderer, scene) => {                               // drawn first: sets the level for both walls
    const now = performance.now(), dt = Math.min((now - st.t) / 1000, 0.05);
    g.matrixWorld.decompose(_p, _q, _s);
    if (dt > 0.001) {                                                         // once per frame (XR renders twice)
      st.t = now;
      roomLightAt(scene, _p, RU);
      if (!glassMat.envMap) { glassMat.envMap = roomEnv(renderer); glassMat.needsUpdate = true; }
      const a = RU.uRoomAmb.value, k = RU.uRoomKey.value;                    // the reflections only as bright as the room around it
      glassMat.envMapIntensity = glassMat.userData.env * (0.2126 * (a.r + 0.5 * k.r) + 0.7152 * (a.g + 0.5 * k.g) + 0.0722 * (a.b + 0.5 * k.b));
      if (st.prev) {
        const vel = _n.copy(_p).sub(st.prev).divideScalar(dt), ax = (vel.x - st.pv.x) / dt, az = (vel.z - st.pv.z) / dt; st.pv.copy(vel);
        const kS = P.powder ? 260 : 90, cS = P.powder ? 24 : 3.2, gS = (P.powder ? 0.015 : 0.05) / S;
        st.vx += (-kS * st.sx - cS * st.vx + THREE.MathUtils.clamp(ax, -3, 3) * gS) * dt;
        st.vz += (-kS * st.sz - cS * st.vz + THREE.MathUtils.clamp(az, -3, 3) * gS) * dt;
        st.sx = THREE.MathUtils.clamp(st.sx + st.vx * dt, -0.7, 0.7); st.sz = THREE.MathUtils.clamp(st.sz + st.vz * dt, -0.7, 0.7);
      }
      st.prev = (st.prev || new THREE.Vector3()).copy(_p);
    }
    const sc = _s.y, N = _n.set(st.sx, 1, st.sz).normalize(), y0 = _p.y + lvl * S * sc;
    const c = N.x * _p.x + N.y * y0 + N.z * _p.z;
    plane.normal.copy(N).negate(); plane.constant = c;
    const U = oilMat.userData.U; U.uPlane.value.set(N.x, N.y, N.z, c); U.uS.value = S * sc;
    // the conveyor clips whole tables at the walls (modules/conveyor.js): keep our level plane on top of theirs
    for (const m of [oilMat, backMat]) if (!m.clippingPlanes.includes(plane)) { m.clippingPlanes = [...m.clippingPlanes, plane]; m.needsUpdate = true; }
    if (!renderer.localClippingEnabled) renderer.localClippingEnabled = true;
    if (st.item) {                                                            // the leaf drifts just under the surface
      const t = now / 1000; st.item.position.set(Math.sin(t * 0.4) * 0.18, lvl - 0.2 + Math.sin(t * 1.7) * 0.02, Math.cos(t * 0.33) * 0.14);
      st.item.rotation.y = t * 0.15;
    }
  };
  if (P.item && ITEMS[P.item]) { const it = st.item = ITEMS[P.item](); it.name = 'BottleItem'; it.traverse(o => { o.renderOrder = 1; o.raycast = () => {}; }); inner.add(it); }

  // cork stopper: in the neck; pops up and away when the bottle is opened (picked up), back in when it is put home
  const CK = corkParts();
  const cork = new THREE.Mesh(CK.geo, new THREE.MeshLambertMaterial({ map: CK.map, transparent: true }));
  cork.name = 'BottleCork'; cork.position.set(0, 1.3, 0); inner.add(cork);
  const cap = { open: false, k: 0, t: performance.now() };
  cork.onBeforeRender = () => {
    const now = performance.now(), dt = Math.min((now - cap.t) / 1000, 0.05); cap.t = now;
    cap.k += ((cap.open ? 1 : 0) - cap.k) * (1 - Math.exp(-7 * dt));
    const k = cap.k; cork.position.set(k * 0.5, 1.3 + Math.sin(Math.min(k, 1) * Math.PI * 0.75) * 0.9, 0); cork.rotation.z = -k * 1.2;
    cork.material.opacity = 1 - THREE.MathUtils.smoothstep(k, 0.55, 0.95);
    cork.visible = cork.material.opacity > 0.02;
  };
  g.userData.setCapOpen = (on) => { cap.open = !!on; if (on) cork.visible = true; };

  // name tag (Post font) wrapped round the body, below the shoulder
  if (tag) createNameTag({ text: P.tag, width: 2.35, color: '#3b2412' }).then(t => {   // width in pack units (~13 cm round the glass)
    t.name = 'BottleNameTag'; wrapOnBody(t, 0.885, -0.34);
    t.material.side = THREE.FrontSide; roomLit(t.material, RU); t.renderOrder = 2; inner.add(t);
  }).catch(e => console.warn('bottle name tag', e));

  const top = 1.7, bot = -1.25, wid = 0.88;
  g.userData.base = -bot * S;
  g.userData.box = new THREE.Box3(new THREE.Vector3(-wid * S, bot * S, -wid * S), new THREE.Vector3(wid * S, top * S, wid * S));
  g.userData.kind = P.powder ? 'powder' : 'liquid';
  g.userData.fill = fill;
  return g;
}
