/**
 * 물 젓기 — GiftBasin_Vanity 데모의 Stirrer 를 그대로 옮김 (마우스 · 손가락 · 컨트롤러 · 손에 든 배스밤 공통)
 * v2: 좌표는 세면대 기준 (BasinWaterFX 의 frame). 손끝 월드 위치는 frame.worldToLocal 로 바꿔서 넣음.
 */
import * as THREE from 'three';

const _uv = new THREE.Vector2();

export class Stirrer {
  /** pool: { sim, fx, idle }, bombs: BathBombs, audio: BasinAudio, haptic(src, amp, ms) */
  constructor(pool, bombs, audio, haptic = null, src = null) {
    this.pool = pool; this.bombs = bombs; this.audio = audio; this.haptic = haptic; this.src = src;
    this.prev = new THREE.Vector3(); this.inWater = false; this.has = false; this.cool = 0;
  }
  /** p: 세면대 기준 위치 (손끝). dt 초. 물에 들어가 있으면 true */
  feed(p, dt) {
    const sim = this.pool.sim, fx = this.pool.fx, Y = fx.surfaceY, audio = this.audio, bombs = this.bombs;
    const haptic = (src, a, ms) => this.haptic?.(src, a, ms);
    if (Math.abs(p.y - Y) < 0.25 && sim.isInside(p.x, p.z, -0.03)) this.pool.idle = 0;   // 손이 물 가까이 → 깨움
    const inside = sim.isInside(p.x, p.z, 0.008) && p.y < Y + 0.006 && p.y > Y - 0.22;
    this.cool = Math.max(0, this.cool - dt);
    if (this.has && dt > 0) {
      const vx = (p.x - this.prev.x) / dt, vy = (p.y - this.prev.y) / dt, vz = (p.z - this.prev.z) / dt;
      const sp = Math.hypot(vx, vz);
      const u = sim.toUv(p.x, p.z, _uv);
      if (inside && !this.inWater) {                          // 첨벙: 들어가는 빠르기만큼
        const s = Math.min(1.5, Math.abs(vy) * 0.8 + sp * 0.4 + 0.15);
        sim.addWave(u.x, u.y, 0.025, -0.018 * s); sim.addDye(u.x, u.y, 0.02, 0, 0, 0, 0.08 * s);
        fx.agitate(0.25 * s);
        if (this.cool === 0) { audio?.splash(s); haptic(this.src, 0.4 * s, 40); this.cool = 0.15; }
        for (let k = 0; k < 3 * s; k++) {
          const a = Math.random() * 6.283, v = 0.2 + Math.random() * 0.4;
          fx.bubbles.spawn(p.x, Y + 0.005, p.z, Math.cos(a) * v * 0.4, 0.4 + Math.random() * 0.6 * s, Math.sin(a) * v * 0.4,
            { color: [0.8, 0.95, 1], size: 0.003 + Math.random() * 0.004, life: 1, kind: 1, grav: 9.8, floorY: Y - 0.005 });
        }
      }
      if (inside) {
        const k = Math.min(1, sp / 1.2);
        sim.addVel(u.x, u.y, 0.035, sim.len(vx) * 0.4, sim.len(vz) * 0.4);
        audio?.stir?.(Math.hypot(sp, Math.abs(vy) * 0.5), dt);                 // v2: the sound of water moved by a hand
        bombs?.push(p, vx, vz);
        fx.agitate(Math.min(1.5, sp) * dt * 1.2);
        sim.addWave(u.x, u.y, 0.018, -0.004 * k - 0.0008);
        if (sp > 0.3) sim.addDye(u.x, u.y, 0.02, 0, 0, 0, 0.012 * k);
        if (sp > 0.8 && Math.random() < k * 0.25) {
          fx.bubbles.spawn(p.x, Y + 0.004, p.z, vx * 0.3, 0.25 + Math.random() * 0.3, vz * 0.3,
            { color: [0.8, 0.95, 1], size: 0.003, life: 0.8, kind: 1, grav: 9.8, floorY: Y - 0.005 });
        }
        if (this.src && sp > 0.15) haptic(this.src, 0.06 + 0.2 * k, 16);
      }
    }
    this.inWater = inside; this.prev.copy(p); this.has = true;
    return inside;
  }
  reset() { this.has = false; this.inWater = false; }
}
