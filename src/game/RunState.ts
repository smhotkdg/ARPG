// 한 판(런) 동안 유지되는 상태. 맵 이동 시에도 유지되고, 런이 끝나면 core/extraction 규칙으로 계정에 정산된다.
import type { Equipment, EquipItem, Slot } from '../core/types';
import { equipSlotFor } from '../core/types';
import { ECONOMY, SKILL_CONFIG, getBase } from '../core/data';
import { mainSkillOf, weaponTag } from '../core/weapons';
import type { BuildState } from '../core/progression';
import { Inventory } from '../core/inventory';
import { emptyEquipment } from '../core/save';
import type { RunHaul } from '../core/extraction';
import { RC } from '../core/rightClick';

export class RunState {
  level = 1;
  xp = 0;
  /** 보유한 액티브·패시브 (주력 스킬은 무기가 정한다) */
  skills: string[] = [];
  slots: (string | null)[] = Array(SKILL_CONFIG.activeSlots).fill(null);
  /** 강화 카드 (card id → 중첩). 주력 카드는 주력 스킬별로 보관되어 같은 주력 무기를 다시 들면 켜진다 */
  cards: Record<string, number> = {};
  refreshesLeft = SKILL_CONFIG.levelUp.refreshes;
  hp = -1;    // -1: 최대치로 시작
  mana = -1;
  equipment: Equipment = emptyEquipment();   // 출발 시 반입 장비로 채워진다
  inventory = new Inventory(10, 6);
  /** 안전 주머니: 죽어도 남는 칸 */
  safePouch = new Inventory(ECONOMY.safePouch.cols, ECONOMY.safePouch.rows);
  kills = 0;
  gold = 0;
  crystals = 0;     // 심연 파편 (탈출하면 계정으로, 죽으면 잃음)
  elitesKilled = 0; // 의뢰 판정용
  bossKilledWithBow = false;
  mapIndex = 0;     // 0~2 필드, 3 보스방
  depth = 1;        // 심연 단계 (1부터). 보스 처치 후 '더 깊이'를 고르면 +1
  startTime = Date.now();
  runesFound: string[] = [];        // 이번 판에 주운 석판 (기록용)
  runewordsCompleted: string[] = [];
  fragmentsFound = 0;
  /** v0.10.0 파괴 오브젝트 (의뢰 판정) */
  breakablesBroken = 0;
  rareOpened = 0;
  /** v0.10.0 미니맵 안개: 이 층(맵)에서 밝힌 타일. 맵마다 새로 만든다 */
  revealed: Uint8Array | null = null;
  /** v0.12.0 벨트에 보관한 구급 상자 */
  potions = 0;
  /** v0.18.0 랜턴 기름 (원정 시작 때 보급관이 일부 채워 줌) · 발굴 */
  oil = RC.light.oilStart;
  /** 층별 발굴 흔적 계획 (필드 구역 3곳 개수) — 층이 바뀌면 새로 */
  digPlan: { depth: number; zones: number[] } | null = null;
  /** 이번 판 발굴 성공(무너지지 않고 끝낸) 수 · 시도 수 (의뢰 판정·기록) */
  digsDone = 0;
  digsTried = 0;
}

export let run = new RunState();
export function newRun() { run = new RunState(); return run; }
/** 레벨업 선택용 빌드 상태 (run과 같은 배열·객체를 공유) */
export const buildState = (): BuildState => {
  const st = { skills: run.skills, slots: run.slots, cards: run.cards, mainSkill: mainSkillOf(run.equipment), tag: weaponTag(run.equipment) };
  return st;
};
/** 정산용: 이번 판에 들고 있는 것 */
export const runHaul = (): RunHaul => ({ equipment: run.equipment, bag: run.inventory, safe: run.safePouch, gold: run.gold, crystals: run.crystals });

/** 인벤토리 아이템 장착 (기존 장비와 교체). 성공 여부 반환 */
export function equipFromInventory(item: EquipItem): boolean {
  const slot = equipSlotFor(getBase(item.baseId).slot, run.equipment);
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
