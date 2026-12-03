# 플레이어 도트 아트 — GPT 이미지 생성 프롬프트 (맨손 몸체 + 무기 분리 방식)

저주받은 원정대의 **마지막 탐험가**를 GPT 이미지 생성으로 샘플링하기 위한 프롬프트예요.

**방식:** 몸체는 **맨손(빈 주먹)**으로 그리고, 무기는 **따로** 그려요. 게임에서는 프레임마다 "손 위치·무기 각도·앞/뒤 순서"를 데이터로 정해 무기를 손에 붙여요. 이렇게 하면 무기를 바꿔도 몸체를 다시 그릴 필요가 없어요.

**공격 동작은 무기 계열 4가지만** 그리면 돼요. 무기 5종이 이 4가지를 나눠 써요.

| 공격 몸체 동작 | 쓰는 무기 |
|---|---|
| 한손 베기 | 마체테와 보조구 |
| 양손 내려치기 | 벌목도, 발굴 곡괭이 |
| 찌르기 | 쇠지렛대·작살 |
| 조준 사격 | 리볼버·엽총 |

진행 순서: **① 디자인 확정 → ② 기준 프레임 → ③ 몸체 동작 시트 → ④ 무기 스프라이트.** ②부터는 ①에서 고른 이미지를 **참조 이미지로 첨부**하세요. 프롬프트는 영어가 결과가 안정적이라 영어로 썼어요.

---

## 공통 규격 (게임에 맞춘 값)

| 항목 | 값 |
|---|---|
| 시점 | 아이소메트릭 쿼터뷰, 2:1 타일(64×32) 위에 서 있는 캐릭터 |
| 한 프레임 크기 | **64×64 픽셀**, 캐릭터 키 약 52픽셀, 발은 아래에서 4픽셀 위 같은 위치 |
| 방향 | **남동(앞-오른쪽), 북동(뒤-오른쪽)** 2방향만 그리고, 남서·북서는 좌우 반전 |
| 손 | **빈 주먹**, 무기를 쥘 수 있게 주먹이 잘 보이도록 |
| 조명 | 왼쪽 위에서 오는 랜턴·횃불 빛, 어두운 분위기 |
| 외곽선 | 진한 갈색 1픽셀 (#1e140c) |
| 배경 | 투명 |

**팔레트:** 피스 헬멧 #f0e6c8 / 헬멧 챙 #e8dcb8 / 카키 작업복 #b09a68 / 작업복 그림자 #9a845a / 바지 #5a4a32 / 장화 #3a2a1a / 가죽 벨트 #6a4a2a / 어깨 가방끈 #8a6a40 / 피부 #e0b48a / 외곽선 #1e140c

**피해야 할 것 (IP):** 페도라, 채찍, 갈색 가죽 재킷을 한 캐릭터에 같이 넣지 않기.

---

## ① 캐릭터 디자인 확정 (컨셉 시트)

```
Pixel art character design sheet for a dark-fantasy archaeology action RPG set in the 1920s.
The character is "the last explorer" of a cursed expedition: a weathered adventurer wearing a cream pith helmet,
a khaki field work shirt with chest pockets, dark brown trousers tucked into worn leather boots,
a leather belt with small pouches, and a canvas satchel strap across the chest.
Both hands are EMPTY, held as clearly visible closed fists (the weapon will be added separately later).
Tired, determined face, light stubble, dust and a bandage wrap on one forearm.

Show the same character in 4 views side by side: front, back, front-right 3/4 isometric view, back-right 3/4 isometric view.
16-bit SNES / Diablo 2-era inspired pixel art, clean readable silhouette, limited palette:
#f0e6c8, #e8dcb8, #b09a68, #9a845a, #5a4a32, #3a2a1a, #6a4a2a, #8a6a40, #e0b48a, 1-pixel dark outline #1e140c.
Light from the top-left like a lantern, moody but readable.
Each sprite about 64 pixels tall, upscaled 8x with crisp hard pixel edges, no anti-aliasing, no blur.
Transparent background, no text, no frame, no ground shadow, no weapon, no tools in hands.
Do NOT give the character a fedora, a whip, or a brown leather jacket.
```

- 4~6장 중 **작게 봐도 실루엣이 알아보이는 것**을 고르세요. 이후 단계에 참조 이미지로 첨부하세요.

---

## ② 기준 프레임 (서 있는 자세)

```
Using the attached character as the exact reference (same outfit, colors, proportions),
create an isometric pixel art sprite sheet of this character standing idle with EMPTY closed fists,
in 2 directions placed left to right: facing south-east (front-right, 3/4 toward the camera)
and facing north-east (back-right, 3/4 away from the camera). Diablo 2-like 2:1 isometric angle.
Each frame is exactly a 64x64 pixel cell, character about 52 pixels tall, feet on the same baseline
4 pixels above the bottom of each cell, centered horizontally.
The right fist is clearly visible and slightly away from the body so a weapon can be attached to it later.
Same limited palette, 1-pixel dark outline #1e140c, light from the top-left.
Upscaled 8x, crisp hard pixel edges, no anti-aliasing, transparent background,
no text, no grid lines, no ground shadow, no weapon.
```

---

## ③ 몸체 동작 시트 (모두 맨손)

참조 이미지(①+②)를 첨부하고, **공통 문단 + 동작 문단**을 붙여 한 동작씩 뽑으세요.

**공통 문단:**
```
Using the attached character as the exact reference (same outfit, colors, proportions, size),
create an isometric pixel art animation sprite sheet, Diablo 2-like 2:1 isometric angle.
IMPORTANT: the character holds NO weapon. Hands are empty closed fists posed exactly as if gripping
an invisible weapon handle, so a separate weapon sprite can be attached to the fist later.
Layout: 2 rows. Top row faces south-east (front-right), bottom row faces north-east (back-right).
Frames go left to right in a strict grid; every cell is exactly 64x64 pixels, character about 52 pixels tall,
feet on the same baseline 4 pixels above the bottom of each cell, centered horizontally.
Same limited palette, 1-pixel dark outline #1e140c, light from the top-left.
Upscaled 8x, crisp hard pixel edges, no anti-aliasing, transparent background,
no text, no numbers, no grid lines, no ground shadow, no motion smear.
```

**대기 — 4프레임**
```
Animation: idle breathing loop, 4 frames per row. Subtle chest rise and fall, slight helmet bob,
right fist relaxed at the side as if loosely holding a one-handed weapon.
```

**달리기 — 6프레임**
```
Animation: running loop, 6 frames per row. Clear stride with alternating legs, arms swinging,
body leaning slightly forward, right fist closed as if holding a weapon.
```

**한손 베기 — 5프레임** (마체테)
```
Animation: one-handed horizontal slash with the right fist (invisible machete), 5 frames per row:
1) anticipation – torso twists back, right fist raised behind the shoulder,
2) swing start, 3) impact – right arm fully extended forward across the body,
4) follow-through, 5) recovery to idle. Left hand free (may hold an off-hand item later).
```

**양손 내려치기 — 5프레임** (벌목도·곡괭이)
```
Animation: heavy two-handed overhead strike, both fists together on an invisible long handle, 5 frames per row:
1) wind-up – both fists raised high above the helmet, back arched,
2) start of the downward swing, 3) impact – fists low in front of the feet, knees bent, body weight forward,
4) heavy pause on impact, 5) recovery. Make it feel slow and heavy.
```

**찌르기 — 4프레임** (쇠지렛대·작살)
```
Animation: two-handed forward thrust, fists one behind the other on an invisible long shaft, 4 frames per row:
1) pull back, 2) lunge forward with a long step, 3) full extension, 4) recovery.
```

**조준 사격 — 4프레임** (리볼버·엽총)
```
Animation: aim and fire, 4 frames per row: 1) raise the right fist to shoulder height pointing forward
with the left hand supporting under it, 2) aim, 3) recoil – arms kick up slightly and the body leans back,
4) settle back to aim.
```

**구르기 — 5프레임**
```
Animation: quick forward dodge roll, 5 frames per row: crouch, dive, tucked roll, tucked roll, get up.
Helmet stays on. Keep the character inside each 64x64 cell.
```

**피격 — 2프레임**
```
Animation: taking a hit, 2 frames per row: flinch backward with the head snapping back, then recovering.
```

**사망 — 6프레임**
```
Animation: death, 6 frames per row: stagger, knees buckle, fall to the side, lying on the ground,
helmet rolls off slightly, final still frame. Fists open as the character falls (weapon will be dropped).
```

**스킬 시전 — 4프레임**
```
Animation: shout / rally gesture, 4 frames per row: plant feet, raise the right fist overhead,
hold with mouth open in a shout, lower back to idle.
```

---

## ④ 무기 스프라이트 (따로)

무기는 **한 방향(오른쪽을 향해 수평)으로만** 그려요. 각도는 게임 쪽에서 돌려서 맞춰요(정리 스크립트가 8~16방향을 미리 만들어 둠).

**공통 문단:**
```
Pixel art weapon sprite for a 1920s dark-fantasy archaeology action RPG, matching a Diablo 2-era 16-bit style.
The weapon lies perfectly horizontal, pointing to the RIGHT, the handle/grip on the LEFT side.
Mark nothing, no hands, no character. Side view, clean 1-pixel dark outline #1e140c,
light from the top-left, limited palette, upscaled 8x with crisp hard pixel edges, no anti-aliasing,
transparent background, no text, no shadow.
```

**무기별 문단** (공통 문단 뒤에 하나씩)
| 무기 | 문단 | 원본 크기 |
|---|---|---|
| 마체테 | `A worn steel machete with a wrapped leather grip, slightly curved blade, chipped edge. Fits a 32x8 pixel area.` | 32×8 |
| 벌목도 | `A long heavy two-handed felling blade, broad rusty blade, long wooden handle wrapped with cloth. Fits a 48x12 pixel area.` | 48×12 |
| 발굴 곡괭이 | `An excavation pickaxe with a long wooden shaft and an iron head, dirt on the tip. Fits a 44x16 pixel area.` | 44×16 |
| 쇠지렛대·작살 | `A long iron crowbar sharpened into a crude harpoon tip, rope tied near the grip. Fits a 52x8 pixel area.` | 52×8 |
| 리볼버 | `A six-shot revolver from the 1920s, dark gunmetal with a worn wooden grip. Fits a 20x10 pixel area.` | 20×10 |
| 엽총 | `A double-barreled hunting shotgun with a wooden stock. Fits a 44x10 pixel area.` | 44×10 |
| 보조구: 랜턴 | `A brass oil lantern with a glowing warm flame, hanging handle on top. Fits a 14x18 pixel area, standing upright.` | 14×18 |
| 보조구: 가죽 방패 | `A small round leather-and-wood shield with iron rim, front view. Fits a 18x18 pixel area.` | 18×18 |

- 무기는 몸체보다 일관성 문제가 적어서 한 번에 2~3개씩 뽑아도 돼요.
- 손잡이(쥐는 곳) 위치가 잘 보이는 결과를 고르세요. 정리할 때 그 점을 "쥐는 점"으로 지정해요.

---

## 결과물 정리

GPT 결과는 "8배 확대된 느낌"으로만 나오고 정확한 격자는 아니라서 한 번 다듬어야 해요.
1. 최근접 이웃(nearest neighbor)으로 1/8 축소 → 몸체는 칸마다 64×64, 무기는 표의 원본 크기.
2. 팔레트 밖 번진 색 정리, 반투명 가장자리 제거.
3. 프레임마다 발 위치 맞추기.
4. 파일 이름 예: `player_idle.png`, `player_run.png`, `player_slash.png`, `player_heavy.png`, `player_thrust.png`, `player_shoot.png`, `player_roll.png`, `player_hit.png`, `player_death.png`, `player_cast.png`, `weapon_machete.png` …

---

## 로컬 Claude Code — 정리 스크립트 + 무기 부착 시스템

```
GPT로 뽑은 플레이어 몸체(맨손) 시트와 무기 스프라이트를 게임에 넣으려고 해.
몸체와 무기를 분리해서, 프레임마다 손 위치에 무기를 붙이는 방식으로 만들 거야.
AGENTS.md 규칙을 지키고, 확인 질문 없이 끝까지 진행해.

1. 입력: assets/raw/player_*.png (2행 = 남동/북동, 열 = 프레임), assets/raw/weapon_*.png (오른쪽 수평 무기).

2. scripts/sprite-clean.mjs:
   - 몸체: 파일별 설정(JSON: 행·열 수)으로 최근접 이웃 축소 → 64×64 칸, 팔레트로 색 정리, 알파 0/255,
     프레임마다 발 기준선과 가로 무게중심 정렬.
   - 무기: 축소·색 정리 후, RotSprite 방식(확대 → 회전 → 축소)으로 16방향(22.5° 간격) 회전본을 미리 생성.
     엔진에서 실시간 회전하면 도트가 깨지므로 미리 만든 회전본 중 가장 가까운 각도를 쓴다.
   - 결과를 assets/sprites/ 와 Phaser 아틀라스 JSON으로, 정리 전후 비교 이미지는 docs/screenshots/에.

3. 무기 부착 데이터 src/data/weaponAnchors.json:
   - 몸체 애니메이션 × 방향 × 프레임마다:
     mainHand {x, y, angle}, offHand {x, y, angle}, weaponLayer: "front" | "back"(몸 뒤로 그릴지).
   - 무기 스프라이트마다 grip {x, y}(쥐는 점), twoHanded 여부, 몸체 동작 계열(slash/heavy/thrust/shoot).
   - 무기 종류 → 몸체 공격 동작 매핑: 마체테=slash, 벌목도·곡괭이=heavy, 쇠지렛대=thrust, 리볼버·엽총=shoot.
   - 주먹이 무기 손잡이를 덮도록, 무기를 그린 뒤 주먹 부분만 잘라 낸 "손 덮개" 레이어를 위에 한 번 더 그려(몸체 프레임에서 주먹 영역을 자동 추출).

4. 앵커 편집기: 개발자 화면(기존 비밀번호 화면 또는 ?anchors 쿼리)에 웹 편집 도구를 만들어:
   - 몸체 프레임을 크게 띄우고, 클릭으로 손 위치 지정, 마우스 휠로 각도, 키로 앞/뒤 레이어 전환, 무기를 바꿔 끼워 미리보기.
   - 애니메이션 재생 미리보기, 저장하면 weaponAnchors.json 갱신. 처음 값은 주먹 위치를 자동 추정해서 채워.

5. 게임 연결:
   - ActorView에서 'warrior' 도형 대신 몸체 스프라이트 + 무기 레이어 + 손 덮개 레이어로 그리기.
     남서·북서는 몸체를 좌우 반전하고, 앵커 x와 각도도 같이 반전.
   - 장착 무기가 바뀌면 무기 레이어만 교체. 보조구(랜턴·방패)는 offHand에 같은 방식.
   - 공격 궤적 잔상은 무기 끝 위치를 따라 그리도록 기존 연출과 연결.
   - 사망 애니메이션에서는 무기가 손에서 떨어져 바닥에 구르게.
   - 텍스처 필터는 NEAREST. 카메라 줌 1.5(실제 화면 2.25배)에서 생기는 픽셀 깨짐을 점검하고,
     정수 배율로 맞추는 방안을 비교해 보고서에 적어(바꾸는 건 영향이 작을 때만).

6. 검증: 무기 6종 × 4방향 × 각 동작 스크린샷을 한 장의 비교 시트로 docs/screenshots/에 남기고 직접 확인.
   무기가 손에서 떨어져 보이거나 몸을 뚫는 프레임은 목록으로 보고. 버전 규칙대로 커밋.
```
