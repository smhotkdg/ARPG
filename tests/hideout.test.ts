import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createConsumable, createItem, createRune, generateItem, identifyItem, rollDrops } from '../src/core/items';
import { Inventory } from '../src/core/inventory';
import { addRunes, defaultProfile, emptyEquipment, synthesize } from '../src/core/save';
import { settleDeath, settleExtract } from '../src/core/extraction';
import { applyMilestones } from '../src/core/resonance';
import { canPunch, punchSocket, socketPunchCost } from '../src/core/blacksmith';
import {
  appraise, canCorrupt, corrupt, gamble, openChest, outcomeTable, pityBonus, pityOf, rollOutcome, rollRuneDice, type GambleKind,
} from '../src/core/gamble';
import {
  claimQuest, evaluateQuests, facilityEffect, fillQuests, fulfillRequest, refreshStock, requestMatches, sell, sellPrice, upgradeFacility,
  FACILITIES, type CollectorRequest, type RunReport,
} from '../src/core/hideout';
import { ECONOMY } from '../src/core/data';

const N = 100_000;
const rich = () => { const p = defaultProfile(); p.gold = 1e9; p.crystals = 1e6; return p; };

describe('도박 확률 분포 (10만 회 ±1%)', () => {
  for (const [kind, tier] of [['sealedChest', 1], ['sealedChest', 3], ['gambler', 1], ['runeDice', 1], ['corruption', 1]] as [GambleKind, number][]) {
    it(`${kind}${kind === 'sealedChest' ? ` ${tier}등급` : ''}: 공개된 확률과 실제 분포가 일치`, () => {
      const rng = new Rng(kind.length * 31 + tier);
      const table = outcomeTable(kind, 0, undefined, tier);
      const counts: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const o = rollOutcome(rng, kind, 0, undefined, tier); counts[o.id] = (counts[o.id] ?? 0) + 1; }
      for (const { o, pct } of table) expect(Math.abs(((counts[o.id] ?? 0) / N) * 100 - pct), o.id).toBeLessThanOrEqual(1);
      expect(table.reduce((s, x) => s + x.pct, 0)).toBeCloseTo(100, 6);
    });
  }
});

describe('천장 (피티)', () => {
  it('잭팟 없이 start번을 넘기면 잭팟 확률이 단계적으로 오르고, 상한이 있다', () => {
    const pity = pityOf('gambler');
    expect(pityBonus('gambler', pity.start - 1)).toBe(0);
    expect(pityBonus('gambler', pity.start)).toBe(pity.step);
    expect(pityBonus('gambler', pity.start + 2)).toBe(pity.step * 3);
    expect(pityBonus('gambler', 10_000)).toBe(pity.maxBonus);
    const jp = (m: number) => outcomeTable('gambler', m).filter((x) => x.o.jackpot).reduce((s, x) => s + x.pct, 0);
    expect(jp(pity.start + 3)).toBeGreaterThan(jp(0));
  });
  it('잭팟이 나오면 초기화되고 잭팟 기록에 남는다 (최근 10개)', () => {
    const p = rich(); const rng = new Rng(3);
    let jackpots = 0;
    for (let i = 0; i < 400; i++) {
      const before = p.pity.runeDice ?? 0;
      addRunes(p, ['scarab', 'scarab', 'scarab']);
      const r = rollRuneDice(p, ['scarab', 'scarab', 'scarab'], rng);
      if (!r.ok) throw new Error(r.reason);
      if (r.jackpot) { jackpots++; expect(p.pity.runeDice).toBe(0); }
      else expect(p.pity.runeDice).toBe(before + 1);
    }
    expect(jackpots).toBeGreaterThan(0);
    expect(p.records.jackpots.length).toBe(Math.min(10, jackpots));
  });
  it('룬 제단 3단계는 룬 주사위 천장을 줄인다', () => {
    const p = rich();
    expect(pityOf('runeDice', p).start).toBe(10);
    for (let i = 0; i < 3; i++) upgradeFacility(p, 'altar');
    expect(pityOf('runeDice', p).start).toBe(6);
  });
});

describe('도박 동작', () => {
  it('봉인 상자: 개봉 비용 차감, 보상 지급', () => {
    const p = rich(); const rng = new Rng(5);
    const r = openChest(p, createConsumable('sealed_chest', 2), rng);
    expect(r.ok).toBe(true);
    expect(p.gold).toBeLessThan(1e9);
  });
  it('도박상: 고른 부위·무기 종류의 장비, 레어는 미감정', () => {
    const p = rich(); const rng = new Rng(6);
    for (let i = 0; i < 300; i++) {
      const r = gamble(p, i % 2 ? { slot: 'helm' } : { weaponType: 'firearm' }, rng);
      if (!r.ok) throw new Error(r.reason);
      const it = r.items[0];
      if (it.kind !== 'equip') throw new Error('equip expected');
      const slotOk = i % 2 ? ['miners_cap', 'pith_helmet', 'leaders_pith'].includes(it.baseId) : ['six_shooter', 'lever_rifle', 'double_shotgun'].includes(it.baseId);
      expect(slotOk, it.baseId).toBe(true);
      if (it.rarity === 'rare') expect(it.unid).toBe(true);
    }
  });
  it('룬 주사위: 같은 등급 3개만, 결과는 최고 순번 + 점프 또는 꽝(하급 1개)', () => {
    const p = rich(); const rng = new Rng(7);
    addRunes(p, ['scarab', 'moon', 'bull']);
    expect(rollRuneDice(p, ['scarab', 'moon', 'bull'], rng).ok).toBe(false);
    addRunes(p, ['flame', 'scales', 'ankh']);
    const r = rollRuneDice(p, ['flame', 'scales', 'ankh'], rng);
    if (!r.ok) throw new Error(r.reason);
    expect(p.runeStorage.flame ?? 0).toBe(0);
    expect(r.runes).toHaveLength(1);
  });
});

describe('타락', () => {
  it('결과가 25/25/30/20 중 하나, 파괴가 아니면 타락 표시 + 재타락·대장간 불가', () => {
    const p = rich(); const rng = new Rng(11);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const it = createItem('leather_vest', 'normal', 1);
      const r = corrupt(p, it, rng);
      if (!r.ok) throw new Error(r.reason);
      seen.add(r.outcome.id);
      if (r.destroyed) { expect(it.corrupted).toBeFalsy(); continue; }
      expect(it.corrupted).toBe(true);
      expect(canCorrupt(it)).not.toBeNull();
      expect(corrupt(p, it, rng).ok).toBe(false);
      expect(canPunch(it)).not.toBeNull();
      expect(punchSocket(p, it).ok).toBe(false);
      if (r.outcome.id === 'jackpot') expect(it.sockets).toBe(2);
    }
    expect([...seen].sort()).toEqual(['destroy', 'jackpot', 'nothing', 'reroll']);
  });
  it('잭팟: 일반 등급은 소켓 +1(최대치 초과 허용), 그 외는 주력 스킬 강화 옵션', () => {
    const p = rich(); const rng = new Rng(13);
    let done = false;
    for (let i = 0; i < 500 && !done; i++) {
      const w = generateItem(rng, { rarity: 'magic', baseId: 'rusty_cleaver' });
      const r = corrupt(p, w, rng);
      if (r.ok && r.jackpot) { expect(w.skillMod?.card.startsWith(w.mainSkill!)).toBe(true); done = true; }
    }
    expect(done).toBe(true);
  });
});

describe('봉인 상자 · 미감정 · 결정 — 사망/탈출 규칙', () => {
  it('가방의 상자·결정은 죽으면 잃고, 안전 주머니의 상자는 지킨다', () => {
    const p = defaultProfile();
    const bag = new Inventory(10, 6); const safe = new Inventory(ECONOMY.safePouch.cols, ECONOMY.safePouch.rows);
    bag.add(createConsumable('sealed_chest', 2)); safe.add(createConsumable('sealed_chest', 3));
    const s = settleDeath(p, { equipment: emptyEquipment(), bag, safe, gold: 50, crystals: 4 });
    const chests = p.stash.items().filter((x) => x.kind === 'consumable');
    expect(chests).toHaveLength(1);
    expect(chests[0].kind === 'consumable' && chests[0].tier).toBe(3);
    expect(p.crystals).toBe(0);
    expect(s.crystalsLost).toBe(4);
  });
  it('탈출하면 결정은 계정으로, 상자·미감정 장비는 창고로', () => {
    const p = defaultProfile();
    const bag = new Inventory(10, 6);
    bag.add(createConsumable('sealed_chest', 1));
    const rare = generateItem(new Rng(1), { rarity: 'rare', unidentified: true }); bag.add(rare);
    settleExtract(p, { equipment: emptyEquipment(), bag, safe: new Inventory(2, 2), gold: 0, crystals: 3 });
    expect(p.crystals).toBe(3);
    expect(p.stash.items().some((x) => x.kind === 'equip' && x.unid)).toBe(true);
  });
  it('결정 드랍: 깊이 2 이상 보스, 깊이 3 이상 정예만', () => {
    const rng = new Rng(17);
    const has = (cat: 'boss' | 'elite', depth: number) => { for (let i = 0; i < 300; i++) if (rollDrops(rng, cat, { depth }).some((d) => d.type === 'crystal')) return true; return false; };
    expect(has('boss', 1)).toBe(false); expect(has('boss', 2)).toBe(true);
    expect(has('elite', 2)).toBe(false); expect(has('elite', 3)).toBe(true);
  });
});

describe('감정', () => {
  it('레어는 미감정으로 떨어지고(옵션 없음 = 기본 스탯만), 같은 시드는 같은 결과 (결정성)', () => {
    const rng = new Rng(19);
    for (let i = 0; i < 200; i++) {
      const it = generateItem(rng, { rarity: 'rare', unidentified: true });
      expect(it.unid).toBe(true); expect(it.affixes).toEqual([]); expect(it.skillMod).toBeUndefined();
      const a = JSON.parse(JSON.stringify(it)); const b = JSON.parse(JSON.stringify(it));
      identifyItem(a); identifyItem(b);
      expect(a.affixes).toEqual(b.affixes); expect(a.name).toBe(b.name); expect(a.skillMod).toEqual(b.skillMod);
      expect(a.unid).toBe(false);
    }
  });
  it('감정소 단계: 레어 옵션 최소 줄 수 상승', () => {
    const p = rich(); const rng = new Rng(23);
    for (let i = 0; i < 3; i++) upgradeFacility(p, 'appraiser');
    expect(facilityEffect(p, 'appraiser', 'rareMinLines')).toBe(5);
    for (let i = 0; i < 300; i++) {
      const it = generateItem(rng, { rarity: 'rare', unidentified: true });
      appraise(p, it);
      expect(it.affixes.length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('시설', () => {
  it('업그레이드: 골드+결정 차감, 최대 3단계', () => {
    const p = rich();
    const c = FACILITIES.stash.costs[0];
    expect(upgradeFacility(p, 'stash').ok).toBe(true);
    expect(p.gold).toBe(1e9 - c.gold); expect(p.crystals).toBe(1e6 - c.crystals);
    upgradeFacility(p, 'stash'); upgradeFacility(p, 'stash');
    expect(upgradeFacility(p, 'stash').ok).toBe(false);
    const poor = defaultProfile(); poor.gold = 1e6;
    expect(upgradeFacility(poor, 'stash').ok).toBe(false);   // 결정 부족
  });
  it('창고 시설: 줄 추가 / 대장간: 비용 감소 / 룬 제단: 합성 3→2 + 골드', () => {
    const p = rich();
    const rows = p.stash.rows;
    upgradeFacility(p, 'stash'); applyMilestones(p);
    expect(p.stash.rows).toBe(rows + 2);
    const it = createItem('rusty_machete', 'normal', 0);
    const before = socketPunchCost(it, p);
    upgradeFacility(p, 'blacksmith');
    expect(socketPunchCost(it, p)).toBeLessThan(before);
    upgradeFacility(p, 'altar'); upgradeFacility(p, 'altar');
    addRunes(p, ['scarab', 'scarab']);
    const g = p.gold;
    expect(synthesize(p, 'scarab', { chance: () => false })).toBe('bull');
    expect(p.runeStorage.scarab ?? 0).toBe(0);
    expect(g - p.gold).toBe(120);
  });
});

describe('잡화상 · 수집가 · 의뢰', () => {
  it('판매 가격 = 추정 가치의 50%, 누적 판매가 평판이 된다 / 재고 6칸', () => {
    const p = defaultProfile(); const rng = new Rng(29);
    const it = generateItem(rng, { rarity: 'magic' });
    const g = sell(p, it);
    expect(g).toBe(sellPrice(it));
    expect(p.vendor.soldGold).toBe(g);
    refreshStock(p, rng);
    expect(p.vendor.stock).toHaveLength(6);
  });
  it('수집가: 요청과 맞는 장비만 납품, 룬 요청은 룬 창고에서 차감', () => {
    const p = defaultProfile(); const rng = new Rng(31);
    const req: CollectorRequest = { type: 'eliteQuality', slot: 'armor' };
    p.collector = [req, { type: 'runes', rune: 'flame', count: 3 }];
    const wrong = createItem('leather_vest'); wrong.quality = 'normal';
    const right = createItem('leather_vest'); right.quality = 'elite';
    expect(requestMatches(req, wrong)).toBe(false);
    expect(fulfillRequest(p, 0, rng, wrong).ok).toBe(false);
    const r = fulfillRequest(p, 0, rng, right);
    expect(r.ok).toBe(true);
    expect(p.gold).toBeGreaterThan(0);
    expect(fulfillRequest(p, 0, rng).ok).toBe(false);
    addRunes(p, ['flame', 'flame', 'flame']);
    expect(fulfillRequest(p, 0, rng).ok).toBe(true);
    expect(p.runeStorage.flame ?? 0).toBe(0);
  });
  it('의뢰: 판 결과로 완료 판정 → 보상 후 새 의뢰, 사망은 완료되지 않음', () => {
    const p = defaultProfile(); const rng = new Rng(37);
    p.quests = [{ id: 1, type: 'extractDepth', depth: 2, done: false }, { id: 2, type: 'sealedExtract', done: false }, { id: 3, type: 'elites', count: 10, done: false }];
    const base: RunReport = { outcome: 'extract', via: 'boss', depth: 2, elites: 4, bowBoss: false, runewordWorn: false, value: 100 };
    expect(evaluateQuests(p, { ...base, outcome: 'death' })).toEqual([]);
    const done = evaluateQuests(p, base);
    expect(done.map((q) => q.id)).toEqual([1]);
    expect(evaluateQuests(p, { ...base, via: 'sealed', depth: 1, elites: 12 }).map((q) => q.id)).toEqual([2, 3]);
    const g = p.gold;
    expect(claimQuest(p, 0, rng).ok).toBe(true);
    expect(p.gold).toBeGreaterThan(g);
    expect(p.quests).toHaveLength(3);
    expect(p.quests[0].done).toBe(false);
    fillQuests(p, rng);
    expect(p.quests).toHaveLength(3);
  });
});

void createRune;
