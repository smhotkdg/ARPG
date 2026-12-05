// JSON 데이터 로더. 모든 밸런스 수치는 src/data/*.json 에서만 온다.
import runesJson from '../data/runes.json';
import runewordsJson from '../data/runewords.json';
import itemsJson from '../data/items.json';
import affixesJson from '../data/affixes.json';
import uniquesJson from '../data/uniques.json';
import monstersJson from '../data/monsters.json';
import skillsJson from '../data/skills.json';
import skillCardsJson from '../data/skillCards.json';
import droptablesJson from '../data/droptables.json';
import depthsJson from '../data/depths.json';
import economyJson from '../data/economy.json';
import type {
  AffixDef, BaseItemDef, ElitePrefixDef, MonsterDef, RuneDef, RunewordDef, SkillDef, UniqueDef, DropCategory, Rarity, RuneTier, Quality, QualityDef,
  SkillCardDef, WeaponType, WeaponTypeDef,
} from './types';

export const RUNES = runesJson.runes as unknown as RuneDef[];
export const RUNEWORDS = runewordsJson.runewords as unknown as RunewordDef[];
export const BASES = itemsJson.bases as unknown as BaseItemDef[];
export const QUALITIES = itemsJson.qualities as unknown as QualityDef[];
export const getQuality = (q: Quality | undefined) => QUALITIES.find((x) => x.id === (q ?? 'normal'))!;
export const AFFIXES = affixesJson.affixes as unknown as AffixDef[];
export const RARE_NAMES = affixesJson.rareNames;
export const SKILL_MOD = (affixesJson as unknown as { skillMod: { chance: number; smartChance: number; stacks: [number, number]; rarities: Rarity[] } }).skillMod;
export const UNIQUES = uniquesJson.uniques as unknown as UniqueDef[];
export const MONSTERS = monstersJson.monsters as unknown as MonsterDef[];
export const ELITE_PREFIXES = monstersJson.elitePrefixes as unknown as ElitePrefixDef[];
export const ELITE = monstersJson.elite;
export const SCALING = monstersJson.scaling;
export const SPAWNS = monstersJson.spawns;
export const SKILLS = skillsJson.skills as unknown as SkillDef[];
export const SKILL_CONFIG = {
  activeSlots: skillsJson.activeSlots,
  maxLevel: skillsJson.maxLevel,
  xpCurve: skillsJson.xpCurve,
  perLevel: skillsJson.perLevel,
  familyMastery: (skillsJson as unknown as { familyMastery?: { perCard: number; max: number } }).familyMastery,
  levelUp: skillsJson.levelUp as {
    choices: number; weights: Record<'mainCard' | 'ownedCard' | 'newSkill' | 'passive', number>;
    refreshes: number; replaceChance: number; firstSkillGuaranteed: boolean;
  },
};
export const MAIN_COMBO = (skillsJson as unknown as { mainCombo: { every: number; damageMul: number; knockbackMul: number; resetAfter: number } }).mainCombo;
export const CARDS = skillCardsJson.cards as unknown as SkillCardDef[];
export const WEAPON_TYPES = itemsJson.weaponTypes as unknown as Record<WeaponType, WeaponTypeDef>;

export interface DropCategoryDef {
  itemChance: number; itemCount: number; goldChance: number; gold: [number, number]; runeChance: number;
  fragmentChance: number; healthGlobeChance?: number; guaranteedRunes?: string[]; extraLesserRunes?: number; minRarity?: Rarity;
}
export const DROPTABLES = droptablesJson as unknown as {
  socket: { chance: number; min: number };
  affixCount: { magic: [number, number]; rare: [number, number] };
  categories: Record<DropCategory, DropCategoryDef>;
  runeWeights: Record<string, number>;
  healthGlobe: { healPct: number };
};

const byId = <T extends { id: string }>(arr: T[]) => new Map(arr.map((x) => [x.id, x]));
const runeMap = byId(RUNES);
const runewordMap = byId(RUNEWORDS);
const baseMap = byId(BASES);
const uniqueMap = byId(UNIQUES);
const monsterMap = byId(MONSTERS);
const skillMap = byId(SKILLS);
const cardMap = byId(CARDS);

function must<T>(m: Map<string, T>, id: string, kind: string): T {
  const v = m.get(id);
  if (!v) throw new Error(`Unknown ${kind}: ${id}`);
  return v;
}
export const getRune = (id: string) => must(runeMap, id, 'rune');
export const getRuneword = (id: string) => must(runewordMap, id, 'runeword');
export const getBase = (id: string) => must(baseMap, id, 'base item');
export const getUnique = (id: string) => must(uniqueMap, id, 'unique');
export const getMonster = (id: string) => must(monsterMap, id, 'monster');
export const getSkill = (id: string) => must(skillMap, id, 'skill');
export const getCard = (id: string) => must(cardMap, id, 'skill card');
export interface DepthDef {
  depth: number; rarity: Record<Rarity, number>; maxSockets: number;
  runeTierWeights: Partial<Record<RuneTier, number>>; healthGlobeMul: number; fragmentMul: number; goldMul: number;
  uniqueMinDepth?: number; unlockText: string; xpMul?: number;
  biome: { name: string; floor: string[]; wall: string; wallTop: string; accent: string; decor: string[] };
}
export interface DepthConfig extends DepthDef { depth: number; monsterMul: number }
const DEPTHS = depthsJson.depths as unknown as DepthDef[];
/** 깊이(1부터) 설정. 표의 마지막 항목은 더 깊은 곳에도 적용되고, 몬스터 배율은 공식으로 계속 증가 */
export function getDepth(depth: number): DepthConfig {
  const d = Math.max(1, Math.floor(depth));
  const row = DEPTHS[Math.min(d, DEPTHS.length) - 1];
  return { ...row, depth: d, monsterMul: depthsJson.monsterMulBase + depthsJson.monsterMulPerDepth * (d - 1) };
}

import hideoutJson from '../data/hideout.json';
export const HIDEOUT = hideoutJson as unknown as {
  crystals: { bossMinDepth: number; bossAmount: [number, number]; eliteMinDepth: number; eliteChance: number; eliteAmount: [number, number]; perDepth: number };
  identifyScroll: { dropChance: Partial<Record<DropCategory, number>>; price: number };
  vendor: { sellPct: number; stockSize: number; reputation: number[]; stock: { kind: 'base' | 'socketBase' | 'magic' | 'scroll'; weight: number; price?: number }[] };
  collector: { requests: number; types: { type: string; weight: number; count?: number; reward: Record<string, number | [number, number]> }[] };
  quests: { active: number; rerollsPerVisit: number; types: { type: string; weight: number; depth?: number | [number, number]; count?: [number, number]; reward: Record<string, number> }[] };
  gallery: { slots: number; jackpotLog: number };
};
export const ECONOMY = economyJson as unknown as {
  stash: { cols: number; rows: number };
  safePouch: { cols: number; rows: number };
  runePouch: number;
  basicKit: string[];
  itemValue: { rarity: Record<Rarity, number>; perSocket: number; runewordBonus: number; runeBase: number; runeGrowth: number; qualityMul?: Record<Quality, number> };
};

export const runeByOrder = (order: number) => RUNES.find((r) => r.order === order);
