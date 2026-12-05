/**
 * 배스밤 모양 6종 — 전부 코드로 만든 한 덩어리 메쉬 (색 · 반짝임은 정점 속성)
 *
 *   속성: position, normal, color(정점 색), shine(0 가루 질감 … 1 금속 반짝이: 구리 점 · 은 별 · 금 별)
 *   좌표: 물에 떴을 때 위가 +Y. 납작한 모양(트리 · 산타 · 진저브레드 · 눈사람)은 앞면이 +Y 를 봄
 *   크기: 대략 7~8cm. 메쉬 하나 2~5천 삼각형 (퀘스트에서 여러 개 동시에 떠도 가벼움)
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const C = (hex) => new THREE.Color(hex);

/** 조각 하나: 비색인 · position/normal 만 남기고 색 · 반짝임 속성 붙임 */
function part(g, col, shine = 0, jitter = 0.03, rnd = Math.random) {
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(col === null && k === 'color')) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, c = new Float32Array(n * 3), s = new Float32Array(n).fill(shine);
  if (col === null) { g.setAttribute('shine', new THREE.BufferAttribute(s, 1)); return g; }
  const cols = Array.isArray(col) ? col : null;
  const base = new THREE.Color();
  for (let i = 0; i < n; i++) {
    if (typeof col === 'function') base.copy(col(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)));
    else base.copy(cols ? cols[0] : col);
    const j = 1 + (rnd() - 0.5) * jitter;
    c[i * 3] = base.r * j; c[i * 3 + 1] = base.g * j; c[i * 3 + 2] = base.b * j; s[i] = shine;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('shine', new THREE.BufferAttribute(s, 1));
  return g;
}

/** 부드럽게 둥근 실루엣: 점들을 지나는 곡선 (닫힘) */
function softShape(pts, mirror = true) {
  let all = pts.map(([x, y]) => new THREE.Vector2(x, y));
  if (mirror) all = all.concat(pts.slice().reverse().filter(([x]) => x > 1e-6).map(([x, y]) => new THREE.Vector2(-x, y)));
  const curve = new THREE.SplineCurve([...all, all[0]]);
  return new THREE.Shape(curve.getSpacedPoints(90));
}
/** 앞면이 +Z 인 납작한 덩어리 (가운데가 z=0) */
function slab(shape, depth, bevel, seg = 3) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: seg, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function starShape(ro, ri, n = 5, rot = Math.PI / 2) {
  const s = new THREE.Shape();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro, a = rot + (i / (n * 2)) * Math.PI * 2;
    i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}
function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function rng(seed) { let s = seed * 9301 + 49297; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }
/** 반구 점 (앞면 +Z 에 반쯤 박힘) */
function dot(x, y, z, r, col, shine, rnd) { return part(new THREE.SphereGeometry(r, 10, 6).translate(x, y, z), col, shine, 0.06, rnd); }
const faceUp = (g) => g.rotateX(-Math.PI / 2);     // 앞면(+Z) → 위(+Y)

// ---------------------------------------------------------------- 1) 크리스마스 트리
function tree(rnd) {
  const outline = [[0, 0.041], [0.008, 0.033], [0.02, 0.018], [0.014, 0.015], [0.028, 0.002], [0.019, -0.001], [0.035, -0.019],
    [0.028, -0.026], [0.009, -0.027], [0.009, -0.036]];
  const sh = softShape(outline);
  const T = 0.011, F = T + 0.005, parts = [];
  parts.push(part(slab(sh, T * 2, 0.005), (x, y, z) => (z < -T * 0.4 ? C('#d9e35a') : C('#7cc462')), 0, 0.05, rnd));
  // 층마다 연두 · 초록 겹 (살짝 도톰하게 앞으로)
  const tiers = [
    { pts: [[0, 0.034], [0.012, 0.02], [0.016, 0.016], [0.0, 0.014]], c: '#c9dc4e' },
    { pts: [[0, 0.012], [0.02, 0.004], [0.024, -0.002], [0.0, -0.004]], c: '#8fd06a' },
    { pts: [[0, -0.006], [0.026, -0.016], [0.029, -0.022], [0.0, -0.024]], c: '#c9dc4e' },
  ];
  for (const t of tiers) parts.push(part(slab(softShape(t.pts), 0.004, 0.003, 2).translate(0, 0, F - 0.0015), C(t.c), 0, 0.05, rnd));
  // 구리빛 장식 점
  const dots = [[-0.006, 0.022], [0.007, 0.02], [-0.013, 0.004], [0.004, 0.006], [0.016, -0.002], [-0.02, -0.014], [-0.004, -0.012],
    [0.012, -0.016], [0.024, -0.019], [-0.016, -0.022], [0.0, 0.028]];
  for (const [x, y] of dots) parts.push(dot(x, y, F + 0.003, 0.0028 + rnd() * 0.0012, C('#b8692c'), 1, rnd));
  // 꼭대기 별 · 밑동
  parts.push(part(slab(starShape(0.0085, 0.0038), 0.005, 0.0015, 1).translate(0, 0.041, T * 0.4), C('#b8692c'), 1, 0.05, rnd));
  parts.push(part(slab(new THREE.Shape([new THREE.Vector2(-0.007, -0.034), new THREE.Vector2(0.007, -0.034), new THREE.Vector2(0.008, -0.043), new THREE.Vector2(-0.008, -0.043)]), 0.012, 0.002, 1), C('#b06a36'), 0.7, 0.05, rnd));
  return faceUp(mergeGeometries(parts));
}

// ---------------------------------------------------------------- 2) 산타
function santa(rnd) {
  const outline = [[0, 0.046], [0.006, 0.043], [0.011, 0.034], [0.018, 0.025], [0.021, 0.016], [0.022, 0.006], [0.027, -0.006], [0.029, -0.02], [0.028, -0.034],
    [0.023, -0.043], [0.0, -0.045]];
  const T = 0.014, F = T + 0.006, parts = [];
  // 몸통 분홍 · 뒷면은 주황 · 노랑 (물에 풀리면 나오는 색)
  parts.push(part(slab(softShape(outline), T * 2, 0.006), (x, y, z) => (z < -T * 0.3 ? (y > 0 ? C('#ffb24a') : C('#ffd36a')) : C('#f2949c')), 0, 0.04, rnd));
  // 모자 털 띠 · 방울
  parts.push(part(slab(softShape([[0, 0.026], [0.012, 0.026], [0.02, 0.02], [0.019, 0.015], [0, 0.016]]), 0.004, 0.002, 2).translate(0, 0, F - 0.001), C('#f7f3ee'), 0, 0.04, rnd));
  parts.push(part(new THREE.SphereGeometry(0.0065, 12, 8).translate(0, 0.047, 0.004), C('#f7f3ee'), 0, 0.04, rnd));
  // 얼굴 (살구빛) · 눈 · 코
  parts.push(part(slab(softShape([[0, 0.016], [0.011, 0.014], [0.012, 0.007], [0, 0.006]]), 0.003, 0.0015, 2).translate(0, 0, F - 0.001), C('#f7c6b0'), 0, 0.03, rnd));
  for (const s of [-1, 1]) parts.push(dot(s * 0.0045, 0.0125, F + 0.0018, 0.0013, C('#5a3a3a'), 0, rnd));
  parts.push(dot(0, 0.0092, F + 0.002, 0.0026, C('#f39aa0'), 0, rnd));
  // 수염: 물결진 아래쪽, 콧수염
  parts.push(part(slab(softShape([[0, 0.008], [0.009, 0.008], [0.015, 0.004], [0.016, -0.006], [0.013, -0.014], [0.008, -0.012], [0.004, -0.02], [0, -0.017]]), 0.006, 0.003, 2).translate(0, 0, F + 0.0005), C('#f7f3ee'), 0, 0.04, rnd));
  for (const s of [-1, 1]) parts.push(part(new THREE.SphereGeometry(0.005, 10, 6).scale(1.3, 0.6, 0.6).translate(s * 0.005, 0.0062, F + 0.0045), C('#fbf8f4'), 0, 0.03, rnd));
  // 수염 결 (가는 홈 대신 살짝 밝은 줄)
  for (let i = 0; i < 6; i++) { const x = -0.01 + i * 0.004; parts.push(part(new THREE.CylinderGeometry(0.0009, 0.0009, 0.014, 4).translate(x, -0.004, F + 0.0058), C('#ffffff'), 0, 0.02, rnd)); }
  // 벨트 · 버클 · 장갑
  parts.push(part(new THREE.BoxGeometry(0.05, 0.005, 0.004).translate(0, -0.027, F - 0.0005), C('#d9606e'), 0, 0.03, rnd));
  parts.push(part(new THREE.BoxGeometry(0.008, 0.007, 0.003).translate(0, -0.027, F + 0.0015), C('#f7f3ee'), 0.3, 0.03, rnd));
  for (const s of [-1, 1]) parts.push(part(new THREE.SphereGeometry(0.0045, 10, 6).scale(1, 1.1, 0.7).translate(s * 0.02, -0.012, F - 0.0005), C('#e8848e'), 0, 0.04, rnd));
  for (const s of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.011, 0.006, 0.004).translate(s * 0.009, -0.04, F - 0.001), C('#e57e88'), 0, 0.03, rnd));
  return faceUp(mergeGeometries(parts));
}

// ---------------------------------------------------------------- 3) 진저브레드 (위에 바삭한 토피 조각)
function gingerbread(rnd) {
  const outline = [[0, 0.04], [0.009, 0.038], [0.012, 0.03], [0.009, 0.022], [0.016, 0.02], [0.03, 0.017], [0.034, 0.01], [0.03, 0.004],
    [0.016, 0.002], [0.017, -0.012], [0.026, -0.03], [0.022, -0.038], [0.014, -0.036], [0.004, -0.022], [0, -0.022]];
  const sh = softShape(outline), T = 0.01, F = T + 0.005, parts = [];
  parts.push(part(slab(sh, T * 2, 0.005), (x, y, z) => (z < -T * 0.2 ? C('#f6b21c') : C('#eda22a')), 0, 0.05, rnd));
  // 토피 조각: 실루엣 안쪽에 촘촘히 (갈색 · 캐러멜 · 주황)
  const poly = sh.getPoints(60), cols = ['#b5622a', '#cf7a34', '#e09a4a', '#9a5224', '#eab060', '#c8743a'];
  let placed = 0, tries = 0;
  while (placed < 150 && tries++ < 2000) {
    const x = (rnd() - 0.5) * 0.07, y = (rnd() - 0.5) * 0.08;
    if (!inPoly(poly, x, y) || inPoly(poly, x * 1.25, y * 1.18) === false && rnd() < 0.7) continue;     // 가장자리는 덜
    const s = 0.0018 + rnd() * 0.0024;
    const g = new THREE.IcosahedronGeometry(s, 0).scale(0.8 + rnd() * 0.5, 0.8 + rnd() * 0.5, 0.6 + rnd() * 0.4);
    g.rotateX(rnd() * 3).rotateY(rnd() * 3).rotateZ(rnd() * 3).translate(x, y, F - 0.0005 + rnd() * 0.0015);
    parts.push(part(g, C(cols[Math.floor(rnd() * cols.length)]), 0.35, 0.12, rnd)); placed++;
  }
  return faceUp(mergeGeometries(parts));
}

// ---------------------------------------------------------------- 4) 눈꽃 공 (위: 하얀 눈꽃 부조, 아래: 파란 팔각)
function snowflake(rnd) {
  const R = 0.034, g = mergeVertices(new THREE.IcosahedronGeometry(R, 22).deleteAttribute('uv').deleteAttribute('normal'));
  const p = g.attributes.position, v = new THREE.Vector3(), cols = new Float32Array(p.count * 3);
  const white = C('#f3f6f4'), mint = C('#bfe6e4'), blue = C('#2f9fe6'), pale = C('#a9dced'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const phi = Math.atan2(v.z, v.x), th = Math.acos(Math.max(-1, Math.min(1, v.y)));   // th: 꼭대기에서 각
    const band = 0.1 + 0.05 * Math.sin(phi * 7 + 1.3) + 0.03 * Math.sin(phi * 13);
    let r = R;
    if (v.y > band) {
      // 6갈래 눈꽃: 가지 + 비스듬한 잔가지 (고사리 잎처럼)
      const sec = Math.PI / 3, a = ((phi % sec) + sec) % sec - sec / 2, dArm = Math.abs(a) * Math.sin(th);
      const along = th / (Math.PI / 2);
      const arm = Math.exp(-((dArm / 0.035) ** 2)) * (along < 1.05 ? 1 : 0);
      const fern = Math.exp(-((Math.abs(((along * 6 - Math.abs(a) * 9) % 1) - 0.5) / 0.12) ** 2)) * (dArm < 0.2 ? 1 : 0) * smooth(0.1, 0.25, along) * (1 - smooth(0.85, 1.05, along));
      const center = Math.exp(-((th / 0.18) ** 2));
      const relief = Math.max(arm, fern * 0.7, center);
      r = R * (1 + 0.07 * relief);
      c.copy(white).lerp(mint, Math.min(1, relief * 0.9 + (1 - v.y) * 0.25));
      if (v.y < band + 0.07) c.lerp(blue, smooth(band + 0.07, band, v.y) * 0.8);    // 위 · 아래 사이 물결 파란 띠
    } else {
      // 아래: 팔각 면 (평평)
      const P8 = Math.PI / 8, a8 = ((phi + P8) % (2 * P8) + 2 * P8) % (2 * P8) - P8;
      r = R * Math.cos(P8) / Math.cos(a8) * 0.97;
      c.copy(v.y > band - 0.22 ? blue : pale);
      if (v.y < -0.85) r *= 0.98 + 0.0;            // 바닥 살짝 평평
    }
    if (v.y < -0.9) v.y = -0.9;
    v.multiplyScalar(r); p.setXYZ(i, v.x, v.y, v.z);
    c.multiplyScalar(0.97 + rnd() * 0.05); cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.computeVertexNormals();
  return part(g, null, 0);
}
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// ---------------------------------------------------------------- 5) 별밤 (보랏빛 돔 + 은빛 별)
function starry(rnd) {
  const R = 0.034, g = mergeVertices(new THREE.IcosahedronGeometry(R, 12).deleteAttribute('uv').deleteAttribute('normal'));
  const p = g.attributes.position, v = new THREE.Vector3(), cols = new Float32Array(p.count * 3), c = new THREE.Color();
  const top = C('#6f78e6'), lil = C('#a9a4f2'), deep = C('#4a3fc8');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const phi = Math.atan2(v.z, v.x), band = -0.1 + 0.04 * Math.sin(phi * 9);
    let r = R;
    if (v.y < band) {
      const P8 = Math.PI / 8, a8 = ((phi + P8) % (2 * P8) + 2 * P8) % (2 * P8) - P8;
      r = R * Math.cos(P8) / Math.cos(a8) * 0.96; c.copy(deep);
    } else c.copy(top).lerp(lil, rnd() < 0.12 ? 0.8 : 0.15 * rnd());        // 은은한 반짝 가루
    if (v.y < -0.85) v.y = -0.85;
    v.multiplyScalar(r); p.setXYZ(i, v.x, v.y, v.z);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.computeVertexNormals();
  const parts = [part(g, null, 0)];
  // 은빛 별: 표면 위에 법선 방향으로
  const spots = [[0, 1], [0.3, 0.68], [1.55, 0.7], [2.8, 0.66], [4.05, 0.7], [5.3, 0.67], [0.95, 0.36], [3.45, 0.38]];
  const q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  for (const [ph, y] of spots) {
    const n = new THREE.Vector3(Math.cos(ph) * Math.sqrt(1 - y * y), y, Math.sin(ph) * Math.sqrt(1 - y * y)).normalize();
    const s = y > 0.9 ? 0.011 : 0.0075 + rnd() * 0.0015;
    const sg = slab(starShape(s, s * 0.45, 5, Math.PI / 2 + rnd()), 0.002, 0.0012, 1);
    q.setFromUnitVectors(Z, n); sg.applyQuaternion(q); sg.translate(n.x * R * 0.985, n.y * R * 0.985, n.z * R * 0.985);
    parts.push(part(sg, C('#dfe0ea'), 1, 0.04, rnd));
  }
  return mergeGeometries(parts);
}

// ---------------------------------------------------------------- 6) 눈사람 (하얀 겉, 옆 · 뒤로 무지개)
function snowman(rnd) {
  const rainbow = ['#2f5cff', '#18c0e0', '#3cd070', '#ffd23a', '#ff4f7a', '#b04fff'].map(C);
  const W = C('#f4f2ec');
  const side = (x, y, z) => {                       // 뒷면 가장자리로 갈수록 무지개 (높이 따라 색)
    const k = smooth(-0.002, -0.012, z);
    const i = Math.min(5, Math.max(0, Math.floor((y + 0.045) / 0.09 * 6)));
    return W.clone().lerp(rainbow[i], k * 0.9);
  };
  const parts = [];
  parts.push(part(new THREE.SphereGeometry(0.026, 24, 16).scale(1, 0.95, 0.62).translate(0, -0.016, 0), side, 0, 0.03, rnd));      // 몸
  parts.push(part(new THREE.SphereGeometry(0.018, 22, 14).scale(1, 0.95, 0.66).translate(0, 0.019, 0.001), side, 0, 0.03, rnd));    // 머리
  // 골지 비니 (둥근 머리 덮개) + 두툼한 접은 단 + 방울
  const hat = new THREE.SphereGeometry(0.0185, 28, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const hp = hat.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), z = hp.getZ(i), a = Math.atan2(z, x), k = 1 + 0.045 * Math.abs(Math.sin(a * 10));
    hp.setXYZ(i, x * k, hp.getY(i) * 1.15, z * k * 0.72);
  }
  hat.computeVertexNormals();
  parts.push(part(hat.translate(0, 0.027, 0.001), side, 0, 0.03, rnd));
  const cuff = new THREE.CylinderGeometry(0.0195, 0.0195, 0.007, 28, 1, true);
  const cp = cuff.attributes.position;
  for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), z = cp.getZ(i), a = Math.atan2(z, x), k = 1 + 0.06 * Math.abs(Math.sin(a * 14)); cp.setXYZ(i, x * k, cp.getY(i), z * k * 0.74); }
  cuff.computeVertexNormals();
  parts.push(part(cuff.translate(0, 0.029, 0.001), side, 0, 0.03, rnd));
  parts.push(part(new THREE.SphereGeometry(0.0055, 12, 8).translate(0, 0.05, 0.0), side, 0, 0.03, rnd));
  // 목도리
  parts.push(part(new THREE.TorusGeometry(0.0165, 0.0045, 8, 24).scale(1, 1, 0.75).rotateX(Math.PI / 2).translate(0, 0.004, 0.001), side, 0, 0.03, rnd));
  parts.push(part(new THREE.BoxGeometry(0.008, 0.014, 0.004).rotateZ(0.2).translate(0.01, -0.006, 0.015), W, 0, 0.03, rnd));
  // 당근 코 (하얗게) · 눈
  parts.push(part(new THREE.ConeGeometry(0.0035, 0.012, 10).rotateX(Math.PI / 2).translate(0, 0.017, 0.017), W, 0, 0.03, rnd));
  for (const s of [-1, 1]) parts.push(dot(s * 0.0055, 0.022, 0.0115, 0.0016, C('#e6e2da'), 0, rnd));
  return faceUp(mergeGeometries(parts));
}

const BUILDERS = { tree, santa, gingerbread, snowflake, starry, snowman };
/** id 에 맞는 배스밤 지오메트리 (seed 로 조금씩 다르게) */
export function makeShapedBomb(id, seed = 1) {
  const g = BUILDERS[id](rng(seed));
  g.computeBoundingSphere();
  return g;
}
