import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import '../src/core/relic';
import { BREAKABLES, BREAKABLE_TYPES, edgeSpots, getBreakableType, hazardChance, placeBreakables, rollBreakable, rollBreakableDrops, tierWeights, type BreakTier } from '../src/core/breakables';
import { bfsDistances, decorationSpots, generateField } from '../src/core/mapgen';

const N = 100_000;
const pct = (w: Record<string, number>) => { const t = Object.values(w).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, (v / t) * 100])); };

describe('파괴 오브젝트 드랍 확률 (10만 회 ±1%)', () => {
  for (const tier of ['common', 'uncommon', 'rare'] as BreakTier[]) {
    it(`${tier}: 결과 분포가 공개 가중치와 같다`, () => {
      const r = new Rng(31 + tier.length); const c: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const o = rollBreakableDrops(r, tier, 2).outcome; c[o] = (c[o] ?? 0) + 1; }
      for (const [k, v] of Object.entries(pct(BREAKABLES.drops[tier].outcomes as Record<string, number>))) expect(Math.abs(((c[k] ?? 0) / N) * 100 - v), k).toBeLessThanOrEqual(1);
    });
  }
  it('드묾은 결과와 별개로 골드가 항상 추가, 흔함의 "nothing"은 빈손', () => {
    const r = new Rng(5);
    for (let i = 0; i < 300; i++) {
      const d = rollBreakableDrops(r, 'rare', 3); expect(d.drops.some((x) => x.type === 'gold')).toBe(true);
      const c = rollBreakableDrops(r, 'common', 1); if (c.outcome === 'nothing') expect(c.drops).toHaveLength(0); else expect(c.drops).toHaveLength(1);
    }
  });
});

describe('등급 · 위험 오브젝트 비율 (10만 회 ±1%)', () => {
  for (const depth of [1, 2, 3, 4]) {
    it(`지하 ${depth}층`, () => {
      const r = new Rng(depth * 7); let hz = 0; const tc: Record<string, number> = {}; let normal = 0; const kinds: Record<string, number> = {};
      for (let i = 0; i < N; i++) {
        const b = rollBreakable(r, depth);
        if (b.hazard) { hz++; kinds[b.hazard] = (kinds[b.hazard] ?? 0) + 1; expect(b.type.canHazard).toBe(true); expect(b.type.tier).toBe('common'); continue; }
        normal++; tc[b.type.tier] = (tc[b.type.tier] ?? 0) + 1;
        expect(b.type.biome).toBe(Math.min(depth, 4) - 1);
      }
      expect(Math.abs((hz / N) * 100 - hazardChance(depth) * 100)).toBeLessThanOrEqual(1);
      for (const [k, v] of Object.entries(pct(tierWeights(depth)))) expect(Math.abs(((tc[k] ?? 0) / normal) * 100 - v), k).toBeLessThanOrEqual(1);
      expect(Math.abs(((kinds.cursed ?? 0) / hz) * 100 - 50)).toBeLessThanOrEqual(3);
      expect(hazardChance(4)).toBeGreaterThan(hazardChance(1));   // 깊을수록 위험
    });
  }
  it('모든 바이옴에 흔함·드묾 종류와 위장 가능한 겉모습이 있다', () => {
    for (let b = 0; b < 4; b++) {
      expect(BREAKABLE_TYPES.some((t) => t.biome === b && t.tier === 'common' && t.canHazard)).toBe(true);
      expect(BREAKABLE_TYPES.some((t) => t.biome === b && t.tier === 'rare')).toBe(true);
    }
    expect(getBreakableType('gilded_jar').tier).toBe('rare');
  });
});

describe('파괴 오브젝트 배치 — 통로를 막지 않는다 (200개 시드)', () => {
  it('방 가장자리, 문 주변 제외, 시작·출구에서 떨어짐 · 벽으로 간주해도 모든 방 연결 · 통로 폭 3칸 유지', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = new Rng(seed);
      const m = generateField(r);
      for (const room of m.rooms) for (const c of decorationSpots(m, room)) m.set(c.x, c.y, 0);   // 장식까지 놓은 상태
      const depth = 1 + (seed % 4);
      const list = placeBreakables(m, r, depth);
      const [lo] = BREAKABLES.perRoomByDepth[depth - 1];
      expect(list.length, `seed ${seed}`).toBeGreaterThanOrEqual(Math.min(lo, 2) * m.rooms.length * 0.5);
      for (const b of list) {
        expect(m.isFloor(b.x, b.y)).toBe(true);
        const onEdge = m.rooms.some((room) => edgeSpots(m, room).some((c) => c.x === b.x && c.y === b.y));
        expect(onEdge, `seed ${seed} (${b.x},${b.y})`).toBe(true);
        for (const k of [m.start, m.exit, ...(m.extract ? [m.extract] : [])]) expect(Math.hypot(k.x - b.x, k.y - b.y)).toBeGreaterThanOrEqual(BREAKABLES.startClearance);
      }
      for (const b of list) m.set(b.x, b.y, 0);   // 벽으로 간주
      const d = bfsDistances(m, m.start);
      for (const room of m.rooms) { const c = m.roomCenter(room); expect(d[c.y * m.width + c.x], `seed ${seed}`).toBeGreaterThanOrEqual(0); }
      expect(d[m.exit.y * m.width + m.exit.x]).toBeGreaterThan(0);
      if (m.extract) expect(d[m.extract.y * m.width + m.extract.x]).toBeGreaterThan(0);
      if (seed <= 50) for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
        if (!m.isFloor(x, y)) continue;
        let h = 1; for (let k = 1; m.isFloor(x - k, y); k++) h++; for (let k = 1; m.isFloor(x + k, y); k++) h++;
        let v = 1; for (let k = 1; m.isFloor(x, y - k); k++) v++; for (let k = 1; m.isFloor(x, y + k); k++) v++;
        expect(Math.max(h, v), `seed ${seed} (${x},${y})`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

import { describeQuest, evaluateQuests } from '../src/core/hideout';
import { defaultProfile } from '../src/core/save';
describe('후원 재단 의뢰: 파괴 오브젝트', () => {
  it('N개 부수고 탈출 / 드문 오브젝트 열고 탈출 (사망하면 미완료)', () => {
    const p = defaultProfile();
    p.quests = [{ id: 1, type: 'breakables', count: 12, done: false }, { id: 2, type: 'rareBreakable', done: false }];
    const base = { via: 'boss' as const, depth: 1, elites: 0, bowBoss: false, runewordWorn: false, value: 0 };
    expect(evaluateQuests(p, { ...base, outcome: 'death', breakables: 30, rareOpened: 2 })).toHaveLength(0);
    expect(evaluateQuests(p, { ...base, outcome: 'extract', breakables: 11, rareOpened: 0 })).toHaveLength(0);
    const done = evaluateQuests(p, { ...base, outcome: 'extract', breakables: 12, rareOpened: 1 });
    expect(done.map((q) => q.type)).toEqual(['breakables', 'rareBreakable']);
    expect(describeQuest(p.quests[0])).toContain('파괴 오브젝트 12개');
  });
});
