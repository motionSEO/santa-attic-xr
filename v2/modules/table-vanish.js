// table-vanish.js — v2: the work tables (and everything on them) leave and arrive with the paper roll rack's effect
// (roll-vanish.js), as it is: the table burns away from the top down in ragged patches with a gold glowing edge, and golden
// glitter lifts off its surface in a slow swirl. The new table plays the same effect backwards: the glitter swirls in and
// settles while the table builds up from the floor, the gold edge running up to its top.
//
// The dissolve pass is the roll rack's shader code (own names, so it chains with it on the rack's materials). Each material
// keeps its own uniforms; a run writes the value into the materials of its table every frame, so a material can belong to
// whichever table it stands on at the time. patch() is called on the title screen (warm-up) so nothing compiles when it plays.
import * as THREE from 'three';

const NOISE = /* glsl */`
  float tvHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float tvNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(tvHash(i), tvHash(i + vec3(1,0,0)), f.x), mix(tvHash(i + vec3(0,1,0)), tvHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(tvHash(i + vec3(0,0,1)), tvHash(i + vec3(1,0,1)), f.x), mix(tvHash(i + vec3(0,1,1)), tvHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;
const GOLD = '#ffc864';
const patched = new WeakSet();

function patchMat(m) {
  if (!m || patched.has(m) || m.isShaderMaterial || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial) return;
  patched.add(m);
  const U = m.userData.tbU = { uTbV: { value: 0 }, uTbY: { value: new THREE.Vector2(0, 1) }, uTbGlow: { value: new THREE.Color(GOLD).multiplyScalar(4.0) } };
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTbP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTbP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTbP; uniform float uTbV; uniform vec2 uTbY; uniform vec3 uTbGlow;\n${NOISE}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float tbEdge = 0.0;
        if (uTbV > 0.0) {
          float h = clamp((vTbP.y - uTbY.x) / max(uTbY.y - uTbY.x, 1e-3), 0.0, 1.0);
          float n = 0.65 * tvNoise(vTbP * 42.0) + 0.35 * tvNoise(vTbP * 110.0);
          float f = 0.65 * (1.0 - h) + 0.35 * n;
          float d = f - (uTbV * 1.2 - 0.1);
          if (d < 0.0) discard;
          tbEdge = 1.0 - smoothstep(0.0, 0.055, d);
        }`)
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, uTbGlow * (0.6 + 0.8 * tbEdge), tbEdge * tbEdge);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = function () { return prevKey.call(this) + '|tableVanish'; };
  m.needsUpdate = true;
}
const mats = (o) => [].concat(o.material).filter(Boolean);
/** add the dissolve pass to every material under root (uTbV = 0 leaves them as they are). A material the room shares with
 *  things off the table is copied first for the table's meshes, so only the table dissolves. */
export function patchTableVanish(root, scene = null) {
  const roots = [].concat(root).filter(Boolean);
  if (!roots.length) return;
  // v2 perf: nothing new under the roots (they were patched ahead, on the title screen / before the table leaves): no scene walk
  let todo = false;
  for (const r of roots) r.traverse(o => { if (!todo && o.isMesh && mats(o).some(m => !patched.has(m) && !m.isShaderMaterial && !m.isPointsMaterial && !m.isLineBasicMaterial && !m.isSpriteMaterial)) todo = true; });
  if (!todo) return;
  const own = new Set(); for (const r of roots) r.traverse(o => own.add(o));
  const outside = new Set();
  let top = roots[0]; while (top.parent) top = top.parent;
  (scene || top).traverse(o => { if (o.isMesh && !own.has(o)) mats(o).forEach(m => outside.add(m)); });
  for (const r of roots) r.traverse(o => {
    if (!o.isMesh) return;
    if (mats(o).some(m => outside.has(m) && !m.isShaderMaterial)) {
      const c = [].concat(o.material).map(m => { if (!m || !outside.has(m) || m.isShaderMaterial) return m; const n = m.clone(); n.onBeforeCompile = m.onBeforeCompile; n.customProgramCacheKey = m.customProgramCacheKey; return n; });
      o.material = Array.isArray(o.material) ? c : c[0];
    }
    mats(o).forEach(patchMat);
  });
}

// the glitter (roll-vanish.js's, with a direction: out = lift off and rise, in = swirl down and settle)
const PT_VERT = /* glsl */`
  attribute vec4 aSeed; attribute float aBirth;
  uniform float uTime; uniform float uPx;
  varying float vA; varying float vTw; varying float vHot;
  void main() {
    float life = 1.4 + 1.2 * aSeed.x, age = uTime - aBirth, k = age / life;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    if (age < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
    float a = aSeed.y * 6.2832 + age * (1.5 + 2.0 * aSeed.z);
    float r = 0.015 + 0.05 * k;
    wp.xyz += vec3(cos(a) * r, (0.10 + 0.22 * aSeed.w) * age + 0.06 * age * age, sin(a) * r);
    vec4 mv = viewMatrix * wp;
    gl_Position = projectionMatrix * mv;
    float s = (0.006 + 0.008 * aSeed.z) * (1.0 - 0.5 * k);
    gl_PointSize = clamp(s * uPx * projectionMatrix[1][1] / -mv.z, 0.0, 48.0);
    vA = smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.55, 1.0, k));
    vTw = 0.55 + 0.45 * sin(uTime * (9.0 + 8.0 * aSeed.x) + aSeed.w * 30.0);
    vHot = 1.0 - smoothstep(0.0, 0.35, k);
  }`;
const PT_FRAG = /* glsl */`
  uniform vec3 uColor; varying float vA; varying float vTw; varying float vHot;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = length(c);
    float core = exp(-d * d * 9.0);
    float star = max(exp(-abs(c.x) * 14.0) * exp(-abs(c.y) * 2.4), exp(-abs(c.y) * 14.0) * exp(-abs(c.x) * 2.4));
    float a = (core + star * 0.8 * vTw) * vA * (1.0 - smoothstep(0.85, 1.0, d));
    if (a < 0.003) discard;
    vec3 col = mix(uColor, vec3(1.0, 0.97, 0.88), 0.35 + 0.5 * vHot);
    gl_FragColor = vec4(col * a * 1.6, a);
  }`;
let sharedMat = null;
const glitterMat = () => sharedMat ||= new THREE.ShaderMaterial({ uniforms: { uTime: { value: -10 }, uPx: { value: 600 }, uColor: { value: new THREE.Color(GOLD) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexShader: PT_VERT, fragmentShader: PT_FRAG });
/** v2 perf: one grain with the glitter's material, for the title-screen warm-up (its program is compiled there, not when the
 *  first table leaves) */
export function tableVanishWarmPoints() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(4), 4));
  g.setAttribute('aBirth', new THREE.BufferAttribute(new Float32Array(1), 1));
  return new THREE.Points(g, glitterMat());
}
const TAIL = 2.8;                     // the last grains drift on this long after the table has gone

/**
 * Play the effect on a table group. mode 'out': it vanishes (and is hidden at the end); 'in': it appears.
 * Returns { update(dt) → false when finished, done: Promise }.
 */
export function tableVanish(root, { renderer, scene = null, mode = 'out', duration = 2.4, count = 1400 } = {}) {
  patchTableVanish(root, scene);
  const wasVisible = root.visible; root.visible = true; root.updateMatrixWorld(true);
  const bb = new THREE.Box3(), list = [], loose = [];
  root.traverse(o => {
    if (!(o.isMesh || o.isPoints || o.isSprite) || !o.visible) return;
    let p = o.parent; while (p && p !== root) { if (!p.visible) return; p = p.parent; }
    if (o.isMesh) bb.expandByObject(o);
    const ms = o.isMesh ? mats(o) : [];
    if (ms.length && ms.every(m => m.userData.tbU)) list.push(...ms.map(m => m.userData.tbU));
    else loose.push(o);                                  // own shaders (water, glitter, ...): shown / hidden when the edge passes them
  });
  if (bb.isEmpty()) bb.setFromObject(root);
  const H = Math.max(bb.max.y - bb.min.y, 1e-3);
  for (const U of list) U.uTbY.value.set(bb.min.y, bb.max.y);
  const at = (y) => ((0.65 * (1 - THREE.MathUtils.clamp((y - bb.min.y) / H, 0, 1)) + 0.1) / 1.2);   // uTbV at which the edge passes height y
  const looseAt = loose.map(o => { const b = new THREE.Box3().setFromObject(o); return at(b.isEmpty() ? bb.max.y : (b.min.y + b.max.y) / 2) + 0.05; });

  // glitter grains on the table's surfaces, in its own space
  const verts = [], inv = root.matrixWorld.clone().invert(), tmp = new THREE.Vector3();
  root.traverse(o => {
    if (!o.isMesh || !o.visible || !o.geometry?.attributes.position) return;
    const P = o.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const step = Math.max(1, Math.floor(P.count / 300));
    for (let i = 0; i < P.count; i += step) verts.push(tmp.fromBufferAttribute(P, i).applyMatrix4(M).clone());
  });
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4), birth = new Float32Array(count), w = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const v = verts.length ? verts[(Math.random() * verts.length) | 0] : tmp.set(0, 0, 0);
    pos.set([v.x, v.y, v.z], i * 3);
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    w.copy(v).applyMatrix4(root.matrixWorld);
    const h = THREE.MathUtils.clamp((w.y - bb.min.y) / H, 0, 1), f = 0.65 * (1 - h) + 0.35 * seed[i * 4 + 3];
    birth[i] = THREE.MathUtils.clamp((f + 0.1) / 1.2, 0, 1) * duration;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aBirth', new THREE.BufferAttribute(birth, 1));
  const PU = { uTime: { value: -10 }, uPx: { value: 600 }, uColor: { value: new THREE.Color(GOLD) } };
  const pm = glitterMat().clone(); pm.uniforms = PU;                  // same program, own time
  const points = new THREE.Points(geo, pm); points.frustumCulled = false; points.renderOrder = 10; points.name = 'TableVanishGlitter';
  // the glitter hangs beside the table (same place), so it keeps drifting after the table itself is hidden
  const hold = root.parent || root;
  if (hold !== root) { points.position.copy(root.position); points.quaternion.copy(root.quaternion); points.scale.copy(root.scale); }
  hold.add(points);

  const PRE = 0.9;                                                      // 'in': the glitter gathers a moment before the table builds up
  const total = mode === 'out' ? duration + TAIL : duration + PRE, size = new THREE.Vector2();
  let t = 0, resolve; const done = new Promise(r => (resolve = r));
  const set = (v) => {
    for (const U of list) U.uTbV.value = v;
    loose.forEach((o, i) => { o.visible = v < looseAt[i]; });
  };
  set(mode === 'out' ? 0.0001 : 1);
  root.visible = mode === 'out' ? wasVisible || true : true;
  function update(dt) {
    t += dt;
    // 'in' is 'out' played backwards: the grains come down out of the air and settle onto the table as its edge reaches them
    const k = mode === 'out' ? Math.min(1, t / duration) : Math.min(1, Math.max(0, t - PRE) / duration);
    set(mode === 'out' ? Math.max(1e-4, k) : 1 - k);
    PU.uTime.value = mode === 'out' ? t : Math.max(0, total - t);
    renderer?.getDrawingBufferSize?.(size); PU.uPx.value = renderer?.xr?.isPresenting ? 900 : (size.y || 1200) * 0.5;
    if (t >= total) {
      set(0); points.removeFromParent(); geo.dispose(); pm.dispose();
      for (const o of loose) o.visible = true;
      if (mode === 'out') root.visible = false;
      resolve(); return false;
    }
    return true;
  }
  return { update, done, get t() { return t; } };
}
