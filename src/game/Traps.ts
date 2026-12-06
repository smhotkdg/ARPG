// 함정 동작: 굴러오는 바위 · 화살 구멍 · 꺼지는 바닥. 플레이어와 몬스터 모두에게 피해.
import Phaser from 'phaser';
import { depthOf, tileToScreen, type Vec } from '../core/iso';
import { placeTraps, TRAPS, trapDamageMul, type TrapDef } from '../core/traps';
import { rng } from '../core/rng';
import { playSfx } from '../audio/sfx';
import type { World } from './World';
import type { Actor } from './actors';

interface Boulder { def: Extract<TrapDef, { kind: 'boulder' }>; next: number; state: 'idle' | 'warn' | 'roll'; t: number; x: number; y: number; hit: Set<number>; sprite?: Phaser.GameObjects.Image; offWarn?: () => void }
interface Hole { def: Extract<TrapDef, { kind: 'arrowHole' }>; next: number; warned: boolean; glow: Phaser.GameObjects.Image; revealed?: boolean }
interface Dart { x: number; y: number; vx: number; vy: number; ttl: number; sprite: Phaser.GameObjects.Image }
interface Pit { def: Extract<TrapDef, { kind: 'floor' }>; state: 'armed' | 'crack' | 'open'; t: number; crack: Phaser.GameObjects.Image; hole?: Phaser.GameObjects.Image; revealed?: boolean }

export class TrapSystem {
  private boulders: Boulder[] = [];
  private holes: Hole[] = [];
  private darts: Dart[] = [];
  private pits: Pit[] = [];
  private mul: number;
  defs: TrapDef[];

  constructor(private w: World, private scene: Phaser.Scene, depth: number) {
    this.mul = trapDamageMul(depth);
    this.defs = placeTraps(w.map, rng, depth);
    for (const d of this.defs) {
      if (d.kind === 'boulder') this.boulders.push({ def: d, next: rng.range(...TRAPS.boulder.period), state: 'idle', t: 0, x: d.from.x, y: d.from.y, hit: new Set() });
      else if (d.kind === 'arrowHole') {
        const p = tileToScreen(d.at.x + d.dir.x * 0.5, d.at.y + d.dir.y * 0.5);
        const glow = scene.add.image(p.x, p.y - 26, 'spark').setTint(0xff6020).setAlpha(0.15).setScale(1.2).setDepth(depthOf(d.at.x, d.at.y, 0.5)).setBlendMode(Phaser.BlendModes.ADD);
        this.holes.push({ def: d, next: rng.range(...TRAPS.arrowHole.period), warned: false, glow });
      } else {
        const p = tileToScreen(d.at.x, d.at.y);
        const crack = scene.add.image(p.x, p.y, 'ring').setTint(0x3a2a1a).setAlpha(0.35).setScale(0.55, 0.55).setDepth(-3600);
        this.pits.push({ def: d, state: 'armed', t: 0, crack });
      }
    }
  }

  private dmg(range: [number, number]) { return rng.range(range[0], range[1]) * this.mul; }
  /** 함정 피해: 플레이어·몬스터 공통 */
  private hurt(a: Actor, amount: number, color = '#ffb070') {
    const w = this.w;
    if (a === w.player) w.damagePlayer(amount, 'phys', null);
    else w.damageMonster(a as never, amount, { color, knockback: 0.4, from: { x: a.x - 0.1, y: a.y - 0.1 }, trap: true, strong: true });   // v0.15.0 함정 + 넘어짐 반응
  }
  private actors(): Actor[] { return [this.w.player, ...this.w.monsters.filter((m) => !m.dead)]; }

  update(dt: number) {
    const w = this.w;
    // ---- 굴러오는 바위: 1.2초 전 진행 방향 경고선 → 직선으로 굴러감 ----
    for (const b of this.boulders) {
      b.t += dt;
      if (b.state === 'idle' && b.t >= b.next) {
        b.state = 'warn'; b.t = 0; playSfx('trap_warn');
        b.offWarn = w.fx.telegraphLine(b.def.from.x, b.def.from.y, b.def.to.x, b.def.to.y, TRAPS.boulder.radius * 2, 0xff8030);
        playSfx('bossRoar');
      } else if (b.state === 'warn' && b.t >= TRAPS.boulder.warn) {
        b.offWarn?.(); b.state = 'roll'; b.t = 0; b.x = b.def.from.x; b.y = b.def.from.y; b.hit.clear();
        b.sprite = this.scene.add.image(0, 0, 'disc').setTint(0x8a7050).setScale(0.42, 0.42);
      } else if (b.state === 'roll') {
        const dx = b.def.to.x - b.def.from.x, dy = b.def.to.y - b.def.from.y; const len = Math.hypot(dx, dy) || 1;
        b.x += (dx / len) * TRAPS.boulder.speed * dt; b.y += (dy / len) * TRAPS.boulder.speed * dt;
        const sp = tileToScreen(b.x, b.y);
        b.sprite!.setPosition(sp.x, sp.y - 18).setDepth(depthOf(b.x, b.y, 0.6)).setRotation(b.sprite!.rotation + dt * 8);
        if (rng.chance(0.3)) w.fx.dust(b.x, b.y, 2, 0.8);
        for (const a of this.actors()) {
          if (a.dead || b.hit.has(a.id) || Math.hypot(a.x - b.x, a.y - b.y) > TRAPS.boulder.radius + a.radius) continue;
          b.hit.add(a.id);
          this.hurt(a, this.dmg(TRAPS.boulder.damage));
          w.fx.shake(0.008, 140);
        }
        if (Math.hypot(b.x - b.def.from.x, b.y - b.def.from.y) >= len) {
          w.fx.dust(b.x, b.y, 8, 1.4); w.fx.shake(0.006, 120);
          b.sprite!.destroy(); b.sprite = undefined; b.state = 'idle'; b.t = 0; b.next = rng.range(...TRAPS.boulder.period);
        }
      }
    }
    // ---- 화살 구멍: 0.5초 전 구멍이 빛남 → 화살 발사 ----
    for (const h of this.holes) {
      h.next -= dt;
      if (!h.warned && h.next <= TRAPS.arrowHole.warn) { h.warned = true; playSfx('trap_warn', { vol: 0.6 }); h.glow.setAlpha(1).setScale(2); }
      if (h.next <= 0) {
        h.warned = false; h.glow.setAlpha(h.revealed ? 0.6 : 0.15).setScale(h.revealed ? 1.6 : 1.2); h.next = rng.range(...TRAPS.arrowHole.period);
        const s = TRAPS.arrowHole.speed;
        const sprite = this.scene.add.image(0, 0, 'arrow').setTint(0xffa060).setRotation(Math.atan2(tileToScreen(h.def.dir.x, h.def.dir.y).y, tileToScreen(h.def.dir.x, h.def.dir.y).x));
        this.darts.push({ x: h.def.at.x + h.def.dir.x * 0.6, y: h.def.at.y + h.def.dir.y * 0.6, vx: h.def.dir.x * s, vy: h.def.dir.y * s, ttl: TRAPS.arrowHole.range / s, sprite });
      }
    }
    for (const d of this.darts) {
      d.x += d.vx * dt; d.y += d.vy * dt; d.ttl -= dt;
      const sp = tileToScreen(d.x, d.y);
      d.sprite.setPosition(sp.x, sp.y - 26).setDepth(depthOf(d.x, d.y, 2));
      if (!w.map.walkable(d.x, d.y)) d.ttl = 0;
      for (const a of this.actors()) if (d.ttl > 0 && !a.dead && Math.hypot(a.x - d.x, a.y - d.y) < a.radius + 0.25) { this.hurt(a, this.dmg(TRAPS.arrowHole.damage)); d.ttl = 0; }
      if (d.ttl <= 0) d.sprite.destroy();
    }
    this.darts = this.darts.filter((d) => d.ttl > 0);
    // ---- 꺼지는 바닥: 밟으면 금이 가고 1.0초 뒤 꺼짐 → 몇 초 뒤 복구 (타일은 그대로라 길이 막히지 않는다) ----
    for (const pit of this.pits) {
      const r = TRAPS.floor.radius;
      pit.t += dt;
      if (pit.state === 'armed') {
        if (this.actors().some((a) => !a.dead && Math.hypot(a.x - pit.def.at.x, a.y - pit.def.at.y) < r)) {
          pit.state = 'crack'; pit.t = 0; playSfx('trap_warn', { pitch: 0.7 });
          pit.crack.setTint(0xff8040).setAlpha(0.9);
          this.scene.tweens.add({ targets: pit.crack, scaleX: 0.75, scaleY: 0.75, duration: TRAPS.floor.warn * 1000, ease: 'Quad.easeIn' });
          w.fx.dust(pit.def.at.x, pit.def.at.y, 3, 0.6);
        }
      } else if (pit.state === 'crack' && pit.t >= TRAPS.floor.warn) {
        pit.state = 'open'; pit.t = 0;
        const sp = tileToScreen(pit.def.at.x, pit.def.at.y);
        pit.hole = this.scene.add.image(sp.x, sp.y, 'disc').setTint(0x000000).setAlpha(0.85).setScale(0.6, 0.6).setDepth(-3500);
        w.fx.dust(pit.def.at.x, pit.def.at.y, 10, 1.2); w.fx.shake(0.006, 120);
        for (const a of this.actors()) if (!a.dead && Math.hypot(a.x - pit.def.at.x, a.y - pit.def.at.y) < r + a.radius) this.hurt(a, this.dmg(TRAPS.floor.damage));
      } else if (pit.state === 'open' && pit.t >= TRAPS.floor.recover) {
        pit.hole?.destroy(); pit.hole = undefined; pit.state = 'armed'; pit.t = 0;
        pit.crack.setTint(pit.revealed ? 0xff7040 : 0x3a2a1a).setAlpha(pit.revealed ? 0.85 : 0.35).setScale(0.55, 0.55);
      }
    }
  }

  /** 디버그·스크린샷: 각 함정을 즉시 작동 */
  triggerAll() {
    for (const b of this.boulders) if (b.state === 'idle') b.t = b.next;
    for (const h of this.holes) h.next = TRAPS.arrowHole.warn;
    for (const p of this.pits) if (p.state === 'armed') { p.state = 'crack'; p.t = 0; p.crack.setTint(0xff8040).setAlpha(0.9); }
  }
  positions(): Vec[] { return this.defs.map((d) => (d.kind === 'boulder' ? d.from : d.at)); }

  /** v0.18.0 랜턴 비추기: 부채꼴 안의 꺼지는 바닥·화살 구멍을 드러낸다 (진하게 + 경고 고리). 새로 드러난 수 */
  revealInCone(from: Vec, dir: Vec, range: number, halfRad: number): number {
    const inCone = (x: number, y: number) => {
      const dx = x - from.x, dy = y - from.y; const d = Math.hypot(dx, dy);
      return d <= range && (d < 0.4 || Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y) / d))) <= halfRad);
    };
    let n = 0;
    for (const pit of this.pits) {
      if (pit.revealed || pit.state !== 'armed' || !inCone(pit.def.at.x, pit.def.at.y)) continue;
      pit.revealed = true; n++;
      pit.crack.setTint(0xff7040).setAlpha(0.85);
      this.w.fx.floatingText(pit.def.at.x, pit.def.at.y, 10, '꺼지는 바닥', '#ff9a7a', 12);
    }
    for (const h of this.holes) {
      if (h.revealed || !inCone(h.def.at.x, h.def.at.y)) continue;
      h.revealed = true; n++;
      h.glow.setAlpha(0.6).setScale(1.6);
      this.w.fx.floatingText(h.def.at.x, h.def.at.y, 40, '화살 구멍', '#ff9a7a', 12);
    }
    return n;
  }
  /** 검증용: 드러난 함정 수 */
  get revealedCount() { return this.pits.filter((p) => p.revealed).length + this.holes.filter((h) => h.revealed).length; }

  destroy() {
    for (const b of this.boulders) { b.sprite?.destroy(); b.offWarn?.(); }
    for (const h of this.holes) h.glow.destroy();
    for (const d of this.darts) d.sprite.destroy();
    for (const p of this.pits) { p.crack.destroy(); p.hole?.destroy(); }
  }
}
