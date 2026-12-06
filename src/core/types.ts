// 공통 타입. 게임 로직(core)은 Phaser에 의존하지 않는다.

export type StatKey =
  | 'minDamage' | 'maxDamage' | 'attackSpeed' | 'flatDamage' | 'damagePct'
  | 'fireDamage' | 'coldDamage' | 'attackSpeedPct' | 'moveSpeedPct'
  | 'maxHp' | 'maxMana' | 'hpRegen' | 'manaRegen' | 'lifeOnKill'
  | 'armor' | 'fireRes' | 'coldRes' | 'goldFind' | 'magicFind'
  | 'bleedChance' | 'reflectPct' | 'critChance' | 'critDamage'
  | 'fireExplodeChance' | 'freezeOnHitChance' | 'slowOnHit'
  // v0.4.0 석판·고대 주문 확장
  | 'frostShardOnKill' | 'lowHpDamagePct' | 'manaOnKill' | 'damageReductionPct' | 'uniqueFind' | 'allRes'
  | 'cursedDamagePct' | 'hpRegenPct' | 'xpPct' | 'itemQuantity' | 'cooldownReduction' | 'skillDamagePct'
  | 'hailstormOnKill' | 'lightLanceChance' | 'healAura'
  // v0.6.0 무기 빌드
  | 'mainSkillDamagePct'
  // v0.8.0 랜턴 (보조구)
  | 'lanternSlow'
  // v0.12.0 장신구·스킬 연결: 발동(procChance)·변환(convertPct)·변형 부여(grantVariant)는 Effect의 메타(proc/convert/grant)와 함께 쓴다
  | 'procChance' | 'convertPct' | 'grantVariant'
  | 'dashDistancePct' | 'dashCdPct' | 'dashEmpowerPct' | 'dashShockwave'
  | 'potionHealPct' | 'potionHastePct' | 'potionManaPct'
  | 'meleeSkillDamagePct' | 'rangedSkillDamagePct'
  // v0.15.0 자원 루프·무력화·상태 반응
  | 'manaGenPct' | 'staggerPct' | 'shatterDamagePct' | 'arterialDamagePct' | 'toxicBlastDamagePct' | 'execCritDamagePct'
  // v0.16.0 계열 피해 (화염·냉기·독·출혈·대지·빛·저주)
  | 'fireSkillPct' | 'coldSkillPct' | 'poisonSkillPct' | 'bleedSkillPct' | 'earthSkillPct' | 'lightSkillPct' | 'curseSkillPct'
  // v0.18.0 우클릭 행동 강화 (core/rightClick RC_STAT_ACTION)
  | 'parryHealPct' | 'blockDrPct' | 'lightDamagePct' | 'oilEfficiencyPct' | 'chargeStaggerPct' | 'chargeSpeedPct' | 'pullStunSec' | 'pullCdPct' | 'aimCritDamagePct' | 'kickPushPct' | 'digLuckPct';

/** 발동 조건: 적중 / 피격 / 처치 / 구르기 / 구급 상자 사용 */
export type ProcTrigger = 'hit' | 'struck' | 'kill' | 'dash' | 'potion';
export interface ProcMeta { trigger: ProcTrigger; skill: string }
/** 피해 변환: skill = 스킬 id | 'all' | 'melee' | 'ranged' */
export interface ConvertMeta { skill: string; to: 'fire' | 'cold' }
/** 효과: {stat, value} 공통 형식 + (v0.12.0) 발동·변환·변형 부여 메타 */
export interface Effect { stat: StatKey; value: number; proc?: ProcMeta; convert?: ConvertMeta; grant?: string }

/** 장비 칸 (v0.12.0: 목걸이·반지 2·벨트·신발 추가) */
export type Slot = 'weapon' | 'helm' | 'armor' | 'shield' | 'gloves' | 'amulet' | 'ring1' | 'ring2' | 'belt' | 'boots';
export const SLOTS: Slot[] = ['weapon', 'helm', 'armor', 'shield', 'gloves', 'amulet', 'ring1', 'ring2', 'belt', 'boots'];
/** 베이스 부위 (반지는 한 종류 → 반지 칸 2개 중 하나) */
export type BaseSlot = 'weapon' | 'helm' | 'armor' | 'shield' | 'gloves' | 'amulet' | 'ring' | 'belt' | 'boots';
export const BASE_SLOTS: BaseSlot[] = ['weapon', 'helm', 'armor', 'shield', 'gloves', 'amulet', 'ring', 'belt', 'boots'];
export const SLOT_NAMES: Record<Slot | BaseSlot, string> = {
  weapon: '무기', helm: '모자', armor: '작업복', shield: '보조구', gloves: '장갑',
  amulet: '목걸이', ring: '반지', ring1: '반지', ring2: '반지', belt: '벨트', boots: '신발',
};
/** 베이스 부위가 장비 칸에 들어가는가 */
export const fitsSlot = (b: BaseSlot, s: Slot) => (b === 'ring' ? s === 'ring1' || s === 'ring2' : b === s);
/** 베이스 부위 → 장착할 칸 (반지는 빈 칸 우선, 둘 다 차 있으면 첫 번째) */
export function equipSlotFor(b: BaseSlot, eq?: Partial<Record<Slot, unknown>>): Slot {
  if (b !== 'ring') return b;
  if (!eq || !eq.ring1) return 'ring1';
  if (!eq.ring2) return 'ring2';
  return 'ring1';
}
/** 장비 칸 → 베이스 부위 */
export const baseSlotOf = (s: Slot): BaseSlot => (s === 'ring1' || s === 'ring2' ? 'ring' : s);

export type Rarity = 'normal' | 'magic' | 'rare' | 'unique';
export type RuneTier = 'lesser' | 'middle' | 'greater';

export interface RuneDef {
  id: string; name: string; nameEn: string; glyph: string; tier: RuneTier; order: number;
  inPrototype: boolean; bossOnly?: boolean; weapon: Effect[]; armor: Effect[]; lore?: string;
}
export interface RunewordEffect { stat: StatKey; value: [number, number] }
export interface RunewordDef {
  id: string; name: string; slot: BaseSlot; sockets: number; runes: string[]; effects: RunewordEffect[];
  description: string; legacyRunes?: string[];
}
export type Quality = 'crude' | 'normal' | 'superior' | 'elite';
export interface QualityDef { id: Quality; name: string; chance: number; statMul: number; socketBonus: number; rwFloor: number }
export interface BaseItemDef {
  id: string; name: string; slot: BaseSlot; icon: string; w: number; h: number; maxSockets: number; stats: Effect[];
  weaponType?: WeaponType;
  potionSlots?: number;   // v0.12.0 벨트: 구급 상자 칸
}
export interface AffixDef {
  id: string; type: 'prefix' | 'suffix'; name: string; stat: StatKey; min: number; max: number; slots?: BaseSlot[];
  proc?: ProcMeta; convert?: ConvertMeta;
}
export interface UniqueDef { id: string; name: string; base: string; effects: Effect[]; flavor: string; minDepth?: number }

export type Behavior = 'melee' | 'ranged' | 'swarm' | 'flee' | 'boss' | 'breakable' | 'bomber';
export interface MonsterDef {
  /** v0.19.1 패링 판정 시간창 추가(초) — 예비동작이 아주 짧은 몬스터용 */
  parryWindowBonus?: number;
  /** v0.16.0 방패 미라: 정면(frontArc°) 피해 감소율 0~1, 방패 회전 속도(°/초) */
  frontBlock?: number; frontArc?: number; turnRate?: number;
  /** v0.16.0 모래 재칼 돌진 */
  dash?: { minRange: number; maxRange: number; telegraph: number; speed: number; distance: number; cooldown: number; damageMul: number };
  /** v0.16.0 자폭 스카라베 */
  bomb?: { trigger: number; fuse: number; radius: number; damageMul: number };
  id: string; name: string; hp: number; damage: [number, number]; speed: number; attackRange: number;
  attackCooldown: number; behavior: Behavior; aggroRange: number; xp: number; drop: DropCategory;
  radius: number; color: string; projectileSpeed?: number; keepDistance?: number; groupSize?: [number, number];
  despawnAfter?: number; boss?: BossDef; cursed?: boolean;
  // 원거리(사수) 전용 — 후퇴 제한·근접 당황·피격 경직
  retreatMaxTime?: number; retreatCooldown?: number; retreatSpeedMul?: number;
  panicRange?: number; meleeDamage?: [number, number]; meleeWindup?: number; hitStagger?: number;
}
export interface BossDef {
  patternCooldown: number;
  slam: { radius: number; telegraph: number; damage: [number, number]; count: number };
  summon: { monster: string; count: number; max: number; enragedCount?: number; enragedMax?: number };
  /** v0.16.0 모래 늪 (1페이즈부터) */
  sandpool?: { count: number; radius: number; telegraph: number; duration: number; damage: [number, number]; spread: number };
  charge: { speed: number; distance: number; telegraph: number; damage: [number, number]; width: number };
}
export interface ElitePrefixDef {
  id: string; name: string;
  effects: { speedMul?: number; attackCooldownMul?: number; damageTakenMul?: number; fireDamage?: [number, number]; deathExplosion?: number };
}

export type SkillKind = 'main' | 'active' | 'passive' | 'proc';
export type SkillTag = 'melee' | 'ranged' | 'common';
export type MainShape = 'cone' | 'circle' | 'line' | 'single' | 'projectile';
export interface SkillDef {
  id: string; name: string; kind: SkillKind; tag: SkillTag; icon: string; shape?: MainShape;
  target?: 'single' | 'self' | 'point'; mana?: number; cooldown?: number;
  params: Record<string, number>; description: string; fx?: string; color?: string; hidden?: boolean;
  /** v0.15.0 무력화 게이지 축적 배율 % (기본 100, 무거운 공격일수록 큼) */
  stagger?: number;
  /** v0.16.0 계열 태그 (화염·냉기·독·출혈·대지·빛·저주 · 물리) */
  family?: SkillFamily;
  /** v0.16.0 몸체 동작 (slash/heavy/thrust/shoot/cast) — 없으면 무기 공격 동작 */
  anim?: string;
  /** v0.16.0 새 액티브의 공통 실행 방식 */
  impl?: 'cone' | 'nova' | 'blast' | 'line' | 'projectile' | 'field' | 'buff' | 'turret' | 'summon';
  /** v0.16.0 그대로 스탯이 되는 패시브 params */
  statParams?: string[];
}
export type SkillFamily = 'fire' | 'cold' | 'poison' | 'bleed' | 'earth' | 'light' | 'curse' | 'physical';
/** 스킬 강화 카드: num(수치, 중첩) / variant(변형, 그룹 배타) */
export interface SkillCardDef {
  id: string; skill: string; kind: 'num' | 'variant'; name: string; text: string;
  param?: string; mul?: number; add?: number; max?: number;
  group?: string; mod?: string; modParams?: Record<string, number>; params?: Record<string, number>;
}
export type WeaponType = 'cleaver' | 'pickaxe' | 'harpoon' | 'machete' | 'firearm';
export interface WeaponTypeDef { name: string; twoHanded: boolean; tag: 'melee' | 'ranged'; mains: Record<string, number> }

export type DropCategory = 'normal' | 'swarm' | 'elite' | 'goblin' | 'boss';

// ---- 런타임 아이템 ----
export interface EquipItem {
  kind: 'equip';
  uid: number;
  baseId: string;
  rarity: Rarity;
  name: string;
  affixes: { affixId?: string; stat: StatKey; value: number }[];
  uniqueId?: string;
  sockets: number;        // 각인 홈 수 (일반 등급만)
  socketed: string[];     // 박힌 석판 id (순서대로)
  runeword?: string;      // 완성된 고대 주문 id
  rwRolls?: number[];     // 고대 주문 효과 굴림 값 (effects 순서)
  quality?: Quality;      // 베이스 품질 (없으면 normal)
  mainSkill?: string;     // 무기 주력 스킬 (좌클릭)
  mainRerolls?: number;   // 대장간 주력 재굴림 횟수
  skillMod?: { card: string; stacks: number };   // 스킬 전용 옵션 (레어 이상, 최대 1줄)
  skillMod2?: { card: string; stacks: number };  // v0.12.0 반지만 2줄째
  unid?: boolean;         // 미감정 (레어): 감정 전엔 기본 스탯만
  locked?: boolean;       // v0.11.0 잠금: 판매·분해·버리기·일괄 정리 대상에서 제외
  bought?: boolean;       // v0.17.0 보급관(상인)에게 산 장비: 수집가·처분형 요청 납품 불가 (사서 납품하는 골드 순환 차단)
  supply?: boolean;       // v0.17.0 기본 보급품: 가치 0 · 판매·분해·납품·기증·도박·각인 불가 · 창고 보관 불가 (탈출 시 장착 중이 아니면 반납)
  seed?: number;          // 감정 결과를 정하는 시드 (결정적)
  hintSkills?: string[];  // 드랍 당시 스킬 (스마트 드랍용, 감정 시 사용)
  corrupted?: boolean;    // 저주 각인: 대장간·재각인 불가
}
/** 소모품: 현장 감정 키트 · 봉인된 석관 */
export type ConsumableId = 'identify_scroll' | 'sealed_chest' | 'relic';
export interface ConsumableItem {
  kind: 'consumable'; uid: number; cid: ConsumableId; tier?: number;
  /** 미확인 유물 (v0.8.0): 시드·발견 층·감정 단계(0~3)·크기(1=1×1, 2=2×2) */
  relic?: { seed: number; depth: number; stage: number; size: 1 | 2; forcedJackpot?: boolean };
  locked?: boolean;
}
export interface RuneItem { kind: 'rune'; uid: number; runeId: string; locked?: boolean }
export type Item = EquipItem | RuneItem | ConsumableItem;

export type Equipment = Record<Slot, EquipItem | null>;
