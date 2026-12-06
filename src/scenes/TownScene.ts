// 베이스캠프: 석판 보관함 · 석판 가방(3칸) · 합성 · 도감 · 출발
import Phaser from 'phaser';
import { depthOf, tileToScreen } from '../core/iso';
import { RUNES, getRune } from '../core/data';
import { pouchSize, putInPouch, removeFromPouch, SYNTH_COST, synthesize, synthTarget } from '../core/save';
import { departLoadout, grantBasicKit, loadoutEmpty } from '../core/extraction';
import { runeImplemented } from '../core/items';
import { ItemBoard } from '../ui/ItemBoard';
import { createRelic, donate, finalAuthentic } from '../core/relic';
import { renderAppraiser, renderCollector, renderFacilities, renderGamble, renderMuseum, renderQuests, renderVendor, type HideoutCtx } from '../ui/HideoutPanels';
import { fillQuests, fillRequests, refreshStock } from '../core/hideout';

type TownTab = 'runes' | 'smith' | 'vendor' | 'collector' | 'quests' | 'facilities' | 'gamble' | 'appraiser' | 'museum';
const TOWN_TABS: [TownTab, string, string][] = [
  ['runes', '𓂀', '석판 보관함'], ['smith', '⚒', '정비 작업대'], ['vendor', '⚖', '보급관'], ['collector', '♜', '개인 수집가'],
  ['quests', '✉', '후원 재단'], ['facilities', '▲', '시설'], ['gamble', '⚄', '암시장'], ['appraiser', '⌕', '감정사'], ['museum', '⌂', '박물관'],
];
/** 탭 → 튜토리얼 id (암시장은 하위 탭마다 HideoutPanels에서) */
const TAB_TUT: Partial<Record<TownTab, string>> = { runes: 'tablets', smith: 'smith', vendor: 'vendor', collector: 'collector', quests: 'quests', facilities: 'facilities', appraiser: 'appraiser', museum: 'museum' };
/** 창고 아이템 클릭으로 선택하는 탭 */
const PICK_TABS: TownTab[] = ['smith', 'vendor', 'gamble', 'museum'];
import { Inventory } from '../core/inventory';
import { codexCount, codexTotal } from '../core/resonance';
import { dismantleCost, mainRerollCost, rerollMainSkill } from '../core/blacksmith';
import { weaponTypeOf } from '../core/weapons';
import { getSkill as getSkillDef } from '../core/data';
import { BLACKSMITH, canPunch, dismantle, dismantleRecoverCount, expandStash, punchSocket, qualityUpgradeInfo, reroll, rerollCost, socketPunchCost, stashExpandCost, upgradeQuality, type SmithResult } from '../core/blacksmith';
import { isSupply, itemColorKey, itemDisplayName, maxSocketsFor, supplyBlock } from '../core/items';
import { getDepth, getQuality } from '../core/data';
import { RARITY_CSS } from '../view/textures';
import { escapeHtml } from '../ui/dom';
import type { EquipItem } from '../core/types';
import { persist, profile } from '../game/profile';
import { newRun, run } from '../game/RunState';
import { createConsumable, createItem, createRune, generateItem } from '../core/items';
import { socketRune } from '../core/runewords';
import { addRunes } from '../core/save';
import { rng } from '../core/rng';
import { clear, el, toUi, uiRoot } from '../ui/dom';
import { CodexPanel } from '../ui/CodexPanel';
import { itemTooltipHtml, tooltip } from '../ui/Tooltip';
import { toast } from '../ui/Notify';
import { playSfx, setHeartbeat, startAmbient } from '../audio/sfx';
import { VIEW } from '../config';
import { ensureBiomeTextures } from '../view/textures';
import { isDesktop, quitGame, toggleFullscreen } from '../platform';
import { uiStack } from '../ui/UiStack';
import { showMenu, confirmBox, type MenuItem } from '../ui/ContextMenu';
import { openBulkCleanup } from '../ui/BulkCleanup';
import { helpButton, showTutorial, tutorialHooks, clearTutorialQueue } from '../ui/Tutorial';
import { altCost, formatMaterials, hasMaterials, MATERIAL_IDS, materialName, overflowBlocksDeparture, overflowToStash, salvage, salvagePreview, toggleLock } from '../core/salvage';
import { sell, sellPrice } from '../core/hideout';
import { removeOwned } from '../ui/HideoutPanels';
import { iconUrlCached } from '../view/icons';
import type { Item, Slot } from '../core/types';
import { PauseMenu } from '../ui/PauseMenu';
import { actionOfKey, codeToKey } from '../core/keybinds';
import { currentKeymap, keyOf, skillKeyLabels } from '../game/keys';

export class TownScene extends Phaser.Scene {
  private root!: HTMLDivElement;
  private codex!: CodexPanel;
  private board: ItemBoard | null = null;
  constructor() { super('Town'); }

  create(data?: { openBulk?: boolean }) {
    startAmbient('town'); setHeartbeat(0);
    this.cameras.main.setZoom(VIEW.zoom).centerOn(VIEW.logicalW / 2, VIEW.logicalH / 2);
    this.drawBackdrop();
    this.root = el('div', 'town', uiRoot());
    if (!profile.vendor.stock.length && profile.stats.runs === 0) refreshStock(profile, rng);
    fillQuests(profile, rng); if (profile.stats.extracts > 0) fillRequests(profile, rng);
    this.codex = new CodexPanel();
    this.render();
    uiStack.clear();
    let last = { code: '', ts: -1 };
    this.input.keyboard!.on('keydown', (e: KeyboardEvent) => {
      if (e.code === last.code && e.timeStamp === last.ts) return;   // 같은 이벤트 중복 처리 방지
      last = { code: e.code, ts: e.timeStamp };
      const key = codeToKey(e.code);
      if (key === 'ESCAPE') { this.onEsc(); return; }
      if (this.pause || e.repeat) return;
      if (actionOfKey(currentKeymap(), key) === 'codex') this.codex.toggle();
    });
    tutorialHooks.onOpen = null; tutorialHooks.onClose = null;
    this.time.delayedCall(400, () => { showTutorial('camp'); showTutorial('stash'); });
    if (data?.openBulk) this.time.delayedCall(250, () => openBulkCleanup(() => this.render()));
    this.events.once('shutdown', () => { this.board?.destroy(); this.root.remove(); this.codex.destroy(); this.pause?.root.remove(); this.pause = null; clearTutorialQueue(); uiStack.clear(); tooltip.hide(); });
    (window as unknown as { __debug: Record<string, unknown> }).__debug = Object.assign(
      (window as unknown as { __debug?: Record<string, unknown> }).__debug ?? {},
      {
        depart: () => this.depart(),
        grantRunes: () => {
          for (const [r, n] of [['scarab', 4], ['bull', 2], ['scorpion', 3], ['flame', 2], ['falcon', 1], ['scales', 1], ['ankh', 2], ['moon', 1]] as const)
            profile.runeStorage[r] = (profile.runeStorage[r] ?? 0) + n;
          putInPouch(profile, 'flame'); putInPouch(profile, 'falcon');
          persist(); this.render();
        },
        smithDemo: () => {
          const rw = createItem('iron_plate_shield', 'normal', 3); rw.quality = 'superior';
          for (const r of ['scorpion', 'bull', 'scorpion']) socketRune(rw, r);
          profile.stash.add(rw);
          const axe = createItem('dig_pickaxe', 'normal', 1); axe.quality = 'elite'; profile.stash.add(axe);
          profile.gold += 3000; addRunes(profile, ['scorpion', 'scorpion']);
          this.tab = 'smith'; this.selected = rw; persist(); this.render();
        },
        hideoutDemo: () => {
          profile.gold += 6000; profile.crystals += 14;
          profile.stash.add(createConsumable('sealed_chest', 3)); profile.stash.add(createConsumable('sealed_chest', 1));
          for (let i = 0; i < 3; i++) profile.stash.add(generateItem(rng, { rarity: 'rare', depth: 2 }));
          addRunes(profile, ['scarab', 'scarab', 'bull', 'flame', 'flame', 'flame']);
          refreshStock(profile, rng); fillRequests(profile, rng); fillQuests(profile, rng);
          if (profile.quests[0]) profile.quests[0].done = true;
          profile.records.jackpots.unshift({ kind: 'gambler', text: '암시장 상인 — 실종된 발굴반장의 곡괭이', at: Date.now() });
          persist(); this.render();
        },
        setTab: (t: TownTab) => { this.tab = t; this.render(); },
        relicDemo: () => {
          profile.gold += 3000;
          const stages = [0, 1, 2, 3];
          for (const st of stages) { const r = createRelic(rng, 3); r.relic!.stage = st; profile.stash.add(r); }
          for (let i = 0; i < 6; i++) { const r = createRelic(rng, 4); r.relic!.stage = 3; if (finalAuthentic(r)) { donate(profile, r, itemDisplayName(r)); } }
          profile.gallery.push(generateItem(rng, { rarity: 'unique', depth: 4 }));
          persist(); this.render();
        },
        selectStash: (i: number) => { this.selected = profile.stash.items().filter((x) => x.kind === 'equip')[i] as EquipItem; this.render(); },
        smithSelect: (i: number) => { this.selected = profile.stash.items()[i] as EquipItem; this.render(); },
        stockStash: (n = 6) => {
          const rar = ['rare', 'magic', 'unique', 'normal', 'magic', 'rare', 'normal', 'magic'] as const;
          for (let i = 0; i < n; i++) profile.stash.add(generateItem(rng, { rarity: rar[i % rar.length], depth: 2 }));
          profile.gold += 350;
          persist(); this.render();
        },
        materials: () => ({ ...profile.materials }),
        cleanupDemo: () => {
          profile.materials = { scrap: 14, parts: 6, essence: 1 };
          for (let i = 0; i < 3; i++) profile.overflow.push(generateItem(rng, { rarity: i === 2 ? 'rare' : 'magic', depth: 2 }));
          profile.junkCart = { offers: [{ slot: 'gloves', rarity: 'magic', left: 2 }, { slot: 'helm', rarity: 'normal', left: 2 }, { slot: 'weapon', rarity: 'rare', left: 1 }], arrivedAt: 3 };
          for (const [b, r] of [['leather_gloves', 'magic'], ['pith_helmet', 'normal'], ['rusty_machete', 'rare']] as const) profile.stash.add(generateItem(rng, { rarity: r, baseId: b }));
          persist(); this.render();
        },
        profileSummary: () => ({ gold: profile.gold, stash: profile.stash.entries.length, loadout: Object.values(profile.loadout).filter(Boolean).length, runes: { ...profile.runeStorage }, stats: { ...profile.stats } }),
      },
    );
  }

  /** 베이스캠프 배경: 작은 광장 + 모닥불 + 전사 */
  private drawBackdrop() {
    const cx = 640, cy = 165;
    ensureBiomeTextures(this, 0, getDepth(1).biome);   // 사막 베이스캠프: 모래 무덤 바이옴 바닥
    const R = 7;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      if (Math.abs(x) + Math.abs(y) > R + 3) continue;
      const p = tileToScreen(x, y);
      this.add.image(cx + p.x, cy + p.y, `floor_b0_${(((x * 7 + y * 3) % 4) + 4) % 4}`).setDepth(-10000).setAlpha(Math.max(0.15, 1 - (Math.abs(x) + Math.abs(y)) / (R + 4)));
    }
    const fire = tileToScreen(1, 1);
    const glow = this.add.image(cx + fire.x, cy + fire.y, 'disc').setTint(0xff8a2a).setAlpha(0.35).setScale(2.4, 2.4).setBlendMode(Phaser.BlendModes.ADD).setDepth(-5000);
    this.tweens.add({ targets: glow, alpha: 0.22, scaleX: 2.2, scaleY: 2.2, duration: 400, yoyo: true, repeat: -1 });
    const flame = this.add.image(cx + fire.x, cy + fire.y - 8, 'spark').setTint(0xffa040).setScale(2.2, 3).setBlendMode(Phaser.BlendModes.ADD).setDepth(depthOf(1, 1));
    this.tweens.add({ targets: flame, scaleY: 3.6, alpha: 0.8, duration: 180, yoyo: true, repeat: -1 });
    const hero = tileToScreen(-0.5, 0.6);
    this.add.image(cx + hero.x, cy + hero.y, 'shadow');
    this.add.image(cx + hero.x, cy + hero.y, 'player', 'idle_se_0').setOrigin(0.5, 59 / 64).setScale(1.5).setDepth(depthOf(-0.5, 0.6));
    const grave = tileToScreen(-4, 1);
    this.add.image(cx + grave.x, cy + grave.y, 'decor_jar').setOrigin(0.5, 56 / 72);
    // 원정대 천막
    const tent = this.add.graphics().setDepth(depthOf(-5, 3));
    const tp = tileToScreen(-5, 3);
    tent.fillStyle(0xb8a070); tent.fillTriangle(cx + tp.x - 46, cy + tp.y, cx + tp.x + 46, cy + tp.y, cx + tp.x, cy + tp.y - 56);
    tent.fillStyle(0x8a7450); tent.fillTriangle(cx + tp.x - 12, cy + tp.y, cx + tp.x + 12, cy + tp.y, cx + tp.x, cy + tp.y - 30);
    const g2 = tileToScreen(3, -3);
    this.add.image(cx + g2.x, cy + g2.y, 'decor_sarcophagus').setOrigin(0.5, 56 / 72);
    const portal = tileToScreen(3, 2);
    const pt = this.add.image(cx + portal.x, cy + portal.y, 'portal').setOrigin(0.5, 0.9).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: pt, alpha: 0.7, duration: 900, yoyo: true, repeat: -1 });
  }

  private render() {
    const root = this.root;
    this.board?.destroy(); this.board = null;
    clear(root);
    el('div', 'town-title', root, 'RUNE · ARPG<small>저주받은 원정대 — 다크 고고학 핵앤슬래시 v0.19.1</small>');
    const st = profile.stats;
    el('div', 'town-stats hint', root, `${profile.title ? `<b class="town-titlebadge">「${profile.title}」</b> ` : ''}런 ${st.runs} · 탈출 ${st.extracts} · 사망 ${st.deaths} · 보스 ${st.bossKills} · 최고 지하 ${st.maxDepth}층 · 도감 ${codexCount(profile)}/${codexTotal()}`);

    // ---- 왼쪽: 창고 · 반입 장비 ----
    const left = el('div', 'panel town-stash', root);
    helpButton(el('h2', '', left, '창고 · 반입 장비'), 'stash');
    el('div', 'town-gold', left, `은행 골드 <b>${profile.gold}</b>`);
    el('div', 'town-mats hint', left, MATERIAL_IDS.map((m) => `${materialName(m)} <b>${profile.materials[m]}</b>`).join(' · '));
    const bulkBtn = el('button', 'btn small bulk-btn', left, '일괄 정리');
    bulkBtn.onclick = () => { playSfx('ui'); openBulkCleanup(() => this.render()); };
    if (profile.overflow.length) this.renderOverflow(left);
    const body = el('div', 'stash-body', left);
    const eqCol = el('div', 'stash-eq', body);
    el('div', 'town-sec', eqCol, '반입 장비 <span class="hint">— 죽으면 잃는다</span>');
    this.board = new ItemBoard({
      equipment: () => profile.loadout,
      level: () => 1,
      onChanged: () => { persist(); playSfx('ui'); this.renderButtons(); },
      panelSelector: '.town-stash',
      hint: (it, where) => it.kind === 'equip' ? (PICK_TABS.includes(this.tab) ? '클릭: 선택' : where === 'grid' ? '우클릭: 반입 장비로' : '우클릭: 창고로') : undefined,
      onPick: (it) => { if (PICK_TABS.includes(this.tab) && it.kind === 'equip') { this.selected = it; playSfx('ui'); this.render(); } },
      onContextMenu: (it, where, e) => this.itemMenu(it, where, e),
    });
    this.board.selectedUid = this.selected?.uid ?? null;
    this.board.mountEquip(eqCol);
    const kit = el('button', 'btn small kit', eqCol, '기본 보급 받기 (무료)');
    kit.title = '짧은 검·누빈 작업복·버클러. 빈 반입 슬롯에만 장착합니다(보급품: 가치 없음 · 판매·분해·납품·기증 불가 · 창고 보관 불가).';
    kit.onclick = () => { const n = grantBasicKit(profile); persist(); playSfx('ui'); toast(n ? `기본 보급 ${n}개 지급` : '빈 자리가 없습니다'); this.render(); };
    const stCol = el('div', 'stash-grid-col', body);
    el('div', 'town-sec', stCol, `창고 <span class="hint">${profile.stash.cols}×${profile.stash.rows}</span>`);
    // v0.17.0 보급품은 창고에 둘 수 없다 (반입 장비 칸에만)
    let warnAt = 0;
    this.board.mountGrid(stCol, { id: 'stash', inv: profile.stash, accept: (it) => {
      if (!isSupply(it) || profile.stash.get(it.uid)) return true;
      if (performance.now() - warnAt > 1500) { warnAt = performance.now(); toast(supplyBlock(it, 'stash')!); }
      return false;
    } });
    this.board.render();

    // ---- 오른쪽: 석판 · 주머니 · 출발 ----
    const panel = el('div', 'panel town-panel', root);
    // 시설 아이콘 바 (베이스캠프 화면 상단)
    const bar = el('div', 'facility-bar', root);
    for (const [id, icon, label] of TOWN_TABS) {
      const t = el('div', `fac-btn ${this.tab === id ? 'on' : ''}`, bar, `<div class="fac-ic">${icon}</div><div class="fac-lb">${label}</div>`);
      const badge = this.tabBadge(id);
      if (badge) el('div', 'fac-badge', t, badge);
      t.onclick = () => { if (this.tab !== id) { this.tab = id; this.selected = null; playSfx('ui'); this.render(); const tid = TAB_TUT[id]; if (tid) showTutorial(tid); } };
    }
    const tutId = TAB_TUT[this.tab];
    const h2 = el('h2', '', panel, TOWN_TABS.find((x) => x[0] === this.tab)![2]);
    if (tutId) helpButton(h2, tutId);
    if (this.tab !== 'runes') uiStack.push({ id: 'town-tab', close: () => { this.tab = 'runes'; this.selected = null; this.render(); } });
    else uiStack.remove('town-tab');
    const tabBody = el('div', 'town-tab-body', panel);
    const ctx: HideoutCtx = { rerender: () => this.render(), selected: () => this.selected, select: (it) => { this.selected = it; } };
    if (this.tab === 'smith') this.renderSmith(tabBody);
    else if (this.tab === 'vendor') renderVendor(tabBody, ctx);
    else if (this.tab === 'collector') renderCollector(tabBody, ctx);
    else if (this.tab === 'quests') renderQuests(tabBody, ctx);
    else if (this.tab === 'facilities') renderFacilities(tabBody, ctx);
    else if (this.tab === 'gamble') renderGamble(tabBody, ctx);
    else if (this.tab === 'appraiser') renderAppraiser(tabBody, ctx);
    else if (this.tab === 'museum') renderMuseum(tabBody, ctx);
    else {
      const store = el('div', 'rune-store', tabBody);
      for (const r of RUNES.filter((x) => runeImplemented(x.id) || (profile.runeStorage[x.id] ?? 0) > 0)) {
        const n = profile.runeStorage[r.id] ?? 0;
        const cell = el('div', `rune-cell ${n ? '' : 'empty'}`, store);
        el('div', 'g', cell, r.glyph);
        el('div', 'nm', cell, r.name);
        el('div', 'cnt', cell, `×${n}`);
        const target = synthTarget(r.id);
        const btn = el('button', 'btn synth', cell, target ? `합성 → ${target.name}` : '합성 불가');
        btn.disabled = !target || n < SYNTH_COST;
        btn.title = target ? `${r.name} ${SYNTH_COST}개 → ${target.name} 1개` : '다음 순번 석판은 아직 효과가 없습니다';
        btn.onclick = (e) => {
          e.stopPropagation();
          const res = synthesize(profile, r.id);
          if (res) { persist(); playSfx('runeword'); toast(`합성 성공: ${getRune(res).name} 석판 획득`); this.render(); }
        };
        cell.onclick = () => {
          if (!n) return;
          if (!putInPouch(profile, r.id)) { toast('석판 가방가 가득 찼습니다'); return; }
          persist(); playSfx('ui'); this.render();
        };
        this.attachRuneTooltip(cell, r.id);
      }

      const size = pouchSize(profile);
      el('div', 'town-sec', tabBody, `석판 가방 <span class="hint">(${size}칸 · 클릭: 창고로 · 출발 시 가방으로 · 죽으면 잃음)</span>`);
      const pouch = el('div', 'pouch', tabBody);
      for (let i = 0; i < size; i++) {
        const id = profile.pouch[i];
        const slot = el('div', `pouch-slot ${id ? 'full' : ''}`, pouch, id ? `<div class="g">${getRune(id).glyph}</div><div class="nm">${getRune(id).name}</div>` : '<div class="nm">비어 있음</div>');
        if (id) {
          slot.onclick = () => { removeFromPouch(profile, i); persist(); playSfx('ui'); this.render(); };
          this.attachRuneTooltip(slot, id);
        }
      }
      el('div', 'town-sec', tabBody, `안전 주머니 <span class="hint">${profile.safePouch.cols}×${profile.safePouch.rows} · 판 중에 넣은 것은 죽어도 창고로 돌아온다 (출발 시 비움)</span>`);
    }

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
    const sk = skillKeyLabels().join('/');
    el('div', 'hint town-help', panel, action
      ? `조작: WASD 이동 · 좌클릭(유지) 공격 · ${keyOf('dash')} 구르기 · ${sk} 스킬 · ${keyOf('pickup')} 줍기 · ${keyOf('nearby')} 주변 · ${keyOf('inventory')} 가방 · ${keyOf('codex')} 도감 · Esc 메뉴`
      : `조작: 좌클릭 이동/공격 · Shift+클릭 제자리 공격 · ${keyOf('dash')} 구르기 · ${sk} 스킬 · ${keyOf('pickup')} 줍기 · ${keyOf('nearby')} 주변 · ${keyOf('inventory')} 가방 · ${keyOf('codex')} 도감 · Esc 메뉴`);
  }

  private pause: PauseMenu | null = null;
  /** ESC: 맨 위 패널(도감·감정 연출·시설 탭) 하나 닫기 → 없으면 일시정지 메뉴 */
  private onEsc() {
    if (this.pause?.isCapturing) return;
    if (uiStack.closeTop()) { playSfx('ui'); return; }
    this.pause = new PauseMenu({ inRun: false, onResume: () => { this.pause = null; }, onSettingsChanged: () => this.render() });
  }

  /** v0.11.0 우클릭 메뉴: 반입/창고 이동 · 판매 · 분해 · 버리기 · 잠금 */
  private itemMenu(it: Item, where: { slot?: Slot }, e: MouseEvent) {
    const pt = toUi(e.clientX, e.clientY);
    const locked = it.locked ? '잠긴 아이템입니다' : null;
    const done = (msg: string, sfx: 'gold' | 'runeword' | 'ui' = 'ui') => { persist(); playSfx(sfx); toast(msg); if (this.selected?.uid === it.uid) this.selected = null; this.render(); };
    const matText = (pv: NonNullable<ReturnType<typeof salvagePreview>>) => MATERIAL_IDS.filter((m) => pv.mats[m]).map((m) => `${materialName(m)} ${pv.mats[m]![0]}~${pv.mats[m]![1]}`).join(' · ');
    const items: MenuItem[] = [];
    if (it.kind === 'equip' && !where.slot) items.push({ label: '반입 장비로', action: () => { const b = this.board!; if (b.equipFrom(b.grids[0], it)) done('반입 장비로 옮겼습니다'); else toast('옮길 수 없습니다'); } });
    if (where.slot) items.push({ label: '창고로', disabled: supplyBlock(it, 'stash'), action: () => { if (this.board!.unequipTo(where.slot!, this.board!.grids[0])) done('창고로 옮겼습니다'); else toast('창고에 공간이 없습니다'); } });
    items.push({ label: '판매', hint: `${sellPrice(it)} 골드`, disabled: locked ?? supplyBlock(it, 'sell'), action: () => { if (removeOwned(it)) done(`판매 +${sell(profile, it)} 골드`, 'gold'); } });
    const pv = salvagePreview(it);
    items.push({ label: '분해', hint: pv ? `${matText(pv)}${pv.runes ? ` · 석판 ${pv.runes}개 회수` : ''}` : isSupply(it) ? '보급품' : '장비만', disabled: locked ?? supplyBlock(it, 'salvage') ?? (pv ? null : '장비만 분해할 수 있습니다'), action: () => {
      const doIt = () => { if (!removeOwned(it)) return; const r = salvage(profile, it, rng)!; done(`분해 — ${formatMaterials(r.mats) || '재료 없음'}${r.runes.length ? ` · 석판 ${r.runes.map((x) => getRune(x).name).join(', ')}` : ''}`, 'runeword'); };
      if (it.kind === 'equip' && pv && (it.rarity === 'rare' || it.rarity === 'unique' || it.runeword || it.socketed.length)) confirmBox('분해', `<b>${escapeHtml(itemDisplayName(it))}</b>을(를) 분해합니다.<br>얻는 것: ${matText(pv)}${pv.runes ? `<br>박힌 석판 ${it.socketed.length}개 중 <b>${pv.runes}개</b>만 무작위 회수` : ''}`, '분해', doIt);
      else doIt();
    } });
    items.push({ label: '버리기', danger: true, disabled: locked, action: () => confirmBox('버리기', `<b>${escapeHtml(itemDisplayName(it))}</b>을(를) 완전히 버립니다. 되돌릴 수 없습니다.`, '버리기', () => { if (removeOwned(it)) done('버렸습니다'); }) });
    items.push({ label: it.locked ? '잠금 해제' : '잠금', hint: it.locked ? '' : '판매·분해·버리기·일괄 정리에서 제외', action: () => { const v = toggleLock(it); done(v ? '잠갔습니다' : '잠금을 풀었습니다'); } });
    showMenu(pt.x, pt.y, itemDisplayName(it), items);
  }

  /** v0.11.0 임시 보관함: 창고가 가득 찬 채 탈출한 장비 (출발 전에 비워야 함) */
  private renderOverflow(parent: HTMLElement) {
    const box = el('div', 'overflow-box', parent);
    el('div', 'town-sec', box, `임시 보관함 ${profile.overflow.length}개 <span class="hint">— 창고가 가득 차서 여기 왔다. 출발 전에 비워야 한다</span>`);
    profile.overflow.forEach((it, i) => {
      const row = el('div', 'hx-row', box);
      const c = el('div', 'hx-item', row); const img = el('img', '', c); img.src = iconUrlCached(it);
      el('span', '', c, escapeHtml(itemDisplayName(it))).style.color = RARITY_CSS[itemColorKey(it)];
      c.addEventListener('mouseenter', (e) => { const q = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml(it), q.x, q.y); });
      c.addEventListener('mouseleave', () => tooltip.hide());
      const b1 = el('button', 'btn small', row, '창고로'); b1.onclick = () => { if (overflowToStash(profile, i)) { persist(); playSfx('ui'); this.render(); } else toast('창고에 공간이 없습니다'); };
      const b2 = el('button', 'btn small', row, `판매 ${sellPrice(it)}`); b2.onclick = () => { profile.overflow.splice(i, 1); sell(profile, it); persist(); playSfx('gold'); this.render(); };
      if (it.kind === 'equip') { const b3 = el('button', 'btn small', row, '분해'); b3.onclick = () => { profile.overflow.splice(i, 1); const r = salvage(profile, it, rng)!; persist(); playSfx('runeword'); toast(`분해 — ${formatMaterials(r.mats)}`); this.render(); }; }
    });
  }

  private btnBox: HTMLDivElement | null = null;
  private tab: TownTab = 'runes';
  /** 시설 아이콘의 알림 배지 (완료 의뢰·납품 가능·석관) */
  private tabBadge(id: TownTab): string {
    if (id === 'quests') { const n = profile.quests.filter((q) => q.done).length; return n ? String(n) : ''; }
    if (id === 'gamble') { const n = profile.stash.items().filter((x) => x.kind === 'consumable' && x.cid === 'sealed_chest').length; return n ? String(n) : ''; }
    if (id === 'collector') return profile.collector.length ? String(profile.collector.length) : '';
    if (id === 'appraiser') { const n = profile.stash.items().filter((x) => x.kind === 'consumable' && x.cid === 'relic').length; return n ? String(n) : ''; }
    return '';
  }
  private selected: EquipItem | null = null;

  /** 대장간 탭: 창고·반입 장비에서 클릭한 아이템에 작업 */
  private renderSmith(body: HTMLElement) {
    el('div', 'smith-gold', body, `은행 골드 <b>${profile.gold}</b>`);
    const it = this.selected && (profile.stash.get(this.selected.uid) || Object.values(profile.loadout).includes(this.selected)) ? this.selected : null;
    const sel = el('div', 'smith-sel', body);
    if (!it) el('div', 'hint', sel, '왼쪽 창고·반입 장비에서 아이템을 <b>클릭</b>해 선택하세요.');
    else {
      sel.innerHTML = `<div class="smith-name" style="color:${RARITY_CSS[itemColorKey(it)]}">${escapeHtml(itemDisplayName(it))}</div>`;
      sel.addEventListener('mouseenter', (e) => { const pt = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml(it), pt.x, pt.y); });
      sel.addEventListener('mouseleave', () => tooltip.hide());
    }
    const acts = el('div', 'smith-acts', body);
    /** alt: 골드 대신 재료로 내기 (base: 골드와 무관한 불가 사유) */
    const act = (title: string, desc: string, why: string | null, run: (useMat?: boolean) => SmithResult, alt?: { cost: ReturnType<typeof altCost>; base: string | null }) => {
      const row = el('div', `smith-act ${why && !(alt?.cost && !alt.base && hasMaterials(profile, alt.cost)) ? 'off' : ''}`, acts);
      el('div', 'smith-act-t', row, title);
      el('div', 'smith-act-d hint', row, (why ?? desc) + (alt?.cost && !alt.base ? ` <span class="mat-alt">또는 재료: ${formatMaterials(alt.cost)}</span>` : ''));
      const go = (useMat: boolean) => {
        const r = run(useMat);
        if (!r.ok) { toast(r.reason); playSfx('ui'); return; }
        persist();
        if (r.success === false) { toast(r.msg); playSfx('ui'); }
        else { toast(r.msg); playSfx('runeword'); }
        this.render();
      };
      const b = el('button', 'btn small', row, '실행');
      b.disabled = !!why; b.onclick = () => go(false);
      if (alt?.cost && !alt.base) {
        const m = el('button', 'btn small mat-btn', row, '재료로');
        m.disabled = !hasMaterials(profile, alt.cost); if (m.disabled) m.title = `재료 부족 (${formatMaterials(alt.cost)})`;
        m.onclick = () => go(true);
      }
    };
    const gold = (c: number) => (profile.gold < c ? `골드 부족 (${c})` : null);
    if (it && isSupply(it)) el('div', 'hint smith-supply', acts, supplyBlock(it, 'smith')!);
    if (it && !isSupply(it)) {
      const punchWhy = canPunch(it);
      const pc = socketPunchCost(it, profile);
      act('각인 홈 파기', `${pc} 골드 · 각인 홈 ${it.sockets} → ${it.sockets + 1} (최대 ${maxSocketsFor(it)})`, punchWhy ?? gold(pc), (u) => punchSocket(profile, it, u), { cost: altCost('socketPunch', it), base: punchWhy });
      const qi = qualityUpgradeInfo(it, profile);
      act('품질 올리기', qi ? `${qi.cost} 골드 · ${getQuality(it.quality).name || '일반'} → ${getQuality(qi.next).name} · 성공 ${Math.round(qi.chance * 100)}% (실패 시 골드만 소모)` : '',
        qi ? gold(qi.cost) : '이미 최고 품질', (u) => upgradeQuality(profile, it, rng, u), { cost: altCost('qualityUpgrade', it), base: qi ? (it.corrupted ? '저주' : null) : '최고' });
      const dn = dismantleRecoverCount(it.socketed.length);
      act('고대 주문 해체', `${dismantleCost(profile)} 골드 · 베이스로 되돌리고 석판 ${dn}개 무작위 회수`, it.runeword ? gold(dismantleCost(profile)) : '고대 주문 아이템만',
        (u) => dismantle(profile, it, rng, u), { cost: altCost('dismantle', it), base: it.runeword ? null : '아님' });
      const rc = rerollCost(it, profile);
      const have = rc.rune ? profile.runeStorage[rc.rune] ?? 0 : 0;
      act('재련 (수치 다시 굴림)', rc.rune ? `${rc.gold} 골드 + ${getRune(rc.rune).glyph} ${getRune(rc.rune).name} 석판 ${rc.runeCount}개 (보유 ${have})` : '',
        !it.runeword ? '고대 주문 아이템만' : have < rc.runeCount ? `${getRune(rc.rune!).name} 석판이 필요합니다` : gold(rc.gold), () => reroll(profile, it, rng));
    }
    if (it && !isSupply(it)) {
      const mc = mainRerollCost(it, profile);
      act('주력 스킬 재굴림', it.mainSkill ? `${mc} 골드 · 지금: ${getSkillDef(it.mainSkill).name} → 같은 무기 종류의 다른 주력` : '',
        weaponTypeOf(it) ? gold(mc) : '무기만', (u) => rerollMainSkill(profile, it, rng, u), { cost: altCost('mainReroll', it), base: weaponTypeOf(it) ? null : '무기만' });
    }
    const ec = stashExpandCost(profile);
    act('창고 확장', ec !== null ? `${ec} 골드 · 창고 ${profile.stash.cols}×${profile.stash.rows} → ×${profile.stash.rows + BLACKSMITH.stashExpand.rowsPerPurchase}` : '',
      ec === null ? '최대 확장' : gold(ec), () => expandStash(profile));
  }
  private renderButtons() {
    const btns = this.btnBox;
    if (!btns) return;
    clear(btns);
    const codexBtn = el('button', 'btn', btns, `도감 (${keyOf('codex')})`);
    codexBtn.onclick = () => this.codex.toggle();
    const action = profile.settings.controlMode === 'action';
    const modeBtn = el('button', 'btn', btns, `조작: ${action ? '액션' : '클래식'} ⇄`);
    modeBtn.title = '액션: WASD 이동 + 좌클릭 유지로 커서 방향 연속 공격 / 클래식: 디아블로식 클릭 이동·공격';
    modeBtn.onclick = () => { profile.settings.controlMode = action ? 'classic' : 'action'; persist(); playSfx('ui'); this.render(); };
    const go = el('button', 'btn go', btns, '출발 — 유적 탐사 ▶');
    go.title = loadoutEmpty(profile) ? '반입 장비가 없으면 기본 보급을 자동으로 장착합니다' : '반입 장비를 들고 출발합니다. 죽으면 잃습니다.';
    go.onclick = () => this.depart();
  }

  private attachRuneTooltip(node: HTMLElement, runeId: string) {
    node.addEventListener('mouseenter', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.show(itemTooltipHtml({ kind: 'rune', uid: -1, runeId }), p.x, p.y); });
    node.addEventListener('mousemove', (e) => { const p = toUi(e.clientX, e.clientY); tooltip.move(p.x, p.y); });
    node.addEventListener('mouseleave', () => tooltip.hide());
  }

  depart() {
    if (overflowBlocksDeparture(profile)) { toast(`임시 보관함에 장비 ${profile.overflow.length}개 — 창고로 옮기거나 처분한 뒤 출발하세요`, 3000); playSfx('fail'); return; }
    profile.questRerollUsed = 0;
    newRun();
    const dep = departLoadout(profile);
    run.equipment = dep.equipment;
    run.safePouch = new Inventory(profile.safePouch.cols, profile.safePouch.rows);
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
