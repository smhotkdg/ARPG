// v0.19.0 손 분리형 플레이어 리그: 팔 없는 칩 몸체(대기·달리기 8방향) + 떠 있는 주먹 2개 + 손에 쥔 무기(32방향 회전본)
// 공격·우클릭·구르기·피격·사망은 전부 코드 애니메이션 (data/handAnims.json, 규칙은 view/handAnims.ts).
// 몸 방향 = 조준 방향(없으면 이동 방향). 손은 가슴에서 조준 쪽 원 위, 조준이 위쪽이면 몸 뒤·아래쪽이면 몸 앞(히스테리시스).
import Phaser from 'phaser';
import FX from '../data/fx.json';
import { RIG, pickDir, resolveDir, screenAngle, tileAngle, type Dir8 } from '../core/facing';
import type { ActorView } from './ActorView';
import { anchors, offhandSpriteFor, weaponSpriteFor, type WeaponDef } from './playerSprites';
import { chibiMeta, weapons32 } from './chibiSprites';
import {
  HAND, animFor, attackSchedule, carryAngle, gripClass, lerpDeg, handPos, handsInFront, lerpPose, poseAngle, restPose, rotPoint, sampleAnim, scaledSchedule,
  weaponFlipped, weaponFrame, withPose, type AnimDef, type Pose,
} from './handAnims';
import type { PlayerRigLike, RigAnim, RigState } from './rigTypes';

type Wdef = WeaponDef & { supportGrip?: { x: number; y: number }; foreGrip?: { x: number; y: number } };
interface Playing { name: string; def: AnimDef; durs: number[]; t: number; start: Pose; driven: boolean }

const DRAWN = new Set(['s', 'se', 'e', 'ne', 'n']);

export class HandRig implements PlayerRigLike {
  readonly kind = 'hand' as const;
  weaponId: string | null = null;
  offId: string | null = null;
  onTurn: (() => void) | null = null;
  onStep: (() => void) | null = null;
  /** 내려치기·발굴의 타격 순간 (World: 먼지) — 위치는 무기 끝(화면) */
  onImpact: ((name: string, tip: { x: number; y: number } | null) => void) | null = null;
  private lastPhase = -1;
  readonly counters = { frames: 0, weaponSwaps: 0, turns: 0, shots: 0, layerSwaps: 0, flips: 0 };

  private mainHand: Phaser.GameObjects.Image;
  private offHand: Phaser.GameObjects.Image;
  private weaponImg: Phaser.GameObjects.Image;
  private offImg: Phaser.GameObjects.Image;
  private glowImg: Phaser.GameObjects.Image;
  private trailG: Phaser.GameObjects.Graphics;
  private trail: { x: number; y: number; t: number }[] = [];
  private clock = 0;

  dir8: Dir8 = 'se';
  private sinceTurn = 99;
  private draw = 'se'; private flip = false;
  private aimDeg = 30;
  private front = true;
  private mirrored = false;
  private cur: Pose;
  private playing: Playing | null = null;
  private prevPlay: { p: Playing; t: number } | null = null;
  private mode = 'idle';
  private bodyFrame = 0; private bodyT = 0; private lastStep = -1; private lastBodyAnim = 'idle';
  private dropped = false;
  private tinted = false;
  private offTinted = false;
  private recoil = 0;
  /** v0.19.1 무기를 내려 든 정도 0~1 (조준하지 않고 대기·이동 중이면 1) */
  private carryK = 0;
  /** 검증용: 손·무기를 숨기고 몸만 그린다 */
  debugBodyOnly = false;
  private lastTipLocal: { x: number; y: number } | null = null;
  private weaponVisible = false;

  constructor(private scene: Phaser.Scene, private view: ActorView) {
    ensureFistTexture(scene);
    const root = view.root;
    this.weaponImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    this.offImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    this.offHand = scene.add.image(0, 0, 'hand_fist');
    this.mainHand = scene.add.image(0, 0, 'hand_fist');
    this.glowImg = scene.add.image(0, 0, 'glow').setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    root.add([this.weaponImg, this.offImg, this.offHand, this.mainHand, this.glowImg]);
    view.extras.push(this.weaponImg, this.offImg, this.offHand, this.mainHand);
    this.trailG = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    this.cur = restPose('none', null);
  }

  // ---------------- 장비 ----------------
  setEquipment(weapon: { baseId: string; weaponType?: string } | null, offhand: { baseId: string } | null) {
    const w = weapon ? weaponSpriteFor(weapon.baseId, weapon.weaponType) : null;
    const o = offhand ? offhandSpriteFor(offhand.baseId) : null;
    if (w !== this.weaponId) this.counters.weaponSwaps++;
    this.weaponId = w && this.scene.textures.exists(`wpn32_${w}`) ? w : null;
    this.offId = o && this.scene.textures.exists(`off_${o}`) ? o : null;
    if (this.offId) this.offImg.setTexture(`off_${this.offId}`);
  }
  get weaponDef(): Wdef | null { return this.weaponId ? anchors.weapons[this.weaponId] as Wdef : null; }
  get attackAnim(): RigAnim { return (this.weaponDef?.attackAnim as RigAnim) ?? 'slash'; }
  private get gripCls() { return gripClass(this.weaponDef); }
  private get twoHandGrip() { const c = this.gripCls; return (c === 'two' || c === 'rifle') && !!this.weaponDef; }
  private rest(): Pose { return restPose(this.gripCls, this.offId === 'shield' || this.offId === 'lantern' ? this.offId : null); }

  // ---------------- 재생 ----------------
  private start(name: string, durs?: number[], driven = false) {
    const def = HAND.anims[name]; if (!def) return;
    this.playing = { name, def, durs: durs ?? def.phases.map((p) => p.dur), t: 0, start: { ...this.cur, hide: 0, flash: 0, offFlash: 0 }, driven };
  }
  play(anim: RigAnim, dur?: number) {
    if (this.playing?.name === 'death') return;
    const name = animFor(anim, !!this.weaponDef?.twoHanded);
    const def = HAND.anims[name]; if (!def) return;
    // 공격 동작을 한 번으로 재생(스킬): 기본 길이를 dur에 맞춤
    this.start(name, scaledSchedule(def, dur && name !== 'cast' && name !== 'hit' ? dur : undefined));
  }
  playRc(kind: 'pull' | 'kick' | 'parry') { this.start(kind); }
  fire() { this.counters.shots++; this.recoil = 1; }

  // ---------------- 매 프레임 ----------------
  update(dt: number, s: RigState) {
    this.clock += dt; this.sinceTurn += dt;
    this.recoil = Math.max(0, this.recoil - dt / 0.09);
    const has = (v?: { x: number; y: number } | null): v is { x: number; y: number } => !!v && (Math.abs(v.x) > 0.01 || Math.abs(v.y) > 0.01);
    // 몸 방향 = 조준(없으면 이동) — World가 face·aim을 고른다 (v0.18.0 공격 중 방향 고정 포함)
    const look = has(s.aim) ? s.aim : has(s.face) ? s.face : null;
    if (look && !s.dead) {
      this.aimDeg = screenAngle(look.x, look.y);
      const nd = pickDir(tileAngle(look.x, look.y), this.dir8, this.sinceTurn);
      if (nd !== this.dir8) { this.dir8 = nd; this.sinceTurn = 0; this.counters.turns++; if (!s.rolling && RIG.dust.turn) this.onTurn?.(); }
    }
    const nf = handsInFront(this.aimDeg, this.front); if (nf !== this.front) { this.front = nf; this.counters.layerSwaps++; }
    const nm = weaponFlipped(this.aimDeg, this.mirrored); if (nm !== this.mirrored) { this.mirrored = nm; this.counters.flips++; }
    const r = resolveDir(this.dir8, DRAWN); this.draw = r.draw; this.flip = r.flip;

    const rest = this.rest();
    let target: Pose | null = null;   // null이면 재생 중인 동작의 자세를 그대로
    let trailOn = false;
    if (s.dead) {
      if (this.playing?.name !== 'death') { this.start('death'); this.dropWeapon(); }
      this.mode = 'death';
    } else {
      if (this.dropped) this.dropped = false;
      if (this.playing?.name === 'death') this.playing = null;
      if (s.rolling) {
        if (this.playing?.name !== 'roll') this.start('roll', undefined, true);
        const p = this.playing!; const tot = p.def.phases.reduce((a, b) => a + b.dur, 0);
        p.t = (s.rollProgress ?? Math.min(1, p.t / tot + dt / tot)) * tot;
        this.mode = 'roll';
      } else if (s.attack) {
        const name = animFor(s.attack.anim, !!this.weaponDef?.twoHanded);
        const total = s.attack.total ?? 0.4, impact = s.attack.impact ?? total * 0.45;
        if (!this.playing || this.playing.name !== name || !this.playing.driven || s.attack.progress * total + 1e-4 < this.playing.t) {
          this.start(name, attackSchedule(HAND.anims[name], total, impact), true);
        }
        this.playing!.t = s.attack.progress * total;
        this.mode = name;
      } else if (this.playing?.driven) this.playing = null;   // 공격·구르기가 끝나면(취소 포함) 바로 놓는다
      if (!s.attack && !s.rolling && s.rc && s.rc.kind === 'dig') {
        if (this.playing?.name !== 'dig') this.start('dig');
        this.mode = 'dig';
      } else if (this.playing?.name === 'dig' && !(s.rc?.kind === 'dig')) this.playing = null;
      if (!s.attack && !s.rolling && s.rc && HAND.holds[s.rc.kind] && this.playing?.name !== 'parry') {
        target = withPose(rest, HAND.holds[s.rc.kind].pose); this.mode = s.rc.kind;
      }
    }
    // 재생: 키프레임 자세 · 끝나면 쉬는 자세로 부드럽게
    const trailPoses: Pose[] = [];
    if (this.playing) {
      const p = this.playing;
      const t0 = this.prevPlay && this.prevPlay.p === p ? this.prevPlay.t : p.t;
      if (!p.driven) p.t += dt;
      // 궤적: 지난 프레임 ~ 지금 사이를 잘게 나눠 무기 끝의 실제 경로를 기록 (프레임이 느려도 호를 따라간다)
      const N = 6;
      for (let k = 1; k <= N; k++) { const sm = sampleAnim(p.def, p.durs, t0 + (p.t - t0) * k / N, p.start, rest); if (sm.trail) trailPoses.push(sm.pose); }
      this.prevPlay = { p, t: p.t };
      const smp = sampleAnim(p.def, p.durs, p.t, p.start, rest);
      const si = p.def.phases.findIndex((ph) => ph.strike);
      if ((p.name === 'heavy' || p.name === 'dig') && si >= 0 && this.lastPhase === si && smp.phase !== si) this.onImpact?.(p.name, this.tipWorld());
      this.lastPhase = smp.phase;
      if (smp.done && p.name !== 'death') { this.playing = null; this.cur = smp.pose; }
      else { this.cur = smp.pose; trailOn = smp.trail; if (!s.attack && !s.rolling && !s.dead) this.mode = p.name; }
    }
    if (!this.playing) {
      const t = target ?? rest;
      if (!target) this.mode = s.moving ? 'run' : 'idle';
      this.cur = lerpPose(this.cur, t, 1 - Math.exp(-HAND.rig.smooth * dt));
    }
    void trailOn;
    this.updateBody(dt, s);
    this.apply(s, trailPoses, dt);
  }

  /** 몸체 프레임: 대기 2장·달리기 4장 (다른 동작 중엔 그 직전 상태) */
  private updateBody(dt: number, s: RigState) {
    const anim = s.moving && !s.dead && !s.rolling ? 'run' : 'idle';
    if (anim !== this.lastBodyAnim) { this.bodyT = 0; this.lastBodyAnim = anim; }
    this.bodyT += dt;
    const n = chibiMeta.anims[anim]; const fps = anim === 'run' ? HAND.rig.run.fps : HAND.rig.idle.fps;
    this.bodyFrame = Math.floor(this.bodyT * fps) % n;
    if (anim === 'run' && this.bodyFrame !== this.lastStep && HAND.rig.run.stepFrames.includes(this.bodyFrame)) this.onStep?.();
    this.lastStep = anim === 'run' ? this.bodyFrame : -1;
  }

  private get S() { return this.view.scaleBase; }

  private apply(s: RigState, trailPoses: Pose[], dt: number) {
    const v = this.view; const b = v.body; const S = this.S; const P = this.cur; const R = HAND.rig;
    this.counters.frames++;
    const key = `${this.lastBodyAnim}_${this.draw}_${this.bodyFrame}`;
    b.setFrame(key).setFlipX(this.flip);
    const foot = chibiMeta.foot; const chest = chibiMeta.chest[this.draw] ?? { x: 24, y: 27 };
    b.setOrigin(foot[0] / chibiMeta.cell, foot[1] / chibiMeta.cell);
    const aimR = this.aimDeg * Math.PI / 180;
    const ux = Math.cos(aimR), uy = Math.sin(aimR) * R.ySquash;
    const side = Math.cos(aimR) < 0 ? -1 : 1;
    // 몸: 밀림·바운스·기울기·찌그러짐·회전 (다른 트윈 — 돌진 등 — 중이면 건드리지 않는다)
    const run = this.lastBodyAnim === 'run';
    const bounce = run ? -(this.bodyFrame % 2 === 1 ? R.run.bouncePx : 0) : 0;
    const bx = Math.round(ux * P.push), by = Math.round(uy * P.push + bounce);
    // 몸 위치 = ActorView(돌진 lunge·도약 lift) + 리그 밀림. 다음 프레임 setPosition에 반영되므로 이번 프레임도 직접 더한다
    const dxo = bx * S - v.rigOffset.x, dyo = by * S - v.rigOffset.y;
    v.rigOffset.x = bx * S; v.rigOffset.y = by * S;
    b.setPosition(b.x + dxo, b.y + dyo);
    if (!this.scene.tweens.isTweening(b)) {
      // v0.19.1 좌우 반전은 setFlipX 하나로만 한다 (음수 배율을 함께 쓰면 두 반전이 상쇄돼 몸이 늘 오른쪽을 봤다)
      const sq = P.sq; const sx = S * (1 + (1 - sq) * 0.6);
      b.setScale(sx, S * sq);
      b.setAngle(P.lean * side + P.spin * side);
    }
    // 어두워짐(사망) · 흰 번쩍임(피격)
    // 리그가 직접 칠한 색만 되돌린다 (게임의 피격 번쩍임·상태 색은 ActorView가 관리)
    if (P.flash > 0.5) { b.setTintFill(0xffffff); this.tinted = true; }
    else if (P.dark > 0.02) { const c = Math.round(255 * (1 - P.dark)); b.setTint(Phaser.Display.Color.GetColor(c, c, Math.round(c * 0.95))); this.tinted = true; }
    else if (this.tinted) { b.clearTint(); this.tinted = false; }
    // 가슴(컨테이너 로컬, 스프라이트 px): 몸 원점(발) 기준
    const cx = Math.round(b.x / S) + (chest.x - foot[0]) * (this.flip ? -1 : 1);
    const cy = Math.round(b.y / S) + Math.round((chest.y - foot[1]) * P.sq);
    const hide = P.hide > 0.5 || this.dropped || this.debugBodyOnly;
    // 손 위치 (+ 대기 숨쉬기·달리기 흔들림)
    const t = this.clock;
    let mainP = handPos(this.aimDeg, P.ma, P.mr, P.mz, this.mirrored);
    let offP = handPos(this.aimDeg, P.oa, P.or, P.oz, this.mirrored);
    const idleMode = this.mode === 'idle' || this.mode === 'run';
    if (idleMode && !run) { const k = Math.round(Math.sin(t * Math.PI * 2 * R.idle.breathHz) * R.idle.handPx); mainP.y += k; offP.y += k; }
    if (idleMode && run) {
      const ph = this.bodyFrame / chibiMeta.anims.run * Math.PI * 2;
      const sw = Math.sin(ph) * R.run.swingPx;
      mainP = { x: mainP.x + ux * sw, y: mainP.y + uy * sw }; offP = { x: offP.x - ux * sw, y: offP.y - uy * sw };
    }
    // 차지 떨림
    let shakeX = 0, shakeY = 0;
    if (s.rc?.kind === 'charge') { const a = R.chargeShakePx[Math.max(0, Math.min(3, s.rc.stage ?? 0))]; shakeX = (Math.random() * 2 - 1) * a; shakeY = (Math.random() * 2 - 1) * a; }
    const mx = Math.round(cx + mainP.x + shakeX), my = Math.round(cy + mainP.y + shakeY);
    // 무기: 주 손이 grip을 쥐고, 조준 + w 각도. 왼쪽 조준이면 상하 반전(= 180−각도 프레임 좌우 반전)
    const wd = this.weaponDef; const meta = this.weaponId ? weapons32[this.weaponId] : null;
    let wAng = poseAngle(this.aimDeg, P.w, this.mirrored) - this.recoil * 8 * (this.mirrored ? -1 : 1);
    if (idleMode && !run) wAng += Math.sin(t * Math.PI * 2 * R.idle.breathHz + 1) * R.idle.tipDeg;
    // v0.19.1 조준하지 않을 때(이동 방향을 볼 때)는 무기 끝을 내려 든다 — 조준·공격·우클릭 행동이 시작되면 바로 커서 쪽으로
    const carryT = idleMode && !this.playing && s.aiming === false && !s.dead ? 1 : 0;
    this.carryK = carryT > this.carryK ? this.carryK + (carryT - this.carryK) * (1 - Math.exp(-(R.carry?.smooth ?? 14) * dt)) : carryT;
    const ca = carryAngle(this.gripCls, this.mirrored);
    if (ca !== null && this.carryK > 0.001) wAng = lerpDeg(wAng, ca, this.carryK);
    const showW = !!wd && !!meta && !hide;
    this.weaponVisible = showW;
    this.weaponImg.setVisible(showW);
    let supportLocal: { x: number; y: number } | null = null;
    if (showW && wd && meta) {
      const f = weaponFrame(wAng, this.mirrored, meta.dirs);
      const g = rotPoint(meta.size, meta.cell, meta.dirs, f.frame, wd.grip);
      const gx = f.flipX ? meta.cell - g.x : g.x;
      this.weaponImg.setTexture(`wpn32_${this.weaponId}`, f.frame).setFlipX(f.flipX).setOrigin(gx / meta.cell, g.y / meta.cell)
        .setPosition(mx * S, my * S).setScale(S).setRotation(0);
      const pt = (q: { x: number; y: number }) => { const r = rotPoint(meta.size, meta.cell, meta.dirs, f.frame, q); const rx = f.flipX ? meta.cell - r.x : r.x; return { x: mx + (rx - gx), y: my + (r.y - g.y) }; };
      const tip = pt(wd.tip);
      this.lastTipLocal = { x: tip.x * S, y: tip.y * S };
      const sg = wd.supportGrip ?? wd.foreGrip;
      if (this.twoHandGrip && sg) supportLocal = pt(sg);
      // 차지: 무기 끝 빛
      this.glowImg.setVisible(P.glow > 0.05).setPosition(tip.x * S, tip.y * S).setAlpha(Math.min(1, P.glow) * (0.5 + 0.12 * (s.rc?.stage ?? 0))).setScale(0.25 + 0.12 * (s.rc?.stage ?? 0)).setTint(0xffd27a);
    } else { this.lastTipLocal = null; this.glowImg.setVisible(false); }
    // 보조 손: 양손 무기면 보조 그립, 아니면 자세값. 우클릭 정조준(권총)은 주 손 옆
    const ox = supportLocal && this.mode !== 'block' && this.mode !== 'light' ? Math.round(supportLocal.x) : Math.round(cx + offP.x + shakeX * 0.5);
    const oy = supportLocal && this.mode !== 'block' && this.mode !== 'light' ? Math.round(supportLocal.y) : Math.round(cy + offP.y + shakeY * 0.5);
    this.mainHand.setVisible(!hide).setPosition(mx * S, my * S).setScale(S);
    this.offHand.setVisible(!hide).setPosition(ox * S, oy * S).setScale(S);
    // 보조구: 양손 무기면 숨김(허리에 매단 것으로)
    const showOff = !!this.offId && !hide && !this.twoHandGrip;
    this.offImg.setVisible(showOff);
    if (showOff) {
      const od = anchors.weapons[this.offId!] as { grip: { x: number; y: number }; size: [number, number] };
      // setFlipX는 프레임 안에서 그림만 뒤집으므로(원점은 그대로) 쥐는 점도 함께 뒤집는다
      const gx = (od.grip.x + 0.5) / od.size[0];
      this.offImg.setOrigin(side < 0 ? 1 - gx : gx, (od.grip.y + 0.5) / od.size[1]).setPosition(ox * S, oy * S).setScale(S).setFlipX(side < 0);
      if (P.offFlash > 0.3) { this.offImg.setTintFill(0xffffff); this.offTinted = true; } else if (this.offTinted) { this.offImg.clearTint(); this.offTinted = false; }
    }
    // 그리는 순서: 조준이 위쪽이면 손·무기를 몸 뒤, 아래쪽이면 앞. 무기 → 보조구 → 보조 손 → 주 손
    const root = v.root; const order = [this.weaponImg, this.offImg, this.offHand, this.mainHand, this.glowImg];
    if (this.front) { for (const o of order) root.bringToTop(o as never); }
    else { for (let i = order.length - 1; i >= 0; i--) root.moveBelow(order[i] as never, b as never); }
    // 궤적 점: 하위 표본 자세마다 (가슴 + 주 손 + 무기 끝) — 각도는 회전본 32방향이 아니라 연속 각도
    if (wd && meta && !hide) {
      const vx = wd.tip.x - wd.grip.x, vy = (wd.tip.y - wd.grip.y) * (this.mirrored ? -1 : 1);
      trailPoses.forEach((q, i) => {
        const hp = handPos(this.aimDeg, q.ma, q.mr, q.mz, this.mirrored);
        const a = poseAngle(this.aimDeg, q.w, this.mirrored) * Math.PI / 180;
        const x = cx + hp.x + vx * Math.cos(a) - vy * Math.sin(a), y = cy + hp.y + vx * Math.sin(a) + vy * Math.cos(a);
        this.trail.push({ x: v.root.x + x * S, y: v.root.y + y * S, t: this.clock - dt * (1 - (i + 1) / trailPoses.length) });
      });
    }
    this.drawTrail();
  }

  /** 궤적 잔상: 무기 끝의 실제 화면 경로를 따라 점점 가늘고 투명하게 (최근 trailSec초) */
  private drawTrail() {
    const g = this.trailG; g.clear();
    const now = this.clock;
    this.trail = this.trail.filter((p) => now - p.t <= HAND.rig.trailSec);
    if (this.trail.length < 2) return;
    g.setDepth(this.view.root.depth + 0.5);
    const cfg = trailCfg(this.weaponId);
    const col = Phaser.Display.Color.HexStringToColor(cfg.color).color;
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1], b2 = this.trail[i];
      const k = 1 - (now - b2.t) / HAND.rig.trailSec;   // 1 = 최신
      g.lineStyle(Math.max(1, cfg.width * 1.6 * k), col, 0.85 * k).lineBetween(a.x, a.y, b2.x, b2.y);
      g.lineStyle(Math.max(1, cfg.width * 0.5 * k), 0xffffff, 0.9 * k).lineBetween(a.x, a.y, b2.x, b2.y);
    }
  }

  // ---------------- 조회 ----------------
  tipWorld() { const l = this.lastTipLocal; if (!l || !this.weaponVisible) return null; return { x: this.view.root.x + l.x, y: this.view.root.y + l.y }; }
  gripWorld() { if (!this.mainHand.visible) return null; return { x: this.view.root.x + this.mainHand.x, y: this.view.root.y + this.mainHand.y }; }
  get drawnWeaponAngle(): number | null {
    if (!this.weaponImg.visible) return null;
    const meta = this.weaponId ? weapons32[this.weaponId] : null; if (!meta) return null;
    const a = Number(this.weaponImg.frame.name) * (360 / meta.dirs);
    return this.weaponImg.flipX ? 180 - a : a;
  }
  get aim() { return this.aimDeg; }
  get currentAnim() { return this.mode; }
  get facing() { return { dir8: this.dir8, draw: this.draw, flip: this.flip, key: `${this.lastBodyAnim}_${this.draw}_${this.bodyFrame}` }; }
  /** 검증용: 그리는 순서·반전·자세 */
  get debug() {
    return { front: this.front, mirrored: this.mirrored, mode: this.mode, carry: this.carryK, flip: this.flip, dir8: this.dir8, bodyFlipX: this.view.body.flipX, bodyScaleX: this.view.body.scaleX, pose: { ...this.cur }, hands: [{ x: this.mainHand.x, y: this.mainHand.y, v: this.mainHand.visible }, { x: this.offHand.x, y: this.offHand.y, v: this.offHand.visible }], trail: this.trail.length, counters: { ...this.counters } };
  }

  /** 사망: 무기가 손에서 떨어져 바닥에 구른다 (기존 연출) */
  private dropWeapon() {
    if (!this.weaponId || this.dropped) return;
    this.dropped = true;
    const v = this.view; const img = this.weaponImg;
    const sx = v.root.x + img.x, sy = v.root.y + img.y; const fl = this.mirrored ? -1 : 1;
    if (!this.scene.textures.exists(`wpnflat_${this.weaponId}`)) return;
    const w = this.scene.add.image(sx, sy, `wpnflat_${this.weaponId}`).setScale(this.S).setFlipX(fl < 0).setDepth(v.root.depth + 0.2).setAngle(30 * fl);
    const groundY = v.root.y - 2;
    this.scene.tweens.add({ targets: w, x: sx + 22 * fl, duration: 520, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: w, y: groundY, duration: 360, ease: 'Bounce.easeOut' });
    this.scene.tweens.add({ targets: w, angle: fl > 0 ? 170 : -170, duration: 520, ease: 'Cubic.easeOut' });
    this.scene.time.delayedCall(6000, () => w.destroy());
  }

  destroy() {
    const v = this.view;
    for (const o of [this.weaponImg, this.offImg, this.offHand, this.mainHand]) { const i = v.extras.indexOf(o); if (i >= 0) v.extras.splice(i, 1); }
    for (const o of [this.weaponImg, this.offImg, this.offHand, this.mainHand, this.glowImg, this.trailG]) o.destroy();
  }
}

const TRAIL = (FX as unknown as { weaponTrail?: Record<string, { color: string; width: number }> }).weaponTrail ?? {};
const trailCfg = (id: string | null) => TRAIL[id ?? ''] ?? { color: '#fff0d0', width: 2 };

/** 동그란 주먹 (지름 handSize: 외곽선 1px + 피부색 + 아래쪽 음영 1px) */
export function ensureFistTexture(scene: Phaser.Scene) {
  if (scene.textures.exists('hand_fist')) return;
  const n = HAND.rig.handSize; const c = document.createElement('canvas'); c.width = n; c.height = n; const g = c.getContext('2d')!;
  const r = n / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x + 0.5 - r, y + 0.5 - r);
    if (d > r) continue;
    g.fillStyle = d > r - 1.05 ? HAND.rig.outline : y >= n - 2 ? HAND.rig.skinShade : HAND.rig.skin;
    g.fillRect(x, y, 1, 1);
  }
  scene.textures.addCanvas('hand_fist', c); scene.textures.get('hand_fist').setFilter(Phaser.Textures.FilterMode.NEAREST);
}
