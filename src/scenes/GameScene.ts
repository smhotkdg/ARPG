// 런 진행 씬: 필드 1~3 → 보스방 → 귀환석. 맵마다 scene.restart()로 새로 만든다 (RunState는 유지).
import Phaser from 'phaser';
import { generateBossArena, generateField } from '../core/mapgen';
import { rng } from '../core/rng';
import { dist, tileToScreen, depthOf } from '../core/iso';
import { World } from '../game/World';
import { PlayerController } from '../game/PlayerController';
import { run } from '../game/RunState';
import { LootManager, type GroundItem } from '../game/Loot';
import { populateField } from '../game/spawner';
import { Hud } from '../ui/Hud';
import { InventoryPanel } from '../ui/InventoryPanel';
import { CodexPanel } from '../ui/CodexPanel';
import { banner, toast } from '../ui/Notify';
import { tooltip } from '../ui/Tooltip';
import { showDeath, showLevelUp, showReturnStone } from '../ui/Overlays';
import { xpToNext } from '../core/stats';
import { SKILL_CONFIG, getRune, getRuneword } from '../core/data';
import { createRune, generateItem, rollDrops, type Drop } from '../core/items';
import { socketRune } from '../core/runewords';
import { addFragment, addRunes, discoverRuneword } from '../core/save';
import { applySkillChoice, rollSkillChoices } from '../core/progression';
import type { EquipItem, Item, RuneItem } from '../core/types';
import type { Monster } from '../game/actors';
import { persist, profile } from '../game/profile';
import { playSfx } from '../audio/sfx';
import type { RunResult } from './ResultScene';
import { VIEW } from '../config';

const MAP_NAMES = ['묘지 1', '묘지 2', '묘지 3', '무덤 군주의 방'];
const BOSS_MAP = 3;

export class GameScene extends Phaser.Scene {
  world!: World;
  ctrl!: PlayerController;
  hud!: Hud;
  loot!: LootManager;
  inv!: InventoryPanel;
  codex!: CodexPanel;
  private modal: HTMLElement | null = null;   // 레벨업/귀환석/사망 오버레이
  private pendingLevelUps = 0;
  private exitPortal: { x: number; y: number; open: boolean; sprite?: Phaser.GameObjects.Image; label?: Phaser.GameObjects.Text } | null = null;
  private leaving = false;
  private boss: Monster | null = null;
  private targetRing: Phaser.GameObjects.Image | null = null;
  private look = { x: 0, y: 0 };

  constructor() { super('Game'); }

  get isBossMap() { return run.mapIndex === BOSS_MAP; }

  create() {
    this.targetRing = null;
    this.modal = null; this.pendingLevelUps = 0; this.leaving = false; this.boss = null; this.exitPortal = null;
    const map = this.isBossMap ? generateBossArena() : generateField(rng);
    this.world = new World(this, map);
    const p = this.world.spawnPlayer(map.start);
    this.ctrl = new PlayerController(this, this.world);
    this.ctrl.inputBlocked = () => !!this.modal;
    this.loot = new LootManager(this, this.world);
    this.hud = new Hud();
    this.hud.mapName = MAP_NAMES[run.mapIndex] + (run.tier ? ` · 강화 ${run.tier}단계` : '');
    this.inv = new InventoryPanel({
      onChanged: () => { this.world.refreshStats(); this.hud.invalidateSlots(); },
      onDropToGround: (item) => this.dropItemToGround(item),
      getStats: () => this.world.player.stats,
      onSocket: (rune, target) => this.socket(rune, target),
    });
    this.codex = new CodexPanel();

    if (this.isBossMap) {
      const c = map.exit;
      this.boss = this.world.spawnMonster('grave_lord', c);
      this.boss.aggro = false;
    } else {
      populateField(this.world);
      this.createExit(map.exit.x, map.exit.y, true);
    }

    const cam = this.cameras.main;
    const sp = tileToScreen(p.x, p.y);
    cam.centerOn(sp.x, sp.y);
    cam.setZoom(VIEW.zoom);
    cam.startFollow(p.view.root, true, 0.14, 0.14);
    this.look = { x: 0, y: 0 };
    cam.fadeIn(300);

    this.ctrl.clickInterceptor = (wx, wy) => {
      const gi = this.loot.itemAtScreen(wx, wy);
      if (gi) { this.ctrl.moveTo(gi, () => this.tryPickup(gi)); return true; }
      const ex = this.exitPortal;
      if (ex?.open && ex.sprite && Math.hypot(ex.sprite.x - wx, ex.sprite.y - 40 - wy) < 40) { this.ctrl.moveTo(ex); return true; }
      return false;
    };

    this.world.on('monsterKilled', (m: Monster) => this.onMonsterKilled(m));
    this.world.on('skillCast', (id: string) => this.hud.pulseSlot(id));
    this.world.on('skillFail', (id: string) => this.hud.pulseSlot(id, true));
    this.world.on('goldPicked', (n: number) => { run.gold += n; });
    this.world.on('playerDied', () => this.onPlayerDied());
    const kb = this.input.keyboard!;
    kb.on('keydown-I', () => { if (this.modal) return; this.codex.toggle(false); this.inv.toggle(); });
    kb.on('keydown-K', () => { if (this.modal) return; this.inv.toggle(false); this.codex.toggle(); });
    kb.on('keydown-ESC', () => { this.inv.toggle(false); this.codex.toggle(false); });
    this.events.once('shutdown', () => this.cleanup());
    banner(MAP_NAMES[run.mapIndex], this.isBossMap ? '무덤 군주가 잠들어 있다…' : run.tier ? `강화 ${run.tier}단계 — 몬스터가 더 강하다` : '출구를 찾아 더 깊이', 1800, this.isBossMap ? '#c080ff' : '#e8d8b0');
    this.installDebug();
  }

  private cleanup() {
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
    const label = this.add.text(p.x, p.y - 96, next <= BOSS_MAP ? `▶ ${MAP_NAMES[next]}` : '귀환석', {
      fontFamily: 'sans-serif', fontSize: '14px', color: '#9fd0ff', stroke: '#000', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(1e7 - 20);
    this.exitPortal = { x, y, open, sprite, label };
  }

  private checkExit() {
    const ex = this.exitPortal;
    if (!ex?.open || this.leaving || this.modal) return;
    if (dist(this.world.player, ex) < 0.9) this.gotoNextMap();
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
    this.gainXp(m.xp);
    const cat = m.isBoss ? 'boss' : m.isElite ? 'elite' : m.def.drop;
    const s = this.world.player.stats;
    const drops = rollDrops(rng, cat, { magicFind: s.magicFind, goldFind: s.goldFind, empowered: run.tier > 0 });
    if (drops.length) this.loot.spawnDrops(m.x, m.y, drops);
    if (m.isBoss) this.onBossKilled(m);
  }

  private onBossKilled(m: Monster) {
    profile.stats.bossKills++;
    persist();
    for (const o of this.world.monsters) if (o.summonedBy === m && !o.dead) this.world.killMonster(o);
    this.world.fx.shake(0.012, 600);
    this.world.hitstop(220);
    banner('무덤 군주 처치', '전리품을 챙긴 뒤 귀환석을 사용하라', 3000, '#c080ff');
    this.time.delayedCall(1200, () => {
      this.createExit(m.x + 2, m.y + 2, true);
      // 보스방 출구 = 귀환석
      this.exitPortal!.label!.setText('귀환석 (클릭)');
    });
  }

  private openReturnStone() {
    if (this.modal) return;
    this.inv.toggle(false); this.codex.toggle(false);
    this.modal = showReturnStone(run.tier,
      () => { this.modal = null; this.finishRun('return'); },
      () => {
        this.modal = null;
        const p = this.world.player;
        run.tier++; run.mapIndex = 0; run.hp = p.hp; run.mana = p.mana;
        this.leaving = true;
        this.cameras.main.fadeOut(300, 0, 0, 0);
        this.time.delayedCall(320, () => this.scene.restart());
      });
  }

  private onPlayerDied() {
    profile.stats.deaths++;
    persist();
    this.world.fx.deathBurst(this.world.player.x, this.world.player.y, 60, 0x3d6fa8, 30);
    this.world.player.view.setAlpha(0.25);
    this.inv.toggle(false); this.codex.toggle(false);
    this.time.delayedCall(1100, () => {
      const runes = run.inventory.runes() as RuneItem[];
      this.modal = showDeath(runes, (uid) => {
        this.modal = null;
        const kept = runes.filter((r) => r.uid === uid).map((r) => r.runeId);
        const lost = runes.filter((r) => r.uid !== uid).map((r) => r.runeId);
        this.finishRun('death', kept, lost);
      });
    });
  }

  /** 런 종료: 룬을 창고로 옮기고 결과 화면으로 */
  finishRun(outcome: 'return' | 'death', keptOverride?: string[], lost: string[] = []) {
    const kept = keptOverride ?? (run.inventory.runes() as RuneItem[]).map((r) => r.runeId);
    addRunes(profile, kept);
    persist();
    const result: RunResult = {
      outcome, kills: run.kills, level: run.level, gold: run.gold, timeMs: Date.now() - run.startTime, tier: run.tier,
      runesKept: kept, runesLost: lost, runewords: run.runewordsCompleted, fragments: run.fragmentsFound,
    };
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.time.delayedCall(420, () => this.scene.start('Result', result));
  }

  // ---------------- 줍기 / 소켓 ----------------
  tryPickup(gi: GroundItem) {
    const p = this.world.player;
    if (!this.loot.items.includes(gi) || dist(p, gi) > 1.3) return;
    const d = gi.drop;
    if (d.type === 'item' || d.type === 'rune') {
      if (!run.inventory.add(d.item)) { this.world.fx.floatingText(p.x, p.y, p.view.height, '인벤토리 공간 부족', '#ff6060', 14); return; }
      if (d.type === 'rune') { run.runesFound.push(d.item.runeId); toast(`${getRune(d.item.runeId).glyph} ${getRune(d.item.runeId).name} 룬 획득`); }
      playSfx('pickup');
      this.inv.render();
    } else if (d.type === 'fragment') {
      run.fragmentsFound++;
      playSfx('pickup');
      const r = addFragment(profile);
      persist();
      if (r) {
        const rw = getRuneword(r.runewordId);
        const slotName = ({ weapon: '무기', helm: '투구', armor: '갑옷', shield: '방패', gloves: '장갑' } as const)[rw.slot];
        const what = ['', `베이스: ${slotName}`, `룬 ${rw.sockets}개`, `룬 순서: ${rw.runes.map((x) => getRune(x).name).join('-')}`][r.level];
        toast(`📜 고문서 조각 — 미지의 룬워드 힌트 (${r.level}/3) · ${what}  [K: 도감]`, 3500);
      } else toast('📜 고문서 조각 — 모든 룬워드를 이미 알고 있다');
      this.codex.render();
    } else if (d.type === 'gold') run.gold += d.amount;
    this.loot.remove(gi);
  }

  socket(rune: Item, target: EquipItem): boolean {
    if (rune.kind !== 'rune') return false;
    const res = socketRune(target, rune.runeId);
    const p = this.world.player;
    if (!res.ok) { toast(res.reason); return false; }
    playSfx('socket');
    this.world.fx.ring(p.x, p.y, 1, 0xff8c1a, 300);
    if (res.runeword) this.celebrateRuneword(res.runeword.id);
    else if (target.socketed.length === target.sockets) toast('룬 순서가 맞지 않아 개별 룬 효과만 적용됩니다');
    return true;
  }

  celebrateRuneword(id: string) {
    const rw = getRuneword(id);
    const isNew = discoverRuneword(profile, id);
    persist();
    run.runewordsCompleted.push(id);
    playSfx('runeword');
    const p = this.world.player;
    const fx = this.world.fx;
    fx.ring(p.x, p.y, 3.5, 0xd4af37, 700, true);
    fx.ring(p.x, p.y, 2.2, 0xfff0b0, 500);
    this.time.delayedCall(150, () => fx.ring(p.x, p.y, 4.5, 0xd4af37, 800));
    fx.lightBeam(p.x, p.y, 0xd4af37).forEach((o) => this.time.delayedCall(1600, () => o.destroy()));
    fx.shake(0.006, 250);
    banner(`룬워드 완성 — ${rw.name}`, isNew ? '✦ 도감에 새로 등록되었습니다! ✦' : rw.description, 3200);
    this.codex.render();
  }

  dropItemToGround(item: Item) {
    const p = this.world.player;
    const drop: Drop = item.kind === 'rune' ? { type: 'rune', item } : { type: 'item', item };
    this.loot.spawn(drop, { x: p.x + 0.4, y: p.y + 0.4 }, { x: p.x, y: p.y });
  }

  // ---------------- 성장 ----------------
  gainXp(n: number) {
    if (run.level >= SKILL_CONFIG.maxLevel) return;
    run.xp += n;
    while (run.xp >= xpToNext(run.level) && run.level < SKILL_CONFIG.maxLevel) {
      run.xp -= xpToNext(run.level);
      run.level++;
      this.pendingLevelUps++;
      const p = this.world.player;
      this.world.fx.floatingText(p.x, p.y, p.view.height + 20, 'LEVEL UP!', '#ffe14a', 22);
      this.world.fx.ring(p.x, p.y, 1.6, 0xffe14a, 500, true);
      this.world.markStatsDirty();
      this.world.refreshStats();
      p.hp = p.maxHp; p.mana = p.stats.maxMana;   // 레벨업 시 완전 회복
      playSfx('levelUp');
    }
  }

  private maybeShowLevelUp() {
    if (this.modal || this.pendingLevelUps <= 0 || this.world.player.dead || this.leaving) return;
    this.pendingLevelUps--;
    const level = run.level - this.pendingLevelUps;
    const choices = rollSkillChoices(rng, run.skills);
    this.ctrl.pointerDown = false;
    this.modal = showLevelUp(level, choices, (id) => {
      applySkillChoice(run.skills, run.slots, id);
      this.modal = null;
      this.hud.invalidateSlots();
      this.world.markStatsDirty();
    });
  }

  update(time: number, delta: number) {
    this.maybeShowLevelUp();
    if (!this.modal) this.world.update(delta / 1000, time, (dt) => this.ctrl.update(dt));
    this.updateTargetRing(time);
    this.updateLookAhead(delta / 1000);
    this.loot.setHovered(this.ctrl.hovered ? null : this.loot.itemAtScreen(this.ctrl.pointerWorld.x, this.ctrl.pointerWorld.y));
    this.loot.update();
    this.hud.update(this.world, this.ctrl);
    if (this.isBossMap && this.exitPortal?.open && !this.modal && !this.leaving && dist(this.world.player, this.exitPortal) < 0.9) this.openReturnStone();
    else if (!this.isBossMap) this.checkExit();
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
    const dbg = {
      spawnLoot(n = 8) {
        const p = self.world.player;
        const rar = ['normal', 'magic', 'rare', 'unique', 'normal', 'magic'] as const;
        const drops: Drop[] = [];
        for (let i = 0; i < n; i++) drops.push({ type: 'item', item: generateItem(rng, { rarity: rar[i % rar.length] }) });
        const helm = generateItem(rng, { rarity: 'normal', baseId: 'iron_helm' }); helm.sockets = 3;
        drops.push({ type: 'item', item: helm }, { type: 'rune', item: createRune('kenaz') }, { type: 'gold', amount: 42 });
        self.loot.spawnDrops(p.x + 1.5, p.y + 0.5, drops);
      },
      fillInventory() {
        const rar = ['magic', 'rare', 'unique', 'normal', 'magic', 'rare'] as const;
        for (let i = 0; i < 6; i++) run.inventory.add(generateItem(rng, { rarity: rar[i] }));
        run.inventory.add(createRune('raidho')); run.inventory.add(createRune('kenaz'));
        self.inv.render();
      },
      runewordSetup() {
        const helm = generateItem(rng, { rarity: 'normal', baseId: 'iron_helm' }); helm.sockets = 3; helm.socketed = ['fehu'];
        const sword = generateItem(rng, { rarity: 'normal', baseId: 'short_sword' }); sword.sockets = 2;
        const shield = generateItem(rng, { rarity: 'normal', baseId: 'round_shield' }); shield.sockets = 3; shield.socketed = ['uruz', 'thurisaz'];
        run.inventory.add(sword); run.inventory.add(helm); run.inventory.add(shield);
        for (const r of ['kenaz', 'raidho', 'gebo', 'wunjo', 'thurisaz', 'isa']) run.inventory.add(createRune(r));
        self.inv.render();
      },
      completeRuneword() {
        const sword = run.inventory.entries.find((e) => e.item.kind === 'equip' && e.item.baseId === 'short_sword' && e.item.sockets === 2)?.item as EquipItem;
        for (const r of ['kenaz', 'raidho']) {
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
        const ids = ['skeleton_archer', 'ghoul', 'bat', 'treasure_goblin', 'skeleton_warrior'];
        ids.forEach((id, i) => {
          const at = { x: p.x + spots[i][0], y: p.y + spots[i][1] };
          if (!w.map.walkableR(at.x, at.y, 0.3)) { at.x = p.x + (i - 2) * 0.6; at.y = p.y + 1.2; }
          w.spawnMonster(id, at, { elite: id === 'skeleton_warrior' ? w.randomElitePrefix() : null });
        });
      },
      gotoBoss() { run.mapIndex = BOSS_MAP - 1; self.gotoNextMap(); },
      engageBoss() {
        const w = self.world; const b = w.monsters.find((m) => m.isBoss)!;
        w.player.x = b.x - 4; w.player.y = b.y + 1; w.player.invulnUntil = w.time + 999;
        b.aggro = true; b.aggroTime = w.time; b.patternT = 0.3;
      },
      killBoss() {
        const w = self.world; const b = w.monsters.find((m) => m.isBoss);
        if (b) w.damageMonster(b, 1e6, {});
        self.time.delayedCall(1300, () => { const ex = self.exitPortal; if (ex) { w.player.x = ex.x - 0.3; w.player.y = ex.y; } });
      },
      giveSkill(id: string) {
        if (!run.skills[id]) applySkillChoice(run.skills, run.slots, id);
        if (!run.slots.includes(id)) run.slots[3] = id;
        self.hud.invalidateSlots();
      },
      slotOf(id: string) { return run.slots.indexOf(id); },
      chooseReturn() { (document.querySelector('.overlay.return-stone .choice') as unknown as { __pick?: () => void } | null)?.__pick?.(); },
      killPlayer() {
        run.inventory.add(createRune('fehu')); run.inventory.add(createRune('kenaz')); run.inventory.add(createRune('gebo'));
        self.world.player.invulnUntil = 0; self.world.damagePlayer(1e6, 'phys', null);
      },
    };
    const wnd = window as unknown as { __debug: Record<string, unknown> };
    wnd.__debug = Object.assign(wnd.__debug ?? {}, dbg);
  }
}
