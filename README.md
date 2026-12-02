# Rune ARPG — 룬 파밍 핵앤슬래시 웹 프로토타입

2D 쿼터뷰(아이소메트릭) 핵앤슬래시 로그라이트. 디아블로식 아이템 파밍 + 엘더 푸사르크 **룬워드** 시스템.
한 판은 **1막: 묘지 필드 3개 → 무덤 군주의 방**. 계정에 영구히 남는 것은 **룬 창고**와 **룬워드 도감**(+고문서 힌트)뿐이고, 장비·레벨은 매 판 초기화됩니다.

![거점](docs/screenshots/m4-town-runes.png)

## 실행 방법

```bash
npm install
npm run dev          # 개발 서버 (http://localhost:5173)
npm run build        # 타입 체크 + 프로덕션 빌드 (dist/)
npm run preview      # 빌드 결과 미리보기
npm test             # Vitest 단위 테스트
npx playwright install chromium   # (최초 1회) 스크린샷용 브라우저
npm run build && npm run screenshots   # 마일스톤 화면을 docs/screenshots/ 에 저장
```

### 배포 (GitHub Pages)
`.github/workflows/deploy.yml`이 `main` 브랜치 push 때 테스트 → 빌드 → Pages 배포를 합니다.
빌드 시 `BASE_PATH=/<저장소 이름>/`을 넘겨 Vite `base`를 맞춥니다. 저장소 Settings → Pages → Source를 **GitHub Actions**로 설정하세요.
(로컬 빌드는 상대 경로 `./`라서 어떤 하위 경로에서도 열립니다.)

## 조작법

| 입력 | 동작 |
|---|---|
| 좌클릭 (누르고 있기) | 이동 / 몬스터 클릭 시 기본 공격 / 바닥 아이템·라벨 클릭 시 줍기 |
| Q W E R | 액티브 스킬 (커서 위치·대상 방향) |
| I | 인벤토리 + 장비창 |
| K | 룬워드 도감 |
| Alt (누르고 있기) | 바닥 아이템 이름 전부 표시 |
| Esc | 패널 닫기 |
| 인벤토리 드래그 | 이동 · 장비 슬롯에 놓아 장착 · 패널 밖에 놓아 버리기 |
| 룬을 소켓 아이템 위로 드래그 | 룬 장착 (빼낼 수 없음) |
| 우클릭 (인벤토리/장비) | 빠른 장착 / 해제 |
| 1 2 3 (레벨업 화면) | 스킬 선택 |

## 게임 흐름

1. **거점** — 룬 창고의 룬을 **룬 주머니(3칸)**에 넣고 출발. 같은 룬 3개 → 다음 순번 룬 1개 **합성**.
2. **묘지 1~3** — 방+통로로 절차 생성된 맵. 파란 출구 포털로 다음 맵.
3. **무덤 군주의 방** — 보스 처치 후 **귀환석**:
   - **귀환**: 인벤토리에 남은 룬(주운 룬 + 안 쓴 주머니 룬)을 전부 창고로.
   - **계속**: 1막 강화판(몬스터 체력·피해 +40%/단계, 등급 확률 상향)으로 캐릭터를 유지한 채 다시 진행.
4. **사망** — 인벤토리의 룬 중 **1개만** 골라 건지고 결과 화면 → 거점.
5. **런 결과** — 처치 수, 도달 레벨, 플레이 시간, 획득/잃은 룬, 완성 룬워드.

## 데이터 파일 구조 (`src/data/*.json`)

밸런스 수치는 전부 JSON에 있고 코드에는 하드코딩하지 않습니다 (Unity ScriptableObject 변환 대비).
모든 효과는 `{ "stat": "fireDamage", "value": 10 }` 공통 스탯 키 형식이며, 스탯 계산은 `src/core/stats.ts` 한 곳에서만 합니다.

| 파일 | 내용 |
|---|---|
| `runes.json` | 24룬 전부 (id, 이름, 등급 lesser/middle/greater, 순번 1~24, 무기 효과, 방어구 효과, `inPrototype`) — 효과는 9종만 |
| `runewords.json` | id, 이름, 베이스 부위, 소켓 수, 룬 순서, 효과. 서리 맹세는 `originalRunes`(이사-알기즈-이사)와 대체 주석 포함 |
| `items.json` | 부위 5개 × 베이스 3종: 이름, 인벤토리 크기(w×h), 최대 소켓, 기본 스탯 |
| `affixes.json` | 마법·레어 접두/접미 옵션(스탯, 최소~최대, 허용 부위) + 레어 이름 단어 |
| `uniques.json` | 유니크 3종 (베이스 + 고정 옵션) |
| `monsters.json` | 체력, 피해, 속도, 행동 타입, 드랍 카테고리, 정예 접두어, 맵별 스케일, 스폰 가중치, 보스 패턴 수치 |
| `skills.json` | 전사 스킬 8종 (마나, 재사용, 랭크1 수치, 강화당 증가량), 경험치 곡선, 레벨당 성장 |
| `droptables.json` | 등급 확률(일반/강화판), 소켓 확률, 옵션 개수, 카테고리별 아이템/골드/룬/고문서 확률, 룬 가중치 |

### 지원 스탯 키
`minDamage maxDamage attackSpeed flatDamage damagePct fireDamage coldDamage attackSpeedPct moveSpeedPct maxHp maxMana hpRegen manaRegen lifeOnKill armor fireRes coldRes goldFind magicFind bleedChance reflectPct critChance critDamage fireExplodeChance freezeOnHitChance slowOnHit`

## 코드 구조

```
src/
  core/        Phaser 비의존 순수 로직 (단위 테스트 대상)
    iso.ts          화면 ↔ 타일 좌표 변환, 깊이 값
    mapgen.ts       방+통로 절차 생성, 보스 아레나
    pathfinding.ts  A* (8방향) + 시야 기반 경로 다듬기
    stats.ts        스탯 계산 (유일한 계산 지점), 비교, 경험치 곡선
    items.ts        아이템 생성, 등급/소켓/옵션, 드랍 테이블
    inventory.ts    크기 있는 아이템 그리드
    runewords.ts    소켓 장착, 룬워드 판정
    progression.ts  레벨업 스킬 선택지
    save.ts         localStorage 프로필(룬 창고·주머니·도감·힌트), 합성
  game/        월드/엔티티/AI/스킬 (게임 로직)
  view/        렌더링 계층 — 코드로 그린 도형을 텍스처로 구워 사용 (스프라이트 교체 지점)
  ui/          DOM UI (HUD, 인벤토리, 툴팁, 도감, 오버레이) — 1280×720 기준 좌표, 캔버스 비율로 스케일
  scenes/      Boot → Town(거점) → Game(필드/보스) → Result
tests/         Vitest (드랍 10만 회 ±1%, 룬워드, 스탯, 인벤토리, 세이브/합성, 레벨업)
scripts/       Playwright 스크린샷
```

스프라이트로 바꿀 때는 `src/view/textures.ts`가 만드는 텍스처 키(`warrior`, `skeleton_warrior`, `floor0`, `wall` …)와 같은 키로 이미지를 로드하면 됩니다.

## 업데이트 노트

### v0.1.1 — 타격감 · 스킬 가시성 강화
- 기본 공격: 좌우 번갈아 휘두르는 베기 궤적, 더 큰 전진 모션, 타격 불꽃 파티클, 타격마다 미세 화면 흔들림, 히트스톱 65ms(치명타 95ms + 줌 펀치 + 섬광).
- 피격 몬스터: 찌그러짐·젖힘 리액션, 더 긴 흰색 번쩍임, 더 강한 넉백, 큰 피해 숫자 팝.
- 클릭 피드백: 이동 지점 링, 공격 대상 붉은 링, 커서 아래 몬스터 발밑 표적 링.
- 스킬 공통: 머리 위 스킬 이름 외침, HUD 슬롯 반짝임(실패 시 흔들림), 카메라 줌 펀치.
- 스킬별 연출: 강타(내려찍기 궤적+충격파+섬광), 회오리 베기(4방향 원형 궤적+2회전), 도약(잔상+착지 바위가시+먼지), 전투 함성(3겹 황금 파동+지속 오라+주변 밀쳐냄), 방패 돌진(잔상+속도선), 지진 강타(바위 가시 균열+띄우기), 출혈 베기(교차 붉은 베기+피 튀김).

### v0.1.0 — 첫 프로토타입 (M1~M4)
- **M1 타격감**: 아이소 2:1 타일 맵, 클릭 이동(A*), 카메라 추적, y 기준 깊이 정렬, 강타. 히트스톱(45~70ms), 흰색 번쩍임, 넉백, 피해 숫자(치명타 크게·노랑), 사망 파편, 플레이어 앞 벽 반투명.
- **M2 드랍의 설렘**: 등급 68/24/6.5/1.5%, 일반 15% 소켓(2~최대), 마법 1~2옵션 / 레어 3~6옵션 / 유니크 3종. 등급색 바닥 라벨 + Alt 전체 표시, 겹침 방지 스택. 희귀 이상·룬 빛기둥. 크기 있는 인벤토리(10×6), 장비창 5부위, 초록/빨강 비교 툴팁.
- **M3 조립의 쾌감**: 룬 드랍(일반 1.2%, 정예 8%, 고블린 100%, 보스 이사+하급 1개), 룬 드래그 소켓, 룬워드 4종 판정·금색 표시·완성 연출, 도감(K), 고문서 조각 3단계 힌트.
- **M4 런 한 판 완주**: 레벨업 3지선다(강화 +1), 스킬 8종, 몬스터 5종 + 정예 접두어 3종, 보스 무덤 군주(내려찍기 장판·해골 소환·돌진, 체력 50% 이하 격노), 귀환석(귀환/계속), 사망 시 룬 1개 건지기, 거점(창고·주머니·합성), 결과 화면, localStorage 세이브.

## 스크린샷

| | |
|---|---|
| ![전투](docs/screenshots/m1-combat2.png) | ![Alt 라벨](docs/screenshots/m2-loot-alt.png) |
| ![비교 툴팁](docs/screenshots/m2-compare-tooltip.png) | ![룬워드 완성](docs/screenshots/m3-runeword-complete.png) |
| ![도감](docs/screenshots/m3-codex.png) | ![보스](docs/screenshots/m4-boss.png) |
