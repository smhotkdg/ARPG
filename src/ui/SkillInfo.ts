// v0.12.0 스킬 정보 창 (키 설정 'skillInfo' — 액션 C / 클래식 S): 보유 스킬별 기본 수치 → 카드 → 장비 → 최종 수치
import { getSkill } from '../core/data';
import { FAMILY_COLORS, FAMILY_NAMES, cardCount, familyBonus, skillMods, skillParams } from '../core/skills';
import { equipSourcesFor } from '../core/itemSkills';
import { mainSkillOf } from '../core/weapons';
import type { EquipItem } from '../core/types';
import type { Player } from '../game/actors';
import { run } from '../game/RunState';
import { clear, el, uiRoot } from './dom';
import { uiStack } from './UiStack';
import { skillIconHtml } from './skillIcon';
import { playSfx } from '../audio/sfx';

const PARAM_NAMES: Record<string, string> = {
  damage: '피해%', radius: '반경', range: '사거리', angle: '각도', width: '폭', count: '개수', duration: '지속(초)', stun: '기절(초)', slow: '둔화(초)',
  cooldown: '재사용', hits: '타수', jumps: '연쇄', waves: '파 수', dashes: '돌격 수', speed: '속도', projectiles: '발 수', pierce: '관통', length: '길이',
  bleed: '출혈%', vuln: '받는 피해%', threshold: '기준%', damagePct: '공격력%', mana: '기력', freeze: '빙결(초)',
  armor: '방어도', arrows: '총탄 수', atkSpeed: '공격 속도', attackSpeedPct: '공격 속도%', attackSpeedPerStack: '중첩당 공속%', bonus: '추가%',
  chains: '연쇄 수', critChance: '치명타%', critDamage: '치명 피해%', damageReductionPct: '피해 감소%', distance: '거리', far: '최대 거리',
  hpRegen: '체력 재생', interval: '간격(초)', knockback: '밀쳐내기', lifestealPct: '흡혈%', manaRefund: '기력 환급', maxBonus: '최대 보너스%',
  maxStacks: '최대 중첩', moveSpeedPct: '이동 속도%', near: '최소 거리', offset: '거리', refundPct: '환급%', root: '속박(초)', spread: '퍼짐', traps: '덫 수',
  // v0.16.0
  burn: '화상%', poison: '중독%', freezeChance: '빙결 확률%', knockdown: '넘어뜨림', weaken: '적 공격력 -%', field: '불바다(초)', delay: '지연(초)', place: '설치 거리',
  restore: '기력 회복', manaGenPct: '기력 생성%', bleedChance: '출혈 확률%', fireSkillPct: '화염 계열%', poisonSkillPct: '독 계열%', bleedSkillPct: '출혈 계열%',
  arterialDamagePct: '동맥 절단%', potionHealPct: '구급 상자 회복%', potionManaPct: '구급 상자 기력%', procMul: '발동 확률 +%(곱)', convertBonus: '변환 비율 +%p',
  convertDamage: '변환 피해%', window: '강화 시간(초)', manaGenMul: '기력 생성 배수',
};
const fmt = (n: number) => (Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : n.toFixed(2));

export class SkillInfoPanel {
  readonly root: HTMLDivElement;
  private body: HTMLDivElement;
  isOpen = false;
  constructor(private player: () => Player, private onItem: (it: EquipItem) => void) {
    this.root = el('div', 'panel skill-info centered', uiRoot());
    el('h2', '', this.root, '스킬 정보');
    const close = el('div', 'close', this.root, '✕'); close.onclick = () => this.toggle(false);
    this.body = el('div', 'si-body', this.root);
    this.root.style.display = 'none';
  }
  toggle(v = !this.isOpen) {
    this.isOpen = v;
    this.root.style.display = v ? 'block' : 'none';
    if (v) { uiStack.push({ id: 'skillInfo', close: () => this.toggle(false), el: this.root }); this.render(); playSfx('ui'); }
    else uiStack.remove('skillInfo');
  }
  render() {
    if (!this.isOpen) return;
    const b = this.body; clear(b);
    const p = this.player(); const eqCards = p.equipCards ?? {};
    const main = mainSkillOf(run.equipment);
    const ids = [main, ...run.slots.filter(Boolean) as string[], ...run.skills.filter((s) => getSkill(s).kind === 'passive')];
    el('div', 'hint', b, '기본 수치 → 강화 카드 → 장비 → <b>최종</b>. 장비 줄을 누르면 그 장비를 가방·장비창에서 보여 준다.');
    for (const id of [...new Set(ids)]) {
      const def = getSkill(id);
      const card = el('div', 'si-card', b);
      const nCards = cardCount(id, run.cards);
      const fam = def.family && def.family !== 'physical' ? def.family : null;
      const famPct = fam ? familyBonus(fam, run.cards, (p.stats ?? {}) as unknown as Record<string, number>) : 0;
      el('div', 'si-head', card, `${skillIconHtml(id, 'lg')} <b>${def.name}</b> <span class="hint">${def.kind === 'main' ? '주력' : def.kind === 'passive' ? '패시브' : '액티브'}${def.mana ? ` · 기력 ${def.mana}` : ''}${def.cooldown ? ` · 재사용 ${def.cooldown}s` : ''} · 카드 ${nCards}장</span>${fam ? ` <span class="fam-badge" style="color:${FAMILY_COLORS[fam]};border-color:${FAMILY_COLORS[fam]}">${FAMILY_NAMES[fam]} 계열${famPct ? ` +${Math.round(famPct)}%` : ''}</span>` : ''}`);
      const base = skillParams(id, {}, {}); const withCards = skillParams(id, run.cards, {}); const fin = skillParams(id, run.cards, eqCards);
      const tbl = el('div', 'si-table', card);
      el('div', 'si-row si-th', tbl, '<span></span><span>기본</span><span>카드</span><span>장비</span><span>최종</span>');
      for (const k of Object.keys(fin)) {
        const c = withCards[k] - base[k], e = fin[k] - withCards[k];
        el('div', `si-row ${e ? 'eq' : ''}`, tbl, `<span>${PARAM_NAMES[k] ?? k}</span><span>${fmt(base[k])}</span><span>${c ? (c > 0 ? '+' : '') + fmt(c) : '·'}</span><span class="${e ? 'si-eq' : ''}">${e ? (e > 0 ? '+' : '') + fmt(e) : '·'}</span><b>${fmt(fin[k])}</b>`);
      }
      const mods = skillMods(id, { ...run.cards, ...eqCards });
      if (mods.length) el('div', 'si-mods', card, mods.map((m) => `◆ ${m.card.name} — ${m.card.text}${run.cards[m.card.id] ? '' : ' <span class="si-eq">(장비)</span>'}`).join('<br>'));
      const srcs = equipSourcesFor(run.equipment, id);
      for (const s of srcs) {
        const r = el('div', 'si-src', card, `⚙ 장비: <b>${s.item.name}</b> — ${s.text}`);
        r.onclick = () => this.onItem(s.item);
      }
    }
  }
  destroy() { uiStack.remove('skillInfo'); this.root.remove(); }
}
