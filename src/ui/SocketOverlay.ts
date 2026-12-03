// v0.13.0 각인 홈을 아이템 그림 위에 (디아블로 2 방식). 빈 홈 = 어두운 원 + 밝은 테두리, 채운 홈 = 석판 문양 + 등급색 테두리,
// 고대 주문 완성 = 금색 빛 + 홈 사이 금색 선. 설정: 항상 / 마우스를 올렸을 때만.
import { getRune } from '../core/data';
import { socketDiameter, socketPositions } from '../core/socketLayout';
import { itemSize } from '../core/items';
import type { Item } from '../core/types';
import { profile } from '../game/profile';

const TIER_BORDER: Record<string, string> = { lesser: '#d8b070', middle: '#40c8c0', greater: '#b080ff' };

/** 아이콘 위에 얹을 홈 레이어 HTML (px = 1칸 픽셀) */
export function socketLayerHtml(item: Item, px: number): string {
  if (item.kind !== 'equip' || item.sockets <= 0) return '';
  const { w, h } = itemSize(item);
  const pos = socketPositions(w, h, item.sockets); const d = socketDiameter(w, h, item.sockets) * px;
  const hover = profile.settings.socketDisplay === 'hover' ? ' only-hover' : '';
  let lines = '';
  if (item.runeword && pos.length > 1) {
    const pts = pos.map((p) => `${p.x * px},${p.y * px}`).join(' ');
    lines = `<svg class="sock-lines" width="${w * px}" height="${h * px}"><polyline points="${pts}" /></svg>`;
  }
  const dots = pos.map((p, i) => {
    const r = item.socketed[i];
    const style = `left:${p.x * px - d / 2}px;top:${p.y * px - d / 2}px;width:${d}px;height:${d}px;font-size:${Math.max(7, d * 0.62)}px`;
    if (!r) return `<span class="sk-hole" data-i="${i}" style="${style}"></span>`;
    const rd = getRune(r);
    return `<span class="sk-hole full" data-i="${i}" style="${style};border-color:${TIER_BORDER[rd.tier] ?? '#d8b070'}">${rd.glyph}</span>`;
  }).join('');
  return `<div class="sock-ov${hover}${item.runeword ? ' rw' : ''}">${lines}${dots}</div>`;
}
/** 작은 칩(목록)용: 홈 점 ●○ */
export function socketDotsHtml(item: Item): string {
  if (item.kind !== 'equip' || item.sockets <= 0) return '';
  return `<span class="sock-dots">${'●'.repeat(item.socketed.length)}${'○'.repeat(item.sockets - item.socketed.length)}</span>`;
}
