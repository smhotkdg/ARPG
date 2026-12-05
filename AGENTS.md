# AGENTS.md — AI 작업자 인수인계 문서

이 저장소에서 작업하는 AI(Claude, Codex, Cursor 등)와 새로 합류한 사람이 **가장 먼저 읽는 문서**입니다.

- 버전별 변경 내역: [CHANGELOG.md](CHANGELOG.md)
- 플레이어용 설명(실행·조작·게임 흐름): [README.md](README.md)
- 원본 기획 명세: `claude-code-prompt-rune-arpg-M1-M4.md`

> 마지막 갱신: 2026-12-05 · 현재 버전 **v0.17.0**

---

## 1. 프로젝트 한 줄 요약

**저주받은 원정대 (가제, 표시 제목은 아직 "Rune ARPG")** — PC(Steam) 타깃의 아이소메트릭 핵앤슬래시 로그라이트입니다.

- **컨셉 (v0.8.0~):** 1920년대 다크 고고학. 사막 아래 유적을 연 원정대가 저주를 받았고, 플레이어는 베이스캠프에 남은 마지막 탐험가입니다. 아래로 내려갈수록 더 오래된 문명(모래 무덤 → 신전 → 밀림 계단 신전 → 심연 문명)이 나옵니다. 크툴루 계열 분위기는 심연 문명에만 씁니다.
- **파밍:** 장비 + **고대 석판**을 각인 홈에 순서대로 새겨 **고대 주문**을 해독합니다. **미확인 유물**은 베이스캠프 감정사에서 진품 감정합니다.
- **탈출 구조 (v0.3.0~):** 타르코프식입니다. 탈출하면 전부 베이스캠프로, 죽으면 안전 주머니만 남습니다.
- **빌드 (v0.6.0~):** 직업 없음. 무기가 주력 스킬을 정하고 레벨업 3지선다로 빌드를 만듭니다. 레벨·스킬은 매 판 1부터, 영구 성장은 장비로만.
- **유적 층:** 대제사장을 쓰러뜨린 뒤 "더 아래로"를 고르면 지하 층이 내려가고, 몬스터와 보상이 함께 강해집니다.
- **용어:** 코드 식별자는 옛 이름(`rune`, `runeword`, `depth` …)을 그대로 쓰는 곳이 많습니다. 대응표는 **부록 A**.

| 항목 | 값 |
|---|---|
| 엔진 | Phaser 3.90 (Vite가 번들링하므로 devDependency) |
| 언어·빌드 | TypeScript 5.8, Vite 6 |
| 데스크톱 | Electron 33, electron-builder 25 |
| 테스트 | Vitest 3 (단위), Playwright 1.55 (스크린샷·입력·봇) |
| 플랫폼 | **PC 전용** (Windows). 모바일은 고려하지 않음 (v0.2.0 결정) |
| 저장소 | https://github.com/smhotkdg/ARPG (`main` 브랜치) |

---

## 2. 실행 · 검증 명령

```bash
npm install
npm run dev          # 브라우저로 빠른 확인 (localhost:5173)
npm run app          # 빌드 후 Electron 데스크톱 앱
npm run app:dev      # Vite 핫 리로드 + Electron
npm test             # Vitest (현재 240개)
npm run build        # tsc --noEmit + vite build  ← 커밋 전 필수
npm run screenshots  # Playwright로 docs/screenshots/*.png 재생성 (먼저 build 필요)
node scripts/bot-playtest.mjs   # 봇이 맵을 돌며 레벨·최저 체력 보고 (난이도 점검)
node scripts/archer-chase.mjs   # 전사가 궁수에게 붙는 시간 10회 측정 (build 필요)
node scripts/input-tests.mjs    # 실제 마우스·키 입력 테스트 (build 필요)
node scripts/bot-breakables.mjs # 파괴 오브젝트 끔/켬 같은 시드 짝 비교 (클리어 시간·골드·아이템)
node scripts/label-jitter.mjs after  # 바닥 라벨 떨림 재현 (변화 횟수 + docs/videos 영상)
node scripts/sprites/analyze.mjs && node scripts/sprites/clean.mjs && node scripts/sprites/anchors.mjs && node scripts/sprites/matrix.mjs
                     # v0.14.0 플레이어 스프라이트 다시 만들기 (assets/raw → assets/sprites, 앵커 edited 항목은 보존)
node scripts/v014-sprites.mjs [shots|scale|video]   # 층별 스프라이트 스크린샷·배율 비교·무기 6종 영상 (build 필요)
node scripts/v015-combat.mjs [check|shots|video]    # 무력화·반응·기력 루프·소리 점검 + 스크린샷·영상
node scripts/bot-combat.mjs --weapons kit,cleaver --depths 1,2 --seeds 1,2,3   # 전투·난이도 측정 봇 (사망·최저 체력·보스 시간·휘두름/액티브)
node scripts/v017-check.mjs [check|video]           # v0.17.0 실제 입력 검증: 보스 포탈·구역 출구 확인·공격 이동·보급품·총기·8방향 (+ 영상)
npm run dist:steam   # release/win-unpacked/ (Steam 업로드용)
```

Playwright를 처음 쓸 때는 `npx playwright install chromium`을 먼저 실행하세요.

**디버그 훅:** 게임 씬에서 `window.__debug`로 사용합니다(`src/scenes/GameScene.ts` 하단).
- `levelUp()`, `pickFirstChoice()`, `chooseReturn()`, `giveSkill(id)`, `depart()` 등
- **앵커 편집기:** `?anchors` 주소(개발 서버면 저장 버튼이 `src/data/weaponAnchors.json`에 바로 씀).
- **v0.17.0 훅:** `portals()`, `exitPos()`, `gate()`, `openGate('rope'|'rift'|'zone')`, `leftover()`, `rigFacing()`(8방향·총 각도·총구), `rangeState()`, `pending()`, `killBoss(teleport)`.
  - 출구·포탈은 밟아도 넘어가지 않으므로 봇·스크립트는 `scene.tryInteract()` 또는 `openGate` 후 `.overlay.gate .gate-go`를 고른다.
- **자동화 주소 옵션 (v0.15.0):** `?rawdt`(소프트웨어 렌더러에서 게임 시간이 ¼로 느려지는 것 보정), `?simspeed=N`(로직 N배속, 봇 측정용). 일반 플레이에는 쓰지 않습니다.
- 자동화 스크립트는 화면 클릭 대신 이 훅을 씁니다. 단, **입력 관련 변경은 `scripts/input-tests.mjs`처럼 실제 클릭·키로 검증**합니다.
  - 그때 훅은 상황 준비와 판정에만 씁니다: `toClient`, `labelClient`, `dropAt`, `uiState`, `counters`, `setSetting` 등.

---

## 3. 코드 구조와 계층 규칙

```
src/
  config.ts      VIEW: 논리 1280×720, 렌더 1920×1080, 줌 1.5, 룩어헤드
  platform.ts    데스크톱/브라우저 분기 (전체 화면, 종료, 업적)
  main.ts        Phaser 설정, 텍스트 해상도 패치, 키 캡처
  core/          ★ Phaser 비의존 순수 로직 — 단위 테스트 대상
    iso.ts          타일↔화면 좌표 (2:1, TILE_W 64 / TILE_H 32), 깊이
    rng.ts          시드 RNG
    data.ts         JSON 로더 (유일한 데이터 진입점)
    stats.ts        ★ 스탯 계산의 유일한 지점 (computeStats, diffStats, xpToNext)
    items.ts        아이템 생성, 드랍 굴림 (item/rune/gold/fragment/globe)
    inventory.ts    크기 있는 그리드 인벤토리
    runewords.ts    소켓 장착, 룬워드 판정
    progression.ts  레벨업 3지선다 (종류 가중치·태그 필터·새로고침·슬롯 교체)
    weapons.ts      무기 종류·주력 스킬 굴림·태그 잠금·교체 미리보기
    skills.ts       스킬 수치 = params + 강화 카드(수치형 중첩·변형형 params), mod 조회
    save.ts         localStorage 프로필 v2 (창고·은행 골드·안전 주머니·반입 장비·룬·도감) + v1 마이그레이션
    extraction.ts   탈출/사망 정산 규칙, 출발(반입 장비), 기본 보급
    blacksmith.ts   대장간: 소켓 뚫기·품질·룬워드 해체·재련·창고 확장
    resonance.ts    룬 공명(두 룬워드 동시 착용) 판정, 도감 마일스톤 해금 (+ 시설 창고 줄)
    gamble.ts       도박 4종(봉인 상자·도박상·룬 주사위·타락), 공개 확률표, 천장, 감정(appraise)
    hideout.ts      시설 업그레이드, 보급관·개인 수집가·후원 재단 의뢰, 기록·전시
    relic.ts        진품 감정(미확인 유물 3단계·암시장 매입가) · 박물관 명성·기증
    traps.ts        함정 배치 (바위·화살 구멍·꺼지는 바닥)
    idmap.ts        v0.8.0 기존 id → 새 id 매핑 + v2→v3 세이브 변환
    keybinds.ts     v0.9.0 키 설정 (기본값·사용자 값 합치기, 맞바꿈, 예약 키, KeyboardEvent.code → 키 이름)
    controls.ts     v0.9.0 빠른 줍기 대상·자동 줍기 대상·주변 목록 정렬 · v0.17.0 공격 이동 판정(actionClick·assistTarget·inReach)
    labelLayout.ts  v0.13.0 바닥 라벨 배치 순수 함수 (더미·세로 목록·접힘·겹침 해소·화면 안으로) + 드랍 분산
    socketLayout.ts v0.13.0 각인 홈 위치·지름 (디아블로 2 배치)
    itemSkills.ts   v0.12.0 장비의 발동·변환·변형 부여·벨트 칸 모으기(equipSpecials), 아이템→연결 스킬, 빌드 연결 판정
    combat.ts       v0.15.0 기력 생성·무력화 게이지·피격 반응 단계·상태 반응 판정·피해 숫자 합산·학살 연쇄 (순수 함수)
    facing.ts       v0.17.0 플레이어 8방향: 타일 각도 → 방향(히스테리시스·최소 유지), 그림 방향·반전·대체 (playerRig.json)
    portals.ts      v0.17.0 보스방 포탈 두 자리·드랍 금지 영역·남은 아이템 요약·출구 확인 설정·탐험률
    salvage.ts      v0.11.0 판매·분해(재료)·잠금, 일괄 정리 대상·제외, 고물상 수레, 처분형 요청, 재료로 작업대 비용, 임시 보관함
    breakables.ts   v0.10.0 파괴 오브젝트 배치(방 가장자리)·등급·위험 오브젝트·드랍 굴림
    mapgen.ts       방+통로 생성, 보스 아레나, decorationSpots
    pathfinding.ts  A* + 경로 다듬기
    collision.ts    원 vs 타일 충돌 (resolveWalls, sweepCircle)
  game/          월드·엔티티·AI (Phaser 사용)
    World.ts          엔티티 갱신, 이동(moveActor), 전투, 피해
    PlayerController.ts  입력 → 이동·회피·스윙 타이밍·슬롯 잠금
    SkillRunner.ts       주력 스킬 모양 엔진 + 액티브 18종 + v0.16.0 공통 액티브 실행(castGeneric, skills.json impl) + 상태 부여(applyStatus) + 변형 mod 공통 처리 + 충전·비용
    passives.ts          패시브 (보유 + 태그 사용 가능일 때만)
    Traps.ts             함정 동작 (경고 → 발동, 플레이어·몬스터 모두 피해)
    Procs.ts             v0.12.0 장비 발동 스킬 (적중·피격·처치·구르기·구급 상자 → 발동 전용 6종 + 기존 액티브)
    Breakables.ts        파괴 오브젝트 동작 (몬스터 목록에 Monster.breakable로 들어감 · 드문 빛 · 위험 단서 · 저주·독가스)
    MonsterAI.ts / BossAI.ts / spawner.ts / Loot.ts / RunState.ts / profile.ts / actors.ts
  view/          렌더링 — 코드로 그린 도형을 텍스처로 구움 (★ 스프라이트 교체 지점)
    PlayerRig.ts    v0.14.0 플레이어 도트 스프라이트: 몸체 → 무기(앞/뒤) → 손 덮개 → 보조구, 궤적 잔상, 사망 시 무기 떨어짐
                    v0.17.0 8방향(s·se·e·ne·n 그림 + 반전), 총 각도 = 실제 조준·반동·연사 조준 프레임 유지, 엽총 보조 손, 기울임·먼지
    playerSprites.ts v0.14.0 스프라이트 로드(assets/sprites)·무기 그림 선택·회전본 쥐는 점 계산
  ui/            DOM 오버레이 UI (HUD, 인벤토리, 툴팁, 도감, 선택창) — 1280×720 기준 좌표
    UiStack.ts      v0.9.0 열린 패널 스택 — ESC는 맨 위 하나만 닫는다 (선택창은 넣지 않음)
    PauseMenu.ts    v0.9.0 일시정지 메뉴 · 설정 · 키 설정 · 조작 안내
    cursors.ts      v0.9.0 상황별 CSS 커서 (기본·검·손·문)
    ContextMenu.ts  v0.11.0 우클릭 메뉴·확인 창
    BulkCleanup.ts  v0.11.0 일괄 정리 창
    SocketOverlay.ts v0.13.0 아이템 그림 위 각인 홈 레이어·목록용 ●○ 점
    SkillInfo.ts    v0.12.0 스킬 정보 창 (기본→카드→장비→최종)
    skillIcon.ts    v0.12.0 스킬 아이콘·보유 스킬 판정
    Tutorial.ts     v0.11.0 튜토리얼(스포트라이트·? 버튼·대기열). 자동화는 주소에 ?notut
    AnchorEditor.ts v0.14.0 무기 앵커 편집기 (?anchors)
    Minimap.ts      v0.10.0 미니맵(오른쪽 위)·큰 지도(M) — 마름모 투영, 안개는 RunState.revealed
  scenes/        Boot → Town(거점) → Game(필드/보스) → Result
  audio/         v0.15.0 sfx.ts(Web Audio 재생·무기/재질/스킬 소리 고르기·환경음·심장 박동) · zzfx.ts(ZzFX 생성기, MIT)
  data/*.json    ★ 모든 밸런스 수치
assets/raw/      GPT 원본 (★ 수정 금지) + sheets.json(자동 생성 칸 설정)
assets/sprites/  v0.14.0 정리된 스프라이트·아틀라스 (scripts/sprites가 생성)
electron/        main.cjs, preload.cjs(window.desktop), steam.cjs
scripts/sprites/ v0.14.0 analyze → clean → anchors → matrix
scripts/         screenshots.mjs, bot-playtest.mjs, electron-dev.mjs
tests/           drops, stats, inventory, runewords, progression, movement
docs/screenshots/  Playwright 결과물
```

### 반드시 지킬 원칙 (명세에서 온 규칙)

1. **수치는 JSON에만 둡니다.** 밸런스 값은 `src/data/*.json`에 두고 코드에 하드코딩하지 않습니다(Unity ScriptableObject 이식 대비).
2. **효과는 공통 형식을 씁니다.** 모든 효과는 `{ "stat": "<키>", "value": n }` 형식입니다. 새 스탯은 `core/stats.ts`의 키와 `STAT_LABELS`에 추가합니다.
3. **스탯 계산은 `computeStats` 한 곳에서만 합니다.**
4. **`core/`는 Phaser를 import하지 않습니다.** 그래야 Vitest로 테스트할 수 있습니다.
5. **아트는 `view/textures.ts`의 텍스처 키로 교체합니다.** 키 예: `warrior`, `skeleton_warrior`, `floor0`, `wall` …
6. **UI는 DOM으로 만듭니다** (`ui/`). 좌표는 1280×720 기준이고, 캔버스 크기에 맞춰 스케일됩니다.
7. **드랍 확률 테스트가 깨지면 안 됩니다.** 드랍 10만 회 시뮬레이션이 ±1% 안에 들어와야 합니다(`tests/drops.test.ts`).

---

## 4. 핵심 조정값 위치

| 무엇 | 어디 |
|---|---|
| 플레이어 기본 스탯 (체력 130, 마나 50, 재생, 이동 5.0) | `src/core/stats.ts` `PLAYER_BASE` |
| 스킬 79종 수치·태그·모양, 레벨업 가중치·새로고침·교체 확률, 주력 콤보 | `src/data/skills.json` |
| 강화 카드 328장 | `src/data/skillCards.json` |
| 무기 종류·양손·주력 후보 가중치 | `src/data/items.json` `weaponTypes` |
| 스킬 전용 옵션 확률·스마트 드랍 | `src/data/affixes.json` `skillMod` |
| 깊이별 몬스터 배율·등급 확률·소켓 상한·룬 등급 | `src/data/depths.json` |
| 창고·안전 주머니·룬 주머니 크기, 기본 보급, 아이템 가치 | `src/data/economy.json` |
| 봉인된 탈출구 채널링 3초 | `src/scenes/GameScene.ts` `CHANNEL_TIME` |
| 베이스 품질 확률·배율·소켓 보너스·룬워드 하한 | `src/data/items.json` `qualities` |
| 룬워드 효과 범위 [최소, 최대] | `src/data/runewords.json` |
| 대장간 비용·성공률 | `src/data/blacksmith.json` |
| 경제 시뮬레이션 | `npx vite-node scripts/econ-sim.ts` |
| 룬 공명 조합·효과·특수 수치 | `src/data/resonance.json` |
| 도감 마일스톤 보상 | `src/data/milestones.json` |
| 도박 확률·가격·천장 | `src/data/gamble.json` |
| 시설 3단계 비용·효과 | `src/data/facilities.json` |
| 보급관·개인 수집가·의뢰·심연 파편·감정 키트·박물관 명성 | `src/data/hideout.json` |
| 진품 감정 확률·가격·천장 | `src/data/gamble.json` `relic` |
| 함정 개수·주기·피해 (층별) | `src/data/traps.json` |
| 유적 층 바이옴 색·장식 | `src/data/depths.json` `biome` |
| 몬스터 체력·피해·어그로, 정예, 맵별 스케일, 보스 패턴 | `src/data/monsters.json` |
| 드랍 등급 확률, 소켓, 룬·체력 구슬 확률 | `src/data/droptables.json` |
| 주력 스킬 마무리 일격 (3타마다) | `src/data/skills.json` `mainCombo` |
| 구르기 거리·무적·재사용 | `src/game/PlayerController.ts` `dash` |
| 통로 폭, 방 크기, 맵 크기 | `src/core/mapgen.ts` (`CORRIDOR_WIDTH`, `generateField`) |
| 플레이어 충돌 반경 0.28 | `src/game/World.ts` |
| 렌더 해상도·줌·룩어헤드 | `src/config.ts` `VIEW` |
| 선택창 입력 잠금 0.9초 | `src/ui/Overlays.ts` `ARM_MS` |
| 파괴 오브젝트 종류·내구·방당 개수·등급·위험 비율·드랍 | `src/data/breakables.json` |
| 미니맵 밝히는 반경·크기·확대 단계 | `src/data/minimap.json` |
| 분해 재료·재료 비용·고물상 수레·처분형 요청 | `src/data/salvage.json` |
| 바닥 라벨 더미 거리·접힘 개수·근처 공개 반경·숨김 지연·배치 간격·드랍 간격·집어 올리기 거리 | `src/data/labels.json` |
| 장신구 베이스·벨트 구급 상자 칸 | `src/data/items.json` (`slot`: amulet/ring/belt/boots, `potionSlots`) |
| 발동·변환·구르기·구급 상자 옵션 | `src/data/affixes.json` (`proc`, `convert` 메타) |
| 유니크 스킬 변화 (`grantVariant` → 변형 카드 id, `__` 전용 효과) | `src/data/uniques.json` |
| 발동 전용 스킬 6종 (`kind: proc`) | `src/data/skills.json` |
| 튜토리얼 27종 문구·스포트라이트 대상 | `src/data/tutorials.json` |
| 카메라 흔들림 단계·기본 세기 35%·쿨다운·상한·줌 | `src/data/fx.json` |
| 기력 생성·무력화·반응 단계·오버킬·학살·피해 숫자 합산·저체력·전진 스텝·몬스터 재질 | `src/data/combat.json` |
| 상태 반응 5종 (조합·피해·강화 스탯) | `src/data/reactions.json` |
| 효과음 파라미터(ZzFX)·무기/스킬 소리·환경음 | `src/data/sfx.json` |
| 스킬별 무력화 축적 % | `src/data/skills.json` 각 스킬 `stagger` |
| 스킬 계열·몸체 동작·새 액티브 실행 방식·패시브 스탯 | `src/data/skills.json` `family`·`anim`·`impl`·`statParams` |
| 계열 숙련(카드 1장당 %·상한) · 레벨업 체력 회복 % | `src/data/skills.json` `familyMastery`·`levelUpHealPct` |
| 몬스터 무리 행동(둘러싸기·사수 뒤 서기) · 맵당 정예 최소 수 | `src/data/monsters.json` `ai`·`spawns.field.minElites` |
| 방패 미라 정면 방어·재칼 돌진·자폭 스카라베 | `src/data/monsters.json` 각 항목 `frontBlock`·`dash`·`bomb` |
| 보스 모래 늪·격노 소환 수 | `src/data/monsters.json` 대제사장 `boss.sandpool`·`summon.enragedCount` |
| 기본 보급 품질 | `src/data/economy.json` `basicKitQuality` |
| 층별 경험치 배율 | `src/data/depths.json` `xpMul` |
| 무기 계열 타이밍(예비동작·타격 시점·히트스톱) | `src/data/fx.json` `weaponTiming` |
| 플레이어 스프라이트 배율(기본 1.5 / 선명 4/3) | `src/config.ts` `VIEW.playerSprite` |
| 무기 부착(손 위치·각도·앞뒤 레이어·쥐는 점·무기 그림 매핑) | `src/data/weaponAnchors.json` (편집기 `?anchors`) |
| 무기별 궤적 잔상 색·두께 | `src/data/fx.json` `weaponTrail` |
| 키 설정 기본값 (조작 모드별)·예약 키 · 상호작용(문맥 키) | `src/data/keybinds.json` |
| 플레이어 8방향(방향 각도·반전·히스테리시스·최소 유지)·총 반동·연사 유지·기울임·먼지 | `src/data/playerRig.json` |
| 공격 이동 보정 반경·사거리 표시 색 | `src/data/controls.json` `assistRadius`·`aheadPad`·`range` |
| 포탈 자리(전리품 반경·간격)·상호작용 반경 1.6 | `src/core/portals.ts` 기본값 · `GameScene.INTERACT_R` |
| 빠른 줍기 반경·연속 간격, 주변 패널 반경, 입력 버퍼, 라벨 판정 여유, 흔들림 단계 | `src/data/controls.json` |
| 궁수 후퇴·근접 당황·피격 경직 | `src/data/monsters.json` 궁수 항목 (`retreat*`, `panicRange`, `hitStagger`) |

---

## 5. 현재 콘텐츠

- **고대 석판 24종** (`runes.json`, 효과는 기존 룬과 1:1)
  - 하급 8종(스카라베~앙크, 모래 무덤 문명)은 지하 1층부터 드랍됩니다.
  - 중급 8종(폭풍~태양 원반, 신전 문명)은 지하 2층부터 드랍됩니다.
  - 상급 8종(왕의 창~심연의 문, 심연 문명)은 지하 4층부터 극저확률로 드랍됩니다.
  - 대제사장은 달 석판을 확정으로 드랍합니다.
- **고대 주문 8종** (효과는 범위로 굴림)

  | 고대 주문 | 부위 | 석판 조합 |
  |---|---|---|
  | 태양신의 불씨 | 무기 2 | 불꽃-매 |
  | 파라오의 재물 | 모자 3 | 스카라베-저울-앙크 |
  | 전갈 왕관 | 보조구 3 | 전갈-황소-전갈 |
  | 달의 맹세 | 작업복 3 | 달-날개-달 (옛 달-앙크-달 완성품도 유효) |
  | 폭풍의 문 | 무기 4 | 폭풍-재칼-달-곡식 단 |
  | 태양 원반의 창 | 무기 4 | 태양 원반-왕의 창-불꽃-태양 원반 |
  | 새벽별 | 작업복 4 | 새벽별-태양 원반-깃털 뱀-왕의 얼굴 |
  | 심연의 왕 | 무기 5 | 심연의 문-왕의 창-황금 가면-새벽별-폭풍 |

- **주문 공명 6종:** 태양과 달의 충돌, 새벽의 독침, 달빛 보물고, 첫 햇살, 끝나지 않는 밤, 심연의 위엄.
- **해독 도감:** 고대 주문 8 + 공명 6 = 14종, 마일스톤 5단계(칭호 「고대어 해독자」).
- **무기 5종:** 벌목도 · 발굴 곡괭이 · 쇠지렛대/작살 · 마체테와 보조구(한손) · 리볼버/엽총(원거리, 탄약 없음). 주력 20종(무기마다 4), 액티브 36종(근접 16·원거리 12·공용 8), 패시브 16종, 발동 전용 6종, 강화 카드 328장(v0.16.0). 모든 스킬에 계열(화염·냉기·독·출혈·대지·빛·저주·물리).
- **장비:** 모자(광부 모자·피스 헬멧), 작업복(카키 작업복·가죽 조끼·캔버스 외투), 보조구(가죽·철판 방패, 폭풍·광부 **랜턴** — 방어 낮음 + 주변 적 둔화), 장갑. 유니크 = **실종된 원정대원의 유품** 4종.
- **몬스터:** 미라 일꾼, 망령 사수(저주받은 원정대원), 모래 재칼(돌진), 스카라베 떼, **방패 미라**(정면 방어), **자폭 스카라베**, 도굴꾼(유물을 들고 도망), 보스 **저주받은 대제사장**(모래 늪 포함 4패턴). 정예: 날랜 · 방부 처리된 · 태양에 그을린. `cursed` 태그 = 망령 추가 피해 대상.
- **함정 3종 (v0.8.0):** 굴러오는 바위, 화살 구멍, 꺼지는 바닥. 플레이어·몬스터 모두 피해.
- **파괴 오브젝트 15종 (v0.10.0):** 바이옴별 흔함·가끔·드묾 + 위험(저주받은 항아리·독가스 단지, 8~14%). 미니맵(v0.10.0)·큰 지도(M).
- **베이스캠프:** 보급관, 개인 수집가, 후원 재단 의뢰, 시설(보급 창고·정비 작업대·감정사·해독 탁자), 암시장(봉인된 석관·암시장 상인·석판 맞추기·저주 각인), **감정사**(진품 감정), **박물관**(기증·전시·원정 기록).
- **재화·소모품:** 골드, 심연 파편, 현장 감정 키트, 봉인된 석관(1~3등급), 미확인 유물.

---

## 6. 지금까지의 설계 결정 (Decision Log)

결정을 뒤집기 전에 이유를 확인하세요. 사용자 피드백으로 정해진 항목이 많습니다.

| 버전 | 결정 | 이유 |
|---|---|---|
| 0.1.0 | 서리 맹세를 이사-운조-이사로 대체 | 명세 지시(알기즈 미구현) |
| 0.1.0 | 아트·사운드는 코드로 그린 도형과 무음 placeholder | 프로토타입 범위. 교체 지점을 `view/`와 `audio/sfx.ts`로 분리 |
| 0.1.1 | 타격 연출 대폭 강화(히트스톱, 줌 펀치, 스킬 이름 외침) | 사용자: "때리는 느낌이 없고 스킬을 썼는지 모르겠다" |
| 0.1.2 | **액션 조작(WASD + 조준 공격 + 구르기)을 기본값**으로, 클릭 조작은 '클래식'으로 남김 | 사용자: "클릭해서 때리는 게 맛이 안 산다" |
| 0.1.2 | 난이도 대폭 완화, 체력 구슬, 레벨업 시 완전 회복 | 사용자: "초반부터 너무 힘들어 레벨업이 거의 불가능" |
| 0.2.0 | **PC/Steam 전용**, 모바일 고려 안 함, Electron 채택 | 사용자 결정 |
| 0.2.0 | 원형 충돌 + 넓은 통로 + 묘비는 방 모서리에만 | 사용자: "좁거나 오브젝트에 막히는 경험이 안 좋다" |
| 0.2.0 | exe 서명·아이콘 편집 끔(`signAndEditExecutable: false`) | Windows 개발자 모드가 꺼져 있어 winCodeSign 압축 해제 실패. 출시 전 인증서로 다시 켤 것 |
| 0.2.1 | 선택창 0.9초 잠금 + 새로 누른 클릭만 인정 | 사용자: "막 클릭하다가 3지선다를 보지도 못하고 선택해 버린다" |
| 0.2.2 | 궁수 후퇴 시간 제한·근접 후려치기·피격 경직 | 사용자: "궁수가 뒤로 너무 빠져서 근접 전사로 잡기 까다롭다" |
| 0.2.2 | **GitHub Pages 웹 빌드는 플레이테스트 공유용으로 유지** (2026-12-02 결정) | PC 전용이지만 공유·확인용 웹 빌드는 필요 |
| 0.3.0 | **타르코프식 탈출:** 탈출하면 전부 창고로, 죽으면 안전 주머니만 남고 반입 장비까지 잃음 | 사용자 결정. 보스 후 "귀환/계속"이 무의미했음 |
| 0.3.0 | **레벨·스킬은 매 판 1부터, 영구 성장은 장비로만** | 사용자 결정 |
| 0.3.0 | "룬과 도감만 남는다", "박은 룬은 소모" 규칙 폐기. 룬워드 장비도 탈출하면 남음 | 사용자 결정 |
| 0.3.0 | 창고가 가득 차면 넘치는 장비는 추정 가치로 자동 판매 | 아이템이 조용히 사라지지 않게 |
| 0.4.0 | 서리 맹세 원안(이사-알기즈-이사) 복원, 옛 조합 완성품은 id로 유효 | 명세 지시 |
| 0.4.0 | 룬워드 효과는 범위로 굴림, 품질이 하한을 올림 | 같은 룬워드도 파밍할 이유를 만들기 위해 |
| 0.5.0 | 룬 공명 등록은 판 중 착용 기준 | "발동"의 의미를 살리기 위해 |
| 0.5.0 | 도감 마일스톤은 편의(주머니·창고)만 올리고 능력치는 올리지 않음 | 영구 성장은 장비로만 (0.3.0 결정) |
| 0.6.0 | **"전사" 직업 삭제. 무기와 3지선다가 클래스를 정함** | 사용자 결정 (참고: 땡땡 마법사) |
| 0.6.0 | **주력 스킬은 무기 옵션으로 랜덤** (같은 대검도 주력이 다를 수 있음) | 사용자 결정 |
| 0.6.0 | **스킬 태그 근접/원거리/공용.** 근접 ↔ 활 교체 시 반대쪽 전용 잠김 | 사용자 결정 |
| 0.6.0 | 랭크 대신 강화 카드(수치형 3중첩 / 변형형 그룹 배타) | 명세 |
| 0.7.0 | **시설은 경제·편의·드랍 품질만, 캐릭터 능력치는 올리지 않음** | 사용자 원칙 |
| 0.7.0 | **도박은 게임 안 재화만, 모든 확률은 화면 공개, 확률은 JSON** | 사용자 원칙 |
| 0.7.0 | 레어는 미감정 드랍 + 시드 기반 결정적 감정 | 명세 (감정 결과 결정성 테스트) |
| 0.8.0 | **컨셉 전환: 1920년대 다크 고고학 "저주받은 원정대"** (사용자 결정, 이전의 "심층 광산"안은 폐기) | 사용자 결정 |
| 0.8.0 | 시스템 구조는 그대로, 이름·문구·데이터 id·플레이스홀더 색·연출만 전환. 새 메커닉은 함정·진품 감정·박물관 기증 3개뿐 | 명세 |
| 0.8.0 | **코드 식별자(`rune`·`runeword`·`depth`·`shield` 슬롯 등)는 그대로**, 데이터 id와 표시 문구만 전환 | 100곳 넘는 교차 참조·세이브 키를 건드리는 위험 대비 이득이 작음. 부록 A 대응표로 관리 |
| 0.8.0 | 박물관 명성은 의뢰 보상·재고 품질·전시 칸만 올림 | 영구 성장은 장비로만 (0.3.0 원칙) |
| 0.9.0 | 좌클릭은 **누른 순간 한 번 판정**하고 뗄 때까지 유지 (라벨 → 상호작용 → 몬스터 → 숨은 아이템 → 바닥) | 줍기 클릭이 공격으로 바뀌는 문제의 근본 원인 |
| 0.9.0 | 키는 `KeyboardEvent.code` 기준, 조작 모드마다 따로 저장, 겹치면 맞바꿈 | 한글 입력 상태에서도 동작, 액션 모드 WASD 보호 |
| 0.9.0 | ESC는 UI 스택 맨 위 하나만 닫고, 닫을 수 없는 선택창은 흔들기만. 빈 스택이면 일시정지 | 명세 |
| 0.9.0 | Tab 패널이 열려도 월드는 멈추지 않음 (WASD만 허용) / ESC 일시정지는 멈춤 | 탈출 게임 긴장 유지 (명세) |
| 0.10.0 | 파괴 오브젝트는 **몬스터 목록에 넣고 `breakable` 표식**으로 AI·경험치·처치 효과를 건너뜀 | 모든 타격 판정(스킬 모양·투사체·함정)을 재사용 |
| 0.10.0 | 위험 오브젝트는 흔한 겉모습으로만 위장, 드묾(빛남)은 항상 안전 + 가까이 가면 흔들림 단서 | 억까 금지 (명세) |
| 0.10.0 | 봇 전·후 비교는 같은 시드로 짝지어 측정 | 맵 운이 차이를 덮음 |
| 0.11.0 | 분해 재료는 정비 작업대 비용을 골드 **대신** 낼 수 있게 (골드 가격 유지) | 기존 경제 조정을 해치지 않음 |
| 0.11.0 | 창고가 가득 차면 자동 판매 대신 임시 보관함 + 출발 불가 | 명세 |
| 0.11.0 | 흔들림은 일반 타격 없음·기본 35%·0.12초 쿨다운·합산 상한. 히트스톱 등 나머지 타격감 유지 | 어지러움 (사용자 피드백) |
| 0.11.0 | 자동화 스크립트는 `?notut`으로 튜토리얼을 끈다 | 튜토리얼이 게임을 멈추므로 |
| 0.12.0 | 발동·변환·변형 부여는 Effect `{stat, value}` + 메타(`proc`·`convert`·`grant`) | 공통 형식·computeStats 한 곳 유지 |
| 0.12.0 | 유니크의 스킬 동작 변화 = 기존 변형 카드를 장비로 부여 (`SkillRunner.mod`가 장비 카드도 본다) | 검증된 변형 코드 재사용 |
| 0.12.0 | 반지 베이스 1종 → 장비 칸 ring1/ring2 (`equipSlotFor`·`fitsSlot`) | 반지 2개 착용 |
| 0.12.0 | 다음 버전은 사용자 최우선 요청(바닥 라벨·각인 홈)으로, 전투 재미·스킬 확장은 v0.14·v0.15 | 사용자 지시 |
| 0.13.0 | **hover는 강조만**, 라벨 배치는 순수 함수(hover 입력 없음)로 정해진 때만 다시 계산 | 떨림의 근본 원인(hover ↔ 배치 순환) 제거 |
| 0.13.0 | 겹친 아이템은 더미(0.6타일) 단위로 공개·접힘 | 겹침·줍기 어려움 |
| 0.14.0 | 플레이어는 맨손 몸체 + 무기 분리 부착(앵커 JSON), 무기는 16방향 미리 회전 | 무기 교체 시 그림 하나만 바꾸고, 회전 번짐 없이 도트 유지 (지시서) |
| 0.14.0 | 도트 선명 모드 기본 켬 = 캐릭터 배율만 4/3(화면 2배), 카메라 줌은 유지 | 줌 2는 시야 56%로 줄어 영향이 큼 |
| 0.14.0 | 남서·북서는 그리지 않고 좌우 반전 | 지시서 |
| 0.15.0 | 기력은 주력 적중으로 모으고(휘두름당 상한) 자연 회복은 0.6/s | 기본 공격 ↔ 스킬 리듬 (지시서, 디아블로 4 참고) |
| 0.15.0 | 무력화는 정예·보스만, 일반 몬스터는 넘어짐 | 지시서 (패스 오브 엑자일 2 참고) |
| 0.15.0 | 소리는 ZzFX 절차적 생성 + `file` 경로가 있으면 파일 우선 | 에셋 없이 시작하고 나중에 교체 |
| 0.16.0 | 새 액티브는 코드 대신 데이터(`impl`)로: 9가지 실행 방식 + 공통 상태 키 | 31종을 늘려도 SkillRunner가 커지지 않게 |
| 0.16.0 | 계열 강화 = 같은 계열 카드 숙련(장당 +2%, 최대 30%) + 패시브. 계열 장비 옵션은 아직 없음 | 드랍 확률 분포 테스트를 깨지 않으려고 |
| 0.16.0 | 초반 난이도는 1층 기본 수치를 올리고 깊이 증가폭을 0.4→0.3으로 낮춤 | 2층 이후가 과하게 오르지 않게 (지시서) |
| 0.16.0 | 난이도는 봇(`bot-combat.mjs`)의 전·후 차이로 맞춤. 봇은 사람보다 서툴러 절대값은 참고만 | 측정 가능한 지표 |
| 0.17.0 | **출구·포탈은 밟아도 작동하지 않고 클릭/E + 확인창**(ESC로 닫힘). 보스 후 포탈 두 개(탈출·더 깊이)는 전리품 반경 밖 | 사용자: "아이템을 하나도 못 먹고 귀환", "지나가기만 하면 이동" |
| 0.17.0 | 액션 모드 빈 바닥 클릭 = 걷기(허공 공격 방지, 설정으로 끔), 제자리 공격은 Shift+클릭 | 사용자: "허공에 칼질이 좋아 보이지 않음" |
| 0.17.0 | 기본 보급품은 가치 0·판매/분해/납품/기증/도박/각인 불가·창고 불가. 상인에게 산 장비는 납품 불가(`bought`) | 무한 골드·사서 납품하는 순환 차단 (경제 악용 테스트로 유지) |
| 0.17.0 | 상호작용 키는 문맥 키(스킬과 같은 E를 써도 됨, 근처에 대상이 있을 때만 먼저) | 액션 모드 E = 스킬 2와 충돌 없이 |
| 0.17.0 | 플레이어 방향은 **타일 각도** 8방향(45°씩) + 히스테리시스 15°. 남서·서·북서는 반전 | 화면 각도로는 정측면↔남동이 27°라 대각선이 삼켜짐 |
| 0.17.0 | 총 각도는 앵커가 아니라 실제 조준 방향, 이동 중 사격은 조준 프레임 + 기울임으로 단순화 | 상·하체 분리 구조가 없음 |

---

## 7. 알려진 문제 · 제약

- **게임 깊이가 얕습니다.** 사용자 평가는 "전체적인 구성은 좋은데 너무 단순해졌다"입니다. 다음 작업의 최우선 후보입니다.
- **아트:** 플레이어만 도트 스프라이트(v0.14.0, v0.17.0 8방향)입니다. 몬스터·타일·장식은 아직 코드 도형이라 캐릭터와 질감이 다릅니다.
  - 손 위치 자동 판정이 불확실한 프레임이 61/225개입니다(목록: `node scripts/sprites/anchors.mjs` 출력). `?anchors` 편집기로 손볼 수 있습니다.
  - 정면·정측면·정후면(`_sen`) 시트 일부는 머리가 대기 시트보다 커 보입니다(키는 맞췄지만 비율은 그림 그대로).
  - 새 시트 규칙: `player_<동작>_sen.png`(3행 s/e/n) · `player_<동작>_v2.png`(원본 대체) — `analyze → clean → anchors → matrix`만 다시 돌리면 연결됩니다.
- **이동 중 사격:** 사격 스윙 동안 이동이 멈추는 구조라, 이동 중 사격은 "조준 프레임 + 기울임"으로 단순화했습니다. 상·하체 분리(하체 달리기 + 상체 사격)는 아직 없습니다.
- **옛 세이브 보급품 판별 (v0.17.0):** 겉모양 규칙이라 v0.16.0 이전에 주운 옵션·각인 홈 없는 일반 녹슨 마체테·카키 작업복·가죽 방패도 보급품이 됩니다(한 번만 적용, 가치 4골드 수준).
- **난이도 측정 미완 (v0.16.0):** 최종 봇 측정이 메모리 부족으로 10/30판에서 멈췄습니다. 봇은 보스를 못 잡아 지시서의 절대 목표(1층 사망률 5~10% 등)는 확인하지 못했습니다. 사람 플레이로 확인이 필요합니다.
- **입력 테스트 타이밍:** `scripts/input-tests.mjs`는 소프트웨어 렌더러에서 ESC 일시정지·입력 버퍼 등 3~8건이 들쭉날쭉 실패합니다(v0.13.0 코드에서도 동일).
  - 원인은 Phaser가 이 환경에서 delta를 16.7ms로 고정해 게임 시간이 ¼로 흐르기 때문입니다.
  - v0.15.0 스크립트는 `?rawdt`로 피합니다. `input-tests.mjs`에도 붙이면 나아질 수 있습니다(아직 안 함).
- **사운드:** ZzFX 절차적 효과음(v0.15.0)입니다. 실제 녹음 에셋은 없습니다(`sfx.json`의 `file`로 교체).
- **세이브:** localStorage에 저장합니다(Electron에서는 userData 안). Steam Cloud를 쓰려면 파일 저장으로 옮겨야 합니다.
- **Steam 연동:** 실제 앱 ID로 테스트한 적이 없습니다.
- **배포 설정**
  - GitHub Pages 웹 배포 워크플로(`.github/workflows/deploy.yml`)는 **플레이테스트 공유용으로 유지**합니다(2026-12-02 결정).
  - 저장소 Settings → Pages → Source를 "GitHub Actions"로 켜 두었습니다(2026-12-03 사용자). 이제 `main`에 push하면 https://smhotkdg.github.io/ARPG/ 가 갱신됩니다.
  - 패키지 용량은 약 231MB이고, 대부분 Electron 런타임입니다.
  - JS 번들이 약 1.6MB라 Vite가 chunk 크기 경고를 냅니다(기능 문제 없음).
- **석판 효과:** 24종 전부 구현했습니다. 상급 석판은 지하 4층 이상에서 극저확률로만 나옵니다.
- **파괴 오브젝트 밸런스 미확정 (v0.10.0):** 봇 비교에서 판 사이 편차가 효과보다 커서, 클리어 시간 +15% 이내·획득 +20~30% 목표를 확인하지 못했습니다. 판 수를 늘리거나 전투 RNG를 분리해 다시 재야 합니다.
- **게임 제목 미정:** 표시 제목은 "Rune ARPG" 그대로입니다(창 제목·거점 로고).
- **플레이스홀더 아트:** 원정대 컨셉 색과 실루엣으로 다시 그렸지만 여전히 코드 도형입니다. 실제 도트 아트 작업 범위는 CHANGELOG v0.8.0 참고.

---

## 8. 다음 작업 후보 (Backlog)

사용자에게 제안했지만 아직 우선순위는 정해지지 않았습니다. **시작 전에 사용자에게 순서를 확인하세요.**

1. **전투 다양성:** 몬스터 패턴 추가(돌진, 범위 마법, 사망 폭발), 정예 접두어 조합(예: 빠른 + 불타는).
2. **빌드 깊이:** 스킬 트리 또는 스킬 변형("회오리 베기가 적을 끌어당김"), 아이템 옵션으로 발동하는 효과 확대.
3. **런 변주:** 랜덤 이벤트(신단, 저주받은 상자, 함정 방), 시간 제한 미션, 갈림길 선택.
4. **메타 성장:** 거점 영구 업그레이드(주머니 칸 확장, 새 직업 해금), 새 룬·룬워드 추가.
5. **출시 준비:** 실제 아트·사운드, 코드 서명, 세이브 파일화, Steam 업적, Pages 워크플로 정리.

---

## 9. 작업 규칙 (버전 관리 절차)

1. 변경을 구현합니다.
2. `npm test`와 `npm run build`가 둘 다 통과해야 합니다.
3. 화면이 바뀌었다면 `npm run screenshots` 또는 Playwright 스크립트로 직접 확인합니다.
   - 일회성 검증 스크립트는 커밋하지 마세요.
4. 버전을 올립니다.
   - `package.json`의 `version`
   - `src/scenes/TownScene.ts`의 버전 표시 문자열(`vX.Y.Z`)
5. 기록을 갱신합니다.
   - **[CHANGELOG.md](CHANGELOG.md)** 맨 위에 새 버전 항목(요청 배경 / Added·Changed·Fixed / 검증)을 추가합니다.
   - README의 "업데이트 노트"에 짧은 요약을 추가합니다.
   - 설계 결정이 생겼다면 이 문서의 §6에, 문제가 생기거나 해결됐다면 §7에 반영합니다.
6. 커밋 메시지는 `vX.Y.Z: 한 줄 요약` 형식(한국어)으로 쓰고 `main`에 push합니다.
7. 사용자는 한국어로 소통합니다. 보고도 한국어로, 무엇을 바꿨는지·어떻게 검증했는지·남은 문제를 적습니다.

---

## 부록 A. 용어 전환표 (v0.8.0)

| 플레이어 문구 | 옛 문구 | 코드 식별자 (그대로 둔 것) |
|---|---|---|
| 고대 석판 (석판) | 룬 | `RuneItem`, `kind: 'rune'`, `runeId`, `runes.json`, `runeStorage` |
| 고대 주문 | 룬워드 | `runeword`, `runewords.json`, `RunewordDef` |
| 해독 도감 · 해독 노트 | 룬워드 도감 · 고문서 조각 | `codex`, `hints`, `fragments` |
| 주문 공명 | 룬 공명 | `resonance.ts`, `resonances` |
| 각인 홈 | 소켓 | `sockets`, `socketed`, `socketRune` |
| 석판 보관함 / 석판 가방 | 룬 창고 / 룬 주머니 | `runeStorage`, `pouch` |
| 지하 N층 (유적 층) | 깊이 N | `depth`, `depths.json` |
| 탈출 밧줄 / 무너진 갱 | 귀환석 / 봉인된 탈출구 | `extract`, `sealed` |
| 베이스캠프 | 거점·은신처 | `TownScene`, `hideout.ts` |
| 심연 파편 | 심층 결정 | `crystals` |
| 해독 탁자 / 감정사 / 정비 작업대 | 룬 제단 / 감정소 / 대장간 | 시설 id `altar` / `appraiser` / `blacksmith` |
| 박물관 | 전시실 | `gallery`(전시), `museum`(명성·기증) |
| 보급관 / 개인 수집가 / 후원 재단 의뢰 | 잡화상 / 수집가 / 의뢰 게시판 | `vendor` / `collector` / `quests` |
| 봉인된 석관 / 암시장 상인 / 석판 맞추기 / 저주 각인 | 봉인 상자 / 도박상 / 룬 주사위 / 타락 | `sealedChest` / `gambler` / `runeDice` / `corruption`(`corrupted`) |
| 보조구 / 모자 / 작업복 | 방패 / 투구 / 갑옷 | 슬롯 id `shield` / `helm` / `armor` |
| 기력 | 마나 | `mana`, `maxMana` |

- **데이터 id는 전환했습니다**(석판·주문·공명·베이스·유니크·몬스터·무기 종류). 기존 id → 새 id 매핑은 `src/core/idmap.ts`, 세이브는 `rune-arpg/save/v2` → `v3`로 자동 변환합니다.

## 부록 B. IP 주의

- 장르 요소(탐험가·유적·함정)는 자유롭게 쓰되, 특정 작품의 캐릭터를 떠올리게 하지 않습니다.
- **페도라 + 채찍 + 갈색 가죽 재킷을 한 캐릭터에 모으지 않습니다.** 플레이어 기본 복장은 **피스 헬멧 + 카키 작업복**입니다.
- 무기 목록에 **채찍은 넣지 않습니다.**
- 실존 제품명(총기 상표 등)은 쓰지 않고 "6연발 리볼버"처럼 일반 명칭을 씁니다.
- 톤은 다크 고고학입니다. 밝은 펄프 모험 유머는 넣지 않습니다.
