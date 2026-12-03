// v0.13.0 각인 홈 위치 (디아블로 2 방식, Phaser 비의존). 아이템 칸 크기(w×h)와 홈 수 → 홈 중심(칸 단위, 아이콘 왼쪽 위 기준)
export function socketPositions(w: number, h: number, n: number): { x: number; y: number }[] {
  if (n <= 0) return [];
  const cx = w / 2;
  const col = (k: number, x = cx) => Array.from({ length: k }, (_, i) => ({ x, y: (h * (i + 0.5)) / k }));
  if (w === 1 || n <= 3) return col(n);                 // 1칸 너비(세로) 또는 1~3개: 세로 줄
  const L = w * 0.28, R = w * 0.72;
  if (n === 4) return [...col(2, L), ...col(2, R)].sort((a, b) => a.y - b.y || a.x - b.x);   // 2×2
  if (n === 5) { const top = h * 0.2, mid = h * 0.5, bot = h * 0.8; return [{ x: L, y: top }, { x: R, y: top }, { x: cx, y: mid }, { x: L, y: bot }, { x: R, y: bot }]; }   // 2-1-2
  return [...col(3, L), ...col(3, R)].sort((a, b) => a.y - b.y || a.x - b.x);   // 6: 2×3
}
/** 홈 지름 (칸 단위): 아이템 크기·홈 수에 맞춰 서로 겹치지 않고 아이콘 안에 들어가게 */
export function socketDiameter(w: number, h: number, n: number): number {
  const pos = socketPositions(w, h, n);
  let minD = Math.min(w, h, 0.62);
  for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) minD = Math.min(minD, Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y) * 0.86);
  for (const p of pos) minD = Math.min(minD, 2 * p.x * 0.96, 2 * (w - p.x) * 0.96, 2 * p.y * 0.96, 2 * (h - p.y) * 0.96);
  return Math.max(0.2, minD);
}
