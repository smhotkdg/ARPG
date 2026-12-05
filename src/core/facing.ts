// v0.17.0 플레이어 바라보는 방향 (Phaser 비의존): 타일 각도 → 8방향(45°씩), 히스테리시스·최소 유지 시간,
// 그림이 있는 방향만 쓰고(반전 포함) 없으면 가장 가까운 방향으로 대체
import CFG from '../data/playerRig.json';

export type Dir8 = 'e' | 'se' | 's' | 'sw' | 'w' | 'nw' | 'n' | 'ne';
export const RIG = CFG as unknown as {
  dirs: Record<Dir8, number>; mirror: Partial<Record<Dir8, Dir8>>; hysteresisDeg: number; minHoldSec: number; aimHoldSec: number;
  shoot: { kickDeg: number; kickSec: number; recoilFrameSec: number; sustainSec: number; moveLeanDeg: number };
  lean: { startPx: number; stopPx: number; sec: number }; dust: { turn: boolean; stepFrames: number[] };
};
export const DIR8 = Object.keys(RIG.dirs) as Dir8[];

/** 각도 차이 (−180~180] */
export const angDiff = (a: number, b: number) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return d; };

/** 방향 d의 구역 반폭: 양옆 방향 중심과의 중간까지 (왼쪽·오른쪽 따로) */
function halfWidths(d: Dir8, dirs: Record<string, number>) {
  const c = dirs[d]; let lo = 180, hi = 180;
  for (const [k, v] of Object.entries(dirs)) {
    if (k === d) continue;
    const df = angDiff(v, c);
    if (df > 0 && df / 2 < hi) hi = df / 2;
    if (df < 0 && -df / 2 < lo) lo = -df / 2;
  }
  return { lo, hi };
}

/** 히스테리시스 없이 가장 가까운 방향 (후보 목록 안에서) */
export function nearestDir(angle: number, cands: Dir8[] = DIR8, dirs = RIG.dirs): Dir8 {
  let best = cands[0], bd = Infinity;
  for (const d of cands) { const df = Math.abs(angDiff(angle, dirs[d])); if (df < bd) { bd = df; best = d; } }
  return best;
}

/**
 * 다음 방향. prev 구역을 hysteresis만큼 넓혀 그 안이면 유지, 방향을 바꾼 지 minHold가 안 지났으면 유지.
 * @param sinceChange 마지막으로 방향을 바꾼 뒤 지난 시간(초)
 */
export function pickDir(angle: number, prev: Dir8 | null, sinceChange: number, opts: { hysteresis?: number; minHold?: number; dirs?: Record<Dir8, number> } = {}): Dir8 {
  const dirs = opts.dirs ?? RIG.dirs; const hy = opts.hysteresis ?? RIG.hysteresisDeg; const hold = opts.minHold ?? RIG.minHoldSec;
  const raw = nearestDir(angle, DIR8, dirs);
  if (!prev || raw === prev) return raw;
  if (sinceChange < hold) return prev;
  const { lo, hi } = halfWidths(prev, dirs);
  const df = angDiff(angle, dirs[prev]);
  if (df <= hi + hy && df >= -(lo + hy)) return prev;
  return raw;
}

/**
 * 8방향 → 그릴 방향 + 좌우 반전. drawn: 그 동작에 그림이 있는 방향(s·se·e·ne·n 중).
 * 반전 방향(sw·w·nw)은 원래 방향(se·e·ne)에 그림이 있으면 그것을 뒤집는다. 없으면 그림이 있는 방향(+반전) 중 각도가 가장 가까운 것.
 */
export function resolveDir(d: Dir8, drawn: Set<string>): { draw: string; flip: boolean } {
  const src = RIG.mirror[d];
  if (src ? drawn.has(src) : drawn.has(d)) return { draw: src ?? d, flip: !!src };
  // 대체: 쓸 수 있는 8방향(그림 + 반전) 중 가장 가까운 것
  const usable = DIR8.filter((x) => { const m = RIG.mirror[x]; return m ? drawn.has(m) : drawn.has(x); });
  if (!usable.length) return { draw: 'se', flip: false };
  const n = nearestDir(RIG.dirs[d], usable);
  const m = RIG.mirror[n];
  return { draw: m ?? n, flip: !!m };
}

/** 화면 벡터 → 각도(도) */
export const screenAngle = (x: number, y: number) => Math.atan2(y, x) * 180 / Math.PI;
/** 화면 벡터 → 타일(논리) 각도(도): 방향 고르기는 이 각도로 (dirs가 타일 각도) */
export const tileAngle = (sx: number, sy: number) => { const a = sx / 32, b = sy / 16; return Math.atan2((b - a) / 2, (a + b) / 2) * 180 / Math.PI; };
