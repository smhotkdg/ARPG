// 플레이어 입력 처리 + 이동/공격/스킬 실행
import Phaser from 'phaser';
import { dist, screenToTile, tileToScreen, type Vec } from '../core/iso';
import { findPath, lineWalkable } from '../core/pathfinding';
import { getSkill } from '../core/data';
import { skillParams } from '../core/skills';
import { playSfx } from '../audio/sfx';
import type { Monster, Player, PlayerAction } from './actors';
import type { World } from './World';
import { run } from './RunState';

const BASIC_RANGE = 0.9;

export class PlayerController {
  pointerDown = false;
  hovered: Monster | null = null;
  pointerTile: Vec = { x: 0, y: 0 };
  private holdRepath = 0;
  /** 아이템 줍기 등 외부에서 지정하는 이동 목표 */
  onArrive: (() => void) | null = null;
  inputBlocked = () => false;
  /** 클릭을 먼저 가로챌 처리기 (바닥 아이템 줍기 등). true면 처리됨 */
  clickInterceptor: ((wx: number, wy: number) => boolean) | null = null;
  pointerWorld: Vec = { x: 0, y: 0 };

  constructor(private scene: Phaser.Scene, private w: World) {
    const input = scene.input;
    input.mouse?.disableContextMenu();
    input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      if (this.inputBlocked() || !ptr.leftButtonDown()) return;
      this.pointerDown = true;
      this.updatePointer();
      this.click();
    });
    input.on('pointerup', () => { this.pointerDown = false; });
    const keys = ['Q', 'W', 'E', 'R'];
    keys.forEach((k, i) => input.keyboard?.on(`keydown-${k}`, () => { if (!this.inputBlocked()) this.castSlot(i); }));
  }

  get p(): Player { return this.w.player; }

  private updatePointer() {
    const ptr = this.scene.input.activePointer;
    const wp = ptr.positionToCamera(this.scene.cameras.main) as Phaser.Math.Vector2;
    this.pointerWorld = { x: wp.x, y: wp.y };
    this.pointerTile = screenToTile(wp.x, wp.y);
    this.hovered = this.w.monsterAtScreen(wp.x, wp.y);
  }

  /** 좌클릭: 몬스터면 기본 공격, 아니면 이동 */
  private click() {
    if (this.p.dead) return;
    this.onArrive = null;
    if (!this.hovered && this.clickInterceptor?.(this.pointerWorld.x, this.pointerWorld.y)) { this.pointerDown = false; return; }
    if (this.hovered) { this.p.pending = { kind: 'basic', target: this.hovered }; this.p.path = []; }
    else { this.p.pending = null; this.moveTo(this.pointerTile); }
  }

  moveTo(t: Vec, onArrive?: () => void) {
    const p = this.p;
    if (lineWalkable(this.w.map, p, t, p.radius * 0.8) && this.w.map.walkable(t.x, t.y)) p.path = [{ x: t.x, y: t.y }];
    else p.path = findPath(this.w.map, p, t) ?? [];
    if (onArrive) { this.onArrive = onArrive; this.p.pending = null; }
  }

  castSlot(i: number) {
    const id = run.slots[i];
    if (!id || this.p.dead) return;
    this.updatePointer();
    const def = getSkill(id);
    const p = this.p;
    if ((p.skillCd[id] ?? 0) > this.w.time) return;
    if ((def.mana ?? 0) > p.mana) { this.w.fx.floatingText(p.x, p.y, p.view.height, '마나 부족', '#6f8cff', 14); return; }
    const target = this.hovered;
    const point = target ? { x: target.x, y: target.y } : { ...this.pointerTile };
    if (def.target === 'single') {
      const t = target ?? this.nearestMonster(2.2);
      if (!t) { this.w.fx.floatingText(p.x, p.y, p.view.height, '대상 없음', '#aaaaaa', 13); return; }
      p.pending = { kind: 'skill', skillId: id, target: t, point };
      p.path = [];
    } else if (!p.swing && !p.motion) {
      this.execute({ kind: 'skill', skillId: id, target, point });
    } else {
      p.pending = { kind: 'skill', skillId: id, target, point };
    }
  }

  private nearestMonster(r: number) {
    let best: Monster | null = null, bd = r;
    for (const m of this.w.monsters) { const d = dist(m, this.p); if (!m.dead && d < bd) { bd = d; best = m; } }
    return best;
  }

  update(dt: number) {
    const p = this.p;
    const w = this.w;
    if (p.dead) return;
    this.updatePointer();
    const s = p.stats;
    p.hp = Math.min(p.maxHp, p.hp + s.hpRegen * dt);
    p.mana = Math.min(s.maxMana, p.mana + s.manaRegen * dt);
    p.attackCd -= dt;
    // 버프 만료
    if (p.buffs.some((b) => b.until <= w.time)) { p.buffs = p.buffs.filter((b) => b.until > w.time); w.markStatsDirty(); }
    if (p.rageStacks > 0 && w.time > p.rageUntil) { p.rageStacks = 0; }

    if (p.motion) { this.updateMotion(dt); return; }
    if (p.swing) { this.updateSwing(dt); return; }

    // 마우스를 누르고 있으면 계속 이동 / 공격
    if (this.pointerDown && !p.pending && !this.onArrive) {
      this.holdRepath -= dt;
      if (this.holdRepath <= 0) {
        this.holdRepath = 0.12;
        if (this.hovered) p.pending = { kind: 'basic', target: this.hovered };
        else this.moveTo(this.pointerTile);
      }
    }

    const act = p.pending;
    if (act) {
      if (act.kind === 'skill' && getSkill(act.skillId).target !== 'single') { this.execute(act); p.pending = null; return; }
      const t = act.target!;
      if (t.dead) { p.pending = null; return; }
      const range = (act.kind === 'skill' ? skillParams(act.skillId, run.skills[act.skillId] ?? 1).range ?? BASIC_RANGE : BASIC_RANGE) + t.radius + p.radius;
      if (dist(p, t) <= range) {
        if (act.kind === 'basic' && p.attackCd > 0) return;
        this.startSwing(act);
        if (!this.pointerDown || act.kind === 'skill') p.pending = null;
      } else {
        p.repathT -= dt;
        if (p.repathT <= 0 || p.path.length === 0) { p.repathT = 0.25; this.moveTo(t); }
        this.followPath(dt);
      }
      return;
    }
    this.followPath(dt);
  }

  private followPath(dt: number) {
    const p = this.p;
    if (!p.path.length) {
      if (this.onArrive) { const f = this.onArrive; this.onArrive = null; f(); }
      return;
    }
    const goal = p.path[0];
    const d = dist(p, goal);
    const step = p.stats.moveSpeed * dt;
    if (d <= step) { p.x = goal.x; p.y = goal.y; p.path.shift(); return; }
    const dx = ((goal.x - p.x) / d) * step, dy = ((goal.y - p.y) / d) * step;
    if (!this.w.moveActor(p, dx, dy)) p.path = [];
    p.view.setFacing(tileToScreen(dx, dy).x);
  }

  private startSwing(act: PlayerAction) {
    const p = this.p;
    const aps = p.stats.attacksPerSecond * (1 + (p.rageStacks * this.rageBonus()) / 100);
    const total = act.kind === 'basic' ? 1 / aps : Math.max(0.3, 0.85 / aps);
    if (act.kind === 'skill') {
      const def = getSkill(act.skillId);
      p.mana -= def.mana ?? 0;
      if (def.cooldown) p.skillCd[act.skillId] = this.w.time + def.cooldown;
    }
    p.swing = { t: 0, total, impactAt: total * 0.45, impacted: false, action: act };
    p.attackCd = 1 / aps;
    if (act.target) {
      const sp = tileToScreen(act.target.x - p.x, act.target.y - p.y);
      p.view.setFacing(sp.x);
    }
    p.view.windup(total * 450);
    playSfx('swing');
  }

  rageBonus() {
    const rank = run.skills['rage'];
    return rank ? skillParams('rage', rank).attackSpeedPerStack : 0;
  }

  private updateSwing(dt: number) {
    const p = this.p; const sw = p.swing!;
    sw.t += dt;
    if (!sw.impacted && sw.t >= sw.impactAt) {
      sw.impacted = true;
      const t = sw.action.target;
      if (t) {
        const sp = tileToScreen(t.x - p.x, t.y - p.y); const l = Math.hypot(sp.x, sp.y) || 1;
        p.view.attackLunge(sp.x / l, sp.y / l, 14, 70);
      }
      if (t && !t.dead) {
        if (sw.action.kind === 'basic') this.w.playerHit(t, 1, { knockback: 0.3 });
        else this.applySingleSkill(sw.action.skillId, t);
      }
    }
    if (sw.t >= sw.total) p.swing = null;
  }

  private applySingleSkill(id: string, t: Monster) {
    const w = this.w; const rank = run.skills[id] ?? 1; const prm = skillParams(id, rank);
    if (id === 'bash') {
      w.playerHit(t, prm.damage / 100, { knockback: prm.knockback, hitstop: 70 });
      w.fx.ring(t.x, t.y, 0.9, 0xffe0a0, 200);
      w.fx.shake(0.004, 90);
    } else if (id === 'rend') {
      const killed = w.playerHit(t, prm.damage / 100, { knockback: 0.2 });
      if (!killed) w.applyBleed(t, w.rollPlayerDamage(prm.bleed / 100), prm.duration);
      w.fx.ring(t.x, t.y, 0.8, 0xff3030, 220);
    }
  }

  /** 즉발형/지점형 스킬 실행 */
  private execute(act: PlayerAction) {
    if (act.kind !== 'skill') return;
    const w = this.w, p = this.p;
    const id = act.skillId; const def = getSkill(id); const rank = run.skills[id] ?? 1; const prm = skillParams(id, rank);
    if ((p.skillCd[id] ?? 0) > w.time || (def.mana ?? 0) > p.mana) return;
    p.mana -= def.mana ?? 0;
    if (def.cooldown) p.skillCd[id] = w.time + def.cooldown;
    p.path = []; p.pending = null;
    playSfx('skill');
    const dir = normDir(p, act.point);
    p.view.setFacing(tileToScreen(dir.x, dir.y).x);

    switch (id) {
      case 'whirlwind': {
        w.fx.ring(p.x, p.y, prm.radius, 0xdfe6ff, 280);
        w.fx.ring(p.x, p.y, prm.radius * 0.6, 0xffffff, 200);
        this.scene.tweens.add({ targets: p.view.body, angle: { from: 0, to: 360 }, duration: 260 });
        for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { knockback: 0.5, hitstop: 40 });
        p.swing = { t: 0, total: 0.28, impactAt: 0, impacted: true, action: act };
        break;
      }
      case 'battle_cry': {
        p.buffs = p.buffs.filter((b) => b.id !== 'battle_cry');
        p.buffs.push({ id: 'battle_cry', until: w.time + prm.duration, effects: [{ stat: 'damagePct', value: prm.damagePct }] });
        w.markStatsDirty();
        w.fx.ring(p.x, p.y, 3, 0xffc040, 450, true);
        w.fx.floatingText(p.x, p.y, p.view.height + 10, `공격력 +${prm.damagePct}%`, '#ffc040', 16);
        w.fx.shake(0.003, 120);
        break;
      }
      case 'leap': {
        let to = clampTarget(p, act.point, prm.range);
        to = this.lastWalkableOnLine(p, to);
        const fromX = p.x, fromY = p.y;
        p.invulnUntil = w.time + 0.4;
        p.motion = {
          fromX, fromY, toX: to.x, toY: to.y, t: 0, dur: 0.38, arc: 60,
          onEnd: () => {
            w.fx.ring(p.x, p.y, prm.radius, 0xd0b080, 300, true);
            w.fx.crack(p.x, p.y);
            w.fx.shake(0.007, 140);
            for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { knockback: 0.8, hitstop: 60 });
          },
        };
        break;
      }
      case 'shield_charge': {
        let to = { x: p.x + dir.x * prm.distance, y: p.y + dir.y * prm.distance };
        to = this.lastWalkableOnLine(p, to);
        const hit = new Set<number>();
        p.motion = {
          fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: Math.max(0.12, dist(p, to) / 16), arc: 0,
          onStep: (x, y) => {
            for (const m of w.monstersInRadius(x, y, 0.9)) {
              if (hit.has(m.id)) continue;
              hit.add(m.id);
              w.playerHit(m, prm.damage / 100, { knockback: prm.knockback, hitstop: 35 });
              w.fx.shake(0.004, 60);
            }
          },
        };
        break;
      }
      case 'earthquake': {
        const hit = new Set<number>();
        const steps = Math.ceil(prm.length / 0.7);
        p.swing = { t: 0, total: 0.3, impactAt: 0, impacted: true, action: act };
        p.view.attackLunge(tileToScreen(dir.x, dir.y).x > 0 ? 1 : -1, 0.5, 10, 120);
        for (let i = 1; i <= steps; i++) {
          const x = p.x + dir.x * i * 0.7, y = p.y + dir.y * i * 0.7;
          if (!w.map.walkable(x, y)) break;
          w.schedule(i * 0.045, () => {
            w.fx.crack(x, y);
            for (const m of w.monstersInRadius(x, y, prm.width)) {
              if (hit.has(m.id)) continue;
              hit.add(m.id);
              w.playerHit(m, prm.damage / 100, { knockback: 0.4, hitstop: 30 });
            }
          });
        }
        w.fx.shake(0.006, 260);
        break;
      }
    }
  }

  private lastWalkableOnLine(from: Vec, to: Vec): Vec {
    const d = dist(from, to); const steps = Math.ceil(d / 0.2);
    let last = { x: from.x, y: from.y };
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
      if (!this.w.map.walkableR(x, y, this.p.radius * 0.8)) break;
      last = { x, y };
    }
    return last;
  }

  private updateMotion(dt: number) {
    const p = this.p; const mo = p.motion!;
    mo.t += dt;
    const k = Math.min(1, mo.t / mo.dur);
    p.x = mo.fromX + (mo.toX - mo.fromX) * k;
    p.y = mo.fromY + (mo.toY - mo.fromY) * k;
    p.view.lift = Math.sin(k * Math.PI) * mo.arc;
    mo.onStep?.(p.x, p.y);
    if (k >= 1) { p.view.lift = 0; p.motion = null; mo.onEnd?.(); }
  }
}

function normDir(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x, dy = to.y - from.y; const d = Math.hypot(dx, dy);
  if (d < 0.01) return { x: 0.707, y: 0.707 };
  return { x: dx / d, y: dy / d };
}
function clampTarget(from: Vec, to: Vec, max: number): Vec {
  const d = dist(from, to);
  if (d <= max) return { ...to };
  return { x: from.x + ((to.x - from.x) / d) * max, y: from.y + ((to.y - from.y) / d) * max };
}
