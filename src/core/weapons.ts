// 무기 종류 · 주력 스킬 · 태그 잠금 (Phaser 비의존)
import { getBase, getSkill, WEAPON_TYPES } from './data';
import type { Rng } from './rng';
import type { EquipItem, Equipment, SkillTag, WeaponType } from './types';
import { cardsOfSkill, type CardStacks } from './skills';

export const UNARMED_MAIN = 'fists';

export function weaponTypeOf(item: EquipItem | null | undefined): WeaponType | null {
  return item ? getBase(item.baseId).weaponType ?? null : null;
}
export const isTwoHanded = (item: EquipItem | null | undefined) => { const t = weaponTypeOf(item); return t ? WEAPON_TYPES[t].twoHanded : false; };
/** 장착 무기의 태그 (무기 없음 = 근접) */
export function weaponTag(eq: Partial<Equipment>): 'melee' | 'ranged' {
  const t = weaponTypeOf(eq.weapon);
  return t ? WEAPON_TYPES[t].tag : 'melee';
}
/** 주력 스킬 굴림 (무기 종류 후보 가중치) */
export function rollMainSkill(rng: Rng, type: WeaponType, exclude?: string): string {
  const w = { ...WEAPON_TYPES[type].mains };
  if (exclude && Object.keys(w).length > 1) delete w[exclude];
  return rng.weighted(w);
}
/** 현재 주력 스킬 */
export function mainSkillOf(eq: Partial<Equipment>): string {
  const w = eq.weapon;
  if (!w || !weaponTypeOf(w)) return UNARMED_MAIN;
  return w.mainSkill ?? Object.keys(WEAPON_TYPES[weaponTypeOf(w)!].mains)[0];
}
/** 이 무기 태그로 쓸 수 있는 스킬인가 (공용은 항상) */
export function skillUsable(skillId: string, tag: 'melee' | 'ranged') {
  const t: SkillTag = getSkill(skillId).tag;
  return t === 'common' || t === tag;
}
/** 비활성 카드: 지금 주력이 아닌 주력 스킬에 묶여 보관 중인 카드 수 */
export function inactiveMainCards(cards: CardStacks, currentMain: string) {
  let n = 0;
  for (const [id, k] of Object.entries(cards)) {
    const skill = id.split('.')[0];
    if (skill !== currentMain && getSkill(skill).kind === 'main') n += k;
  }
  return n;
}
/** 무기 교체 미리보기 */
export function swapPreview(eq: Partial<Equipment>, next: EquipItem, owned: string[], cards: CardStacks) {
  const curMain = mainSkillOf(eq);
  const nextEq = { ...eq, weapon: next };
  const nextMain = mainSkillOf(nextEq);
  const tag = weaponTag(nextEq), curTag = weaponTag(eq);
  const locked = owned.filter((s) => getSkill(s).kind !== 'main' && skillUsable(s, curTag) && !skillUsable(s, tag));
  const restored = cardsOfSkill(nextMain).reduce((s, c) => s + (cards[c.id] ?? 0), 0);
  return { curMain, nextMain, mainChanges: curMain !== nextMain, locked, restoredCards: restored, tagChanges: tag !== curTag };
}
