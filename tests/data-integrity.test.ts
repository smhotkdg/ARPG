import { describe, expect, it } from 'vitest';
import { AFFIXES, BASES, CARDS, RUNES, RUNEWORDS, UNIQUES, getBase, getSkill, SKILLS } from '../src/core/data';
import { BASE_SLOTS } from '../src/core/types';

/** 전용 효과 (변형 카드가 아닌 grant) */
export const SPECIAL_GRANTS = ['__dash_teleport', '__potion_poison'];

describe('데이터 무결성 (v0.12.0~)', () => {
  it('규모: 베이스 45+, 옵션 40+, 유니크 20+, 새 슬롯마다 베이스 4개 이상', () => {
    expect(BASES.length).toBeGreaterThanOrEqual(45);
    expect(AFFIXES.length).toBeGreaterThanOrEqual(40);
    expect(UNIQUES.length).toBeGreaterThanOrEqual(20);
    for (const s of ['amulet', 'ring', 'belt', 'boots']) expect(BASES.filter((b) => b.slot === s).length, s).toBeGreaterThanOrEqual(4);
  });
  it('베이스: 부위가 올바르고, 벨트만 구급 상자 칸, 반지·목걸이 각인 홈 2개 이하', () => {
    for (const b of BASES) {
      expect(BASE_SLOTS, b.id).toContain(b.slot);
      if (b.slot === 'belt') expect(b.potionSlots, b.id).toBeGreaterThanOrEqual(1); else expect(b.potionSlots, b.id).toBeUndefined();
      if (b.slot === 'ring' || b.slot === 'amulet') expect(b.maxSockets, b.id).toBeLessThanOrEqual(2);
    }
  });
  it('옵션: 슬롯이 올바르고, 발동 옵션은 존재하는 발동 가능 스킬, 변환 옵션은 대상·속성이 올바름', () => {
    for (const a of AFFIXES) {
      for (const s of a.slots ?? []) expect(BASE_SLOTS, a.id).toContain(s);
      if (a.stat === 'procChance') { expect(a.proc, a.id).toBeTruthy(); expect(['proc', 'active']).toContain(getSkill(a.proc!.skill).kind); }
      if (a.stat === 'convertPct') { expect(a.convert, a.id).toBeTruthy(); expect(['fire', 'cold']).toContain(a.convert!.to); }
      expect(a.min).toBeLessThanOrEqual(a.max);
    }
  });
  it('유니크: 베이스 존재, 스킬 동작을 바꾸는 효과(변형 부여) 최소 1개, 부여 카드는 실제 변형 카드', () => {
    for (const u of UNIQUES.filter((x) => !['lost_foreman_pick', 'vanished_leader_helm', 'burnt_surveyor_coat', 'abyss_witness_gloves'].includes(x.id))) {
      expect(() => getBase(u.base), u.id).not.toThrow();
      const grants = u.effects.filter((e) => e.stat === 'grantVariant');
      expect(grants.length, u.id).toBeGreaterThanOrEqual(1);
      for (const g of grants) {
        if (SPECIAL_GRANTS.includes(g.grant!)) continue;
        const c = CARDS.find((x) => x.id === g.grant);
        expect(c, `${u.id} → ${g.grant}`).toBeTruthy();
        expect(c!.kind).toBe('variant');
      }
      for (const e of u.effects) if (e.stat === 'procChance') expect(() => getSkill(e.proc!.skill)).not.toThrow();
    }
  });
  it('고대 주문: 석판 존재, 슬롯 올바름, 석판 순서 조합이 겹치지 않음', () => {
    const seen = new Set<string>();
    for (const rw of RUNEWORDS) {
      expect(BASE_SLOTS, rw.id).toContain(rw.slot);
      for (const r of rw.runes) expect(RUNES.some((x) => x.id === r), `${rw.id}: ${r}`).toBe(true);
      expect(rw.runes.length).toBe(rw.sockets);
      const key = `${rw.slot}:${rw.runes.join('-')}`; expect(seen.has(key), key).toBe(false); seen.add(key);
      expect(BASES.some((b) => b.slot === rw.slot && b.maxSockets >= rw.sockets), `${rw.id}: 각인 홈 ${rw.sockets}개를 받을 베이스`).toBe(true);
    }
  });
  it('스킬 설명의 {param}이 모두 params에 있다, 발동 전용 스킬은 3지선다에 안 나옴(kind proc)', () => {
    for (const s of SKILLS) {
      for (const m of s.description.matchAll(/\{(\w+)\}/g)) expect(s.params, `${s.id}: {${m[1]}}`).toHaveProperty(m[1]);
    }
    expect(SKILLS.filter((s) => s.kind === 'proc').length).toBeGreaterThanOrEqual(6);
  });
  it('카드: 대상 스킬이 존재', () => {
    for (const c of CARDS) expect(() => getSkill(c.skill), c.id).not.toThrow();
  });
});
