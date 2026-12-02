// 아이템 생성 · 드랍 테이블 (Phaser 비의존 — 단위 테스트 대상)
import { AFFIXES, BASES, DROPTABLES, getBase, getUnique, RARE_NAMES, RUNES, UNIQUES } from './data';
import type { Rng } from './rng';
import type { AffixDef, DropCategory, EquipItem, Item, Rarity, RuneItem } from './types';

let uidCounter = 1;
export const nextUid = () => uidCounter++;
export const RARITIES: Rarity[] = ['normal', 'magic', 'rare', 'unique'];

export function createItem(baseId: string, rarity: Rarity = 'normal', sockets = 0): EquipItem {
  const base = getBase(baseId);
  return { kind: 'equip', uid: nextUid(), baseId, rarity, name: base.name, affixes: [], sockets, socketed: [] };
}
export function createRune(runeId: string): RuneItem { return { kind: 'rune', uid: nextUid(), runeId }; }

/** 등급 가중치 (매직 발견은 마법 이상 가중치에 곱해진다) */
export function rarityWeights(empowered: boolean, magicFind = 0): Record<Rarity, number> {
  const base = empowered ? DROPTABLES.rarityEmpowered : DROPTABLES.rarity;
  const mf = 1 + Math.max(0, magicFind) / 100;
  return { normal: base.normal, magic: base.magic * mf, rare: base.rare * mf, unique: base.unique * mf };
}
export function rollRarity(rng: Rng, empowered = false, magicFind = 0, min: Rarity = 'normal'): Rarity {
  const w = rarityWeights(empowered, magicFind);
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

export interface GenOptions { rarity?: Rarity; baseId?: string; empowered?: boolean; magicFind?: number; minRarity?: Rarity }

export function generateItem(rng: Rng, opts: GenOptions = {}): EquipItem {
  const rarity = opts.rarity ?? rollRarity(rng, opts.empowered, opts.magicFind, opts.minRarity);
  if (rarity === 'unique') {
    const u = rng.pick(UNIQUES);
    const it = createItem(u.base, 'unique');
    it.uniqueId = u.id; it.name = u.name;
    return it;
  }
  const base = opts.baseId ? getBase(opts.baseId) : rng.pick(BASES);
  const it = createItem(base.id, rarity);
  if (rarity === 'normal') {
    it.sockets = rollSockets(rng, base.maxSockets);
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

export function rollRune(rng: Rng): string {
  return rng.weighted(DROPTABLES.runeWeights);
}

export type Drop =
  | { type: 'item'; item: EquipItem }
  | { type: 'rune'; item: RuneItem }
  | { type: 'gold'; amount: number }
  | { type: 'fragment' }
  | { type: 'globe' };

export interface DropContext { magicFind?: number; goldFind?: number; empowered?: boolean }

export function rollDrops(rng: Rng, category: DropCategory, ctx: DropContext = {}): Drop[] {
  const c = DROPTABLES.categories[category];
  const out: Drop[] = [];
  if (rng.chance(c.itemChance)) {
    for (let i = 0; i < c.itemCount; i++) {
      out.push({ type: 'item', item: generateItem(rng, { empowered: ctx.empowered, magicFind: ctx.magicFind, minRarity: i === 0 ? c.minRarity : undefined }) });
    }
  }
  if (c.guaranteedRunes) for (const r of c.guaranteedRunes) out.push({ type: 'rune', item: createRune(r) });
  if (c.extraLesserRunes) for (let i = 0; i < c.extraLesserRunes; i++) out.push({ type: 'rune', item: createRune(rollRune(rng)) });
  else if (rng.chance(c.runeChance)) out.push({ type: 'rune', item: createRune(rollRune(rng)) });
  if (rng.chance(c.goldChance)) {
    const amount = Math.round(rng.int(c.gold[0], c.gold[1]) * (1 + (ctx.goldFind ?? 0) / 100));
    out.push({ type: 'gold', amount });
  }
  if (c.fragmentChance > 0 && rng.chance(c.fragmentChance)) out.push({ type: 'fragment' });
  if (c.healthGlobeChance && rng.chance(c.healthGlobeChance)) out.push({ type: 'globe' });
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
