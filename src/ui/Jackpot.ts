// 잭팟 연출: 금색 섬광 + 화면 흔들림 + 큰 글씨 + playSfx('jackpot')
import { playSfx } from '../audio/sfx';
import { el, uiRoot } from './dom';

export function jackpotFx(title: string, sub = '') {
  playSfx('jackpot');
  const root = uiRoot();
  const flash = el('div', 'jp-flash', root);
  const text = el('div', 'jp-text', root, `<div class="jp-big">${title}</div>${sub ? `<div class="jp-sub">${sub}</div>` : ''}`);
  root.classList.remove('jp-shake'); void root.offsetWidth; root.classList.add('jp-shake');
  window.setTimeout(() => { flash.remove(); }, 700);
  window.setTimeout(() => { text.remove(); root.classList.remove('jp-shake'); }, 2200);
}
