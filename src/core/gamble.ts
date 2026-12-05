// 도박 4종: 봉인된 석관 · 암시장 상인 · 석판 맞추기 · 저주 각인 (Phaser 비의존 — 단위 테스트 대상)
// 모든 확률은 outcomeTable()로 화면에 공개한다. 천장(피티): 잭팟 없이 연속 start번 이상이면 잭팟 가중치가 오른다.
import { BASES, CARDS, getBase, getRune, RUNES, UNIQUES, WEAPON_TYPES } from './data';
import { createItem, GAMBLE, generateItem, identifyItem, maxSocketsFor, rollAffixes, rollQuality } from './items';
import { rollRunewordValues } from './runewords';
import { addRunes, takeRune, type Profile } from './save';
import { facilityEffect } from './hideout';
import type { Rng } from './rng';
import type { ConsumableItem, EquipItem, Item, Rarity, RuneTier, Slot, WeaponType } from './types';

export type GambleKind = 'sealedChest' | 'gambler' | 'runeDice' | 'corruption' | 'relic';
export const GAMBLE_KINDS: GambleKind[] = ['sealedChest', 'gambler', 'runeDice', 'corruption'];
export const GAMBLE_NAMES: Record<GambleKind, string> = { sealedChest: '봉인된 석관', gambler: '암시장 상인', runeDice: '석판 맞추기', corruption: '저주 각인', relic: '진품 감정' };

export interface Outcome {
  id: string; weight: number; jackpot?: boolean;
  gold?: [number, number]; rarity?: Rarity; count?: number; runes?: number; tier?: RuneTier; crystals?: [number, number];
  quality?: string; maxSockets?: boolean; jump?: number; fail?: boolean;
}
interface Pity { start: number; step: number; maxBonus: number }

export function pityOf(kind: GambleKind, p?: Profile): Pity {
  const base = GAMBLE[kind].pity as Pity;
  if (kind === 'runeDice' && p) return { ...base, start: facilityEffect(p, 'altar', 'dicePityStart') };
  return base;
}
/** 천장 보너스: 잭팟 가중치에 더해지는 값 */
export function pityBonus(kind: GambleKind, misses: number, p?: Profile) {
  const q = pityOf(kind, p);
  return Math.min(q.maxBonus, Math.max(0, misses - q.start + 1) * q.step);
}
/** 결과표 + 확률(%) — 천장 반영. 잭팟이 여러 개면 보너스를 가중치 비율로 나눈다 */
export function outcomeTable(kind: GambleKind, misses = 0, p?: Profile, tier = 1): { o: Outcome; pct: number }[] {
  const raw: Outcome[] = kind === 'sealedChest' ? GAMBLE.sealedChest.outcomes[String(tier)] : GAMBLE[kind].outcomes;
  const bonus = pityBonus(kind, misses, p);
  const jw = raw.filter((o) => o.jackpot).reduce((s, o) => s + o.weight, 0);
  const ws = raw.map((o) => o.weight + (o.jackpot && jw > 0 ? (bonus * o.weight) / jw : 0));
  const total = ws.reduce((a, b) => a + b, 0);
  return raw.map((o, i) => ({ o, pct: (ws[i] / total) * 100 }));
}
export function rollOutcome(rng: Rng, kind: GambleKind, misses = 0, p?: Profile, tier = 1): Outcome {
  const t = outcomeTable(kind, misses, p, tier);
  return t[Number(rng.weighted(t.map((x, i) => [String(i), x.pct] as [string, number])))].o;
}
/** 천장 갱신 + 잭팟 기록 */
function settlePity(p: Profile, kind: GambleKind, jackpot: boolean, text: string) {
  p.pity[kind] = jackpot ? 0 : (p.pity[kind] ?? 0) + 1;
  if (jackpot) {
    p.records.jackpots.unshift({ kind, text, at: Date.now() });
    p.records.jackpots = p.records.jackpots.slice(0, 10);
  }
}

export interface GambleResult { ok: true; outcome: Outcome; jackpot: boolean; items: Item[]; runes: string[]; gold: number; crystals: number; text: string; destroyed?: boolean }
export type GambleFail = { ok: false; reason: string };

/** 깊이 기록에 따른 생성 깊이 (도박 보상 품질) */
const genDepth = (p: Profile) => Math.max(1, p.stats.maxDepth);
const runeOfTier = (rng: Rng, tier: RuneTier) => rng.pick(RUNES.filter((r) => r.tier === tier)).id;

// ---------- 1. 봉인된 석관 ----------
export const chestOpenCost = (tier: number) => GAMBLE.sealedChest.openCost[String(tier)] as number;
export function openChest(p: Profile, chest: ConsumableItem, rng: Rng): GambleResult | GambleFail {
  const tier = chest.tier ?? 1;
  const cost = chestOpenCost(tier);
  if (p.gold < cost) return { ok: false, reason: `골드가 부족합니다 (${cost})` };
  p.gold -= cost;
  const misses = p.pity.sealedChest ?? 0;
  let o = rollOutcome(rng, 'sealedChest', misses, p, tier);
  const res: GambleResult = { ok: true, outcome: o, jackpot: !!o.jackpot, items: [], runes: [], gold: 0, crystals: 0, text: '' };
  if (o.jackpot) { const js = GAMBLE.sealedChest.jackpots as Outcome[]; o = js[Number(rng.weighted(js.map((j, i) => [String(i), j.weight] as [string, number])))]; }
  grant(p, o, rng, res);
  settlePity(p, 'sealedChest', res.jackpot, `${tier}등급 봉인된 석관 — ${res.text}`);
  return res;
}
/** 결과 지급: 골드·아이템·석판·결정 */
function grant(p: Profile, o: Outcome, rng: Rng, res: GambleResult) {
  const parts: string[] = [];
  if (o.gold) { const g = rng.int(o.gold[0], o.gold[1]); p.gold += g; res.gold += g; parts.push(`${g} 골드`); }
  if (o.crystals) { const c = rng.int(o.crystals[0], o.crystals[1]); p.crystals += c; res.crystals += c; parts.push(`심연 파편 ${c}`); }
  if (o.runes) {
    for (let i = 0; i < o.runes; i++) { const r = runeOfTier(rng, o.tier ?? 'lesser'); res.runes.push(r); }
    addRunes(p, res.runes);
    parts.push(res.runes.map((r) => `${getRune(r).name} 석판`).join(', '));
  }
  if (o.rarity) {
    for (let i = 0; i < (o.count ?? 1); i++) {
      const it = generateItem(rng, { rarity: o.rarity, depth: genDepth(p), unidentified: true });
      res.items.push(it);
    }
    parts.push(res.items.map((it) => (it.kind === 'equip' ? it.name : '')).join(', '));
  }
  res.text = parts.join(' · ');
}

// ---------- 2. 암시장 상인 ----------
export type GamblerPick = { slot: Exclude<Slot, 'weapon'> } | { weaponType: WeaponType };
export function gamblerPrice(p: Profile, pick: GamblerPick) {
  const g = GAMBLE.gambler;
  const base = 'weaponType' in pick ? g.price.weapon : g.price[pick.slot];
  return Math.round(base * (1 + g.depthMul * (genDepth(p) - 1)));
}
export function gamble(p: Profile, pick: GamblerPick, rng: Rng): GambleResult | GambleFail {
  const price = gamblerPrice(p, pick);
  if (p.gold < price) return { ok: false, reason: `골드가 부족합니다 (${price})` };
  p.gold -= price;
  const bases = BASES.filter((b) => ('weaponType' in pick ? b.weaponType === pick.weaponType : b.slot === pick.slot));
  const o = rollOutcome(rng, 'gambler', p.pity.gambler ?? 0, p);
  const res: GambleResult = { ok: true, outcome: o, jackpot: !!o.jackpot, items: [], runes: [], gold: 0, crystals: 0, text: '' };
  let it: EquipItem;
  const uniques = UNIQUES.filter((u) => bases.some((b) => b.id === u.base) && (u.minDepth ?? 1) <= genDepth(p));
  if (o.id === 'unique' && uniques.length) {
    const u = rng.pick(uniques);
    it = createItem(u.base, 'unique'); it.uniqueId = u.id; it.name = u.name; it.quality = rollQuality(rng);
  } else if (o.id === 'elite_max' || o.id === 'unique') {
    it = createItem(rng.pick(bases).id, 'normal'); it.quality = 'elite'; it.sockets = maxSocketsFor(it);
  } else {
    it = generateItem(rng, { rarity: o.rarity!, baseId: rng.pick(bases).id, depth: genDepth(p), unidentified: true });
  }
  if (!it.mainSkill && getBase(it.baseId).weaponType) {
    const t = getBase(it.baseId).weaponType!;
    it.mainSkill = rng.weighted(WEAPON_TYPES[t].mains);
  }
  res.items.push(it);
  res.text = it.unid ? `미감정 ${it.rarity === 'rare' ? '레어' : ''} ${getBase(it.baseId).name}` : it.name;
  settlePity(p, 'gambler', res.jackpot, `암시장 상인 — ${it.uniqueId ? it.name : `정교한 ${getBase(it.baseId).name} (각인 홈 ${it.sockets})`}`);
  return res;
}

// ---------- 3. 석판 맞추기 ----------
/** 같은 등급 석판 3개 → 가장 높은 순번 + 점프 (최대 24). 꽝이면 하급 석판 1개 */
export function rollRuneDice(p: Profile, runes: string[], rng: Rng): GambleResult | GambleFail {
  if (runes.length !== 3) return { ok: false, reason: '석판 3개가 필요합니다' };
  const tier = getRune(runes[0]).tier;
  if (!runes.every((r) => getRune(r).tier === tier)) return { ok: false, reason: '같은 등급 석판 3개여야 합니다' };
  const need: Record<string, number> = {};
  for (const r of runes) need[r] = (need[r] ?? 0) + 1;
  for (const [r, n] of Object.entries(need)) if ((p.runeStorage[r] ?? 0) < n) return { ok: false, reason: '석판 보관함에 석판이 부족합니다' };
  for (const r of runes) takeRune(p, r);
  const o = rollOutcome(rng, 'runeDice', p.pity.runeDice ?? 0, p);
  const res: GambleResult = { ok: true, outcome: o, jackpot: !!o.jackpot, items: [], runes: [], gold: 0, crystals: 0, text: '' };
  const top = Math.max(...runes.map((r) => getRune(r).order));
  const result = o.fail ? runeOfTier(rng, 'lesser') : RUNES.find((r) => r.order === Math.min(24, top + (o.jump ?? 1)))!.id;
  addRunes(p, [result]);
  res.runes.push(result);
  res.text = o.fail ? `꽝 — ${getRune(result).name} 석판` : `${getRune(result).name} 석판 (+${o.jump})`;
  settlePity(p, 'runeDice', res.jackpot, `석판 맞추기 — ${getRune(result).name} 석판 (+${o.jump})`);
  return res;
}

// ---------- 4. 저주 각인 ----------
export function canCorrupt(item: EquipItem): string | null {
  if (item.supply) return '보급품은 도박 대상이 될 수 없습니다';
  if (item.corrupted) return '이미 저주받은 장비입니다';
  if (item.unid) return '먼저 감정해야 합니다';
  return null;
}
/** 저주 각인: 잭팟(각인 홈 +1 초과 허용 / 주력 스킬 강화 옵션) · 무변화 · 옵션 재굴림 · 파괴 */
export function corrupt(p: Profile, item: EquipItem, rng: Rng): GambleResult | GambleFail {
  const why = canCorrupt(item); if (why) return { ok: false, reason: why };
  const o = rollOutcome(rng, 'corruption', p.pity.corruption ?? 0, p);
  const res: GambleResult = { ok: true, outcome: o, jackpot: !!o.jackpot, items: [item], runes: [], gold: 0, crystals: 0, text: '' };
  if (o.id === 'jackpot') {
    if (item.rarity === 'normal' && !item.runeword) { item.sockets++; res.text = `각인 홈 +1 (${item.sockets}개 — 최대치 초과)`; }
    else {
      const skill = item.mainSkill ?? rng.pick(CARDS.filter((c) => c.kind === 'num')).skill;
      const card = rng.pick(CARDS.filter((c) => c.kind === 'num' && c.skill === skill));
      item.skillMod = { card: card.id, stacks: 2 };
      res.text = `스킬 강화 옵션: ${card.text} ×2`;
    }
  } else if (o.id === 'reroll') {
    if (item.rarity === 'magic' || item.rarity === 'rare') { rollAffixes(rng, item, item.rarity); res.text = '옵션이 전부 다시 굴려졌다'; }
    else if (item.runeword) { rollRunewordValues(item, rng); res.text = '고대 주문 수치가 다시 굴려졌다'; }
    else if (item.rarity === 'normal') { item.sockets = rng.int(0, maxSocketsFor(item)); res.text = `각인 홈 ${item.sockets}개로 다시 굴려졌다`; }
    else res.text = '유니크는 흔들리지 않았다';
  } else if (o.id === 'destroy') { res.destroyed = true; res.text = '파괴되었다'; }
  else res.text = '아무 일도 일어나지 않았다';
  if (!res.destroyed) item.corrupted = true;
  settlePity(p, 'corruption', res.jackpot, `저주 각인 — ${item.name}: ${res.text}`);
  return res;
}

/** 미감정 장비 감정 (감정사 단계 반영) */
export function appraise(p: Profile, item: EquipItem) {
  if (!item.unid) return item;
  return identifyItem(item, facilityEffect(p, 'appraiser', 'rareMinLines'), facilityEffect(p, 'appraiser', 'skillModBonus'));
}
