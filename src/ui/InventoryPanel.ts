// 인벤토리(크기 있는 그리드) + 장비창 + 스탯 요약. 드래그로 이동/장착/룬 소켓.
import { getBase } from '../core/data';
import { itemColorKey, itemSize } from '../core/items';
import type { EquipItem, Item, Slot } from '../core/types';
import { SLOT_NAMES, SLOTS } from '../core/types';
import { CELL, iconUrlCached } from '../view/icons';
import { RARITY_CSS } from '../view/textures';
import { clear, el, toUi, uiRoot } from './dom';
import { itemTooltipHtml, tooltip } from './Tooltip';
import { equipFromInventory, run, unequip } from '../game/RunState';
import type { Stats } from '../core/stats';

/** 장비 슬롯 배치 (패널 내부 px) */
const SLOT_LAYOUT: Record<Slot, { x: number; y: number; w: number; h: number }> = {
  helm: { x: 104, y: 0, w: 2, h: 2 },
  weapon: { x: 8, y: 84, w: 2, h: 3 },
  armor: { x: 104, y: 84, w: 2, h: 3 },
  shield: { x: 200, y: 84, w: 2, h: 3 },
  gloves: { x: 8, y: 204, w: 2, h: 2 },
};

type DragSrc = { item: Item; from: 'inv' } | { item: EquipItem; from: 'equip'; slot: Slot };

export interface InventoryHooks {
  onChanged: () => void;                                   // 스탯 재계산 등
  onDropToGround: (item: Item) => void;
  onSocket?: (rune: Item, target: EquipItem) => boolean;   // M3: 룬 소켓 장착
  getStats: () => Stats;
}

export class InventoryPanel {
  readonly root: HTMLDivElement;
  private grid: HTMLDivElement;
  private equipBox: HTMLDivElement;
  private statsBox: HTMLDivElement;
  private ghost: HTMLImageElement | null = null;
  private drag: DragSrc | null = null;
  private dragEl: HTMLElement | null = null;
  private highlight: HTMLDivElement;
  isOpen = false;

  constructor(private hooks: InventoryHooks) {
    this.root = el('div', 'panel inv-panel centered', uiRoot());
    el('h2', '', this.root, '인벤토리 · 장비');
    const close = el('div', 'close', this.root, '✕');
    close.onclick = () => this.toggle(false);
    const body = el('div', 'inv-body', this.root);
    const left = el('div', 'inv-left', body);
    this.equipBox = el('div', 'equip-box', left);
    const right = el('div', 'inv-right', body);
    this.grid = el('div', 'inv-grid', right);
    this.grid.style.width = `${run.inventory.cols * CELL}px`;
    this.grid.style.height = `${run.inventory.rows * CELL}px`;
    this.highlight = el('div', 'inv-highlight', this.grid);
    this.statsBox = el('div', 'stats-box', right);
    el('div', 'hint', right, '드래그: 이동/장착 · 우클릭: 장착/해제 · 패널 밖으로 드래그: 버리기<br>룬을 소켓 아이템 위로 드래그: 룬 장착');
    this.root.style.display = 'none';
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  toggle(v = !this.isOpen) {
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) this.render(); else { tooltip.hide(); this.cancelDrag(); }
  }

  render() {
    if (!this.isOpen) return;
    // 장비 슬롯
    clear(this.equipBox);
    for (const slot of SLOTS) {
      const L = SLOT_LAYOUT[slot];
      const box = el('div', 'equip-slot', this.equipBox);
      Object.assign(box.style, { left: `${L.x}px`, top: `${L.y}px`, width: `${L.w * CELL + 4}px`, height: `${L.h * CELL + 4}px` });
      box.dataset.slot = slot;
      const it = run.equipment[slot];
      if (!it) { el('div', 'equip-label', box, SLOT_NAMES[slot]); continue; }
      const img = this.itemEl(it, box, 'equip');
      const s = itemSize(it);
      Object.assign(img.style, { left: `${(L.w - s.w) * CELL / 2 + 2}px`, top: `${(L.h - s.h) * CELL / 2 + 2}px` });
      img.addEventListener('mousedown', (e) => { if (e.button === 0) this.startDrag({ item: it, from: 'equip', slot }, img, e); });
      img.addEventListener('contextmenu', (e) => { e.preventDefault(); if (unequip(slot)) this.changed(); });
    }
    // 그리드
    for (const c of [...this.grid.querySelectorAll('.inv-item')]) c.remove();
    for (const e of run.inventory.entries) {
      const img = this.itemEl(e.item, this.grid, 'inv');
      Object.assign(img.style, { left: `${e.x * CELL}px`, top: `${e.y * CELL}px` });
      img.addEventListener('mousedown', (ev) => { if (ev.button === 0) this.startDrag({ item: e.item, from: 'inv' }, img, ev); });
      img.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        if (e.item.kind === 'equip' && equipFromInventory(e.item)) this.changed();
      });
    }
    this.renderStats();
  }

  private itemEl(it: Item, parent: HTMLElement, where: 'inv' | 'equip') {
    const s = itemSize(it);
    const d = el('div', `inv-item ${itemColorKey(it)}`, parent);
    Object.assign(d.style, { width: `${s.w * CELL}px`, height: `${s.h * CELL}px` });
    d.style.setProperty('--rc', RARITY_CSS[itemColorKey(it)]);
    const img = el('img', '', d);
    img.src = iconUrlCached(it); img.draggable = false;
    if (it.kind === 'equip' && it.sockets > 0) {
      const socks = el('div', 'socks', d);
      for (let i = 0; i < it.sockets; i++) el('span', it.socketed[i] ? 'sock full' : 'sock', socks);
    }
    d.addEventListener('mouseenter', (e) => {
      if (this.drag) return;
      const p = toUi(e.clientX, e.clientY);
      const hint = it.kind === 'equip' ? (where === 'inv' ? '우클릭: 장착' : '우클릭: 해제') : undefined;
      tooltip.show(itemTooltipHtml(it, { compare: where === 'inv' && it.kind === 'equip', hint }), p.x, p.y);
    });
    d.addEventListener('mousemove', (e) => { if (!this.drag) { const p = toUi(e.clientX, e.clientY); tooltip.move(p.x, p.y); } });
    d.addEventListener('mouseleave', () => tooltip.hide());
    return d;
  }

  private renderStats() {
    const s = this.hooks.getStats();
    const row = (k: string, v: string | number) => `<div><span>${k}</span><b>${v}</b></div>`;
    this.statsBox.innerHTML = [
      row('레벨', run.level), row('피해', `${s.minDamage} - ${s.maxDamage}`), row('초당 공격', s.attacksPerSecond.toFixed(2)),
      row('화염/냉기 피해', `${s.fireDamage} / ${s.coldDamage}`), row('최대 체력', s.maxHp), row('최대 마나', s.maxMana),
      row('방어도', `${s.armor} (${Math.round(s.damageReduction * 100)}%)`), row('화염/냉기 저항', `${s.fireRes}% / ${s.coldRes}%`),
      row('치명타', `${s.critChance}%`), row('이동 속도', `${s.moveSpeedPct >= 0 ? '+' : ''}${s.moveSpeedPct}%`),
      row('골드/매직 발견', `${s.goldFind}% / ${s.magicFind}%`), row('골드', run.gold),
    ].join('');
  }

  // ---------------- 드래그 ----------------
  private startDrag(src: DragSrc, elx: HTMLElement, e: MouseEvent) {
    e.preventDefault();
    tooltip.hide();
    this.drag = src;
    this.dragEl = elx;
    elx.classList.add('dragging');
    const s = itemSize(src.item);
    this.ghost = el('img', 'drag-ghost', uiRoot());
    this.ghost.src = iconUrlCached(src.item);
    Object.assign(this.ghost.style, { width: `${s.w * CELL}px`, height: `${s.h * CELL}px` });
    this.onMove(e);
  }
  private cancelDrag() {
    this.ghost?.remove(); this.ghost = null;
    this.dragEl?.classList.remove('dragging'); this.dragEl = null;
    this.drag = null;
    this.highlight.style.display = 'none';
  }

  /** 마우스 위치 → 아이템 왼쪽 위 셀 */
  private cellAt(e: MouseEvent, item: Item) {
    const r = this.grid.getBoundingClientRect();
    const scale = r.width / (run.inventory.cols * CELL);
    const fx = (e.clientX - r.left) / scale / CELL, fy = (e.clientY - r.top) / scale / CELL;
    const s = itemSize(item);
    return { x: Math.round(fx - s.w / 2), y: Math.round(fy - s.h / 2), inside: fx >= 0 && fy >= 0 && fx < run.inventory.cols && fy < run.inventory.rows, fx, fy };
  }

  private onMove = (e: MouseEvent) => {
    if (!this.drag || !this.ghost) return;
    const p = toUi(e.clientX, e.clientY);
    const s = itemSize(this.drag.item);
    this.ghost.style.left = `${p.x - (s.w * CELL) / 2}px`;
    this.ghost.style.top = `${p.y - (s.h * CELL) / 2}px`;
    const c = this.cellAt(e, this.drag.item);
    if (c.inside) {
      const target = this.socketTarget(e);
      const ok = target ? true : run.inventory.canPlace(this.drag.item, c.x, c.y, this.drag.item.uid);
      Object.assign(this.highlight.style, {
        display: target ? 'none' : 'block', left: `${c.x * CELL}px`, top: `${c.y * CELL}px`,
        width: `${s.w * CELL}px`, height: `${s.h * CELL}px`,
      });
      this.highlight.className = `inv-highlight ${ok ? 'ok' : 'bad'}`;
    } else this.highlight.style.display = 'none';
  };

  /** 룬을 끌고 있을 때, 커서 아래의 소켓 아이템 */
  private socketTarget(e: MouseEvent): EquipItem | null {
    if (!this.drag || this.drag.item.kind !== 'rune') return null;
    const under = this.elementUnder(e);
    const slotEl = under?.closest('.equip-slot') as HTMLElement | null;
    if (slotEl) {
      const it = run.equipment[slotEl.dataset.slot as Slot];
      return it && canTakeRune(it) ? it : null;
    }
    const c = this.cellAt(e, { kind: 'rune', uid: -1, runeId: '' });
    if (!c.inside) return null;
    const entry = run.inventory.itemAt(Math.floor(c.fx), Math.floor(c.fy));
    return entry && entry.item.kind === 'equip' && canTakeRune(entry.item) ? entry.item : null;
  }

  private elementUnder(e: MouseEvent) {
    return document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  }

  private onUp = (e: MouseEvent) => {
    if (!this.drag) return;
    const src = this.drag;
    const under = this.elementUnder(e);
    let changed = false;
    const sockTarget = this.socketTarget(e);
    const slotEl = under?.closest('.equip-slot') as HTMLElement | null;
    const onPanel = !!under?.closest('.inv-panel');
    const c = this.cellAt(e, src.item);

    if (sockTarget && src.item.kind === 'rune' && this.hooks.onSocket) {
      if (this.hooks.onSocket(src.item, sockTarget)) { run.inventory.remove(src.item.uid); changed = true; }
    } else if (slotEl && src.item.kind === 'equip') {
      const slot = slotEl.dataset.slot as Slot;
      if (getBase(src.item.baseId).slot === slot && src.from === 'inv') changed = equipFromInventory(src.item);
    } else if (c.inside) {
      if (src.from === 'inv') changed = run.inventory.place(src.item, c.x, c.y);
      else if (src.from === 'equip') changed = unequip(src.slot, { x: c.x, y: c.y });
    } else if (!onPanel && !under?.closest('.panel')) {
      // 패널 밖 → 바닥에 버리기
      if (src.from === 'inv') run.inventory.remove(src.item.uid);
      else run.equipment[src.slot] = null;
      this.hooks.onDropToGround(src.item);
      changed = true;
    }
    this.cancelDrag();
    if (changed) this.changed(); else this.render();
  };

  private changed() {
    this.hooks.onChanged();
    this.render();
  }

  destroy() {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    tooltip.hide();
    this.ghost?.remove();
    this.root.remove();
  }
}

export function canTakeRune(it: EquipItem) {
  return it.rarity === 'normal' && it.sockets > 0 && it.socketed.length < it.sockets && !it.runeword;
}
