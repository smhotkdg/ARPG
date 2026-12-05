// 플레이어 입력 처리 + 이동 · 회피 · 스윙 타이밍. 스킬의 실제 동작은 SkillRunner.
import Phaser from 'phaser';
import { dist, screenToTile, tileToScreen, type Vec } from '../core/iso';
import { findPath, lineWalkable } from '../core/pathfinding';
import { getSkill } from '../core/data';
import { skillUsable, weaponTag } from '../core/weapons';
import { playSfx, skillSound, weaponSounds } from '../audio/sfx';
import FX from '../data/fx.json';
import { weaponTypeOf } from '../core/weapons';
import type { Monster, Player, PlayerAction } from './actors';
import type { World } from './World';
import { run } from './RunState';
import { profile } from './profile';
import { passiveMod, passiveOn, passiveParams } from './passives';
import { SkillRunner, normDir } from './SkillRunner';
import { CONTROLS } from '../core/controls';

const DASH = { distance: 3.2, duration: 0.17, cooldown: 1.1, invuln: 0.3 };

export const isActionMode = () => profile.settings.controlMode === 'action';
/** 화면 기준 방향키 → 타일 좌표 벡터 */
const SCREEN_DIRS: Record<string, Vec> = { W: { x: -1, y: -1 }, S: { x: 1, y: 1 }, A: { x: -1, y: 1 }, D: { x: 1, y: -1 } };

/** 스킬 실패 이유 (HUD가 같은 위치·같은 모양으로 표시) */
export type FailReason = 'cd' | 'mana' | 'target' | 'locked';
/** 좌클릭을 누른 순간 판정한 대상. 떼기 전까지 바뀌지 않는다 */
export type PressKind = 'item' | 'interact' | 'attack' | 'move' | 'inplace' | null;
/** 클릭 대상 판정기 (GameScene). allowHidden=false: 보이는 라벨·상호작용만 / true: 라벨이 숨겨진 아이템 스프라이트 */
export type ClickResolver = (wx: number, wy: number, allowHidden: boolean) => (() => void) | null;

export class PlayerController {
  pointerDown = false;
  pressKind: PressKind = null;
  hovered: Monster | null = null;
  pointerTile: Vec = { x: 0, y: 0 };
  private holdRepath = 0;
  /** 아이템 줍기 등 외부에서 지정하는 이동 목표 */
  onArrive: (() => void) | null = null;
  /** 모든 입력 차단 (선택창·일시정지) */
  inputBlocked = () => false;
  /** 공격·스킬만 차단 (가방·주변 패널이 열린 동안. WASD 이동은 가능) */
  attackBlocked = () => false;
  clickResolver: ClickResolver | null = null;
  pointerWorld: Vec = { x: 0, y: 0 };
  /** 스킬 키를 먼저 가로챌 처리기 (무너진 갱의 E 등). true면 처리됨 */
  keyInterceptor: ((key: string) => boolean) | null = null;
  readonly runner: SkillRunner;
  /** 입력 버퍼: 스윙·모션 중(또는 재사용 대기 직전)에 누른 스킬 */
  private buffer: { slot: number; expire: number } | null = null;
  /** 누르고 떼서 시전: 누르고 있는 슬롯 + 범위 미리보기 */
  private holding: number | null = null;
  private preview: Phaser.GameObjects.Graphics;
  /** 검증용 카운터 */
  swingCount = 0;
  castCount = 0;

  constructor(private scene: Phaser.Scene, private w: World) {
    this.runner = new SkillRunner(w, this, scene);
    const input = scene.input;
    input.mouse?.disableContextMenu();
    input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      if (this.inputBlocked() || !ptr.leftButtonDown()) return;
      this.pointerDown = true;
      this.updatePointer();
      this.click(!!(ptr.event as MouseEvent | undefined)?.shiftKey);
    });
    input.on('pointerup', () => { this.pointerDown = false; this.pressKind = null; });
    this.moveKeys = input.keyboard!.addKeys('W,A,S,D', true, false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.shiftKey = input.keyboard!.addKey('SHIFT', false, false);
    this.preview = scene.add.graphics().setDepth(-3300);
  }
  private moveKeys: Record<string, Phaser.Input.Keyboard.Key>;
  private shiftKey: Phaser.Input.Keyboard.Key;

  /** 스킬 키 누름 (GameScene의 키 설정 디스패처가 호출) */
  skillDown(i: number, physicalKey: string) {
    if (this.inputBlocked() || this.attackBlocked()) return;
    if (this.keyInterceptor?.(physicalKey)) return;
    if (profile.settings.castMode === 'release' && run.slots[i]) { this.holding = i; return; }
    this.castSlot(i);
  }
  /** 스킬 키 뗌: '누르고 떼서 시전'이면 이때 발동 */
  skillUp(i: number) {
    if (this.holding !== i) return;
    this.holding = null; this.preview.clear();
    if (this.inputBlocked() || this.attackBlocked()) return;
    this.castSlot(i);
  }
  dashKey() { if (!this.inputBlocked()) this.dash(); }
  /** 지금 진행 중인 줍기·이동 취소 (다른 입력이 들어왔을 때) */
  cancelPickup() { if (this.onArrive) { this.onArrive = null; this.p.path = []; } }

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
      const score = d + ang * 1.5 + (m.breakable ? 3 : 0);   // 조준 보정은 몬스터 우선 (파괴 오브젝트는 커서로 직접 겨눌 때)
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  /** 회피 구르기 (Space): 짧은 무적 대시 */
  dash() {
    const p = this.p; const w = this.w;
    if (p.dead || p.motion || w.time < p.channelUntil || w.time < p.dashCd) { if (w.time < p.dashCd) w.emit('skillFail', '__dash', 'cd'); return; }
    const dir = this.keyMoveDir() ?? this.aimDir();
    // v0.12.0 신발: 거리·재사용·강타·충격파, 유니크 '순간이동'
    const s = p.stats; const dist0 = DASH.distance * (1 + (s.dashDistancePct ?? 0) / 100);
    const teleport = (p.equipCards['__dash_teleport'] ?? 0) > 0;
    const to = this.lastWalkableOnLine(p, { x: p.x + dir.x * dist0, y: p.y + dir.y * dist0 });
    p.swing = null; p.pending = null; p.path = []; this.onArrive = null; this.buffer = null;
    p.dashCd = w.time + DASH.cooldown * (1 - (s.dashCdPct ?? 0) / 100);
    p.invulnUntil = Math.max(p.invulnUntil, w.time + DASH.invuln);
    const sp = tileToScreen(dir.x, dir.y); p.view.setFacing(sp.x);
    w.fx.dust(p.x, p.y, 4, 0.8);
    w.emit('skillCast', '__dash');
    if (teleport) { w.fx.afterimage(p.view, 0xc8a0ff, 320); w.fx.ring(p.x, p.y, 0.8, 0xc8a0ff, 260, true); }
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: teleport ? 0.03 : DASH.duration, arc: teleport ? 0 : 10,
      onStep: () => { if (!teleport) w.fx.afterimage(p.view, 0xa0c0ff, 200); },
      onEnd: () => {
        w.fx.dust(p.x, p.y, 3, 0.6);
        if (teleport) w.fx.ring(p.x, p.y, 0.8, 0xc8a0ff, 260, true);
        if (s.dashEmpowerPct > 0) { p.empowerUntil = w.time + 1; p.empowerPct = s.dashEmpowerPct; }
        if (passiveOn('roll_reload')) {   // v0.16.0 구르며 장전
          const rp = passiveParams('roll_reload');
          p.mana = Math.min(s.maxMana, p.mana + rp.mana); p.reloadUntil = w.time + rp.window;
          w.fx.floatingText(p.x, p.y, p.view.height + 8, `기력 +${Math.round(rp.mana)}`, '#9fc8ff', 12);
        }
        if (s.dashShockwave > 0) {
          w.fx.ring(p.x, p.y, 1.7, 0xd8b070, 300, true); w.fx.shake(0.006, 100);
          for (const m of w.monstersInRadius(p.x, p.y, 1.7)) w.playerHit(m, s.dashShockwave / 100, { skill: true, fromProc: true, knockback: 0.8, color: '#d8b070' });
        }
        w.emit('playerDashed');
      },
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

  /**
   * 좌클릭 (누른 순간 한 번 판정): 보이는 라벨·상호작용 → 몬스터(파괴 오브젝트 포함) → 숨은 아이템 → 빈 바닥.
   * 판정 결과(pressKind)는 버튼을 뗄 때까지 유지된다 — 줍기 클릭이 공격으로, 공격 유지가 줍기로 바뀌지 않는다.
   */
  private click(shift: boolean) {
    if (this.p.dead) return;
    this.onArrive = null; this.buffer = null;
    const wx = this.pointerWorld.x, wy = this.pointerWorld.y;
    const first = this.attackBlocked() ? null : this.clickResolver?.(wx, wy, false);
    if (first) { this.pressKind = 'item'; first(); return; }
    if (this.attackBlocked()) { this.pressKind = null; return; }
    if (!this.hovered) {
      const hidden = this.clickResolver?.(wx, wy, true);
      if (hidden) { this.pressKind = 'item'; hidden(); return; }
    }
    if (isActionMode()) { this.pressKind = 'attack'; this.p.path = []; return; } // 액션 모드: 누르고 있는 동안 update에서 커서 방향으로 공격
    if (shift) { this.pressKind = 'inplace'; this.p.path = []; this.p.pending = null; return; }   // 클래식 Shift+클릭: 제자리 공격
    if (this.hovered) {
      this.pressKind = 'attack';
      this.p.pending = { kind: 'basic', target: this.hovered, dir: normDir(this.p, this.hovered) }; this.p.path = [];
      this.w.fx.groundMarker(this.hovered.x, this.hovered.y, 0xff5050);
    } else {
      this.pressKind = 'move';
      this.p.pending = null; this.moveTo(this.pointerTile); this.w.fx.groundMarker(this.pointerTile.x, this.pointerTile.y);
    }
  }

  /** 줍기·상호작용 이동: 목표에서 이 거리 안이면 도착으로 친다 (목표가 오브젝트에 가려 정확히 닿지 못해도) */
  private arrive: { at: Vec; within: number } | null = null;
  moveTo(t: Vec, onArrive?: () => void, within = 1.1) {
    const p = this.p;
    this.arrive = onArrive ? { at: { x: t.x, y: t.y }, within } : null;
    if (lineWalkable(this.w.map, p, t, p.radius * 0.8) && this.w.map.walkable(t.x, t.y)) p.path = [{ x: t.x, y: t.y }];
    else p.path = findPath(this.w.map, p, t) ?? [];
    if (onArrive) { this.onArrive = onArrive; this.p.pending = null; }
  }

  /** 슬롯의 스킬이 지금 무기로 쓸 수 있는가 (근접 ↔ 활 잠금) */
  slotLocked(i: number) {
    const id = run.slots[i];
    return !!id && !skillUsable(id, weaponTag(run.equipment));
  }

  private fail(id: string, reason: FailReason, extra?: number) { this.w.emit('skillFail', id, reason, extra); }
  private get busy() { const p = this.p; return !!p.swing || !!p.motion || this.w.time < p.channelUntil; }

  /** 슬롯 스킬 사용. 스윙·모션 중이면 버퍼에 넣었다가 끝나는 즉시 발동 */
  castSlot(i: number, fromBuffer = false) {
    const id = run.slots[i];
    if (!id || this.p.dead) return;
    const w = this.w; const p = this.p;
    this.cancelPickup();
    if (this.slotLocked(i)) { this.fail(id, 'locked'); return; }
    const buf = CONTROLS.inputBufferSec;
    if (this.busy) { this.buffer = { slot: i, expire: w.time + buf }; return; }
    this.updatePointer();
    const def = getSkill(id);
    const can = this.runner.canCast(id);
    if (can === 'cd') {
      const left = (p.skillCd[id] ?? 0) - w.time;
      if (!fromBuffer && left <= buf) { this.buffer = { slot: i, expire: w.time + buf }; return; }
      if (fromBuffer) return;
      this.fail(id, 'cd', left); return;
    }
    if (can === 'mana') { this.fail(id, 'mana'); return; }
    const q = this.runner.params(id);
    const target = def.target === 'single' ? (isActionMode() ? this.aimTarget(Math.max(3, q.range ?? 3)) : this.hovered) : this.hovered;
    const point = target ? { x: target.x, y: target.y } : { ...this.pointerTile };
    if (def.target === 'single') {
      const t = target ?? this.nearestMonster(Math.max(2.2, q.range ?? 2.2));
      if (!t) { this.fail(id, 'target'); return; }
      p.pending = { kind: 'skill', skillId: id, target: t, point };
      p.path = [];
    } else {
      this.execute({ kind: 'skill', skillId: id, target, point });
    }
  }

  /** 누르고 떼서 시전: 누르고 있는 동안 바닥에 사거리·범위 표시 */
  private drawPreview() {
    const g = this.preview; g.clear();
    if (this.holding === null) return;
    const id = run.slots[this.holding];
    if (!id) return;
    const def = getSkill(id); const q = this.runner.params(id); const p = this.p;
    const color = Phaser.Display.Color.HexStringToColor(def.color ?? '#9fd0ff').color;
    const ellipse = (cx: number, cy: number, r: number, fill: boolean) => {
      const pts: Phaser.Math.Vector2[] = [];
      for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; const s = tileToScreen(cx + Math.cos(a) * r, cy + Math.sin(a) * r); pts.push(new Phaser.Math.Vector2(s.x, s.y)); }
      if (fill) g.fillStyle(color, 0.16).fillPoints(pts, true);
      g.lineStyle(2, color, 0.85).strokePoints(pts, true);
    };
    const range = q.range ?? q.radius ?? 3;
    if (def.target === 'point') {
      ellipse(p.x, p.y, range, false);
      const d = Math.hypot(this.pointerTile.x - p.x, this.pointerTile.y - p.y);
      const k = d > range ? range / d : 1;
      ellipse(p.x + (this.pointerTile.x - p.x) * k, p.y + (this.pointerTile.y - p.y) * k, q.radius ?? 1.5, true);
    } else if (def.target === 'single') ellipse(p.x, p.y, Math.max(2.2, range), false);
    else ellipse(p.x, p.y, q.radius ?? range, true);
  }

  private nearestMonster(r: number) {
    let best: Monster | null = null, bd = r;
    for (const m of this.w.monsters) { const d = dist(m, this.p); if (!m.dead && !m.breakable && d < bd) { bd = d; best = m; } }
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
    this.drawPreview();
    // 입력 버퍼: 바쁜 동안은 만료를 미뤄 두고, 끝나는 즉시 발동
    if (this.buffer && this.busy) this.buffer.expire = w.time + CONTROLS.inputBufferSec;
    if (w.time < p.channelUntil) return;   // 연사 채널링: 제자리

    if (p.motion) { this.updateMotion(dt); return; }
    if (p.swing) { this.updateSwing(dt); return; }
    if (this.buffer) {
      const b = this.buffer; this.buffer = null;
      if (w.time <= b.expire) { this.castSlot(b.slot, true); if (this.buffer || p.swing || p.motion) return; }
    }

    if (isActionMode()) {
      // 좌클릭 유지: 커서 방향으로 주력 스킬 연속 사용 (조준 보정)
      if (this.pointerDown && this.pressKind === 'attack' && !this.attackBlocked() && !p.pending && p.attackCd <= 0) {
        this.onArrive = null; p.path = [];
        const t = this.aimTarget(this.runner.mainReach() + 0.6);
        this.startSwing({ kind: 'basic', target: t, dir: t ? normDir(p, t) : this.aimDir() });
        return;
      }
      const mv = this.keyMoveDir();
      if (mv) {
        p.path = []; this.onArrive = null;
        if (p.pending?.kind === 'skill') p.pending = null;
        const step = p.stats.moveSpeed * dt * (this.w.time < p.slowUntil ? 0.6 : 1);
        this.w.moveActor(p, mv.x * step, mv.y * step, true);
        p.view.setFacing(tileToScreen(mv.x, mv.y).x);
        return;
      }
    }

    // 클래식 Shift+클릭 유지: 이동하지 않고 커서 방향으로 공격 (디아블로식)
    if (!isActionMode() && this.pointerDown && (this.pressKind === 'inplace' || (this.pressKind === 'attack' && this.shiftKey.isDown)) && !this.attackBlocked() && !p.pending && p.attackCd <= 0) {
      const t = this.hovered && dist(p, this.hovered) <= this.runner.mainReach() + this.hovered.radius + 0.4 ? this.hovered : null;
      this.startSwing({ kind: 'basic', target: t, dir: t ? normDir(p, t) : this.aimDir() });
      return;
    }
    // 마우스를 누르고 있으면 계속 이동 / 공격 (클래식)
    if (!isActionMode() && this.pointerDown && (this.pressKind === 'move' || this.pressKind === 'attack') && !this.attackBlocked() && !p.pending && !this.onArrive) {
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
    if (this.onArrive && this.arrive && dist(p, this.arrive.at) <= this.arrive.within) p.path = [];
    if (!p.path.length) {
      if (this.onArrive) { const f = this.onArrive; this.onArrive = null; f(); }
      return;
    }
    const goal = p.path[0];
    const d = dist(p, goal);
    const step = p.stats.moveSpeed * dt * (this.w.time < p.slowUntil ? 0.6 : 1);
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
    // v0.15.0 무기별 타이밍: 망치는 예비동작이 길고, 창은 빠르고 짧게 (fx.json weaponTiming)
    const anim = this.w.rig?.attackAnim ?? 'slash';
    const timing = (FX as unknown as { weaponTiming?: Record<string, { impactAt: number }> }).weaponTiming?.[anim];
    p.swing = { t: 0, total, impactAt: total * (act.kind === 'basic' ? timing?.impactAt ?? 0.45 : 0.45), impacted: false, action: act };
    this.swingCount++;
    const fdir = act.kind === 'basic' ? act.dir : act.target ? normDir(p, act.target) : null;
    if (fdir) p.view.setFacing(tileToScreen(fdir.x, fdir.y).x);
    p.view.windup(total * 450);
    // 휘두름 소리는 예비동작이 끝날 즈음 (총은 발사 순간에 SkillRunner가 낸다)
    const ws = weaponSounds(weaponTypeOf(run.equipment.weapon), run.equipment.weapon?.baseId);
    if (weaponTypeOf(run.equipment.weapon) !== 'firearm' || act.kind !== 'basic') playSfx(act.kind === 'basic' ? ws.swing : 'swing', { delay: Math.max(0, p.swing.impactAt - 0.08) });
  }

  /** 스킬 사용 알림: 머리 위 외침 + HUD 슬롯 반짝임 */
  private announce(id: string) {
    const p = this.p; const def = getSkill(id);
    this.w.fx.callout(p.x, p.y, p.view.height, `${def.name}!`, def.color ?? '#ffffff');
    this.w.emit('skillCast', id);
    this.castCount++;
    playSfx(skillSound(id, def.tag));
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
