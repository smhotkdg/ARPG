// 타르코프식 탈출 규칙 (Phaser 비의존 — 단위 테스트 대상)
//  - 출발: 반입 장비(loadout)를 들고 나간다. 안전 주머니는 비우고 출발.
//  - 탈출: 장비·가방·안전 주머니·석판·골드 전부 계정으로.
//  - 사망: 안전 주머니 내용물만 남고 나머지(반입 장비 포함)는 전부 잃는다.
import type { EquipItem } from './types';
import { ECONOMY, getBase } from './data';
import { createItem, itemValue } from './items';
import type { Inventory } from './inventory';
import { emptyEquipment, storeItem, type Profile } from './save';
import type { Equipment, Item } from './types';
import { SLOTS, equipSlotFor } from './types';

/** 한 판 동안 들고 다닌 것 */
export interface RunHaul { equipment: Equipment; bag: Inventory; safe: Inventory; gold: number; crystals?: number }

export interface Settlement {
  kept: Item[];                              // 계정으로 옮겨진 것
  lost: Item[];                              // 잃은 것
  autoSold: { item: Item; value: number }[]; // (v0.11.0부터 비어 있음 — 넘친 것은 임시 보관함으로)
  overflow: Item[];                           // v0.11.0 창고가 가득 차 임시 보관함으로 간 것
  returnedSupply: Item[];                     // v0.17.0 반납된 보급품 (장착 중이 아니었거나 반입 칸이 차 있어서)
  goldKept: number;
  goldLost: number;
  crystalsKept: number;
  crystalsLost: number;
}

/** 기본 보급: 빈 반입 슬롯에만 기본 장비를 무료로 장착 (v0.17.0: 보급품 표시 · 창고로는 보내지 않는다). 받은 개수 반환 */
export function grantBasicKit(p: Profile): number {
  let n = 0;
  for (const baseId of ECONOMY.basicKit) {
    const slot = equipSlotFor(getBase(baseId).slot, p.loadout);
    if (p.loadout[slot]) continue;
    const it = createItem(baseId, 'normal');
    it.quality = (ECONOMY as { basicKitQuality?: EquipItem['quality'] }).basicKitQuality ?? it.quality;
    it.supply = true;
    p.loadout[slot] = it; n++;
  }
  return n;
}

export { looksLikeSupply } from './items';

export const loadoutEmpty = (p: Profile) => SLOTS.every((s) => !p.loadout[s]);

/**
 * 출발 준비: 반입 장비를 꺼내 런 장비로 돌려준다.
 * 반입 장비가 하나도 없으면 기본 보급을 자동 장착(소프트락 방지).
 * 안전 주머니에 남은 것은 창고로 돌려보낸다.
 */
export function departLoadout(p: Profile): { equipment: Equipment; autoKit: boolean; returned: Item[] } {
  let autoKit = false;
  if (loadoutEmpty(p)) { grantBasicKit(p); autoKit = true; }
  const equipment = p.loadout;
  p.loadout = emptyEquipment();
  const returned = p.safePouch.clear();
  for (const it of returned) if (!(it.kind === 'equip' && it.supply) && !storeItem(p, it)) p.gold += itemValue(it);
  return { equipment, autoKit, returned };
}

/** 계정으로 옮기기. 장비는 빈 반입 슬롯 → 창고 순, 창고가 가득 차면 임시 보관함.
 *  v0.17.0 보급품: 장착 중이던 것은 빈 반입 슬롯으로만, 나머지는 반납(사라짐) */
function bankItems(p: Profile, items: Item[], s: Settlement, equipToLoadout: boolean) {
  for (const it of items) {
    if (equipToLoadout && it.kind === 'equip') {
      const slot = equipSlotFor(getBase(it.baseId).slot, p.loadout);
      if (!p.loadout[slot]) { p.loadout[slot] = it; s.kept.push(it); continue; }
    }
    if (it.kind === 'equip' && it.supply) { s.returnedSupply.push(it); continue; }
    if (storeItem(p, it)) s.kept.push(it);
    else { p.overflow.push(it); s.kept.push(it); s.overflow.push(it); }
  }
}

const equippedItems = (e: Equipment) => SLOTS.map((s) => e[s]).filter((x): x is NonNullable<typeof x> => !!x);

/** 탈출 성공: 전부 계정으로 */
export function settleExtract(p: Profile, h: RunHaul): Settlement {
  const s: Settlement = { kept: [], lost: [], autoSold: [], overflow: [], returnedSupply: [], goldKept: h.gold, goldLost: 0, crystalsKept: h.crystals ?? 0, crystalsLost: 0 };
  p.crystals += h.crystals ?? 0;
  bankItems(p, equippedItems(h.equipment), s, true);
  bankItems(p, [...h.bag.items(), ...h.safe.items()], s, false);
  p.gold += h.gold;
  p.stats.extracts++;
  return s;
}

/** 사망: 안전 주머니만 남는다 */
export function settleDeath(p: Profile, h: RunHaul): Settlement {
  const s: Settlement = { kept: [], lost: [...equippedItems(h.equipment), ...h.bag.items()], autoSold: [], overflow: [], returnedSupply: [], goldKept: 0, goldLost: h.gold, crystalsKept: 0, crystalsLost: h.crystals ?? 0 };
  bankItems(p, h.safe.items(), s, false);
  p.stats.deaths++;
  return s;
}

/** 탈출 선택 화면용 가방 요약 */
export interface HaulSummary { byRarity: Record<string, number>; runes: string[]; gold: number; value: number }
export function summarizeHaul(h: RunHaul): HaulSummary {
  const byRarity: Record<string, number> = {};
  const runes: string[] = [];
  let value = h.gold;
  for (const it of [...equippedItems(h.equipment), ...h.bag.items(), ...h.safe.items()]) {
    value += itemValue(it);
    if (it.kind === 'rune') { runes.push(it.runeId); continue; }
    if (it.kind === 'consumable') { byRarity.consumable = (byRarity.consumable ?? 0) + 1; continue; }
    const k = it.runeword ? 'runeword' : it.rarity;
    byRarity[k] = (byRarity[k] ?? 0) + 1;
  }
  return { byRarity, runes, gold: h.gold, value };
}
