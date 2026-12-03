// 감정 연출: 미감정 장비가 카드처럼 한 장씩 뒤집히며 옵션 공개. 좋은 결과는 강한 연출.
import { appraise } from '../core/gamble';
import { identifyQuality } from '../core/items';
import type { EquipItem } from '../core/types';
import { persist, profile } from '../game/profile';
import { playSfx } from '../audio/sfx';
import { el, uiRoot } from './dom';
import { itemTooltipHtml } from './Tooltip';
import { jackpotFx } from './Jackpot';
import { uiStack } from './UiStack';

export function showIdentify(items: EquipItem[], onDone: () => void, title = '감정') {
  const o = el('div', 'overlay identify', uiRoot());
  el('h1', '', o, title);
  el('div', 'hint', o, `${items.length}점 — 카드를 한 장씩 뒤집는다`).style.marginBottom = '12px';
  const row = el('div', 'id-row', o);
  const cards = items.map((it) => {
    const c = el('div', 'id-card', row);
    const inner = el('div', 'id-inner', c);
    el('div', 'id-back', inner, `<div class="id-q">?</div><div>${it.name}</div>`);
    const front = el('div', 'id-front', inner);
    return { it, c, front };
  });
  const btn = el('button', 'btn', o, '건너뛰기 ▶▶');
  btn.style.marginTop = '16px';
  let i = 0; let finished = false;
  const flip = () => {
    if (i >= cards.length) return finish();
    const { it, c, front } = cards[i++];
    appraise(profile, it);
    const q = identifyQuality(it);
    front.innerHTML = itemTooltipHtml(it);
    c.classList.add('flipped', `q-${q}`);
    if (q === 'great') { playSfx('jackpot'); jackpotFx('감정 대성공!', it.name); }
    else playSfx(q === 'good' ? 'dropRare' : 'drop');
    timer = window.setTimeout(flip, q === 'great' ? 1500 : 750);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    for (; i < cards.length; i++) { const { it, c, front } = cards[i]; appraise(profile, it); front.innerHTML = itemTooltipHtml(it); c.classList.add('flipped', `q-${identifyQuality(it)}`); }
    persist();
    btn.textContent = '베이스캠프로 ▶';
    btn.onclick = close;
    // ESC 한 번 더: 닫기
    uiStack.push({ id: 'identify', close, el: o });
  };
  const close = () => { uiStack.remove('identify'); o.remove(); onDone(); };
  btn.onclick = finish;
  // 연출 중 ESC: 연출을 건너뛰고 결과 표시
  uiStack.push({ id: 'identify', close: finish, el: o });
  let timer = window.setTimeout(flip, 600);
  return o;
}
