// 런 결과 화면: 처치 수, 획득 룬, 완성 룬워드, 플레이 시간
import Phaser from 'phaser';
import { getRune, getRuneword } from '../core/data';
import { el, uiRoot } from '../ui/dom';

export interface RunResult {
  outcome: 'return' | 'death';
  kills: number; level: number; gold: number; timeMs: number; tier: number;
  runesKept: string[]; runesLost: string[]; runewords: string[]; fragments: number;
}

export class ResultScene extends Phaser.Scene {
  constructor() { super('Result'); }
  create(data: RunResult) {
    this.cameras.main.setBackgroundColor('#07060a');
    const o = el('div', 'overlay result', uiRoot());
    const h = el('h1', '', o, data.outcome === 'return' ? '귀환 성공' : '사망');
    if (data.outcome === 'death') h.style.color = '#ff5a5a';
    const panel = el('div', 'panel result-panel', o);
    panel.style.position = 'relative';
    const t = Math.round(data.timeMs / 1000);
    const row = (k: string, v: string) => el('div', 'res-row', panel, `<span>${k}</span><b>${v}</b>`);
    row('처치 수', `${data.kills}`);
    row('도달 레벨', `${data.level}`);
    row('플레이 시간', `${Math.floor(t / 60)}분 ${String(t % 60).padStart(2, '0')}초`);
    row('진행', data.tier > 0 ? `1막 강화판 ${data.tier}단계` : '1막');
    row('골드', `${data.gold}`);
    row('고문서 조각', `${data.fragments}`);
    const chips = (ids: string[], cls = '') => ids.length ? ids.map((r) => `<span class="rune-chip ${cls}">${getRune(r).glyph} ${getRune(r).name}</span>`).join(' ') : '<span class="hint">없음</span>';
    row('획득 룬 (창고로)', chips(data.runesKept));
    if (data.runesLost.length) row('잃은 룬', chips(data.runesLost, 'lost'));
    row('완성 룬워드', data.runewords.length ? data.runewords.map((id) => `<span class="rw-chip">${getRuneword(id).name}</span>`).join(' ') : '<span class="hint">없음</span>');
    const btn = el('button', 'btn', o, '거점으로');
    btn.style.marginTop = '18px';
    btn.onclick = () => { o.remove(); this.scene.start('Town'); };
    this.events.once('shutdown', () => o.remove());
  }
}
