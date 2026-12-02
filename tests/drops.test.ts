import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { generateItem, maxSocketsFor, rollDrops, rollRarity, rollSockets } from '../src/core/items';
import { DROPTABLES, getBase, getDepth } from '../src/core/data';
import type { Rarity } from '../src/core/types';

const N = 100_000;

describe('드랍 확률', () => {
  it('등급 비율이 설정값 ±1% 이내 (10만 회)', () => {
    const rng = new Rng(12345);
    const counts: Record<Rarity, number> = { normal: 0, magic: 0, rare: 0, unique: 0 };
    for (let i = 0; i < N; i++) counts[rollRarity(rng)]++;
    for (const r of Object.keys(counts) as Rarity[]) {
      const pct = (counts[r] / N) * 100;
      expect(Math.abs(pct - getDepth(1).rarity[r])).toBeLessThanOrEqual(1);
    }
  });

  it('깊이 2~5 등급 비율도 깊이별 표 ±1% 이내', () => {
    for (const depth of [2, 3, 4, 5]) {
      const rng = new Rng(777 + depth);
      const counts: Record<Rarity, number> = { normal: 0, magic: 0, rare: 0, unique: 0 };
      for (let i = 0; i < N; i++) counts[rollRarity(rng, depth)]++;
      for (const r of Object.keys(counts) as Rarity[]) {
        expect(Math.abs((counts[r] / N) * 100 - getDepth(depth).rarity[r])).toBeLessThanOrEqual(1);
      }
    }
  });

  it('generateItem 경유 등급 분포도 ±1% 이내', () => {
    const rng = new Rng(99);
    const counts: Record<Rarity, number> = { normal: 0, magic: 0, rare: 0, unique: 0 };
    for (let i = 0; i < N; i++) counts[generateItem(rng).rarity]++;
    for (const r of Object.keys(counts) as Rarity[]) {
      expect(Math.abs((counts[r] / N) * 100 - getDepth(1).rarity[r])).toBeLessThanOrEqual(1);
    }
  });

  it('매직 발견은 마법 이상 확률을 올린다', () => {
    const a = new Rng(5), b = new Rng(5);
    let base = 0, mf = 0;
    for (let i = 0; i < 20000; i++) { if (rollRarity(a) !== 'normal') base++; if (rollRarity(b, 1, 100) !== 'normal') mf++; }
    expect(mf).toBeGreaterThan(base * 1.3);
  });

  it('소켓: 일반 아이템만, 15% ±1%, 2~최대치', () => {
    const rng = new Rng(4242);
    let socketed = 0;
    for (let i = 0; i < N; i++) {
      const s = rollSockets(rng, 5);
      if (s > 0) { socketed++; expect(s).toBeGreaterThanOrEqual(2); expect(s).toBeLessThanOrEqual(5); }
    }
    expect(Math.abs((socketed / N) * 100 - DROPTABLES.socket.chance * 100)).toBeLessThanOrEqual(1);
    for (let i = 0; i < 5000; i++) {
      const it = generateItem(rng);
      if (it.rarity !== 'normal') expect(it.sockets).toBe(0);
      else expect(it.sockets).toBeLessThanOrEqual(Math.min(maxSocketsFor(it), getDepth(1).maxSockets));
    }
  });

  it('마법 1~2옵션, 레어 3~6옵션, 같은 스탯 중복 없음', () => {
    const rng = new Rng(8);
    for (let i = 0; i < 3000; i++) {
      const m = generateItem(rng, { rarity: 'magic' });
      expect(m.affixes.length).toBeGreaterThanOrEqual(1); expect(m.affixes.length).toBeLessThanOrEqual(2);
      const r = generateItem(rng, { rarity: 'rare' });
      expect(r.affixes.length).toBeGreaterThanOrEqual(3); expect(r.affixes.length).toBeLessThanOrEqual(6);
      expect(new Set(r.affixes.map((a) => a.stat)).size).toBe(r.affixes.length);
    }
  });

  it('룬 드랍: 일반 1.2%, 정예 8% (±0.5%p), 고블린/보스 100%', () => {
    const rng = new Rng(31337);
    const rate = (cat: 'normal' | 'elite') => {
      let n = 0;
      for (let i = 0; i < N; i++) if (rollDrops(rng, cat).some((d) => d.type === 'rune')) n++;
      return (n / N) * 100;
    };
    expect(Math.abs(rate('normal') - 1.2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(rate('elite') - 8)).toBeLessThanOrEqual(0.5);
    for (let i = 0; i < 200; i++) expect(rollDrops(rng, 'goblin').some((d) => d.type === 'rune')).toBe(true);
    for (let i = 0; i < 200; i++) {
      const runes = rollDrops(rng, 'boss').filter((d) => d.type === 'rune').map((d) => (d.type === 'rune' ? d.item.runeId : ''));
      expect(runes).toContain('moon');
      expect(runes.length).toBe(2);
    }
  });
});
