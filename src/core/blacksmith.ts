// 대장간: 각인 홈 파기 · 품질 올리기 · 고대 주문 해체 · 재련 · 창고 확장 (Phaser 비의존 — 단위 테스트 대상)
import blacksmithJson from '../data/blacksmith.json';
import { altCost, formatMaterials, payMaterials } from './salvage';
import facilitiesJson from '../data/facilities.json';
import { getBase, getRuneword, QUALITIES } from './data';
import { maxSocketsFor } from './items';
import { rollMainSkill, weaponTypeOf } from './weapons';
import { rollRunewordValues } from './runewords';
import { addRunes, takeRune, type Profile } from './save';
import type { Rng } from './rng';
import type { EquipItem, Quality } from './types';

export const BLACKSMITH = blacksmithJson as unknown as {
  socketPunch: { baseCost: number; growth: number };
  qualityUpgrade: { cost: Partial<Record<Quality, number>>; chance: Partial<Record<Quality, number>> };
  dismantle: { cost: number; recoverRatio: number; minRunes: number };
  reroll: { cost: number; runeCost: number };
  stashExpand: { baseCost: number; growth: number; rowsPerPurchase: number; maxPurchases: number };
  mainReroll: { baseCost: number; growth: number };
};

export type SmithResult = { ok: true; msg: string; success?: boolean; runes?: string[] } | { ok: false; reason: string };
const fail = (reason: string): SmithResult => ({ ok: false, reason });
/** 시설: 대장간 단계별 비용 배율 */
const costMul = (p?: Profile) => facilitiesJson.facilities.blacksmith.effects.costMul[p?.facilities?.blacksmith ?? 0] ?? 1;
const qualityBonus = (p?: Profile) => facilitiesJson.facilities.blacksmith.effects.qualityBonus[p?.facilities?.blacksmith ?? 0] ?? 0;
const mainRerollMul = (p?: Profile) => facilitiesJson.facilities.blacksmith.effects.mainRerollMul[p?.facilities?.blacksmith ?? 0] ?? 1;
function pay(p: Profile, cost: number) {
  if (p.gold < cost) return false;
  p.gold -= cost;
  return true;
}

// ---------- 각인 홈 파기 ----------
export function socketPunchCost(item: EquipItem, p?: Profile) {
  const c = BLACKSMITH.socketPunch;
  return Math.round(c.baseCost * Math.pow(c.growth, item.sockets) * costMul(p));
}
export function canPunch(item: EquipItem): string | null {
  if (item.supply) return '보급품은 대장간에서 다룰 수 없습니다';
  if (item.corrupted) return '저주받은 장비는 대장간에서 다룰 수 없습니다';
  if (item.rarity !== 'normal') return '일반 등급 아이템만 각인 홈을 팔 수 있습니다';
  if (item.runeword) return '고대 주문 아이템은 각인 홈을 팔 수 없습니다';
  if (item.sockets >= maxSocketsFor(item)) return `최대 각인 홈(${maxSocketsFor(item)})입니다`;
  return null;
}
export function punchSocket(p: Profile, item: EquipItem, useMaterials = false): SmithResult {
  const why = canPunch(item); if (why) return fail(why);
  const cost = socketPunchCost(item, p);
  if (useMaterials) { const c = altCost('socketPunch', item)!; if (!payMaterials(p, c)) return fail(`재료가 부족합니다 (${formatMaterials(c)})`); }
  else if (!pay(p, cost)) return fail(`골드가 부족합니다 (${cost})`);
  item.sockets++;
  return { ok: true, msg: `각인 홈 ${item.sockets}개` };
}

// ---------- 품질 올리기 ----------
export function nextQuality(q: Quality | undefined): Quality | null {
  const i = QUALITIES.findIndex((x) => x.id === (q ?? 'normal'));
  return QUALITIES[i + 1]?.id ?? null;
}
export function qualityUpgradeInfo(item: EquipItem, p?: Profile) {
  const cur = item.quality ?? 'normal';
  const next = nextQuality(cur);
  return next ? { next, cost: Math.round((BLACKSMITH.qualityUpgrade.cost[cur] ?? 0) * costMul(p)), chance: Math.min(1, (BLACKSMITH.qualityUpgrade.chance[cur] ?? 0) + qualityBonus(p)) } : null;
}
export function upgradeQuality(p: Profile, item: EquipItem, rng: Rng, useMaterials = false): SmithResult {
  if (item.corrupted) return fail('저주받은 장비는 대장간에서 다룰 수 없습니다');
  const info = qualityUpgradeInfo(item, p);
  if (!info) return fail('이미 최고 품질입니다');
  if (useMaterials) { const c = altCost('qualityUpgrade', item); if (!c || !payMaterials(p, c)) return fail(`재료가 부족합니다 (${c ? formatMaterials(c) : '-'})`); }
  else if (!pay(p, info.cost)) return fail(`골드가 부족합니다 (${info.cost})`);
  if (!rng.chance(info.chance)) return { ok: true, success: false, msg: `실패 — ${useMaterials ? '재료' : '골드'}만 소모되었습니다` };
  item.quality = info.next;
  return { ok: true, success: true, msg: '품질 상승' };
}

// ---------- 고대 주문 해체 ----------
/** 회수 개수: 박힌 석판의 recoverRatio 배(내림), 최소 minRunes */
export function dismantleRecoverCount(n: number) {
  const d = BLACKSMITH.dismantle;
  return Math.max(d.minRunes, Math.floor(n * d.recoverRatio));
}
export const dismantleCost = (p?: Profile) => Math.round(BLACKSMITH.dismantle.cost * costMul(p));
export function dismantle(p: Profile, item: EquipItem, rng: Rng, useMaterials = false): SmithResult {
  if (item.corrupted) return fail('저주받은 장비는 대장간에서 다룰 수 없습니다');
  if (!item.runeword) return fail('고대 주문 아이템이 아닙니다');
  if (useMaterials) { const c = altCost('dismantle', item)!; if (!payMaterials(p, c)) return fail(`재료가 부족합니다 (${formatMaterials(c)})`); }
  else if (!pay(p, dismantleCost(p))) return fail(`골드가 부족합니다 (${dismantleCost(p)})`);
  const runes = rng.shuffle([...item.socketed]).slice(0, dismantleRecoverCount(item.socketed.length));
  addRunes(p, runes);
  item.runeword = undefined; item.rwRolls = undefined; item.socketed = [];
  item.name = getBase(item.baseId).name;
  return { ok: true, msg: `석판 ${runes.length}개 회수`, runes };
}

// ---------- 재련 ----------
export function rerollCost(item: EquipItem, p?: Profile) {
  return { gold: Math.round(BLACKSMITH.reroll.cost * costMul(p)), rune: item.runeword ? getRuneword(item.runeword).runes[0] : null, runeCount: BLACKSMITH.reroll.runeCost };
}
export function reroll(p: Profile, item: EquipItem, rng: Rng): SmithResult {
  if (item.corrupted) return fail('저주받은 장비는 대장간에서 다룰 수 없습니다');
  if (!item.runeword) return fail('고대 주문 아이템이 아닙니다');
  const c = rerollCost(item, p);
  if ((p.runeStorage[c.rune!] ?? 0) < c.runeCount) return fail(`석판 보관함에 재료 석판이 없습니다`);
  if (p.gold < c.gold) return fail(`골드가 부족합니다 (${c.gold})`);
  p.gold -= c.gold;
  for (let i = 0; i < c.runeCount; i++) takeRune(p, c.rune!);
  rollRunewordValues(item, rng);
  return { ok: true, msg: '수치를 다시 굴렸습니다' };
}

// ---------- 창고 확장 ----------
export function stashExpandCost(p: Profile) {
  const c = BLACKSMITH.stashExpand;
  if (p.stashUpgrades >= c.maxPurchases) return null;
  return Math.round(c.baseCost * Math.pow(c.growth, p.stashUpgrades));
}
export function expandStash(p: Profile): SmithResult {
  const cost = stashExpandCost(p);
  if (cost === null) return fail('더 이상 확장할 수 없습니다');
  if (!pay(p, cost)) return fail(`골드가 부족합니다 (${cost})`);
  p.stashUpgrades++;
  p.stash.resize(p.stash.cols, p.stash.rows + BLACKSMITH.stashExpand.rowsPerPurchase);
  return { ok: true, msg: `창고 ${p.stash.cols}×${p.stash.rows}` };
}

// ---------- 주력 스킬 재굴림 ----------
export function mainRerollCost(item: EquipItem, p?: Profile) {
  const c = BLACKSMITH.mainReroll;
  return Math.round(c.baseCost * Math.pow(c.growth, item.mainRerolls ?? 0) * costMul(p) * mainRerollMul(p));
}
export function rerollMainSkill(p: Profile, item: EquipItem, rng: Rng, useMaterials = false): SmithResult {
  const t = weaponTypeOf(item);
  if (item.corrupted) return fail('저주받은 장비는 대장간에서 다룰 수 없습니다');
  if (!t) return fail('무기만 주력 스킬을 다시 굴릴 수 있습니다');
  const cost = mainRerollCost(item, p);
  if (useMaterials) { const c = altCost('mainReroll', item)!; if (!payMaterials(p, c)) return fail(`재료가 부족합니다 (${formatMaterials(c)})`); }
  else if (!pay(p, cost)) return fail(`골드가 부족합니다 (${cost})`);
  item.mainSkill = rollMainSkill(rng, t, item.mainSkill);
  item.mainRerolls = (item.mainRerolls ?? 0) + 1;
  return { ok: true, msg: '주력 스킬이 바뀌었습니다' };
}
