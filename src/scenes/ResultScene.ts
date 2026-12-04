// 런 결과 화면: 가져온 것 / 잃은 것, 처치 수, 깊이, 플레이 시간
import { setHeartbeat, stopAmbient } from '../audio/sfx';
import Phaser from 'phaser';
import { getRuneword } from '../core/data';
import { el, escapeHtml, uiRoot } from '../ui/dom';
import { profile } from '../game/profile';
import { showIdentify } from '../ui/Identify';
import { uiStack } from '../ui/UiStack';
import type { EquipItem } from '../core/types';

/** 창고·반입 장비에서 uid로 찾기 */
const findOwned = (uid: number) => (profile.stash.get(uid)?.item as EquipItem | undefined) ?? Object.values(profile.loadout).find((x) => x?.uid === uid) ?? undefined;

export interface ResultItem { name: string; color: string; value: number }
export interface RunResult {
  outcome: 'extract' | 'death';
  via: 'boss' | 'sealed';
  kills: number; level: number; timeMs: number; depth: number;
  brought: ResultItem[]; lost: ResultItem[]; autoSold: ResultItem[];
  goldKept: number; goldLost: number; crystalsKept: number; crystalsLost: number;
  runewords: string[]; fragments: number;
  totalValue: number; records: string[]; quests: string[]; codexNew: number;
  unidUids: number[];   // 감정할 미감정 장비 (창고에 들어간 것)
  overflow?: number;    // v0.11.0 임시 보관함으로 간 수
  junkCart?: boolean;   // v0.11.0 고물상 수레 도착
}

export class ResultScene extends Phaser.Scene {
  constructor() { super('Result'); }
  create(data: RunResult) {
    stopAmbient(); setHeartbeat(0);
    this.cameras.main.setBackgroundColor('#07060a');
    this.input.keyboard!.on('keydown-ESC', () => { uiStack.closeTop(); });   // 감정 연출 건너뛰기 · 닫기
    for (const b of document.querySelectorAll('#ui-root > .banner')) b.remove();   // 판 중 배너가 정산 화면을 가리지 않게
    const o = el('div', 'overlay result', uiRoot());
    const title = data.outcome === 'extract' ? (data.via === 'sealed' ? '탈출 성공 — 무너진 갱' : '탈출 성공') : '사망';
    const h = el('h1', '', o, title);
    if (data.outcome === 'death') h.style.color = '#ff5a5a';
    const panel = el('div', 'panel result-panel', o);
    panel.style.position = 'relative';
    const t = Math.round(data.timeMs / 1000);
    const row = (k: string, v: string) => el('div', 'res-row', panel, `<span>${k}</span><b>${v}</b>`);
    if (data.outcome === 'extract') row('가져온 것 총 가치', `<b style="color:#e8d070;font-size:18px">${data.totalValue} 골드</b>`);
    row('도달한 층', `지하 ${data.depth}층`);
    row('처치 수 · 레벨', `${data.kills} · Lv ${data.level}`);
    row('플레이 시간', `${Math.floor(t / 60)}분 ${String(t % 60).padStart(2, '0')}초`);
    if (data.records.length) row('신기록', data.records.map((r) => `<span class="rec-chip">★ ${r}</span>`).join(' '));
    if (data.quests.length) row('의뢰 완료', data.quests.map((q) => `<span class="quest-chip">✔ ${escapeHtml(q)}</span>`).join(' '));
    if (data.codexNew > 0) row('도감 갱신', `<span class="rec-chip">+${data.codexNew}종</span>`);
    if (data.crystalsKept || data.crystalsLost) row('심연 파편', data.crystalsKept ? `<span style="color:#c8a0ff">+${data.crystalsKept}</span>` : `<span style="color:#ff8080">-${data.crystalsLost} (잃음)</span>`);
    row('완성 고대 주문', data.runewords.length ? data.runewords.map((id) => `<span class="rw-chip">${getRuneword(id).name}</span>`).join(' ') : '<span class="hint">없음</span>');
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
    if (data.overflow) el('div', 'res-note warn', panel, `창고가 가득 차 <b>${data.overflow}개</b>가 임시 보관함으로 갔다 — 다음 출발 전에 정리해야 한다`);
    if (data.junkCart) el('div', 'res-note', panel, '🛒 <b>고물상 수레가 왔다</b> — 보급관에서 특정 장비를 웃돈 주고 산다');
    const unid = data.unidUids.map(findOwned).filter((x): x is EquipItem => !!x && !!x.unid);
    const btnRow = el('div', 'confirm-row', o);
    btnRow.style.marginTop = '18px';
    const btn = el('button', 'btn go', btnRow, unid.length ? `감정하기 (${unid.length}) ▶` : '베이스캠프로');
    if (data.outcome === 'extract') {
      const bulk = el('button', 'btn', btnRow, '일괄 정리 ▶');
      bulk.title = '베이스캠프로 가서 바로 일괄 정리 창을 연다';
      bulk.onclick = () => { o.remove(); this.scene.start('Town', { openBulk: true }); };
    }
    btn.onclick = () => {
      o.remove();
      if (unid.length) showIdentify(unid, () => this.scene.start('Town'));
      else this.scene.start('Town');
    };
    this.events.once('shutdown', () => o.remove());
  }
}
