// 캐릭터/몬스터의 화면 표현. 게임 로직은 위치(타일 좌표)만 넘겨주고, 그리기는 여기서 처리.
import Phaser from 'phaser';
import { depthOf, tileToScreen } from '../core/iso';
import { CHAR_FOOT, CHAR_H } from './textures';

export interface ActorViewOptions {
  texture: string; frame?: string; scale?: number; hpBar?: boolean; label?: string; labelColor?: string; tint?: number;
  footY?: number; texH?: number; flying?: boolean;
}

export class ActorView {
  readonly root: Phaser.GameObjects.Container;
  readonly body: Phaser.GameObjects.Image;
  private shadow: Phaser.GameObjects.Image;
  private hpBg?: Phaser.GameObjects.Rectangle;
  private hpFill?: Phaser.GameObjects.Rectangle;
  private label?: Phaser.GameObjects.Text;
  private flashTimer?: Phaser.Time.TimerEvent;
  private baseTint?: number;
  private bob = Math.random() * Math.PI * 2;
  private lunge = { x: 0, y: 0 };
  private flying: boolean;
  height: number;
  private statusTint: number | null = null;
  /** 도약 등 공중 높이(px) */
  lift = 0;
  private baseScale = 1;
  /** v0.14.0 몸체를 따라가는 추가 레이어(무기·손 덮개·보조구) — 번쩍임·투명도를 함께 적용 */
  readonly extras: Phaser.GameObjects.Image[] = [];
  /** v0.19.0 손 분리형 리그가 더하는 몸 밀림·바운스(px, 화면) */
  rigOffset = { x: 0, y: 0 };
  get scaleBase() { return this.baseScale; }

  constructor(private scene: Phaser.Scene, opts: ActorViewOptions) {
    const s = opts.scale ?? 1;
    const footY = opts.footY ?? CHAR_FOOT;
    const texH = opts.texH ?? CHAR_H;
    this.flying = !!opts.flying;
    this.shadow = scene.add.image(0, 0, 'shadow').setScale(s * (opts.texture === 'cursed_high_priest' ? 2 : 1));
    this.body = scene.add.image(0, 0, opts.texture, opts.frame).setOrigin(0.5, footY / texH).setScale(s);
    this.height = footY * s;
    this.baseScale = s;
    this.baseTint = opts.tint;
    if (opts.tint !== undefined) this.body.setTint(opts.tint);
    const children: Phaser.GameObjects.GameObject[] = [this.shadow, this.body];
    if (opts.hpBar) {
      const y = -this.height - 8;
      this.hpBg = scene.add.rectangle(0, y, 40, 5, 0x000000, 0.7).setOrigin(0.5);
      this.hpFill = scene.add.rectangle(-19, y, 38, 3, 0xd22d2d).setOrigin(0, 0.5);
      this.hpBg.setVisible(false); this.hpFill.setVisible(false);
      children.push(this.hpBg, this.hpFill);
    }
    if (opts.label) {
      this.label = scene.add.text(0, -this.height - 22, opts.label, {
        fontFamily: 'sans-serif', fontSize: '13px', color: opts.labelColor ?? '#ffffff', stroke: '#000', strokeThickness: 3,
      }).setOrigin(0.5);
      children.push(this.label);
    }
    this.root = scene.add.container(0, 0, children);
  }

  setPosition(tx: number, ty: number, time: number) {
    const p = tileToScreen(tx, ty);
    this.root.setPosition(p.x, p.y);
    this.root.setDepth(depthOf(tx, ty, 1));
    const bobY = this.flying ? -18 + Math.sin(time / 120 + this.bob) * 5 : 0;
    this.body.setPosition(this.lunge.x + this.rigOffset.x, this.lunge.y + bobY - this.lift + this.rigOffset.y);
  }
  setFacing(dx: number) { if (Math.abs(dx) > 0.01) this.body.setFlipX(dx < 0); }
  setHp(ratio: number) {
    if (!this.hpFill || !this.hpBg) return;
    const show = ratio < 0.999 && ratio > 0;
    this.hpBg.setVisible(show); this.hpFill.setVisible(show);
    this.hpFill.width = 38 * Math.max(0, ratio);
  }
  /** 피격 시 흰색 번쩍임 */
  flash(ms = 110) {
    this.body.setTintFill(0xffffff);
    for (const e of this.extras) e.setTintFill(0xffffff);
    this.flashTimer?.remove();
    this.flashTimer = this.scene.time.delayedCall(ms, () => this.restoreTint());
  }
  /** 피격 리액션: 찌그러짐 + 뒤로 젖힘 */
  hitReact(dirX: number, strong = false) {
    const sx = this.body.scaleX < 0 ? -1 : 1;
    const base = Math.abs(this.baseScale);
    this.scene.tweens.killTweensOf(this.body);
    this.body.setScale(base * sx, base).setAngle(0);
    this.scene.tweens.add({
      targets: this.body, scaleX: base * (strong ? 1.28 : 1.16) * sx, scaleY: base * (strong ? 0.78 : 0.86),
      angle: (dirX >= 0 ? 1 : -1) * (strong ? 16 : 9), duration: strong ? 70 : 50, yoyo: true, ease: 'Quad.easeOut',
      onComplete: () => { this.body.setScale(base * sx, base); this.body.setAngle(0); },
    });
  }
  setStatusTint(t: number | null) {
    if (this.statusTint === t) return;
    this.statusTint = t;
    if (!this.flashTimer || this.flashTimer.getProgress() >= 1) this.restoreTint();
  }
  private restoreTint() {
    this.body.clearTint();
    for (const e of this.extras) e.clearTint();
    const t = this.statusTint ?? this.baseTint;
    if (t !== undefined && t !== null) { this.body.setTint(t); for (const e of this.extras) e.setTint(t); }
  }
  /** 공격 모션: 방향(화면 좌표계)으로 몸을 내밀었다 복귀 */
  attackLunge(dirX: number, dirY: number, dist = 10, ms = 90) {
    this.scene.tweens.add({
      targets: this.lunge, x: dirX * dist, y: dirY * dist * 0.5, duration: ms, yoyo: true, ease: 'Quad.easeOut',
    });
    this.scene.tweens.add({ targets: this.body, angle: { from: 0, to: dirX >= 0 ? 12 : -12 }, duration: ms, yoyo: true });
  }
  /** 공격 준비 자세 (텔레그래프) */
  windup(ms: number) {
    this.scene.tweens.add({ targets: this.body, scaleY: this.body.scaleY * 0.88, duration: ms * 0.8, yoyo: true, ease: 'Sine.easeInOut' });
  }
  /** v0.15.0 정예 무력화 게이지 (체력바 아래 노란 줄). active = 무력화 중 */
  private stgBg?: Phaser.GameObjects.Rectangle; private stgFill?: Phaser.GameObjects.Rectangle;
  setStagger(ratio: number, active: boolean) {
    if (!this.hpBg) return;
    if (!this.stgBg) {
      const y = this.hpBg.y + 5;
      this.stgBg = this.scene.add.rectangle(0, y, 40, 3, 0x000000, 0.7).setOrigin(0.5);
      this.stgFill = this.scene.add.rectangle(-19, y, 38, 2, 0xffd030).setOrigin(0, 0.5);
      this.root.add([this.stgBg, this.stgFill]);
    }
    const show = ratio > 0.01 || active;
    this.stgBg.setVisible(show); this.stgFill!.setVisible(show);
    this.stgFill!.width = 38 * Math.min(1, ratio);
    this.stgFill!.fillColor = active ? 0xfff6a0 : 0xffd030;
    this.stgFill!.setAlpha(active ? 0.6 + 0.4 * Math.sin(this.scene.time.now / 60) : 1);
  }
  /** v0.16.0 방패 미라: 방패가 향한 방향(타일 각도)에 방패 그림 + 바닥에 막는 범위 */
  private shieldImg?: Phaser.GameObjects.Image; private guardImg?: Phaser.GameObjects.Image;
  setShieldDir(tileAngle: number, down: boolean) {
    if (!this.shieldImg) {
      this.guardImg = this.scene.add.image(0, 0, 'guard_arc').setAlpha(0.35);
      this.shieldImg = this.scene.add.image(0, 0, 'mummy_shield');
      this.root.addAt(this.guardImg, 1);
      this.root.add(this.shieldImg);
    }
    const dx = Math.cos(tileAngle), dy = Math.sin(tileAngle);
    const sx = (dx - dy) * 16, sy = (dx + dy) * 8;   // 타일 → 화면 (2:1)
    const l = Math.hypot(sx, sy) || 1;
    this.shieldImg.setPosition((sx / l) * 13, (sy / l) * 7 - this.height * 0.45 + this.body.y).setFlipX(sx < 0).setAlpha(down ? 0.45 : 1);
    this.guardImg!.setRotation(Math.atan2(sy, sx)).setPosition(0, 0).setAlpha(down ? 0.08 : 0.3);
    // 화면 위쪽을 향하면 몸 뒤로
    const bi = this.root.getIndex(this.body), si = this.root.getIndex(this.shieldImg);
    if (sy < 0 && si > bi) this.root.moveBelow(this.shieldImg as never, this.body as never);
    else if (sy >= 0 && si < bi) this.root.moveAbove(this.shieldImg as never, this.body as never);
  }
  /** v0.15.0 넘어짐: 옆으로 쓰러졌다가 ms 뒤 일어남 */
  fallDown(ms: number) {
    const sx = this.body.scaleX < 0 ? -1 : 1;
    this.scene.tweens.killTweensOf(this.body);
    this.body.setScale(Math.abs(this.baseScale) * sx, Math.abs(this.baseScale));
    this.scene.tweens.add({ targets: this.body, angle: 78 * sx, scaleY: this.baseScale * 0.85, duration: 110, ease: 'Quad.easeIn' });
    this.scene.tweens.add({ targets: this.body, angle: 0, scaleY: this.baseScale, delay: Math.max(120, ms - 160), duration: 160, ease: 'Back.easeOut' });
  }
  /** 기본 배율 변경 (도트 선명 모드 전환) */
  setBaseScale(sc: number) {
    this.baseScale = sc; this.body.setScale(this.body.scaleX < 0 ? -sc : sc, sc);
    this.height = this.body.originY * this.body.height * sc;
  }
  setAlpha(a: number) { this.body.setAlpha(a); for (const e of this.extras) e.setAlpha(a); }
  setLabel(text: string) { this.label?.setText(text); }
  destroy() { this.flashTimer?.remove(); this.root.destroy(); }
}
