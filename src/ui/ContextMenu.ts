// v0.11.0 우클릭 메뉴 · 확인 창 (DOM)
import { el, uiRoot } from './dom';
import { uiStack } from './UiStack';

export interface MenuItem { label: string; hint?: string; danger?: boolean; disabled?: string | null; action: () => void }
let open: HTMLDivElement | null = null;

export function closeMenu() { open?.remove(); open = null; uiStack.remove('context-menu'); window.removeEventListener('mousedown', outside, true); }
const outside = (e: MouseEvent) => { if (open && !open.contains(e.target as Node)) closeMenu(); };

/** UI 좌표(1280×720)에 메뉴를 띄운다 */
export function showMenu(x: number, y: number, title: string, items: MenuItem[]) {
  closeMenu();
  const m = el('div', 'ctx-menu', uiRoot());
  el('div', 'ctx-title', m, title);
  for (const it of items) {
    const r = el('div', `ctx-item ${it.danger ? 'danger' : ''} ${it.disabled ? 'off' : ''}`, m, `${it.label}${it.hint ? `<span class="hint">${it.hint}</span>` : ''}`);
    if (it.disabled) r.title = it.disabled;
    r.onclick = (e) => { e.stopPropagation(); if (it.disabled) return; closeMenu(); it.action(); };
  }
  m.style.left = `${Math.min(x, 1280 - 230)}px`; m.style.top = `${Math.min(y, 720 - 30 - items.length * 30)}px`;
  open = m;
  uiStack.push({ id: 'context-menu', close: closeMenu });
  setTimeout(() => window.addEventListener('mousedown', outside, true), 0);
}

/** 확인 창: 확인을 누르면 onYes */
export function confirmBox(title: string, html: string, yesLabel: string, onYes: () => void, danger = true) {
  const o = el('div', 'overlay confirm-box', uiRoot());
  const box = el('div', 'pause-box', o);
  el('h1', '', box, title);
  el('div', 'desc', box, html);
  const row = el('div', 'confirm-row', box);
  const close = () => { uiStack.remove('confirm'); o.remove(); };
  const y = el('button', `btn ${danger ? 'danger' : 'go'}`, row, yesLabel); y.onclick = () => { close(); onYes(); };
  const n = el('button', 'btn', row, '취소'); n.onclick = close;
  uiStack.push({ id: 'confirm', close });
  return o;
}
