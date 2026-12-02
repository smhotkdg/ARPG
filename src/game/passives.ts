// 패시브 스킬: 보유 + 현재 무기 태그로 사용 가능할 때만 동작
import { getMod, skillMods, skillParams } from '../core/skills';
import { skillUsable, weaponTag } from '../core/weapons';
import type { Effect, StatKey } from '../core/types';
import { run } from './RunState';

export const passiveOn = (id: string) => run.skills.includes(id) && skillUsable(id, weaponTag(run.equipment));
export const passiveParams = (id: string) => skillParams(id, run.cards);
export const passiveMod = (id: string, mod: string) => (passiveOn(id) ? getMod(id, run.cards, mod) : null);

/** 스탯형 패시브 효과 (computeStats의 buffs로 들어간다) */
export function passiveEffects(): Effect[] {
  const out: Effect[] = [];
  if (passiveOn('iron_skin')) { const p = passiveParams('iron_skin'); out.push({ stat: 'damageReductionPct', value: p.damageReductionPct }, { stat: 'armor', value: Math.round(p.armor) }); }
  if (passiveOn('sharp_blades')) { const p = passiveParams('sharp_blades'); out.push({ stat: 'critChance', value: p.critChance }, { stat: 'critDamage', value: p.critDamage }); }
  // 변형 카드 중 statBonus(고정 스탯 보너스)
  for (const id of run.skills) {
    if (!passiveOn(id)) continue;
    for (const m of skillMods(id, run.cards)) if (m.mod === 'statBonus') for (const [k, v] of Object.entries(m.params)) out.push({ stat: k as StatKey, value: v });
  }
  return out;
}
