// 하단 HUD: 체력/기력 구슬, 스킬 슬롯, 경험치 바. 상단: 대상/보스 체력바, 맵 정보.
import { playSfx } from '../audio/sfx';
import { getSkill } from '../core/data';
import { cardCount, describeSkill } from '../core/skills';
import { inactiveMainCards, mainSkillOf } from '../core/weapons';
import { xpToNext } from '../core/stats';
import { clear, el, uiRoot } from './dom';
import type { World } from '../game/World';
import type { PlayerController } from '../game/PlayerController';
import { run } from '../game/RunState';
import type { FailReason } from '../game/PlayerController';
import { keyOf, skillKeyLabels } from '../game/keys';

/** 스킬 아이콘 글리프 (skills.json의 icon 키 기준) */
const ICON_GLYPH: Record<string, string> = {
  whirl: '❂', cleave: '⚔', sweep: '〰', smash: '⚒', quake: '≋', shock: '◈', thrust: '↣', bash: '⚒', shield: '⛨', rend: '✂',
  arrow: '➶', fist: '✊', leap: '⤒', charge: '⛨', hook: '⚓', tremor: '◎', execute: '☠', counter: '⛉', rush: '≫',
  rain: '☂', barrage: '⋙', boom: '✹', trap: '⊛', disengage: '↶', mark: '⌖', cry: '✶', taunt: '❗', banner: '⚑', axe: '⚚',
  rage: '♨', iron: '⛊', blood: '❦', berserk: '✺', haste: '➹', blade: '†', flow: '∞', eye: '◉',
  // v0.16.0
  bloodreap: '☾', venomspear: '☣', ember: '♨', frostshot: '❄', flamecleave: '🜂', groundslam: '⛰', frenzy: '✹', icecrush: '❅', venomslash: '☠',
  sunstrike: '☀', brand: '⛧', sandwhirl: '🌀', incendiary: '✸', frostvolley: '❆', dart: '➵', ricochet: '↯', flare: '✦', charge2: '✴',
  sentry: '⛯', familiar: '❁', ironwill: '⛨', tonic: '⚗', emberexp: '🔥', venomexp: '☘', bloodexp: '❣', tide: '≈', reload: '↻', medic: '✚', trigger: '⚙', alchemy: '⚗',
};
export const skillGlyph = (id: string) => { const d = getSkill(id); return ICON_GLYPH[d.icon] ?? d.name[0]; };
const skillColor = (id: string) => getSkill(id).color ?? '#888888';

export class Hud {
  readonly root: HTMLDivElement;
  private hpFill: HTMLDivElement; private hpText: HTMLDivElement;
  private mpFill: HTMLDivElement; private mpText: HTMLDivElement;
  private xpFill: HTMLDivElement; private xpText: HTMLDivElement;
  private slots: { box: HTMLDivElement; cd: HTMLDivElement; id: string | null; key: string }[] = [];
  private lmb!: HTMLDivElement;
  private lmbId = '';
  private inactive!: HTMLDivElement;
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
    // v0.18.0 우클릭 행동: 스킬 줄 왼쪽 — 지금 행동 아이콘 + 남은 자원(기름·기력)·대기시간
    this.rcBox = el('div', 'skill-slot rc-slot', this.skillRow);
    this.lmb = el('div', 'skill-slot lmb', this.skillRow);
    for (const k of skillKeyLabels()) {
      const box = el('div', 'skill-slot', this.skillRow);
      const cd = el('div', 'sk-cd', box);
      this.slots.push({ box, cd, id: '__init__', key: '' });
      box.dataset.key = k;
    }
    this.inactive = el('div', 'inactive-cards', mid);
    this.dashBox = el('div', 'skill-slot dash', this.skillRow, `<div class="sk-glyph">»</div><div class="sk-key">${keyOf('dash')}</div>`);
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

    this.bossStg = el('div', 'boss-stagger', this.boss);
    this.bossStgFill = el('div', 'boss-stagger-fill', this.bossStg);
    this.vignette = el('div', 'lowhp-vignette', this.root);
    this.info = el('div', 'hud-info', this.root);
    this.failBox = el('div', 'skill-fail-msg', this.root);
    this.potionBox = el('div', 'potion-belt', this.root);
  }
  private bossStg!: HTMLDivElement; private bossStgFill!: HTMLDivElement;
  private rcBox!: HTMLDivElement;
  private rcKey = '';
  private rcCd: HTMLDivElement | null = null;
  private rcBar: HTMLDivElement | null = null;
  private rcText: HTMLDivElement | null = null;
  /** v0.18.0 우클릭 행동 칸 (매 프레임: 바뀐 것만 다시 그림) */
  renderRc(st: { action: string; name: string; glyph: string; style: string; res: { kind: string; frac: number; text: string }; active: boolean }, key: string) {
    const k = `${st.action}:${key}:${st.res.kind}`;
    const b = this.rcBox;
    if (k !== this.rcKey) {
      this.rcKey = k; clear(b);
      b.dataset.action = st.action;
      el('div', 'sk-glyph', b, st.glyph);
      el('div', 'sk-name', b, st.name);
      el('div', 'sk-key', b, key);
      this.rcCd = el('div', 'sk-cd', b);
      this.rcBar = st.res.kind === 'oil' || st.res.kind === 'mana' || st.res.kind === 'charge' ? el('div', `rc-bar rc-${st.res.kind}`, el('div', 'rc-bar-bg', b)) : null;
      this.rcText = el('div', 'rc-res', b);
      const how = st.style === 'hold' ? '누르고 있기' : st.style === 'release' ? '누르고 있다 떼기' : '누르기';
      b.title = `우클릭 행동: ${st.name} (${how}) — 키 ${key}
우선순위: 발굴 흔적 위 → 보조구(한손 무기) → 무기 특수 → 밀쳐내기`;
    }
    b.classList.toggle('rc-active', st.active);
    if (this.rcCd) this.rcCd.style.background = st.res.kind === 'cd' && st.res.frac > 0 ? `conic-gradient(rgba(0,0,0,.65) ${st.res.frac * 360}deg, transparent 0)` : '';
    if (this.rcBar) this.rcBar.style.width = `${Math.round(Math.max(0, Math.min(1, st.res.frac)) * 100)}%`;
    if (this.rcText && this.rcText.textContent !== st.res.text) { this.rcText.textContent = st.res.text; b.classList.toggle('has-res', !!st.res.text); }
    b.classList.toggle('no-mana', (st.res.kind === 'oil' && st.res.frac <= 0.005) || (st.res.kind === 'mana' && st.res.frac <= 0.15));
  }
  private vignette!: HTMLDivElement;
  /** 슬롯별 '쓸 수 있음' 직전 상태 (쓸 수 있게 되는 순간 테두리 강조) */
  private ready: boolean[] = [];
  /** v0.15.0 기력 생성: 기력 구슬 반짝임 */
  manaSparkle() {
    const orb = this.mpFill.parentElement!;
    orb.classList.remove('mp-gain'); void orb.offsetWidth; orb.classList.add('mp-gain');
  }
  /** 저체력 비네트 세기 0~1 */
  setLowHp(k: number) {
    this.vignette.style.opacity = k > 0 ? `${0.35 + k * 0.6}` : '0';
    this.vignette.classList.toggle('beat', k > 0);
  }
  private potionBox: HTMLDivElement;
  private potionKey = '';
  /** v0.12.0 벨트 구급 상자 칸 */
  private renderPotions(cap: number) {
    const key = `${run.potions}/${cap}/${keyOf('potion')}`;
    if (key === this.potionKey) return;
    this.potionKey = key;
    this.potionBox.style.display = cap > 0 ? 'flex' : 'none';
    this.potionBox.innerHTML = Array.from({ length: cap }, (_, i) => `<span class="pt ${i < run.potions ? 'full' : ''}"></span>`).join('') + `<span class="pt-key">${keyOf('potion')}</span>`;
  }
  private failBox: HTMLDivElement;
  private failTimer = 0;

  /** 키 설정이 바뀌면 슬롯의 키 이름을 다시 쓴다 */
  refreshKeys() {
    const labels = skillKeyLabels();
    this.slots.forEach((s, i) => { s.box.dataset.key = labels[i]; });
    const dk = this.dashBox.querySelector('.sk-key'); if (dk) dk.textContent = keyOf('dash');
    this.invalidateSlots();
  }

  /** 스킬 실패 이유: 재사용 대기 / 기력 부족 / 대상 없음 / 무기 잠금을 같은 자리·같은 모양으로 */
  showFail(id: string, reason: FailReason, extra?: number) {
    const name = id === '__dash' ? '구르기' : getSkill(id).name;
    const text = reason === 'cd' ? `${name} — 재사용 대기${extra ? ` ${extra.toFixed(1)}초` : ''}` : reason === 'mana' ? `${name} — 기력 부족`
      : reason === 'target' ? `${name} — 대상 없음` : `${name} — 지금 무기로는 쓸 수 없음`;
    this.failBox.textContent = text;
    this.failBox.className = `skill-fail-msg show r-${reason}`;
    window.clearTimeout(this.failTimer);
    this.failTimer = window.setTimeout(() => { this.failBox.className = 'skill-fail-msg'; }, 1100);
  }

  private renderSlots(ctrl: PlayerController) {
    // 좌클릭 = 무기의 주력 스킬
    const main = mainSkillOf(run.equipment);
    const mkey = `${main}:${cardCount(main, run.cards)}:${this.boosts(main).length}`;
    if (this.lmbId !== mkey) {
      this.lmbId = mkey;
      clear(this.lmb);
      this.lmb.style.background = `radial-gradient(circle at 50% 35%, ${skillColor(main)}, #1a1418 85%)`;
      el('div', 'sk-glyph', this.lmb, skillGlyph(main));
      el('div', 'sk-name', this.lmb, getSkill(main).name);
      const n = cardCount(main, run.cards);
      if (n) el('div', 'sk-rank', this.lmb, `${n}`);
      el('div', 'sk-key', this.lmb, '좌클릭');
      const ml = this.boosts(main);
      if (ml.length) el('div', 'sk-eqb', this.lmb, `⚙${ml.length}`);
      this.lmb.title = `주력: ${getSkill(main).name} — ${describeSkill(main, run.cards, ctrl.p.equipCards)}

강화 출처
· 카드 ${n}장${ml.map((l) => `
· 장비 ${l}`).join('')}`;
    }
    this.slots.forEach((s, i) => {
      const id = run.slots[i];
      const locked = ctrl.slotLocked(i);
      const eqLines = id ? this.boosts(id) : [];
      const key = `${id}:${locked}:${id ? cardCount(id, run.cards) : 0}:${id ? ctrl.runner.maxCharges(id) : 0}:${eqLines.length}`;
      if (s.key === key) return;
      s.key = key; s.id = id;
      const k = s.box.dataset.key!;
      clear(s.box);
      s.box.classList.toggle('locked', locked);
      if (id) {
        const def = getSkill(id);
        s.box.style.background = `radial-gradient(circle at 50% 35%, ${skillColor(id)}, #1a1418 85%)`;
        el('div', 'sk-glyph', s.box, skillGlyph(id));
        el('div', 'sk-name', s.box, def.name);
        const n = cardCount(id, run.cards);
        if (n) el('div', 'sk-rank', s.box, `${n}`);
        if (locked) el('div', 'sk-lock', s.box, '🔒');
        if (eqLines.length) el('div', 'sk-eqb', s.box, `⚙${eqLines.length}`);
        s.box.title = locked ? `${def.name} — 지금 무기로는 쓸 수 없습니다 (${def.tag === 'ranged' ? '원거리 전용' : '근접 무기 전용'})` : `${def.name} (기력 ${def.mana}) — ${describeSkill(id, run.cards, ctrl.p.equipCards)}

강화 출처
· 카드 ${cardCount(id, run.cards)}장${eqLines.map((l) => `
· 장비 ${l}`).join('')}`;
      } else {
        s.box.style.background = '';
        s.box.title = '빈 슬롯';
      }
      el('div', 'sk-key', s.box, k);
      s.cd = el('div', 'sk-cd', s.box);
      if (id && ctrl.runner.maxCharges(id) > 1) el('div', 'sk-charges', s.box);
    });
    const ia = inactiveMainCards(run.cards, main);
    const t = ia ? `비활성 카드 ${ia}장 <span class="hint">(다른 주력 스킬 — 그 무기를 다시 들면 켜짐)</span>` : '';
    if (this.inactive.innerHTML !== t) this.inactive.innerHTML = t;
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
  /** v0.12.0 장비 강화 출처 (스킬 id → 줄 목록) */
  private boosts: (id: string) => string[] = () => [];
  setEquipBoosts(f: (id: string) => string[]) { this.boosts = f; this.invalidateSlots(); }
  /** 스킬 구성이 바뀌면 호출 */
  invalidateSlots() { this.slots.forEach((s) => (s.key = '__dirty__')); this.lmbId = ''; }

  update(w: World, ctrl: PlayerController) {
    const p = w.player;
    this.renderPotions(w.specials?.potionSlots ?? 0);
    this.renderSlots(ctrl);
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
      const charges = ctrl.runner.charges(id);
      const left = (p.skillCd[id] ?? 0) - w.time;
      const cd = ctrl.runner.cooldown(id);
      const r = charges <= 0 && cd && left > 0 ? Math.min(1, left / cd) : 0;
      s.cd.style.background = r > 0 ? `conic-gradient(rgba(0,0,0,0.72) ${r * 360}deg, transparent 0)` : 'transparent';
      s.box.classList.toggle('no-mana', (def.mana ?? 0) > p.mana);
      // v0.15.0 쓸 수 있게 되는 순간 테두리 강조
      const ok = !ctrl.slotLocked(i) && (def.mana ?? 0) <= p.mana && charges > 0;
      if (ok && this.ready[i] === false) { s.box.classList.remove('sk-ready'); void s.box.offsetWidth; s.box.classList.add('sk-ready'); playSfx('mana_ready'); }
      this.ready[i] = ok;
      const ch = s.box.querySelector('.sk-charges');
      if (ch) ch.textContent = `${charges}`;
    });
    const dl = p.dashCd - w.time;
    this.dashCd.style.background = dl > 0 ? `conic-gradient(rgba(0,0,0,0.72) ${(dl / 1.1) * 360}deg, transparent 0)` : 'transparent';
    // 버프
    const buffHtml: string[] = [];
    const BUFF_NAMES: Record<string, string> = { battle_cry: '함성', haste: '가속', counter: '반격' };
    for (const b of p.buffs) buffHtml.push(`<span class="buff">${BUFF_NAMES[b.id] ?? b.id} ${Math.ceil(b.until - w.time)}s</span>`);
    if (p.bannerEffects.length) buffHtml.push('<span class="buff">깃발</span>');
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
      const st = boss.stagger; const on = !!st && w.time < st.until;
      this.bossStgFill.style.width = `${st ? (on ? 100 : (st.value / st.max) * 100) : 0}%`;
      this.bossStg.classList.toggle('active', on);
    } else this.boss.style.display = 'none';

    const infoHtml = `<b>${this.mapName}</b><br>처치 ${run.kills} · 골드 ${run.gold}`;
    if (this.info.innerHTML !== infoHtml) this.info.innerHTML = infoHtml;
  }

  destroy() { this.root.remove(); }
}
