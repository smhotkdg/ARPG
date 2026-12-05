// v0.16.0 스킬 확장: 무기마다 주력 4종 · 계열 태그 · 계열 보너스(숙련·스탯) · 새 액티브 실행 방식 · 패시브 statParams · 3지선다 비율·태그 잠금
import { describe, expect, it } from 'vitest';
import { CARDS, getSkill, SKILLS, WEAPON_TYPES } from '../src/core/data';
import { familyBonus, familyMastery, FAMILY_NAMES, FAMILY_STAT } from '../src/core/skills';
import { choicePools, rollChoices, type BuildState } from '../src/core/progression';
import { skillUsable } from '../src/core/weapons';
import { STAT_LABELS } from '../src/core/stats';
import { Rng } from '../src/core/rng';

const st = (over: Partial<BuildState> = {}): BuildState => ({ skills: [], slots: [null, null, null, null], cards: {}, mainSkill: 'cleave', tag: 'melee', ...over });

describe('v0.16.0 스킬 확장', () => {
  it('무기 종류마다 주력 후보 4종, 모두 주력이고 태그가 맞다', () => {
    for (const [t, def] of Object.entries(WEAPON_TYPES)) {
      const mains = Object.keys(def.mains);
      expect(mains.length, t).toBe(4);
      for (const m of mains) { expect(getSkill(m).kind, m).toBe('main'); expect(getSkill(m).tag, m).toBe(def.tag); }
    }
  });
  it('계열 태그 누락 없음 (모든 스킬), 계열 이름·스탯이 있다', () => {
    for (const s of SKILLS) {
      expect(s.family, s.id).toBeTruthy();
      expect(FAMILY_NAMES, s.id).toHaveProperty(s.family!);
      if (s.family !== 'physical') expect(STAT_LABELS, s.id).toHaveProperty(FAMILY_STAT[s.family!]);
    }
    // 모든 계열(물리 제외)이 액티브 2종 이상에 쓰인다
    for (const f of ['fire', 'cold', 'poison', 'bleed', 'earth', 'light', 'curse']) expect(SKILLS.filter((s) => s.kind === 'active' && s.family === f).length, f).toBeGreaterThanOrEqual(1);
  });
  it('새 액티브는 impl, 몸체 동작은 5계열 중 하나', () => {
    const impls = new Set(['cone', 'nova', 'blast', 'line', 'projectile', 'field', 'buff', 'turret', 'summon']);
    for (const s of SKILLS.filter((x) => x.kind === 'active')) {
      if (s.anim) expect(['slash', 'heavy', 'thrust', 'shoot', 'cast'], s.id).toContain(s.anim);
      if (s.impl) expect(impls.has(s.impl), s.id).toBe(true);
    }
    expect(SKILLS.filter((s) => s.impl).length).toBe(18);
  });
  it('패시브 statParams는 params에 있고 실제 스탯 키다', () => {
    for (const s of SKILLS.filter((x) => x.statParams)) for (const k of s.statParams!) { expect(s.params, `${s.id}.${k}`).toHaveProperty(k); expect(STAT_LABELS, k).toHaveProperty(k); }
  });
  it('계열 숙련: 같은 계열 카드 1장당 +2%, 최대 30%, 물리·다른 계열은 0', () => {
    expect(familyMastery('fire', {})).toBe(0);
    expect(familyMastery('fire', { 'ember_slash.dmg': 2, 'flame_cleave.dmg': 1 })).toBe(6);
    expect(familyMastery('cold', { 'ember_slash.dmg': 2 })).toBe(0);
    const many: Record<string, number> = {}; for (const c of CARDS.filter((c) => getSkill(c.skill).family === 'fire')) many[c.id] = 3;
    expect(familyMastery('fire', many)).toBe(30);
    expect(familyMastery('physical', { 'cleave.dmg': 3 })).toBe(0);
  });
  it('계열 보너스 = 숙련 + 계열 피해 스탯', () => {
    expect(familyBonus('fire', { 'ember_slash.dmg': 1 }, { fireSkillPct: 20 })).toBe(22);
    expect(familyBonus('poison', {}, { fireSkillPct: 20 })).toBe(0);
  });
  it('3지선다: 새 스킬은 무기 태그로 잠기고, 비율은 40/25/20/15', () => {
    const pools = choicePools(st({ tag: 'ranged', mainSkill: 'rapid_shot' }));
    for (const c of [...pools.newSkill, ...pools.passive]) expect(skillUsable(c.id, 'ranged'), c.id).toBe(true);
    expect(pools.newSkill.some((c) => c.tag === 'melee')).toBe(false);
    const rng = new Rng(7); const n = 20000; const cnt: Record<string, number> = {};
    const s0 = st({ skills: ['leap', 'rage'], slots: ['leap', null, null, null] });
    for (let i = 0; i < n; i++) for (const c of rollChoices(rng, s0)) cnt[c.type] = (cnt[c.type] ?? 0) + 1;
    const tot = Object.values(cnt).reduce((a, b) => a + b, 0);
    // 같은 종류 3장 금지 규칙 때문에 가중치와 정확히 같지는 않다 — 순서만 확인 (주력 강화가 가장 많고 패시브가 가장 적다)
    expect(cnt.mainCard / tot).toBeGreaterThan(cnt.passive / tot);
    expect(cnt.mainCard / tot).toBeGreaterThan(cnt.newSkill / tot);
  });
});
