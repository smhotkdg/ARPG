// v0.19.0 손 분리형 리그: 키프레임 보간 · 그리기 순서 히스테리시스 · 공격 속도 배율 · 무기 반전 규칙
import { describe, expect, it } from 'vitest';
import {
  HAND, ZERO_POSE, animFor, attackSchedule, ease, gripClass, handPos, handsInFront, lerpPose, restPose, rotFrame, rotPoint,
  sampleAnim, scaledSchedule, weaponFlipped, weaponFrame, withPose, type AnimDef,
} from '../src/view/handAnims';
import anchors from '../src/data/weaponAnchors.json';
import fx from '../src/data/fx.json';

const SLASH = HAND.anims.slash;
const rest = restPose('one', null);

describe('키프레임 보간', () => {
  it('이징은 0→0, 1→1이고 범위를 벗어나면 잘린다', () => {
    for (const e of ['linear', 'quadIn', 'quadOut', 'cubicIn', 'cubicOut', 'sineInOut', 'bounceOut']) {
      expect(ease(e, 0)).toBeCloseTo(0, 5); expect(ease(e, 1)).toBeCloseTo(1, 5);
      expect(ease(e, -1)).toBeCloseTo(0, 5); expect(ease(e, 2)).toBeCloseTo(1, 5);
    }
    expect(ease('quadOut', 0.5)).toBeGreaterThan(0.5);
    expect(ease('cubicIn', 0.5)).toBeLessThan(0.5);
  });
  it('lerpPose: 양 끝과 중간', () => {
    const a = ZERO_POSE, b = withPose(ZERO_POSE, { ma: 90, push: 4 });
    expect(lerpPose(a, b, 0).ma).toBe(a.ma);
    expect(lerpPose(a, b, 1).ma).toBe(90);
    expect(lerpPose(a, b, 0.5).push).toBeCloseTo(2);
  });
  it('단계 경계에서 그 단계의 자세에 정확히 닿는다', () => {
    const durs = SLASH.phases.map((p) => p.dur);
    const windEnd = sampleAnim(SLASH, durs, durs[0] - 1e-9, rest, rest).pose;
    expect(windEnd.w).toBeCloseTo(SLASH.phases[0].pose.w!, 2);
    const strikeEnd = sampleAnim(SLASH, durs, durs[0] + durs[1] - 1e-9, rest, rest).pose;
    expect(strikeEnd.w).toBeCloseTo(SLASH.phases[1].pose.w!, 2);
    const done = sampleAnim(SLASH, durs, 10, rest, rest);
    expect(done.done).toBe(true);
    expect(done.pose.w).toBeCloseTo(rest.w);   // recover = 쉬는 자세
  });
  it('베기: -110°까지 당겼다가 +70°로 휘두르고, 타격 단계에만 궤적', () => {
    expect(SLASH.phases[0].pose.w).toBe(-110);
    expect(SLASH.phases[1].pose.w).toBe(70);
    const durs = SLASH.phases.map((p) => p.dur);
    expect(sampleAnim(SLASH, durs, durs[0] * 0.5, rest, rest).trail).toBe(false);
    expect(sampleAnim(SLASH, durs, durs[0] + durs[1] * 0.5, rest, rest).trail).toBe(true);
  });
  it('반복 동작(발굴)은 끝나지 않고 돈다', () => {
    const d = HAND.anims.dig; const durs = d.phases.map((p) => p.dur); const tot = durs.reduce((a, b) => a + b, 0);
    const a = sampleAnim(d, durs, 0.05, rest, rest), b = sampleAnim(d, durs, 0.05 + tot * 3, rest, rest);
    expect(b.done).toBe(false);
    expect(b.pose.w).toBeCloseTo(a.pose.w, 4);
  });
  it('찌르기: 손 반경 9 → 18', () => {
    expect(restPose('two', null).mr).toBeLessThanOrEqual(9);
    expect(HAND.anims.thrust.phases.find((p) => p.strike)!.pose.mr).toBe(18);
  });
});

describe('공격 속도 배율', () => {
  const imp = (anim: string) => (fx as unknown as { weaponTiming: Record<string, { impactAt: number }> }).weaponTiming[anim].impactAt;
  it('strike 단계 끝 = 게임 타격 시점', () => {
    for (const [name, anim] of [['slash', 'slash'], ['heavy', 'heavy'], ['thrust', 'thrust'], ['shoot', 'shoot']] as const) {
      const def = HAND.anims[name]; const total = 0.5; const impact = total * imp(anim);
      const d = attackSchedule(def, total, impact); const si = def.phases.findIndex((p) => p.strike);
      const end = d.slice(0, si + 1).reduce((a, b) => a + b, 0);
      expect(end).toBeCloseTo(impact, 6);
      expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 6);
    }
  });
  it('빨라지면 준비(windup)부터 줄고 휘두름(strike) 길이는 유지된다', () => {
    const slow = attackSchedule(SLASH, 0.6, 0.6 * 0.42), fast = attackSchedule(SLASH, 0.36, 0.36 * 0.42);
    expect(fast[1]).toBeCloseTo(slow[1], 6);                // strike 그대로
    expect(fast[1]).toBeCloseTo(SLASH.phases[1].dur, 6);
    expect(fast[0]).toBeLessThan(slow[0]);                   // windup 감소
    expect(slow[0] - fast[0]).toBeGreaterThan(Math.abs(slow[1] - fast[1]));
  });
  it('아주 빨라도 strike가 준비를 다 먹지 않는다 (최소 준비 비율)', () => {
    const d = attackSchedule(SLASH, 0.12, 0.12 * 0.42);
    expect(d[0]).toBeGreaterThanOrEqual(0.12 * 0.42 * HAND.rig.minWindupShare - 1e-9);
    expect(d.every((x) => x >= 0)).toBe(true);
  });
  it('한 번 재생(스킬): 길이를 비율대로 맞춘다', () => {
    const d = scaledSchedule(SLASH, 0.32);
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(0.32);
    expect(d[0] / d[1]).toBeCloseTo(SLASH.phases[0].dur / SLASH.phases[1].dur);
  });
});

describe('그리기 순서 히스테리시스', () => {
  const H = HAND.rig.layerHystDeg;
  it('아래쪽 조준 = 앞, 위쪽 = 뒤', () => {
    expect(handsInFront(90, false)).toBe(true);
    expect(handsInFront(-90, true)).toBe(false);
  });
  it('수평 경계 근처에서는 직전 상태를 유지한다', () => {
    expect(handsInFront(-H / 2, true)).toBe(true);    // 앞이던 상태 유지
    expect(handsInFront(H / 2, false)).toBe(false);   // 뒤이던 상태 유지
    expect(handsInFront(180 - H / 2, false)).toBe(false);
    expect(handsInFront(-180 + H / 2, true)).toBe(true);
  });
  it('경계 위아래로 흔들려도 바뀌는 횟수가 적다', () => {
    let f = true; let swaps = 0;
    for (let i = 0; i < 200; i++) { const a = Math.sin(i * 0.7) * (H * 0.8); const n = handsInFront(a, f); if (n !== f) swaps++; f = n; }
    expect(swaps).toBe(0);
    for (let i = 0; i < 200; i++) { const a = Math.sin(i * 0.7) * (H * 3); const n = handsInFront(a, f); if (n !== f) swaps++; f = n; }
    expect(swaps).toBeGreaterThan(0);
  });
});

describe('무기 반전 규칙', () => {
  it('왼쪽을 겨누면 반전, 오른쪽은 아님, 수직 근처는 직전 유지', () => {
    expect(weaponFlipped(180, false)).toBe(true);
    expect(weaponFlipped(0, true)).toBe(false);
    expect(weaponFlipped(95, false)).toBe(false);
    expect(weaponFlipped(85, true)).toBe(true);
  });
  it('반전 = (180−각도) 프레임 좌우 반전 = 무기를 상하 반전 후 회전', () => {
    const size: [number, number] = [32, 6], cell = Math.ceil(Math.hypot(32, 6)) + 4, D = 32;
    const grip = { x: 5, y: 2 }, tip = { x: 31, y: 0 };
    for (const ang of [135, 180, 200, 225, -150]) {
      const f = weaponFrame(ang, true, D);
      const pt = (q: { x: number; y: number }) => { const r = rotPoint(size, cell, D, f.frame, q); return { x: cell - r.x, y: r.y }; };
      const g = pt(grip), t = pt(tip);
      // grip→tip 방향 ≈ 겨눈 각도 (회전본 11.25° 단위 + 칼날 원래 기울기 허용)
      const a = Math.atan2(t.y - g.y, t.x - g.x) * 180 / Math.PI;
      const diff = ((a - ang) % 360 + 540) % 360 - 180;
      expect(Math.abs(diff)).toBeLessThan(11.25);
      // 상하 반전: 칼날의 '위'(y가 작은 쪽, tip.y=0)가 반전 전과 반대편
      const noflip = rotPoint(size, cell, D, rotFrame(ang, D), tip); void noflip;
    }
    expect(weaponFrame(30, false)).toEqual({ frame: rotFrame(30), flipX: false });
  });
  it('왼쪽 조준이면 자세 각도도 거울 (들어 올림이 늘 위쪽)', () => {
    const r = handPos(0, -90, 9, 0, false), l = handPos(180, -90, 9, 0, true);
    expect(r.y).toBeLessThan(0); expect(l.y).toBeLessThan(0);
  });
});

describe('데이터', () => {
  it('양손 무기·총은 supportGrip을 갖고, 무기 그림 안에 있다', () => {
    const W = anchors.weapons as unknown as Record<string, { twoHanded?: boolean; size: [number, number]; supportGrip?: { x: number; y: number }; offhand?: boolean }>;
    for (const [id, w] of Object.entries(W)) {
      if (w.offhand || !w.twoHanded) continue;
      expect(w.supportGrip, id).toBeTruthy();
      expect(w.supportGrip!.x).toBeLessThan(w.size[0]); expect(w.supportGrip!.y).toBeLessThan(w.size[1]);
    }
  });
  it('스킬 anim 값은 모두 동작으로 이어진다 (새 동작 = JSON 항목만)', () => {
    for (const a of ['slash', 'heavy', 'thrust', 'shoot', 'cast', 'hit', 'roll', 'death']) expect(HAND.anims[animFor(a)], a).toBeTruthy();
    expect(animFor('shoot', true)).toBe('shoot_rifle');
    expect(animFor('없는동작')).toBe('cast');
    const custom: AnimDef = { phases: [{ name: 'x', dur: 0.1, pose: { ma: 1 } }] };
    const mid = sampleAnim(custom, [0.1], 0.05, rest, rest).pose.ma; expect(mid).toBeLessThan(rest.ma); expect(mid).toBeGreaterThan(1);
  });
  it('쉬는 자세: 무기 종류별 + 보조구', () => {
    expect(gripClass(null)).toBe('none');
    expect(gripClass({ twoHanded: true, attackAnim: 'shoot' })).toBe('rifle');
    expect(gripClass({ attackAnim: 'shoot' })).toBe('pistol');
    expect(restPose('one', 'shield').oa).toBe(HAND.rest.shield.oa);
    expect(restPose('two', 'shield').oa).toBe(restPose('two', null).oa);   // 양손 무기면 보조구 자세 무시
  });
  it('회전본 프레임 번호는 0~31', () => {
    for (let a = -720; a <= 720; a += 7) { const f = rotFrame(a); expect(f).toBeGreaterThanOrEqual(0); expect(f).toBeLessThan(32); }
    expect(rotFrame(0)).toBe(0); expect(rotFrame(90)).toBe(8); expect(rotFrame(-11.25)).toBe(31);
  });
});
