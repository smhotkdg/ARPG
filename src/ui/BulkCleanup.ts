// v0.11.0 일괄 정리: 조건 선택 → 대상 미리보기(제외 N개와 이유) → 판매/분해
import { bulkApply, bulkTargets, formatMaterials, salvagePreview, MATERIAL_IDS, type BulkFilter, type MaterialId } from '../core/salvage';
import { sellPrice } from '../core/hideout';
import { itemColorKey, itemDisplayName } from '../core/items';
import { getRune } from '../core/data';
import { rng } from '../core/rng';
import { persist, profile } from '../game/profile';
import { playSfx } from '../audio/sfx';
import { RARITY_CSS } from '../view/textures';
import { iconUrlCached } from '../view/icons';
import { clear, el, escapeHtml, uiRoot } from './dom';
import { toast } from './Notify';
import { uiStack } from './UiStack';
import { helpButton, showTutorial } from './Tutorial';

let filter: BulkFilter = { maxRarity: 'magic', maxQuality: 'any', unrelatedOnly: false, noSocketsOnly: false };
let mode: 'sell' | 'salvage' = 'salvage';

export function openBulkCleanup(onDone: () => void) {
  const o = el('div', 'overlay bulk-cleanup', uiRoot());
  const box = el('div', 'pause-box bulk-box', o);
  const close = () => { uiStack.remove('bulk'); o.remove(); onDone(); };
  uiStack.push({ id: 'bulk', close });
  const render = () => {
    clear(box);
    helpButton(el('h1', '', box, '일괄 정리'), 'cleanup');
    const opts = el('div', 'settings', box);
    const row = (label: string, choices: [string, () => boolean, () => void][]) => {
      const r = el('div', 'set-row', opts); el('div', 'set-label', r, label); const g = el('div', 'set-opts', r);
      for (const [n, on, fn] of choices) { const b = el('button', `btn small ${on() ? 'on' : ''}`, g, n); b.onclick = () => { fn(); playSfx('ui'); render(); }; }
    };
    row('등급', [['일반만', () => filter.maxRarity === 'normal', () => { filter.maxRarity = 'normal'; }], ['마법 이하', () => filter.maxRarity === 'magic', () => { filter.maxRarity = 'magic'; }], ['레어 이하', () => filter.maxRarity === 'rare', () => { filter.maxRarity = 'rare'; }]]);
    row('품질', [['조잡만', () => filter.maxQuality === 'crude', () => { filter.maxQuality = 'crude'; }], ['일반 이하', () => filter.maxQuality === 'normal', () => { filter.maxQuality = 'normal'; }], ['전부', () => filter.maxQuality === 'any', () => { filter.maxQuality = 'any'; }]]);
    row('지금 빌드와 관련 없는 것만', [['예', () => filter.unrelatedOnly, () => { filter.unrelatedOnly = true; }], ['아니오', () => !filter.unrelatedOnly, () => { filter.unrelatedOnly = false; }]]);
    row('각인 홈 없는 것만', [['예', () => filter.noSocketsOnly, () => { filter.noSocketsOnly = true; }], ['아니오', () => !filter.noSocketsOnly, () => { filter.noSocketsOnly = false; }]]);
    row('처리 방식', [['분해', () => mode === 'salvage', () => { mode = 'salvage'; }], ['판매', () => mode === 'sell', () => { mode = 'sell'; }]]);
    const { targets, excluded } = bulkTargets(profile, filter);
    const exText = Object.entries(excluded).map(([k, v]) => `${k} ${v}`).join(', ');
    el('div', 'town-sec', box, `대상 ${targets.length}개${exText ? ` <span class="hint">· 제외 ${Object.values(excluded).reduce((a, b) => a + (b ?? 0), 0)}개 (${exText})</span>` : ''} <span class="hint">· 반입 장비·박물관 진열품은 대상이 아님</span>`);
    const list = el('div', 'bulk-list', box);
    let gold = 0; const mats: Record<MaterialId, [number, number]> = { scrap: [0, 0], parts: [0, 0], essence: [0, 0] }; let runes = 0;
    for (const it of targets) {
      const r = el('div', 'hx-item', list);
      const img = el('img', '', r); img.src = iconUrlCached(it);
      el('span', '', r, escapeHtml(itemDisplayName(it))).style.color = RARITY_CSS[itemColorKey(it)];
      gold += sellPrice(it);
      const pv = salvagePreview(it); if (pv) { for (const m of MATERIAL_IDS) { const x = pv.mats[m]; if (x) { mats[m][0] += x[0]; mats[m][1] += x[1]; } } runes += pv.runes; }
    }
    if (!targets.length) el('div', 'hint', list, '조건에 맞는 장비가 없다.');
    const sum = mode === 'sell' ? `판매 합계 <b style="color:#e8d070">${gold} 골드</b>`
      : `분해 결과 ${MATERIAL_IDS.filter((m) => mats[m][1]).map((m) => `${({ scrap: '고철', parts: '정제 부품', essence: '고대 정수' })[m]} ${mats[m][0]}~${mats[m][1]}`).join(' · ') || '없음'}${runes ? ` · 석판 ${runes}개 회수` : ''}`;
    el('div', 'desc', box, sum);
    const btns = el('div', 'confirm-row', box);
    const go = el('button', `btn ${mode === 'sell' ? 'go' : 'danger'}`, btns, `${targets.length}개 ${mode === 'sell' ? '판매' : '분해'}`);
    go.disabled = !targets.length;
    go.onclick = () => {
      const r = bulkApply(profile, targets, mode, rng);
      persist(); playSfx(mode === 'sell' ? 'gold' : 'runeword');
      toast(mode === 'sell' ? `${r.count}개 판매 +${r.gold} 골드` : `${r.count}개 분해 — ${formatMaterials(r.mats) || '재료 없음'}${r.runes.length ? ` · 석판 ${r.runes.map((x) => getRune(x).name).join(', ')}` : ''}`, 3500);
      close();
    };
    const c = el('button', 'btn', btns, '닫기'); c.onclick = close;
  };
  render();
  setTimeout(() => showTutorial('cleanup'), 0);
}
