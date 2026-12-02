// 공통 타입. 게임 로직(core)은 Phaser에 의존하지 않는다.

export type StatKey =
  | 'minDamage' | 'maxDamage' | 'attackSpeed' | 'flatDamage' | 'damagePct'
  | 'fireDamage' | 'coldDamage' | 'attackSpeedPct' | 'moveSpeedPct'
  | 'maxHp' | 'maxMana' | 'hpRegen' | 'manaRegen' | 'lifeOnKill'
  | 'armor' | 'fireRes' | 'coldRes' | 'goldFind' | 'magicFind'
  | 'bleedChance' | 'reflectPct' | 'critChance' | 'critDamage'
  | 'fireExplodeChance' | 'freezeOnHitChance' | 'slowOnHit';

export interface Effect { stat: StatKey; value: number }

export type Slot = 'weapon' | 'helm' | 'armor' | 'shield' | 'gloves';
export const SLOTS: Slot[] = ['weapon', 'helm', 'armor', 'shield', 'gloves'];
export const SLOT_NAMES: Record<Slot, string> = { weapon: '무기', helm: '투구', armor: '갑옷', shield: '방패', gloves: '장갑' };

export type Rarity = 'normal' | 'magic' | 'rare' | 'unique';
export type RuneTier = 'lesser' | 'middle' | 'greater';

export interface RuneDef {
  id: string; name: string; nameEn: string; glyph: string; tier: RuneTier; order: number;
  inPrototype: boolean; bossOnly?: boolean; weapon: Effect[]; armor: Effect[];
}
export interface RunewordDef {
  id: string; name: string; slot: Slot; sockets: number; runes: string[]; effects: Effect[];
  description: string; originalRunes?: string[];
}
export interface BaseItemDef {
  id: string; name: string; slot: Slot; icon: string; w: number; h: number; maxSockets: number; stats: Effect[];
}
export interface AffixDef {
  id: string; type: 'prefix' | 'suffix'; name: string; stat: StatKey; min: number; max: number; slots?: Slot[];
}
export interface UniqueDef { id: string; name: string; base: string; effects: Effect[]; flavor: string; minDepth?: number }

export type Behavior = 'melee' | 'ranged' | 'swarm' | 'flee' | 'boss';
export interface MonsterDef {
  id: string; name: string; hp: number; damage: [number, number]; speed: number; attackRange: number;
  attackCooldown: number; behavior: Behavior; aggroRange: number; xp: number; drop: DropCategory;
  radius: number; color: string; projectileSpeed?: number; keepDistance?: number; groupSize?: [number, number];
  despawnAfter?: number; boss?: BossDef;
  // 원거리(궁수) 전용 — 후퇴 제한·근접 당황·피격 경직
  retreatMaxTime?: number; retreatCooldown?: number; retreatSpeedMul?: number;
  panicRange?: number; meleeDamage?: [number, number]; meleeWindup?: number; hitStagger?: number;
}
export interface BossDef {
  patternCooldown: number;
  slam: { radius: number; telegraph: number; damage: [number, number]; count: number };
  summon: { monster: string; count: number; max: number };
  charge: { speed: number; distance: number; telegraph: number; damage: [number, number]; width: number };
}
export interface ElitePrefixDef {
  id: string; name: string;
  effects: { speedMul?: number; attackCooldownMul?: number; damageTakenMul?: number; fireDamage?: [number, number]; deathExplosion?: number };
}

export interface SkillDef {
  id: string; name: string; type: 'active' | 'passive'; target?: 'single' | 'self' | 'point'; icon: string;
  mana?: number; cooldown?: number; params: Record<string, number>; perRank: Record<string, number>; description: string;
}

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
  sockets: number;        // 소켓 수 (일반 등급만)
  socketed: string[];     // 박힌 룬 id (순서대로)
  runeword?: string;      // 완성된 룬워드 id
}
export interface RuneItem { kind: 'rune'; uid: number; runeId: string }
export type Item = EquipItem | RuneItem;

export type Equipment = Record<Slot, EquipItem | null>;
