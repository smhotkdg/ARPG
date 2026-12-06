// v0.18.0 발굴 (Phaser 비의존): 흔적 배치(층별 개수를 구역에 나눔)·숨김, 타이밍 미니게임 판정, 성공 수별 보상 굴림, 무너짐, 소음 반경.
import { RC, type DigCfg } from './rightClick';
import { getDepth } from './data';
import { createConsumable, createRune, generateItem, rollChestTier, rollRune, type Drop } from './items';
import { createRelic } from './relic';
import type { GameMap } from './mapgen';
import type { Rng } from './rng';
import type { Vec } from './iso';

export const DIG: DigCfg = RC.dig;

export interface DigSite { x: number; y: number; hidden: boolean }

/** 층 하나의 발굴 흔적 개수(범위 안)를 필드 구역 zones곳에 나눈다 */
export function digPlanForFloor(rng: Rng, depth: number, zones = 3, cfg: DigCfg = DIG): number[] {
  const rows = cfg.perFloorByDepth; const [lo, hi] = rows[Math.min(depth, rows.length) - 1];
  const total = rng.int(lo, hi);
  const plan = new Array(zones).fill(0);
  for (let i = 0; i < total; i++) plan[rng.int(0, zones - 1)]++;
  return plan;
}

/** 흔적 자리: 방 안 바닥(주변 1칸도 바닥), 시작·출구·무너진 갱에서 startClearance 이상, 서로 minSpacing 이상. 숨김은 hiddenChance */
export function placeDigSites(m: GameMap, rng: Rng, count: number, avoid: Vec[] = [], cfg: DigCfg = DIG): DigSite[] {
  const keep = [m.start, m.exit, ...(m.extract ? [m.extract] : []), ...avoid];
  const cands: Vec[] = [];
  for (const r of m.rooms) for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
    if (!m.walkableR(x, y, 0.9)) continue;
    if (keep.some((k) => Math.hypot(k.x - x, k.y - y) < cfg.startClearance)) continue;
    cands.push({ x, y });
  }
  const out: DigSite[] = [];
  for (let k = 0; k < count && cands.length; k++) {
    const pool = cands.filter((c) => out.every((o) => Math.hypot(o.x - c.x, o.y - c.y) >= cfg.minSpacing));
    if (!pool.length) break;
    const c = pool[rng.int(0, pool.length - 1)];
    out.push({ x: c.x, y: c.y, hidden: rng.chance(cfg.hiddenChance) });
  }
  return out;
}

// ---------- 타이밍 미니게임 ----------
export interface NeedleZone { start: number; width: number }
/** 회차(0부터)의 좋은 구간: 시작 각도는 zoneStartMin~Max에서, 폭은 zoneDeg[회차] × 보조·곡괭이·장비 배율 */
export function needleZone(rng: Rng, round: number, o: { assist?: boolean; pickaxe?: boolean; luckPct?: number } = {}, cfg: DigCfg = DIG): NeedleZone {
  let w = cfg.zoneDeg[Math.min(round, cfg.zoneDeg.length - 1)];
  if (o.assist) w *= cfg.assistMul;
  if (o.pickaxe) w *= cfg.pickaxeZoneMul;
  if (o.luckPct) w *= 1 + o.luckPct / 100;
  w = Math.min(300, w);
  const start = rng.range(cfg.zoneStartMin, Math.max(cfg.zoneStartMin, cfg.zoneStartMax - w));
  return { start, width: w };
}
/** 바늘 각도(도, 0 = 12시 방향에서 시계 방향). 한 바퀴(needleSec)를 넘기면 null = 실패 */
export function needleAngle(t: number, cfg: DigCfg = DIG): number | null {
  if (t < 0 || t > cfg.needleSec) return null;
  return (t / cfg.needleSec) * 360;
}
/** 뗀 순간 바늘이 좋은 구간 안인가 */
export function needleHit(angle: number | null, z: NeedleZone) {
  return angle !== null && angle >= z.start - 1e-9 && angle <= z.start + z.width + 1e-9;
}

// ---------- 보상 ----------
/** 성공 수 → 결과 이름 (0이면 무너짐: 'scarabs' | 'cave_in') */
export function rollDigOutcome(rng: Rng, successes: number, depth: number, cfg: DigCfg = DIG): string {
  if (successes <= 0) {
    const ch = cfg.scarabChance[Math.min(depth, cfg.scarabChance.length) - 1];
    return rng.chance(ch) ? 'scarabs' : 'cave_in';
  }
  const t = cfg.rewards[String(Math.min(3, successes))];
  return rng.weighted(t.outcomes);
}
/** 결과 → 실제 드랍 (바닥에 떨어진다 — 줍기 규칙 그대로) */
export function digDrops(rng: Rng, successes: number, outcome: string, depth: number, ctx: { magicFind?: number; goldFind?: number } = {}, cfg: DigCfg = DIG): Drop[] {
  if (successes <= 0) return [];
  const t = cfg.rewards[String(Math.min(3, successes))];
  const goldMul = getDepth(depth).goldMul * (1 + (ctx.goldFind ?? 0) / 100);
  const gold = (r: [number, number]) => ({ type: 'gold' as const, amount: Math.max(1, Math.round(rng.int(r[0], r[1]) * goldMul)) });
  const gen = (minRarity?: 'magic' | 'rare' | 'unique') => generateItem(rng, { depth, magicFind: ctx.magicFind, minRarity, unidentified: true });
  const out: Drop[] = [];
  switch (outcome) {
    case 'gold': out.push(gold(t.gold)); break;
    case 'fragment': out.push({ type: 'fragment' }); break;
    case 'rune': out.push({ type: 'rune', item: createRune(rollRune(rng, depth)) }); break;
    case 'relic': out.push({ type: 'consumable', item: createRelic(rng, depth) }); break;
    case 'magicItem': out.push({ type: 'item', item: gen('magic') }); break;
    case 'rareItem': out.push({ type: 'item', item: gen('rare') }); break;
    case 'greaterRune': out.push({ type: 'rune', item: createRune(rollRune(rng, depth + 2)) }); break;
    case 'relicPair': out.push({ type: 'consumable', item: createRelic(rng, depth + 1) }, { type: 'consumable', item: createRelic(rng, depth + 1) }); break;
    case 'jackpot': {
      const j = cfg.jackpot;
      out.push(gold(j.gold));
      if (j.unique) out.push({ type: 'item', item: gen('unique') });
      out.push({ type: 'consumable', item: createConsumable('sealed_chest', Math.max(j.chestTier, rollChestTier(rng, depth + 1))) });
      break;
    }
    default: break;
  }
  out.push(gold(t.bonusGold));
  return out;
}
/** 결과 이름 → 화면 문구 */
export const DIG_OUTCOME_TEXT: Record<string, string> = {
  gold: '골드 주머니', fragment: '해독 노트', rune: '고대 석판', relic: '미확인 유물', magicItem: '묻힌 장비',
  rareItem: '희귀한 장비', greaterRune: '상급 석판', relicPair: '유물 두 점', jackpot: '잭팟 — 원정대의 은닉처!', scarabs: '무너짐 — 스카라베 떼!', cave_in: '무너짐!',
};

/** 소음: 파는 곳에서 noiseRadius 안의 (살아 있는, 오브젝트가 아닌) 몬스터 */
export function digNoiseTargets<T extends { x: number; y: number; dead?: boolean; breakable?: unknown }>(monsters: T[], at: Vec, r = DIG.noiseRadius): T[] {
  return monsters.filter((m) => !m.dead && !m.breakable && Math.hypot(m.x - at.x, m.y - at.y) <= r);
}
