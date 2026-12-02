import { describe, expect, it } from 'vitest';
import { computeStats, diffStats, itemEffects, PLAYER_BASE, RES_CAP } from '../src/core/stats';
import { createItem } from '../src/core/items';
import type { Equipment } from '../src/core/types';

const empty = (): Equipment => ({ weapon: null, helm: null, armor: null, shield: null, gloves: null });

describe('스탯 계산', () => {
  it('맨손 기본값', () => {
    const s = computeStats({ level: 1, equipment: empty() });
    expect(s.minDamage).toBe(PLAYER_BASE.unarmed.minDamage);
    expect(s.maxDamage).toBe(PLAYER_BASE.unarmed.maxDamage);
    expect(s.maxHp).toBe(PLAYER_BASE.maxHp);
  });

  it('무기 베이스 피해 + 피해% + 고정 피해', () => {
    const eq = empty();
    const w = createItem('dig_pickaxe'); // 전투 망치 10~19, 공속 1.0 (v0.6.0)
    w.affixes = [{ stat: 'damagePct', value: 20 }, { stat: 'flatDamage', value: 3 }];
    eq.weapon = w;
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.minDamage).toBe(Math.round((10 + 3) * 1.2));
    expect(s.maxDamage).toBe(Math.round((19 + 3) * 1.2));
    expect(s.attacksPerSecond).toBeCloseTo(1.0);
  });

  it('무기 소켓 룬은 무기 효과, 방어구 소켓 룬은 방어구 효과', () => {
    const eq = empty();
    const w = createItem('rusty_machete', 'normal', 2); w.socketed = ['bull'];
    const h = createItem('pith_helmet', 'normal', 3); h.socketed = ['bull', 'flame'];
    eq.weapon = w; eq.helm = h;
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.damagePct).toBe(8);                     // 우루즈 무기
    expect(s.maxHp).toBe(PLAYER_BASE.maxHp + 20);     // 우루즈 방어구
    expect(s.fireRes).toBe(15);                       // 케나즈 방어구
    expect(s.fireDamage).toBe(0);
  });

  it('룬워드 효과 + 개별 룬 효과 모두 적용', () => {
    const eq = empty();
    const w = createItem('rusty_machete', 'normal', 2); w.socketed = ['flame', 'falcon']; w.runeword = 'sun_ember'; w.rwRolls = [11, 9];
    eq.weapon = w;
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.fireDamage).toBe(6);
    expect(s.attackSpeedPct).toBe(8);
    expect(s.fireExplodeChance).toBe(11);   // 굴린 값 사용
    expect(s.moveSpeedPct).toBe(9);
  });

  it('저항 상한 75%', () => {
    const eq = empty();
    const a = createItem('leather_vest'); a.affixes = [{ stat: 'fireRes', value: 200 }];
    eq.armor = a;
    expect(computeStats({ level: 1, equipment: eq }).fireRes).toBe(RES_CAP);
  });

  it('레벨당 체력/마나 증가, 버프 반영', () => {
    const s1 = computeStats({ level: 1, equipment: empty() });
    const s5 = computeStats({ level: 5, equipment: empty(), buffs: [{ stat: 'damagePct', value: 30 }] });
    expect(s5.maxHp).toBeGreaterThan(s1.maxHp);
    expect(s5.damagePct).toBeGreaterThan(30);
  });

  it('비교: 장비 교체 시 스탯 차이', () => {
    const eq = empty();
    const before = computeStats({ level: 1, equipment: eq });
    const helm = createItem('leaders_pith');
    const after = computeStats({ level: 1, equipment: { ...eq, helm } });
    const diff = diffStats(before, after);
    expect(diff.find((d) => d.label === '방어도')?.delta).toBe(12);
  });

  it('itemEffects: 유니크 고정 옵션 포함', () => {
    const it2 = createItem('leaders_pith', 'unique'); it2.uniqueId = 'vanished_leader_helm';
    expect(itemEffects(it2).some((e) => e.stat === 'magicFind' && e.value === 35)).toBe(true);
  });
});
