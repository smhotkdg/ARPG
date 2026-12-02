// 원(액터) vs 벽 타일 충돌 (Phaser 비의존). 타일 (tx,ty)는 [tx-0.5, tx+0.5] 정사각형.
import type { GameMap } from './mapgen';

/** 겹친 만큼 바깥으로 밀어낸다. 모서리는 둥글게 돌아 나가므로 걸리지 않는다. */
export function resolveWalls(map: GameMap, x: number, y: number, r: number) {
  const span = Math.ceil(r) + 1;
  for (let it = 0; it < 3; it++) {
    let pushed = false;
    const bx = Math.round(x), by = Math.round(y);
    for (let ty = by - span; ty <= by + span; ty++) for (let tx = bx - span; tx <= bx + span; tx++) {
      if (map.isFloor(tx, ty)) continue;
      const cx = Math.max(tx - 0.5, Math.min(x, tx + 0.5));
      const cy = Math.max(ty - 0.5, Math.min(y, ty + 0.5));
      const dx = x - cx, dy = y - cy; const d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); x += (dx / d) * (r - d); y += (dy / d) * (r - d); }
      else {
        const px = x - tx, py = y - ty;
        if (Math.abs(px) > Math.abs(py)) x = tx + Math.sign(px || 1) * (0.5 + r);
        else y = ty + Math.sign(py || 1) * (0.5 + r);
      }
      pushed = true;
    }
    if (!pushed) break;
  }
  return { x, y };
}

/** 작은 단계로 나눠 이동하며 충돌 해소 (벽 통과 방지) */
export function sweepCircle(map: GameMap, x: number, y: number, dx: number, dy: number, r: number) {
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / 0.2));
  for (let i = 0; i < steps; i++) ({ x, y } = resolveWalls(map, x + dx / steps, y + dy / steps, r));
  return { x, y };
}
