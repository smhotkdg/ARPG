// JSON 데이터 로더. 모든 밸런스 수치는 src/data/*.json 에서만 온다.
import runesJson from '../data/runes.json';
import runewordsJson from '../data/runewords.json';
import itemsJson from '../data/items.json';
import affixesJson from '../data/affixes.json';
import uniquesJson from '../data/uniques.json';
import monstersJson from '../data/monsters.json';
import skillsJson from '../data/skills.json';
import droptablesJson from '../data/droptables.json';
import type {
  AffixDef, BaseItemDef, ElitePrefixDef, MonsterDef, RuneDef, RunewordDef, SkillDef, UniqueDef, DropCategory, Rarity,
} from './types';

export const RUNES = runesJson.runes as unknown as RuneDef[];
export const RUNEWORDS = runewordsJson.runewords as unknown as RunewordDef[];
export const BASES = itemsJson.bases as unknown as BaseItemDef[];
export const AFFIXES = affixesJson.affixes as unknown as AffixDef[];
export const RARE_NAMES = affixesJson.rareNames;
export const UNIQUES = uniquesJson.uniques as unknown as UniqueDef[];
export const MONSTERS = monstersJson.monsters as unknown as MonsterDef[];
export const ELITE_PREFIXES = monstersJson.elitePrefixes as unknown as ElitePrefixDef[];
export const ELITE = monstersJson.elite;
export const SCALING = monstersJson.scaling;
export const SPAWNS = monstersJson.spawns;
export const SKILLS = skillsJson.skills as unknown as SkillDef[];
export const SKILL_CONFIG = {
  startingSkill: skillsJson.startingSkill,
  activeSlots: skillsJson.activeSlots,
  levelUpChoices: skillsJson.levelUpChoices,
  maxLevel: skillsJson.maxLevel,
  xpCurve: skillsJson.xpCurve,
  perLevel: skillsJson.perLevel,
};

export interface DropCategoryDef {
  itemChance: number; itemCount: number; goldChance: number; gold: [number, number]; runeChance: number;
  fragmentChance: number; healthGlobeChance?: number; guaranteedRunes?: string[]; extraLesserRunes?: number; minRarity?: Rarity;
}
export const DROPTABLES = droptablesJson as unknown as {
  rarity: Record<Rarity, number>;
  rarityEmpowered: Record<Rarity, number>;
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
export const runeByOrder = (order: number) => RUNES.find((r) => r.order === order);
