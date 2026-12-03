// v0.11.0 튜토리얼: 메뉴·기능에 처음 들어갈 때 한 번. 스포트라이트(주변 어둡게 + 강조 테두리) + 2~4단계 카드.
// 본 기록은 profile.settings.tutorialsSeen. ESC = 건너뛰기(UI 스택). 원정 중에는 씬이 onOpen/onClose로 일시정지.
import data from '../data/tutorials.json';
import { persist, profile } from '../game/profile';
import { playSfx } from '../audio/sfx';
import { clear, el, toUi, uiRoot } from './dom';
import { uiStack } from './UiStack';

interface Step { target: string | null; text: string }
interface Tut { title: string; steps: Step[] }
export const TUTORIALS = data.tutorials as Record<string, Tut>;

let active: { id: string; close: () => void } | null = null;
const queue: { id: string; force: boolean }[] = [];
/** 씬이 걸어 두는 일시정지 훅 */
export const tutorialHooks: { onOpen: (() => void) | null; onClose: (() => void) | null } = { onOpen: null, onClose: null };

export const tutorialSeen = (id: string) => profile.settings.tutorialsSeen.includes(id);
export const tutorialActive = () => !!active;
export function resetTutorials() { profile.settings.tutorialsSeen = []; persist(); }

/** 처음이면 표시(이미 다른 튜토리얼이 떠 있으면 줄 세움). force: 다시 보기 */
/** 자동화(봇·입력 테스트·스크린샷)는 주소에 ?notut 를 붙여 튜토리얼을 끈다 (? 버튼 다시 보기는 그대로) */
const disabled = () => typeof location !== 'undefined' && /[?&]notut(?:&|$)/.test(location.search);
export function showTutorial(id: string, force = false): boolean {
  if (!force && disabled()) return false;
  if (!TUTORIALS[id] || (!force && tutorialSeen(id))) return false;
  if (active) { if (active.id !== id && !queue.some((q) => q.id === id)) queue.push({ id, force }); return true; }
  open(id);
  return true;
}
export function closeTutorial() { active?.close(); }
export function clearTutorialQueue() { queue.length = 0; active?.close(); }

function open(id: string) {
  const t = TUTORIALS[id];
  const o = el('div', 'tutorial', uiRoot());
  const spot = el('div', 'tut-spot', o);
  const card = el('div', 'tut-card', o);
  let i = 0; let dontShow = true;
  tutorialHooks.onOpen?.();
  const finish = (markSeen: boolean) => {
    if (markSeen && !tutorialSeen(id)) { profile.settings.tutorialsSeen.push(id); persist(); }
    window.removeEventListener('resize', place);
    o.remove(); uiStack.remove('tutorial'); active = null;
    tutorialHooks.onClose?.();
    const next = queue.shift();
    if (next) setTimeout(() => showTutorial(next.id, next.force), 150);
  };
  const place = () => {
    const step = t.steps[i];
    const target = step.target ? (document.querySelector(step.target) as HTMLElement | null) : null;
    const r = target?.getBoundingClientRect();
    if (target && r && r.width > 0) {
      const a = toUi(r.left, r.top), b = toUi(r.right, r.bottom);
      Object.assign(spot.style, { display: 'block', left: `${a.x - 6}px`, top: `${a.y - 6}px`, width: `${b.x - a.x + 12}px`, height: `${b.y - a.y + 12}px` });
      o.classList.remove('no-spot');
      // 카드는 대상 아래(공간이 없으면 위), 화면 안으로
      const below = b.y + 16 + 150 < 720;
      card.style.left = `${Math.max(16, Math.min(1280 - 400, (a.x + b.x) / 2 - 190))}px`;
      card.style.top = below ? `${b.y + 16}px` : `${Math.max(16, a.y - 16 - card.offsetHeight)}px`;
    } else {
      spot.style.display = 'none'; o.classList.add('no-spot');
      card.style.left = `${640 - 190}px`; card.style.top = '250px';
    }
  };
  const render = () => {
    clear(card);
    el('div', 'tut-title', card, `${t.title} <span class="hint">${i + 1}/${t.steps.length}</span>`);
    el('div', 'tut-text', card, t.steps[i].text);
    const row = el('div', 'tut-row', card);
    const last = i === t.steps.length - 1;
    if (last) {
      const lab = el('label', 'tut-check', row); const cb = el('input', '', lab); cb.type = 'checkbox'; cb.checked = dontShow;
      lab.append(' 다시 보지 않기'); cb.onchange = () => { dontShow = cb.checked; };
    } else { const skip = el('button', 'btn small', row, '건너뛰기'); skip.onclick = () => finish(true); }
    const nx = el('button', 'btn small go', row, last ? '알겠다' : '다음 ▶');
    nx.onclick = () => { playSfx('ui'); if (last) finish(dontShow); else { i++; render(); } };
    requestAnimationFrame(place);
  };
  active = { id, close: () => finish(true) };
  uiStack.push({ id: 'tutorial', close: () => finish(true) });
  window.addEventListener('resize', place);
  render();
}

/** 패널 제목 옆 ? 버튼 */
export function helpButton(parent: HTMLElement, id: string) {
  const b = el('span', 'tut-help', parent, '?');
  b.title = '이 화면 설명 다시 보기';
  b.onclick = (e) => { e.stopPropagation(); playSfx('ui'); showTutorial(id, true); };
  return b;
}
