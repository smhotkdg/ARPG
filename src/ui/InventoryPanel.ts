// 판 중 인벤토리: 장비 5부위 + 가방 그리드 + 안전 주머니(죽어도 남음) + 스탯 요약.
import type { Stats } from '../core/stats';
import type { EquipItem, Item } from '../core/types';
import { el, toUi, uiRoot } from './dom';
import { itemTooltipHtml, tooltip } from './Tooltip';
import { run } from '../game/RunState';
import { ItemBoard, canTakeRune, type BoardGrid } from './ItemBoard';
import { uiStack } from './UiStack';
import { helpButton } from './Tutorial';
import { socketDotsHtml } from './SocketOverlay';
import { clear } from './dom';

/** v0.9.0 '주변' 목록 한 줄 (바닥 아이템) */
export interface NearbyRow { id: number; name: string; color: string; size: string; icon: string | null; glyph?: string; item: Item | null; equip: boolean }
export interface NearbyHooks {
  rows: () => NearbyRow[];
  /** 클릭: 가방 빈 칸 / Shift: 안전 주머니 / Ctrl: 바로 장착 */
  click: (id: number, e: MouseEvent) => void;
  /** 드래그로 보드에 놓은 뒤 바닥에서 치우기 */
  take: (id: number) => void;
  equip: (id: number) => boolean;
  pickAll: (skipEquip: boolean) => void;
}

export { canTakeRune };

export interface InventoryHooks {
  onChanged: () => void;                                   // 스탯 재계산 등
  onDropToGround: (item: Item) => void;
  onSocket?: (rune: Item, target: EquipItem) => boolean;   // 석판 각인 홈 장착
  getStats: () => Stats;
  extraTooltip?: (item: Item, where: 'grid' | 'equip') => string;
}

export class InventoryPanel {
  readonly root: HTMLDivElement;
  private statsBox: HTMLDivElement;
  private board: ItemBoard;
  isOpen = false;

  private nearbyList: HTMLDivElement | null = null;
  private nearbySig = '';
  private skipEquip = false;

  constructor(private hooks: InventoryHooks, private nearby?: NearbyHooks) {
    this.root = el('div', 'panel inv-panel centered', uiRoot());
    helpButton(el('h2', '', this.root, '인벤토리 · 장비'), 'run_start');
    const close = el('div', 'close', this.root, '✕');
    close.onclick = () => this.toggle(false);
    this.board = new ItemBoard({
      equipment: () => run.equipment,
      level: () => run.level,
      onChanged: () => this.hooks.onChanged(),
      onDropOutside: (item) => { this.hooks.onDropToGround(item); return true; },
      onSocket: hooks.onSocket,
      extraTooltip: hooks.extraTooltip,
      panelSelector: '.inv-panel',
    });
    const body = el('div', 'inv-body', this.root);
    if (nearby) {
      this.root.classList.add('with-nearby');
      const col = el('div', 'nearby-col', body);
      el('div', 'nearby-title', col, '주변 <span class="hint">바닥 아이템</span>');
      this.nearbyList = el('div', 'nearby-list', col);
      const foot = el('div', 'nearby-foot', col);
      const lab = el('label', 'nearby-skip', foot);
      const cb = el('input', '', lab); cb.type = 'checkbox';
      lab.append(' 장비 제외');
      cb.onchange = () => { this.skipEquip = cb.checked; };
      const all = el('button', 'btn small', foot, '모두 줍기');
      all.onclick = () => { nearby.pickAll(this.skipEquip); this.refreshNearby(true); };
      el('div', 'hint nearby-help', col, '클릭: 가방 · Shift: 안전 주머니 · Ctrl: 장착<br>드래그: 원하는 칸 · 가방 → 여기: 버리기');
    }
    const left = el('div', 'inv-left', body);
    this.board.mountEquip(left);
    const safeWrap = el('div', 'safe-wrap', left);
    el('div', 'safe-title', safeWrap, '안전 주머니 <span class="hint">죽어도 남는다</span>');
    const bag: BoardGrid = { id: 'bag', inv: run.inventory };
    const safe: BoardGrid = { id: 'safe', inv: run.safePouch };
    const right = el('div', 'inv-right', body);
    this.board.mountGrid(right, bag);
    this.board.mountGrid(safeWrap, safe).classList.add('safe-grid');
    this.statsBox = el('div', 'stats-box', right);
    el('div', 'hint', right, '드래그: 이동/장착 · 우클릭: 장착/해제 · 패널 밖으로 드래그: 버리기<br>석판을 각인 홈 아이템 위로 드래그: 석판 장착 · 안전 주머니에 넣은 것은 사망해도 창고로');
    this.root.style.display = 'none';
  }

  toggle(v = !this.isOpen) {
    if (v === this.isOpen) { if (v) uiStack.push({ id: 'inventory', close: () => this.toggle(false), el: this.root }); return; }
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) { uiStack.push({ id: 'inventory', close: () => this.toggle(false), el: this.root }); this.render(); }
    else { uiStack.remove('inventory'); tooltip.hide(); this.board.cancelDrag(); }
  }

  render() {
    if (!this.isOpen) return;
    this.board.render();
    this.renderStats();
    this.refreshNearby(true);
  }

  /** '주변' 목록 갱신. 내용이 바뀐 경우에만 다시 그린다 (이동 중 실시간 갱신) */
  refreshNearby(force = false) {
    const nb = this.nearby; const list = this.nearbyList;
    if (!nb || !list || !this.isOpen) return;
    const rows = nb.rows();
    const sig = rows.map((r) => r.id).join(',');
    if (!force && sig === this.nearbySig) return;
    this.nearbySig = sig;
    clear(list);
    if (!rows.length) { el('div', 'hint nearby-empty', list, '주변에 아이템이 없다'); return; }
    for (const r of rows) {
      const row = el('div', 'nearby-row', list);
      row.dataset.gid = String(r.id);
      const ic = el('div', 'nearby-ic', row);
      if (r.icon) { const img = el('img', '', ic); img.src = r.icon; img.draggable = false; } else ic.textContent = r.glyph ?? '·';
      el('div', 'nearby-name', row, r.name + (r.item ? socketDotsHtml(r.item) : '')).style.color = r.color;
      el('div', 'nearby-size hint', row, r.size);
      row.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (!r.item) { const up = (ev: MouseEvent) => { window.removeEventListener('mouseup', up); nb.click(r.id, ev); this.refreshNearby(true); }; window.addEventListener('mouseup', up); return; }
        this.board.startExternalDrag({
          item: r.item, from: 'ext',
          onClick: (ev) => { nb.click(r.id, ev); this.render(); },
          take: () => nb.take(r.id),
          equip: () => nb.equip(r.id),
        }, row, e);
      });
      if (r.item) {
        const it = r.item;
        row.addEventListener('mouseenter', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml(it, { compare: it.kind === 'equip', equipment: run.equipment, level: run.level, hint: it.kind === 'equip' ? 'Ctrl+클릭: 바로 장착' : undefined }) + (this.hooks.extraTooltip?.(it, 'grid') ?? ''), p.x, p.y); });
        row.addEventListener('mouseleave', () => tooltip.hide());
      }
    }
  }

  private renderStats() {
    const s = this.hooks.getStats();
    const row = (k: string, v: string | number) => `<div><span>${k}</span><b>${v}</b></div>`;
    this.statsBox.innerHTML = [
      row('레벨', run.level), row('피해', `${s.minDamage} - ${s.maxDamage}`), row('초당 공격', s.attacksPerSecond.toFixed(2)),
      row('화염/냉기 피해', `${s.fireDamage} / ${s.coldDamage}`), row('최대 체력', s.maxHp), row('최대 기력', s.maxMana),
      row('방어도', `${s.armor} (${Math.round(s.damageReduction * 100)}%)`), row('화염/냉기 저항', `${s.fireRes}% / ${s.coldRes}%`),
      row('치명타', `${s.critChance}%`), row('이동 속도', `${s.moveSpeedPct >= 0 ? '+' : ''}${s.moveSpeedPct}%`),
      row('골드/매직 발견', `${s.goldFind}% / ${s.magicFind}%`), row('골드 (이번 판)', run.gold),
    ].join('');
  }

  /** v0.12.0 스킬 정보 창 → 장비 위치 반짝 */
  flash(uid: number) {
    const e = this.root.querySelector(`.inv-item[data-uid="${uid}"]`) as HTMLElement | null;
    if (!e) return;
    e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash');
  }

  /** 보드 (GameScene이 장착 규칙을 재사용) */
  get itemBoard() { return this.board; }

  destroy() {
    uiStack.remove('inventory');
    this.board.destroy();
    tooltip.hide();
    this.root.remove();
  }
}
