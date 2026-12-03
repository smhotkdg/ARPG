import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { getQuality, getRuneword, QUALITIES, RUNES, RUNEWORDS, BASES } from '../src/core/data';
import { createItem, generateItem, maxSocketsFor, rollQuality, runeImplemented } from '../src/core/items';
import { isPerfectRuneword, rollRange, rollRunewordValues, socketRune } from '../src/core/runewords';
import { computeStats, STAT_LABELS } from '../src/core/stats';
import {
  BLACKSMITH, canPunch, dismantle, dismantleRecoverCount, expandStash, punchSocket, reroll, socketPunchCost, stashExpandCost, upgradeQuality,
} from '../src/core/blacksmith';
import { addRunes, defaultProfile, emptyEquipment } from '../src/core/save';
import type { Quality } from '../src/core/types';

const N = 100_000;
const rwItem = (id: string, quality: Quality = 'normal') => {
  const rw = getRuneword(id);
  const base = BASES.find((b) => b.slot === rw.slot && b.maxSockets + getQuality(quality).socketBonus >= rw.sockets)!;
  const it = createItem(base.id, 'normal', rw.sockets);
  it.quality = quality;
  for (const r of rw.runes) socketRune(it, r, new Rng(1));
  return it;
};

describe('룬 24종 · 데이터 무결성', () => {
  it('24룬 전부 무기·방어구 효과가 있고, 모든 스탯 키에 표시 문구가 있다', () => {
    expect(RUNES.length).toBe(24);
    for (const r of RUNES) {
      expect(runeImplemented(r.id), r.id).toBe(true);
      expect(r.weapon.length + r.armor.length).toBeGreaterThan(0);
      for (const e of [...r.weapon, ...r.armor]) expect(STAT_LABELS[e.stat], `${r.id}.${e.stat}`).toBeTypeOf('function');
    }
  });
  it('상급 룬은 같은 스탯에서 하급보다 강하다 (예: 치명타·이동 속도)', () => {
    const v = (id: string, stat: string) => RUNES.find((r) => r.id === id)!.weapon.find((e) => e.stat === stat)?.value ?? 0;
    expect(v('kings_spear', 'critChance')).toBeGreaterThan(0);
    expect(v('feathered_serpent', 'moveSpeedPct')).toBeGreaterThan(RUNES.find((r) => r.id === 'falcon')!.armor.find((e) => e.stat === 'moveSpeedPct')!.value);
  });
  it('룬워드 8종: 룬 개수 = 소켓 수, 효과는 [최소, 최대], 그 부위에 소켓 수만큼 가능한 베이스가 있다', () => {
    expect(RUNEWORDS.length).toBe(11);   // v0.12.0 장신구 주문 3종 추가
    for (const rw of RUNEWORDS) {
      expect(rw.runes.length).toBe(rw.sockets);
      for (const e of rw.effects) { expect(e.value[0]).toBeLessThanOrEqual(e.value[1]); expect(STAT_LABELS[e.stat]).toBeTypeOf('function'); }
      expect(BASES.some((b) => b.slot === rw.slot && b.maxSockets >= rw.sockets), rw.id).toBe(true);
    }
    expect(getRuneword('moon_oath').runes).toEqual(['moon', 'wing', 'moon']);
  });
  it('새 스탯이 computeStats에 반영된다 (전 저항·체력 재생%·피해 감소 상한)', () => {
    const eq = emptyEquipment();
    const a = createItem('leather_vest'); a.affixes = [{ stat: 'allRes', value: 20 }, { stat: 'hpRegenPct', value: 100 }, { stat: 'damageReductionPct', value: 90 }];
    eq.armor = a;
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.fireRes).toBe(20); expect(s.coldRes).toBe(20);
    expect(s.hpRegen).toBeCloseTo(2.8, 5);
    expect(s.damageReductionPct).toBe(50);
  });
});

describe('베이스 품질', () => {
  it('품질 확률 ±1% (10만 회)', () => {
    const rng = new Rng(11);
    const counts: Record<string, number> = {};
    for (let i = 0; i < N; i++) { const q = rollQuality(rng); counts[q] = (counts[q] ?? 0) + 1; }
    const total = QUALITIES.reduce((s, q) => s + q.chance, 0);
    for (const q of QUALITIES) expect(Math.abs((counts[q.id] / N) * 100 - (q.chance / total) * 100)).toBeLessThanOrEqual(1);
  });
  it('품질 배율이 기본 스탯에 적용되고, 정교는 최대 소켓 +1', () => {
    const pd = (q: Quality) => { const w = createItem('dig_pickaxe'); w.quality = q; return computeStats({ level: 1, equipment: { ...emptyEquipment(), weapon: w } }).maxDamage; };
    expect(pd('crude')).toBeLessThan(pd('normal'));
    expect(pd('elite')).toBeGreaterThan(pd('superior'));
    const e = createItem('dig_pickaxe'); e.quality = 'elite';
    expect(maxSocketsFor(e)).toBe(5);
  });
  it('생성된 아이템에 품질이 붙는다', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 200; i++) expect(generateItem(rng).quality).toBeDefined();
  });
});

describe('룬워드 수치 범위', () => {
  it('완성 시 굴린 값은 항상 범위 안, 우수·정교는 하한이 올라간다', () => {
    const rng = new Rng(21);
    for (const q of ['normal', 'superior', 'elite'] as Quality[]) {
      const it = rwItem('sun_ember', q);
      for (let k = 0; k < 2000; k++) {
        rollRunewordValues(it, rng);
        getRuneword('sun_ember').effects.forEach((e, i) => {
          const [lo, hi] = rollRange(it, i);
          expect(it.rwRolls![i]).toBeGreaterThanOrEqual(lo);
          expect(it.rwRolls![i]).toBeLessThanOrEqual(hi);
          expect(hi).toBe(e.value[1]);
          if (q === 'normal') expect(lo).toBe(e.value[0]);
          else expect(lo).toBeGreaterThan(e.value[0]);
        });
      }
    }
  });
  it('모든 값이 최대면 완벽', () => {
    const it = rwItem('sun_ember');
    it.rwRolls = getRuneword('sun_ember').effects.map((e) => e.value[1]);
    expect(isPerfectRuneword(it)).toBe(true);
    it.rwRolls[0]--;
    expect(isPerfectRuneword(it)).toBe(false);
  });
});

describe('대장간', () => {
  it('소켓 뚫기: 일반 등급만, 최대 소켓(베이스+품질)까지, 소켓 수가 늘수록 비싸다', () => {
    const p = defaultProfile(); p.gold = 1e6;
    const it = createItem('rusty_machete', 'normal', 0);
    let prev = 0;
    while (!canPunch(it)) { const c = socketPunchCost(it); expect(c).toBeGreaterThan(prev); prev = c; expect(punchSocket(p, it).ok).toBe(true); }
    expect(it.sockets).toBe(maxSocketsFor(it));
    expect(punchSocket(p, it).ok).toBe(false);
    expect(canPunch(createItem('rusty_machete', 'magic'))).not.toBeNull();
    const poor = defaultProfile();
    expect(punchSocket(poor, createItem('dig_pickaxe')).ok).toBe(false);
  });
  it('품질 올리기: 성공하면 한 단계, 실패해도 골드는 소모', () => {
    const rng = new Rng(5);
    let ok = 0, failN = 0;
    for (let i = 0; i < 2000; i++) {
      const p = defaultProfile(); p.gold = 10000;
      const it = createItem('pith_helmet'); it.quality = 'normal';
      const r = upgradeQuality(p, it, rng);
      expect(p.gold).toBe(10000 - BLACKSMITH.qualityUpgrade.cost.normal!);
      if (r.ok && r.success) { ok++; expect(it.quality).toBe('superior'); } else { failN++; expect(it.quality).toBe('normal'); }
    }
    expect(Math.abs(ok / 2000 - BLACKSMITH.qualityUpgrade.chance.normal!)).toBeLessThan(0.04);
    expect(failN).toBeGreaterThan(0);
    const top = createItem('pith_helmet'); top.quality = 'elite';
    expect(upgradeQuality(defaultProfile(), top, rng).ok).toBe(false);
  });
  it('룬워드 해체: 베이스로 되돌리고 박힌 룬의 절반(내림, 최소 1) 회수', () => {
    expect([1, 2, 3, 4, 5].map(dismantleRecoverCount)).toEqual([1, 1, 1, 2, 2]);
    const rng = new Rng(8);
    const p = defaultProfile(); p.gold = 1000;
    const it = rwItem('storm_gate');
    const before = [...it.socketed];
    const r = dismantle(p, it, rng);
    expect(r.ok).toBe(true);
    expect(it.runeword).toBeUndefined(); expect(it.socketed).toEqual([]); expect(it.sockets).toBe(4);
    const got = Object.entries(p.runeStorage).flatMap(([k, n]) => Array(n).fill(k));
    expect(got.length).toBe(2);
    for (const g of got) expect(before).toContain(g);
    expect(p.gold).toBe(1000 - BLACKSMITH.dismantle.cost);
  });
  it('재련: 골드 + 첫 룬 1개 소모, 재료가 없으면 실패하고 아무것도 차감하지 않음', () => {
    const rng = new Rng(9);
    const p = defaultProfile(); p.gold = 1000;
    const it = rwItem('sun_ember');
    expect(reroll(p, it, rng).ok).toBe(false);
    expect(p.gold).toBe(1000);
    addRunes(p, ['flame', 'flame']);
    expect(reroll(p, it, rng).ok).toBe(true);
    expect(p.gold).toBe(1000 - BLACKSMITH.reroll.cost);
    expect(p.runeStorage.flame).toBe(1);
  });
  it('창고 확장: 줄 추가, 비용 증가, 최대 횟수 제한', () => {
    const p = defaultProfile(); p.gold = 1e7;
    const rows0 = p.stash.rows;
    let prev = 0;
    for (let i = 0; i < BLACKSMITH.stashExpand.maxPurchases; i++) {
      const c = stashExpandCost(p)!; expect(c).toBeGreaterThan(prev); prev = c;
      expect(expandStash(p).ok).toBe(true);
    }
    expect(p.stash.rows).toBe(rows0 + BLACKSMITH.stashExpand.maxPurchases);
    expect(stashExpandCost(p)).toBeNull();
    expect(expandStash(p).ok).toBe(false);
  });
});
