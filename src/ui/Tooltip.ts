// 아이템 툴팁 + 장착 비교(초록/빨강)
import { getBase, getRune, getRuneword, getUnique } from '../core/data';
import { itemColorKey, itemDisplayName, RARITY_NAMES } from '../core/items';
import { computeStats, describeEffect, diffStats } from '../core/stats';
import type { Equipment, Item } from '../core/types';
import { SLOT_NAMES } from '../core/types';
import { RARITY_CSS } from '../view/textures';
import { el, escapeHtml, uiRoot } from './dom';
import { run } from '../game/RunState';

const TIER_NAMES = { lesser: '하급', middle: '중급', greater: '상급' } as const;

export function itemTooltipHtml(item: Item, opts: { compare?: boolean; hint?: string; equipment?: Equipment; level?: number } = {}): string {
  const ck = itemColorKey(item);
  const color = RARITY_CSS[ck];
  const h: string[] = [];
  h.push(`<div class="tt-name" style="color:${color}">${escapeHtml(itemDisplayName(item))}</div>`);
  if (item.kind === 'rune') {
    const r = getRune(item.runeId);
    h.push(`<div class="tt-sub">${TIER_NAMES[r.tier]} 룬 · 순번 ${r.order} · ${r.nameEn} ${r.glyph}</div>`);
    h.push(`<div class="tt-sec">무기</div>`);
    for (const e of r.weapon) h.push(`<div class="tt-mod">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-sec">방어구 (투구·갑옷·방패·장갑)</div>`);
    for (const e of r.armor) h.push(`<div class="tt-mod">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-hint">소켓이 있는 일반 아이템에 끌어다 놓아 장착 (빼낼 수 없음)</div>`);
    return h.join('');
  }
  const b = getBase(item.baseId);
  const rarityName = item.runeword ? '룬워드' : RARITY_NAMES[item.rarity];
  h.push(`<div class="tt-sub">${b.name} · ${SLOT_NAMES[b.slot]} · ${rarityName}</div>`);
  // 베이스 스탯
  const bs = Object.fromEntries(b.stats.map((s) => [s.stat, s.value]));
  if (b.slot === 'weapon') {
    h.push(`<div class="tt-base">피해: ${bs.minDamage} - ${bs.maxDamage}</div>`);
    h.push(`<div class="tt-base">초당 공격: ${bs.attackSpeed}</div>`);
  } else h.push(`<div class="tt-base">방어도: ${bs.armor}</div>`);
  for (const s of b.stats) if (!['minDamage', 'maxDamage', 'attackSpeed', 'armor'].includes(s.stat)) h.push(`<div class="tt-base">${describeEffect(s)}</div>`);
  for (const a of item.affixes) h.push(`<div class="tt-mod">${describeEffect(a)}</div>`);
  if (item.uniqueId) {
    const u = getUnique(item.uniqueId);
    for (const e of u.effects) h.push(`<div class="tt-mod unique">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-flavor">"${escapeHtml(u.flavor)}"</div>`);
  }
  if (item.sockets > 0) {
    const slots: string[] = [];
    for (let i = 0; i < item.sockets; i++) {
      const r = item.socketed[i];
      slots.push(r ? `<span class="tt-sock full" title="${getRune(r).name}">${getRune(r).glyph}</span>` : `<span class="tt-sock"></span>`);
    }
    h.push(`<div class="tt-socks">${slots.join('')}</div>`);
    const table = b.slot === 'weapon' ? 'weapon' : 'armor';
    for (const r of item.socketed) for (const e of getRune(r)[table]) h.push(`<div class="tt-mod rune">${getRune(r).name}: ${describeEffect(e)}</div>`);
  }
  if (item.runeword) {
    const rw = getRuneword(item.runeword);
    h.push(`<div class="tt-rw">'${rw.runes.map((r) => getRune(r).name).join(' · ')}'</div>`);
    for (const e of rw.effects) h.push(`<div class="tt-mod rw">${describeEffect(e)}</div>`);
  }
  if (opts.compare) {
    const eq = opts.equipment ?? run.equipment;
    const level = opts.level ?? run.level;
    const cur = eq[b.slot];
    if (cur?.uid !== item.uid) {
      const before = computeStats({ level, equipment: eq });
      const after = computeStats({ level, equipment: { ...eq, [b.slot]: item } });
      const diff = diffStats(before, after);
      h.push(`<div class="tt-cmp-title">${cur ? `장착 중인 '${escapeHtml(cur.name)}' 대비` : '장착 시 (빈 슬롯)'}</div>`);
      if (!diff.length) h.push(`<div class="tt-cmp">변화 없음</div>`);
      for (const d of diff) {
        const f = d.fmt ?? ((n: number) => String(n));
        h.push(`<div class="tt-cmp ${d.delta > 0 ? 'up' : 'down'}">${d.label} ${d.delta > 0 ? '▲' : '▼'} ${d.delta > 0 ? '+' : ''}${f(d.delta)} <span class="tt-cmp-val">(${f(d.before)} → ${f(d.after)})</span></div>`);
      }
    }
  }
  if (opts.hint) h.push(`<div class="tt-hint">${opts.hint}</div>`);
  return h.join('');
}

class TooltipView {
  private box: HTMLDivElement | null = null;
  show(html: string, x: number, y: number) {
    if (!this.box) { this.box = el('div', 'tooltip', uiRoot()); }
    this.box.innerHTML = html;
    this.box.style.display = 'block';
    this.move(x, y);
  }
  /** x,y: UI 좌표(1280×720) */
  move(x: number, y: number) {
    if (!this.box) return;
    const w = this.box.offsetWidth, h = this.box.offsetHeight;
    let left = x + 18, top = y - h / 2;
    if (left + w > 1270) left = x - w - 18;
    top = Math.max(8, Math.min(712 - h, top));
    this.box.style.left = `${left}px`; this.box.style.top = `${top}px`;
  }
  hide() { if (this.box) this.box.style.display = 'none'; }
}
export const tooltip = new TooltipView();
