// 월드: 맵 + 엔티티 + 전투 처리. 한 맵(필드/보스방)마다 새로 만든다.
import Phaser from 'phaser';
import FX from '../data/fx.json';
import { depthOf, dist, tileToScreen, type Vec } from '../core/iso';
import { decorationSpots, type GameMap } from '../core/mapgen';
import { sweepCircle } from '../core/collision';
import { findPath, lineWalkable } from '../core/pathfinding';
import { computeStats } from '../core/stats';
import { ELITE, ELITE_PREFIXES, getDepth, getMonster, SCALING } from '../core/data';
import type { Effect, ElitePrefixDef } from '../core/types';
import { rng } from '../core/rng';
import { ActorView } from '../view/ActorView';
import { PlayerRig } from '../view/PlayerRig';
import { HandRig } from '../view/HandRig';
import { screenToTile } from '../core/iso';
import type { PlayerRigLike, RigAnim, RigState } from '../view/rigTypes';
import { VIEW } from '../config';
import { profile } from './profile';
import { Fx } from '../view/fx';
import { BRK_FOOT, BRK_H, CHAR_FOOT, CHAR_H, ensureBiomeTextures } from '../view/textures';
import { BREAKABLES, getBreakableType, type BreakableSpawn } from '../core/breakables';
import type { MonsterDef } from '../core/types';
import { playHit, playSfx, weaponSounds } from '../audio/sfx';
import { addStagger, COMBAT_CFG, DamageMerger, getReaction, decayStagger, EXECUTE_SKILLS, hitTier, isOverkill, isStaggered, manaFromHit, MassacreChain, newStagger, reactionsFor, showDamageNumber, type HitFlags, type ReactionDef } from '../core/combat';
import { getSkill } from '../core/data';
import { Actor, Monster, Player, type PlayerProjectile, type Projectile } from './actors';
import { passiveEffects, passiveMod, passiveOn, passiveParams } from './passives';
import { run } from './RunState';
import { updateMonster } from './MonsterAI';
import { getResonance } from '../core/resonance';
import { convertFor, type EquipSpecials } from '../core/itemSkills';
import { weaponTypeOf } from '../core/weapons';
import { familyBonus, getMod } from '../core/skills';
import { RC } from '../core/rightClick';
import { AttackFacingLock } from '../view/animRules';

export interface HitOptions {
  knockback?: number;
  hitstop?: number;
  elemental?: boolean;   // 화염/냉기 추가 피해 적용 여부
  procs?: boolean;       // 출혈/폭발/둔화 발동 여부
  color?: string;
  fixed?: number;        // 고정 피해 (배율 무시)
  strong?: boolean;      // 스킬 등 강한 타격 (큰 리액션)
  skill?: boolean;       // 액티브 스킬 타격 (스킬 피해% 적용, 빛의 창 미발동)
  main?: boolean;        // 주력 스킬 타격 (주력 스킬 피해%, 빛의 창 발동)
  ranged?: boolean;      // 원거리 타격 (명사수, 화염 폭발 미발동)
  critBonus?: number;    // 이 타격의 치명타 확률 추가
  critDamageBonus?: number;   // v0.18.0 이 타격의 치명타 피해 % 추가 (정조준 옵션)
  staggerMul?: number;   // v0.18.0 무력화 축적 배율 (차지 강타)
  bonusPct?: number;     // 이 타격의 피해 % 추가 (처형·근거리 사격 등)
  skillId?: string;      // v0.12.0 변환 판정용 스킬 id
  fromProc?: boolean;    // v0.12.0 장비 발동 스킬의 타격 (다시 발동하지 않음)
}
/** damageMonster 옵션 */
export interface DamageOpts {
  crit?: boolean; color?: string; knockback?: number; from?: Vec; strong?: boolean;
  /** v0.15.0 피해 숫자 종류(합산 구분·색): normal / reaction / dot */
  kind?: 'normal' | 'reaction' | 'dot';
  /** 무력화 게이지 축적 배율 % (스킬 stagger 값). 플레이어 공격만 */
  stagger?: number;
  trap?: boolean;
}

/** 바닥 장판 (갈라진 땅 등): 점들 주변 반경 r 안의 적에게 주기적 피해 */
export interface GroundField { pts: Vec[]; r: number; dpsMul: number; until: number; tick: number; color: number; status?: 'poison' | 'burn' }
export interface Trap { x: number; y: number; r: number; until: number; onTrigger: (m: Monster) => void; sprite: Phaser.GameObjects.Image }
export interface Banner { x: number; y: number; r: number; until: number; effects: Effect[]; slow: boolean; sprite: Phaser.GameObjects.Image; flag: Phaser.GameObjects.Image }

interface Scheduled { at: number; fn: () => void }

/** 화상(지속 피해) 색 — SkillRunner의 burn 변형과 같은 값 */
export const BURN_COLOR = '#ff9040';
export const POISON_COLOR = '#b8e060';

export class World extends Phaser.Events.EventEmitter {
  readonly fx: Fx;
  player!: Player;
  monsters: Monster[] = [];
  projectiles: Projectile[] = [];
  playerProjectiles: PlayerProjectile[] = [];
  fields: GroundField[] = [];
  traps: Trap[] = [];
  banners: Banner[] = [];
  time = 0;                 // 게임 로직 시간(초). 히트스톱 중에는 멈춘다.
  private hitstopLeft = 0;
  /** v0.15.0 무력화 순간 짧은 슬로 모션 (남은 실제 시간, 배율) */
  private slowmoLeft = 0; private slowmoScale = 1;
  private merger = new DamageMerger();
  private numbers = new Map<number, Phaser.GameObjects.Text>();
  readonly massacre = new MassacreChain();
  private massacreXp = 0;
  /** 검증용 카운터 */
  readonly combatStats = { staggers: 0, knockdowns: 0, overkills: 0, reactions: {} as Record<string, number>, manaGained: 0, mainHits: 0, blocked: 0 };
  private scheduled: Scheduled[] = [];
  private walls = new Map<number, Phaser.GameObjects.Image>();
  private fadedWalls: Phaser.GameObjects.Image[] = [];
  private statsDirty = true;
  /** v0.14.0 플레이어 스프라이트 리그 (몸체·무기·손 덮개·보조구) */
  rig: PlayerRigLike | null = null;
  private rigLast = { x: 0, y: 0, now: -1, moving: 0, face: { x: 1, y: 1 } };
  /** v0.17.0 조준 방향(화면 벡터): 공격 버튼·스킬 키를 누르고 있거나 방금 공격했으면 커서 방향, 아니면 null (PlayerController가 연결) */
  aimFace: (() => { x: number; y: number } | null) | null = null;
  /** v0.18.0 우클릭 막기·패링 판정 (RightClickSystem이 연결): 받을 피해 → 줄인 피해, null = 패링으로 무효 */
  guard: ((amount: number, type: 'phys' | 'fire' | 'cold', source: Monster | null, from: Vec, proj: Projectile | null) => number | null) | null = null;
  /** v0.18.0 우클릭 행동의 몸체 자세·바라볼 방향 (RightClickSystem이 연결) */
  rcPose: (() => { hold: RigState['hold']; rc?: RigState['rc']; face: { x: number; y: number } | null } | null) | null = null;
  /** v0.18.0 정조준 중이면 사격 보너스 (RightClickSystem이 연결) */
  rcAim: (() => { rangeMul: number; critBonus: number; spreadMul: number; critDamagePct: number } | null) | null = null;
  /** v0.18.0 공격 중 방향 고정 (view/animRules) */
  readonly facingLock = new AttackFacingLock();
  /** v0.12.0 장착 장비의 발동·변환·변형 부여 (GameScene이 장비가 바뀔 때 갱신) */
  specials: EquipSpecials | null = null;

  constructor(readonly scene: Phaser.Scene, readonly map: GameMap) {
    super();
    this.fx = new Fx(scene);
    this.renderMap();
  }

  // ---------------- 맵 렌더 ----------------
  private renderMap() {
    const m = this.map;
    // 유적 층 바이옴 (depths.json): 지하 1층 모래 무덤 · 2층 침수 신전 · 3층 밀림 계단 신전 · 4층+ 심연 문명
    const dc = getDepth(run.depth);
    const bi = Math.min(run.depth, 4) - 1;
    ensureBiomeTextures(this.scene, bi, dc.biome);
    for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
      const p = tileToScreen(x, y);
      if (m.isFloor(x, y)) {
        const v = (x * 7 + y * 13 + ((x * y) % 5)) % 4;
        this.scene.add.image(p.x, p.y, `floor_b${bi}_${v}`).setDepth(-10000);
      } else if (this.touchesFloor(x, y)) {
        const img = this.scene.add.image(p.x, p.y, `wall_b${bi}`).setOrigin(0.5, 46 / 62).setDepth(depthOf(x, y, 0.4));
        this.walls.set(y * m.width + x, img);
      }
    }
    // 장식 (석관·항아리·석상·뿌리·뒤틀린 기둥…): 방 모서리(통로와 닿지 않는 칸)에만 둬서 동선을 막지 않는다
    for (const r of m.rooms) {
      for (const c of decorationSpots(m, r)) {
        if (!rng.chance(0.6)) continue;
        const p = tileToScreen(c.x, c.y);
        this.scene.add.image(p.x, p.y, `decor_${rng.pick(dc.biome.decor)}`).setOrigin(0.5, (40 + 16) / 72).setDepth(depthOf(c.x, c.y, 0.3));
        m.set(c.x, c.y, 0);
      }
    }
  }
  private touchesFloor(x: number, y: number) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (this.map.isFloor(x + dx, y + dy)) return true;
    return false;
  }

  // ---------------- 생성 ----------------
  spawnPlayer(at: Vec) {
    // v0.14.0 도트 스프라이트 · 도트 선명 모드면 정수 배율(화면 2배) · v0.19.0 손 분리형/기존 (makePlayerView)
    const view = this.makePlayerView();
    const p = new Player(view);
    this.player = p;
    this.attachRig(view);
    this.on('playerDamaged', () => { if (!p.swing) this.rig?.play('hit'); });
    this.on('skillCast', (id: string) => {
      if (id === '__dash') return;
      // v0.16.0 스킬마다 몸체 동작 (slash/heavy/thrust/shoot/cast 재사용)
      const anim = (getSkill(id).anim ?? 'cast') as RigAnim;
      this.rig?.play(anim, anim === 'cast' ? undefined : 0.32);
    });
    p.x = at.x; p.y = at.y; p.radius = 0.28;
    this.refreshStats();
    p.hp = run.hp < 0 ? p.maxHp : Math.min(run.hp, p.maxHp);
    p.mana = run.mana < 0 ? p.stats.maxMana : Math.min(run.mana, p.stats.maxMana);
    view.setPosition(p.x, p.y, 0);
    return p;
  }

  spawnMonster(id: string, at: Vec, opts: { elite?: ElitePrefixDef | null; mapIndex?: number } = {}) {
    const def = getMonster(id);
    const mi = opts.mapIndex ?? run.mapIndex;
    const tierMul = getDepth(run.depth).monsterMul;
    let hpMul = (1 + SCALING.perMapHpMul * mi) * tierMul;
    let dmgMul = (1 + SCALING.perMapDamageMul * mi) * tierMul;
    const elite = opts.elite ?? null;
    if (elite) { hpMul *= ELITE.hpMul; dmgMul *= ELITE.damageMul; }
    const isBoss = def.behavior === 'boss';
    const view = new ActorView(this.scene, {
      texture: id, hpBar: !isBoss, scale: elite ? ELITE.scale : 1,
      label: elite ? `${elite.name} ${def.name}` : undefined, labelColor: '#8fb4ff',
      tint: elite?.id === 'burning' ? 0xffb08a : elite?.id === 'hard' ? 0xb8c4ff : elite?.id === 'fast' ? 0xfff0a0 : undefined,
      flying: def.behavior === 'swarm',
      footY: isBoss ? 162 : CHAR_FOOT, texH: isBoss ? 170 : CHAR_H,
    });
    const m = new Monster(view, def, elite, hpMul, dmgMul);
    m.x = at.x; m.y = at.y; m.spawnTime = this.time;
    if (elite) {
      m.xp *= ELITE.xpMul;
      m.radius *= 1.15;
      const e = elite.effects;
      if (e.speedMul) m.speed *= e.speedMul;
      if (e.attackCooldownMul) m.attackCooldown *= e.attackCooldownMul;
      if (e.damageTakenMul) m.damageTakenMul = e.damageTakenMul;
      if (e.fireDamage) m.fireDamage = e.fireDamage;
    }
    m.xp = Math.round(m.xp * (1 + 0.15 * mi) * tierMul * (getDepth(run.depth).xpMul ?? 1));
    if (elite || isBoss) m.stagger = newStagger(m.maxHp, isBoss ? 'boss' : 'elite');
    view.setPosition(m.x, m.y, 0);
    this.monsters.push(m);
    return m;
  }

  randomElitePrefix() { return rng.pick(ELITE_PREFIXES); }

  /** v0.10.0 파괴 오브젝트 생성: 몬스터 목록에 넣어 기존 타격 판정(기본 공격·스킬·함정)을 그대로 쓴다 */
  spawnBreakable(sp: BreakableSpawn) {
    const t = getBreakableType(sp.type);
    const def: MonsterDef = { id: `brk_${t.id}`, name: t.name, hp: t.hits, damage: [0, 0], speed: 0, attackRange: 0, attackCooldown: 99, behavior: 'breakable',
      aggroRange: 0, xp: 0, drop: 'normal', radius: BREAKABLES.radius, color: t.color };
    const view = new ActorView(this.scene, { texture: `brk_${t.id}`, hpBar: false, footY: BRK_FOOT, texH: BRK_H });
    const m = new Monster(view, def, null, 1, 0);
    m.maxHp = m.hp = t.hits;
    m.x = sp.x; m.y = sp.y; m.radius = BREAKABLES.radius;
    m.breakable = { type: t.id, tier: sp.tier, hazard: sp.hazard };
    view.setPosition(m.x, m.y, 0);
    this.monsters.push(m);
    return m;
  }

  // ---------------- 스탯 ----------------
  markStatsDirty() { this.statsDirty = true; }
  refreshStats() {
    const p = this.player;
    const buffs = [...p.buffs.flatMap((b) => b.effects), ...passiveEffects(), ...p.bannerEffects];
    const oldMax = p.maxHp;
    p.stats = computeStats({ level: run.level, equipment: run.equipment, buffs });
    p.maxHp = p.stats.maxHp;
    if (oldMax > 1 && p.maxHp > oldMax) p.hp += p.maxHp - oldMax;
    p.hp = Math.min(p.hp, p.maxHp);
    p.mana = Math.min(p.mana, p.stats.maxMana);
    this.statsDirty = false;
  }

  // ---------------- 루프 ----------------
  schedule(delay: number, fn: () => void) { this.scheduled.push({ at: this.time + delay, fn }); }
  hitstop(ms: number) { this.hitstopLeft = Math.max(this.hitstopLeft, ms / 1000); }
  get frozen() { return this.hitstopLeft > 0; }

  update(dtReal: number, now: number, playerUpdate: (dt: number) => void) {
    if (this.hitstopLeft > 0) {
      this.hitstopLeft -= dtReal;
      this.syncViews(now);
      return;
    }
    let dt = Math.min(dtReal, 0.05);
    if (this.slowmoLeft > 0) { this.slowmoLeft -= dtReal; dt *= this.slowmoScale; }
    this.time += dt;
    if (this.statsDirty) this.refreshStats();

    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      if (this.scheduled[i].at <= this.time) { const s = this.scheduled[i]; this.scheduled.splice(i, 1); s.fn(); }
    }
    playerUpdate(dt);
    for (const m of this.monsters) if (!m.dead) updateMonster(this, m, dt);
    this.updateProjectiles(dt);
    this.updatePlayerProjectiles(dt);
    this.updateFields(dt);
    this.updateDots(dt);
    this.separate();
    this.monsters = this.monsters.filter((m) => !m.dead);
    for (const m of this.monsters) if (m.stagger) decayStagger(m.stagger, this.time, dt);
    const chain = this.massacre.expire(this.time);
    if (chain !== null) {
      const p = this.player;
      this.fx.floatingText(p.x, p.y, p.view.height + 34, `학살 ×${chain} 끝${this.massacreXp ? ` · 경험치 +${Math.round(this.massacreXp)}` : ''}`, '#ffb060', 15);
      this.emit('massacreEnd', chain, this.massacreXp);
      this.massacreXp = 0;
    }
    this.merger.prune(this.time);
    this.syncViews(now);
  }
  /** 짧은 슬로 모션 (무력화 연출) */
  slowmo(sec: number, scale: number) { this.slowmoLeft = Math.max(this.slowmoLeft, sec); this.slowmoScale = scale; }

  private aura: Phaser.GameObjects.Image | null = null;
  private healAuraImg: Phaser.GameObjects.Image | null = null;
  private lanternImg: Phaser.GameObjects.Image | null = null;
  private syncViews(now: number) {
    const p = this.player;
    p.view.setPosition(p.x, p.y, now);
    this.syncRig(now);
    // 전투 함성 지속 오라
    const cry = p.buffs.some((b) => b.id === 'battle_cry');
    if (cry && !this.aura) {
      this.aura = this.scene.add.image(0, 0, 'glow').setTint(0xffb030).setBlendMode(Phaser.BlendModes.ADD).setScale(2.2, 1.1);
    } else if (!cry && this.aura) { this.aura.destroy(); this.aura = null; }
    if (this.aura) {
      const sp = tileToScreen(p.x, p.y);
      this.aura.setPosition(sp.x, sp.y - 6).setDepth(depthOf(p.x, p.y, 0.5)).setAlpha(0.55 + Math.sin(now / 120) * 0.2);
    }
    // 랜턴: 불빛 안의 적 둔화 + 발밑 불빛
    const lr = p.stats?.lanternSlow ?? 0;
    if (lr > 0 && !this.lanternImg) this.lanternImg = this.scene.add.image(0, 0, 'glow').setTint(0xffc060).setBlendMode(Phaser.BlendModes.ADD);
    else if (lr <= 0 && this.lanternImg) { this.lanternImg.destroy(); this.lanternImg = null; }
    if (this.lanternImg) {
      const sp = tileToScreen(p.x, p.y);
      this.lanternImg.setPosition(sp.x, sp.y - 10).setDepth(-3400).setScale(lr * 1.25, lr * 0.65).setAlpha(0.28 + Math.sin(now / 160) * 0.04);
      for (const m of this.monstersInRadius(p.x, p.y, lr)) m.slowUntil = Math.max(m.slowUntil, this.time + 0.25);
    }
    // 새벽: 회복 오라
    const heal = (p.stats?.healAura ?? 0) > 0;
    if (heal && !this.healAuraImg) this.healAuraImg = this.scene.add.image(0, 0, 'ring').setTint(0x9fffb0).setBlendMode(Phaser.BlendModes.ADD);
    else if (!heal && this.healAuraImg) { this.healAuraImg.destroy(); this.healAuraImg = null; }
    if (this.healAuraImg) {
      const sp = tileToScreen(p.x, p.y);
      this.healAuraImg.setPosition(sp.x, sp.y).setDepth(-3500).setScale(2.4 + Math.sin(now / 300) * 0.1, 2.4 + Math.sin(now / 300) * 0.1).setAlpha(0.35);
    }
    for (const m of this.monsters) {
      m.view.setPosition(m.x, m.y, now);
      m.view.setHp(m.hp / m.maxHp);
      m.view.setStatusTint(this.time < m.frozenUntil ? 0x8fd8ff : isStaggered(m.stagger, this.time) ? 0xffe070 : this.time < m.poisonUntil ? 0xc0f080 : this.time < m.slowUntil ? 0xa8c8ff : null);
      if (m.def.frontBlock && m.patternData.face !== undefined) m.view.setShieldDir(m.patternData.face, m.windup > 0 || this.time < m.stunUntil);
      if (m.stagger && !m.isBoss) m.view.setStagger(isStaggered(m.stagger, this.time) ? 1 : m.stagger.value / m.stagger.max, isStaggered(m.stagger, this.time));
    }
    this.fadeWalls();
  }

  /** v0.19.0 플레이어 그림: 손 분리형(기본 — 팔 없는 칩 몸체 48×48, 발 y=44) / 기존(64×64 몸체 프레임) */
  private get handArt() { return (profile.settings.playerArt ?? 'hand') === 'hand' && this.scene.textures.exists('chibi'); }
  private makePlayerView() {
    const scale = profile.settings.pixelCrisp ? VIEW.playerSprite.crispScale : VIEW.playerSprite.scale;
    return this.handArt
      ? new ActorView(this.scene, { texture: 'chibi', frame: 'idle_se_0', footY: 44, texH: 48, scale })
      : new ActorView(this.scene, { texture: 'player', frame: 'idle_se_0', footY: 59, texH: 64, scale });
  }
  private attachRig(view: ActorView) {
    const p = this.player;
    this.rig = this.handArt ? new HandRig(this.scene, view) : new PlayerRig(this.scene, view);
    // v0.17.0 방향 전환 먼지 1개 · 달리기 발 디딤 먼지 (바이옴 바닥색)
    const dustColor = Phaser.Display.Color.HexStringToColor(getDepth(run.depth).biome.floor[0]).lighten(25).color;
    this.rig.onTurn = () => this.fx.dust(p.x, p.y, 1, 0.35, dustColor);
    this.rig.onStep = () => this.fx.dust(p.x, p.y, 1, 0.25, dustColor);
    // v0.19.0 손 분리형: 내려치기가 땅에 닿는 순간 먼지 (무기 끝 아래)
    if (this.rig instanceof HandRig) this.rig.onImpact = (name, tip) => {
      const at = tip ? screenToTile(tip.x, tip.y + 10) : { x: p.x, y: p.y };
      this.fx.dust(at.x, at.y, name === 'heavy' ? 4 : 2, name === 'heavy' ? 0.7 : 0.4, dustColor);
    };
    this.syncRigEquipment();
  }
  /** 검증용: 멈춰 있을 때 바라볼 방향(화면 벡터) */
  /** 검증·영상용 느린 재생 배율 (GameScene이 delta에 곱한다) */
  debugTimeScale = 1;
  debugFace(x: number, y: number) { this.rigLast.face = { x, y }; }
  /** 설정에서 플레이어 그림을 바꾸면 몸체·리그를 다시 만든다 */
  rebuildPlayerArt() {
    const p = this.player; if (!p || !this.rig) return;
    if ((this.rig.kind === 'hand') === this.handArt) return;
    this.rig.destroy(); p.view.root.destroy();
    const view = this.makePlayerView(); p.view = view;
    this.attachRig(view);
    view.setPosition(p.x, p.y, 0);
    this.rigLast.now = -1;
  }

  /** 장비가 바뀌면 무기·보조구 레이어 교체 */
  syncRigEquipment() {
    const w = run.equipment.weapon;
    this.rig?.setEquipment(w ? { baseId: w.baseId, weaponType: weaponTypeOf(w) ?? undefined } : null, run.equipment.shield);
  }
  /** 플레이어 상태 → 스프라이트 동작 (대기·달리기·공격·구르기·피격·사망·시전) */
  private syncRig(now: number) {
    const rig = this.rig; if (!rig) return;
    const p = this.player; const L = this.rigLast;
    const dt = L.now < 0 ? 0 : Math.min(0.1, (now - L.now) / 1000) * (this.frozen ? 0 : 1) * this.debugTimeScale;
    const mx = p.x - L.x, my = p.y - L.y;
    const moved = Math.hypot(mx, my);
    // 이동 판정은 짧게 유지해 프레임 사이 떨림을 막는다
    if (moved > 0.002) { L.moving = 0.08; const s = tileToScreen(mx, my); L.face = { x: s.x, y: s.y }; }
    else L.moving = Math.max(0, L.moving - dt);
    L.x = p.x; L.y = p.y; L.now = now;
    let attack: RigState['attack'] = null;
    // v0.17.0 공격·조준 중엔 커서 방향, 이동만 할 땐 이동 방향
    let aim = this.aimFace?.() ?? null;
    if (aim && !p.motion) L.face = { x: aim.x, y: aim.y };
    // v0.18.0 우클릭 행동 자세 (막기·비추기·차지·정조준·발굴): 커서(또는 흔적) 방향
    const rc = !p.swing && !p.motion && !p.dead ? this.rcPose?.() ?? null : null;
    if (rc?.face) { L.face = { ...rc.face }; aim = { ...rc.face }; }
    const sw = p.swing;
    // v0.18.0 공격 중 방향 고정 (animRules): 시작 순간의 조준 방향을 공격·후딜이 끝날 때까지 유지, 구르기(스윙 취소)로 해제
    const startDir = sw?.lockDir ? tileToScreen(sw.lockDir.x, sw.lockDir.y) : null;
    const locked = this.facingLock.update(sw, startDir, sw ? (aim ?? L.face) : null);
    if (sw) {
      if (locked) { L.face = { x: locked.x, y: locked.y }; aim = { x: locked.x, y: locked.y }; }
      attack = { anim: rig.attackAnim, progress: Math.min(1, sw.t / sw.total), total: sw.total, impact: sw.impactAt };
    }
    if (p.motion) { const s = tileToScreen(p.motion.toX - p.motion.fromX, p.motion.toY - p.motion.fromY); if (Math.hypot(s.x, s.y) > 0.01) L.face = { x: s.x, y: s.y }; }
    const aiming = !!aim || !!sw;   // v0.19.1 커서(조준)를 보는 중인지 — 아니면 손 분리형은 무기를 내려 든다
    rig.update(dt, { dead: p.dead, attack, aiming, rolling: !!p.motion && p.motion.arc > 0, rollProgress: p.motion ? Math.min(1, p.motion.t / Math.max(1e-6, p.motion.dur)) : undefined, moving: L.moving > 0 && !p.motion, face: L.face, aim: aim ?? L.face, hold: rc?.hold ?? null, rc: rc?.rc ?? null });
  }

  /** 플레이어 앞(화면 아래쪽)에 있는 벽을 반투명 처리 */
  private fadeWalls() {
    for (const w of this.fadedWalls) w.setAlpha(1);
    this.fadedWalls.length = 0;
    const px = Math.round(this.player.x), py = Math.round(this.player.y);
    for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) {
      if (dx + dy < 1) continue;
      if (dx + dy === 0) continue;
      const w = this.walls.get((py + dy) * this.map.width + (px + dx));
      if (w) { w.setAlpha(0.35); this.fadedWalls.push(w); }
    }
  }

  // ---------------- 이동 ----------------
  /**
   * 벽 충돌을 고려한 이동. 벽에 비스듬히 부딪히면 벽을 따라 미끄러진다.
   * keepSpeed: 미끄러질 때 속도를 유지 (플레이어 조작감용)
   * 반환값: 의도한 거리의 일부라도 이동했는지
   */
  moveActor(a: Actor, dx: number, dy: number, keepSpeed = false) {
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return true;
    const r = a.radius * 0.85;
    let { x, y } = sweepCircle(this.map, a.x, a.y, dx, dy, r);
    let mx = x - a.x, my = y - a.y; const moved = Math.hypot(mx, my);
    if (keepSpeed && moved > len * 0.15 && moved < len * 0.97) {
      // 벽을 따라 미끄러지는 방향으로 원래 속도만큼 다시 이동
      const res = sweepCircle(this.map, a.x, a.y, (mx / moved) * len, (my / moved) * len, r);
      x = res.x; y = res.y; mx = x - a.x; my = y - a.y;
    }
    a.x = x; a.y = y;
    return Math.hypot(mx, my) > len * 0.1;
  }

  /** target 방향으로 speed*dt 만큼 이동 (직선 불가 시 A* 경로) */
  steerTowards(a: Monster, target: Vec, speed: number, dt: number) {
    if (this.time < a.rootUntil) return;
    const step = speed * dt;
    let goal = target;
    if (!lineWalkable(this.map, a, target, a.radius * 0.8)) {
      a.repathT -= dt;
      if (a.repathT <= 0 || a.path.length === 0) {
        a.path = findPath(this.map, a, target, 1500) ?? [];
        a.repathT = 0.5 + Math.random() * 0.3;
      }
      while (a.path.length && dist(a, a.path[0]) < 0.25) a.path.shift();
      if (a.path.length) goal = a.path[0];
    } else a.path.length = 0;
    const d = dist(a, goal);
    if (d < 0.01) return;
    const dx = ((goal.x - a.x) / d) * Math.min(step, d), dy = ((goal.y - a.y) / d) * Math.min(step, d);
    this.moveActor(a, dx, dy);
    a.view.setFacing(tileToScreen(dx, dy).x);
  }

  private separate() {
    const ms = this.monsters;
    const p = this.player;
    for (let i = 0; i < ms.length; i++) {
      const a = ms[i];
      if (a.dead) continue;
      for (let j = i + 1; j < ms.length; j++) {
        const b = ms[j];
        if (b.dead) continue;
        const dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy); const min = a.radius + b.radius;
        if (d > 0 && d < min) {
          const nx = dx / d, ny = dy / d;
          if (a.breakable && b.breakable) continue;
          // 파괴 오브젝트는 움직이지 않는다 — 상대만 비켜 간다
          if (a.breakable) { this.moveActor(b, nx * (min - d), ny * (min - d)); continue; }
          if (b.breakable) { this.moveActor(a, -nx * (min - d), -ny * (min - d)); continue; }
          const push = (min - d) / 2 * 0.5;
          this.moveActor(a, -nx * push, -ny * push); this.moveActor(b, nx * push, ny * push);
        }
      }
      // 플레이어와 겹치지 않게 (몬스터만 밀림 · 파괴 오브젝트는 플레이어를 밀어낸다)
      const dx = a.x - p.x, dy = a.y - p.y; const d = Math.hypot(dx, dy); const min = a.radius + p.radius;
      if (d > 0 && d < min) {
        if (a.breakable) this.moveActor(p, (-dx / d) * (min - d), (-dy / d) * (min - d));
        else this.moveActor(a, (dx / d) * (min - d), (dy / d) * (min - d));
      }
    }
  }

  private updateDots(dt: number) {
    for (const m of this.monsters) {
      if (m.dead) continue;
      if (m.knockT > 0) {
        const k = Math.min(dt, m.knockT);
        this.moveActor(m, m.knockVx * k, m.knockVy * k);
        m.knockT -= dt; m.knockVx *= 0.85; m.knockVy *= 0.85;
      }
      if (m.breakable) { m.bleeds.length = 0; m.knockT = 0; continue; }
      if (m.bleeds.length) {
        m.bleeds = m.bleeds.filter((b) => b.until > this.time);
        const dps = m.bleeds.reduce((s, b) => s + b.dps, 0);
        if (dps > 0) {
          m.hp -= dps * dt * m.damageTakenMul;
          m.patternData.bleedAcc = (m.patternData.bleedAcc ?? 0) + dps * dt;
          if (m.patternData.bleedAcc >= 4 || m.hp <= 0) {
            this.showDamage(m, m.patternData.bleedAcc, { color: m.bleeds[0]?.color ?? '#ff5a5a', kind: 'dot' });
            m.patternData.bleedAcc = 0;
          }
          if (m.hp <= 0) this.killMonster(m);
        }
      }
    }
  }

  // ---------------- 투사체 ----------------
  fireArrow(from: Monster, damage: number, speed: number) {
    const p = this.player;
    const dx = p.x - from.x, dy = p.y - from.y; const d = Math.hypot(dx, dy) || 1;
    const vx = (dx / d) * speed, vy = (dy / d) * speed;
    const s = tileToScreen(vx, vy);
    const sprite = this.scene.add.image(0, 0, 'arrow').setRotation(Math.atan2(s.y, s.x));
    this.projectiles.push({ x: from.x, y: from.y, vx, vy, ttl: 2, damage, sprite, from });
  }
  private updateProjectiles(dt: number) {
    const p = this.player;
    for (const pr of this.projectiles) {
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.ttl -= dt;
      const sp = tileToScreen(pr.x, pr.y);
      pr.sprite.setPosition(sp.x, sp.y - 30).setDepth(depthOf(pr.x, pr.y, 2));
      if (!this.map.walkable(pr.x, pr.y)) pr.ttl = 0;
      else if (Math.hypot(pr.x - p.x, pr.y - p.y) < 0.45 && !p.dead) {
        if (this.time < p.blockUntil) { this.emit('arrowBlocked', pr); this.fx.sparks(p.x, p.y, 40, 0xa0d0ff, 10, 1); }
        else this.damagePlayer(pr.damage, 'phys', null, { x: pr.x - pr.vx * 0.2, y: pr.y - pr.vy * 0.2 }, pr);
        pr.ttl = 0;
      }
      if (pr.ttl <= 0) pr.sprite.destroy();
    }
    this.projectiles = this.projectiles.filter((pr) => pr.ttl > 0);
  }

  // ---------------- 전투 ----------------
  rollPlayerDamage(mult: number) {
    const s = this.player.stats;
    return rng.range(s.minDamage, s.maxDamage + 1) * mult;
  }

  /** 플레이어가 몬스터를 때린다. mult = 무기 피해 배율(1.0 = 100%) */
  playerHit(m: Monster, mult: number, opts: HitOptions = {}) {
    if (m.dead) return false;
    if (m.breakable) { this.damageMonster(m, 1, { from: this.player }); return false; }   // 처치 효과(재사용 초기화·흡혈 등)는 몬스터에게만
    const s = this.player.stats;
    let dmg = opts.fixed ?? this.rollPlayerDamage(mult);
    const elemental = opts.elemental ?? true;
    if (elemental) dmg += s.fireDamage + s.coldDamage;
    // 조건부 피해 증가 (석판 효과)
    let bonus = opts.bonusPct ?? 0;
    if (opts.skill) bonus += s.skillDamagePct + (opts.ranged ? s.rangedSkillDamagePct : s.meleeSkillDamagePct);
    // v0.12.0 구르기 후 강타: 다음 주력 공격 1회
    if (opts.main && this.player.empowerUntil > this.time) { bonus += this.player.empowerPct; this.player.empowerUntil = 0; this.fx.callout(m.x, m.y, m.view.height, '기습!', '#ffd860'); }
    if (opts.main) bonus += s.mainSkillDamagePct;
    // v0.16.0 계열 보너스 (계열 숙련 카드 + 장비·패시브 계열 피해 %)
    const famSkill = opts.skillId ? getSkill(opts.skillId) : null;
    if (famSkill?.family) bonus += familyBonus(famSkill.family, run.cards, s as unknown as Record<string, number>);
    // 패시브: 광전사(잃은 체력 비례), 명사수(거리 비례), 분노 '피의 분노'
    const pl = this.player;
    if (passiveOn('berserker')) {
      const at = passiveMod('berserker', 'berserkThreshold')?.at ?? 0;
      const missing = 1 - pl.hp / pl.maxHp;
      bonus += passiveParams('berserker').maxBonus * Math.min(1, missing / Math.max(0.01, 1 - at / 100));
    }
    if (opts.ranged && passiveOn('marksman')) {
      const mp = passiveParams('marksman'); const d = Math.hypot(m.x - pl.x, m.y - pl.y);
      bonus += mp.maxBonus * Math.max(0, Math.min(1, (d - mp.near) / Math.max(0.5, mp.far - mp.near)));
    }
    const rd = passiveMod('rage', 'rageDamage');
    if (rd) bonus += rd.perStack * pl.rageStacks;
    if (m.def.cursed) bonus += s.cursedDamagePct;
    if (m.litUntil > this.time) bonus += s.lightDamagePct ?? 0;   // v0.18.0 비추는 적에게 피해 +
    if (s.lowHpDamagePct && this.player.hp / this.player.maxHp <= 0.35) bonus += s.lowHpDamagePct;
    if (bonus) dmg *= 1 + bonus / 100;
    let critChance = s.critChance + (opts.critBonus ?? 0);
    if (m.markedUntil > this.time) critChance += m.patternData.markCrit ?? 0;
    if (opts.ranged && Math.hypot(m.x - pl.x, m.y - pl.y) >= 5) critChance += passiveMod('marksman', 'farCrit')?.crit ?? 0;
    // v0.15.0 확정 치명타: 기절·무력화된 적에게 처형 계열
    const sureCrit = !!opts.skillId && EXECUTE_SKILLS.has(opts.skillId) && (this.time < m.stunUntil || isStaggered(m.stagger, this.time));
    // v0.18.0 패링 후 다음 공격 확정 치명타 (장비 발동 제외, 한 번 쓰면 끝)
    const parryCrit = !opts.fromProc && pl.sureCritUntil > this.time;
    if (parryCrit) { pl.sureCritUntil = 0; this.fx.callout(m.x, m.y, m.view.height + 4, '반격!', '#ffe080'); }
    const crit = sureCrit || parryCrit || rng.chance(Math.min(95, critChance) / 100);
    if (crit) dmg *= 1 + (s.critDamage + (sureCrit ? s.execCritDamagePct : 0) + (opts.critDamageBonus ?? 0)) / 100;
    const skillDef = opts.skillId ? getSkill(opts.skillId) : null;
    const staggerVal = (skillDef?.stagger ?? COMBAT_CFG.stagger.defaultSkill) * (opts.staggerMul ?? 1);
    const strong = !!opts.strong || crit || staggerVal >= 150;
    // 소리: 충격음(무기·스킬) + 재질음 + 치명타 고음
    const ws = weaponSounds(weaponTypeOf(run.equipment.weapon), run.equipment.weapon?.baseId);
    playHit(opts.main ? ws.hit : opts.ranged ? 'hit_bullet' : strong ? 'hit_heavy' : 'hit', this.materialOf(m), { crit, big: strong && !crit });
    if (sureCrit) this.reactionFx(m, 'sure_crit');
    const hpBefore = m.hp;
    // v0.12.0 피해 변환: 변환된 몫은 그 속성 피해로 (색·표식·화염 폭발·둔화와 연동)
    const conv = this.specials ? convertFor(this.specials, opts.skillId ?? null, opts.ranged ? 'ranged' : 'melee') : { fire: 0, cold: 0 };
    // v0.16.0 변환 연금술: 변환 비율 +%p, 변환된 피해 +%
    if (passiveOn('alchemist') && conv.fire + conv.cold > 0) {
      const ap = passiveParams('alchemist');
      if (conv.fire > 0) conv.fire = Math.min(100, conv.fire + ap.convertBonus); if (conv.cold > 0) conv.cold = Math.min(100, conv.cold + ap.convertBonus);
      dmg *= 1 + (ap.convertDamage / 100) * Math.min(1, (conv.fire + conv.cold) / 100);
    }
    const convColor = conv.fire >= conv.cold && conv.fire > 0 ? '#ff9a50' : conv.cold > 0 ? '#9fd8ff' : undefined;
    const hadFrozen = this.time < m.frozenUntil;
    const bleedLeft = this.bleedRemaining(m);
    const killed = this.damageMonster(m, dmg, { crit, color: opts.color ?? convColor, knockback: opts.knockback ?? 0.35, from: this.player, strong, stagger: staggerVal * (1 + (s.staggerPct ?? 0) / 100) });
    // v0.15.0 자원 루프: 주력 스킬 적중 → 기력 (휘두름당 상한)
    if (opts.main && !opts.fromProc) this.gainMainMana(!!opts.ranged);
    // v0.15.0 상태 반응
    if (!killed) {
      const flags: HitFlags = { strong, crit };
      const st = { ...this.statusOf(m), frozen: hadFrozen, bleed: bleedLeft > 0 };
      for (const r of reactionsFor(st, flags)) if (r.id === 'shatter' || r.id === 'arterial') this.triggerReaction(m, r, { bleedLeft });
    }
    if (!killed && (s.fireDamage > 0 || conv.fire > 0) && elemental) this.applyBurn(m, 2.5);
    // 흡혈
    if (passiveOn('lifesteal')) {
      const dealt = Math.max(0, hpBefore - Math.max(0, m.hp));
      const mul = crit && passiveMod('lifesteal', 'lifestealCrit') ? 2 : 1;
      this.healPlayer(dealt * passiveParams('lifesteal').lifestealPct / 100 * mul);
    }
    // 날카로운 칼날 '찢는 칼날': 치명타 시 출혈
    const cb = crit ? passiveMod('sharp_blades', 'critBleed') : null;
    if (cb && !killed) this.applyBleed(m, this.rollPlayerDamage(cb.bleed / 100), cb.duration);
    const hsMul = opts.main && this.rig ? ((FX as unknown as { weaponTiming?: Record<string, { hitstopMul: number }> }).weaponTiming?.[this.rig.attackAnim]?.hitstopMul ?? 1) : 1;
    this.hitstop((opts.hitstop ?? (crit ? 95 : 65)) * hsMul);
    // 타격마다 불꽃 · 흔들림은 치명타만 (v0.11.0)
    this.fx.sparks(m.x, m.y, m.view.height * 0.55, crit ? 0xffe14a : 0xfff0d0, crit ? 14 : 7, crit ? 1.3 : 1);
    if (crit) this.fx.shake(0.007, 110);
    if (crit) { this.fx.zoomPunch(0.025, 70); this.fx.screenFlash(0xffffff, 0.08, 90); }
    if (!killed && elemental) { if (s.fireDamage > 0 || conv.fire > 0) this.markElement(m, 'fire'); if (s.coldDamage > 0 || conv.cold > 0) this.markElement(m, 'cold'); }
    if (!killed && conv.cold > 0) m.slowUntil = Math.max(m.slowUntil, this.time + 1.2);
    if (conv.fire > 0 && !opts.fromProc && s.fireExplodeChance <= 0 && rng.chance(conv.fire / 100 * 0.08)) this.fireExplosion(m.x, m.y);   // 변환 화염도 작게 폭발
    if (!opts.fromProc) this.emit('playerHitMonster', m, killed);
    if (opts.procs !== false && !killed) {
      if (s.bleedChance > 0 && rng.chance(s.bleedChance / 100)) this.applyBleed(m, dmg * 0.25, 3);
      if (s.slowOnHit) m.slowUntil = this.time + 2;
      if (s.coldDamage > 0 && elemental) m.slowUntil = Math.max(m.slowUntil, this.time + 1);
    }
    // 불씨: 근접 공격 적중 시 화염 폭발 / 태양창: 주력 스킬 적중 시 빛의 창
    if (opts.procs !== false && !opts.ranged && s.fireExplodeChance > 0 && rng.chance(s.fireExplodeChance / 100)) this.fireExplosion(m.x, m.y);
    if (opts.procs !== false && opts.main && s.lightLanceChance > 0 && rng.chance(s.lightLanceChance / 100)) this.lightLance(m);
    return killed;
  }

  /** 태양창: 플레이어 → 대상 방향으로 꿰뚫는 빛의 창 (경로의 모든 적) */
  lightLance(target: Monster) {
    const p = this.player;
    const dx = target.x - p.x, dy = target.y - p.y; const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d; const len = 6;
    this.fx.beam(p.x, p.y, p.x + ux * len, p.y + uy * len, 0xfff0a0);
    for (const m of this.monsters) {
      if (m.dead) continue;
      const rx = m.x - p.x, ry = m.y - p.y; const along = rx * ux + ry * uy;
      if (along < 0 || along > len) continue;
      if (Math.abs(rx * uy - ry * ux) > 0.55 + m.radius) continue;
      this.damageMonster(m, this.rollPlayerDamage(0.8), { color: '#fff0a0', knockback: 0.25, from: p });
      if (this.hasRes('first_light')) this.healPlayer(p.maxHp * this.resParam('first_light', 'healPctPerHit') / 100);
    }
  }

  /** 냉기 파편(하갈라즈) / 우박 폭풍(겨울의 문): 처치 지점 주변 냉기 피해 + 빙결 */
  frostBurst(x: number, y: number, big: boolean) {
    const r = big ? 2.6 : 1.6;
    this.fx.ring(x, y, r, 0x8fd8ff, big ? 520 : 320, true);
    if (big) for (let i = 0; i < 7; i++) {
      const a = rng.range(0, Math.PI * 2), rr = rng.range(0.3, r);
      this.schedule(i * 0.06, () => this.fx.sparks(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 40, 0xbfe8ff, 6, 1));
    }
    for (const o of this.monstersInRadius(x, y, r)) {
      const dmg = this.rollPlayerDamage(big ? 0.9 : 0.5) + this.player.stats.coldDamage * 2;
      this.damageMonster(o, dmg, { color: '#9fd8ff', knockback: 0.15, from: { x, y } });
      if (!o.dead) this.freeze(o, big ? 1.2 : 0.6);
    }
  }

  // ---------------- 주문 공명 ----------------
  hasRes(id: string) { return this.player.stats?.resonances?.includes(id) ?? false; }
  resParam(id: string, key: string) { return getResonance(id).params?.[key] ?? 0; }
  /** 빙결 지속시간 (영원한 겨울 공명이면 증가) */
  freezeTime(t: number) { return this.hasRes('endless_night') ? t * this.resParam('endless_night', 'freezeMul') : t; }
  freeze(m: Monster, t: number) {
    if (m.isBoss) return;
    m.frozenUntil = Math.max(m.frozenUntil, this.time + this.freezeTime(t)); m.windup = 0;
    this.markElement(m, 'cold');
  }
  /** 증기 폭발: 화염·냉기 표식이 둘 다 있으면 폭발 */
  markElement(m: Monster, el: 'fire' | 'cold') {
    if (!this.hasRes('sun_moon_clash') || m.dead) return;
    const win = this.resParam('sun_moon_clash', 'window');
    if (el === 'fire') m.fireMarkUntil = this.time + win; else m.coldMarkUntil = this.time + win;
    if (m.fireMarkUntil > this.time && m.coldMarkUntil > this.time && m.steamCd <= this.time) {
      m.fireMarkUntil = m.coldMarkUntil = 0;
      m.steamCd = this.time + this.resParam('sun_moon_clash', 'cooldown');
      const x = m.x, y = m.y; const r = this.resParam('sun_moon_clash', 'radius');
      this.schedule(0.05, () => {
        this.fx.ring(x, y, r, 0xf0f0ff, 380, true);
        this.fx.ring(x, y, r * 0.7, 0xff9a60, 300);
        this.fx.callout(x, y, 50, '증기 폭발!', '#e8f0ff');
        for (const o of this.monstersInRadius(x, y, r)) this.damageMonster(o, this.rollPlayerDamage(this.resParam('sun_moon_clash', 'damagePct') / 100), { color: '#e8f0ff', knockback: 0.5, from: { x, y }, strong: true });
      });
    }
  }

  applyBleed(m: Monster, dps: number, duration: number) {
    m.bleeds.push({ dps, until: this.time + duration });
  }

  fireExplosion(x: number, y: number) {
    this.fx.ring(x, y, 1.8, 0xff7a20, 320, true);
    this.fx.ring(x, y, 1.8, 0xffc060, 300);
    for (const o of this.monstersInRadius(x, y, 1.8)) {
      const dmg = this.rollPlayerDamage(0.6) + this.player.stats.fireDamage * 2;
      if (!this.damageMonster(o, dmg, { color: '#ff9a40', knockback: 0.2, from: { x, y } })) { this.markElement(o, 'fire'); this.applyBurn(o, 3); }
    }
  }

  /** 몬스터에게 피해. 반환값: 사망 여부 */
  damageMonster(m: Monster, amount: number, o: DamageOpts = {}) {
    if (m.dead) return false;
    if (m.breakable) {
      // 파괴 오브젝트: 타격 1회 = 내구 1 (피해 숫자·넉백·어그로 없음)
      if (this.time - (m.patternData.lastHit ?? -1) < 0.08) return false;   // 한 동작의 다단 히트는 한 번으로
      m.patternData.lastHit = this.time;
      m.hp -= 1;
      m.view.flash(); m.view.hitReact(o.from ? m.x - o.from.x : 0, true);
      this.fx.dust(m.x, m.y, 3, 0.5);
      playSfx('break');
      if (m.hp <= 0) { this.killMonster(m); return true; }
      return false;
    }
    let vuln = m.vulnUntil > this.time ? 1 + m.vulnPct / 100 : 1;
    if (m.def.cursed && m.litUntil > this.time) vuln *= 1 + RC.light.cursedVulnPct / 100;   // v0.18.0 랜턴 빛: 저주 계열 받는 피해 증가
    // v0.16.0 방패 미라: 방패가 향한 쪽(정면 ±frontArc/2)에서 온 피해는 frontBlock만큼 막는다 (공격 중·무력화·넘어짐이면 못 막음)
    if (m.def.frontBlock && o.from && o.kind !== 'dot' && m.patternData.face !== undefined && m.windup <= 0 && this.time >= m.stunUntil) {
      const a = Math.atan2(o.from.y - m.y, o.from.x - m.x);
      let diff = a - m.patternData.face; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= (m.def.frontArc ?? 120) * Math.PI / 360) {
        vuln *= 1 - m.def.frontBlock;
        if (this.time - (m.patternData.blockFx ?? -9) > 0.35) {
          m.patternData.blockFx = this.time;
          this.fx.sparks(m.x, m.y, m.view.height * 0.55, 0x9fc8ff, 8, 1); this.fx.floatingText(m.x, m.y, m.view.height + 4, '막음', '#9fc8ff', 12);
          playSfx('socket', { pitch: 1.4 });
          this.combatStats.blocked = (this.combatStats.blocked ?? 0) + 1;
        }
      } else if (this.time - (m.patternData.backFx ?? -9) > 0.5) { m.patternData.backFx = this.time; this.fx.floatingText(m.x, m.y, m.view.height + 4, '빈틈!', '#ffe080', 12); }
    }
    const stg = isStaggered(m.stagger, this.time) ? 1 + COMBAT_CFG.stagger.damageTakenPct / 100 : 1;
    const dmg = Math.max(1, Math.round(amount * m.damageTakenMul * vuln * stg));
    const hpBefore = m.hp;
    m.hp -= dmg;
    m.aggro = true;
    if (m.aggroTime < 0) m.aggroTime = this.time;
    m.view.flash();
    // v0.15.0 피격 반응 단계: 움찔 → 밀려남 → 넘어짐 (피해 ÷ 최대 체력)
    const tier = o.kind === 'dot' ? 'none' : hitTier(dmg, m.maxHp, { strong: o.strong, canFall: !m.isElite && !m.isBoss });
    m.view.hitReact(o.from ? m.x - o.from.x : 0, !!o.strong || tier === 'push' || tier === 'knockdown');
    this.fx.hitSpark(m.x, m.y, m.view.height, o.crit ? 0xffe14a : 0xffffff);
    this.showDamage(m, dmg, { crit: o.crit, color: o.color, kind: o.kind });
    let kbBase = o.knockback ?? 0;
    if (tier === 'push') kbBase = Math.max(kbBase, COMBAT_CFG.reactions.pushKnockback);
    if (kbBase && o.from && !m.isBoss) {
      const dx = m.x - o.from.x, dy = m.y - o.from.y; const d = Math.hypot(dx, dy) || 1;
      const kb = kbBase * (m.isElite ? 0.5 : 1);
      m.knockVx = (dx / d) * kb * 10; m.knockVy = (dy / d) * kb * 10; m.knockT = 0.14;
      if (m.windup > 0 && kb > 0.5) m.windup = 0; // 강한 넉백은 공격을 끊는다
    }
    m.patternData.lastDmg = dmg; m.patternData.lastHpBefore = hpBefore;
    m.patternData.lastFromX = o.from?.x ?? m.x - 0.01; m.patternData.lastFromY = o.from?.y ?? m.y;
    if (m.hp <= 0) { this.killMonster(m); return true; }
    if (tier === 'knockdown') this.knockdown(m, COMBAT_CFG.reactions.knockdownTime);
    // 함정 + 넘어짐: 넘어진 시간 2배
    if (o.trap && this.time < m.knockdownUntil) {
      const r = reactionsFor({ ...this.statusOf(m), knockdown: true }, { trap: true }).find((x) => x.id === 'trap_fall');
      if (r) this.triggerReaction(m, r, {});
    }
    // 무력화 게이지 (플레이어 공격만)
    if (m.stagger && o.stagger !== undefined && o.from === this.player as Vec) {
      if (addStagger(m.stagger, dmg * o.stagger / 100, this.time, m.isBoss ? 'boss' : 'elite')) this.onStaggered(m);
    }
    // 피격 경직 (사수 등): 이동 정지 + 공격 준비 취소
    if (m.def.hitStagger) {
      m.staggerUntil = this.time + m.def.hitStagger;
      if (m.windup > 0) { m.windup = 0; m.attackCd = Math.max(m.attackCd, 0.2); }
    }
    return false;
  }

  killMonster(m: Monster) {
    if (m.dead) return;
    m.dead = true; m.hp = 0;
    if (m.breakable) {
      // 파괴: 파편·먼지·소리, 잔해는 잠시 남았다 사라짐. 처치 수·처치 효과 없음
      const color = Phaser.Display.Color.HexStringToColor(m.def.color).color;
      this.fx.deathBurst(m.x, m.y, 20, color, 10);
      this.fx.dust(m.x, m.y, 8, 1.1);
      playSfx('break');
      m.view.destroy();
      const sp = tileToScreen(m.x, m.y);
      const rub = this.scene.add.image(sp.x, sp.y, `brk_rubble_${m.breakable.type}`).setOrigin(0.5, BRK_FOOT / BRK_H).setDepth(depthOf(m.x, m.y, -0.2));
      this.scene.tweens.add({ targets: rub, alpha: 0, delay: 3500, duration: 1200, onComplete: () => rub.destroy() });
      this.emit('breakableBroken', m);
      return;
    }
    const color = Phaser.Display.Color.HexStringToColor(m.def.color).color;
    // v0.15.0 오버킬: 남은 체력의 2배 이상으로 처치 → 시체가 맞은 방향으로 날아감 / 아니면 처치 섬광
    const over = !m.isBoss && isOverkill(m.patternData.lastDmg ?? 0, m.patternData.lastHpBefore ?? 1);
    playSfx(over ? 'overkill' : 'kill', { vol: m.isElite || m.isBoss ? 1.3 : 1 });
    this.corpse(m, over);
    this.fx.deathBurst(m.x, m.y, m.view.height, color, m.isBoss ? 40 : m.isElite ? 22 : over ? 18 : 12);
    m.view.destroy();
    run.kills++;
    // 학살 연쇄: 2초 안 연속 처치, 3번째부터 추가 경험치
    const bonus = this.massacre.kill(this.time);
    if (this.massacre.count >= COMBAT_CFG.massacre.minShow) {
      const p0 = this.player;
      this.fx.callout(p0.x, p0.y, p0.view.height + 12, `학살 ×${this.massacre.count}`, this.massacre.count >= 5 ? '#ff8040' : '#ffc060');
      playSfx('massacre', { pitch: 1 + Math.min(0.6, this.massacre.count * 0.06) });
    }
    if (bonus > 0) { const extra = m.xp * bonus / 100; m.xp += extra; this.massacreXp += extra; }
    const p = this.player;
    const ps = p.stats;
    if (ps.lifeOnKill > 0) this.healPlayer(ps.lifeOnKill);
    // v0.16.0 피의 광란 '피의 갈증': 광란 중 처치 시 회복
    if (p.buffs.some((b) => b.id === 'blood_frenzy')) { const fh = getMod('blood_frenzy', run.cards, 'frenzyHeal'); if (fh) this.healPlayer(p.maxHp * fh.healPct / 100); }
    if (ps.manaOnKill > 0) p.mana = Math.min(ps.maxMana, p.mana + ps.manaOnKill);
    if (ps.hailstormOnKill > 0 && rng.chance(ps.hailstormOnKill / 100)) { const x = m.x, y = m.y; this.schedule(0.05, () => this.frostBurst(x, y, true)); }
    else if (ps.frostShardOnKill > 0 && rng.chance(ps.frostShardOnKill / 100)) { const x = m.x, y = m.y; this.schedule(0.05, () => this.frostBurst(x, y, false)); }
    if (m.elite?.effects.deathExplosion) {
      const x = m.x, y = m.y;
      const off = this.fx.telegraphCircle(x, y, 1.6, 600, 0xff6020);
      this.schedule(0.6, () => {
        off();
        this.fx.ring(x, y, 1.6, 0xff7a20, 300, true);
        if (Math.hypot(p.x - x, p.y - y) < 1.6) this.damagePlayer(m.damage[1] * 1.2, 'fire', null);
      });
    }
    this.emit('monsterKilled', m);
  }

  // ================= v0.15.0 전투 재미 =================
  /** 몬스터 재질 (타격음·파편 색) */
  materialOf(m: Monster): string {
    const M = COMBAT_CFG.materials as Record<string, string>;
    return M[m.def.id] ?? M._default;
  }
  statusOf(m: Monster) {
    const t = this.time;
    return {
      frozen: t < m.frozenUntil, bleed: this.bleedRemaining(m) > 0,
      burn: t < m.burnUntil || m.bleeds.some((b) => b.color === BURN_COLOR && b.until > t), poison: t < m.poisonUntil,
      stun: t < m.stunUntil && t >= m.knockdownUntil, staggered: isStaggered(m.stagger, t), knockdown: t < m.knockdownUntil,
    };
  }
  /** 남은 출혈 피해 합 (화상·독 제외) */
  bleedRemaining(m: Monster) {
    let sum = 0;
    for (const b of m.bleeds) if (b.until > this.time && b.color !== BURN_COLOR && b.color !== POISON_COLOR) sum += b.dps * (b.until - this.time);
    return sum;
  }
  applyBurn(m: Monster, sec: number) { if (m.dead || m.breakable) return; m.burnUntil = Math.max(m.burnUntil, this.time + sec); this.checkToxic(m); }
  applyPoison(m: Monster, sec: number) { if (m.dead || m.breakable) return; m.poisonUntil = Math.max(m.poisonUntil, this.time + sec); this.checkToxic(m); }
  private checkToxic(m: Monster) {
    const r = reactionsFor(this.statusOf(m), {}).find((x) => x.id === 'toxic_blast');
    if (r) this.triggerReaction(m, r, {});
  }
  /** 주력 스킬 적중 → 기력 생성 (한 번 휘두를 때 상한) */
  private gainMainMana(ranged: boolean) {
    const p = this.player;
    if (p.gainSeq !== p.swingSeq) { p.gainSeq = p.swingSeq; p.swingGain = 0; p.swingHits = 0; }
    // v0.16.0 구르며 장전: 구른 뒤 첫 주력 휘두름은 기력 생성 배수
    const reload = this.time < p.reloadUntil ? passiveParams('roll_reload').manaGenMul : 1;
    const g = manaFromHit(p.swingHits, p.swingGain, { ranged, genPct: p.stats.manaGenPct }) * reload;
    p.swingHits++; this.combatStats.mainHits++;
    if (g <= 0) return;
    p.swingGain += g;
    const before = p.mana;
    p.mana = Math.min(p.stats.maxMana, p.mana + g);
    this.combatStats.manaGained += p.mana - before;
    if (p.mana > before) this.emit('manaGain', p.mana - before);
  }
  /** 넘어짐: 행동 불가 + 눕는 연출 */
  knockdown(m: Monster, sec: number) {
    if (m.isBoss || m.isElite || m.dead) return;
    const fresh = this.time >= m.knockdownUntil;
    m.knockdownUntil = Math.max(m.knockdownUntil, this.time + sec);
    m.stunUntil = Math.max(m.stunUntil, m.knockdownUntil); m.windup = 0;
    if (fresh) {
      this.combatStats.knockdowns++;
      m.view.fallDown(sec * 1000);
      playSfx('knockdown');
      this.fx.dust(m.x, m.y, 4, 0.8);
    }
  }
  /** 무력화: 행동 정지·받는 피해 증가 + 슬로 모션·큰 소리·외침 */
  private onStaggered(m: Monster) {
    const s = m.stagger!;
    this.combatStats.staggers++;
    m.stunUntil = Math.max(m.stunUntil, s.until); m.windup = 0;
    const c = COMBAT_CFG.stagger;
    this.slowmo(c.slowmo.duration, c.slowmo.scale);
    playSfx('stagger_break');
    this.fx.callout(m.x, m.y, m.view.height + 10, '무력화!', '#ffe040');
    this.fx.ring(m.x, m.y, 1.6, 0xffe040, 420, true);
    this.fx.shake(0.008, 160); this.fx.zoomPunch(0.035, 120);
    this.emit('monsterStaggered', m);
  }
  /** v0.18.0 패링: 무력화 게이지 최대치의 pct% 축적 (정예·보스) */
  parryStagger(m: Monster, pct: number) {
    if (!m.stagger || m.dead) return;
    if (addStagger(m.stagger, m.stagger.max * pct / 100, this.time, m.isBoss ? 'boss' : 'elite')) this.onStaggered(m);
  }
  /** SkillRunner.stun 등 기절 효과 → 무력화 게이지 */
  staggerFromStun(m: Monster, sec: number) {
    if (!m.stagger) return;
    if (addStagger(m.stagger, m.stagger.max * COMBAT_CFG.stagger.stunPerSec / 100 * sec, this.time, m.isBoss ? 'boss' : 'elite')) this.onStaggered(m);
  }
  /** 상태 반응 발동 */
  triggerReaction(m: Monster, r: ReactionDef, ctx: { bleedLeft?: number }) {
    if (m.dead) return;
    if ((m.reactCd[r.id] ?? 0) > this.time) return;
    m.reactCd[r.id] = this.time + r.cooldown;
    const s = this.player.stats as unknown as Record<string, number>;
    const boost = 1 + (r.boostStat ? s[r.boostStat] ?? 0 : 0) / 100;
    const col = Phaser.Display.Color.HexStringToColor(r.color).color;
    const x = m.x, y = m.y;
    this.reactionFx(m, r.id);
    if (r.id === 'shatter') {
      m.frozenUntil = 0;
      this.fx.ring(x, y, r.radius!, col, 360, true);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; this.fx.sparks(x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, 30, 0xd8f4ff, 4, 1.2); }
      this.damageMonster(m, this.rollPlayerDamage(r.damagePct! / 100) * boost, { color: r.color, kind: 'reaction', from: this.player, knockback: 0.4 });
      for (const o of this.monstersInRadius(x, y, r.radius!)) if (o !== m && !o.breakable) this.damageMonster(o, this.rollPlayerDamage(r.shardPct! / 100) * boost, { color: r.color, kind: 'reaction', from: { x, y }, knockback: 0.3 });
    } else if (r.id === 'arterial') {
      const left = ctx.bleedLeft ?? this.bleedRemaining(m);
      m.bleeds = m.bleeds.filter((b) => b.color === BURN_COLOR || b.color === POISON_COLOR);
      this.fx.sparks(x, y, 34, 0xff2020, 16, 1.4);
      this.damageMonster(m, Math.max(1, left * r.burstMul! * boost), { color: r.color, kind: 'reaction', from: this.player });
    } else if (r.id === 'toxic_blast') {
      m.burnUntil = 0; m.poisonUntil = 0;
      this.fx.ring(x, y, r.radius!, col, 380, true); this.fx.ring(x, y, r.radius! * 0.7, 0xff9040, 300);
      this.fx.shake(0.005, 110);
      this.addField({ pts: [{ x, y }], r: r.radius! * 0.8, dpsMul: (r.fieldPct! / 100) * 2, until: this.time + r.fieldTime!, tick: 0.5, color: col });
      for (const o of this.monstersInRadius(x, y, r.radius!)) if (!o.breakable) this.damageMonster(o, this.rollPlayerDamage(r.damagePct! / 100) * boost, { color: r.color, kind: 'reaction', from: { x, y }, knockback: 0.5 });
    } else if (r.id === 'trap_fall') {
      m.knockdownUntil = this.time + COMBAT_CFG.reactions.knockdownTime * r.knockdownMul!;
      m.stunUntil = Math.max(m.stunUntil, m.knockdownUntil);
    }
  }
  /** 반응 이름 크게 + 고유 소리 + 도감 기록 */
  private reactionFx(m: Monster, id: string) {
    const r = getReaction(id);
    this.combatStats.reactions[id] = (this.combatStats.reactions[id] ?? 0) + 1;
    this.fx.callout(m.x, m.y, m.view.height + 16, `${r.name}!`, r.color);
    playSfx(r.sfx);
    this.emit('reaction', id);
  }
  /** 피해 숫자: 설정(전부/합산/치명타만/끄기) + 같은 대상 0.3초 합산 */
  showDamage(m: Monster, dmg: number, o: { crit?: boolean; color?: string; kind?: string } = {}) {
    const mode = profile.settings.damageNumbers ?? 'merged';
    const kind = o.kind === 'dot' || !o.kind ? 'normal' : o.kind;
    if (!showDamageNumber(mode, { crit: o.crit, kind })) return;
    const reaction = kind === 'reaction';
    if (mode !== 'all') {
      const res = this.merger.add(m.id, dmg, this.time, { crit: o.crit, kind });
      const key = m.id * 2 + (reaction ? 1 : 0);
      const t = this.numbers.get(key);
      if (res.action === 'update' && t && t.active) { this.fx.bumpNumber(t, res.entry.total, res.entry.crit); return; }
      this.numbers.set(key, this.fx.damageNumber(m.x, m.y, m.view.height, dmg, { crit: o.crit, color: o.color, reaction }));
      return;
    }
    this.fx.damageNumber(m.x, m.y, m.view.height, dmg, { crit: o.crit, color: o.color, reaction });
  }
  /** 처치 연출: 섬광 1프레임 + (오버킬) 날아가는 시체·벽 충돌 먼지·재질 파편 */
  private corpse(m: Monster, over: boolean) {
    const b = m.view.body; const sp = tileToScreen(m.x, m.y);
    const img = this.scene.add.image(sp.x + b.x, sp.y + b.y, b.texture.key, b.frame.name).setOrigin(b.originX, b.originY).setScale(Math.abs(b.scaleX), b.scaleY)
      .setFlipX(b.flipX).setDepth(m.view.root.depth).setTintFill(0xffffff);
    this.scene.time.delayedCall(40, () => { if (img.active) img.clearTint(); });
    const debris = Phaser.Display.Color.HexStringToColor((COMBAT_CFG.debris as Record<string, string>)[this.materialOf(m)] ?? '#a08060').color;
    if (!over) {
      this.scene.tweens.add({ targets: img, alpha: 0, scaleY: b.scaleY * 0.6, duration: 260, onComplete: () => img.destroy() });
      return;
    }
    this.combatStats.overkills++;
    const c = COMBAT_CFG.overkill;
    const fx0 = m.patternData.lastFromX ?? m.x - 1, fy0 = m.patternData.lastFromY ?? m.y;
    let dx = m.x - fx0, dy = m.y - fy0; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    // 날아갈 경로: 벽에 닿으면 그 자리에서 멈춤
    const full = c.flySpeed * c.flyTime; let tx = m.x, ty = m.y; let wall = false;
    for (let t = 0.2; t <= full; t += 0.2) { const nx = m.x + dx * t, ny = m.y + dy * t; if (!this.map.walkable(nx, ny)) { wall = true; break; } tx = nx; ty = ny; }
    const end = tileToScreen(tx, ty); const frac = Math.hypot(tx - m.x, ty - m.y) / full;
    const ms = Math.max(120, c.flyTime * 1000 * Math.max(0.3, frac));
    this.fx.sparks(m.x, m.y, m.view.height * 0.5, debris, 12, 1.5);
    this.scene.tweens.add({ targets: img, x: end.x, y: end.y + b.y, angle: (dx >= 0 ? 1 : -1) * 220, duration: ms, ease: 'Quad.easeOut',
      onComplete: () => {
        if (wall) { this.fx.dust(tx, ty, 8, 1.2); this.fx.shake(c.wallShake, 90); playSfx('wall_thud'); this.fx.sparks(tx, ty, 20, debris, 10, 1.2); }
        this.scene.tweens.add({ targets: img, alpha: 0, duration: 380, delay: 200, onComplete: () => img.destroy() });
      } });
  }

  healPlayer(n: number) {
    const p = this.player;
    p.hp = Math.min(p.maxHp, p.hp + n);
  }

  /** 플레이어 피격 */
  damagePlayer(amount: number, type: 'phys' | 'fire' | 'cold', source: Monster | null, from: Vec | null = null, proj: Projectile | null = null) {
    const p = this.player;
    if (p.dead || this.time < p.invulnUntil) return;
    if (this.time < p.blockUntil) { this.emit('blocked', source); this.fx.sparks(p.x, p.y, 40, 0xa0d0ff, 12, 1.2); return; }
    // v0.18.0 우클릭 막기·패링: 방향이 있는 공격만 (공격한 몬스터 또는 from). null이면 완전히 막음(패링)
    if (this.guard) {
      const at = from ?? (source ? { x: source.x, y: source.y } : null);
      const g = at ? this.guard(amount, type, source, at, proj) : amount;
      if (g === null) return;
      amount = g;
    }
    const s = p.stats;
    let dmg = amount;
    if (source && source.weakenUntil > this.time) dmg *= 1 - source.weakenPct / 100;
    if (this.time < p.tauntDrUntil) dmg *= 1 - p.tauntDrPct / 100;
    if (this.time < p.hasteUntil) dmg *= 1 - (passiveMod('kill_haste', 'hasteDr')?.dr ?? 0) / 100;
    if (type === 'phys') dmg *= 1 - s.damageReduction;
    dmg *= 1 - s.damageReductionPct / 100;
    if (type === 'fire') dmg *= 1 - s.fireRes / 100;
    if (type === 'cold') dmg *= 1 - s.coldRes / 100;
    dmg = Math.max(1, Math.round(dmg));
    p.hp -= dmg;
    p.view.flash(70);
    playSfx('playerHurt');
    this.fx.damageNumber(p.x, p.y, p.view.height, dmg, { player: true });
    if (dmg >= p.maxHp * FX.playerHurtShakePct / 100) this.fx.shake(0.006, 90);   // 큰 피격만
    // v0.16.0 강철 의지 '가시 갑옷'
    if (source && !source.dead && p.buffs.some((b) => b.id === 'iron_will')) { const th = getMod('iron_will', run.cards, 'willThorns'); if (th) this.damageMonster(source, amount * th.reflect / 100, { color: '#c0c8d0' }); }
    // 반사
    if (source && !source.dead && s.reflectPct > 0) {
      const refl = amount * (s.reflectPct / 100);
      this.damageMonster(source, refl, { color: '#c080ff' });
      if (this.hasRes('stinging_dawn')) this.healPlayer(refl * this.resParam('stinging_dawn', 'healPct') / 100);
    }
    // 서리 맹세: 피격 시 주변 빙결
    if (s.freezeOnHitChance > 0 && rng.chance(s.freezeOnHitChance / 100)) {
      this.fx.ring(p.x, p.y, 2.5, 0x8fd8ff, 400, true);
      for (const m of this.monstersInRadius(p.x, p.y, 2.5)) this.freeze(m, 1.5);
    }
    // 분노(패시브): 피격 시 공격속도 중첩
    if (passiveOn('rage')) {
      const prm = passiveParams('rage');
      p.rageStacks = Math.min(prm.maxStacks, p.rageStacks + 1);
      p.rageUntil = this.time + prm.duration;
    }
    this.emit('playerDamaged', dmg);
    if (p.hp <= 0) {
      p.hp = 0; p.dead = true;
      this.emit('playerDied');
    }
  }

  monstersInRadius(x: number, y: number, r: number) {
    return this.monsters.filter((m) => !m.dead && Math.hypot(m.x - x, m.y - y) <= r + m.radius);
  }

  /** 화면 좌표(월드 픽셀) 아래의 몬스터 */
  monsterAtScreen(sx: number, sy: number): Monster | null {
    let best: Monster | null = null, bestD = Infinity;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const p = tileToScreen(m.x, m.y);
      const cy = p.y - m.view.height * 0.5;
      const rx = Math.max(16, m.radius * 50), ry = Math.max(22, m.view.height * 0.55);
      const nx = (sx - p.x) / rx, ny = (sy - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d <= 1 && d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  // ---------------- 플레이어 투사체 · 장판 · 덫 · 깃발 ----------------
  /** v0.17.0 총 발사: 총구(무기 tip) 화면 좌표를 돌려주고 리그에 반동을 알린다. 무기 그림이 없으면 null */
  gunFired(): { x: number; y: number } | null {
    const tip = this.rig?.tipWorld() ?? null;
    this.rig?.fire();
    return tip;
  }
  firePlayerProjectile(o: { from: Vec; dir: Vec; speed: number; range: number; width?: number; pierce?: number; texture?: string; tint?: number; spin?: number; scale?: number;
    onHit: (m: Monster, pr: PlayerProjectile) => void; onEnd?: (pr: PlayerProjectile) => void; muzzle?: { x: number; y: number } | null }) {
    const s = tileToScreen(o.dir.x, o.dir.y);
    const sprite = this.scene.add.image(0, 0, o.texture ?? 'arrow').setRotation(Math.atan2(s.y, s.x)).setScale(o.scale ?? 1);
    if (o.tint) sprite.setTint(o.tint);
    const pr: PlayerProjectile = {
      x: o.from.x + o.dir.x * 0.4, y: o.from.y + o.dir.y * 0.4, vx: o.dir.x * o.speed, vy: o.dir.y * o.speed, ttl: o.range / o.speed,
      width: o.width ?? 0.35, pierce: o.pierce ?? 0, hit: new Set(), sprite, spin: o.spin, onHit: o.onHit, onEnd: o.onEnd,
    };
    // 총구에서 나와 0.1초 동안 원래 높이(발 위 30px)로 합류
    if (o.muzzle) { const st = tileToScreen(pr.x, pr.y); pr.muzzleOff = { x: o.muzzle.x - st.x, y: o.muzzle.y - st.y, t: 0 }; }
    this.playerProjectiles.push(pr);
    return pr;
  }
  private updatePlayerProjectiles(dt: number) {
    for (const pr of this.playerProjectiles) {
      if (pr.ended) continue;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.ttl -= dt;
      const sp = tileToScreen(pr.x, pr.y);
      let ox = 0, oy = -30;
      const mo = pr.muzzleOff;
      if (mo && mo.t < 0.1) { mo.t += dt; const k = Math.min(1, mo.t / 0.1); ox = mo.x * (1 - k); oy = mo.y * (1 - k) - 30 * k; }
      pr.sprite.setPosition(sp.x + ox, sp.y + oy).setDepth(depthOf(pr.x, pr.y, 2));
      if (pr.spin) pr.sprite.rotation += pr.spin * dt;
      pr.trail = (pr.trail ?? 0) + dt;
      if (pr.trail > 0.03) { pr.trail = 0; this.fx.trailAt(pr.sprite.x, pr.sprite.y, pr.sprite.rotation); }
      let end = pr.ttl <= 0 || !this.map.walkable(pr.x, pr.y);
      if (!end) for (const m of this.monsters) {
        if (m.dead || pr.hit.has(m.id)) continue;
        if (Math.hypot(m.x - pr.x, m.y - pr.y) > m.radius + pr.width) continue;
        pr.hit.add(m.id);
        pr.onHit(m, pr);
        if (pr.pierce-- <= 0) { end = true; break; }
      }
      if (end) { pr.ended = true; pr.onEnd?.(pr); pr.sprite.destroy(); }
    }
    this.playerProjectiles = this.playerProjectiles.filter((pr) => !pr.ended);
  }
  addField(f: GroundField) { this.fields.push(f); }
  private updateFields(dt: number) {
    const p = this.player;
    for (const f of this.fields) {
      f.tick -= dt;
      if (f.tick <= 0) {
        f.tick = 0.5;
        for (const pt of f.pts) if (rng.chance(0.5)) this.fx.dust(pt.x, pt.y, 1, 0.5);
        for (const m of this.monsters) {
          if (m.dead || !f.pts.some((pt) => Math.hypot(m.x - pt.x, m.y - pt.y) <= f.r + m.radius)) continue;
          const c = f.status === 'poison' ? POISON_COLOR : f.status === 'burn' ? '#ff9a40' : '#ffb070';
          if (!this.damageMonster(m, this.rollPlayerDamage(f.dpsMul * 0.5), { color: c, kind: 'dot' })) {
            if (f.status === 'poison') this.applyPoison(m, 1.2); else if (f.status === 'burn') this.applyBurn(m, 1.2);
          }
        }
      }
    }
    this.fields = this.fields.filter((f) => f.until > this.time);
    // 덫
    for (const t of this.traps) {
      const m = this.monsters.find((o) => !o.dead && Math.hypot(o.x - t.x, o.y - t.y) <= t.r * 0.6 + o.radius);
      if (m) { t.until = 0; t.onTrigger(m); }
    }
    for (const t of this.traps) if (t.until <= this.time) t.sprite.destroy();
    this.traps = this.traps.filter((t) => t.until > this.time);
    // 깃발: 범위 안이면 버프, 공포의 깃발이면 적 둔화
    let inside: Effect[] = [];
    for (const b of this.banners) {
      if (Math.hypot(p.x - b.x, p.y - b.y) <= b.r) inside = b.effects;
      if (b.slow) for (const m of this.monstersInRadius(b.x, b.y, b.r)) m.slowUntil = Math.max(m.slowUntil, this.time + 0.3);
      b.sprite.setAlpha(0.35 + Math.sin(this.time * 4) * 0.1);
    }
    if ((inside.length > 0) !== (p.bannerEffects.length > 0)) { p.bannerEffects = inside; this.markStatsDirty(); }
    for (const b of this.banners) if (b.until <= this.time) { b.sprite.destroy(); b.flag.destroy(); }
    this.banners = this.banners.filter((b) => b.until > this.time);
  }

  destroy() {
    for (const pr of this.playerProjectiles) pr.sprite.destroy();
    for (const t of this.traps) t.sprite.destroy();
    for (const b of this.banners) { b.sprite.destroy(); b.flag.destroy(); }
    for (const pr of this.projectiles) pr.sprite.destroy();
    this.removeAllListeners();
  }
}
