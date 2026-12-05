// 전체 화면 선택 오버레이: 레벨업 스킬 선택 · 탈출 밧줄(탈출/더 깊이)
import { getRune, getSkill } from '../core/data';
import { RARITY_NAMES } from '../core/items';
import type { HaulSummary } from '../core/extraction';
import { RARITY_CSS } from '../view/textures';
import { choiceInfo, type Choice, type ChoiceCategory } from '../core/progression';
import { cardCount, describeSkill, FAMILY_COLORS, FAMILY_NAMES, type CardStacks } from '../core/skills';
/** v0.16.0 계열 꼬리표 */
const familyTag = (f?: string) => (f && f !== 'physical' ? ` · <span class="fam" style="color:${FAMILY_COLORS[f]}">${FAMILY_NAMES[f]}</span>` : '');
import { clear, el, uiRoot } from './dom';
import { skillGlyph } from './Hud';
import { uiStack } from './UiStack';

function overlay(cls = '') {
  return el('div', `overlay ${cls}`, uiRoot());
}

/** 전투 중 연타로 선택지가 바로 눌리는 것을 막는다.
 *  - 뜬 직후 ARM_MS 동안은 입력 무시(카드가 흐리게 표시)
 *  - 클릭은 '선택지가 활성화된 뒤에 새로 누른' 버튼만 인정(이미 누르고 있던 버튼을 떼는 것은 무시)
 *  - 숫자키는 키 반복(누르고 있기) 무시 */
const ARM_MS = 900;
function guardChoices(o: HTMLElement) {
  let armed = false;
  let downOn: Node | null = null;
  o.classList.add('arming');
  const bar = el('div', 'arm-bar', o);
  bar.style.animationDuration = `${ARM_MS}ms`;
  const t = window.setTimeout(() => { armed = true; o.classList.remove('arming'); bar.remove(); }, ARM_MS);
  o.addEventListener('pointerdown', (e) => { downOn = armed ? (e.target as Node) : null; }, true);
  const isArmed = () => armed && o.isConnected;
  return {
    isArmed,
    dispose: () => window.clearTimeout(t),
    /** 카드 클릭 바인딩. 디버그/봇용으로 card.__pick 도 노출 */
    bind(card: HTMLElement, fn: () => void) {
      card.addEventListener('click', () => {
        if (!isArmed() || !downOn || !card.contains(downOn)) return;
        fn();
      });
      (card as unknown as { __pick: () => void }).__pick = () => { if (o.isConnected) fn(); };
    },
  };
}

const TAG_NAMES = { melee: '근접', ranged: '원거리(활)', common: '공용' } as const;
const CAT_NAMES: Record<ChoiceCategory, string> = { mainCard: '주력 강화', ownedCard: '스킬 강화', newSkill: '새 스킬', passive: '패시브' };

export interface LevelUpOpts {
  cards: CardStacks;
  slots: (string | null)[];
  refreshesLeft: number;
  onRefresh: () => Choice[] | null;          // 새로고침 (남은 횟수가 없으면 null)
  onPick: (c: Choice, replaceSlot?: number) => void;
  /** v0.12.0 지금 장비가 강화하는 스킬 (장비 시너지 배지) */
  synergy?: Set<string>;
}

/** 레벨업 3지선다. 새로고침 · 슬롯 교체(교체할 슬롯 고르기) 포함. 0.9초 잠금 규칙 동일 */
export function showLevelUp(level: number, first: Choice[], opts: LevelUpOpts) {
  const o = overlay('levelup');
  el('h1', '', o, `레벨 ${level}`);
  const sub = el('div', 'hint', o, '하나를 선택하세요');
  sub.style.marginBottom = '14px';
  const row = el('div', 'choice-row', o);
  const foot = el('div', 'lv-foot', o);
  let g = guardChoices(o);
  let refreshes = opts.refreshesLeft;
  let choices = first;
  let onKey: (e: KeyboardEvent) => void = () => {};
  const cleanup = () => { g.dispose(); window.removeEventListener('keydown', onKey); o.remove(); };

  const renderChoices = () => {
    clear(row); clear(foot);
    sub.textContent = '하나를 선택하세요';
    choices.forEach((c, i) => {
      const { skillId, card } = choiceInfo(c);
      const def = getSkill(skillId);
      const el2 = el('div', `choice cat-${c.type} ${card?.kind === 'variant' ? 'variant' : ''}`, row);
      el2.dataset.skill = skillId;
      const icon = el('div', 'icon', el2, skillGlyph(skillId));
      icon.style.background = `radial-gradient(circle at 50% 35%, ${def.color ?? '#888'}, #1a1418 85%)`;
      el('div', 'cat', el2, CAT_NAMES[c.type] + (c.type === 'newSkill' && c.replace ? ' · 슬롯 교체' : ''));
      if (opts.synergy?.has(skillId)) el('div', 'synergy-badge', el2, '⚙ 장비 시너지');
      el('div', 'title', el2, card ? `${def.name}` : def.name);
      if (card) {
        el('div', 'card-name', el2, card.kind === 'variant' ? `◆ ${card.name} <span class="hint">(변형 · 택1)</span>` : `${card.name} <span class="hint">${(opts.cards[card.id] ?? 0) + 1}/${card.max ?? 3}</span>`);
        el('div', 'desc', el2, card.text);
      } else {
        el('div', 'tag', el2, `${def.kind === 'passive' ? '패시브' : '액티브'} · ${TAG_NAMES[def.tag]}${familyTag(def.family)}`);
        el('div', 'desc', el2, describeSkill(skillId, opts.cards));
        if (def.kind === 'active') el('div', 'hint', el2, `기력 ${def.mana} · 재사용 ${def.cooldown}s`);
      }
      el('div', 'hint', el2, `[${i + 1}]`);
      g.bind(el2, () => pick(c));
    });
    const rb = el('button', 'btn small refresh', foot, `↻ 새로고침 (남은 ${refreshes})`);
    rb.disabled = refreshes <= 0;
    g.bind(rb, () => {
      if (refreshes <= 0) return;
      const next = opts.onRefresh();
      if (!next) return;
      refreshes--; choices = next;
      g.dispose(); g = guardChoices(o); renderChoices();
    });
  };
  const pick = (c: Choice) => {
    if (c.type === 'newSkill' && c.replace) return renderReplace(c);
    cleanup(); opts.onPick(c);
  };
  /** 슬롯 교체: 교체할 슬롯 선택 (교체된 스킬의 카드는 사라진다) */
  const renderReplace = (c: Choice) => {
    clear(row); clear(foot);
    sub.innerHTML = `<b>${getSkill((c as { skillId: string }).skillId).name}</b>을(를) 넣을 슬롯을 고르세요 — <span style="color:#ff8080">교체된 스킬과 그 강화 카드는 사라집니다</span>`;
    opts.slots.forEach((id, i) => {
      if (!id) return;
      const def = getSkill(id);
      const n = cardCount(id, opts.cards);
      const b = el('div', 'choice small slot-pick', row);
      const icon = el('div', 'icon', b, skillGlyph(id));
      icon.style.background = `radial-gradient(circle at 50% 35%, ${def.color ?? '#888'}, #1a1418 85%)`;
      el('div', 'title', b, def.name);
      el('div', 'tag', b, `슬롯 ${i + 1} · 카드 ${n}장`);
      g.bind(b, () => { cleanup(); opts.onPick(c, i); });
    });
    const back = el('button', 'btn small', foot, '← 다른 카드 고르기');
    g.bind(back, () => renderChoices());
  };
  onKey = (e: KeyboardEvent) => {
    if (e.repeat || !g.isArmed()) return;
    const i = Number(e.key) - 1; if (choices[i] && row.querySelector('.slot-pick') === null) pick(choices[i]);
  };
  window.addEventListener('keydown', onKey);
  renderChoices();
  return o;
}

/** v0.17.0 포탈·출구 확인창 정보 */
export interface GateInfo {
  depth: number;
  /** 탈출: 가방 요약 */
  summary?: HaulSummary;
  /** 더 깊이: 다음 층 */
  next?: { depth: number; monsterMul: number; unlockText: string };
  /** 바닥에 남은 아이템 (희귀 이상 rare개) */
  left: { n: number; rare: number };
  /** 구역 출구: 열지 않은 드문 파괴 오브젝트 · 남은 정예 · 탐험률 · 다음 구역 이름 */
  zone?: { rareObjects: number; elites: number; explored: number; nextName: string; boss: boolean };
  /** 구역 출구: '희귀 이상 남았을 때만 묻기' 체크 상태 */
  onlyRare?: boolean;
}
export type GateMode = 'extract' | 'deeper' | 'zone';

/**
 * v0.17.0 포탈·출구 확인창 (탈출 밧줄 / 심연의 균열 / 구역 출구). 닫을 수 있다: ESC·[머무른다] = 취소.
 * UI 스택에 'gate'로 등록. 빠른 연타 오작동을 막는 0.9초 잠금은 레벨업과 같다.
 */
export function showGateConfirm(mode: GateMode, info: GateInfo, onGo: () => void, onStay: () => void, onOnlyRare?: (v: boolean) => void) {
  const o = overlay(`return-stone gate gate-${mode}`);
  const TITLE = { extract: '탈출 밧줄 — 지상으로', deeper: `심연의 균열 — 지하 ${info.next?.depth ?? info.depth + 1}층`, zone: info.zone?.boss ? '보스방 — 저주받은 대제사장' : `▼ 지하 ${info.depth}층 다음 구역` };
  el('h1', '', o, TITLE[mode]);
  const SUB = {
    extract: `지하 ${info.depth}층의 저주받은 대제사장이 쓰러졌다. 지금 올라가면 가진 것을 전부 가져간다.`,
    deeper: '더 내려가면 보상이 커지지만, 죽으면 반입 장비까지 잃는다.',
    zone: `${info.zone?.nextName ?? '다음 구역'}(으)로 내려간다 — <b>이 구역으로는 돌아올 수 없다</b>`,
  };
  el('div', 'hint', o, SUB[mode]).style.marginBottom = '14px';
  const row = el('div', 'choice-row', o);
  const g = guardChoices(o);
  let done = false;
  const close = () => { if (done) return; done = true; g.dispose(); uiStack.remove('gate'); o.remove(); };
  const card = el('div', 'choice wide gate-card', row);
  const icon = el('div', 'icon', card, mode === 'extract' ? '⌂' : mode === 'deeper' ? '✦' : '▼');
  icon.style.color = mode === 'extract' ? '#ffc070' : mode === 'deeper' ? '#c090ff' : '#9fd0ff';
  const lines: string[] = [];
  if (mode === 'extract' && info.summary) {
    const s = info.summary;
    const order = ['runeword', 'unique', 'rare', 'magic', 'normal'];
    const counts = order.filter((k) => s.byRarity[k]).map((k) => `<span style="color:${RARITY_CSS[k as keyof typeof RARITY_CSS]}">${RARITY_NAMES[k]} ${s.byRarity[k]}</span>`).join(' · ') || '<span class="hint">장비 없음</span>';
    const runes = s.runes.length ? s.runes.map((r) => `<span class="rune-chip">${getRune(r).glyph}</span>`).join('') : '<span class="hint">없음</span>';
    lines.push(`가방·장비·석판·골드를 <b>전부</b> 창고로 가져간다.`, `장비: ${counts}`, `석판: ${runes}`, `이번 판 골드: <b style="color:#e8d070">${s.gold}</b>`, `추정 가치: <b style="color:#e8d070">${s.value} 골드</b>`);
  } else if (mode === 'deeper' && info.next) {
    lines.push(`몬스터 체력·피해 <b>×${info.next.monsterMul.toFixed(1)}</b>`, `새 보상: ${info.next.unlockText}`, `<span style="color:#ff6a6a">죽으면 반입 장비까지 전부 잃는다 — 안전 주머니만 남는다</span>`);
  } else if (mode === 'zone' && info.zone) {
    const z = info.zone;
    lines.push(`열지 않은 드문 오브젝트: <b>${z.rareObjects}</b>`, `처치하지 않은 정예: <b>${z.elites}</b>`, `탐험률: <b>${z.explored}%</b>`);
  }
  // 바닥에 남은 아이템 경고 (모든 모드)
  const warn = info.left.n > 0
    ? `<div class="gate-left ${info.left.rare ? 'rare' : ''}">⚠ 바닥에 남은 아이템 <b>${info.left.n}개</b>${info.left.rare ? ` (희귀 이상 <b>${info.left.rare}개</b>)` : ''}</div>`
    : '<div class="gate-left none">바닥에 남은 아이템 없음</div>';
  el('div', 'desc', card, lines.join('<br>') + warn);
  const foot = el('div', 'gate-row', o);
  const go = el('button', 'btn go gate-go', foot, mode === 'extract' ? '탈출한다' : '내려간다');
  const stay = el('button', 'btn gate-stay', foot, '머무른다 (Esc)');
  g.bind(go, () => { close(); onGo(); });
  g.bind(stay, () => { close(); onStay(); });
  // 머무르기는 잠금 없이 바로 (실수로 연 창을 빨리 닫을 수 있게)
  stay.addEventListener('click', () => { if (!done) { close(); onStay(); } });
  if (mode === 'zone' && onOnlyRare) {
    const lab = el('label', 'gate-check', o);
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!info.onlyRare;
    cb.onchange = () => onOnlyRare(cb.checked);
    lab.prepend(cb); lab.append(' 희귀 이상 아이템이 남아 있을 때만 묻기 (설정 › 구역 이동 확인)');
  }
  uiStack.push({ id: 'gate', close: () => { close(); onStay(); }, el: o });
  return { el: o, close };
}
