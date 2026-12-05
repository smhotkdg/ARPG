// 진품 감정 (v0.8.0): 미확인 유물 · 단계별 감정 · 암시장 매입가 · 박물관 기증 (Phaser 비의존 — 단위 테스트 대상)
import { GAMBLE } from './items';
import { createConsumable, generateItem, itemValue, setRelicDropHook, setRelicHooks } from './items';
import { HIDEOUT, RUNES } from './data';
import { addRunes, type Profile } from './save';
import { Rng } from './rng';
import type { ConsumableItem, DropCategory, Item } from './types';

export type Civ = 'sand' | 'temple' | 'abyss';
export type Grade = 'common' | 'fine' | 'masterwork';
export interface RelicProps { civ: Civ; grade: Grade; authentic: boolean; jackpot: boolean }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const RELIC = (GAMBLE as any).relic as {
  dropChance: Partial<Record<DropCategory, number>>; depthBonus: number; bigChance: number;
  civNames: Record<Civ, string>; gradeNames: Record<Grade, string>;
  civByDepth: Record<Civ, number>[]; gradeByCiv: Record<Civ, Record<Grade, number>>;
  authenticByGrade: Record<Grade, number>; jackpotIfAuthentic: Record<Grade, number>;
  value: Record<Civ, Record<Grade, number>>; jackpotValue: number; fakeValue: number;
  stageCost: number[]; blackMarketPct: number[]; jackpotRewards: { id: string; weight: number }[];
  pity: { start: number; step: number; maxBonus: number };
};
const GRADES: Grade[] = ['common', 'fine', 'masterwork'];
const CIVS: Civ[] = ['sand', 'temple', 'abyss'];
const norm = <K extends string>(w: Record<K, number>) => { const t = Object.values<number>(w).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries<number>(w).map(([k, v]) => [k, v / t])) as Record<K, number>; };
export const civWeights = (depth: number) => RELIC.civByDepth[Math.min(depth, RELIC.civByDepth.length) - 1];

/** 유물 속성 굴림 (드랍 때 시드로 결정) */
export function rollRelicProps(r: Rng, depth: number): RelicProps {
  const civ = r.weighted(civWeights(depth));
  const grade = r.weighted(RELIC.gradeByCiv[civ]);
  const authentic = r.chance(RELIC.authenticByGrade[grade]);
  const jackpot = authentic && r.chance(RELIC.jackpotIfAuthentic[grade]);
  return { civ, grade, authentic, jackpot };
}
export const relicProps = (it: ConsumableItem) => rollRelicProps(new Rng(it.relic!.seed), it.relic!.depth);

export function createRelic(r: Rng, depth: number): ConsumableItem {
  const it = createConsumable('relic');
  it.relic = { seed: r.int(1, 2 ** 31 - 2), depth, stage: 0, size: r.chance(RELIC.bigChance) ? 2 : 1 };
  return it;
}
/** 드랍 확률: 카테고리 확률 × (1 + depthBonus × (층−1)) */
export const relicDropChance = (cat: DropCategory, depth: number) => Math.min(1, (RELIC.dropChance[cat] ?? 0) * (1 + RELIC.depthBonus * (depth - 1)));

// ---------- 공개된 정보 · 기대 가치 ----------
/** 진품 가치 (잭팟이면 전설 유물 가치) */
const authValue = (civ: Civ, grade: Grade, jackpotP: number) => (1 - jackpotP) * RELIC.value[civ][grade] + jackpotP * RELIC.jackpotValue;
function evGivenGrade(civ: Civ, grade: Grade) {
  const pa = RELIC.authenticByGrade[grade];
  return pa * authValue(civ, grade, RELIC.jackpotIfAuthentic[grade]) + (1 - pa) * RELIC.fakeValue;
}
function evGivenCiv(civ: Civ) {
  const gw = norm(RELIC.gradeByCiv[civ]);
  return GRADES.reduce((s, g) => s + gw[g] * evGivenGrade(civ, g), 0);
}
/** 단계별로 드러난 정보 (화면 표시용) */
export function revealed(it: ConsumableItem) {
  const st = it.relic!.stage; const p = relicProps(it);
  return {
    stage: st,
    civ: st >= 1 ? p.civ : null,
    gradeOdds: st >= 1 ? norm(RELIC.gradeByCiv[p.civ]) : null,
    grade: st >= 2 ? p.grade : null,
    authenticChance: st >= 2 ? RELIC.authenticByGrade[p.grade] : null,
    authentic: st >= 3 ? p.authentic : null,
    jackpot: st >= 3 ? p.jackpot : null,
  };
}
/** 지금까지 드러난 정보로 계산한 기대 가치 */
export function expectedValue(it: ConsumableItem) {
  const r = revealed(it); const p = relicProps(it);
  if (r.stage >= 3) return p.authentic ? (p.jackpot ? RELIC.jackpotValue : RELIC.value[p.civ][p.grade]) : RELIC.fakeValue;
  if (r.stage === 2) return evGivenGrade(p.civ, p.grade);
  if (r.stage === 1) return evGivenCiv(p.civ);
  const cw = norm(civWeights(it.relic!.depth));
  return CIVS.reduce((s, c) => s + cw[c] * evGivenCiv(c), 0);
}
export const blackMarketPrice = (it: ConsumableItem) => Math.max(1, Math.round(expectedValue(it) * RELIC.blackMarketPct[it.relic!.stage]));
export const nextStageCost = (it: ConsumableItem) => RELIC.stageCost[it.relic!.stage] ?? null;

export function relicName(it: ConsumableItem) {
  const r = revealed(it);
  if (r.stage >= 3) return r.jackpot ? '전설 유물' : r.authentic ? `진품 ${RELIC.civNames[r.civ!]} 유물 (${RELIC.gradeNames[relicProps(it).grade]})` : '가품 유물';
  if (r.stage >= 2) return `미확인 유물 — ${RELIC.civNames[r.civ!]} · ${RELIC.gradeNames[r.grade!]}`;
  if (r.stage >= 1) return `미확인 유물 — ${RELIC.civNames[r.civ!]}`;
  return '미확인 유물';
}

// ---------- 감정 · 판매 · 기증 ----------
export type RelicResult = { ok: true; text: string; jackpot?: boolean; reward?: Item | string } | { ok: false; reason: string };
/** 다음 단계 감정 (골드). 최종 감정에서 천장: 잭팟 없이 연속 start회 이상이면 진품일 때 잭팟 확률 상승 */
export function appraiseRelic(p: Profile, it: ConsumableItem, r: Rng): RelicResult {
  const cost = nextStageCost(it);
  if (cost === null) return { ok: false, reason: '이미 최종 감정을 마쳤습니다' };
  if (p.gold < cost) return { ok: false, reason: `골드가 부족합니다 (${cost})` };
  p.gold -= cost;
  it.relic!.stage++;
  const rv = revealed(it);
  if (rv.stage === 1) return { ok: true, text: `연대 측정: ${RELIC.civNames[rv.civ!]}` };
  if (rv.stage === 2) return { ok: true, text: `세부 감정: ${RELIC.gradeNames[rv.grade!]} · 진품일 확률 ${Math.round(rv.authenticChance! * 100)}%` };
  // 최종
  const props = relicProps(it);
  let jackpot = props.jackpot;
  const misses = p.pity.relic ?? 0;
  if (props.authentic && !jackpot && misses >= RELIC.pity.start) jackpot = r.chance(Math.min(RELIC.pity.maxBonus, (misses - RELIC.pity.start + 1) * RELIC.pity.step));
  if (jackpot) it.relic!.forcedJackpot = !props.jackpot;
  p.pity.relic = jackpot ? 0 : misses + 1;
  if (!props.authentic) return { ok: true, text: '최종 감정: 가품 — 헐값이다' };
  if (!jackpot) return { ok: true, text: `최종 감정: 진품! ${RELIC.civNames[props.civ]} ${RELIC.gradeNames[props.grade]}` };
  // 잭팟: 전설 유물 → 상급 석판 또는 고유 장비
  const pick = r.weighted(Object.fromEntries(RELIC.jackpotRewards.map((x) => [x.id, x.weight])));
  let reward: Item | string;
  if (pick === 'greater_tablet') { const t = r.pick(RUNES.filter((x) => x.tier === 'greater')).id; addRunes(p, [t]); reward = t; }
  else { const u = generateItem(r, { rarity: 'unique', depth: 4 }); p.stash.add(u); reward = u; }
  p.records.jackpots.unshift({ kind: 'relic', text: `전설 유물 — ${typeof reward === 'string' ? `${RUNES.find((x) => x.id === reward)!.name} 석판` : reward.name}`, at: Date.now() });
  p.records.jackpots = p.records.jackpots.slice(0, 10);
  return { ok: true, text: '최종 감정: 전설 유물!', jackpot: true, reward };
}
/** 최종 판정 (천장으로 잭팟이 된 경우 포함) */
export function finalAuthentic(it: ConsumableItem) { return it.relic!.stage >= 3 && relicProps(it).authentic; }
export function finalJackpot(it: ConsumableItem) { return finalAuthentic(it) && (relicProps(it).jackpot || !!it.relic!.forcedJackpot); }

/** 암시장에 팔기 (호출 측에서 창고에서 빼 둔다) */
export function sellRelic(p: Profile, it: ConsumableItem) {
  const g = finalJackpot(it) ? RELIC.jackpotValue : blackMarketPrice(it);
  p.gold += g;
  return g;
}

// ---------- 박물관 ----------
const MUSEUM = (HIDEOUT as unknown as { museum: { famePct: number; tiers: number[]; questRewardMul: number[]; vendorDepthBonus: number[]; displaySlots: number[]; tierNames: string[] } }).museum;
export { MUSEUM };
export function museumTier(p: Profile) {
  let t = 0;
  for (let i = 1; i < MUSEUM.tiers.length; i++) if (p.museum.fame >= MUSEUM.tiers[i]) t = i;
  return t;
}
export const museumEffect = (p: Profile, key: 'questRewardMul' | 'vendorDepthBonus' | 'displaySlots') => MUSEUM[key][museumTier(p)];
/** 기증 가능: 진품 유물(최종 감정) 또는 장비 */
export function canDonate(it: Item): string | null {
  if (it.kind === 'consumable') return it.cid === 'relic' && finalAuthentic(it) ? null : '최종 감정에서 진품으로 확인된 유물만 기증할 수 있습니다';
  if (it.kind === 'equip') return it.supply ? '보급품은 기증할 수 없습니다' : it.unid ? '먼저 감정해야 합니다' : null;
  return '석판은 기증할 수 없습니다';
}
export function donationFame(it: Item) {
  const v = it.kind === 'consumable' && it.cid === 'relic' ? (finalJackpot(it) ? RELIC.jackpotValue : expectedValue(it)) : itemValue(it);
  return Math.max(1, Math.round((v * MUSEUM.famePct) / 100));
}
/** 기증 (돌려받을 수 없다). 호출 측에서 창고에서 빼 둔다 */
export function donate(p: Profile, it: Item, name: string) {
  const fame = donationFame(it);
  const before = museumTier(p);
  p.museum.fame += fame;
  p.museum.donations.unshift({ name, fame, at: Date.now() });
  return { fame, tierUp: museumTier(p) > before };
}

// items.ts에 이름·가치·드랍 연결 (모듈을 불러오는 순간 등록)
setRelicHooks(relicName, (it) => (it.relic!.stage >= 3 && finalJackpot(it) ? RELIC.jackpotValue : blackMarketPrice(it)));
setRelicDropHook({ chance: relicDropChance, create: createRelic });
