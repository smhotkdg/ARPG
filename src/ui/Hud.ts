// 하단 HUD: 체력/마나 구슬, 스킬 슬롯, 경험치 바. 상단: 대상/보스 체력바, 맵 정보.
import { getSkill } from '../core/data';
import { describeSkill } from '../core/skills';
import { xpToNext } from '../core/stats';
import { clear, el, uiRoot } from './dom';
import type { World } from '../game/World';
import type { PlayerController } from '../game/PlayerController';
import { run } from '../game/RunState';
import { isActionMode, SKILL_KEYS } from '../game/PlayerController';

export const SKILL_GLYPH: Record<string, string> = {
  bash: '⚒', whirlwind: '❂', leap: '⤒', battle_cry: '✶', shield_charge: '⛨', earthquake: '≋', rend: '✂', rage: '♨',
};
export const SKILL_COLOR: Record<string, string> = {
  bash: '#b5763a', whirlwind: '#7f9fc0', leap: '#9a8a5a', battle_cry: '#c9a227', shield_charge: '#5a7aa8', earthquake: '#8a5a3a', rend: '#a83a3a', rage: '#c0502a',
};

export class Hud {
  readonly root: HTMLDivElement;
  private hpFill: HTMLDivElement; private hpText: HTMLDivElement;
  private mpFill: HTMLDivElement; private mpText: HTMLDivElement;
  private xpFill: HTMLDivElement; private xpText: HTMLDivElement;
  private slots: { box: HTMLDivElement; cd: HTMLDivElement; id: string | null }[] = [];
  private target: HTMLDivElement; private targetName: HTMLDivElement; private targetFill: HTMLDivElement;
  private boss: HTMLDivElement; private bossFill: HTMLDivElement; private bossName: HTMLDivElement;
  private info: HTMLDivElement;
  private dashBox: HTMLDivElement;
  private dashCd: HTMLDivElement;
  private buffs: HTMLDivElement;
  private skillRow: HTMLDivElement;
  mapName = '';

  constructor() {
    const root = uiRoot();
    this.root = el('div', 'hud', root);
    const bar = el('div', 'hud-bar', this.root);
    const hpOrb = el('div', 'orb orb-hp', bar);
    this.hpFill = el('div', 'orb-fill', hpOrb);
    el('div', 'orb-shine', hpOrb);
    this.hpText = el('div', 'orb-text', hpOrb);
    const mid = el('div', 'hud-mid', bar);
    const xp = el('div', 'xp-bar', mid);
    this.xpFill = el('div', 'xp-fill', xp);
    this.xpText = el('div', 'xp-text', xp);
    this.skillRow = el('div', 'skill-row', mid);
    const lmb = el('div', 'skill-slot lmb', this.skillRow, '<div class="sk-glyph">⚔</div><div class="sk-key">좌클릭</div>');
    lmb.title = '기본 공격 (3타 콤보, 부채꼴 범위)';
    for (const k of SKILL_KEYS[isActionMode() ? 'action' : 'classic']) {
      const box = el('div', 'skill-slot', this.skillRow);
      const cd = el('div', 'sk-cd', box);
      this.slots.push({ box, cd, id: '__init__' });
      box.dataset.key = k;
    }
    this.dashBox = el('div', 'skill-slot dash', this.skillRow, '<div class="sk-glyph">»</div><div class="sk-key">Space</div>');
    this.dashBox.title = '회피 구르기 (무적)';
    this.dashCd = el('div', 'sk-cd', this.dashBox);
    this.buffs = el('div', 'buff-row', mid);
    const mpOrb = el('div', 'orb orb-mp', bar);
    this.mpFill = el('div', 'orb-fill', mpOrb);
    el('div', 'orb-shine', mpOrb);
    this.mpText = el('div', 'orb-text', mpOrb);

    this.target = el('div', 'target-frame', this.root);
    this.targetName = el('div', 'target-name', this.target);
    const tb = el('div', 'target-bar', this.target);
    this.targetFill = el('div', 'target-fill', tb);

    this.boss = el('div', 'boss-frame', this.root);
    this.bossName = el('div', 'boss-name', this.boss);
    const bb = el('div', 'boss-bar', this.boss);
    this.bossFill = el('div', 'boss-fill', bb);
    this.boss.style.display = 'none';

    this.info = el('div', 'hud-info', this.root);
  }

  private renderSlots() {
    this.slots.forEach((s, i) => {
      const id = run.slots[i];
      if (s.id === id) return;
      s.id = id;
      const key = s.box.dataset.key!;
      clear(s.box);
      if (id) {
        const def = getSkill(id);
        s.box.style.background = `radial-gradient(circle at 50% 35%, ${SKILL_COLOR[id]}, #1a1418 85%)`;
        el('div', 'sk-glyph', s.box, SKILL_GLYPH[id] ?? def.name[0]);
        el('div', 'sk-name', s.box, def.name);
        el('div', 'sk-rank', s.box, `${run.skills[id]}`);
        s.box.title = `${def.name} (마나 ${def.mana}) — ${describeSkill(id, run.skills[id])}`;
      } else {
        s.box.style.background = '';
        s.box.title = '빈 슬롯';
      }
      el('div', 'sk-key', s.box, key);
      s.cd = el('div', 'sk-cd', s.box);
    });
  }
  /** 스킬 사용(성공: 반짝임 / 실패: 흔들림) */
  pulseSlot(id: string, fail = false) {
    const i = run.slots.indexOf(id);
    if (i < 0 && id !== '__dash') return;
    const box = id === '__dash' ? this.dashBox : this.slots[i].box;
    const cls = fail ? 'sk-fail' : 'sk-cast';
    box.classList.remove('sk-cast', 'sk-fail');
    void box.offsetWidth;
    box.classList.add(cls);
  }
  /** 스킬 구성이 바뀌면 호출 */
  invalidateSlots() { this.slots.forEach((s) => (s.id = '__dirty__')); }

  update(w: World, ctrl: PlayerController) {
    const p = w.player;
    this.renderSlots();
    const hpR = Math.max(0, p.hp / p.maxHp);
    this.hpFill.style.height = `${hpR * 100}%`;
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    const mpR = Math.max(0, p.mana / p.stats.maxMana);
    this.mpFill.style.height = `${mpR * 100}%`;
    this.mpText.textContent = `${Math.floor(p.mana)} / ${p.stats.maxMana}`;
    const need = xpToNext(run.level);
    this.xpFill.style.width = `${Math.min(1, run.xp / need) * 100}%`;
    this.xpText.textContent = `Lv ${run.level}  ·  ${run.xp} / ${need}`;
    this.slots.forEach((s, i) => {
      const id = run.slots[i];
      if (!id) return;
      const def = getSkill(id);
      const left = (p.skillCd[id] ?? 0) - w.time;
      const r = def.cooldown && left > 0 ? left / def.cooldown : 0;
      s.cd.style.background = r > 0 ? `conic-gradient(rgba(0,0,0,0.72) ${r * 360}deg, transparent 0)` : 'transparent';
      s.box.classList.toggle('no-mana', (def.mana ?? 0) > p.mana);
    });
    const dl = p.dashCd - w.time;
    this.dashCd.style.background = dl > 0 ? `conic-gradient(rgba(0,0,0,0.72) ${(dl / 1.1) * 360}deg, transparent 0)` : 'transparent';
    // 버프
    const buffHtml: string[] = [];
    for (const b of p.buffs) buffHtml.push(`<span class="buff">함성 ${Math.ceil(b.until - w.time)}s</span>`);
    if (p.rageStacks > 0) buffHtml.push(`<span class="buff rage">분노 ×${p.rageStacks}</span>`);
    const bh = buffHtml.join('');
    if (this.buffs.innerHTML !== bh) this.buffs.innerHTML = bh;

    // 대상 프레임 (보스 제외)
    const t = ctrl.hovered;
    if (t && !t.dead && !t.isBoss) {
      this.target.style.display = 'block';
      const name = t.elite ? `${t.elite.name} ${t.def.name}` : t.def.name;
      if (this.targetName.textContent !== name) this.targetName.textContent = name;
      this.targetName.className = 'target-name' + (t.elite ? ' elite' : '');
      this.targetFill.style.width = `${(t.hp / t.maxHp) * 100}%`;
    } else this.target.style.display = 'none';

    const boss = w.monsters.find((m) => m.isBoss && !m.dead && m.aggro);
    if (boss) {
      this.boss.style.display = 'block';
      this.bossName.textContent = boss.def.name;
      this.bossFill.style.width = `${(boss.hp / boss.maxHp) * 100}%`;
    } else this.boss.style.display = 'none';

    const infoHtml = `<b>${this.mapName}</b><br>처치 ${run.kills} · 골드 ${run.gold}`;
    if (this.info.innerHTML !== infoHtml) this.info.innerHTML = infoHtml;
  }

  destroy() { this.root.remove(); }
}
