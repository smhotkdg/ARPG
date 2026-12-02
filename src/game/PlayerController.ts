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
    else { this.p.pending = null; this.moveTo(this.pointerTile); this.w.fx.groundMarker(this.pointerTile.x, this.pointerTile.y); }
    if (this.hovered) this.w.fx.groundMarker(this.hovered.x, this.hovered.y, 0xff5050);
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
    if ((p.skillCd[id] ?? 0) > this.w.time) { this.w.emit('skillFail', id); return; }
    if ((def.mana ?? 0) > p.mana) { this.w.fx.floatingText(p.x, p.y, p.view.height, '마나 부족', '#6f8cff', 16); this.w.emit('skillFail', id); return; }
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
      this.announce(act.skillId);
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

  private swingSide = 1;

  /** 스킬 사용 알림: 머리 위 외침 + HUD 슬롯 반짝임 */
  private announce(id: string) {
    const p = this.p; const def = getSkill(id);
    const color = SKILL_FX_COLOR[id] ?? '#ffffff';
    this.w.fx.callout(p.x, p.y, p.view.height, `${def.name}!`, color);
    this.w.emit('skillCast', id);
    playSfx('skill');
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
        p.view.attackLunge(sp.x / l, sp.y / l, 22, 80);
        if (sw.action.kind === 'basic') {
          // 기본 공격 궤적: 플레이어 쪽에서 대상 방향으로 휘두름
          const ang = Math.atan2(sp.y, sp.x);
          const mx = (p.x + t.x) / 2, my = (p.y + t.y) / 2;
          this.w.fx.slash(mx, my, 36, ang, 0xffffff, 1.0, 170, this.swingSide *= -1);
        }
      }
      if (t && !t.dead) {
        if (sw.action.kind === 'basic') this.w.playerHit(t, 1, { knockback: 0.45 });
        else this.applySingleSkill(sw.action.skillId, t);
      }
    }
    if (sw.t >= sw.total) p.swing = null;
  }

  private applySingleSkill(id: string, t: Monster) {
    const w = this.w; const rank = run.skills[id] ?? 1; const prm = skillParams(id, rank);
    const p = this.p;
    const sp = tileToScreen(t.x - p.x, t.y - p.y); const ang = Math.atan2(sp.y, sp.x);
    if (id === 'bash') {
      // 위에서 내려찍는 큰 궤적 + 충격파
      w.fx.slash(t.x, t.y, 30, Math.PI / 2, 0xffb040, 1.6, 220, 1);
      w.playerHit(t, prm.damage / 100, { knockback: prm.knockback * 1.4, hitstop: 110, strong: true });
      w.fx.ring(t.x, t.y, 1.6, 0xffc060, 320, true);
      w.fx.ring(t.x, t.y, 2.2, 0xffe0a0, 360);
      w.fx.sparks(t.x, t.y, 20, 0xffc060, 16, 1.4);
      w.fx.crack(t.x, t.y);
      w.fx.dust(t.x, t.y, 6);
      w.fx.shake(0.009, 140);
      w.fx.zoomPunch(0.045, 90);
      w.fx.screenFlash(0xffa040, 0.12, 120);
    } else if (id === 'rend') {
      // 교차하는 붉은 두 번 베기 + 피 튀김
      w.fx.slash(t.x, t.y, 34, ang + 0.6, 0xff3030, 1.2, 180, 1);
      this.scene.time.delayedCall(70, () => w.fx.slash(t.x, t.y, 34, ang - 0.6, 0xff6060, 1.2, 180, -1));
      const killed = w.playerHit(t, prm.damage / 100, { knockback: 0.3, hitstop: 80, strong: true });
      if (!killed) w.applyBleed(t, w.rollPlayerDamage(prm.bleed / 100), prm.duration);
      w.fx.sparks(t.x, t.y, 30, 0xd01010, 18, 1.2);
      w.fx.ring(t.x, t.y, 1.0, 0xff2020, 260, true);
      w.fx.shake(0.006, 100);
      w.fx.zoomPunch(0.03, 80);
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
    this.announce(id);
    const dir = normDir(p, act.point);
    const dirSp = tileToScreen(dir.x, dir.y); const dirAng = Math.atan2(dirSp.y, dirSp.x);
    p.view.setFacing(dirSp.x);

    switch (id) {
      case 'whirlwind': {
        // 몸을 두 바퀴 돌리며 원형 궤적 4개 + 바람 링
        this.scene.tweens.add({ targets: p.view.body, angle: { from: 0, to: 720 }, duration: 380, ease: 'Cubic.easeOut' });
        for (let k = 0; k < 4; k++) {
          this.scene.time.delayedCall(k * 60, () => {
            const a = (k / 4) * Math.PI * 2;
            const off = tileToScreen(Math.cos(a) * 0.9, Math.sin(a) * 0.9);
            const ox = p.x + Math.cos(a) * 0.9, oy = p.y + Math.sin(a) * 0.9;
            w.fx.slash(ox, oy, 30, Math.atan2(off.y, off.x) + Math.PI / 2, 0xcfe0ff, 1.3, 200, 1);
          });
        }
        w.fx.ring(p.x, p.y, prm.radius, 0xdfe6ff, 320, true);
        w.fx.ring(p.x, p.y, prm.radius * 1.2, 0xffffff, 380);
        w.fx.dust(p.x, p.y, 10, 1.6);
        w.fx.shake(0.006, 160);
        w.fx.zoomPunch(0.03, 90);
        for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { knockback: 0.9, hitstop: 70 });
        p.swing = { t: 0, total: 0.38, impactAt: 0, impacted: true, action: act };
        break;
      }
      case 'battle_cry': {
        p.buffs = p.buffs.filter((b) => b.id !== 'battle_cry');
        p.buffs.push({ id: 'battle_cry', until: w.time + prm.duration, effects: [{ stat: 'damagePct', value: prm.damagePct }] });
        w.markStatsDirty();
        // 세 겹 황금 파동 + 화면 섬광 + 지속 오라(World에서 표시)
        for (let k = 0; k < 3; k++) this.scene.time.delayedCall(k * 110, () => w.fx.ring(p.x, p.y, 2.5 + k * 1.2, 0xffc040, 500, k === 0));
        w.fx.sparks(p.x, p.y, 40, 0xffd060, 20, 1.6);
        w.fx.floatingText(p.x, p.y, p.view.height + 34, `공격력 +${prm.damagePct}%`, '#ffc040', 18);
        w.fx.screenFlash(0xffc040, 0.18, 220);
        w.fx.shake(0.007, 220);
        w.fx.zoomPunch(0.04, 120);
        p.view.windup(200);
        for (const m of w.monstersInRadius(p.x, p.y, 3)) if (!m.isBoss) { m.knockVx = (m.x - p.x) * 3; m.knockVy = (m.y - p.y) * 3; m.knockT = 0.12; m.view.hitReact(m.x - p.x); }
        break;
      }
      case 'leap': {
        let to = clampTarget(p, act.point, prm.range);
        to = this.lastWalkableOnLine(p, to);
        const fromX = p.x, fromY = p.y;
        p.invulnUntil = w.time + 0.4;
        p.motion = {
          fromX, fromY, toX: to.x, toY: to.y, t: 0, dur: 0.4, arc: 90,
          onStep: () => { if (Math.random() < 0.5) w.fx.afterimage(p.view, 0xd0b080, 220); },
          onEnd: () => {
            w.fx.ring(p.x, p.y, prm.radius, 0xd0b080, 340, true);
            w.fx.ring(p.x, p.y, prm.radius * 1.5, 0xfff0c0, 420);
            w.fx.crack(p.x, p.y); w.fx.spikes(p.x, p.y, 5);
            w.fx.dust(p.x, p.y, 12, 2);
            w.fx.shake(0.012, 200);
            w.fx.zoomPunch(0.05, 100);
            w.fx.screenFlash(0xfff0c0, 0.12, 120);
            for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { knockback: 1.1, hitstop: 90, strong: true });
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
            w.fx.afterimage(p.view, 0x80b0ff, 240);
            if (Math.random() < 0.6) w.fx.streak(x, y, dirAng);
            if (Math.random() < 0.4) w.fx.dust(x, y, 2, 0.6);
            for (const m of w.monstersInRadius(x, y, 0.9)) {
              if (hit.has(m.id)) continue;
              hit.add(m.id);
              w.playerHit(m, prm.damage / 100, { knockback: prm.knockback, hitstop: 70, strong: true });
              w.fx.sparks(m.x, m.y, 30, 0x9fc8ff, 12, 1.3);
              w.fx.shake(0.008, 90);
            }
          },
          onEnd: () => { w.fx.dust(p.x, p.y, 6, 1.2); w.fx.ring(p.x, p.y, 1.2, 0x9fc8ff, 250); },
        };
        break;
      }
      case 'earthquake': {
        const hit = new Set<number>();
        const steps = Math.ceil(prm.length / 0.7);
        p.swing = { t: 0, total: 0.3, impactAt: 0, impacted: true, action: act };
        p.view.attackLunge(dirSp.x > 0 ? 1 : -1, 0.5, 18, 120);
        w.fx.slash(p.x + dir.x * 0.6, p.y + dir.y * 0.6, 20, Math.PI / 2, 0xffa050, 1.5, 200, 1);
        w.fx.zoomPunch(0.04, 110);
        for (let i = 1; i <= steps; i++) {
          const x = p.x + dir.x * i * 0.7, y = p.y + dir.y * i * 0.7;
          if (!w.map.walkable(x, y)) break;
          w.schedule(i * 0.045, () => {
            w.fx.crack(x, y);
            w.fx.spikes(x, y, 3);
            if (i % 2 === 0) w.fx.dust(x, y, 3, 0.8);
            for (const m of w.monstersInRadius(x, y, prm.width)) {
              if (hit.has(m.id)) continue;
              hit.add(m.id);
              w.playerHit(m, prm.damage / 100, { knockback: 0.6, hitstop: 60, strong: true });
              m.knockVx = 0; m.knockVy = 0; m.knockT = 0;
              m.view.lift = 0;
              this.scene.tweens.add({ targets: m.view, lift: 26, duration: 130, yoyo: true, ease: 'Quad.easeOut' });
            }
          });
        }
        w.fx.shake(0.011, 380);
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

const SKILL_FX_COLOR: Record<string, string> = {
  bash: '#ffb040', whirlwind: '#cfe0ff', leap: '#f0d890', battle_cry: '#ffc040', shield_charge: '#9fc8ff', earthquake: '#ffa050', rend: '#ff5050',
};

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
