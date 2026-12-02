// 레벨업 스킬 선택 (Phaser 비의존)
import { SKILLS, SKILL_CONFIG, getSkill } from './data';
import type { Rng } from './rng';

export interface SkillChoice { skillId: string; isUpgrade: boolean; nextRank: number }

export function activeCount(skills: Record<string, number>) {
  return Object.keys(skills).filter((id) => getSkill(id).type === 'active').length;
}

/** 레벨업 선택지 3개. 이미 가진 스킬은 강화(+1). 액티브 슬롯이 가득 차면 새 액티브는 제외. */
export function rollSkillChoices(rng: Rng, skills: Record<string, number>, count = SKILL_CONFIG.levelUpChoices): SkillChoice[] {
  const full = activeCount(skills) >= SKILL_CONFIG.activeSlots;
  const pool = SKILLS.filter((s) => skills[s.id] || s.type === 'passive' || !full);
  return rng.shuffle([...pool]).slice(0, count).map((s) => ({ skillId: s.id, isUpgrade: !!skills[s.id], nextRank: (skills[s.id] ?? 0) + 1 }));
}

/** 선택 적용: 새 액티브는 빈 슬롯(Q/W/E/R)에 배치 */
export function applySkillChoice(skills: Record<string, number>, slots: (string | null)[], skillId: string) {
  skills[skillId] = (skills[skillId] ?? 0) + 1;
  if (getSkill(skillId).type === 'active' && !slots.includes(skillId)) {
    const i = slots.indexOf(null);
    if (i >= 0) slots[i] = skillId;
  }
}
