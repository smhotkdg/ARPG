// 손맛 연출: 피해 숫자, 파편, 광역 링, 빛기둥, 텔레그래프 등.
import Phaser from 'phaser';
import FX from '../data/fx.json';
import { depthOf, TILE_H, TILE_W, tileToScreen } from '../core/iso';
import type { ActorView } from './ActorView';
import { VIEW } from '../config';

const ISO_RX = (TILE_W / 2) * Math.SQRT2; // 타일 반경 1 → 화면 가로 반지름
const ISO_RY = (TILE_H / 2) * Math.SQRT2;
export const FX_DEPTH = 1e7;

export class Fx {
  constructor(private scene: Phaser.Scene) {}

  /** 피해 숫자. v0.15.0 반응 피해는 크게·보라 테두리, 치명타는 노랑·크게. 반환한 글자는 합산 때 bumpNumber로 고친다 */
  damageNumber(tx: number, ty: number, height: number, amount: number, opts: { crit?: boolean; color?: string; player?: boolean; reaction?: boolean } = {}) {
    const p = tileToScreen(tx, ty);
    const crit = !!opts.crit; const big = crit || !!opts.reaction;
    const color = opts.color ?? (opts.player ? '#ff4040' : crit ? '#ffe14a' : '#ffffff');
    const t = this.scene.add.text(p.x + Phaser.Math.Between(-10, 10), p.y - height - (opts.reaction ? 18 : 6), `${Math.round(amount)}${crit ? '!' : ''}`, {
      fontFamily: 'Impact, "Arial Black", sans-serif', fontSize: opts.reaction ? '32px' : crit ? '36px' : '22px', color,
      stroke: opts.reaction ? '#3a0a40' : '#000000', strokeThickness: big ? 5 : 3,
    }).setOrigin(0.5).setDepth(FX_DEPTH + 10);
    t.setScale(big ? 0.4 : 0.6);
    t.setData('crit', crit);
    this.scene.tweens.add({ targets: t, scale: big ? 1.3 : 1.05, duration: big ? 120 : 90, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: t, y: t.y - (big ? 52 : 38), x: t.x + Phaser.Math.Between(-14, 14), alpha: { from: 1, to: 0 },
      duration: big ? 900 : 700, ease: 'Cubic.easeOut', delay: big ? 120 : 0, onComplete: () => t.destroy(),
    });
    return t;
  }
  /** 합산: 떠 있는 숫자를 새 합계로 바꾸고 살짝 튀게 */
  bumpNumber(t: Phaser.GameObjects.Text, total: number, crit: boolean) {
    t.setText(`${Math.round(total)}${crit ? '!' : ''}`);
    if (crit && !t.getData('crit')) { t.setData('crit', true); t.setColor('#ffe14a').setFontSize(36); }
    t.setAlpha(1);
    this.scene.tweens.add({ targets: t, scale: { from: t.scale * 1.25, to: t.scale }, duration: 90, ease: 'Quad.easeOut' });
  }

  floatingText(tx: number, ty: number, height: number, text: string, color = '#ffffff', size = 16) {
    const p = tileToScreen(tx, ty);
    const t = this.scene.add.text(p.x, p.y - height - 10, text, {
      fontFamily: 'sans-serif', fontSize: `${size}px`, color, stroke: '#000', strokeThickness: 3, fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(FX_DEPTH + 11);
    this.scene.tweens.add({ targets: t, y: t.y - 40, alpha: 0, duration: 1100, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
  }

  hitSpark(tx: number, ty: number, height: number, color = 0xffffff) {
    const p = tileToScreen(tx, ty);
    const s = this.scene.add.image(p.x, p.y - height * 0.6, 'spark').setTint(color).setDepth(FX_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setScale(0.6);
    this.scene.tweens.add({ targets: s, scale: 2.2, alpha: 0, duration: 140, onComplete: () => s.destroy() });
  }

  /** 사망 시 파편이 흩어지는 연출 */
  deathBurst(tx: number, ty: number, height: number, color: number, count = 14) {
    const p = tileToScreen(tx, ty);
    for (let i = 0; i < count; i++) {
      const sh = this.scene.add.image(p.x + Phaser.Math.Between(-8, 8), p.y - Phaser.Math.Between(4, height), 'shard')
        .setTint(color).setDepth(depthOf(tx, ty, 2)).setScale(Phaser.Math.FloatBetween(0.8, 1.8)).setAngle(Phaser.Math.Between(0, 360));
      const ang = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const d = Phaser.Math.Between(18, 50);
      const endX = sh.x + Math.cos(ang) * d;
      const endY = p.y + Math.sin(ang) * d * 0.5 + Phaser.Math.Between(-2, 6);
      this.scene.tweens.add({ targets: sh, x: endX, duration: 420, ease: 'Quad.easeOut' });
      this.scene.tweens.add({ targets: sh, y: { from: sh.y, to: sh.y - Phaser.Math.Between(10, 26) }, duration: 160, ease: 'Quad.easeOut',
        onComplete: () => this.scene.tweens.add({ targets: sh, y: endY, duration: 260, ease: 'Bounce.easeOut' }) });
      this.scene.tweens.add({ targets: sh, alpha: 0, angle: sh.angle + 180, delay: 600, duration: 500, onComplete: () => sh.destroy() });
    }
    const dust = this.scene.add.image(p.x, p.y, 'disc').setTint(0x000000).setAlpha(0.35).setScale(0.1).setDepth(depthOf(tx, ty, -5));
    this.scene.tweens.add({ targets: dust, scaleX: 0.55, scaleY: 0.55, alpha: 0, duration: 500, onComplete: () => dust.destroy() });
  }

  /** 타일 반경 r의 광역 링 */
  ring(tx: number, ty: number, r: number, color: number, ms = 260, fill = false) {
    const p = tileToScreen(tx, ty);
    const img = this.scene.add.image(p.x, p.y, fill ? 'disc' : 'ring').setTint(color).setDepth(depthOf(tx, ty, -2))
      .setBlendMode(Phaser.BlendModes.ADD).setAlpha(fill ? 0.5 : 1);
    const sx = (r * ISO_RX * 2) / 128, sy = (r * ISO_RY * 2) / 64;
    img.setScale(sx * 0.3, sy * 0.3);
    this.scene.tweens.add({ targets: img, scaleX: sx, scaleY: sy, alpha: 0, duration: ms, ease: 'Cubic.easeOut', onComplete: () => img.destroy() });
  }

  /** 보스 패턴 경고 장판 (반환값 destroy로 제거) */
  telegraphCircle(tx: number, ty: number, r: number, ms: number, color = 0xff3030) {
    const p = tileToScreen(tx, ty);
    const sx = (r * ISO_RX * 2) / 128, sy = (r * ISO_RY * 2) / 64;
    const base = this.scene.add.image(p.x, p.y, 'disc').setTint(color).setAlpha(0.22).setScale(sx, sy).setDepth(-5000);
    const grow = this.scene.add.image(p.x, p.y, 'disc').setTint(color).setAlpha(0.35).setScale(0, 0).setDepth(-4999);
    const edge = this.scene.add.image(p.x, p.y, 'ring').setTint(color).setAlpha(0.9).setScale(sx, sy).setDepth(-4998);
    this.scene.tweens.add({ targets: grow, scaleX: sx, scaleY: sy, duration: ms, ease: 'Linear' });
    return () => { base.destroy(); grow.destroy(); edge.destroy(); };
  }

  /** 직선 텔레그래프 (타일 좌표의 a→b, 폭 width 타일) */
  telegraphLine(ax: number, ay: number, bx: number, by: number, width: number, color = 0xff3030) {
    const g = this.scene.add.graphics().setDepth(-4998);
    const dx = bx - ax, dy = by - ay; const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * width / 2, ny = (dx / len) * width / 2;
    const pts = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]].map(([x, y]) => {
      const s = tileToScreen(x, y); return new Phaser.Geom.Point(s.x, s.y);
    });
    g.fillStyle(color, 0.3); g.fillPoints(pts, true);
    g.lineStyle(2, color, 0.9); g.strokePoints(pts, true);
    return () => g.destroy();
  }

  /** 지진 강타 등 지면 균열 */
  crack(tx: number, ty: number, color = 0xd08a3a) {
    const p = tileToScreen(tx, ty);
    const img = this.scene.add.image(p.x, p.y, 'disc').setTint(color).setAlpha(0.7).setScale(0.35, 0.35).setDepth(-4000).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: img, scaleX: 0.6, scaleY: 0.6, alpha: 0, duration: 450, onComplete: () => img.destroy() });
    for (let i = 0; i < 4; i++) {
      const s = this.scene.add.image(p.x + Phaser.Math.Between(-12, 12), p.y, 'shard').setTint(0x6a5a44).setDepth(depthOf(tx, ty, 3));
      this.scene.tweens.add({ targets: s, y: s.y - Phaser.Math.Between(16, 36), duration: 180, yoyo: true, ease: 'Quad.easeOut', onComplete: () => s.destroy() });
    }
  }

  /** 희귀 이상 드랍 빛기둥 (반환된 오브젝트는 아이템이 사라질 때 제거) */
  lightBeam(tx: number, ty: number, color: number) {
    const p = tileToScreen(tx, ty);
    const beam = this.scene.add.image(p.x, p.y + 4, 'beam').setOrigin(0.5, 1).setTint(color).setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(depthOf(tx, ty, 0.5)).setScale(1, 0);
    this.scene.tweens.add({ targets: beam, scaleY: 1, duration: 300, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: beam, alpha: { from: 1, to: 0.55 }, duration: 900, yoyo: true, repeat: -1, delay: 300 });
    const glow = this.scene.add.image(p.x, p.y, 'disc').setTint(color).setAlpha(0.35).setScale(0.5, 0.5).setBlendMode(Phaser.BlendModes.ADD).setDepth(-3000);
    this.scene.tweens.add({ targets: glow, scaleX: 0.7, scaleY: 0.7, alpha: 0.15, duration: 900, yoyo: true, repeat: -1 });
    return [beam, glow];
  }

  /** 화면 흔들림 단계 배율 (설정 단계 → fx.json levels) · 줌 효과 켜기 */
  static shakeScale = 1;
  static zoomEnabled = true;
  private lastShake = { at: -1, k: 0 };
  private lastZoom = -1;
  /** v0.11.0: 기본 세기 35%, 0.12초 쿨다운(더 센 것만 교체), 합산 상한 */
  shake(intensity = 0.004, ms = 90) {
    if (Fx.shakeScale <= 0) return;
    const k = Math.min(FX.maxIntensity, intensity * FX.baseScale * Fx.shakeScale);
    const now = this.scene.time.now / 1000;
    if (now - this.lastShake.at < FX.cooldown && k <= this.lastShake.k) return;
    this.lastShake = { at: now, k };
    this.scene.cameras.main.shake(ms, k, true);
  }

  // ================= 타격감 / 스킬 강화 이펙트 =================

  /** 무기 휘두르기 궤적. angle: 화면 기준 방향(rad) */
  slash(tx: number, ty: number, height: number, angle: number, color = 0xffffff, scale = 1, ms = 170, sweep = 1) {
    const p = tileToScreen(tx, ty);
    const img = this.scene.add.image(p.x, p.y - height, 'slash').setRotation(angle - 0.5 * sweep).setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH - 1).setScale(scale * 0.55).setAlpha(1);
    this.scene.tweens.add({ targets: img, rotation: angle + 0.5 * sweep, scale: scale * 0.9, duration: ms * 0.6, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: img, alpha: 0, duration: ms, delay: ms * 0.35, onComplete: () => img.destroy() });
    return img;
  }

  /** 사방으로 튀는 불꽃 파티클 */
  sparks(tx: number, ty: number, height: number, color = 0xffe0a0, count = 8, power = 1) {
    const p = tileToScreen(tx, ty);
    for (let i = 0; i < count; i++) {
      const s = this.scene.add.image(p.x, p.y - height, 'spark').setTint(color).setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(FX_DEPTH).setScale(Phaser.Math.FloatBetween(0.25, 0.6));
      const a = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const d = Phaser.Math.Between(20, 55) * power;
      this.scene.tweens.add({
        targets: s, x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d * 0.6 + 10, scale: 0, alpha: 0,
        duration: Phaser.Math.Between(220, 380), ease: 'Cubic.easeOut', onComplete: () => s.destroy(),
      });
    }
  }

  /** 화면 전체 섬광 */
  screenFlash(color = 0xffffff, alpha = 0.15, ms = 120) {
    const cam = this.scene.cameras.main;
    const r = this.scene.add.rectangle(0, 0, cam.width * 2, cam.height * 2, color, alpha).setOrigin(0).setScrollFactor(0)
      .setDepth(FX_DEPTH + 100).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: r, alpha: 0, duration: ms, onComplete: () => r.destroy() });
  }

  /** 카메라 줌 펀치 */
  zoomPunch(amount = 0.03, ms = 80) {
    if (!Fx.zoomEnabled) return;
    const now = this.scene.time.now / 1000;
    if (now - this.lastZoom < FX.zoomCooldown) return;
    this.lastZoom = now;
    amount *= FX.zoomScale;
    const cam = this.scene.cameras.main;
    this.scene.tweens.killTweensOf(cam);
    cam.setZoom(VIEW.zoom);
    this.scene.tweens.add({ targets: cam, zoom: VIEW.zoom * (1 + amount), duration: ms, yoyo: true, ease: 'Quad.easeOut', onComplete: () => cam.setZoom(VIEW.zoom) });
  }

  /** 잔상 */
  afterimage(view: ActorView, color = 0x80b0ff, ms = 260) {
    const b = view.body;
    const img = this.scene.add.image(view.root.x + b.x, view.root.y + b.y, b.texture.key, b.frame.name).setOrigin(b.originX, b.originY)
      .setScale(Math.abs(b.scaleX), b.scaleY).setFlipX(b.flipX).setTintFill(color).setAlpha(0.55).setDepth(view.root.depth - 0.5)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: img, alpha: 0, duration: ms, onComplete: () => img.destroy() });
  }

  /** 스킬 이름 외침 */
  callout(tx: number, ty: number, height: number, text: string, color = '#ffffff') {
    const p = tileToScreen(tx, ty);
    const t = this.scene.add.text(p.x, p.y - height - 28, text, {
      fontFamily: '"Malgun Gothic", sans-serif', fontSize: '22px', color, stroke: '#000', strokeThickness: 5, fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(FX_DEPTH + 12).setScale(0.5);
    this.scene.tweens.add({ targets: t, scale: 1.1, duration: 120, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: t.y - 26, alpha: 0, delay: 380, duration: 450, onComplete: () => t.destroy() });
  }

  /** 클릭 지점 표시 */
  groundMarker(tx: number, ty: number, color = 0x9fd0ff) {
    const p = tileToScreen(tx, ty);
    const img = this.scene.add.image(p.x, p.y, 'ring').setTint(color).setDepth(-4000).setScale(0.45, 0.45).setAlpha(0.9);
    this.scene.tweens.add({ targets: img, scaleX: 0.1, scaleY: 0.1, alpha: 0, duration: 320, ease: 'Cubic.easeIn', onComplete: () => img.destroy() });
  }

  /** 먼지 (v0.17.0 색 지정: 바이옴 바닥색) */
  dust(tx: number, ty: number, count = 6, spread = 1, color = 0x8a7a66) {
    const p = tileToScreen(tx, ty);
    for (let i = 0; i < count; i++) {
      const d = this.scene.add.image(p.x, p.y, 'glow').setTint(color).setAlpha(0.55).setScale(0.4).setDepth(depthOf(tx, ty, 2));
      const a = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const r = Phaser.Math.Between(16, 40) * spread;
      this.scene.tweens.add({ targets: d, x: d.x + Math.cos(a) * r, y: d.y + Math.sin(a) * r * 0.5 - 8, scale: 1.1, alpha: 0,
        duration: Phaser.Math.Between(350, 550), ease: 'Cubic.easeOut', onComplete: () => d.destroy() });
    }
  }

  /** 땅에서 솟는 바위 가시 */
  spikes(tx: number, ty: number, count = 3) {
    const p = tileToScreen(tx, ty);
    for (let i = 0; i < count; i++) {
      const s = this.scene.add.image(p.x + Phaser.Math.Between(-16, 16), p.y + Phaser.Math.Between(-6, 6), 'spike').setOrigin(0.5, 1)
        .setDepth(depthOf(tx, ty, 1.5)).setScale(Phaser.Math.FloatBetween(0.7, 1.3), 0).setAngle(Phaser.Math.Between(-15, 15));
      this.scene.tweens.add({ targets: s, scaleY: Phaser.Math.FloatBetween(0.9, 1.5), duration: 90, ease: 'Back.easeOut' });
      this.scene.tweens.add({ targets: s, scaleY: 0, alpha: 0, delay: 450, duration: 250, onComplete: () => s.destroy() });
    }
  }

  /** 돌진 궤적 줄기 */
  streak(tx: number, ty: number, angle: number, color = 0x9fc8ff) {
    const p = tileToScreen(tx, ty);
    const s = this.scene.add.image(p.x, p.y - 30, 'streak').setRotation(angle + Math.PI).setOrigin(0, 0.5).setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH - 2).setScale(1.6, 2);
    this.scene.tweens.add({ targets: s, alpha: 0, scaleY: 0.3, duration: 260, onComplete: () => s.destroy() });
  }

  /** 투사체 꼬리 (짧게 남는 잔상) */
  trail(tx: number, ty: number, rot: number, color = 0xfff4d0) {
    const p = tileToScreen(tx, ty);
    const s = this.scene.add.image(p.x, p.y - 30, 'streak').setRotation(rot + Math.PI).setOrigin(0, 0.5).setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH - 3).setScale(0.7, 0.5).setAlpha(0.7);
    this.scene.tweens.add({ targets: s, alpha: 0, scaleX: 0.2, duration: 160, onComplete: () => s.destroy() });
  }
  /** 투사체 꼬리 (화면 좌표) */
  trailAt(sx: number, sy: number, rot: number, color = 0xfff4d0) {
    const s = this.scene.add.image(sx, sy, 'streak').setRotation(rot + Math.PI).setOrigin(0, 0.5).setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH - 3).setScale(0.7, 0.5).setAlpha(0.7);
    this.scene.tweens.add({ targets: s, alpha: 0, scaleX: 0.2, duration: 160, onComplete: () => s.destroy() });
  }
  /** 총구 섬광. at: v0.17.0 무기 끝(tip) 화면 좌표 — 없으면 플레이어 앞 */
  muzzleFlash(tx: number, ty: number, rot: number, at?: { x: number; y: number } | null) {
    const p = tileToScreen(tx, ty);
    const s = this.scene.add.image(at ? at.x + Math.cos(rot) * 3 : p.x + Math.cos(rot) * 18, at ? at.y + Math.sin(rot) * 3 : p.y - 34 + Math.sin(rot) * 18, 'spark').setTint(0xffd060).setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH - 1).setScale(2.2, 1.2).setRotation(rot);
    this.scene.tweens.add({ targets: s, alpha: 0, scaleX: 0.6, duration: 90, onComplete: () => s.destroy() });
  }
  /** v0.15.0 탄피: 총 옆으로 튀어 바닥에 떨어짐 */
  shellCasing(tx: number, ty: number, rot: number, from?: { x: number; y: number } | null) {
    const p = tileToScreen(tx, ty);
    const side = Math.cos(rot) >= 0 ? -1 : 1;
    const g = this.scene.add.rectangle(from?.x ?? p.x, from?.y ?? p.y - 34, 3, 2, 0xd8b050).setDepth(FX_DEPTH - 2);
    this.scene.tweens.add({ targets: g, x: p.x + side * (14 + Math.random() * 8), duration: 320, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: g, y: (from?.y ?? p.y - 34) - 14, duration: 120, ease: 'Quad.easeOut', yoyo: false, onComplete: () => {
      this.scene.tweens.add({ targets: g, y: p.y - 2 + Math.random() * 4, angle: 200, duration: 200, ease: 'Bounce.easeOut', onComplete: () => {
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 900, duration: 400, onComplete: () => g.destroy() });
      } });
    } });
  }
  /** 총탄이 박힌 자국 (잠깐 남았다 사라짐) */
  stuckArrow(tx: number, ty: number, height: number, rot: number) {
    const p = tileToScreen(tx, ty);
    const s = this.scene.add.image(p.x + (Math.random() - 0.5) * 10, p.y - height * (0.35 + Math.random() * 0.3), 'arrow')
      .setRotation(rot).setScale(0.8).setDepth(depthOf(tx, ty, 0.6));
    this.scene.tweens.add({ targets: s, alpha: 0, delay: 500, duration: 300, onComplete: () => s.destroy() });
  }

  /** 두 타일 지점 사이의 빛줄기 (빛의 창, 관통 총탄 등) */
  beam(ax: number, ay: number, bx: number, by: number, color = 0xfff0a0, width = 6, ms = 220, height = 30) {
    const a = tileToScreen(ax, ay), b = tileToScreen(bx, by);
    const g = this.scene.add.graphics().setDepth(FX_DEPTH - 2).setBlendMode(Phaser.BlendModes.ADD);
    g.lineStyle(width * 2.2, color, 0.35).lineBetween(a.x, a.y - height, b.x, b.y - height);
    g.lineStyle(width, color, 1).lineBetween(a.x, a.y - height, b.x, b.y - height);
    g.lineStyle(Math.max(1, width / 3), 0xffffff, 1).lineBetween(a.x, a.y - height, b.x, b.y - height);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: ms, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
  }
}
