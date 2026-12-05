import { overflowBlocksDeparture } from '../src/core/salvage';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ECONOMY, getDepth, getRune, UNIQUES } from '../src/core/data';

import { createItem, createRune, deserializeItem, generateItem, rollDrops, rollRune, runeImplemented, runeTierWeights, serializeItem } from '../src/core/items';
import { Inventory } from '../src/core/inventory';
import { defaultProfile, loadProfile, saveProfile, SAVE_KEY, SAVE_KEY_V1, storeItem } from '../src/core/save';
import { departLoadout, grantBasicKit, settleDeath, settleExtract, type RunHaul } from '../src/core/extraction';
import { emptyEquipment } from '../src/core/save';
import type { RuneTier } from '../src/core/types';

const N = 100_000;
const memKV = () => {
  const mem = new Map<string, string>();
  return { mem, kv: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } };
};
const haul = (): RunHaul => ({
  equipment: { ...emptyEquipment(), weapon: createItem('dig_pickaxe', 'rare'), armor: createItem('leather_vest', 'normal', 2) },
  bag: new Inventory(10, 6), safe: new Inventory(ECONOMY.safePouch.cols, ECONOMY.safePouch.rows), gold: 123,
});

describe('세이브 v2', () => {
  it('v1 → v2 마이그레이션: 룬 창고·도감·힌트·조각·통계·설정 유지, 주머니 룬은 창고로', () => {
    const { mem, kv } = memKV();
    mem.set(SAVE_KEY_V1, JSON.stringify({
      version: 1, runeStorage: { scarab: 2 }, codex: ['sun_ember'], hints: { moon_oath: 2 }, fragments: 4, pouch: ['scarab', 'flame'],
      stats: { runs: 7, bossKills: 2, deaths: 3 }, settings: { controlMode: 'classic' },
    }));
    const p = loadProfile(kv);
    expect(p.version).toBe(2);
    expect(p.runeStorage).toEqual({ scarab: 3, flame: 1 });
    expect(p.pouch).toEqual([]);
    expect(p.codex).toEqual(['sun_ember']);
    expect(p.hints).toEqual({ moon_oath: 2 });
    expect(p.fragments).toBe(4);
    expect(p.stats).toMatchObject({ runs: 7, bossKills: 2, deaths: 3, maxDepth: 0, extracts: 0 });
    expect(p.settings.controlMode).toBe('classic');
    expect(p.gold).toBe(0);
    expect(p.stash.cols).toBe(ECONOMY.stash.cols); expect(p.stash.rows).toBe(ECONOMY.stash.rows);
    expect(mem.has(SAVE_KEY)).toBe(true);   // 마이그레이션 후 v2로 저장
  });

  it('아이템 직렬화 왕복: 내용 동일, uid는 새로 부여(충돌 방지)', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 300; i++) {
      const it = generateItem(rng, { depth: 1 + (i % 4) });
      const back = deserializeItem(serializeItem(it));
      expect(back.uid).not.toBe(it.uid);
      expect({ ...back, uid: 0 }).toEqual({ ...it, uid: 0 });
    }
  });

  it('프로필 왕복: 창고·반입 장비·골드 유지, 불러온 uid끼리 겹치지 않음', () => {
    const { kv } = memKV();
    const p = defaultProfile();
    p.gold = 500;
    p.loadout.weapon = createItem('dig_pickaxe', 'magic');
    for (let i = 0; i < 5; i++) p.stash.add(createItem('pith_helmet', 'normal', 2));
    saveProfile(p, kv);
    const q = loadProfile(kv);
    expect(q.gold).toBe(500);
    expect(q.loadout.weapon?.baseId).toBe('dig_pickaxe');
    expect(q.stash.entries.map((e) => [e.x, e.y])).toEqual(p.stash.entries.map((e) => [e.x, e.y]));
    const uids = [q.loadout.weapon!.uid, ...q.stash.entries.map((e) => e.item.uid)];
    expect(new Set(uids).size).toBe(uids.length);
  });
});

describe('탈출 · 사망 규칙', () => {
  it('탈출: 장비·가방·안전 주머니·룬·골드 전부 계정으로', () => {
    const p = defaultProfile();
    const h = haul();
    h.bag.add(createItem('pith_helmet', 'magic')); h.bag.add(createRune('flame'));
    h.safe.add(createRune('scarab'));
    const s = settleExtract(p, h);
    expect(p.loadout.weapon?.baseId).toBe('dig_pickaxe');
    expect(p.loadout.armor?.baseId).toBe('leather_vest');
    expect(p.stash.items().map((i) => i.kind === 'equip' && i.baseId)).toEqual(['pith_helmet']);
    expect(p.runeStorage).toEqual({ flame: 1, scarab: 1 });
    expect(p.gold).toBe(123);
    expect(s.lost).toEqual([]);
    expect(s.kept.length).toBe(5);
    expect(p.stats.extracts).toBe(1);
  });

  it('사망: 안전 주머니만 남고 반입 장비·가방·룬 주머니 룬·골드는 잃는다', () => {
    const p = defaultProfile();
    const h = haul();
    h.bag.add(createItem('pith_helmet', 'magic')); h.bag.add(createRune('flame'));   // 룬 주머니에서 온 룬 포함
    h.safe.add(createItem('leather_gloves', 'rare'));   // 2×2 안전 주머니를 꽉 채움
    expect(h.safe.add(createRune('scarab'))).toBe(false);
    const s = settleDeath(p, h);
    expect(p.loadout.weapon).toBeNull();
    expect(p.runeStorage).toEqual({});
    expect(p.stash.items().map((i) => i.kind === 'equip' && i.baseId)).toEqual(['leather_gloves']);
    expect(p.gold).toBe(0);
    expect(s.goldLost).toBe(123);
    expect(s.lost.length).toBe(4);    // 도끼·사슬 갑옷·투구·케나즈
    expect(p.stats.deaths).toBe(1);
  });

  it('창고가 가득 차면 넘치는 장비는 임시 보관함으로 (v0.11.0 — 자동 판매 대신), 비우기 전엔 출발 불가', () => {
    const p = defaultProfile();
    while (p.stash.add(createItem('pith_helmet', 'normal'))) { /* 가득 채우기 */ }
    const h = haul();
    h.bag.add(createItem('pith_helmet', 'rare'));
    const s = settleExtract(p, h);
    expect(s.autoSold.length).toBe(0);
    expect(s.overflow.length).toBeGreaterThanOrEqual(1);
    expect(p.overflow.length).toBe(s.overflow.length);
    expect(p.gold).toBe(123);
    expect(overflowBlocksDeparture(p)).toBe(true);
  });

  it('기본 보급: 창고가 비어도 무한 지급, 반입 장비가 없으면 출발 시 자동 장착', () => {
    const p = defaultProfile();
    const dep = departLoadout(p);
    expect(dep.autoKit).toBe(true);
    expect(dep.equipment.weapon?.baseId).toBe('rusty_machete');
    expect(dep.equipment.armor?.baseId).toBe('khaki_coveralls');
    expect(dep.equipment.shield?.baseId).toBe('leather_shield');
    for (let i = 0; i < 20; i++) { p.loadout = emptyEquipment(); expect(grantBasicKit(p)).toBe(3); }
    expect(p.loadout.weapon?.baseId).toBe('rusty_machete');
  });

  it('출발 시 안전 주머니에 남은 것은 창고로 돌려보낸다', () => {
    const p = defaultProfile();
    p.safePouch.add(createRune('bull')); p.safePouch.add(createRune('flame'));
    departLoadout(p);
    expect(p.safePouch.entries.length).toBe(0);
    expect(p.runeStorage).toEqual({ bull: 1, flame: 1 });
    p.safePouch.add(createItem('leather_gloves', 'normal'));
    departLoadout(p);
    expect(p.stash.items().length).toBe(1);
  });

  it('storeItem: 룬은 룬 창고, 장비는 창고 그리드', () => {
    const p = defaultProfile();
    expect(storeItem(p, createRune('moon'))).toBe(true);
    expect(storeItem(p, createItem('leather_shield'))).toBe(true);
    expect(p.runeStorage.moon).toBe(1);
    expect(p.stash.items().length).toBe(1);
  });
});

describe('깊이별 드랍 테이블', () => {
  it('깊이 공식: 몬스터 배율 1.0 + 0.3×(깊이−1) (v0.16.0), 4 이상은 마지막 표 + 공식', () => {
    expect([1, 2, 3, 4, 6].map((d) => +getDepth(d).monsterMul.toFixed(2))).toEqual([1, 1.3, 1.6, 1.9, 2.5]);
    expect(getDepth(6).maxSockets).toBe(getDepth(4).maxSockets);
  });

  it('룬 등급 분포: 깊이별 가중치(효과 구현된 등급만) ±1% (10만 회)', () => {
    for (const depth of [1, 2, 3, 4]) {
      const rng = new Rng(100 + depth);
      const counts: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const t = getRune(rollRune(rng, depth)).tier; counts[t] = (counts[t] ?? 0) + 1; }
      const w = runeTierWeights(depth) as Record<RuneTier, number>;   // 효과 구현된 룬이 있는 등급만
      const total = Object.values(w).reduce((s, v) => s + v, 0);
      for (const t of Object.keys(w) as RuneTier[]) expect(Math.abs(((counts[t] ?? 0) / N) * 100 - (w[t] / total) * 100)).toBeLessThanOrEqual(1);
      for (const t of Object.keys(counts)) expect(w[t as RuneTier]).toBeGreaterThan(0);
    }
  });

  it('효과가 없는 룬은 드랍되지 않는다', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 20000; i++) expect(runeImplemented(rollRune(rng, 4))).toBe(true);
  });

  it('소켓 상한: 깊이별 maxSockets 이하', () => {
    for (const depth of [1, 2, 3]) {
      const rng = new Rng(50 + depth);
      for (let i = 0; i < 20000; i++) {
        const it = generateItem(rng, { depth, rarity: 'normal', baseId: 'canvas_duster' });
        expect(it.sockets).toBeLessThanOrEqual(getDepth(depth).maxSockets);
      }
    }
  });

  it('심층 전용 유니크는 깊이 4 이상에서만', () => {
    const deep = UNIQUES.filter((u) => (u.minDepth ?? 1) >= 4).map((u) => u.id);
    expect(deep.length).toBeGreaterThanOrEqual(1);
    const rng = new Rng(77);
    let seenDeep = false;
    for (let i = 0; i < 4000; i++) {
      expect(deep).not.toContain(generateItem(rng, { rarity: 'unique', depth: 3 }).uniqueId);
      if (deep.includes(generateItem(rng, { rarity: 'unique', depth: 4 }).uniqueId!)) seenDeep = true;
    }
    expect(seenDeep).toBe(true);
  });

  it('깊이 3 이상: 체력 구슬 ×0.5, 고문서 조각 ×2 (정예 기준)', () => {
    const rate = (depth: number, type: string) => {
      const rng = new Rng(depth * 13);
      let n = 0; const M = 40000;
      for (let i = 0; i < M; i++) if (rollDrops(rng, 'elite', { depth }).some((d) => d.type === type)) n++;
      return n / M;
    };
    expect(rate(3, 'globe')).toBeCloseTo(0.5, 1);
    expect(rate(1, 'fragment')).toBeCloseTo(0.35, 1);
    expect(rate(3, 'fragment')).toBeCloseTo(0.7, 1);
  });
});
