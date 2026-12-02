import Phaser from 'phaser';
import { generateField } from '../core/mapgen';
import { rng } from '../core/rng';
import { dist, tileToScreen } from '../core/iso';
import { World } from '../game/World';
import { PlayerController } from '../game/PlayerController';
import { newRun, run } from '../game/RunState';
import { LootManager, type GroundItem } from '../game/Loot';
import { Hud } from '../ui/Hud';
import { InventoryPanel } from '../ui/InventoryPanel';
import { xpToNext } from '../core/stats';
import { SKILL_CONFIG } from '../core/data';
import { createRune, generateItem, rollDrops, type Drop } from '../core/items';
import type { Item } from '../core/types';
import type { Monster } from '../game/actors';
import { playSfx } from '../audio/sfx';
import { tooltip } from '../ui/Tooltip';
import { CodexPanel } from '../ui/CodexPanel';
import { banner, toast } from '../ui/Notify';
import { socketRune } from '../core/runewords';
import { addFragment, discoverRuneword } from '../core/save';
import { getRune, getRuneword } from '../core/data';
import { persist, profile } from '../game/profile';
import type { EquipItem } from '../core/types';

export class GameScene extends Phaser.Scene {
  world!: World;
  ctrl!: PlayerController;
  hud!: Hud;
  loot!: LootManager;
  inv!: InventoryPanel;
  codex!: CodexPanel;

  constructor() { super('Game'); }

  create() {
    const map = generateField(rng);
    this.world = new World(this, map);
    const p = this.world.spawnPlayer(map.start);
    this.ctrl = new PlayerController(this, this.world);
    this.loot = new LootManager(this, this.world);
    this.hud = new Hud();
    this.hud.mapName = '묘지 1';
    this.inv = new InventoryPanel({
      onChanged: () => { this.world.refreshStats(); this.hud.invalidateSlots(); },
      onDropToGround: (item) => this.dropItemToGround(item),
      getStats: () => this.world.player.stats,
      onSocket: (rune, target) => this.socket(rune, target),
    });
    this.codex = new CodexPanel();

    for (const room of map.rooms.slice(1)) {
      const n = rng.int(2, 4);
      for (let i = 0; i < n; i++) {
        const at = { x: rng.int(room.x + 1, room.x + room.w - 2), y: rng.int(room.y + 1, room.y + room.h - 2) };
        if (map.isFloor(at.x, at.y)) this.world.spawnMonster('skeleton_warrior', at, { elite: rng.chance(0.08) ? this.world.randomElitePrefix() : null });
      }
    }

    const cam = this.cameras.main;
    const sp = tileToScreen(p.x, p.y);
    cam.centerOn(sp.x, sp.y);
    cam.startFollow(p.view.root, true, 0.12, 0.12);

    this.ctrl.clickInterceptor = (wx, wy) => {
      const gi = this.loot.itemAtScreen(wx, wy);
      if (!gi) return false;
      this.ctrl.moveTo(gi, () => this.tryPickup(gi));
      return true;
    };

    this.world.on('monsterKilled', (m: Monster) => this.onMonsterKilled(m));
    this.world.on('goldPicked', (n: number) => { run.gold += n; });
    this.world.on('playerDied', () => {
      this.time.delayedCall(1800, () => { newRun(); this.scene.restart(); });
    });
    this.input.keyboard!.on('keydown-I', () => { this.codex.toggle(false); this.inv.toggle(); });
    this.input.keyboard!.on('keydown-K', () => { this.inv.toggle(false); this.codex.toggle(); });
    this.input.keyboard!.on('keydown-ESC', () => { this.inv.toggle(false); this.codex.toggle(false); });
    this.events.once('shutdown', () => this.cleanup());
    this.installDebug();
  }

  private cleanup() {
    this.hud.destroy(); this.inv.destroy(); this.codex.destroy(); this.loot.destroy(); this.world.destroy(); tooltip.hide();
  }

  onMonsterKilled(m: Monster) {
    this.gainXp(m.xp);
    const cat = m.isBoss ? 'boss' : m.isElite ? 'elite' : m.def.drop;
    const s = this.world.player.stats;
    const drops = rollDrops(rng, cat, { magicFind: s.magicFind, goldFind: s.goldFind, empowered: run.tier > 0 });
    if (drops.length) this.loot.spawnDrops(m.x, m.y, drops);
  }

  tryPickup(gi: GroundItem) {
    const p = this.world.player;
    if (!this.loot.items.includes(gi) || dist(p, gi) > 1.3) return;
    const d = gi.drop;
    if (d.type === 'item' || d.type === 'rune') {
      if (!run.inventory.add(d.item)) { this.world.fx.floatingText(p.x, p.y, p.view.height, '인벤토리 공간 부족', '#ff6060', 14); return; }
      if (d.type === 'rune') run.runesFound.push(d.item.runeId);
      playSfx('pickup');
      this.inv.render();
    } else if (d.type === 'fragment') {
      run.fragmentsFound++;
      playSfx('pickup');
      const r = addFragment(profile);
      persist();
      if (r) {
        const rw = getRuneword(r.runewordId);
        const what = ['', `베이스: ${({ weapon: '무기', helm: '투구', armor: '갑옷', shield: '방패', gloves: '장갑' } as const)[rw.slot]}`, `룬 ${rw.sockets}개`, `룬 순서: ${rw.runes.map((x) => getRune(x).name).join('-')}`][r.level];
        toast(`📜 고문서 조각 — 미지의 룬워드 힌트 (${r.level}/3) · ${what}  [K: 도감]`, 3500);
      } else toast('📜 고문서 조각 — 모든 룬워드를 이미 알고 있다');
      this.codex.render();
    } else if (d.type === 'gold') run.gold += d.amount;
    this.loot.remove(gi);
  }

  /** 룬을 아이템 소켓에 박는다 (인벤토리 드래그) */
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

  gainXp(n: number) {
    if (run.level >= SKILL_CONFIG.maxLevel) return;
    run.xp += n;
    while (run.xp >= xpToNext(run.level) && run.level < SKILL_CONFIG.maxLevel) {
      run.xp -= xpToNext(run.level);
      run.level++;
      const p = this.world.player;
      this.world.fx.floatingText(p.x, p.y, p.view.height + 20, 'LEVEL UP!', '#ffe14a', 22);
      this.world.markStatsDirty();
    }
  }

  update(time: number, delta: number) {
    this.world.update(delta / 1000, time, (dt) => this.ctrl.update(dt));
    this.loot.setHovered(this.ctrl.hovered ? null : this.loot.itemAtScreen(this.ctrl.pointerWorld.x, this.ctrl.pointerWorld.y));
    this.loot.update();
    this.hud.update(this.world, this.ctrl);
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
        drops.push({ type: 'item', item: generateItem(rng, { rarity: 'normal', baseId: 'iron_helm' }) });
        (drops[drops.length - 1] as { item: { sockets: number } }).item.sockets = 3;
        drops.push({ type: 'rune', item: createRune('kenaz') }, { type: 'gold', amount: 42 });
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
    };
    const w = window as unknown as { __debug: Record<string, unknown> };
    w.__debug = Object.assign(w.__debug ?? {}, dbg);
  }
}
