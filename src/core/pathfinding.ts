// A* (8방향, 모서리 가로지르기 금지) + 시야 기반 경로 다듬기.
import type { GameMap } from './mapgen';
import type { Vec } from './iso';

class MinHeap {
  private a: { k: number; f: number }[] = [];
  get size() { return this.a.length; }
  push(k: number, f: number) {
    const a = this.a; a.push({ k, f }); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): number {
    const a = this.a; const top = a[0]; const last = a.pop()!;
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let s = i;
        if (l < a.length && a[l].f < a[s].f) s = l;
        if (r < a.length && a[r].f < a[s].f) s = r;
        if (s === i) break; [a[s], a[i]] = [a[i], a[s]]; i = s;
      }
    }
    return top.k;
  }
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export function findPath(map: GameMap, from: Vec, to: Vec, maxNodes = 4000): Vec[] | null {
  const sx = Math.round(from.x), sy = Math.round(from.y);
  let tx = Math.round(to.x), ty = Math.round(to.y);
  if (!map.isFloor(tx, ty)) {
    const near = nearestFloor(map, tx, ty, 3);
    if (!near) return null;
    tx = near.x; ty = near.y;
  }
  if (!map.isFloor(sx, sy)) return null;
  const W = map.width;
  const start = sy * W + sx, goal = ty * W + tx;
  if (start === goal) return [{ x: tx, y: ty }];
  const g = new Map<number, number>([[start, 0]]);
  const came = new Map<number, number>();
  const open = new MinHeap();
  const h = (x: number, y: number) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
  open.push(start, h(sx, sy));
  const closed = new Set<number>();
  let expanded = 0;
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed.has(cur)) continue;
    closed.add(cur);
    if (++expanded > maxNodes) return null;
    const cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!map.isFloor(nx, ny)) continue;
      if (dx && dy && (!map.isFloor(cx + dx, cy) || !map.isFloor(cx, cy + dy))) continue;
      const ni = ny * W + nx;
      const ng = g.get(cur)! + cost;
      if (ng < (g.get(ni) ?? Infinity)) { g.set(ni, ng); came.set(ni, cur); open.push(ni, ng + h(nx, ny)); }
    }
  }
  if (!came.has(goal)) return null;
  const path: Vec[] = [];
  for (let k = goal; k !== start; k = came.get(k)!) path.push({ x: k % W, y: (k / W) | 0 });
  path.reverse();
  return smoothPath(map, from, path);
}

export function nearestFloor(map: GameMap, x: number, y: number, maxR: number): Vec | null {
  for (let r = 1; r <= maxR; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if (map.isFloor(x + dx, y + dy)) return { x: x + dx, y: y + dy };
  return null;
}

/** 두 점 사이 직선 이동 가능 여부 (반경 r 고려, 샘플링) */
export function lineWalkable(map: GameMap, a: Vec, b: Vec, r = 0.3): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!map.walkableR(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, r)) return false;
  }
  return true;
}

function smoothPath(map: GameMap, from: Vec, path: Vec[]): Vec[] {
  const out: Vec[] = [];
  let anchor = from; let i = 0;
  while (i < path.length) {
    let j = path.length - 1;
    while (j > i && !lineWalkable(map, anchor, path[j])) j--;
    out.push(path[j]); anchor = path[j]; i = j + 1;
  }
  return out;
}
