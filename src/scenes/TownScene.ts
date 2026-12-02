// 거점: 룬 창고 · 룬 주머니(3칸) · 합성 · 도감 · 출발
import Phaser from 'phaser';
import { depthOf, tileToScreen } from '../core/iso';
import { RUNES, getRune } from '../core/data';
import { pouchSize, putInPouch, removeFromPouch, SYNTH_COST, synthesize, synthTarget } from '../core/save';
import { departLoadout, grantBasicKit, loadoutEmpty } from '../core/extraction';
import { runeImplemented } from '../core/items';
import { ItemBoard } from '../ui/ItemBoard';
import { persist, profile } from '../game/profile';
import { newRun, run } from '../game/RunState';
import { createRune, generateItem } from '../core/items';
import { rng } from '../core/rng';
import { clear, el, toUi, uiRoot } from '../ui/dom';
import { CodexPanel } from '../ui/CodexPanel';
import { itemTooltipHtml, tooltip } from '../ui/Tooltip';
import { toast } from '../ui/Notify';
import { playSfx } from '../audio/sfx';
import { VIEW } from '../config';
import { isDesktop, quitGame, toggleFullscreen } from '../platform';

export class TownScene extends Phaser.Scene {
  private root!: HTMLDivElement;
  private codex!: CodexPanel;
  private board: ItemBoard | null = null;
  constructor() { super('Town'); }

  create() {
    this.cameras.main.setZoom(VIEW.zoom).centerOn(VIEW.logicalW / 2, VIEW.logicalH / 2);
    this.drawBackdrop();
    this.root = el('div', 'town', uiRoot());
    this.codex = new CodexPanel();
    this.render();
    this.input.keyboard!.on('keydown-K', () => this.codex.toggle());
    this.input.keyboard!.on('keydown-ESC', () => this.codex.toggle(false));
    this.events.once('shutdown', () => { this.board?.destroy(); this.root.remove(); this.codex.destroy(); tooltip.hide(); });
    (window as unknown as { __debug: Record<string, unknown> }).__debug = Object.assign(
      (window as unknown as { __debug?: Record<string, unknown> }).__debug ?? {},
      {
        depart: () => this.depart(),
        grantRunes: () => {
          for (const [r, n] of [['fehu', 4], ['uruz', 2], ['thurisaz', 3], ['kenaz', 2], ['raidho', 1], ['gebo', 1], ['wunjo', 2], ['isa', 1]] as const)
            profile.runeStorage[r] = (profile.runeStorage[r] ?? 0) + n;
          putInPouch(profile, 'kenaz'); putInPouch(profile, 'raidho');
          persist(); this.render();
        },
        stockStash: (n = 6) => {
          const rar = ['rare', 'magic', 'unique', 'normal', 'magic', 'rare', 'normal', 'magic'] as const;
          for (let i = 0; i < n; i++) profile.stash.add(generateItem(rng, { rarity: rar[i % rar.length], depth: 2 }));
          profile.gold += 350;
          persist(); this.render();
        },
        profileSummary: () => ({ gold: profile.gold, stash: profile.stash.entries.length, loadout: Object.values(profile.loadout).filter(Boolean).length, runes: { ...profile.runeStorage }, stats: { ...profile.stats } }),
      },
    );
  }

  /** 거점 배경: 작은 광장 + 모닥불 + 전사 */
  private drawBackdrop() {
    const cx = 640, cy = 165;
    const R = 7;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      if (Math.abs(x) + Math.abs(y) > R + 3) continue;
      const p = tileToScreen(x, y);
      this.add.image(cx + p.x, cy + p.y, `floor${(((x * 7 + y * 3) % 4) + 4) % 4}`).setDepth(-10000).setAlpha(Math.max(0.15, 1 - (Math.abs(x) + Math.abs(y)) / (R + 4)));
    }
    const fire = tileToScreen(1, 1);
    const glow = this.add.image(cx + fire.x, cy + fire.y, 'disc').setTint(0xff8a2a).setAlpha(0.35).setScale(2.4, 2.4).setBlendMode(Phaser.BlendModes.ADD).setDepth(-5000);
    this.tweens.add({ targets: glow, alpha: 0.22, scaleX: 2.2, scaleY: 2.2, duration: 400, yoyo: true, repeat: -1 });
    const flame = this.add.image(cx + fire.x, cy + fire.y - 8, 'spark').setTint(0xffa040).setScale(2.2, 3).setBlendMode(Phaser.BlendModes.ADD).setDepth(depthOf(1, 1));
    this.tweens.add({ targets: flame, scaleY: 3.6, alpha: 0.8, duration: 180, yoyo: true, repeat: -1 });
    const hero = tileToScreen(-0.5, 0.6);
    this.add.image(cx + hero.x, cy + hero.y, 'shadow');
    this.add.image(cx + hero.x, cy + hero.y, 'warrior').setOrigin(0.5, 90 / 96).setDepth(depthOf(-0.5, 0.6));
    const grave = tileToScreen(-4, 1);
    this.add.image(cx + grave.x, cy + grave.y, 'floor_grave').setOrigin(0.5, 38 / 54);
    const g2 = tileToScreen(3, -3);
    this.add.image(cx + g2.x, cy + g2.y, 'floor_grave').setOrigin(0.5, 38 / 54);
    const portal = tileToScreen(3, 2);
    const pt = this.add.image(cx + portal.x, cy + portal.y, 'portal').setOrigin(0.5, 0.9).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: pt, alpha: 0.7, duration: 900, yoyo: true, repeat: -1 });
  }

  private render() {
    const root = this.root;
    this.board?.destroy(); this.board = null;
    clear(root);
    el('div', 'town-title', root, 'RUNE · ARPG<small>룬 파밍 핵앤슬래시 v0.3.0</small>');
    const st = profile.stats;
    el('div', 'town-stats hint', root, `런 ${st.runs} · 탈출 ${st.extracts} · 사망 ${st.deaths} · 보스 ${st.bossKills} · 최고 깊이 ${st.maxDepth} · 도감 ${profile.codex.length}`);

    // ---- 왼쪽: 창고 · 반입 장비 ----
    const left = el('div', 'panel town-stash', root);
    el('h2', '', left, '창고 · 반입 장비');
    el('div', 'town-gold', left, `은행 골드 <b>${profile.gold}</b>`);
    const body = el('div', 'stash-body', left);
    const eqCol = el('div', 'stash-eq', body);
    el('div', 'town-sec', eqCol, '반입 장비 <span class="hint">— 죽으면 잃는다</span>');
    this.board = new ItemBoard({
      equipment: () => profile.loadout,
      level: () => 1,
      onChanged: () => { persist(); playSfx('ui'); this.renderButtons(); },
      panelSelector: '.town-stash',
      hint: (it, where) => it.kind === 'equip' ? (where === 'grid' ? '우클릭: 반입 장비로' : '우클릭: 창고로') : undefined,
    });
    this.board.mountEquip(eqCol);
    const kit = el('button', 'btn small kit', eqCol, '기본 보급 받기 (무료)');
    kit.title = '짧은 검·누빈 갑옷·버클러. 빈 반입 슬롯에 장착하고, 이미 차 있으면 창고로 넣습니다. 무제한.';
    kit.onclick = () => { const n = grantBasicKit(profile); persist(); playSfx('ui'); toast(n ? `기본 보급 ${n}개 지급` : '빈 자리가 없습니다'); this.render(); };
    const stCol = el('div', 'stash-grid-col', body);
    el('div', 'town-sec', stCol, `창고 <span class="hint">${profile.stash.cols}×${profile.stash.rows}</span>`);
    this.board.mountGrid(stCol, { id: 'stash', inv: profile.stash });
    this.board.render();

    // ---- 오른쪽: 룬 · 주머니 · 출발 ----
    const panel = el('div', 'panel town-panel', root);
    el('h2', '', panel, '룬 창고');
    const store = el('div', 'rune-store', panel);
    for (const r of RUNES.filter((x) => runeImplemented(x.id) || (profile.runeStorage[x.id] ?? 0) > 0)) {
      const n = profile.runeStorage[r.id] ?? 0;
      const cell = el('div', `rune-cell ${n ? '' : 'empty'}`, store);
      el('div', 'g', cell, r.glyph);
      el('div', 'nm', cell, r.name);
      el('div', 'cnt', cell, `×${n}`);
      const target = synthTarget(r.id);
      const btn = el('button', 'btn synth', cell, target ? `합성 → ${target.name}` : '합성 불가');
      btn.disabled = !target || n < SYNTH_COST;
      btn.title = target ? `${r.name} ${SYNTH_COST}개 → ${target.name} 1개` : '다음 순번 룬은 아직 효과가 없습니다';
      btn.onclick = (e) => {
        e.stopPropagation();
        const res = synthesize(profile, r.id);
        if (res) { persist(); playSfx('runeword'); toast(`합성 성공: ${getRune(res).name} 룬 획득`); this.render(); }
      };
      cell.onclick = () => {
        if (!n) return;
        if (!putInPouch(profile, r.id)) { toast('룬 주머니가 가득 찼습니다'); return; }
        persist(); playSfx('ui'); this.render();
      };
      this.attachRuneTooltip(cell, r.id);
    }

    const size = pouchSize(profile);
    el('div', 'town-sec', panel, `룬 주머니 <span class="hint">(${size}칸 · 클릭: 창고로 · 출발 시 가방으로 · 죽으면 잃음)</span>`);
    const pouch = el('div', 'pouch', panel);
    for (let i = 0; i < size; i++) {
      const id = profile.pouch[i];
      const slot = el('div', `pouch-slot ${id ? 'full' : ''}`, pouch, id ? `<div class="g">${getRune(id).glyph}</div><div class="nm">${getRune(id).name}</div>` : '<div class="nm">비어 있음</div>');
      if (id) {
        slot.onclick = () => { removeFromPouch(profile, i); persist(); playSfx('ui'); this.render(); };
        this.attachRuneTooltip(slot, id);
      }
    }
    el('div', 'town-sec', panel, `안전 주머니 <span class="hint">${profile.safePouch.cols}×${profile.safePouch.rows} · 판 중에 넣은 것은 죽어도 창고로 돌아온다 (출발 시 비움)</span>`);

    this.btnBox = el('div', 'town-btns', panel);
    this.renderButtons();
    const action = profile.settings.controlMode === 'action';
    const sys = el('div', 'town-sys', root);
    const fs = el('button', 'btn small', sys, '전체 화면 (F11)');
    fs.onclick = () => { void toggleFullscreen(); };
    if (isDesktop) {
      const q = el('button', 'btn small', sys, '게임 종료');
      q.onclick = () => quitGame();
    }
    el('div', 'hint town-help', panel, action
      ? '조작: WASD 이동 · 좌클릭(유지) 공격 · Space 구르기 · Q/E/R/F 스킬 · I 인벤토리 · K 도감 · Alt 아이템 이름'
      : '조작: 좌클릭 이동/공격 · Space 구르기 · Q/W/E/R 스킬 · I 인벤토리 · K 도감 · Alt 아이템 이름');
  }

  private btnBox: HTMLDivElement | null = null;
  private renderButtons() {
    const btns = this.btnBox;
    if (!btns) return;
    clear(btns);
    const codexBtn = el('button', 'btn', btns, '도감 (K)');
    codexBtn.onclick = () => this.codex.toggle();
    const action = profile.settings.controlMode === 'action';
    const modeBtn = el('button', 'btn', btns, `조작: ${action ? '액션' : '클래식'} ⇄`);
    modeBtn.title = '액션: WASD 이동 + 좌클릭 유지로 커서 방향 연속 공격 / 클래식: 디아블로식 클릭 이동·공격';
    modeBtn.onclick = () => { profile.settings.controlMode = action ? 'classic' : 'action'; persist(); playSfx('ui'); this.render(); };
    const go = el('button', 'btn go', btns, '출발 — 1막: 묘지 ▶');
    go.title = loadoutEmpty(profile) ? '반입 장비가 없으면 기본 보급을 자동으로 장착합니다' : '반입 장비를 들고 출발합니다. 죽으면 잃습니다.';
    go.onclick = () => this.depart();
  }

  private attachRuneTooltip(node: HTMLElement, runeId: string) {
    node.addEventListener('mouseenter', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml({ kind: 'rune', uid: -1, runeId }), p.x, p.y); });
    node.addEventListener('mousemove', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.move(p.x, p.y); });
    node.addEventListener('mouseleave', () => tooltip.hide());
  }

  depart() {
    newRun();
    const dep = departLoadout(profile);
    run.equipment = dep.equipment;
    if (dep.autoKit) toast('반입 장비가 없어 기본 보급을 장착했습니다');
    for (const r of profile.pouch) run.inventory.add(createRune(r));
    profile.pouch = [];
    profile.stats.maxDepth = Math.max(profile.stats.maxDepth, 1);
    profile.stats.runs++;
    persist();
    playSfx('portal');
    this.cameras.main.fadeOut(250, 0, 0, 0);
    this.time.delayedCall(260, () => this.scene.start('Game'));
  }
}
