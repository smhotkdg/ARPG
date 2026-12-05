// v0.17.0 보스 후 포탈 두 개 · 구역 출구 확인 규칙 (Phaser 비의존)
import type { Vec } from './iso';

export interface RoomRect { x: number; y: number; w: number; h: number }

/**
 * 보스방 포탈 두 자리 (탈출 밧줄 · 심연의 균열).
 * 방 가장자리 안쪽(inset)을 따라 후보를 만들고, 전리품 분산 반경(lootR) 밖 · 서로 minApart 이상 떨어진 쌍 중
 * 보스가 쓰러진 곳에서 가장 먼 쌍을 고른다. 결정적(같은 입력 → 같은 결과).
 */
export function pickPortalSpots(room: RoomRect, death: Vec, walkable: (x: number, y: number) => boolean,
  opts: { lootR?: number; minApart?: number; inset?: number } = {}): [Vec, Vec] {
  const lootR = opts.lootR ?? 3.2; const minApart = opts.minApart ?? 3; const inset = opts.inset ?? 2;
  const cands: Vec[] = [];
  const x0 = room.x + inset + 0.5, x1 = room.x + room.w - inset - 0.5, y0 = room.y + inset + 0.5, y1 = room.y + room.h - inset - 0.5;
  for (let x = x0; x <= x1 + 1e-6; x += 1) { cands.push({ x, y: y0 }, { x, y: y1 }); }
  for (let y = y0 + 1; y <= y1 - 1 + 1e-6; y += 1) { cands.push({ x: x0, y }, { x: x1, y }); }
  const d = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
  let ok = cands.filter((c) => walkable(c.x, c.y) && d(c, death) > lootR);
  if (ok.length < 2) ok = cands.filter((c) => walkable(c.x, c.y));
  ok.sort((a, b) => d(b, death) - d(a, death));
  // 가장 먼 후보 + 그것과 minApart 이상 떨어진 후보 중 보스에서 가장 먼 것. 두 포탈이 너무 멀지 않게(방 반대편 끝까지 가지 않게) 12타일 이내 선호
  for (const a of ok) {
    const b = ok.find((c) => c !== a && d(c, a) >= minApart && d(c, a) <= 12) ?? ok.find((c) => c !== a && d(c, a) >= minApart);
    if (b) return [a, b];
  }
  const c = { x: room.x + room.w / 2, y: room.y + room.h / 2 };
  return [ok[0] ?? c, ok[1] ?? { x: c.x + minApart, y: c.y }];
}

/** 바닥에 남은 것 요약: 줍기 우선순위 rank 6 이상 = 희귀 이상(레어·석판·유니크·고대 주문) */
export function leftoverSummary(items: { rank: number; kind: string }[]): { n: number; rare: number } {
  const list = items.filter((c) => c.kind === 'item' || c.kind === 'rune' || c.kind === 'consumable');
  return { n: list.length, rare: list.filter((c) => c.rank >= 6).length };
}

/** 구역 출구 확인창을 띄울지: 항상 / 희귀 이상이 남았을 때만 / 묻지 않기 */
export function shouldAskExit(mode: 'always' | 'rare' | 'never', rareLeft: number): boolean {
  return mode === 'always' || (mode === 'rare' && rareLeft > 0);
}

/** 탐험률(%): 밝혀진 바닥 칸 / 전체 바닥 칸 */
export function exploredPct(revealed: ArrayLike<number>, isFloor: (i: number) => boolean): number {
  let floor = 0, seen = 0;
  for (let i = 0; i < revealed.length; i++) if (isFloor(i)) { floor++; if (revealed[i]) seen++; }
  return floor ? Math.round(seen / floor * 100) : 0;
}

/** 드랍 분산 금지 영역 안인가 */
export const inAvoid = (x: number, y: number, avoid: { x: number; y: number; r: number }[]) => avoid.some((a) => Math.hypot(a.x - x, a.y - y) < a.r);
