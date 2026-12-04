# v2 — 수정사항 반영 버전

https://motionseo.github.io/santa-attic-xr/v2/

`conveyor/` 를 그대로 복사한 뒤(열린 PR #26~#30 포함) 12월 수정사항을 여기서만 작업합니다.
비교용 기존 버전은 그대로 남아 있어요: https://motionseo.github.io/santa-attic-xr/conveyor/

---

# 컨베이어 테이블 버전 (복제본)

https://motionseo.github.io/santa-attic-xr/conveyor/

원본(저장소 루트, https://motionseo.github.io/santa-attic-xr/)을 복제해서, 작업 테이블이 컨베이어 벨트처럼 오른쪽 벽 → 정면 → 왼쪽 벽으로 한 단계씩 넘어가는 버전이에요 (`modules/conveyor.js`).
1. 배쓰밤 제작 테이블: 재료·도구 전부 (허브 화분, 병 선반, 서랍장, 바구니, 절구, LUSH 레시피북)
2. 포장 테이블: 책장에 있던 포장지 롤 → 포장 → 손편지 → 니콜라스에게 선물과 편지 전달 → 니콜라스가 뒷주머니에서 다른 산타의 선물을 꺼내 줌
3. 수반 테이블: 받은 선물을 수반에 놓으면 포장이 찢어지고 배쓰밤이 거품을 내며 녹음 → 엔딩 카드 → 25초 뒤 니콜라스 작별 인사 후 문으로 퇴장 → 페이드아웃

용량을 아끼려고 바뀌지 않은 큰 파일(`room.glb.js`, `trees.glb.js`, `room.glb`, `Sound/BGM`)은 상위 폴더의 것을 그대로 씁니다. 개발 원본은 `claude/project-thread-txxicw` 브랜치예요.

## 3단계 세면대 · GLSL 이펙트
- 수반 테이블은 `assets/models/Vanity.glb`(GiftBasin_Vanity, KTX2 + meshopt 압축 4.3MB)가 책상 복제본 대신 바닥에 서서 컨베이어로 들어와요. 타이틀 화면에서 미리 받아 두고 셰이더까지 미리 컴파일해요.
- 움직이는 효과는 전부 `modules/shaderfx.js`의 GLSL 셰이더: 물(물결·가짜 깊이·방 반사·코스틱·손/배쓰밤 물결 고리), 배쓰밤 물감 번짐(소용돌이)·거품·반짝이, 배쓰밤이 물 높이부터 빛나는 가장자리로 녹는 효과, 파티클(반짝 별·빛·거품 방울·물방울·가루, 비행 계산은 GPU), 병 반짝이, 세면대 촛불 깜빡임, 벽난로 불꽃·불씨, 창밖 눈.
