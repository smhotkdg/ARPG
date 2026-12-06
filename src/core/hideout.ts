// 베이스캠프: 시설 업그레이드 · 보급관 · 수집가 · 후원 재단 의뢰 · 기록 · 박물관 (Phaser 비의존 — 단위 테스트 대상)
import facilitiesJson from '../data/facilities.json';
import { SALVAGE, bulkCandidates, makeBulkRequest, type BulkRequest } from './salvage';
import { BASES, CARDS, getBase, getSkill, HIDEOUT, RUNES, WEAPON_TYPES } from './data';
import { createConsumable, createItem, generateItem, itemValue, rollSockets, maxSocketsFor, isSupply } from './items';
import { addRunes, takeRune, type Profile } from './save';
import { museumEffect } from './relic';
import type { Rng } from './rng';
import type { EquipItem, Item, Slot, WeaponType } from './types';
import { BASE_SLOTS, SLOT_NAMES, type BaseSlot } from './types';

// ---------- 시설 ----------
export type FacilityId = 'stash' | 'blacksmith' | 'appraiser' | 'altar';
export const FACILITY_IDS: FacilityId[] = ['stash', 'blacksmith', 'appraiser', 'altar'];
interface FacilityDef { name: string; costs: { gold: number; crystals: number }[]; effects: Record<string, number[]>; desc: string[] }
export const FACILITIES = facilitiesJson.facilities as unknown as Record<FacilityId, FacilityDef>;
export const facilityLevel = (p: Profile, id: FacilityId) => p.facilities?.[id] ?? 0;
export function facilityEffect(p: Profile, id: FacilityId, key: string): number {
  return FACILITIES[id].effects[key][facilityLevel(p, id)];
}
export function facilityUpgradeCost(p: Profile, id: FacilityId) {
  return FACILITIES[id].costs[facilityLevel(p, id)] ?? null;
}
export function upgradeFacility(p: Profile, id: FacilityId): { ok: true } | { ok: false; reason: string } {
  const c = facilityUpgradeCost(p, id);
  if (!c) return { ok: false, reason: '최고 단계입니다' };
  if (p.gold < c.gold) return { ok: false, reason: `골드가 부족합니다 (${c.gold})` };
  if (p.crystals < c.crystals) return { ok: false, reason: `심연 파편이 부족합니다 (${c.crystals})` };
  p.gold -= c.gold; p.crystals -= c.crystals;
  p.facilities[id] = facilityLevel(p, id) + 1;
  return { ok: true };
}

// ---------- 보급관 ----------
export interface StockEntry { item: Item; price: number }
export function vendorLevel(p: Profile) {
  const r = HIDEOUT.vendor.reputation;
  let lv = 0;
  for (let i = 1; i < r.length; i++) if (p.vendor.soldGold >= r[i]) lv = i;
  return lv;
}
export const sellPrice = (item: Item) => (isSupply(item) ? 0 : Math.max(1, Math.round((itemValue(item) * HIDEOUT.vendor.sellPct) / 100)));
/** 판매 (호출 측에서 아이템을 창고/반입 장비에서 빼 둔다). 보급품은 0 골드 */
export function sell(p: Profile, item: Item) {
  const g = sellPrice(item);
  p.gold += g; p.vendor.soldGold += g;
  return g;
}
/** 재고 갱신 (탈출할 때마다). 평판 레벨마다 생성 깊이 +1 */
export function refreshStock(p: Profile, rng: Rng) {
  const lv = vendorLevel(p);
  const depth = 1 + lv + museumEffect(p, 'vendorDepthBonus');   // 박물관 명성: 재고 품질 상승
  const kinds = HIDEOUT.vendor.stock;
  const out: StockEntry[] = [];
  for (let i = 0; i < HIDEOUT.vendor.stockSize; i++) {
    const k = kinds[Number(rng.weighted(kinds.map((x, j) => [String(j), x.weight] as [string, number])))];
    let item: Item;
    if (k.kind === 'scroll') { out.push({ item: createConsumable('identify_scroll'), price: HIDEOUT.identifyScroll.price }); continue; }
    if (k.kind === 'magic') item = generateItem(rng, { rarity: 'magic', depth });
    else {
      const it = generateItem(rng, { rarity: 'normal', depth });
      if (k.kind === 'socketBase') { it.sockets = Math.max(2, Math.min(maxSocketsFor(it), rollSockets(rng, maxSocketsFor(it)) || 2 + Math.floor(lv / 2))); if (lv >= 3 && it.quality !== 'elite') it.quality = 'superior'; }
      else it.sockets = 0;
      item = it;
    }
    out.push({ item, price: Math.round(itemValue(item) * (k.price ?? 3)) });
  }
  p.vendor.stock = out;
}
export function buyStock(p: Profile, index: number): { ok: true; item: Item } | { ok: false; reason: string } {
  const e = p.vendor.stock[index];
  if (!e) return { ok: false, reason: '없는 물건입니다' };
  if (p.gold < e.price) return { ok: false, reason: `골드가 부족합니다 (${e.price})` };
  if (!p.stash.add(e.item)) return { ok: false, reason: '창고에 공간이 없습니다' };
  if (e.item.kind === 'equip') e.item.bought = true;   // v0.17.0 산 장비는 납품 불가
  p.gold -= e.price;
  p.vendor.stock.splice(index, 1);
  return { ok: true, item: e.item };
}

// ---------- 수집가 ----------
export type CollectorRequest =
  | { type: 'mainSkill'; skill: string; weaponType: WeaponType }
  | { type: 'eliteQuality'; slot: BaseSlot }
  | { type: 'runes'; rune: string; count: number }
  | { type: 'rareSlot'; slot: BaseSlot }
  | BulkRequest;   // v0.11.0 처분형: 아무 등급·부위 N개 납품
const SLOT_KO = SLOT_NAMES;
export function describeRequest(r: CollectorRequest) {
  switch (r.type) {
    case 'mainSkill': return `주력이 '${getSkill(r.skill).name}'인 ${WEAPON_TYPES[r.weaponType].name}`;
    case 'eliteQuality': return `정교 품질 ${SLOT_KO[r.slot]}`;
    case 'runes': return `${RUNES.find((x) => x.id === r.rune)!.name} 석판 ${r.count}개`;
    case 'rareSlot': return `감정된 레어 ${SLOT_KO[r.slot]}`;
    case 'bulk': return `아무 ${r.rarity === 'rare' ? '레어' : '마법'} ${SLOT_KO[r.slot]} ${r.count}개 (처분)`;
  }
}
export function requestMatches(r: CollectorRequest, item: EquipItem) {
  if (isSupply(item) || item.bought) return false;   // v0.17.0 보급품·상인에게 산 장비는 납품 불가
  const b = getBase(item.baseId);
  switch (r.type) {
    case 'mainSkill': return b.weaponType === r.weaponType && item.mainSkill === r.skill;
    case 'eliteQuality': return b.slot === r.slot && item.quality === 'elite';
    case 'rareSlot': return b.slot === r.slot && item.rarity === 'rare' && !item.unid;
    default: return false;
  }
}
export function makeRequest(rng: Rng): CollectorRequest {
  const types = [...HIDEOUT.collector.types, { type: 'bulk', weight: SALVAGE.bulk.weight, reward: SALVAGE.bulk.reward as unknown as Record<string, number | [number, number]> }];
  const t = types[Number(rng.weighted(types.map((x, i) => [String(i), x.weight] as [string, number])))];
  if (t.type === 'mainSkill') {
    const wt = rng.pick(Object.keys(WEAPON_TYPES) as WeaponType[]);
    return { type: 'mainSkill', weaponType: wt, skill: rng.pick(Object.keys(WEAPON_TYPES[wt].mains)) };
  }
  if (t.type === 'eliteQuality') return { type: 'eliteQuality', slot: rng.pick(BASE_SLOTS) };
  if (t.type === 'bulk') return makeBulkRequest(rng);
  if (t.type === 'runes') return { type: 'runes', rune: rng.pick(RUNES.filter((x) => x.tier === 'lesser')).id, count: t.count ?? 3 };
  return { type: 'rareSlot', slot: rng.pick(BASE_SLOTS) };
}
/** 귀환할 때마다 요청을 2건으로 채운다 */
export function fillRequests(p: Profile, rng: Rng) {
  while (p.collector.length < HIDEOUT.collector.requests) p.collector.push(makeRequest(rng));
}
export interface Reward { gold: number; crystals: number; runes: string[]; items: Item[]; fragments: number }
const emptyReward = (): Reward => ({ gold: 0, crystals: 0, runes: [], items: [], fragments: 0 });
function payReward(p: Profile, spec: Record<string, number | [number, number]>, rng: Rng, goldMul = 1): Reward {
  const r = emptyReward();
  const n = (v: number | [number, number]) => (Array.isArray(v) ? rng.int(v[0], v[1]) : v);
  if (spec.gold) { r.gold = Math.round(n(spec.gold) * goldMul); p.gold += r.gold; }
  if (spec.crystals) { r.crystals = n(spec.crystals); p.crystals += r.crystals; }
  if (spec.runes) { for (let i = 0; i < n(spec.runes); i++) r.runes.push(rng.pick(RUNES.filter((x) => x.tier === 'middle')).id); addRunes(p, r.runes); }
  if (spec.fragments) r.fragments = n(spec.fragments);
  if (spec.scrap) p.materials.scrap += n(spec.scrap);
  if (spec.socketBase) {
    const base = rng.pick(BASES);
    const it = createItem(base.id, 'normal'); it.quality = 'superior'; it.sockets = maxSocketsFor(it);
    if (base.weaponType) it.mainSkill = rng.weighted(WEAPON_TYPES[base.weaponType].mains);
    if (p.stash.add(it)) r.items.push(it); else { p.gold += itemValue(it); r.gold += itemValue(it); }
  }
  return r;
}
/** 납품: 장비 요청은 item, 석판 요청은 석판 보관함에서 차감 */
export function fulfillRequest(p: Profile, index: number, rng: Rng, item?: EquipItem): { ok: true; reward: Reward } | { ok: false; reason: string } {
  const r = p.collector[index];
  if (!r) return { ok: false, reason: '없는 요청입니다' };
  if (r.type === 'runes') {
    if ((p.runeStorage[r.rune] ?? 0) < r.count) return { ok: false, reason: '석판이 부족합니다' };
    for (let i = 0; i < r.count; i++) takeRune(p, r.rune);
  } else if (r.type === 'bulk') {
    const c = bulkCandidates(p, r);
    if (c.length < r.count) return { ok: false, reason: `창고에 맞는 장비가 부족합니다 (${c.length}/${r.count}, 잠긴 것 제외)` };
    for (const it of c) p.stash.remove(it.uid);
  } else if (!item || !requestMatches(r, item)) return { ok: false, reason: '요청과 맞지 않는 물건입니다' };
  const spec = r.type === 'bulk' ? (SALVAGE.bulk.reward as unknown as Record<string, number | [number, number]>) : HIDEOUT.collector.types.find((t) => t.type === r.type)!.reward;
  p.collector.splice(index, 1);
  return { ok: true, reward: payReward(p, spec, rng) };
}

// ---------- 후원 재단 의뢰 ----------
export type Quest = { id: number; type: string; depth?: number; count?: number; done: boolean };
export function describeQuest(q: Quest) {
  switch (q.type) {
    case 'extractDepth': return `지하 ${q.depth}층 이상에서 탈출`;
    case 'sealedExtract': return '무너진 갱으로 탈출';
    case 'elites': return `한 판에 정예 ${q.count}마리 처치 후 탈출`;
    case 'bowBoss': return '활로 저주받은 대제사장 처치 후 탈출';
    case 'runewordExtract': return `고대 주문을 낀 채 지하 ${q.depth}층 이상에서 탈출`;
    case 'breakables': return `한 판에 파괴 오브젝트 ${q.count}개 부수고 탈출`;
    case 'rareBreakable': return '드문 오브젝트(빛나는 것)를 열고 탈출';
    case 'digs': return `한 판에 발굴 ${q.count}회 성공 후 탈출`;
    default: return q.type;
  }
}
export function makeQuest(rng: Rng): Quest {
  const types = HIDEOUT.quests.types;
  const t = types[Number(rng.weighted(types.map((x, i) => [String(i), x.weight] as [string, number])))];
  const q: Quest = { id: rng.int(1, 1e9), type: t.type, done: false };
  if (t.depth !== undefined) q.depth = Array.isArray(t.depth) ? rng.int(t.depth[0], t.depth[1]) : t.depth;
  if (t.count) q.count = rng.int(t.count[0], t.count[1]);
  return q;
}
export function fillQuests(p: Profile, rng: Rng) {
  while (p.quests.length < HIDEOUT.quests.active) p.quests.push(makeQuest(rng));
}
/** 판 결과 요약 (정산 시) */
export interface RunReport { outcome: 'extract' | 'death'; via: 'boss' | 'sealed'; depth: number; elites: number; bowBoss: boolean; runewordWorn: boolean; value: number; breakables?: number; rareOpened?: number; digs?: number }
/** 이번 판으로 완료된 의뢰를 표시하고 목록 반환 */
export function evaluateQuests(p: Profile, rep: RunReport): Quest[] {
  if (rep.outcome !== 'extract') return [];
  const done: Quest[] = [];
  for (const q of p.quests) {
    if (q.done) continue;
    const ok =
      (q.type === 'extractDepth' && rep.depth >= (q.depth ?? 1)) ||
      (q.type === 'sealedExtract' && rep.via === 'sealed') ||
      (q.type === 'elites' && rep.elites >= (q.count ?? 99)) ||
      (q.type === 'bowBoss' && rep.bowBoss) ||
      (q.type === 'runewordExtract' && rep.runewordWorn && rep.depth >= (q.depth ?? 1)) ||
      (q.type === 'breakables' && (rep.breakables ?? 0) >= (q.count ?? 99)) ||
      (q.type === 'rareBreakable' && (rep.rareOpened ?? 0) >= 1) ||
      (q.type === 'digs' && (rep.digs ?? 0) >= (q.count ?? 99));
    if (ok) { q.done = true; done.push(q); }
  }
  return done;
}
export function claimQuest(p: Profile, index: number, rng: Rng): { ok: true; reward: Reward } | { ok: false; reason: string } {
  const q = p.quests[index];
  if (!q?.done) return { ok: false, reason: '아직 완료되지 않았습니다' };
  const spec = HIDEOUT.quests.types.find((t) => t.type === q.type)!.reward;
  p.quests.splice(index, 1, makeQuest(rng));
  return { ok: true, reward: payReward(p, spec, rng, museumEffect(p, 'questRewardMul')) };   // 박물관 명성: 후원 재단 보상 상승
}
/** 방문당 1회 교체 (출발하면 초기화) */
export function rerollQuest(p: Profile, index: number, rng: Rng): boolean {
  if (p.questRerollUsed >= HIDEOUT.quests.rerollsPerVisit || !p.quests[index] || p.quests[index].done) return false;
  p.quests[index] = makeQuest(rng);
  p.questRerollUsed++;
  return true;
}

// ---------- 기록 · 박물관 ----------
/** 신기록 갱신. 반환: 새로 갱신된 항목 */
export function updateRecords(p: Profile, rep: RunReport) {
  const out: string[] = [];
  if (rep.outcome === 'extract' && rep.value > p.records.bestExtractValue) { p.records.bestExtractValue = rep.value; out.push('최고 가치 탈출'); }
  if (rep.depth > p.records.bestDepthRecorded) { p.records.bestDepthRecorded = rep.depth; out.push('최고 층'); }
  return out;
}
export function exhibit(p: Profile, item: Item): boolean {
  if (isSupply(item)) return false;
  if (p.gallery.length >= museumEffect(p, 'displaySlots')) return false;
  p.gallery.push(item);
  return true;
}
export function unexhibit(p: Profile, index: number): boolean {
  const it = p.gallery[index];
  if (!it || !p.stash.add(it)) return false;
  p.gallery.splice(index, 1);
  return true;
}
export { CARDS };
