// v0.19.0 플레이어 그림 리그 공통 인터페이스: 손 분리형(HandRig, 기본) / 기존 몸체 프레임(PlayerRig)
// World·SkillRunner·RightClick·디버그 훅은 이 인터페이스만 쓴다 (설정 "플레이어 그림"으로 바꿔 끼움).
export type RigAnim = 'idle' | 'run' | 'slash' | 'heavy' | 'thrust' | 'shoot' | 'roll' | 'hit' | 'death' | 'cast';
export type RcRigKind = 'block' | 'light' | 'charge' | 'aim' | 'dig' | 'pull' | 'kick';

export interface RigState {
  dead: boolean;
  /** 공격 진행도 0~1 (없으면 null). total·impact = 스윙 전체·타격 시점(초) — 손 분리형은 타격 순간에 휘두름 끝을 맞춘다 */
  attack: { anim: RigAnim; progress: number; total?: number; impact?: number } | null;
  rolling: boolean;
  /** 구르기 진행도 0~1 (손 분리형: 몸 360° 회전) */
  rollProgress?: number;
  moving: boolean;
  /** 화면 기준 바라보는 방향 */
  face: { x: number; y: number } | null;
  /** v0.19.1 조준 중(공격·우클릭 행동·시전·조준 유지)인지. 아니면 aim은 이동 방향이고, 손 분리형은 무기 끝을 내려 든다 */
  aiming?: boolean;
  /** 화면 기준 조준 방향 */
  aim?: { x: number; y: number } | null;
  /** v0.18.0 우클릭 행동 자세 (기존 리그: 기존 동작의 한 프레임 유지·반복) */
  hold?: { anim: RigAnim; frame: number; shake?: number; loopFps?: number } | null;
  /** v0.19.0 우클릭 행동 종류·차지 단계 (손 분리형 자세) */
  rc?: { kind: RcRigKind; stage?: number } | null;
}

export interface PlayerRigLike {
  readonly kind: 'hand' | 'legacy';
  weaponId: string | null;
  onTurn: (() => void) | null;
  onStep: (() => void) | null;
  readonly counters: { frames: number; weaponSwaps: number; turns: number; shots: number };
  setEquipment(weapon: { baseId: string; weaponType?: string } | null, offhand: { baseId: string } | null): void;
  readonly attackAnim: RigAnim;
  play(anim: RigAnim, dur?: number): void;
  /** 우클릭 한 번 동작 (끌어당기기·밀쳐내기·패링) */
  playRc(kind: 'pull' | 'kick' | 'parry'): void;
  fire(): void;
  update(dt: number, s: RigState): void;
  tipWorld(): { x: number; y: number } | null;
  gripWorld(): { x: number; y: number } | null;
  readonly drawnWeaponAngle: number | null;
  readonly aim: number;
  readonly currentAnim: string;
  readonly facing: { dir8: string; draw: string; flip: boolean; key: string };
  destroy(): void;
}
