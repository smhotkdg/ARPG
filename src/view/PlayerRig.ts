// v0.14.0 플레이어 도트 스프라이트 리그: 몸체 → 무기 레이어(앞/뒤) → 손 덮개 → 보조구
// ActorView의 body(Image)를 몸체로 쓰고, 무기·손·보조구 이미지를 같은 컨테이너에 넣어 매 프레임 몸체 변형(위치·배율·각도·반전)을 따라간다.
// v0.17.0 8방향: s·se·e·ne·n은 그림, sw·w·nw는 se·e·ne를 좌우 반전 (core/facing). 그림이 없는 방향은 가장 가까운 방향으로 대체.
// 총기는 앵커 각도 대신 실제 조준 방향으로 그리고, 연사 중엔 조준 프레임을 유지한다(발사 순간만 반동 프레임).
import Phaser from 'phaser';
import FX from '../data/fx.json';
import { RIG, pickDir, resolveDir, screenAngle, tileAngle, type Dir8 } from '../core/facing';
import type { ActorView } from './ActorView';
import { anchors, offhandSpriteFor, rotIndex, rotatedGrip, weaponSpriteFor, type FrameAnchor, type WeaponDef } from './playerSprites';

import type { PlayerRigLike, RigAnim, RigState } from './rigTypes';
export type { RigAnim, RigState } from './rigTypes';
/** 동작별 기본 재생 속도(초당 프레임) — 공격은 스윙 길이에 맞춰 늘이고 줄인다 */
const FPS: Record<string, number> = { idle: 5, run: 11, roll: 26, hit: 12, death: 9, cast: 12 };

/** v0.19.0부터 '기존' 플레이어 그림 (설정 "플레이어 그림: 기존") */
export class PlayerRig implements PlayerRigLike {
  readonly kind = 'legacy' as const;
  private weaponImg: Phaser.GameObjects.Image;
  private handImg: Phaser.GameObjects.Image;
  private offImg: Phaser.GameObjects.Image;
  private foreImg: Phaser.GameObjects.Image;
  weaponId: string | null = null;
  offId: string | null = null;
  private anim: RigAnim = 'idle';
  private frame = 0;
  private t = 0;
  /** 그리는 방향(s·se·e·ne·n)과 좌우 반전 */
  private dir = 'se';
  private flip = false;
  /** v0.17.0 8방향 상태 */
  dir8: Dir8 = 'se';
  private sinceTurn = 99;
  private drawnCache = new Map<string, Set<string>>();
  /** 총기: 마지막 발사 뒤 경과 · 사격 동작이 끝난 뒤 경과 (연사 유지 판정) */
  private sinceShot = 99;
  private shootActive = 99;
  private aimAngle = 30;
  private wasMoving = false;
  private leanT = 0; private leanDir = 1; private leanPx = 0;
  private lastStepFrame = -1;
  private once: { anim: RigAnim; t: number; dur: number } | null = null;
  private lastTip: { x: number; y: number } | null = null;
  private dropped = false;
  /** 연출 훅 (World가 연결): 방향 전환 먼지 · 달리기 발 디딤 먼지 */
  onTurn: (() => void) | null = null;
  onStep: (() => void) | null = null;
  /** 디버그·검증용 */
  readonly counters = { frames: 0, weaponSwaps: 0, turns: 0, shots: 0 };

  constructor(private scene: Phaser.Scene, private view: ActorView) {
    const root = view.root;
    this.weaponImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    this.handImg = scene.add.image(0, 0, 'player_hands', 'idle_se_0');
    this.offImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    // v0.17.0 양손 총기의 보조 손(총열 아래): 피부색 점
    if (!scene.textures.exists('fore_hand')) {
      const c = document.createElement('canvas'); c.width = 4; c.height = 4; const g = c.getContext('2d')!;
      g.fillStyle = '#1e140c'; g.fillRect(0, 0, 4, 4); g.fillStyle = '#e0b48a'; g.fillRect(1, 1, 2, 2); g.fillStyle = '#cf9e74'; g.fillRect(2, 2, 1, 1);
      scene.textures.addCanvas('fore_hand', c); scene.textures.get('fore_hand').setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    this.foreImg = scene.add.image(0, 0, 'fore_hand').setVisible(false);
    const bi = root.getIndex(view.body);
    root.addAt(this.weaponImg, bi);   // 기본은 몸 뒤 — 레이어는 매 프레임 다시 정한다
    root.addAt(this.handImg, bi + 2);
    root.addAt(this.offImg, bi + 3);
    root.add(this.foreImg);
    view.extras.push(this.weaponImg, this.handImg, this.offImg, this.foreImg);
  }

  /** 장비가 바뀌면 무기·보조구 레이어만 교체 */
  setEquipment(weapon: { baseId: string; weaponType?: string } | null, offhand: { baseId: string } | null) {
    const w = weapon ? weaponSpriteFor(weapon.baseId, weapon.weaponType) : null;
    const o = offhand ? offhandSpriteFor(offhand.baseId) : null;
    if (w !== this.weaponId) this.counters.weaponSwaps++;
    this.weaponId = w && this.scene.textures.exists(`wpn_${w}`) ? w : null;
    this.offId = o && this.scene.textures.exists(`off_${o}`) ? o : null;
    if (this.offId) this.offImg.setTexture(`off_${this.offId}`);
  }
  get weaponDef(): (WeaponDef & { foreGrip?: { x: number; y: number } }) | null { return this.weaponId ? anchors.weapons[this.weaponId] as WeaponDef : null; }
  /** 공격 몸체 동작 (무기 계열별) */
  get attackAnim(): RigAnim { return (this.weaponDef?.attackAnim as RigAnim) ?? 'slash'; }

  /** 그 동작에 그림이 있는 방향 (아틀라스 프레임 기준) */
  drawnDirs(anim: string): Set<string> {
    let s = this.drawnCache.get(anim);
    if (!s) { s = new Set(['s', 'se', 'e', 'ne', 'n'].filter((d) => !!anchors.frames[`${anim}_${d}_0`])); this.drawnCache.set(anim, s); }
    return s;
  }

  /** 한 번만 재생하는 동작 (피격·시전) */
  play(anim: RigAnim, dur?: number) {
    const n = anchors.anims[anim]?.frames ?? 1;
    this.once = { anim, t: 0, dur: dur ?? n / (FPS[anim] ?? 10) };
  }
  /** 총 발사 순간 (SkillRunner): 반동 프레임 + 총구가 위로 튐 */
  fire() { this.sinceShot = 0; this.shootActive = 0; this.counters.shots++; }

  update(dt: number, s: RigState) {
    // v0.17.0 방향: 화면 각도 → 8방향 (히스테리시스 + 최소 유지 시간)
    this.sinceTurn += dt; this.sinceShot += dt; this.shootActive += dt;
    const has = (v?: { x: number; y: number } | null): v is { x: number; y: number } => !!v && (Math.abs(v.x) > 0.01 || Math.abs(v.y) > 0.01);
    if (has(s.face)) {
      const nd = pickDir(tileAngle(s.face.x, s.face.y), this.dir8, this.sinceTurn);
      if (nd !== this.dir8) { this.dir8 = nd; this.sinceTurn = 0; this.counters.turns++; if (!s.dead && !s.rolling && RIG.dust.turn) this.onTurn?.(); }
    }
    if (has(s.aim)) this.aimAngle = screenAngle(s.aim.x, s.aim.y);
    else if (has(s.face)) this.aimAngle = screenAngle(s.face.x, s.face.y);
    // 달리기 시작·정지 몸 기울임
    if (s.moving !== this.wasMoving && !s.dead) {
      this.leanT = RIG.lean.sec; this.leanPx = s.moving ? RIG.lean.startPx : -RIG.lean.stopPx;
      this.leanDir = has(s.face) && s.face.x < 0 ? -1 : 1;
    }
    this.wasMoving = s.moving; this.leanT = Math.max(0, this.leanT - dt);

    let anim: RigAnim; let frame: number;
    if (this.once) { this.once.t += dt; if (this.once.t >= this.once.dur) this.once = null; }
    const sustained = this.anim === 'shoot' && this.shootActive < RIG.shoot.sustainSec;
    if (s.dead) {
      if (this.anim !== 'death') { this.t = 0; this.dropWeapon(); }
      anim = 'death'; this.t += dt;
      frame = Math.min(anchors.anims.death.frames - 1, Math.floor(this.t * FPS.death));
    } else if (s.attack?.anim === 'shoot' || (sustained && !s.rolling && !this.once)) {
      // 사격: 처음엔 들어 올리기(1번) → 조준(2번) 유지, 발사 순간만 반동(3번). 연사 사이엔 1번으로 돌아가지 않는다
      anim = 'shoot';
      if (this.sinceShot < RIG.shoot.recoilFrameSec) frame = 2;
      else if (!sustained && s.attack && this.attackCurve('shoot', s.attack.progress) < 0.25) frame = 0;
      else frame = 1;
      if (s.attack) this.shootActive = 0;
    } else if (s.attack) {
      anim = s.attack.anim; const n = anchors.anims[anim].frames;
      frame = Math.min(n - 1, Math.floor(this.attackCurve(anim, s.attack.progress) * n));
    } else if (s.rolling) {
      anim = 'roll'; this.t = this.anim === 'roll' ? this.t + dt : 0;
      frame = Math.min(anchors.anims.roll.frames - 1, Math.floor(this.t * FPS.roll));
    } else if (s.hold && anchors.anims[s.hold.anim]) {
      // v0.18.0 우클릭 자세: 지정 프레임 유지(막기·비추기·차지·정조준) 또는 반복(발굴 = 내려치기 반복)
      anim = s.hold.anim; const n = anchors.anims[anim].frames;
      this.t = this.anim === anim ? this.t + dt : 0;
      frame = s.hold.loopFps ? Math.floor(this.t * s.hold.loopFps) % n : Math.min(n - 1, s.hold.frame);
    } else if (this.once) {
      anim = this.once.anim; const n = anchors.anims[anim].frames;
      frame = Math.min(n - 1, Math.floor(this.once.t / this.once.dur * n));
    } else {
      anim = s.moving ? 'run' : 'idle';
      this.t = this.anim === anim ? this.t + dt : 0;
      frame = Math.floor(this.t * FPS[anim]) % anchors.anims[anim].frames;
    }
    if (anim !== 'death' && this.dropped) this.dropped = false;
    if (anim !== this.anim && !s.attack) this.lastTip = null;
    // 달리기 발 디딤 먼지
    if (anim === 'run' && frame !== this.lastStepFrame && RIG.dust.stepFrames.includes(frame)) this.onStep?.();
    this.lastStepFrame = anim === 'run' ? frame : -1;
    this.anim = anim; this.frame = frame;
    // 8방향 → 그릴 방향 + 반전 (그 동작에 그림이 없으면 가장 가까운 방향)
    const r = resolveDir(this.dir8, this.drawnDirs(anim));
    this.dir = r.draw; this.flip = r.flip;
    this.apply(s);
  }

  /** 공격 프레임 배분: 예비동작(1번 프레임)을 길게 잡고, 타격 프레임으로 빠르게 넘어간다 (fx.json weaponTiming) */
  private attackCurve(anim: RigAnim, p: number) {
    const timing = (FX as unknown as { weaponTiming?: Record<string, { windupShare: number }> }).weaponTiming?.[anim];
    const w = timing?.windupShare ?? 0.3;
    const n = anchors.anims[anim].frames;
    // 0~w: 1번 프레임, 이후 나머지를 고르게
    if (p < w) return 0;
    return (1 + (p - w) / (1 - w) * (n - 1)) / n;
  }

  get currentKey() { return `${this.anim}_${this.dir}_${this.frame}`; }
  get currentAnim() { return this.anim; }
  get facing() { return { dir8: this.dir8, draw: this.dir, flip: this.flip, key: this.currentKey }; }

  private apply(s: RigState) {
    const v = this.view; const b = v.body;
    const key = this.currentKey;
    b.setFrame(key);
    const cell = anchors.anims[this.anim].cell; const foot = anchors.anims[this.anim].foot;
    b.setOrigin(foot[0] / cell[0], foot[1] / cell[1]);
    b.setFlipX(this.flip);
    this.counters.frames++;
    // 몸 기울임: 달리기 시작·정지(짧게) · 이동 중 사격(유지). 다른 트윈(피격·돌진)이 몸을 움직이는 중이면 건드리지 않는다
    if (!this.scene.tweens.isTweening(b) && !s.dead) {
      const lean = this.leanT > 0 ? Math.atan2(this.leanPx * this.leanDir * (this.leanT / RIG.lean.sec), v.height || 50) * 180 / Math.PI
        : this.anim === 'shoot' && s.moving ? (Math.cos(this.aimAngle * Math.PI / 180) < 0 ? -1 : 1) * RIG.shoot.moveLeanDeg : 0;
      // v0.18.0 차지 떨림: 각도를 잘게 흔든다 (단계가 오를수록 세게)
      const shake = s.hold?.shake ? (Math.random() * 2 - 1) * s.hold.shake * 1.6 : 0;
      b.setAngle(lean + shake);
    }
    const fr: FrameAnchor | undefined = anchors.frames[key];
    // 몸체 변형을 따라가는 좌표 변환 (칸 픽셀 → 컨테이너 로컬)
    const sx = Math.abs(b.scaleX), sy = b.scaleY; const rot = b.rotation; const fl = this.flip ? -1 : 1;
    const local = (ax: number, ay: number) => {
      const ox = (ax + 0.5 - foot[0]) * fl * sx, oy = (ay + 0.5 - foot[1]) * sy;
      return { x: b.x + ox * Math.cos(rot) - oy * Math.sin(rot), y: b.y + ox * Math.sin(rot) + oy * Math.cos(rot) };
    };
    // 손 덮개: 몸체와 같은 변형
    this.handImg.setFrame(key).setOrigin(b.originX, b.originY).setPosition(b.x, b.y).setScale(b.scaleX, b.scaleY).setRotation(rot).setFlipX(this.flip);
    const wd = this.weaponDef;
    const showWeapon = !!wd && !!fr && !this.dropped;
    this.weaponImg.setVisible(showWeapon);
    this.handImg.setVisible(showWeapon && fr?.weaponLayer === 'front');
    const root = v.root; const bi = root.getIndex(b);
    if (showWeapon && fr && wd) {
      // 총기 사격: 각도 = 실제 조준 방향(반전 전 공간으로 바꿔서) − 발사 직후 위로 반동. 16방향 회전본 + 남은 각도는 회전으로
      let ang = fr.mainHand.angle; let extra = 0;
      if (this.anim === 'shoot') {
        const kick = this.sinceShot < RIG.shoot.kickSec ? RIG.shoot.kickDeg * (1 - this.sinceShot / RIG.shoot.kickSec) : 0;
        ang = (this.flip ? 180 - this.aimAngle : this.aimAngle) - kick;
        extra = ((ang - rotIndex(ang) * 22.5) % 360 + 540) % 360 - 180;
      }
      const d = rotIndex(ang);
      const g = rotatedGrip(this.weaponId!, d);
      const p = local(fr.mainHand.x, fr.mainHand.y);
      this.weaponImg.setTexture(`wpn_${this.weaponId}`, d).setFlipX(this.flip)
        .setOrigin((this.flip ? g.S - g.x : g.x) / g.S, g.y / g.S).setPosition(p.x, p.y).setScale(sx, sy)
        .setRotation(rot + (this.flip ? -extra : extra) * Math.PI / 180);
      // 레이어: 앞이면 몸체 위, 뒤면 몸체 아래
      const wi = root.getIndex(this.weaponImg);
      if (fr.weaponLayer === 'front' && wi < bi) root.moveAbove(this.weaponImg as never, b as never);
      else if (fr.weaponLayer === 'back' && wi > bi) root.moveBelow(this.weaponImg as never, b as never);
      root.moveAbove(this.handImg as never, this.weaponImg as never);
      this.drawTrail(s);
    }
    // 양손 총기 보조 손: 총열 아래 (weaponAnchors foreGrip) — 사격 중이고 무기가 앞 레이어일 때만
    const fg = wd?.foreGrip;
    const showFore = !!fg && showWeapon && this.anim === 'shoot' && fr?.weaponLayer === 'front';
    this.foreImg.setVisible(showFore);
    if (showFore && fg) {
      const w = this.weaponPointLocal(fg);
      if (w) { this.foreImg.setPosition(w.x, w.y).setScale(sx, sy); root.bringToTop(this.foreImg as never); }
    }
    // 보조구: 양손 무기면 숨김(허리에 매단 것으로 간주). 북동·정후면에서는 몸 뒤
    const showOff = !!this.offId && !!fr && !(wd?.twoHanded) && this.anim !== 'death' && this.anim !== 'roll';
    this.offImg.setVisible(showOff);
    if (showOff && fr) {
      const p = local(fr.offHand.x, fr.offHand.y);
      this.offImg.setPosition(p.x, p.y).setOrigin(0.5, 0.3).setScale(sx, sy).setRotation(rot).setFlipX(this.flip);
      const oi = root.getIndex(this.offImg); const bi2 = root.getIndex(b);
      const front = this.dir !== 'ne' && this.dir !== 'n';
      if (front && oi < bi2) root.moveAbove(this.offImg as never, b as never);
      if (!front && oi > bi2) root.moveBelow(this.offImg as never, b as never);
    }
  }

  /** 무기 그림 안의 한 점(원본 무기 좌표) → 컨테이너 로컬 좌표 (지금 그린 회전본·반전·추가 회전 기준) */
  private weaponPointLocal(pt: { x: number; y: number }): { x: number; y: number } | null {
    const img = this.weaponImg;
    if (!this.weaponDef || !img.visible) return null;
    const d = Number(img.frame.name);
    const g = rotatedGrip(this.weaponId!, d); const tp = rotatedGrip(this.weaponId!, d, pt);
    const fl = this.flip ? -1 : 1;
    const dx = (tp.x - g.x) * fl * img.scaleX, dy = (tp.y - g.y) * img.scaleY;
    const r = img.rotation;
    return { x: img.x + dx * Math.cos(r) - dy * Math.sin(r), y: img.y + dx * Math.sin(r) + dy * Math.cos(r) };
  }
  /** 무기 끝(tip)의 월드 좌표 (총구 섬광·탄 궤적·궤적 잔상) */
  tipWorld(): { x: number; y: number } | null {
    const wd = this.weaponDef; if (!wd) return null;
    const l = this.weaponPointLocal(wd.tip); if (!l) return null;
    return { x: this.view.root.x + l.x, y: this.view.root.y + l.y };
  }
  /** 쥐는 점(손)의 월드 좌표 (탄피) */
  gripWorld(): { x: number; y: number } | null {
    const img = this.weaponImg; if (!img.visible) return null;
    return { x: this.view.root.x + img.x, y: this.view.root.y + img.y };
  }
  /** 검증용: 지금 그린 무기 각도(화면, 반전 반영) */
  get drawnWeaponAngle(): number | null {
    const img = this.weaponImg; if (!img.visible) return null;
    const extra = (img.rotation - this.view.body.rotation) * 180 / Math.PI;
    const a = Number(img.frame.name) * 22.5 + (this.flip ? -extra : extra);
    return this.flip ? 180 - a : a;
  }
  /** 검증용: 조준 각도 */
  get aim() { return this.aimAngle; }

  /** 공격 궤적 잔상: 무기 끝의 이동 경로를 따라 무기별 색·두께로 */
  private drawTrail(s: RigState) {
    const tip = this.tipWorld();
    if (!s.attack || !tip || this.anim === 'shoot') { this.lastTip = null; return; }
    const cfg = (FX as unknown as { weaponTrail?: Record<string, { color: string; width: number; ms: number }> }).weaponTrail?.[this.weaponId!] ?? { color: '#fff0d0', width: 3, ms: 160 };
    if (this.lastTip && Math.hypot(tip.x - this.lastTip.x, tip.y - this.lastTip.y) > 2) {
      const g = this.scene.add.graphics().setDepth(this.view.root.depth + 0.5).setBlendMode(Phaser.BlendModes.ADD);
      const c = Phaser.Display.Color.HexStringToColor(cfg.color).color;
      g.lineStyle(cfg.width, c, 0.85).lineBetween(this.lastTip.x, this.lastTip.y, tip.x, tip.y);
      g.lineStyle(Math.max(1, cfg.width * 0.4), 0xffffff, 0.9).lineBetween(this.lastTip.x, this.lastTip.y, tip.x, tip.y);
      this.scene.tweens.add({ targets: g, alpha: 0, duration: cfg.ms, onComplete: () => g.destroy() });
    }
    this.lastTip = tip;
  }

  /** 사망: 무기가 손에서 떨어져 바닥에 구른다 */
  private dropWeapon() {
    if (!this.weaponId || this.dropped) return;
    this.dropped = true;
    const v = this.view; const img = this.weaponImg;
    const sx = v.root.x + img.x, sy = v.root.y + img.y;
    const fl = this.flip ? -1 : 1;
    const w = this.scene.add.image(sx, sy, `wpnflat_${this.weaponId}`).setScale(Math.abs(v.body.scaleX)).setFlipX(this.flip)
      .setDepth(v.root.depth + 0.2).setAngle(30 * fl);
    const groundY = v.root.y - 2;
    this.scene.tweens.add({ targets: w, x: sx + 22 * fl, duration: 520, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: w, y: groundY, duration: 360, ease: 'Bounce.easeOut' });
    this.scene.tweens.add({ targets: w, angle: (fl > 0 ? 170 : -170), duration: 520, ease: 'Cubic.easeOut' });
    this.scene.time.delayedCall(6000, () => w.destroy());
  }

  /** 우클릭 한 번 동작: 기존 그림에는 전용 프레임이 없어 비슷한 동작으로 대신한다 */
  playRc(kind: 'pull' | 'kick' | 'parry') { this.play(kind === 'pull' ? 'thrust' : kind === 'kick' ? 'heavy' : 'slash', kind === 'parry' ? 0.2 : 0.3); }

  destroy() {
    const v = this.view;
    for (const o of [this.weaponImg, this.handImg, this.offImg, this.foreImg]) { const i = v.extras.indexOf(o); if (i >= 0) v.extras.splice(i, 1); o.destroy(); }
  }
}
