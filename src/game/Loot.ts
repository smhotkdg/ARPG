// 바닥 아이템: 드랍 연출, 등급색 라벨, Alt 전체 표시, 줍기
import { inAvoid } from '../core/portals';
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
import { CONTROLS, PICK_RANK, autoPickKinds, type PickCandidate } from '../core/controls';
import { profile } from './profile';
import { buildLinks } from '../core/itemSkills';
import { mainSkillOf } from '../core/weapons';
import { run } from './RunState';
import { skillGlyph } from '../ui/Hud';
import { LABELS, layoutLabels, spreadDrops, type LabelInput, type LayoutResult } from '../core/labelLayout';

export interface GroundItem {
  id: number; x: number; y: number; drop: Drop;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  extras: Phaser.GameObjects.GameObject[];
  notable: boolean;
  landed: boolean;
  /** 자동 줍기 실패(가방 가득) 후 플레이어가 벗어날 때까지 다시 시도하지 않음 */
  autoBlocked?: boolean;
}

let gid = 1;
const LABEL_DEPTH = FX_DEPTH - 10;

export class LootManager {
  items: GroundItem[] = [];
  altHeld = false;
  /** 자동 줍기 처리기 (석판·해독 노트). GameScene.tryPickup */
  onAutoPickup: ((gi: GroundItem) => boolean) | null = null;
  /** v0.12.0 구급 상자를 벨트에 보관 (true면 보관됨 → 즉시 회복 안 함) */
  onGlobe: (() => boolean) | null = null;
  private hovered: GroundItem | null = null;
  private alwaysLabels = false;
  private dirty = true;
  // ---- v0.13.0 라벨 시스템: hover는 강조만, 배치는 정해진 때만 ----
  /** 근처 공개 중인 더미 id */
  revealed: number | null = null;
  private hideT = 0;
  private layoutCam = { x: Number.NaN, y: Number.NaN };
  layout: LayoutResult = { piles: [], labels: [], collapsed: [] };
  private pileOf = new Map<number, number>();
  private collapsedTexts = new Map<number, Phaser.GameObjects.Text>();
  private lines!: Phaser.GameObjects.Graphics;
  private cursor = { x: -1e9, y: -1e9 };
  /** 검증용: 배치 횟수 */
  layoutCount = 0;

  constructor(private scene: Phaser.Scene, private w: World) {
    const kb = scene.input.keyboard!;
    kb.on('keydown-ALT', (e: KeyboardEvent) => { e.preventDefault?.(); if (!this.altHeld) { this.altHeld = true; this.dirty = true; } });
    kb.on('keyup-ALT', () => { this.altHeld = false; this.dirty = true; });
    window.addEventListener('blur', this.onBlur);
    this.lines = scene.add.graphics().setDepth(LABEL_DEPTH - 1);
  }
  private onBlur = () => { this.altHeld = false; this.dirty = true; };

  /** 드랍 목록을 (x,y) 주변에 흩뿌린다. avoid: v0.17.0 금지 영역(보스방 포탈 자리) */
  spawnDrops(x: number, y: number, drops: Drop[], avoid: { x: number; y: number; r: number }[] = []) {
    // v0.13.0 나선형 분산: 서로·기존 아이템과 최소 0.45타일 (벽 밖으로 안 나감)
    const spots = spreadDrops(x, y, drops.length, this.items.map((g) => ({ x: g.x, y: g.y })), (px, py) => this.w.map.walkableR(px, py, 0.2) && !inAvoid(px, py, avoid));
    drops.forEach((d, i) => this.spawn(d, spots[i], { x, y }));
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
    if (drop.type === 'crystal') return this.finishSpawn(drop, at, from, 'shard', `심연 파편 ×${drop.amount}`, '#c8a0ff', true, null, 1.6);
    switch (drop.type) {
      case 'item': case 'rune': {
        tex = ensureIconTexture(scene, drop.item);
        colorKey = itemColorKey(drop.item);
        text = itemDisplayName(drop.item);
        if (drop.type === 'item' && drop.item.sockets > 0) text += ` ${'●'.repeat(drop.item.socketed.length)}${'○'.repeat(drop.item.sockets - drop.item.socketed.length)}`;
        // v0.12.0 지금 빌드(주력·보유 스킬)와 연결되는 옵션: ★ + 스킬 글리프 / 미감정 레어: ?
        if (drop.type === 'item' && drop.item.unid) text = `? ${text}`;
        else if (drop.type === 'item') { const bl = buildLinks(drop.item, { main: mainSkillOf(run.equipment), skills: run.skills }); if (bl.length) text = `★${skillGlyph(bl[0].skill)} ${text}`; }
        color = RARITY_CSS[colorKey];
        // v0.13.0 항상 보이는 것: 희귀 이상·석판 (일반·마법·각인 홈 일반 장비는 Alt·항상 표시·근처 공개)
        notable = ['rare', 'unique', 'runeword', 'rune'].includes(colorKey);
        break;
      }
      case 'gold': tex = 'gold'; text = `${drop.amount} 골드`; color = '#e8d070'; notable = true; break;
      case 'globe': tex = 'globe'; text = ''; color = '#ff6060'; notable = false; break;
      default: tex = 'fragment'; text = '해독 노트'; color = '#e0c890'; notable = true;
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
    // 희귀 등급 이상 + 석판 → 빛기둥
    if (colorKey && ['rare', 'unique', 'rune', 'runeword'].includes(colorKey)) {
      gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, RARITY_COLORS[colorKey]));
      playSfx(colorKey === 'unique' ? 'dropUnique' : colorKey === 'rune' ? 'dropRune' : 'dropRare');
      this.w.fx.shake(0.002, 80);
    }
    if (d.type === 'fragment') gi.extras.push(...this.w.fx.lightBeam(gi.x, gi.y, 0xe0c890));
  }

  remove(gi: GroundItem) {
    this.scene.tweens.killTweensOf(gi.label); this.scene.tweens.killTweensOf(gi.sprite);
    gi.sprite.destroy(); gi.label.destroy(); gi.extras.forEach((e) => e.destroy());
    this.items = this.items.filter((x) => x !== gi);
    if (this.hovered === gi) this.hovered = null;
    this.dirty = true;
  }

  /**
   * 화면 좌표 아래의 바닥 아이템.
   * mode 'label': 보이는 라벨만 (라벨 사각형 + 상하 labelPadY) / 'sprite': 라벨이 숨겨진 아이템의 스프라이트 (반경 spritePickRadius)
   */
  itemAtScreen(sx: number, sy: number, mode: 'label' | 'sprite' | 'any' = 'any'): GroundItem | null {
    const pad = LABELS.clickPadY;
    if (mode !== 'sprite') {
      for (const gi of this.items) {
        if (gi.drop.type === 'globe' || gi.drop.type === 'crystal' || !gi.label.visible) continue;
        const b = gi.label.getBounds();
        if (sx >= b.x && sx <= b.right && sy >= b.y - pad && sy <= b.bottom + pad) return gi;
      }
      if (mode === 'label') return null;
    }
    const R = CONTROLS.spritePickRadius;
    let best: GroundItem | null = null, bd = R * R;
    for (const gi of this.items) {
      if (gi.drop.type === 'globe' || gi.drop.type === 'crystal') continue;
      if (mode === 'sprite' && gi.label.visible) continue;
      const dx = gi.sprite.x - sx, dy = gi.sprite.y - sy; const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = gi; }
    }
    return best;
  }

  /** 줍기 우선순위 계산용 요약 */
  candidate(gi: GroundItem): PickCandidate {
    const d = gi.drop;
    const kind = d.type === 'item' ? 'item' : d.type;
    const rank = d.type === 'item' || d.type === 'rune' || d.type === 'consumable' ? PICK_RANK[itemColorKey(d.item)] ?? 1 : PICK_RANK[d.type] ?? 0;
    return { id: gi.id, x: gi.x, y: gi.y, kind, rank };
  }
  byId(id: number) { return this.items.find((g) => g.id === id) ?? null; }

  /** hover = 강조만 (라벨을 보이거나 숨기거나 옮기지 않는다) */
  setHovered(gi: GroundItem | null) {
    if (gi === this.hovered) return;
    if (this.hovered && this.hovered.label.active) this.hovered.label.setBackgroundColor('rgba(0,0,0,0.78)');
    this.hovered = gi;
    if (gi) gi.label.setBackgroundColor('rgba(70,58,110,0.95)');
  }
  /** 커서 위치 (월드 px) — 근처 공개 판정용 */
  setCursor(x: number, y: number) { this.cursor = { x, y }; }
  /** 가방이 가득 찼을 때: 라벨이 붉게 한 번 흔들림 */
  rejectFlash(gi: GroundItem) {
    const l = gi.label; if (!l.active) return;
    l.setBackgroundColor('rgba(140,20,20,0.92)');
    const x0 = l.x;
    this.scene.tweens.add({ targets: l, x: { from: x0 - 4, to: x0 + 4 }, duration: 50, yoyo: true, repeat: 2, onComplete: () => { if (!l.active) return; l.x = x0; l.setBackgroundColor(gi === this.hovered ? 'rgba(70,58,110,0.95)' : 'rgba(0,0,0,0.78)'); } });
  }
  /** 접힌 더미 라벨 아래의 더미 */
  pileAtScreen(sx: number, sy: number): { id: number; x: number; y: number } | null {
    const pad = LABELS.clickPadY;
    for (const c of this.layout.collapsed) if (sx >= c.x && sx <= c.x + c.w && sy >= c.y - pad && sy <= c.y + c.h + pad) {
      const pile = this.layout.piles.find((p) => p.id === c.id)!;
      return { id: c.id, x: pile.cx, y: pile.cy };
    }
    return null;
  }
  pileMembers(id: number) { return this.layout.piles.find((p) => p.id === id)?.members ?? []; }

  update(dt = 1 / 60) {
    // 골드 자동 줍기
    const p = this.w.player;
    for (const gi of [...this.items]) {
      if (gi.drop.type === 'globe' && gi.landed && Math.hypot(gi.x - p.x, gi.y - p.y) < 1.1 && !p.dead) {
        if (this.onGlobe?.()) { playSfx('pickup'); this.remove(gi); continue; }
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
        this.w.fx.floatingText(gi.x, gi.y, 14, `+${gi.drop.amount} 심연 파편`, '#c8a0ff', 14);
        playSfx('pickup');
        this.remove(gi);
        continue;
      }
      // 자동 줍기 (설정): 석판 · 해독 노트
      if (gi.landed && !p.dead && this.onAutoPickup && autoPickKinds(profile.settings.autoPickup).includes(this.candidate(gi).kind)) {
        const d = Math.hypot(gi.x - p.x, gi.y - p.y);
        if (gi.autoBlocked) { if (d > 1.6) gi.autoBlocked = false; }
        else if (d < CONTROLS.autoPickupRadius) { if (!this.onAutoPickup(gi)) gi.autoBlocked = true; continue; }
      }
      if (gi.drop.type === 'gold' && gi.landed && Math.hypot(gi.x - p.x, gi.y - p.y) < 1.0) {
        this.w.emit('goldPicked', gi.drop.amount);
        this.w.fx.floatingText(gi.x, gi.y, 10, `+${gi.drop.amount}`, '#e8d070', 13);
        this.remove(gi);
      }
    }
    if (this.alwaysLabels !== profile.settings.alwaysLabels) { this.alwaysLabels = profile.settings.alwaysLabels; this.dirty = true; }
    this.updateReveal(dt);
    const v = this.scene.cameras.main.worldView;
    if (!(Math.hypot(v.x - this.layoutCam.x, v.y - this.layoutCam.y) < LABELS.relayoutCameraPx)) this.dirty = true;
    if (this.dirty) this.relayout();
  }

  /** 근처 공개: 커서가 아이템 스프라이트 revealRadius 안 → 그 더미 공개. 라벨 영역 + 여백 밖으로 hideDelay 이상 → 숨김 */
  private updateReveal(dt: number) {
    const R = LABELS.revealRadius; const c = this.cursor;
    let near: GroundItem | null = null; let bd = R * R;
    for (const gi of this.items) {
      if (!gi.landed || gi.drop.type === 'globe' || gi.drop.type === 'crystal') continue;
      const dx = gi.sprite.x - c.x, dy = gi.sprite.y - c.y; const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; near = gi; }
    }
    const pile = near ? this.pileOf.get(near.id) ?? null : null;
    if (pile !== null && pile !== this.revealed) { this.revealed = pile; this.hideT = 0; this.dirty = true; return; }
    if (this.revealed === null) return;
    if (pile === this.revealed) { this.hideT = 0; return; }
    // 공개된 더미의 라벨 영역 + 여백 안이면 유지
    const pad = LABELS.hidePad;
    const inside = this.layout.labels.some((l) => l.pile === this.revealed && c.x >= l.x - pad && c.x <= l.x + l.w + pad && c.y >= l.y - pad && c.y <= l.y + l.h + pad);
    if (inside) { this.hideT = 0; return; }
    this.hideT += dt;
    if (this.hideT >= LABELS.hideDelay) { this.revealed = null; this.hideT = 0; this.dirty = true; }
  }

  /** 배치 (정해진 때만): 아이템 추가·제거·착지, Alt/항상 표시, 근처 공개 전환, 카메라 이동 */
  private relayout() {
    this.dirty = false; this.layoutCount++;
    const cam = this.scene.cameras.main; const v = cam.worldView;
    this.layoutCam = { x: v.x, y: v.y };
    const inputs: LabelInput[] = [];
    for (const gi of this.items) {
      if (!gi.landed || gi.drop.type === 'globe' || !gi.label.text) continue;
      const p = tileToScreen(gi.x, gi.y);
      inputs.push({ id: gi.id, tx: gi.x, ty: gi.y, sx: p.x, sy: p.y, w: gi.label.width, h: gi.label.height, rank: this.candidate(gi).rank, notable: gi.notable });
    }
    const res = layoutLabels(inputs, { showAll: this.altHeld || this.alwaysLabels, revealed: this.revealed, collapsedSize: { w: 150, h: 19 }, viewport: { x: v.x, y: v.y, w: v.width, h: v.height } });
    this.layout = res;
    this.pileOf = new Map(res.piles.flatMap((p) => p.members.map((m) => [m, p.id] as [number, number])));
    if (this.revealed !== null && !res.piles.some((p) => p.id === this.revealed)) this.revealed = null;
    const pos = new Map(res.labels.map((l) => [l.id, l]));
    for (const gi of this.items) {
      const l = pos.get(gi.id);
      gi.label.setVisible(!!l);
      if (l) gi.label.setPosition(l.x + l.w / 2, l.y + l.h);   // 원점 (0.5, 1)
    }
    // 접힌 더미 라벨
    const keep = new Set(res.collapsed.map((c) => c.id));
    for (const [id, t] of this.collapsedTexts) if (!keep.has(id)) { t.destroy(); this.collapsedTexts.delete(id); }
    for (const c of res.collapsed) {
      let t = this.collapsedTexts.get(c.id);
      const text = `유물 더미 · ${c.count}개${c.notable ? ` (희귀 ${c.notable})` : ''} ▾`;
      if (!t) { t = this.scene.add.text(0, 0, text, { fontFamily: '"Malgun Gothic", sans-serif', fontSize: '13px', color: '#e8d8b0', backgroundColor: 'rgba(30,22,12,0.9)', padding: { x: 6, y: 2 } }).setOrigin(0, 0).setDepth(LABEL_DEPTH); this.collapsedTexts.set(c.id, t); }
      t.setText(text).setPosition(c.x, c.y);
    }
    // 연결선 (라벨 → 아이템)
    const g = this.lines; g.clear(); g.lineStyle(1, 0xd8c8a0, 0.45);
    for (const l of [...res.labels, ...res.collapsed]) {
      const fx = l.x + l.w / 2, fy = l.y + l.h;
      if (Math.hypot(fx - l.anchorX, fy - l.anchorY) > 16) g.lineBetween(fx, fy, l.anchorX, l.anchorY - 4);
    }
  }

  destroy() {
    for (const t of this.collapsedTexts.values()) t.destroy();
    this.collapsedTexts.clear(); this.lines.destroy();
    window.removeEventListener('blur', this.onBlur);
    for (const gi of [...this.items]) this.remove(gi);
  }
}
