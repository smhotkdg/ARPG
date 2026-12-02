// 아이템 생성 (M1: 최소 버전 — 일반 아이템)
import { getBase } from './data';
import type { EquipItem, Rarity } from './types';

let uidCounter = 1;
export const nextUid = () => uidCounter++;

export function createItem(baseId: string, rarity: Rarity = 'normal'): EquipItem {
  const base = getBase(baseId);
  return { kind: 'equip', uid: nextUid(), baseId, rarity, name: base.name, affixes: [], sockets: 0, socketed: [] };
}
