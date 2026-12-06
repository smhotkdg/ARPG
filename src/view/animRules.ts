// v0.18.0 애니메이션 규칙 (그림 방식과 무관 — Phaser 비의존). v0.19.0 3D → 도트 렌더링에서도 그대로 쓴다.
// 1) 공격 중 방향 고정: 공격 시작 순간의 조준 방향으로 고정하고, 공격·후딜이 끝날 때까지 바꾸지 않는다(구르기로 취소하면 해제).
// 2) 우클릭 행동의 몸체 자세: 어떤 동작의 몇 번 프레임을 유지할지 (임시 — v0.19.0에서 전용 동작으로 교체).

export interface Vec2 { x: number; y: number }

/**
 * 공격 방향 고정. 공격(스윙)이 시작되면 그 순간의 방향을 기억하고, 스윙이 끝나거나(후딜 포함) 구르기로 취소될 때까지 그 방향을 돌려준다.
 * 스윙 객체가 바뀌면(새 공격) 새 방향으로 다시 고정한다.
 */
export class AttackFacingLock {
  private token: unknown = null;
  private dir: Vec2 | null = null;
  /** 검증용: 고정된 동안 들어온 다른 방향 요청 수 */
  ignored = 0;
  /**
   * @param swing 지금 진행 중인 공격 (없으면 null — 고정 해제)
   * @param startDir 공격이 처음 보일 때 쓸 방향 (공격 시작 순간의 조준)
   * @param wanted 지금 원하는 방향 (커서·대상) — 고정 중이면 무시
   */
  update(swing: unknown | null, startDir: Vec2 | null, wanted: Vec2 | null): Vec2 | null {
    if (!swing) { this.token = null; this.dir = null; return wanted; }
    if (swing !== this.token) { this.token = swing; this.dir = startDir ?? wanted; }
    if (wanted && this.dir && (Math.abs(wanted.x - this.dir.x) > 1e-3 || Math.abs(wanted.y - this.dir.y) > 1e-3)) this.ignored++;
    return this.dir;
  }
  /** 구르기 등으로 공격이 취소됐을 때 */
  release() { this.token = null; this.dir = null; }
  get locked() { return this.dir !== null; }
}

/** 우클릭 행동별 몸체 자세 (임시: 기존 프레임 재사용) */
export type RcPoseKind = 'block' | 'light' | 'charge' | 'aim' | 'dig' | 'pull' | 'kick';
export interface RcPose {
  /** 재사용할 동작 */
  anim: 'cast' | 'heavy' | 'shoot' | 'thrust' | 'slash';
  /** 유지할 프레임 (loop면 시작 프레임) */
  frame: number;
  /** 떨림(px) — 차지 */
  shake?: number;
  /** 반복 재생 (발굴 = 내려치기 반복), 초당 프레임 */
  loopFps?: number;
  /** 한 번 재생 (끌어당기기 = 찌르기, 밀쳐내기) — 초 */
  once?: number;
}
export const RC_POSES: Record<RcPoseKind, RcPose> = {
  block: { anim: 'cast', frame: 1 },
  light: { anim: 'cast', frame: 1 },
  charge: { anim: 'heavy', frame: 0, shake: 1 },
  aim: { anim: 'shoot', frame: 1 },
  dig: { anim: 'heavy', frame: 0, loopFps: 9 },
  pull: { anim: 'thrust', frame: 0, once: 0.3 },
  kick: { anim: 'slash', frame: 0, once: 0.28 },
};
/** 차지 떨림: 단계가 오를수록 세게 (px) */
export const chargeShakePx = (stage: number) => [0.5, 1, 1.5, 2.2][Math.max(0, Math.min(3, stage))];
