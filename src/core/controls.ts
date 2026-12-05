// v0.9.0 조작·편의 규칙 (Phaser 비의존): 빠른 줍기 대상 고르기, 자동 줍기 대상
import data from '../data/controls.json';
import type { Vec } from './iso';

export const CONTROLS = data;

/** 바닥 드랍 종류 요약 (Loot의 GroundItem에서 뽑아 쓴다) */
export interface PickCandidate { id: number; x: number; y: number; kind: 'item' | 'rune' | 'consumable' | 'gold' | 'fragment' | 'globe' | 'crystal'; rank: number }

/** 줍기 우선순위: 숫자가 클수록 먼저 (고대 주문 > 유니크 > 석판 > 레어 > 소모품 > 매직 > 해독 노트 > 각인 홈 > 일반 > 골드) */
export const PICK_RANK: Record<string, number> = { runeword: 9, unique: 8, rune: 7, rare: 6, consumable: 5, magic: 4, fragment: 3, socket: 2, normal: 1, gold: 0 };

/**
 * G 빠른 줍기 대상: 반경 안에서는 등급이 높은 것 → 가까운 것 순으로 하나 (바로 줍는다).
 * 반경 안에 없으면 walkRange 안에서 가장 가까운 것 (걸어가서 줍는다).
 */
export function quickPickTarget(items: PickCandidate[], p: Vec, radius = CONTROLS.quickPickupRadius, walkRange = CONTROLS.quickPickupWalkRange): { id: number; walk: boolean } | null {
  const pickable = items.filter((c) => c.kind !== 'globe' && c.kind !== 'crystal');
  const d = (c: PickCandidate) => Math.hypot(c.x - p.x, c.y - p.y);
  const near = pickable.filter((c) => d(c) <= radius).sort((a, b) => b.rank - a.rank || d(a) - d(b));
  if (near.length) return { id: near[0].id, walk: false };
  const far = pickable.filter((c) => d(c) <= walkRange).sort((a, b) => d(a) - d(b));
  return far.length ? { id: far[0].id, walk: true } : null;
}

/** v0.17.0 액션 모드 좌클릭 판정.
 *  shift → 제자리 강제 공격 · 커서 아래 적(또는 커서 주변 assistRadius 안의 적) → 사거리까지 걸어가서 공격(chase)
 *  · 주력 사거리 안 커서 방향에 적 → 그 자리에서 휘두름(swing) · 아무도 없으면 허공 공격 방지가 켜져 있을 때 걷기(walk), 꺼져 있으면 휘두름 */
export type ActionClick = 'chase' | 'swing' | 'walk' | 'inplace';
export function actionClick(o: { shift: boolean; target: boolean; ahead: boolean; whiffGuard: boolean }): ActionClick {
  if (o.shift) return 'inplace';
  if (o.target) return 'chase';
  if (o.ahead || !o.whiffGuard) return 'swing';
  return 'walk';
}
/** 커서 주변 반경 안에서 가장 가까운 대상 */
export function assistTarget<T extends Vec>(list: T[], at: Vec, r = CONTROLS.assistRadius): T | null {
  let best: T | null = null, bd = r;
  for (const m of list) { const d = Math.hypot(m.x - at.x, m.y - at.y); if (d <= bd) { bd = d; best = m; } }
  return best;
}
/** 대상이 사거리 안인가 (발동 판정과 같은 식: 사거리 + 대상 반지름 + 플레이어 반지름 절반) */
export const inReach = (p: Vec & { radius: number }, t: Vec & { radius: number }, reach: number) => Math.hypot(t.x - p.x, t.y - p.y) <= reach + t.radius + p.radius * 0.5;

/** 자동 줍기 대상 (설정이 켜져 있을 때): 석판·해독 노트. 골드·구급 상자·심연 파편은 설정과 무관하게 항상 자동 */
export const autoPickKinds = (enabled: boolean): PickCandidate['kind'][] => (enabled ? ['rune', 'fragment'] : []);

/** 주변 패널 정렬: 등급 순 → 가까운 순 */
export function sortNearby<T extends PickCandidate>(items: T[], p: Vec, radius = CONTROLS.nearbyRadius): T[] {
  const d = (c: T) => Math.hypot(c.x - p.x, c.y - p.y);
  return items.filter((c) => c.kind !== 'globe' && c.kind !== 'crystal' && d(c) <= radius).sort((a, b) => b.rank - a.rank || d(a) - d(b));
}
