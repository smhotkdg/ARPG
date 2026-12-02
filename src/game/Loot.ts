// 바닥 아이템: 드랍 연출, 등급색 라벨, Alt 전체 표시, 줍기
import Phaser from 'phaser';
import { depthOf, tileToScreen, type Vec } from '../core/iso';
import { itemColorKey, itemDisplayName, type Drop } from '../core/items';
import { rng } from '../core/rng';
import { DROPTABLES } from '../core/data';
import { RARITY_COLORS, RARITY_CSS } from '../view/textures';
import { ensureIconTexture } from '../view/icons';
import { FX_DEPTH } from '../view/fx';
import { playSfx } from '../audio/sfx';
import type { World } from './World';

export interface GroundItem {
  id: number; x: number; y: number; drop: Drop;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  extras: Phaser.GameObjects.GameObject[];
  notable: boolean;
  landed: boolean;
}

let gid = 1;
const LABEL_DEPTH = FX_DEPTH - 10;

export class LootManager {
  items: GroundItem[] = [];
  altHeld = false;
  private hovered: GroundItem | null = null;
  private dirty = true;

  constructor(private scene: Phaser.Scene, private w: World) {
    const kb = scene.input.keyboard!;
    kb.on('keydown-ALT', (e: KeyboardEvent) => { e.preventDefault?.(); if (!this.altHeld) { this.altHeld = true; this.dirty = true; } });
    kb.on('keyup-ALT', () => { this.altHeld = false; this.dirty = true; });
    window.addEventListener('blur', this.onBlur);
  }
  private onBlur = () => { this.altHeld = false; this.dirty = true; };

  /** 드랍 목록을 (x,y) 주변에 흩뿌린다 */
  spawnDrops(x: number, y: number, drops: Drop[]) {
    drops.forEach((d, i) => {
      const spot = this.findSpot(x, y, i);
      this.spawn(d, spot, { x, y });
    });
  }

  private findSpot(x: number, y: number, i: number): Vec {
    for (let tries = 0; tries < 20; tries++) {
      const a = rng.range(0, Math.PI * 2); const r = i === 0 && tries === 0 ? 0.2 : rng.range(0.5, 1.4 + i * 0.12);
      const p = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
      if (this.w.map.walkableR(p.x, p.y, 0.2)) return p;
    }
    return { x, y };
  }

  spawn(drop: Drop, at: Vec, from?: Vec) {
    const scene = this.scene;
    let tex: string; let text: string; let color: string; let notable = true; let colorKey: keyof typeof RARITY_COLORS | null = null;
    if (drop.type === 'consumable') {
      tex = ensureIconTexture(scene, drop.item); colorKey = 'consumable';
      text = itemDisplayName(drop.item); color = RARITY_CSS.consumable;
      return this.finishSpawn(drop, at, from, tex, text, color, true, colorKey, 0.55);
    }
    if (drop.type === 'crystal') return this.finishSpawn(drop, at, from, 'shard', `심층 결정 ×${drop.amount}`, '#c8a0ff', true, null, 1.6);
    switch (drop.type) {
      case 'item': case 'rune': {
        tex = ensureIconTexture(scene, drop.item);
        colorKey = itemColorKey(drop.item);
        text = itemDisplayName(drop.item);
        if (drop.type === 'item' && drop.item.sockets > 0) text += ` [${drop.item.sockets}소켓]`;
        color = RARITY_CSS[colorKey];
        notable = colorKey !== 'normal';
        break;
      }
      case 'gold': tex = 'gold'; text = `${drop.amount} 골드`; color = '#e8d070'; notable = true; break;
      case 'globe': tex = 'globe'; text = ''; color = '#ff6060'; notable = false; break;
      default: tex = 'fragment'; text = '고문서 조각'; color = '#e0c890'; notable = true;
    }
    return this.finishSpawn(drop, at, from, tex, text, color, notable, colorKey, drop.type === 'item' ? 0.5 : drop.type === 'rune' ? 0.7 : 1, drop.type === 'item' ? -0.9 : 0);
  }

  private finishSpawn(drop: Drop, at: Vec, from: Vec | undefined, tex: string, text: string, color: string, notable: boolean,
    colorKey: keyof typeof RARITY_COLORS | null, scale = 1, rot = 0) {
    const scene = this.scene;
    const p = tileToScreen(at.x, at.y);
    const sprite = scene.add.image(p.x, p.y, tex).setDepth(depthOf(at.x, at.y, 0.2));
    sprite.setScale(scale).setRotation(rot);
    if (drop.type === 'crystal') sprite.setTint(0xb080ff);
    const isRune = drop.type === 'rune';
    const label = scene.add.text(p.x, p.y - 22, text, {
      fontFamily: '"Malgun Gothic", sans-serif', fontSize: '13px', color,
      backgroundColor: 'rgba(0,0,0,0.78)', padding: { x: 5, y: 2 },
    }).setOrigin(0.5, 1).setDepth(LABEL_DEPTH);
    if (isRune) label.setShadow(0, 0, '#ff8c1a', 8, true, true);
    const gi: GroundItem = { id: gid++, x: at.x, y: at.y, drop, sprite, label, extras: [], notable, landed: false };
    label.setVisible(false);
    // 튀어나오는 연출
    if (from) {
      const fp = tileToScreen(from.x, from.y);
      sprite.setPosition(fp.x, fp.y);
      scene.tweens.add({ targets: sprite, x: p.x, duration: 380, ease: 'Linear' });
      scene.tweens.add({ targets: sprite, y: { from: fp.y, to: Math.min(fp.y, p.y) - 40 }, duration: 190, ease: 'Quad.easeOut',
        onComplete: () => scene.tweens.add({ targets: sprite, y: p.y, duration: 190, ease: 'Quad.easeIn', onComplete: () => this.land(gi, colorKey) }) });
      scene.tweens.add({ targets: sprite, angle: sprite.angle + 360, duration: 380 });
    } else this.land(gi, colorKey);
    this.items.push(gi);
    this.dirty = true;
    return gi;
  }

  private land(gi: GroundItem, colorKey: keyof typeof RARITY_COLORS | null) {
    gi.landed = true;
    this.dirty = true;
    const d = gi.drop;
    if (d.type === 'gold') { playSfx('gold'); return; }
    if (d.type === 'crystal') { gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, 0xb080ff)); playSfx('dropRare'); return; }
    if (d.type === 'consumable' && d.item.cid === 'sealed_chest') { gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, 0x9a70ff)); playSfx('dropRare'); this.w.fx.shake(0.002, 80); return; }
    if (d.type === 'globe') {
      gi.extras.push(this.scene.add.image(gi.sprite.x, gi.sprite.y, 'glow').setTint(0xff3030).setBlendMode(Phaser.BlendModes.ADD).setDepth(gi.sprite.depth - 0.1).setScale(0.8));
      this.scene.tweens.add({ targets: gi.sprite, y: gi.sprite.y - 6, duration: 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      return;
    }
    playSfx('drop');
    // 희귀 등급 이상 + 룬 → 빛기둥
    if (colorKey && ['rare', 'unique', 'rune', 'runeword'].includes(colorKey)) {
      gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, RARITY_COLORS[colorKey]));
      playSfx(colorKey === 'unique' ? 'dropUnique' : colorKey === 'rune' ? 'dropRune' : 'dropRare');
      this.w.fx.shake(0.002, 80);
    }
    if (d.type === 'fragment') gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, 0xe0c890));
  }

  remove(gi: GroundItem) {
    gi.sprite.destroy(); gi.label.destroy(); gi.extras.forEach((e) => e.destroy());
    this.items = this.items.filter((x) => x !== gi);
    if (this.hovered === gi) this.hovered = null;
    this.dirty = true;
  }

  /** 화면 좌표 아래의 바닥 아이템 (라벨 우선) */
  itemAtScreen(sx: number, sy: number): GroundItem | null {
    for (const gi of this.items) {
      if (gi.drop.type === 'globe' || gi.drop.type === 'crystal') continue;
      if (gi.label.visible && gi.label.getBounds().contains(sx, sy)) return gi;
    }
    let best: GroundItem | null = null, bd = 18 * 18;
    for (const gi of this.items) {
      if (gi.drop.type === 'globe') continue;
      const dx = gi.sprite.x - sx, dy = gi.sprite.y - sy; const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = gi; }
    }
    return best;
  }

  setHovered(gi: GroundItem | null) {
    if (gi === this.hovered) return;
    if (this.hovered) this.hovered.label.setBackgroundColor('rgba(0,0,0,0.78)');
    this.hovered = gi;
    if (gi) gi.label.setBackgroundColor('rgba(60,50,90,0.92)');
    this.dirty = true;
  }

  update() {
    // 골드 자동 줍기
    const p = this.w.player;
    for (const gi of [...this.items]) {
      if (gi.drop.type === 'globe' && gi.landed && Math.hypot(gi.x - p.x, gi.y - p.y) < 1.1 && !p.dead) {
        const heal = Math.round(p.maxHp * DROPTABLES.healthGlobe.healPct / 100);
        this.w.healPlayer(heal);
        this.w.fx.floatingText(p.x, p.y, p.view.height, `+${heal}`, '#60ff60', 16);
        this.w.fx.ring(p.x, p.y, 1, 0xff4040, 300, true);
        playSfx('pickup');
        this.remove(gi);
        continue;
      }
      if (gi.drop.type === 'crystal' && gi.landed && Math.hypot(gi.x - p.x, gi.y - p.y) < 1.0) {
        this.w.emit('crystalPicked', gi.drop.amount);
        this.w.fx.floatingText(gi.x, gi.y, 14, `+${gi.drop.amount} 심층 결정`, '#c8a0ff', 14);
        playSfx('pickup');
        this.remove(gi);
        continue;
      }
      if (gi.drop.type === 'gold' && gi.landed && Math.hypot(gi.x - p.x, gi.y - p.y) < 1.0) {
        this.w.emit('goldPicked', gi.drop.amount);
        this.w.fx.floatingText(gi.x, gi.y, 10, `+${gi.drop.amount}`, '#e8d070', 13);
        this.remove(gi);
      }
    }
    if (this.dirty) this.layoutLabels();
  }

  /** 라벨 표시 여부 + 겹치지 않게 위로 쌓기 */
  private layoutLabels() {
    this.dirty = false;
    const placed: Phaser.Geom.Rectangle[] = [];
    const sorted = [...this.items].sort((a, b) => b.sprite.y - a.sprite.y);
    for (const gi of sorted) {
      const show = gi.drop.type !== 'globe' && gi.landed && (this.altHeld || gi.notable || gi === this.hovered);
      gi.label.setVisible(show);
      if (!show) continue;
      const p = tileToScreen(gi.x, gi.y);
      let y = p.y - 12;
      const w = gi.label.width, h = gi.label.height;
      let rect = new Phaser.Geom.Rectangle(p.x - w / 2, y - h, w, h);
      for (let guard = 0; guard < 30 && placed.some((r) => Phaser.Geom.Rectangle.Overlaps(r, rect)); guard++) {
        y -= h + 1;
        rect = new Phaser.Geom.Rectangle(p.x - w / 2, y - h, w, h);
      }
      placed.push(rect);
      gi.label.setPosition(p.x, y);
    }
  }

  destroy() {
    window.removeEventListener('blur', this.onBlur);
    for (const gi of [...this.items]) this.remove(gi);
  }
}
