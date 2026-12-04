// v0.15.0 전투 규칙: 기력 생성·소모, 무력화 게이지(축적·감쇠·면역), 반응 판정, 피해 숫자 합산, 학살 연쇄
import { describe, expect, it } from 'vitest';
import {
  addStagger, COMBAT_CFG, DamageMerger, decayStagger, hitTier, isOverkill, isStaggered, manaFromHit, MassacreChain, newStagger, reactionsFor, showDamageNumber,
  type StatusSet,
} from '../src/core/combat';
import { computeStats } from '../src/core/stats';

const R = COMBAT_CFG.resource;
const none: StatusSet = { frozen: false, bleed: false, burn: false, poison: false, stun: false, staggered: false, knockdown: false };

describe('자원 루프', () => {
  it('첫 대상 perHit, 추가 대상은 적게, 휘두름당 상한', () => {
    expect(manaFromHit(0, 0)).toBe(R.perHit);
    expect(manaFromHit(1, R.perHit)).toBe(R.perExtraTarget);
    let got = 0; for (let i = 0; i < 20; i++) got += manaFromHit(i, got);
    expect(got).toBeCloseTo(R.maxPerSwing, 5);
  });
  it('원거리는 배율, 기력 생성 %는 양과 상한을 함께 올림', () => {
    expect(manaFromHit(0, 0, { ranged: true })).toBeCloseTo(R.perHit * R.rangedMul);
    expect(manaFromHit(0, 0, { genPct: 50 })).toBeCloseTo(R.perHit * 1.5);
    let got = 0; for (let i = 0; i < 30; i++) got += manaFromHit(i, got, { genPct: 50 });
    expect(got).toBeCloseTo(R.maxPerSwing * 1.5, 5);
  });
  it('자연 회복은 크게 줄었다 (기본 스탯)', () => {
    const s = computeStats({ level: 1, equipment: {} });
    expect(s.manaRegen).toBeCloseTo(R.manaRegen);
    expect(s.manaRegen).toBeLessThan(1);
  });
  it('주력 3~5회 → 액티브 1회 리듬 (기본 액티브 비용 15~20, 한 번에 적 2명)', () => {
    const perSwing = manaFromHit(0, 0) + manaFromHit(1, R.perHit);
    expect(15 / perSwing).toBeGreaterThanOrEqual(3);
    expect(20 / perSwing).toBeLessThanOrEqual(5);
  });
});

describe('무력화 게이지', () => {
  it('쌓이면 무력화, 무력화 중엔 쌓이지 않음', () => {
    const s = newStagger(1000, 'elite');
    expect(s.max).toBeCloseTo(1000 * COMBAT_CFG.stagger.hpRatio.elite);
    expect(addStagger(s, s.max * 0.5, 1, 'elite')).toBe(false);
    expect(s.value).toBeCloseTo(s.max * 0.5);
    expect(addStagger(s, s.max * 0.6, 2, 'elite')).toBe(true);
    expect(isStaggered(s, 2.1)).toBe(true);
    expect(s.value).toBe(0);
    expect(addStagger(s, 999, 2.5, 'elite')).toBe(false);
    expect(s.value).toBe(0);
    expect(isStaggered(s, 2 + COMBAT_CFG.stagger.duration.elite + 0.01)).toBe(false);
  });
  it('끝난 뒤 면역 기간엔 조금만 쌓임', () => {
    const s = newStagger(1000, 'boss');
    addStagger(s, s.max, 0, 'boss');
    const after = s.until + 0.1;
    addStagger(s, s.max * 0.5, after, 'boss');
    expect(s.value).toBeCloseTo(s.max * 0.5 * COMBAT_CFG.stagger.immuneGainMul);
    const later = s.immuneUntil + 0.1;
    const v0 = s.value;
    addStagger(s, s.max * 0.1, later, 'boss');
    expect(s.value).toBeCloseTo(v0 + s.max * 0.1);
  });
  it('한동안 안 맞으면 감쇠', () => {
    const s = newStagger(1000, 'elite');
    addStagger(s, s.max * 0.5, 0, 'elite');
    decayStagger(s, 1, 1); expect(s.value).toBeCloseTo(s.max * 0.5);   // 아직 decayDelay 전
    decayStagger(s, 10, 1); expect(s.value).toBeCloseTo(s.max * (0.5 - COMBAT_CFG.stagger.decayPerSec));
  });
});

describe('피격 반응 단계', () => {
  it('비율에 따라 움찔 → 밀려남 → 넘어짐, 정예는 넘어지지 않음', () => {
    const c = COMBAT_CFG.reactions;
    expect(hitTier(c.flinch * 50, 100)).toBe('none');
    expect(hitTier(c.flinch * 100 + 0.1, 100)).toBe('flinch');
    expect(hitTier(c.push * 100 + 0.1, 100)).toBe('push');
    expect(hitTier(c.knockdown * 100 + 0.1, 100)).toBe('knockdown');
    expect(hitTier(c.knockdown * 100 + 0.1, 100, { canFall: false })).toBe('push');
    expect(hitTier(c.knockdown * c.strongKnockdownMul * 100 + 0.1, 100, { strong: true })).toBe('knockdown');
  });
  it('오버킬: 남은 체력의 2배 이상', () => {
    expect(isOverkill(20, 10)).toBe(true);
    expect(isOverkill(19, 10)).toBe(false);
  });
});

describe('상태 반응 판정', () => {
  const ids = (st: Partial<StatusSet>, hit: Record<string, boolean>) => reactionsFor({ ...none, ...st }, hit).map((r) => r.id);
  it('빙결 + 강한 타격 = 파쇄', () => { expect(ids({ frozen: true }, { strong: true })).toContain('shatter'); expect(ids({ frozen: true }, {})).not.toContain('shatter'); });
  it('출혈 + 치명타 = 동맥 절단', () => { expect(ids({ bleed: true }, { crit: true })).toEqual(['arterial']); });
  it('화염 + 독 = 독연 폭발 (타격 조건 없음)', () => { expect(ids({ burn: true, poison: true }, {})).toContain('toxic_blast'); expect(ids({ burn: true }, {})).toEqual([]); });
  it('기절·무력화 + 처형 = 확정 치명타', () => {
    expect(ids({ stun: true }, { execute: true })).toContain('sure_crit');
    expect(ids({ staggered: true }, { execute: true })).toContain('sure_crit');
    expect(ids({}, { execute: true })).toEqual([]);
  });
  it('넘어짐 + 함정 = 넘어진 시간 2배', () => { expect(ids({ knockdown: true }, { trap: true })).toEqual(['trap_fall']); });
});

describe('피해 숫자 합산', () => {
  it('0.3초 안의 같은 대상 피해는 하나로', () => {
    const m = new DamageMerger(0.3);
    expect(m.add(1, 10, 0).action).toBe('new');
    const u = m.add(1, 5, 0.2, { crit: true });
    expect(u.action).toBe('update'); expect(u.entry.total).toBe(15); expect(u.entry.crit).toBe(true);
    expect(m.add(1, 5, 0.35).action).toBe('new');
    expect(m.add(2, 5, 0.36).action).toBe('new');
  });
  it('반응 피해는 따로', () => {
    const m = new DamageMerger(0.3);
    m.add(1, 10, 0);
    expect(m.add(1, 30, 0.1, { kind: 'reaction' }).action).toBe('new');
  });
  it('표시 설정', () => {
    expect(showDamageNumber('off', {})).toBe(false);
    expect(showDamageNumber('crit', {})).toBe(false);
    expect(showDamageNumber('crit', { crit: true })).toBe(true);
    expect(showDamageNumber('crit', { kind: 'reaction' })).toBe(true);
    expect(showDamageNumber('merged', {})).toBe(true);
  });
});

describe('학살 연쇄', () => {
  it('2초 안 연속 처치, 3번째부터 추가 경험치, 끊기면 결과', () => {
    const c = new MassacreChain();
    expect(c.kill(0)).toBe(0); expect(c.kill(1)).toBe(0);
    expect(c.kill(2)).toBe(COMBAT_CFG.massacre.xpPerKillPct);
    expect(c.kill(3.5)).toBe(COMBAT_CFG.massacre.xpPerKillPct * 2);
    expect(c.expire(4)).toBeNull();
    expect(c.expire(6)).toBe(4);
    expect(c.kill(7)).toBe(0);
  });
});
