# AGENTS.md — AI 작업자 인수인계 문서

이 저장소에서 작업하는 AI(Claude, Codex, Cursor 등)와 새로 합류한 사람이 **가장 먼저 읽는 문서**입니다.

- 버전별 변경 내역: [CHANGELOG.md](CHANGELOG.md)
- 플레이어용 설명(실행·조작·게임 흐름): [README.md](README.md)
- 원본 기획 명세: `claude-code-prompt-rune-arpg-M1-M4.md`

> 마지막 갱신: 2026-12-02 · 현재 버전 **v0.6.0**

---

## 1. 프로젝트 한 줄 요약

**Rune ARPG**는 PC(Steam) 타깃의 아이소메트릭 핵앤슬래시 로그라이트입니다.

- **파밍:** 디아블로식 아이템 파밍에 엘더 푸사르크 **룬워드** 조립을 더했습니다.
- **한 판 구성:** 1막(묘지 필드 3개 → 무덤 군주의 방)입니다.
- **탈출 구조 (v0.3.0~):** 타르코프식입니다.
  - **탈출하면** 장비·가방·룬·골드가 전부 계정 창고로 갑니다.
  - **죽으면** 안전 주머니만 남고, 들고 나간 장비까지 잃습니다.
- **매 판 초기화:** 레벨과 스킬은 매 판 1레벨부터 시작합니다. 영구 성장은 장비로만 합니다.
- **깊이:** 보스를 잡은 뒤 "더 깊이"를 고르면 깊이가 오르고, 몬스터와 보상이 함께 강해집니다.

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
npm test             # Vitest (현재 40개)
npm run build        # tsc --noEmit + vite build  ← 커밋 전 필수
npm run screenshots  # Playwright로 docs/screenshots/*.png 재생성 (먼저 build 필요)
node scripts/bot-playtest.mjs   # 봇이 맵을 돌며 레벨·최저 체력 보고 (난이도 점검)
node scripts/archer-chase.mjs   # 전사가 궁수에게 붙는 시간 10회 측정 (build 필요)
npm run dist:steam   # release/win-unpacked/ (Steam 업로드용)
```

Playwright를 처음 쓸 때는 `npx playwright install chromium`을 먼저 실행하세요.

**디버그 훅:** 게임 씬에서 `window.__debug`로 사용합니다(`src/scenes/GameScene.ts` 하단).
- `levelUp()`, `pickFirstChoice()`, `chooseReturn()`, `giveSkill(id)`, `depart()` 등
- 자동화 스크립트는 화면 클릭 대신 이 훅을 씁니다.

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
    resonance.ts    룬 공명(두 룬워드 동시 착용) 판정, 도감 마일스톤 해금
    mapgen.ts       방+통로 생성, 보스 아레나, decorationSpots
    pathfinding.ts  A* + 경로 다듬기
    collision.ts    원 vs 타일 충돌 (resolveWalls, sweepCircle)
  game/          월드·엔티티·AI (Phaser 사용)
    World.ts          엔티티 갱신, 이동(moveActor), 전투, 피해
    PlayerController.ts  입력 → 이동·회피·스윙 타이밍·슬롯 잠금
    SkillRunner.ts       주력 스킬 모양 엔진 + 액티브 18종 + 변형 mod 공통 처리 + 충전·비용
    passives.ts          패시브 (보유 + 태그 사용 가능일 때만)
    MonsterAI.ts / BossAI.ts / spawner.ts / Loot.ts / RunState.ts / profile.ts / actors.ts
  view/          렌더링 — 코드로 그린 도형을 텍스처로 구움 (★ 스프라이트 교체 지점)
  ui/            DOM 오버레이 UI (HUD, 인벤토리, 툴팁, 도감, 선택창) — 1280×720 기준 좌표
  scenes/        Boot → Town(거점) → Game(필드/보스) → Result
  audio/sfx.ts   효과음 자리 (현재 무음 placeholder)
  data/*.json    ★ 모든 밸런스 수치
electron/        main.cjs, preload.cjs(window.desktop), steam.cjs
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
| 스킬 42종 수치·태그·모양, 레벨업 가중치·새로고침·교체 확률, 주력 콤보 | `src/data/skills.json` |
| 강화 카드 194장 | `src/data/skillCards.json` |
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
| 몬스터 체력·피해·어그로, 정예, 맵별 스케일, 보스 패턴 | `src/data/monsters.json` |
| 드랍 등급 확률, 소켓, 룬·체력 구슬 확률 | `src/data/droptables.json` |
| 주력 스킬 마무리 일격 (3타마다) | `src/data/skills.json` `mainCombo` |
| 구르기 거리·무적·재사용 | `src/game/PlayerController.ts` `dash` |
| 통로 폭, 방 크기, 맵 크기 | `src/core/mapgen.ts` (`CORRIDOR_WIDTH`, `generateField`) |
| 플레이어 충돌 반경 0.28 | `src/game/World.ts` |
| 렌더 해상도·줌·룩어헤드 | `src/config.ts` `VIEW` |
| 선택창 입력 잠금 0.9초 | `src/ui/Overlays.ts` `ARM_MS` |
| 궁수 후퇴·근접 당황·피격 경직 | `src/data/monsters.json` 궁수 항목 (`retreat*`, `panicRange`, `hitStagger`) |

---

## 5. 현재 콘텐츠

- **룬:** 24종 전부 효과가 있습니다(v0.4.0).
  - 하급 8종(페후~운조)은 깊이 1부터 드랍됩니다.
  - 중급 8종(하갈라즈~소윌로)은 깊이 2부터 드랍됩니다.
  - 상급 8종(티와즈~오탈라)은 깊이 4부터 극저확률로 드랍됩니다.
  - 보스는 이사를 확정으로 드랍합니다.
- **룬워드 8종** (효과는 범위로 굴림)

  | 룬워드 | 부위 | 룬 조합 |
  |---|---|---|
  | 불씨 | 무기 2 | 케나즈-라이도 |
  | 상인의 축복 | 투구 3 | 페후-게보-운조 |
  | 가시 왕관 | 방패 3 | 투리사즈-우루즈-투리사즈 |
  | 서리 맹세 | 갑옷 3 | 이사-알기즈-이사 (옛 이사-운조-이사 완성품도 유효) |
  | 겨울의 문 | 무기 4 | 하갈라즈-나우디즈-이사-예라 |
  | 태양창 | 무기 4 | 소윌로-티와즈-케나즈-소윌로 |
  | 새벽 | 갑옷 4 | 다가즈-소윌로-에와즈-만나즈 |
  | 황혼의 왕 | 무기 5 | 오탈라-티와즈-잉와즈-다가즈-하갈라즈 |

- **아이템:** 5부위 베이스 16종, 품질 4단계, 마법·레어 옵션, 유니크 4종(심층 전용 1종 포함).
- **대장간:** 소켓 뚫기, 품질 올리기, 룬워드 해체, 재련, 창고 확장.
- **룬 공명 6종:** 증기 폭발, 빛의 가시, 얼어붙은 금고, 여명의 창, 영원한 겨울, 왕의 위엄.
- **도감:** 룬워드 8 + 공명 6 = 14종. 등록 수에 따라 마일스톤 5단계를 영구 해금합니다.
- **직업 없음 (v0.6.0):** 무기 5종(대검·망치·창·검과 방패·활)이 주력 스킬(좌클릭, 15종)을 정합니다.
- **3지선다 스킬:** 근접 8 · 원거리 6 · 공용 4 · 패시브 8. 강화는 스킬별 카드(194장)로 합니다.
- **몬스터:** 해골 전사, 해골 궁수, 구울, 박쥐 떼, 보물 고블린, 정예 접두어.
- **보스 무덤 군주:** 내려찍기 장판, 해골 소환, 돌진, 체력 50% 이하에서 격노.
- **런 흐름:** 거점 → 묘지 1~3 → 보스 → 귀환석 → 결과.
  - 귀환석에서는 **탈출**하거나 **더 깊이**(깊이 +1) 내려갑니다.
  - 필드에서는 **봉인된 탈출구**로 중간 탈출할 수 있습니다.
  - 사망하면 안전 주머니만 남습니다.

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

---

## 7. 알려진 문제 · 제약

- **게임 깊이가 얕습니다.** 사용자 평가는 "전체적인 구성은 좋은데 너무 단순해졌다"입니다. 다음 작업의 최우선 후보입니다.
- **아트:** 플레이스홀더 도형을 1.5배로 확대해 써서 1080p에서 약간 흐립니다. 실제 스프라이트로 교체하면 해결됩니다.
- **사운드:** 효과음이 없습니다. `playSfx`는 로그만 남깁니다.
- **세이브:** localStorage에 저장합니다(Electron에서는 userData 안). Steam Cloud를 쓰려면 파일 저장으로 옮겨야 합니다.
- **Steam 연동:** 실제 앱 ID로 테스트한 적이 없습니다.
- **배포 설정**
  - GitHub Pages 웹 배포 워크플로(`.github/workflows/deploy.yml`)는 **플레이테스트 공유용으로 유지**합니다(2026-12-02 결정).
  - 배포가 404로 실패하면 저장소 Settings → Pages → Source를 "GitHub Actions"로 켜야 합니다. 코드로는 해결할 수 없습니다.
  - 패키지 용량은 약 231MB이고, 대부분 Electron 런타임입니다.
  - JS 번들이 약 1.6MB라 Vite가 chunk 크기 경고를 냅니다(기능 문제 없음).
- **룬 효과:** 24종 전부 구현했습니다. 상급 룬은 깊이 4 이상에서 극저확률로만 나옵니다.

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
