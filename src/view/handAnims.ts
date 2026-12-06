// v0.19.0 손 분리형 리그의 코드 애니메이션 규칙 (Phaser 비의존 — 편집기·테스트·HandRig가 함께 쓴다)
// 자세(Pose) = 손 두 개의 위치(조준 기준 각도·반경·들어 올림) + 무기 각도 + 몸 기울기·찌그러짐·밀림·회전.
// 동작 = 단계(phases) 키프레임을 이징으로 보간. 공격은 게임의 타격 시점에 strike 단계 끝을 맞춘다.
import DATA from '../data/handAnims.json';

export interface Pose {
  ma: number; mr: number; mz: number;
  oa: number; or: number; oz: number;
  w: number; lean: number; sq: number; push: number; spin: number;
  hide: number; dark: number; glow: number; flash: number; offFlash: number;
}
export type PosePart = Partial<Pose>;
export interface Phase { name: string; dur: number; ease?: string; strike?: boolean; trail?: boolean; pose: PosePart }
export interface AnimDef { label?: string; loop?: boolean; phases: Phase[] }
export interface RigCfg {
  handRadius: number; handSize: number; ySquash: number; chestFromFoot: number; layerHystDeg: number; flipHystDeg: number;
  skin: string; skinShade: string; outline: string;
  idle: { fps: number; breathHz: number; handPx: number; tipDeg: number };
  run: { fps: number; swingPx: number; bouncePx: number; stepFrames: number[] };
  smooth: number; minWindupShare: number; trailSec: number; chargeShakePx: number[];
  /** v0.19.1 조준하지 않을 때 무기를 내려 드는 각도(무기 종류별)·전환 속도 */
  carry?: { downDeg: Record<string, number>; smooth: number };
}
export interface HandData {
  rig: RigCfg;
  rest: Record<string, PosePart>;
  anims: Record<string, AnimDef>;
  holds: Record<string, { label?: string; pose: PosePart }>;
  map: Record<string, string>;
}
export const HAND = DATA as unknown as HandData;

export const ZERO_POSE: Pose = { ma: 30, mr: 9, mz: 0, oa: 120, or: 8, oz: 0, w: 0, lean: 0, sq: 1, push: 0, spin: 0, hide: 0, dark: 0, glow: 0, flash: 0, offFlash: 0 };
const KEYS = Object.keys(ZERO_POSE) as (keyof Pose)[];

// ---------- 이징 ----------
export function ease(name: string | undefined, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  switch (name) {
    case 'quadIn': return x * x;
    case 'quadOut': return 1 - (1 - x) * (1 - x);
    case 'cubicIn': return x * x * x;
    case 'cubicOut': return 1 - Math.pow(1 - x, 3);
    case 'sineInOut': return 0.5 - Math.cos(Math.PI * x) / 2;
    case 'bounceOut': {
      const n = 7.5625, d = 2.75; let v = x;
      if (v < 1 / d) return n * v * v;
      if (v < 2 / d) { v -= 1.5 / d; return n * v * v + 0.75; }
      if (v < 2.5 / d) { v -= 2.25 / d; return n * v * v + 0.9375; }
      v -= 2.625 / d; return n * v * v + 0.984375;
    }
    default: return x;
  }
}
export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const o = {} as Pose;
  for (const k of KEYS) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
}
/** 부분 자세를 기준 자세 위에 덮는다 */
export const withPose = (base: Pose, part: PosePart | undefined): Pose => ({ ...base, ...(part ?? {}) });

// ---------- 쉬는 자세 ----------
export type GripClass = 'one' | 'two' | 'pistol' | 'rifle' | 'none';
export function gripClass(w: { twoHanded?: boolean; attackAnim?: string } | null): GripClass {
  if (!w) return 'none';
  if (w.attackAnim === 'shoot') return w.twoHanded ? 'rifle' : 'pistol';
  return w.twoHanded ? 'two' : 'one';
}
/** 무기 종류 + 보조구(방패·랜턴) → 쉬는 자세 */
export function restPose(cls: GripClass, offhand: 'shield' | 'lantern' | null, data: HandData = HAND): Pose {
  let p = withPose(ZERO_POSE, data.rest[cls]);
  if (offhand && cls !== 'two' && cls !== 'rifle') p = withPose(p, data.rest[offhand]);
  return p;
}

// ---------- 동작 고르기 ----------
/** 스킬·무기 anim 값 + 무기 → 동작 이름 */
export function animFor(anim: string, twoHanded = false, data: HandData = HAND): string {
  const a = data.map[anim] ?? (data.anims[anim] ? anim : 'cast');
  if (a === 'shoot' && twoHanded && data.anims.shoot_rifle) return 'shoot_rifle';
  return a;
}

// ---------- 시간 배분 ----------
/** 기본 단계 길이 합 */
export const baseDuration = (def: AnimDef) => def.phases.reduce((s, p) => s + p.dur, 0);
/**
 * 공격 단계 길이: strike 단계 끝 = 타격 순간(impactSec), 전체 = totalSec.
 * 타격 단계 길이는 기본값을 유지하고(타격 전 시간이 모자라면 그만큼만 줄임), 준비 단계가 남은 시간을 나눈다.
 * 공격 속도가 빨라질수록 준비가 먼저 줄어든다. 회복은 타격 뒤 남은 시간을 나눈다.
 */
export function attackSchedule(def: AnimDef, totalSec: number, impactSec: number): number[] {
  const si = def.phases.findIndex((p) => p.strike);
  if (si < 0) { const k = totalSec / Math.max(1e-6, baseDuration(def)); return def.phases.map((p) => p.dur * k); }
  const impact = Math.max(0, Math.min(totalSec, impactSec));
  const strikeDur = Math.min(def.phases[si].dur, impact * (1 - (HAND.rig.minWindupShare ?? 0.3)) || def.phases[si].dur);
  const pre = def.phases.slice(0, si); const post = def.phases.slice(si + 1);
  const preBase = pre.reduce((s, p) => s + p.dur, 0); const postBase = post.reduce((s, p) => s + p.dur, 0);
  const preAvail = Math.max(0, impact - strikeDur); const postAvail = Math.max(0, totalSec - impact);
  return def.phases.map((p, i) => {
    if (i === si) return Math.min(strikeDur, impact);
    if (i < si) return preBase > 0 ? p.dur / preBase * preAvail : 0;
    return postBase > 0 ? p.dur / postBase * postAvail : 0;
  });
}
/** 한 번 재생 동작 길이를 dur에 맞춤 (비율 유지) */
export function scaledSchedule(def: AnimDef, dur?: number): number[] {
  if (!dur) return def.phases.map((p) => p.dur);
  const k = dur / Math.max(1e-6, baseDuration(def));
  return def.phases.map((p) => p.dur * k);
}

/** 동작의 t초 자세. start = 시작 자세(보통 쉬는 자세), rest = 빠진 값의 기준. loop면 반복 */
export function sampleAnim(def: AnimDef, durs: number[], t: number, start: Pose, rest: Pose): { pose: Pose; phase: number; phaseT: number; done: boolean; trail: boolean } {
  const total = durs.reduce((s, d) => s + d, 0);
  let tt = t;
  if (def.loop && total > 0) tt = ((t % total) + total) % total;
  let from = start; let acc = 0;
  for (let i = 0; i < def.phases.length; i++) {
    const ph = def.phases[i]; const to = withPose(rest, ph.pose); const d = durs[i];
    if (tt < acc + d || (i === def.phases.length - 1 && !def.loop && tt <= acc + d)) {
      const k = d > 0 ? (tt - acc) / d : 1;
      return { pose: lerpPose(from, to, ease(ph.ease, k)), phase: i, phaseT: k, done: false, trail: !!ph.trail };
    }
    acc += d; from = to;
    if (def.loop && i === def.phases.length - 1) from = start;
  }
  return { pose: from, phase: def.phases.length - 1, phaseT: 1, done: !def.loop, trail: false };
}

// ---------- 각도 ----------
export const normDeg = (a: number) => { let x = ((a % 360) + 360) % 360; if (x > 180) x -= 360; return x; };
/** 손·무기를 몸 앞에 그릴지: 조준이 아래쪽 절반이면 앞, 위쪽이면 뒤. 경계(수평)에서 hyst만큼 버틴다 */
export function handsInFront(aimDeg: number, prevFront: boolean, hyst = HAND.rig.layerHystDeg): boolean {
  const a = normDeg(aimDeg);   // 화면 각도: + = 아래
  if (prevFront) return !(a < -hyst && a > -180 + hyst);
  return a > hyst && a < 180 - hyst;
}
/** 왼쪽을 조준하면 무기를 상하 반전 (칼날·총이 뒤집혀 보이지 않게). 경계(수직)에서 hyst만큼 버틴다 */
export function weaponFlipped(aimDeg: number, prevFlip: boolean, hyst = HAND.rig.flipHystDeg): boolean {
  const a = Math.abs(normDeg(aimDeg));   // 0 = 오른쪽, 180 = 왼쪽
  if (prevFlip) return a > 90 - hyst;
  return a > 90 + hyst;
}
/** 32방향 회전본 프레임 번호 */
export const rotFrame = (angle: number, dirs = 32) => ((Math.round(angle / (360 / dirs)) % dirs) + dirs) % dirs;
/** 회전본 d 안에서 무기 그림 한 점(원본 좌표)의 위치 (scripts/sprites/chibi.mjs와 같은 식) */
export function rotPoint(size: [number, number], cell: number, dirs: number, d: number, pt: { x: number; y: number }) {
  const a = d * (360 / dirs) * Math.PI / 180;
  const gx = pt.x + 0.5 - size[0] / 2, gy = pt.y + 0.5 - size[1] / 2;
  return { x: cell / 2 + gx * Math.cos(a) - gy * Math.sin(a), y: cell / 2 + gx * Math.sin(a) + gy * Math.cos(a) };
}
/**
 * 무기 화면 각도 → 그릴 프레임과 반전. 반전(왼쪽 조준)이면 (180 − 각도) 프레임을 좌우 반전해 그린다
 * = 무기를 상하 반전한 뒤 회전한 것과 같다.
 */
export function weaponFrame(angleDeg: number, flipped: boolean, dirs = 32): { frame: number; flipX: boolean } {
  return flipped ? { frame: rotFrame(180 - angleDeg, dirs), flipX: true } : { frame: rotFrame(angleDeg, dirs), flipX: false };
}

/** v0.19.1 내려 든 무기의 화면 각도: 바라보는 쪽(mirrored = 왼쪽) 수평에서 아래로 downDeg. 0이면 null(조준 각도 그대로) */
export function carryAngle(cls: string, mirrored: boolean): number | null {
  const d = HAND.rig.carry?.downDeg[cls] ?? 0;
  if (!d) return null;
  return mirrored ? 180 - d : d;
}
/** 각도 보간 (짧은 쪽으로) */
export const lerpDeg = (a: number, b: number, k: number) => a + normDeg(b - a) * k;

/** 조준 기준 자세 각도 → 화면 각도 (왼쪽 조준이면 거울: '위쪽'이 늘 위) */
export const poseAngle = (aimDeg: number, off: number, mirrored: boolean) => aimDeg + (mirrored ? -off : off);
/** 가슴 기준 손 위치(px, 화면). ySquash = 세로 눌림(원근감), z = 들어 올림 */
export function handPos(aimDeg: number, offDeg: number, r: number, z: number, mirrored: boolean, ySquash = HAND.rig.ySquash) {
  const a = poseAngle(aimDeg, offDeg, mirrored) * Math.PI / 180;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * ySquash - z };
}
