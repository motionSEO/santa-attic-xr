/**
 * 배스밤 — 떨어뜨리면 퐁당 → 물 위에 떠서 빙글 돌며 쉬익 녹고, 색이 소용돌이 팔로 번지며 물 전체가 뽀얗게 물듦
 *
 * 상태: held(손에 듦) → fall(떨어짐) → float(물 위, 녹는 중) → done
 *       물 밖으로 떨어지면 floor(바닥에 굴러 있다 사라짐)
 */
import * as THREE from 'three';
import { makeShapedBomb } from './bomb-shapes.js';

// 크리스마스 배스밤 6종 — 모양은 bomb-shapes.js, 색은 물에 풀릴 때 번지는 물감 (사진 참고)
//   shell: 겉색(부스러기 · 칩 아이콘) · speck: 가루 알갱이 · dye: 물에 번지는 색 차례 · glitter: 반짝이 (없으면 물감색)
export const BOMB_PRESETS = [
  { id: 'tree',        name: 'Christmas Tree', icon: '🎄', shell: '#7cc462', speck: '#b8692c', dye: ['#4fb32a', '#b8db3a', '#2e9a3a', '#8fd84a'], glitter: '#d08a3c' },
  { id: 'santa',       name: 'Santa',           icon: '🎅', shell: '#f2949c', speck: '#ffffff', dye: ['#ff3f94', '#ff8a2a', '#ffc83a', '#ff5fae', '#e0a030'], glitter: '#f2c35a', multi: 'around' },   // 분홍 · 주황 · 노랑 + 금색 펄
  { id: 'gingerbread', name: 'Gingerbread',     icon: '🍪', shell: '#eda22a', speck: '#8a4a1c', dye: ['#f2a514', '#ffcf3a', '#e07a12'], glitter: '#ffb84a' },
  { id: 'snowflake',   name: 'Snowflake',           icon: '❄️', shell: '#eef6f6', speck: '#9fd8ee', dye: ['#2fa8ec', '#e8f6ff', '#7fd4f5', '#1f7fd8'] },
  { id: 'starry',      name: 'Starry Night',           icon: '⭐', shell: '#6f78e6', speck: '#e8e8ff', dye: ['#2a3cff', '#22c8ff', '#ff3fb8', '#7a4cff', '#18b0ff', '#ff6fd0'], glitter: '#e8ecff', multi: 'around' },   // 둘레 전체로 여러 색
  { id: 'snowman',     name: 'Snowman',         icon: '⛄', shell: '#f4f2ec', speck: '#ffffff', dye: ['#1f3cff', '#00b8e8', '#18c43c', '#ffc800', '#ff2a3c', '#ff3aa8', '#9a2aff'], multi: true },   // multi: 여러 색이 한쪽으로 한꺼번에 무지개처럼
];

export const BOMB = {
  radius: 0.034,        // m (지름 약 7cm)
  duration: 30,         // 다 녹는 데 걸리는 초 (천천히 풀어짐)
};

// ---------------------------------------------------------------- 녹는 셰이더 (MeshStandardMaterial 확장)
const N3 = /* glsl */`
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

function makeBombMaterial(preset) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  m.userData.u = { uDis: { value: 0 }, uEdge: { value: new THREE.Color(preset.dye[0]) }, uFizz: { value: 0 }, uSpeck: { value: new THREE.Color(preset.speck) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;')
      .replace('#include <common>', '#include <common>\nattribute float shine; varying float vShine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position; vShine = shine;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLP; varying float vShine;\nuniform float uDis, uFizz;\nuniform vec3 uEdge, uSpeck;\n${N3}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float dn = vn3(vLP * 95.0) * 0.55 + vn3(vLP * 32.0) * 0.45;
        if (dn < uDis) discard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float gr = vn3(vLP * 420.0);
        diffuseColor.rgb *= 0.9 + 0.16 * gr;                                   // 가루 결
        diffuseColor.rgb = mix(diffuseColor.rgb, uSpeck, smoothstep(0.80, 0.86, vn3(vLP * 520.0 + 3.0)) * (1.0 - vShine));   // 알갱이
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(0.88, 0.92, vn3(vLP * 700.0 + 11.0)) * 0.6);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.32 + 0.2 * gr, vShine);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = vShine * 0.85;`);
  };
  m.customProgramCacheKey = () => 'bathbomb';
  return m;
}

function makeBombGeometry(preset, seed) { return makeShapedBomb(preset.id, seed); }

// ---------------------------------------------------------------- 소리 (Web Audio 로 바로 만듦)
export class BasinAudio {
  constructor(ctx = null) { this.ctx = null; this.shared = ctx; this.enabled = true; this.fizzLevel = 0; }
  _init() {
    if (this.ctx) return this.ctx.state === 'suspended' ? this.ctx.resume() : null;
    const ctx = this.ctx = this.shared || new (window.AudioContext || window.webkitAudioContext)();   // v2: the game's audio context (효과음 volume)
    this.master = ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const loop = (f, q, g) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gn = ctx.createGain(); gn.gain.value = g; s.connect(bp).connect(gn).connect(this.master); s.start(); return gn;
    };
    // v2: no fizz / crackle / constant trickle any more. Water moved by a hand: a low slosh (filtered noise) whose level follows
    // the stirring speed, plus the tiny bubble 'blips' real water makes (each a sine whose pitch rises as it dies away,
    // van den Doel's bubble model), as many as the hand is fast.
    const slosh = ctx.createBufferSource(); slosh.buffer = buf; slosh.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.6;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 260; pk.Q.value = 1.2; pk.gain.value = 6;
    this.sloshLP = lp; this.sloshGain = ctx.createGain(); this.sloshGain.gain.value = 0;
    slosh.connect(lp).connect(pk).connect(this.sloshGain).connect(this.master); slosh.start();
    this.stirLevel = 0; this.blipAcc = 0;
  }
  unlock() { try { this._init(); } catch (e) { /* 소리 없이 진행 */ } }
  // one bubble: a sine at f Hz rising ~60% while it dies away in d seconds
  _blip(f, d, amp, t0 = 0) {
    const ctx = this.ctx, t = ctx.currentTime + t0, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * (1.4 + Math.random() * 0.5), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + d + 0.02);
  }
  _wash(strength, dur, f0 = 1400, f1 = 300) {                  // a short rush of water (filtered noise, falling)
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(f0, t); lp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(strength, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(lp).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // the bath bomb drops in: a deep 'bloop' and a burst of bubbles
  plop(strength = 1) {
    if (!this.ctx || !this.enabled) return;
    this._blip(170 + Math.random() * 60, 0.22, 0.35 * strength);
    this._wash(0.3 * strength, 0.4, 1800, 250);
    for (let i = 0; i < 10 * strength + 4; i++) this._blip(500 + Math.random() * 1600, 0.03 + Math.random() * 0.05, 0.04 + Math.random() * 0.05 * strength, 0.02 + Math.random() * 0.25);
  }
  // a hand (or the bath bomb in it) goes into the water
  splash(strength = 0.5) {
    if (!this.ctx || !this.enabled) return;
    this._wash(0.18 * strength + 0.01, 0.28, 1600, 300);
    for (let i = 0; i < 6 * strength + 2; i++) this._blip(350 + Math.random() * 1400, 0.025 + Math.random() * 0.05, 0.03 + Math.random() * 0.04 * strength, Math.random() * 0.15);
  }
  // stirring: called every frame with the hand's speed in the water (m/s)
  stir(speed, dt) {
    if (!this.ctx || !this.enabled) return;
    const k = Math.min(1, speed / 1.0);
    this.stirLevel = Math.max(this.stirLevel, k);
    this.blipAcc += dt * (k > 0.08 ? 4 + 55 * k * k : 0);      // bubbles per second grow with the speed
    while (this.blipAcc >= 1) { this.blipAcc -= 1; this._blip(300 + Math.random() * (900 + 1200 * k), 0.02 + Math.random() * 0.06, 0.015 + 0.05 * k * Math.random()); }
  }
  update(fizz, time) {
    if (!this.ctx) return;
    const on = this.enabled ? 1 : 0, t = this.ctx.currentTime, k = this.stirLevel;
    this.sloshGain.gain.setTargetAtTime(0.32 * k * on, t, k > 0.02 ? 0.05 : 0.18);
    this.sloshLP.frequency.setTargetAtTime(380 + 900 * k, t, 0.08);
    this.stirLevel *= 0.8;                                        // fades unless stirring goes on
  }
}

// ---------------------------------------------------------------- 배스밤들
const _v = new THREE.Vector3(), _u = new THREE.Vector2();

export class BathBombs {
  /**
   * @param {{scene: THREE.Object3D, sim: import('./basin-sim.js').BasinSim, fx: import('./basin-water.js').BasinWaterFX,
   *          audio: BasinAudio, floorY?: number, light?: THREE.PointLight, onHaptic?: Function}} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.floorY ??= 0;
    // 여러 수반 (위 단 · 1층): 높은 수면부터 검사
    this.pools = (o.pools ?? [{ sim: o.sim, fx: o.fx }]).slice().sort((a, b) => b.fx.surfaceY - a.fx.surfaceY);
    this.list = []; this.time = 0; this._seed = 1;
  }

  /** 새 배스밤. holder 가 있으면 그 물체를 따라다님 (손·컨트롤러) */
  spawn(preset, pos, { holder = null, vel = null, external = null } = {}) {
    const mesh = external || new THREE.Mesh(makeBombGeometry(preset, this._seed++), makeBombMaterial(preset));
    if (!external) {
      mesh.position.copy(pos);
      if (holder) mesh.rotation.set(1.1, 0, 0); else mesh.rotation.set((Math.random() - 0.5) * 0.8, Math.random() * 6, (Math.random() - 0.5) * 0.8);
      mesh.castShadow = true;
      this.scene.add(mesh);
    }
    const b = {
      mesh, preset, holder, state: holder ? 'held' : 'fall',
      vel: vel ? vel.clone() : new THREE.Vector3(), prog: 0, t: 0, spin: (Math.random() < 0.5 ? -1 : 1),
      dye: preset.dye.map((c) => new THREE.Color(c)), hist: [], wander: new THREE.Vector2(),
      tumble: new THREE.Vector2((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2),   // 떨어지며 살짝 기우뚱
      glitter: preset.glitter ? new THREE.Color(preset.glitter) : null,
      multi: preset.multi ? (preset.multi === 'around' ? 2 : 1) : 0, side: Math.random() * Math.PI * 2,          // multi: 색이 터져 나오는 쪽
    };
    b.avg = b.dye.reduce((a, c) => a.add(c), new THREE.Color(0, 0, 0)).multiplyScalar(1 / b.dye.length);
    this.list.push(b);
    return b;
  }
  /**
   * v2 (santa-attic-xr): a bath bomb that is already in the scene (the LUSH model the player holds) joins the basin.
   *   o.local(out)  → its position in the basin frame while it is held (the game's own grab moves it)
   *   o.melt(prog)  → shows how far it has melted (the model's own melting shader); o.radius (m); o.duration (s)
   *   o.onDone()    → when it has melted away; o.onMiss() → when it falls outside the water
   * While it is held its melting follows the stirring: dipped and moved through the water it gives off its colour.
   */
  adopt(mesh, preset, o = {}) {
    const b = this.spawn(preset, mesh.position, { external: mesh });
    Object.assign(b, { local: o.local, meltFn: o.melt, R: o.radius ?? BOMB.radius, dur: o.duration ?? BOMB.duration, onDone: o.onDone, onMiss: o.onMiss,
      s0: mesh.scale.x, state: 'held', stir: 0 });
    return b;
  }
  /** 손에서 놓기: 최근 움직임으로 던지는 속도 계산 */
  release(b) {
    if (!b || b.state !== 'held') return;
    b.state = 'fall'; b.holder = null;
    const h = b.hist;
    if (h.length >= 2) {
      const a = h[0], z = h[h.length - 1], dt = Math.max(1e-3, z.t - a.t);
      b.vel.set((z.p.x - a.p.x) / dt, (z.p.y - a.p.y) / dt, (z.p.z - a.p.z) / dt).clampLength(0, 3);
    }
    if (b.local) {                                         // v2: already in the water (or just above it) → it floats from here
      const pool = this.pools[0], Y = pool.fx.surfaceY, m = b.mesh;
      if (b.wet || m.position.y < Y + b.R * 0.5) { b.vel.multiplyScalar(0.3); b.pool = pool; if (!b.wet) this._splash(b); else this._toFloat(b); }
    }
  }
  /** 손으로 저으면 근처 배스밤이 그 방향으로 밀림 (p: 손끝, vx·vz: 손 속도 m/s) */
  push(p, vx, vz, reach = 0.09) {
    for (const b of this.list) {
      if (b.state !== 'float') continue;
      const d = Math.hypot(b.mesh.position.x - p.x, b.mesh.position.z - p.z);
      if (d > reach) continue;
      const f = (1 - d / reach) ** 2 * 0.06;
      b.vel.x += (vx * 0.4 - b.vel.x) * f; b.vel.z += (vz * 0.4 - b.vel.z) * f;
      b.spinV = (b.spinV ?? 0) + (vx * (b.mesh.position.z - p.z) - vz * (b.mesh.position.x - p.x)) * f * 8;
      b.vel.y -= Math.min(0.2, Math.hypot(vx, vz)) * f * 0.3;
      if (b.local) b.stir = Math.min(1.5, (b.stir ?? 0) + Math.hypot(vx, vz) * f * 3);   // v2: stirring around it melts it faster
      (b.pool ?? this.pools[0]).fx.agitate(Math.hypot(vx, vz) * f * 0.3);          // 살짝 출렁
    }
  }
  clear() { for (const b of this.list) this._remove(b); this.list.length = 0; }
  get fizz() { return this.list.reduce((m, b) => Math.max(m, b.state === 'float' ? this._rate(b) : b.wet && b.state === 'held' ? this._rate(b) * (0.3 + 0.7 * Math.min(1, (b.sp ?? 0) / 0.6)) : 0), 0); }

  /** 물 영역 밖으로 못 나가게: 테두리 · 뒷벽에 닿으면 바깥쪽 속도를 없애고 살짝 튕김 */
  _keepInside(b, r, gap = 0.012) {
    const p = b.mesh.position, need = r + gap;
    for (let it = 0; it < 3; it++) {                       // 모서리 · 구멍 근처는 몇 번 밀어냄
      const e = (b.pool ?? this.pools[0]).sim.edge(p.x, p.z);
      if (e.sd >= need) break;
      p.x -= e.nx * (need - e.sd); p.z -= e.nz * (need - e.sd);
      const vn = b.vel.x * e.nx + b.vel.z * e.nz;
      if (vn > 0) { b.vel.x -= e.nx * vn * 1.3; b.vel.z -= e.nz * vn * 1.3; }
    }
  }
  _rate(b) { return Math.pow(Math.max(0, 1 - b.prog), 0.65) * (0.75 + 0.25 * Math.sin(b.t * 5.3) * Math.sin(b.t * 2.1)); }
  _remove(b) {
    if (b.local) { b.mesh.visible = false; b.onDone?.(b); return; }   // v2: the game owns the model
    b.mesh.removeFromParent(); b.mesh.geometry.dispose(); b.mesh.material.dispose();
  }
  _meltShow(b, sc) {
    const m = b.mesh;
    if (b.meltFn) { m.scale.setScalar(b.s0 * sc); b.meltFn(b.prog); return; }
    m.scale.setScalar(sc);
    m.material.userData.u.uDis.value = 0.08 * b.prog + Math.max(0, b.prog - 0.55) * 1.6;
  }
  _toFloat(b) { const m = b.mesh, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); m.rotation.x = wrap(m.rotation.x); m.rotation.z = wrap(m.rotation.z); b.state = 'float'; b.t = Math.max(b.t, 0); }

  update(dt) {
    this.time += dt;
    const R = BOMB.radius;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i], m = b.mesh; b.t += dt;
      const pool = b.pool ?? this.pools[0], sim = pool.sim, fx = pool.fx, Y = fx.surfaceY;
      if (b.state === 'float') pool.idle = 0;                     // 녹는 동안은 그 수반 계속 계산
      else if (b.state !== 'floor') { const pl = this.pools.find((q) => q.sim.isInside(m.position.x, m.position.z, -0.05)); if (pl) pl.idle = 0; }   // 떨어질 곳(가장 위 수반)만 깨움
      if (b.state === 'held' && b.local) { this._heldInWater(b, dt, pool); if (b.prog >= 1) { this._remove(b); this.list.splice(i, 1); } continue; }
      if (b.state === 'held') {
        b.holder.getWorldPosition(m.position);
        b.hist.push({ t: this.time, p: m.position.clone() }); while (b.hist.length > 6) b.hist.shift();
        m.rotation.y += dt * 0.6; m.rotation.x += (1.1 - m.rotation.x) * Math.min(1, dt * 4);
        continue;
      }
      if (b.state === 'fall') {
        const R = b.R ?? BOMB.radius;
        b.vel.y -= 9.8 * dt; m.position.addScaledVector(b.vel, dt);
        m.rotation.x += dt * b.tumble.x; m.rotation.z += dt * b.tumble.y;
        let nearBasin = false, hit = null;
        for (const pl of this.pools) {
          if (!pl.sim.isInside(m.position.x, m.position.z, -0.05)) continue;
          nearBasin = true;
          const py = pl.fx.surfaceY;
          if (m.position.y - R * 0.4 <= py && m.position.y > py - 0.12 && b.vel.y < 0) { hit = pl; break; }
          if (m.position.y > py - 0.12) break;                   // 이 수면 위 → 아래 수반까지 내려가지 않음
        }
        if (hit) { b.pool = hit; this._splash(b); }
        else if (b.local && !nearBasin && m.position.y < this.pools[0].fx.surfaceY - 0.1) { b.state = 'gone'; this.list.splice(i, 1); b.onMiss?.(b); }
        else if (!nearBasin && m.position.y - R <= this.floorY) { m.position.y = this.floorY + R; b.state = 'floor'; b.t = 0; this.audio?.splash(0.2); }
        continue;
      }
      if (b.state === 'floor') {
        b.vel.multiplyScalar(Math.exp(-3 * dt)); b.vel.y = 0; m.position.addScaledVector(b.vel, dt);
        if (b.t > 2.5) { m.scale.multiplyScalar(Math.exp(-6 * dt)); if (m.scale.x < 0.05) { this._remove(b); this.list.splice(i, 1); } }
        continue;
      }
      // float: 녹는 중
      const RR = b.R ?? R;
      b.stir = (b.stir ?? 0) * Math.exp(-1.2 * dt);
      b.prog = Math.min(1, b.prog + dt / (b.dur ?? BOMB.duration) * (b.local ? 0.6 + 1.6 * Math.min(1, b.stir) : 1));   // v2: stirring melts it faster
      const rate = this._rate(b), sc = 1 - 0.72 * b.prog, r = RR * sc;
      this._meltShow(b, sc);
      if (!b.meltFn) m.material.userData.u.uFizz.value = rate;
      // 물 위 둥실 + 떠다님 (벽 · 테두리 피함)
      const p = m.position;
      b.vel.y += ((Y - r * 0.15 + 0.003 * Math.sin(b.t * 3.1)) - p.y) * 60 * dt; b.vel.y *= Math.exp(-6 * dt);
      b.wander.x += (Math.random() - 0.5) * dt * 0.06; b.wander.y += (Math.random() - 0.5) * dt * 0.06; b.wander.multiplyScalar(Math.exp(-1.2 * dt));
      b.vel.x += b.wander.x * dt; b.vel.z += b.wander.y * dt;
      const eg = sim.edge(p.x, p.z), needE = r + 0.03;
      if (eg.sd < needE) { b.vel.x -= eg.nx * (needE - eg.sd) * 8 * dt; b.vel.z -= eg.nz * (needE - eg.sd) * 8 * dt; }
      b.vel.x *= Math.exp(-0.9 * dt); b.vel.z *= Math.exp(-0.9 * dt);
      p.addScaledVector(b.vel, dt);
      this._keepInside(b, r);
      b.spinV = (b.spinV ?? 0) * Math.exp(-1.5 * dt); m.rotation.y += b.spin * dt * (0.08 + 0.12 * rate) + b.spinV * dt; const ke = Math.min(1, dt * 2.5); m.rotation.x += (0.06 * Math.sin(b.t * 0.9) - m.rotation.x) * ke; m.rotation.z += (0.06 * Math.cos(b.t * 0.7) - m.rotation.z) * ke;

      this._emit(b, p, r, rate, dt, sim, fx, Y);
      if (this.light) { this.light.color.lerp(b.avg, 0.05); }
      if (b.prog >= 1) { this._remove(b); this.list.splice(i, 1); }
    }
    if (this.light) {
      const a = Math.max(...this.pools.map((pl) => pl.fx.state.magicAmt));
      this.light.intensity = 0.02 + 0.08 * a * (0.85 + 0.15 * Math.sin(this.time * 7));
      if (a < 0.05) this.light.color.lerp(_c.set(1, 0.8, 0.5), 0.02);
    }
    for (const pl of this.pools) if (!this.list.some((b) => (b.state === 'float' || (b.state === 'held' && b.wet)) && b.pool === pl)) pl.fx.setBomb(null);
    this.audio?.update(this.fizz, this.time);
  }

  /** 녹는 배스밤에서 물감 · 거품 · 기포 · 반짝이가 풀려 나옴 (p: 배스밤 위치, r: 지금 반지름) */
  _emit(b, p, r, rate, dt, sim, fx, Y) {
    const m = b.mesh;
      // 물에 풀기: 소용돌이 없이 잔잔하게 바깥으로 번짐. 색은 시간 따라 바뀌어 동심원 띠 → 천천히 일렁여 마블 무늬
      const u = sim.toUv(p.x, p.z, _u), ru = sim.len(r), f = dt * 60;
      sim.addSwirl(u.x, u.y, ru * 4.0, (b.multi === 1 ? 0.025 : b.multi === 2 ? 0.035 : 0.11) * rate, 0.004 * b.spin);   // 무지개는 섞이지 않게 덜 돌림
      const band = b.t / 4.5, ci = Math.floor(band) % b.dye.length, cn = (ci + 1) % b.dye.length, w = band % 1;
      const col = _c2.copy(b.dye[ci]).lerp(b.dye[cn], Math.min(1, Math.max(0, (w - 0.7) / 0.3)));
      if (b.multi) {
        // 눈사람: 녹을수록 한쪽 부채꼴이 넓어지며 무지개 색이 나란히 한꺼번에 흘러나옴, 반대쪽은 하얀 거품
        const around = b.multi === 2;                                     // 별밤: 둘레 전체, 색이 번갈아 → 천천히 돌며 마블
        const fan = around ? Math.PI * 2 * (15 / 16) : 1.8 + 2.2 * Math.min(1, b.t / 14), n = around ? 12 : 14, side = b.side + m.rotation.y + (around ? b.t * 0.12 : 0);
        const grow = 0.5 + 0.5 * Math.min(1, b.t / 6);
        for (let k = 0; k < n; k++) {
          const s01 = k / (n - 1), a = side + (s01 - 0.5) * fan + Math.sin(b.t * 0.6 + k * 1.7) * 0.12;
          const ci = around ? Math.floor(k / 2) % b.dye.length : Math.min(b.dye.length - 1, Math.floor(s01 * b.dye.length));
          const cc = _c2.copy(b.dye[ci]);
          const rr = ru * (1.6 + 0.25 * Math.sin(b.t * 0.9 + k));
          const boost = cc.g > 0.5 && cc.b < 0.4 ? 1.7 : around && cc.r > 0.9 && cc.b > 0.6 ? 1.6 : 1.0;   // 분홍(별밤)도 파랑에 묻히지 않게           // 노랑 · 초록은 물빛에 묻히기 쉬워 더 진하게
          const amt = 0.12 * boost * rate * f * grow * (0.7 + 0.3 * Math.sin(b.t * 1.1 + k * 2.3));
          const pu = u.x + Math.cos(a) * rr, pv = u.y + Math.sin(a) * rr;
          sim.addDye(pu, pv, ru * 0.45, cc.r * amt, cc.g * amt, cc.b * amt, 0);
          sim.addVel(pu, pv, ru * 0.5, Math.cos(a) * sim.len(0.025) * rate, Math.sin(a) * sim.len(0.025) * rate);   // 바깥으로 줄줄이 → 색 띠가 안 섞이고 뻗음
        }
        if (around) { const cy = b.dye[1], ai = 0.03 * rate * f * grow; sim.addDye(u.x, u.y, ru * 1.5, cy.r * ai, cy.g * ai, cy.b * ai, 0.004 * rate * f); }   // 배스밤 바로 둘레 하늘색
        else sim.addDye(u.x - Math.cos(side) * ru * 1.3, u.y - Math.sin(side) * ru * 1.3, ru * 1.3, 0, 0, 0, 0.03 * rate * f);
      }
      const ring = b.multi ? 0 : 7;
      for (let k = 0; k < ring; k++) {
        const a = b.t * 0.12 * b.spin + (k / ring) * Math.PI * 2 + Math.sin(b.t * 0.7 + k) * 0.25;
        const ju = u.x + Math.cos(a) * ru * 1.35, jv = u.y + Math.sin(a) * ru * 1.35;
        const amt = 0.065 * rate * f * (0.6 + 0.4 * Math.sin(b.t * 1.3 + k * 2.1));
        sim.addDye(ju, jv, ru * 0.8, col.r * amt, col.g * amt, col.b * amt, 0);
      }
      sim.addDye(u.x, u.y, ru * 1.4, 0, 0, 0, (b.multi === 1 ? 0.008 : b.multi === 2 ? 0.006 : 0.022) * rate * f);   // 하얀 거품 (물에 남아 흐름 따라감)
      // 배스밤이 움직이면 둘레 물을 조금 끌고 감 → 거품은 뒤처져 꼬리처럼 남음 (관성)
      sim.addVel(u.x, u.y, ru * 1.6, sim.len(b.vel.x) * 0.3, sim.len(b.vel.z) * 0.3);
      for (let k = 0; k < 2; k++) {                                              // 보글보글 잔물결
        const a = Math.random() * Math.PI * 2, rr = ru * (1.1 + Math.random() * 0.6);
        sim.addWave(u.x + Math.cos(a) * rr, u.y + Math.sin(a) * rr, 0.006, (Math.random() - 0.3) * 0.0025 * rate);
      }
      fx.addTint(b.avg, dt * (b.multi ? 0.006 : 0.02) * rate);
      fx.setBomb(p, r, rate);
      fx.agitate(dt * 0.25 * rate);
      fx.pulseMagic(b.avg, 0.2 + 0.3 * rate);
      // 배스밤 둘레에서 톡톡 터지는 잔 탄산 기포 (가끔)
      if (Math.random() < rate * 0.35) {
        const a = Math.random() * Math.PI * 2, rr = r * (1.0 + Math.random() * 0.5);
        fx.bubbles.spawn(p.x + Math.cos(a) * rr, Y + 0.0015, p.z + Math.sin(a) * rr, Math.cos(a) * 0.01, 0, Math.sin(a) * 0.01,
          { size: 0.0015 + Math.random() * 0.0015, life: 0.2 + Math.random() * 0.3, kind: 0, drag: 3 });
      }
      // 부스러져 떨어지는 가루 조각 (배스밤 색, 물에 닿으면 가라앉아 사라짐)
      if (Math.random() < rate * dt * 2) {
        const a = Math.random() * Math.PI * 2, c = b.mesh.material?.userData.u?.uSpeck.value ?? (b.speck ??= new THREE.Color(b.preset.speck));
        const sh = new THREE.Color(b.preset.shell);
        const cc = Math.random() < 0.3 ? c : sh;
        fx.bubbles.spawn(p.x + Math.cos(a) * r * 0.9, p.y + r * 0.2, p.z + Math.sin(a) * r * 0.9, Math.cos(a) * 0.02, 0.02, Math.sin(a) * 0.02,
          { color: [cc.r, cc.g, cc.b], size: 0.0025 + Math.random() * 0.002, life: 1.2, kind: 1, grav: 0.4, drag: 2, floorY: Y - 0.004 });
      }
      if (Math.random() < rate * dt * (b.glitter ? 2.2 : 0.7)) {
        const c = b.glitter && Math.random() < 0.7 ? b.glitter : b.dye[Math.floor(Math.random() * b.dye.length)];
        fx.sparks.spawn(p.x + (Math.random() - 0.5) * r, Y + 0.01, p.z + (Math.random() - 0.5) * r,
          (Math.random() - 0.5) * 0.015, 0.03 + Math.random() * 0.04, (Math.random() - 0.5) * 0.015,
          { color: c === b.glitter ? [c.r * 0.8, c.g * 0.8, c.b * 0.8] : [0.55 + c.r * 0.15, 0.48 + c.g * 0.15, 0.36 + c.b * 0.15], size: 0.003 + Math.random() * (c === b.glitter ? 0.002 : 0.003), life: 2 + Math.random() * 2.5, kind: 2 });
      }
  }

  /** v2: the player holds the bath bomb in the water and stirs with it. Its melting and colour follow the stirring. */
  _heldInWater(b, dt, pool) {
    const m = b.mesh, sim = pool.sim, fx = pool.fx, Y = fx.surfaceY, p = b.local(_v);
    b.hist.push({ t: this.time, p: p.clone() }); while (b.hist.length > 6) b.hist.shift();
    const wet = sim.isInside(p.x, p.z, 0) && p.y < Y + b.R * 0.35 && p.y > Y - 0.25;
    if (wet && !b.wet) { b.pool = pool; const u = sim.toUv(p.x, p.z, _u), c = b.multi ? b.avg : b.dye[0], ru = sim.len(b.R); sim.addDye(u.x, u.y, ru * 1.2, c.r * 0.2, c.g * 0.2, c.b * 0.2, 0.15); fx.pulseMagic(b.avg, 0.7); }
    b.wet = wet;
    if (!wet) { b.sp = 0; return; }
    pool.idle = 0;
    const h = b.hist, a0 = h[0], z = h[h.length - 1], ht = Math.max(1e-3, z.t - a0.t);
    const sp = h.length > 1 ? Math.hypot(z.p.x - a0.p.x, z.p.z - a0.p.z) / ht : 0;
    b.sp = sp;
    const k = Math.min(1, sp / 0.6);                                    // how hard it is being stirred
    b.prog = Math.min(1, b.prog + dt / b.dur * (0.15 + 2.2 * k));
    b.t += dt;
    const rate = this._rate(b) * (0.25 + 0.75 * k), sc = 1 - 0.72 * b.prog, r = b.R * sc;
    this._meltShow(b, sc);
    this._emit(b, p, r, rate, dt, sim, fx, Y);
    if (this.light) this.light.color.lerp(b.avg, 0.05);
  }

  _splash(b) {
    const pool = b.pool ?? this.pools[0], sim = pool.sim, fx = pool.fx, m = b.mesh, Y = fx.surfaceY;
    // 물 안으로 끌어들임
    this._keepInside(b, b.R ?? BOMB.radius, 0.03);
    const speed = Math.min(4, Math.abs(b.vel.y) + 0.5);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); m.rotation.x = wrap(m.rotation.x); m.rotation.z = wrap(m.rotation.z);
    b.state = 'float'; b.t = 0; b.vel.set(b.vel.x * 0.25, -speed * 0.15, b.vel.z * 0.25);
    const u = sim.toUv(m.position.x, m.position.z, _u), ru = sim.len(b.R ?? BOMB.radius);
    sim.addWave(u.x, u.y, ru * 1.6, -0.05 * Math.min(1.5, speed / 2));
    sim.addSwirl(u.x, u.y, ru * 3, 0.18, 0);
    const c = b.multi ? b.avg : b.dye[0]; sim.addDye(u.x, u.y, ru * 1.5, c.r * 0.38, c.g * 0.38, c.b * 0.38, 0.38);
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2, s = 0.25 + Math.random() * 0.55 * Math.min(1.5, speed / 2);
      fx.bubbles.spawn(m.position.x + Math.cos(a) * 0.02, Y + 0.01, m.position.z + Math.sin(a) * 0.02,
        Math.cos(a) * s * 0.45, 0.6 + Math.random() * 0.9 * Math.min(1.5, speed / 2), Math.sin(a) * s * 0.45,
        { color: [0.8, 0.95, 1], size: 0.004 + Math.random() * 0.005, life: 1.2, kind: 1, grav: 9.8, floorY: Y - 0.005 });
    }
    fx.pulseMagic(b.avg, 1); fx.agitate(0.6);
    this.audio?.plop(Math.min(1, speed / 2.5));
    this.onHaptic?.(0.6, 60);
  }
}
const _c = new THREE.Color(), _c2 = new THREE.Color();
