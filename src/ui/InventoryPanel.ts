// 판 중 인벤토리: 장비 5부위 + 가방 그리드 + 안전 주머니(죽어도 남음) + 스탯 요약.
import type { Stats } from '../core/stats';
import type { EquipItem, Item } from '../core/types';
import { el, uiRoot } from './dom';
import { tooltip } from './Tooltip';
import { run } from '../game/RunState';
import { ItemBoard, canTakeRune, type BoardGrid } from './ItemBoard';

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

  constructor(private hooks: InventoryHooks) {
    this.root = el('div', 'panel inv-panel centered', uiRoot());
    el('h2', '', this.root, '인벤토리 · 장비');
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
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) this.render(); else { tooltip.hide(); this.board.cancelDrag(); }
  }

  render() {
    if (!this.isOpen) return;
    this.board.render();
    this.renderStats();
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

  destroy() {
    this.board.destroy();
    tooltip.hide();
    this.root.remove();
  }
}
