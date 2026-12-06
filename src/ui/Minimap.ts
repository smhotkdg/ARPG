// v0.10.0 미니맵(오른쪽 위) + 큰 지도(M). 화면과 같은 마름모 방향으로 그린다.
// 맵 타일은 밝혀질 때 한 번만 오프스크린 캔버스에 그리고, 매 갱신마다 그 캔버스 + 아이콘만 다시 그린다.
import cfg from '../data/minimap.json';
import type { GameMap } from '../core/mapgen';
import type { Vec } from '../core/iso';
import { el, uiRoot } from './dom';
import { uiStack } from './UiStack';

export type MinimapIconKind = 'exit' | 'bossDoor' | 'sealed' | 'rope' | 'rift' | 'item' | 'unique' | 'elite' | 'boss' | 'rare' | 'dig';
export interface MinimapIcon { kind: MinimapIconKind; x: number; y: number }
export const MINIMAP = cfg;

const ICON_STYLE: Record<MinimapIconKind, { color: string; r: number; shape: 'dot' | 'diamond' | 'tri' | 'up' | 'ring' | 'square' }> = {
  exit: { color: '#7fc0ff', r: 5, shape: 'tri' },
  bossDoor: { color: '#c080ff', r: 6, shape: 'tri' },
  sealed: { color: '#9fe6ff', r: 5, shape: 'ring' },
  rope: { color: '#ffc070', r: 6, shape: 'up' },        // v0.17.0 탈출 밧줄(지상으로): 따뜻한 색 위 삼각형
  rift: { color: '#b070ff', r: 5.5, shape: 'diamond' }, // v0.17.0 심연의 균열(더 깊이): 보라 마름모
  item: { color: '#ffe14a', r: 2.6, shape: 'square' },
  unique: { color: '#ff9a2a', r: 3, shape: 'square' },
  elite: { color: '#ff6a3a', r: 3.2, shape: 'dot' },
  boss: { color: '#d060ff', r: 5.5, shape: 'dot' },
  rare: { color: '#ffd860', r: 4, shape: 'diamond' },
  dig: { color: '#c89a5a', r: 4, shape: 'ring' },     // v0.18.0 드러난 발굴 흔적: 흙색 고리
};

export class Minimap {
  readonly root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private known: HTMLCanvasElement;
  private kctx: CanvasRenderingContext2D;
  private big: HTMLDivElement | null = null;
  private bigCanvas: HTMLCanvasElement | null = null;
  private zoomIdx: number;
  private readonly S = cfg.tilePx;
  private readonly offX: number;
  /** 검증용: 마지막으로 그린 아이콘 (지도 캔버스 좌표) */
  lastIcons: { kind: string; px: number; py: number }[] = [];

  constructor(private map: GameMap, private revealed: Uint8Array, private colors: { floor: string; wall: string; accent: string }, size: 's' | 'm' | 'l', private visible: boolean) {
    this.offX = map.height * this.S;
    this.known = document.createElement('canvas');
    this.known.width = (map.width + map.height) * this.S;
    this.known.height = ((map.width + map.height) * this.S) / 2 + this.S;
    this.kctx = this.known.getContext('2d')!;
    this.zoomIdx = cfg.zoomSteps.indexOf(cfg.defaultZoom);
    this.root = el('div', 'minimap', uiRoot());
    this.root.style.borderColor = colors.accent;
    this.canvas = el('canvas', '', this.root);
    this.setSize(size);
    this.setVisible(visible);
    this.root.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomIdx = Math.max(0, Math.min(cfg.zoomSteps.length - 1, this.zoomIdx + (e.deltaY < 0 ? 1 : -1)));
    }, { passive: false });
    // 이미 밝혀진 곳(같은 층 재진입)은 다시 그린다
    for (let i = 0; i < revealed.length; i++) if (revealed[i]) this.drawTile(i % map.width, (i / map.width) | 0);
  }

  get zoom() { return cfg.zoomSteps[this.zoomIdx]; }
  setSize(size: 's' | 'm' | 'l') {
    const px = cfg.sizes[size];
    this.canvas.width = px; this.canvas.height = px;
    this.root.style.width = `${px}px`; this.root.style.height = `${px}px`;
  }
  setVisible(v: boolean) { this.visible = v; this.root.style.display = v ? 'block' : 'none'; }

  /** 타일 → 지도 캔버스 좌표 (마름모, 화면과 같은 방향) */
  proj(tx: number, ty: number) { return { x: (tx - ty) * this.S + this.offX, y: ((tx + ty) * this.S) / 2 + this.S / 2 }; }

  private drawTile(x: number, y: number) {
    const floor = this.map.isFloor(x, y);
    const c = this.proj(x, y); const S = this.S; const k = this.kctx;
    k.fillStyle = floor ? this.colors.floor : this.colors.wall;
    k.beginPath(); k.moveTo(c.x, c.y - S / 2); k.lineTo(c.x + S, c.y); k.lineTo(c.x, c.y + S / 2); k.lineTo(c.x - S, c.y); k.closePath(); k.fill();
  }

  /** 플레이어 주변 revealRadius 안을 밝힌다 (벽은 바닥에 닿은 것만) */
  reveal(p: Vec) {
    const R = cfg.revealRadius; const m = this.map;
    const cx = Math.round(p.x), cy = Math.round(p.y);
    for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
      if (!m.inBounds(x, y) || (x - p.x) ** 2 + (y - p.y) ** 2 > R * R) continue;
      const i = y * m.width + x;
      if (this.revealed[i]) continue;
      if (!m.isFloor(x, y)) {
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) for (let dx = -1; dx <= 1; dx++) if (m.isFloor(x + dx, y + dy)) { touches = true; break; }
        if (!touches) continue;
      }
      this.revealed[i] = 1;
      this.drawTile(x, y);
    }
  }
  isRevealed(x: number, y: number) { const m = this.map; const rx = Math.round(x), ry = Math.round(y); return m.inBounds(rx, ry) && this.revealed[ry * m.width + rx] === 1; }

  private drawIcon(ctx: CanvasRenderingContext2D, ic: MinimapIcon, scale: number) {
    const st = ICON_STYLE[ic.kind]; const c = this.proj(ic.x, ic.y); const r = st.r / Math.sqrt(scale);
    ctx.fillStyle = st.color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    if (st.shape === 'dot') ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    else if (st.shape === 'square') ctx.rect(c.x - r, c.y - r, r * 2, r * 2);
    else if (st.shape === 'diamond') { ctx.moveTo(c.x, c.y - r * 1.3); ctx.lineTo(c.x + r, c.y); ctx.lineTo(c.x, c.y + r * 1.3); ctx.lineTo(c.x - r, c.y); ctx.closePath(); }
    else if (st.shape === 'up') { ctx.moveTo(c.x - r, c.y + r * 0.7); ctx.lineTo(c.x + r, c.y + r * 0.7); ctx.lineTo(c.x, c.y - r); ctx.closePath(); }
    else if (st.shape === 'tri') { ctx.moveTo(c.x - r, c.y - r * 0.7); ctx.lineTo(c.x + r, c.y - r * 0.7); ctx.lineTo(c.x, c.y + r); ctx.closePath(); }
    else { ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.lineWidth = 2 / scale; ctx.strokeStyle = st.color; ctx.stroke(); this.lastIcons.push({ kind: ic.kind, px: c.x, py: c.y }); return; }
    ctx.fill(); ctx.stroke();
    this.lastIcons.push({ kind: ic.kind, px: c.x, py: c.y });
  }
  /** 플레이어: 흰 원 + 진행 방향 노란 촉 (마우스 커서와 헷갈리지 않게) */
  private drawPlayer(ctx: CanvasRenderingContext2D, p: Vec, facing: Vec, scale: number) {
    const c = this.proj(p.x, p.y);
    const fx = facing.x - facing.y, fy = (facing.x + facing.y) / 2; const l = Math.hypot(fx, fy) || 1;
    const ux = fx / l, uy = fy / l; const r = 4.2 / Math.sqrt(scale);
    ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    ctx.moveTo(c.x + ux * r * 2.4, c.y + uy * r * 2.4);
    ctx.lineTo(c.x - uy * r * 0.9, c.y + ux * r * 0.9);
    ctx.lineTo(c.x + uy * r * 0.9, c.y - ux * r * 0.9);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 1.4 / scale; ctx.stroke();
  }

  /** 미니맵: 플레이어 중심, 휠 확대 */
  render(p: Vec, facing: Vec, icons: MinimapIcon[]) {
    if (this.visible) {
      const ctx = this.canvas.getContext('2d')!; const W = this.canvas.width, H = this.canvas.height;
      const z = this.zoom; const c = this.proj(p.x, p.y);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.setTransform(z, 0, 0, z, W / 2 - c.x * z, H / 2 - c.y * z);
      ctx.globalAlpha = 0.9; ctx.drawImage(this.known, 0, 0); ctx.globalAlpha = 1;
      this.lastIcons = [];
      for (const ic of icons) this.drawIcon(ctx, ic, z);
      this.drawPlayer(ctx, p, facing, z);
    }
    if (this.bigCanvas) this.renderBig(p, facing, icons);
  }

  get bigOpen() { return !!this.big; }
  /** 큰 지도 (M): 화면 가운데 반투명. 이동·전투는 계속된다 */
  toggleBig(v = !this.big) {
    if (v && !this.big) {
      this.big = el('div', 'bigmap', uiRoot());
      el('div', 'bigmap-title', this.big, '지도 <span class="hint">M · Esc 닫기</span>');
      this.bigCanvas = el('canvas', '', this.big);
      this.bigCanvas.width = cfg.bigMap.w; this.bigCanvas.height = cfg.bigMap.h;
      uiStack.push({ id: 'bigmap', close: () => this.toggleBig(false), el: this.big });
    } else if (!v && this.big) {
      this.big.remove(); this.big = null; this.bigCanvas = null; uiStack.remove('bigmap');
    }
  }
  private renderBig(p: Vec, facing: Vec, icons: MinimapIcon[]) {
    const cv = this.bigCanvas!; const ctx = cv.getContext('2d')!;
    const z = Math.min(cv.width / this.known.width, cv.height / this.known.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(z, 0, 0, z, (cv.width - this.known.width * z) / 2, (cv.height - this.known.height * z) / 2);
    ctx.drawImage(this.known, 0, 0);
    const saved = this.lastIcons;
    for (const ic of icons) this.drawIcon(ctx, ic, z * 0.6);
    this.lastIcons = saved;
    this.drawPlayer(ctx, p, facing, z * 0.6);
  }

  destroy() { this.toggleBig(false); this.root.remove(); }
}
