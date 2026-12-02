// 한 판(런) 동안 유지되는 상태. 맵 이동 시에도 유지되고 런이 끝나면 버려진다.
import type { Equipment } from '../core/types';
import { SKILL_CONFIG } from '../core/data';
import { createItem } from '../core/items';

export class RunState {
  level = 1;
  xp = 0;
  skills: Record<string, number> = { [SKILL_CONFIG.startingSkill]: 1 };
  slots: (string | null)[] = [SKILL_CONFIG.startingSkill, null, null, null];
  hp = -1;    // -1: 최대치로 시작
  mana = -1;
  equipment: Equipment = { weapon: createItem('short_sword', 'normal'), helm: null, armor: null, shield: null, gloves: null };
  kills = 0;
  gold = 0;
  mapIndex = 0;     // 0~2 필드, 3 보스방
  tier = 0;         // 0: 1막, 1+: 강화판
  startTime = Date.now();
}

export let run = new RunState();
export function newRun() { run = new RunState(); return run; }
