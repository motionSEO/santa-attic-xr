# Hand Motion v2

칠판·분필 그림체 핸드모션 가이드. 정면으로 미리 렌더한 **2D 스프라이트 시트**를 재생합니다 (시트 7종이 `handmotion.js` 안에 포함).

## v2 변경점
- **2D 렌더링 송출**: 3D 손을 실시간으로 그리지 않고 2D 스프라이트(12프레임 루프)를 판 하나에 재생 → 가볍고 어디서 봐도 같은 그림
- **두 손으로 부러뜨리기(SNAP) 추가** → 가이드 7종
- PREP(칼)은 칼등 위·날 아래로 눕혀 쥐고, 비스듬한 3/4 각도

## 가이드 7종과 연결되는 게임 동작
| 가이드 | 이름 | 게임 동작 (`playFor`) |
|---|---|---|
| GRAB | grab | grab, squeeze |
| PINCH | pinch | pinch, pluck |
| PREP | cut | cut, tear |
| SNAP | snap | snap |
| POUND | pound | pound, grind (위아래로 콩콩 찧기) |
| POUR | pour | pour |
| PRESS | press | press, wrap |

## 사용
```js
import { SpriteGuidePanel } from './handmotion.js';
const guide = new SpriteGuidePanel();   // 크기 약 0.33 × 0.30 m
scene.add(guide);
guide.playFor('tear');   // 게임 동작 이름 → 묶음 가이드 (PREP)
guide.play('snap');      // 가이드 이름으로 직접
// 매 프레임
guide.update(dt);
```
`sprites/` 폴더에 같은 시트 PNG 와 `sheet.json`(4×3 칸, 512×462, fps) 이 있어 다른 엔진에서도 쓸 수 있습니다.

## 실행
`example.html` 은 ES 모듈이라 더블클릭(file://)으로는 안 열립니다. 폴더에서 로컬 서버로 여세요:
`npx serve .` 또는 `python -m http.server` → `http://localhost:…/example.html`
Three.js(0.186)는 사용하는 프로젝트에서 제공합니다 (예제는 CDN).
