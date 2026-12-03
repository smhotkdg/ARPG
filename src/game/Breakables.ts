// v0.10.0 파괴 가능한 오브젝트 동작: 배치·드문 오브젝트 빛·위험 오브젝트 단서(흔들림)·저주(스카라베 떼)·독가스 장판
import Phaser from 'phaser';
import { BREAKABLES, BREAKABLE_TYPES, placeBreakables, rollBreakableDrops, type BreakableSpawn } from '../core/breakables';
import { tileToScreen } from '../core/iso';
import { rng } from '../core/rng';
import type { Drop } from '../core/items';
import { ensureBreakableTextures } from '../view/textures';
import type { Monster } from './actors';
import type { World } from './World';

interface Gas { x: number; y: number; r: number; until: number; tick: number; gfx: Phaser.GameObjects.Graphics }

export class BreakableSystem {
  readonly spawns: BreakableSpawn[];
  readonly objects: Monster[] = [];
  private glows = new Map<number, Phaser.GameObjects.Image>();
  private gas: Gas[] = [];
  private cueT = 0;
  broken = 0;
  rareOpened = 0;

  constructor(private w: World, private scene: Phaser.Scene, private depth: number) {
    ensureBreakableTextures(scene, BREAKABLE_TYPES);
    this.spawns = placeBreakables(w.map, rng, depth);
    for (const sp of this.spawns) {
      const m = w.spawnBreakable(sp);
      this.objects.push(m);
      // 드묾: 바닥 빛으로 멀리서도 보이게 (미니맵 아이콘은 Minimap이 그린다)
      if (sp.tier === 'rare' && !sp.hazard) {
        const p = tileToScreen(sp.x, sp.y);
        const g = scene.add.image(p.x, p.y, 'glow').setTint(0xffd860).setBlendMode(Phaser.BlendModes.ADD).setDepth(-3500).setScale(1.4, 0.8).setAlpha(0.5);
        scene.tweens.add({ targets: g, alpha: 0.2, duration: 900, yoyo: true, repeat: -1 });
        this.glows.set(m.id, g);
      }
    }
  }

  /** 부서졌을 때: 드랍 목록 + 위험 효과 */
  onBroken(m: Monster, ctx: { magicFind: number; goldFind: number }): Drop[] {
    const b = m.breakable!;
    this.broken++;
    this.glows.get(m.id)?.destroy(); this.glows.delete(m.id);
    if (b.hazard === 'cursed') {
      const hz = BREAKABLES.hazards.cursed;
      this.w.fx.callout(m.x, m.y, 30, `${hz.name}!`, '#e0b0ff');
      this.w.fx.ring(m.x, m.y, 1.4, 0x8040c0, 400, true);
      const n = rng.int(hz.count[0], hz.count[1]);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const at = { x: m.x + Math.cos(a) * 0.5, y: m.y + Math.sin(a) * 0.5 };
        if (!this.w.map.walkableR(at.x, at.y, 0.2)) { at.x = m.x; at.y = m.y; }
        const s = this.w.spawnMonster(hz.monster, at); s.aggro = true; s.aggroTime = this.w.time;
      }
      return [];
    }
    if (b.hazard === 'gas') {
      const hz = BREAKABLES.hazards.gas;
      this.w.fx.callout(m.x, m.y, 30, `${hz.name}!`, '#d8ff9a');
      const gfx = this.scene.add.graphics().setDepth(-3400);
      this.gas.push({ x: m.x, y: m.y, r: hz.radius, until: this.w.time + hz.duration, tick: 0.25, gfx });
      return [];
    }
    if (b.tier === 'rare') this.rareOpened++;
    return rollBreakableDrops(rng, b.tier, this.depth, ctx).drops;
  }

  update(dt: number) {
    const w = this.w; const p = w.player;
    // 위험 오브젝트 단서: 가까이 가면 미세하게 흔들린다 (억까 금지)
    this.cueT -= dt;
    if (this.cueT <= 0) {
      this.cueT = 1.1;
      for (const m of this.objects) {
        if (m.dead || !m.breakable?.hazard || Math.hypot(m.x - p.x, m.y - p.y) > BREAKABLES.cueRadius) continue;
        this.scene.tweens.add({ targets: m.view.body, angle: { from: -5, to: 5 }, duration: 70, yoyo: true, repeat: 2, onComplete: () => m.view.body.setAngle(0) });
        if (m.breakable.hazard === 'gas') w.fx.sparks(m.x, m.y, 30, 0x90e070, 2, 0.4);
        else w.fx.sparks(m.x, m.y, 30, 0xb070ff, 2, 0.4);
      }
    }
    // 독가스: 플레이어·몬스터 모두 피해
    const hz = BREAKABLES.hazards.gas;
    for (const g of this.gas) {
      const sp = tileToScreen(g.x, g.y);
      const left = Math.max(0, g.until - w.time);
      g.gfx.clear().fillStyle(0x70c040, 0.22 * Math.min(1, left)).fillEllipse(sp.x, sp.y, g.r * 64 * 1.0, g.r * 32 * 1.0);
      g.tick -= dt;
      if (g.tick <= 0) {
        g.tick = 0.5;
        if (rng.chance(0.8)) w.fx.dust(g.x + rng.range(-g.r, g.r) * 0.6, g.y + rng.range(-g.r, g.r) * 0.6, 2, 0.6);
        const dmg = hz.dps * 0.5 * (1 + hz.depthMul * (this.depth - 1));
        if (!p.dead && Math.hypot(p.x - g.x, p.y - g.y) <= g.r) w.damagePlayer(dmg, 'phys', null);
        for (const m of w.monstersInRadius(g.x, g.y, g.r)) if (!m.breakable) w.damageMonster(m, dmg, { color: '#90e070' });
      }
    }
    for (const g of this.gas) if (g.until <= w.time) g.gfx.destroy();
    this.gas = this.gas.filter((g) => g.until > w.time);
  }

  /** 미니맵용: 아직 남은 드문 오브젝트 */
  rareLeft() { return this.objects.filter((m) => !m.dead && m.breakable?.tier === 'rare' && !m.breakable.hazard); }

  destroy() {
    for (const g of this.glows.values()) g.destroy();
    for (const g of this.gas) g.gfx.destroy();
  }
}
