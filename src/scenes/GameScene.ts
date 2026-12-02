import Phaser from 'phaser';
import { generateField } from '../core/mapgen';
import { rng } from '../core/rng';
import { tileToScreen } from '../core/iso';
import { World } from '../game/World';
import { PlayerController } from '../game/PlayerController';
import { newRun, run } from '../game/RunState';
import { Hud } from '../ui/Hud';
import { xpToNext } from '../core/stats';
import { SKILL_CONFIG } from '../core/data';
import type { Monster } from '../game/actors';

export class GameScene extends Phaser.Scene {
  world!: World;
  ctrl!: PlayerController;
  hud!: Hud;

  constructor() { super('Game'); }

  create() {
    const map = generateField(rng);
    this.world = new World(this, map);
    const p = this.world.spawnPlayer(map.start);
    this.ctrl = new PlayerController(this, this.world);
    this.hud = new Hud();
    this.hud.mapName = '묘지 1';

    // M1: 해골 전사만 배치
    for (const room of map.rooms.slice(1)) {
      const n = rng.int(2, 4);
      for (let i = 0; i < n; i++) {
        const at = { x: rng.int(room.x + 1, room.x + room.w - 2), y: rng.int(room.y + 1, room.y + room.h - 2) };
        if (map.isFloor(at.x, at.y)) this.world.spawnMonster('skeleton_warrior', at);
      }
    }

    const cam = this.cameras.main;
    const sp = tileToScreen(p.x, p.y);
    cam.centerOn(sp.x, sp.y);
    cam.startFollow(p.view.root, true, 0.12, 0.12);

    this.world.on('monsterKilled', (m: Monster) => this.gainXp(m.xp));
    this.world.on('playerDied', () => {
      this.time.delayedCall(1800, () => { newRun(); this.scene.restart(); });
    });
    this.events.once('shutdown', () => { this.hud.destroy(); this.world.destroy(); });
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
    this.hud.update(this.world, this.ctrl);
  }
}
