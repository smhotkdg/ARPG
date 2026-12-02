// 절차적 맵 생성: 방 + 통로. 타일 0=벽, 1=바닥.
import { Rng } from './rng';
import type { Vec } from './iso';

export interface Room { x: number; y: number; w: number; h: number }

export class GameMap {
  readonly tiles: Uint8Array;
  rooms: Room[] = [];
  start: Vec = { x: 0, y: 0 };
  exit: Vec = { x: 0, y: 0 };
  /** 무너진 갱 (필드 맵만). 가장자리 방 하나에 배치 */
  extract: Vec | null = null;
  /** 통로 직선 구간 (함정 배치용) */
  corridors: { a: Vec; b: Vec }[] = [];
  constructor(readonly width: number, readonly height: number) {
    this.tiles = new Uint8Array(width * height);
  }
  inBounds(x: number, y: number) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
  get(x: number, y: number) { return this.inBounds(x, y) ? this.tiles[y * this.width + x] : 0; }
  set(x: number, y: number, v: number) { if (this.inBounds(x, y)) this.tiles[y * this.width + x] = v; }
  /** 정수 타일 기준 이동 가능 여부 */
  isFloor(x: number, y: number) { return this.get(x, y) === 1; }
  /** 실수 좌표 기준 이동 가능 여부 (타일 중심이 정수 좌표) */
  walkable(x: number, y: number) { return this.isFloor(Math.round(x), Math.round(y)); }
  /** 반경을 고려한 이동 가능 여부 */
  walkableR(x: number, y: number, r: number) {
    return this.walkable(x - r, y - r) && this.walkable(x + r, y - r) && this.walkable(x - r, y + r) && this.walkable(x + r, y + r);
  }
  roomCenter(r: Room): Vec { return { x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) }; }
  floorTiles(): Vec[] {
    const out: Vec[] = [];
    for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) if (this.isFloor(x, y)) out.push({ x, y });
    return out;
  }
}

function carveRoom(m: GameMap, r: Room) {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) m.set(x, y, 1);
}
/** 통로 폭 (타일). 답답하지 않도록 3칸 */
export const CORRIDOR_WIDTH = 3;
function carveCorridor(m: GameMap, a: Vec, b: Vec, rng: Rng) {
  const w = CORRIDOR_WIDTH;
  const o = -Math.floor(w / 2);
  const horizFirst = rng.chance(0.5);
  const hLine = (y: number, x0: number, x1: number) => {
    for (let x = Math.min(x0, x1) + o; x <= Math.max(x0, x1) - o; x++) for (let k = 0; k < w; k++) m.set(x, y + o + k, 1);
  };
  const vLine = (x: number, y0: number, y1: number) => {
    for (let y = Math.min(y0, y1) + o; y <= Math.max(y0, y1) - o; y++) for (let k = 0; k < w; k++) m.set(x + o + k, y, 1);
  };
  if (horizFirst) { hLine(a.y, a.x, b.x); vLine(b.x, a.y, b.y); m.corridors.push({ a: { ...a }, b: { x: b.x, y: a.y } }, { a: { x: b.x, y: a.y }, b: { ...b } }); }
  else { vLine(a.x, a.y, b.y); hLine(b.y, a.x, b.x); m.corridors.push({ a: { ...a }, b: { x: a.x, y: b.y } }, { a: { x: a.x, y: b.y }, b: { ...b } }); }
}
const overlaps = (a: Room, b: Room, pad = 3) =>
  a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;

/** BFS 거리 (출구를 가장 먼 방에 두기 위해) */
export function bfsDistances(m: GameMap, from: Vec): Int32Array {
  const d = new Int32Array(m.width * m.height).fill(-1);
  const q: number[] = [from.y * m.width + from.x];
  d[q[0]] = 0;
  for (let i = 0; i < q.length; i++) {
    const idx = q[i]; const x = idx % m.width; const y = (idx / m.width) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!m.isFloor(nx, ny)) continue;
      const ni = ny * m.width + nx;
      if (d[ni] !== -1) continue;
      d[ni] = d[idx] + 1; q.push(ni);
    }
  }
  return d;
}

export function generateField(rng: Rng, width = 66, height = 66, roomCount = 9): GameMap {
  const m = new GameMap(width, height);
  const rooms: Room[] = [];
  let attempts = 0;
  while (rooms.length < roomCount && attempts++ < 500) {
    const w = rng.int(10, 15), h = rng.int(10, 15);
    const r: Room = { x: rng.int(2, width - w - 3), y: rng.int(2, height - h - 3), w, h };
    if (rooms.some((o) => overlaps(o, r))) continue;
    rooms.push(r);
  }
  // 방을 가까운 순으로 이어 하나의 연결된 던전으로
  rooms.sort((a, b) => (a.x + a.y) - (b.x + b.y));
  rooms.forEach((r) => carveRoom(m, r));
  for (let i = 1; i < rooms.length; i++) carveCorridor(m, m.roomCenter(rooms[i - 1]), m.roomCenter(rooms[i]), rng);
  // 루프 몇 개 추가
  for (let k = 0; k < 2 && rooms.length > 3; k++) {
    const a = rng.pick(rooms), b = rng.pick(rooms);
    if (a !== b) carveCorridor(m, m.roomCenter(a), m.roomCenter(b), rng);
  }
  m.rooms = rooms;
  m.start = m.roomCenter(rooms[0]);
  const d = bfsDistances(m, m.start);
  let best = rooms[rooms.length - 1], bestD = -1;
  for (const r of rooms.slice(1)) {
    const c = m.roomCenter(r); const v = d[c.y * width + c.x];
    if (v > bestD) { bestD = v; best = r; }
  }
  // 출구 방을 rooms 마지막으로 이동
  m.rooms = [...rooms.filter((r) => r !== best), best];
  m.exit = m.roomCenter(best);
  m.extract = pickExtractSpot(m);
  return m;
}

/** 무너진 갱 자리: 시작·출구 방을 뺀 방 중 맵 가장자리에 가장 가까운 방의 중심 */
export function pickExtractSpot(m: GameMap): Vec | null {
  const candidates = m.rooms.slice(1, -1);
  if (!candidates.length) return null;
  const edge = (r: Room) => Math.min(r.x, r.y, m.width - (r.x + r.w), m.height - (r.y + r.h));
  const best = candidates.reduce((a, b) => (edge(b) < edge(a) ? b : a));
  return m.roomCenter(best);
}

export function generateBossArena(): GameMap {
  const m = new GameMap(40, 40);
  const entry: Room = { x: 4, y: 17, w: 7, h: 7 };
  const arena: Room = { x: 15, y: 10, w: 21, h: 21 };
  carveRoom(m, entry); carveRoom(m, arena);
  for (let x = entry.x + entry.w; x <= arena.x; x++) for (let k = 0; k < 5; k++) m.set(x, 18 + k, 1);
  // 아레나 기둥
  for (const [px, py] of [[19, 14], [31, 14], [19, 26], [31, 26]]) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) m.set(px + dx, py + dy, 0);
  m.rooms = [entry, arena];
  m.start = m.roomCenter(entry);
  m.exit = m.roomCenter(arena);
  return m;
}

/**
 * 장식(묘비)을 놓을 수 있는 칸: 방의 네 모서리 중 통로와 닿지 않은 곳만.
 * 이동 동선을 막지 않도록 모서리(벽 두 면에 붙은 칸)에만 둔다.
 */
export function decorationSpots(m: GameMap, r: Room): Vec[] {
  const corners = [
    { x: r.x, y: r.y, ox: -1, oy: -1 }, { x: r.x + r.w - 1, y: r.y, ox: 1, oy: -1 },
    { x: r.x, y: r.y + r.h - 1, ox: -1, oy: 1 }, { x: r.x + r.w - 1, y: r.y + r.h - 1, ox: 1, oy: 1 },
  ];
  return corners.filter((c) =>
    m.isFloor(c.x, c.y) &&
    !m.isFloor(c.x + c.ox, c.y) && !m.isFloor(c.x, c.y + c.oy) &&
    !m.isFloor(c.x + c.ox, c.y - c.oy) && !m.isFloor(c.x - c.ox, c.y + c.oy) &&
    // 모서리 옆 칸도 통로 입구가 아니어야 한다
    !m.isFloor(c.x + c.ox, c.y - 2 * c.oy) && !m.isFloor(c.x - 2 * c.ox, c.y + c.oy),
  ).map(({ x, y }) => ({ x, y }));
}
