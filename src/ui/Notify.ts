// 화면 중앙 상단 배너/토스트
import { el, uiRoot } from './dom';

export function banner(big: string, small = '', ms = 2600, color?: string) {
  const b = el('div', 'banner', uiRoot());
  const t = el('div', 'big', b, big);
  if (color) t.style.color = color;
  if (small) el('div', 'small', b, small);
  b.animate([{ opacity: 0, transform: 'translate(-50%, 10px) scale(.9)' }, { opacity: 1, transform: 'translate(-50%, 0) scale(1)' }], { duration: 260, easing: 'ease-out' });
  for (const old of document.querySelectorAll('.banner')) if (old !== b) old.remove();
  setTimeout(() => {
    b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500 }).onfinish = () => b.remove();
  }, ms);
}

let toastStack = 0;
export function toast(text: string, ms = 2200) {
  const t = el('div', 'toast', uiRoot(), text);
  t.style.top = `${560 - toastStack * 28}px`;
  toastStack++;
  setTimeout(() => {
    t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400 }).onfinish = () => { t.remove(); toastStack = Math.max(0, toastStack - 1); };
  }, ms);
}
