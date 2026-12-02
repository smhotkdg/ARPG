// 주문 공명 · 도감 마일스톤 (Phaser 비의존 — 단위 테스트 대상)
import resonanceJson from '../data/resonance.json';
import milestonesJson from '../data/milestones.json';
import { ECONOMY, RUNEWORDS } from './data';
import blacksmithJson from '../data/blacksmith.json';
import facilitiesJson from '../data/facilities.json';
import type { Effect, Equipment } from './types';
import { SLOTS } from './types';
import type { Profile } from './save';

export interface ResonanceDef {
  id: string; name: string; runewords: [string, string]; effects: Effect[];
  special?: string; params?: Record<string, number>; description: string;
}
export const RESONANCES = resonanceJson.resonances as unknown as ResonanceDef[];
export const getResonance = (id: string) => RESONANCES.find((r) => r.id === id)!;

/** 착용 장비로 활성화된 공명 */
export function activeResonances(eq: Partial<Equipment>): ResonanceDef[] {
  const worn = new Set(SLOTS.map((s) => eq[s]?.runeword).filter(Boolean) as string[]);
  return RESONANCES.filter((r) => worn.has(r.runewords[0]) && worn.has(r.runewords[1]));
}
/** 이 고대 주문이 참여하는 공명 */
export const resonancesOf = (runewordId: string) => RESONANCES.filter((r) => r.runewords.includes(runewordId));

// ---------- 도감 마일스톤 ----------
export type MilestoneReward =
  | { type: 'safePouch'; cols: number; rows: number }
  | { type: 'runePouch'; amount: number }
  | { type: 'stashRows'; amount: number }
  | { type: 'title'; title: string };
export interface MilestoneDef { count: number; reward: MilestoneReward; text: string }
export const MILESTONES = milestonesJson.milestones as unknown as MilestoneDef[];

/** 도감 등록 수 = 발견한 고대 주문 + 발견한 공명 */
export const codexCount = (p: Profile) => p.codex.length + p.resonances.length;
export const codexTotal = () => RUNEWORDS.length + RESONANCES.length;
export const unlockedMilestones = (p: Profile) => MILESTONES.filter((m) => codexCount(p) >= m.count);
export const nextMilestone = (p: Profile) => MILESTONES.find((m) => codexCount(p) < m.count) ?? null;

/** 마일스톤 보상 합산 */
export function milestoneBonuses(p: Profile) {
  const b = { safePouch: { ...ECONOMY.safePouch }, runePouch: 0, stashRows: 0, title: null as string | null };
  for (const m of unlockedMilestones(p)) {
    const r = m.reward;
    if (r.type === 'safePouch') b.safePouch = { cols: Math.max(b.safePouch.cols, r.cols), rows: Math.max(b.safePouch.rows, r.rows) };
    else if (r.type === 'runePouch') b.runePouch += r.amount;
    else if (r.type === 'stashRows') b.stashRows += r.amount;
    else if (r.type === 'title') b.title = r.title;
  }
  return b;
}
/** 마일스톤을 프로필에 반영 (여러 번 호출해도 같은 결과). 새로 열린 마일스톤 반환 */
export function applyMilestones(p: Profile, prevCount?: number): MilestoneDef[] {
  const b = milestoneBonuses(p);
  p.safePouch.resize(b.safePouch.cols, b.safePouch.rows);
  const facRows = facilitiesJson.facilities.stash.effects.rows[p.facilities?.stash ?? 0] ?? 0;   // 시설: 창고
  const rows = ECONOMY.stash.rows + p.stashUpgrades * blacksmithJson.stashExpand.rowsPerPurchase + b.stashRows + facRows;
  p.stash.resize(p.stash.cols, rows);
  p.title = b.title;
  return prevCount === undefined ? [] : MILESTONES.filter((m) => m.count > prevCount && m.count <= codexCount(p));
}

/** 공명 도감 등록. 처음이면 true */
export function discoverResonance(p: Profile, id: string): boolean {
  if (p.resonances.includes(id)) return false;
  p.resonances.push(id);
  p.resonanceHints[id] = 2;
  return true;
}
