// 런타임 엔티티 (로직 데이터). 화면 표현은 view 계층의 ActorView가 담당.
import type { Vec } from '../core/iso';
import type { ElitePrefixDef, MonsterDef } from '../core/types';
import type { Stats } from '../core/stats';
import type { ActorView } from '../view/ActorView';

let nextId = 1;

export interface Bleed { dps: number; until: number }

export class Actor {
  readonly id = nextId++;
  x = 0; y = 0;
  hp = 1; maxHp = 1;
  dead = false;
  radius = 0.35;
  knockVx = 0; knockVy = 0; knockT = 0;
  slowUntil = 0; frozenUntil = 0;
  bleeds: Bleed[] = [];
  constructor(public view: ActorView) {}
  get pos(): Vec { return { x: this.x, y: this.y }; }
}

export type PlayerAction =
  | { kind: 'basic'; target: Monster | null; dir: Vec }
  | { kind: 'skill'; skillId: string; target: Monster | null; point: Vec };

export interface Swing { t: number; total: number; impactAt: number; impacted: boolean; action: PlayerAction }
export interface Motion { fromX: number; fromY: number; toX: number; toY: number; t: number; dur: number; arc: number; onStep?: (x: number, y: number) => void; onEnd?: () => void }
export interface Buff { id: string; until: number; effects: { stat: 'damagePct'; value: number }[] }

export class Player extends Actor {
  stats!: Stats;
  mana = 0;
  path: Vec[] = [];
  pending: PlayerAction | null = null;
  swing: Swing | null = null;
  attackCd = 0;
  motion: Motion | null = null;
  buffs: Buff[] = [];
  rageStacks = 0; rageUntil = 0;
  skillCd: Record<string, number> = {};
  repathT = 0;
  invulnUntil = 0;
  combo = 0;          // 기본 공격 콤보 단계 (0,1,2)
  comboUntil = 0;     // 이 시간까지 다음 공격이 이어지면 콤보 유지
  dashCd = 0;         // 회피 구르기 재사용 시각
}

export class Monster extends Actor {
  aggro = false;
  attackCd = 0;
  windup = 0;            // >0 이면 공격 준비 중
  windupKind: 'shot' | 'bash' = 'shot';   // 궁수: 사격 / 근접 후려치기
  retreatStart = -1;     // 궁수 후퇴 시작 시각 (-1 = 후퇴 중 아님)
  retreatCdUntil = 0;    // 이 시각까지 후퇴 금지
  staggerUntil = 0;      // 피격 경직
  fireMarkUntil = 0;     // 증기 폭발 공명: 화염 피격 표식
  coldMarkUntil = 0;     // 증기 폭발 공명: 냉기 피격 표식
  steamCd = 0;
  path: Vec[] = [];
  repathT = 0;
  spawnTime = 0;
  aggroTime = -1;
  wanderT = 0;
  wanderDir: Vec = { x: 0, y: 0 };
  damage: [number, number];
  speed: number;
  attackCooldown: number;
  damageTakenMul = 1;
  fireDamage: [number, number] | null = null;
  xp: number;
  // 보스 전용 상태
  pattern: string | null = null;
  patternT = 0;
  patternData: Record<string, number> = {};
  summonedBy?: Monster;
  constructor(view: ActorView, public def: MonsterDef, public elite: ElitePrefixDef | null, hpMul: number, dmgMul: number) {
    super(view);
    this.radius = def.radius;
    this.maxHp = this.hp = Math.round(def.hp * hpMul);
    this.damage = [def.damage[0] * dmgMul, def.damage[1] * dmgMul];
    this.speed = def.speed;
    this.attackCooldown = def.attackCooldown;
    this.xp = def.xp;
  }
  get isElite() { return !!this.elite; }
  get isBoss() { return this.def.behavior === 'boss'; }
}

export interface Projectile {
  x: number; y: number; vx: number; vy: number; ttl: number; damage: number;
  sprite: Phaser.GameObjects.Image;
}
