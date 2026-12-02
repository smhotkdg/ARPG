// 은신처 시설 패널: 잡화상 · 수집가 · 의뢰 게시판 · 시설 · 도박(4종) · 전시실
import { getBase, getRune, HIDEOUT, RUNES, WEAPON_TYPES } from '../core/data';
import { itemColorKey, itemDisplayName } from '../core/items';
import {
  buyStock, claimQuest, describeQuest, describeRequest, exhibit, FACILITIES, FACILITY_IDS, facilityLevel, facilityUpgradeCost,
  fulfillRequest, requestMatches, rerollQuest, sell, sellPrice, unexhibit, upgradeFacility, vendorLevel, type Reward,
} from '../core/hideout';
import {
  canCorrupt, chestOpenCost, corrupt, gamble, gamblerPrice, GAMBLE_NAMES, openChest, outcomeTable, pityOf, rollRuneDice,
  type GambleKind, type GambleResult, type GamblerPick,
} from '../core/gamble';
import { applyMilestones } from '../core/resonance';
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
  el('span', '', c, escapeHtml(itemDisplayName(item))).style.color = RARITY_CSS[itemColorKey(item)];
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
const rewardText = (r: Reward) => [r.gold && `${r.gold} 골드`, r.crystals && `심층 결정 ${r.crystals}`, r.runes.length && r.runes.map((x) => `${getRune(x).name} 룬`).join(', '), r.fragments && `고문서 조각 ${r.fragments}`, r.items.length && r.items.map((i) => itemDisplayName(i)).join(', ')].filter(Boolean).join(' · ');
const goldLine = (parent: HTMLElement) => el('div', 'smith-gold', parent, `은행 골드 <b>${p().gold}</b> · 심층 결정 <b style="color:#c8a0ff">${p().crystals}</b>`);

// ================= 잡화상 =================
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
  el('div', 'town-sec', body, `판매 <span class="hint">(창고·반입 장비에서 클릭해 선택 · 추정 가치의 ${HIDEOUT.vendor.sellPct}%)</span>`);
  const it = ctx.selected();
  const row = el('div', 'hx-row', body);
  if (!it) el('div', 'hint', row, '선택한 아이템 없음');
  else {
    itemChip(row, it);
    btn(row, `판매 ${sellPrice(it)} 골드`, null, () => {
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
    const spec = HIDEOUT.collector.types.find((t) => t.type === r.type)!.reward;
    el('div', 'hint', card, `보상: ${Object.entries(spec).map(([k, v]) => `${({ gold: '골드', crystals: '심층 결정', runes: '중급 룬', socketBase: '최대 소켓 우수 베이스' } as Record<string, string>)[k] ?? k} ${Array.isArray(v) ? `${v[0]}~${v[1]}` : v}`).join(' · ')}`);
    const match = r.type === 'runes' ? null : (p().stash.items().find((x) => x.kind === 'equip' && requestMatches(r, x)) as EquipItem | undefined);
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

// ================= 의뢰 게시판 =================
export function renderQuests(body: HTMLElement, ctx: HideoutCtx) {
  goldLine(body);
  el('div', 'hx-sub', body, `의뢰 3개 동시 진행 · 완료하면 보상 받고 새 의뢰 · 방문당 교체 ${HIDEOUT.quests.rerollsPerVisit}회 (남은 ${HIDEOUT.quests.rerollsPerVisit - p().questRerollUsed})`);
  p().quests.forEach((q, i) => {
    const card = el('div', `hx-card ${q.done ? 'done' : ''}`, body);
    el('div', 'hx-title', card, `${q.done ? '✔ ' : ''}${describeQuest(q)}`);
    const spec = HIDEOUT.quests.types.find((t) => t.type === q.type)!.reward;
    el('div', 'hint', card, `보상: ${Object.entries(spec).map(([k, v]) => `${({ gold: '골드', crystals: '심층 결정', runes: '중급 룬', fragments: '고문서 조각' } as Record<string, string>)[k] ?? k} ${v}`).join(' · ')}`);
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
  el('div', 'hx-sub', body, '시설은 경제·편의·드랍 품질만 올린다 (캐릭터 능력치는 오르지 않는다). 심층 결정은 깊이 2 이상 보스, 깊이 3 이상 정예가 드랍.');
  for (const id of FACILITY_IDS) {
    const f = FACILITIES[id]; const lv = facilityLevel(p(), id); const cost = facilityUpgradeCost(p(), id);
    const card = el('div', 'hx-card', body);
    el('div', 'hx-title', card, `${f.name} <span class="hx-lv">${'★'.repeat(lv)}${'☆'.repeat(3 - lv)}</span>`);
    el('div', 'hint', card, `현재: ${f.desc[lv] || '기본'}${cost ? ` → 다음: <b>${f.desc[lv + 1]}</b>` : ''}`);
    const row = el('div', 'hx-row', card);
    if (cost) btn(row, `업그레이드 — ${cost.gold} 골드 + 결정 ${cost.crystals}`, p().gold < cost.gold ? '골드 부족' : p().crystals < cost.crystals ? '심층 결정 부족' : null, () => {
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
    gold_s: '골드 (소)', gold_m: '골드 (중)', gold_l: '골드 (대)', magic: '마법 장비', rare: '레어 장비 (미감정)', rare2: '레어 장비 2개', runes: '룬', crystals: '심층 결정',
    jackpot: '★ 잭팟', unique: '★ 유니크', elite_max: '★ 정교 + 최대 소켓', plus1: '+1 순번', plus2: '+2 순번', plus3: '+3 순번', plus5: '★ +5 순번', fail: '꽝 (하급 룬 1개)',
    nothing: '무변화', reroll: '옵션 전체 재굴림', destroy: '파괴',
  };
  const box = el('div', 'odds', parent);
  for (const x of t) el('div', `odds-row ${x.o.jackpot ? 'jp' : ''} ${x.o.id === 'destroy' ? 'bad' : ''}`, box, `<span>${names[x.o.id] ?? x.o.id}${kind === 'corruption' && x.o.jackpot ? ' (소켓 +1 초과 / 주력 스킬 강화 옵션)' : ''}</span><b>${x.pct.toFixed(1)}%</b>`);
  const bar = el('div', 'pity', parent);
  const fill = Math.min(1, misses / pity.start);
  bar.innerHTML = `<span>천장 ${misses}/${pity.start}${misses >= pity.start ? ' — <b style="color:#ffd84a">잭팟 확률 상승 중</b>' : ''}</span><div class="pity-bar"><div style="width:${fill * 100}%"></div></div>`;
  if (kind === 'sealedChest') {
    const jb = el('div', 'hint', parent);
    jb.textContent = '잭팟 내용: 유니크 45% · 상급 룬 30% · 심층 결정 다발 25%';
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
  if (gambleTab === 'sealedChest') {
    const chests = p().stash.items().filter((x): x is ConsumableItem => x.kind === 'consumable' && x.cid === 'sealed_chest');
    el('div', 'hx-sub', page, '판 중에 주운 봉인 상자를 골드를 내고 연다. 상자는 가방 2×2 — 죽으면 잃는다 (안전 주머니에 넣으면 지킨다).');
    if (!chests.length) el('div', 'hint', page, '창고에 봉인 상자가 없다.');
    for (const c of chests.slice(0, 4)) {
      const row = el('div', 'hx-row', page);
      itemChip(row, c);
      const cost = chestOpenCost(c.tier ?? 1);
      btn(row, `열기 — ${cost} 골드`, p().gold < cost ? '골드 부족' : null, () => {
        const r = openChest(p(), c, rng);
        if (!r.ok) { toast(r.reason); return; }
        p().stash.remove(c.uid);
        afterGamble(r, ctx, '봉인 상자');
      });
    }
    oddsTable(page, 'sealedChest', chests[0]?.tier ?? 1);
  } else if (gambleTab === 'gambler') {
    el('div', 'hx-sub', page, '부위·무기 종류를 골라 미감정 장비를 산다. 가격은 부위와 최고 깊이 기록에 따라 오른다.');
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
        afterGamble(r, ctx, '도박상');
      });
    }
    oddsTable(page, 'gambler');
  } else if (gambleTab === 'runeDice') {
    el('div', 'hx-sub', page, '같은 등급 룬 3개를 걸고 굴린다. 결과 = 셋 중 가장 높은 순번 + 점프 (최대 24번).');
    const tiers = el('div', 'hx-row', page);
    for (const t of ['lesser', 'middle', 'greater'] as RuneTier[]) btn(tiers, { lesser: '하급', middle: '중급', greater: '상급' }[t], null, () => { diceTier = t; diceTray = []; ctx.rerender(); }).classList.toggle('on', diceTier === t);
    const store = el('div', 'rune-store small', page);
    for (const r of RUNES.filter((x) => x.tier === diceTier)) {
      const have = (p().runeStorage[r.id] ?? 0) - diceTray.filter((x) => x === r.id).length;
      const cell = el('div', `rune-cell ${have > 0 ? '' : 'empty'}`, store, `<div class="g">${r.glyph}</div><div class="nm">${r.name}</div><div class="cnt">×${have}</div>`);
      cell.onclick = () => { if (have > 0 && diceTray.length < 3) { diceTray.push(r.id); playSfx('ui'); ctx.rerender(); } };
    }
    const tray = el('div', 'hx-row', page);
    el('span', '', tray, `걸 룬: ${diceTray.map((x) => `${getRune(x).glyph} ${getRune(x).name}`).join(', ') || '없음'} (${diceTray.length}/3)`);
    btn(tray, '비우기', null, () => { diceTray = []; ctx.rerender(); });
    btn(tray, '굴리기', diceTray.length === 3 ? null : '룬 3개를 고르세요', () => {
      const r = rollRuneDice(p(), diceTray, rng);
      diceTray = [];
      if (!r.ok) { toast(r.reason); return; }
      afterGamble(r, ctx, '룬 주사위');
    });
    oddsTable(page, 'runeDice');
  } else {
    el('div', 'hx-sub', page, '가진 장비 하나를 타락시킨다. <b style="color:#ff6060">20% 확률로 파괴</b>. 타락한 장비는 대장간·재타락 불가. (창고·반입 장비에서 클릭해 선택)');
    const it = ctx.selected();
    const row = el('div', 'hx-row', page);
    if (!it) el('div', 'hint', row, '선택한 장비 없음');
    else {
      itemChip(row, it);
      const why = canCorrupt(it);
      btn(row, '타락시키기', why, () => {
        const r = corrupt(p(), it, rng);
        if (!r.ok) { toast(r.reason); return; }
        if (r.destroyed) { removeOwned(it); ctx.select(null); }
        persist();
        if (r.jackpot) jackpotFx('타락 잭팟!', r.text);
        else { playSfx(r.destroyed ? 'monsterDie' : 'runeword'); toast(`타락: ${r.text}`, 3000); }
        ctx.rerender();
      });
    }
    oddsTable(page, 'corruption');
  }
}

// ================= 전시실 =================
export function renderGallery(body: HTMLElement, ctx: HideoutCtx) {
  el('div', 'hx-sub', body, `장비 ${HIDEOUT.gallery.slots}점 진열 (진열 중엔 반입 불가). 창고·반입 장비에서 클릭해 선택 후 진열.`);
  const slots = el('div', 'gallery', body);
  for (let i = 0; i < HIDEOUT.gallery.slots; i++) {
    const it = p().gallery[i];
    const s = el('div', `gal-slot ${it ? 'full' : ''}`, slots);
    if (!it) { el('div', 'hint', s, '빈 진열대'); continue; }
    const img = el('img', '', s); img.src = iconUrlCached(it);
    el('div', 'gal-name', s, escapeHtml(itemDisplayName(it))).style.color = RARITY_CSS[itemColorKey(it)];
    tip(s, it);
    btn(s, '돌려받기', null, () => { if (unexhibit(p(), i)) { persist(); ctx.rerender(); } else toast('창고에 공간이 없습니다'); });
  }
  const sel = ctx.selected();
  if (sel) {
    const row = el('div', 'hx-row', body);
    itemChip(row, sel);
    btn(row, '진열하기', p().gallery.length >= HIDEOUT.gallery.slots ? '진열대가 가득 찼습니다' : null, () => {
      if (!removeOwned(sel)) return;
      if (!exhibit(p(), sel)) { p().stash.add(sel); return; }
      ctx.select(null); persist(); playSfx('ui'); ctx.rerender();
    });
  }
  el('div', 'town-sec', body, '기록판');
  const r = p().records; const st = p().stats;
  const board = el('div', 'stats-box', body);
  board.innerHTML = [
    ['최고 깊이', st.maxDepth], ['최고 가치 탈출', `${r.bestExtractValue} 골드`], ['보스 처치', st.bossKills], ['탈출 / 사망', `${st.extracts} / ${st.deaths}`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  el('div', 'town-sec', body, `잭팟 기록 <span class="hint">(최근 ${HIDEOUT.gallery.jackpotLog}개)</span>`);
  const log = el('div', 'jp-log', body);
  if (!r.jackpots.length) el('div', 'hint', log, '아직 잭팟이 없다.');
  for (const j of r.jackpots) el('div', 'jp-row', log, `★ ${escapeHtml(j.text)} <span class="hint">${new Date(j.at).toLocaleDateString()}</span>`);
  void getBase;
}
