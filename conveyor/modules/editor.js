// Developer layout editor: only loaded with ?edit in the address (index.html). F2 opens / closes it.
// Pick an object (click it, or the list), then move / turn it with the gizmo or by typing X Y Z and the rotation in degrees.
// The camera flies freely while the editor is open (right-drag = look, WASD = move, Q/E = down/up, Shift = faster).
// Edits are kept in this browser (localStorage) until saved: "복사" copies them, "파일로 저장" downloads layout-overrides.js
// (the file the game reads at start, see modules/layout.js). Values are relative to the object's parent (the parent is shown).
import { TransformControls } from 'three/addons/controls/TransformControls.js';

const STORE = 'santa.layoutEdits';
const D = Math.PI / 180;
// the room's objects worth a place in the list (whatever exists of these); everything else: click it or search by name
const ROOM_NAMES = ['MaterialDrawer', 'HerbTray', 'HerbTray002', 'MugCup', 'Desk', 'PaperRollRack', 'Table2_Wrapping', 'Table3_Basin'];
const LABELS = {
  MaterialDrawer: '서랍장', HerbTray: '허브 화분 트레이', HerbTray002: '병 선반', MugCup: '코코아 컵', Desk: '작업 책상', PaperRollRack: '포장지 롤 선반',
  Table2_Wrapping: '2번 테이블(포장)', Table3_Basin: '3번 테이블(물그릇)', RecipeBook: '레시피 북',
  Asset_mortar: '절구', Asset_pestle: '절굿공이', Asset_board: '도마', Asset_knife: '칼', Asset_basket: '과일 바구니', Asset_eucaPot: '유칼립투스 화분',
  Asset_fruit_bergamot: '베르가못', Asset_fruit_lemon: '레몬', Asset_basin: '물그릇'
};
const label = (o) => LABELS[o.name] || (o.name?.startsWith('Asset_bottle_') ? '병: ' + o.name.slice(13) : o.name || '(이름 없음)');

export function startEditor({ THREE, scene, root, camera, renderer, flow, view }) {
  const canvas = renderer.domElement;
  let edits = {};
  try { edits = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) {}
  const saveLocal = () => { try { localStorage.setItem(STORE, JSON.stringify(edits)); } catch (e) {} };
  const orig = new Map();          // key -> transform before this session's first edit (for 원래대로)
  const undo = [];
  let on = false, sel = null, stepM = 0.01, stepR = 5;

  // ---------------------------------------------------------------- UI
  const css = document.createElement('style');
  css.textContent = `
  #edOverlay{position:fixed;inset:0;z-index:9000;display:none;cursor:crosshair;touch-action:none}
  #edPanel{position:fixed;top:10px;right:10px;width:300px;max-height:calc(100vh - 20px);overflow:auto;z-index:9001;display:none;
    background:rgba(18,20,26,.94);color:#e8e8ea;font:12px/1.4 system-ui,sans-serif;border:1px solid #3a3f4b;border-radius:10px;padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,0,.4)}
  #edPanel h3{margin:0 0 6px;font-size:13px;display:flex;justify-content:space-between;align-items:center}
  #edPanel h3 small{font-weight:400;color:#9aa0ad}
  #edPanel .sec{border-top:1px solid #2c303a;margin-top:8px;padding-top:8px}
  #edPanel .row{display:flex;gap:4px;align-items:center;margin:3px 0}
  #edPanel .ax{width:14px;font-weight:700;text-align:center}
  #edPanel .ax.x{color:#ff6b6b}#edPanel .ax.y{color:#7bd88f}#edPanel .ax.z{color:#6ba8ff}
  #edPanel input[type=number]{flex:1;min-width:0;background:#0d0f13;color:#fff;border:1px solid #3a3f4b;border-radius:5px;padding:3px 5px;font:12px ui-monospace,monospace}
  #edPanel input[type=text],#edPanel select{width:100%;background:#0d0f13;color:#fff;border:1px solid #3a3f4b;border-radius:5px;padding:4px 5px;font-size:12px;box-sizing:border-box}
  #edPanel button{background:#2a2f3a;color:#e8e8ea;border:1px solid #3e4452;border-radius:5px;padding:3px 7px;font-size:12px;cursor:pointer}
  #edPanel button:hover{background:#363c4a}
  #edPanel button.on{background:#c8783a;border-color:#e0954f;color:#fff}
  #edPanel button.pm{width:24px;padding:3px 0}
  #edPanel .muted{color:#8d93a0;font-size:11px}
  #edPanel .name{font-weight:600;font-size:13px;word-break:break-all}
  #edPanel .grow{flex:1}
  #edBadge{position:fixed;left:10px;bottom:10px;z-index:9001;background:rgba(200,120,58,.92);color:#fff;font:12px system-ui;padding:5px 9px;border-radius:6px;cursor:pointer;user-select:none}
  #edToast{position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:9002;background:#222;color:#fff;font:13px system-ui;padding:7px 14px;border-radius:8px;display:none}
  @media (max-width:640px){#edPanel{width:auto;left:10px;top:auto;bottom:44px;max-height:55vh}}`;
  document.head.appendChild(css);
  const overlay = document.createElement('div'); overlay.id = 'edOverlay'; document.body.appendChild(overlay);
  const badge = document.createElement('div'); badge.id = 'edBadge'; document.body.appendChild(badge);
  const toastEl = document.createElement('div'); toastEl.id = 'edToast'; document.body.appendChild(toastEl);
  const panel = document.createElement('div'); panel.id = 'edPanel'; document.body.appendChild(panel);
  panel.innerHTML = `
    <h3>오브젝트 편집기 <small>F2 닫기</small></h3>
    <select id="edList"></select>
    <div class="row"><input type="text" id="edFind" list="edNames" placeholder="이름으로 찾기 (Enter)"></div><datalist id="edNames"></datalist>
    <div class="sec">
      <div class="name" id="edName">선택 없음</div>
      <div class="muted" id="edPath"></div>
      <div class="row"><button id="edUp" title="부모 오브젝트 선택">↑ 상위</button><button id="edReset" title="이 오브젝트를 처음 위치로">원래대로</button><button id="edUndo" title="Ctrl+Z">되돌리기</button></div>
    </div>
    <div class="sec">
      <div class="row"><b class="grow">위치 (m)</b><span class="muted">간격</span><select id="edStepM" style="width:76px"><option value="0.001">1 mm</option><option value="0.005">5 mm</option><option value="0.01" selected>1 cm</option><option value="0.05">5 cm</option><option value="0.1">10 cm</option></select></div>
      ${['x', 'y', 'z'].map(a => `<div class="row"><span class="ax ${a}">${a.toUpperCase()}</span><button class="pm" data-k="p${a}" data-d="-1">−</button><input type="number" id="edP${a}" step="0.001"><button class="pm" data-k="p${a}" data-d="1">+</button></div>`).join('')}
      <div class="muted" id="edWorld"></div>
    </div>
    <div class="sec">
      <div class="row"><b class="grow">회전 (°)</b><span class="muted">간격</span><select id="edStepR" style="width:76px"><option value="1">1°</option><option value="5" selected>5°</option><option value="15">15°</option><option value="45">45°</option><option value="90">90°</option></select></div>
      ${['x', 'y', 'z'].map(a => `<div class="row"><span class="ax ${a}">${a.toUpperCase()}</span><button class="pm" data-k="r${a}" data-d="-1">−</button><input type="number" id="edR${a}" step="0.1"><button class="pm" data-k="r${a}" data-d="1">+</button></div>`).join('')}
    </div>
    <div class="sec">
      <div class="row"><span class="muted grow">기즈모</span><button id="edMoveT">이동 (T)</button><button id="edRotT">회전 (R)</button><button id="edSpace">월드</button><button id="edSnap">스냅</button></div>
    </div>
    <div class="sec">
      <div class="row"><b class="grow">바꾼 오브젝트 <span id="edCount">0</span>개</b></div>
      <div class="row"><button id="edCopy" class="grow">값 복사</button><button id="edSave" class="grow">파일로 저장</button></div>
      <div class="row"><button id="edClear" class="grow">이 브라우저의 편집 모두 지우기</button></div>
      <div class="muted">값은 이 브라우저에 자동 보관돼요. "값 복사"한 내용을 Claude에게 보내거나, 저장한 layout-overrides.js 로 교체하면 게임에 반영돼요.</div>
    </div>
    <div class="sec muted">클릭 = 오브젝트 선택 · Alt+클릭 = 안쪽 부품 선택<br>오른쪽 드래그 = 둘러보기 · WASD 이동 · Q/E 아래/위 · Shift 빠르게 · 휠 앞뒤<br>T 이동 · R 회전 · Ctrl+Z 되돌리기 · Esc 선택 해제</div>`;
  const $ = (id) => panel.querySelector('#' + id);
  const toast = (t) => { toastEl.textContent = t; toastEl.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => toastEl.style.display = 'none', 1600); };

  // ---------------------------------------------------------------- gizmo + selection box
  const tc = new TransformControls(camera, overlay);
  tc.setSize(0.8);
  const helper = tc.getHelper ? tc.getHelper() : tc; helper.name = '__editorGizmo'; scene.add(helper);
  const box = new THREE.BoxHelper(undefined, 0xffb35c); box.name = '__editorBox'; box.visible = false; box.material.depthTest = false; box.renderOrder = 999; scene.add(box);
  const ours = (o) => { for (let p = o; p; p = p.parent) if (p === helper || p === box) return true; return false; };
  let dragStart = null;
  tc.addEventListener('dragging-changed', (e) => {
    if (e.value) dragStart = snap(sel);
    else if (sel && dragStart) { undo.push({ o: sel, t: dragStart }); dragStart = null; record(sel); }
  });
  tc.addEventListener('objectChange', () => { refreshFields(); });
  tc.enabled = false; helper.visible = false;

  // ---------------------------------------------------------------- object keys + bookkeeping
  const key = (o) => window.layoutKey(o);
  const snap = (o) => ({ p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray() });
  const restore = (o, t) => { o.position.fromArray(t.p); o.quaternion.fromArray(t.q); o.scale.fromArray(t.s); touched(o); };
  const r3 = (v) => Math.round(v * 1000) / 1000, r1 = (v) => Math.round(v * 10) / 10;
  function touched(o) {                      // after any change: frozen room meshes need their matrix again; grabbed things go back here
    o.matrixAutoUpdate = true; o.updateMatrixWorld(true);
    if (o.userData.home) { o.userData.home.pos = o.getWorldPosition(new THREE.Vector3()); o.userData.home.quat = o.getWorldQuaternion(new THREE.Quaternion()); }
    if (o === flow?.book && flow.bookHome) flow.bookHome = { pos: o.position.clone(), quat: o.quaternion.clone(), scale: o.scale.clone() };
  }
  function record(o) {                       // write the object's current transform into the edits
    const k = key(o);
    if (!orig.has(k)) orig.set(k, o.userData.__edOrig || snap(o));
    const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'XYZ');
    edits[k] = { p: o.position.toArray().map(r3), r: [e.x / D, e.y / D, e.z / D].map(r1) };
    touched(o); saveLocal(); refreshCount();
  }
  function remember(o) { if (o && !o.userData.__edOrig) o.userData.__edOrig = snap(o); }

  // ---------------------------------------------------------------- selecting
  const containers = () => new Set([scene, root, flow?.group, ...root.children.filter(c => /^Table/.test(c.name))].filter(Boolean));
  function topOf(o) { const C = containers(); while (o.parent && !C.has(o.parent)) o = o.parent; return o; }
  function select(o) {
    sel = o || null;
    if (sel) { remember(sel); sel.matrixAutoUpdate = true; tc.attach(sel); } else tc.detach();
    helper.visible = !!sel && on; tc.enabled = !!sel && on;
    box.visible = !!sel && on; if (sel) box.setFromObject(sel);
    refreshFields(); syncList();
  }
  function buildList() {
    const L = $('edList'), opts = ['<option value="">— 오브젝트 고르기 —</option>'];
    const flowKids = (flow?.group?.children || []).filter(o => o.name && !/^(HintPanel|__)/.test(o.name));
    const roomKids = ROOM_NAMES.map(n => root.getObjectByName(n)).filter(Boolean);
    const all = [['작업 도구 (게임)', flowKids], ['방 가구', roomKids]];
    if (Object.keys(edits).length) all.unshift(['바꾼 것', Object.keys(edits).map(k => window.resolveLayoutKey(scene, k)).filter(Boolean)]);
    listObjs = [];
    for (const [g, arr] of all) {
      opts.push(`<optgroup label="${g}">`);
      for (const o of arr) { listObjs.push(o); opts.push(`<option value="${listObjs.length - 1}">${label(o)}${LABELS[o.name] ? ' · ' + o.name : ''}</option>`); }
      opts.push('</optgroup>');
    }
    L.innerHTML = opts.join('');
    const names = new Set(); scene.traverse(o => { if (o.name && !ours(o)) names.add(o.name); });
    $('edNames').innerHTML = [...names].sort().map(n => `<option value="${n.replace(/"/g, '&quot;')}">`).join('');
    syncList();
  }
  let listObjs = [];
  function syncList() { const i = listObjs.indexOf(sel); $('edList').value = i >= 0 ? String(i) : ''; }
  $('edList').onchange = (e) => { const o = listObjs[+e.target.value]; if (o) { select(o); focusOn(o); } };
  $('edFind').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; const n = e.target.value.trim(); if (!n) return;
    const o = scene.getObjectByName(n); if (o) { select(o); focusOn(o); } else toast('그 이름의 오브젝트가 없어요');
  });

  // ---------------------------------------------------------------- fields
  const fld = { px: $('edPx'), py: $('edPy'), pz: $('edPz'), rx: $('edRx'), ry: $('edRy'), rz: $('edRz') };
  function refreshFields() {
    const has = !!sel;
    for (const i of Object.values(fld)) i.disabled = !has;
    $('edName').textContent = has ? label(sel) + (LABELS[sel.name] ? ` (${sel.name})` : '') : '선택 없음';
    if (!has) { $('edPath').textContent = '오브젝트를 클릭하거나 목록에서 고르세요'; $('edWorld').textContent = ''; for (const i of Object.values(fld)) i.value = ''; return; }
    const par = sel.parent, ident = par && par.matrixWorld.equals(new THREE.Matrix4());
    $('edPath').textContent = '부모: ' + (par?.name || '(이름 없음)') + (ident ? ' · 값 = 월드 좌표' : ' · 부모 기준 좌표') + (edits[key(sel)] ? ' · 바뀜' : '');
    const act = document.activeElement;
    const e = new THREE.Euler().setFromQuaternion(sel.quaternion, 'XYZ');
    const vals = { px: sel.position.x, py: sel.position.y, pz: sel.position.z, rx: e.x / D, ry: e.y / D, rz: e.z / D };
    for (const [k, i] of Object.entries(fld)) if (i !== act) i.value = k[0] === 'p' ? r3(vals[k]) : r1(vals[k]);
    const w = sel.getWorldPosition(new THREE.Vector3());
    $('edWorld').textContent = ident ? '' : `월드: ${r3(w.x)}, ${r3(w.y)}, ${r3(w.z)}`;
    box.setFromObject(sel);
  }
  function setField(k, v) {
    if (!sel || !isFinite(v)) return;
    undo.push({ o: sel, t: snap(sel) });
    if (k[0] === 'p') sel.position[k[1]] = v;
    else { const e = new THREE.Euler().setFromQuaternion(sel.quaternion, 'XYZ'); e[k[1]] = v * D; sel.quaternion.setFromEuler(e); }
    record(sel); refreshFields();
  }
  for (const [k, i] of Object.entries(fld)) i.addEventListener('change', () => setField(k, parseFloat(i.value)));
  panel.querySelectorAll('button.pm').forEach(b => b.onclick = () => {
    if (!sel) return; const k = b.dataset.k, d = +b.dataset.d;
    const cur = parseFloat(fld[k].value) || 0;
    setField(k, k[0] === 'p' ? r3(cur + d * stepM) : r1(cur + d * stepR));
  });
  $('edStepM').onchange = (e) => { stepM = +e.target.value; applySnap(); };
  $('edStepR').onchange = (e) => { stepR = +e.target.value; applySnap(); };
  let snapOn = false;
  function applySnap() { tc.setTranslationSnap(snapOn ? stepM : null); tc.setRotationSnap(snapOn ? stepR * D : null); $('edSnap').classList.toggle('on', snapOn); }
  $('edSnap').onclick = () => { snapOn = !snapOn; applySnap(); };
  function setMode(m) { tc.setMode(m); $('edMoveT').classList.toggle('on', m === 'translate'); $('edRotT').classList.toggle('on', m === 'rotate'); }
  $('edMoveT').onclick = () => setMode('translate'); $('edRotT').onclick = () => setMode('rotate');
  $('edSpace').onclick = () => { tc.setSpace(tc.space === 'world' ? 'local' : 'world'); $('edSpace').textContent = tc.space === 'world' ? '월드' : '로컬'; };
  setMode('translate'); tc.setSpace('world');
  $('edUp').onclick = () => { if (sel?.parent && sel.parent !== scene) select(sel.parent); };
  $('edReset').onclick = () => {
    if (!sel) return; const k = key(sel), t = orig.get(k) || sel.userData.__edOrig; if (!t) return;
    undo.push({ o: sel, t: snap(sel) }); restore(sel, t);
    record(sel); refreshFields(); toast('페이지를 열었을 때 위치로 돌렸어요');
  };
  function doUndo() { const u = undo.pop(); if (!u) return toast('되돌릴 게 없어요'); restore(u.o, u.t); record(u.o); if (u.o === sel) refreshFields(); }
  $('edUndo').onclick = doUndo;

  // ---------------------------------------------------------------- export
  const refreshCount = () => { $('edCount').textContent = Object.keys(merged()).length; };
  const merged = () => Object.assign({}, window.LAYOUT_OVERRIDES || {}, edits);
  function fileText() {
    const m = merged(), lines = Object.entries(m).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `  ${JSON.stringify(k)}: { "p": [${v.p.join(', ')}], "r": [${v.r.join(', ')}] },   // ${label({ name: k.split('/').pop() })}`);
    return `// Object positions / rotations set in the developer editor (open the game with ?edit, then F2).
// The editor's "파일로 저장" writes this whole file; replace it and the game starts with these values.
// key = path of object names from the scene; p = position (m), r = rotation (degrees, XYZ), both relative to the parent.
window.LAYOUT_OVERRIDES = {
${lines.join('\n')}
};
`;
  }
  $('edCopy').onclick = async () => {
    const t = fileText();
    try { await navigator.clipboard.writeText(t); toast('복사했어요'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('복사했어요'); }
  };
  $('edSave').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([fileText()], { type: 'text/javascript' }));
    a.download = 'layout-overrides.js'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('edClear').onclick = () => {
    if (!confirm('이 브라우저에 보관된 편집을 모두 지울까요? (새로고침하면 원래 배치로 돌아가요)')) return;
    for (const k of Object.keys(edits)) { const o = window.resolveLayoutKey(scene, k), t = orig.get(k) || o?.userData.__edOrig; if (o && t) restore(o, t); }
    edits = {}; saveLocal(); refreshCount(); refreshFields(); buildList(); toast('지웠어요');
  };

  // ---------------------------------------------------------------- camera (free fly while the editor is open)
  let yaw = 0, pitch = 0;
  const keys = new Set(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function focusOn(o) {                      // look at the object from where the camera is, a little closer if it is far
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    const d = c.clone().sub(camera.position), len = d.length();
    if (len > 1.2) camera.position.addScaledVector(d.normalize(), len - 1.0);
    const v = c.clone().sub(camera.position).normalize();
    yaw = Math.atan2(-v.x, -v.z); pitch = Math.asin(THREE.MathUtils.clamp(v.y, -1, 1));
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  let last = performance.now();
  (function tick() {
    requestAnimationFrame(tick);
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (!on || renderer.xr.isPresenting) return;
    const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.4 : 0.8) * dt;
    camera.getWorldDirection(fwd); right.crossVectors(fwd, UP).normalize();
    if (keys.has('KeyW')) camera.position.addScaledVector(fwd, sp);
    if (keys.has('KeyS')) camera.position.addScaledVector(fwd, -sp);
    if (keys.has('KeyD')) camera.position.addScaledVector(right, sp);
    if (keys.has('KeyA')) camera.position.addScaledVector(right, -sp);
    if (keys.has('KeyE')) camera.position.y += sp;
    if (keys.has('KeyQ')) camera.position.y -= sp;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    if (sel) { box.setFromObject(sel); if (tc.dragging) refreshFields(); }
  })();

  // ---------------------------------------------------------------- input on the overlay (the game gets nothing while editing)
  let look = null, down = null;
  overlay.addEventListener('contextmenu', e => e.preventDefault());
  overlay.addEventListener('pointerdown', (e) => {
    if (e.button === 2) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; overlay.setPointerCapture(e.pointerId); return; }
    if (e.button === 0) down = { x: e.clientX, y: e.clientY, alt: e.altKey, gizmo: tc.axis !== null };
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!look || e.pointerId !== look.id) return;
    yaw -= (e.clientX - look.x) * 0.004; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - look.y) * 0.004, -1.55, 1.55);
    look.x = e.clientX; look.y = e.clientY;
  });
  overlay.addEventListener('pointerup', (e) => {
    if (look && e.pointerId === look.id) { look = null; return; }
    if (e.button !== 0 || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4, wasGizmo = down.gizmo; down = null;
    if (moved || wasGizmo) return;
    const r = overlay.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), camera);
    const vis = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    const hit = ray.intersectObject(scene, true).find(h => !ours(h.object) && vis(h.object) && !h.object.isSprite && !h.object.isLine && !h.object.isPoints);
    if (!hit) return select(null);
    select(e.altKey ? hit.object : topOf(hit.object));
  });
  overlay.addEventListener('wheel', (e) => { e.preventDefault(); camera.getWorldDirection(fwd); camera.position.addScaledVector(fwd, -Math.sign(e.deltaY) * 0.12); }, { passive: false });

  const typing = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  addEventListener('keydown', (e) => {
    if (e.code === 'F2') { e.preventDefault(); e.stopImmediatePropagation(); toggle(); return; }
    if (!on) return;
    e.stopImmediatePropagation();            // the game's keys (Space, WASD...) are off while editing
    if (typing(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); doUndo(); return; }
    if (e.code === 'KeyT') setMode('translate');
    else if (e.code === 'KeyR') setMode('rotate');
    else if (e.code === 'Escape') select(null);
    else keys.add(e.code);
  }, true);
  addEventListener('keyup', (e) => { keys.delete(e.code); if (on) e.stopImmediatePropagation(); }, true);
  addEventListener('blur', () => keys.clear());

  // ---------------------------------------------------------------- open / close
  let saved = null;
  function toggle(force) {
    on = force ?? !on;
    overlay.style.display = panel.style.display = on ? 'block' : 'none';
    const title = document.getElementById('start'); if (title) title.style.display = on ? 'none' : '';   // the title screen would cover the room
    badge.textContent = on ? '편집 중 · F2 = 게임으로' : '개발자 편집 모드 · F2 = 편집기 열기';
    if (on) {
      if (document.pointerLockElement) document.exitPointerLock();
      saved = { pos: camera.position.clone(), view: view.get() };
      [yaw, pitch] = view.get(); window.__editorCam = true; buildList();
    } else {
      window.__editorCam = false; keys.clear();
      if (saved) { view.set(...saved.view); }
    }
    helper.visible = tc.enabled = box.visible = on && !!sel;
    refreshFields();
  }
  badge.onclick = () => toggle();
  refreshCount(); toggle(false);
  console.log('[editor] ?edit: F2 opens the layout editor');
  return { toggle, select, get selected() { return sel; }, get edits() { return edits; }, fileText };
}
