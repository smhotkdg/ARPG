// 레벨업 3지선다 (Phaser 비의존). 주력 강화 / 보유 스킬 강화 / 새 스킬 / 패시브를 가중치로 섞는다.
import { CARDS, SKILLS, SKILL_CONFIG, getCard, getSkill } from './data';
import type { Rng } from './rng';
import { addCard, cardAvailable, removeSkillCards, type CardStacks } from './skills';
import { skillUsable } from './weapons';
import type { SkillCardDef, SkillDef } from './types';

export type ChoiceCategory = 'mainCard' | 'ownedCard' | 'newSkill' | 'passive';
export type Choice =
  | { type: 'mainCard' | 'ownedCard'; cardId: string }
  | { type: 'newSkill'; skillId: string; replace: boolean }
  | { type: 'passive'; skillId: string };

/** 판 중 빌드 상태 */
export interface BuildState {
  skills: string[];             // 보유한 액티브·패시브
  slots: (string | null)[];     // Q E R F (또는 Q W E R)
  cards: CardStacks;            // 보유 카드 (주력 카드 포함 — 주력별로 보관)
  mainSkill: string;            // 현재 무기의 주력
  tag: 'melee' | 'ranged';      // 현재 무기 태그
}

export const choiceCategory = (c: Choice): ChoiceCategory => c.type;
const isActive = (s: SkillDef) => s.kind === 'active';
const isPassive = (s: SkillDef) => s.kind === 'passive';

/** 각 종류의 후보 */
export function choicePools(st: BuildState, rng?: Rng) {
  const usable = (id: string) => skillUsable(id, st.tag);
  const mainCard = CARDS.filter((c) => c.skill === st.mainSkill && cardAvailable(c, st.cards));
  const ownedCard = CARDS.filter((c) => st.skills.includes(c.skill) && usable(c.skill) && cardAvailable(c, st.cards));
  const slotsFull = !st.slots.includes(null);
  // 슬롯이 가득 차면 새 스킬은 낮은 확률(replaceChance)로만 '교체' 카드로 등장
  const allowReplace = !slotsFull || (rng ? rng.chance(SKILL_CONFIG.levelUp.replaceChance) : false);
  const newSkill = allowReplace ? SKILLS.filter((s) => isActive(s) && !s.hidden && !st.skills.includes(s.id) && usable(s.id)) : [];
  const passive = SKILLS.filter((s) => isPassive(s) && !st.skills.includes(s.id) && usable(s.id));
  return { mainCard, ownedCard, newSkill, passive, slotsFull };
}

/**
 * 선택지 n장. 종류를 가중치로 고르고(후보가 있는 종류만), 그 안에서 무작위.
 * 같은 종류만 n장이 되면 마지막 장을 다른 종류로 다시 뽑는다(다른 종류가 있으면).
 * 액티브가 하나도 없으면 새 스킬 1장 보장(firstSkillGuaranteed).
 */
export function rollChoices(rng: Rng, st: BuildState, n = SKILL_CONFIG.levelUp.choices): Choice[] {
  const pools = choicePools(st, rng);
  const used = new Set<string>();
  const take = (cat: ChoiceCategory): Choice | null => {
    const list = (pools[cat] as (SkillCardDef | SkillDef)[]).filter((x) => !used.has(x.id));
    // 같은 변형 그룹의 카드가 한 번에 둘 다 나오지 않게
    const usedGroups = new Set([...used].map((id) => CARDS.find((c) => c.id === id)?.group).filter(Boolean));
    const ok = list.filter((x) => !('group' in x) || !x.group || !usedGroups.has(x.group));
    if (!ok.length) return null;
    const pick = rng.pick(ok);
    used.add(pick.id);
    if (cat === 'mainCard' || cat === 'ownedCard') return { type: cat, cardId: pick.id };
    if (cat === 'newSkill') return { type: 'newSkill', skillId: pick.id, replace: pools.slotsFull };
    return { type: 'passive', skillId: pick.id };
  };
  const remaining = (cat: ChoiceCategory) => (pools[cat] as { id: string }[]).some((x) => !used.has(x.id));
  const pickCat = (exclude: ChoiceCategory[] = []): ChoiceCategory | null => {
    const w = SKILL_CONFIG.levelUp.weights;
    const cands = (Object.keys(w) as ChoiceCategory[]).filter((c) => !exclude.includes(c) && remaining(c));
    if (!cands.length) return null;
    return rng.weighted(cands.map((c) => [c, w[c]] as [ChoiceCategory, number]));
  };
  const out: Choice[] = [];
  const hasActive = st.skills.some((s) => getSkill(s).kind === 'active');
  if (SKILL_CONFIG.levelUp.firstSkillGuaranteed && !hasActive && remaining('newSkill')) { const c = take('newSkill'); if (c) out.push(c); }
  let guard = 0;
  while (out.length < n && guard++ < 50) {
    let cat = pickCat();
    if (!cat) break;
    // 같은 종류만 n장 금지
    if (out.length === n - 1 && out.every((c) => c.type === cat)) cat = pickCat([cat]) ?? cat;
    const c = take(cat);
    if (c) out.push(c);
  }
  return rng.shuffle(out);
}

/**
 * 선택 적용. 새 스킬이 '교체'면 replaceSlot의 스킬을 빼고(그 스킬의 카드도 사라짐) 그 자리에 넣는다.
 * 반환: 실제로 바뀐 슬롯 인덱스(새 액티브) 또는 -1
 */
export function applyChoice(st: BuildState, c: Choice, replaceSlot?: number): number {
  if ('cardId' in c) { addCard(st.cards, c.cardId); return -1; }
  if (c.type === 'passive') { if (!st.skills.includes(c.skillId)) st.skills.push(c.skillId); return -1; }
  let i = st.slots.indexOf(null);
  if (c.replace || i < 0) {
    i = replaceSlot ?? -1;
    if (i < 0 || i >= st.slots.length) return -1;
    const old = st.slots[i];
    if (old) { st.skills = st.skills.filter((s) => s !== old); removeSkillCards(st.cards, old); }
  }
  st.slots[i] = c.skillId;
  if (!st.skills.includes(c.skillId)) st.skills.push(c.skillId);
  return i;
}

/** 선택지 표시용 정보 */
export function choiceInfo(c: Choice) {
  if ('cardId' in c) {
    const card = getCard(c.cardId);
    return { skillId: card.skill, card };
  }
  return { skillId: c.skillId, card: null };
}
