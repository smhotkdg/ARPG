// 함정 배치 (Phaser 비의존 — 단위 테스트 대상). 실제 동작은 game/Traps.ts
import trapsJson from '../data/traps.json';
import type { Vec } from './iso';
import type { GameMap } from './mapgen';
import type { Rng } from './rng';

export const TRAPS = trapsJson as unknown as {
  byDepth: { boulders: number; arrowHoles: number; floors: number }[];
  damageMul: number[];
  boulder: { warn: number; speed: number; damage: [number, number]; radius: number; period: [number, number]; minLength: number };
  arrowHole: { warn: number; period: [number, number]; damage: [number, number]; speed: number; range: number };
  floor: { warn: number; damage: [number, number]; radius: number; recover: number };
};

export type TrapDef =
  | { kind: 'boulder'; from: Vec; to: Vec }
  | { kind: 'arrowHole'; at: Vec; dir: Vec }
  | { kind: 'floor'; at: Vec };

export const trapCounts = (depth: number) => TRAPS.byDepth[Math.min(depth, TRAPS.byDepth.length) - 1];
export const trapDamageMul = (depth: number) => TRAPS.damageMul[Math.min(depth, TRAPS.damageMul.length) - 1];

/** 시작 방에서 떨어진 곳에만. 통로 직선 구간에 바위, 방 벽에 화살 구멍, 방 바닥에 꺼지는 바닥 */
export function placeTraps(m: GameMap, rng: Rng, depth: number): TrapDef[] {
  const n = trapCounts(depth);
  const out: TrapDef[] = [];
  const far = (p: Vec) => Math.hypot(p.x - m.start.x, p.y - m.start.y) > 8;
  const segs = rng.shuffle(m.corridors.filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) >= TRAPS.boulder.minLength && far(s.a) && far(s.b)));
  for (const s of segs.slice(0, n.boulders)) out.push(rng.chance(0.5) ? { kind: 'boulder', from: s.a, to: s.b } : { kind: 'boulder', from: s.b, to: s.a });
  const rooms = m.rooms.slice(1, -1);
  for (let i = 0; i < n.arrowHoles && rooms.length; i++) {
    const r = rng.pick(rooms);
    const side = rng.int(0, 3);
    const t = rng.range(0.3, 0.7);
    let at: Vec, dir: Vec;
    if (side === 0) { at = { x: r.x - 1, y: Math.round(r.y + r.h * t) }; dir = { x: 1, y: 0 }; }
    else if (side === 1) { at = { x: r.x + r.w, y: Math.round(r.y + r.h * t) }; dir = { x: -1, y: 0 }; }
    else if (side === 2) { at = { x: Math.round(r.x + r.w * t), y: r.y - 1 }; dir = { x: 0, y: 1 }; }
    else { at = { x: Math.round(r.x + r.w * t), y: r.y + r.h }; dir = { x: 0, y: -1 }; }
    if (m.isFloor(at.x, at.y) || !m.isFloor(at.x + dir.x, at.y + dir.y)) continue;   // 벽에 박혀 있고 안쪽이 바닥일 때만
    out.push({ kind: 'arrowHole', at, dir });
  }
  for (let i = 0; i < n.floors && rooms.length; i++) {
    const r = rng.pick(rooms);
    const at = { x: rng.int(r.x + 1, r.x + r.w - 2), y: rng.int(r.y + 1, r.y + r.h - 2) };
    if (m.isFloor(at.x, at.y) && far(at) && (!m.extract || Math.hypot(at.x - m.extract.x, at.y - m.extract.y) > 2)) out.push({ kind: 'floor', at });
  }
  return out;
}
