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
  if (item.rarity !== 'normal') return { ok: false, reason: '각인 홈은 일반 등급 아이템에만 있습니다' };
  if (item.runeword) return { ok: false, reason: '이미 고대 주문이 완성되었습니다' };
  if (item.socketed.length >= item.sockets) return { ok: false, reason: '빈 각인 홈이 없습니다' };
  item.socketed.push(runeId);
  const rw = matchRuneword(item);
  if (rw) { item.runeword = rw.id; item.name = rw.name; rollRunewordValues(item, r); }
  return { ok: true, runeword: rw };
}
