@echo off
cd /d "%~dp0"
rem room.glb (Blender export) -> KTX2 textures -> room.glb.js (+ room-extras.glb.js: old cabinet + paper rolls, not used by conveyor/). Needs node + ..\_tools (npm i done once).
rem After a new Blender export, first: node ..\_tools\simplify-room.mjs room.glb room.glb   (bookshelf + rug geometry diet)
copy /y room.glb ..\_tools\room.src.glb >nul
node ..\_tools\ktx2room.mjs ..\_tools\room.src.glb ..\_tools\room.ktx2.glb || goto :end
node ..\_tools\split-room.mjs ..\_tools\room.ktx2.glb ..\_tools\room.main.glb ..\_tools\room.extras.glb || goto :end
node -e "const fs=require('fs');fs.writeFileSync('room.glb.js','window.ROOM_GLB_B64=\"'+fs.readFileSync('../_tools/room.main.glb').toString('base64')+'\";');fs.writeFileSync('room-extras.glb.js',fs.readFileSync('../_tools/room-extras-loader.js','utf8')+'window.ROOM_EXTRAS_GLB_B64=\"'+fs.readFileSync('../_tools/room.extras.glb').toString('base64')+'\";')"
echo room.glb.js + room-extras.glb.js rebuilt (KTX2).
:end
pause
