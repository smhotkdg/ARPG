// 아이템 툴팁 + 장착 비교(초록/빨강)
import { equipSlotFor } from '../core/types';
import { getBase, getQuality, getRune, getRuneword, getSkill, getUnique, WEAPON_TYPES } from '../core/data';
import { describeCard, describeSkill, FAMILY_COLORS, FAMILY_NAMES } from '../core/skills';
import { itemColorKey, itemDisplayName, itemSize, maxSocketsFor, RARITY_NAMES } from '../core/items';
import { CELL, iconUrlCached } from '../view/icons';
import { socketLayerHtml } from './SocketOverlay';
import { isPerfectRuneword, rollRange } from '../core/runewords';
import { baseStats, computeStats, describeEffect, diffStats } from '../core/stats';
import type { Equipment, Item } from '../core/types';
import { SLOT_NAMES } from '../core/types';
import { RARITY_CSS } from '../view/textures';
import { el, escapeHtml, uiRoot } from './dom';
import { run } from '../game/RunState';
import { profile } from '../game/profile';
import { resonancesOf } from '../core/resonance';
import { itemSkillLinks, SPECIAL_GRANTS } from '../core/itemSkills';
import { CARDS } from '../core/data';
import { ownedSkills, skillIconHtml } from './skillIcon';
import { keyOf as keyLabelOf } from '../game/keys';
import type { Effect } from '../core/types';

const TRIG = { hit: '적중', struck: '피격', kill: '처치', dash: '구르기', potion: '구급 상자 사용' } as const;
/** v0.12.0 스킬과 연결된 옵션 한 줄: 스킬 아이콘 + 보유 여부 (발동 스킬은 설명을 한 줄 덧붙임) */
function linkedLine(e: Effect, owned: Set<string>, cls: string): string | null {
  const tag = (id: string) => owned.has(id) ? '<span class="tt-own">보유 중</span>' : '<span class="tt-noown">미보유 — 3지선다에서 얻으면 적용</span>';
  if (e.stat === 'procChance' && e.proc) {
    const sk = getSkill(e.proc.skill);
    return `<div class="tt-mod ${cls} link">${skillIconHtml(sk.id)} ${TRIG[e.proc.trigger]} 시 ${e.value}% 확률로 <b>${sk.name}</b> 발동</div><div class="tt-proc-desc">${describeSkill(sk.id)}</div>`;
  }
  if (e.stat === 'convertPct' && e.convert) {
    const who = e.convert.skill === 'all' ? '모든' : e.convert.skill === 'melee' ? '근접' : e.convert.skill === 'ranged' ? '원거리·총기' : getSkill(e.convert.skill).name;
    return `<div class="tt-mod ${cls}">${who} 피해의 ${e.value}%를 <b style="color:${e.convert.to === 'fire' ? '#ff9a50' : '#9fd8ff'}">${e.convert.to === 'fire' ? '화염' : '냉기'}</b>으로 변환 <span class="tt-range">(석판·주문의 속성 효과와 연동)</span></div>`;
  }
  if (e.stat === 'grantVariant' && e.grant) {
    if (SPECIAL_GRANTS[e.grant]) return `<div class="tt-mod ${cls} link">✦ ${SPECIAL_GRANTS[e.grant]}</div>`;
    const c = CARDS.find((x) => x.id === e.grant); if (!c) return null;
    return `<div class="tt-mod ${cls} link ${owned.has(c.skill) ? '' : 'off'}">${skillIconHtml(c.skill, 'sm', !owned.has(c.skill))} <b>${getSkill(c.skill).name}</b> 변형: ${c.name} — ${c.text} ${tag(c.skill)}</div>`;
  }
  return null;
}

import { AFFIXES } from '../core/data';
import { RC_GLYPH, RC_NAMES, rcActionFor, rcLinks } from '../core/rightClick';
import { isTwoHanded, weaponTypeOf } from '../core/weapons';
const AFFIX_META = new Map(AFFIXES.map((a) => [a.id, { ...(a.proc ? { proc: a.proc } : {}), ...(a.convert ? { convert: a.convert } : {}) }]));
const TIER_NAMES = { lesser: '하급', middle: '중급', greater: '상급' } as const;

export function itemTooltipHtml(item: Item, opts: { compare?: boolean; hint?: string; equipment?: Equipment; level?: number } = {}): string {
  const ck = itemColorKey(item);
  const color = RARITY_CSS[ck];
  const h: string[] = [];
  // v0.13.0 툴팁 맨 위에 아이템 그림 (크게) + 각인 홈
  if (item.kind === 'equip') {
    const sz = itemSize(item); const px = Math.round(CELL * 1.5);
    h.push(`<div class="tt-icon ${item.runeword ? 'rw-glow' : ''}" style="width:${sz.w * px}px;height:${sz.h * px}px"><img src="${iconUrlCached(item)}" alt="">${socketLayerHtml(item, px)}</div>`);
  }
  h.push(`<div class="tt-name" style="color:${color}">${escapeHtml(itemDisplayName(item))}</div>`);
  if (item.kind === 'rune') {
    const r = getRune(item.runeId);
    h.push(`<div class="tt-sub">${TIER_NAMES[r.tier]} 석판 · 순번 ${r.order} · ${r.nameEn} ${r.glyph}</div>`);
    if (r.lore) h.push(`<div class="tt-flavor">${r.lore}</div>`);
    h.push(`<div class="tt-sec">무기</div>`);
    for (const e of r.weapon) h.push(`<div class="tt-mod">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-sec">방어구 (모자·작업복·보조구·장갑)</div>`);
    for (const e of r.armor) h.push(`<div class="tt-mod">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-hint">각인 홈이 있는 일반 아이템에 끌어다 놓아 장착 (빼낼 수 없음)</div>`);
    return h.join('');
  }
  if (item.kind === 'consumable') {
    if (item.cid === 'identify_scroll') {
      h.push(`<div class="tt-sub">소모품</div><div class="tt-mod">미감정 레어 장비 하나를 바로 감정한다.</div>`);
      h.push(`<div class="tt-hint">미감정 아이템 위로 끌어다 놓아 사용</div>`);
    } else {
      h.push(`<div class="tt-sub">${item.tier}등급 봉인된 석관 · 가방 2×2</div><div class="tt-mod">베이스캠프의 <b>도박 › 봉인된 석관</b>에서 골드를 내고 연다.</div>`);
      h.push(`<div class="tt-hint">죽으면 잃는다 — 안전 주머니에 넣으면 지킬 수 있다</div>`);
    }
    return h.join('');
  }
  const b = getBase(item.baseId);
  const rarityName = item.runeword ? '고대 주문' : RARITY_NAMES[item.rarity];
  const q = getQuality(item.quality);
  const wt = b.weaponType ? WEAPON_TYPES[b.weaponType] : null;
  h.push(`<div class="tt-sub">${b.name} · ${wt ? `${wt.name}${wt.twoHanded ? ' (양손)' : ''}` : SLOT_NAMES[b.slot]} · ${rarityName}</div>`);
  const owned = ownedSkills(opts.equipment);
  if (item.mainSkill) {
    const ms = getSkill(item.mainSkill);
    h.push(`<div class="tt-main">${skillIconHtml(ms.id, 'lg')} 주력: <b>${ms.name}</b>${item.mainRerolls ? ` <span class="tt-range">(재굴림 ${item.mainRerolls})</span>` : ''}</div>`);
    h.push(`<div class="tt-main-desc">${describeSkill(item.mainSkill)}</div>`);
    if (ms.family && ms.family !== 'physical') h.push(`<div class="tt-fam" style="color:${FAMILY_COLORS[ms.family]}">${FAMILY_NAMES[ms.family]} 계열</div>`);
  }
  h.push(`<div class="tt-quality q-${q.id}">품질: ${q.name || '일반'}${q.statMul !== 1 ? ` (기본 스탯 ×${q.statMul})` : ''}${q.socketBonus ? ` · 최대 각인 홈 +${q.socketBonus}` : ''}</div>`);
  // 베이스 스탯 (품질 반영)
  const bs = Object.fromEntries(baseStats(item).map((s) => [s.stat, s.value]));
  if (b.slot === 'weapon') {
    h.push(`<div class="tt-base">피해: ${bs.minDamage} - ${bs.maxDamage}</div>`);
    h.push(`<div class="tt-base">초당 공격: ${bs.attackSpeed}</div>`);
  } else if (bs.armor !== undefined) h.push(`<div class="tt-base">방어도: ${bs.armor}</div>`);
  if (b.potionSlots) h.push(`<div class="tt-base">구급 상자 칸 ${b.potionSlots} <span class="tt-range">(주운 구급 상자를 보관 → ${keyLabelOf('potion')}로 사용)</span></div>`);
  for (const s of baseStats(item)) if (!['minDamage', 'maxDamage', 'attackSpeed', 'armor'].includes(s.stat)) h.push(`<div class="tt-base">${describeEffect(s)}</div>`);
  if (item.rarity === 'normal' && !item.runeword) h.push(`<div class="tt-base dim">최대 각인 홈 ${maxSocketsFor(item)}</div>`);
  if (item.unid) h.push(`<div class="tt-unid">미감정 — 옵션 숨김 (감정 전엔 기본 스탯만 적용)<br>탈출 후 감정되거나, 현장 감정 키트로 바로 감정</div>`);
  if (item.corrupted) h.push(`<div class="tt-corrupt">저주받음 — 대장간·재각인 불가</div>`);
  if (item.kind === 'equip' && item.bought) h.push(`<div class="tt-supply">보급관에게 산 물건 — 수집가 납품 불가</div>`);
  if (item.kind === 'equip' && item.supply) h.push(`<div class="tt-supply">보급품 — 가치 없음 · 판매·분해·납품·기증 불가<br><span class="hint">창고에 둘 수 없고, 탈출하면 장착 중이 아닌 보급품은 반납된다</span></div>`);
  for (const a of item.affixes) {
    const meta = AFFIX_META.get(a.affixId ?? '');
    h.push(linkedLine({ stat: a.stat, value: a.value, ...(meta ?? {}) }, owned, '') ?? `<div class="tt-mod">${describeEffect(a)}</div>`);
  }
  for (const sm of [item.skillMod, item.skillMod2]) {
    if (!sm) continue;
    const c = CARDS.find((x) => x.id === sm.card);
    const own = c ? owned.has(c.skill) : false;
    h.push(`<div class="tt-mod skillmod link ${own ? '' : 'off'}">${c ? skillIconHtml(c.skill, 'sm', !own) : '✦'} ${describeCard(sm.card, sm.stacks)} ${c ? (own ? '<span class="tt-own">보유 중</span>' : '<span class="tt-noown">미보유 — 3지선다에서 얻으면 적용</span>') : ''}</div>`);
  }
  if (item.uniqueId) {
    const u = getUnique(item.uniqueId);
    for (const e of u.effects) h.push(linkedLine(e, owned, 'unique') ?? `<div class="tt-mod unique">${describeEffect(e)}</div>`);
    h.push(`<div class="tt-flavor">"${escapeHtml(u.flavor)}"</div>`);
  }
  if (item.sockets > 0) {
    const slots: string[] = [];
    for (let i = 0; i < item.sockets; i++) {
      const r = item.socketed[i];
      slots.push(r ? `<span class="tt-sock full" title="${getRune(r).name}">${getRune(r).glyph}</span>` : `<span class="tt-sock"></span>`);
    }
    void slots;   // v0.13.0 홈은 맨 위 그림에 표시
    const table = b.slot === 'weapon' ? 'weapon' : 'armor';
    for (const r of item.socketed) for (const e of getRune(r)[table]) h.push(`<div class="tt-mod rune">${getRune(r).name}: ${describeEffect(e)}</div>`);
  }
  if (item.runeword) {
    const rw = getRuneword(item.runeword);
    h.push(`<div class="tt-rw">'${rw.runes.map((r) => getRune(r).name).join(' · ')}'</div>`);
    const perfect = isPerfectRuneword(item);
    rw.effects.forEach((e, i) => {
      const v = item.rwRolls?.[i] ?? e.value[0];
      const [lo, hi] = rollRange(item, i);
      const range = lo !== e.value[0] ? `${e.value[0]}~${hi}, 하한 ${lo}` : `${lo}~${hi}`;
      h.push(`<div class="tt-mod rw ${v >= hi ? 'max' : ''}">${describeEffect({ stat: e.stat, value: v })} <span class="tt-range">[${range}]</span></div>`);
    });
    if (perfect) h.push(`<div class="tt-perfect">✦ 완벽 ✦</div>`);
    // 주문 공명
    const eq = opts.equipment ?? run.equipment;
    const worn = new Set(Object.values(eq).map((x) => x?.runeword).filter(Boolean));
    for (const r of resonancesOf(rw.id)) {
      const other = r.runewords.find((x) => x !== rw.id)!;
      const active = worn.has(rw.id) && worn.has(other) && Object.values(eq).some((x) => x?.uid === item.uid);
      const known = profile.resonances.includes(r.id);
      const hint = profile.resonanceHints[r.id] ?? 0;
      if (active) h.push(`<div class="tt-res on">◈ 공명 활성: ${r.name} — ${r.description}</div>`);
      else if (known) h.push(`<div class="tt-res">◇ 공명: ${r.name} (+ ${getRuneword(other).name})</div>`);
      else if (hint > 0) h.push(`<div class="tt-res">◇ 미지의 공명이 있다…</div>`);
    }
  }
  // v0.12.0 요약: 이 장비가 강화·발동하는 스킬
  const links = itemSkillLinks(item).filter((l) => l.kind !== 'main');
  if (links.length) {
    const ids = [...new Set(links.map((l) => l.skill))];
    h.push(`<div class="tt-links">이 장비가 강화하는 스킬: ${ids.map((id) => `<span class="tt-link ${owned.has(id) || getSkill(id).kind === 'proc' ? 'on' : ''}">${skillIconHtml(id, 'sm', !owned.has(id) && getSkill(id).kind !== 'proc')} ${getSkill(id).name}</span>`).join(' ')}</div>`);
  }
  // v0.18.0 우클릭 행동 연결: 지금 장비의 우클릭 행동과 같으면 밝게 (발굴은 늘 쓸 수 있음)
  const rl = rcLinks(item);
  if (rl.length) {
    const eq0 = opts.equipment ?? run.equipment; const wpn = eq0.weapon;
    const cur = rcActionFor(eq0, weaponTypeOf(wpn), !!wpn && isTwoHanded(wpn));
    const acts = [...new Set(rl.map((l) => l.action))];
    h.push(`<div class="tt-links">이 장비가 강화하는 우클릭 행동: ${acts.map((a) => `<span class="tt-link ${a === cur || a === 'dig' ? 'on' : ''}">${RC_GLYPH[a]} ${RC_NAMES[a]}</span>`).join(' ')}</div>`);
  }
  if (opts.compare) {
    const eq = opts.equipment ?? run.equipment;
    const level = opts.level ?? run.level;
    const es = equipSlotFor(b.slot, eq);
    const cur = eq[es];
    if (cur?.uid !== item.uid) {
      const before = computeStats({ level, equipment: eq });
      const after = computeStats({ level, equipment: { ...eq, [es]: item } });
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
