import { describe, expect, it } from 'vitest';
import { bfsDistances, decorationSpots, GameMap, generateBossArena, generateField } from '../src/core/mapgen';
import { resolveWalls, sweepCircle } from '../src/core/collision';
import { Rng } from '../src/core/rng';

const PLAYER_R = 0.28 * 0.85;

describe('맵 생성 — 이동 공간', () => {
  it('모든 방이 시작 방과 연결되고, 묘비를 놓아도 연결이 유지된다 (200개 시드)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const m = generateField(new Rng(seed));
      for (const r of m.rooms) for (const c of decorationSpots(m, r)) m.set(c.x, c.y, 0);
      const d = bfsDistances(m, m.start);
      for (const r of m.rooms) {
        const c = m.roomCenter(r);
        expect(d[c.y * m.width + c.x], `seed ${seed}`).toBeGreaterThanOrEqual(0);
      }
      expect(d[m.exit.y * m.width + m.exit.x]).toBeGreaterThan(0);
    }
  });

  it('통로는 최소 3칸 폭 (바닥 칸의 가로/세로 연속 폭)', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const m = generateField(new Rng(seed));
      for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
        if (!m.isFloor(x, y)) continue;
        // 가로 또는 세로 중 한 방향으로는 3칸 이상 트여 있어야 한다
        let h = 1; for (let k = 1; m.isFloor(x - k, y); k++) h++; for (let k = 1; m.isFloor(x + k, y); k++) h++;
        let v = 1; for (let k = 1; m.isFloor(x, y - k); k++) v++; for (let k = 1; m.isFloor(x, y + k); k++) v++;
        expect(Math.max(h, v), `seed ${seed} (${x},${y})`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('보스 아레나 연결', () => {
    const m = generateBossArena();
    expect(bfsDistances(m, m.start)[m.exit.y * m.width + m.exit.x]).toBeGreaterThan(0);
  });
});

describe('충돌 — 벽에 걸리지 않기', () => {
  const box = () => {
    const m = new GameMap(12, 12);
    for (let y = 1; y <= 10; y++) for (let x = 1; x <= 10; x++) m.set(x, y, 1);
    return m;
  };

  it('벽을 통과하지 않는다 (빠른 대시 포함)', () => {
    const m = box();
    const p = sweepCircle(m, 5, 5, 20, 0, PLAYER_R);
    expect(p.x).toBeLessThanOrEqual(10.5 - PLAYER_R + 1e-6);
  });

  it('벽에 비스듬히 부딪히면 벽을 따라 미끄러진다', () => {
    const m = box();
    // 오른쪽 벽에 붙은 상태에서 오른쪽-아래로 이동 → 아래로 미끄러짐
    const start = { x: 10.5 - PLAYER_R, y: 5 };
    const p = sweepCircle(m, start.x, start.y, 0.5, 0.5, PLAYER_R);
    expect(p.y).toBeGreaterThan(5.45);
    expect(p.x).toBeLessThanOrEqual(10.5 - PLAYER_R + 1e-6);
  });

  it('볼록한 모서리를 둥글게 돌아 나간다 (걸림 없음)', () => {
    // ㄱ자 통로: (1..10, 1..3) + (8..10, 1..10)
    const m = new GameMap(12, 12);
    for (let y = 1; y <= 3; y++) for (let x = 1; x <= 10; x++) m.set(x, y, 1);
    for (let y = 1; y <= 10; y++) for (let x = 8; x <= 10; x++) m.set(x, y, 1);
    // 모서리(7.5,3.5) 근처에서 오른쪽-아래로 계속 밀면 결국 아래 통로로 내려가야 한다
    let p = { x: 6, y: 3 };
    for (let i = 0; i < 60; i++) p = sweepCircle(m, p.x, p.y, 0.07, 0.07, PLAYER_R);
    expect(p.y).toBeGreaterThan(5);
    expect(m.isFloor(Math.round(p.x), Math.round(p.y))).toBe(true);
  });

  it('벽 안에 겹쳐 있으면 밖으로 밀려난다', () => {
    const m = box();
    const p = resolveWalls(m, 10.6, 5, PLAYER_R);
    expect(p.x).toBeLessThanOrEqual(10.5 - PLAYER_R + 1e-6);
  });
});
