// v0.15.0 전투 규칙 (Phaser 비의존 — 단위 테스트 대상): 기력 생성 · 무력화 게이지 · 피격 반응 단계 · 상태 반응 판정 · 피해 숫자 합산 · 학살 연쇄
import COMBAT from '../data/combat.json';
import REACTIONS from '../data/reactions.json';

export const COMBAT_CFG = COMBAT;
export interface ReactionDef {
  id: string; name: string; need: string[]; hit: string[]; color: string; sfx: string; cooldown: number; boostStat: string; description: string;
  damagePct?: number; radius?: number; shardPct?: number; burstMul?: number; fieldPct?: number; fieldTime?: number; knockdownMul?: number;
}
export const REACTION_DEFS = REACTIONS.reactions as ReactionDef[];
export const EXECUTE_SKILLS = new Set<string>(REACTIONS.executeSkills);
export const getReaction = (id: string) => REACTION_DEFS.find((r) => r.id === id)!;

// ---------------- 자원 루프 ----------------
/**
 * 주력 스킬 한 번 휘두름에서 n번째(0부터) 적중 대상이 주는 기력.
 * 첫 대상 perHit, 이후 perExtraTarget, 휘두름당 maxPerSwing까지. genPct: 기력 생성 +% (장비·패시브)
 */
export function manaFromHit(index: number, gainedSoFar: number, opts: { ranged?: boolean; genPct?: number } = {}, cfg = COMBAT.resource) {
  const base = index === 0 ? cfg.perHit : cfg.perExtraTarget;
  const mul = (opts.ranged ? cfg.rangedMul : 1) * (1 + (opts.genPct ?? 0) / 100);
  const cap = cfg.maxPerSwing * (1 + (opts.genPct ?? 0) / 100);
  return Math.max(0, Math.min(base * mul, cap - gainedSoFar));
}

// ---------------- 무력화 게이지 ----------------
export interface StaggerState { value: number; max: number; until: number; immuneUntil: number; lastHit: number }
export function newStagger(maxHp: number, kind: 'elite' | 'boss', cfg = COMBAT.stagger): StaggerState {
  return { value: 0, max: Math.max(1, maxHp * cfg.hpRatio[kind]), until: 0, immuneUntil: 0, lastHit: -99 };
}
/**
 * 게이지에 amount를 쌓는다. 무력화 중이면 쌓지 않고, 면역 기간이면 immuneGainMul배.
 * 반환: 이번에 가득 차서 무력화가 시작됐는지
 */
export function addStagger(s: StaggerState, amount: number, now: number, kind: 'elite' | 'boss', cfg = COMBAT.stagger): boolean {
  if (now < s.until || amount <= 0) return false;
  const mul = now < s.immuneUntil ? cfg.immuneGainMul : 1;
  s.value = Math.min(s.max, s.value + amount * mul);
  s.lastHit = now;
  if (s.value >= s.max) {
    s.value = 0;
    s.until = now + cfg.duration[kind];
    s.immuneUntil = s.until + cfg.immuneTime;
    return true;
  }
  return false;
}
/** 시간 경과: 한동안 맞지 않으면 게이지가 줄어든다 */
export function decayStagger(s: StaggerState, now: number, dt: number, cfg = COMBAT.stagger) {
  if (now - s.lastHit > cfg.decayDelay && s.value > 0) s.value = Math.max(0, s.value - s.max * cfg.decayPerSec * dt);
}
export const isStaggered = (s: StaggerState | null | undefined, now: number) => !!s && now < s.until;

// ---------------- 피격 반응 단계 ----------------
export type HitTier = 'none' | 'flinch' | 'push' | 'knockdown';
/** 피해량 ÷ 최대 체력 비율 → 움찔·밀려남·넘어짐. strong(강타·치명타)이면 넘어짐 문턱이 낮아진다. 정예·보스는 넘어지지 않는다 */
export function hitTier(dmg: number, maxHp: number, o: { strong?: boolean; canFall?: boolean } = {}, cfg = COMBAT.reactions): HitTier {
  const r = dmg / Math.max(1, maxHp);
  const kd = cfg.knockdown * (o.strong ? cfg.strongKnockdownMul : 1);
  if (r >= kd && o.canFall !== false) return 'knockdown';
  if (r >= cfg.push) return 'push';
  if (r >= cfg.flinch) return 'flinch';
  return 'none';
}
export const isOverkill = (dmg: number, hpBefore: number, cfg = COMBAT.overkill) => hpBefore > 0 && dmg >= hpBefore * cfg.mul;

// ---------------- 상태 반응 ----------------
export interface StatusSet { frozen: boolean; bleed: boolean; burn: boolean; poison: boolean; stun: boolean; staggered: boolean; knockdown: boolean }
export interface HitFlags { strong?: boolean; crit?: boolean; execute?: boolean; trap?: boolean; fire?: boolean; poison?: boolean }
/** 대상 상태 + 이번 타격 → 일어나는 반응들 (cooldown은 호출 쪽에서) */
export function reactionsFor(st: StatusSet, hit: HitFlags, defs = REACTION_DEFS): ReactionDef[] {
  const has = (k: string) => k.split('|').some((x) => !!(st as unknown as Record<string, boolean>)[x]);
  const hits = (k: string) => !!(hit as Record<string, boolean | undefined>)[k];
  return defs.filter((d) => d.need.every(has) && d.hit.every(hits));
}

// ---------------- 피해 숫자 합산 ----------------
export type DamageNumberMode = 'all' | 'merged' | 'crit' | 'off';
export interface MergeEntry { key: number; total: number; crit: boolean; kind: string; start: number; last: number }
/** 같은 대상의 피해를 window초 안이면 하나로 합친다. 반환: 새 숫자를 띄워야 하면 'new', 기존 숫자를 고치면 'update' */
export class DamageMerger {
  private open = new Map<number, MergeEntry>();
  constructor(private window = COMBAT.damageNumbers.mergeWindow) {}
  add(key: number, amount: number, now: number, o: { crit?: boolean; kind?: string } = {}): { action: 'new' | 'update'; entry: MergeEntry } {
    const kind = o.kind ?? 'normal';
    const e = this.open.get(key);
    // 종류가 다르면(반응·무력화 피해) 따로 띄운다
    if (e && now - e.start <= this.window && e.kind === kind) {
      e.total += amount; e.crit = e.crit || !!o.crit; e.last = now;
      return { action: 'update', entry: e };
    }
    const n: MergeEntry = { key, total: amount, crit: !!o.crit, kind, start: now, last: now };
    this.open.set(key, n);
    return { action: 'new', entry: n };
  }
  prune(now: number) { for (const [k, e] of this.open) if (now - e.start > this.window * 4) this.open.delete(k); }
}
/** 이 설정에서 숫자를 보여 주는가 */
export function showDamageNumber(mode: DamageNumberMode, o: { crit?: boolean; kind?: string; player?: boolean }) {
  if (o.player) return mode !== 'off';
  if (mode === 'off') return false;
  if (mode === 'crit') return !!o.crit || (o.kind !== undefined && o.kind !== 'normal');
  return true;
}

// ---------------- 학살 연쇄 ----------------
export class MassacreChain {
  count = 0; last = -99; bonusXp = 0;
  constructor(private cfg = COMBAT.massacre) {}
  /** 처치 1회. 반환: 이번 처치의 추가 경험치 배율(%) */
  kill(now: number): number {
    if (now - this.last > this.cfg.window) { this.count = 0; this.bonusXp = 0; }
    this.count++; this.last = now;
    return this.count >= 3 ? Math.min(this.cfg.maxXpPct, this.cfg.xpPerKillPct * (this.count - 2)) : 0;
  }
  /** 연쇄가 끊겼으면 결과(처치 수) 반환 후 초기화 */
  expire(now: number): number | null {
    if (this.count >= this.cfg.minShow && now - this.last > this.cfg.window) { const n = this.count; this.count = 0; return n; }
    if (this.count > 0 && now - this.last > this.cfg.window) this.count = 0;
    return null;
  }
}
