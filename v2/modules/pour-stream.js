// The oil-bottle-pack's pour, for the liquid bottles (coconut oil, benzoin): while the open bottle is tipped, round drops
// leave the mouth along the bottle's axis (faster the further it is tipped), arc down under gravity and, in a row,
// read as a stream running into the mortar, where they land with a small splash.
// Pack: drops 0.04-0.09 units, mouth speed 0.7-1.2 units/s along the neck, 10 + 40 x depth drops a second, g = 9.8 units/s².
// The game's bottle is 0.056 m per pack unit, so sizes scale by S, speeds by sqrt(S) and the drop rate by 1/sqrt(S): the same
// arc and the same unbroken run of drops as the pack, under real gravity.
// All the drops are one InstancedMesh (one draw call), only drawn while something is pouring.
import * as THREE from 'three';

const MAX = 160;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class PourStream {
  constructor(scene, { S = 0.056 } = {}) {
    this.S = S; this.v = Math.sqrt(S);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x2a2520 });   // lit by the room like the bottles
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mat, MAX);
    this.mesh.name = 'PourStream'; this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.raycast = () => {};
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(1, 1, 1));
    scene.add(this.mesh);
    this.drops = []; this.acc = 0;
  }
  // one frame of pouring from `mouth` (world) along `up` (the bottle's axis, world), tipped `depth` (0..1)
  pour(dt, mouth, up, depth, color) {
    this.acc += dt * (10 + 40 * Math.min(depth, 1)) / this.v;            // the pack's rate, on the smaller bottle's faster clock
    _c.set(color);
    while (this.acc >= 1) {
      this.acc -= 1;
      if (this.drops.length >= MAX) this.drops.shift();
      const p = mouth.clone().addScaledVector(up, 0.05 * this.S);
      p.x += (Math.random() - 0.5) * 0.05 * this.S; p.z += (Math.random() - 0.5) * 0.05 * this.S;
      this.drops.push({ p, v: up.clone().multiplyScalar((0.7 + Math.random() * 0.5) * this.v), r: (0.04 + Math.random() * 0.05) * this.S, c: _c.clone(), t: 0 });
    }
  }
  // move the drops; a drop that reaches `land` (world point, radius r) or falls past it is gone (onLand gets the spot)
  update(dt, land, onLand) {
    const d = this.drops;
    for (let i = d.length - 1; i >= 0; i--) {
      const q = d[i]; q.t += dt;
      q.v.y -= 9.8 * dt; q.p.addScaledVector(q.v, dt);
      const inBowl = land && Math.hypot(q.p.x - land.p.x, q.p.z - land.p.z) < land.r;
      if ((inBowl && q.p.y < land.p.y) || (land && q.p.y < land.p.y - 0.07) || q.t > 2) {   // into the bowl, or down on the desk
        if (inBowl && onLand) onLand(q.p, q.c);
        d.splice(i, 1);
      }
    }
    const m = this.mesh; m.count = d.length;
    d.forEach((q, i) => {
      // a little stretched along its fall, so the row of drops reads as running liquid
      const sp = q.v.length(), k = 1 + Math.min(sp * 0.9, 1.6);
      _q.setFromUnitVectors(_s.set(0, 1, 0), q.v.clone().divideScalar(sp || 1));
      m.setMatrixAt(i, _m.compose(q.p, _q, _s.set(q.r, q.r * k, q.r)));
      m.setColorAt(i, q.c);
    });
    if (d.length) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    m.visible = d.length > 0;
  }
}
