// v0.10.0 파괴 가능한 오브젝트 (Phaser 비의존): 배치 · 등급 · 위험 오브젝트 · 드랍 굴림
import data from '../data/breakables.json';
import type { Vec } from './iso';
import type { GameMap, Room } from './mapgen';
import type { Rng } from './rng';
import { getDepth } from './data';
import { createConsumable, createRune, generateItem, rollChestTier, rollRune, type Drop } from './items';
import { createRelic } from './relic';

export type BreakTier = 'common' | 'uncommon' | 'rare';
export type HazardKind = 'cursed' | 'gas';
export interface BreakableType { id: string; name: string; biome: number; tier: BreakTier; hits: number; weight: number; canHazard?: boolean; color: string }
export interface BreakableSpawn { x: number; y: number; type: string; tier: BreakTier; hazard: HazardKind | null }

export const BREAKABLES = data;
export const BREAKABLE_TYPES = data.types as BreakableType[];
export const getBreakableType = (id: string) => {
  const t = BREAKABLE_TYPES.find((x) => x.id === id);
  if (!t) throw new Error(`unknown breakable ${id}`);
  return t;
};
const di = (depth: number) => Math.min(Math.max(depth, 1), 4) - 1;
export const biomeOf = (depth: number) => di(depth);
export const tierWeights = (depth: number) => data.tierByDepth[di(depth)] as Record<BreakTier, number>;
export const hazardChance = (depth: number) => data.hazardChanceByDepth[di(depth)];
export const perRoom = (depth: number) => data.perRoomByDepth[di(depth)] as [number, number];

/** 바이옴·등급에 맞는 종류 하나 (없으면 같은 바이옴의 다른 등급) */
export function pickType(rng: Rng, biome: number, tier: BreakTier): BreakableType {
  let pool = BREAKABLE_TYPES.filter((t) => t.biome === biome && t.tier === tier);
  if (!pool.length) pool = BREAKABLE_TYPES.filter((t) => t.biome === biome && t.tier === 'common');
  return pool[Number(rng.weighted(Object.fromEntries(pool.map((t, i) => [String(i), t.weight]))))];
}

/** 등급·위험 여부 굴림 (위험 오브젝트는 흔한 겉모습으로 위장) */
export function rollBreakable(rng: Rng, depth: number): { type: BreakableType; hazard: HazardKind | null } {
  const biome = biomeOf(depth);
  if (rng.chance(hazardChance(depth))) {
    const pool = BREAKABLE_TYPES.filter((t) => t.biome === biome && t.canHazard);
    const look = pool[rng.int(0, pool.length - 1)];
    const hz = rng.weighted({ cursed: data.hazards.cursed.weight, gas: data.hazards.gas.weight }) as HazardKind;
    return { type: look, hazard: hz };
  }
  const tier = rng.weighted(tierWeights(depth)) as BreakTier;
  return { type: pickType(rng, biome, tier), hazard: null };
}

/** 방 가장자리 칸 중 놓을 수 있는 곳: 통로 입구(문)와 그 주변 2칸은 제외 → 방 안쪽은 늘 비어 있어 동선을 막지 않는다 */
export function edgeSpots(m: GameMap, r: Room): { x: number; y: number; corner: boolean }[] {
  const ring: { x: number; y: number; ox: number; oy: number }[] = [];
  for (let x = r.x; x < r.x + r.w; x++) { ring.push({ x, y: r.y, ox: 0, oy: -1 }); ring.push({ x, y: r.y + r.h - 1, ox: 0, oy: 1 }); }
  for (let y = r.y + 1; y < r.y + r.h - 1; y++) { ring.push({ x: r.x, y, ox: -1, oy: 0 }); ring.push({ x: r.x + r.w - 1, y, ox: 1, oy: 0 }); }
  const doors = ring.filter((c) => m.isFloor(c.x + c.ox, c.y + c.oy) || (c.ox === 0 && (m.isFloor(c.x - 1, c.y + c.oy) || m.isFloor(c.x + 1, c.y + c.oy))) || (c.oy === 0 && (m.isFloor(c.x + c.ox, c.y - 1) || m.isFloor(c.x + c.ox, c.y + 1))));
  const nearDoor = (c: Vec) => doors.some((d) => Math.max(Math.abs(d.x - c.x), Math.abs(d.y - c.y)) <= 2);
  const corners = [[r.x, r.y], [r.x + r.w - 1, r.y], [r.x, r.y + r.h - 1], [r.x + r.w - 1, r.y + r.h - 1]];
  return ring
    .filter((c) => m.isFloor(c.x, c.y) && !nearDoor(c))
    .map((c) => ({ x: c.x, y: c.y, corner: corners.some(([cx, cy]) => Math.abs(cx - c.x) + Math.abs(cy - c.y) <= 2) }));
}

/**
 * 배치: 방마다 perRoomByDepth 개수, 방 가장자리(모서리 가중치 4배), 서로 minSpacing 이상,
 * 시작·출구·무너진 갱에서 startClearance 이상 떨어진 곳. 타일은 바꾸지 않는다.
 */
export function placeBreakables(m: GameMap, rng: Rng, depth: number, avoid: Vec[] = []): BreakableSpawn[] {
  const out: BreakableSpawn[] = [];
  const keep = [m.start, m.exit, ...(m.extract ? [m.extract] : []), ...avoid];
  const [lo, hi] = perRoom(depth);
  for (const r of m.rooms) {
    let spots = edgeSpots(m, r).filter((c) => keep.every((k) => Math.hypot(k.x - c.x, k.y - c.y) >= data.startClearance));
    const n = rng.int(lo, hi);
    for (let k = 0; k < n && spots.length; k++) {
      const i = Number(rng.weighted(Object.fromEntries(spots.map((s, j) => [String(j), s.corner ? 4 : 1]))));
      const s = spots[i];
      const b = rollBreakable(rng, depth);
      out.push({ x: s.x, y: s.y, type: b.type.id, tier: b.type.tier, hazard: b.hazard });
      spots = spots.filter((c) => Math.hypot(c.x - s.x, c.y - s.y) >= data.minSpacing);
    }
  }
  return out;
}

/** 드랍 결과 이름 (테스트·통계용) */
export type BreakOutcome = keyof typeof data.drops.common.outcomes | keyof typeof data.drops.uncommon.outcomes | keyof typeof data.drops.rare.outcomes;

/** 등급별 드랍: 결과 하나를 가중치로 고르고(드묾은 골드 추가), 실제 아이템을 만든다 */
export function rollBreakableDrops(rng: Rng, tier: BreakTier, depth: number, ctx: { magicFind?: number; goldFind?: number } = {}): { outcome: string; drops: Drop[] } {
  const t = data.drops[tier] as unknown as { outcomes: Record<string, number>; gold?: [number, number]; rareBonusGold?: [number, number] };
  const outcome = rng.weighted(t.outcomes);
  const goldMul = getDepth(depth).goldMul * (1 + (ctx.goldFind ?? 0) / 100);
  const gold = (r: [number, number]) => ({ type: 'gold' as const, amount: Math.max(1, Math.round(rng.int(r[0], r[1]) * goldMul)) });
  const gen = (minRarity?: 'magic' | 'rare' | 'unique') => generateItem(rng, { depth, magicFind: ctx.magicFind, minRarity, unidentified: true });
  const drops: Drop[] = [];
  switch (outcome) {
    case 'gold': drops.push(gold(t.gold!)); break;
    case 'globe': drops.push({ type: 'globe' }); break;
    case 'item': drops.push({ type: 'item', item: gen() }); break;
    case 'scroll': drops.push({ type: 'consumable', item: createConsumable('identify_scroll') }); break;
    case 'rune': drops.push({ type: 'rune', item: createRune(rollRune(rng, depth)) }); break;
    case 'magicItem': drops.push({ type: 'item', item: gen('magic') }); break;
    case 'fragment': drops.push({ type: 'fragment' }); break;
    case 'relic': drops.push({ type: 'consumable', item: createRelic(rng, depth) }); break;
    case 'rareItem': drops.push({ type: 'item', item: gen('rare') }); break;
    case 'unique': drops.push({ type: 'item', item: gen('unique') }); break;
    case 'chest': drops.push({ type: 'consumable', item: createConsumable('sealed_chest', rollChestTier(rng, depth + 1)) }); break;
    case 'greaterRune': drops.push({ type: 'rune', item: createRune(rollRune(rng, depth + 2)) }); break;
    default: break;   // nothing
  }
  if (t.rareBonusGold) drops.push(gold(t.rareBonusGold));
  return { outcome, drops };
}
