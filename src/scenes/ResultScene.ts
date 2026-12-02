// 런 결과 화면: 가져온 것 / 잃은 것, 처치 수, 깊이, 플레이 시간
import Phaser from 'phaser';
import { getRuneword } from '../core/data';
import { el, escapeHtml, uiRoot } from '../ui/dom';

export interface ResultItem { name: string; color: string; value: number }
export interface RunResult {
  outcome: 'extract' | 'death';
  via: 'boss' | 'sealed';
  kills: number; level: number; timeMs: number; depth: number;
  brought: ResultItem[]; lost: ResultItem[]; autoSold: ResultItem[];
  goldKept: number; goldLost: number;
  runewords: string[]; fragments: number;
}

export class ResultScene extends Phaser.Scene {
  constructor() { super('Result'); }
  create(data: RunResult) {
    this.cameras.main.setBackgroundColor('#07060a');
    const o = el('div', 'overlay result', uiRoot());
    const title = data.outcome === 'extract' ? (data.via === 'sealed' ? '탈출 성공 — 봉인된 탈출구' : '탈출 성공') : '사망';
    const h = el('h1', '', o, title);
    if (data.outcome === 'death') h.style.color = '#ff5a5a';
    const panel = el('div', 'panel result-panel', o);
    panel.style.position = 'relative';
    const t = Math.round(data.timeMs / 1000);
    const row = (k: string, v: string) => el('div', 'res-row', panel, `<span>${k}</span><b>${v}</b>`);
    row('도달 깊이', `${data.depth}`);
    row('처치 수 · 레벨', `${data.kills} · Lv ${data.level}`);
    row('플레이 시간', `${Math.floor(t / 60)}분 ${String(t % 60).padStart(2, '0')}초`);
    row('완성 룬워드', data.runewords.length ? data.runewords.map((id) => `<span class="rw-chip">${getRuneword(id).name}</span>`).join(' ') : '<span class="hint">없음</span>');
    const cols = el('div', 'res-cols', panel);
    const list = (title: string, items: ResultItem[], gold: number, cls: string) => {
      const c = el('div', `res-col ${cls}`, cols);
      const total = items.reduce((s, i) => s + i.value, 0) + gold;
      el('div', 'res-col-title', c, `${title} <span class="hint">추정 ${total} 골드</span>`);
      const box = el('div', 'res-list', c);
      if (gold) el('div', 'res-item', box, `<span style="color:#e8d070">${gold} 골드</span>`);
      for (const it of items) el('div', 'res-item', box, `<span style="color:${it.color}">${escapeHtml(it.name)}</span>`);
      if (!items.length && !gold) el('div', 'hint', box, '없음');
    };
    list('가져온 것', data.brought, data.goldKept, 'kept');
    list('잃은 것', data.lost, data.goldLost, 'lost');
    if (data.autoSold.length) el('div', 'hint', panel, `창고가 가득 차 자동 판매: ${data.autoSold.map((a) => `${escapeHtml(a.name)}(${a.value})`).join(', ')}`);
    const btn = el('button', 'btn', o, '거점으로');
    btn.style.marginTop = '18px';
    btn.onclick = () => { o.remove(); this.scene.start('Town'); };
    this.events.once('shutdown', () => o.remove());
  }
}
