// v0.18.0 우클릭 우선순위 · 패링 시간창 · 차지 단계 · 정조준 안정화 · 발굴 판정·보상 분포(10만 회 ±1%)·소음 반경 · 공격 중 방향 고정 · 키 설정
import { describe, expect, it } from 'vitest';
import { RC, aimBonus, aimSwayAmp, blockedDamage, chargeStage, chargeStrike, inFrontArc, isParry, offhandKind, pullPlan, rcActionFor, rcLinks, resolveRightClick } from '../src/core/rightClick';
import { DIG, digDrops, digNoiseTargets, digPlanForFloor, needleAngle, needleHit, needleZone, placeDigSites, rollDigOutcome } from '../src/core/dig';
import { AttackFacingLock, RC_POSES } from '../src/view/animRules';
import { BIND_ACTIONS, defaultKeymap, keyLabel, keymapOf, mouseButtonKey, rebind, type KeybindOverrides } from '../src/core/keybinds';
import { evaluateQuests, describeQuest } from '../src/core/hideout';
import { createItem } from '../src/core/items';
import { generateField } from '../src/core/mapgen';
import { Rng } from '../src/core/rng';
import { AFFIXES } from '../src/core/data';
import { defaultProfile } from '../src/core/save';

const N = 100_000;

describe('v0.18.0 우클릭 — 우선순위 판정', () => {
  it('발굴 흔적(손이 닿는 거리) → 보조구(한손) → 무기 특수(양손·총기·작살) → 밀쳐내기', () => {
    // 1 발굴이 무엇보다 먼저
    expect(resolveRightClick({ digInReach: true, weaponType: 'machete', twoHanded: false, offhand: 'shield' })).toBe('dig');
    expect(resolveRightClick({ digInReach: true, weaponType: 'firearm', twoHanded: true, offhand: null })).toBe('dig');
    // 2 한손 + 보조구
    expect(resolveRightClick({ digInReach: false, weaponType: 'machete', twoHanded: false, offhand: 'shield' })).toBe('block');
    expect(resolveRightClick({ digInReach: false, weaponType: 'machete', twoHanded: false, offhand: 'lantern' })).toBe('light');
    // 3 무기 특수
    expect(resolveRightClick({ digInReach: false, weaponType: 'cleaver', twoHanded: true, offhand: null })).toBe('charge');
    expect(resolveRightClick({ digInReach: false, weaponType: 'pickaxe', twoHanded: true, offhand: null })).toBe('charge');
    expect(resolveRightClick({ digInReach: false, weaponType: 'harpoon', twoHanded: true, offhand: null })).toBe('pull');
    expect(resolveRightClick({ digInReach: false, weaponType: 'firearm', twoHanded: true, offhand: null })).toBe('aim');
    // 양손 무기면 보조구가 있어도(데이터상) 무기 특수
    expect(resolveRightClick({ digInReach: false, weaponType: 'firearm', twoHanded: true, offhand: 'shield' })).toBe('aim');
    // 4 한손 + 보조구 없음 / 맨손
    expect(resolveRightClick({ digInReach: false, weaponType: 'machete', twoHanded: false, offhand: null })).toBe('kick');
    expect(resolveRightClick({ digInReach: false, weaponType: null, twoHanded: false, offhand: null })).toBe('kick');
  });
  it('보조구 종류: 랜턴(불빛 베이스) / 방패, 실제 장비로 판정', () => {
    expect(offhandKind(createItem('leather_shield'))).toBe('shield');
    expect(offhandKind(createItem('iron_plate_shield'))).toBe('shield');
    for (const id of ['storm_lantern', 'miners_lantern', 'oil_lantern']) expect(offhandKind(createItem(id))).toBe('lantern');
    expect(offhandKind(null)).toBe(null);
    const eq = { weapon: createItem('rusty_machete'), shield: createItem('storm_lantern') };
    expect(rcActionFor(eq, 'machete', false)).toBe('light');
    expect(rcActionFor({ weapon: createItem('six_shooter'), shield: null }, 'firearm', true)).toBe('aim');
  });
});

describe('v0.18.0 막기 · 패링', () => {
  it('패링 시간창: 누른 뒤 0~0.15초 안에 맞으면 패링 (경계 포함), 누르기 전·지난 뒤는 아님', () => {
    const w = RC.block.parryWindow;
    expect(w).toBe(0.15);
    expect(isParry(10, 10)).toBe(true);
    expect(isParry(10, 10 + w)).toBe(true);
    expect(isParry(10, 10 + w + 0.001)).toBe(false);
    expect(isParry(10, 9.99)).toBe(false);
  });
  it('정면 120°만 막는다 · 피해 70% 감소 (장비 +%p, 최대 90%)', () => {
    expect(inFrontArc(0, 59 * Math.PI / 180)).toBe(true);
    expect(inFrontArc(0, 61 * Math.PI / 180)).toBe(false);
    expect(inFrontArc(Math.PI, -Math.PI + 0.1)).toBe(true);   // ±180° 감싸기
    expect(blockedDamage(100)).toBeCloseTo(30);
    expect(blockedDamage(100, 10)).toBeCloseTo(20);
    expect(blockedDamage(100, 50)).toBeCloseTo(10);
  });
});

describe('v0.18.0 차지 강타', () => {
  it('단계: 0.4/0.8/1.2초 경계 → 1/2/3단계, 장비 차지 속도 +%는 시간을 앞당긴다', () => {
    expect(chargeStage(0)).toBe(0); expect(chargeStage(0.39)).toBe(0);
    expect(chargeStage(0.4)).toBe(1); expect(chargeStage(0.79)).toBe(1);
    expect(chargeStage(0.8)).toBe(2); expect(chargeStage(1.19)).toBe(2);
    expect(chargeStage(1.2)).toBe(3); expect(chargeStage(5)).toBe(3);
    expect(chargeStage(0.7, 20)).toBe(2);   // 0.7 × 1.2 = 0.84
  });
  it('최대 차지: 무력화 ×3 · 넘어뜨림, 단계가 오를수록 피해·반경 증가', () => {
    const s = [0, 1, 2, 3].map(chargeStrike);
    expect(s[3].staggerMul).toBe(3); expect(s[3].knockdown).toBe(true); expect(s[2].knockdown).toBe(false);
    for (let i = 1; i < 4; i++) { expect(s[i].damagePct).toBeGreaterThan(s[i - 1].damagePct); expect(s[i].radius).toBeGreaterThanOrEqual(s[i - 1].radius); }
  });
});

describe('v0.18.0 정조준 안정화', () => {
  it('조준 직후 흔들림 → 0.4초에 걸쳐 0 (선형), 안정되면 탄 퍼짐 0', () => {
    const a = RC.aim;
    expect(aimSwayAmp(0)).toBeCloseTo(a.swayDeg);
    expect(aimSwayAmp(a.settleSec / 2)).toBeCloseTo(a.swayDeg / 2);
    expect(aimSwayAmp(a.settleSec)).toBe(0);
    expect(aimSwayAmp(3)).toBe(0);
    const b0 = aimBonus(0); const b1 = aimBonus(1, 30);
    expect(b0.settled).toBe(false); expect(b0.spreadMul).toBeCloseTo(1);
    expect(b1.settled).toBe(true); expect(b1.spreadMul).toBe(0);
    expect(b1.rangeMul).toBeCloseTo(1.3); expect(b1.critBonus).toBe(25); expect(b1.critDamagePct).toBe(30);
  });
});

describe('v0.18.0 끌어당기기', () => {
  it('일반 = 내 앞까지, 정예 = 절반, 보스 = 내가 끌려감', () => {
    const d = 5; const full = d - RC.pull.stopDist;
    expect(pullPlan(d, 'normal')).toEqual({ who: 'target', dist: full });
    expect(pullPlan(d, 'elite').dist).toBeCloseTo(full * RC.pull.eliteFrac);
    expect(pullPlan(d, 'boss')).toEqual({ who: 'player', dist: full });
    expect(pullPlan(0.5, 'normal').dist).toBe(0);
  });
});

describe('v0.18.0 발굴 — 판정', () => {
  it('바늘: needleSec에 한 바퀴, 넘기면 실패(null)', () => {
    expect(needleAngle(0)).toBe(0);
    expect(needleAngle(DIG.needleSec / 2)).toBeCloseTo(180);
    expect(needleAngle(DIG.needleSec + 0.01)).toBe(null);
    expect(needleHit(null, { start: 0, width: 360 })).toBe(false);
  });
  it('뗀 순간 바늘이 좋은 구간 안이면 성공 (경계 포함)', () => {
    const z = { start: 120, width: 60 };
    const at = (deg: number) => needleAngle(deg / 360 * DIG.needleSec);
    expect(needleHit(at(120), z)).toBe(true);
    expect(needleHit(at(150), z)).toBe(true);
    expect(needleHit(at(180), z)).toBe(true);
    expect(needleHit(at(119), z)).toBe(false);
    expect(needleHit(at(181), z)).toBe(false);
  });
  it('구간은 회차마다 좁아지고, 보조·곡괭이·장비 행운으로 넓어진다. 시작은 zoneStartMin 이후 · 한 바퀴 안', () => {
    const r = new Rng(3);
    const w = [0, 1, 2].map((k) => needleZone(r, k).width);
    expect(w[0]).toBeGreaterThan(w[1]); expect(w[1]).toBeGreaterThan(w[2]);
    expect(needleZone(r, 0, { assist: true }).width).toBeCloseTo(DIG.zoneDeg[0] * DIG.assistMul);
    expect(needleZone(r, 2, { pickaxe: true }).width).toBeCloseTo(DIG.zoneDeg[2] * DIG.pickaxeZoneMul);
    expect(needleZone(r, 1, { luckPct: 20 }).width).toBeCloseTo(DIG.zoneDeg[1] * 1.2);
    for (let i = 0; i < 2000; i++) {
      const z = needleZone(r, i % 3, { assist: i % 2 === 0, pickaxe: i % 5 === 0 });
      expect(z.start).toBeGreaterThanOrEqual(DIG.zoneStartMin); expect(z.start + z.width).toBeLessThanOrEqual(360);
    }
  });
  it('구간 안 아무 시각에 떼면 성공률 = 구간 폭 / 360 (무작위로 떼는 사람 기준, 10만 회 ±1%)', () => {
    const r = new Rng(11); let hit = 0;
    for (let i = 0; i < N; i++) { const z = needleZone(r, 1); if (needleHit(needleAngle(r.range(0, DIG.needleSec)), z)) hit++; }
    expect(Math.abs(hit / N - DIG.zoneDeg[1] / 360)).toBeLessThan(0.01);
  });
});

describe('v0.18.0 발굴 — 보상 분포 (10만 회 ±1%)', () => {
  for (const succ of [1, 2, 3]) {
    it(`성공 ${succ}회: 결과 분포가 공개 가중치와 같다`, () => {
      const w = DIG.rewards[String(succ)].outcomes; const tot = Object.values(w).reduce((a, b) => a + b, 0);
      const r = new Rng(100 + succ); const cnt: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const o = rollDigOutcome(r, succ, 2); cnt[o] = (cnt[o] ?? 0) + 1; }
      for (const [k, v] of Object.entries(w)) expect(Math.abs((cnt[k] ?? 0) / N - v / tot), k).toBeLessThan(0.01);
      expect(Object.keys(cnt).every((k) => k in w)).toBe(true);
    });
  }
  it('0회 성공 = 무너짐: 깊이별 스카라베 떼 확률 ±1%, 나머지는 낙석 피해', () => {
    for (const depth of [1, 2, 3, 4]) {
      const r = new Rng(depth * 7); let sc = 0, other = 0;
      for (let i = 0; i < N; i++) { const o = rollDigOutcome(r, 0, depth); if (o === 'scarabs') sc++; else if (o !== 'cave_in') other++; }
      expect(other).toBe(0);
      expect(Math.abs(sc / N - DIG.scarabChance[depth - 1])).toBeLessThan(0.01);
    }
  });
  it('등급이 오를수록 좋다: 1회 = 골드·해독 노트, 2회 = 석판·유물(+마법 장비), 3회 = 희귀 이상·상급 석판·잭팟. 모든 성공에 추가 골드', () => {
    const r = new Rng(5);
    const types = (succ: number, o: string) => digDrops(r, succ, o, 2).map((d) => d.type === 'item' ? `item:${d.item.rarity}` : d.type === 'consumable' ? `c:${d.item.cid}` : d.type);
    expect(types(1, 'gold')).toEqual(['gold', 'gold']);
    expect(types(1, 'fragment')).toEqual(['fragment', 'gold']);
    expect(types(2, 'rune')).toEqual(['rune', 'gold']);
    expect(types(2, 'relic')).toEqual(['c:relic', 'gold']);
    expect(types(3, 'rareItem')[0]).toMatch(/item:(rare|unique)/);
    expect(types(3, 'relicPair')).toEqual(['c:relic', 'c:relic', 'gold']);
    const jp = types(3, 'jackpot');
    expect(jp).toContain('item:unique'); expect(jp).toContain('c:sealed_chest'); expect(jp.filter((t) => t === 'gold').length).toBe(2);
    expect(digDrops(r, 0, 'cave_in', 2)).toEqual([]);
    // 잭팟은 낮은 확률
    const w3 = DIG.rewards['3'].outcomes; const tot3 = Object.values(w3).reduce((a, b) => a + b, 0);
    expect(w3.jackpot / tot3).toBeLessThanOrEqual(0.08);
  });
});

describe('v0.18.0 발굴 — 배치 · 소음', () => {
  it('층마다 깊이별 범위(2~4개)를 구역 3곳에 나눈다', () => {
    for (let depth = 1; depth <= 5; depth++) {
      const [lo, hi] = DIG.perFloorByDepth[Math.min(depth, DIG.perFloorByDepth.length) - 1];
      const r = new Rng(depth);
      for (let i = 0; i < 300; i++) {
        const plan = digPlanForFloor(r, depth); const t = plan.reduce((a, b) => a + b, 0);
        expect(plan.length).toBe(3); expect(t).toBeGreaterThanOrEqual(lo); expect(t).toBeLessThanOrEqual(hi);
      }
    }
  });
  it('흔적 자리: 바닥(주변까지), 시작·출구에서 떨어짐, 서로 minSpacing 이상, 약 40% 숨김 (300개 시드)', () => {
    let hidden = 0, total = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const r = new Rng(seed); const m = generateField(r);
      const sites = placeDigSites(m, r, 3);
      for (const s of sites) {
        expect(m.walkableR(s.x, s.y, 0.9)).toBe(true);
        expect(Math.hypot(s.x - m.start.x, s.y - m.start.y)).toBeGreaterThanOrEqual(DIG.startClearance);
        expect(Math.hypot(s.x - m.exit.x, s.y - m.exit.y)).toBeGreaterThanOrEqual(DIG.startClearance);
        for (const o of sites) if (o !== s) expect(Math.hypot(o.x - s.x, o.y - s.y)).toBeGreaterThanOrEqual(DIG.minSpacing);
        total++; if (s.hidden) hidden++;
      }
    }
    expect(total).toBeGreaterThan(800);
    expect(Math.abs(hidden / total - DIG.hiddenChance)).toBeLessThan(0.05);
  });
  it('소음 반경: noiseRadius 안의 살아 있는 몬스터만 (파괴 오브젝트·죽은 몬스터 제외, 경계 포함)', () => {
    const R = DIG.noiseRadius;
    const ms = [
      { id: 1, x: R, y: 0 }, { id: 2, x: R + 0.01, y: 0 }, { id: 3, x: 1, y: 1, dead: true }, { id: 4, x: 2, y: 0, breakable: {} }, { id: 5, x: -3, y: 4 },
    ];
    expect(digNoiseTargets(ms, { x: 0, y: 0 }).map((m) => m.id).sort()).toEqual([1, 5]);
  });
});

describe('v0.18.0 공격 중 방향 고정 (animRules)', () => {
  it('공격 시작 순간 방향으로 고정 → 커서가 움직여도 유지 → 공격이 끝나면(또는 구르기 취소) 해제 → 다음 공격은 새로 고정', () => {
    const L = new AttackFacingLock();
    const sw1 = {}; const sw2 = {};
    expect(L.update(null, null, { x: 1, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(L.update(sw1, { x: 0, y: 1 }, { x: 1, y: 0 })).toEqual({ x: 0, y: 1 });
    expect(L.update(sw1, { x: 9, y: 9 }, { x: -1, y: 0 })).toEqual({ x: 0, y: 1 });   // 진행 중: 시작 방향 그대로
    expect(L.locked).toBe(true); expect(L.ignored).toBeGreaterThan(0);
    expect(L.update(null, null, { x: -1, y: 0 })).toEqual({ x: -1, y: 0 });             // 끝: 원하는 방향
    expect(L.locked).toBe(false);
    expect(L.update(sw2, { x: -1, y: 0 }, { x: 0, y: -1 })).toEqual({ x: -1, y: 0 });   // 새 공격
    L.release(); expect(L.locked).toBe(false);
  });
  it('우클릭 자세 표: 막기·비추기 = 시전 2번 프레임, 차지 = 내려치기 1번 + 떨림, 정조준 = 사격 2번, 끌어당기기 = 찌르기, 발굴 = 내려치기 반복', () => {
    expect(RC_POSES.block).toMatchObject({ anim: 'cast', frame: 1 }); expect(RC_POSES.light).toMatchObject({ anim: 'cast', frame: 1 });
    expect(RC_POSES.charge).toMatchObject({ anim: 'heavy', frame: 0 }); expect(RC_POSES.charge.shake).toBeGreaterThan(0);
    expect(RC_POSES.aim).toMatchObject({ anim: 'shoot', frame: 1 }); expect(RC_POSES.pull.anim).toBe('thrust');
    expect(RC_POSES.dig.anim).toBe('heavy'); expect(RC_POSES.dig.loopFps).toBeGreaterThan(0);
  });
});

describe('v0.18.0 키 설정 · 장비 옵션 · 의뢰', () => {
  it('우클릭 행동: 기본 마우스 오른쪽(두 모드), 다른 키로 바꾸면 맞바꿈, 마우스 버튼 이름', () => {
    expect(BIND_ACTIONS).toContain('rightClick');
    expect(defaultKeymap('action').rightClick).toBe('MOUSE2'); expect(defaultKeymap('classic').rightClick).toBe('MOUSE2');
    expect(mouseButtonKey(2)).toBe('MOUSE2'); expect(mouseButtonKey(0)).toBe(null); expect(mouseButtonKey(3)).toBe('MOUSE4');
    expect(keyLabel('MOUSE2')).toBe('우클릭');
    const ov: KeybindOverrides = {};
    const r = rebind(ov, 'action', 'rightClick', 'Q');
    expect(r).toEqual({ ok: true, swappedWith: 'skill1' });
    expect(keymapOf('action', ov).skill1).toBe('MOUSE2'); expect(keymapOf('action', ov).rightClick).toBe('Q');
    const ov2: KeybindOverrides = {}; rebind(ov2, 'action', 'rightClick', 'MOUSE4');
    expect(keymapOf('action', ov2).rightClick).toBe('MOUSE4');
  });
  it('우클릭 강화 옵션 6~10종 이상이 실제 슬롯에 있고, 툴팁 연결(rcLinks)로 행동을 가리킨다', () => {
    const rcAff = AFFIXES.filter((a) => ['parryHealPct', 'blockDrPct', 'lightDamagePct', 'oilEfficiencyPct', 'chargeStaggerPct', 'chargeSpeedPct', 'pullStunSec', 'pullCdPct', 'aimCritDamagePct', 'kickPushPct', 'digLuckPct'].includes(a.stat));
    expect(rcAff.length).toBeGreaterThanOrEqual(6);
    const it0 = createItem('leather_shield', 'magic'); it0.affixes = [{ stat: 'parryHealPct', value: 5 }, { stat: 'armor', value: 3 }] as never;
    expect(rcLinks(it0)).toEqual([{ action: 'block', stat: 'parryHealPct', value: 5 }]);
  });
  it('의뢰 "발굴 N회 성공": 탈출하고 성공 수가 N 이상이면 완료', () => {
    const p = defaultProfile();
    p.quests = [{ id: 1, type: 'digs', count: 2, done: false }];
    expect(describeQuest(p.quests[0])).toContain('발굴 2회');
    expect(evaluateQuests(p, { outcome: 'extract', via: 'sealed', depth: 1, elites: 0, bowBoss: false, runewordWorn: false, value: 0, digs: 1 })).toEqual([]);
    expect(evaluateQuests(p, { outcome: 'death', via: 'sealed', depth: 1, elites: 0, bowBoss: false, runewordWorn: false, value: 0, digs: 5 })).toEqual([]);
    expect(evaluateQuests(p, { outcome: 'extract', via: 'boss', depth: 1, elites: 0, bowBoss: false, runewordWorn: false, value: 0, digs: 2 }).length).toBe(1);
  });
});
