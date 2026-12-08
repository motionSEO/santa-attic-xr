// hand-letter.js — WebXR 손 추적 손편지 모듈 (Three.js r160+, Meta Quest 3 손 추적)
//
//   빛바랜 양피지 그림편지가 책상 위에 평평하게 놓인 채 나타난다. 머리말 "Dear Stranger..." (Post 글꼴)
//   · 왼쪽 물감 통 5색(빨강·초록·파랑·하양·검정)에 깃펜 끝을 담그면 그 색으로 그려짐
//   · 퀘스트: 깃펜을 꼬집거나 쥐면 → 엄지·검지·중지가 맞닿는 자리에 거의 수직으로 딱 잡힘 (실제 연필 잡기)
//     PC(XR 세션 밖): 마우스를 누른 채 끌면 써짐
//   · 연필 끝이 종이에 닿으면 써짐 (손 떨림은 One Euro 필터로 걸러 냄)
//   · 편지지 오른쪽에 붙은 [각도] 손잡이 · [지우기] · [보내기] (보내기는 맨 아래, 내 쪽)
//   · 바닥까지 내려오는 받침 + 그림자 (멀미 줄이기)
//   · 보내면: 책상 위에서 두 번 접힘 → 봉투 속으로 → 날개가 닫히고 → 도장으로 밀랍 봉인 → 봉투는 책상 위에 남음
//
//   가장 쉬운 사용법: createHandLetter({ renderer, scene, camera })  → README.md 참고
//   편지는 저장·전송하지 않는다. 필요하면 getImage() 로 PNG 를 직접 받아 쓰면 된다.
import * as THREE from 'three';

const W = 0.378, H = 0.266;             // 편지지 크기(m) — 가로로 긴 그림편지 (paper.webp 비율, 처음 0.54×0.38 의 0.7배)
// 종이 캔버스: 가로 2048px (가까이서 봐도 획이 깨지지 않게)
const S = 2;
const CW = 2048, CH = Math.round(CW * H / W);
const PXM = CW / W / 3100;              // 획 굵기 보정 (예전 큰 종이 기준 1)
// 잉크는 따로 1024px 한 겹에 그리고, 바뀐 것을 GPU 로 올리는 건 초당 30번까지만
// (2048px 종이 전체를 획마다 다시 올리던 것이 퀘스트 렉의 큰 원인이었다)
const IK = 0.5, IW = Math.round(CW * IK), IH = Math.round(CH * IK);
const INK_UPLOAD = 1 / 30;
const TILT = THREE.MathUtils.degToRad(90);   // 책상 위에 평평하게 놓인 편지
// 거울(경계면) 좌표에서 편지지 자리: 눈에서 약 0.3m 아래, 나에게서 약 0.4m 앞 (손을 뻗어 쓰기 편한 거리)
// (경계면은 눈높이 −0.1m, 나에게서 0.55m 앞에 있다)
// 받침 좌표에서 편지지 자리: 눈에서 약 0.33m 아래, 나에게서 약 0.55m 앞 (팔을 편하게 뻗으면 닿는 거리)
// 눕힌 편지지: 가운데가 눈에서 약 0.5m 아래, 나에게서 약 0.45m 앞 (책상 높이)
const LOCAL_POS = new THREE.Vector3(0, -0.4, 0.1);

// 연필 끝 ↔ 종이: 닿음/떨어짐 거리(히스테리시스), 종이 뒤로 넘어가도 되는 깊이, 고리를 보여 주는 거리
// 연필 끝이 종이 면에 실제로 닿아야(0mm) 써지고, 1cm 떨어지면 멈춘다
// v2: friendlier contact for first-timers (like a real nib): it starts writing 4 mm before the surface (hand tracking jitters
// and there is no paper to feel). Lifting stops the ink at once: as soon as the (unsmoothed) tip is UP above the paper no more
// ink is added — no hold time and no smoothing lag, so nothing trails after the pen leaves the paper. The 4 mm gap between
// DOWN and UP is the only jitter guard.
const DOWN = 0.004, UP = 0.008, BEHIND = 0.035, HOVER = 0.05;
// 잡기 = 꼬집기(엄지 끝 ↔ 검지 끝) 또는 손 전체로 쥐기(손가락 굽힘). 켜짐/꺼짐 기준을 달리 둬서 깜빡이지 않게
// (퀘스트에서는 힘을 뺀 손도 손가락이 살짝 굽어 있어서 쥐기 기준을 높게 — 낮으면 손을 펴도 계속 쥔 걸로 읽혀 놓아지지 않았다)
const PINCH_ON = 0.025, PINCH_OFF = 0.038, CURL_ON = 0.72, CURL_OFF = 0.55, GRAB_REACH = 0.09;
// 손 추적이 잠깐 끊기거나 손가락이 살짝 벌어져도 이 시간 안에는 연필·손잡이를 놓치지 않는다
const LET_GO = 0.12;
// 손잡이: 놓은 뒤 이 시간 동안은 다시 잡히지 않음
const HANDLE_COOL = 0.9;
// 연필: 길이, 잡는 자리에서 끝까지
const PENCIL_LEN = 0.18, GRIP_TO_TIP = 0.03;    // 깃펜 길이, 세 손가락이 맞닿는 자리에서 펜 끝까지 (실제 연필 잡기 ≈ 3cm)
// 쥔 펜이 종이와 이루는 각도: 거의 수직 (손이 어떻게 기울든 이 각도로 선다)
const PEN_ELEV = THREE.MathUtils.degToRad(78);
// 잡은 손에서 연필 끝까지 — 손가락이 종이에 닿기 전에 연필 끝이 먼저 닿도록 조금 길게
const PEN_REACH = 0.06;
// 자동 연필 자세: 쥔 자리에서 연필 끝까지
const PEN_TIP_OUT = 0.04;
const HOLD = { clear: 1.0, send: 0.7 };
// 손잡이로 맞출 수 있는 범위 (거울 좌표)
const TILT_MIN = 0, TILT_MAX = THREE.MathUtils.degToRad(90);
const Y_MIN = -0.55, Y_MAX = 0.05, Z_MIN = -0.25, Z_MAX = 0.3;
const HANDLE_REACH = 0.1;
const STORE_KEY_DEFAULT = 'hand-letter-pose-v4';   // v4: 기본이 평평하게 바뀜
// 머리말 글꼴 (Post, Apache License 2.0). 기본은 이 모듈 옆의 Post.otf — 옵션 fontUrl 로 바꿀 수 있다
let DEFAULT_FONT_URL = null;
try { DEFAULT_FONT_URL = new URL('./Post.otf', import.meta.url).href; } catch { /* 번들러에 따라 없음 */ }
const TITLE_FONT = '"HandLetterPost", "Snell Roundhand", "Segoe Script", cursive';
const fontLoads = new Map();
// 편지지 그림 (양피지). 기본은 이 모듈 옆의 paper.webp — 옵션 paperUrl 로 바꿀 수 있다. 없으면 코드로 그린 종이
let DEFAULT_PAPER_URL = null;
try { DEFAULT_PAPER_URL = new URL('./paper.webp', import.meta.url).href; } catch { /* 번들러에 따라 없음 */ }

const INK = '#3a2414';   // 세피아 잉크
const BTN_W = 0.1, BTN_H = 0.04;
// 물감 통: 빨강 · 초록 · 파랑 · 하양 · 검정 (편지지 왼쪽 가장자리에 붙어 있음)
const PAINTS = ['#c62828', '#2e7d32', '#1565c0', '#f7f3ea', '#141414'];
const POT_R = 0.017, POT_H = 0.022;
const SIDE_X = (w) => W / 2 + 0.008 + w / 2;   // 편지지 오른쪽 가장자리에 붙는 자리
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const TEXT = {
  ko: { dear: 'Dear Stranger...', clear: 'Clear', send: 'Send', tilt: 'Angle', font: '"Noto Sans KR", "Malgun Gothic", sans-serif' },
  en: { dear: 'Dear Stranger...', clear: 'Clear', send: 'Send', tilt: 'Angle', font: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
};

const _l = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _inv = new THREE.Matrix4();
const _m4 = new THREE.Matrix4();
const _Y = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3();
const _hx = new THREE.Vector3(), _ha = new THREE.Vector3(), _hy = new THREE.Vector3(), _hz = new THREE.Vector3();
const _hf = new THREE.Matrix4(), _pm = new THREE.Matrix4(), _pm2 = new THREE.Matrix4();
const _hp = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hs = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _tr = new THREE.Vector3(), _wb = new THREE.Vector3(), _pn = new THREE.Vector3(), _ld = new THREE.Vector3(), _pd = new THREE.Vector3();

// One Euro 필터 — 손 추적 떨림 제거 (Casiez et al. 2012)
// ── 펜촉이 종이를 긁는 소리 (소리 파일 없이 Web Audio 로 합성) ──
//   펜 끝이 편지지에 닿아 있는 동안만 난다. 빨리 그을수록 크고 밝게, 떼면 곧바로 사라진다.
//   종이 결(섬유)에 걸리는 사각사각한 알갱이 소리를 2초짜리 고리 버퍼로 만들어 계속 돌리고,
//   속도에 따라 음량·밝기·재생 속도만 바꾼다. 펜 끝 위치에서 3D 로 들림 (window.Audio3D 가 있으면 같은 리스너).
class PaperScratch {
  constructor() { this.ctx = null; this.src = null; this.idle = 0; this.speed = 0; }
  ac() {
    if (!this.ctx) {
      try { this.ctx = window.Audio3D?.ctx ?? new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  buffer(c) {
    if (this.buf) return this.buf;
    const n = Math.ceil(c.sampleRate * 2), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let env = 0, tgt = 0.4, hold = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      if (--hold <= 0) { tgt = 0.25 + Math.random() * 0.75; hold = (c.sampleRate * (0.004 + Math.random() * 0.02)) | 0; }   // 종이 결: 몇 ms 마다 마찰이 바뀜
      env += (tgt - env) * 0.004;
      let v = (Math.random() * 2 - 1) * env;
      if (Math.random() < 0.0009) v += (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.6);   // 섬유에 걸리는 작은 '틱'
      d[i] = v - prev * 0.35; prev = v;                                          // 살짝 고역 강조 → 사각사각
    }
    const fade = (c.sampleRate * 0.03) | 0;                                      // 이음매 없이 돌도록 끝과 처음을 겹침
    for (let i = 0; i < fade; i++) { const k = i / fade; d[n - fade + i] = d[n - fade + i] * (1 - k) + d[i] * k; }
    return (this.buf = b);
  }
  start(c) {
    const s = c.createBufferSource(); s.buffer = this.buffer(c); s.loop = true;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700; hp.Q.value = 0.7;
    const bp = c.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 3200; bp.Q.value = 0.9; bp.gain.value = 6;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000; lp.Q.value = 0.5;
    const g = c.createGain(); g.gain.value = 0;
    s.connect(hp); hp.connect(bp); bp.connect(lp); lp.connect(g);
    let pn = null;
    if (window.Audio3D?.panner && window.Audio3D.ctx === c) { pn = window.Audio3D.panner(0.4, 1.2); g.connect(pn); pn.connect(c.destination); }
    else g.connect(c.destination);
    s.start(0, Math.random() * 1.5);
    Object.assign(this, { src: s, bp, lp, g, pn, idle: 0 });
  }
  stop() {
    try { this.src.stop(); } catch (e) {}
    for (const n of [this.src, this.bp, this.lp, this.g, this.pn]) n?.disconnect();
    this.src = null;
  }
  /** 매 프레임: down = 펜 끝이 종이에 닿아 있음, speed = 종이 위 펜 끝 속도(m/s), at = 펜 끝 월드 위치 */
  update(dt, down, speed, at) {
    if (!down && !this.src) return;
    const c = this.ac(); if (!c) return;
    if (!this.src) { if (c.state !== 'running') return; this.start(c); }
    this.speed += ((down ? speed : 0) - this.speed) * Math.min(1, dt * 18);
    const k = Math.min(1, this.speed / 0.35);                                    // 0.35 m/s 쯤이면 최대
    const vol = down ? 0.05 + 0.5 * Math.sqrt(k) : 0;                            // 닿아만 있어도 아주 작게 사각
    const t = c.currentTime;
    this.g.gain.setTargetAtTime(vol, t, down ? 0.02 : 0.03);
    this.bp.frequency.setTargetAtTime(2200 + 3000 * k, t, 0.05);
    this.lp.frequency.setTargetAtTime(3800 + 4500 * k, t, 0.05);
    this.src.playbackRate.setTargetAtTime(0.8 + 0.5 * k, t, 0.05);
    if (this.pn && at) window.Audio3D.setPos(this.pn, at);
    this.idle = down ? 0 : this.idle + dt;
    if (this.idle > 0.5) this.stop();                                            // 떼고 잠시 뒤 노드 정리 (퀘스트 CPU 아끼기)
  }
}

class OneEuro {
  constructor(minCutoff = 1.0, beta = 6.0, dCutoff = 1.0) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.x = null; this.dx = new THREE.Vector3();
  }
  reset() { this.x = null; this.dx.set(0, 0, 0); }
  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  filter(v, dt) {
    if (!this.x) { this.x = v.clone(); return this.x; }
    const d = _v.copy(v).sub(this.x).divideScalar(Math.max(dt, 1e-4));
    this.dx.lerp(d, OneEuro.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * this.dx.length();
    this.x.lerp(v, OneEuro.alpha(cutoff, dt));
    return this.x;
  }
}

export class HandLetter {
  /**
   * 핵심 클래스 — 손 관절 위치를 직접 넣어 주는 방식 (자세한 건 README).
   * 대부분은 아래 createHandLetter() 를 쓰면 된다.
   * @param {THREE.Object3D} zone  받침(anchor). 편지지는 이 좌표계에 놓인다 (+z 가 사용자 쪽, 원점 = 눈높이 −0.1m 정면)
   * @param {object} [opts]
   * @param {'ko'|'en'} [opts.lang]
   * @param {object} [opts.texts]       { dear, clear, send, tilt, move, font } 일부만 바꿔도 됨
   * @param {string|null} [opts.storageKey]  각도·위치를 기억할 localStorage 키 (null 이면 기억 안 함)
   */
  constructor(zone, opts = {}) {
    if (typeof opts === 'string') opts = { lang: opts };
    const lang = opts.lang ?? 'en';
    this.zone = zone;
    this.t = { ...(TEXT[lang] ?? TEXT.en), ...(opts.texts ?? {}) };
    this.lang = lang;
    this.storeKey = opts.storageKey === undefined ? STORE_KEY_DEFAULT : opts.storageKey;
    this.useStand = opts.stand !== false;   // 책상이 있으면 받침·그림자는 안 보이게
    this.state = 'hidden';     // hidden | showing | writing | sending | sent
    this.alpha = 0;
    this.sendT = 0;
    this.onSend = null;        // () => void   봉투 날개가 닫히는 순간
    this.onStroke = null;      // (speed) => void   쓰는 중 (소리)
    this.inked = false;
    this.pen = { down: false, last: null };
    this.scratch = new PaperScratch();   // 펜이 종이에 닿아 있는 동안 나는 종이 긁는 소리
    this._prevTip = null;
    this.held = -1;            // 연필을 쥔 손 (0/1), 없으면 -1
    this.grab = [0, 1].map(() => ({ pinch: false, fist: false, on: false, onset: false, off: 0 }));
    this.tipFilter = new OneEuro();
    this.press = { clear: 0, send: 0 };

    // 종이: 바탕(줄·머리말, 고정)과 잉크(투명, 따로 한 겹)
    this.base = document.createElement('canvas');
    this.base.width = CW; this.base.height = CH;
    this.ink = document.createElement('canvas');
    this.ink.width = IW; this.ink.height = IH;
    this.ictx = this.ink.getContext('2d');
    this.ictx.lineCap = this.ictx.lineJoin = 'round';
    this.ictx.strokeStyle = INK;
    this.drawBase();
    this.loadFont(opts.fontUrl === undefined ? DEFAULT_FONT_URL : opts.fontUrl);
    this.loadPaper(opts.paperUrl === undefined ? DEFAULT_PAPER_URL : opts.paperUrl);
    this.tex = new THREE.CanvasTexture(this.base);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    this.inkTex = new THREE.CanvasTexture(this.ink);
    this.inkTex.colorSpace = THREE.SRGBColorSpace;
    this.inkTex.anisotropy = 4;
    this.inkAge = 0;
    this.dirty = true;

    this.group = new THREE.Group();
    this.group.visible = false;
    zone.add(this.group);
    this.paper = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.04 })
    );
    this.paper.renderOrder = 32;
    this.group.add(this.paper);

    // 받침: 편지지 아래 모서리에서 바닥까지 가는 기둥 + 바닥의 옅은 그림자
    //   공중에 뜬 판보다 "바닥에 놓인 물건"이 훨씬 덜 어지럽다
    this.floorY = -1.4;
    const standMat = new THREE.MeshBasicMaterial({ color: '#b79a74', transparent: true, opacity: 0 });
    this.stand = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 1, 10), standMat);
    this.stand.renderOrder = 31;
    zone.add(this.stand);
    const shadowCv = document.createElement('canvas');
    shadowCv.width = shadowCv.height = 128;
    const sg = shadowCv.getContext('2d');
    const grd = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(120,85,45,0.4)');
    grd.addColorStop(1, 'rgba(120,85,45,0)');
    sg.fillStyle = grd; sg.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCv);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.6),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 30;
    zone.add(this.shadow);
    this.inkMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.MeshBasicMaterial({ map: this.inkTex, transparent: true, opacity: 0, depthWrite: false })
    );
    this.inkMesh.position.z = 0.0008;
    this.inkMesh.renderOrder = 32.5;
    this.paper.add(this.inkMesh);

    // 단추: 편지지 오른쪽 가장자리에 붙여서 — 보내기는 맨 아래(내 쪽), 지우기는 그 위
    this.buttons = ['clear', 'send'].map((name) => {
      const cv = document.createElement('canvas');
      cv.width = 320; cv.height = 112;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(BTN_W, BTN_H),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false })
      );
      mesh.position.set(SIDE_X(BTN_W), name === 'send' ? -H / 2 + 0.03 : -H / 2 + 0.085, 0.002);
      mesh.renderOrder = 33;
      this.paper.add(mesh);
      return { name, cv, tex, mesh, drawn: -1 };
    });

    // 물감 통: 펜 끝을 담그면 그 색으로 (편지지와 같은 면 위에 서 있음)
    this.potGroup = new THREE.Group();
    this.paper.add(this.potGroup);
    this.pots = PAINTS.map((color, k) => {
      const x = -W / 2 - 0.012 - POT_R, y = 0.1 - k * 0.05;   // 5개가 편지지 높이(0.266m) 안에
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(POT_R, POT_R * 0.92, POT_H, 24),
        new THREE.MeshStandardMaterial({ color: '#d8c8aa', roughness: 0.6 }));
      jar.rotation.x = Math.PI / 2;
      jar.position.set(x, y, POT_H / 2);
      const paint = new THREE.Mesh(new THREE.CircleGeometry(POT_R * 0.84, 24),
        new THREE.MeshStandardMaterial({ color, roughness: 0.35 }));
      paint.position.set(x, y, POT_H + 0.0006);
      this.potGroup.add(jar, paint);
      return { color, x, y };
    });
    this.potRing = new THREE.Mesh(new THREE.RingGeometry(POT_R + 0.003, POT_R + 0.007, 32),
      new THREE.MeshBasicMaterial({ color: '#c9a45c', side: THREE.DoubleSide }));
    this.potRing.position.z = 0.002;
    this.potGroup.add(this.potRing);
    this.potGroup.traverse((o) => { if (o.isMesh) { o.renderOrder = 33; o.material.transparent = true; o.material.opacity = 0; } });

    // 펜 끝 자리 고리 (종이에 닿기 전)
    this.cursor = new THREE.Mesh(
      new THREE.RingGeometry(0.004, 0.006, 24),
      new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
    );
    this.cursor.renderOrder = 34;
    this.cursor.visible = false;
    this.paper.add(this.cursor);

    // 깃펜: 금속 펜촉(끝에 물감 한 방울) + 깃대 + 깃털. +Y 가 펜 끝 방향 (이름은 pencil 그대로)
    this.pencil = new THREE.Group();
    const L = PENCIL_LEN;
    const nib = new THREE.Mesh(new THREE.ConeGeometry(0.0028, 0.018, 12),
      new THREE.MeshStandardMaterial({ color: '#8d8a84', metalness: 0.6, roughness: 0.35 }));
    nib.position.y = L / 2 - 0.009;
    this.nibInk = new THREE.Mesh(new THREE.SphereGeometry(0.0019, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.3 }));
    this.nibInk.position.y = L / 2 - 0.0045;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0027, L - 0.018, 8),
      new THREE.MeshStandardMaterial({ color: '#e9dfc8', roughness: 0.5 }));
    shaft.position.y = -0.009;
    this.pencil.add(nib, this.nibInk, shaft);
    // 깃털: 펜 윗부분 3/5 에 비대칭 잎 모양 두 장
    const y0 = -L / 2, len = L * 0.62;
    const vane = new THREE.Shape();
    vane.moveTo(0, 0);
    vane.quadraticCurveTo(0.026, len * 0.3, 0.007, len);
    vane.lineTo(0, len);
    vane.quadraticCurveTo(-0.013, len * 0.45, 0, 0);
    const vaneGeo = new THREE.ShapeGeometry(vane, 12);
    const featherMat = new THREE.MeshStandardMaterial({ color: '#fffaf0', emissive: '#3a342a', roughness: 0.9, side: THREE.DoubleSide });
    for (const ry of [0, 0.7]) {
      const f = new THREE.Mesh(vaneGeo, featherMat.clone());
      f.position.y = y0;
      f.rotation.y = ry;
      this.pencil.add(f);
    }
    this.pencil.traverse((o) => { if (o.isMesh) { o.renderOrder = 35; o.material.transparent = true; o.material.opacity = 0; } });
    this.pencil.visible = false;
    zone.add(this.pencil);
    this.pencilHome = new THREE.Vector3();
    this.pencilQuatHome = new THREE.Quaternion();
    this.tip = new THREE.Vector3();

    // 손잡이: 각도(부채꼴 그림) 하나 — 편지지 오른쪽 가장자리에 바로 붙어 있다
    this.handles = [
      { kind: 'tilt', w: 0.06, h: 0.13, at: new THREE.Vector3(SIDE_X(0.06), 0.1, 0.002) },
    ].map((hd) => {
      const cv = document.createElement('canvas');
      const vertical = hd.h > hd.w;
      cv.width = Math.round(hd.w * 3000); cv.height = Math.round(hd.h * 3000);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(hd.w, hd.h),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }));
      mesh.position.copy(hd.at);
      mesh.renderOrder = 33;
      this.group.add(mesh);
      const h = { ...hd, cv, tex, mesh, vertical, hot: 0, drawn: -1 };
      this.drawHandle(h);
      return h;
    });
    this.adjust = null;        // { hand, kind, startGrip, startPos }
    this.setInk(PAINTS[4]);   // 처음 색: 검정
    this.pose = { tilt: TILT, pos: LOCAL_POS.clone() };
    this.userPose = null;   // 손으로 맞춘 자세 (PC 화면용 자세로 바꿨다가 되돌릴 때)
    try {
      const saved = this.storeKey ? JSON.parse(localStorage.getItem(this.storeKey) || 'null') : null;
      if (saved && [saved.tilt, saved.y, saved.z].every(Number.isFinite)) {
        this.pose.tilt = THREE.MathUtils.clamp(saved.tilt, TILT_MIN, TILT_MAX);
        this.pose.pos.set(0, THREE.MathUtils.clamp(saved.y, Y_MIN, Y_MAX), THREE.MathUtils.clamp(saved.z, Z_MIN, Z_MAX));
      }
    } catch { /* 기억된 자리 없음 → 기본 자리 */ }
    this.userPose = { tilt: this.pose.tilt, pos: this.pose.pos.clone() };
    this.place();
  }

  drawHandle(h) {
    const key = Math.round(h.hot * 10);
    if (key === h.drawn) return;
    h.drawn = key;
    const g = h.cv.getContext('2d');
    const { width: w, height: hh } = h.cv;
    g.clearRect(0, 0, w, hh);
    g.fillStyle = `rgba(139,94,52,${0.55 + 0.4 * h.hot})`;
    roundRect(g, 6, 6, w - 12, hh - 12, Math.min(w, hh) * 0.3); g.fill();
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineCap = g.lineJoin = 'round';
    const u = Math.min(w, hh);                       // 그림 크기 기준
    if (h.kind === 'tilt') {
      // 부채꼴: 바닥 축에서 위로 펼쳐진 각도 + 끝에 굽은 화살표 → "기울기"
      const cx = w * 0.3, cy = hh * 0.55, R = u * 0.6;
      g.globalAlpha = 0.35;
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + 1.1); g.closePath(); g.fill();
      g.globalAlpha = 1;
      g.lineWidth = u * 0.07;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - R); g.stroke();                       // 세운 면
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + R * Math.sin(1.1), cy - R * Math.cos(1.1)); g.stroke();   // 눕힌 면
      g.beginPath(); g.moveTo(cx - u * 0.12, cy); g.lineTo(cx + R * 0.9, cy); g.stroke();      // 바닥 축
      g.beginPath(); g.arc(cx, cy, R * 0.72, -Math.PI / 2 + 0.15, -Math.PI / 2 + 0.95); g.stroke();   // 굽은 화살
      const a = -Math.PI / 2 + 0.95, ax = cx + R * 0.72 * Math.cos(a), ay = cy + R * 0.72 * Math.sin(a);
      g.beginPath(); g.moveTo(ax - u * 0.11, ay - u * 0.02); g.lineTo(ax, ay); g.lineTo(ax - u * 0.02, ay - u * 0.12); g.stroke();
    } else {
      // 상하좌우 화살표 → "이동"
      const cx = w * 0.3, cy = hh / 2, L = u * 0.32, k = u * 0.1;
      g.lineWidth = u * 0.07;
      g.beginPath(); g.moveTo(cx - L, cy); g.lineTo(cx + L, cy); g.moveTo(cx, cy - L); g.lineTo(cx, cy + L); g.stroke();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ex = cx + dx * L, ey = cy + dy * L;
        g.beginPath();
        g.moveTo(ex - dx * k - dy * k, ey - dy * k - dx * k);
        g.lineTo(ex, ey);
        g.lineTo(ex - dx * k + dy * k, ey - dy * k + dx * k);
        g.stroke();
      }
    }
    // 글자: 그림 옆 (세로 손잡이는 아래)
    g.font = `600 ${Math.round(u * 0.26)}px ${this.t.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (h.vertical) g.fillText(this.t[h.kind], w / 2, hh * 0.86);
    else g.fillText(this.t[h.kind], w * 0.68, hh / 2 + 2);
    h.tex.needsUpdate = true;
  }

  // 손잡이 놓기: 자리 확정 → 같은 손은 손을 폈다 다시 쥐어야, 그리고 잠깐 뒤에야 다시 잡힌다
  releaseAdjust() {
    const i = this.adjust.hand;
    this.cool[i] = true;
    this.grab[i].coolT = HANDLE_COOL;
    this.adjust = null;
    this.savePose();
  }

  savePose() {
    this.userPose = { tilt: this.pose.tilt, pos: this.pose.pos.clone() };
    try {
      if (this.storeKey) localStorage.setItem(this.storeKey, JSON.stringify({ tilt: this.pose.tilt, y: this.pose.pos.y, z: this.pose.pos.z }));
    } catch { /* 저장 못 해도 이번 세션에는 그대로 */ }
  }

  // 손잡이: 꼬집어 잡고 끌기
  updateAdjust(dt, hands) {
    const grips = hands.map((h, i) => (h && this.grab[i].on && i !== this.held ? this.gripPoint(h, i) : null));
    this.zone.updateMatrixWorld();
    // 놓기
    if (this.adjust && (!grips[this.adjust.hand] || !this.grab[this.adjust.hand].now)) this.releaseAdjust();
    // 한 번 놓은 손은 손을 폈다가 다시 쥐어야 또 잡힌다 (놓자마자 다시 잡히지 않게)
    this.cool ??= [false, false];
    hands.forEach((h, i) => { if (!this.grab[i].on) this.cool[i] = false; });
    // 잡기: 쥔 손(꼬집기·쥐기)이 손잡이 근처나 가장자리 띠 안에 있으면 — 미리 쥐고 다가와도 잡힌다
    //   오른쪽 가장자리·각도 손잡이 → 각도
    if (!this.adjust && this.state === 'writing') {
      this.paper.updateMatrixWorld();
      const inv = _m4.copy(this.paper.matrixWorld).invert();
      grips.forEach((g, i) => {
        if (this.adjust || !g || this.cool[i] || this.grab[i].coolT > 0 || !this.grab[i].onset) return;   // 새로 쥘 때만
        const q = g.clone().applyMatrix4(inv);              // 종이 좌표
        if (Math.abs(q.z) > 0.09) return;
        const nearHandle = (kind) => {
          const hd = this.handles.find((x) => x.kind === kind);
          return g.distanceTo(hd.mesh.getWorldPosition(new THREE.Vector3())) < HANDLE_REACH;
        };
        let kind = null;
        // 오른쪽 가장자리 띠 (단추가 있는 아래쪽은 빼고)
        if (nearHandle('tilt') || (q.x > W / 2 - 0.02 && q.x < W / 2 + 0.11 && q.y > -H / 2 + 0.13 && q.y < H / 2 + 0.03)) kind = 'tilt';
        if (kind) {
          const t0 = this.pose.tilt;
          // 각도: 아래 모서리(축)를 고정하고, 잡은 손이 축을 중심으로 돈 만큼 기울인다 (잡는 순간 튀지 않게 상대값)
          const hinge = new THREE.Vector3(0, this.pose.pos.y - (H / 2) * Math.cos(t0), this.pose.pos.z + (H / 2) * Math.sin(t0));
          const gl = this.zone.worldToLocal(g.clone());
          this.adjust = { hand: i, kind, startGrip: gl, startPos: this.pose.pos.clone(), startTilt: t0, hinge,
            startAngle: Math.atan2(-(gl.z - hinge.z), gl.y - hinge.y), moved: 0, still: 0, last: gl.clone(), age: 0 };
        }
      });
    }
    // 끌기
    if (this.adjust) {
      const g = this.zone.worldToLocal(grips[this.adjust.hand].clone());
      // 저절로 놓기: 2cm 넘게 움직인 뒤 0.45초 동안 거의 멈춰 있으면 (또는 6초가 지나면) 그 자리로 확정
      const A = this.adjust;
      A.age += dt;
      A.moved = Math.max(A.moved, g.distanceTo(A.startGrip));
      const speed = g.distanceTo(A.last) / Math.max(dt, 1e-3);
      A.last.copy(g);
      A.still = speed < 0.12 ? A.still + dt : 0;   // 손 추적의 미세한 떨림은 "멈춤"으로 봄
      if ((A.moved > 0.015 && A.still > 0.35) || A.age > 5) { this.releaseAdjust(); return; }
      {
        // 아래 모서리를 축으로, 잡은 손이 돈 각도만큼
        const { hinge } = this.adjust;
        const ang = Math.atan2(-(g.z - hinge.z), g.y - hinge.y);
        const t = THREE.MathUtils.clamp(this.adjust.startTilt + (ang - this.adjust.startAngle), TILT_MIN, TILT_MAX);
        this.pose.tilt = t;
        this.pose.pos.set(0, hinge.y + (H / 2) * Math.cos(t), hinge.z - (H / 2) * Math.sin(t));
        this.pose.pos.y = THREE.MathUtils.clamp(this.pose.pos.y, Y_MIN, Y_MAX + 0.2);
        // 많이 눕혀도 종이가 거울 면을 뚫고 들어가지 않도록, 그만큼 나에게 당겨 놓는다
        const farEdge = this.pose.pos.z - (H / 2) * Math.sin(t);
        if (farEdge < Z_MIN) this.pose.pos.z += Z_MIN - farEdge;
      }
      this.place(false);
    }
    // 손잡이 빛: 손이 가까우면 진해짐
    for (const hd of this.handles) {
      const at = hd.mesh.getWorldPosition(new THREE.Vector3());
      const near = grips.concat(hands.map((h) => h?.index ?? null)).some((g) => g && g.distanceTo(at) < HANDLE_REACH * 1.6);
      const want = this.adjust?.kind === hd.kind ? 1 : near ? 0.6 : 0;
      hd.hot += (want - hd.hot) * Math.min(1, dt * 8);
      this.drawHandle(hd);
    }
  }

  get active() { return this.state === 'showing' || this.state === 'writing'; }
  get shown() { return this.state !== 'hidden'; }
  get holding() { return this.held >= 0; }

  setFloor(y) { this.floorY = y; this.place(); }

  /** 펜 색 바꾸기 (물감 통에 담그면 자동) */
  setInk(color) {
    this.inkColor = color;
    this.cursor.material.color.set(color);
    this.nibInk.material.color.set(color);
    const pot = this.pots.find((p) => p.color === color);
    if (pot) this.potRing.position.set(pot.x, pot.y, 0.002);
    this.onColor?.(color);
  }

  /** 기울기를 잠깐 바꾼다 (PC 화면에서 보기 좋게). null 이면 손으로 맞춘 자세로 되돌림 */
  setViewTilt(t) {
    if (t == null) { this.pose = { tilt: this.userPose.tilt, pos: this.userPose.pos.clone() }; }
    else this.pose = { tilt: t, pos: LOCAL_POS.clone() };
    this.place(!this.holding);
  }

  // 편지지 그림 불러오기 → 다 되면 종이를 다시 그림
  loadPaper(url) {
    if (!url || typeof Image === 'undefined') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';             // 다른 주소의 그림이어도 getImage() 가 되도록
    img.onload = () => { this.paperImg = img; this.drawBase(); this.tex.needsUpdate = true; };
    img.src = url;
  }

  // 머리말 글꼴 불러오기 → 다 되면 종이를 다시 그림
  loadFont(url) {
    if (!url || typeof FontFace === 'undefined' || typeof document === 'undefined') return;
    if (!fontLoads.has(url)) {
      fontLoads.set(url, new FontFace('HandLetterPost', `url("${url}")`).load()
        .then((f) => { document.fonts.add(f); return true; }).catch(() => false));
    }
    fontLoads.get(url).then((ok) => { if (ok) { this.drawBase(); this.tex.needsUpdate = true; } });
  }

  place(snapPencil = true) {
    const pose = this.pose ?? { tilt: TILT, pos: LOCAL_POS };
    this.group.position.copy(pose.pos);
    this.group.rotation.set(-pose.tilt, 0, 0);
    this.group.scale.set(1, 1, 1);
    // 연필 제자리: 편지지 오른쪽 아래 옆, 종이 면 바로 앞에 비스듬히 누워 있음
    this.group.updateMatrix();
    // 받침: 편지지 아래 모서리 가운데 → 바닥
    if (this.stand) {
      const bottom = new THREE.Vector3(0, -H * 0.1, -0.01).applyMatrix4(this.group.matrix);
      const len = Math.max(0.05, bottom.y - this.floorY);
      this.stand.position.set(0, this.floorY + len / 2, bottom.z);
      this.stand.scale.set(1, len, 1);
      this.shadow.position.set(0, this.floorY + 0.003, bottom.z);
    }
    this.pencilHome.set(0.01, -H / 2 + 0.04, 0.008).applyMatrix4(this.group.matrix);
    this.pencilQuatHome.setFromEuler(new THREE.Euler(-pose.tilt, 0, Math.PI / 2 + 0.08));
    if (snapPencil) {
      this.pencil.position.copy(this.pencilHome);
      this.pencil.quaternion.copy(this.pencilQuatHome);
    }
  }

  show() {
    if (this.state !== 'hidden' && this.state !== 'sent') return;
    this.disposeSeal();
    this.clear();
    this.place();
    this.held = -1;
    this.state = 'showing';
    this.group.visible = true;
    this.pencil.visible = true;
    this.stand.visible = this.shadow.visible = this.useStand;
  }

  hide() {
    this.state = 'hidden';
    this.alpha = 0;
    this.held = -1;
    this.group.visible = false;
    this.pencil.visible = false;
    this.stand.visible = this.shadow.visible = false;
  }

  /** 지금까지 쓴 편지를 이미지(dataURL)로 — 종이 바탕 + 글씨.
   *  기본 WebP (찢긴 가장자리 투명 유지, PNG 보다 훨씬 작음). 'image/png' 도 됨 (종이 결 때문에 수 MB) */
  getImage(type = 'image/webp', quality = 0.9) {
    const cv = document.createElement('canvas');
    cv.width = CW; cv.height = CH;
    const g = cv.getContext('2d');
    g.drawImage(this.base, 0, 0);
    g.drawImage(this.ink, 0, 0, CW, CH);
    return cv.toDataURL(type, quality);
  }

  /** 모두 지우고 정리 (장면에서 뺄 때) */
  dispose() {
    for (const o of [this.group, this.pencil, this.stand, this.shadow]) o.removeFromParent();
    if (this.scratch.src) this.scratch.stop();
    this.disposeSeal();
    this.tex.dispose(); this.inkTex.dispose();
  }

  clear() {
    this.ictx.clearRect(0, 0, IW, IH);
    this.inked = false;
    this.dirty = true;
  }

  // ── 종이 바탕: 빛바랜 양피지 (울퉁불퉁한 가장자리, 얼룩, 그을린 테두리, 잔결) ──
  drawBase() {
    const g = this.base.getContext('2d');
    const w = CW, h = CH;
    g.clearRect(0, 0, w, h);
    if (this.paperImg) {
      g.drawImage(this.paperImg, 0, 0, w, h);    // 양피지 그림 그대로
    } else this.drawProceduralPaper(g, w, h);
    // 머리말
    g.fillStyle = '#111111';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.font = `400 ${Math.round(h * 0.08)}px ${TITLE_FONT}`;
    g.fillText(this.t.dear, w * 0.075, h * 0.15);
  }

  // paper.webp 가 없을 때 쓰는 코드로 그린 양피지
  drawProceduralPaper(g, w, h) {
    const rnd = mulberry32(20261126);          // 늘 같은 무늬
    // 가장자리: 안쪽으로 조금씩 들쭉날쭉 + 가끔 찢긴 홈
    const inset = w * 0.014;
    const path = new Path2D();
    let first = true;
    const sides = [[inset, inset, w - inset, inset, 0, 1], [w - inset, inset, w - inset, h - inset, -1, 0],
      [w - inset, h - inset, inset, h - inset, 0, -1], [inset, h - inset, inset, inset, 1, 0]];
    for (const [x0, y0, x1, y1, nx, ny] of sides) {
      const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 7);
      let tear = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        if (tear <= 0 && rnd() < 0.012) tear = 4 + Math.floor(rnd() * 10);
        const deep = tear > 0 ? inset * (0.8 + rnd() * 0.9) : 0;
        if (tear > 0) tear--;
        const j = (rnd() - 0.5) * inset * 0.8 + deep;
        const x = x0 + (x1 - x0) * t + nx * j, y = y0 + (y1 - y0) * t + ny * j;
        if (first) { path.moveTo(x, y); first = false; } else path.lineTo(x, y);
      }
    }
    path.closePath();
    g.save();
    g.clip(path);
    // 바탕색: 가운데 밝고 가장자리로 갈수록 누렇게
    const bg = g.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.55);
    bg.addColorStop(0, '#fbefd6');
    bg.addColorStop(0.6, '#f4e0b8');
    bg.addColorStop(1, '#e6c48e');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // 얼룩
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w, y = rnd() * h, r = (0.03 + rnd() * 0.16) * w;
      const a = 0.03 + rnd() * 0.09;
      const sg = g.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, `rgba(196,146,82,${a})`);
      sg.addColorStop(1, 'rgba(196,146,82,0)');
      g.fillStyle = sg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 밝은 바랜 자국
    for (let i = 0; i < 25; i++) {
      const x = rnd() * w, y = rnd() * h, r = (0.05 + rnd() * 0.12) * w;
      const sg = g.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, `rgba(255,248,230,${0.05 + rnd() * 0.08})`);
      sg.addColorStop(1, 'rgba(255,248,230,0)');
      g.fillStyle = sg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 종이 잔결 (작은 무늬를 반복)
    const nc = document.createElement('canvas');
    nc.width = nc.height = 256;
    const nctx = nc.getContext('2d');
    const img = nctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rnd();
      img.data[i] = 120; img.data[i + 1] = 80; img.data[i + 2] = 40;
      img.data[i + 3] = v > 0.5 ? (v - 0.5) * 34 : 0;
    }
    nctx.putImageData(img, 0, 0);
    g.fillStyle = g.createPattern(nc, 'repeat');
    g.fillRect(0, 0, w, h);
    // 그을린 테두리
    g.lineJoin = 'round';
    g.filter = `blur(${Math.round(w * 0.012)}px)`;
    g.strokeStyle = 'rgba(178,116,52,0.55)';
    g.lineWidth = inset * 3.5;
    g.stroke(path);
    g.filter = `blur(${Math.round(w * 0.003)}px)`;
    g.strokeStyle = 'rgba(146,88,34,0.7)';
    g.lineWidth = inset * 0.9;
    g.stroke(path);
    g.filter = 'none';
    g.restore();
  }

  compose() {
    this.inkTex.needsUpdate = true;
    this.dirty = false;
    this.inkAge = 0;
  }

  drawButton(b) {
    const p = Math.min(1, this.press[b.name] / HOLD[b.name]);
    const key = Math.round(p * 40) + (b.name === 'send' && this.inked ? 100 : 0);
    if (key === b.drawn) return;
    b.drawn = key;
    const g = b.cv.getContext('2d');
    const w = b.cv.width, h = b.cv.height;
    g.clearRect(0, 0, w, h);
    const send = b.name === 'send';
    g.fillStyle = send ? (this.inked ? '#8b5a2b' : '#d6bf98') : '#f1e2c4';
    roundRect(g, 4, 4, w - 8, h - 8, (h - 8) / 2); g.fill();
    if (p > 0) {
      g.save(); roundRect(g, 4, 4, w - 8, h - 8, (h - 8) / 2); g.clip();
      g.fillStyle = send ? 'rgba(201,164,92,0.9)' : 'rgba(170,120,70,0.45)';
      g.fillRect(4, 4, (w - 8) * p, h - 8);
      g.restore();
    }
    g.fillStyle = send ? '#fff8ea' : '#6b4a2a';
    g.font = `500 40px ${this.t.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(this.t[b.name], w / 2, h / 2 + 2);
    b.tex.needsUpdate = true;
  }

  /**
   * @param {number} dt
   * @param {({thumb:THREE.Vector3, index:THREE.Vector3, knuckle:THREE.Vector3}|null)[]} hands
   *        두 손의 엄지 끝·검지 끝·검지 첫 마디 (월드). 손 추적이 아니면 null
   */
  update(dt, hands) {
    if (this.state !== 'writing' && this.state !== 'showing') { this.pen.down = false; this.scratch.update(dt, false, 0, null); }
    if (this.state === 'hidden') return;
    if (this.state === 'sending') return this.updateSend(dt);
    if (this.state === 'sent') {
      this.alpha = Math.max(0, this.alpha - dt * 2);
      this.setAlpha(this.alpha);
      if (this.alpha <= 0) this.hide();
      return;
    }

    this.alpha = Math.min(1, this.alpha + dt * 1.2);
    this.setAlpha(this.alpha);
    if (this.alpha >= 1) this.state = 'writing';

    this.updatePencil(dt, hands);
    this.updateAdjust(dt, hands);

    this.paper.updateMatrixWorld();
    _inv.copy(this.paper.matrixWorld).invert();

    // ── 쓰기: 연필 끝만 ──
    const pen = this.pen;
    if (this.holding && this.state === 'writing' && !this.adjust) {
      _l.copy(this.tip).applyMatrix4(_inv);           // 종이 좌표: x,y = 면 위, z = 면에서 떨어진 거리(내 쪽 +)
      const inside = Math.abs(_l.x) < W / 2 - 0.016 && Math.abs(_l.y) < H / 2 - 0.016;   // 들쭉날쭉한 가장자리 안쪽만
      // 종이 면에 닿거나 넘어가면(얼마나 깊든) 써지고, 1cm 떼면 멈춘다
      pen.zf = pen.zf == null ? _l.z : pen.zf + (_l.z - pen.zf) * Math.min(1, dt * 25);   // smoothed distance (tracking jitter)
      // 닿음·뗌은 거르지 않은 실제 거리로 판단 (거른 값은 늦게 따라와서 뗀 뒤에도 잠깐 써지는 잔상이 생겼다)
      // (PC: 마우스 단추를 떼면 연필이 아직 다 들리기 전이라도 그 프레임부터 바로 멈춘다)
      if (!inside || this.forceLift) pen.down = false;
      else if (!pen.down && _l.z < DOWN) pen.down = true;
      else if (pen.down && _l.z > UP) pen.down = false;

      // 연필 끝이 종이를 뚫고 들어가면 보이는 연필은 종이 면에 멈춰 선다 (아이패드처럼 단단한 면 느낌)
      if (_l.z < 0 && inside) {
        const n = new THREE.Vector3(0, 0, 1).transformDirection(this.paper.matrixWorld)
          .transformDirection(_m4.copy(this.zone.matrixWorld).invert());
        this.pencil.position.addScaledVector(n, -_l.z);
      }
      const hover = inside && _l.z < HOVER;
      this.cursor.visible = hover;
      if (hover) {
        this.cursor.position.set(_l.x, _l.y, 0.002);
        this.cursor.scale.setScalar(pen.down ? 0.6 : 1 + Math.max(0, _l.z) * 30);   // 가까워질수록 작아짐 → 닿는 순간을 알기 쉽게
        this.cursor.material.opacity = pen.down ? 0.9 : 0.35 + 0.5 * (1 - Math.max(0, _l.z) / HOVER);
      }
      if (pen.down) {
        const px = (_l.x / W + 0.5) * IW, py = (0.5 - _l.y / H) * IH;   // 잉크 캔버스 좌표
        const g = this.ictx;
        const dist0 = pen.last ? Math.hypot(px - pen.last.x, py - pen.last.y) : 0;
        const pressure = THREE.MathUtils.clamp((DOWN - pen.zf) / 0.016, 0, 1);   // 깊이 누를수록 굵게 (닿기만 해도 잘 보이는 굵기부터)
        const speedK = THREE.MathUtils.clamp(1.3 - dist0 / Math.max(dt, 1e-3) / 900, 0.7, 1.3);   // 빨리 그으면 가늘게
        const target = (4 + 8 * pressure) * speedK * S * PXM;
        pen.w = pen.last && pen.w ? pen.w + (target - pen.w) * 0.35 : target;
        const w = pen.w;
        g.lineWidth = w * IK;
        g.strokeStyle = g.fillStyle = this.inkColor;
        if (pen.last) {
          const dist = dist0;
          if (dist > 1.5 * S * IK) {                    // 아주 작은 흔들림은 무시
            // 직전 점과의 중점까지 곡선으로 이어 부드럽게
            const mx = (pen.last.x + px) / 2, my = (pen.last.y + py) / 2;
            g.beginPath();
            g.moveTo(pen.lastMid?.x ?? pen.last.x, pen.lastMid?.y ?? pen.last.y);
            g.quadraticCurveTo(pen.last.x, pen.last.y, mx, my);
            g.stroke();
            this.onStroke?.(dist / Math.max(dt, 1e-3) / IW);
            pen.lastMid = { x: mx, y: my };
            pen.last = { x: px, y: py };
            this.inked = true;
            this.dirty = true;
          }
        } else {
          g.beginPath(); g.arc(px, py, (w * IK) / 2, 0, Math.PI * 2); g.fill();
          pen.last = { x: px, y: py };
          pen.lastMid = null;
          this.inked = true;
          this.dirty = true;
        }
      } else { pen.last = null; pen.lastMid = null; }
    } else {
      pen.down = false; pen.last = null; pen.lastMid = null;
      this.cursor.visible = false;
    }

    // ── 종이 긁는 소리: 펜 끝이 종이에 닿아 있는 동안만 (속도에 따라 크기·밝기) ──
    {
      _l.copy(this.tip).applyMatrix4(_inv.copy(this.paper.matrixWorld).invert());
      let v = 0;
      if (pen.down && this._prevTip) v = Math.hypot(_l.x - this._prevTip.x, _l.y - this._prevTip.y) / Math.max(dt, 1e-3);
      this._prevTip = pen.down ? { x: _l.x, y: _l.y } : null;
      this.scratch.update(dt, pen.down, Math.min(v, 2), this.tip);
    }

    // ── 물감 통: 펜 끝을 담그면 그 색으로 ──
    if (this.holding && this.state === 'writing' && !this.adjust) {
      _l.copy(this.tip).applyMatrix4(_inv.copy(this.paper.matrixWorld).invert());
      for (const pot of this.pots) {
        if (Math.hypot(_l.x - pot.x, _l.y - pot.y) < POT_R + 0.004 && _l.z < POT_H + 0.004 && _l.z > -0.02) {
          if (this.inkColor !== pot.color) this.setInk(pot.color);
        }
      }
    }

    // ── 단추: 연필 끝 또는 손끝을 대고 있어야 눌림 ──
    const pokes = [];
    if (this.holding) pokes.push(this.tip);
    hands.forEach((h, i) => { if (h && i !== this.held) pokes.push(h.index); });
    for (const b of this.buttons) {
      b.mesh.updateMatrixWorld();
      const inv = _inv.copy(b.mesh.matrixWorld).invert();
      const on = this.state === 'writing' && !this.adjust && pokes.some((p) => {
        _l.copy(p).applyMatrix4(inv);
        return Math.abs(_l.x) < BTN_W / 2 + 0.005 && Math.abs(_l.y) < BTN_H / 2 + 0.004 && _l.z < 0.015 && _l.z > -0.03;
      });
      const ready = b.name === 'clear' ? this.inked : this.inked;   // 쓴 게 없으면 둘 다 반응하지 않음
      this.press[b.name] = on && ready ? this.press[b.name] + dt : Math.max(0, this.press[b.name] - dt * 3);
      if (this.press[b.name] >= HOLD[b.name]) {
        this.press[b.name] = 0;
        if (b.name === 'clear') { this.clear(); this.onClear?.(); }
        else this.send();
      }
      this.drawButton(b);
    }
    this.inkAge += dt;
    if (this.dirty && this.inkAge >= INK_UPLOAD) this.compose();
  }

  // 연필: 꼬집어 집고, 놓으면 제자리로
  // 손마다 잡기 상태: 꼬집기 또는 쥐기. onset = 이번 프레임에 막 잡음
  updateGrab(dt, hands) {
    hands.forEach((h, i) => {
      const g = this.grab[i];
      const was = g.on;
      if (h) {
        const d = h.thumb.distanceTo(h.index);
        g.pinch = g.pinch ? d < PINCH_OFF : d < PINCH_ON;
        g.fist = g.fist ? h.curl > CURL_OFF : h.curl > CURL_ON;
      }
      const now = !!h && (g.pinch || g.fist);
      // 놓는 쪽은 잠깐 기다려 준다 (추적 끊김·손가락 흔들림)
      g.off = now ? 0 : g.off + dt;
      g.on = now || (was && g.off < LET_GO);
      g.onset = now && !g.prevNow;
      g.now = now;          // 지금 이 순간 실제로 쥐고 있는지 (손잡이는 이걸로 바로 놓음)
      g.prevNow = now;
      g.coolT = Math.max(0, (g.coolT ?? 0) - dt);
    });
  }

  // 손바닥 좌표틀: 원점 = 검지 첫 마디, x = 손목 → 검지 마디, 손바닥 가로 = 검지 마디 → 새끼 마디
  // (손가락을 오므리거나 엄지를 움직여도 흔들리지 않는 뼈대만 쓴다)
  handFrame(h, out) {
    if (!h.pinky) return null;
    const x = _hx.copy(h.knuckle).sub(h.wrist);
    const a = _ha.copy(h.pinky).sub(h.knuckle);
    if (x.lengthSq() < 1e-6 || a.lengthSq() < 1e-6) return null;
    x.normalize();
    const z = _hz.crossVectors(x, a).normalize();
    const y = _hy.crossVectors(z, x).normalize();
    return out.makeBasis(x, y, z).setPosition(h.knuckle);
  }

  gripPoint(h, i) {
    // 꼬집기: 엄지·검지 끝 사이 / 쥐기: 엄지 끝과 검지 첫 마디 사이 (주먹 안)
    return this.grab[i].pinch || !h.curl ? h.thumb.clone().lerp(h.index, 0.5) : h.thumb.clone().lerp(h.knuckle, 0.5);
  }

  // 세 손가락이 맞닿는 자리: 엄지 끝 · 검지 끝 · 중지 끝마디 (중지를 모르면 엄지·검지 사이)
  tripodOf(h, out) {
    out.copy(h.thumb).add(h.index).multiplyScalar(0.5);
    // 중지가 펜 자리에 와 있을 때만 (꼬집기만 하고 중지를 펴 두면 엄지·검지 사이)
    if (h.middle && h.middle.distanceTo(out) < 0.035) out.multiplyScalar(2).add(h.middle).multiplyScalar(1 / 3);
    return out;
  }

  // 연필이 기대는 곳: 엄지와 검지 사이 오목한 곳 (검지 첫 마디와 엄지 뿌리 사이)
  webOf(h, out) {
    return h.thumbBase ? out.copy(h.knuckle).lerp(h.thumbBase, 0.5) : out.copy(h.knuckle);
  }

  // 실제 연필 잡기: 펜이 세 손가락이 맞닿는 자리를 지나고, 종이에 거의 수직으로 선다.
  //   펜 윗부분이 눕는 쪽만 손을 따른다 (엄지·검지 사이 → 손가락 끝 방향). 기울기는 손 모양과 상관없이 PEN_ELEV
  penPose(h, dt) {
    const tri = this.tripodOf(h, _tr);
    const p = this.tipFilter.filter(tri, dt);                       // 손 추적 떨림 거르기
    this.paper.updateMatrixWorld();
    const n = _pn.set(0, 0, 1).transformDirection(this.paper.matrixWorld);   // 종이 면 → 나 (위)
    const lean = _ld.copy(tri).sub(this.webOf(h, _wb));            // 물갈퀴 → 손가락 끝
    lean.addScaledVector(n, -lean.dot(n));                         // 종이 면 위의 방향만
    if (lean.lengthSq() < 1e-8) lean.set(0, -1, 0).transformDirection(this.paper.matrixWorld);
    lean.normalize();
    const dir = _pd.copy(lean).multiplyScalar(Math.cos(PEN_ELEV)).addScaledVector(n, -Math.sin(PEN_ELEV)).normalize();   // 펜 끝 방향
    _hq.setFromUnitVectors(_Y, dir);
    if (!this.penQ) this.penQ = _hq.clone();
    else this.penQ.slerp(_hq, 1 - Math.exp(-dt * 16));
    _pd.copy(_Y).applyQuaternion(this.penQ);
    const center = _hp.copy(p).addScaledVector(_pd, GRIP_TO_TIP - PENCIL_LEN / 2);
    return _pm.compose(center, this.penQ, _one);
  }

  updatePencil(dt, hands) {
    this.updateGrab(dt, hands);
    // 놓기
    if (this.holding && !this.grab[this.held].on) {
      this.held = -1;
      this.tipFilter.reset();
    }
    // 집기: 연필 가까이에서 막 잡은 손 (꼬집기든 쥐기든)
    if (!this.holding && this.state === 'writing') {
      this.pencil.updateMatrixWorld();
      const center = this.pencil.getWorldPosition(_v);
      hands.forEach((h, i) => {
        if (this.holding || !h || !this.grab[i].on || this.adjust?.hand === i) return;
        if (this.gripPoint(h, i).distanceTo(center) < GRAB_REACH) {
          this.held = i;
          this.tipFilter.reset();
          this.penQ = null;          // 잡는 순간 세 손가락 사이에 수직으로 딱 잡힘
        }
      });
    }

    if (this.holding) {
      const h = hands[this.held];
      if (!h) return;                                   // 추적이 잠깐 끊김 → 연필은 마지막 자리에
      const world = this.penPose(h, dt);
      this.zone.updateMatrixWorld();
      _pm2.copy(this.zone.matrixWorld).invert().multiply(world).decompose(this.pencil.position, this.pencil.quaternion, _hs);
      this.pencil.updateMatrixWorld();
      this.tip.set(0, PENCIL_LEN / 2, 0).applyMatrix4(this.pencil.matrixWorld);   // 펜 끝
    } else {
      // 제자리로 부드럽게 돌아감
      const k = Math.min(1, dt * 6);
      this.pencil.position.lerp(this.pencilHome, k);
      this.pencil.quaternion.slerp(this.pencilQuatHome, k);
    }
  }

  setAlpha(a) {
    this.paper.material.opacity = a;
    this.paper.material.depthWrite = a >= 0.99;      // 다 나타나면 불투명한 종이로 (뒤가 비치지 않게)
    this.stand.material.opacity = a * 0.9;
    this.shadow.material.opacity = a;
    this.inkMesh.material.opacity = a;
    for (const b of this.buttons) b.mesh.material.opacity = a;
    for (const hd of this.handles) hd.mesh.material.opacity = a;
    this.potGroup.traverse((o) => { if (o.isMesh) o.material.opacity = a; });
    this.pencil.traverse((o) => { if (o.isMesh) o.material.opacity = a; });
  }

  send() {
    this.onBeforeSend?.(this.getImage());   // 봉투에 넣기 전 편지 이미지 (저장·전송은 사용하는 쪽이 결정)
    this.state = 'sending';
    this.sendT = 0;
    this.held = -1;
    this.adjust = null;
    this.cursor.visible = false;
    this.cues = {};
    this.buildSeal();
  }

  // ── 보내기 연출: 편지지는 책상 위에 그대로 → 반으로 두 번 접힘 → 옆에서 봉투가 미끄러져 오고
  //    접힌 편지가 봉투 속으로 → 봉투 날개가 닫히고 → 도장이 내려와 밀랍 봉인을 꾹 → 봉투는 책상 위에 남는다
  buildSeal() {
    this.disposeSeal();
    const S = new THREE.Group();                       // 편지지와 같은 자리·자세 (x 오른쪽, y 먼 쪽, z 위)
    S.position.copy(this.group.position);
    S.quaternion.copy(this.group.quaternion);
    this.zone.add(S);
    // 쓴 편지 한 장으로 (바탕 + 잉크)
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = Math.round(1024 * CH / CW);
    const cg = cv.getContext('2d');
    cg.drawImage(this.base, 0, 0, cv.width, cv.height);
    cg.drawImage(this.ink, 0, 0, cv.width, cv.height);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const front = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.04, toneMapped: false });
    // 뒷면: 글씨·머리말 없는 빈 양피지 (가장자리 모양은 앞면과 같게)
    const bcv = document.createElement('canvas');
    bcv.width = 512; bcv.height = Math.round(512 * CH / CW);
    const bg = bcv.getContext('2d');
    if (this.paperImg) bg.drawImage(this.paperImg, 0, 0, bcv.width, bcv.height);
    else { bg.fillStyle = '#efe3c6'; bg.fillRect(0, 0, bcv.width, bcv.height); }
    const backTex = new THREE.CanvasTexture(bcv);
    backTex.colorSpace = THREE.SRGBColorSpace;
    const back = new THREE.MeshBasicMaterial({ map: backTex, color: '#e2d2b0', alphaTest: 0.04, side: THREE.BackSide, toneMapped: false });
    const E = 0.0004;                                  // 접힌 장 사이 간격
    const quad = (x0, x1, y0, y1, z = 0) => {
      const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      geo.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, pos.getX(k) / W + 0.5, pos.getY(k) / H + 0.5);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, front), new THREE.Mesh(geo, back));
      return g;
    };
    // 네 조각: 오른쪽 반이 왼쪽 위로 (세로 접기), 그다음 위 반이 아래 위로 (가로 접기)
    const fold = new THREE.Group();
    const bottom = new THREE.Group(), top = new THREE.Group();
    const hingeB = new THREE.Group(), hingeT = new THREE.Group();
    bottom.add(quad(-W / 2, 0, -H / 2, 0), hingeB);
    hingeB.add(quad(0, W / 2, -H / 2, 0, -E));
    top.add(quad(-W / 2, 0, 0, H / 2), hingeT);
    hingeT.add(quad(0, W / 2, 0, H / 2, -E));
    fold.add(bottom, top);
    fold.position.z = 0.0006;
    S.add(fold);

    // 봉투 (책상 위에 납작하게, 입구는 먼 쪽 +y, 날개는 열린 채 책상 위로 펼쳐져 있음)
    const EW = 0.24, EH = 0.165, FD = 0.105;
    const env = new THREE.Group();
    const paperMat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, transparent: true, opacity: 0 });
    const baseM = paperMat('#e8d9b8'), pocketM = paperMat('#f3e8d0'), innerM = paperMat('#c9a77c'), outerM = paperMat('#f1e5cb');
    const base = new THREE.Mesh(new THREE.BoxGeometry(EW, EH, 0.0008), baseM);
    base.position.z = 0.0004;
    // 앞판: 아래·옆 날개가 겹쳐 만든 주머니 — 위쪽에 V 자로 파인 곳으로 안의 편지가 살짝 보인다
    const ps = new THREE.Shape();
    ps.moveTo(-EW / 2, -EH / 2); ps.lineTo(EW / 2, -EH / 2); ps.lineTo(EW / 2, EH / 2);
    ps.lineTo(0, -EH * 0.06); ps.lineTo(-EW / 2, EH / 2); ps.closePath();
    const pocket = new THREE.Mesh(new THREE.ShapeGeometry(ps), pocketM);
    pocket.position.z = 0.0042;
    // 주머니 접힌 선 (살짝 어두운 선)
    const lineM = new THREE.LineBasicMaterial({ color: '#b89a6e', transparent: true, opacity: 0 });
    const crease = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-EW / 2, -EH / 2, 0), new THREE.Vector3(-0.012, -EH * 0.02, 0), new THREE.Vector3(0.012, -EH * 0.02, 0), new THREE.Vector3(EW / 2, -EH / 2, 0),
    ]), lineM);
    crease.position.z = 0.0043;
    // 날개: 입구 쪽 모서리가 경첩. 펼쳐져 있을 때 위로 보이는 면 = 안쪽(조금 진한 색), 닫히면 바깥 면
    const fs = new THREE.Shape();
    fs.moveTo(-EW / 2, 0); fs.lineTo(EW / 2, 0); fs.lineTo(0.014, FD - 0.004);
    fs.quadraticCurveTo(0, FD + 0.003, -0.014, FD - 0.004); fs.closePath();
    const flapGeo = new THREE.ShapeGeometry(fs, 8);
    const flap = new THREE.Group();
    flap.position.set(0, EH / 2, 0.001);
    flap.add(new THREE.Mesh(flapGeo, innerM), new THREE.Mesh(flapGeo, new THREE.MeshStandardMaterial({ color: '#f1e5cb', roughness: 0.92, side: THREE.BackSide, transparent: true, opacity: 0 })));
    env.add(base, pocket, crease, flap);
    // 밀랍 봉인: 날개 끝에 (처음엔 없음 → 방울 → 도장에 눌려 납작한 무늬)
    const wax = new THREE.Group();
    wax.position.set(0, EH / 2 - FD + 0.02, 0.0052);
    const waxM = new THREE.MeshStandardMaterial({ color: '#9e1f1b', roughness: 0.38, metalness: 0.05 });
    const waxBody = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.023, 0.003, 32).rotateX(Math.PI / 2).translate(0, 0, 0.0015), waxM);
    const sealTex = makeSealTexture();
    const waxTop = new THREE.Mesh(new THREE.CircleGeometry(0.0202, 32),
      new THREE.MeshStandardMaterial({ map: sealTex, bumpMap: sealTex, bumpScale: 2, roughness: 0.35, transparent: true, opacity: 0 }));
    waxTop.position.z = 0.0031;
    wax.add(waxBody, waxTop);
    wax.scale.setScalar(0.001);
    wax.visible = false;
    env.add(wax);
    S.add(env);
    // 도장: 놋쇠 머리 + 나무 손잡이 (z 가 위). 원점 = 도장 바닥면
    const stamp = new THREE.Group();
    const st = new THREE.Group();
    st.rotation.x = Math.PI / 2;                       // 원통(y 축) → 위(z 축)
    const brass = new THREE.MeshStandardMaterial({ color: '#b8893a', metalness: 0.8, roughness: 0.3, transparent: true, opacity: 0 });
    const wood = new THREE.MeshStandardMaterial({ color: '#5b3a22', roughness: 0.6, transparent: true, opacity: 0 });
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 28), brass); head.position.y = 0.006;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.014, 0.014, 20), brass); neck.position.y = 0.019;
    const prof = [[0.007, 0], [0.009, 0.012], [0.007, 0.035], [0.008, 0.05], [0.013, 0.07], [0.014, 0.082], [0.009, 0.09], [0, 0.092]].map(([r, y]) => new THREE.Vector2(r, y));
    const handle = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), wood); handle.position.y = 0.026;
    st.add(head, neck, handle);
    stamp.add(st);
    stamp.position.copy(wax.position).add(env.position);
    stamp.visible = false;
    S.add(stamp);

    this.seal = { S, fold, top, hingeB, hingeT, env, flap, wax, waxTop, stamp, tex, front, back,
      fadeMats: [baseM, pocketM, innerM, flap.children[1].material, lineM], stampMats: [brass, wood],
      EW, EH, FD, E, envAt: new THREE.Vector3(-0.06, -0.08, 0) };
    if (this.envWorldAt) {                             // v2 (santa-attic-xr): the envelope lies at this world point (the middle of the table)
      S.updateMatrixWorld(true); const l = S.worldToLocal(this.envWorldAt.clone()); this.seal.envAt.set(l.x, l.y, 0);
    }
    env.position.copy(this.seal.envAt).add(new THREE.Vector3(0.42, 0, 0));
  }

  updateSend(dt) {
    this.sendT += dt;
    const t = this.sendT, Z = this.seal, Pi = Math.PI;
    const e = (x) => x * x * (3 - 2 * x);
    const seg = (t0, d) => e(THREE.MathUtils.clamp((t - t0) / d, 0, 1));
    const cue = (name, at, f) => { if (t >= at && !this.cues[name]) { this.cues[name] = true; f?.(); } };
    // 원래 편지지(한 장짜리)는 접는 조각으로 바로 바뀌고, 단추·손잡이·물감 통·펜은 사라짐
    const a = seg(0, 0.5);
    this.paper.material.opacity = 0;
    this.paper.material.depthWrite = false;
    this.inkMesh.material.opacity = 0;
    this.stand.material.opacity = Math.max(0, 0.9 - a);
    this.shadow.material.opacity = Math.max(0, 1 - a);
    for (const btn of this.buttons) btn.mesh.material.opacity = 1 - a;
    for (const hd of this.handles) hd.mesh.material.opacity = 1 - a;
    this.potGroup.traverse((o) => { if (o.isMesh) o.material.opacity = 1 - a; });
    const k = Math.min(1, dt * 6);
    this.pencil.position.lerp(this.pencilHome, k);
    this.pencil.quaternion.slerp(this.pencilQuatHome, k);
    this.pencil.traverse((o) => { if (o.isMesh) o.material.opacity = 1 - a; });

    // 1) 오른쪽 반을 왼쪽 위로, 2) 위 반을 아래 위로 접기
    const f1 = seg(0.45, 0.75), f2 = seg(1.3, 0.75);
    cue('fold1', 0.5, () => this.onFold?.());
    cue('fold2', 1.35, () => this.onFold?.());
    Z.hingeB.rotation.y = Z.hingeT.rotation.y = -Pi * f1;
    Z.top.rotation.x = Pi * f2;
    Z.top.position.z = 3 * Z.E * f2;

    // 3) 봉투가 오른쪽에서 책상 위로 미끄러져 옴
    const ei = seg(1.7, 0.8);
    Z.env.position.copy(Z.envAt).add(_v.set(0.42 * (1 - ei), 0, 0));
    for (const m of Z.fadeMats) m.opacity = Math.min(1, ei * 1.6);
    cue('envSolid', 2.6, () => { for (const m of Z.fadeMats) { m.transparent = false; m.opacity = 1; m.needsUpdate = true; } });
    cue('env', 1.75, () => this.onEnvelope?.());

    // 4) 접힌 편지(조금 작게)가 봉투 입구 위로 → 5) 봉투 속으로 쏙
    const s = 0.85, fw = (W / 2) * s, fh = (H / 2) * s;
    const c0 = _l.set(-W / 4, -H / 4, 0);               // 접힌 편지의 가운데 (접기 전 종이 좌표)
    const A = _d.set(Z.envAt.x, Z.envAt.y + Z.EH / 2 + fh / 2 + 0.006, 0.0062);
    const B = _u.set(Z.envAt.x, Z.envAt.y - 0.004, 0.0016);
    const lift = seg(2.3, 0.65), slide = seg(3.0, 0.7);
    const sc = THREE.MathUtils.lerp(1, s, lift);
    const cx = THREE.MathUtils.lerp(c0.x, A.x, lift), cy = THREE.MathUtils.lerp(c0.y, A.y, lift);
    const arc = Math.sin(lift * Pi) * 0.02;
    _n.set(THREE.MathUtils.lerp(cx, B.x, slide), THREE.MathUtils.lerp(cy, B.y, slide),
      THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.0006, A.z, lift) + arc, B.z, slide));
    Z.fold.scale.setScalar(sc);
    Z.fold.position.set(_n.x - c0.x * sc, _n.y - c0.y * sc, _n.z);
    cue('slide', 3.0, () => this.onFold?.());

    // 6) 날개 닫기 (경첩을 축으로 반 바퀴, 주머니 위에 내려앉음)
    const cl = seg(3.75, 0.7);
    Z.flap.rotation.x = Pi * cl;
    Z.flap.position.z = THREE.MathUtils.lerp(0.001, 0.0047, cl);
    cue('close', 4.2, () => { this.onFold?.(); this.onSend?.(); });

    // 7) 밀랍 방울 → 도장이 내려와 꾹 → 올라가며 사라짐
    const waxIn = seg(4.5, 0.25);
    if (t >= 4.5) Z.wax.visible = true;
    const press = seg(5.25, 0.18);
    Z.wax.scale.set(THREE.MathUtils.lerp(0.55 * waxIn, 1, press) || 0.001, THREE.MathUtils.lerp(0.55 * waxIn, 1, press) || 0.001,
      THREE.MathUtils.lerp(2.2 * waxIn, 1, press) || 0.001);
    Z.waxTop.material.opacity = press;
    const down = seg(4.6, 0.65), up = seg(5.6, 0.55);
    Z.stamp.visible = t >= 4.55 && up < 1;
    const touch = Z.wax.position.z + 0.0031;
    Z.stamp.position.z = Z.env.position.z + THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.17, touch + 0.003, down) - 0.003 * press, 0.17, up);
    Z.stamp.position.x = Z.env.position.x + Z.wax.position.x;
    Z.stamp.position.y = Z.env.position.y + Z.wax.position.y;
    const so = Math.min(seg(4.55, 0.3), 1 - up);
    for (const m of Z.stampMats) m.opacity = so;
    cue('seal', 5.25, () => this.onSeal?.());

    if (t > 6.3) {
      Z.stamp.removeFromParent();
      Z.env.attach(Z.fold);                            // 편지는 봉투 안에 — 봉투와 함께 움직인다
      this.state = 'sent'; this.alpha = 0; this.setAlpha(0); this.onDone?.();
    }
  }

  /** 봉인된 봉투 (보내기 연출이 끝난 뒤). 가져간 쪽이 장면에 붙여 쓰면 된다 — 이 모듈은 더 이상 건드리지 않음 */
  takeEnvelope() {
    const Z = this.seal; if (!Z || this.state !== 'sent') return null;
    this.seal = null;
    Z.env.updateMatrixWorld(true);
    return Z.env;
  }

  disposeSeal() {
    const Z = this.seal; if (!Z) return;
    Z.S.removeFromParent();
    Z.tex.dispose(); Z.back.map?.dispose();
    this.seal = null;
  }
}

// 밀랍 봉인 무늬: 가장자리 고리 + 눈송이
function makeSealTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(118, 110, 10, 128, 128, 128);
  grd.addColorStop(0, '#c33a30'); grd.addColorStop(0.8, '#9e1f1b'); grd.addColorStop(1, '#6e120f');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#e07a68'; g.lineCap = 'round';
  g.lineWidth = 7; g.beginPath(); g.arc(128, 128, 104, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.arc(128, 128, 92, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 8;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + c * 70, 128 + s * 70); g.stroke();
    for (const r of [36, 54]) {
      const bx = 128 + c * r, by = 128 + s * r, l = r === 36 ? 18 : 13;
      for (const d of [-0.7, 0.7]) {
        g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + d) * l, by + Math.sin(a + d) * l); g.stroke();
      }
    }
  }
  g.fillStyle = '#e07a68'; g.beginPath(); g.arc(128, 128, 10, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}


// ─────────────────────────────────────────────────────────────────────────────
// 쉬운 사용: createHandLetter — 손 추적 읽기, 받침 배치(사용자 정면), 조명까지 알아서
// ─────────────────────────────────────────────────────────────────────────────
const CURL_FINGERS = ['index', 'middle', 'ring', 'pinky'];
const _w = new THREE.Vector3(), _c = new THREE.Vector3(), _hd = new THREE.Vector3(), _fw = new THREE.Vector3();

function handCurl(J, wrist) {
  const size = J['middle-finger-phalanx-proximal'].getWorldPosition(_c).distanceTo(wrist);
  if (!(size > 0.02)) return 0;
  let r = 0;
  for (const f of CURL_FINGERS) r += J[`${f}-finger-tip`].getWorldPosition(_c).distanceTo(wrist) / size;
  r /= CURL_FINGERS.length;                       // 편 손 ≈ 1.9, 주먹 ≈ 1.0
  return THREE.MathUtils.clamp((1.85 - r) / 0.75, 0, 1);
}

/**
 * 콘텐츠에 바로 넣는 손편지. 퀘스트(XR 세션 중)에서는 손 추적, PC(세션 밖)에서는 마우스로 써진다.
 * @param {object} o
 * @param {THREE.WebGLRenderer} o.renderer   렌더러 (XR 을 쓰려면 renderer.xr.enabled = true)
 * @param {THREE.Scene} o.scene
 * @param {THREE.Camera} o.camera            카메라 (리그 안에 있어도 됨)
 * @param {THREE.Object3D} [o.parent]        손·받침을 붙일 곳 (이동 리그를 쓰면 그 리그). 기본 scene
 * @param {'ko'|'en'} [o.lang]
 * @param {object} [o.texts]                 { dear, clear, send, tilt, move, font }
 * @param {string|null} [o.storageKey]
 * @param {number} [o.distance=0.55]         XR: 눈에서 받침까지 앞쪽 거리(m)
 * @param {number} [o.desktopDistance]       PC: 카메라에서 편지지까지 거리(m). 기본은 화면에 꽉 차게 자동
 * @param {number|(() => number)} [o.floorY=0]  바닥 높이(월드). 함수도 됨
 * @param {boolean} [o.addLight=true]        연필이 보이도록 약한 조명 추가
 * @param {boolean} [o.mouse=true]           XR 세션이 아닐 때 마우스·터치로 쓰기
 * @param {number} [o.desktopTilt]          PC: 편지지를 수직에서 몇 도 눕혀 보여 줄지.
 *                                           기본은 카메라가 내려다보는 만큼 자동 (35° + 내려다본 각도, 최대 90° = 평평)
 * @param {number|(() => number)} [o.deskY]  XR: 책상 윗면 높이(월드 m). 주면 편지지가 그 위에 평평하게 놓이고 받침은 없어짐
 * @param {boolean} [o.stand=false]          책상 없이 공중에 띄울 때 바닥까지 받침·그림자 보이기 (멀미 줄이기)
 * @param {string|null} [o.fontUrl]          머리말 글꼴 파일 (기본: 이 모듈 옆 Post.otf, null 이면 기본 글꼴)
 * @param {string|null} [o.paperUrl]         편지지 그림 (기본: 이 모듈 옆 paper.webp, null 이면 코드로 그린 종이)
 */
export function createHandLetter(o) {
  const { renderer, scene, camera } = o;
  const parent = o.parent ?? scene;
  const anchor = new THREE.Group();
  parent.add(anchor);
  const deskY = () => (typeof o.deskY === 'function' ? o.deskY() : o.deskY);
  const letter = new HandLetter(anchor, { lang: o.lang, texts: o.texts, storageKey: o.storageKey, fontUrl: o.fontUrl, paperUrl: o.paperUrl, stand: o.stand ?? false });
  if (o.addLight !== false) anchor.add(new THREE.HemisphereLight('#ffffff', '#cbb08a', 1.6));
  const hands = [0, 1].map((i) => {
    const hand = renderer.xr.getHand(i);
    if (!hand.parent) parent.add(hand);
    const entry = { hand, data: { thumb: new THREE.Vector3(), index: new THREE.Vector3(), middle: null, thumbBase: null, knuckle: new THREE.Vector3(), wrist: new THREE.Vector3(), pinky: new THREE.Vector3(), curl: 0, side: null } };
    hand.addEventListener('connected', (e) => { entry.data.side = e.data?.handedness ?? null; });   // 왼손/오른손 → 연필 자세
    return entry;
  });
  const input = [null, null];
  const distance = o.distance ?? 0.55;
  const floorY = () => (typeof o.floorY === 'function' ? o.floorY() : (o.floorY ?? 0));
  const xr = () => renderer.xr.isPresenting;

  function setFloor() {
    parent.updateMatrixWorld();
    const fl = parent.worldToLocal(new THREE.Vector3(0, floorY(), 0)).y;
    letter.setFloor(fl - anchor.position.y);
  }

  // 사용자 정면에 받침을 한 번 놓는다 (그다음은 공간에 고정)
  function placeInFront() {
    camera.updateMatrixWorld();
    camera.getWorldPosition(_hd);
    camera.getWorldDirection(_fw);
    const fw3 = _fw.clone();
    _fw.y = 0;
    if (_fw.lengthSq() < 1e-6) _fw.set(0, 0, -1);
    _fw.normalize();
    const world = _hd.clone().addScaledVector(_fw, distance);
    world.y = _hd.y - 0.1;
    parent.updateMatrixWorld();
    anchor.position.copy(parent.worldToLocal(world));
    anchor.rotation.set(0, Math.atan2(-_fw.x, -_fw.z), 0);
    anchor.updateMatrixWorld();
    const pitchDown = Math.max(0, Math.asin(THREE.MathUtils.clamp(-fw3.y, -1, 1)));
    const deskTilt = o.desktopTilt != null ? THREE.MathUtils.degToRad(o.desktopTilt)
      : Math.min(Math.PI / 2, THREE.MathUtils.degToRad(35) + pitchDown);
    letter.setViewTilt(xr() || !M ? null : deskTilt);
    setFloor();
    if (xr() || !M) {
      // 책상 높이를 알려 주면: 편지지 가운데가 책상 윗면(+3mm)에 오도록 위아래만 옮긴다
      const dy = deskY();
      if (Number.isFinite(dy)) {
        letter.paper.updateMatrixWorld(true);
        const pc = letter.paper.getWorldPosition(new THREE.Vector3());
        const wp = anchor.getWorldPosition(new THREE.Vector3());
        wp.y += dy + 0.003 - pc.y;
        anchor.position.copy(parent.worldToLocal(wp));
        anchor.updateMatrixWorld();
        setFloor();
      }
      return;
    }
    // PC: 편지지(아래 단추·연필까지)가 화면에 다 들어오도록 카메라 시선 위로 옮긴다
    let d = o.desktopDistance;
    if (!d) {
      const vFov = THREE.MathUtils.degToRad(camera.fov ?? 50);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect ?? 1.6));
      d = Math.max(0.5 / 2 / Math.tan(vFov / 2), 0.86 / 2 / Math.tan(hFov / 2)) * 1.05;
    }
    letter.paper.updateMatrixWorld(true);
    const paperC = new THREE.Vector3(0.01, -0.01, 0).applyMatrix4(letter.paper.matrixWorld);   // 왼쪽 물감 통 ~ 오른쪽 단추가 가운데로
    const shift = _hd.clone().addScaledVector(fw3, d).sub(paperC);
    const wp = anchor.getWorldPosition(new THREE.Vector3()).add(shift);
    anchor.position.copy(parent.worldToLocal(wp));
    anchor.updateMatrixWorld();
    setFloor();
  }

  function readHands() {
    hands.forEach(({ hand, data }, i) => {
      const J = hand.joints;
      const ok = hand.visible !== false && J?.wrist && J['thumb-tip'] && J['index-finger-tip']
        && J['index-finger-phalanx-proximal'] && J['pinky-finger-phalanx-proximal'] && J['index-finger-tip'].visible !== false;
      if (!ok) { input[i] = null; return; }
      J['thumb-tip'].getWorldPosition(data.thumb);
      J['index-finger-tip'].getWorldPosition(data.index);
      J['index-finger-phalanx-proximal'].getWorldPosition(data.knuckle);
      J['pinky-finger-phalanx-proximal'].getWorldPosition(data.pinky);
      J.wrist.getWorldPosition(data.wrist);
      // 중지 끝마디(펜이 얹히는 곳: 끝마디 관절과 손끝 사이), 엄지 뿌리 (펜이 기대는 물갈퀴)
      const md = J['middle-finger-phalanx-distal'], mt = J['middle-finger-tip'], tb = J['thumb-metacarpal'];
      if (md && mt) data.middle = md.getWorldPosition(data.middle ?? new THREE.Vector3()).lerp(mt.getWorldPosition(_c), 0.5);
      else data.middle = null;
      data.thumbBase = tb ? tb.getWorldPosition(data.thumbBase ?? new THREE.Vector3()) : null;
      data.curl = J['middle-finger-tip'] ? handCurl(J, _w.copy(data.wrist)) : 0;
      input[i] = data;
    });
  }

  // ── PC: 마우스 → 가상의 손 ──
  //   마우스가 가리키는 종이 위 지점에 연필 끝이 오도록 손을 옮긴다.
  //   누르면 연필 끝이 종이에 닿고(써짐), 떼면 2cm 떨어진다. 단추도 누르고 있으면 눌린다.
  const M = o.mouse !== false ? {
    hand: { thumb: new THREE.Vector3(), index: new THREE.Vector3(), knuckle: new THREE.Vector3(), wrist: new THREE.Vector3(), pinky: new THREE.Vector3(), curl: 0, side: 'right' },
    c: new THREE.Vector3(), n: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(),
    grip: new THREE.Vector3(), tipOff: new THREE.Vector3(), target: new THREE.Vector3(), hit: new THREE.Vector3(),
    ray: new THREE.Raycaster(), ndc: new THREE.Vector2(), plane: new THREE.Plane(),
    pointer: null, pressed: false, depth: 0.02, active: false, needTip: false,
  } : null;
  function paperFrame() {
    letter.paper.updateMatrixWorld(true);
    const m = letter.paper.matrixWorld;
    M.c.setFromMatrixPosition(m);
    M.n.set(0, 0, 1).transformDirection(m);
    M.up.set(0, 1, 0).transformDirection(m);
    M.right.set(1, 0, 0).transformDirection(m);
  }
  function setHand(knuckle) {
    const h = M.hand;
    h.knuckle.copy(knuckle);
    h.wrist.copy(knuckle).addScaledVector(M.up, -0.08).addScaledVector(M.n, 0.03);
    h.pinky.copy(knuckle).addScaledVector(M.right, 0.06);
    h.thumb.copy(knuckle).sub(M.grip);            // 엄지·검지 끝이 붙어 있음 = 꼬집어 쥔 채
    h.index.copy(h.thumb);
  }
  // 가상의 손을 연필 위로 가져가 꼬집는다 → 퀘스트와 똑같이 "잘 써지는 연필 자세"로 잡힘
  //   (연필 끝 ↔ 손 거리는 잡힌 다음 프레임에 재서 쓴다)
  function mouseGrab(at) {
    // 연필을 종이 위로 띄운 뒤 잡는다 (잡는 순간 연필 끝이 종이에 닿아 점이 찍히지 않게)
    letter.pencil.updateMatrixWorld();
    const center = letter.pencil.getWorldPosition(new THREE.Vector3()).addScaledVector(M.n, 0.12);
    anchor.updateMatrixWorld();
    letter.pencil.position.copy(anchor.worldToLocal(center.clone()));
    letter.pencil.updateMatrixWorld();
    M.grip.copy(M.n).multiplyScalar(0.025).addScaledVector(M.up, -0.02);   // 잡은 자리 → 검지 마디
    setHand(center.add(M.grip));
    M.target.copy(at);
    M.needTip = true;
  }
  function pointOnPaper() {
    if (!M.pointer) return null;
    const r = renderer.domElement.getBoundingClientRect();
    M.ndc.set(((M.pointer.x - r.left) / r.width) * 2 - 1, -((M.pointer.y - r.top) / r.height) * 2 + 1);
    camera.updateMatrixWorld();
    M.ray.setFromCamera(M.ndc, camera);
    M.plane.setFromNormalAndCoplanarPoint(M.n, M.c);
    return M.ray.ray.intersectPlane(M.plane, M.hit);
  }
  // 편지지(단추 포함) 위인지 — 그 위에서 누른 것만 가로채고, 나머지는 콘텐츠의 마우스 조작으로 그대로 보낸다
  function overPaper(e) {
    if (!letter.active || xr()) return false;
    M.pointer = { x: e.clientX, y: e.clientY };
    paperFrame();
    const p = pointOnPaper();
    if (!p) return false;
    _l.copy(p).applyMatrix4(_inv.copy(letter.paper.matrixWorld).invert());
    return _l.x > -W / 2 - 0.08 && _l.x < W / 2 + 0.13 && Math.abs(_l.y) < H / 2 + 0.03;
  }
  const onDown = (e) => {
    if (e.target !== renderer.domElement || !overPaper(e)) return;
    M.pressed = true;
    e.stopPropagation(); e.preventDefault();       // OrbitControls 같은 콘텐츠 조작이 같이 움직이지 않게
  };
  const onMove = (e) => {
    if (!M.pressed && e.target !== renderer.domElement) return;
    M.pointer = { x: e.clientX, y: e.clientY };
    if (M.pressed) e.stopPropagation();
  };
  const onUp = () => { M.pressed = false; };
  const onLeave = () => { if (!M.pressed) M.pointer = null; };
  if (M) {
    addEventListener('pointerdown', onDown, { capture: true });
    addEventListener('pointermove', onMove, { capture: true });
    addEventListener('pointerup', onUp, { capture: true });
    addEventListener('pointercancel', onUp, { capture: true });
    addEventListener('blur', onUp);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    if (!renderer.domElement.style.touchAction) renderer.domElement.style.touchAction = 'none';
  }
  function mouseInput(dt) {
    input[0] = input[1] = null;
    if (letter.state !== 'writing') { M.active = false; return; }
    paperFrame();
    const p = pointOnPaper();
    if (!letter.holding) {
      M.depth = 0.02;
      mouseGrab(p ?? M.c);
      M.active = true;
    } else if (M.needTip) {
      setHand(M.hand.knuckle.clone());     // 잡힌 그 자리에서 한 프레임 더 (연필 끝 위치 재기)
    } else {
      // 누를 때는 부드럽게 내려가고, 떼면 바로 들린다 (천천히 들리면 뗀 뒤에도 잠깐 써졌다)
      if (M.pressed) M.depth += (-0.008 - M.depth) * Math.min(1, dt * 25);
      else M.depth = 0.02;
      if (p) M.target.copy(p);
      setHand(_c.copy(M.target).addScaledVector(M.n, M.depth).sub(M.tipOff));
    }
    input[1] = M.hand;
  }
  // XR 에 들어가면 마우스 손이 쥔 연필을 내려놓는다 (진짜 손으로 다시 집도록)
  const onXRStart = () => {
    if (M?.active && letter.held === 1) { letter.held = -1; letter.tipFilter.reset(); }
    if (M) { M.active = false; M.pressed = false; }
    if (letter.shown) setTimeout(placeInFront, 300);   // 헤드셋 위치가 잡힌 뒤 정면에
  };
  const onXREnd = () => { if (letter.shown) { letter.held = -1; placeInFront(); } };
  renderer.xr.addEventListener('sessionstart', onXRStart);
  renderer.xr.addEventListener('sessionend', onXREnd);

  return {
    letter,
    anchor,
    /** 사용자 정면에 편지지를 띄운다 (PC 에서는 화면 가운데에 꽉 차게) */
    show() { letter.show(); placeInFront(); },
    hide() { letter.hide(); },
    /** 매 프레임 호출 (renderer.setAnimationLoop 안에서). dt = 초 */
    update(dt) {
      if (!letter.shown) return;
      dt = Math.min(dt, 0.1);
      const mouse = !xr() && M;
      if (mouse) mouseInput(dt);
      else readHands();
      letter.forceLift = !!mouse && !M.pressed;     // PC: 단추를 뗀 순간부터 잉크 없음
      letter.update(dt, input);
      if (mouse && M.needTip && letter.holding) {     // 잡혔다 → 검지 마디에서 연필 끝까지
        M.tipOff.copy(letter.tip).sub(M.hand.knuckle);
        M.needTip = false;
      }
    },
    /** 'xr' (손 추적) | 'mouse' (PC) */
    get mode() { return xr() || !M ? 'xr' : 'mouse'; },
    getImage: (type, quality) => letter.getImage(type, quality),
    get state() { return letter.state; },
    get isWriting() { return letter.active; },
    set onSend(f) { letter.onSend = f; },            // 편지가 봉투에 들어가 날개가 닫히는 순간
    set onBeforeSend(f) { letter.onBeforeSend = f; }, // (dataURL) 보내기 직전 편지 이미지
    set onDone(f) { letter.onDone = f; },            // 보내기 연출이 다 끝남 (봉인된 봉투가 책상 위에)
    set onFold(f) { letter.onFold = f; },            // 편지 접기 · 봉투에 넣기 · 날개 닫기 (종이 소리)
    set onEnvelope(f) { letter.onEnvelope = f; },    // 봉투가 미끄러져 들어옴
    set onSeal(f) { letter.onSeal = f; },            // 도장이 밀랍을 꾹 누르는 순간
    /** 보내기 연출이 끝난 뒤 봉인된 봉투를 가져간다 (없으면 null) */
    takeEnvelope: () => letter.takeEnvelope(),
    set onStroke(f) { letter.onStroke = f; },        // (speed) 쓰는 중 — 연필 소리 등
    set onClear(f) { letter.onClear = f; },
    set onColor(f) { letter.onColor = f; },          // (색) 물감을 바꿨을 때
    get color() { return letter.inkColor; },
    setColor: (c) => letter.setInk(c),
    dispose() {
      letter.dispose(); anchor.removeFromParent();
      renderer.xr.removeEventListener('sessionstart', onXRStart);
      renderer.xr.removeEventListener('sessionend', onXREnd);
      if (M) {
        removeEventListener('pointerdown', onDown, { capture: true });
        removeEventListener('pointermove', onMove, { capture: true });
        removeEventListener('pointerup', onUp, { capture: true });
        removeEventListener('pointercancel', onUp, { capture: true });
        removeEventListener('blur', onUp);
        renderer.domElement.removeEventListener('pointerleave', onLeave);
      }
    },
  };
}
