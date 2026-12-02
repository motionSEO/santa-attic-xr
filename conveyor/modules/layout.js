// Layout overrides (layout-overrides.js, written by the ?edit editor): put objects where the developer placed them.
// index.html calls applyLayoutOverrides twice: once for the room (before the flow is built, so things that sit on the
// drawer chest etc. follow it), once after the flow has built its stations. Each key is applied once.
(function () {
  const D = Math.PI / 180;
  // path of an object from the scene: names joined with "/", "#i" (child index) for a node without a name
  function layoutKey(o) {
    const parts = [];
    for (let p = o; p && p.parent; p = p.parent) parts.unshift(p.name ? p.name : '#' + p.parent.children.indexOf(p));
    return parts.join('/');
  }
  function resolveKey(scene, key) {
    let o = scene;
    for (const n of key.split('/')) {
      if (!o) return null;
      o = n[0] === '#' && /^#\d+$/.test(n) ? o.children[+n.slice(1)] : o.children.find(c => c.name === n);
    }
    return o || null;
  }
  function setTransform(o, v) {
    if (v.p) o.position.set(v.p[0], v.p[1], v.p[2]);
    if (v.r) o.rotation.set(v.r[0] * D, v.r[1] * D, v.r[2] * D, 'XYZ');
    if (v.s) o.scale.set(v.s[0], v.s[1], v.s[2]);
    o.matrixAutoUpdate = true; o.updateMatrix(); o.updateMatrixWorld(true);
  }
  const applied = new Set();
  // extra = more overrides on top (the editor's unsaved edits); returns the objects that moved
  function applyLayoutOverrides(scene, extra) {
    const all = Object.assign({}, window.LAYOUT_OVERRIDES || {}, extra || {}), moved = [];
    for (const [key, v] of Object.entries(all)) {
      if (applied.has(key)) continue;
      const o = resolveKey(scene, key); if (!o) continue;
      setTransform(o, v); applied.add(key); moved.push(o);
    }
    return moved;
  }
  Object.assign(window, { layoutKey, resolveLayoutKey: resolveKey, setLayoutTransform: setTransform, applyLayoutOverrides });
})();
