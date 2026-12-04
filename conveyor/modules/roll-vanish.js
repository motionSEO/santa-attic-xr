// roll-vanish.js — the paper roll rack melts away into golden glitter once the gift is wrapped (GLSL).
//
// Two shaders:
//  1. every material of the rack gets a dissolve pass (onBeforeCompile, chained after the material's own, e.g. the wrapping
//     paper's roll shader): a 3D value-noise field mixed with height, so the rack burns away from the top down in ragged
//     patches; the fragments right at the edge glow warm gold (HDR, so it blooms a little under AgX) before they go.
//  2. a Points cloud of glitter (ShaderMaterial): each grain sits on the rack's surface and lifts off the moment the edge
//     passes it, drifting up in a slow swirl, twinkling with a four-point star glint, then fading.
// The dissolve code is added at load time (uVanish = 0 keeps the rack as it was), so the title-screen warm-up compiles the
// final programs and nothing compiles when the effect plays (Quest).
import * as THREE from 'three';

const NOISE = /* glsl */`
  float rvHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float rvNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(rvHash(i), rvHash(i + vec3(1,0,0)), f.x), mix(rvHash(i + vec3(0,1,0)), rvHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(rvHash(i + vec3(0,0,1)), rvHash(i + vec3(1,0,1)), f.x), mix(rvHash(i + vec3(0,1,1)), rvHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

export function createRollVanish(root, { renderer, camera, color = '#ffc864', count = 420 } = {}) {
  const U = {
    uVanish: { value: 0 },                    // 0 = whole rack, 1 = gone
    uVanishY: { value: new THREE.Vector2(0, 1) },  // the rack's world bottom / top
    uVanishGlow: { value: new THREE.Color(color).multiplyScalar(4.0) },
  };
  const patched = new WeakSet();

  function patch(m) {
    if (!m || patched.has(m) || m.isShaderMaterial) return;
    patched.add(m);
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRvP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRvP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vRvP; uniform float uVanish; uniform vec2 uVanishY; uniform vec3 uVanishGlow;\n${NOISE}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          float rvEdge = 0.0;
          if (uVanish > 0.0) {
            float h = clamp((vRvP.y - uVanishY.x) / max(uVanishY.y - uVanishY.x, 1e-3), 0.0, 1.0);
            float n = 0.65 * rvNoise(vRvP * 42.0) + 0.35 * rvNoise(vRvP * 110.0);
            float f = 0.65 * (1.0 - h) + 0.35 * n;
            float d = f - (uVanish * 1.2 - 0.1);
            if (d < 0.0) discard;
            rvEdge = 1.0 - smoothstep(0.0, 0.055, d);
          }`)
        .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, uVanishGlow * (0.6 + 0.8 * rvEdge), rvEdge * rvEdge);\n#include <opaque_fragment>`);
    };
    m.customProgramCacheKey = function () { return prevKey.call(this) + '|rollVanish'; };
    m.needsUpdate = true;
  }
  const patchAll = () => root.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(patch); });
  patchAll();

  // ---- glitter: grains on the rack's surface (in the rack's own space, so they ride with the table)
  root.updateMatrixWorld(true);
  const verts = [];
  const inv = root.matrixWorld.clone().invert(), tmp = new THREE.Vector3();
  root.traverse(o => {
    if (!o.isMesh || !o.visible || !o.geometry?.attributes.position) return;
    const P = o.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const step = Math.max(1, Math.floor(P.count / 400));
    for (let i = 0; i < P.count; i += step) verts.push(tmp.fromBufferAttribute(P, i).applyMatrix4(M).clone());
  });
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const v = verts.length ? verts[(Math.random() * verts.length) | 0] : new THREE.Vector3();
    pos.set([v.x, v.y, v.z], i * 3);
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aBirth', new THREE.BufferAttribute(new Float32Array(count), 1));
  const PU = { uTime: { value: -10 }, uPx: { value: 600 }, uColor: { value: new THREE.Color(color) } };
  const pmat = new THREE.ShaderMaterial({
    uniforms: PU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */`
      attribute vec4 aSeed; attribute float aBirth;
      uniform float uTime; uniform float uPx;
      varying float vA; varying float vTw; varying float vHot;
      void main() {
        float life = 1.4 + 1.2 * aSeed.x, age = uTime - aBirth, k = age / life;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        if (age < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
        float a = aSeed.y * 6.2832 + age * (1.5 + 2.0 * aSeed.z);           // a slow swirl as they rise
        float r = 0.015 + 0.05 * k;
        wp.xyz += vec3(cos(a) * r, (0.10 + 0.22 * aSeed.w) * age + 0.06 * age * age, sin(a) * r);
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
        float s = (0.006 + 0.008 * aSeed.z) * (1.0 - 0.5 * k);
        gl_PointSize = clamp(s * uPx * projectionMatrix[1][1] / -mv.z, 0.0, 48.0);
        vA = smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.55, 1.0, k));
        vTw = 0.55 + 0.45 * sin(uTime * (9.0 + 8.0 * aSeed.x) + aSeed.w * 30.0);
        vHot = 1.0 - smoothstep(0.0, 0.35, k);                               // white-hot as they leave, gold after
      }`,
    fragmentShader: /* glsl */`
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
      }`,
  });
  const points = new THREE.Points(geo, pmat);
  points.name = 'RollVanishGlitter'; points.frustumCulled = false; points.renderOrder = 10;
  root.add(points);
  // compile the glitter's program now (the title-screen warm-up skips ShaderMaterials)
  try { const s = new THREE.Scene(); s.add(points); renderer?.compile?.(s, camera); root.add(points); } catch (e) { root.add(points); }

  let run = null;
  function start({ duration = 2.4, onDone } = {}) {
    patchAll();                                  // anything added to the rack since (the shader then compiles here)
    root.visible = true; root.updateMatrixWorld(true);
    const bb = new THREE.Box3();
    root.traverse(o => { if (o.isMesh && o.visible) bb.expandByObject(o); });
    if (bb.isEmpty()) bb.setFromObject(root);
    U.uVanishY.value.set(bb.min.y, bb.max.y);
    // each grain lifts off when the dissolve edge reaches its height (same height term as the shader, the noise as jitter)
    const B = geo.attributes.aBirth, w = new THREE.Vector3(), H = Math.max(bb.max.y - bb.min.y, 1e-3);
    for (let i = 0; i < count; i++) {
      w.fromBufferAttribute(geo.attributes.position, i).applyMatrix4(root.matrixWorld);
      const h = THREE.MathUtils.clamp((w.y - bb.min.y) / H, 0, 1);
      const f = 0.65 * (1 - h) + 0.35 * seed[i * 4 + 3];
      B.array[i] = THREE.MathUtils.clamp((f + 0.1) / 1.2, 0, 1) * duration;
    }
    B.needsUpdate = true;
    run = { t: 0, duration, onDone };
  }
  const size = new THREE.Vector2();
  function update(dt) {
    if (!run) return;
    run.t += dt;
    const k = Math.min(1, run.t / run.duration);
    U.uVanish.value = k;
    PU.uTime.value = run.t;
    renderer?.getDrawingBufferSize?.(size); PU.uPx.value = (size.y || 1200) * 0.5;
    if (renderer?.xr?.isPresenting) PU.uPx.value = 900;   // per-eye height on Quest is ~1800 px
    if (k >= 1) {
      // the rack is gone; the last grains drift on a little longer
      for (const o of root.children) if (o !== points) o.visible = false;
      if (run.t > run.duration + 2.8) { const d = run.onDone; run = null; root.visible = false; d?.(); }
    }
  }
  return { start, update, get running() { return !!run; }, uniforms: U };
}
