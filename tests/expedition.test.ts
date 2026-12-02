import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import '../src/core/relic';
import {
  appraiseRelic, blackMarketPrice, canDonate, civWeights, createRelic, donate, expectedValue, finalAuthentic, MUSEUM, museumEffect, museumTier,
  relicProps, RELIC, revealed, rollRelicProps, sellRelic,
} from '../src/core/relic';
import { defaultProfile } from '../src/core/save';
import { createItem, itemDisplayName, itemSize, rollDrops } from '../src/core/items';
import { generateField, bfsDistances } from '../src/core/mapgen';
import { placeTraps, trapCounts } from '../src/core/traps';
import { STAT_LABELS } from '../src/core/stats';

const N = 100_000;
const norm = (w: Record<string, number>) => { const t = Object.values(w).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, (v / t) * 100])); };

describe('진품 감정 확률 분포 (10만 회 ±1%)', () => {
  for (const depth of [1, 2, 4]) {
    it(`지하 ${depth}층: 문명 분포`, () => {
      const r = new Rng(100 + depth); const c: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const p = rollRelicProps(r, depth); c[p.civ] = (c[p.civ] ?? 0) + 1; }
      for (const [k, v] of Object.entries(norm(civWeights(depth)))) expect(Math.abs(((c[k] ?? 0) / N) * 100 - v), k).toBeLessThanOrEqual(1);
    });
  }
  it('문명별 등급, 등급별 진품률, 진품 중 전설 확률', () => {
    const r = new Rng(7);
    const civ: Record<string, Record<string, number>> = {}; const auth: Record<string, [number, number]> = {}; const jp: Record<string, [number, number]> = {};
    for (let i = 0; i < N * 3; i++) {
      const p = rollRelicProps(r, 4);
      civ[p.civ] ??= {}; civ[p.civ][p.grade] = (civ[p.civ][p.grade] ?? 0) + 1;
      auth[p.grade] ??= [0, 0]; auth[p.grade][1]++; if (p.authentic) auth[p.grade][0]++;
      if (p.authentic) { jp[p.grade] ??= [0, 0]; jp[p.grade][1]++; if (p.jackpot) jp[p.grade][0]++; }
    }
    for (const [cv, w] of Object.entries(RELIC.gradeByCiv)) {
      const tot = Object.values(civ[cv]).reduce((a, b) => a + b, 0);
      for (const [g, v] of Object.entries(norm(w))) expect(Math.abs((civ[cv][g] / tot) * 100 - v), `${cv}.${g}`).toBeLessThanOrEqual(1);
    }
    for (const [g, a] of Object.entries(RELIC.authenticByGrade)) expect(Math.abs((auth[g][0] / auth[g][1]) * 100 - a * 100), g).toBeLessThanOrEqual(1);
    for (const [g, a] of Object.entries(RELIC.jackpotIfAuthentic)) expect(Math.abs((jp[g][0] / jp[g][1]) * 100 - a * 100), g).toBeLessThanOrEqual(1.5);
  });
});

describe('진품 감정 단계', () => {
  it('같은 유물은 항상 같은 속성 (시드), 단계마다 정보가 더 드러난다', () => {
    const r = new Rng(3);
    const it = createRelic(r, 3);
    expect(relicProps(it)).toEqual(relicProps(JSON.parse(JSON.stringify(it))));
    expect(revealed(it).civ).toBeNull();
    const p = defaultProfile(); p.gold = 1e6;
    expect(appraiseRelic(p, it, r).ok).toBe(true); expect(revealed(it).civ).toBe(relicProps(it).civ); expect(revealed(it).grade).toBeNull();
    expect(appraiseRelic(p, it, r).ok).toBe(true); expect(revealed(it).grade).toBe(relicProps(it).grade); expect(revealed(it).authenticChance).toBeGreaterThan(0);
    expect(appraiseRelic(p, it, r).ok).toBe(true); expect(revealed(it).authentic).toBe(relicProps(it).authentic);
    expect(appraiseRelic(p, it, r).ok).toBe(false);
    expect(p.gold).toBe(1e6 - RELIC.stageCost.reduce((a, b) => a + b, 0));
  });
  it('암시장 매입가 = 드러난 정보 기준 기대 가치 × 단계 비율, 최종 가품은 헐값', () => {
    const r = new Rng(5);
    for (let k = 0; k < 200; k++) {
      const it = createRelic(r, 2);
      const p = defaultProfile(); p.gold = 1e6;
      for (let s = 0; s <= 3; s++) {
        expect(blackMarketPrice(it)).toBe(Math.max(1, Math.round(expectedValue(it) * RELIC.blackMarketPct[s])));
        if (s < 3) appraiseRelic(p, it, r);
      }
      if (!relicProps(it).authentic) expect(sellRelic(p, it)).toBe(RELIC.fakeValue);
    }
  });
  it('미확인 유물은 1×1~2×2, 이름이 단계에 따라 바뀐다, 깊을수록 자주 떨어진다', () => {
    const r = new Rng(9);
    const sizes = new Set<number>();
    for (let i = 0; i < 200; i++) { const it = createRelic(r, 1); sizes.add(itemSize(it).w); }
    expect([...sizes].sort()).toEqual([1, 2]);
    expect(itemDisplayName(createRelic(r, 1))).toBe('미확인 유물');
    const count = (d: number) => { let n = 0; const q = new Rng(11); for (let i = 0; i < 20000; i++) if (rollDrops(q, 'elite', { depth: d }).some((x) => x.type === 'consumable' && x.item.cid === 'relic')) n++; return n; };
    expect(count(3)).toBeGreaterThan(count(1));
  });
});

describe('박물관', () => {
  it('진품만 기증 가능, 기증하면 명성 상승 + 단계 효과(의뢰 보상·재고·전시 칸), 돌려받을 수 없다', () => {
    const r = new Rng(21); const p = defaultProfile(); p.gold = 1e7;
    let auth = null as ReturnType<typeof createRelic> | null; let fake = null as ReturnType<typeof createRelic> | null;
    while (!auth || !fake) {
      const it = createRelic(r, 4);
      expect(canDonate(it)).not.toBeNull();
      for (let s = 0; s < 3; s++) appraiseRelic(p, it, r);
      if (finalAuthentic(it)) auth ??= it; else fake ??= it;
    }
    expect(canDonate(fake)).not.toBeNull();
    expect(canDonate(auth)).toBeNull();
    expect(museumTier(p)).toBe(0);
    const d = donate(p, auth, '진품');
    expect(d.fame).toBeGreaterThan(0);
    expect(p.museum.donations).toHaveLength(1);
    while (museumTier(p) < 2) donate(p, createItem('rusty_machete'), '마체테');
    expect(museumEffect(p, 'questRewardMul')).toBe(MUSEUM.questRewardMul[2]);
    expect(museumEffect(p, 'displaySlots')).toBe(MUSEUM.displaySlots[2]);
  });
});

describe('함정 배치', () => {
  it('바위는 통로 직선 위, 화살 구멍은 벽 안(안쪽이 바닥), 꺼지는 바닥은 바닥 — 시작 지점 근처 없음, 타일을 바꾸지 않아 연결성 유지', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = new Rng(seed);
      const m = generateField(r);
      const before = Array.from(m.tiles);
      const defs = placeTraps(m, r, 1 + (seed % 4));
      expect(Array.from(m.tiles)).toEqual(before);
      const c = trapCounts(1 + (seed % 4));
      expect(defs.filter((d) => d.kind === 'boulder').length).toBeLessThanOrEqual(c.boulders);
      for (const d of defs) {
        if (d.kind === 'arrowHole') { expect(m.isFloor(d.at.x, d.at.y)).toBe(false); expect(m.isFloor(d.at.x + d.dir.x, d.at.y + d.dir.y)).toBe(true); }
        if (d.kind === 'floor') { expect(m.isFloor(d.at.x, d.at.y)).toBe(true); expect(Math.hypot(d.at.x - m.start.x, d.at.y - m.start.y)).toBeGreaterThan(8); }
        if (d.kind === 'boulder') for (let t = 0; t <= 1; t += 0.1) expect(m.walkable(d.from.x + (d.to.x - d.from.x) * t, d.from.y + (d.to.y - d.from.y) * t)).toBe(true);
      }
      const dist = bfsDistances(m, m.start);
      for (const room of m.rooms) { const cc = m.roomCenter(room); expect(dist[cc.y * m.width + cc.x]).toBeGreaterThanOrEqual(0); }
    }
  });
  it('랜턴 스탯 표시 문구', () => { expect(STAT_LABELS.lanternSlow(2)).toContain('랜턴'); });
});
