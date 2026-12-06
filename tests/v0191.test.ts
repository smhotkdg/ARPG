// v0.19.1 조준하지 않을 때 무기 내려 들기 · 패링 창 보너스
import { describe, expect, it } from 'vitest';
import { carryAngle, lerpDeg, HAND } from '../src/view/handAnims';
import { isParry, RC } from '../src/core/rightClick';
import monsters from '../src/data/monsters.json';

describe('무기 내려 들기 (이동 방향을 볼 때)', () => {
  it('바라보는 쪽 아래로 downDeg — 왼쪽(mirrored)이면 거울, 맨손은 없음', () => {
    const d = HAND.rig.carry!.downDeg.one;
    expect(carryAngle('one', false)).toBe(d);
    expect(carryAngle('one', true)).toBe(180 - d);
    for (const c of ['one', 'two', 'pistol', 'rifle']) { const a = carryAngle(c, false)!; expect(a).toBeGreaterThan(0); expect(a).toBeLessThan(90); }   // 화면 아래쪽(+)
    expect(carryAngle('none', false)).toBeNull();
  });
  it('각도 보간은 짧은 쪽으로 (−170 → 170은 20° 돌기)', () => {
    expect(lerpDeg(-170, 170, 0.5)).toBeCloseTo(-180);
    expect(lerpDeg(10, 50, 0.25)).toBeCloseTo(20);
    expect(lerpDeg(0, 120, 1)).toBeCloseTo(120);
  });
});

describe('패링 창 보너스', () => {
  it('스카라베 떼는 +0.2초: 0.3초 전에 누른 것도 패링', () => {
    const sw = (monsters as unknown as { monsters: { id: string; parryWindowBonus?: number }[] }).monsters.find((m) => m.id === 'scarab_swarm')!;
    expect(sw.parryWindowBonus).toBe(0.2);
    expect(isParry(0, 0.3)).toBe(false);
    expect(isParry(0, 0.3, RC.block.parryWindow + sw.parryWindowBonus!)).toBe(true);
  });
});
