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
import { profile } from './profile';

const BASIC_RANGE = 0.9;
/** 기본 공격 부채꼴 판정 */
const CLEAVE_REACH = 1.35;
const CLEAVE_HALF_ANGLE = (65 * Math.PI) / 180;
/** 3타 콤보 배율 (마지막 타격이 강함) */
const COMBO_MULT = [1.0, 1.1, 1.7];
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
    if (p.dead || p.motion || w.time < p.dashCd) { if (w.time < p.dashCd) w.emit('skillFail', '__dash'); return; }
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

  castSlot(i: number) {
    const id = run.slots[i];
    if (!id || this.p.dead) return;
    this.updatePointer();
    const def = getSkill(id);
    const p = this.p;
    if ((p.skillCd[id] ?? 0) > this.w.time) { this.w.emit('skillFail', id); return; }
    if ((def.mana ?? 0) > p.mana) { this.w.fx.floatingText(p.x, p.y, p.view.height, '마나 부족', '#6f8cff', 16); this.w.emit('skillFail', id); return; }
    const target = isActionMode() && def.target === 'single' ? this.aimTarget(3) : this.hovered;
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

    if (isActionMode()) {
      // 좌클릭 유지: 커서 방향으로 연속 공격 (조준 보정)
      if (this.pointerDown && !p.pending && p.attackCd <= 0) {
        this.onArrive = null; p.path = [];
        const t = this.aimTarget(CLEAVE_REACH + 0.6);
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

    // 마우스를 누르고 있으면 계속 이동 / 공격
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
    if (!this.w.moveActor(p, dx, dy, true)) {
      // 막혔으면 경로를 다시 계산 (한 번만)
      const last = p.path[p.path.length - 1];
      p.path = last ? findPath(this.w.map, p, last) ?? [] : [];
    }
    p.view.setFacing(tileToScreen(dx, dy).x);
  }

  private startSwing(act: PlayerAction) {
    const p = this.p;
    const aps = p.stats.attacksPerSecond * (1 + (p.rageStacks * this.rageBonus()) / 100);
    if (act.kind === 'basic') {
      if (this.w.time > p.comboUntil) p.combo = 0;
    }
    const comboSlow = act.kind === 'basic' && p.combo === 2 ? 1.25 : 1;
    const total = act.kind === 'basic' ? comboSlow / aps : Math.max(0.3, 0.85 / aps);
    if (act.kind === 'skill') {
      const def = getSkill(act.skillId);
      p.mana -= def.mana ?? 0;
      if (def.cooldown) p.skillCd[act.skillId] = this.w.time + def.cooldown * (1 - p.stats.cooldownReduction / 100);
      this.announce(act.skillId);
    }
    p.swing = { t: 0, total, impactAt: total * 0.45, impacted: false, action: act };
    p.attackCd = 1 / aps;
    const fdir = act.kind === 'basic' ? act.dir : act.target ? normDir(p, act.target) : null;
    if (fdir) p.view.setFacing(tileToScreen(fdir.x, fdir.y).x);
    p.view.windup(total * 450);
    playSfx('swing');
  }

  private swingSide = 1;

  /** 기본 공격: 방향 부채꼴 안의 모든 적 타격 + 3타 콤보 */
  private cleave(dir: Vec) {
    const p = this.p; const w = this.w;
    const step = p.combo;
    const finisher = step === 2;
    p.combo = (step + 1) % 3;
    p.comboUntil = w.time + 0.9;
    const sp = tileToScreen(dir.x, dir.y); const l = Math.hypot(sp.x, sp.y) || 1;
    const ang = Math.atan2(sp.y, sp.x);
    p.view.attackLunge(sp.x / l, sp.y / l, finisher ? 30 : 22, finisher ? 110 : 80);
    // 짧은 전진 (타격 중 몸이 앞으로 나가는 느낌)
    w.moveActor(p, dir.x * (finisher ? 0.25 : 0.12), dir.y * (finisher ? 0.25 : 0.12));
    const cx = p.x + dir.x * 0.75, cy = p.y + dir.y * 0.75;
    if (finisher) {
      w.fx.slash(cx, cy, 32, ang, 0xffe0a0, 1.55, 230, this.swingSide *= -1);
      w.fx.slash(cx, cy, 32, ang, 0xffffff, 1.2, 200, -this.swingSide);
    } else {
      w.fx.slash(cx, cy, 34, ang, 0xffffff, 1.15, 170, this.swingSide *= -1);
    }
    let hits = 0;
    for (const m of w.monsters) {
      if (m.dead) continue;
      const dx = m.x - p.x, dy = m.y - p.y; const d = Math.hypot(dx, dy);
      if (d > CLEAVE_REACH + m.radius + (finisher ? 0.3 : 0)) continue;
      if (d > 0.35 && Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y) / d))) > CLEAVE_HALF_ANGLE) continue;
      hits++;
      w.playerHit(m, COMBO_MULT[step], { knockback: finisher ? 1.0 : 0.45, hitstop: finisher ? 100 : 65, strong: finisher });
    }
    if (finisher && hits) { w.fx.shake(0.009, 140); w.fx.zoomPunch(0.035, 90); w.fx.ring(cx, cy, 1.3, 0xffe0a0, 260); }
    if (!hits) playSfx('swing');
  }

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
      const act = sw.action;
      if (act.kind === 'basic') this.cleave(act.target && !act.target.dead ? normDir(p, act.target) : act.dir ?? this.aimDir());
      else {
        const t = act.target;
        if (t) {
          const sp = tileToScreen(t.x - p.x, t.y - p.y); const l = Math.hypot(sp.x, sp.y) || 1;
          p.view.attackLunge(sp.x / l, sp.y / l, 22, 80);
        }
        if (t && !t.dead) this.applySingleSkill(act.skillId, t);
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
      w.playerHit(t, prm.damage / 100, { skill: true, knockback: prm.knockback * 1.4, hitstop: 110, strong: true });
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
      const killed = w.playerHit(t, prm.damage / 100, { skill: true, knockback: 0.3, hitstop: 80, strong: true });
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
    if (def.cooldown) p.skillCd[id] = w.time + def.cooldown * (1 - p.stats.cooldownReduction / 100);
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
        for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { skill: true, knockback: 0.9, hitstop: 70 });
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
            for (const m of w.monstersInRadius(p.x, p.y, prm.radius)) w.playerHit(m, prm.damage / 100, { skill: true, knockback: 1.1, hitstop: 90, strong: true });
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
              w.playerHit(m, prm.damage / 100, { skill: true, knockback: prm.knockback, hitstop: 70, strong: true });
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
              w.playerHit(m, prm.damage / 100, { skill: true, knockback: 0.6, hitstop: 60, strong: true });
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
