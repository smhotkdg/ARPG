// 한 판(런) 동안 유지되는 상태. 맵 이동 시에도 유지되고 런이 끝나면 버려진다.
import type { Equipment, EquipItem, Slot } from '../core/types';
import { SKILL_CONFIG, getBase } from '../core/data';
import { createItem } from '../core/items';
import { Inventory } from '../core/inventory';

export class RunState {
  level = 1;
  xp = 0;
  skills: Record<string, number> = { [SKILL_CONFIG.startingSkill]: 1 };
  slots: (string | null)[] = [SKILL_CONFIG.startingSkill, null, null, null];
  hp = -1;    // -1: 최대치로 시작
  mana = -1;
  equipment: Equipment = { weapon: createItem('short_sword', 'normal'), helm: null, armor: createItem('quilted_armor', 'normal'), shield: createItem('buckler', 'normal'), gloves: null };
  inventory = new Inventory(10, 6);
  kills = 0;
  gold = 0;
  mapIndex = 0;     // 0~2 필드, 3 보스방
  tier = 0;         // 0: 1막, 1+: 강화판
  startTime = Date.now();
  runesFound: string[] = [];        // 이번 판에 주운 룬 (기록용)
  runewordsCompleted: string[] = [];
  fragmentsFound = 0;
}

export let run = new RunState();
export function newRun() { run = new RunState(); return run; }

/** 인벤토리 아이템 장착 (기존 장비와 교체). 성공 여부 반환 */
export function equipFromInventory(item: EquipItem): boolean {
  const slot = getBase(item.baseId).slot;
  const entry = run.inventory.get(item.uid);
  if (!entry) return false;
  const prev = run.equipment[slot];
  run.inventory.remove(item.uid);
  run.equipment[slot] = item;
  if (prev) {
    if (run.inventory.canPlace(prev, entry.x, entry.y)) run.inventory.place(prev, entry.x, entry.y);
    else if (!run.inventory.add(prev)) {
      // 공간 없음 → 원상복구
      run.equipment[slot] = prev;
      run.inventory.place(item, entry.x, entry.y);
      return false;
    }
  }
  return true;
}

export function unequip(slot: Slot, at?: { x: number; y: number }): boolean {
  const it = run.equipment[slot];
  if (!it) return false;
  if (at) { if (!run.inventory.canPlace(it, at.x, at.y)) return false; run.inventory.place(it, at.x, at.y); }
  else if (!run.inventory.add(it)) return false;
  run.equipment[slot] = null;
  return true;
}
