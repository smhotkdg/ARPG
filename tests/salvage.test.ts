import { mainSkillOf } from '../src/core/weapons';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import '../src/core/relic';
import { altCost, bulkApply, bulkCandidates, bulkTargets, junkPrice, makeBulkRequest, maybeJunkCart, relatedToBuild, salvage, salvagePreview, sellToCart, SALVAGE, toggleLock } from '../src/core/salvage';
import { defaultProfile, fromSaved, toSaved } from '../src/core/save';
import { createItem, generateItem } from '../src/core/items';
import { socketRune } from '../src/core/runewords';
import { punchSocket, socketPunchCost } from '../src/core/blacksmith';
import { fulfillRequest, sellPrice } from '../src/core/hideout';

describe('v0.11.0 분해 · 잠금', () => {
  it('등급별 재료: 일반·마법 → 고철, 레어 → 정제 부품, 유니크·주문 → 고대 정수 (+품질 보너스)', () => {
    const r = new Rng(1);
    expect(Object.keys(salvagePreview(createItem('pith_helmet', 'normal'))!.mats)).toEqual(['scrap']);
    expect(salvagePreview(generateItem(r, { rarity: 'rare' }))!.mats.parts).toBeTruthy();
    expect(salvagePreview(generateItem(r, { rarity: 'unique' }))!.mats.essence).toBeTruthy();
    const el = createItem('pith_helmet', 'normal'); el.quality = 'elite';
    expect(salvagePreview(el)!.mats.scrap![0]).toBe(1 + SALVAGE.qualityBonus.elite);
    expect(salvagePreview({ kind: 'rune', uid: 1, runeId: 'flame' })).toBeNull();
  });
  it('주문 장비 분해: 박힌 석판 절반 회수 + 고대 정수', () => {
    const p = defaultProfile(); const r = new Rng(2);
    const sw = createItem('rusty_machete', 'normal', 2); socketRune(sw, 'flame'); socketRune(sw, 'falcon');
    expect(sw.runeword).toBeTruthy();
    const res = salvage(p, sw, r)!;
    expect(res.runes).toHaveLength(1);
    expect(p.materials.essence).toBe(1);
    expect(Object.values(p.runeStorage).reduce((a, b) => a + b, 0)).toBe(1);
  });
  it('잠금 토글, 세이브에 저장', () => {
    const p = defaultProfile(); const it = createItem('pith_helmet', 'magic'); p.stash.add(it);
    expect(toggleLock(it)).toBe(true);
    p.materials.parts = 3;
    const q = fromSaved(JSON.parse(JSON.stringify(toSaved(p))));
    expect(q.stash.items()[0].locked).toBe(true);
    expect(q.materials.parts).toBe(3);
  });
});

describe('v0.11.0 일괄 정리', () => {
  it('조건에 맞는 창고 장비만, 잠김·주문·수집가 요청은 제외하고 이유를 센다', () => {
    const p = defaultProfile(); const r = new Rng(3);
    const junk = [createItem('pith_helmet', 'normal'), generateItem(r, { rarity: 'magic', baseId: 'leather_gloves' })];
    const locked = createItem('miners_cap', 'normal'); locked.locked = true;
    const rare = generateItem(r, { rarity: 'rare' });
    const rw = createItem('rusty_machete', 'normal', 2); socketRune(rw, 'flame'); socketRune(rw, 'falcon');
    for (const it of [...junk, locked, rare, rw]) p.stash.add(it);
    const t = bulkTargets(p, { maxRarity: 'magic', maxQuality: 'any', unrelatedOnly: false, noSocketsOnly: false });
    expect(t.targets.map((x) => x.uid).sort()).toEqual(junk.map((x) => x.uid).sort());
    expect(t.excluded['잠금']).toBe(1);
    expect(t.excluded['고대 주문·유니크']).toBe(1);
    const res = bulkApply(p, t.targets, 'sell', r);
    expect(res.gold).toBe(junk.reduce((s, x) => s + sellPrice(x), 0));
    expect(p.stash.items()).toHaveLength(3);
  });
  it('"지금 빌드와 관련 없는 것만": 반입 무기와 같은 주력 무기는 남긴다', () => {
    const p = defaultProfile();
    p.loadout.weapon = createItem('rusty_machete', 'normal');
    const same = createItem('field_machete', 'normal'); same.mainSkill = mainSkillOf(p.loadout);
    expect(relatedToBuild(p, same)).toBe(true);
    expect(relatedToBuild(p, createItem('pith_helmet', 'normal'))).toBe(false);
  });
});

describe('v0.11.0 고물상 수레 · 처분형 요청 · 재료 비용', () => {
  it('탈출 3회마다 방문, 판매가 × 웃돈으로 매입, 횟수 제한', () => {
    const p = defaultProfile(); const r = new Rng(4);
    p.stats.extracts = 2; expect(maybeJunkCart(p, r)).toBe(false);
    p.stats.extracts = 3; expect(maybeJunkCart(p, r)).toBe(true);
    const o = p.junkCart!.offers[0];
    const it = generateItem(r, { rarity: o.rarity, baseId: { weapon: 'rusty_machete', helm: 'pith_helmet', armor: 'khaki_coveralls', shield: 'leather_shield', gloves: 'leather_gloves' }[o.slot] });
    p.stash.add(it);
    expect(sellToCart(p, 0, it)).toBe(junkPrice(it));
    expect(junkPrice(it)).toBeGreaterThan(sellPrice(it));
    expect(o.left).toBe(SALVAGE.junkCart.buysPerOffer - 1);
  });
  it('처분형 요청: 맞는 장비 N개를 값 싼 순으로 자동 납품, 잠긴 것 제외', () => {
    const p = defaultProfile(); const r = new Rng(5);
    const req = { ...makeBulkRequest(r), slot: 'gloves' as const, rarity: 'magic' as const, count: 2 };
    p.collector = [req];
    const g = [0, 1, 2].map(() => generateItem(r, { rarity: 'magic', baseId: 'leather_gloves' }));
    g[0].locked = true; for (const x of g) p.stash.add(x);
    expect(bulkCandidates(p, req).map((x) => x.uid)).not.toContain(g[0].uid);
    const res = fulfillRequest(p, 0, r);
    expect(res.ok).toBe(true);
    expect(p.stash.items()).toHaveLength(1);
    expect(p.materials.scrap).toBe(SALVAGE.bulk.reward.scrap);
  });
  it('정비 작업대: 골드 대신 재료로 낼 수 있다', () => {
    const p = defaultProfile(); const it = createItem('dig_pickaxe', 'normal');
    const c = altCost('socketPunch', it)!;
    expect(punchSocket(p, it, true).ok).toBe(false);
    p.materials.scrap = c.scrap ?? 0; p.materials.parts = c.parts ?? 0;
    const g0 = p.gold;
    expect(punchSocket(p, it, true).ok).toBe(true);
    expect(p.gold).toBe(g0);
    expect(p.materials.scrap).toBe(0);
    expect(socketPunchCost(it)).toBeGreaterThan(0);
  });
});
