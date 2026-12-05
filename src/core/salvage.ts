// v0.11.0 장비 정리 (Phaser 비의존): 판매·분해·버리기·잠금, 일괄 정리, 고물상 수레, 임시 보관함, 재료 비용
import data from '../data/salvage.json';
import type { Rng } from './rng';
import type { Profile } from './save';
import type { EquipItem, Item, Quality, Slot } from './types';
import { BASE_SLOTS, type BaseSlot } from './types';
import { getBase } from './data';
import { addRunes } from './save';
import { dismantleRecoverCount } from './blacksmith';
import { sell, sellPrice, requestMatches } from './hideout';
import { mainSkillOf } from './weapons';

export type MaterialId = 'scrap' | 'parts' | 'essence';
export type Materials = Record<MaterialId, number>;
export const SALVAGE = data;
export const MATERIAL_IDS: MaterialId[] = ['scrap', 'parts', 'essence'];
export const materialName = (m: MaterialId) => data.materials[m].name;
export const emptyMaterials = (): Materials => ({ scrap: 0, parts: 0, essence: 0 });
export const formatMaterials = (c: Partial<Materials>) => MATERIAL_IDS.filter((m) => c[m]).map((m) => `${materialName(m)} ${c[m]}`).join(' · ');

/** 등급 키: 고대 주문 > 유니크 > 등급 */
const tierKey = (it: EquipItem): keyof typeof data.yield => (it.runeword ? 'runeword' : it.rarity === 'unique' ? 'unique' : it.rarity);

/** 분해 미리보기 (재료는 범위, 석판은 회수 개수) */
export function salvagePreview(it: Item): { mats: Partial<Record<MaterialId, [number, number]>>; runes: number } | null {
  if (it.kind !== 'equip' || it.supply) return null;   // v0.17.0 보급품: 분해 결과 없음
  const y = data.yield[tierKey(it)] as Partial<Record<MaterialId, [number, number]>>;
  const out: Partial<Record<MaterialId, [number, number]>> = {};
  for (const m of MATERIAL_IDS) if (y[m]) out[m] = [y[m]![0], y[m]![1]];
  const qb = data.qualityBonus[(it.quality ?? 'normal') as Quality] ?? 0;
  const main = (Object.keys(y)[0] as MaterialId);
  if (qb && out[main]) out[main] = [out[main]![0] + qb, out[main]![1] + qb];
  return { mats: out, runes: it.socketed.length ? dismantleRecoverCount(it.socketed.length) : 0 };
}

/** 분해: 재료 획득 + 박힌 석판 절반 회수 (호출 측이 아이템을 보관함에서 빼 둔다) */
export function salvage(p: Profile, it: Item, rng: Rng): { mats: Partial<Materials>; runes: string[] } | null {
  const pv = salvagePreview(it);
  if (!pv || it.kind !== 'equip') return null;
  const mats: Partial<Materials> = {};
  for (const m of MATERIAL_IDS) { const r = pv.mats[m]; if (r) { const n = rng.int(r[0], r[1]); mats[m] = n; p.materials[m] += n; } }
  const runes = pv.runes ? rng.shuffle([...it.socketed]).slice(0, pv.runes) : [];
  addRunes(p, runes);
  return { mats, runes };
}

/** 잠금 토글 */
export function toggleLock(it: Item) { it.locked = !it.locked; return !!it.locked; }

/** 아이템이 지금 반입 장비 빌드와 연결되는가 (주력 무기와 같은 주력, 스킬 전용 옵션이 주력 스킬) */
export function relatedToBuild(p: Profile, it: Item): boolean {
  if (it.kind !== 'equip') return true;
  const main = p.loadout.weapon ? mainSkillOf(p.loadout) : null;
  if (!main) return false;
  if (it.mainSkill && it.mainSkill === main) return true;
  if (it.skillMod && it.skillMod.card.startsWith(`${main}.`)) return true;
  return false;
}

export interface BulkFilter {
  maxRarity: 'normal' | 'magic' | 'rare';
  maxQuality: 'crude' | 'normal' | 'any';
  unrelatedOnly: boolean;
  noSocketsOnly: boolean;
}
export type ExcludeReason = '잠금' | '고대 주문·유니크' | '수집가 요청' | '각인 홈';
const RARITY_ORDER = ['normal', 'magic', 'rare', 'unique'];
const QUALITY_ORDER = ['crude', 'normal', 'superior', 'elite'];

/**
 * 일괄 정리 대상: 창고의 장비 중 조건에 맞는 것. 잠김·고대 주문·유니크·수집가 요청에 맞는 것은 제외하고 이유를 센다.
 * (반입 장비·박물관 진열품은 창고에 없으므로 처음부터 대상이 아니다)
 */
export function bulkTargets(p: Profile, f: BulkFilter): { targets: EquipItem[]; excluded: Partial<Record<ExcludeReason, number>> } {
  const targets: EquipItem[] = []; const excluded: Partial<Record<ExcludeReason, number>> = {};
  const ex = (r: ExcludeReason) => { excluded[r] = (excluded[r] ?? 0) + 1; };
  for (const it of p.stash.items()) {
    if (it.kind !== 'equip' || it.supply) continue;
    if (RARITY_ORDER.indexOf(it.rarity) > RARITY_ORDER.indexOf(f.maxRarity) && !it.runeword) continue;
    if (f.maxQuality !== 'any' && QUALITY_ORDER.indexOf(it.quality ?? 'normal') > QUALITY_ORDER.indexOf(f.maxQuality)) continue;
    if (f.unrelatedOnly && relatedToBuild(p, it)) continue;
    if (f.noSocketsOnly && it.sockets > 0) { ex('각인 홈'); continue; }
    if (it.locked) { ex('잠금'); continue; }
    if (it.runeword || it.rarity === 'unique') { ex('고대 주문·유니크'); continue; }
    if (p.collector.some((r) => r.type !== 'runes' && r.type !== 'bulk' && requestMatches(r, it)) || p.collector.some((r) => r.type === 'bulk' && bulkMatches(r, it))) { ex('수집가 요청'); continue; }
    targets.push(it);
  }
  return { targets, excluded };
}

/** 일괄 처리: 판매 또는 분해 */
export function bulkApply(p: Profile, items: EquipItem[], mode: 'sell' | 'salvage', rng: Rng) {
  let gold = 0; const mats = emptyMaterials(); const runes: string[] = [];
  for (const it of items) {
    if (!p.stash.get(it.uid) || it.locked) continue;
    p.stash.remove(it.uid);
    if (mode === 'sell') gold += sell(p, it);
    else { const r = salvage(p, it, rng); if (r) { for (const m of MATERIAL_IDS) mats[m] += r.mats[m] ?? 0; runes.push(...r.runes); } }
  }
  return { count: items.length, gold, mats, runes };
}

// ---------- 처분형 수집가 요청 ----------
export type BulkRequest = { type: 'bulk'; slot: BaseSlot; rarity: 'magic' | 'rare'; count: number };
export function makeBulkRequest(rng: Rng): BulkRequest {
  return { type: 'bulk', slot: rng.pick(BASE_SLOTS), rarity: rng.pick(data.bulk.rarities) as 'magic' | 'rare', count: rng.int(data.bulk.count[0], data.bulk.count[1]) };
}
export function bulkMatches(r: BulkRequest, it: EquipItem) {
  return !it.supply && !it.bought && getBase(it.baseId).slot === r.slot && it.rarity === r.rarity && !it.runeword && !it.locked;
}
/** 창고에서 맞는 것을 값이 낮은 순으로 골라 납품 (잠긴 것 제외) */
export function bulkCandidates(p: Profile, r: BulkRequest): EquipItem[] {
  return (p.stash.items().filter((x) => x.kind === 'equip' && bulkMatches(r, x)) as EquipItem[]).sort((a, b) => sellPrice(a) - sellPrice(b)).slice(0, r.count);
}

// ---------- 고물상 수레 ----------
export interface JunkOffer { slot: BaseSlot; rarity: 'normal' | 'magic' | 'rare'; left: number }
/** 탈출 N회마다 방문. 반환: 이번에 왔는가 */
export function maybeJunkCart(p: Profile, rng: Rng): boolean {
  if (p.stats.extracts <= 0 || p.stats.extracts % data.junkCart.everyExtracts !== 0) return false;
  const offers: JunkOffer[] = [];
  for (let i = 0; i < data.junkCart.offers; i++) offers.push({ slot: rng.pick(BASE_SLOTS), rarity: rng.pick(['normal', 'magic', 'rare'] as const), left: data.junkCart.buysPerOffer });
  p.junkCart = { offers, arrivedAt: p.stats.extracts };
  return true;
}
export const junkPrice = (it: Item) => Math.round(sellPrice(it) * data.junkCart.premium);
export function junkMatch(o: JunkOffer, it: Item) { return it.kind === 'equip' && !it.supply && !it.locked && !it.runeword && getBase(it.baseId).slot === o.slot && it.rarity === o.rarity; }
export function sellToCart(p: Profile, offerIndex: number, it: EquipItem): number | null {
  const o = p.junkCart?.offers[offerIndex];
  if (!o || o.left <= 0 || !junkMatch(o, it) || !p.stash.get(it.uid)) return null;
  p.stash.remove(it.uid);
  const g = junkPrice(it); p.gold += g; o.left--;
  return g;
}

// ---------- 재료로 정비 작업대 비용 내기 ----------
export function hasMaterials(p: Profile, c: Partial<Materials>) { return MATERIAL_IDS.every((m) => (p.materials[m] ?? 0) >= (c[m] ?? 0)); }
export function payMaterials(p: Profile, c: Partial<Materials>) {
  if (!hasMaterials(p, c)) return false;
  for (const m of MATERIAL_IDS) p.materials[m] -= c[m] ?? 0;
  return true;
}
const add = (a: Partial<Materials>, b: Partial<Materials>, k = 1): Partial<Materials> => { const o: Partial<Materials> = { ...a }; for (const m of MATERIAL_IDS) if (b[m]) o[m] = (o[m] ?? 0) + b[m]! * k; return o; };
export function altCost(action: 'socketPunch' | 'qualityUpgrade' | 'mainReroll' | 'dismantle', it: EquipItem): Partial<Materials> | null {
  const a = data.smithAlt;
  if (action === 'socketPunch') { let c = add({}, a.socketPunch.perSocket, it.sockets + 1); if (it.sockets >= 1) c = add(c, a.socketPunch.fromSocket2); return c; }
  if (action === 'qualityUpgrade') return (a.qualityUpgrade as Record<string, Partial<Materials>>)[it.quality ?? 'normal'] ?? null;
  if (action === 'mainReroll') return add(a.mainReroll.base, a.mainReroll.perReroll, it.mainRerolls ?? 0);
  return a.dismantle;
}

// ---------- 임시 보관함 ----------
/** 창고가 가득 찬 채 탈출하면 넘친 장비는 임시 보관함으로 (출발 전에 비워야 함) */
export const overflowBlocksDeparture = (p: Profile) => data.overflowBlocksDeparture && p.overflow.length > 0;
export function overflowToStash(p: Profile, index: number): boolean {
  const it = p.overflow[index];
  if (!it || !p.stash.add(it)) return false;
  p.overflow.splice(index, 1);
  return true;
}
