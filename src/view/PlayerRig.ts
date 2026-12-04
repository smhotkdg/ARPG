// v0.14.0 플레이어 도트 스프라이트 리그: 몸체 → 무기 레이어(앞/뒤) → 손 덮개 → 보조구
// ActorView의 body(Image)를 몸체로 쓰고, 무기·손·보조구 이미지를 같은 컨테이너에 넣어 매 프레임 몸체 변형(위치·배율·각도·반전)을 따라간다.
// 남서·북서는 남동·북동 몸체를 좌우 반전하고 앵커 x·각도를 반전한다.
import Phaser from 'phaser';
import FX from '../data/fx.json';
import type { ActorView } from './ActorView';
import { anchors, offhandSpriteFor, rotIndex, rotatedGrip, weaponSpriteFor, type FrameAnchor, type WeaponDef } from './playerSprites';

export type RigAnim = 'idle' | 'run' | 'slash' | 'heavy' | 'thrust' | 'shoot' | 'roll' | 'hit' | 'death' | 'cast';
/** 동작별 기본 재생 속도(초당 프레임) — 공격은 스윙 길이에 맞춰 늘이고 줄인다 */
const FPS: Record<string, number> = { idle: 5, run: 11, roll: 26, hit: 12, death: 9, cast: 12 };

export interface RigState {
  dead: boolean;
  /** 공격 진행도 0~1 (없으면 null) */
  attack: { anim: RigAnim; progress: number } | null;
  rolling: boolean;
  moving: boolean;
  /** 화면 기준 바라보는 방향 */
  face: { x: number; y: number } | null;
}

export class PlayerRig {
  private weaponImg: Phaser.GameObjects.Image;
  private handImg: Phaser.GameObjects.Image;
  private offImg: Phaser.GameObjects.Image;
  weaponId: string | null = null;
  offId: string | null = null;
  private anim: RigAnim = 'idle';
  private frame = 0;
  private t = 0;
  private dir: 'se' | 'ne' = 'se';
  private flip = false;
  private once: { anim: RigAnim; t: number; dur: number } | null = null;
  private lastTip: { x: number; y: number } | null = null;
  private dropped = false;
  /** 디버그·검증용 */
  readonly counters = { frames: 0, weaponSwaps: 0 };

  constructor(private scene: Phaser.Scene, private view: ActorView) {
    const root = view.root;
    this.weaponImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    this.handImg = scene.add.image(0, 0, 'player_hands', 'idle_se_0');
    this.offImg = scene.add.image(0, 0, '__DEFAULT').setVisible(false);
    const bi = root.getIndex(view.body);
    root.addAt(this.weaponImg, bi);   // 기본은 몸 뒤 — 레이어는 매 프레임 다시 정한다
    root.addAt(this.handImg, bi + 2);
    root.addAt(this.offImg, bi + 3);
    view.extras.push(this.weaponImg, this.handImg, this.offImg);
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
  get weaponDef(): WeaponDef | null { return this.weaponId ? anchors.weapons[this.weaponId] as WeaponDef : null; }
  /** 공격 몸체 동작 (무기 계열별) */
  get attackAnim(): RigAnim { return (this.weaponDef?.attackAnim as RigAnim) ?? 'slash'; }

  /** 한 번만 재생하는 동작 (피격·시전) */
  play(anim: RigAnim, dur?: number) {
    const n = anchors.anims[anim]?.frames ?? 1;
    this.once = { anim, t: 0, dur: dur ?? n / (FPS[anim] ?? 10) };
  }

  update(dt: number, s: RigState) {
    // 방향: 화면 y가 아래면 남(se), 위면 북(ne) · x가 왼쪽이면 반전
    if (s.face && (Math.abs(s.face.x) > 0.01 || Math.abs(s.face.y) > 0.01)) {
      this.dir = s.face.y > 0.05 ? 'se' : s.face.y < -0.05 ? 'ne' : this.dir;
      if (Math.abs(s.face.x) > 0.01) this.flip = s.face.x < 0;
    }
    let anim: RigAnim; let frame: number;
    if (this.once) { this.once.t += dt; if (this.once.t >= this.once.dur) this.once = null; }
    if (s.dead) {
      if (this.anim !== 'death') { this.t = 0; this.dropWeapon(); }
      anim = 'death'; this.t += dt;
      frame = Math.min(anchors.anims.death.frames - 1, Math.floor(this.t * FPS.death));
    } else if (s.attack) {
      anim = s.attack.anim; const n = anchors.anims[anim].frames;
      frame = Math.min(n - 1, Math.floor(this.attackCurve(anim, s.attack.progress) * n));
    } else if (s.rolling) {
      anim = 'roll'; this.t = this.anim === 'roll' ? this.t + dt : 0;
      frame = Math.min(anchors.anims.roll.frames - 1, Math.floor(this.t * FPS.roll));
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
    this.anim = anim; this.frame = frame;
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

  private apply(s: RigState) {
    const v = this.view; const b = v.body;
    const key = this.currentKey;
    b.setFrame(key);
    const cell = anchors.anims[this.anim].cell; const foot = anchors.anims[this.anim].foot;
    b.setOrigin(foot[0] / cell[0], foot[1] / cell[1]);
    b.setFlipX(this.flip);
    this.counters.frames++;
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
      const d = rotIndex(fr.mainHand.angle);
      const g = rotatedGrip(this.weaponId!, d);
      const p = local(fr.mainHand.x, fr.mainHand.y);
      this.weaponImg.setTexture(`wpn_${this.weaponId}`, d).setFlipX(this.flip)
        .setOrigin((this.flip ? g.S - g.x : g.x) / g.S, g.y / g.S).setPosition(p.x, p.y).setScale(sx, sy).setRotation(rot);
      // 레이어: 앞이면 몸체 위, 뒤면 몸체 아래
      const wi = root.getIndex(this.weaponImg);
      if (fr.weaponLayer === 'front' && wi < bi) root.moveAbove(this.weaponImg as never, b as never);
      else if (fr.weaponLayer === 'back' && wi > bi) root.moveBelow(this.weaponImg as never, b as never);
      root.moveAbove(this.handImg as never, this.weaponImg as never);
      this.drawTrail(s);
    }
    // 보조구: 양손 무기면 숨김(허리에 매단 것으로 간주). 북동에서는 몸 뒤
    const showOff = !!this.offId && !!fr && !(wd?.twoHanded) && this.anim !== 'death' && this.anim !== 'roll';
    this.offImg.setVisible(showOff);
    if (showOff && fr) {
      const p = local(fr.offHand.x, fr.offHand.y);
      this.offImg.setPosition(p.x, p.y).setOrigin(0.5, 0.3).setScale(sx, sy).setRotation(rot).setFlipX(this.flip);
      const oi = root.getIndex(this.offImg); const bi2 = root.getIndex(b);
      if (this.dir === 'se' && oi < bi2) root.moveAbove(this.offImg as never, b as never);
      if (this.dir === 'ne' && oi > bi2) root.moveBelow(this.offImg as never, b as never);
    }
  }

  /** 무기 끝(tip)의 월드 좌표 */
  tipWorld(): { x: number; y: number } | null {
    const fr = anchors.frames[this.currentKey]; const wd = this.weaponDef;
    if (!fr || !wd || !this.weaponImg.visible) return null;
    const d = rotIndex(fr.mainHand.angle);
    const g = rotatedGrip(this.weaponId!, d); const tp = rotatedGrip(this.weaponId!, d, wd.tip);
    const img = this.weaponImg; const fl = this.flip ? -1 : 1;
    const dx = (tp.x - g.x) * fl * img.scaleX, dy = (tp.y - g.y) * img.scaleY;
    const r = img.rotation;
    return { x: this.view.root.x + img.x + dx * Math.cos(r) - dy * Math.sin(r), y: this.view.root.y + img.y + dx * Math.sin(r) + dy * Math.cos(r) };
  }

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

}
