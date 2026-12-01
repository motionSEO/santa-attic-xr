// hand-letter.js — WebXR 손 추적 손편지 모듈 (Three.js r160+, Meta Quest 3 손 추적)
//
//   빛바랜 양피지 그림편지가 책상 위에 평평하게 놓인 채 나타난다. 머리말 "Dear Stranger..." (Post 글꼴)
//   · 왼쪽 물감 통 5색(빨강·초록·파랑·하양·검정)에 깃펜 끝을 담그면 그 색으로 그려짐
//   · 퀘스트: 깃펜을 꼬집거나 쥐면 → 잘 써지는 펜 자세로 손에 딱 잡힘
//     PC(XR 세션 밖): 마우스를 누른 채 끌면 써짐
//   · 연필 끝이 종이에 닿으면 써짐 (손 떨림은 One Euro 필터로 걸러 냄)
//   · 편지지 오른쪽에 붙은 [각도] 손잡이 · [지우기] · [보내기] (보내기는 맨 아래, 내 쪽)
//   · 바닥까지 내려오는 받침 + 그림자 (멀미 줄이기), 보내면 접히며 앞으로 날아감
//
//   가장 쉬운 사용법: createHandLetter({ renderer, scene, camera })  → README.md 참고
//   편지는 저장·전송하지 않는다. 필요하면 getImage() 로 PNG 를 직접 받아 쓰면 된다.
import * as THREE from 'three';

const W = 0.54, H = 0.38;               // 편지지 크기(m) — 가로로 긴 그림편지 (paper.webp 비율)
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
const DOWN = 0.0, UP = 0.01, BEHIND = 0.035, HOVER = 0.05;
// 잡기 = 꼬집기(엄지 끝 ↔ 검지 끝) 또는 손 전체로 쥐기(손가락 굽힘). 켜짐/꺼짐 기준을 달리 둬서 깜빡이지 않게
// (퀘스트에서는 힘을 뺀 손도 손가락이 살짝 굽어 있어서 쥐기 기준을 높게 — 낮으면 손을 펴도 계속 쥔 걸로 읽혀 놓아지지 않았다)
const PINCH_ON = 0.025, PINCH_OFF = 0.038, CURL_ON = 0.72, CURL_OFF = 0.55, GRAB_REACH = 0.09;
// 손 추적이 잠깐 끊기거나 손가락이 살짝 벌어져도 이 시간 안에는 연필·손잡이를 놓치지 않는다
const LET_GO = 0.12;
// 손잡이: 놓은 뒤 이 시간 동안은 다시 잡히지 않음
const HANDLE_COOL = 0.9;
// 연필: 길이, 잡는 자리에서 끝까지
const PENCIL_LEN = 0.18, GRIP_TO_TIP = 0.035;   // 깃펜 길이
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
  ko: { dear: 'Dear Stranger...', clear: '지우기', send: '보내기', tilt: '각도', font: '"Noto Sans KR", "Malgun Gothic", sans-serif' },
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

// One Euro 필터 — 손 추적 떨림 제거 (Casiez et al. 2012)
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
    this.onSend = null;        // () => void   거울에 닿는 순간
    this.onStroke = null;      // (speed) => void   쓰는 중 (소리)
    this.inked = false;
    this.pen = { down: false, last: null };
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
      const x = -W / 2 - 0.012 - POT_R, y = 0.12 - k * 0.06;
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
      if (!inside) pen.down = false;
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
        const pressure = THREE.MathUtils.clamp(-_l.z / 0.015, 0, 1);              // 깊이 누를수록 굵게
        const speedK = THREE.MathUtils.clamp(1.3 - dist0 / Math.max(dt, 1e-3) / 900, 0.6, 1.3);   // 빨리 그으면 가늘게
        const target = (2.5 + 9 * pressure) * speedK * S * PXM;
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

  // 손바닥 좌표틀 안에서의 "글씨 쓰는 연필 자세": 쥔 자리(엄지·검지 사이)를 지나고,
  // 끝은 손가락 앞쪽·손바닥 쪽·엄지 쪽으로 살짝, 윗부분은 손등 쪽 뒤로 눕는다
  writingGrip(h, i, frame) {
    const inv = _m4.copy(frame).invert();
    const grip = this.gripPoint(h, i).applyMatrix4(inv);
    // 손바닥이 좌표틀 z 의 어느 쪽인지: 왼손/오른손을 알면 그걸로, 모르면 엄지가 있는 쪽
    let palm = h.side === 'left' ? -1 : h.side === 'right' ? 1 : 0;
    if (!palm) palm = h.thumb.clone().applyMatrix4(inv).z >= 0 ? 1 : -1;
    const dir = new THREE.Vector3(0.55, -0.2, 0.75 * palm).normalize();   // x 앞(손가락), -y 엄지 쪽
    const center = grip.addScaledVector(dir, PEN_TIP_OUT - PENCIL_LEN / 2);
    const q = new THREE.Quaternion().setFromUnitVectors(_Y, dir);
    return (this.gripOffset ?? new THREE.Matrix4()).compose(center, q, _one);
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
        if (this.gripPoint(h, i).distanceTo(center) < GRAB_REACH && this.handFrame(h, _hf)) {
          this.held = i;
          this.tipFilter.reset();
          this.frameQ = null;
          this.gripOffset = this.writingGrip(h, i, _hf);   // 잡는 모양과 상관없이 잘 써지는 연필 자세로
        }
      });
    }

    if (this.holding) {
      const h = hands[this.held];
      if (!h) return;                                   // 추적이 잠깐 끊김 → 연필은 마지막 자리에
      // 잡은 모양 그대로: 잡는 순간의 "손바닥 좌표틀 ↔ 연필" 관계를 그대로 유지한다
      // (자동으로 세우지 않음 — 사람마다 편한 쥐는 법이 달라서)
      if (!this.handFrame(h, _hf)) return;
      // 손바닥 좌표틀의 떨림 걸러내기: 위치는 One Euro, 회전은 부드러운 보간
      _hf.decompose(_hp, _hq, _hs);
      const p = this.tipFilter.filter(_hp, dt);
      if (!this.frameQ) this.frameQ = _hq.clone();
      else this.frameQ.slerp(_hq, 1 - Math.exp(-dt * 14));
      _hf.compose(p, this.frameQ, _one);
      const world = _pm.multiplyMatrices(_hf, this.gripOffset);
      this.zone.updateMatrixWorld();
      _pm2.copy(this.zone.matrixWorld).invert().multiply(world).decompose(this.pencil.position, this.pencil.quaternion, _hs);
      this.pencil.updateMatrixWorld();
      this.tip.set(0, PENCIL_LEN / 2, 0).applyMatrix4(this.pencil.matrixWorld);   // 흑연 끝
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
    this.onBeforeSend?.(this.getImage());   // 날아가기 전 편지 이미지 (저장·전송은 사용하는 쪽이 결정)
    this.state = 'sending';
    this.sendT = 0;
    this.held = -1;
    this.adjust = null;
    this.cursor.visible = false;
    this.from = { pos: this.group.position.clone(), rx: this.group.rotation.x };
  }

  // 접히며 떠올라 → 나를 향해 세워지고 → 거울을 지나 거울 속 나의 가슴께로
  updateSend(dt) {
    this.sendT += dt;
    const t = this.sendT;
    const g = this.group;
    const e = (x) => x * x * (3 - 2 * x);
    const a = e(Math.min(1, t / 1.2));
    const b = e(THREE.MathUtils.clamp((t - 1.2) / 1.6, 0, 1));
    g.rotation.x = THREE.MathUtils.lerp(this.from.rx, 0, a);
    g.scale.set(1 - 0.45 * a, 1 - 0.55 * a, 1);
    g.position.set(0,
      THREE.MathUtils.lerp(this.from.pos.y, -0.05, a),
      THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.from.pos.z, 0.12, a), -0.5, b));
    g.scale.multiplyScalar(1 - 0.5 * b);
    if (b > 0.45 && !this.reached) { this.reached = true; this.onSend?.(); }
    this.paper.material.opacity = 1 - b;
    this.paper.material.depthWrite = false;
    this.inkMesh.material.opacity = 1 - b;
    this.stand.material.opacity = Math.max(0, 0.9 - a * 2);    // 받침은 편지가 떠오르면 사라짐
    this.shadow.material.opacity = Math.max(0, 1 - a * 2);
    for (const btn of this.buttons) btn.mesh.material.opacity = Math.max(0, 1 - a * 2);
    for (const hd of this.handles) hd.mesh.material.opacity = Math.max(0, 1 - a * 2);
    this.potGroup.traverse((o) => { if (o.isMesh) o.material.opacity = Math.max(0, 1 - a * 2); });
    // 연필은 제자리로 돌아가며 사라짐
    const k = Math.min(1, dt * 6);
    this.pencil.position.lerp(this.pencilHome, k);
    this.pencil.quaternion.slerp(this.pencilQuatHome, k);
    this.pencil.traverse((o) => { if (o.isMesh) o.material.opacity = Math.max(0, 1 - a); });
    if (t > 2.8) { this.state = 'sent'; this.alpha = 0; this.reached = false; this.setAlpha(0); this.onDone?.(); }
  }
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
    const entry = { hand, data: { thumb: new THREE.Vector3(), index: new THREE.Vector3(), knuckle: new THREE.Vector3(), wrist: new THREE.Vector3(), pinky: new THREE.Vector3(), curl: 0, side: null } };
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
      M.depth += ((M.pressed ? -0.008 : 0.02) - M.depth) * Math.min(1, dt * 25);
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
    set onSend(f) { letter.onSend = f; },            // 편지가 날아가 사라지는 순간
    set onBeforeSend(f) { letter.onBeforeSend = f; }, // (dataURL) 보내기 직전 편지 이미지
    set onDone(f) { letter.onDone = f; },            // 보내기 연출이 다 끝남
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
