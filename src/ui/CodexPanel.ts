// 룬워드 도감 (K) — 발견한 룬워드 + 고문서 조각 힌트
import { getRune, RUNES, RUNEWORDS } from '../core/data';
import { describeRange } from '../core/stats';
import { SLOT_NAMES } from '../core/types';
import { clear, el, toUi, uiRoot } from './dom';
import { profile } from '../game/profile';
import { tooltip, itemTooltipHtml } from './Tooltip';

export class CodexPanel {
  readonly root: HTMLDivElement;
  private body: HTMLDivElement;
  isOpen = false;

  constructor() {
    this.root = el('div', 'panel codex-panel centered', uiRoot());
    el('h2', '', this.root, '룬워드 도감');
    const close = el('div', 'close', this.root, '✕');
    close.onclick = () => this.toggle(false);
    this.body = el('div', 'codex-body', this.root);
    this.root.style.display = 'none';
  }

  toggle(v = !this.isOpen) {
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) this.render(); else tooltip.hide();
  }

  render() {
    if (!this.isOpen) return;
    clear(this.body);
    const found = RUNEWORDS.filter((rw) => profile.codex.includes(rw.id)).length;
    el('div', 'codex-summary', this.body, `발견 <b>${found}</b> / ${RUNEWORDS.length} · 고문서 조각 누적 <b>${profile.fragments}</b>개 <span class="hint">(정예·보스가 드랍, 조각마다 미발견 룬워드 힌트 1단계 공개)</span>`);
    const grid = el('div', 'codex-grid', this.body);
    for (const rw of RUNEWORDS) {
      const known = profile.codex.includes(rw.id);
      const lvl = known ? 3 : profile.hints[rw.id] ?? 0;
      const card = el('div', `codex-card ${known ? 'known' : ''}`, grid);
      el('div', 'cc-name', card, known ? rw.name : '???');
      const dots = [0, 1, 2].map((i) => `<span class="dot ${i < lvl ? 'on' : ''}"></span>`).join('');
      el('div', 'cc-dots', card, known ? '<span class="cc-found">✦ 발견</span>' : `힌트 ${dots}`);
      const lines = el('div', 'cc-lines', card);
      const line = (label: string, value: string, open: boolean) =>
        el('div', `cc-line ${open ? '' : 'locked'}`, lines, `<span>${label}</span><b>${open ? value : '🔒 ???'}</b>`);
      line('베이스', `${SLOT_NAMES[rw.slot]}`, lvl >= 1);
      line('룬 개수', `${rw.sockets}소켓`, lvl >= 2);
      line('룬 순서', rw.runes.map((r) => `<span class="rune-chip">${getRune(r).glyph} ${getRune(r).name}</span>`).join(' → '), lvl >= 3);
      if (known) {
        const eff = el('div', 'cc-eff', card);
        for (const e of rw.effects) el('div', '', eff, describeRange(e.stat, e.value[0], e.value[1]));
        el('div', 'cc-desc', card, rw.description);
      }
    }
    el('div', 'codex-sub', this.body, '룬 사전');
    const runes = el('div', 'rune-dict', this.body);
    for (const r of RUNES.filter((x) => x.inPrototype)) {
      const chip = el('div', 'rune-dict-item', runes, `<span class="g">${r.glyph}</span><span>${r.name}</span>`);
      chip.addEventListener('mouseenter', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml({ kind: 'rune', uid: -1, runeId: r.id }), p.x, p.y); });
      chip.addEventListener('mouseleave', () => tooltip.hide());
    }
  }

  destroy() { this.root.remove(); }
}
