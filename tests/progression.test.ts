import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { activeCount, applySkillChoice, rollSkillChoices } from '../src/core/progression';
import { xpToNext } from '../src/core/stats';
import { skillParams } from '../src/core/skills';

describe('레벨업 스킬 선택', () => {
  it('3개 중복 없는 선택지, 가진 스킬은 강화로 표시', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 200; i++) {
      const c = rollSkillChoices(rng, { bash: 1 });
      expect(c).toHaveLength(3);
      expect(new Set(c.map((x) => x.skillId)).size).toBe(3);
      for (const x of c) expect(x.isUpgrade).toBe(x.skillId === 'bash');
    }
  });
  it('액티브 4개가 차면 새 액티브는 나오지 않음', () => {
    const rng = new Rng(2);
    const skills = { bash: 1, whirlwind: 1, leap: 1, rend: 1 };
    expect(activeCount(skills)).toBe(4);
    for (let i = 0; i < 200; i++) for (const c of rollSkillChoices(rng, skills)) expect(['bash', 'whirlwind', 'leap', 'rend', 'rage']).toContain(c.skillId);
  });
  it('새 액티브는 빈 슬롯에, 패시브는 슬롯 없이', () => {
    const skills: Record<string, number> = { bash: 1 }; const slots: (string | null)[] = ['bash', null, null, null];
    applySkillChoice(skills, slots, 'leap'); applySkillChoice(skills, slots, 'rage'); applySkillChoice(skills, slots, 'bash');
    expect(slots).toEqual(['bash', 'leap', null, null]);
    expect(skills).toEqual({ bash: 2, leap: 1, rage: 1 });
  });
  it('강화 단계마다 수치 증가', () => {
    expect(skillParams('bash', 3).damage).toBe(190 + 35 * 2);
  });
  it('경험치 곡선 단조 증가', () => {
    for (let l = 1; l < 30; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
  });
});
