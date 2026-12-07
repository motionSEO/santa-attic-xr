# Marker v2

분필 동그라미 + 빙글빙글 도는 분필 화살표 위치 마커.

## v2 변경점
- **오브젝트 유형별 자동 조정**: `marker.fitTo(대상)` 으로 대상 크기를 재서 위치·동그라미 크기를 맞춤
  - 동그라미는 대상 **밑동에 눕혀** 감쌈 (작은 병·길쭉한 병·넓은 그릇 모두), 화살표는 대상 윗면 위
  - 동그라미를 늘리지 않고 크기에 맞춰 다시 그려서 **분필 선 굵기와 화살표 크기는 그대로** (통째로 커지지 않음)
- 화살표: 스케치 느낌 분필 그림 한 장이 자기 축으로 360° 회전, 반짝 작대기 제거

## 사용
```js
import { Marker } from './marker.js';
const m = new Marker({ mode: 'forward' });  // 'forward' 선반 위 대상 / 'down' 바닥 지점
scene.add(m);
m.fitTo(bottle);                             // 대상(Object3D 또는 Box3)에 자동 맞춤
// m.fitTo(bottle, { lay: 'upright' })        // 동그라미를 세워서 감싸고 싶을 때
// m.setSize(가로, 세로)                       // 직접 크기 지정
// 매 프레임 (화살표 회전·통통, 동그라미 방향)
m.update(dt, camera);                        // XR 이면 renderer.xr.getCamera()
```

## 실행
`example.html` 은 ES 모듈이라 더블클릭(file://)으로는 안 열립니다. 폴더에서 로컬 서버로 여세요:
`npx serve .` 또는 `python -m http.server` → `http://localhost:…/example.html`
Three.js(0.186)는 사용하는 프로젝트에서 제공합니다 (예제는 CDN).
