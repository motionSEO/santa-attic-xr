/**
 * LUSH bath bombs — three.js module (standard glTF, nothing custom)
 *
 *   import { createBathBombs, BATHBOMBS } from './src/BathBombs.js';
 *   const bombs = createBathBombs({ assetsUrl: './assets/' });
 *   scene.add(await bombs.load('santa'));    // THREE.Group, metres, origin at the bottom centre, front = +Z
 *
 * Each GLB is a plain glTF 2.0 file: UV-unwrapped mesh + one baked colour texture + standard PBR material.
 * No quantization, no vertex colours, no shader patches. In this game the GLBs are packed with lossless
 * EXT_meshopt_compression (float positions / UVs are kept bit-exact) and a 1024 px colour texture, to stay light on Quest.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const BATHBOMBS = {
  tree:    { label: 'Christmas Tree',   name: 'Christmas Tree',      height: 0.090 },
  santa:   { label: 'Magical Santa',       name: 'Magical Santa',       height: 0.100 },
  ginger:  { label: 'Gingerbread Sparkle', name: 'Gingerbread Sparkle', height: 0.090 },
  drift:   { label: 'Snow Drift',    name: 'Snow Drift',          height: 0.074 },
  snowman: { label: 'Snowman Dreaming',   name: 'Snowman Dreaming',    height: 0.095 },
  silent:  { label: 'Silent Night',   name: 'Silent Night',        height: 0.077 },
};
export const BATHBOMB_IDS = Object.keys(BATHBOMBS);

export function createBathBombs({ assetsUrl = './assets/', renderer = null, resolve = null } = {}) {
  const base = assetsUrl.endsWith('/') ? assetsUrl : assetsUrl + '/';
  const url = p => (resolve && resolve(p)) || base + p;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const cache = new Map();

  function template(id) {
    if (!BATHBOMBS[id]) return Promise.reject(new Error('unknown bath bomb: ' + id));
    if (!cache.has(id)) cache.set(id, loader.loadAsync(url('models/bathbomb_' + id + '.glb')).then(gltf => {
      const root = gltf.scene; root.name = 'BathBomb_' + id;
      root.traverse(o => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; if (o.material.map) o.material.map.anisotropy = aniso; });
      root.userData = { id, ...BATHBOMBS[id] };
      return root;
    }));
    return cache.get(id);
  }
  return {
    async load(id) { const t = await template(id); const c = t.clone(true); c.userData = { ...t.userData }; return c; },
    async loadAll(ids = BATHBOMB_IDS) { const out = {}; await Promise.all(ids.map(async id => { out[id] = await this.load(id); })); return out; },
    preload(ids = BATHBOMB_IDS) { return Promise.all(ids.map(template)); },
    async dispose() {
      for (const p of cache.values()) { const r = await p; r.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
      cache.clear();
    },
  };
}
