// v0.18.0 우클릭 행동 (Phaser 비의존): 상황에 따라 하나의 행동을 고르고, 패링 시간창·차지 단계·정조준 안정화·정면 방어 판정을 계산한다.
// 수치는 data/rightClick.json. 실제 동작(피해·이동·연출)은 game/RightClick.ts.
import CFG from '../data/rightClick.json';
import { getBase } from './data';
import type { EquipItem, Equipment, StatKey } from './types';

export const RC = CFG as unknown as {
  digReach: number;
  block: { arcDeg: number; reducePct: number; moveMul: number; manaPerBlock: number; guardBreakStun: number; parryWindow: number; parryCooldown: number; parryStaggerPct: number; parryStun: number; parryCritSec: number; reflectSpeed: number; reflectDamagePct: number };
  light: { range: number; arcDeg: number; cursedSlowPct: number; cursedVulnPct: number; oilMax: number; oilPerSec: number; oilStart: number; oilPerBarrel: [number, number]; barrelChance: Record<string, number>; revealSec: number };
  charge: { maxSec: number; minSec: number; stages: number[]; moveMul: number; damagePct: number[]; radius: number[]; arcDeg: number; staggerMul: number[]; knockdownSec: number; recoverSec: number };
  pull: { range: number; speed: number; cooldown: number; eliteFrac: number; stopDist: number; pullSec: number; damagePct: number; assistRadius: number };
  aim: { moveMul: number; rangePct: number; critBonus: number; spreadMul: number; settleSec: number; swayDeg: number; swayHz: number };
  kick: { range: number; arcDeg: number; push: number; pushSec: number; cooldown: number; damagePct: number; stun: number; anim: number };
  dig: DigCfg;
};
export interface DigCfg {
  perFloorByDepth: [number, number][]; hiddenChance: number; revealRadius: number; minSpacing: number; startClearance: number;
  rounds: number; needleSec: number; zoneDeg: number[]; zoneStartMin: number; zoneStartMax: number; assistMul: number; pickaxeZoneMul: number;
  roundPause: number; pickaxePause: number; noiseRadius: number; collapseDamagePct: number; scarabChance: number[]; scarabCount: [number, number]; scarabMonster: string;
  rewards: Record<string, { outcomes: Record<string, number>; gold: [number, number]; bonusGold: [number, number] }>;
  jackpot: { gold: [number, number]; unique: boolean; chestTier: number };
}

/** 우클릭 행동 */
export type RcAction = 'dig' | 'block' | 'light' | 'charge' | 'pull' | 'aim' | 'kick';
export const RC_NAMES: Record<RcAction, string> = { dig: '발굴', block: '막기', light: '비추기', charge: '차지 강타', pull: '끌어당기기', aim: '정조준', kick: '밀쳐내기' };
export const RC_GLYPH: Record<RcAction, string> = { dig: '⛏', block: '⛨', light: '☀', charge: '⚒', pull: '⚓', aim: '⌖', kick: '➹' };
/** 누르고 있는 동안 지속되는 행동(뗄 때 끝) / 누르는 순간 한 번 / 누르고 있다 떼면 발동 */
export const RC_STYLE: Record<RcAction, 'hold' | 'press' | 'release'> = { dig: 'hold', block: 'hold', light: 'hold', charge: 'release', pull: 'press', aim: 'hold', kick: 'press' };

export type OffhandKind = 'shield' | 'lantern' | null;
/** 보조구 종류: 랜턴(불빛 효과가 있는 베이스) / 방패 */
export function offhandKind(it: Pick<EquipItem, 'baseId'> | null | undefined): OffhandKind {
  if (!it) return null;
  const b = getBase(it.baseId);
  if (b.slot !== 'shield') return null;
  return b.stats.some((s) => s.stat === 'lanternSlow') || b.icon?.startsWith('lantern') ? 'lantern' : 'shield';
}

export interface RcContext {
  /** 커서가 발굴 흔적 위이고 손이 닿는 거리 안 */
  digInReach: boolean;
  /** 무기 종류 (weaponTypes 키) — 없으면 맨손 */
  weaponType: string | null;
  twoHanded: boolean;
  offhand: OffhandKind;
}
/**
 * 우선순위: 1 발굴(흔적 위 + 1.2타일) → 2 보조구 행동(한손 무기 + 보조구) → 3 무기 특수(양손·총기·작살) → 4 밀쳐내기(한손 무기, 보조구 없음).
 * 맨손(무기 없음)은 밀쳐내기.
 */
export function resolveRightClick(c: RcContext): RcAction {
  if (c.digInReach) return 'dig';
  if (!c.twoHanded && c.offhand) return c.offhand === 'shield' ? 'block' : 'light';
  if (c.weaponType === 'firearm') return 'aim';
  if (c.weaponType === 'harpoon') return 'pull';
  if (c.twoHanded && (c.weaponType === 'cleaver' || c.weaponType === 'pickaxe')) return 'charge';
  return 'kick';
}
/** 장비에서 지금 우클릭 행동 (발굴은 위치 판정이므로 따로) */
export function rcActionFor(eq: Pick<Equipment, 'weapon' | 'shield'>, weaponType: string | null, twoHanded: boolean, digInReach = false): RcAction {
  return resolveRightClick({ digInReach, weaponType, twoHanded, offhand: twoHanded ? null : offhandKind(eq.shield) });
}

// ---------- 막기 · 패링 ----------
/** 누른 시각 pressedAt, 맞은 시각 hitAt: 패링 시간창 안인가 (경계 포함) */
export function isParry(pressedAt: number, hitAt: number, window = RC.block.parryWindow) {
  const d = hitAt - pressedAt;
  return d >= 0 && d <= window + 1e-9;
}
/** 정면 방어: 바라보는 각도(라디안)와 공격이 온 각도(라디안)의 차이가 arcDeg/2 안 */
export function inFrontArc(faceRad: number, fromRad: number, arcDeg = RC.block.arcDeg) {
  let d = fromRad - faceRad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= (arcDeg / 2) * Math.PI / 180 + 1e-9;
}
/** 막기 피해 감소 후 피해 (장비 '막기 피해 감소 +%p' 포함, 최대 90%) */
export function blockedDamage(amount: number, bonusPct = 0) {
  const pct = Math.min(90, RC.block.reducePct + bonusPct);
  return amount * (1 - pct / 100);
}

// ---------- 차지 ----------
/** 모은 시간 → 단계 0~3 (stages 경계: 0.4초 = 1단계 …). 장비 '차지 속도 +%'는 시간을 빨리 흐르게 */
export function chargeStage(heldSec: number, speedPct = 0, stages = RC.charge.stages) {
  const t = heldSec * (1 + speedPct / 100);
  let s = 0;
  for (const b of stages) if (t + 1e-9 >= b) s++;
  return s;
}
/** 단계별 강타 수치 */
export function chargeStrike(stage: number) {
  const c = RC.charge; const i = Math.max(0, Math.min(c.damagePct.length - 1, stage));
  return { damagePct: c.damagePct[i], radius: c.radius[i], staggerMul: c.staggerMul[i], knockdown: i >= c.stages.length };
}

// ---------- 정조준 ----------
/** 조준 시작 뒤 경과 → 조준선 흔들림 진폭(도). settleSec에 걸쳐 선형으로 0 */
export function aimSwayAmp(sinceAim: number, a = RC.aim) {
  if (sinceAim >= a.settleSec) return 0;
  return a.swayDeg * (1 - Math.max(0, sinceAim) / a.settleSec);
}
/** 실제 흔들림 각도(도): 진폭 × sin */
export function aimSway(sinceAim: number, a = RC.aim) {
  return aimSwayAmp(sinceAim, a) * Math.sin(sinceAim * a.swayHz * Math.PI * 2);
}
/** 정조준 보너스 (안정되기 전에는 퍼짐이 남는다: 흔들림 비율만큼) */
export function aimBonus(sinceAim: number, critDamagePct = 0) {
  const a = RC.aim; const k = aimSwayAmp(sinceAim) / (a.swayDeg || 1);
  return { rangeMul: 1 + a.rangePct / 100, critBonus: a.critBonus, spreadMul: a.spreadMul + (1 - a.spreadMul) * k, critDamagePct, settled: k === 0 };
}

// ---------- 장비 옵션 (우클릭 연결) ----------
/** 우클릭 행동을 강화하는 스탯 → 어떤 행동인지 (툴팁 '우클릭 연결' 표시) */
export const RC_STAT_ACTION: Partial<Record<StatKey, RcAction>> = {
  parryHealPct: 'block', blockDrPct: 'block',
  lightDamagePct: 'light', oilEfficiencyPct: 'light',
  chargeStaggerPct: 'charge', chargeSpeedPct: 'charge',
  pullStunSec: 'pull', pullCdPct: 'pull',
  aimCritDamagePct: 'aim', kickPushPct: 'kick', digLuckPct: 'dig',
};
export interface RcLink { action: RcAction; stat: StatKey; value: number }
/** 아이템이 강화하는 우클릭 행동 (옵션 줄 기준) */
export function rcLinks(it: { kind: string; affixes?: { stat: StatKey; value: number }[]; unid?: boolean }): RcLink[] {
  if (it.kind !== 'equip' || it.unid) return [];
  const out: RcLink[] = [];
  for (const a of it.affixes ?? []) { const act = RC_STAT_ACTION[a.stat]; if (act) out.push({ action: act, stat: a.stat, value: a.value }); }
  return out;
}

// ---------- 밀쳐내기 · 끌어당기기 ----------
/** 끌어당길 거리: 일반 = 내 앞 stopDist까지, 정예 = 그 절반, 보스 = 반대로 플레이어가 끌려감 */
export function pullPlan(d: number, kind: 'normal' | 'elite' | 'boss', p = RC.pull) {
  const full = Math.max(0, d - p.stopDist);
  if (kind === 'boss') return { who: 'player' as const, dist: full };
  return { who: 'target' as const, dist: kind === 'elite' ? full * p.eliteFrac : full };
}
