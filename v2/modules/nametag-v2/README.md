# Name Tag v2

종이 이름표. 종이 이미지와 폰트가 `nametag.js` 한 파일에 들어 있습니다.

## v2 변경점
- 폰트를 **Post** 로 변경 (Parkway Lush → Post)
- drawer 이름표와 같은 글자 규칙: 앞에 `-` 를 붙임(`-SANTA`), 이름표 높이의 56%, 자간 -3%, 폭 최대 78%, 세로 가운데
- 조명 없이 종이 색 그대로 보이게 (기본). 빛을 받게 하려면 `lit: true`

## 사용
```js
import { createNameTag } from './nametag.js';
const tag = await createNameTag({ text: 'Santa' });   // width(m), color, dashes, lit 옵션
scene.add(tag);
tag.userData.setText('Rudolph');
tag.userData.setColor('#3b2412');
```
- Post 폰트는 영문 전용 (한글 글리프 없음 → 한글은 기본 폰트로 표시)
- 폰트 파일이 포함되어 있으니 외부 배포 전 라이선스 확인 필요 (Desktop Commercial Use)

## 실행
`example.html` 은 ES 모듈이라 더블클릭(file://)으로는 안 열립니다. 폴더에서 로컬 서버로 여세요:
`npx serve .` 또는 `python -m http.server` → `http://localhost:…/example.html`
Three.js(0.186)는 사용하는 프로젝트에서 제공합니다 (예제는 CDN).
