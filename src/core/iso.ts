// 아이소메트릭 2:1 마름모 좌표 변환. 월드 좌표는 "타일 단위 실수"(tx, ty)로 관리한다.
export const TILE_W = 64;
export const TILE_H = 32;

export interface Vec { x: number; y: number }

/** 타일 좌표(실수 허용) → 화면(월드 픽셀) 좌표. 타일 (0,0)의 중심이 (0,0). */
export function tileToScreen(tx: number, ty: number): Vec {
  return { x: (tx - ty) * (TILE_W / 2), y: (tx + ty) * (TILE_H / 2) };
}

/** 화면(월드 픽셀) 좌표 → 타일 좌표(실수). */
export function screenToTile(sx: number, sy: number): Vec {
  const a = sx / (TILE_W / 2);
  const b = sy / (TILE_H / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** 화면 좌표 → 정수 타일 인덱스 (마름모 중심 기준 반올림). */
export function screenToTileIndex(sx: number, sy: number): Vec {
  const t = screenToTile(sx, sy);
  return { x: Math.round(t.x), y: Math.round(t.y) };
}

/** y 기준 깊이 정렬 값. 화면 y가 클수록 앞. */
export function depthOf(tx: number, ty: number, bias = 0): number {
  return (tx + ty) * (TILE_H / 2) + bias;
}

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
