// 베이스캠프 시설 패널: 보급관 · 수집가 · 후원 재단 의뢰 · 시설 · 도박(4종) · 박물관
import { getBase, getRune, HIDEOUT, RUNES, WEAPON_TYPES } from '../core/data';
import { itemColorKey, itemDisplayName, supplyBlock } from '../core/items';
import {
  buyStock, claimQuest, describeQuest, describeRequest, exhibit, FACILITIES, FACILITY_IDS, facilityLevel, facilityUpgradeCost,
  fulfillRequest, requestMatches, rerollQuest, sell, sellPrice, unexhibit, upgradeFacility, vendorLevel, type Reward,
} from '../core/hideout';
import {
  canCorrupt, chestOpenCost, corrupt, gamble, gamblerPrice, GAMBLE_NAMES, openChest, outcomeTable, pityOf, rollRuneDice,
  type GambleKind, type GambleResult, type GamblerPick,
} from '../core/gamble';
import { applyMilestones } from '../core/resonance';
import {
  appraiseRelic, blackMarketPrice, canDonate, donate, donationFame, finalAuthentic, MUSEUM, museumEffect, museumTier, nextStageCost, RELIC, revealed, sellRelic,
} from '../core/relic';
import { rng } from '../core/rng';
import type { ConsumableItem, EquipItem, Item, RuneTier, Slot, WeaponType } from '../core/types';
import { SLOT_NAMES } from '../core/types';
import { persist, profile } from '../game/profile';
import { playSfx } from '../audio/sfx';
import { RARITY_CSS } from '../view/textures';
import { iconUrlCached } from '../view/icons';
import { el, escapeHtml, toUi } from './dom';
import { itemTooltipHtml, tooltip } from './Tooltip';
import { toast } from './Notify';
import { jackpotFx } from './Jackpot';
import { showIdentify } from './Identify';
import { helpButton, showTutorial } from './Tutorial';
import { socketDotsHtml } from './SocketOverlay';
import { bulkCandidates, junkMatch, junkPrice, sellToCart, SALVAGE } from '../core/salvage';

export interface HideoutCtx {
  rerender: () => void;
  selected: () => EquipItem | null;
  select: (it: EquipItem | null) => void;
}

const p = () => profile;
const tip = (node: HTMLElement, item: Item) => {
  node.addEventListener('mouseenter', (e) => { const q = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml(item), q.x, q.y); });
  node.addEventListener('mousemove', (e) => { const q = toUi(e.clientX, e.clientY); tooltip.move(q.x, q.y); });
  node.addEventListener('mouseleave', () => tooltip.hide());
};
const itemChip = (parent: HTMLElement, item: Item) => {
  const c = el('div', 'hx-item', parent);
  const img = el('img', '', c); img.src = iconUrlCached(item);
  el('span', '', c, escapeHtml(itemDisplayName(item)) + socketDotsHtml(item)).style.color = RARITY_CSS[itemColorKey(item)];
  tip(c, item);
  return c;
};
const btn = (parent: HTMLElement, label: string, why: string | null, fn: () => void) => {
  const b = el('button', 'btn small', parent, label);
  b.disabled = !!why; if (why) b.title = why;
  b.onclick = fn;
  return b;
};
/** 창고·반입 장비에서 아이템 빼기 */
export function removeOwned(it: Item) {
  if (p().stash.remove(it.uid)) return true;
  for (const s of Object.keys(p().loadout) as Slot[]) if (p().loadout[s]?.uid === it.uid) { p().loadout[s] = null; return true; }
  return false;
}
const rewardText = (r: Reward) => [r.gold && `${r.gold} 골드`, r.crystals && `심연 파편 ${r.crystals}`, r.runes.length && r.runes.map((x) => `${getRune(x).name} 석판`).join(', '), r.fragments && `해독 노트 ${r.fragments}`, r.items.length && r.items.map((i) => itemDisplayName(i)).join(', ')].filter(Boolean).join(' · ');
const goldLine = (parent: HTMLElement) => el('div', 'smith-gold', parent, `은행 골드 <b>${p().gold}</b> · 심연 파편 <b style="color:#c8a0ff">${p().crystals}</b>`);

// ================= 보급관 =================
export function renderVendor(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  const lv = vendorLevel(p()); const rep = HIDEOUT.vendor.reputation;
  el('div', 'hx-sub', body, `평판 <b>${lv}</b>단계 · 누적 판매 ${p().vendor.soldGold}${rep[lv + 1] ? ` / 다음 ${rep[lv + 1]}` : ' (최고)'} <span class="hint">— 평판이 오르면 재고 품질 상승</span>`);
  el('div', 'town-sec', body, '재고 <span class="hint">(탈출할 때마다 갱신)</span>');
  const list = el('div', 'hx-list', body);
  if (!p().vendor.stock.length) el('div', 'hint', list, '재고가 없다. 탈출하고 돌아오면 채워진다.');
  p().vendor.stock.forEach((e, i) => {
    const row = el('div', 'hx-row', list);
    itemChip(row, e.item);
    btn(row, `${e.price} 골드`, p().gold < e.price ? '골드 부족' : null, () => {
      const r = buyStock(p(), i);
      if (!r.ok) { toast(r.reason); return; }
      persist(); playSfx('gold'); toast(`구매: ${itemDisplayName(r.item)}`); ctx.rerender();
    });
  });
  // v0.11.0 고물상 수레: 탈출 N회마다, 특정 부위·등급을 웃돈 주고 매입
  const cart = p().junkCart;
  if (cart && cart.offers.some((o) => o.left > 0)) {
    el('div', 'town-sec junk-sec', body, `고물상 수레 <span class="hint">— 판매가 ×${SALVAGE.junkCart.premium}로 매입 (잠긴 것 제외)</span>`);
    cart.offers.forEach((o, oi) => {
      if (o.left <= 0) return;
      const card = el('div', 'hx-card', body);
      el('div', 'hx-title', card, `${({ normal: '일반', magic: '마법', rare: '레어' })[o.rarity]} ${SLOT_NAMES[o.slot]} · 남은 ${o.left}개`);
      const row = el('div', 'hx-row', card);
      const cands = p().stash.items().filter((x) => junkMatch(o, x)).slice(0, 4) as EquipItem[];
      if (!cands.length) el('div', 'hint', row, '창고에 맞는 장비가 없다');
      for (const it of cands) {
        itemChip(row, it);
        btn(row, `${junkPrice(it)} 골드`, null, () => { const g = sellToCart(p(), oi, it); if (g !== null) { persist(); playSfx('gold'); toast(`고물상 수레에 판매 +${g} 골드`); ctx.rerender(); } });
      }
    });
  }
  el('div', 'town-sec', body, `판매 <span class="hint">(창고·반입 장비에서 클릭해 선택, 또는 아이템 우클릭 › 판매 · 추정 가치의 ${HIDEOUT.vendor.sellPct}%)</span>`);
  const it = ctx.selected();
  const row = el('div', 'hx-row', body);
  if (!it) el('div', 'hint', row, '선택한 아이템 없음');
  else {
    itemChip(row, it);
    btn(row, `판매 ${sellPrice(it)} 골드`, supplyBlock(it, 'sell'), () => {
      if (!removeOwned(it)) return;
      const g = sell(p(), it); ctx.select(null); persist(); playSfx('gold'); toast(`판매 +${g} 골드`); ctx.rerender();
    });
  }
}

// ================= 수집가 =================
export function renderCollector(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  el('div', 'hx-sub', body, '귀환할 때마다 요청이 2건으로 채워진다. 납품하면 큰 보상.');
  if (!p().collector.length) el('div', 'hint', body, '지금은 요청이 없다.');
  p().collector.forEach((r, i) => {
    const card = el('div', 'hx-card', body);
    el('div', 'hx-title', card, describeRequest(r));
    const spec = (r.type === 'bulk' ? SALVAGE.bulk.reward : HIDEOUT.collector.types.find((t) => t.type === r.type)!.reward) as Record<string, number | number[]>;
    el('div', 'hint', card, `보상: ${Object.entries(spec).map(([k, v]) => `${({ gold: '골드', crystals: '심연 파편', runes: '중급 석판', socketBase: '최대 각인 홈 우수 베이스', scrap: '고철' } as Record<string, string>)[k] ?? k} ${Array.isArray(v) ? `${v[0]}~${v[1]}` : v}`).join(' · ')}`);
    if (r.type === 'bulk') {
      const c = bulkCandidates(p(), r);
      const row = el('div', 'hx-row', card);
      for (const it of c) itemChip(row, it);
      btn(row, `자동 납품 (${c.length}/${r.count})`, c.length < r.count ? '창고에 맞는 장비가 부족합니다 (잠긴 것 제외)' : null, () => {
        const res = fulfillRequest(p(), i, rng);
        if (!res.ok) { toast(res.reason); return; }
        persist(); playSfx('runeword'); toast(`납품 완료 — ${rewardText(res.reward)}`, 3500); ctx.rerender();
      });
      return;
    }
    const match = r.type === 'runes' ? null : (p().stash.items().find((x) => x.kind === 'equip' && !x.locked && requestMatches(r, x)) as EquipItem | undefined);
    const can = r.type === 'runes' ? (p().runeStorage[r.rune] ?? 0) >= r.count : !!match;
    const row = el('div', 'hx-row', card);
    if (match) itemChip(row, match);
    btn(row, '납품', can ? null : '창고에 맞는 물건이 없습니다', () => {
      if (match) p().stash.remove(match.uid);
      const res = fulfillRequest(p(), i, rng, match ?? undefined);
      if (!res.ok) { if (match) p().stash.add(match); toast(res.reason); return; }
      persist(); playSfx('runeword'); toast(`납품 완료 — ${rewardText(res.reward)}`, 3500); ctx.rerender();
    });
  });
}

// ================= 후원 재단 의뢰 =================
export function renderQuests(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  el('div', 'hx-sub', body, `의뢰 3개 동시 진행 · 완료하면 보상 받고 새 의뢰 · 방문당 교체 ${HIDEOUT.quests.rerollsPerVisit}회 (남은 ${HIDEOUT.quests.rerollsPerVisit - p().questRerollUsed})`);
  p().quests.forEach((q, i) => {
    const card = el('div', `hx-card ${q.done ? 'done' : ''}`, body);
    el('div', 'hx-title', card, `${q.done ? '✔ ' : ''}${describeQuest(q)}`);
    const spec = HIDEOUT.quests.types.find((t) => t.type === q.type)!.reward;
    el('div', 'hint', card, `보상: ${Object.entries(spec).map(([k, v]) => `${({ gold: '골드', crystals: '심연 파편', runes: '중급 석판', fragments: '해독 노트' } as Record<string, string>)[k] ?? k} ${v}`).join(' · ')}`);
    const row = el('div', 'hx-row', card);
    if (q.done) btn(row, '보상 받기', null, () => {
      const r = claimQuest(p(), i, rng);
      if (!r.ok) return;
      for (let k = 0; k < r.reward.fragments; k++) p().fragments++;
      persist(); playSfx('runeword'); toast(`의뢰 완료 — ${rewardText(r.reward)}`, 3500); ctx.rerender();
    });
    else btn(row, '교체', p().questRerollUsed >= HIDEOUT.quests.rerollsPerVisit ? '이번 방문의 교체를 이미 썼습니다' : null, () => { if (rerollQuest(p(), i, rng)) { persist(); playSfx('ui'); ctx.rerender(); } });
  });
}

// ================= 시설 =================
export function renderFacilities(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  el('div', 'hx-sub', body, '시설은 경제·편의·드랍 품질만 올린다 (캐릭터 능력치는 오르지 않는다). 심연 파편은 지하 2층 이상 보스, 지하 3층 이상 정예가 드랍.');
  for (const id of FACILITY_IDS) {
    const f = FACILITIES[id]; const lv = facilityLevel(p(), id); const cost = facilityUpgradeCost(p(), id);
    const card = el('div', 'hx-card', body);
    el('div', 'hx-title', card, `${f.name} <span class="hx-lv">${'★'.repeat(lv)}${'☆'.repeat(3 - lv)}</span>`);
    el('div', 'hint', card, `현재: ${f.desc[lv] || '기본'}${cost ? ` → 다음: <b>${f.desc[lv + 1]}</b>` : ''}`);
    const row = el('div', 'hx-row', card);
    if (cost) btn(row, `업그레이드 — ${cost.gold} 골드 + 결정 ${cost.crystals}`, p().gold < cost.gold ? '골드 부족' : p().crystals < cost.crystals ? '심연 파편 부족' : null, () => {
      const r = upgradeFacility(p(), id);
      if (!r.ok) { toast(r.reason); return; }
      applyMilestones(p()); persist(); playSfx('runeword'); toast(`${f.name} ${facilityLevel(p(), id)}단계`); ctx.rerender();
    });
    else el('div', 'hint', row, '최고 단계');
  }
}

// ================= 도박 =================
let gambleTab: GambleKind = 'sealedChest';
let diceTier: RuneTier = 'lesser';
let diceTray: string[] = [];

function oddsTable(parent: HTMLElement, kind: GambleKind, tier = 1) {
  const misses = p().pity[kind] ?? 0; const pity = pityOf(kind, p());
  const t = outcomeTable(kind, misses, p(), tier);
  const names: Record<string, string> = {
    gold_s: '골드 (소)', gold_m: '골드 (중)', gold_l: '골드 (대)', magic: '마법 장비', rare: '레어 장비 (미감정)', rare2: '레어 장비 2개', runes: '석판', crystals: '심연 파편',
    jackpot: '★ 잭팟', unique: '★ 유니크', elite_max: '★ 정교 + 최대 각인 홈', plus1: '+1 순번', plus2: '+2 순번', plus3: '+3 순번', plus5: '★ +5 순번', fail: '꽝 (하급 석판 1개)',
    nothing: '무변화', reroll: '옵션 전체 재굴림', destroy: '파괴',
  };
  const box = el('div', 'odds', parent);
  for (const x of t) el('div', `odds-row ${x.o.jackpot ? 'jp' : ''} ${x.o.id === 'destroy' ? 'bad' : ''}`, box, `<span>${names[x.o.id] ?? x.o.id}${kind === 'corruption' && x.o.jackpot ? ' (각인 홈 +1 초과 / 주력 스킬 강화 옵션)' : ''}</span><b>${x.pct.toFixed(1)}%</b>`);
  const bar = el('div', 'pity', parent);
  const fill = Math.min(1, misses / pity.start);
  bar.innerHTML = `<span>천장 ${misses}/${pity.start}${misses >= pity.start ? ' — <b style="color:#ffd84a">잭팟 확률 상승 중</b>' : ''}</span><div class="pity-bar"><div style="width:${fill * 100}%"></div></div>`;
  if (kind === 'sealedChest') {
    const jb = el('div', 'hint', parent);
    jb.textContent = '잭팟 내용: 유니크 45% · 상급 석판 30% · 심연 파편 다발 25%';
  }
}
function afterGamble(res: GambleResult, ctx: HideoutCtx, title: string) {
  persist();
  if (res.jackpot) jackpotFx('잭팟!', res.text);
  else playSfx('runeword');
  const eq = res.items.filter((x): x is EquipItem => x.kind === 'equip');
  const stored = eq.filter((x) => p().stash.add(x));
  for (const x of eq) if (!stored.includes(x)) { p().gold += Math.round(sellPrice(x)); toast(`창고가 가득 차 ${itemDisplayName(x)}을(를) 팔았다`); }
  persist();
  if (stored.length) window.setTimeout(() => showIdentify(stored, () => ctx.rerender(), title), res.jackpot ? 900 : 200);
  else { toast(`${title}: ${res.text}`, 3000); ctx.rerender(); }
}

export function renderGamble(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  const tabs = el('div', 'town-tabs', body);
  for (const k of ['sealedChest', 'gambler', 'runeDice', 'corruption'] as GambleKind[]) {
    const t = el('div', `town-tab ${gambleTab === k ? 'on' : ''}`, tabs, GAMBLE_NAMES[k]);
    t.onclick = () => { gambleTab = k; playSfx('ui'); ctx.rerender(); };
  }
  const page = el('div', 'gamble-page', body);
  helpButton(tabs, `gamble_${gambleTab}`);
  setTimeout(() => showTutorial(`gamble_${gambleTab}`), 0);
  if (gambleTab === 'sealedChest') {
    const chests = p().stash.items().filter((x): x is ConsumableItem => x.kind === 'consumable' && x.cid === 'sealed_chest');
    el('div', 'hx-sub', page, '판 중에 주운 봉인된 석관을 골드를 내고 연다. 석관은 가방 2×2 — 죽으면 잃는다 (안전 주머니에 넣으면 지킨다).');
    if (!chests.length) el('div', 'hint', page, '창고에 봉인된 석관이 없다.');
    for (const c of chests.slice(0, 4)) {
      const row = el('div', 'hx-row', page);
      itemChip(row, c);
      const cost = chestOpenCost(c.tier ?? 1);
      btn(row, `열기 — ${cost} 골드`, p().gold < cost ? '골드 부족' : null, () => {
        const r = openChest(p(), c, rng);
        if (!r.ok) { toast(r.reason); return; }
        p().stash.remove(c.uid);
        afterGamble(r, ctx, '봉인된 석관');
      });
    }
    oddsTable(page, 'sealedChest', chests[0]?.tier ?? 1);
  } else if (gambleTab === 'gambler') {
    el('div', 'hx-sub', page, '부위·무기 종류를 골라 미감정 장비를 산다. 가격은 부위와 최고 도달 층 기록에 따라 오른다.');
    const grid = el('div', 'gambler-grid', page);
    const picks: [string, GamblerPick][] = [
      ...(Object.keys(WEAPON_TYPES) as WeaponType[]).map((w) => [WEAPON_TYPES[w].name, { weaponType: w }] as [string, GamblerPick]),
      ...(['helm', 'armor', 'shield', 'gloves'] as const).map((s) => [SLOT_NAMES[s], { slot: s }] as [string, GamblerPick]),
    ];
    for (const [name, pick] of picks) {
      const price = gamblerPrice(p(), pick);
      btn(grid, `${name}<br><span class="hint">${price} 골드</span>`, p().gold < price ? '골드 부족' : null, () => {
        const r = gamble(p(), pick, rng);
        if (!r.ok) { toast(r.reason); return; }
        afterGamble(r, ctx, '암시장 상인');
      });
    }
    oddsTable(page, 'gambler');
  } else if (gambleTab === 'runeDice') {
    el('div', 'hx-sub', page, '같은 등급 석판 3개를 걸고 굴린다. 결과 = 셋 중 가장 높은 순번 + 점프 (최대 24번).');
    const tiers = el('div', 'hx-row', page);
    for (const t of ['lesser', 'middle', 'greater'] as RuneTier[]) btn(tiers, { lesser: '하급', middle: '중급', greater: '상급' }[t], null, () => { diceTier = t; diceTray = []; ctx.rerender(); }).classList.toggle('on', diceTier === t);
    const store = el('div', 'rune-store small', page);
    for (const r of RUNES.filter((x) => x.tier === diceTier)) {
      const have = (p().runeStorage[r.id] ?? 0) - diceTray.filter((x) => x === r.id).length;
      const cell = el('div', `rune-cell ${have > 0 ? '' : 'empty'}`, store, `<div class="g">${r.glyph}</div><div class="nm">${r.name}</div><div class="cnt">×${have}</div>`);
      cell.onclick = () => { if (have > 0 && diceTray.length < 3) { diceTray.push(r.id); playSfx('ui'); ctx.rerender(); } };
    }
    const tray = el('div', 'hx-row', page);
    el('span', '', tray, `걸 석판: ${diceTray.map((x) => `${getRune(x).glyph} ${getRune(x).name}`).join(', ') || '없음'} (${diceTray.length}/3)`);
    btn(tray, '비우기', null, () => { diceTray = []; ctx.rerender(); });
    btn(tray, '굴리기', diceTray.length === 3 ? null : '석판 3개를 고르세요', () => {
      const r = rollRuneDice(p(), diceTray, rng);
      diceTray = [];
      if (!r.ok) { toast(r.reason); return; }
      afterGamble(r, ctx, '석판 맞추기');
    });
    oddsTable(page, 'runeDice');
  } else {
    el('div', 'hx-sub', page, '가진 장비 하나를 저주를 새긴다. <b style="color:#ff6060">20% 확률로 파괴</b>. 저주받은 장비는 대장간·재각인 불가. (창고·반입 장비에서 클릭해 선택)');
    const it = ctx.selected();
    const row = el('div', 'hx-row', page);
    if (!it) el('div', 'hint', row, '선택한 장비 없음');
    else {
      itemChip(row, it);
      const why = canCorrupt(it);
      btn(row, '저주 각인하기', why, () => {
        const r = corrupt(p(), it, rng);
        if (!r.ok) { toast(r.reason); return; }
        if (r.destroyed) { removeOwned(it); ctx.select(null); }
        persist();
        if (r.jackpot) jackpotFx('저주 각인 잭팟!', r.text);
        else { playSfx(r.destroyed ? 'monsterDie' : 'runeword'); toast(`저주 각인: ${r.text}`, 3000); }
        ctx.rerender();
      });
    }
    oddsTable(page, 'corruption');
  }
}

// ================= 감정사 (진품 감정) =================
export function renderAppraiser(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  el('div', 'hx-sub', body, '판 중에 주운 <b>미확인 유물</b>을 단계별로 감정한다. 단계마다 <b>암시장에 지금 팔기</b>가 가능하다 — 매입가는 지금까지 드러난 정보로 정해진다.');
  const relics = p().stash.items().filter((x): x is ConsumableItem => x.kind === 'consumable' && x.cid === 'relic');
  if (!relics.length) el('div', 'hint', body, '창고에 미확인 유물이 없다. 유물은 깊은 층일수록 자주, 좋은 것이 나온다. 죽으면 잃는다 — 안전 주머니에 넣으면 지킨다.');
  for (const it of relics.slice(0, 5)) {
    const card = el('div', 'hx-card', body);
    const rv = revealed(it);
    const row0 = el('div', 'hx-row', card); itemChip(row0, it);
    const steps = ['연대 측정', '세부 감정', '최종 감정'];
    el('div', 'relic-steps', card, steps.map((t, k) => `<span class="${rv.stage > k ? 'done' : rv.stage === k ? 'now' : ''}">${k + 1}. ${t}</span>`).join(' → '));
    if (rv.gradeOdds && rv.stage < 2) {
      const bars = el('div', 'relic-bars', card);
      for (const [g, v] of Object.entries(rv.gradeOdds)) bars.innerHTML += `<div><span>${RELIC.gradeNames[g as keyof typeof RELIC.gradeNames]}</span><div class="rb"><div style="width:${v * 100}%"></div></div><b>${Math.round(v * 100)}%</b></div>`;
    }
    if (rv.authenticChance !== null && rv.stage < 3) el('div', 'relic-auth', card, `진품일 확률 <b>${Math.round(rv.authenticChance * 100)}%</b>`);
    const row = el('div', 'hx-row', card);
    const cost = nextStageCost(it);
    if (cost !== null) btn(row, `${steps[rv.stage]} — ${cost} 골드`, p().gold < cost ? '골드 부족' : null, () => {
      const r = appraiseRelic(p(), it, rng);
      if (!r.ok) { toast(r.reason); return; }
      persist();
      if (r.jackpot) jackpotFx('전설 유물!', typeof r.reward === 'string' ? `${getRune(r.reward).name} 석판` : r.reward && 'name' in r.reward ? (r.reward as EquipItem).name : '');
      else { playSfx(finalAuthentic(it) ? 'dropRare' : 'ui'); toast(r.text, 2600); }
      ctx.rerender();
    });
    btn(row, `암시장에 팔기 ${blackMarketPrice(it)} 골드`, null, () => {
      p().stash.remove(it.uid); const g = sellRelic(p(), it); persist(); playSfx('gold'); toast(`암시장 매각 +${g} 골드`); ctx.rerender();
    });
    if (finalAuthentic(it)) btn(row, `박물관에 기증 (명성 +${donationFame(it)})`, null, () => {
      p().stash.remove(it.uid); const d = donate(p(), it, itemDisplayName(it)); persist(); playSfx('runeword');
      toast(`기증 완료 — 명성 +${d.fame}${d.tierUp ? ` · 박물관이 「${MUSEUM.tierNames[museumTier(p())]}」(으)로 성장했다!` : ''}`, 3200); ctx.rerender();
    });
  }
  el('div', 'town-sec', body, '감정 확률 <span class="hint">(모두 공개)</span>');
  const t = el('div', 'odds', body);
  for (const [g, a] of Object.entries(RELIC.authenticByGrade)) el('div', 'odds-row', t, `<span>${RELIC.gradeNames[g as keyof typeof RELIC.gradeNames]}: 진품 · 진품 중 전설</span><b>${Math.round(a * 100)}% · ${Math.round(RELIC.jackpotIfAuthentic[g as keyof typeof RELIC.jackpotIfAuthentic] * 100)}%</b>`);
  el('div', 'pity', body, `천장 ${p().pity.relic ?? 0}/${RELIC.pity.start} — 진품이 연속으로 전설이 아니면 전설 확률이 오른다`);
}

// ================= 박물관 =================
export function renderMuseum(body: HTMLElement, ctx: HideoutCtx) {
  const tier = museumTier(p()); const next = MUSEUM.tiers[tier + 1];
  el('div', 'museum-fame', body, `명성 <b>${p().museum.fame}</b> · 「${MUSEUM.tierNames[tier]}」${next ? ` <span class="hint">다음 단계 ${next}</span>` : ''}`);
  el('div', 'hx-sub', body, `현재 효과: 후원 재단 의뢰 골드 ×${museumEffect(p(), 'questRewardMul')} · 보급관 재고 +${museumEffect(p(), 'vendorDepthBonus')}층 · 전시 ${museumEffect(p(), 'displaySlots')}칸 <span class="hint">(능력치는 오르지 않는다)</span>`);
  const sel = ctx.selected();
  const row = el('div', 'hx-row', body);
  if (sel) {
    itemChip(row, sel);
    btn(row, `기증 (명성 +${donationFame(sel)}) — 돌려받을 수 없다`, canDonate(sel), () => {
      if (!removeOwned(sel)) return;
      const d = donate(p(), sel, itemDisplayName(sel)); ctx.select(null); persist(); playSfx('runeword');
      toast(`기증 완료 — 명성 +${d.fame}${d.tierUp ? ' · 박물관 단계 상승!' : ''}`, 3000); ctx.rerender();
    });
    btn(row, '전시하기 (돌려받기 가능)', p().gallery.length >= museumEffect(p(), 'displaySlots') ? '전시 칸이 가득 찼습니다' : null, () => {
      if (!removeOwned(sel)) return;
      if (!exhibit(p(), sel)) { p().stash.add(sel); return; }
      ctx.select(null); persist(); playSfx('ui'); ctx.rerender();
    });
  } else el('div', 'hint', row, '창고·반입 장비에서 장비를 클릭해 선택하면 기증하거나 전시할 수 있다. 진품 유물은 감정사에서 기증한다.');
  el('div', 'town-sec', body, `전시 <span class="hint">(${p().gallery.length}/${museumEffect(p(), 'displaySlots')} — 전시 중엔 반입 불가)</span>`);
  const slots = el('div', 'gallery', body);
  p().gallery.forEach((it, i) => {
    const s2 = el('div', 'gal-slot full', slots);
    const img = el('img', '', s2); img.src = iconUrlCached(it);
    el('div', 'gal-name', s2, escapeHtml(itemDisplayName(it))).style.color = RARITY_CSS[itemColorKey(it)];
    tip(s2, it);
    btn(s2, '돌려받기', null, () => { if (unexhibit(p(), i)) { persist(); ctx.rerender(); } else toast('창고에 공간이 없습니다'); });
  });
  if (p().museum.donations.length) {
    el('div', 'town-sec', body, `기증품 <span class="hint">(${p().museum.donations.length}점)</span>`);
    const log = el('div', 'jp-log', body);
    for (const d of p().museum.donations.slice(0, 8)) el('div', 'jp-row don', log, `${escapeHtml(d.name)} <span class="hint">명성 +${d.fame}</span>`);
  }
  el('div', 'town-sec', body, '원정 기록');
  const r = p().records; const st = p().stats;
  const board = el('div', 'stats-box', body);
  board.innerHTML = [
    ['최고 도달 층', `지하 ${st.maxDepth}층`], ['최고 가치 탈출', `${r.bestExtractValue} 골드`], ['대제사장 처치', st.bossKills], ['탈출 / 사망', `${st.extracts} / ${st.deaths}`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const log = el('div', 'jp-log', body);
  if (!r.jackpots.length) el('div', 'hint', log, '아직 잭팟 기록이 없다.');
  for (const j of r.jackpots) el('div', 'jp-row', log, `★ ${escapeHtml(j.text)} <span class="hint">${new Date(j.at).toLocaleDateString()}</span>`);
}
