// 아이템 생성 · 드랍 테이블 (Phaser 비의존 — 단위 테스트 대상)
import { AFFIXES, BASES, DROPTABLES, ECONOMY, getBase, getDepth, getRune, getUnique, RARE_NAMES, RUNES, UNIQUES } from './data';
import type { Rng } from './rng';
import type { AffixDef, DropCategory, EquipItem, Item, Rarity, RuneItem, RuneTier } from './types';

let uidCounter = 1;
export const nextUid = () => uidCounter++;
export const RARITIES: Rarity[] = ['normal', 'magic', 'rare', 'unique'];

export function createItem(baseId: string, rarity: Rarity = 'normal', sockets = 0): EquipItem {
  const base = getBase(baseId);
  return { kind: 'equip', uid: nextUid(), baseId, rarity, name: base.name, affixes: [], sockets, socketed: [] };
}
export function createRune(runeId: string): RuneItem { return { kind: 'rune', uid: nextUid(), runeId }; }

/** 등급 가중치 — 깊이별 표(depths.json). 매직 발견은 마법 이상 가중치에 곱해진다 */
export function rarityWeights(depth = 1, magicFind = 0): Record<Rarity, number> {
  const base = getDepth(depth).rarity;
  const mf = 1 + Math.max(0, magicFind) / 100;
  return { normal: base.normal, magic: base.magic * mf, rare: base.rare * mf, unique: base.unique * mf };
}
export function rollRarity(rng: Rng, depth = 1, magicFind = 0, min: Rarity = 'normal'): Rarity {
  const w = rarityWeights(depth, magicFind);
  const minIdx = RARITIES.indexOf(min);
  const entries = RARITIES.filter((_, i) => i >= minIdx).map((r) => [r, w[r]] as [Rarity, number]);
  return rng.weighted(entries);
}

/** 일반 아이템 소켓 수: chance 확률로 min~maxSockets (베이스 최대치 이내) */
export function rollSockets(rng: Rng, maxSockets: number): number {
  const s = DROPTABLES.socket;
  if (maxSockets < s.min || !rng.chance(s.chance)) return 0;
  return rng.int(s.min, maxSockets);
}

function pickAffixes(rng: Rng, baseId: string, count: number, maxPerType: number): AffixDef[] {
  const s = getBase(baseId).slot;
  const pool = AFFIXES.filter((a) => !a.slots || a.slots.includes(s));
  const chosen: AffixDef[] = [];
  const shuffled = rng.shuffle([...pool]);
  for (const a of shuffled) {
    if (chosen.length >= count) break;
    if (chosen.filter((c) => c.type === a.type).length >= maxPerType) continue;
    if (chosen.some((c) => c.stat === a.stat)) continue;
    chosen.push(a);
  }
  return chosen;
}

export interface GenOptions { rarity?: Rarity; baseId?: string; depth?: number; magicFind?: number; minRarity?: Rarity }

/** 이 깊이에서 나올 수 있는 유니크 (minDepth 이상만) */
export function uniquePool(depth = 1) {
  return UNIQUES.filter((u) => (u.minDepth ?? 1) <= depth);
}

export function generateItem(rng: Rng, opts: GenOptions = {}): EquipItem {
  const depth = opts.depth ?? 1;
  const rarity = opts.rarity ?? rollRarity(rng, depth, opts.magicFind, opts.minRarity);
  if (rarity === 'unique') {
    const u = rng.pick(uniquePool(depth));
    const it = createItem(u.base, 'unique');
    it.uniqueId = u.id; it.name = u.name;
    return it;
  }
  const base = opts.baseId ? getBase(opts.baseId) : rng.pick(BASES);
  const it = createItem(base.id, rarity);
  if (rarity === 'normal') {
    it.sockets = rollSockets(rng, Math.min(base.maxSockets, getDepth(depth).maxSockets));
    return it;
  }
  const [lo, hi] = DROPTABLES.affixCount[rarity];
  const n = rng.int(lo, hi);
  const affs = pickAffixes(rng, base.id, n, rarity === 'magic' ? 1 : 3);
  it.affixes = affs.map((a) => ({ affixId: a.id, stat: a.stat, value: rng.int(a.min, a.max) }));
  if (rarity === 'magic') {
    const pre = affs.find((a) => a.type === 'prefix'); const suf = affs.find((a) => a.type === 'suffix');
    it.name = [suf?.name, pre?.name, base.name].filter(Boolean).join(' ');
  } else {
    it.name = `${rng.pick(RARE_NAMES.first)}의 ${rng.pick(RARE_NAMES.second)}`;
  }
  return it;
}

/** 효과가 구현된 룬인가 (드랍·합성 풀 기준) */
export const runeImplemented = (id: string) => { const r = getRune(id); return r.weapon.length > 0 || r.armor.length > 0; };

/** 깊이별 룬 등급 가중치 중, 효과가 구현된 룬이 하나라도 있는 등급만 */
export function runeTierWeights(depth = 1): Partial<Record<RuneTier, number>> {
  const out: Partial<Record<RuneTier, number>> = {};
  for (const [tier, w] of Object.entries(getDepth(depth).runeTierWeights) as [RuneTier, number][]) {
    if (w > 0 && RUNES.some((r) => r.tier === tier && runeImplemented(r.id))) out[tier] = w;
  }
  return out;
}
/** 깊이에 맞는 룬 1개: 등급을 먼저 고르고, 등급 안에서 runeWeights(없으면 1)로 */
export function rollRune(rng: Rng, depth = 1): string {
  const tier = rng.weighted(runeTierWeights(depth) as Record<RuneTier, number>);
  const pool = RUNES.filter((r) => r.tier === tier && runeImplemented(r.id));
  return rng.weighted(Object.fromEntries(pool.map((r) => [r.id, DROPTABLES.runeWeights[r.id] ?? 1])));
}

export type Drop =
  | { type: 'item'; item: EquipItem }
  | { type: 'rune'; item: RuneItem }
  | { type: 'gold'; amount: number }
  | { type: 'fragment' }
  | { type: 'globe' };

export interface DropContext { magicFind?: number; goldFind?: number; depth?: number }

export function rollDrops(rng: Rng, category: DropCategory, ctx: DropContext = {}): Drop[] {
  const c = DROPTABLES.categories[category];
  const depth = ctx.depth ?? 1;
  const dc = getDepth(depth);
  const out: Drop[] = [];
  if (rng.chance(c.itemChance)) {
    for (let i = 0; i < c.itemCount; i++) {
      out.push({ type: 'item', item: generateItem(rng, { depth, magicFind: ctx.magicFind, minRarity: i === 0 ? c.minRarity : undefined }) });
    }
  }
  if (c.guaranteedRunes) for (const r of c.guaranteedRunes) out.push({ type: 'rune', item: createRune(r) });
  if (c.extraLesserRunes) for (let i = 0; i < c.extraLesserRunes; i++) out.push({ type: 'rune', item: createRune(rollRune(rng, depth)) });
  else if (rng.chance(c.runeChance)) out.push({ type: 'rune', item: createRune(rollRune(rng, depth)) });
  if (rng.chance(c.goldChance)) {
    const amount = Math.round(rng.int(c.gold[0], c.gold[1]) * (1 + (ctx.goldFind ?? 0) / 100));
    out.push({ type: 'gold', amount });
  }
  if (c.fragmentChance > 0 && rng.chance(Math.min(1, c.fragmentChance * dc.fragmentMul))) out.push({ type: 'fragment' });
  if (c.healthGlobeChance && rng.chance(c.healthGlobeChance * dc.healthGlobeMul)) out.push({ type: 'globe' });
  return out;
}

/** 아이템 표시 색 키 */
export function itemColorKey(item: Item): 'normal' | 'socket' | 'magic' | 'rare' | 'unique' | 'rune' | 'runeword' {
  if (item.kind === 'rune') return 'rune';
  if (item.runeword) return 'runeword';
  if (item.rarity === 'normal') return item.sockets > 0 ? 'socket' : 'normal';
  return item.rarity;
}

export function itemSize(item: Item) {
  if (item.kind === 'rune') return { w: 1, h: 1 };
  const b = getBase(item.baseId);
  return { w: b.w, h: b.h };
}

export function itemDisplayName(item: Item) {
  if (item.kind === 'rune') return `${RUNES.find((r) => r.id === item.runeId)!.name} 룬`;
  return item.name;
}

export const RARITY_NAMES: Record<string, string> = { normal: '일반', magic: '마법', rare: '레어', unique: '유니크', runeword: '룬워드', socket: '소켓', rune: '룬' };
export { getUnique };

// ---------- 가치 (골드 환산) ----------
export function runeValue(runeId: string) {
  const v = ECONOMY.itemValue;
  return Math.round(v.runeBase * Math.pow(v.runeGrowth, getRune(runeId).order - 1));
}
/** 아이템 추정 가치: 등급·소켓·박힌 룬·룬워드 기반 */
export function itemValue(item: Item): number {
  if (item.kind === 'rune') return runeValue(item.runeId);
  const v = ECONOMY.itemValue;
  let total = v.rarity[item.rarity] + item.sockets * v.perSocket;
  for (const r of item.socketed) total += runeValue(r);
  if (item.runeword) total += v.runewordBonus;
  return Math.round(total);
}

// ---------- 직렬화 (세이브) ----------
/** 저장용 아이템: uid 제외 (불러올 때 새 uid를 부여해 충돌 방지) */
export type StoredItem = Omit<EquipItem, 'uid'> | Omit<RuneItem, 'uid'>;
export function serializeItem(item: Item): StoredItem {
  const { uid: _uid, ...rest } = item;
  void _uid;
  return JSON.parse(JSON.stringify(rest)) as StoredItem;
}
export function deserializeItem(s: StoredItem): Item {
  const copy = JSON.parse(JSON.stringify(s)) as Item;
  copy.uid = nextUid();
  return copy;
}
