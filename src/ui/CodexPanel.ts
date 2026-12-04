// 도감 (K) — 고대 주문 · 주문 공명 · 석판 사전 + 등록 수 마일스톤
import { getRune, getRuneword, RUNES, RUNEWORDS } from '../core/data';
import { describeEffect, describeRange } from '../core/stats';
import { SLOT_NAMES } from '../core/types';
import { codexCount, codexTotal, MILESTONES, nextMilestone, RESONANCES } from '../core/resonance';
import { clear, el, toUi, uiRoot } from './dom';
import { profile } from '../game/profile';
import { tooltip, itemTooltipHtml } from './Tooltip';
import { uiStack } from './UiStack';
import { REACTION_DEFS } from '../core/combat';

type Tab = 'runewords' | 'resonance' | 'runes' | 'reactions';

export class CodexPanel {
  readonly root: HTMLDivElement;
  private body: HTMLDivElement;
  private tab: Tab = 'runewords';
  isOpen = false;

  constructor() {
    this.root = el('div', 'panel codex-panel centered', uiRoot());
    el('h2', '', this.root, '도감');
    const close = el('div', 'close', this.root, '✕');
    close.onclick = () => this.toggle(false);
    this.body = el('div', 'codex-body', this.root);
    this.root.style.display = 'none';
  }

  toggle(v = !this.isOpen) {
    if (v === this.isOpen) { if (v) uiStack.push({ id: 'codex', close: () => this.toggle(false), el: this.root }); return; }
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) { uiStack.push({ id: 'codex', close: () => this.toggle(false), el: this.root }); this.render(); }
    else { uiStack.remove('codex'); tooltip.hide(); }
  }

  render() {
    if (!this.isOpen) return;
    clear(this.body);
    this.renderProgress();
    const tabs = el('div', 'town-tabs codex-tabs', this.body);
    const rwFound = RUNEWORDS.filter((rw) => profile.codex.includes(rw.id)).length;
    for (const [id, label] of [['runewords', `고대 주문 ${rwFound}/${RUNEWORDS.length}`], ['resonance', `주문 공명 ${profile.resonances.length}/${RESONANCES.length}`], ['runes', '석판 사전'], ['reactions', `상태 반응 ${profile.reactions.length}/${REACTION_DEFS.length}`]] as [Tab, string][]) {
      const t = el('div', `town-tab ${this.tab === id ? 'on' : ''}`, tabs, label);
      t.onclick = () => { this.tab = id; this.render(); };
    }
    const page = el('div', 'codex-page', this.body);
    if (this.tab === 'runewords') this.renderRunewords(page);
    else if (this.tab === 'resonance') this.renderResonance(page);
    else if (this.tab === 'reactions') this.renderReactions(page);
    else this.renderRunes(page);
  }

  /** v0.15.0 상태 반응: 처음 일으킨 반응이 기록된다 (조합은 발견 전에도 힌트로 보임) */
  private renderReactions(page: HTMLElement) {
    el('div', 'hint codex-note', page, '상태끼리 섞으면 반응이 일어납니다. 처음 일으킨 반응은 여기 기록됩니다. 장비·패시브로 반응을 강화할 수 있습니다.');
    const grid = el('div', 'codex-grid', page);
    const NEED: Record<string, string> = { frozen: '빙결', bleed: '출혈', burn: '화염', poison: '독', 'stun|staggered': '기절·무력화', knockdown: '넘어짐' };
    const HIT: Record<string, string> = { strong: '강한 타격', crit: '치명타', execute: '처형 계열', trap: '함정' };
    for (const r of REACTION_DEFS) {
      const known = profile.reactions.includes(r.id);
      const card = el('div', `codex-card reaction ${known ? 'known' : ''}`, grid);
      el('div', 'cc-name', card, known ? `<span style="color:${r.color}">${r.name}</span>` : '???');
      el('div', 'cc-dots', card, known ? '<span class="cc-found">✦ 발견</span>' : '아직 일으키지 않음');
      const combo = [...r.need.map((n) => NEED[n] ?? n), ...r.hit.map((h) => HIT[h] ?? h)].join(' + ');
      el('div', 'cc-lines', card, `<div class="cc-line"><span>조합</span><b>${combo}</b></div><div class="cc-line ${known ? '' : 'locked'}"><span>효과</span><b>${known ? r.description : '🔒 ???'}</b></div>`);
    }
  }

  /** 상단: 등록 수 진행 바 + 다음 보상 */
  private renderProgress() {
    const n = codexCount(profile), total = codexTotal();
    const next = nextMilestone(profile);
    const box = el('div', 'codex-progress', this.body);
    const bar = el('div', 'cp-bar', box);
    el('div', 'cp-fill', bar).style.width = `${(n / total) * 100}%`;
    for (const m of MILESTONES) {
      const tick = el('div', `cp-tick ${n >= m.count ? 'on' : ''}`, bar);
      tick.style.left = `${(m.count / total) * 100}%`;
      tick.title = `${m.count}종: ${m.text}`;
    }
    el('div', 'cp-text', box, `등록 <b>${n}</b> / ${total} (고대 주문 + 공명) · 해독 노트 누적 <b>${profile.fragments}</b> · ` +
      (next ? `다음 보상 <b>${next.count}종</b>: ${next.text}` : '<b>모든 보상 해금</b>'));
  }

  private renderRunewords(page: HTMLElement) {
    el('div', 'hint codex-note', page, '정예·보스가 드랍하는 해독 노트마다 미발견 고대 주문 힌트가 1단계 공개됩니다 (고대 주문을 다 알면 공명 힌트).');
    const grid = el('div', 'codex-grid', page);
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
      line('석판 개수', `${rw.sockets}홈`, lvl >= 2);
      line('석판 순서', rw.runes.map((r) => `<span class="rune-chip">${getRune(r).glyph} ${getRune(r).name}</span>`).join(' → '), lvl >= 3);
      if (known) {
        const eff = el('div', 'cc-eff', card);
        for (const e of rw.effects) el('div', '', eff, describeRange(e.stat, e.value[0], e.value[1]));
        el('div', 'cc-desc', card, rw.description);
      }
    }
  }

  private renderResonance(page: HTMLElement) {
    el('div', 'hint codex-note', page, '두 고대 주문을 동시에 착용하면 공명이 일어납니다. 처음 발동하면 도감에 등록됩니다.');
    const grid = el('div', 'codex-grid', page);
    for (const r of RESONANCES) {
      const known = profile.resonances.includes(r.id);
      const lvl = known ? 2 : profile.resonanceHints[r.id] ?? 0;
      const card = el('div', `codex-card res ${known ? 'known' : ''}`, grid);
      el('div', 'cc-name', card, known ? `◈ ${r.name}` : '◇ ???');
      const dots = [0, 1].map((i) => `<span class="dot ${i < lvl ? 'on' : ''}"></span>`).join('');
      el('div', 'cc-dots', card, known ? '<span class="cc-found">✦ 발견</span>' : `힌트 ${dots}`);
      const lines = el('div', 'cc-lines', card);
      const rwName = (id: string) => (profile.codex.includes(id) ? getRuneword(id).name : `${getRuneword(id).name}`);
      lines.innerHTML = `<div class="cc-line ${lvl >= 1 ? '' : 'locked'}"><span>고대 주문 1</span><b>${lvl >= 1 ? rwName(r.runewords[0]) : '🔒 ???'}</b></div>` +
        `<div class="cc-line ${lvl >= 2 ? '' : 'locked'}"><span>고대 주문 2</span><b>${lvl >= 2 ? rwName(r.runewords[1]) : '🔒 ???'}</b></div>`;
      if (known) {
        const eff = el('div', 'cc-eff', card);
        for (const e of r.effects) el('div', '', eff, describeEffect(e));
        el('div', 'cc-desc', card, r.description);
      }
    }
  }

  private renderRunes(page: HTMLElement) {
    const runes = el('div', 'rune-dict', page);
    for (const r of RUNES) {
      const chip = el('div', `rune-dict-item t-${r.tier}`, runes, `<span class="g">${r.glyph}</span><span>${r.name}</span>`);
      chip.addEventListener('mouseenter', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml({ kind: 'rune', uid: -1, runeId: r.id }), p.x, p.y); });
      chip.addEventListener('mouseleave', () => tooltip.hide());
    }
  }

  destroy() { uiStack.remove('codex'); this.root.remove(); }
}
