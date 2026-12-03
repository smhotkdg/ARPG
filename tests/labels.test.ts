import { describe, expect, it } from 'vitest';
import { buildPiles, layoutLabels, spreadDrops, type LabelInput } from '../src/core/labelLayout';
import { socketDiameter, socketPositions } from '../src/core/socketLayout';
import { tileToScreen } from '../src/core/iso';
import { Rng } from '../src/core/rng';

const mk = (id: number, tx: number, ty: number, rank = 1, notable = false, w = 90): LabelInput => { const s = tileToScreen(tx, ty); return { id, tx, ty, sx: s.x, sy: s.y, w, h: 17, rank, notable }; };
const noOverlap = (ls: { x: number; y: number; w: number; h: number }[]) => {
  for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
    const a = ls[i], b = ls[j];
    if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return false;
  }
  return true;
};

describe('v0.13.0 바닥 라벨 배치 (순수 함수)', () => {
  it('더미: 0.6타일 안은 한 더미 (이어지면 같은 더미), 더미 id = 가장 작은 아이템 id', () => {
    const piles = buildPiles([mk(5, 0, 0), mk(3, 0.5, 0), mk(9, 1.0, 0), mk(2, 4, 4)]);
    expect(piles.map((p) => [p.id, p.members])).toEqual([[2, [2]], [3, [3, 5, 9]]]);
  });
  it('같은 입력이면 항상 같은 출력 (입력 순서가 바뀌어도)', () => {
    const r = new Rng(1);
    const items = Array.from({ length: 20 }, (_, i) => mk(i + 1, r.range(0, 6), r.range(0, 6), r.int(0, 8), r.chance(0.4)));
    const a = layoutLabels(items, { showAll: true, revealed: null });
    const b = layoutLabels([...items].reverse(), { showAll: true, revealed: null });
    expect(b).toEqual(a);
  });
  it('hover는 입력이 아니다: 공개 더미가 같으면 커서가 어디 있든 같은 배치', () => {
    const items = [mk(1, 0, 0, 1), mk(2, 0.2, 0.1, 4), mk(3, 0.1, 0.3, 1)];
    const a = layoutLabels(items, { showAll: false, revealed: 1 });
    expect(layoutLabels(items, { showAll: false, revealed: 1 })).toEqual(a);
    expect(a.labels.map((l) => l.id)).toEqual([1, 2, 3]);
    // 공개 전: 희귀(notable)만
    const hidden = layoutLabels([mk(1, 0, 0, 1), mk(2, 0.2, 0.1, 6, true)], { showAll: false, revealed: null });
    expect(hidden.labels.map((l) => l.id)).toEqual([2]);
  });
  it('더미 안은 등급 높은 순으로 위에서부터 (첫 줄이 더미에 가장 가까움)', () => {
    const res = layoutLabels([mk(1, 0, 0, 1), mk(2, 0.1, 0, 8), mk(3, 0.2, 0, 4)], { showAll: true, revealed: null });
    const y = Object.fromEntries(res.labels.map((l) => [l.id, l.y]));
    expect(y[2]).toBeGreaterThan(y[3]); expect(y[3]).toBeGreaterThan(y[1]);
  });
  it('4개 이상 더미는 접힌 라벨 하나, 공개하면 펼침', () => {
    const items = [1, 2, 3, 4, 5].map((i) => mk(i, i * 0.1, 0, i === 3 ? 6 : 1, i === 3));
    const c = layoutLabels(items, { showAll: false, revealed: null });
    expect(c.collapsed).toHaveLength(1); expect(c.collapsed[0]).toMatchObject({ count: 5, notable: 1 }); expect(c.labels).toHaveLength(0);
    const o = layoutLabels(items, { showAll: false, revealed: 1 });
    expect(o.collapsed).toHaveLength(0); expect(o.labels).toHaveLength(5);
  });
  it('라벨끼리 겹치지 않음 — 무작위 배치 100번 + 30개 더미', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = new Rng(seed);
      const items = Array.from({ length: r.int(5, 40) }, (_, i) => mk(i + 1, r.range(0, 5), r.range(0, 5), r.int(0, 8), r.chance(0.3), r.int(50, 160)));
      const res = layoutLabels(items, { showAll: true, revealed: null });
      expect(noOverlap([...res.labels, ...res.collapsed]), `seed ${seed}`).toBe(true);
    }
    const big = Array.from({ length: 30 }, (_, i) => mk(i + 1, (i % 5) * 0.08, Math.floor(i / 5) * 0.08, i % 7, false, 120));
    const res = layoutLabels(big, { showAll: true, revealed: null });
    expect(res.labels).toHaveLength(30); expect(noOverlap(res.labels)).toBe(true);
  });
  it('화면 밖 라벨은 안으로 끌어온다', () => {
    const res = layoutLabels([mk(1, 0, 0, 1, true)], { showAll: false, revealed: null, viewport: { x: -20, y: -5, w: 400, h: 300 } });
    expect(res.labels[0].y).toBeGreaterThanOrEqual(-5);
  });
  it('드랍 분산: 서로 0.45타일 이상, 이동 가능한 곳만', () => {
    const spots = spreadDrops(5, 5, 12, [{ x: 5, y: 5 }], (x, y) => x > 3 && x < 7 && y > 3 && y < 7);
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) expect(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y)).toBeGreaterThanOrEqual(0.45 - 1e-9);
    for (const s of spots) { expect(s.x > 3 && s.x < 7 && s.y > 3 && s.y < 7).toBe(true); expect(Math.hypot(s.x - 5, s.y - 5)).toBeGreaterThanOrEqual(0.45 - 1e-9); }
  });
});

describe('v0.13.0 각인 홈 배치', () => {
  it('모든 아이템 크기 × 홈 수: 아이콘 안에 들어가고 서로 겹치지 않음', () => {
    for (const [w, h] of [[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [1, 4], [2, 4]]) {
      const maxN = w === 1 ? Math.min(h, 4) : Math.min(6, w * h);
      for (let n = 1; n <= maxN; n++) {
        const pos = socketPositions(w, h, n); const d = socketDiameter(w, h, n);
        expect(pos, `${w}x${h} n${n}`).toHaveLength(n);
        for (const p of pos) { expect(p.x - d / 2).toBeGreaterThanOrEqual(-1e-9); expect(p.x + d / 2).toBeLessThanOrEqual(w + 1e-9); expect(p.y - d / 2).toBeGreaterThanOrEqual(-1e-9); expect(p.y + d / 2).toBeLessThanOrEqual(h + 1e-9); }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y), `${w}x${h} n${n}`).toBeGreaterThanOrEqual(d);
      }
    }
  });
  it('디아블로 2 배치: 4=2×2, 5=2-1-2, 6=2×3 (2칸 너비) · 세로 아이템은 세로 줄', () => {
    expect(new Set(socketPositions(2, 3, 4).map((p) => p.x)).size).toBe(2);
    expect(socketPositions(2, 3, 5)[2]).toMatchObject({ x: 1 });
    expect(new Set(socketPositions(1, 3, 3).map((p) => p.x)).size).toBe(1);
  });
});
