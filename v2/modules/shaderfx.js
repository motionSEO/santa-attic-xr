// shaderfx.js — every moving effect of the game drawn by the GPU (GLSL), so the CPU only touches a particle when it is born.
//
//   GpuParticles     sparks / glow / bubbles / droplets / dust. One draw call; each particle's whole flight (drag, gravity,
//                    swirl, size and fade over its life) is computed in the vertex shader from its birth values.
//   GlitterPoints    twinkling glitter in the bottles (the twinkle used to be a CPU loop over every point each frame)
//   SnowPoints       snow outside the window (was a CPU loop over ~3000 points each frame), falling + swaying in the shader
//   EmberPoints      fireplace embers rising and cooling, all in the shader
//   flameShader()    fireplace flame tongues: noise wobble + hot core gradient + flicker (onBeforeCompile on its basic material)
//   candleFlicker()  candle flames of the vanity: each flame flickers on its own beat (onBeforeCompile)
//   WaterMaterial    the basin water: rippling normals, fake depth, warm room reflection, caustics, splash rings, the bath bomb's
//                    colour spreading (swirling, noise-edged), bubbly foam that pops, glitter in the dye
//   dissolveMaterial() the bath bomb melts away from the water line up: noisy erosion with a glowing, fizzing edge
//
// Quest: no extra render passes, no full-screen layers; per-pixel noise only on the small water rectangle (a few value-noise
// taps + one 3x3 cell loop for the foam), particles are small additive points.
import * as THREE from 'three';

export const SFX_TIME = { value: 0 };          // one clock for every shader here (seconds)
export function tickShaderFX(t) { SFX_TIME.value = t; }

const NOISE = /* glsl */`
float sfxHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sfxHash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float sfxNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfxHash(i), sfxHash(i + vec2(1.0, 0.0)), f.x), mix(sfxHash(i + vec2(0.0, 1.0)), sfxHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float sfxFbm(vec2 p) { return sfxNoise(p) * 0.55 + sfxNoise(p * 2.03 + 1.7) * 0.3 + sfxNoise(p * 4.01 + 3.1) * 0.15; }
float sfxNoise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sfxHash3(i), sfxHash3(i + vec3(1,0,0)), f.x), mix(sfxHash3(i + vec3(0,1,0)), sfxHash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sfxHash3(i + vec3(0,0,1)), sfxHash3(i + vec3(1,0,1)), f.x), mix(sfxHash3(i + vec3(0,1,1)), sfxHash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;

// point size like three's PointsMaterial: size * (scale / -z), scale = half the drawing height
function sizeScale(mat) {
  const v = new THREE.Vector2();
  return (renderer) => { renderer.getSize(v); mat.uniforms.uScale.value = v.y * 0.5 * renderer.getPixelRatio(); };
}

// ============================================================================ particles
// kind: 0 glow (soft dot, hot core) · 1 spark (4-point star that twinkles) · 2 bubble (thin ring + highlight, wobbles up)
//       3 drop (water droplet: bright rim, stretched a little) · 4 dust (soft, slow, fades early)
export const KIND = { glow: 0, spark: 1, bubble: 2, drop: 3, dust: 4 };
const P_VERT = /* glsl */`
uniform float uTime, uScale, uSize;
attribute vec3 aVel, aCol;
attribute vec4 aLife;      // birth, life, gravity, kind
attribute vec2 aSeed;      // size factor, random
varying vec3 vCol; varying float vA, vKind, vRnd, vT, vStr; varying vec2 vDir;
void main() {
  float age = uTime - aLife.x, T = age / aLife.y;
  if (T < 0.0 || T > 1.0 || aLife.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float kind = aLife.w;
  float k = kind > 1.5 && kind < 2.5 ? 2.2 : 1.1;                 // drag: bubbles slow down fast
  float d = (1.0 - exp(-k * age)) / k;
  vec3 p = position + aVel * d;
  p.y -= 0.5 * aLife.z * age * age;
  // a little curl so they don't fly in straight lines (bubbles wobble, dust drifts)
  float sw = kind > 1.5 && kind < 2.5 ? 0.006 : kind > 3.5 ? 0.012 : 0.003;
  p.x += sin(age * 7.0 + aSeed.y * 40.0) * sw * T; p.z += cos(age * 6.0 + aSeed.y * 31.0) * sw * T;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // motion streak: the on-screen direction it is moving in (sparks and droplets are drawn stretched along it)
  vec3 vel = aVel * exp(-k * age) - vec3(0.0, aLife.z * age, 0.0);
  vec4 c2 = projectionMatrix * modelViewMatrix * vec4(p + vel * 0.03, 1.0);
  vec2 sd = (c2.xy / c2.w - gl_Position.xy / gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  float sl = length(sd);
  vDir = sl > 1e-5 ? sd / sl : vec2(1.0, 0.0);
  vStr = kind > 2.5 && kind < 3.5 ? clamp(sl * 60.0, 0.0, 1.0) : 0.0;
  float s = uSize * aSeed.x;
  if (kind < 0.5) s *= mix(1.0, 0.35, T);                          // glow: shrinks as it cools
  else if (kind < 1.5) s *= 1.6 * (smoothstep(0.0, 0.08, T)) * mix(1.0, 0.2, T);   // spark: pops then shrinks
  else if (kind < 2.5) s *= 0.7 + 0.6 * smoothstep(0.0, 0.5, T);    // bubble: swells
  else if (kind < 3.5) s *= mix(0.9, 0.5, T);
  else s *= 1.3;
  gl_PointSize = max(1.0, s * uScale / -mv.z);
  vA = smoothstep(0.0, 0.06, T) * (1.0 - smoothstep(kind > 3.5 ? 0.4 : 0.6, 1.0, T));
  vA *= smoothstep(0.07, 0.18, -mv.z);                               // never a big blob right in front of the eyes
  vCol = aCol; vKind = kind; vRnd = aSeed.y; vT = T;
}`;
const P_FRAG = /* glsl */`
uniform float uTime;
varying vec3 vCol; varying float vA, vKind, vRnd, vT, vStr; varying vec2 vDir;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; q.y = -q.y;
  // stretch along the motion: squeeze across it so the shape becomes a streak inside the point sprite
  vec2 dq = vec2(dot(q, vDir), dot(q, vec2(-vDir.y, vDir.x)) * (1.0 + vStr * 2.2));
  q = mix(q, dq, step(0.01, vStr));
  float r = length(q);
  if (r > 1.0) discard;
  float a; vec3 c = vCol;
  // colour over life: born white-hot, settles into its colour, dims a little at the end
  c = mix(vec3(1.0), c, smoothstep(0.0, vKind > 1.5 && vKind < 3.5 ? 0.01 : 0.22, vT)) * mix(1.0, 0.75, vT * vT);
  vec3 iri = 0.75 + 0.35 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + vRnd + uTime * 0.4 + r * 0.6));   // thin-film rainbow shimmer
  if (vKind < 0.5) {                                   // glow
    a = exp(-r * r * 4.0) + exp(-r * r * 1.2) * 0.18; c = mix(c, vec3(1.0), exp(-r * r * 18.0) * 0.6);
  } else if (vKind < 1.5) {                            // spark: rotated star + core, twinkling
    float an = vRnd * 6.283 + uTime * (1.0 + vRnd);
    vec2 w = mat2(cos(an), -sin(an), sin(an), cos(an)) * q;
    float star = max(exp(-abs(w.x) * 14.0) * (1.0 - abs(w.y)), exp(-abs(w.y) * 14.0) * (1.0 - abs(w.x)));
    float tw = 0.6 + 0.4 * sin(uTime * 18.0 + vRnd * 50.0);
    a = (star * tw * (1.0 - vStr * 0.7) + exp(-r * r * 9.0) + exp(-r * r * 2.2) * 0.25);
    c = mix(c * mix(vec3(1.0), iri, 0.35), vec3(1.0), exp(-r * r * 14.0));
  } else if (vKind < 2.5) {                            // bubble: rim + specular dot, see-through middle
    float rim = smoothstep(0.62, 0.86, r) * (1.0 - smoothstep(0.86, 1.0, r));
    float hi = exp(-dot(q - vec2(-0.35, 0.35), q - vec2(-0.35, 0.35)) * 40.0);
    a = rim * 0.9 + hi + 0.06; c = mix(c * mix(vec3(1.0), iri, rim * 0.6), vec3(1.0), 0.5 * hi + 0.25);
    a *= 1.0 + 1.5 * smoothstep(0.9, 1.0, vT);         // flash as it pops
  } else if (vKind < 3.5) {                            // droplet
    a = smoothstep(1.0, 0.55, r) * 0.55 + smoothstep(0.55, 0.8, r) * (1.0 - smoothstep(0.8, 1.0, r)) * 0.6;
    a += exp(-dot(q - vec2(-0.3, 0.3), q - vec2(-0.3, 0.3)) * 30.0);
  } else {                                             // dust
    a = exp(-r * r * 3.0) * 0.6;
  }
  gl_FragColor = vec4(c, a * vA);
}`;

export class GpuParticles {
  constructor(scene, n = 1500) {
    this.n = n; this.i = 0; this.lo = Infinity; this.hi = -1;
    const g = this.geo = new THREE.BufferGeometry();
    const add = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = add('position', 3); this.aVel = add('aVel', 3); this.aCol = add('aCol', 3); this.aLife = add('aLife', 4); this.aSeed = add('aSeed', 2);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: SFX_TIME, uScale: { value: 400 }, uSize: { value: 0.016 } },
      vertexShader: P_VERT, fragmentShader: P_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    this.points = new THREE.Points(g, this.mat); this.points.name = 'GpuParticles';
    this.points.frustumCulled = false; this.points.renderOrder = 5; this.points.raycast = () => {};
    this.points.onBeforeRender = sizeScale(this.mat);
    scene.add(this.points);
    this._c = new THREE.Color();
  }
  // same options as the old CPU particles, plus kind ('glow' | 'spark' | 'bubble' | 'drop' | 'dust') and size (x)
  emit(p, { color = '#ffe28a', count = 20, speed = 0.3, gravity = 0, life = 0.8, dir = null, spread = 1, kind = 'glow', size = 1 } = {}) {
    const c = this._c.set(color), t = SFX_TIME.value, kd = KIND[kind] ?? 0;
    for (let j = 0; j < count; j++) {
      const k = this.i = (this.i + 1) % this.n;
      this.lo = Math.min(this.lo, k); this.hi = Math.max(this.hi, k);
      let vx = (Math.random() - 0.5) * 2, vy = (Math.random() - 0.5) * 2, vz = (Math.random() - 0.5) * 2;
      if (dir) { vx = dir.x + vx * 0.3 * spread; vy = dir.y + vy * 0.3 * spread; vz = dir.z + vz * 0.3 * spread; }
      const s = speed * (0.4 + Math.random() * 0.6);
      this.aPos.array.set([p.x, p.y, p.z], k * 3);
      this.aVel.array.set([vx * s, vy * s, vz * s], k * 3);
      const br = 0.85 + Math.random() * 0.3, wh = Math.random() * 0.15;   // each one a slightly different shade
      this.aCol.array.set([(c.r * br) * (1 - wh) + wh, (c.g * br) * (1 - wh) + wh, (c.b * br) * (1 - wh) + wh], k * 3);
      this.aLife.array.set([t, life * (0.6 + Math.random() * 0.5), gravity, kd], k * 4);
      this.aSeed.array.set([size * (0.6 + Math.random() * 0.8), Math.random()], k * 2);
    }
  }
  // upload only what was written since last frame (one range; a wrap-around uploads it all)
  update() {
    if (this.hi < 0) return;
    for (const [a, n] of [[this.aPos, 3], [this.aVel, 3], [this.aCol, 3], [this.aLife, 4], [this.aSeed, 2]]) {
      a.clearUpdateRanges(); a.addUpdateRange(this.lo * n, (this.hi - this.lo + 1) * n); a.needsUpdate = true;
    }
    this.lo = Infinity; this.hi = -1;
  }
}

// ============================================================================ bottle glitter
const G_VERT = /* glsl */`
uniform float uTime, uScale, uSize;
attribute vec2 aTw;        // phase, speed
varying float vK, vR;
void main() {
  float k = pow(max(0.0, sin(uTime * aTw.y + aTw.x)), 6.0) * 1.6 + 0.08;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uSize * (0.6 + 0.7 * k) * uScale / -mv.z);
  vK = k; vR = aTw.x;
}`;
const G_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uTime;
varying float vK, vR;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float an = vR + uTime * 0.6; vec2 w = mat2(cos(an), -sin(an), sin(an), cos(an)) * q;
  float star = max(exp(-abs(w.x) * 16.0) * (1.0 - abs(w.y)), exp(-abs(w.y) * 16.0) * (1.0 - abs(w.x)));
  float a = exp(-r2 * 7.0) + star * smoothstep(0.5, 1.4, vK);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), exp(-r2 * 20.0) * 0.5) * vK, a);
}`;
export function glitterPoints(positions, color, size = 0.008) {
  const N = positions.length / 3, tw = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { tw[i * 2] = Math.random() * 6.283; tw[i * 2 + 1] = 1.5 + Math.random() * 3.5; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geo.setAttribute('aTw', new THREE.BufferAttribute(tw, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SFX_TIME, uScale: { value: 400 }, uSize: { value: size }, uColor: { value: new THREE.Color(color) } },
    vertexShader: G_VERT, fragmentShader: G_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
  });
  mat.userData.warmShare = true;
  const pts = new THREE.Points(geo, mat); pts.onBeforeRender = sizeScale(mat);
  return pts;
}

// ============================================================================ snow outside the window
// falls at its own speed, wraps from the bottom of its box to the top, sways sideways; fogged like the rest of the outside
const S_VERT = /* glsl */`
uniform float uTime, uScale, uSize; uniform vec2 uY;   // y range
attribute vec2 aSnow;      // fall speed, index
#include <common>
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float h = uY.y - uY.x;
  p.y = uY.x + mod(position.y - uY.x - aSnow.x * uTime, h);
  p.x += sin(uTime * 0.8 + aSnow.y) * 0.15;
  p.z += cos(uTime * 0.53 + aSnow.y * 1.7) * 0.05;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = uSize * uScale / -mvPosition.z;
  #include <fog_vertex>
}`;
const S_FRAG = /* glsl */`
uniform vec3 diffuse; uniform float opacity;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = (1.0 - r2) * (1.0 - r2);
  gl_FragColor = vec4(diffuse, a * opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
export function snowPoints(positions, speeds, yRange, { color = 0x9fb0d8, size = 0.03, opacity = 0.8 } = {}) {
  const N = positions.length / 3, a = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { a[i * 2] = speeds[i]; a[i * 2 + 1] = i; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geo.setAttribute('aSnow', new THREE.BufferAttribute(a, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uSize: { value: size }, uY: { value: new THREE.Vector2(...yRange) },
      diffuse: { value: new THREE.Color(color) }, opacity: { value: opacity } }]),
    vertexShader: S_VERT, fragmentShader: S_FRAG, transparent: true, depthWrite: false, fog: true
  });
  mat.uniforms.uTime = SFX_TIME;
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.onBeforeRender = sizeScale(mat);
  return pts;
}

// ============================================================================ fireplace embers
const E_VERT = /* glsl */`
uniform float uTime, uScale, uSize; uniform vec3 uBase;
attribute vec3 aEmb;       // seed x, seed z, seed
varying float vT, vS;
void main() {
  float s = aEmb.z, sp = 0.3 + 0.25 * fract(s * 7.13);
  float T = fract(uTime * sp + s);
  vec3 p = uBase + vec3(aEmb.x * 0.2 + sin(uTime * 2.0 + s * 30.0) * 0.04 * T, 0.05 + T * T * 0.25 + T * 0.5, aEmb.y * 0.2 + cos(uTime * 1.7 + s * 20.0) * 0.03 * T);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uSize * (1.0 - 0.6 * T) * uScale / -mv.z);
  vT = T; vS = s;
}`;
const E_FRAG = /* glsl */`
uniform float uTime, uLevel;
varying float vT, vS;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  vec3 hot = vec3(1.0, 0.85, 0.45), cool = vec3(0.9, 0.25, 0.05);
  float fl = 0.75 + 0.25 * sin(uTime * 25.0 + vS * 80.0);
  vec3 c = mix(hot, cool, smoothstep(0.0, 0.7, vT)) * 1.6 * fl;
  float a = exp(-r2 * 5.0) * smoothstep(0.0, 0.1, vT) * (1.0 - smoothstep(0.55, 1.0, vT)) * uLevel;
  gl_FragColor = vec4(c, a);
}`;
export function emberPoints(base, n = 24) {
  const pos = new Float32Array(n * 3), e = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) e.set([Math.random() - 0.5, Math.random() - 0.5, Math.random()], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aEmb', new THREE.BufferAttribute(e, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SFX_TIME, uScale: { value: 400 }, uSize: { value: 0.016 }, uBase: { value: base.clone() }, uLevel: { value: 1 } },
    vertexShader: E_VERT, fragmentShader: E_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.onBeforeRender = sizeScale(mat);
  return pts;
}

// ============================================================================ fireplace flame tongues (MeshBasicMaterial + GLSL)
// vertices rise and lick sideways with noise (more at the tip), the colour runs from a hot yellow-white root to the layer's
// colour, and the whole layer flickers
export function flameShader(mat, layer = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SFX_TIME;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying float vFlH;\nvarying vec2 vFlW;\n${NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec4 wp0 = modelMatrix * vec4(position, 1.0);
          float h = clamp(position.y, 0.0, 1.0); vFlH = h; vFlW = wp0.xz + wp0.y;
          float n = sfxNoise(vec2(wp0.x * 9.0 + uTime * 2.3, uTime * 3.1 + wp0.z * 9.0 + ${layer.toFixed(1)}));
          float m = sfxNoise(vec2(wp0.z * 7.0 - uTime * 1.9, uTime * 2.6 + wp0.x * 5.0));
          transformed.x += (n - 0.5) * 0.35 * h * h;
          transformed.z += (m - 0.5) * 0.35 * h * h;
          transformed.y *= 0.85 + 0.35 * sfxNoise(vec2(uTime * 4.0 + wp0.x * 3.0, ${layer.toFixed(1)} * 2.0)); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying float vFlH;\nvarying vec2 vFlW;\n${NOISE}`)
      .replace('#include <opaque_fragment>', `
        { float bands = sfxNoise(vec2((vFlW.x + vFlW.y) * 40.0, vFlH * 5.0 - uTime * 4.5));      // hot streaks running up
          outgoingLight = mix(vec3(0.92, 0.48, 0.12), outgoingLight, smoothstep(0.0, 0.6, vFlH));   // golden root -> the layer's colour
          outgoingLight *= (0.82 + 0.36 * bands) * (0.92 + 0.08 * sin(uTime * 23.0 + ${layer.toFixed(1)} * 2.0)); }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'sfx-flame-' + layer;
  return mat;
}

// ============================================================================ candle flames (vanity): each flickers on its own beat
export function candleFlicker(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SFX_TIME;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCfW;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvCfW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vCfW;\n${NOISE}`)
      .replace('#include <opaque_fragment>', `
        { vec2 cell = floor(vCfW.xz * 30.0);
          float f = 0.78 + 0.3 * sfxNoise(vec2(uTime * 9.0, sfxHash(cell) * 50.0)) + 0.08 * sin(uTime * 31.0 + sfxHash(cell) * 9.0);
          outgoingLight *= f; }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'sfx-candle';
  return mat;
}

// ============================================================================ basin water
// Works in the water mesh's own frame: local x/z (times uLS = metres per local unit) across the surface, y up.
// Everything that happens in the water (ripples, the dye, the foam, the bath bomb) is handed over in those local metres.
const W_VERT = /* glsl */`
uniform float uLS;
varying vec3 vW, vAx, vAy, vAz; varying vec2 vL;
#include <common>
#include <clipping_planes_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vL = position.xz * uLS;
  vAx = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0)); vAy = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0)); vAz = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}`;
const W_FRAG = /* glsl */`
uniform float uTime;
uniform vec3 uHalf;                 // half size x, half size z, corner radius (metres)
uniform vec3 uShallow, uDeep, uWarm, uLightPos, uLightCol;
uniform vec4 uRip[8];               // x, z, start time, strength
uniform vec4 uDye; uniform vec3 uDyeCol, uDyeCol2; uniform float uDye2;     // x, z, radius, amount · second ribbon colour + its amount
uniform vec4 uFoam; uniform vec3 uFoamCol;   // x, z, radius, amount
uniform vec4 uBomb;                 // x, z, radius, fizz
uniform float uGlitter, uOpacity;
varying vec3 vW, vAx, vAy, vAz; varying vec2 vL;
#include <common>
#include <clipping_planes_pars_fragment>
${NOISE}
float sdRect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  #include <clipping_planes_fragment>
  float t = uTime; vec2 p = vL;
  float edge = -sdRect(p, uHalf.xy, uHalf.z);           // metres from the rim (inside > 0)
  // ---- surface slope (local x, z): gentle travelling swell + fine ripples + splash rings + fizz around the bomb
  vec2 g = vec2(0.0);
  g += vec2(0.6, 0.35) * cos(dot(p, vec2(38.0, 22.0)) + t * 1.7) * 0.020;
  g += vec2(-0.3, 0.8) * cos(dot(p, vec2(-17.0, 45.0)) + t * 2.3) * 0.016;
  g += vec2(0.9, -0.4) * cos(dot(p, vec2(70.0, -31.0)) - t * 3.1) * 0.010;
  float nn = sfxNoise(p * 60.0 + vec2(t * 0.6, -t * 0.4));
  g += (vec2(sfxNoise(p * 60.0 + vec2(t * 0.6 + 0.07, -t * 0.4)), sfxNoise(p * 60.0 + vec2(t * 0.6, -t * 0.4 + 0.07))) - nn) * 0.5;
  for (int i = 0; i < 8; i++) {
    vec4 R = uRip[i]; float a = t - R.z;
    if (a < 0.0 || a > 2.6 || R.w <= 0.0) continue;
    vec2 d = p - R.xy; float r = length(d) + 1e-4, front = a * 0.32;
    float band = exp(-pow((r - front) / (0.012 + a * 0.03), 2.0));
    float wv = cos((r - front) * 160.0) * band * R.w * exp(-a * 1.4) * 0.35;
    g += d / r * wv;
  }
  vec2 db = p - uBomb.xy; float rb = length(db) + 1e-4;
  g += db / rb * cos(rb * 210.0 - t * 14.0) * exp(-max(rb - uBomb.z, 0.0) * 28.0) * uBomb.w * 0.18;
  g *= smoothstep(0.0, 0.012, edge);                    // calm right at the rim
  vec3 N = normalize(vAy - vAx * g.x - vAz * g.y);
  vec3 V = normalize(cameraPosition - vW);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  // ---- body: shallow and tile-bright at the rim, deeper toward the middle; caustic net on the bottom
  float depth = smoothstep(0.0, 0.08, edge);
  vec3 body = mix(uShallow, uDeep, depth);
  vec2 cp = p * 42.0 + g * 6.0;
  float ca = sfxNoise(cp + vec2(t * 0.35, t * 0.2)), cb = sfxNoise(cp * 1.3 - vec2(t * 0.25, -t * 0.3) + 4.0);
  float caus = pow(1.0 - abs(ca - cb), 10.0);
  body += uLightCol * caus * 0.18 * (0.4 + 0.6 * depth);
  // ---- the bath bomb's colour: marbled ribbons (domain-warped noise) that spread from where it fell, curl around it like a slow
  // vortex and keep drifting after the bomb is gone. Main powder colour, a deeper shade in the folds, milky white veins and a
  // second colour (uDyeCol2) threaded through
  vec2 dd = p - uDye.xy; float rd = length(dd);
  float dyeR = rd / max(uDye.z, 1e-3);
  float dyeM = 0.0;
  if (uDye.w > 0.001 && dyeR < 1.5) {                 // v2 optimisation: the marble noise only where there is dye
    float spin = 1.8 / (1.0 + rd * 14.0) + t * 0.03;                               // tighter curl near the middle, slow turn
    float cs = cos(spin), sn = sin(spin);
    vec2 q = mat2(cs, -sn, sn, cs) * dd * 9.0 + g * 1.0;
    float tt = t * 0.12;
    vec2 w1 = vec2(sfxFbm(q + vec2(0.0, tt)), sfxFbm(q + vec2(5.2, 1.3) - tt));
    vec2 w2 = vec2(sfxFbm(q + 3.2 * w1 + vec2(1.7, 9.2) + tt * 0.7), sfxFbm(q + 3.2 * w1 + vec2(8.3, 2.8)));
    float mb = sfxFbm(q + 3.6 * w2);
    float ang = atan(dd.y, dd.x);
    dyeM = (1.0 - smoothstep(0.55, 1.0, dyeR + (mb - 0.5) * 0.9)) * uDye.w;
    float vein = pow(1.0 - abs(sin(mb * 11.0 + w2.x * 6.0)), 10.0);                 // thin bright marble veins
    float band = smoothstep(0.35, 0.75, w2.y + 0.25 * sin(ang * 2.0 + mb * 5.0));   // where the second colour ribbons run
    vec3 dyeS = mix(vec3(dot(uDyeCol, vec3(0.2126, 0.7152, 0.0722))), uDyeCol, 1.7);
    vec3 dyeC = mix(dyeS * 0.45, dyeS * 1.15 + 0.05, smoothstep(0.2, 0.8, mb));     // deep folds .. bright crests
    dyeC = mix(dyeC, uDyeCol2, band * uDye2);
    dyeC = mix(dyeC, vec3(1.0, 0.98, 0.95), vein * 0.6);                          // milky white veins
    float dens = mix(0.8, 1.0, smoothstep(0.25, 0.75, mb)) * mix(1.0, 0.85, smoothstep(0.4, 1.0, dyeR));
    body = mix(body, dyeC, dyeM * dens);
  }
  // ---- reflection of the warm room (no reflection render: a tinted sky from the reflected direction) + a glint of the lamp
  vec3 Rv = reflect(-V, N);
  vec3 refl = mix(uWarm * 0.25, uWarm, smoothstep(-0.1, 0.7, Rv.y));
  vec3 L = normalize(uLightPos - vW);
  float spec = pow(max(dot(Rv, L), 0.0), 220.0) * 2.5 + pow(max(dot(Rv, L), 0.0), 24.0) * 0.12;
  vec3 col = mix(body, refl, fres * 0.8) + uLightCol * spec;
  // ---- foam: packed little bubbles (cells), each swelling and popping on its own clock, thicker toward the middle of the patch
  vec2 df = p - uFoam.xy; float rf = length(df);
  float fwob = sfxNoise(vec2(atan(df.y, df.x) * 2.5 + 3.0, rf * 20.0 + t * 0.2));
  float fr01 = rf / max(uFoam.z, 1e-3);
  float foamM = (1.0 - smoothstep(0.55, 1.0, fr01 + (fwob - 0.5) * 0.6)) * uFoam.w * mix(1.0, 0.45, smoothstep(0.15, 0.9, fr01));   // dense at the bomb, lacy further out
  foamM = max(foamM, (1.0 - smoothstep(0.0, 0.018, edge)) * uFoam.w * 0.6 * step(0.001, uFoam.z));   // a foam line along the rim once it spread
  if (foamM > 0.01) {
    vec2 fp = p * 150.0 + g * 3.0, ip = floor(fp), ff = fract(fp);
    float rim = 0.0, fill = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j)), c = ip + o;
      float h = sfxHash(c), ph = fract(t * (0.25 + 0.5 * sfxHash(c + 7.0)) + h);
      float rad = (0.35 + 0.35 * sfxHash(c + 3.0)) * smoothstep(0.0, 0.3, ph) * (1.0 - step(0.94, ph));
      float d = length(o + vec2(sfxHash(c + 1.3), sfxHash(c + 2.7)) * 0.8 + 0.1 - ff);
      rim = max(rim, smoothstep(rad - 0.16, rad - 0.04, d) * (1.0 - smoothstep(rad - 0.04, rad + 0.02, d)));
      fill = max(fill, 1.0 - smoothstep(rad * 0.4, rad, d));
    }
    float foam = clamp(rim * 0.9 + fill * 0.3 + 0.08, 0.0, 1.0) * foamM;
    col = mix(col, uFoamCol * (0.85 + 0.25 * rim), foam);
  }
  // ---- glitter caught in the dye
  vec2 gp = p * 260.0, gc = floor(gp);
  float gh = sfxHash(gc);
  float tw = pow(max(0.0, sin(t * (2.0 + gh * 5.0) + gh * 60.0)), 24.0) * step(0.88, gh) * (1.0 - smoothstep(0.1, 0.4, length(fract(gp) - 0.5)));
  col += (uDyeCol * 0.5 + 0.7) * tw * uGlitter * dyeM * 2.0;
  float a = mix(uOpacity, 1.0, max(fres, dyeM * 0.6));
  a = max(a, foamM * 0.8);
  a *= smoothstep(0.0, 0.003, edge);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export function waterMaterial({ half = [0.2, 0.2, 0.2], ls = 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SFX_TIME, uLS: { value: ls }, uHalf: { value: new THREE.Vector3(...half) },
      uShallow: { value: new THREE.Color('#7fc9c4') }, uDeep: { value: new THREE.Color('#1f6f86') },
      uWarm: { value: new THREE.Color('#e8b884') }, uLightPos: { value: new THREE.Vector3(0.9, 2.2, 0.4) }, uLightCol: { value: new THREE.Color('#fff1d6') },
      uRip: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) },
      uDye: { value: new THREE.Vector4(0, 0, 0, 0) }, uDyeCol: { value: new THREE.Color('#ffffff') }, uDyeCol2: { value: new THREE.Color('#ffffff') }, uDye2: { value: 0 },
      uFoam: { value: new THREE.Vector4(0, 0, 0, 0) }, uFoamCol: { value: new THREE.Color('#ffffff') },
      uBomb: { value: new THREE.Vector4(0, 0, 0.03, 0) }, uGlitter: { value: 0 }, uOpacity: { value: 0.72 }
    },
    vertexShader: W_VERT, fragmentShader: W_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true
  });
  m.userData.warmShare = true;
  m.userData.ripI = 0;
  return m;
}
// a ring of ripples at local metres (x, z)
export function waterRipple(m, x, z, strength = 1) {
  const r = m.uniforms.uRip.value[m.userData.ripI = (m.userData.ripI + 1) % 8];
  r.set(x, z, SFX_TIME.value, strength);
}

// ============================================================================ bath bomb melting (wraps the model's own material)
// below a line that rises as uMelt goes 0 -> 1 the bomb is eaten away with a noisy edge; the edge glows in the bomb's colour
// and fizzes white. uMelt 0 = untouched (same look as before).
export function dissolveMaterial(src, uni) {
  const m = src.clone();
  const prev = src.onBeforeCompile, prevKey = src.customProgramCacheKey?.() ?? '';
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uMeltInv;\nvarying vec3 vDsP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDsP = (uMeltInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uMelt, uMeltScale; uniform vec3 uMeltCol; uniform vec2 uMeltY;\nvarying vec3 vDsP;\n${NOISE}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float dsN = sfxNoise3(vDsP * uMeltScale + vec3(0.0, -uTime * 0.6, 0.0)) * 0.65 + sfxNoise3(vDsP * uMeltScale * 2.7) * 0.35;
        float dsH = (vDsP.y - uMeltY.x) / max(uMeltY.y - uMeltY.x, 1e-4);       // 0 bottom .. 1 top
        float dsCut = uMelt * 1.5 - 0.25 - dsH * 0.6 + (dsN - 0.5) * 0.7;
        if (uMelt > 0.0 && dsCut > 0.15) discard;
        float dsEdge = uMelt > 0.0 ? smoothstep(-0.05, 0.15, dsCut) : 0.0;`)
      .replace('#include <opaque_fragment>', `
        outgoingLight = mix(outgoingLight, uMeltCol * 1.6 + 0.25, dsEdge * 0.85);
        outgoingLight += vec3(1.0) * pow(dsEdge, 6.0) * (0.6 + 0.4 * sin(uTime * 30.0 + dsN * 40.0));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => prevKey + '|sfx-dissolve';
  return m;
}
export function dissolveUniforms(color) {
  // uMeltInv: inverse world matrix of the bomb's root (the pattern sticks to the bomb while it turns and shrinks); uMeltY: its
  // bottom / top in that frame
  return { uTime: SFX_TIME, uMelt: { value: 0 }, uMeltScale: { value: 60 }, uMeltCol: { value: new THREE.Color(color) }, uMeltY: { value: new THREE.Vector2(0, 0.08) },
    uMeltInv: { value: new THREE.Matrix4() } };
}

// ============================================================================ v2: twinkling halos around the Christmas lights
// In VR three.js draws straight to the headset (no EffectComposer, so no bloom): the bulbs looked flat there. Every bulb gets a
// soft additive halo in its own colour that breathes on its own clock, and now and then flashes a small four-point star.
// Works the same on PC and in VR (one draw call for all of them).
const H_VERT = /* glsl */`
uniform float uTime, uScale, uSize;
attribute vec3 aCol; attribute vec3 aTw;   // phase, speed, size factor
varying vec3 vCol; varying float vK, vF, vR;
void main() {
  float b = 0.5 + 0.5 * sin(uTime * aTw.y + aTw.x);
  float flash = pow(max(0.0, sin(uTime * aTw.y * 0.37 + aTw.x * 3.1)), 18.0);
  vK = 0.45 + 0.55 * b; vF = flash; vCol = aCol; vR = aTw.x;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uSize * aTw.z * (0.8 + 0.35 * b + 0.6 * flash) * uScale / -mv.z);
}`;
const H_FRAG = /* glsl */`
uniform float uTime, uGain;
varying vec3 vCol; varying float vK, vF, vR;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float halo = exp(-r2 * 5.0) * 0.55 + exp(-r2 * 22.0) * 0.6;
  float an = vR + uTime * 0.3; vec2 w = mat2(cos(an), -sin(an), sin(an), cos(an)) * q;
  float star = max(exp(-abs(w.x) * 22.0) * (1.0 - abs(w.y)), exp(-abs(w.y) * 22.0) * (1.0 - abs(w.x))) * vF;
  vec3 c = mix(vCol, vec3(1.0), exp(-r2 * 30.0) * 0.5);
  gl_FragColor = vec4(c * (halo * vK + star * 1.2) * uGain, 1.0);
}`;
export function lightHalos(points, { size = 0.05, gain = 0.8 } = {}) {   // points: [{ p: Vector3, c: Color, s?: size factor }]
  const N = points.length, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), tw = new Float32Array(N * 3);
  points.forEach((x, i) => {
    pos.set([x.p.x, x.p.y, x.p.z], i * 3); col.set([x.c.r, x.c.g, x.c.b], i * 3);
    tw.set([Math.random() * 6.283, 0.8 + Math.random() * 2.2, x.s ?? 1], i * 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aTw', new THREE.BufferAttribute(tw, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SFX_TIME, uScale: { value: 400 }, uSize: { value: size }, uGain: { value: gain } },
    vertexShader: H_VERT, fragmentShader: H_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
  });
  mat.userData.warmShare = true;
  const pts = new THREE.Points(geo, mat); pts.name = 'LightHalos'; pts.frustumCulled = false; pts.renderOrder = 4; pts.raycast = () => {};
  pts.onBeforeRender = sizeScale(mat);
  return pts;
}

// ============================================================================ v2: magic table swap
// MeshDust: points sampled on the surfaces of an object. mode 'out': the object has glowed up and now breaks into glowing
// dust and soft fog that drift up and swirl away. mode 'in': dust and fog gather from the air onto the surfaces, brightest
// right before the object flashes in. Everything moves in the vertex shader from one progress uniform (uK 0..1).
const MD_VERT = /* glsl */`
uniform float uK, uMode, uScale, uSize, uTime;
attribute vec3 aCol; attribute vec4 aRnd; attribute float aFog;
varying vec3 vCol; varying float vA, vFog;
void main() {
  float delay = aRnd.w * 0.5;
  float k = clamp((uK - delay) / 0.5, 0.0, 1.0);
  float kk = uMode < 0.5 ? k : 1.0 - k;                 // 0 = on the surface, 1 = far away
  vec3 dir = normalize(aRnd.xyz + vec3(0.0, 0.35, 0.0));
  float e = kk * kk * (3.0 - 2.0 * kk);
  vec3 p = position + dir * e * (0.12 + aFog * 0.2) + vec3(0.0, e * (0.45 + aRnd.y * 0.25), 0.0);
  float an = e * (2.2 + aRnd.x) * (uMode < 0.5 ? 1.0 : -1.0);
  vec2 rel = p.xz - position.xz; p.xz = position.xz + mat2(cos(an), -sin(an), sin(an), cos(an)) * rel;
  p += 0.012 * vec3(sin(uTime * 3.0 + aRnd.x * 9.0), sin(uTime * 2.3 + aRnd.y * 9.0), cos(uTime * 2.7 + aRnd.z * 9.0)) * e;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = mix(1.0, 7.0 + aRnd.w * 5.0, aFog) * (0.7 + 0.6 * aRnd.y) * (uMode < 0.5 ? (0.8 + e * 0.8) : (1.6 - kk * 0.6));
  gl_PointSize = max(1.0, uSize * sz * uScale / -mv.z);
  float life = uMode < 0.5 ? smoothstep(0.0, 0.06, k) * pow(1.0 - k, 1.3) * 1.3 : smoothstep(0.0, 0.5, k) * (1.0 + 1.2 * smoothstep(0.6, 1.0, k)) * (1.0 - smoothstep(0.96, 1.0, uK));
  vA = life * mix(1.0, 0.035, aFog);
  vCol = mix(aCol, vec3(1.0, 0.84, 0.52), 0.72 + 0.28 * aFog);
  vFog = aFog;
}`;
const MD_FRAG = /* glsl */`
varying vec3 vCol; varying float vA, vFog;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = vFog > 0.5 ? exp(-r2 * 2.5) * (1.0 - r2) : exp(-r2 * 6.0) + exp(-r2 * 40.0) * 1.2;
  vec3 c = mix(vCol, vec3(1.0), (1.0 - vFog) * exp(-r2 * 30.0) * 0.8);
  gl_FragColor = vec4(c * a * vA * 1.6, 1.0);
}`;
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c3 = new THREE.Vector3();
// n points spread over the visible meshes of root (more on bigger meshes), in world space, with each mesh's colour
export function sampleSurfaces(root, n = 2400) {
  root.updateMatrixWorld(true);
  const meshes = [];
  // area-weighted: every triangle's world-space area, so a big flat desk top gets as much dust as a detailed knob
  root.traverseVisible(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.userData.noDust || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, tris = Math.floor((idx ? idx.count : pos.count) / 3);
    if (tris < 1 || tris > 60000) return;
    const cdf = new Float32Array(tris); let acc = 0;
    for (let t = 0; t < tris; t++) {
      const ia = idx ? idx.getX(t * 3) : t * 3, ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      _a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld); _b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld); _c3.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
      acc += _b.sub(_a).cross(_c3.sub(_a)).length() * 0.5; cdf[t] = acc;
    }
    if (acc > 1e-6) meshes.push({ o, cdf, area: acc });
  });
  const total = meshes.reduce((s, m) => s + m.area, 0) || 1, P = [], C = [];
  const col = new THREE.Color();
  for (const { o, cdf, area } of meshes) {
    const cnt = Math.round(n * area / total); if (!cnt) continue;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const m = Array.isArray(o.material) ? o.material[0] : o.material; col.copy(m?.color || col.setRGB(1, 0.9, 0.7));
    for (let i = 0; i < cnt; i++) {
      const r = Math.random() * area; let lo = 0, hi = cdf.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
      const t = lo * 3, ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
      _a.fromBufferAttribute(pos, ia); _b.fromBufferAttribute(pos, ib); _c3.fromBufferAttribute(pos, ic);
      let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      _v.copy(_a).addScaledVector(_b.sub(_a), u).addScaledVector(_c3.sub(_a), v).applyMatrix4(o.matrixWorld);
      P.push(_v.x, _v.y, _v.z); C.push(col.r, col.g, col.b);
    }
  }
  return { P, C };
}
export class MeshDust {
  constructor(scene, root, { mode = 'out', n = 2400, fog = 0.12 } = {}) {
    const { P, C } = sampleSurfaces(root, n), cnt = P.length / 3;
    const R = new Float32Array(cnt * 4), F = new Float32Array(cnt);
    let y0 = Infinity, y1 = -Infinity; for (let i = 0; i < cnt; i++) { y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); }
    for (let i = 0; i < cnt; i++) {
      const h = (P[i * 3 + 1] - y0) / Math.max(0.01, y1 - y0), order = mode === 'out' ? 1 - h : h;   // out: from the top down · in: builds up from the bottom
      R.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1, Math.min(1, order * 0.7 + Math.random() * 0.3)], i * 4); F[i] = Math.random() < fog ? 1 : 0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(R, 4)); g.setAttribute('aFog', new THREE.BufferAttribute(F, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 }, uMode: { value: mode === 'out' ? 0 : 1 }, uScale: { value: 400 }, uSize: { value: 0.011 }, uTime: SFX_TIME },
      vertexShader: MD_VERT, fragmentShader: MD_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.raycast = () => {};
    this.points.onBeforeRender = sizeScale(this.mat); this.points.name = 'MeshDust';
    this.scene = scene; scene.add(this.points);
  }
  set k(v) { this.mat.uniforms.uK.value = v; }
  dispose() { this.scene.remove(this.points); this.points.geometry.dispose(); this.mat.dispose(); }
}
// glow an object up (or down): per-mesh material copies with a warm emissive and a fade; restore() puts the originals back
export function meshGlow(root, color = 0xffc870) {
  const list = [];
  root.traverse(o => { if (!o.isMesh || o.isPoints) return;
    const orig = o.material; if ((Array.isArray(orig) ? orig : [orig]).some(m => m.isShaderMaterial || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile)) return;
    const arr = Array.isArray(orig) ? orig : [orig];
    const cl = arr.map(m => { const c = m.clone(); c.userData.o = { op: m.opacity, tr: m.transparent };
      if (c.emissive) {
        c.emissive = new THREE.Color(color); c.emissiveIntensity = 0; c.emissiveMap = null;
        // brighter on the edges turned away from the eye (a magic rim), soft inside
        c.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n float sfxFr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0); totalEmissiveRadiance *= 0.25 + 3.0 * sfxFr;'); };
        c.customProgramCacheKey = () => 'sfxRimGlow';
      } return c; });
    o.material = Array.isArray(orig) ? cl : cl[0]; list.push({ o, orig, cl }); });
  return {
    set(e, opacity = 1) {
      for (const { cl } of list) for (const c of cl) {
        if (c.emissive) c.emissiveIntensity = e;
        else if (c.color && !c.userData.base) c.userData.base = c.color.clone();
        if (!c.emissive && c.userData.base) c.color.copy(c.userData.base).lerp(new THREE.Color(color), Math.min(1, e * 0.3));
        const tr = opacity < 0.999 || c.userData.o.tr; if (c.transparent !== tr) { c.transparent = tr; c.needsUpdate = true; }
        c.opacity = c.userData.o.op * opacity; if (opacity < 0.999) c.depthWrite = opacity > 0.5;
      }
    },
    restore() { if (this.done) return; this.done = true; for (const { o, orig, cl } of list) { o.material = orig; for (const c of cl) c.dispose(); } }
  };
}
