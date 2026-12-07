/* =====================================================================
   santa.js — Nicholas, the rigged Santa from santa-module.zip (modules/santa/santa.glb)
   ---------------------------------------------------------------------
   <script src="modules/santa.js"></script>   (plain script; three comes from the page's importmap)
   Same API as the old felt Santa, so flow.js did not have to change much:

   const santa = createSanta(THREE, { height: 1.62 });   // the GLB streams in; the object is empty until then
   scene.add(santa.object);
   santa.update(dt, lookTarget);                          // every frame

   await santa.walkTo(p, { speed, via }); await santa.walkPath([a, b, c]); await santa.turnTo(p);
   santa.talk(true); santa.wave(true); santa.setExpression('happy'); santa.lookUp(0.3); santa.nod();
   santa.pose('offer' | 'take' | 'give' | 'pocket' | 'ponder' | null);

   Clips from the file (all baked in Blender, wiggle bones included):
     Idle  standing                Walk  walking (speed-matched)     Talk  talking, right-hand gesture
     Santa_Blink  30 s of blinks, layered on the eyes all the time (the 2.5 s Idle loop blinked like a metronome)
     Santa_Flustered  the base pose while he puzzles over the chimney
   Motions the file does not have are made here on the same rig (two-bone IK on the arms + head/spine offsets,
   applied on top of the clips each frame):
     wave    right hand up, waving (door greeting, farewell)
     offer   both hands held out, palms up (waiting for your gift and letter)
     take    catching what you hand him and pulling it to his chest
     pocket  right hand to the back pocket
     give    leaning in and holding a gift out to you, a small push toward you
     ponder  right hand scratching his head
   ===================================================================== */
const SANTA_GLB_URL = (() => { try { return new URL('santa/santa.glb', document.currentScript.src).href; } catch { return 'modules/santa/santa.glb'; } })();

function createSanta(THREE, opts = {}) {
  const { height = 1.62, sounds = true } = opts;
  const K = height / 1.62;                                              // every distance below was set on a 1.62 m Santa
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

  const root = new THREE.Group(); root.name = 'Santa';
  const body = new THREE.Group(); root.add(body);                       // squeeze (belly in) lives here
  // where things he holds go (root space, metres): between his palms, and his back pocket. Both follow his hands.
  const handsAnchor = new THREE.Object3D(); handsAnchor.name = 'SantaHands'; handsAnchor.position.set(0, 1.0 * K, 0.5 * K); root.add(handsAnchor);
  const pocketAnchor = new THREE.Object3D(); pocketAnchor.name = 'SantaPocket'; pocketAnchor.position.set(-0.3 * K, 0.55 * K, -0.36 * K); root.add(pocketAnchor);
  const headRef = new THREE.Object3D(); headRef.name = 'SantaHead'; headRef.position.set(0, 1.3, 0.05); root.add(headRef);

  /* ---------- state ---------- */
  const st = {
    walking: false, talking: false, voiced: false, waving: false, pose: null, poseT: 0, prevPose: null,
    walkTask: null, turnTask: null, time: 0, lastStep: 0, speed: 0.6,
    squeeze: 0, sq: 0, faceTo: null, sideways: true, lookUp: 0, yaw: 0, pitch: 0, nodT: -1,
    wL: 0, wR: 0, lean: 0, eyes: [1, 1],
  };
  const EXPR = { neutral: [1, 1], happy: [1.06, 0.62], surprised: [1.2, 1.25], sad: [0.95, 0.8], closed: [1, 0.1] };
  let expr = EXPR[opts.expression] ? opts.expression : 'happy';

  let rig = null;                                                       // filled in once the GLB is parsed
  const ready = (async () => {
    const buf = await (window.BIN?.santa || fetch(SANTA_GLB_URL).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(SANTA_GLB_URL + ' ' + r.status))));
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const model = gltf.scene;
    // one cheap material per part (the game's LITE profile): Lambert with the baked colour + normal map, no shadows
    const mats = new Map();
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = false;
      o.frustumCulled = false;                                          // skinned: the bind-pose bounds don't cover held-out arms
      const m = o.material;
      if (!mats.has(m)) mats.set(m, new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: m.color, normalMap: m.normalMap, normalScale: m.normalScale, side: m.side, transparent: m.transparent, opacity: m.opacity }));
      o.material = mats.get(m);
      m.dispose();
    });
    const box = new THREE.Box3().setFromObject(model), h = box.max.y - box.min.y;
    model.scale.setScalar(height / h);
    model.position.y = -box.min.y * model.scale.y;
    body.add(model);

    const bone = (n) => model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
    const B = {
      hips: bone('hips'), spine: bone('spine'), head: bone('head'), eyes: bone('eyes'),
      armL: bone('arm.L'), foreL: bone('forearm.L'), handL: bone('hand.L'),
      armR: bone('arm.R'), foreR: bone('forearm.R'), handR: bone('hand.R'),
    };
    headRef.removeFromParent(); headRef.position.set(0, 1.0, 0.4); B.head.add(headRef);   // (bone units) his face, between the eyes

    const mixer = new THREE.AnimationMixer(model);
    const clip = (n) => gltf.animations.find(a => a.name === n);
    const noEyes = (c) => { c = c.clone(); c.tracks = c.tracks.filter(t => !t.name.startsWith('eyes.')); return c; };
    const A = {};
    for (const [k, n] of [['idle', 'Idle'], ['walk', 'Walk'], ['talk', 'Talk'], ['fluster', 'Santa_Flustered']]) {
      const c = clip(n); if (!c) continue;
      A[k] = mixer.clipAction(noEyes(c)); A[k].play(); A[k].setEffectiveWeight(k === 'idle' ? 1 : 0);
      A[k].time = Math.random() * c.duration;
    }
    const bl = clip('Santa_Blink');
    if (bl) { const c = bl.clone(); c.tracks = c.tracks.filter(t => t.name.startsWith('eyes.')); A.blink = mixer.clipAction(c); A.blink.play(); }
    const W = { idle: 1, walk: 0, talk: 0, fluster: 0 };
    rig = { model, mixer, A, W, B, mats };
  })();
  ready.catch(e => console.warn('santa.glb', e));

  /* ---------- sounds ---------- */
  let actx = null;
  function tone(f, d, type = 'sine', v = 0.15) {
    if (!sounds) return;
    try {
      actx ??= new AudioContext();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(v, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + d);
      o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + d);
    } catch { /* audio blocked until a user gesture */ }
  }
  const angleTo = (p) => Math.atan2(p.x - root.position.x, p.z - root.position.z);
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

  /* ---------- public API (unchanged from the felt Santa) ---------- */
  function walkTo(target, { speed = 0.6, via = null } = {}) {
    const from = root.position.clone(), to = target.clone(), mid = via ? via.clone() : from.clone().lerp(to, 0.5);
    const len = from.distanceTo(mid) + mid.distanceTo(to);
    st.walkTask?.resolve(); st.speed = speed;
    return new Promise((resolve) => { st.walkTask = { from, mid, to, t: 0, dur: Math.max(0.3, len / speed), resolve }; st.walking = true; });
  }
  function walkPath(points, { speed = 0.6 } = {}) {
    const pts = points.map((p) => p.clone());
    if (pts.length < 2) return walkTo(pts[0] || root.position, { speed });
    if (pts.length === 2) return walkTo(pts[1], { speed, via: pts[0].clone().lerp(pts[1], 0.5) });
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    st.walkTask?.resolve(); st.speed = speed;
    return new Promise((resolve) => { st.walkTask = { curve, t: 0, dur: Math.max(0.3, len / speed), resolve }; st.walking = true; });
  }
  function turnTo(point, duration = 0.6) {
    const goal = angleTo(point);
    st.turnTask?.resolve();
    return new Promise((resolve) => { const start = root.rotation.y; st.turnTask = { start, delta: wrapAngle(goal - start), t: 0, dur: duration, resolve }; });
  }
  function setExpression(name) { if (EXPR[name]) expr = name; }
  function talk(on = true, { voice = false } = {}) { st.talking = on; st.voiced = on && voice; }
  function wave(on = true) { st.waving = on; }
  function pose(name = null) { if (name !== st.pose) { st.prevPose = st.pose; st.pose = name; st.poseT = 0; } }
  function lookUp(a = 0) { st.lookUp = a; }
  function nod() { st.nodT = 0; }
  function stop() { st.walkTask?.resolve(); st.walkTask = null; st.walking = false; }

  /* ---------- procedural layer helpers (preallocated: no garbage per frame) ---------- */
  const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _f = V(), _g = V(), _t = V(), _p = V();
  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
  const UP = V(0, 1, 0), _right = V(), _fwd = V(), _TL = V(), _PL = V(), _TR = V(), _PR = V();
  // rotate a bone by `ang` about a world-space axis
  function rotWorld(bone, axisW, ang) {
    bone.parent.getWorldQuaternion(_qp);
    _a.copy(axisW).applyQuaternion(_qp.invert());
    bone.quaternion.premultiply(_q.setFromAxisAngle(_a, ang));
  }
  // turn a bone so the world direction `from` (its current child direction) points along `to`
  function aim(bone, from, to) {
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    bone.getWorldQuaternion(_qw).premultiply(_q);
    bone.parent.getWorldQuaternion(_qp);
    bone.quaternion.copy(_qp.invert().multiply(_qw));
  }
  // two-bone IK: wrist to targetW, elbow bent toward poleW, blended with the clip by w
  function ik(upper, lower, hand, targetW, poleW, w, twist = 0) {
    if (w < 0.002) return;
    const S = upper.getWorldPosition(_b), E = lower.getWorldPosition(_c), Wp = hand.getWorldPosition(_d);
    const la = S.distanceTo(E), lb = E.distanceTo(Wp);
    const dir = _e.subVectors(targetW, S); let dist = dir.length(); dir.multiplyScalar(1 / Math.max(dist, 1e-6));
    dist = Math.min(Math.max(dist, 0.25 * (la + lb)), 0.995 * (la + lb));
    const cosA = Math.min(1, Math.max(-1, (la * la + dist * dist - lb * lb) / (2 * la * dist))), sinA = Math.sqrt(1 - cosA * cosA);
    const perp = _f.subVectors(poleW, S); perp.addScaledVector(dir, -perp.dot(dir)).normalize();
    const Ed = _g.copy(S).addScaledVector(dir, la * cosA).addScaledVector(perp, la * sinA);
    _q0.copy(upper.quaternion); _q1.copy(lower.quaternion);
    aim(upper, _t.subVectors(E, S), _p.subVectors(Ed, S));
    upper.updateMatrixWorld(true);
    lower.getWorldPosition(_c); hand.getWorldPosition(_d);
    const Tc = _b.addScaledVector(dir, dist);                           // the reachable target (S is not needed any more)
    aim(lower, _t.subVectors(_d, _c), _p.subVectors(Tc, _c));
    if (twist) { lower.updateMatrixWorld(true); lower.getWorldPosition(_c); hand.getWorldPosition(_d); rotWorld(lower, _t.subVectors(_d, _c).normalize(), twist); }
    upper.quaternion.copy(_q0.slerp(upper.quaternion, w));
    lower.quaternion.copy(_q1.slerp(lower.quaternion, w));
    upper.updateMatrixWorld(true);
  }

  // wrist targets (root space, metres; he faces +z, his right hand is on -x) for each arm motion
  const tgtL = V(), tgtR = V(), poleL = V(), poleR = V();
  function armTargets(t) {
    const p = st.pose, k = st.poseT;
    // (hands held over the table stay above its 0.905 m top: the mittens hang ~0.17 m below the wrist)
    let wl = 0, wr = 0, lean = 0, twL = 0, twR = 0;
    if (p === 'offer') {                                                // both hands out, palms up, a small inviting bob
      const b = Math.sin(t * 2.2) * 0.012;
      tgtL.set(0.17, 1.07 + b, 0.5); tgtR.set(-0.17, 1.07 + b, 0.5); wl = wr = 1; lean = 0.06; twL = -0.9; twR = 0.9;
    } else if (p === 'take') {                                          // catches it, closes in and pulls it to his chest
      const e = smooth(k / 0.45);
      tgtL.set(0.17 - 0.06 * e, 1.07, 0.5 - 0.12 * e); tgtR.set(-0.17 + 0.06 * e, 1.07, 0.5 - 0.12 * e);
      wl = wr = 1; lean = 0.06 * (1 - e); twL = -0.9 * (1 - e); twR = 0.9 * (1 - e);
    } else if (p === 'give') {                                          // leans in and holds the gift out toward you, a little push
      const e = smooth(k / 0.7), push = Math.sin(Math.min(1, k / 0.9) * Math.PI) * 0.05;
      const z = 0.42 + 0.12 * e + push, y = 1.04 + 0.08 * e;
      tgtL.set(0.14, y, z); tgtR.set(-0.14, y, z); wl = wr = 1; lean = 0.1 * e; twL = -0.6; twR = 0.6;
    } else if (p === 'pocket') {                                        // right hand behind him to the back pocket
      tgtR.set(-0.3, 0.55, -0.32); wr = 1; lean = -0.04;
    } else if (p === 'ponder') {                                        // right hand up to the head, scratching
      const s = Math.sin(t * 9) * 0.025;
      tgtR.set(-0.28, 1.12 + s, 0.05); wr = 1;
    }
    if (st.waving) {                                                    // right hand up, waving side to side
      const s = Math.sin(t * 8);
      tgtR.set(-0.5 + s * 0.07, 1.2, 0.1); wr = 1; twR = 0.3 + s * 0.35;
    }
    poleL.set(0.55, 0.65, -0.25); poleR.set(-0.55, 0.65, -0.25);
    if (st.waving) poleR.set(-0.6, 0.6, 0.0);
    if (p === 'pocket') poleR.set(-0.5, 1.0, 0.3);
    if (p === 'ponder') poleR.set(-0.6, 1.1, 0.3);
    tgtL.multiplyScalar(K); tgtR.multiplyScalar(K); poleL.multiplyScalar(K); poleR.multiplyScalar(K);
    return { wl, wr, lean, twL, twR };
  }

  function update(dt, lookTarget = null) {
    st.time += dt; st.poseT += dt; const t = st.time;

    // walking along the path
    const w = st.walkTask;
    if (w) {
      w.t = Math.min(1, w.t + dt / w.dur);
      const e = ease(w.t);
      let p;
      if (w.curve) p = w.curve.getPointAt(e);
      else { const a = w.from.clone().lerp(w.mid, e), b = w.mid.clone().lerp(w.to, e); p = a.lerp(b, e); }
      _t.subVectors(p, root.position);
      if (_t.lengthSq() > 1e-8) {
        let goal = Math.atan2(_t.x, _t.z);
        if (st.sq > 0.001) {                                            // sideways through the door, chest toward faceTo
          let sgn = 1;
          if (st.faceTo) { const dx = st.faceTo.x - root.position.x, dz = st.faceTo.z - root.position.z;
            sgn = Math.sin(goal + 1.35) * dx + Math.cos(goal + 1.35) * dz >= Math.sin(goal - 1.35) * dx + Math.cos(goal - 1.35) * dz ? 1 : -1; }
          if (st.sideways) goal += sgn * st.sq * 1.35;
        }
        root.rotation.y += wrapAngle(goal - root.rotation.y) * Math.min(1, dt * 10);
      }
      root.position.copy(p);
      if (w.t >= 1) { st.walkTask = null; st.walking = false; w.resolve(); }
    }
    const tr = st.turnTask;
    if (tr) {
      tr.t = Math.min(1, tr.t + dt / tr.dur);
      root.rotation.y = tr.start + tr.delta * ease(tr.t);
      if (tr.t >= 1) { st.turnTask = null; tr.resolve(); }
    }
    st.sq += (st.squeeze - st.sq) * Math.min(1, dt * 6);
    body.scale.z = 1 - (st.sideways ? 0.12 : 0.05) * st.sq;
    if (st.walking && t - st.lastStep > 0.5 / Math.min(2.2, st.speed / (0.32 * K))) { st.lastStep = t; tone(90 + Math.random() * 20, 0.08, 'triangle', 0.2); }
    if (!rig) return;

    // ---- clips: blend weights toward the current state
    const { A, W, B, mixer } = rig;
    const goal = st.walking ? 'walk' : st.pose === 'ponder' ? 'fluster' : st.talking ? 'talk' : 'idle';
    const kw = Math.min(1, dt * 6);
    for (const k in W) { if (!A[k]) continue; W[k] += ((k === goal ? 1 : 0) - W[k]) * kw; A[k].setEffectiveWeight(W[k]); }
    if (A.walk) A.walk.timeScale = Math.min(2.2, st.speed / (0.32 * K));   // the clip's feet travel ~0.31 m/s: match his pace so they don't slide
    // the mixer only writes a property when the clip value changes, so the offsets below would pile up frame after
    // frame: put the clip's own values back first, then let the mixer run, then remember what it left
    const SN = rig.snap ||= [B.eyes, B.spine, B.head, B.armL, B.foreL, B.armR, B.foreR].map(b => ({ b, q: b.quaternion.clone(), s: b.scale.clone() }));
    for (const x of SN) { x.b.quaternion.copy(x.q); x.b.scale.copy(x.s); }
    mixer.update(dt);
    for (const x of SN) { x.q.copy(x.b.quaternion); x.s.copy(x.b.scale); }
    root.updateMatrixWorld(true);

    // ---- face: expression on top of the blink layer
    const ex = EXPR[expr], ke = Math.min(1, dt * 8);
    st.eyes[0] += (ex[0] - st.eyes[0]) * ke; st.eyes[1] += (ex[1] - st.eyes[1]) * ke;
    B.eyes.scale.x *= st.eyes[0]; B.eyes.scale.y *= st.eyes[1];

    _right.set(1, 0, 0).applyQuaternion(root.quaternion);
    // ---- arms + lean (blended in and out)
    const at = armTargets(t), ka = Math.min(1, dt * 7);
    st.wL += (at.wl - st.wL) * ka; st.wR += (at.wr - st.wR) * ka; st.lean += (at.lean - st.lean) * ka;
    if (Math.abs(st.lean) > 0.002) { rotWorld(B.spine, _right, st.lean); B.spine.updateMatrixWorld(true); }

    // ---- arms a little closer to his sides than the clips hold them (they stuck out 0.67 m), and tucked in at a doorway;
    // the IK motions below take over from this where they are on
    const tuck = 0.2 + 0.4 * st.sq;
    _fwd.set(0, 0, 1).applyQuaternion(root.quaternion);
    if (st.wL < 0.999) { rotWorld(B.armL, _fwd, -tuck * (1 - st.wL)); B.armL.updateMatrixWorld(true); }
    if (st.wR < 0.999) { rotWorld(B.armR, _fwd, tuck * (1 - st.wR)); B.armR.updateMatrixWorld(true); }

    // ---- head: follows the player (or what he looks at), tilts up, nods
    let yaw = 0, pitch = 0;
    if (lookTarget) {
      const hp = B.head.getWorldPosition(_c);
      _t.copy(lookTarget).sub(hp);
      _fwd.set(0, 0, 1).applyQuaternion(root.quaternion);
      const fx = _t.dot(_right), fz = _t.dot(_fwd);
      yaw = Math.max(-0.6, Math.min(0.6, Math.atan2(fx, fz)));
      pitch = Math.max(-0.3, Math.min(0.3, Math.atan2(_t.y, Math.hypot(fx, fz))));
    }
    const kh = Math.min(1, dt * 4);
    st.yaw += (yaw - st.yaw) * kh; st.pitch += (pitch + st.lookUp - st.pitch) * Math.min(1, dt * 3);
    let nod = 0;
    if (st.nodT >= 0) { st.nodT += dt; nod = Math.sin(Math.min(1, st.nodT / 0.7) * Math.PI * 2) * 0.16 * (1 - st.nodT / 0.7); if (st.nodT > 0.7) st.nodT = -1; }
    rotWorld(B.head, UP, st.yaw);
    rotWorld(B.head, _right, -st.pitch + nod);
    if (st.pose === 'ponder') rotWorld(B.head, _fwd.set(0, 0, 1).applyQuaternion(root.quaternion), 0.12);
    B.head.updateMatrixWorld(true);

    ik(B.armL, B.foreL, B.handL, root.localToWorld(_TL.copy(tgtL)), root.localToWorld(_PL.copy(poleL)), st.wL, at.twL * st.wL);
    ik(B.armR, B.foreR, B.handR, root.localToWorld(_TR.copy(tgtR)), root.localToWorld(_PR.copy(poleR)), st.wR, at.twR * st.wR);

    // ---- anchors follow the hands: between the palms, and the right hand while it is at the pocket
    if (st.wL > 0.5 && st.wR > 0.5 && !st.waving) {
      B.handL.getWorldPosition(_a); B.handR.getWorldPosition(_b); _a.add(_b).multiplyScalar(0.5);
      root.worldToLocal(_a); _a.y += 0.05 * K; _a.z += 0.04 * K;
      handsAnchor.position.lerp(_a, Math.min(1, dt * 12));
    }
  }

  function dispose() {
    root.removeFromParent();
    if (!rig) return;
    rig.mixer.stopAllAction();
    rig.model.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of rig.mats.values()) { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); }
  }

  return {
    object: root,
    ready,
    parts: { body, head: headRef },
    expressions: Object.keys(EXPR),
    anchors: { hands: handsAnchor, pocket: pocketAnchor },
    // k 0..1 near a doorway: arms tucked in, belly in; sideways = also turn side-on (a doorway narrower than his belly)
    setSqueeze(k, faceTo = null, sideways = true) { st.squeeze = k; st.faceTo = faceTo; st.sideways = sideways; },
    // his footprint (metres, from the model in its clips: belly 0.49 m in front, mittens ~0.6 m to the sides with the
    // arms relaxed): the room's walkable map keeps this far from everything
    radius: 0.55 * K, bodyHalfWidth: 0.47 * K, height,
    walkTo, walkPath, turnTo, talk, wave, pose, lookUp, nod, setExpression, stop, update, dispose,
    get isWalking() { return st.walking; },
    get rig() { return rig; },
  };
}

if (typeof window !== 'undefined') window.createSanta = createSanta;
