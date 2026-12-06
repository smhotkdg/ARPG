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
import { actionClick, assistTarget, CONTROLS, inReach } from '../core/controls';
import { RIG } from '../core/facing';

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
  /** v0.18.0 우클릭 행동 (GameScene이 연결): 이동 속도 배율 · 공격 막기 */
  rc: { moveMul(): number; blocksAttack(): boolean; onDash(): void; aiming(): boolean } | null = null;
  private moveMul() { return this.rc?.moveMul() ?? 1; }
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
    // 왼쪽 버튼을 뗄 때만 (v0.18.0: 오른쪽 버튼은 우클릭 행동 — GameScene이 처리)
    input.on('pointerup', (ptr: Phaser.Input.Pointer) => { if (ptr.button !== 0) return; this.pointerDown = false; this.pressKind = null; });
    this.moveKeys = input.keyboard!.addKeys('W,A,S,D', true, false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.shiftKey = input.keyboard!.addKey('SHIFT', false, false);
    this.preview = scene.add.graphics().setDepth(-3300);
    this.rangeGfx = scene.add.graphics().setDepth(-3310);
    this.rangeText = scene.add.text(0, 0, '사거리 밖', { fontFamily: '"Malgun Gothic", sans-serif', fontSize: '12px', color: CONTROLS.range.outColor, stroke: '#000', strokeThickness: 3 })
      .setOrigin(0, 1).setDepth(1e7 - 4).setVisible(false);
    // v0.17.0 조준 방향 (리그가 공격·조준 중엔 커서 방향을 본다)
    w.aimFace = () => this.aimFaceVec();
  }
  private rangeGfx: Phaser.GameObjects.Graphics;
  private rangeText: Phaser.GameObjects.Text;
  /** 마지막 공격(스윙) 시작·끝 시각 — 스윙이 끝난 뒤 aimHoldSec 동안은 이동해도 조준 방향 유지 */
  private lastAttackAt = -9;
  /** 검증용: 사거리 표시 상태 */
  rangeState: { shown: boolean; out: boolean } = { shown: false, out: false };
  /** 공격·조준 중이면 플레이어 → 커서(또는 공격 대상) 화면 벡터 */
  private aimFaceVec(): { x: number; y: number } | null {
    const p = this.p; const w = this.w;
    // v0.19.1 이동 중에는 이동 방향이 기본. 설정 '항상 커서(트윈스틱)'면 WASD로 움직이는 동안에도 커서 쪽을 겨눈 채 (두 리그 공통)
    // 커서를 보는 경우: 공격 버튼 누름·스윙 중 · 스킬 키 누름(누르고 떼서 시전) · 시전 중 · 공격을 멈춘 뒤 aimHoldSec · 우클릭 행동(World가 rcPose로 따로 처리)
    const strafe = (profile.settings.moveFacing ?? 'move') === 'cursor' && !!this.keyMoveDir();
    const aiming = strafe || (this.pointerDown && (this.pressKind === 'attack' || this.pressKind === 'inplace')) || this.holding !== null || !!p.swing || w.time - this.lastAttackAt < RIG.aimHoldSec || w.time < p.channelUntil;
    if (!aiming || this.inputBlocked()) return null;
    const t = p.pending?.target && !p.pending.target.dead ? p.pending.target : null;
    const to = t ?? this.pointerTile;
    const s = tileToScreen(to.x - p.x, to.y - p.y);
    return Math.hypot(s.x, s.y) > 0.5 ? s : null;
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
    this.rc?.onDash(); this.w.facingLock.release();   // v0.18.0 구르기 = 공격 취소 → 방향 고정 해제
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
    // v0.18.0 정조준 중 좌클릭 = 그 자리에서 커서 방향으로 사격 (허공 공격 방지와 무관)
    if (this.rc?.aiming()) { this.pressKind = 'inplace'; this.p.path = []; this.p.pending = null; return; }
    if (isActionMode()) { this.actionPress(shift); return; }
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

  /** 공격 대상 후보 (파괴 오브젝트 제외 — 오브젝트는 커서로 직접 누르거나 Shift+클릭) */
  private enemies() { return this.w.monsters.filter((m) => !m.dead && !m.breakable); }
  /** 커서 방향 주력 사거리 안에 적이 있는가 (파괴 오브젝트 제외) */
  private enemyAhead(): Monster | null {
    const t = this.aimTarget(this.runner.mainReach() + CONTROLS.aheadPad);
    return t && !t.breakable ? t : null;
  }
  /** v0.17.0 액션 모드 좌클릭: 대상 → 사거리까지 걸어가서 공격 / 사거리 안 적 → 휘두름 / 없음 → 걷기(허공 공격 방지) / Shift → 제자리 */
  private actionPress(shift: boolean) {
    const p = this.p; p.path = [];
    const assist = this.hovered ? null : assistTarget(this.enemies(), this.pointerTile);
    const target = this.hovered ?? assist;
    const kind = actionClick({ shift, target: !!target, ahead: !target && !!this.enemyAhead(), whiffGuard: profile.settings.whiffGuard });
    if (kind === 'chase' && target) {
      this.pressKind = 'attack';
      p.pending = { kind: 'basic', target, dir: normDir(p, target) };
      if (!inReach(p, target, this.runner.mainReach())) this.w.fx.groundMarker(target.x, target.y, 0xff5050);
    } else if (kind === 'walk') {
      this.pressKind = 'move'; p.pending = null;
      this.moveTo(this.pointerTile); this.w.fx.groundMarker(this.pointerTile.x, this.pointerTile.y);
    } else { this.pressKind = kind === 'inplace' ? 'inplace' : 'attack'; p.pending = null; }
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

  /** v0.17.0 주력 사거리 표시: 근접 원 · 근접 부채꼴 스킬은 부채꼴 · 총기는 긴 원.
   *  공격 버튼을 누르고 있을 때(또는 설정 '항상'), 커서가 사거리 밖 적 위면 붉게 + '사거리 밖' */
  private drawRange() {
    const g = this.rangeGfx; g.clear();
    const mode = profile.settings.rangeDisplay; const p = this.p;
    const reach = this.runner.mainReach();
    const h = this.hovered && !this.hovered.dead ? this.hovered : null;
    const out = !!h && !inReach(p, h, reach) && !this.inputBlocked() && !this.attackBlocked();
    const pressing = this.pointerDown && (this.pressKind === 'attack' || this.pressKind === 'inplace');
    const show = mode !== 'off' && !p.dead && !this.inputBlocked() && (mode === 'always' || pressing || out);
    this.rangeState = { shown: show, out: show && out };
    this.rangeText.setVisible(show && out);
    if (!show) return;
    const R = CONTROLS.range;
    const color = Phaser.Display.Color.HexStringToColor(out ? R.outColor : R.color).color;
    const id = this.runner.mainId();
    const def = getSkill(id); const q = this.runner.params(id);
    const pts: Phaser.Math.Vector2[] = [];
    const at = (x: number, y: number) => { const s = tileToScreen(x, y); pts.push(new Phaser.Math.Vector2(s.x, s.y)); };
    if (def.shape === 'cone' && def.tag !== 'ranged') {
      const dir = h ? normDir(p, h) : this.aimDir(); const a0 = Math.atan2(dir.y, dir.x); const half = (q.angle / 2) * Math.PI / 180;
      at(p.x, p.y);
      for (let k = 0; k <= 16; k++) { const a = a0 - half + (2 * half * k) / 16; at(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach); }
    } else for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; at(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach); }
    g.fillStyle(color, R.fillAlpha).fillPoints(pts, true);
    g.lineStyle(out ? 2 : 1.5, color, out ? 0.85 : R.alpha).strokePoints(pts, true);
    if (out) this.rangeText.setPosition(this.pointerWorld.x + 14, this.pointerWorld.y - 6);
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
    this.drawRange();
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
      // 좌클릭 유지 (v0.17.0): 사거리 안 커서 방향 적 → 휘두름 / 커서 주변 적 → 쫓아가서 공격 / 없으면 걷기(허공 공격 방지) · Shift(inplace)는 항상 휘두름
      if (this.pointerDown && (this.pressKind === 'attack' || this.pressKind === 'inplace') && !this.attackBlocked() && !p.pending && !this.rc?.blocksAttack()) {
        const t = this.aimTarget(this.runner.mainReach() + CONTROLS.aheadPad);
        const usable = this.pressKind === 'inplace' || (t && !t.breakable) || (t && t === this.hovered) || !profile.settings.whiffGuard;
        if (usable) {
          if (p.attackCd <= 0) { this.onArrive = null; p.path = []; this.startSwing({ kind: 'basic', target: t, dir: t ? normDir(p, t) : this.aimDir() }); return; }
        } else {
          const near = this.hovered ?? assistTarget(this.enemies(), this.pointerTile);
          if (near) p.pending = { kind: 'basic', target: near, dir: normDir(p, near) };
          else { this.holdRepath -= dt; if (this.holdRepath <= 0) { this.holdRepath = 0.12; this.moveTo(this.pointerTile); } }
        }
      }
      // 걷기로 누른 채 커서를 적에게 가져가면 공격으로 바뀐다
      if (this.pointerDown && this.pressKind === 'move' && !this.attackBlocked() && !this.onArrive) {
        const near = this.hovered ?? assistTarget(this.enemies(), this.pointerTile);
        if (near) { this.pressKind = 'attack'; p.pending = { kind: 'basic', target: near, dir: normDir(p, near) }; }
        else { this.holdRepath -= dt; if (this.holdRepath <= 0) { this.holdRepath = 0.12; this.moveTo(this.pointerTile); } }
      }
      const mv = this.keyMoveDir();
      if (mv) {
        p.path = []; this.onArrive = null;
        if (p.pending?.kind === 'skill') p.pending = null;
        const step = p.stats.moveSpeed * dt * (this.w.time < p.slowUntil ? 0.6 : 1) * this.moveMul();
        if (step > 0) this.w.moveActor(p, mv.x * step, mv.y * step, true);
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
    if (act && this.rc?.blocksAttack()) { this.followPath(dt); return; }   // v0.18.0 막기·차지·발굴 중에는 공격이 나가지 않는다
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
    const step = p.stats.moveSpeed * dt * (this.w.time < p.slowUntil ? 0.6 : 1) * this.moveMul();
    if (step <= 0) return;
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
    this.lastAttackAt = this.w.time;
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
    // v0.18.0 공격 중 방향 고정: 시작 순간의 조준 방향 (대상이 있으면 대상, 없으면 커서)
    const lockDir = act.target && !act.target.dead ? normDir(p, act.target) : act.kind === 'basic' ? act.dir : this.aimDir();
    p.swing = { t: 0, total, impactAt: total * (act.kind === 'basic' ? timing?.impactAt ?? 0.45 : 0.45), impacted: false, action: act, lockDir };
    this.swingCount++;
    const fdir = lockDir;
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
        // v0.18.0 타격 방향도 시작 순간의 방향 (공격 중 방향 고정)
        const dir = sw.lockDir ?? (act.target && !act.target.dead ? normDir(p, act.target) : act.dir ?? this.aimDir());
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
    if (sw.t >= sw.total) { p.swing = null; this.lastAttackAt = this.w.time; }   // v0.19.1 조준 유지(aimHoldSec)는 스윙이 끝난 순간부터 센다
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
