// 전체 화면 선택 오버레이: 레벨업 스킬 선택 · 귀환석 · 사망 시 룬 건지기
import { getRune, getSkill } from '../core/data';
import type { SkillChoice } from '../core/progression';
import { describeSkill } from '../core/skills';
import { el, uiRoot } from './dom';
import { SKILL_COLOR, SKILL_GLYPH } from './Hud';

function overlay(cls = '') {
  return el('div', `overlay ${cls}`, uiRoot());
}

export function showLevelUp(level: number, choices: SkillChoice[], onPick: (id: string) => void) {
  const o = overlay('levelup');
  el('h1', '', o, `레벨 ${level}`);
  el('div', 'hint', o, '스킬 하나를 선택하세요 (가진 스킬은 강화 +1)').style.marginBottom = '16px';
  const row = el('div', 'choice-row', o);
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
    card.onclick = () => { cleanup(); onPick(c.skillId); };
  });
  const onKey = (e: KeyboardEvent) => { const i = Number(e.key) - 1; if (choices[i]) { cleanup(); onPick(choices[i].skillId); } };
  window.addEventListener('keydown', onKey);
  const cleanup = () => { window.removeEventListener('keydown', onKey); o.remove(); };
  return o;
}

export function showReturnStone(tier: number, onReturn: () => void, onContinue: () => void) {
  const o = overlay('return-stone');
  el('h1', '', o, '귀환석');
  el('div', 'hint', o, '무덤 군주가 쓰러졌다. 귀환석이 빛난다.').style.marginBottom = '16px';
  const row = el('div', 'choice-row', o);
  const a = el('div', 'choice', row);
  el('div', 'icon', a, '⌂').style.color = '#9fd0ff';
  el('div', 'title', a, '귀환');
  el('div', 'desc', a, '이번 판에 주운 룬을 <b>전부</b> 룬 창고로 가져간다.<br><br>(소켓에 박은 룬은 소모)');
  a.onclick = () => { o.remove(); onReturn(); };
  const b = el('div', 'choice', row);
  el('div', 'icon', b, '⚔').style.color = '#ff9a70';
  el('div', 'title', b, '계속');
  el('div', 'desc', b, `1막 강화판 ${tier + 1}단계로 다시 진행.<br><br>몬스터 체력·피해 +40%<br>드랍 등급 확률 상향<br><span style="color:#ff8a8a">죽으면 룬 1개만 건진다</span>`);
  b.onclick = () => { o.remove(); onContinue(); };
  return o;
}

export function showDeath(runes: { uid: number; runeId: string }[], onPick: (uid: number | null) => void) {
  const o = overlay('death');
  const h = el('h1', '', o, '사망');
  h.style.color = '#ff4a4a';
  if (!runes.length) {
    el('div', 'hint', o, '건질 룬이 없다.').style.marginBottom = '16px';
    const btn = el('button', 'btn', o, '결과 보기');
    btn.onclick = () => { o.remove(); onPick(null); };
    return o;
  }
  el('div', 'hint', o, '이번 판의 룬 중 <b style="color:#ffb050">1개</b>만 건질 수 있다.').style.marginBottom = '16px';
  const row = el('div', 'choice-row rune-pick', o);
  for (const r of runes) {
    const def = getRune(r.runeId);
    const c = el('div', 'choice small', row);
    el('div', 'icon rune-glyph', c, def.glyph);
    el('div', 'title', c, def.name);
    el('div', 'tag', c, `순번 ${def.order}`);
    c.onclick = () => { o.remove(); onPick(r.uid); };
  }
  return o;
}
