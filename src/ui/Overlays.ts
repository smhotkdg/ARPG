// 전체 화면 선택 오버레이: 레벨업 스킬 선택 · 귀환석(탈출/더 깊이)
import { getRune, getSkill } from '../core/data';
import { RARITY_NAMES } from '../core/items';
import type { HaulSummary } from '../core/extraction';
import { RARITY_CSS } from '../view/textures';
import type { SkillChoice } from '../core/progression';
import { describeSkill } from '../core/skills';
import { el, uiRoot } from './dom';
import { SKILL_COLOR, SKILL_GLYPH } from './Hud';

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

export function showLevelUp(level: number, choices: SkillChoice[], onPick: (id: string) => void) {
  const o = overlay('levelup');
  el('h1', '', o, `레벨 ${level}`);
  el('div', 'hint', o, '스킬 하나를 선택하세요 (가진 스킬은 강화 +1)').style.marginBottom = '16px';
  const row = el('div', 'choice-row', o);
  const g = guardChoices(o);
  choices.forEach((c, i) => {
    const def = getSkill(c.skillId);
    const card = el('div', 'choice', row);
    const icon = el('div', 'icon', card, SKILL_GLYPH[c.skillId] ?? '?');
    icon.style.background = `radial-gradient(circle at 50% 35%, ${SKILL_COLOR[c.skillId]}, #1a1418 85%)`;
    el('div', 'title', card, def.name);
    el('div', 'tag', card, `${def.type === 'passive' ? '패시브' : '액티브'} · ${c.isUpgrade ? `강화 → ${c.nextRank}단계` : '새 스킬'}`);
    el('div', 'desc', card, describeSkill(c.skillId, c.nextRank));
    if (def.type === 'active') el('div', 'hint', card, `마나 ${def.mana} · 재사용 ${def.cooldown}s`);
    el('div', 'hint', card, `[${i + 1}]`);
    g.bind(card, () => { cleanup(); onPick(c.skillId); });
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || !g.isArmed()) return;
    const i = Number(e.key) - 1; if (choices[i]) { cleanup(); onPick(choices[i].skillId); }
  };
  window.addEventListener('keydown', onKey);
  const cleanup = () => { g.dispose(); window.removeEventListener('keydown', onKey); o.remove(); };
  return o;
}

export interface ExtractChoiceInfo {
  depth: number;
  summary: HaulSummary;
  next: { depth: number; monsterMul: number; unlockText: string };
}

/** 보스 처치 후: 탈출 / 더 깊이 */
export function showExtractChoice(info: ExtractChoiceInfo, onExtract: () => void, onDeeper: () => void) {
  const o = overlay('return-stone');
  el('h1', '', o, '귀환석');
  el('div', 'hint', o, `깊이 ${info.depth}의 무덤 군주가 쓰러졌다. 나갈 것인가, 더 내려갈 것인가.`).style.marginBottom = '16px';
  const row = el('div', 'choice-row', o);
  const g = guardChoices(o);
  const s = info.summary;
  const a = el('div', 'choice wide', row);
  el('div', 'icon', a, '⌂').style.color = '#9fd0ff';
  el('div', 'title', a, '탈출');
  const order = ['runeword', 'unique', 'rare', 'magic', 'normal'];
  const counts = order.filter((k) => s.byRarity[k]).map((k) => `<span style="color:${RARITY_CSS[k as keyof typeof RARITY_CSS]}">${RARITY_NAMES[k]} ${s.byRarity[k]}</span>`).join(' · ') || '<span class="hint">장비 없음</span>';
  const runes = s.runes.length ? s.runes.map((r) => `<span class="rune-chip">${getRune(r).glyph}</span>`).join('') : '<span class="hint">없음</span>';
  el('div', 'desc', a, `가방·장비·룬·골드를 <b>전부</b> 창고로 가져간다.<br><br>장비: ${counts}<br>룬: ${runes}<br>이번 판 골드: <b style="color:#e8d070">${s.gold}</b><br>추정 가치: <b style="color:#e8d070">${s.value} 골드</b>`);
  g.bind(a, () => { o.remove(); onExtract(); });
  const b = el('div', 'choice wide', row);
  el('div', 'icon', b, '⚔').style.color = '#ff9a70';
  el('div', 'title', b, `더 깊이 — 깊이 ${info.next.depth}`);
  el('div', 'desc', b, `몬스터 체력·피해 <b>×${info.next.monsterMul.toFixed(1)}</b><br>새 보상: ${info.next.unlockText}<br><br><span style="color:#ff6a6a">죽으면 반입 장비까지 전부 잃는다 — 안전 주머니만 남는다</span>`);
  g.bind(b, () => { o.remove(); onDeeper(); });
  return o;
}
