// 손맛 연출: 피해 숫자, 파편, 광역 링, 빛기둥, 텔레그래프 등.
import Phaser from 'phaser';
import { depthOf, TILE_H, TILE_W, tileToScreen } from '../core/iso';

const ISO_RX = (TILE_W / 2) * Math.SQRT2; // 타일 반경 1 → 화면 가로 반지름
const ISO_RY = (TILE_H / 2) * Math.SQRT2;
export const FX_DEPTH = 1e7;

export class Fx {
  constructor(private scene: Phaser.Scene) {}

  damageNumber(tx: number, ty: number, height: number, amount: number, opts: { crit?: boolean; color?: string; player?: boolean } = {}) {
    const p = tileToScreen(tx, ty);
    const crit = !!opts.crit;
    const color = opts.color ?? (opts.player ? '#ff4040' : crit ? '#ffe14a' : '#ffffff');
    const t = this.scene.add.text(p.x + Phaser.Math.Between(-10, 10), p.y - height - 6, `${Math.round(amount)}${crit ? '!' : ''}`, {
      fontFamily: 'Impact, "Arial Black", sans-serif', fontSize: crit ? '30px' : '18px', color,
      stroke: '#000000', strokeThickness: crit ? 5 : 3,
    }).setOrigin(0.5).setDepth(FX_DEPTH + 10);
    if (crit) {
      t.setScale(0.4);
      this.scene.tweens.add({ targets: t, scale: 1.25, duration: 110, ease: 'Back.easeOut', yoyo: false });
    }
    this.scene.tweens.add({
      targets: t, y: t.y - (crit ? 52 : 38), x: t.x + Phaser.Math.Between(-14, 14), alpha: { from: 1, to: 0 },
      duration: crit ? 900 : 700, ease: 'Cubic.easeOut', delay: crit ? 120 : 0, onComplete: () => t.destroy(),
    });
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

  shake(intensity = 0.004, ms = 90) { this.scene.cameras.main.shake(ms, intensity); }
}
