// 아이템 생성 · 드랍 테이블 (Phaser 비의존 — 단위 테스트 대상)
import gambleJson from '../data/gamble.json';
import { AFFIXES, BASES, CARDS, DROPTABLES, ECONOMY, HIDEOUT, getBase, getDepth, getQuality, getRune, getSkill, getUnique, QUALITIES, RARE_NAMES, RUNES, SKILL_MOD, UNIQUES } from './data';
import { rollMainSkill } from './weapons';
import { Rng } from './rng';
import type { AffixDef, ConsumableId, ConsumableItem, DropCategory, EquipItem, Item, Quality, Rarity, RuneItem, RuneTier } from './types';

let uidCounter = 1;
export const nextUid = () => uidCounter++;
export const RARITIES: Rarity[] = ['normal', 'magic', 'rare', 'unique'];

export function createItem(baseId: string, rarity: Rarity = 'normal', sockets = 0): EquipItem {
  const base = getBase(baseId);
  return { kind: 'equip', uid: nextUid(), baseId, rarity, name: base.name, affixes: [], sockets, socketed: [] };
}
export function createRune(runeId: string): RuneItem { return { kind: 'rune', uid: nextUid(), runeId }; }
export function createConsumable(cid: ConsumableId, tier?: number): ConsumableItem { return { kind: 'consumable', uid: nextUid(), cid, ...(tier ? { tier } : {}) }; }

/** 등급 가중치 — 깊이별 표(depths.json). 매직 발견은 마법 이상, 유니크 발견은 유니크 가중치에 곱해진다 */
export function rarityWeights(depth = 1, magicFind = 0, uniqueFind = 0): Record<Rarity, number> {
  const base = getDepth(depth).rarity;
  const mf = 1 + Math.max(0, magicFind) / 100;
  const uf = 1 + Math.max(0, uniqueFind) / 100;
  return { normal: base.normal, magic: base.magic * mf, rare: base.rare * mf, unique: base.unique * mf * uf };
}
export function rollRarity(rng: Rng, depth = 1, magicFind = 0, min: Rarity = 'normal', uniqueFind = 0): Rarity {
  const w = rarityWeights(depth, magicFind, uniqueFind);
  const minIdx = RARITIES.indexOf(min);
  const entries = RARITIES.filter((_, i) => i >= minIdx).map((r) => [r, w[r]] as [Rarity, number]);
  return rng.weighted(entries);
}

/** 일반 아이템 각인 홈 수: chance 확률로 min~maxSockets (베이스 최대치 이내) */
export function rollSockets(rng: Rng, maxSockets: number): number {
  const s = DROPTABLES.socket;
  if (maxSockets < s.min || !rng.chance(s.chance)) return 0;
  return rng.int(s.min, maxSockets);
}

function pickAffixes(rng: Rng, baseId: string, count: number, maxPerType: number): AffixDef[] {
  const s = getBase(baseId).slot;
  const pool = AFFIXES.filter((a) => !a.slots || a.slots.includes(s));
  // 같은 스탯 중복 금지·접두/접미 상한 때문에 한 번의 섞기로 count를 못 채울 수 있다 → 몇 번 다시 섞어 가장 많이 채운 결과
  let best: AffixDef[] = [];
  for (let attempt = 0; attempt < 8 && best.length < count; attempt++) {
    const chosen: AffixDef[] = [];
    for (const a of rng.shuffle([...pool])) {
      if (chosen.length >= count) break;
      if (chosen.filter((c) => c.type === a.type).length >= maxPerType) continue;
      if (chosen.some((c) => c.stat === a.stat)) continue;
      chosen.push(a);
    }
    if (chosen.length > best.length) best = chosen;
  }
  return best;
}

export interface GenOptions {
  rarity?: Rarity; baseId?: string; depth?: number; magicFind?: number; uniqueFind?: number; minRarity?: Rarity; quality?: Quality; smartSkills?: string[];
  /** 레어를 미감정으로 (드랍·암시장 상인). 감정은 identifyItem */
  unidentified?: boolean;
}

/** 스킬 전용 옵션 굴림: smartChance 확률로 현재 주력·보유 스킬의 수치형 카드, 아니면 전체 수치형 카드에서 */
export function rollSkillMod(rng: Rng, smartSkills: string[] = []): { card: string; stacks: number; smart: boolean } {
  const nums = CARDS.filter((c) => c.kind === 'num' && !getSkill(c.skill).hidden);
  const smartPool = nums.filter((c) => smartSkills.includes(c.skill));
  const smart = smartPool.length > 0 && rng.chance(SKILL_MOD.smartChance);
  const c = rng.pick(smart ? smartPool : nums);
  return { card: c.id, stacks: rng.int(SKILL_MOD.stacks[0], SKILL_MOD.stacks[1]), smart };
}
/** 무기면 주력 스킬을 굴려 붙인다 */
function assignMainSkill(rng: Rng, it: EquipItem) {
  const t = getBase(it.baseId).weaponType;
  if (t) it.mainSkill = rollMainSkill(rng, t);
}

/** 베이스 품질 굴림 (items.json qualities 가중치) */
export function rollQuality(rng: Rng): Quality {
  return rng.weighted(Object.fromEntries(QUALITIES.map((q) => [q.id, q.chance])) as Record<Quality, number>);
}
/** 이 아이템의 최대 각인 홈 (베이스 + 품질 보너스) */
export function maxSocketsFor(item: EquipItem) {
  return getBase(item.baseId).maxSockets + getQuality(item.quality).socketBonus;
}

/** 이 깊이에서 나올 수 있는 유니크 (minDepth 이상만) */
export function uniquePool(depth = 1) {
  return UNIQUES.filter((u) => (u.minDepth ?? 1) <= depth);
}

export function generateItem(rng: Rng, opts: GenOptions = {}): EquipItem {
  const depth = opts.depth ?? 1;
  const rarity = opts.rarity ?? rollRarity(rng, depth, opts.magicFind, opts.minRarity, opts.uniqueFind);
  const quality = opts.quality ?? rollQuality(rng);
  if (rarity === 'unique') {
    const u = rng.pick(uniquePool(depth));
    const it = createItem(u.base, 'unique');
    it.uniqueId = u.id; it.name = u.name; it.quality = quality;
    assignMainSkill(rng, it);
    return it;
  }
  const base = opts.baseId ? getBase(opts.baseId) : rng.pick(BASES);
  const it = createItem(base.id, rarity);
  it.quality = quality;
  assignMainSkill(rng, it);
  if (rarity === 'normal') {
    it.sockets = rollSockets(rng, Math.min(maxSocketsFor(it), getDepth(depth).maxSockets));
    return it;
  }
  if (rarity === 'rare') {
    // 레어: 옵션은 시드로 정해 두고 감정할 때 공개 (같은 시드 = 같은 결과)
    it.seed = rng.int(1, 2 ** 31 - 2);
    it.hintSkills = opts.smartSkills;
    if (opts.unidentified) { it.unid = true; it.name = `미감정 레어 ${base.name}`; return it; }
    identifyItem(it);
    return it;
  }
  rollAffixes(rng, it, rarity, 0);
  return it;
}

/** 마법·레어 옵션 굴림 (기존 옵션은 지운다). minLines: 레어 최소 줄 수(감정사) */
export function rollAffixes(rng: Rng, it: EquipItem, rarity: 'magic' | 'rare', minLines = 0, skillModBonus = 0) {
  const base = getBase(it.baseId);
  const [lo, hi] = DROPTABLES.affixCount[rarity];
  const n = rng.int(Math.min(hi, Math.max(lo, minLines)), hi);
  const affs = pickAffixes(rng, base.id, n, rarity === 'magic' ? 1 : 3);
  it.affixes = affs.map((a) => ({ affixId: a.id, stat: a.stat, value: rng.int(a.min, a.max) }));
  it.skillMod = undefined; it.skillMod2 = undefined;
  if (SKILL_MOD.rarities.includes(rarity) && rng.chance(Math.min(1, SKILL_MOD.chance + skillModBonus))) {
    const sm = rollSkillMod(rng, it.hintSkills);
    it.skillMod = { card: sm.card, stacks: sm.stacks };
    // v0.12.0 반지의 정체성: 스킬 전용 옵션 2줄까지 (같은 확률로 한 번 더)
    if (base.slot === 'ring' && (SKILL_MOD as { ringLines?: number }).ringLines === 2 && rng.chance(Math.min(1, SKILL_MOD.chance + skillModBonus))) {
      const s2 = rollSkillMod(rng, it.hintSkills);
      if (s2.card !== sm.card) it.skillMod2 = { card: s2.card, stacks: s2.stacks };
    }
  }
  if (rarity === 'magic') {
    const pre = affs.find((a) => a.type === 'prefix'); const suf = affs.find((a) => a.type === 'suffix');
    it.name = [suf?.name, pre?.name, base.name].filter(Boolean).join(' ');
  } else {
    it.name = `${rng.pick(RARE_NAMES.first)}의 ${rng.pick(RARE_NAMES.second)}`;
  }
}

/** 감정: 시드로 레어 옵션을 결정적으로 굴린다 (감정사 단계에 따라 최소 줄 수·스킬 옵션 확률 상승) */
export function identifyItem(it: EquipItem, minLines = 0, skillModBonus = 0) {
  const r = new Rng(it.seed ?? 1);
  rollAffixes(r, it, 'rare', minLines, skillModBonus);
  it.unid = false;
  return it;
}
/** 감정 결과의 '좋음' 판정 (연출 강도용): 옵션 6줄 또는 최대값 옵션 2개 이상 또는 스킬 옵션 */
export function identifyQuality(it: EquipItem): 'great' | 'good' | 'normal' {
  const maxed = it.affixes.filter((a) => { const d = AFFIXES.find((x) => x.id === a.affixId); return d && a.value >= d.max; }).length;
  if (it.affixes.length >= 6 || maxed >= 2 || (it.skillMod && it.skillMod.stacks >= 2)) return 'great';
  if (it.skillMod || maxed >= 1 || it.affixes.length >= 5) return 'good';
  return 'normal';
}

/** 효과가 구현된 석판인가 (드랍·합성 풀 기준) */
export const runeImplemented = (id: string) => { const r = getRune(id); return r.weapon.length > 0 || r.armor.length > 0; };

/** 깊이별 석판 등급 가중치 중, 효과가 구현된 석판이 하나라도 있는 등급만 */
export function runeTierWeights(depth = 1): Partial<Record<RuneTier, number>> {
  const out: Partial<Record<RuneTier, number>> = {};
  for (const [tier, w] of Object.entries(getDepth(depth).runeTierWeights) as [RuneTier, number][]) {
    if (w > 0 && RUNES.some((r) => r.tier === tier && runeImplemented(r.id))) out[tier] = w;
  }
  return out;
}
/** 깊이에 맞는 석판 1개: 등급을 먼저 고르고, 등급 안에서 runeWeights(없으면 1)로 */
/** 봉인된 석관 등급 (깊이별 가중치, 마지막 행이 더 깊은 곳에도) */
export function rollChestTier(rng: Rng, depth = 1): number {
  const rows = GAMBLE.sealedChest.tierByDepth;
  return Number(rng.weighted(rows[Math.min(depth, rows.length) - 1] as Record<string, number>));
}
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
  | { type: 'globe' }
  | { type: 'consumable'; item: ConsumableItem }
  | { type: 'crystal'; amount: number };

export interface DropContext { magicFind?: number; goldFind?: number; depth?: number; uniqueFind?: number; itemQuantity?: number; smartSkills?: string[]; unidentified?: boolean }

export function rollDrops(rng: Rng, category: DropCategory, ctx: DropContext = {}): Drop[] {
  const c = DROPTABLES.categories[category];
  const depth = ctx.depth ?? 1;
  const dc = getDepth(depth);
  const out: Drop[] = [];
  const gen = (minRarity?: Rarity) => generateItem(rng, { depth, magicFind: ctx.magicFind, uniqueFind: ctx.uniqueFind, minRarity, smartSkills: ctx.smartSkills, unidentified: ctx.unidentified });
  if (rng.chance(c.itemChance)) {
    for (let i = 0; i < c.itemCount; i++) out.push({ type: 'item', item: gen(i === 0 ? c.minRarity : undefined) });
  }
  // 아이템 수량: 추가 아이템 1개 확률 = 기본 아이템 확률 × 수량%
  if ((ctx.itemQuantity ?? 0) > 0 && rng.chance(Math.min(1, c.itemChance * (ctx.itemQuantity! / 100)))) out.push({ type: 'item', item: gen() });
  if (c.guaranteedRunes) for (const r of c.guaranteedRunes) out.push({ type: 'rune', item: createRune(r) });
  if (c.extraLesserRunes) for (let i = 0; i < c.extraLesserRunes; i++) out.push({ type: 'rune', item: createRune(rollRune(rng, depth)) });
  else if (rng.chance(c.runeChance)) out.push({ type: 'rune', item: createRune(rollRune(rng, depth)) });
  if (rng.chance(c.goldChance)) {
    const amount = Math.round(rng.int(c.gold[0], c.gold[1]) * dc.goldMul * (1 + (ctx.goldFind ?? 0) / 100));
    out.push({ type: 'gold', amount });
  }
  if (c.fragmentChance > 0 && rng.chance(Math.min(1, c.fragmentChance * dc.fragmentMul))) out.push({ type: 'fragment' });
  if (c.healthGlobeChance && rng.chance(c.healthGlobeChance * dc.healthGlobeMul)) out.push({ type: 'globe' });
  // v0.7.0: 현장 감정 키트 · 봉인된 석관 · 심연 파편
  if (rng.chance(HIDEOUT.identifyScroll.dropChance[category] ?? 0)) out.push({ type: 'consumable', item: createConsumable('identify_scroll') });
  const chestChance = (GAMBLE.sealedChest.dropChance as Partial<Record<DropCategory, number>>)[category] ?? 0;
  if (chestChance && rng.chance(chestChance)) out.push({ type: 'consumable', item: createConsumable('sealed_chest', rollChestTier(rng, depth)) });
  if (relicDropHook && rng.chance(relicDropHook.chance(category, depth))) out.push({ type: 'consumable', item: relicDropHook.create(rng, depth) });
  const cr = HIDEOUT.crystals;
  const deep = Math.max(0, depth - 3) * cr.perDepth;
  if (category === 'boss' && depth >= cr.bossMinDepth) out.push({ type: 'crystal', amount: Math.round(rng.int(cr.bossAmount[0], cr.bossAmount[1]) + deep) });
  if (category === 'elite' && depth >= cr.eliteMinDepth && rng.chance(cr.eliteChance)) out.push({ type: 'crystal', amount: Math.round(rng.int(cr.eliteAmount[0], cr.eliteAmount[1]) + deep) });
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GAMBLE = gambleJson as any;
const CONSUMABLES = (ECONOMY as unknown as { consumables: Record<ConsumableId, { name: string; w: number; h: number; icon: string; value?: number; valueByTier?: Record<string, number> }> }).consumables;
export const consumableDef = (cid: ConsumableId) => CONSUMABLES[cid];

/** 유물 이름·가치는 core/relic.ts가 주입 (순환 import 방지) */
let relicNameHook: (it: ConsumableItem) => string = () => '미확인 유물';
let relicValueHook: (it: ConsumableItem) => number = () => 50;
let relicDropHook: { chance: (c: DropCategory, d: number) => number; create: (r: Rng, d: number) => ConsumableItem } | null = null;
export function setRelicDropHook(h: typeof relicDropHook) { relicDropHook = h; }
export function setRelicHooks(name: typeof relicNameHook, value: typeof relicValueHook) { relicNameHook = name; relicValueHook = value; }

/** 아이템 표시 색 키 */
export function itemColorKey(item: Item): 'normal' | 'socket' | 'magic' | 'rare' | 'unique' | 'rune' | 'runeword' | 'consumable' {
  if (item.kind === 'rune') return 'rune';
  if (item.kind === 'consumable') return 'consumable';
  if (item.runeword) return 'runeword';
  if (item.rarity === 'normal') return item.sockets > 0 ? 'socket' : 'normal';
  return item.rarity;
}

export function itemSize(item: Item) {
  if (item.kind === 'rune') return { w: 1, h: 1 };
  if (item.kind === 'consumable') { if (item.relic) return { w: item.relic.size, h: item.relic.size }; const d = consumableDef(item.cid); return { w: d.w, h: d.h }; }
  const b = getBase(item.baseId);
  return { w: b.w, h: b.h };
}

/** v0.17.0 기본 보급품인가 */
export const isSupply = (item: Item | null | undefined): boolean => !!item && item.kind === 'equip' && !!item.supply;
/** 보급품이면 막는 이유 (판매·분해·납품·기증·도박·각인·창고) */
export const SUPPLY_REASON = '보급품 — 가치 없음 · 판매·분해·납품·기증 불가';
export function supplyBlock(item: Item | null | undefined, what: 'sell' | 'salvage' | 'deliver' | 'donate' | 'gamble' | 'socket' | 'stash' | 'smith'): string | null {
  if (!isSupply(item)) return null;
  return {
    sell: '보급품은 팔 수 없습니다 (가치 없음)', salvage: '보급품은 분해할 수 없습니다', deliver: '보급품은 납품할 수 없습니다',
    donate: '보급품은 기증할 수 없습니다', gamble: '보급품은 도박 대상이 될 수 없습니다', socket: '보급품에는 석판을 박을 수 없습니다 (석판 낭비 방지)',
    stash: '보급품은 창고에 둘 수 없습니다 (반입 장비 칸·원정 가방에만)', smith: '보급품은 대장간에서 다룰 수 없습니다',
  }[what];
}

/** v0.17.0 옛 세이브의 기본 보급품 판별: 기본 보급 베이스 + 일반 등급 + 조잡/보통 품질 + 옵션·각인 홈·석판·스킬 옵션 없음 + 감정됨 */
export function looksLikeSupply(it: Item): boolean {
  if (it.kind !== 'equip' || it.supply) return false;
  return ECONOMY.basicKit.includes(it.baseId) && it.rarity === 'normal' && (it.quality === 'crude' || it.quality === 'normal' || !it.quality)
    && it.affixes.length === 0 && it.sockets === 0 && it.socketed.length === 0 && !it.skillMod && !it.unid && !it.runeword && !it.corrupted && !it.uniqueId;
}

export function itemDisplayName(item: Item) {
  if (item.kind === 'rune') return `${RUNES.find((r) => r.id === item.runeId)!.name} 석판`;
  if (item.kind === 'consumable') return item.relic ? relicNameHook(item) : item.tier ? `${consumableDef(item.cid).name} (${item.tier}등급)` : consumableDef(item.cid).name;
  const q = getQuality(item.quality).name;
  const base0 = q ? `${q} ${item.name}` : item.name;
  const base = item.supply ? `보급품 ${base0}` : base0;
  return item.mainSkill ? `${base} [${getSkill(item.mainSkill).name}]` : base;
}

export const RARITY_NAMES: Record<string, string> = { normal: '일반', magic: '마법', rare: '레어', unique: '유니크', runeword: '고대 주문', socket: '각인 홈', rune: '석판' };
export { getUnique };

// ---------- 가치 (골드 환산) ----------
export function runeValue(runeId: string) {
  const v = ECONOMY.itemValue;
  return Math.round(v.runeBase * Math.pow(v.runeGrowth, getRune(runeId).order - 1));
}
/** 아이템 추정 가치: 등급·각인 홈·박힌 석판·고대 주문 기반 */
export function itemValue(item: Item): number {
  if (item.kind === 'rune') return runeValue(item.runeId);
  if (item.kind === 'consumable') { if (item.relic) return relicValueHook(item); const d = consumableDef(item.cid); return d.valueByTier ? d.valueByTier[String(item.tier ?? 1)] : d.value ?? 10; }
  if (item.supply) return 0;   // v0.17.0 보급품: 가치 없음 (판매·탈출 가치·자동 판매 모두 0)
  const v = ECONOMY.itemValue;
  if (item.unid) return Math.round(v.rarity.rare * 1.6 * (v.qualityMul?.[item.quality ?? 'normal'] ?? 1));
  let total = (v.rarity[item.rarity] + item.sockets * v.perSocket) * (v.qualityMul?.[item.quality ?? 'normal'] ?? 1);
  for (const r of item.socketed) total += runeValue(r);
  if (item.runeword) total += v.runewordBonus;
  if (item.skillMod) total += 25 * item.skillMod.stacks;
  if (item.skillMod2) total += 25 * item.skillMod2.stacks;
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
