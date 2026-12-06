// 런 진행 씬: 필드 1~3 → 보스방 → 탈출 밧줄. 맵마다 scene.restart()로 새로 만든다 (RunState는 유지).
import Phaser from 'phaser';
import { generateBossArena, generateField } from '../core/mapgen';
import { rng } from '../core/rng';
import { dist, tileToScreen, depthOf } from '../core/iso';
import { World } from '../game/World';
import { PlayerController } from '../game/PlayerController';
import { buildState, run, runHaul } from '../game/RunState';
import { LootManager, type GroundItem } from '../game/Loot';
import { populateField } from '../game/spawner';
import { Hud } from '../ui/Hud';
import { InventoryPanel } from '../ui/InventoryPanel';
import { CodexPanel } from '../ui/CodexPanel';
import { banner, toast } from '../ui/Notify';
import SKILLS_JSON from '../data/skills.json';
import { COMBAT_CFG, getReaction } from '../core/combat';
import { tooltip } from '../ui/Tooltip';
import { showGateConfirm, showLevelUp, type GateInfo, type GateMode } from '../ui/Overlays';
import { exploredPct, leftoverSummary, pickPortalSpots, shouldAskExit } from '../core/portals';
import { xpToNext } from '../core/stats';
import { CARDS, DROPTABLES, SKILL_CONFIG, UNIQUES, getDepth, getRune, getRuneword } from '../core/data';
import { createRune, generateItem, itemColorKey, itemDisplayName, itemValue, rollDrops, type Drop } from '../core/items';
import { socketRune } from '../core/runewords';
import { addFragment, discoverRuneword } from '../core/save';
import { createConsumable, createItem } from '../core/items';
import { isTwoHanded as isTwoHandedItem } from '../core/weapons';
import { settleDeath, settleExtract, summarizeHaul, type Settlement } from '../core/extraction';
import { describeQuest, evaluateQuests, fillQuests, fillRequests, refreshStock, updateRecords, type RunReport } from '../core/hideout';
import { appraise } from '../core/gamble';
import { identifyQuality } from '../core/items';
import { weaponTag } from '../core/weapons';
import { TrapSystem } from '../game/Traps';
import { activeResonances, applyMilestones, codexCount, discoverResonance, getResonance } from '../core/resonance';
import { RARITY_CSS } from '../view/textures';
import { applyChoice, rollChoices } from '../core/progression';
import { mainSkillOf, swapPreview, weaponTypeOf } from '../core/weapons';
import { getSkill as getSkillDef } from '../core/data';
import { escapeHtml } from '../ui/dom';
import type { EquipItem, Item } from '../core/types';
import { equipSlotFor, SLOT_NAMES } from '../core/types';
import type { Monster } from '../game/actors';
import { persist, profile } from '../game/profile';
import { playSfx, setHeartbeat, sfxStats, startAmbient } from '../audio/sfx';
import type { RunResult } from './ResultScene';
import { VIEW } from '../config';
import type { NearbyRow } from '../ui/InventoryPanel';
import { PauseMenu } from '../ui/PauseMenu';
import { clearTutorialQueue, closeTutorial, showTutorial, tutorialActive, tutorialHooks } from '../ui/Tutorial';
import { uiStack } from '../ui/UiStack';
import { CURSORS, type CursorKind } from '../ui/cursors';
import { actionOfKey, codeToKey, keyLabel, SKILL_ACTIONS } from '../core/keybinds';
import { currentKeymap } from '../game/keys';
import { CONTROLS, quickPickTarget, sortNearby } from '../core/controls';
import { Fx } from '../view/fx';
import FXCFG from '../data/fx.json';
import { iconUrlCached } from '../view/icons';
import { getBase } from '../core/data';
import { itemSize } from '../core/items';
import { BreakableSystem } from '../game/Breakables';
import { maybeJunkCart } from '../core/salvage';
import { ProcSystem } from '../game/Procs';
import { buildLinks, equipSourcesFor, equipSpecials, itemSkillLinks } from '../core/itemSkills';
import { SkillInfoPanel } from '../ui/SkillInfo';
import { LABELS } from '../core/labelLayout';
import { Minimap, MINIMAP, type MinimapIcon } from '../ui/Minimap';
import { RightClickSystem } from '../game/RightClick';
import { DigSystem } from '../game/Dig';
import { digPlanForFloor } from '../core/dig';
import { mouseButtonKey } from '../core/keybinds';
import { keyOf } from '../game/keys';
import { offhandKind } from '../core/rightClick';

const MAP_NAMES = ['유적 1구역', '유적 2구역', '유적 3구역', '대제사장의 방'];
const BOSS_MAP = 3;

const RAW_DT = typeof location !== 'undefined' && new URLSearchParams(location.search).has('rawdt');
const SIM_SPEED = Math.max(1, Math.min(8, Number(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('simspeed') ?? 1 : 1) || 1));

export class GameScene extends Phaser.Scene {
  world!: World;
  ctrl!: PlayerController;
  hud!: Hud;
  loot!: LootManager;
  inv!: InventoryPanel;
  codex!: CodexPanel;
  private modal: HTMLElement | null = null;   // 레벨업/탈출 밧줄/사망 오버레이
  private pendingLevelUps = 0;
  private exitPortal: { x: number; y: number; open: boolean; sprite?: Phaser.GameObjects.Image; label?: Phaser.GameObjects.Text } | null = null;
  /** v0.17.0 보스 처치 후 포탈 두 개 (탈출 밧줄 · 심연의 균열). 밟아도 아무 일 없고 클릭/E로 확인창 */
  private portals: { kind: 'rope' | 'rift'; x: number; y: number; sprite: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }[] = [];
  private portalSpots: [{ x: number; y: number }, { x: number; y: number }] | null = null;
  /** v0.17.0 포탈·출구 확인창 (닫을 수 있음 — ESC/머무른다) */
  private gate: { close: () => void; mode: GateMode } | null = null;
  /** 검증용 카운터: 확인창 열림·출구 통과 */
  readonly gateLog = { opened: 0, stayed: 0, went: 0 };
  static readonly INTERACT_R = 1.6;
  private leaving = false;
  private boss: Monster | null = null;
  private targetRing: Phaser.GameObjects.Image | null = null;
  private look = { x: 0, y: 0 };
  traps: TrapSystem | null = null;
  /** 봇 비교용: 함정 끄기 */
  static trapsDisabled = false;
  /** 봇 비교용: 파괴 오브젝트 끄기 */
  static breakablesDisabled = false;
  /** 봇 비교용: 다음 맵 생성 직전에 RNG 시드 고정 (한 번만) */
  static nextSeed: number | null = null;
  breakables: BreakableSystem | null = null;
  /** v0.18.0 우클릭 행동 · 발굴 */
  rc!: RightClickSystem;
  dig!: DigSystem;
  private blockMenu = (e: Event) => e.preventDefault();
  procs!: ProcSystem;
  skillInfo!: SkillInfoPanel;
  minimap!: Minimap;
  private mmT = 0;
  private facing = { x: 1, y: 1 };
  private lastPos = { x: 0, y: 0 };
  private codexAtStart = 0;
  /** 무너진 갱 (필드 맵) */
  private sealed: { x: number; y: number; ring: Phaser.GameObjects.Image; glyph: Phaser.GameObjects.Text; label: Phaser.GameObjects.Text } | null = null;
  private channel: { start: number; gfx: Phaser.GameObjects.Graphics } | null = null;
  /** v0.9.0 일시정지 메뉴 */
  private pause: PauseMenu | null = null;
  private pickupHeld = false;
  private pickupT = 0;
  private nearbyT = 0;
  private cursor: CursorKind = 'default';
  static readonly CHANNEL_TIME = 3;

  constructor() { super('Game'); }

  get isBossMap() { return run.mapIndex === BOSS_MAP; }

  create() {
    this.targetRing = null;
    this.modal = null; this.pendingLevelUps = 0; this.leaving = false; this.boss = null; this.exitPortal = null;
    this.portals = []; this.portalSpots = null; this.gate = null;
    this.sealed = null; this.channel = null; this.traps = null; this.pause = null; this.pickupHeld = false; this.breakables = null; this.mmT = 0;
    uiStack.clear();
    Fx.shakeScale = FXCFG.levels[profile.settings.shake] ?? 1; Fx.zoomEnabled = profile.settings.zoomFx;
    this.codexAtStart = codexCount(profile);
    if (GameScene.nextSeed !== null) { rng.reseed(GameScene.nextSeed); GameScene.nextSeed = null; }
    const map = this.isBossMap ? generateBossArena() : generateField(rng);
    this.world = new World(this, map);
    const p = this.world.spawnPlayer(map.start);
    this.ctrl = new PlayerController(this, this.world);
    this.ctrl.inputBlocked = () => !!this.modal || !!this.pause || !!this.gate;
    this.ctrl.attackBlocked = () => this.inv.isOpen || this.codex.isOpen;
    this.loot = new LootManager(this, this.world);
    this.hud = new Hud();
    this.hud.mapName = `지하 ${run.depth}층 · ${MAP_NAMES[run.mapIndex]}`;
    this.inv = new InventoryPanel({
      onChanged: () => this.onEquipmentChanged(),
      extraTooltip: (it, where) => this.weaponSwapTooltip(it, where),
      onDropToGround: (item) => this.dropItemToGround(item),
      getStats: () => this.world.player.stats,
      onSocket: (rune, target) => this.socket(rune, target),
    }, {
      rows: () => this.nearbyRows(),
      click: (id, e) => this.nearbyClick(id, e),
      take: (id) => { const gi = this.loot.byId(id); if (gi) this.afterTake(gi); },
      equip: (id) => { const gi = this.loot.byId(id); return !!gi && this.equipFromGround(gi); },
      pickAll: (skip) => this.pickAllNearby(skip),
    });
    this.codex = new CodexPanel();
    this.procs = new ProcSystem(this.world, this.ctrl.runner);
    this.skillInfo = new SkillInfoPanel(() => this.world.player, (it: Item) => this.flashItem(it));

    if (this.isBossMap) {
      const c = map.exit;
      this.boss = this.world.spawnMonster('cursed_high_priest', c);
      this.boss.aggro = false;
    } else {
      populateField(this.world);
      this.createExit(map.exit.x, map.exit.y, true);
      if (map.extract) this.createSealedExit(map.extract.x, map.extract.y);
      if (!GameScene.trapsDisabled) this.traps = new TrapSystem(this.world, this, run.depth);
      if (!GameScene.breakablesDisabled) this.breakables = new BreakableSystem(this.world, this, run.depth);
    }
    // v0.18.0 발굴 흔적: 층마다 정한 개수를 필드 구역 3곳에 나눈다 (보스방 없음)
    if (!run.digPlan || run.digPlan.depth !== run.depth) run.digPlan = { depth: run.depth, zones: digPlanForFloor(rng, run.depth) };
    this.dig = new DigSystem(this, this.world, this.isBossMap ? 0 : run.digPlan.zones[run.mapIndex] ?? 0);
    this.dig.opts = () => {
      const st = this.world.player.stats;
      return { assist: profile.settings.digAssist, pickaxe: weaponTypeOf(run.equipment.weapon) === 'pickaxe', luckPct: st.digLuckPct ?? 0, magicFind: st.magicFind, goldFind: st.goldFind, depth: run.depth };
    };
    this.dig.onReward = (at, drops) => { if (drops.length) this.loot.spawnDrops(at.x, at.y, drops); };
    this.dig.onFinished = (succ) => { run.digsTried++; if (succ > 0) run.digsDone++; };
    this.dig.onFirstSeen = () => showTutorial('first_dig');
    this.rc = new RightClickSystem(this, this.world, this.ctrl, this.dig);
    this.rc.revealTraps = (from, dir, range, half) => this.traps?.revealInCone(from, dir, range, half) ?? 0;
    // 우클릭(또는 지정한 마우스 버튼) — 원정 중에는 브라우저 메뉴를 막는다 (가방 우클릭 메뉴는 각 칸이 직접 처리)
    window.addEventListener('contextmenu', this.blockMenu);
    this.input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      const k = mouseButtonKey((ptr.event as MouseEvent | undefined)?.button ?? ptr.button);
      if (k && k === currentKeymap().rightClick && !this.pause && !this.modal && !this.gate) this.rc.down();
    });
    this.input.on('pointerup', (ptr: Phaser.Input.Pointer) => {
      const k = mouseButtonKey((ptr.event as MouseEvent | undefined)?.button ?? ptr.button);
      if (k && k === currentKeymap().rightClick) this.rc.up();
    });
    // 캔버스 밖에서 버튼을 떼도 끝나게
    this.input.on('pointerupoutside', (ptr: Phaser.Input.Pointer) => { if (mouseButtonKey(ptr.button) === currentKeymap().rightClick) this.rc.up(); });
    // 미니맵: 맵마다 안개 초기화 (RunState에 보관)
    run.revealed = new Uint8Array(map.width * map.height);
    const bio = getDepth(run.depth).biome;
    const lighten = (h: string, k: number) => { const c = Phaser.Display.Color.HexStringToColor(h); return Phaser.Display.Color.RGBToString(Math.min(255, c.red + (255 - c.red) * k) | 0, Math.min(255, c.green + (255 - c.green) * k) | 0, Math.min(255, c.blue + (255 - c.blue) * k) | 0); };
    this.minimap = new Minimap(map, run.revealed, { floor: lighten(bio.floor[0], 0.35), wall: bio.wall, accent: bio.accent }, profile.settings.minimapSize, profile.settings.minimap);
    this.lastPos = { x: p.x, y: p.y };

    const cam = this.cameras.main;
    const sp = tileToScreen(p.x, p.y);
    cam.centerOn(sp.x, sp.y);
    cam.setZoom(VIEW.zoom);
    cam.startFollow(p.view.root, true, 0.14, 0.14);
    cam.setRoundPixels(profile.settings.pixelCrisp);
    this.look = { x: 0, y: 0 };
    cam.fadeIn(300);

    // 좌클릭 판정 (v0.9.0): 보이는 라벨 → 상호작용 대상 → (몬스터는 컨트롤러가) → 숨은 아이템
    this.ctrl.clickResolver = (wx, wy, hidden) => {
      if (hidden) { const gi = this.loot.itemAtScreen(wx, wy, 'sprite'); return gi ? () => this.walkPickup(gi) : null; }
      const gi = this.loot.itemAtScreen(wx, wy, 'label');
      if (gi) return () => { this.dragPicked.clear(); this.dragPicked.add(gi.id); this.walkPickup(gi); };
      // v0.13.0 접힌 더미 라벨: 걸어가서 주변 패널(Tab)을 연다
      const pile = this.loot.pileAtScreen(wx, wy);
      if (pile) return () => { const p = this.world.player; const open = () => { if (!this.inv.isOpen) this.inv.toggle(true); }; if (Math.hypot(pile.x - p.x, pile.y - p.y) <= LABELS.reachRadius) open(); else this.ctrl.moveTo(pile, open, 1.4); };
      return this.interactAt(wx, wy);
    };
    this.loot.onAutoPickup = (gi) => this.tryPickup(gi, 'bag', true);
    // v0.17.0 상호작용 키(기본 E): 근처에 무너진 갱·출구·포탈이 있으면 스킬 대신 상호작용
    this.ctrl.keyInterceptor = (k) => k === currentKeymap().interact && this.tryInteract();

    this.world.on('monsterKilled', (m: Monster) => this.onMonsterKilled(m));
    // v0.15.0 상태 반응 도감 기록 · 기력 생성 반짝임
    this.world.on('reaction', (id: string) => {
      if (profile.reactions.includes(id)) return;
      profile.reactions.push(id); persist();
      toast(`📖 새 상태 반응 기록: ${getReaction(id).name} — 도감(K) › 상태 반응`, 3500);
    });
    this.world.on('manaGain', () => this.hud.manaSparkle());
    startAmbient(String(Math.min(4, run.depth)));
    this.world.on('skillCast', (id: string) => this.hud.pulseSlot(id));
    this.world.on('skillFail', (id: string, reason?: 'cd' | 'mana' | 'target' | 'locked', extra?: number) => { this.hud.pulseSlot(id, true); if (reason) this.hud.showFail(id, reason, extra); });
    this.world.on('goldPicked', (n: number) => { run.gold += n; });
    this.world.on('crystalPicked', (n: number) => { run.crystals += n; });
    this.world.on('playerDied', () => this.onPlayerDied());
    this.world.on('breakableBroken', (m: Monster) => this.onBreakableBroken(m));
    // v0.12.0 장비 발동
    this.world.on('playerHitMonster', (m: Monster) => this.procs.trigger('hit', m));
    this.world.on('playerDamaged', () => this.procs.trigger('struck'));
    this.world.on('playerDashed', () => this.procs.trigger('dash'));
    this.loot.onGlobe = () => this.storeGlobe();
    this.world.on('playerDamaged', () => { if (this.channel) this.cancelChannel('피격 — 탈출 취소'); });
    const kb = this.input.keyboard!;
    kb.addCapture('TAB');
    kb.on('keydown', (e: KeyboardEvent) => this.onKeyDown(e));
    kb.on('keyup', (e: KeyboardEvent) => this.onKeyUp(e));
    this.events.once('shutdown', () => this.cleanup());
    banner(`${MAP_NAMES[run.mapIndex]} · 지하 ${run.depth}층`, this.isBossMap ? '저주받은 대제사장이 잠들어 있다…' : run.depth > 1 ? `몬스터 ×${getDepth(run.depth).monsterMul.toFixed(1)} — 무너진 갱으로 언제든 나갈 수 있다` : '아래로 이어진 계단을 찾아라 · 무너진 갱으로 중간 탈출 가능', 1800, this.isBossMap ? '#c080ff' : '#e8d8b0');
    this.installDebug();
    this.syncEquipCards();
    this.time.delayedCall(600, () => this.checkResonances());
    // 튜토리얼: 원정 중에는 게임 일시정지
    tutorialHooks.onOpen = () => { if (!this.pause) this.setPaused(true); };
    tutorialHooks.onClose = () => { if (!this.pause) this.setPaused(false); };
    this.time.delayedCall(1700, () => showTutorial('run_start'));
    this.time.delayedCall(2600, () => showTutorial(`rc_${this.rc.equipAction()}`));   // v0.18.0 우클릭 행동 (보조구·무기별 한 번)
  }

  // ---------------- 무기 · 장비 ----------------
  /** 장비의 스킬 전용 옵션 → 카드 중첩으로 */
  private syncEquipCards() {
    const ec: Record<string, number> = {};
    for (const it of Object.values(run.equipment)) for (const sm of [it?.skillMod, it?.skillMod2]) if (sm) ec[sm.card] = (ec[sm.card] ?? 0) + sm.stacks;
    // v0.12.0 유니크 변형 부여 (변형 카드는 1장으로 취급, 전용 효과 __ 포함)
    const sp = equipSpecials(run.equipment);
    for (const g of sp.grants) ec[g.card] = Math.max(ec[g.card] ?? 0, 1);
    this.world.player.equipCards = ec;
    this.world.specials = sp;
    this.world.syncRigEquipment();
    run.potions = Math.min(run.potions, sp.potionSlots);
  }
  /** 구급 상자: 벨트에 빈 칸이 있으면 보관 (없으면 지금처럼 즉시 회복) */
  private storeGlobe(): boolean {
    const cap = this.world.specials?.potionSlots ?? 0;
    if (cap <= 0 || run.potions >= cap) return false;
    run.potions++;
    const p = this.world.player;
    this.world.fx.floatingText(p.x, p.y, p.view.height + 6, `구급 상자 ${run.potions}/${cap}`, '#ff8080', 14);
    return true;
  }
  /** 구급 상자 사용 (키 설정: 기본 1) */
  usePotion() {
    const p = this.world.player; const s = p.stats;
    if (p.dead || this.modal || this.pause) return;
    if (run.potions <= 0) { this.world.fx.floatingText(p.x, p.y, p.view.height, (this.world.specials?.potionSlots ?? 0) > 0 ? '구급 상자 없음' : '벨트가 없다', '#aaaaaa', 13); playSfx('fail'); return; }
    run.potions--;
    const heal = Math.round(p.maxHp * DROPTABLES.healthGlobe.healPct / 100 * (1 + (s.potionHealPct ?? 0) / 100));
    this.world.healPlayer(heal);
    this.world.fx.floatingText(p.x, p.y, p.view.height, `+${heal}`, '#60ff60', 16);
    this.world.fx.ring(p.x, p.y, 1, 0xff4040, 300, true);
    if (s.potionHastePct > 0) { p.buffs.push({ id: 'potion_haste', until: this.world.time + 3, effects: [{ stat: 'attackSpeedPct', value: s.potionHastePct }] }); this.world.markStatsDirty(); }
    if (s.potionManaPct > 0) p.mana = Math.min(s.maxMana, p.mana + s.maxMana * s.potionManaPct / 100);
    if ((p.equipCards['__potion_poison'] ?? 0) > 0) this.procs.cast('proc_venom', null);
    this.procs.trigger('potion');
    playSfx('pickup');
  }
  /** 스킬 정보 창에서 장비 줄을 누르면 그 장비를 가방/장비창에서 반짝 */
  flashItem(it: Item) {
    if (!this.inv.isOpen) this.inv.toggle(true);
    setTimeout(() => this.inv.flash(it.uid), 50);
  }
  private lastMain = '';
  onEquipmentChanged() {
    this.syncEquipCards();
    this.world.refreshStats(); this.hud.invalidateSlots(); this.checkResonances();
    this.hud.setEquipBoosts((id) => equipSourcesFor(run.equipment, id).map((s) => `${s.item.name}: ${s.text}`));
    this.skillInfo?.render();
    const main = mainSkillOf(run.equipment);
    if (this.lastMain && main !== this.lastMain) {
      const p = this.world.player;
      this.world.fx.callout(p.x, p.y, p.view.height + 10, `주력: ${getSkillDef(main).name}`, getSkillDef(main).color ?? '#ffffff');
      showTutorial('weapon_swap');
      p.combo = 0;
    }
    this.lastMain = main;
    if (this.rc) { const a = this.rc.equipAction(); if (a !== this.lastRc) { this.lastRc = a; showTutorial(`rc_${a}`); } }
  }
  private lastRc = '';
  /** 가방의 무기 툴팁: 바꾸면 주력·잠기는 스킬·다시 켜지는 카드 */
  private weaponSwapTooltip(it: Item, where: 'grid' | 'equip') {
    if (where !== 'grid' || it.kind !== 'equip' || !weaponTypeOf(it)) return '';
    const pv = swapPreview(run.equipment, it, run.skills, run.cards);
    const lines: string[] = [];
    lines.push(pv.mainChanges ? `주력 변경: ${getSkillDef(pv.curMain).name} → <b>${getSkillDef(pv.nextMain).name}</b>` : `주력 유지: ${getSkillDef(pv.nextMain).name}`);
    if (pv.restoredCards) lines.push(`<span style="color:#9fe39f">보관 중인 주력 카드 ${pv.restoredCards}장이 다시 켜집니다</span>`);
    if (pv.locked.length) lines.push(`<span style="color:#ff8080">잠기는 스킬 ${pv.locked.length}개: ${pv.locked.map((s) => escapeHtml(getSkillDef(s).name)).join(', ')}</span>`);
    return `<div class="tt-swap"><div class="tt-cmp-title">이 무기로 바꾸면</div>${lines.map((l) => `<div>${l}</div>`).join('')}</div>`;
  }

  // ---------------- 주문 공명 · 도감 마일스톤 ----------------
  /** 활성 공명 중 처음 발동한 것을 도감에 등록하고 연출 */
  checkResonances() {
    for (const r of activeResonances(run.equipment)) {
      const before = codexCount(profile);
      if (!discoverResonance(profile, r.id)) continue;
      persist();
      const p = this.world.player; const fx = this.world.fx;
      playSfx('runeword');
      fx.ring(p.x, p.y, 3, 0xb080ff, 700, true);
      this.time.delayedCall(140, () => fx.ring(p.x, p.y, 4.2, 0xfff0b0, 800));
      fx.screenFlash(0xc8a0ff, 0.18, 220);
      fx.shake(0.006, 260);
      banner(`주문 공명 — ${r.name}`, `✦ 도감에 등록되었습니다 ✦ ${r.description}`, 3400, '#c8a0ff');
      this.codex.render();
      this.onCodexGrew(before);
    }
  }
  /** 도감 등록 수가 늘었을 때 마일스톤 해금 처리 */
  onCodexGrew(before: number) {
    const opened = applyMilestones(profile, before);
    if (!opened.length) return;
    persist();
    // 판 중 안전 주머니도 즉시 넓힌다
    run.safePouch.resize(profile.safePouch.cols, profile.safePouch.rows);
    this.inv.render();
    for (const m of opened) this.time.delayedCall(3600, () => toast(`📖 도감 마일스톤 ${m.count}종 달성 — ${m.text}`, 4000));
  }

  // ---------------- v0.9.0 키 설정 디스패처 · ESC · 일시정지 ----------------
  private lastKey = { code: '', ts: -1 };
  private onKeyDown(e: KeyboardEvent) {
    // 같은 이벤트가 두 번 처리되지 않게 (토글 키가 열렸다 바로 닫히는 것 방지)
    if (e.code === this.lastKey.code && e.timeStamp === this.lastKey.ts) return;
    this.lastKey = { code: e.code, ts: e.timeStamp };
    const key = codeToKey(e.code);
    if (key === 'ESCAPE') { this.onEsc(); return; }
    if (key === 'TAB') e.preventDefault?.();
    if (this.pause || this.leaving || this.gate) return;
    const action = actionOfKey(currentKeymap(), key);
    if (!action) return;
    const si = SKILL_ACTIONS.indexOf(action);
    if (si >= 0) { if (!e.repeat && !this.modal) this.ctrl.skillDown(si, key); return; }
    if (e.repeat || this.modal) return;
    switch (action) {
      case 'dash': this.ctrl.dashKey(); break;
      case 'pickup': this.pickupHeld = true; this.pickupT = CONTROLS.quickPickupRepeat; this.ctrl.cancelPickup(); this.quickPickup(); break;
      case 'inventory': case 'nearby': this.inv.toggle(); break;
      case 'codex': this.codex.toggle(); break;
      case 'map': this.toggleBigMap(); break;
      case 'potion': this.usePotion(); break;
      case 'skillInfo': this.skillInfo.toggle(); break;
      case 'interact': this.tryInteract(); break;
      case 'rightClick': this.rc.down(); break;
    }
  }
  private onKeyUp(e: KeyboardEvent) {
    const key = codeToKey(e.code);
    const action = actionOfKey(currentKeymap(), key);
    if (action === 'pickup') this.pickupHeld = false;
    if (action === 'rightClick') this.rc.up();
    const si = action ? SKILL_ACTIONS.indexOf(action) : -1;
    if (si >= 0) this.ctrl.skillUp(si);
  }
  /** ESC: 닫을 수 없는 선택창이면 흔들기 → 맨 위 패널 하나 닫기 → 없으면 일시정지 메뉴 */
  private onEsc() {
    if (this.pause?.isCapturing) return;
    if (tutorialActive()) { closeTutorial(); return; }
    if (this.modal) {
      this.modal.classList.remove('must-choose'); void this.modal.offsetWidth; this.modal.classList.add('must-choose');
      return;
    }
    if (uiStack.closeTop()) { playSfx('ui'); return; }
    if (this.leaving || this.world.player.dead) return;
    this.openPause();
  }
  private openPause() {
    if (this.pause) return;
    this.setPaused(true);
    this.pause = new PauseMenu({
      inRun: true,
      onResume: () => { this.pause = null; this.setPaused(false); },
      onAbandon: () => this.abandonRun(),
      onSettingsChanged: () => this.onSettingsChanged(),
    });
  }
  /** 월드·트윈·타이머 정지 */
  private setPaused(v: boolean) {
    this.ctrl.pointerDown = false; this.ctrl.pressKind = null; this.pickupHeld = false;
    if (v) this.rc?.up();
    if (v) { this.tweens.pauseAll(); this.time.paused = true; } else { this.tweens.resumeAll(); this.time.paused = false; }
  }
  onSettingsChanged() {
    this.hud.refreshKeys();
    this.minimap?.setVisible(profile.settings.minimap); this.minimap?.setSize(profile.settings.minimapSize); this.mmT = 0;
    Fx.shakeScale = FXCFG.levels[profile.settings.shake] ?? 1; Fx.zoomEnabled = profile.settings.zoomFx;
    this.cameras.main.setRoundPixels(profile.settings.pixelCrisp);
    this.world.rebuildPlayerArt();
    this.world.player.view.setBaseScale(profile.settings.pixelCrisp ? VIEW.playerSprite.crispScale : VIEW.playerSprite.scale);
  }
  private abandonRun() {
    const p = this.world.player;
    if (p.dead || this.leaving) return;
    p.hp = 0; p.dead = true;
    this.world.emit('playerDied');
  }
  /** 큰 지도 (M): 이동·전투는 계속, M·ESC로 닫기 */
  toggleBigMap() { this.minimap.toggleBig(); }

  /** 근처에 처음 나타난 것에 대한 튜토리얼 (무너진 갱·함정·파괴 오브젝트) */
  private tutT = 0;
  private checkTutorials() {
    this.tutT -= 1; if (this.tutT > 0) return; this.tutT = 20;
    const p = this.world.player; const near = (x: number, y: number, r: number) => Math.hypot(x - p.x, y - p.y) <= r;
    if (this.sealed && near(this.sealed.x, this.sealed.y, 6)) showTutorial('sealed');
    if (this.traps?.defs.some((d) => (d.kind === 'boulder' ? near((d.from.x + d.to.x) / 2, (d.from.y + d.to.y) / 2, 5) : near(d.at.x, d.at.y, 5)))) showTutorial('trap');
    if (this.breakables?.objects.some((m) => !m.dead && near(m.x, m.y, 4))) showTutorial('breakable');
  }

  // ---------------- v0.10.0 파괴 오브젝트 · 미니맵 ----------------
  private onBreakableBroken(m: Monster) {
    if (!this.breakables) return;
    const s = this.world.player.stats;
    const drops = this.breakables.onBroken(m, { magicFind: s.magicFind, goldFind: s.goldFind });
    run.breakablesBroken = (run.breakablesBroken ?? 0) + 1;
    if (m.breakable?.tier === 'rare' && !m.breakable.hazard) run.rareOpened = (run.rareOpened ?? 0) + 1;
    if (drops.length) this.loot.spawnDrops(m.x, m.y, drops);
    // v0.18.0 랜턴을 들고 있으면 기름통이 나오기도 한다
    if (!m.breakable?.hazard && offhandKind(run.equipment.shield) === 'lantern') { const oil = this.rc.rollBarrel(m.breakable?.tier ?? 'common'); if (oil > 0) this.rc.addOil(oil); }
  }
  /** 미니맵 아이콘: 밝혀진 곳의 출구·갱·희귀 이상 바닥 아이템·드문 오브젝트, 시야(밝히는 반경) 안의 정예·보스 */
  minimapIcons(): MinimapIcon[] {
    const mm = this.minimap; const p = this.world.player; const out: MinimapIcon[] = [];
    const ex = this.exitPortal;
    if (ex?.open && mm.isRevealed(ex.x, ex.y)) out.push({ kind: run.mapIndex + 1 === BOSS_MAP ? 'bossDoor' : 'exit', x: ex.x, y: ex.y });
    for (const po of this.portals) out.push({ kind: po.kind, x: po.x, y: po.y });
    if (this.sealed && mm.isRevealed(this.sealed.x, this.sealed.y)) out.push({ kind: 'sealed', x: this.sealed.x, y: this.sealed.y });
    for (const gi of this.loot.items) {
      const rank = this.loot.candidate(gi).rank;
      if (rank >= 6 && mm.isRevealed(gi.x, gi.y)) out.push({ kind: rank >= 8 ? 'unique' : 'item', x: gi.x, y: gi.y });
    }
    for (const m of this.breakables?.rareLeft() ?? []) if (mm.isRevealed(m.x, m.y)) out.push({ kind: 'rare', x: m.x, y: m.y });
    for (const s of this.dig?.minimapSites() ?? []) out.push({ kind: 'dig', x: s.x, y: s.y });   // v0.18.0 드러난 발굴 흔적
    const R = MINIMAP.revealRadius;
    for (const m of this.world.monsters) {
      if (m.dead || m.breakable || !(m.isElite || m.isBoss)) continue;
      if (Math.hypot(m.x - p.x, m.y - p.y) <= R) out.push({ kind: m.isBoss ? 'boss' : 'elite', x: m.x, y: m.y });
    }
    return out;
  }
  private updateMinimap(dt: number) {
    const p = this.world.player;
    const dx = p.x - this.lastPos.x, dy = p.y - this.lastPos.y;
    if (Math.hypot(dx, dy) > 0.02) { const l = Math.hypot(dx, dy); this.facing = { x: dx / l, y: dy / l }; }
    this.lastPos = { x: p.x, y: p.y };
    this.mmT -= dt * 1000;
    if (this.mmT > 0) return;
    this.mmT = MINIMAP.refreshMs;
    this.minimap.reveal(p);
    this.minimap.render(p, this.facing, this.minimapIcons());
  }

  // ---------------- v0.9.0 줍기 · 주변 패널 ----------------
  /** 커서 아래 상호작용 대상 (출구 · 무너진 갱) → 클릭 동작 */
  private interactAt(wx: number, wy: number): (() => void) | null {
    const ex = this.exitPortal;
    if (ex?.open && ex.sprite && Math.hypot(ex.sprite.x - wx, ex.sprite.y - 40 - wy) < 40) return () => this.walkThen(ex, () => this.openZoneGate());
    for (const po of this.portals) if (Math.hypot(po.sprite.x - wx, po.sprite.y - 40 - wy) < 40) return () => this.walkThen(po, () => this.openPortal(po.kind));
    const se = this.sealed;
    if (se && Math.hypot(se.ring.x - wx, se.ring.y - wy) < 36) {
      return () => { if (dist(this.world.player, se) <= 1.2) this.startChannel(); else this.ctrl.moveTo(se, () => this.startChannel()); };
    }
    return null;
  }
  /** 가까우면 바로, 멀면 걸어가서 (상호작용 반경 안에 들면) 실행 */
  private walkThen(t: { x: number; y: number }, f: () => void) {
    if (dist(this.world.player, t) <= GameScene.INTERACT_R) f();
    else this.ctrl.moveTo(t, f, GameScene.INTERACT_R - 0.2);
  }
  /** 상호작용 키: 가장 가까운 무너진 갱 · 출구 · 포탈 (반경 안). 처리했으면 true */
  tryInteract(): boolean {
    if (this.modal || this.gate || this.leaving || this.world.player.dead) return false;
    const p = this.world.player;
    if (this.sealed && !this.channel && dist(p, this.sealed) <= 1.2) { this.startChannel(); return true; }
    const ex = this.exitPortal;
    if (ex?.open && dist(p, ex) <= GameScene.INTERACT_R) { this.openZoneGate(); return true; }
    const po = this.portals.filter((x) => dist(p, x) <= GameScene.INTERACT_R).sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (po) { this.openPortal(po.kind); return true; }
    return false;
  }

  /** 걸어가서 줍기 (몬스터가 다가와도 이동을 끝내고 줍는다. 새 클릭·스킬·구르기·WASD가 들어오면 취소) */
  private walkPickup(gi: GroundItem) {
    // v0.13.0 집어 올리기 거리: reachRadius 안이면 걷지 않고 바로
    if (dist(this.world.player, gi) <= LABELS.reachRadius) { this.tryPickup(gi, 'bag', true); return; }
    this.ctrl.moveTo(gi, () => this.tryPickup(gi));
  }
  /** G 빠른 줍기: 반경 안 → 이동 없이 바로 (희귀 등급 우선), 밖 → 가장 가까운 것으로 걸어가서 */
  private quickPickup() {
    if (this.modal || this.pause || this.world.player.dead) return;
    const p = this.world.player;
    if (this.sealed && !this.channel && dist(p, this.sealed) <= 1.2) { this.startChannel(); return; }
    const t = quickPickTarget(this.loot.items.filter((g) => g.landed).map((g) => this.loot.candidate(g)), p);
    if (!t) return;
    const gi = this.loot.byId(t.id)!;
    if (t.walk) this.ctrl.moveTo(gi, () => this.tryPickup(gi));
    else this.tryPickup(gi, 'bag', true);
  }
  private nearbyRows(): NearbyRow[] {
    const p = this.world.player;
    const byId = new Map(this.loot.items.map((g) => [g.id, g]));
    return sortNearby(this.loot.items.filter((g) => g.landed).map((g) => this.loot.candidate(g)), p).map((c) => {
      const gi = byId.get(c.id)!; const d = gi.drop;
      if (d.type === 'item' || d.type === 'rune' || d.type === 'consumable') {
        const sz = itemSize(d.item);
        return { id: gi.id, name: itemDisplayName(d.item), color: RARITY_CSS[itemColorKey(d.item)], size: `${sz.w}×${sz.h}`, icon: iconUrlCached(d.item), item: d.item, equip: d.type === 'item' };
      }
      if (d.type === 'gold') return { id: gi.id, name: `${d.amount} 골드`, color: '#e8d070', size: '', icon: null, glyph: '◎', item: null, equip: false };
      return { id: gi.id, name: '해독 노트', color: '#e0c890', size: '', icon: null, glyph: '✎', item: null, equip: false };
    });
  }
  private nearbyClick(id: number, e: MouseEvent) {
    const gi = this.loot.byId(id); if (!gi) return;
    if (e.ctrlKey && gi.drop.type === 'item') { this.equipFromGround(gi); return; }
    this.tryPickup(gi, e.shiftKey ? 'safe' : 'bag', true);
  }
  private pickAllNearby(skipEquip: boolean) {
    for (const r of this.nearbyRows()) {
      if (skipEquip && r.equip) continue;
      const gi = this.loot.byId(r.id);
      if (gi && !this.tryPickup(gi, 'bag', true, true)) { this.bagFull(); break; }
    }
    this.inv.render();
  }
  /** 바닥 장비를 바로 장착 (기존 장비는 가방, 가방이 가득 차면 바닥으로) */
  equipFromGround(gi: GroundItem): boolean {
    if (gi.drop.type !== 'item') return false;
    const it = gi.drop.item;
    const board = this.inv.itemBoard; const bag = board.grids.find((g) => g.id === 'bag');
    if (bag && run.inventory.add(it)) {
      if (board.equipFrom(bag, it)) { this.loot.remove(gi); this.onEquipmentChanged(); this.inv.render(); playSfx('pickup'); return true; }
      run.inventory.remove(it.uid);
      return false;
    }
    const slot = equipSlotFor(getBase(it.baseId).slot, run.equipment);
    const prev = run.equipment[slot];
    if (isTwoHandedItem(it) && run.equipment.shield) { this.dropItemToGround(run.equipment.shield); run.equipment.shield = null; }
    if (slot === 'shield' && isTwoHandedItem(run.equipment.weapon)) { toast('양손 무기를 든 상태에서는 보조구를 장착할 수 없습니다'); return false; }
    run.equipment[slot] = it;
    this.loot.remove(gi);
    if (prev) this.dropItemToGround(prev);
    this.onEquipmentChanged(); this.inv.render(); playSfx('pickup');
    return true;
  }
  private bagFullAt = -9;
  /** 가방이 가득 찼을 때: 라벨이 붉게 흔들리고, 메시지는 1초에 한 번만 */
  private bagFull(gi?: GroundItem) {
    if (gi) this.loot.rejectFlash(gi);
    const now = this.time.now / 1000;
    if (now - this.bagFullAt < 1) return;
    this.bagFullAt = now;
    const p = this.world.player;
    this.world.fx.floatingText(p.x, p.y, p.view.height + 8, '가방이 가득 찼다', '#ff6060', 15);
    playSfx('fail');
  }
  // ---- v0.13.0 주운 결과: 머리 위 정해진 칸에 한 줄씩 ----
  private feed: { t: Phaser.GameObjects.Text; until: number; slot: number }[] = [];
  private dragPicked = new Set<number>();
  private pushFeed(text: string, color: string) {
    const used = new Set(this.feed.map((f) => f.slot));
    let slot = 0; while (used.has(slot) && slot < LABELS.feedLines - 1) slot++;
    const old = this.feed.find((f) => f.slot === slot); if (old) { old.t.destroy(); this.feed = this.feed.filter((f) => f !== old); }
    const t = this.add.text(0, 0, text, { fontFamily: '"Malgun Gothic", sans-serif', fontSize: '12px', color, stroke: '#000', strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(1e7 - 5);
    this.feed.push({ t, until: this.time.now / 1000 + LABELS.feedSec, slot });
  }
  private updateFeed() {
    const p = this.world.player; const sp = tileToScreen(p.x, p.y); const now = this.time.now / 1000;
    for (const f of this.feed) {
      f.t.setPosition(sp.x, sp.y - p.view.height - 26 - f.slot * 15);
      const left = f.until - now; f.t.setAlpha(Math.max(0, Math.min(1, left / 0.3)));
    }
    for (const f of this.feed) if (f.until <= now) f.t.destroy();
    this.feed = this.feed.filter((f) => f.until > now);
  }
  /** 바닥에서 치운 뒤 공통 처리 (석판 기록) */
  private afterTake(gi: GroundItem) {
    const d = gi.drop;
    if (d.type === 'item' || d.type === 'rune' || d.type === 'consumable') this.pushFeed(itemDisplayName(d.item), RARITY_CSS[itemColorKey(d.item)]);
    if (d.type === 'item' && d.item.rarity === 'normal' && d.item.sockets > 0) showTutorial('socket');
    if (d.type === 'item' && d.item.unid) showTutorial('unid');
    if (d.type === 'item') { const bl = buildLinks(d.item, { main: mainSkillOf(run.equipment), skills: run.skills }); if (bl.length) toast(`★ ${[...new Set(bl.map((l) => getSkillDef(l.skill).name))].join(' · ')} 강화 장비`, 2400); }
    if (d.type === 'rune') { run.runesFound.push(d.item.runeId); toast(`${getRune(d.item.runeId).glyph} ${getRune(d.item.runeId).name} 석판 획득`); }
    playSfx('pickup');
    this.loot.remove(gi);
  }
  /** 커서 모양: 라벨(손) → 상호작용(문) → 몬스터·파괴 오브젝트(검) → 숨은 아이템(손) → 기본 */
  private updateCursor() {
    const wx = this.ctrl.pointerWorld.x, wy = this.ctrl.pointerWorld.y;
    let k: CursorKind = 'default';
    if (!this.modal && !this.pause) {
      if (this.loot.itemAtScreen(wx, wy, 'label') || this.loot.pileAtScreen(wx, wy)) k = 'item';
      else if (this.interactAt(wx, wy) || this.dig?.siteUnder(this.ctrl.pointerTile)) k = 'interact';
      else if (this.ctrl.hovered) k = 'attack';
      else if (this.loot.itemAtScreen(wx, wy, 'sprite')) k = 'item';
    }
    if (k !== this.cursor) { this.cursor = k; this.game.canvas.style.cursor = CURSORS[k]; }
  }

  private cleanup() {
    this.game.canvas.style.cursor = '';
    clearTutorialQueue(); tutorialHooks.onOpen = null; tutorialHooks.onClose = null;
    this.pause?.root.remove(); this.pause = null;
    uiStack.clear();
    this.minimap?.destroy(); this.breakables?.destroy();
    this.traps?.destroy();
    window.removeEventListener('contextmenu', this.blockMenu);
    this.rc?.destroy(); this.dig?.destroy();
    this.skillInfo?.destroy();
    this.hud.destroy(); this.inv.destroy(); this.codex.destroy(); this.loot.destroy(); this.world.destroy();
    this.modal?.remove(); this.modal = null;
    tooltip.hide();
  }

  // ---------------- 출구 / 맵 이동 ----------------
  private createExit(x: number, y: number, open: boolean) {
    const p = tileToScreen(x, y);
    const sprite = this.add.image(p.x, p.y, 'portal').setOrigin(0.5, 0.92).setBlendMode(Phaser.BlendModes.ADD).setDepth(depthOf(x, y, 0.3));
    this.tweens.add({ targets: sprite, alpha: 0.65, scaleX: 0.92, duration: 800, yoyo: true, repeat: -1 });
    const next = run.mapIndex + 1;
    const key = keyLabel(currentKeymap().interact);
    const label = this.add.text(p.x, p.y - 96, next === BOSS_MAP ? `보스방 — 저주받은 대제사장 (${key})` : `▼ 지하 ${run.depth}층 다음 구역 (${key})`, {
      fontFamily: '"Malgun Gothic", sans-serif', fontSize: '14px', color: next === BOSS_MAP ? '#d8a0ff' : '#9fd0ff', stroke: '#000', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(1e7 - 20).setAlpha(0.6);
    if (next === BOSS_MAP) sprite.setTint(0xc080ff);
    this.exitPortal = { x, y, open, sprite, label };
  }

  /** 무너진 갱: 바닥 석판 문양 + 라벨. 위에서 E/클릭 → 3초 채널링 후 탈출 */
  private createSealedExit(x: number, y: number) {
    const p = tileToScreen(x, y);
    const ring = this.add.image(p.x, p.y, 'ring').setTint(0x7fd0ff).setScale(1.6, 1.6).setAlpha(0.8).setDepth(-3600).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: ring, alpha: 0.4, duration: 1100, yoyo: true, repeat: -1 });
    const glyph = this.add.text(p.x, p.y - 2, 'ᛉ', { fontFamily: '"Segoe UI Historic", "Segoe UI Symbol", serif', fontSize: '26px', color: '#bfe6ff', stroke: '#0a2a40', strokeThickness: 3 })
      .setOrigin(0.5).setScale(1, 0.6).setDepth(-3590);
    const label = this.add.text(p.x, p.y - 34, '무너진 갱 [E]', { fontFamily: '"Malgun Gothic", sans-serif', fontSize: '13px', color: '#9fd0ff', stroke: '#000', strokeThickness: 3 })
      .setOrigin(0.5).setDepth(1e7 - 20);
    this.sealed = { x, y, ring, glyph, label };
  }

  private startChannel() {
    if (this.channel || this.leaving || this.modal || this.world.player.dead || !this.sealed) return;
    if (dist(this.world.player, this.sealed) > 1.2) return;
    this.channel = { start: this.world.time, gfx: this.add.graphics().setDepth(1e7 - 30) };
    this.world.player.path = [];
    toast(`봉인 해제 중… ${GameScene.CHANNEL_TIME}초 (피격되거나 벗어나면 취소)`, 1600);
    playSfx('portal');
  }
  private cancelChannel(msg: string) {
    if (!this.channel) return;
    this.channel.gfx.destroy();
    this.channel = null;
    const p = this.world.player;
    this.world.fx.floatingText(p.x, p.y, p.view.height + 10, msg, '#ff8080', 14);
  }
  private updateChannel() {
    const c = this.channel; const se = this.sealed;
    if (!c || !se) return;
    const p = this.world.player;
    if (dist(p, se) > 1.4) { this.cancelChannel('탈출구를 벗어남 — 취소'); return; }
    const t = Math.min(1, (this.world.time - c.start) / GameScene.CHANNEL_TIME);
    const sp = tileToScreen(p.x, p.y);
    c.gfx.clear();
    c.gfx.lineStyle(5, 0x000000, 0.6).beginPath().arc(sp.x, sp.y - p.view.height - 18, 16, 0, Math.PI * 2).strokePath();
    c.gfx.lineStyle(4, 0x8fd8ff, 1).beginPath().arc(sp.x, sp.y - p.view.height - 18, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t).strokePath();
    if (t >= 1) {
      c.gfx.destroy(); this.channel = null;
      this.world.fx.ring(se.x, se.y, 2.5, 0x8fd8ff, 500, true);
      banner('무너진 갱', '살아서 빠져나왔다', 1500, '#9fd0ff');
      this.finishRun('extract', 'sealed');
    }
  }

  /** v0.17.0 출구·포탈 라벨: 가까이 가면 밝아지고 키 안내가 커진다 (밟는 것만으로는 아무 일 없음) */
  private updateGateLabels() {
    const p = this.world.player;
    const hi = (lab: Phaser.GameObjects.Text | undefined, x: number, y: number) => {
      if (!lab) return;
      const near = Math.hypot(p.x - x, p.y - y) <= GameScene.INTERACT_R + 0.6;
      lab.setAlpha(near ? 1 : 0.6).setScale(near ? 1.12 : 1);
    };
    const ex = this.exitPortal; if (ex?.open) hi(ex.label, ex.x, ex.y);
    for (const po of this.portals) hi(po.label, po.x, po.y);
  }

  /** 바닥에 남은 아이템 요약 (희귀 이상 = 줍기 우선순위 6 이상) */
  private leftover() { return leftoverSummary(this.loot.items.map((g) => this.loot.candidate(g))); }

  /** v0.17.0 구역 출구: 설정(항상/희귀 이상 남았을 때만/묻지 않기)에 따라 확인창 → 다음 구역 */
  openZoneGate() {
    if (this.gate || this.modal || this.leaving || this.world.player.dead) return;
    const left = this.leftover();
    if (!shouldAskExit(profile.settings.exitConfirm, left.rare)) { this.gateLog.went++; this.gotoNextMap(); return; }
    const m = this.world.map;
    const next = run.mapIndex + 1;
    const info: GateInfo = {
      depth: run.depth, left, onlyRare: profile.settings.exitConfirm === 'rare',
      zone: {
        rareObjects: this.breakables?.rareLeft().length ?? 0,
        elites: this.world.monsters.filter((o) => !o.dead && o.isElite && !o.breakable).length,
        explored: run.revealed ? exploredPct(run.revealed, (i) => m.isFloor(i % m.width, Math.floor(i / m.width))) : 0,
        nextName: MAP_NAMES[next] ?? '다음 구역', boss: next === BOSS_MAP,
      },
    };
    this.showGate('zone', info, () => this.gotoNextMap(), (v) => { profile.settings.exitConfirm = v ? 'rare' : 'always'; persist(); });
  }

  /** v0.17.0 보스방 포탈: 탈출 밧줄(지상) / 심연의 균열(더 깊이) 확인창 */
  openPortal(kind: 'rope' | 'rift') {
    if (this.gate || this.modal || this.leaving || this.world.player.dead) return;
    const left = this.leftover();
    if (kind === 'rope') {
      this.showGate('extract', { depth: run.depth, left, summary: summarizeHaul(runHaul()) }, () => this.finishRun('extract', 'boss'));
    } else {
      const next = getDepth(run.depth + 1);
      this.showGate('deeper', { depth: run.depth, left, next: { depth: next.depth, monsterMul: next.monsterMul, unlockText: next.unlockText } }, () => this.goDeeper());
    }
  }
  private showGate(mode: GateMode, info: GateInfo, onGo: () => void, onOnlyRare?: (v: boolean) => void) {
    this.inv.toggle(false); this.codex.toggle(false);
    this.ctrl.pointerDown = false; this.ctrl.pressKind = null; this.world.player.path = []; this.world.player.pending = null;
    this.gateLog.opened++;
    const h = showGateConfirm(mode, info,
      () => { this.gate = null; this.gateLog.went++; onGo(); },
      () => { this.gate = null; this.gateLog.stayed++; playSfx('ui'); },
      onOnlyRare);
    this.gate = { close: h.close, mode };
    playSfx('portal', { vol: 0.5 });
    if (mode !== 'zone') setTimeout(() => showTutorial('boss_choice'), 0);
  }
  private goDeeper() {
    const p = this.world.player;
    run.depth++; run.mapIndex = 0; run.hp = p.hp; run.mana = p.mana;
    profile.stats.maxDepth = Math.max(profile.stats.maxDepth, run.depth);
    persist();
    this.leaving = true;
    playSfx('portal');
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.time.delayedCall(320, () => this.scene.restart());
  }

  gotoNextMap() {
    if (this.leaving) return;
    this.leaving = true;
    const p = this.world.player;
    run.hp = p.hp; run.mana = p.mana;
    run.mapIndex++;
    playSfx('portal');
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.time.delayedCall(320, () => this.scene.restart());
  }

  // ---------------- 전투 결과 ----------------
  onMonsterKilled(m: Monster) {
    this.procs.trigger('kill', m);
    this.gainXp(m.xp);
    const cat = m.isBoss ? 'boss' : m.isElite ? 'elite' : m.def.drop;
    const s = this.world.player.stats;
    this.ctrl.runner.onKill(m);
    const drops = rollDrops(rng, cat, { magicFind: s.magicFind, goldFind: s.goldFind, depth: run.depth, uniqueFind: s.uniqueFind, itemQuantity: s.itemQuantity, smartSkills: [mainSkillOf(run.equipment), ...run.skills], unidentified: true });
    // 얼어붙은 금고 공명: 빙결된 적 처치 시 골드 추가
    if (this.world.hasRes('moonlit_treasury') && m.frozenUntil > this.world.time) {
      const prm = getResonance('moonlit_treasury').params!;
      drops.push({ type: 'gold', amount: Math.round(rng.int(prm.goldMin, prm.goldMax) * (1 + s.goldFind / 100)) });
    }
    // v0.17.0 보스: 포탈 자리를 먼저 정하고 드랍은 그 자리를 피해 흩뿌린다
    let avoid: { x: number; y: number; r: number }[] = [];
    if (m.isBoss) {
      const arena = this.world.map.rooms[1] ?? this.world.map.rooms[0];
      this.portalSpots = pickPortalSpots(arena, m, (x, y) => this.world.map.walkableR(x, y, 0.45));
      avoid = this.portalSpots.map((s) => ({ ...s, r: 1.4 }));
    }
    if (drops.length) this.loot.spawnDrops(m.x, m.y, drops, avoid);
    if (m.isElite) run.elitesKilled++;
    if (m.isBoss && weaponTag(run.equipment) === 'ranged') run.bossKilledWithBow = true;
    if (m.isBoss) this.onBossKilled(m);
  }

  private onBossKilled(m: Monster) {
    profile.stats.bossKills++;
    persist();
    for (const o of this.world.monsters) if (o.summonedBy === m && !o.dead) this.world.killMonster(o);
    this.world.fx.shake(0.012, 600);
    this.world.hitstop(220);
    banner('저주받은 대제사장 처치', '전리품을 다 챙긴 뒤 포탈을 고른다 — 탈출 밧줄(지상) · 심연의 균열(더 깊이)', 3200, '#c080ff');
    const spots = this.portalSpots ?? pickPortalSpots(this.world.map.rooms[1] ?? this.world.map.rooms[0], m, (x, y) => this.world.map.walkableR(x, y, 0.45));
    this.time.delayedCall(1200, () => {
      this.createPortal('rope', spots[0]);
      this.createPortal('rift', spots[1]);
      this.time.delayedCall(900, () => showTutorial('boss_portals'));
    });
  }

  /** v0.17.0 보스방 포탈: 탈출 밧줄(따뜻한 빛) · 심연의 균열(보라빛) */
  private createPortal(kind: 'rope' | 'rift', at: { x: number; y: number }) {
    const p = tileToScreen(at.x, at.y);
    const tint = kind === 'rope' ? 0xffc070 : 0xa060ff;
    const glow = this.add.image(p.x, p.y, 'ring').setTint(tint).setScale(1.5, 1.5).setAlpha(0.7).setDepth(-3600).setBlendMode(Phaser.BlendModes.ADD);
    const sprite = this.add.image(p.x, p.y, 'portal').setOrigin(0.5, 0.92).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(depthOf(at.x, at.y, 0.3));
    this.tweens.add({ targets: sprite, alpha: 0.7, scaleX: 0.9, duration: kind === 'rope' ? 900 : 650, yoyo: true, repeat: -1 });
    this.tweens.add({ targets: glow, alpha: 0.35, duration: 1000, yoyo: true, repeat: -1 });
    const key = keyLabel(currentKeymap().interact);
    const label = this.add.text(p.x, p.y - 96, kind === 'rope' ? `⌂ 탈출 밧줄 — 지상으로 (${key})` : `✦ 심연의 균열 — 지하 ${run.depth + 1}층 (${key})`, {
      fontFamily: '"Malgun Gothic", sans-serif', fontSize: '14px', color: kind === 'rope' ? '#ffd090' : '#d0a0ff', stroke: '#000', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(1e7 - 20).setAlpha(0.6);
    this.world.fx.ring(at.x, at.y, 2, tint, 500, true);
    playSfx('portal', { vol: 0.6 });
    this.portals.push({ kind, x: at.x, y: at.y, sprite, glow, label });
  }

  private onPlayerDied() {
    this.world.fx.deathBurst(this.world.player.x, this.world.player.y, 60, 0x3d6fa8, 30);
    // v0.19.0 손 분리형은 쓰러지며 어두워지는 동작이 있어 덜 투명하게
    this.world.player.view.setAlpha(this.world.rig?.kind === 'hand' ? 0.9 : 0.25);
    this.inv.toggle(false); this.codex.toggle(false);
    if (this.channel) { this.channel.gfx.destroy(); this.channel = null; }
    banner('사망', '안전 주머니만 남는다', 1600, '#ff5a5a');
    showTutorial('death');
    this.time.delayedCall(1400, () => this.finishRun('death'));
  }

  /** 런 종료: core/extraction 규칙으로 정산하고 결과 화면으로 */
  finishRun(outcome: 'extract' | 'death', via: 'boss' | 'sealed' = 'boss') {
    if (this.leaving && outcome !== 'death') return;
    this.leaving = true;
    const runewordWorn = Object.values(run.equipment).some((it) => !!it?.runeword);
    const haulValue = summarizeHaul(runHaul()).value;
    const codexBefore = this.codexAtStart;
    const settle: Settlement = outcome === 'extract' ? settleExtract(profile, runHaul()) : settleDeath(profile, runHaul());
    // 베이스캠프 정산: 의뢰·기록·재고·수집가 요청
    const report: RunReport = { outcome, via, depth: run.depth, elites: run.elitesKilled, bowBoss: run.bossKilledWithBow, runewordWorn, value: haulValue, breakables: run.breakablesBroken, rareOpened: run.rareOpened, digs: run.digsDone };
    const questsDone = evaluateQuests(profile, report);
    const records = updateRecords(profile, report);
    let junkCart = false;
    if (outcome === 'extract') { refreshStock(profile, rng); fillRequests(profile, rng); junkCart = maybeJunkCart(profile, rng); }
    fillQuests(profile, rng);
    persist();
    const chip = (it: Item) => ({ name: itemDisplayName(it), color: RARITY_CSS[itemColorKey(it)], value: itemValue(it) });
    const result: RunResult = {
      outcome, via, kills: run.kills, level: run.level, timeMs: Date.now() - run.startTime, depth: run.depth,
      brought: settle.kept.map(chip), lost: settle.lost.map(chip),
      autoSold: settle.autoSold.map((a) => ({ ...chip(a.item), value: a.value })),
      goldKept: settle.goldKept, goldLost: settle.goldLost, crystalsKept: settle.crystalsKept, crystalsLost: settle.crystalsLost,
      runewords: run.runewordsCompleted, fragments: run.fragmentsFound,
      totalValue: outcome === 'extract' ? haulValue : 0, records, quests: questsDone.map(describeQuest),
      codexNew: codexCount(profile) - codexBefore,
      unidUids: settle.kept.filter((it) => it.kind === 'equip' && it.unid && !settle.overflow.includes(it)).map((it) => it.uid),
      overflow: settle.overflow.length, junkCart,
    };
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.time.delayedCall(420, () => this.scene.start('Result', result));
  }

  // ---------------- 줍기 / 각인 홈 ----------------
  /** 줍기. to: 가방/안전 주머니. force: 거리 확인 생략 (주변 패널·빠른 줍기). quiet: 가득 참 메시지 생략 */
  tryPickup(gi: GroundItem, to: 'bag' | 'safe' = 'bag', force = false, quiet = false): boolean {
    const p = this.world.player;
    if (!this.loot.items.includes(gi) || (!force && dist(p, gi) > 1.3)) return false;
    const d = gi.drop;
    if (d.type === 'item' || d.type === 'rune' || d.type === 'consumable') {
      const inv = to === 'safe' ? run.safePouch : run.inventory;
      if (!inv.add(d.item)) { if (!quiet) { if (to === 'safe') toast('안전 주머니에 공간이 없다'); else this.bagFull(gi); } return false; }
      this.afterTake(gi);
      this.inv.render();
      return true;
    } else if (d.type === 'fragment') {
      run.fragmentsFound++;
      playSfx('pickup');
      const r = addFragment(profile);
      persist();
      if (r?.resonanceId) {
        const rs = getResonance(r.resonanceId);
        const what = r.level === 1 ? `한쪽: ${getRuneword(rs.runewords[0]).name}` : `조합: ${rs.runewords.map((x) => getRuneword(x).name).join(' + ')}`;
        toast(`📜 해독 노트 — 미지의 주문 공명 힌트 (${r.level}/2) · ${what}  [K: 도감]`, 3500);
      } else if (r?.runewordId) {
        const rw = getRuneword(r.runewordId);
        const slotName = SLOT_NAMES[rw.slot];
        const what = ['', `베이스: ${slotName}`, `석판 ${rw.sockets}개`, `석판 순서: ${rw.runes.map((x) => getRune(x).name).join('-')}`][r.level];
        toast(`📜 해독 노트 — 미지의 고대 주문 힌트 (${r.level}/3) · ${what}  [K: 도감]`, 3500);
      } else toast('📜 해독 노트 — 모든 고대 주문과 공명을 이미 알고 있다');
      this.codex.render();
    } else if (d.type === 'gold') { run.gold += d.amount; this.world.fx.floatingText(gi.x, gi.y, 10, `+${d.amount}`, '#e8d070', 13); playSfx('gold'); }
    this.loot.remove(gi);
    this.inv.render();
    return true;
  }

  socket(rune: Item, target: EquipItem): boolean {
    // 현장 감정 키트: 미감정 장비 위에 놓으면 바로 감정
    if (rune.kind === 'consumable' && rune.cid === 'identify_scroll') {
      if (!target.unid) return false;
      appraise(profile, target);
      const q = identifyQuality(target);
      const p = this.world.player;
      playSfx(q === 'great' ? 'jackpot' : 'runeword');
      this.world.fx.ring(p.x, p.y, q === 'great' ? 3 : 1.6, q === 'great' ? 0xffd040 : 0x9fd0ff, 500, true);
      banner('감정 완료', `${target.name} — 옵션 ${target.affixes.length}줄${target.skillMod ? ' · 스킬 옵션' : ''}`, 2600, q === 'great' ? '#ffd040' : '#9fd0ff');
      this.world.refreshStats();
      return true;
    }
    if (rune.kind !== 'rune') return false;
    const res = socketRune(target, rune.runeId);
    const p = this.world.player;
    if (!res.ok) { toast(res.reason); return false; }
    playSfx('socket');
    this.world.fx.ring(p.x, p.y, 1, 0xff8c1a, 300);
    if (res.runeword) this.celebrateRuneword(res.runeword.id);
    else if (target.socketed.length === target.sockets) toast('석판 순서가 맞지 않아 개별 석판 효과만 적용됩니다');
    return true;
  }

  celebrateRuneword(id: string) {
    const rw = getRuneword(id);
    const before = codexCount(profile);
    const isNew = discoverRuneword(profile, id);
    persist();
    if (isNew) this.onCodexGrew(before);
    run.runewordsCompleted.push(id);
    playSfx('runeword');
    const p = this.world.player;
    const fx = this.world.fx;
    fx.ring(p.x, p.y, 3.5, 0xd4af37, 700, true);
    fx.ring(p.x, p.y, 2.2, 0xfff0b0, 500);
    this.time.delayedCall(150, () => fx.ring(p.x, p.y, 4.5, 0xd4af37, 800));
    fx.lightBeam(p.x, p.y, 0xd4af37).forEach((o) => this.time.delayedCall(1600, () => o.destroy()));
    fx.shake(0.006, 250);
    banner(`고대 주문 완성 — ${rw.name}`, isNew ? '✦ 도감에 새로 등록되었습니다! ✦' : rw.description, 3200);
    this.codex.render();
  }

  dropItemToGround(item: Item) {
    const p = this.world.player;
    const drop: Drop = item.kind === 'rune' ? { type: 'rune', item } : item.kind === 'consumable' ? { type: 'consumable', item } : { type: 'item', item };
    this.loot.spawn(drop, { x: p.x + 0.4, y: p.y + 0.4 }, { x: p.x, y: p.y });
  }

  // ---------------- 성장 ----------------
  gainXp(n: number) {
    if (run.level >= SKILL_CONFIG.maxLevel) return;
    run.xp += Math.round(n * (1 + (this.world.player.stats.xpPct ?? 0) / 100));
    while (run.xp >= xpToNext(run.level) && run.level < SKILL_CONFIG.maxLevel) {
      run.xp -= xpToNext(run.level);
      run.level++;
      this.pendingLevelUps++;
      const p = this.world.player;
      this.world.fx.floatingText(p.x, p.y, p.view.height + 20, 'LEVEL UP!', '#ffe14a', 22);
      this.world.fx.ring(p.x, p.y, 1.6, 0xffe14a, 500, true);
      this.world.markStatsDirty();
      this.world.refreshStats();
      // v0.16.0 레벨업 회복: 완전 회복 → 체력 50% (skills.json levelUpHealPct). 기력은 자원 루프라 그대로
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * ((SKILLS_JSON as { levelUpHealPct?: number }).levelUpHealPct ?? 100) / 100);
      playSfx('levelUp');
    }
  }

  private maybeShowLevelUp() {
    if (this.modal || this.pendingLevelUps <= 0 || this.world.player.dead || this.leaving) return;
    this.pendingLevelUps--;
    const level = run.level - this.pendingLevelUps;
    const choices = rollChoices(rng, buildState());
    this.ctrl.pointerDown = false;
    if (!choices.length) return;   // 모든 강화를 다 얻음
    this.modal = showLevelUp(level, choices, {
      cards: run.cards, slots: run.slots, refreshesLeft: run.refreshesLeft,
      synergy: new Set(Object.values(run.equipment).flatMap((it) => (it ? itemSkillLinks(it).filter((l) => l.kind !== 'main').map((l) => l.skill) : []))),
      onRefresh: () => { if (run.refreshesLeft <= 0) return null; run.refreshesLeft--; return rollChoices(rng, buildState()); },
      onPick: (c, slot) => {
        const st = buildState();
        applyChoice(st, c, slot);
        run.skills = st.skills;
        this.modal = null;
        this.hud.invalidateSlots();
        this.world.markStatsDirty();
      },
    });
    showTutorial('levelup');
  }

  update(time: number, smoothDelta: number) {
    // 자동화(?rawdt): 소프트웨어 렌더러에서 Phaser가 delta를 16.7ms로 고정해 게임 시간이 느려지므로 실제 경과 시간을 쓴다
    const delta = (RAW_DT ? Math.min(100, this.game.loop.rawDelta) : smoothDelta) * this.world.debugTimeScale;
    if (this.pause || tutorialActive()) { this.hud.update(this.world, this.ctrl); return; }
    this.checkTutorials();
    this.maybeShowLevelUp();
    if (this.pickupHeld && !this.modal) { this.pickupT -= delta / 1000; if (this.pickupT <= 0) { this.pickupT = CONTROLS.quickPickupRepeat; this.quickPickup(); } }
    if (this.inv.isOpen) { this.nearbyT -= delta / 1000; if (this.nearbyT <= 0) { this.nearbyT = 0.2; this.inv.refreshNearby(); } }
    // 자동화(?simspeed=N): 봇 측정용 — 한 프레임에 로직을 N번 돌린다 (렌더는 한 번)
    for (let k = 0; k < SIM_SPEED && !this.modal && !this.gate; k++) {
      (window as unknown as { __botStep?: (s: GameScene) => void }).__botStep?.(this);   // 자동화 봇: 로직 단계마다 판단
      this.world.update(delta / 1000, time, (dt) => this.ctrl.update(dt));
      const ldt = Math.min(delta / 1000, 0.05);
      if (!this.world.frozen) {
        this.traps?.update(ldt); this.breakables?.update(ldt);
        this.rc.update(ldt);   // v0.18.0
      }
      this.dig.update(ldt);   // v0.19.1 발굴 바늘은 실시간 — 히트스톱(다른 곳에서 친 타격) 중에도 멈추지 않는다
      if (k + 1 < SIM_SPEED) this.maybeShowLevelUp();
    }
    this.updateMinimap(delta / 1000);
    this.updateTargetRing(time);
    this.updateLookAhead(delta / 1000);
    const wx = this.ctrl.pointerWorld.x, wy = this.ctrl.pointerWorld.y;
    this.loot.setCursor(wx, wy);
    // v0.13.0 연속 줍기: 라벨을 누른 채 다른 라벨 위로 끌면 범위 안의 것을 차례로
    if (this.ctrl.pointerDown && this.ctrl.pressKind === 'item') {
      const over = this.loot.itemAtScreen(wx, wy, 'label');
      if (over && !this.dragPicked.has(over.id)) { this.dragPicked.add(over.id); if (dist(this.world.player, over) <= LABELS.reachRadius) this.tryPickup(over, 'bag', true); }
    } else if (!this.ctrl.pointerDown) this.dragPicked.clear();
    this.updateFeed();
    this.loot.setHovered(this.loot.itemAtScreen(wx, wy, 'label') ?? (this.ctrl.hovered ? null : this.loot.itemAtScreen(wx, wy, 'sprite')));
    this.updateCursor();
    this.loot.update(Math.min(0.1, delta / 1000));
    this.hud.update(this.world, this.ctrl);
    this.hud.renderRc(this.rc.hud(), keyOf('rightClick'));
    // v0.15.0 저체력: 붉은 비네트 + 심장 박동 (설정에서 끔)
    {
      const p = this.world.player; const lh = COMBAT_CFG.lowHp;
      const r = p.dead ? 1 : p.hp / p.maxHp;
      const k = profile.settings.lowHpFx && r <= lh.threshold ? 1 - r / lh.threshold : 0;
      this.hud.setLowHp(k);
      setHeartbeat(this.pause ? 0 : k > 0 ? 0.2 + k * 0.8 : 0, lh.heartbeatMin, lh.heartbeatMax);
    }
    this.updateGateLabels();
    if (!this.modal && !this.gate) this.updateChannel();
  }

  /** 커서 방향으로 카메라를 살짝 앞당겨 시야 확보 (PC 마우스 조준용) */
  private updateLookAhead(dt: number) {
    const cam = this.cameras.main; const ptr = this.input.activePointer;
    const L = VIEW.lookAhead;
    const nx = Phaser.Math.Clamp((ptr.x - cam.width / 2) / (cam.width / 2), -1, 1);
    const ny = Phaser.Math.Clamp((ptr.y - cam.height / 2) / (cam.height / 2), -1, 1);
    const tx = this.modal || this.inv.isOpen || this.codex.isOpen ? 0 : nx * L.x;
    const ty = this.modal || this.inv.isOpen || this.codex.isOpen ? 0 : ny * L.y;
    const k = Math.min(1, dt * L.lerp);
    this.look.x += (tx - this.look.x) * k; this.look.y += (ty - this.look.y) * k;
    cam.setFollowOffset(-this.look.x, -this.look.y);
  }

  /** 커서 아래 몬스터 발밑 붉은 표적 링 */
  private updateTargetRing(time: number) {
    const m = this.ctrl.hovered;
    if (!this.targetRing || !this.targetRing.active) this.targetRing = this.add.image(0, 0, 'ring').setTint(0xff3a3a).setDepth(-3500);
    if (!m || m.dead || this.modal) { this.targetRing.setVisible(false); return; }
    const p = tileToScreen(m.x, m.y);
    const s = (m.radius * 2.6) * (1 + Math.sin(time / 90) * 0.06);
    this.targetRing.setVisible(true).setPosition(p.x, p.y).setScale(s * 0.75, s * 0.75).setAlpha(0.9);
  }

  // ---------------- 디버그 (스크린샷/테스트용) ----------------
  private installDebug() {
    const self = this;
    const dbg: Record<string, unknown> & Record<string, (...a: never[]) => unknown> = {
      spawnLoot(n = 8) {
        const p = self.world.player;
        const rar = ['normal', 'magic', 'rare', 'unique', 'normal', 'magic'] as const;
        const drops: Drop[] = [];
        for (let i = 0; i < n; i++) drops.push({ type: 'item', item: generateItem(rng, { rarity: rar[i % rar.length] }) });
        const helm = generateItem(rng, { rarity: 'normal', baseId: 'pith_helmet' }); helm.sockets = 3;
        drops.push({ type: 'item', item: helm }, { type: 'rune', item: createRune('flame') }, { type: 'gold', amount: 42 });
        self.loot.spawnDrops(p.x + 1.5, p.y + 0.5, drops);
      },
      fillInventory() {
        const rar = ['magic', 'rare', 'unique', 'normal', 'magic', 'rare'] as const;
        for (let i = 0; i < 6; i++) run.inventory.add(generateItem(rng, { rarity: rar[i] }));
        run.inventory.add(createRune('falcon')); run.inventory.add(createRune('flame'));
        self.inv.render();
      },
      runewordSetup() {
        const helm = generateItem(rng, { rarity: 'normal', baseId: 'pith_helmet' }); helm.sockets = 3; helm.socketed = ['scarab'];
        const sword = generateItem(rng, { rarity: 'normal', baseId: 'rusty_machete' }); sword.sockets = 2;
        const shield = generateItem(rng, { rarity: 'normal', baseId: 'iron_plate_shield' }); shield.sockets = 3; shield.socketed = ['bull', 'scorpion'];
        run.inventory.add(sword); run.inventory.add(helm); run.inventory.add(shield);
        for (const r of ['flame', 'falcon', 'scales', 'ankh', 'scorpion', 'moon']) run.inventory.add(createRune(r));
        self.inv.render();
      },
      completeRuneword() {
        const sword = run.inventory.entries.find((e) => e.item.kind === 'equip' && e.item.baseId === 'rusty_machete' && e.item.sockets === 2)?.item as EquipItem;
        for (const r of ['flame', 'falcon']) {
          const rune = run.inventory.entries.find((e) => e.item.kind === 'rune' && e.item.runeId === r)!.item;
          if (self.socket(rune, sword)) run.inventory.remove(rune.uid);
        }
        self.world.refreshStats(); self.inv.render();
      },
      addFragments(n = 3) {
        const p = self.world.player;
        for (let i = 0; i < n; i++) self.loot.spawn({ type: 'fragment' }, { x: p.x, y: p.y });
        for (const gi of [...self.loot.items]) if (gi.drop.type === 'fragment') self.tryPickup(gi);
      },
      levelUp() { self.gainXp(xpToNext(run.level) - run.xp); },
      pickFirstChoice() { (document.querySelector('.overlay.levelup .choice') as unknown as { __pick?: () => void } | null)?.__pick?.(); },
      spawnShowcase() {
        const p = self.world.player; const w = self.world;
        const spots = [[2, -1], [2.5, 0.5], [1.5, 2], [-1, 2.5], [0.5, -2]];
        const ids = ['cursed_marksman', 'sand_jackal', 'scarab_swarm', 'tomb_robber', 'mummy_laborer'];
        ids.forEach((id, i) => {
          const at = { x: p.x + spots[i][0], y: p.y + spots[i][1] };
          if (!w.map.walkableR(at.x, at.y, 0.3)) { at.x = p.x + (i - 2) * 0.6; at.y = p.y + 1.2; }
          w.spawnMonster(id, at, { elite: id === 'mummy_laborer' ? w.randomElitePrefix() : null });
        });
      },
      gotoBoss() { run.mapIndex = BOSS_MAP - 1; self.gotoNextMap(); },
      engageBoss() {
        const w = self.world; const b = w.monsters.find((m) => m.isBoss)!;
        w.player.x = b.x - 4; w.player.y = b.y + 1; w.player.invulnUntil = w.time + 999;
        b.aggro = true; b.aggroTime = w.time; b.patternT = 0.3;
      },
      killBoss(teleport = true) {
        const w = self.world; const b = w.monsters.find((m) => m.isBoss);
        if (b) w.damageMonster(b, 1e6, {});
        if (teleport) self.time.delayedCall(1300, () => { const po = self.portals[0]; if (po) { w.player.x = po.x - 0.6; w.player.y = po.y; } });
      },
      // ---- v0.18.0 우클릭 · 발굴 ----
      rc() { return self.rc.debugState(); },
      rcHud() { return self.rc.hud(); },
      /** 장비 바꾸기 (무기 베이스, 보조구 베이스|null) — 우클릭 행동이 바뀐다 */
      equipKit(weaponBase: string, offBase: string | null = null) {
        const it = createItem(weaponBase, 'normal'); it.mainSkill = undefined; run.equipment.weapon = it;
        run.equipment.shield = offBase && !isTwoHandedItem(it) ? createItem(offBase, 'normal') : null;
        self.onEquipmentChanged(); self.rc.update(0); return self.rc.equipAction();
      },
      setOil(n: number) { run.oil = n; },
      digSites() { return self.dig.sites.map((d) => ({ id: d.id, x: d.x, y: d.y, hidden: d.hidden, revealed: d.revealed, done: d.done, round: d.round, successes: d.successes })); },
      addDigSite(dx: number, dy: number, hidden = false) { const p = self.world.player; const d = self.dig.add(Math.round(p.x + dx), Math.round(p.y + dy), hidden); return { id: d.id, x: d.x, y: d.y }; },
      digState() { const r = self.dig.active; return r ? { phase: r.phase, t: r.t, zone: { ...r.zone }, round: r.site.round, successes: r.site.successes } : null; },
      digLog() { return { ...self.dig.log, finished: [...self.dig.log.finished], digsDone: run.digsDone, digsTried: run.digsTried }; },
      facingLock() { return { locked: self.world.facingLock.locked, ignored: self.world.facingLock.ignored, swing: !!self.world.player.swing }; },
      trapsRevealed() { return self.traps?.revealedCount ?? 0; },
      playerHp() { const p = self.world.player; return { hp: p.hp, maxHp: p.maxHp, mana: p.mana }; },
      setInvuln(v: boolean) { self.world.player.invulnUntil = v ? self.world.time + 9999 : 0; },
      monsterAggro(mid: number) { const m = self.world.monsters.find((o) => o.id === mid); return m ? { aggro: m.aggro, stun: m.stunUntil > self.world.time, x: m.x, y: m.y, lit: m.litUntil > self.world.time } : null; },
      // ---- v0.17.0 포탈·출구 ----
      portals() { return self.portals.map((po) => ({ kind: po.kind, x: po.x, y: po.y })); },
      exitPos() { const ex = self.exitPortal; return ex ? { x: ex.x, y: ex.y } : null; },
      gate() { return self.gate ? { mode: self.gate.mode } : null; },
      gateLog() { return { ...self.gateLog }; },
      leftover() { return self.leftover(); },
      mapIndex() { return run.mapIndex; },
      openGate(kind: 'rope' | 'rift' | 'zone') { if (kind === 'zone') self.openZoneGate(); else self.openPortal(kind); return !!self.gate; },
      face(x: number, y: number) { self.world.debugFace(x, y); },
      slow(k: number) { self.world.debugTimeScale = k; },
      /** 영상용 확대: 기본 배율 × k (줌 펀치도 이 배율로 돌아온다) */
      zoom(k: number) { const V = VIEW as { zoom: number; __z0?: number }; V.__z0 ??= V.zoom; V.zoom = V.__z0 * k; self.cameras.main.setZoom(V.zoom); },
      handRig() { const r = self.world.rig as unknown as { debug?: unknown; kind: string } | null; return r?.kind === 'hand' ? r.debug : null; },
      /** v0.19.1 그림 검증: 손·무기 숨기고 몸만 (손 분리형) · 플레이어 숨김(배경만) · 리그 방향 상태 */
      bodyOnly(on: boolean) { const r = self.world.rig as unknown as { debugBodyOnly?: boolean } | null; if (r) r.debugBodyOnly = on; },
      hidePlayer(on: boolean) { self.world.player.view.root.setVisible(!on); },
      setMoveFacing(m: 'move' | 'cursor') { profile.settings.moveFacing = m; },
      setArt(a: 'hand' | 'legacy') { profile.settings.playerArt = a; self.onSettingsChanged(); return self.world.rig?.kind; },
      rigFacing() { const r = self.world.rig; const b = self.world.player.view.body; return r ? { ...r.facing, kind: r.kind, anim: r.currentAnim, weaponAngle: r.drawnWeaponAngle, aim: r.aim, tip: r.tipWorld(), turns: r.counters.turns, shots: r.counters.shots, bodyFlipX: b.flipX, bodyScaleX: b.scaleX } : null; },
      rangeState() { return { ...self.ctrl.rangeState }; },
      pending() { const pd = self.world.player.pending; return pd ? { kind: pd.kind, target: pd.target?.id ?? null } : null; },
      giveSkill(id: string) {
        if (!run.skills.includes(id)) run.skills.push(id);
        if (getSkillDef(id).kind === 'active' && !run.slots.includes(id)) { const i = run.slots.indexOf(null); run.slots[i >= 0 ? i : 3] = id; }
        self.hud.invalidateSlots(); self.world.markStatsDirty();
      },
      giveCard(cardId: string, n = 1) { for (let i = 0; i < n; i++) run.cards[cardId] = (run.cards[cardId] ?? 0) + 1; self.hud.invalidateSlots(); self.world.markStatsDirty(); },
      equipWeapon(baseId: string, main?: string) {
        const it = createItem(baseId, 'normal'); if (main) it.mainSkill = main; else it.mainSkill = undefined;
        run.equipment.weapon = it; if (isTwoHandedItem(it)) run.equipment.shield = null;
        self.onEquipmentChanged(); return mainSkillOf(run.equipment);
      },
      mainSkill() { return mainSkillOf(run.equipment); },
      traps() { return self.traps?.defs.map((d) => d.kind) ?? []; },
      gotoTrap(kind: string) {
        const d = self.traps?.defs.find((x) => x.kind === kind); if (!d) return false;
        const at = d.kind === 'boulder' ? { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 } : d.kind === 'arrowHole' ? { x: d.at.x + d.dir.x * 3, y: d.at.y + d.dir.y * 3 } : { x: d.at.x + 1.6, y: d.at.y + 0.6 };
        const p = self.world.player; p.x = at.x; p.y = at.y; p.invulnUntil = self.world.time + 999;
        for (const m of self.world.monsters) if (Math.hypot(m.x - at.x, m.y - at.y) < 8) { m.dead = true; m.view.destroy(); }
        self.traps!.triggerAll(); return true;
      },
      setTrapsDisabled(v: boolean) { GameScene.trapsDisabled = v; },
      slots() { return [...run.slots]; },
      setDepth(d: number) { const p = self.world.player; run.depth = d; run.mapIndex = 0; run.hp = p.hp; run.mana = p.mana; profile.stats.maxDepth = Math.max(profile.stats.maxDepth, d); self.leaving = true; self.scene.restart(); },
      clearSlots() { run.slots.fill(null); run.skills = run.skills.filter((s) => getSkillDef(s).kind !== 'active'); self.hud.invalidateSlots(); },
      slotOf(id: string) { return run.slots.indexOf(id); },
      chooseReturn() { if (!self.gate) self.openPortal('rope'); (document.querySelector('.overlay.gate .gate-go') as unknown as { __pick?: () => void } | null)?.__pick?.(); },
      chooseDeeper() { if (!self.gate) self.openPortal('rift'); (document.querySelector('.overlay.gate .gate-go') as unknown as { __pick?: () => void } | null)?.__pick?.(); },
      killPlayer() {
        run.inventory.add(createRune('scarab')); run.inventory.add(createRune('flame')); run.inventory.add(createRune('scales'));
        self.world.player.invulnUntil = 0; self.world.damagePlayer(1e6, 'phys', null);
      },
      resonanceSetup() {
        const mk = (baseId: string, runes: string[]) => { const it = createItem(baseId, 'normal', runes.length); for (const r of runes) socketRune(it, r); return it; };
        run.equipment.weapon = mk('rusty_machete', ['flame', 'falcon']);
        run.equipment.armor = mk('leather_vest', ['moon', 'wing', 'moon']);
        self.world.refreshStats(); self.hud.invalidateSlots(); self.checkResonances();
        return self.world.player.stats.resonances;
      },
      steamTest() {
        const w = self.world; const p = w.player;
        for (const m of w.monsters) { m.dead = true; m.view.destroy(); }
        w.monsters = [];
        const ms = [0, 1, 2].map((i) => w.spawnMonster('mummy_laborer', { x: p.x + 1.1, y: p.y - 0.6 + i * 0.6 }));
        p.invulnUntil = w.time + 999;
        for (const m of ms) { m.hp = m.maxHp = 400; m.aggro = true; }
        w.playerHit(ms[0], 0.3, {});      // 화염+냉기 무기: 두 표식 → 증기 폭발
        return w.monsters.length;
      },
      codexDemo() {
        for (const id of ['sun_ember', 'moon_oath', 'morning_star']) discoverRuneword(profile, id);
        profile.resonanceHints.light_thorns = 1;
        applyMilestones(profile); persist();
        self.codex.toggle(true);
      },
      lootDemo() {
        const p = self.world.player;
        const drops: Drop[] = [
          { type: 'item', item: generateItem(rng, { rarity: 'rare', unidentified: true, depth: 2 }) },
          { type: 'item', item: generateItem(rng, { rarity: 'rare', unidentified: true, depth: 2 }) },
          { type: 'consumable', item: createConsumable('sealed_chest', 2) }, { type: 'consumable', item: createConsumable('identify_scroll') },
          { type: 'crystal', amount: 3 },
        ];
        self.loot.spawnDrops(p.x + 1.2, p.y + 0.4, drops);
      },
      pickAll() { const p = self.world.player; for (const gi of [...self.loot.items]) { p.x = gi.x; p.y = gi.y; self.tryPickup(gi); } self.loot.update(); },
      gotoSealed() { const se = self.sealed; const w = self.world; if (se) { w.player.x = se.x; w.player.y = se.y; w.player.invulnUntil = w.time + 999; for (const m of w.monsters) if (Math.hypot(m.x - se.x, m.y - se.y) < 7) { m.dead = true; m.view.destroy(); } } return !!se; },
      startChannel() { self.startChannel(); return !!self.channel; },
      depth() { return run.depth; },
      putInSafe(n = 1) { for (let i = 0; i < n; i++) run.safePouch.add(createRune('flame')); self.inv.render(); },
      // ---- v0.13.0 각인 홈 · 더미 ----
      socketShowcase() {
        run.inventory.entries.length = 0;
        const mk = (b: string, n: number, runes: string[] = []) => { const it = createItem(b, 'normal', n); for (const r of runes) socketRune(it, r); run.inventory.add(it); return it; };
        mk('rusty_machete', 1); mk('field_machete', 2, ['flame']); mk('officers_sabre', 3, ['scarab', 'bull']);
        mk('great_cleaver', 4, ['scorpion']); mk('great_pickaxe', 5, ['flame', 'moon']); const sh = createItem('leaders_pith', 'normal', 3); sh.quality = 'elite'; run.inventory.add(sh);
        mk('rusty_machete', 2, ['flame', 'falcon']);   // 고대 주문 완성 (태양신의 불씨)
        run.inventory.add(createRune('flame')); run.inventory.add(createRune('falcon'));
        const six = createItem('expedition_cleaver', 'normal', 6); six.quality = 'elite'; run.inventory.add(six);
        self.inv.render(); return run.inventory.entries.length;
      },
      pileAt(dx: number, dy: number, n: number) { const p = self.world.player; const ids: number[] = []; for (let i = 0; i < n; i++) ids.push(self.loot.spawn({ type: 'item', item: generateItem(rng, { rarity: i === 0 ? 'rare' : i % 2 ? 'magic' : 'normal' }) }, { x: p.x + dx + (i % 3) * 0.1, y: p.y + dy + Math.floor(i / 3) * 0.1 }).id); return ids; },
      lootLayout() { return { revealed: self.loot.revealed, labels: self.loot.layout.labels.map((l) => ({ id: l.id, x: Math.round(l.x), y: Math.round(l.y) })), collapsed: self.loot.layout.collapsed.map((c) => ({ id: c.id, count: c.count })), count: self.loot.layoutCount }; },
      // ---- v0.12.0 장신구 ----
      equipShowcase() {
        const mk = (id: string) => { const u = UNIQUES.find((x) => x.id === id)!; const it = createItem(u.base, 'unique'); it.uniqueId = u.id; it.name = u.name; return it; };
        run.equipment.amulet = mk('priest_eye_charm'); run.equipment.ring1 = mk('surveyor_signet'); run.equipment.ring2 = mk('robber_wedding_ring');
        run.equipment.belt = mk('medic_bandolier'); run.equipment.boots = mk('scout_boots');
        run.inventory.add(mk('hunter_last_shotgun')); run.inventory.add(generateItem(rng, { rarity: 'rare', baseId: 'turquoise_ring' }));
        run.potions = 2;
        self.onEquipmentChanged(); self.inv.render();
        return Object.keys(run.equipment).filter((k) => (run.equipment as unknown as Record<string, unknown>)[k]);
      },
      potions() { return { n: run.potions, cap: self.world.specials?.potionSlots ?? 0 }; },
      /** 지금 주력 스킬의 수치형 카드가 붙은 반지를 바닥에 (빌드 연결 ★ 라벨 확인용) */
      dropLinkedRing(dx = 1.2, dy = 0.4) {
        const main = mainSkillOf(run.equipment); const card = CARDS.find((c) => c.skill === main && c.kind === 'num')!;
        const it = generateItem(rng, { rarity: 'rare', baseId: 'signet_ring' }); it.unid = false; it.skillMod = { card: card.id, stacks: 1 };
        const p = self.world.player; return self.loot.spawn({ type: 'item', item: it }, { x: p.x + dx, y: p.y + dy }).id;
      },
      equipLinkedRing() {
        const main = mainSkillOf(run.equipment); const card = CARDS.find((c) => c.skill === main && c.kind === 'num')!;
        const it = generateItem(rng, { rarity: 'rare', baseId: 'signet_ring' }); it.unid = false; it.skillMod = { card: card.id, stacks: 2 };
        run.equipment.ring1 = it; self.onEquipmentChanged(); return card.id;
      },
      labelText(gid: number) { return self.loot.byId(gid)?.label.text ?? null; },
      synergySet() { return [...new Set(Object.values(run.equipment).flatMap((it) => (it ? itemSkillLinks(it).filter((l) => l.kind !== 'main').map((l) => l.skill) : [])))]; },
      procFired() { return { ...self.procs.fired }; },
      // ---- v0.10.0 파괴 오브젝트 · 미니맵 ----
      setBreakablesDisabled(v: boolean) { GameScene.breakablesDisabled = v; },
      reseed(n: number) { GameScene.nextSeed = n; },
      breakables() { return (self.breakables?.objects ?? []).filter((m) => !m.dead).map((m) => ({ id: m.id, x: m.x, y: m.y, type: m.breakable!.type, tier: m.breakable!.tier, hazard: m.breakable!.hazard, hp: m.hp })); },
      breakableStats() { return { broken: run.breakablesBroken, rare: run.rareOpened, total: self.breakables?.objects.length ?? 0 }; },
      /** 파괴 오브젝트 옆으로 이동 (tier 또는 hazard 지정) */
      gotoBreakable(sel: string) {
        const m = (self.breakables?.objects ?? []).find((o) => !o.dead && (o.breakable!.tier === sel || o.breakable!.hazard === sel || o.breakable!.type === sel));
        if (!m) return null;
        const w = self.world; const p = w.player;
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]]) if (w.map.walkableR(m.x + dx, m.y + dy, 0.3)) { p.x = m.x + dx; p.y = m.y + dy; break; }
        p.invulnUntil = w.time + 999;
        return { id: m.id, x: m.x, y: m.y };
      },
      breakNow(id: number) { const m = self.world.monsters.find((o) => o.id === id); if (m) { m.patternData.lastHit = -1; self.world.damageMonster(m, 1, {}); } return !!m && m.dead; },
      /** 디버그 장면 연출: 특정 종류를 플레이어 옆에 놓기 */
      placeBreakable(type: string, dx: number, dy: number, tier: 'common' | 'uncommon' | 'rare' = 'common', hazard: 'cursed' | 'gas' | null = null) {
        const p = self.world.player; const m = self.world.spawnBreakable({ x: p.x + dx, y: p.y + dy, type, tier, hazard });
        self.breakables?.objects.push(m); return m.id;
      },
      minimapIcons() { self.mmT = 0; self.updateMinimap(0); return { icons: self.minimapIcons(), drawn: self.minimap.lastIcons, proj: self.minimap.proj(self.world.player.x, self.world.player.y), revealed: run.revealed?.reduce((a, b) => a + b, 0) ?? 0 }; },
      walkTo(x: number, y: number) { self.ctrl.moveTo({ x, y }); },
      mapInfo() { const m = self.world.map; return { exit: m.exit, start: m.start, extract: m.extract, rooms: m.rooms.length }; },
      // ---- v0.9.0 입력 테스트용 ----
      /** 타일 좌표 → 브라우저(클라이언트) 좌표 */
      toClient(tx: number, ty: number, lift = 0) {
        const sp = tileToScreen(tx, ty); const cam = self.cameras.main; const r = self.game.canvas.getBoundingClientRect();
        const k = r.width / cam.width;
        return { x: r.left + ((sp.x - cam.worldView.x) * cam.zoom) * k, y: r.top + ((sp.y - lift - cam.worldView.y) * cam.zoom) * k };
      },
      /** 월드 픽셀 → 클라이언트 */
      worldToClient(wx: number, wy: number) {
        const cam = self.cameras.main; const r = self.game.canvas.getBoundingClientRect(); const k = r.width / cam.width;
        return { x: r.left + (wx - cam.worldView.x) * cam.zoom * k, y: r.top + (wy - cam.worldView.y) * cam.zoom * k };
      },
      /** 바닥 아이템 라벨 중심 (클라이언트 좌표). 라벨이 숨겨져 있으면 null */
      labelClient(gid: number) {
        const gi = self.loot.byId(gid); if (!gi || !gi.label.visible) return null;
        const b = gi.label.getBounds();
        return (dbg.worldToClient as (x: number, y: number) => { x: number; y: number })(b.centerX, b.centerY);
      },
      clearMonsters() { for (const m of self.world.monsters) { m.dead = true; m.view.destroy(); } self.world.monsters = []; },
      spawnMonsterAt(id: string, dx: number, dy: number) { const p = self.world.player; const m = self.world.spawnMonster(id, { x: p.x + dx, y: p.y + dy }); return m.id; },
      // v0.15.0 전투 재미 검증
      spawnEliteAt(id: string, dx: number, dy: number) { const p = self.world.player; const m = self.world.spawnMonster(id, { x: p.x + dx, y: p.y + dy }, { elite: self.world.randomElitePrefix() }); return m.id; },
      combatStats() { const w = self.world; return { ...w.combatStats, reactions: { ...w.combatStats.reactions }, mana: w.player.mana, maxMana: w.player.stats.maxMana, massacre: w.massacre.count }; },
      /** 상태 걸기: frozen / bleed / burn / poison / stun / knockdown */
      applyStatus(mid: number, st: string, sec = 3) {
        const w = self.world; const m = w.monsters.find((o) => o.id === mid); if (!m) return false;
        if (st === 'frozen') m.frozenUntil = w.time + sec;
        else if (st === 'bleed') w.applyBleed(m, 8, sec);
        else if (st === 'burn') w.applyBurn(m, sec);
        else if (st === 'poison') w.applyPoison(m, sec);
        else if (st === 'stun') m.stunUntil = w.time + sec;
        else if (st === 'knockdown') w.knockdown(m, sec);
        return true;
      },
      monster(mid: number) { const w = self.world; const m = w.monsters.find((o) => o.id === mid); return m ? { hp: m.hp, maxHp: m.maxHp, x: m.x, y: m.y, stagger: m.stagger ? { ...m.stagger } : null, time: w.time, knockdown: m.knockdownUntil > w.time } : null; },
      sfxStats() { return { ...sfxStats }; },
      setMana(n: number) { self.world.player.mana = n; },
      /** 플레이어 기준 (dx,dy)에 아이템 떨어뜨리기 → 바닥 id */
      dropAt(dx: number, dy: number, rarity: 'normal' | 'magic' | 'rare' | 'unique' | 'rune' | 'fragment' = 'rare', baseId?: string) {
        const p = self.world.player;
        const d: Drop = rarity === 'rune' ? { type: 'rune', item: createRune('flame') } : rarity === 'fragment' ? { type: 'fragment' } : { type: 'item', item: generateItem(rng, { rarity, baseId }) };
        return self.loot.spawn(d, { x: p.x + dx, y: p.y + dy }).id;
      },
      ground() { return self.loot.items.map((g) => g.id); },
      bagCount() { return run.inventory.entries.length; },
      safeCount() { return run.safePouch.entries.length; },
      equipped(slot: string) { const it = (run.equipment as Record<string, EquipItem | null>)[slot]; return it ? it.uid : null; },
      counters() { return { swings: self.ctrl.swingCount, casts: self.ctrl.castCount, time: self.world.time }; },
      playerPos() { const p = self.world.player; return { x: p.x, y: p.y }; },
      setPlayer(x: number, y: number) { const p = self.world.player; p.x = x; p.y = y; p.path = []; },
      invuln() { self.world.player.invulnUntil = self.world.time + 9999; },
      setSetting(k: string, v: unknown) { (profile.settings as unknown as Record<string, unknown>)[k] = v; persist(); self.onSettingsChanged(); },
      uiState() { return { stack: uiStack.ids(), inv: self.inv.isOpen, codex: self.codex.isOpen, paused: !!self.pause, modal: !!self.modal, cursor: self.cursor }; },
      fillBag() { while (run.inventory.add(createRune('scarab'))); self.inv.render(); },
      emptyBag() { run.inventory.entries.length = 0; self.inv.render(); },
      /** 빈 바닥 찾기: 플레이어 주변에서 반경 r 안이 다 바닥인 곳으로 이동 */
      gotoOpen(r = 3) {
        const m = self.world.map; const p = self.world.player;
        for (const room of m.rooms) { const c = m.roomCenter(room); let ok = true; for (let y = -r; y <= r && ok; y++) for (let x = -r; x <= r && ok; x++) if (!m.isFloor(c.x + x, c.y + y)) ok = false; if (ok) { p.x = c.x; p.y = c.y; return c; } }
        return null;
      },
    };
    const wnd = window as unknown as { __debug: Record<string, unknown> };
    wnd.__debug = Object.assign(wnd.__debug ?? {}, dbg);
  }
}
