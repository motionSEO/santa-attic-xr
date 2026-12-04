// window.withRoomExtras(loader, onRoom): wraps a GLTFLoader callback so the old drawer cabinet + paper roll rack
// (room-extras.glb.js, split out of room.glb.js by _tools/split-room.mjs) are put back under BookShelf before onRoom runs.
// Only for the pages that still use them (index.html, drawer-test.html); conveyor/ does not load this file.
window.withRoomExtras = function (loader, onRoom) {
  return function (gltf) {
    var b64 = window.ROOM_EXTRAS_GLB_B64; if (!b64) return onRoom(gltf);
    loader.parse(Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); }).buffer, '', function (ex) {
      var shelf = gltf.scene.getObjectByName('BookShelf') || gltf.scene;
      ex.scene.children.slice().forEach(function (o) { shelf.add(o); });
      onRoom(gltf);
    }, function (e) { console.error('room extras:', e); onRoom(gltf); });
  };
};
