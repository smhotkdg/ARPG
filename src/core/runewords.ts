// 룬 소켓 장착 · 룬워드 판정 (Phaser 비의존)
import { getBase, getRune, RUNEWORDS } from './data';
import type { EquipItem, RunewordDef } from './types';

/** 소켓이 전부 정확한 순서로 채워졌을 때 해당 룬워드 */
export function matchRuneword(item: EquipItem): RunewordDef | null {
  if (item.rarity !== 'normal' || item.sockets === 0 || item.socketed.length !== item.sockets) return null;
  const slot = getBase(item.baseId).slot;
  return RUNEWORDS.find((rw) =>
    rw.slot === slot && rw.sockets === item.sockets && rw.runes.length === item.socketed.length &&
    rw.runes.every((r, i) => r === item.socketed[i]),
  ) ?? null;
}

export type SocketResult = { ok: true; runeword: RunewordDef | null } | { ok: false; reason: string };

/** 룬을 다음 빈 소켓에 박는다. 박은 룬은 빼낼 수 없다. */
export function socketRune(item: EquipItem, runeId: string): SocketResult {
  getRune(runeId);
  if (item.rarity !== 'normal') return { ok: false, reason: '소켓은 일반 등급 아이템에만 있습니다' };
  if (item.runeword) return { ok: false, reason: '이미 룬워드가 완성되었습니다' };
  if (item.socketed.length >= item.sockets) return { ok: false, reason: '빈 소켓이 없습니다' };
  item.socketed.push(runeId);
  const rw = matchRuneword(item);
  if (rw) { item.runeword = rw.id; item.name = rw.name; }
  return { ok: true, runeword: rw };
}
