// 플레이어 입력 처리 + 이동 · 회피 · 스윙 타이밍. 스킬의 실제 동작은 SkillRunner.
import Phaser from 'phaser';
import { dist, screenToTile, tileToScreen, type Vec } from '../core/iso';
import { findPath, lineWalkable } from '../core/pathfinding';
import { getSkill } from '../core/data';
import { skillUsable, weaponTag } from '../core/weapons';
import { playSfx } from '../audio/sfx';
import type { Monster, Player, PlayerAction } from './actors';
import type { World } from './World';
import { run } from './RunState';
import { profile } from './profile';
import { passiveMod, passiveOn, passiveParams } from './passives';
import { SkillRunner, normDir } from './SkillRunner';

const DASH = { distance: 3.2, duration: 0.17, cooldown: 1.1, invuln: 0.3 };

/** 조작 모드별 스킬 키 (액션 모드는 W가 이동이므로 Q E R F) */
export const SKILL_KEYS = { action: ['Q', 'E', 'R', 'F'], classic: ['Q', 'W', 'E', 'R'] } as const;
export const isActionMode = () => profile.settings.controlMode === 'action';
/** 화면 기준 방향키 → 타일 좌표 벡터 */
const SCREEN_DIRS: Record<string, Vec> = { W: { x: -1, y: -1 }, S: { x: 1, y: 1 }, A: { x: -1, y: 1 }, D: { x: 1, y: -1 } };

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
  /** 스킬 키를 먼저 가로챌 처리기 (봉인된 탈출구의 E 등). true면 처리됨 */
  keyInterceptor: ((key: string) => boolean) | null = null;
  readonly runner: SkillRunner;

  constructor(private scene: Phaser.Scene, private w: World) {
    this.runner = new SkillRunner(w, this, scene);
    const input = scene.input;
    input.mouse?.disableContextMenu();
    input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      if (this.inputBlocked() || !ptr.leftButtonDown()) return;
      this.pointerDown = true;
      this.updatePointer();
      this.click();
    });
    input.on('pointerup', () => { this.pointerDown = false; });
    for (const k of ['Q', 'W', 'E', 'R', 'F']) {
      input.keyboard?.on(`keydown-${k}`, () => {
        if (this.inputBlocked()) return;
        if (this.keyInterceptor?.(k)) return;
        const i = (SKILL_KEYS[isActionMode() ? 'action' : 'classic'] as readonly string[]).indexOf(k);
        if (i >= 0) this.castSlot(i);
      });
    }
    input.keyboard?.on('keydown-SPACE', () => { if (!this.inputBlocked()) this.dash(); });
    this.moveKeys = input.keyboard!.addKeys('W,A,S,D', true, false) as Record<string, Phaser.Input.Keyboard.Key>;
  }
  private moveKeys: Record<string, Phaser.Input.Keyboard.Key>;

  /** WASD 이동 벡터 (타일 좌표, 정규화). 입력 없으면 null */
  private keyMoveDir(): Vec | null {
    if (!isActionMode() || this.inputBlocked()) return null;
    let x = 0, y = 0;
    for (const k of ['W', 'A', 'S', 'D']) if (this.moveKeys[k]?.isDown) { x += SCREEN_DIRS[k].x; y += SCREEN_DIRS[k].y; }
    const l = Math.hypot(x, y);
    return l > 0.01 ? { x: x / l, y: y / l } : null;
  }

  /** 커서 방향 (타일 좌표, 정규화) */
  aimDir(): Vec { return normDir(this.p, this.pointerTile); }

  /** 조준 보정: 커서 방향 부채꼴 안에서 가장 가까운 몬스터 */
  aimTarget(range: number): Monster | null {
    const p = this.p; const dir = this.aimDir();
    if (this.hovered && !this.hovered.dead && dist(p, this.hovered) <= range + this.hovered.radius) return this.hovered;
    let best: Monster | null = null, bestScore = Infinity;
    for (const m of this.w.monsters) {
      if (m.dead) continue;
      const d = dist(p, m);
      if (d > range + m.radius) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, ((m.x - p.x) * dir.x + (m.y - p.y) * dir.y) / (d || 1))));
      if (ang > 0.9 && d > 0.8) continue;
      const score = d + ang * 1.5;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  /** 회피 구르기 (Space): 짧은 무적 대시 */
  dash() {
    const p = this.p; const w = this.w;
    if (p.dead || p.motion || w.time < p.channelUntil || w.time < p.dashCd) { if (w.time < p.dashCd) w.emit('skillFail', '__dash'); return; }
    const dir = this.keyMoveDir() ?? this.aimDir();
    const to = this.lastWalkableOnLine(p, { x: p.x + dir.x * DASH.distance, y: p.y + dir.y * DASH.distance });
    p.swing = null; p.pending = null; p.path = []; this.onArrive = null;
    p.dashCd = w.time + DASH.cooldown;
    p.invulnUntil = Math.max(p.invulnUntil, w.time + DASH.invuln);
    const sp = tileToScreen(dir.x, dir.y); p.view.setFacing(sp.x);
    w.fx.dust(p.x, p.y, 4, 0.8);
    w.emit('skillCast', '__dash');
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: DASH.duration, arc: 10,
      onStep: () => w.fx.afterimage(p.view, 0xa0c0ff, 200),
      onEnd: () => w.fx.dust(p.x, p.y, 3, 0.6),
    };
  }

  get p(): Player { return this.w.player; }

  updatePointer() {
    const ptr = this.scene.input.activePointer;
    const wp = ptr.positionToCamera(this.scene.cameras.main) as Phaser.Math.Vector2;
    this.pointerWorld = { x: wp.x, y: wp.y };
    this.pointerTile = screenToTile(wp.x, wp.y);
    this.hovered = this.w.monsterAtScreen(wp.x, wp.y);
  }

  /** 좌클릭: 몬스터면 주력 공격, 아니면 이동 */
  private click() {
    if (this.p.dead) return;
    this.onArrive = null;
    if (!this.hovered && this.clickInterceptor?.(this.pointerWorld.x, this.pointerWorld.y)) { this.pointerDown = false; return; }
    if (isActionMode()) { this.p.path = []; return; } // 액션 모드: 누르고 있는 동안 update에서 커서 방향으로 공격
    if (this.hovered) { this.p.pending = { kind: 'basic', target: this.hovered, dir: normDir(this.p, this.hovered) }; this.p.path = []; }
    else { this.p.pending = null; this.moveTo(this.pointerTile); this.w.fx.groundMarker(this.pointerTile.x, this.pointerTile.y); }
    if (this.hovered) this.w.fx.groundMarker(this.hovered.x, this.hovered.y, 0xff5050);
  }

  moveTo(t: Vec, onArrive?: () => void) {
    const p = this.p;
    if (lineWalkable(this.w.map, p, t, p.radius * 0.8) && this.w.map.walkable(t.x, t.y)) p.path = [{ x: t.x, y: t.y }];
    else p.path = findPath(this.w.map, p, t) ?? [];
    if (onArrive) { this.onArrive = onArrive; this.p.pending = null; }
  }

  /** 슬롯의 스킬이 지금 무기로 쓸 수 있는가 (근접 ↔ 활 잠금) */
  slotLocked(i: number) {
    const id = run.slots[i];
    return !!id && !skillUsable(id, weaponTag(run.equipment));
  }

  castSlot(i: number) {
    const id = run.slots[i];
    if (!id || this.p.dead) return;
    const w = this.w; const p = this.p;
    if (this.slotLocked(i)) { w.fx.floatingText(p.x, p.y, p.view.height, '🔒 무기에 맞지 않는 스킬', '#aaaaaa', 13); w.emit('skillFail', id); return; }
    if (w.time < p.channelUntil) return;
    this.updatePointer();
    const def = getSkill(id);
    const can = this.runner.canCast(id);
    if (can === 'cd') { w.emit('skillFail', id); return; }
    if (can === 'mana') { w.fx.floatingText(p.x, p.y, p.view.height, '마나 부족', '#6f8cff', 16); w.emit('skillFail', id); return; }
    const q = this.runner.params(id);
    const target = def.target === 'single' ? (isActionMode() ? this.aimTarget(Math.max(3, q.range ?? 3)) : this.hovered) : this.hovered;
    const point = target ? { x: target.x, y: target.y } : { ...this.pointerTile };
    if (def.target === 'single') {
      const t = target ?? this.nearestMonster(Math.max(2.2, q.range ?? 2.2));
      if (!t) { w.fx.floatingText(p.x, p.y, p.view.height, '대상 없음', '#aaaaaa', 13); return; }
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
    if (w.time < p.channelUntil) return;   // 연사 채널링: 제자리

    if (p.motion) { this.updateMotion(dt); return; }
    if (p.swing) { this.updateSwing(dt); return; }

    if (isActionMode()) {
      // 좌클릭 유지: 커서 방향으로 주력 스킬 연속 사용 (조준 보정)
      if (this.pointerDown && !p.pending && p.attackCd <= 0) {
        this.onArrive = null; p.path = [];
        const t = this.aimTarget(this.runner.mainReach() + 0.6);
        this.startSwing({ kind: 'basic', target: t, dir: t ? normDir(p, t) : this.aimDir() });
        return;
      }
      const mv = this.keyMoveDir();
      if (mv) {
        p.path = []; this.onArrive = null;
        if (p.pending?.kind === 'skill') p.pending = null;
        const step = p.stats.moveSpeed * dt;
        this.w.moveActor(p, mv.x * step, mv.y * step, true);
        p.view.setFacing(tileToScreen(mv.x, mv.y).x);
        return;
      }
    }

    // 마우스를 누르고 있으면 계속 이동 / 공격 (클래식)
    if (!isActionMode() && this.pointerDown && !p.pending && !this.onArrive) {
      this.holdRepath -= dt;
      if (this.holdRepath <= 0) {
        this.holdRepath = 0.12;
        if (this.hovered) p.pending = { kind: 'basic', target: this.hovered, dir: normDir(p, this.hovered) };
        else this.moveTo(this.pointerTile);
      }
    }

    const act = p.pending;
    if (act) {
      if (act.kind === 'skill' && getSkill(act.skillId).target !== 'single') { this.execute(act); p.pending = null; return; }
      const t = act.target;
      if (!t || t.dead) { p.pending = null; return; }
      const reach = act.kind === 'skill' ? (this.runner.params(act.skillId).range ?? 1.4) : this.runner.mainReach();
      if (dist(p, t) <= reach + t.radius + p.radius * 0.5) {
        if (act.kind === 'basic' && p.attackCd > 0) return;
        if (act.kind === 'skill' && this.runner.canCast(act.skillId) !== 'ok') { p.pending = null; return; }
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
    if (!this.w.moveActor(p, dx, dy, true)) {
      const last = p.path[p.path.length - 1];
      p.path = last ? findPath(this.w.map, p, last) ?? [] : [];
    }
    p.view.setFacing(tileToScreen(dx, dy).x);
  }

  /** 공격 속도 (분노 중첩, 광전사 '광란' 포함) */
  attackRate() {
    const p = this.p;
    let aps = p.stats.attacksPerSecond * (1 + (p.rageStacks * this.rageBonus()) / 100);
    if (passiveMod('berserker', 'berserkSpeed')) aps *= 1 + (passiveParams('berserker').maxBonus * (1 - p.hp / p.maxHp)) / 200;
    return aps;
  }

  private startSwing(act: PlayerAction) {
    const p = this.p;
    const aps = this.attackRate();
    let total: number;
    if (act.kind === 'basic') {
      total = 1 / (aps * this.runner.mainSpeed());
      p.attackCd = total;
    } else {
      total = Math.max(0.3, 0.85 / aps);
      this.runner.pay(act.skillId);
      this.announce(act.skillId);
      p.attackCd = 1 / aps;
    }
    p.swing = { t: 0, total, impactAt: total * 0.45, impacted: false, action: act };
    const fdir = act.kind === 'basic' ? act.dir : act.target ? normDir(p, act.target) : null;
    if (fdir) p.view.setFacing(tileToScreen(fdir.x, fdir.y).x);
    p.view.windup(total * 450);
    playSfx('swing');
  }

  /** 스킬 사용 알림: 머리 위 외침 + HUD 슬롯 반짝임 */
  private announce(id: string) {
    const p = this.p; const def = getSkill(id);
    this.w.fx.callout(p.x, p.y, p.view.height, `${def.name}!`, def.color ?? '#ffffff');
    this.w.emit('skillCast', id);
    playSfx('skill');
  }

  rageBonus() {
    return passiveOn('rage') ? passiveParams('rage').attackSpeedPerStack : 0;
  }

  private updateSwing(dt: number) {
    const p = this.p; const sw = p.swing!;
    sw.t += dt;
    if (!sw.impacted && sw.t >= sw.impactAt) {
      sw.impacted = true;
      const act = sw.action;
      if (act.kind === 'basic') {
        const dir = act.target && !act.target.dead ? normDir(p, act.target) : act.dir ?? this.aimDir();
        this.runner.mainAttack(dir, act.target);
      } else {
        const t = act.target;
        if (t) {
          const sp = tileToScreen(t.x - p.x, t.y - p.y); const l = Math.hypot(sp.x, sp.y) || 1;
          p.view.attackLunge(sp.x / l, sp.y / l, 22, 80);
        }
        if (t && !t.dead) this.runner.castSingle(act.skillId, t);
      }
    }
    if (sw.t >= sw.total) p.swing = null;
  }

  /** 즉발형/지점형 스킬 실행 */
  private execute(act: PlayerAction) {
    if (act.kind !== 'skill') return;
    const p = this.p;
    if (this.runner.canCast(act.skillId) !== 'ok') return;
    this.runner.pay(act.skillId);
    p.path = []; p.pending = null;
    this.announce(act.skillId);
    this.runner.castActive(act.skillId, act.target, act.point);
  }

  lastWalkableOnLine(from: Vec, to: Vec): Vec {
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
