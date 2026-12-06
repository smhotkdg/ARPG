// 런타임 엔티티 (로직 데이터). 화면 표현은 view 계층의 ActorView가 담당.
import type { Vec } from '../core/iso';
import type { Effect, ElitePrefixDef, MonsterDef } from '../core/types';
import type { Stats } from '../core/stats';
import type { ActorView } from '../view/ActorView';
import type { StaggerState } from '../core/combat';

let nextId = 1;

export interface Bleed { dps: number; until: number; color?: string }

export class Actor {
  readonly id = nextId++;
  x = 0; y = 0;
  hp = 1; maxHp = 1;
  dead = false;
  radius = 0.35;
  knockVx = 0; knockVy = 0; knockT = 0;
  slowUntil = 0; frozenUntil = 0;
  stunUntil = 0;   // 기절: 행동 정지
  rootUntil = 0;   // 속박: 이동 불가
  bleeds: Bleed[] = [];
  constructor(public view: ActorView) {}
  get pos(): Vec { return { x: this.x, y: this.y }; }
}

export type PlayerAction =
  | { kind: 'basic'; target: Monster | null; dir: Vec; finisher?: boolean }
  | { kind: 'skill'; skillId: string; target: Monster | null; point: Vec };

/** lockDir: v0.18.0 공격 시작 순간의 조준 방향(타일 벡터) — 공격·후딜 동안 바라보는 방향과 타격 방향을 이것으로 고정 */
export interface Swing { t: number; total: number; impactAt: number; impacted: boolean; action: PlayerAction; lockDir?: Vec }
export interface Motion { fromX: number; fromY: number; toX: number; toY: number; t: number; dur: number; arc: number; onStep?: (x: number, y: number) => void; onEnd?: () => void }
export interface Buff { id: string; until: number; effects: Effect[] }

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
  combo = 0;          // 주력 스킬 콤보 단계
  comboUntil = 0;     // 이 시간까지 다음 공격이 이어지면 콤보 유지
  dashCd = 0;         // 회피 구르기 재사용 시각
  /** 스킬 충전 수 (기본 1, 도약 '2회 충전' 변형이면 2) */
  charges: Record<string, number> = {};
  equipCards: Record<string, number> = {};   // 장비 스킬 옵션이 주는 카드 중첩
  blockUntil = 0;       // 반격 자세
  tauntDrUntil = 0; tauntDrPct = 0;   // 도발 '버티기'
  hasteUntil = 0;       // 처치 가속
  channelUntil = 0;     // 연사 채널링 (이동 불가)
  bannerEffects: Effect[] = [];   // 전쟁 깃발 범위 안 버프
  empowerUntil = 0; empowerPct = 0;   // v0.12.0 구르기 후 강타
  // v0.15.0 자원 루프: 주력 휘두름 번호 · 이번 휘두름에서 모은 기력·적중 수
  swingSeq = 0; gainSeq = -1; swingGain = 0; swingHits = 0;
  reloadUntil = 0;   // v0.16.0 구르며 장전
  sureCritUntil = 0; // v0.18.0 패링 후 다음 공격 확정 치명타
}

export class Monster extends Actor {
  aggro = false;
  attackCd = 0;
  windup = 0;            // >0 이면 공격 준비 중
  windupKind: 'shot' | 'bash' = 'shot';   // 사수: 사격 / 근접 후려치기
  retreatStart = -1;     // 사수 후퇴 시작 시각 (-1 = 후퇴 중 아님)
  retreatCdUntil = 0;    // 이 시각까지 후퇴 금지
  staggerUntil = 0;      // 피격 경직
  vulnUntil = 0; vulnPct = 0;      // 받는 피해 증가 (작업복 파괴·표식 등)
  markedUntil = 0;                 // 표식 (전이·치명타 보너스)
  tauntUntil = 0;                  // 도발: 무조건 플레이어에게 접근
  weakenUntil = 0; weakenPct = 0;  // 위협: 공격력 감소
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
  /** v0.10.0 파괴 가능한 오브젝트 (몬스터 목록에 들어 있어 공격·스킬·함정에 맞는다. AI·경험치·처치 수 없음) */
  breakable: { type: string; tier: 'common' | 'uncommon' | 'rare'; hazard: 'cursed' | 'gas' | null } | null = null;
  // v0.15.0 무력화 게이지(정예·보스) · 넘어짐 · 상태(화염·독) · 반응 재발동 대기
  stagger: StaggerState | null = null;
  knockdownUntil = 0;
  burnUntil = 0; poisonUntil = 0;
  reactCd: Record<string, number> = {};
  /** v0.18.0 랜턴 비추기 안 (저주 계열 둔화·받는 피해 증가, 장비 '비추는 적에게 피해 +') */
  litUntil = 0;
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
  from?: Monster;
}
/** 플레이어 투사체 (총탄·도끼). onHit이 피해를 처리한다 */
export interface PlayerProjectile {
  x: number; y: number; vx: number; vy: number; ttl: number;
  width: number; pierce: number; hit: Set<number>;
  sprite: Phaser.GameObjects.Image; spin?: number; trail?: number;
  /** v0.17.0 총구에서 나올 때 화면 오프셋 (0.1초 동안 원래 높이로 합류) */
  muzzleOff?: { x: number; y: number; t: number };
  onHit: (m: Monster, pr: PlayerProjectile) => void;
  onEnd?: (pr: PlayerProjectile) => void;
  ended?: boolean;
}
