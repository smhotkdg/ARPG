// v0.13.0 바닥 라벨 배치 (Phaser 비의존 순수 함수). 같은 입력 → 항상 같은 출력. hover는 입력이 아니다.
import cfg from '../data/labels.json';

export const LABELS = cfg;
/** 접힌 더미의 '희귀 N' = 레어 이상 (controls.ts PICK_RANK.rare) */
const RARE_RANK = 6;
export interface LabelInput {
  id: number;
  tx: number; ty: number;       // 타일 좌표 (더미 판정)
  sx: number; sy: number;       // 화면(월드 px) 좌표 (배치)
  w: number; h: number;         // 라벨 크기
  rank: number;                 // 등급 (높을수록 위)
  notable: boolean;             // 항상 보임 (희귀 이상·석판·해독 노트·유물·석관)
}
export interface LabelOptions {
  showAll: boolean;             // Alt 또는 '항상 표시'
  revealed: number | null;      // 근처 공개 중인 더미 id
  collapsedSize?: { w: number; h: number };   // 접힌 라벨 크기
  viewport?: { x: number; y: number; w: number; h: number };
}
export interface Pile { id: number; members: number[]; cx: number; cy: number; sx: number; sy: number }
export interface PlacedLabel { id: number; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; pile: number }
export interface LayoutResult {
  piles: Pile[];
  labels: PlacedLabel[];          // 보이는 아이템 라벨 (x,y = 왼쪽 위)
  collapsed: (PlacedLabel & { count: number; notable: number })[];   // 접힌 더미 라벨 (id = 더미 id)
}

/** 더미: pileTiles 안에서 이어지는 아이템을 묶음 (연결 성분). 더미 id = 가장 작은 아이템 id */
export function buildPiles(items: LabelInput[], dist = cfg.pileTiles): Pile[] {
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const parent = new Map<number, number>(sorted.map((i) => [i.id, i.id]));
  const find = (x: number): number => { while (parent.get(x) !== x) x = parent.get(x)!; return x; };
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
    const a = sorted[i], b = sorted[j];
    if (Math.hypot(a.tx - b.tx, a.ty - b.ty) <= dist) { const ra = find(a.id), rb = find(b.id); if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb)); }
  }
  const groups = new Map<number, LabelInput[]>();
  for (const it of sorted) { const r = find(it.id); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(it); }
  return [...groups.entries()].map(([id, m]) => ({
    id, members: m.map((x) => x.id),
    cx: m.reduce((s, x) => s + x.tx, 0) / m.length, cy: m.reduce((s, x) => s + x.ty, 0) / m.length,
    sx: m.reduce((s, x) => s + x.sx, 0) / m.length, sy: m.reduce((s, x) => s + x.sy, 0) / m.length,
  })).sort((a, b) => a.id - b.id);
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, gap: number) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/**
 * 배치: 더미마다 중심 위쪽에 세로 목록(등급 높은 순 → id 순).
 * 4개 이상 더미는 공개(근처 공개·Alt)가 아니면 접힌 라벨 하나.
 * 더미끼리 겹치면 화면 앞쪽(아래) 더미부터 자리를 잡고, 뒤쪽 더미 목록을 위로 민다.
 */
export function layoutLabels(items: LabelInput[], o: LabelOptions): LayoutResult {
  const byId = new Map(items.map((i) => [i.id, i]));
  const piles = buildPiles(items);
  const gap = cfg.gap;
  // 앞쪽(화면 y가 큰) 더미부터 — 같으면 id 순
  const order = [...piles].sort((a, b) => b.sy - a.sy || a.id - b.id);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const labels: PlacedLabel[] = []; const collapsed: LayoutResult['collapsed'] = [];
  for (const pile of order) {
    const members = pile.members.map((id) => byId.get(id)!).sort((a, b) => b.rank - a.rank || a.id - b.id);
    const open = o.showAll || o.revealed === pile.id;
    let rows: { id: number; w: number; h: number; anchorX: number; anchorY: number; collapsed?: { count: number; notable: number } }[];
    if (!open && members.length >= cfg.collapseAt) {
      const cs = o.collapsedSize ?? { w: 140, h: 18 };
      rows = [{ id: pile.id, w: cs.w, h: cs.h, anchorX: pile.sx, anchorY: pile.sy, collapsed: { count: members.length, notable: members.filter((m) => m.rank >= RARE_RANK).length } }];
    } else {
      rows = members.filter((m) => open || m.notable).map((m) => ({ id: m.id, w: m.w, h: m.h, anchorX: m.sx, anchorY: m.sy }));
    }
    if (!rows.length) continue;
    // 세로 목록: 아래에서 위로 (첫 줄 = 등급 최고, 더미에 가장 가깝게)
    const colW = Math.max(...rows.map((r) => r.w));
    const totalH = rows.reduce((s, r) => s + r.h + gap, -gap);
    let baseY = pile.sy - cfg.lift - totalH;   // 목록 맨 위
    const rect = () => ({ x: pile.sx - colW / 2, y: baseY, w: colW, h: totalH });
    for (let guard = 0; guard < 200 && placed.some((p) => overlap(p, rect(), gap)); guard++) {
      const hit = placed.filter((p) => overlap(p, rect(), gap)).reduce((m, p) => Math.min(m, p.y), Infinity);
      baseY = hit - gap - totalH;   // 겹친 것 바로 위로
    }
    let y = baseY + totalH;
    const out: (PlacedLabel & { collapsed?: { count: number; notable: number } })[] = [];
    for (const r of rows) {
      y -= r.h;
      out.push({ id: r.id, x: pile.sx - r.w / 2, y, w: r.w, h: r.h, anchorX: r.anchorX, anchorY: r.anchorY, pile: pile.id, collapsed: r.collapsed });
      y -= gap;
    }
    placed.push(rect());
    // 화면 밖이면 안으로 (연결선이 길어진다)
    if (o.viewport) {
      const v = o.viewport; const top = Math.min(...out.map((l) => l.y)); const left = Math.min(...out.map((l) => l.x)); const right = Math.max(...out.map((l) => l.x + l.w));
      const dy = top < v.y + 2 ? v.y + 2 - top : 0;
      const dx = left < v.x + 2 ? v.x + 2 - left : right > v.x + v.w - 2 ? v.x + v.w - 2 - right : 0;
      for (const l of out) { l.x += dx; l.y += dy; }
    }
    for (const l of out) {
      if (l.collapsed) { const { collapsed: c, ...rest } = l; collapsed.push({ ...rest, count: c.count, notable: c.notable }); }
      else labels.push(l);
    }
  }
  labels.sort((a, b) => a.id - b.id); collapsed.sort((a, b) => a.id - b.id);
  return { piles, labels, collapsed };
}

/** 드랍 위치 분산: 기존 아이템·서로 최소 spacing 간격, 나선형 후보, 이동 가능한 곳만 */
export function spreadDrops(x: number, y: number, n: number, existing: { x: number; y: number }[], walkable: (x: number, y: number) => boolean, spacing = cfg.dropSpacing): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const taken = [...existing];
  for (let i = 0; i < n; i++) {
    let spot: { x: number; y: number } | null = null;
    for (let k = 0; k < 160 && !spot; k++) {
      const r = k === 0 ? 0 : 0.28 * Math.sqrt(k);   // 나선 (황금각)
      const a = k * 2.39996;
      const c = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
      if (!walkable(c.x, c.y)) continue;
      if (taken.some((t) => Math.hypot(t.x - c.x, t.y - c.y) < spacing)) continue;
      spot = c;
    }
    spot ??= { x, y };
    out.push(spot); taken.push(spot);
  }
  return out;
}
