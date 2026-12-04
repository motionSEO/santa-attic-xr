/**
 * LUSH bath bombs — three.js module
 *
 *   import { createBathBombs, BATHBOMBS } from './src/BathBombs.js';
 *   const bombs = createBathBombs({ assetsUrl: './assets/', renderer });
 *   const santa = await bombs.load('santa');      // THREE.Group, metres, origin at the bottom centre, front = +Z
 *   scene.add(santa);
 *
 * Models are geometry + vertex colours only (meshopt-compressed); the powder / glitter textures are shared and
 * applied here with tri-planar mapping, so the six models download the textures once (total ≈ 2.6 MB).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** id → info. height in metres (real product size). */
export const BATHBOMBS = {
  tree:    { label: '크리스마스 트리',   name: 'Christmas Tree',    height: 0.092 },
  santa:   { label: '매지컬 산타',       name: 'Magical Santa',     height: 0.100, flatBase: true },   // flatBase: see flattenBase()
  ginger:  { label: '진저브레드 스파클', name: 'Gingerbread Sparkle', height: 0.090 },
  drift:   { label: '스노우드리프트',    name: 'Snow Drift',        height: 0.074 },
  snowman: { label: '스노우맨 드리밍',   name: 'Snowman Dreaming',  height: 0.095 },
  silent:  { label: '사일런트 나이트',   name: 'Silent Night',      height: 0.077 },
};
export const BATHBOMB_IDS = Object.keys(BATHBOMBS);

const TEX = ['powder_c', 'powder_n', 'glit_c', 'glit_mr', 'glit_n', 'crys_n'];
const TILE = 25.0;                 // texture repeats per metre (one tile ≈ 4 cm)

/**
 * @param {object}   [opts]
 * @param {string}   [opts.assetsUrl='./assets/']  folder holding models/ and textures/
 * @param {THREE.WebGLRenderer} [opts.renderer]    used for texture anisotropy (optional)
 * @param {(path:string)=>string} [opts.resolve]   map an asset path (e.g. 'models/bathbomb_tree.glb') to a URL
 */
export function createBathBombs({ assetsUrl = './assets/', renderer = null, resolve = null } = {}) {
  const base = assetsUrl.endsWith('/') ? assetsUrl : assetsUrl + '/';
  const url = p => (resolve && resolve(p)) || base + p;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const cache = new Map();             // id -> Promise<gltf scene template>
  let texPromise = null;

  function textures() {
    if (texPromise) return texPromise;
    const tl = new THREE.TextureLoader();
    texPromise = Promise.all(TEX.map(k => tl.loadAsync(url('textures/' + k + '.webp')).then(t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
      t.colorSpace = k.endsWith('_c') ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return [k, t];
    }))).then(Object.fromEntries);
    return texPromise;
  }

  // tri-planar UVs: the dominant axis of the object-space normal picks the projection (per pixel, no seams to smear)
  function triplanar(mat) {
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTriPos = position * ${TILE.toFixed(1)};\nvTriNrm = normal;`);
      const [head, body] = sh.fragmentShader.split('void main() {');
      sh.fragmentShader = head + 'varying vec3 vTriPos;\nvarying vec3 vTriNrm;\nvoid main() {\n' +
        '  vec3 triA = abs(vTriNrm);\n' +
        '  vec2 triUv = (triA.x > triA.y && triA.x > triA.z) ? vTriPos.zy + 0.37 : ((triA.y > triA.z) ? vTriPos.xz + 0.74 : vTriPos.xy);\n' +
        body.replace(/\bv(Map|NormalMap|MetalnessMap|RoughnessMap)Uv\b/g, 'triUv');
    };
    mat.customProgramCacheKey = () => 'lush-triplanar';
  }

  function dress(mat, T) {
    const n = mat.name || '';
    const m = mat;                                         // keep factors / vertex colours from the GLB
    if (/Powder/.test(n)) { m.map = T.powder_c; m.normalMap = T.powder_n; m.metalness = 0; m.roughness = 0.93; }
    else if (/GoldGlitter|Shimmer/.test(n)) {
      m.map = T.glit_c; m.normalMap = T.glit_n; m.metalnessMap = T.glit_mr; m.roughnessMap = T.glit_mr;
      if (/Shimmer/.test(n)) { m.metalness = 0.12; m.roughness = 1.0; }
    } else if (/SugarCrystal/.test(n)) { m.normalMap = T.crys_n; m.metalness = 0; m.roughness = 0.55; m.flatShading = false; }
    triplanar(m); m.needsUpdate = true;
  }

  // meshopt + KHR_mesh_quantization store positions as scaled integers: bake the node transform into float positions
  function dequantize(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const meshes = []; root.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      const g = o.geometry, M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      for (const k of ['position', 'normal']) {
        const a = g.getAttribute(k); if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        g.setAttribute(k, new THREE.BufferAttribute(f, 3));
      }
      g.applyMatrix4(M);
      o.removeFromParent(); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); root.add(o);
      g.computeBoundingSphere(); g.computeBoundingBox();
    }
    for (const c of [...root.children]) if (!c.isMesh) root.remove(c);     // empty nodes left behind
  }

  // Magical Santa's sculpted underside is corrugated: ~2 mm of ridges made of long sliver triangles whose normals tilt up to
  // ~30° back and forth. Lit (and tri-planar textured) they show as hard stripes as soon as the bath bomb is seen
  // from below, e.g. while it floats in front of the player in VR. Press the bottom 2.5 mm flat onto the base plane
  // and point its normals straight down, so the base reads as one clean surface.
  function flattenBase(root) {
    const box = new THREE.Box3().setFromObject(root), y0 = box.min.y, H = 0.0025;
    root.traverse(o => {
      if (!o.isMesh) return;
      const P = o.geometry.getAttribute('position'), N = o.geometry.getAttribute('normal'); if (!N) return;
      for (let i = 0; i < P.count; i++) if (P.getY(i) < y0 + H && N.getY(i) < -0.6) { P.setY(i, y0); N.setXYZ(i, 0, -1, 0); }
      P.needsUpdate = N.needsUpdate = true; o.geometry.computeBoundingSphere(); o.geometry.computeBoundingBox();
    });
  }

  function template(id) {
    if (!BATHBOMBS[id]) return Promise.reject(new Error('unknown bath bomb: ' + id));
    if (!cache.has(id)) cache.set(id, Promise.all([loader.loadAsync(url('models/bathbomb_' + id + '.glb')), textures()]).then(([gltf, T]) => {
      const root = gltf.scene; root.name = 'BathBomb_' + id;
      dequantize(root);
      if (BATHBOMBS[id].flatBase) flattenBase(root);
      const mats = new Map();
      root.traverse(o => { if (o.isMesh) { if (!mats.has(o.material)) { dress(o.material, T); mats.set(o.material, 1); } o.castShadow = o.receiveShadow = true; } });
      root.userData = { id, ...BATHBOMBS[id] };
      return root;
    }));
    return cache.get(id);
  }

  return {
    /** resolves to a new Group for this bath bomb (geometry and materials are shared between copies) */
    async load(id) { const t = await template(id); const c = t.clone(true); c.userData = { ...t.userData }; return c; },
    /** load several (default: all six) → { id: Group } */
    async loadAll(ids = BATHBOMB_IDS) { const out = {}; await Promise.all(ids.map(async id => { out[id] = await this.load(id); })); return out; },
    /** start downloading without creating objects */
    preload(ids = BATHBOMB_IDS) { return Promise.all(ids.map(template)); },
    /** free GPU memory of everything this loader created */
    async dispose() {
      for (const p of cache.values()) { const r = await p; r.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
      if (texPromise) Object.values(await texPromise).forEach(t => t.dispose());
      cache.clear(); texPromise = null;
    },
  };
}
