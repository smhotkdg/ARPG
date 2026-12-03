// 아이템 보드: 여러 그리드(가방·안전 주머니·창고)와 장비 5부위 사이의 드래그 앤 드롭.
// 판 중 인벤토리(InventoryPanel)와 베이스캠프 창고(StashPanel)가 함께 쓴다.
import { getBase } from '../core/data';
import type { Inventory } from '../core/inventory';
import { itemColorKey, itemSize } from '../core/items';
import type { Equipment, EquipItem, Item, Slot } from '../core/types';
import { SLOT_NAMES, SLOTS, equipSlotFor, fitsSlot } from '../core/types';
import { CELL, iconUrlCached } from '../view/icons';
import { RARITY_CSS } from '../view/textures';
import { clear, el, toUi, uiRoot } from './dom';
import { itemTooltipHtml, tooltip } from './Tooltip';
import { isTwoHanded } from '../core/weapons';
import { toast } from './Notify';
import { socketLayerHtml } from './SocketOverlay';
import { socketPreview } from '../core/runewords';
import { profile } from '../game/profile';

/** 장비 슬롯 배치 (equip-box 내부 px) */
/** 장비 슬롯 배치 (equip-box 내부 px) — v0.12.0 디아블로식: 가운데 축 대칭, 장신구 5칸 */
export const SLOT_LAYOUT: Record<Slot, { x: number; y: number; w: number; h: number }> = {
  helm: { x: 114, y: 0, w: 2, h: 2 },
  amulet: { x: 194, y: 17, w: 1, h: 1 },
  weapon: { x: 6, y: 82, w: 2, h: 3 },
  armor: { x: 114, y: 82, w: 2, h: 3 },
  shield: { x: 222, y: 82, w: 2, h: 3 },
  gloves: { x: 6, y: 196, w: 2, h: 2 },
  belt: { x: 114, y: 196, w: 2, h: 1 },
  boots: { x: 222, y: 196, w: 2, h: 2 },
  ring1: { x: 112, y: 238, w: 1, h: 1 },
  ring2: { x: 150, y: 238, w: 1, h: 1 },
};

export interface BoardGrid {
  id: string;
  inv: Inventory;
  /** 이 그리드에 들어올 수 있는 아이템 (기본: 전부) */
  accept?: (item: Item) => boolean;
  el?: HTMLDivElement;
  highlight?: HTMLDivElement;
}

export interface BoardHooks {
  equipment: () => Equipment;
  level: () => number;
  onChanged: () => void;
  /** 보드 밖(패널 밖)으로 끌어 놓기. 없으면 취소 */
  onDropOutside?: (item: Item, from: Src) => boolean;
  /** 석판을 각인 홈 아이템 위에 놓기 */
  onSocket?: (rune: Item, target: EquipItem) => boolean;
  /** 우클릭 (그리드 아이템). 기본: 장착 */
  onRightClick?: (item: Item, grid: BoardGrid) => boolean;
  /** 아이템 클릭 (드래그 없이). 대장간 선택 등 */
  onPick?: (item: Item) => void;
  hint?: (item: Item, where: 'grid' | 'equip') => string | undefined;
  /** 이 요소 위로 놓으면 패널 안으로 취급 */
  panelSelector: string;
  /** v0.11.0 우클릭 메뉴 (있으면 기본 우클릭 동작 대신) */
  onContextMenu?: (item: Item, where: { grid?: BoardGrid; slot?: Slot }, e: MouseEvent) => void;
  /** 무기 툴팁에 붙일 추가 정보 (무기 교체 미리보기) */
  extraTooltip?: (item: Item, where: 'grid' | 'equip') => string;
}

export type Src = { item: Item; from: 'grid'; grid: BoardGrid } | { item: EquipItem; from: 'equip'; slot: Slot }
  /** v0.9.0 보드 밖(바닥 '주변' 목록)에서 끌어온 아이템. take: 바닥에서 치우기, equip: 바로 장착 */
  | { item: Item; from: 'ext'; onClick: (e: MouseEvent) => void; take: () => void; equip: () => boolean };

export class ItemBoard {
  grids: BoardGrid[] = [];
  private equipBox: HTMLDivElement | null = null;
  private drag: Src | null = null;
  private dragEl: HTMLElement | null = null;
  private ghost: HTMLImageElement | null = null;
  private downAt: { x: number; y: number } | null = null;
  selectedUid: number | null = null;

  constructor(private hooks: BoardHooks) {
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  mountEquip(parent: HTMLElement) {
    this.equipBox = el('div', 'equip-box', parent);
    return this.equipBox;
  }
  mountGrid(parent: HTMLElement, g: BoardGrid) {
    g.el = el('div', 'inv-grid', parent);
    g.el.dataset.grid = g.id;
    g.highlight = el('div', 'inv-highlight', g.el);
    this.sizeGrid(g);
    this.grids.push(g);
    return g.el;
  }
  private sizeGrid(g: BoardGrid) {
    g.el!.style.width = `${g.inv.cols * CELL}px`;
    g.el!.style.height = `${g.inv.rows * CELL}px`;
  }

  render() {
    const eq = this.hooks.equipment();
    if (this.equipBox) {
      clear(this.equipBox);
      for (const slot of SLOTS) {
        const L = SLOT_LAYOUT[slot];
        const box = el('div', 'equip-slot', this.equipBox);
        Object.assign(box.style, { left: `${L.x}px`, top: `${L.y}px`, width: `${L.w * CELL + 4}px`, height: `${L.h * CELL + 4}px` });
        box.dataset.slot = slot;
        const it = eq[slot];
        if (!it && slot === 'shield' && isTwoHanded(eq.weapon)) { box.classList.add('disabled'); el('div', 'equip-label', box, '양손 무기'); continue; }
        if (!it) { el('div', 'equip-label', box, SLOT_NAMES[slot]); continue; }
        const d = this.itemEl(it, box, 'equip');
        const s = itemSize(it);
        Object.assign(d.style, { left: `${(L.w - s.w) * CELL / 2 + 2}px`, top: `${(L.h - s.h) * CELL / 2 + 2}px` });
        d.addEventListener('mousedown', (e) => { if (e.button === 0) this.startDrag({ item: it, from: 'equip', slot }, d, e); });
        d.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.hooks.onContextMenu) { tooltip.hide(); this.hooks.onContextMenu(it, { slot }, e); return; } if (this.unequipTo(slot, this.grids[0])) this.changed(); });
      }
    }
    for (const g of this.grids) {
      if (!g.el) continue;
      this.sizeGrid(g);
      for (const c of [...g.el.querySelectorAll('.inv-item')]) c.remove();
      for (const e of g.inv.entries) {
        const d = this.itemEl(e.item, g.el, 'grid');
        Object.assign(d.style, { left: `${e.x * CELL}px`, top: `${e.y * CELL}px` });
        d.addEventListener('mousedown', (ev) => { if (ev.button === 0) this.startDrag({ item: e.item, from: 'grid', grid: g }, d, ev); });
        d.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          if (this.hooks.onContextMenu) { tooltip.hide(); this.hooks.onContextMenu(e.item, { grid: g }, ev); return; }
          const handled = this.hooks.onRightClick ? this.hooks.onRightClick(e.item, g) : (e.item.kind === 'equip' && this.equipFrom(g, e.item));
          if (handled) this.changed();
        });
      }
    }
  }

  private itemEl(it: Item, parent: HTMLElement, where: 'grid' | 'equip') {
    const s = itemSize(it);
    const d = el('div', `inv-item ${itemColorKey(it)}${it.uid === this.selectedUid ? ' selected' : ''}`, parent);
    Object.assign(d.style, { width: `${s.w * CELL}px`, height: `${s.h * CELL}px` });
    d.style.setProperty('--rc', RARITY_CSS[itemColorKey(it)]);
    d.dataset.uid = String(it.uid);
    const img = el('img', '', d);
    img.src = iconUrlCached(it); img.draggable = false;
    if (it.locked) el('div', 'lock-badge', d, '🔒');
    // v0.13.0 각인 홈을 그림 위에 (디아블로 2 방식)
    if (it.kind === 'equip' && it.sockets > 0) d.insertAdjacentHTML('beforeend', socketLayerHtml(it, CELL));
    if (it.kind === 'equip' && it.runeword) d.classList.add('rw-glow');
    d.addEventListener('mouseenter', (e) => {
      if (this.drag) return;
      const p = toUi(e.clientX, e.clientY);
      const hint = this.hooks.hint?.(it, where) ?? (it.kind === 'equip' ? (where === 'grid' ? '우클릭: 장착' : '우클릭: 해제') : undefined);
      tooltip.show(itemTooltipHtml(it, { compare: where === 'grid' && it.kind === 'equip', hint, equipment: this.hooks.equipment(), level: this.hooks.level() }) + (this.hooks.extraTooltip?.(it, where) ?? ''), p.x, p.y);
    });
    d.addEventListener('mousemove', (e) => { if (!this.drag) { const p = toUi(e.clientX, e.clientY); tooltip.move(p.x, p.y); } });
    d.addEventListener('mouseleave', () => tooltip.hide());
    return d;
  }

  // ---------------- 장착 규칙 ----------------
  /** 그리드 아이템 장착 (기존 장비는 같은 그리드로) */
  equipFrom(g: BoardGrid, item: EquipItem, toSlot?: Slot): boolean {
    const eq = this.hooks.equipment();
    const slot = toSlot && fitsSlot(getBase(item.baseId).slot, toSlot) ? toSlot : equipSlotFor(getBase(item.baseId).slot, eq);
    const entry = g.inv.get(item.uid);
    if (!entry) return false;
    // 양손 무기 ↔ 보조구
    if (slot === 'shield' && isTwoHanded(eq.weapon)) { toast('양손 무기를 든 상태에서는 보조구를 장착할 수 없습니다'); return false; }
    if (slot === 'weapon' && isTwoHanded(item) && eq.shield) {
      const sh = eq.shield;
      g.inv.remove(item.uid);                // 무기가 빠진 자리도 보조구 후보 공간
      if (!g.inv.add(sh)) { g.inv.place(item, entry.x, entry.y); toast('보조구를 넣을 공간이 없어 양손 무기를 장착할 수 없습니다'); return false; }
      eq.shield = null;
      toast('양손 무기 — 보조구를 가방으로 옮겼습니다');
    }
    const prev = eq[slot];
    g.inv.remove(item.uid);
    eq[slot] = item;
    if (prev) {
      if (g.inv.canPlace(prev, entry.x, entry.y)) g.inv.place(prev, entry.x, entry.y);
      else if (!g.inv.add(prev)) { eq[slot] = prev; if (!g.inv.place(item, entry.x, entry.y)) g.inv.add(item); return false; }
    }
    return true;
  }
  unequipTo(slot: Slot, g: BoardGrid | undefined, at?: { x: number; y: number }): boolean {
    const eq = this.hooks.equipment();
    const it = eq[slot];
    if (!it || !g || (g.accept && !g.accept(it))) return false;
    if (at) { if (!g.inv.canPlace(it, at.x, at.y)) return false; g.inv.place(it, at.x, at.y); }
    else if (!g.inv.add(it)) return false;
    eq[slot] = null;
    return true;
  }

  // ---------------- 드래그 ----------------
  /** 보드 밖 목록(주변 아이템)에서 드래그 시작 */
  startExternalDrag(src: Extract<Src, { from: 'ext' }>, elx: HTMLElement, e: MouseEvent) { this.startDrag(src, elx, e); }
  private startDrag(src: Src, elx: HTMLElement, e: MouseEvent) {
    e.preventDefault();
    tooltip.hide();
    this.drag = src;
    this.dragEl = elx;
    this.downAt = { x: e.clientX, y: e.clientY };
    elx.classList.add('dragging');
    const s = itemSize(src.item);
    this.ghost = el('img', 'drag-ghost', uiRoot());
    this.ghost.src = iconUrlCached(src.item);
    Object.assign(this.ghost.style, { width: `${s.w * CELL}px`, height: `${s.h * CELL}px` });
    this.onMove(e);
  }
  // ---- v0.13.0 석판 끌어다 놓기 미리보기 ----
  private previewEl: HTMLDivElement | null = null;
  private previewTarget: HTMLElement | null = null;
  private clearSocketPreview() {
    this.previewEl?.remove(); this.previewEl = null;
    if (this.previewTarget) { this.previewTarget.classList.remove('sock-target', 'sock-bad'); for (const n of this.previewTarget.querySelectorAll('.sk-hole.next')) { n.classList.remove('next'); n.textContent = ''; } }
    this.previewTarget = null;
  }
  /** 석판을 들고 각인 홈 아이템 위: 다음 홈 깜빡임 + 번호, 알려진 주문 진행도. 박을 수 없으면 붉은 테두리 */
  private showSocketPreview(e: MouseEvent) {
    this.clearSocketPreview();
    if (!this.drag || this.drag.item.kind !== 'rune') return;
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const itemEl = under?.closest('.inv-item') as HTMLElement | null;
    if (!itemEl || itemEl === this.dragEl) return;
    const uid = Number(itemEl.dataset.uid);
    const eqItems = Object.values(this.hooks.equipment()).filter(Boolean) as EquipItem[];
    const target = [...eqItems, ...this.grids.flatMap((g) => g.inv.items())].find((x) => x.uid === uid);
    if (!target || target.kind !== 'equip' || (target.sockets <= 0 && !target.runeword)) return;
    this.previewTarget = itemEl;
    const p = toUi(e.clientX, e.clientY);
    this.previewEl = el('div', 'sock-preview', uiRoot());
    Object.assign(this.previewEl.style, { left: `${p.x + 18}px`, top: `${p.y - 30}px` });
    if (!canTakeRune(target)) {
      itemEl.classList.add('sock-bad');
      this.previewEl.textContent = target.runeword ? '이미 고대 주문이 완성되었다' : target.rarity !== 'normal' ? '일반 등급만 석판을 박을 수 있다' : '각인 홈이 가득 찼다';
      this.previewEl.classList.add('bad');
      return;
    }
    itemEl.classList.add('sock-target');
    const next = itemEl.querySelector(`.sk-hole[data-i="${target.socketed.length}"]`) as HTMLElement | null;
    if (next) { next.classList.add('next'); next.textContent = String(target.socketed.length + 1); }
    const pv = socketPreview(target, this.drag.item.runeId, profile.codex, profile.hints);
    this.previewEl.textContent = pv.text;
    this.previewEl.classList.add(pv.kind);
  }

  cancelDrag() {
    this.clearSocketPreview();
    this.ghost?.remove(); this.ghost = null;
    this.dragEl?.classList.remove('dragging'); this.dragEl = null;
    this.drag = null;
    for (const g of this.grids) if (g.highlight) g.highlight.style.display = 'none';
  }

  private gridUnder(e: MouseEvent): BoardGrid | null {
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const gEl = under?.closest('.inv-grid') as HTMLElement | null;
    return gEl ? this.grids.find((g) => g.el === gEl) ?? null : null;
  }
  private cellAt(e: MouseEvent, g: BoardGrid, item: Item) {
    const r = g.el!.getBoundingClientRect();
    const scale = r.width / (g.inv.cols * CELL);
    const fx = (e.clientX - r.left) / scale / CELL, fy = (e.clientY - r.top) / scale / CELL;
    const s = itemSize(item);
    return { x: Math.round(fx - s.w / 2), y: Math.round(fy - s.h / 2), fx, fy };
  }

  private onMove = (e: MouseEvent) => {
    if (!this.drag || !this.ghost) return;
    const p = toUi(e.clientX, e.clientY);
    const s = itemSize(this.drag.item);
    this.ghost.style.left = `${p.x - (s.w * CELL) / 2}px`;
    this.ghost.style.top = `${p.y - (s.h * CELL) / 2}px`;
    for (const g of this.grids) if (g.highlight) g.highlight.style.display = 'none';
    this.showSocketPreview(e);
    const g = this.gridUnder(e);
    if (!g?.highlight) return;
    const target = this.socketTarget(e);
    if (target) return;
    const c = this.cellAt(e, g, this.drag.item);
    const ok = (!g.accept || g.accept(this.drag.item)) && g.inv.canPlace(this.drag.item, c.x, c.y, this.drag.item.uid);
    Object.assign(g.highlight.style, { display: 'block', left: `${c.x * CELL}px`, top: `${c.y * CELL}px`, width: `${s.w * CELL}px`, height: `${s.h * CELL}px` });
    g.highlight.className = `inv-highlight ${ok ? 'ok' : 'bad'}`;
  };

  /** 석판을 끌고 있을 때, 커서 아래의 각인 홈 아이템 */
  private socketTarget(e: MouseEvent): EquipItem | null {
    if (!this.drag || !this.hooks.onSocket) return null;
    const isScroll = this.drag.item.kind === 'consumable' && this.drag.item.cid === 'identify_scroll';
    if (this.drag.item.kind !== 'rune' && !isScroll) return null;
    const ok = (it: EquipItem) => (isScroll ? !!it.unid : canTakeRune(it));
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const slotEl = under?.closest('.equip-slot') as HTMLElement | null;
    if (slotEl && this.equipBox?.contains(slotEl)) {
      const it = this.hooks.equipment()[slotEl.dataset.slot as Slot];
      return it && ok(it) ? it : null;
    }
    const g = this.gridUnder(e);
    if (!g) return null;
    const c = this.cellAt(e, g, { kind: 'rune', uid: -1, runeId: '' });
    const entry = g.inv.itemAt(Math.floor(c.fx), Math.floor(c.fy));
    return entry && entry.item.kind === 'equip' && ok(entry.item) ? entry.item : null;
  }

  private onUp = (e: MouseEvent) => {
    if (!this.drag) return;
    const src = this.drag;
    const moved = this.downAt ? Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) : 99;
    if (src.from === 'ext' && moved < 4) { this.cancelDrag(); src.onClick(e); return; }
    if (moved < 4 && this.hooks.onPick && src.from !== 'ext') { this.cancelDrag(); this.hooks.onPick(src.item); return; }
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    let changed = false;
    const sockTarget = this.socketTarget(e);
    const slotEl = under?.closest('.equip-slot') as HTMLElement | null;
    const g = this.gridUnder(e);
    const removeFromSrc = () => { if (src.from === 'grid') src.grid.inv.remove(src.item.uid); else if (src.from === 'ext') src.take(); else this.hooks.equipment()[src.slot] = null; };

    if (sockTarget && src.item.kind !== 'equip' && this.hooks.onSocket) {
      if (this.hooks.onSocket(src.item, sockTarget)) { removeFromSrc(); changed = true; }
    } else if (slotEl && this.equipBox?.contains(slotEl) && src.item.kind === 'equip') {
      const slot = slotEl.dataset.slot as Slot;
      if (fitsSlot(getBase(src.item.baseId).slot, slot) && src.from === 'grid') changed = this.equipFrom(src.grid, src.item, slot);
      else if (fitsSlot(getBase(src.item.baseId).slot, slot) && src.from === 'ext') changed = src.equip();
    } else if (g) {
      const c = this.cellAt(e, g, src.item);
      if (g.accept && !g.accept(src.item)) changed = false;
      else if (src.from === 'equip') changed = this.unequipTo(src.slot, g, { x: c.x, y: c.y });
      else if (src.from === 'ext') { if (g.inv.canPlace(src.item, c.x, c.y)) { g.inv.entries.push({ item: src.item, x: c.x, y: c.y }); src.take(); changed = true; } }
      else if (src.grid === g) changed = g.inv.place(src.item, c.x, c.y);
      else if (g.inv.canPlace(src.item, c.x, c.y)) { src.grid.inv.remove(src.item.uid); g.inv.entries.push({ item: src.item, x: c.x, y: c.y }); changed = true; }
    } else if (src.from !== 'ext' && under?.closest('.nearby-col') && this.hooks.onDropOutside) {
      // 가방 아이템을 '주변' 목록으로 → 바닥에 버리기
      if (this.hooks.onDropOutside(src.item, src)) { removeFromSrc(); changed = true; }
    } else if (src.from !== 'ext' && !under?.closest(this.hooks.panelSelector) && this.hooks.onDropOutside) {
      if (this.hooks.onDropOutside(src.item, src)) { removeFromSrc(); changed = true; }
    }
    this.cancelDrag();
    if (changed) this.changed(); else this.render();
  };

  private changed() { this.hooks.onChanged(); this.render(); }

  destroy() {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.ghost?.remove();
  }
}

export function canTakeRune(it: EquipItem) {
  return it.rarity === 'normal' && it.sockets > 0 && it.socketed.length < it.sockets && !it.runeword;
}
