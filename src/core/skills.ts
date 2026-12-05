// 스킬 수치 계산 (순수 함수). 랭크 대신 강화 카드: num 카드는 수치에 중첩, variant 카드는 동작(mod)을 바꾼다.
import { CARDS, getCard, getSkill, SKILL_CONFIG } from './data';
import type { SkillCardDef } from './types';

/** 보유 카드 (card id → 중첩 수). 장비의 스킬 옵션은 extra로 더해진다 */
export type CardStacks = Record<string, number>;

const bySkill = new Map<string, SkillCardDef[]>();
for (const c of CARDS) { if (!bySkill.has(c.skill)) bySkill.set(c.skill, []); bySkill.get(c.skill)!.push(c); }
export const cardsOfSkill = (skillId: string) => bySkill.get(skillId) ?? [];

/** 스킬 수치 = 기본 params ← 변형 카드 params 덮어쓰기 ← 수치 카드(mul/add) × 중첩 */
export function skillParams(id: string, cards: CardStacks = {}, extra: CardStacks = {}): Record<string, number> {
  const def = getSkill(id);
  const out: Record<string, number> = { ...def.params };
  for (const c of cardsOfSkill(id)) if (c.kind === 'variant' && cards[c.id] && c.params) Object.assign(out, c.params);
  for (const c of cardsOfSkill(id)) {
    if (c.kind !== 'num' || !c.param) continue;
    const n = (cards[c.id] ?? 0) + (extra[c.id] ?? 0);
    if (!n) continue;
    const base = out[c.param] ?? 0;
    out[c.param] = c.mul !== undefined ? base * (1 + c.mul * n) : base + (c.add ?? 0) * n;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}

/** 보유한 변형(mod) 목록 */
export function skillMods(id: string, cards: CardStacks): { mod: string; params: Record<string, number>; card: SkillCardDef }[] {
  return cardsOfSkill(id).filter((c) => c.kind === 'variant' && cards[c.id] && c.mod).map((c) => ({ mod: c.mod!, params: c.modParams ?? {}, card: c }));
}
/** 특정 mod를 가졌으면 그 수치, 없으면 null */
export function getMod(id: string, cards: CardStacks, mod: string): Record<string, number> | null {
  const m = skillMods(id, cards).find((x) => x.mod === mod);
  return m ? m.params : null;
}

/** 이 카드를 지금 고를 수 있는가: 수치형은 최대 중첩 미만, 변형형은 같은 그룹을 아직 안 골랐을 때 */
export function cardAvailable(c: SkillCardDef, cards: CardStacks) {
  if (c.kind === 'num') return (cards[c.id] ?? 0) < (c.max ?? 3);
  return !cardsOfSkill(c.skill).some((o) => o.kind === 'variant' && o.group === c.group && cards[o.id]);
}
/** 스킬에 붙은 카드 수 (중첩 포함) */
export const cardCount = (skillId: string, cards: CardStacks) => cardsOfSkill(skillId).reduce((s, c) => s + (cards[c.id] ?? 0), 0);

/** 카드 적용. 변형형 그룹이 이미 차 있으면 false */
export function addCard(cards: CardStacks, cardId: string): boolean {
  const c = getCard(cardId);
  if (!cardAvailable(c, cards)) return false;
  cards[cardId] = (cards[cardId] ?? 0) + 1;
  return true;
}
/** 스킬의 카드 전부 제거 (슬롯 교체 시) */
export function removeSkillCards(cards: CardStacks, skillId: string) {
  for (const c of cardsOfSkill(skillId)) delete cards[c.id];
}

export function describeSkill(id: string, cards: CardStacks = {}, extra: CardStacks = {}) {
  const p = skillParams(id, cards, extra);
  return getSkill(id).description.replace(/\{(\w+)\}/g, (_, k) => fmt(p[k]));
}
const fmt = (v: number | undefined) => (v === undefined ? '?' : Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
/** 카드 설명 (장비 옵션 표기용: '갈고리 사슬 — 사거리 +20% ×2') */
export function describeCard(cardId: string, stacks = 1) {
  const c = getCard(cardId);
  return `${getSkill(c.skill).name}: ${c.text}${stacks > 1 ? ` ×${stacks}` : ''}`;
}

// ================= v0.16.0 계열 =================
export const FAMILY_NAMES: Record<string, string> = { fire: '화염', cold: '냉기', poison: '독', bleed: '출혈', earth: '대지', light: '빛', curse: '저주', physical: '물리' };
export const FAMILY_COLORS: Record<string, string> = { fire: '#ff8a40', cold: '#8fd8ff', poison: '#a8e060', bleed: '#ff5060', earth: '#d8a868', light: '#fff0a0', curse: '#c080ff', physical: '#d8d0c0' };
export const FAMILY_STAT: Record<string, string> = { fire: 'fireSkillPct', cold: 'coldSkillPct', poison: 'poisonSkillPct', bleed: 'bleedSkillPct', earth: 'earthSkillPct', light: 'lightSkillPct', curse: 'curseSkillPct' };
/**
 * 계열 숙련: 같은 계열 스킬에 붙인 강화 카드 1장마다 그 계열 피해 +perCard% (최대 max%).
 * "같은 계열 카드가 모이면 그 계열이 강해진다" — 장비·패시브의 계열 피해 %는 stats에서 따로 더한다.
 */
export function familyMastery(family: string | undefined, cards: CardStacks, cfg = (SKILL_CONFIG as { familyMastery?: { perCard: number; max: number } }).familyMastery): number {
  if (!family || family === 'physical' || !cfg) return 0;
  let n = 0;
  for (const [id, k] of Object.entries(cards)) {
    if (!k) continue;
    let c: SkillCardDef; try { c = getCard(id); } catch { continue; }
    if (getSkill(c.skill).family === family) n += k;
  }
  return Math.min(cfg.max, n * cfg.perCard);
}
/** 계열 피해 보너스 합 (%): 숙련 + 스탯(장비·패시브) */
export function familyBonus(family: string | undefined, cards: CardStacks, stats: Record<string, number>): number {
  if (!family || family === 'physical') return 0;
  return familyMastery(family, cards) + (stats[FAMILY_STAT[family]] ?? 0);
}
