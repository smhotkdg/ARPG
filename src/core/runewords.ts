// 석판 각인 홈 장착 · 고대 주문 판정 · 고대 주문 수치 굴림 (Phaser 비의존)
import { getBase, getQuality, getRune, getRuneword, RUNEWORDS } from './data';
import { rng as globalRng, type Rng } from './rng';
import type { EquipItem, RunewordDef } from './types';

/** 각인 홈이 전부 정확한 순서로 채워졌을 때 해당 고대 주문 */
export function matchRuneword(item: EquipItem): RunewordDef | null {
  if (item.rarity !== 'normal' || item.sockets === 0 || item.socketed.length !== item.sockets) return null;
  const slot = getBase(item.baseId).slot;
  return RUNEWORDS.find((rw) =>
    rw.slot === slot && rw.sockets === item.sockets && rw.runes.length === item.socketed.length &&
    rw.runes.every((r, i) => r === item.socketed[i]),
  ) ?? null;
}

/** 고대 주문 효과 하나의 굴림 범위 (품질 하한 반영) */
export function rollRange(item: EquipItem, effectIndex: number): [number, number] {
  const e = getRuneword(item.runeword!).effects[effectIndex];
  const [lo, hi] = e.value;
  const floor = getQuality(item.quality).rwFloor;
  return [Math.min(hi, Math.ceil(lo + (hi - lo) * floor)), hi];
}
/** 고대 주문 수치 굴림 (완성·재련 시) */
export function rollRunewordValues(item: EquipItem, r: Rng = globalRng) {
  if (!item.runeword) return;
  item.rwRolls = getRuneword(item.runeword).effects.map((_, i) => { const [lo, hi] = rollRange(item, i); return r.int(lo, hi); });
}
/** 모든 수치가 최대값 */
export function isPerfectRuneword(item: EquipItem) {
  if (!item.runeword || !item.rwRolls) return false;
  return getRuneword(item.runeword).effects.every((e, i) => item.rwRolls![i] >= e.value[1]);
}

export type SocketResult = { ok: true; runeword: RunewordDef | null } | { ok: false; reason: string };

/** 석판을 다음 빈 각인 홈에 박는다. 박은 석판은 빼낼 수 없다(대장간 해체로만). */
export function socketRune(item: EquipItem, runeId: string, r: Rng = globalRng): SocketResult {
  getRune(runeId);
  if (item.supply) return { ok: false, reason: '보급품에는 석판을 박을 수 없습니다 (석판 낭비 방지)' };
  if (item.rarity !== 'normal') return { ok: false, reason: '각인 홈은 일반 등급 아이템에만 있습니다' };
  if (item.runeword) return { ok: false, reason: '이미 고대 주문이 완성되었습니다' };
  if (item.socketed.length >= item.sockets) return { ok: false, reason: '빈 각인 홈이 없습니다' };
  item.socketed.push(runeId);
  const rw = matchRuneword(item);
  if (rw) { item.runeword = rw.id; item.name = rw.name; rollRunewordValues(item, r); }
  return { ok: true, runeword: rw };
}

/**
 * v0.13.0 석판을 끌어다 놓을 때 미리보기: 지금 순서 + 이 석판이 알려진 고대 주문과 맞는가.
 * 아는 주문(도감)은 이름과 진행도, 모르는 주문은 힌트 단계만큼만, 어긋나면 '알려진 주문과 맞지 않음'.
 */
export function socketPreview(item: EquipItem, runeId: string, codex: string[], hints: Record<string, number>):
  { kind: 'done' | 'progress' | 'unknown' | 'mismatch' | 'plain'; text: string } {
  const slot = getBase(item.baseId).slot;
  const seq = [...item.socketed, runeId];
  const cands = RUNEWORDS.filter((rw) => rw.slot === slot && rw.sockets === item.sockets && seq.every((r, i) => rw.runes[i] === r));
  const known = cands.find((rw) => codex.includes(rw.id));
  if (known) return seq.length === known.sockets ? { kind: 'done', text: `${known.name} ${seq.length}/${known.sockets} — 완성!` } : { kind: 'progress', text: `${known.name} ${seq.length}/${known.sockets}` };
  const hinted = cands.map((rw) => ({ rw, lv: hints[rw.id] ?? 0 })).filter((x) => x.lv > 0).sort((a, b) => b.lv - a.lv)[0];
  if (hinted) return { kind: 'unknown', text: hinted.lv >= 3 ? `미지의 주문 ${seq.length}/${hinted.rw.sockets}` : `미지의 주문 (힌트 ${hinted.lv}단계)` };
  const anyKnownForSlot = RUNEWORDS.some((rw) => rw.slot === slot && rw.sockets === item.sockets && codex.includes(rw.id));
  if (anyKnownForSlot) return { kind: 'mismatch', text: '알려진 주문과 맞지 않음' };
  return { kind: 'plain', text: `각인 홈 ${seq.length}/${item.sockets}` };
}
