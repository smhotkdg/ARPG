// 모든 그래픽은 코드로 그린 단색 도형 → 텍스처로 구워서 사용한다.
// 나중에 스프라이트 에셋으로 교체할 때는 같은 key로 이미지를 로드하면 된다.
import Phaser from 'phaser';
import { TILE_H, TILE_W } from '../core/iso';

type G = Phaser.GameObjects.Graphics;

const diamond = (g: G, cx: number, cy: number, w: number, h: number) => {
  g.fillPoints([
    new Phaser.Geom.Point(cx, cy - h / 2), new Phaser.Geom.Point(cx + w / 2, cy),
    new Phaser.Geom.Point(cx, cy + h / 2), new Phaser.Geom.Point(cx - w / 2, cy),
  ], true);
};
const poly = (g: G, pts: number[]) => {
  const p: Phaser.Geom.Point[] = [];
  for (let i = 0; i < pts.length; i += 2) p.push(new Phaser.Geom.Point(pts[i], pts[i + 1]));
  g.fillPoints(p, true);
};

function bake(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: G) => void) {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** 캐릭터 텍스처 크기: 발끝이 (CHAR_W/2, CHAR_FOOT) 에 오도록 그린다. */
export const CHAR_W = 72;
export const CHAR_H = 96;
export const CHAR_FOOT = 90;

export function generateTextures(scene: Phaser.Scene) {
  // ---- 타일 ----
  const floorColors = [0x3a3a33, 0x36362f, 0x3e3c34, 0x34322d];
  floorColors.forEach((c, i) => bake(scene, `floor${i}`, TILE_W, TILE_H, (g) => {
    g.fillStyle(c); diamond(g, TILE_W / 2, TILE_H / 2, TILE_W, TILE_H);
    g.fillStyle(0x000000, 0.18); diamond(g, TILE_W / 2, TILE_H / 2 + 1, TILE_W - 4, TILE_H - 4);
    g.fillStyle(c, 1); diamond(g, TILE_W / 2, TILE_H / 2, TILE_W - 6, TILE_H - 5);
    // 흙/풀 얼룩
    g.fillStyle(i % 2 ? 0x4a4a36 : 0x2d2c27, 0.6);
    g.fillEllipse(18 + i * 7, 14 + (i % 3) * 2, 8, 3);
    g.fillStyle(0x56603a, 0.45); g.fillEllipse(40 - i * 3, 18, 6, 2);
  }));
  bake(scene, 'floor_grave', TILE_W, TILE_H + 22, (g) => {
    g.fillStyle(0x3a3a33); diamond(g, TILE_W / 2, 22 + TILE_H / 2, TILE_W, TILE_H);
    g.fillStyle(0x2a2a26); g.fillEllipse(32, 22 + 18, 26, 9);
    // 묘비
    g.fillStyle(0x6b6a66); g.fillRoundedRect(24, 4, 16, 30, { tl: 7, tr: 7, bl: 1, br: 1 });
    g.fillStyle(0x504f4b); g.fillRect(36, 8, 4, 26);
    g.fillStyle(0x3b3a37); g.fillRect(30, 12, 4, 10); g.fillRect(27, 15, 10, 3);
  });
  // 벽 블록 (높이 30). 바닥 마름모 중심이 텍스처의 (32, 46)
  const WALL_H = 30;
  bake(scene, 'wall', TILE_W, TILE_H + WALL_H, (g) => {
    const top = 16;
    g.fillStyle(0x1f1d24); poly(g, [0, top, 32, top + 16, 32, top + 16 + WALL_H, 0, top + WALL_H]);
    g.fillStyle(0x2b2833); poly(g, [64, top, 32, top + 16, 32, top + 16 + WALL_H, 64, top + WALL_H]);
    g.fillStyle(0x4a4656); diamond(g, 32, top, TILE_W, TILE_H);
    g.fillStyle(0x57536a); diamond(g, 32, top, TILE_W - 10, TILE_H - 6);
    g.lineStyle(1, 0x16141a, 0.8);
    g.lineBetween(8, top + 14, 8, top + 14 + 18); g.lineBetween(46, top + 22, 46, top + 22 + 20);
  });
  bake(scene, 'shadow', 48, 20, (g) => { g.fillStyle(0x000000, 0.38); g.fillEllipse(24, 10, 46, 18); });
  bake(scene, 'px', 4, 4, (g) => { g.fillStyle(0xffffff); g.fillRect(0, 0, 4, 4); });
  bake(scene, 'shard', 6, 6, (g) => { g.fillStyle(0xffffff); poly(g, [0, 2, 3, 0, 6, 3, 2, 6]); });
  bake(scene, 'spark', 16, 16, (g) => {
    g.fillStyle(0xffffff, 0.25); g.fillCircle(8, 8, 8);
    g.fillStyle(0xffffff, 0.6); g.fillCircle(8, 8, 5);
    g.fillStyle(0xffffff, 1); g.fillCircle(8, 8, 2.5);
  });
  bake(scene, 'ring', 128, 64, (g) => { g.lineStyle(4, 0xffffff, 1); g.strokeEllipse(64, 32, 120, 58); });
  bake(scene, 'disc', 128, 64, (g) => { g.fillStyle(0xffffff, 1); g.fillEllipse(64, 32, 128, 64); });
  // 빛기둥 (세로 그라데이션)
  bake(scene, 'beam', 28, 260, (g) => {
    for (let i = 0; i < 260; i += 2) {
      const a = Math.pow(i / 260, 1.6) * 0.75;
      g.fillStyle(0xffffff, a); g.fillRect(6, i, 16, 2);
      g.fillStyle(0xffffff, a * 0.35); g.fillRect(0, i, 28, 2);
    }
  });
  bake(scene, 'arrow', 24, 6, (g) => {
    g.fillStyle(0xcfc6a8); g.fillRect(0, 2, 18, 2);
    g.fillStyle(0xeeeeee); poly(g, [18, 0, 24, 3, 18, 6]);
    g.fillStyle(0x8a5a3a); g.fillRect(0, 0, 4, 6);
  });
  // 플레이어 화살 (밝고 길게) · 투척 도끼 · 덫 · 깃발
  bake(scene, 'player_arrow', 34, 8, (g) => {
    g.fillStyle(0xfff4d8); g.fillRect(0, 3, 26, 2);
    g.fillStyle(0xffffff); poly(g, [26, 0, 34, 4, 26, 8]);
    g.fillStyle(0x9fd0ff); g.fillRect(0, 1, 6, 2); g.fillRect(0, 5, 6, 2);
  });
  bake(scene, 'axe', 26, 26, (g) => {
    g.fillStyle(0x6a4a2a); g.fillRect(11, 4, 4, 20);
    g.fillStyle(0xd8dde4); poly(g, [13, 2, 25, 6, 25, 16, 13, 12]);
    g.fillStyle(0xffffff, 0.7); poly(g, [24, 7, 25, 15, 22, 12]);
  });
  bake(scene, 'trap', 40, 22, (g) => {
    g.lineStyle(2, 0x8a7040); g.strokeEllipse(20, 11, 36, 18);
    g.fillStyle(0xc8c0a8); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const x = 20 + Math.cos(a) * 14, y = 11 + Math.sin(a) * 7; poly(g, [x - 2, y + 2, x + 2, y + 2, x, y - 5]); }
  });
  bake(scene, 'banner', 30, 64, (g) => {
    g.fillStyle(0x5a3a1a); g.fillRect(4, 4, 3, 60);
    g.fillStyle(0xc89a20); poly(g, [7, 6, 28, 10, 22, 20, 28, 30, 7, 30]);
    g.fillStyle(0xffe08a); g.fillRect(10, 14, 8, 3);
  });
  bake(scene, 'portal', 64, 96, (g) => {
    g.fillStyle(0x2b6cff, 0.25); g.fillEllipse(32, 52, 60, 88);
    g.fillStyle(0x4f8dff, 0.55); g.fillEllipse(32, 52, 44, 72);
    g.fillStyle(0xbfe0ff, 0.9); g.fillEllipse(32, 52, 22, 48);
  });
  bake(scene, 'fragment', 24, 24, (g) => {
    g.fillStyle(0xd8c690); g.fillRect(4, 3, 16, 18);
    g.fillStyle(0xa58e55); g.fillRect(4, 3, 16, 3); g.fillRect(4, 18, 16, 3);
    g.fillStyle(0x5a4a2a); g.fillRect(7, 9, 10, 1); g.fillRect(7, 12, 8, 1); g.fillRect(7, 15, 9, 1);
  });
  bake(scene, 'globe', 22, 22, (g) => {
    g.fillStyle(0xff2020, 0.25); g.fillCircle(11, 11, 11);
    g.fillStyle(0xd01818); g.fillCircle(11, 11, 7.5);
    g.fillStyle(0xff7a6a); g.fillCircle(9, 8.5, 3);
  });
  bake(scene, 'gold', 20, 12, (g) => {
    g.fillStyle(0x8a6a10); g.fillEllipse(10, 8, 18, 7);
    g.fillStyle(0xf2c537); g.fillEllipse(8, 6, 9, 5); g.fillEllipse(13, 7, 8, 4);
  });

  // ---- 타격/스킬 이펙트 ----
  // 초승달 베기 궤적 (오른쪽(+x)으로 볼록)
  bake(scene, 'slash', 128, 128, (g) => {
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const t = i / N; const a = -1.25 + t * 2.5;
      const thick = Math.sin(t * Math.PI);
      const r = 46;
      g.fillStyle(0xffffff, 0.25 + thick * 0.75);
      g.fillCircle(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 1 + thick * 9);
    }
    for (let i = 0; i <= N; i++) {
      const t = i / N; const a = -1.1 + t * 2.2;
      g.fillStyle(0xffffff, 1);
      g.fillCircle(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50, 0.5 + Math.sin(t * Math.PI) * 3);
    }
  });
  bake(scene, 'glow', 64, 64, (g) => {
    for (let r = 32; r > 0; r -= 2) { g.fillStyle(0xffffff, 0.06); g.fillCircle(32, 32, r); }
  });
  bake(scene, 'spike', 20, 40, (g) => {
    g.fillStyle(0x6a5a44); poly(g, [0, 40, 10, 0, 20, 40]);
    g.fillStyle(0x8a7a60); poly(g, [10, 0, 20, 40, 12, 40]);
  });
  bake(scene, 'streak', 64, 8, (g) => {
    for (let i = 0; i < 64; i += 2) { g.fillStyle(0xffffff, (i / 64) * 0.9); g.fillRect(i, 2, 2, 4); }
  });

  // ---- 캐릭터 ----
  const C = (key: string, draw: (g: G) => void) => bake(scene, key, CHAR_W, CHAR_H, draw);
  const cx = CHAR_W / 2;
  const F = CHAR_FOOT;

  // 전사: 푸른 갑옷 + 검 + 방패
  C('warrior', (g) => {
    g.fillStyle(0x2c3440); g.fillRect(cx - 9, F - 20, 7, 20); g.fillRect(cx + 2, F - 20, 7, 20); // 다리
    g.fillStyle(0x3d6fa8); g.fillRoundedRect(cx - 13, F - 48, 26, 30, 6); // 몸통
    g.fillStyle(0x6b9ad6); g.fillRect(cx - 13, F - 46, 26, 5);
    g.fillStyle(0x8b6a3a); g.fillRect(cx - 13, F - 24, 26, 4); // 벨트
    g.fillStyle(0xe0b48a); g.fillCircle(cx, F - 56, 9); // 머리
    g.fillStyle(0x9aa6b4); g.fillRoundedRect(cx - 10, F - 66, 20, 10, 4); // 투구
    g.fillStyle(0x6c7784); g.fillRect(cx - 1, F - 60, 2, 8);
    // 검 (오른쪽)
    g.fillStyle(0xdfe6ee); g.fillRect(cx + 16, F - 72, 4, 38);
    g.fillStyle(0xc9a227); g.fillRect(cx + 12, F - 36, 12, 4);
    g.fillStyle(0x5b3b1e); g.fillRect(cx + 16, F - 32, 4, 8);
    // 방패 (왼쪽)
    g.fillStyle(0x7a4f2a); g.fillRoundedRect(cx - 26, F - 50, 16, 24, 5);
    g.fillStyle(0xc9a227); g.fillCircle(cx - 18, F - 38, 3);
  });

  // 해골 전사
  C('mummy_laborer', (g) => {
    g.fillStyle(0xd8d2bc);
    g.fillRect(cx - 8, F - 20, 4, 20); g.fillRect(cx + 4, F - 20, 4, 20);
    g.fillRect(cx - 9, F - 24, 18, 5); // 골반
    g.fillRect(cx - 2, F - 46, 4, 24); // 척추
    for (let i = 0; i < 4; i++) g.fillRect(cx - 10, F - 44 + i * 5, 20, 2); // 갈비
    g.fillCircle(cx, F - 54, 9);
    g.fillStyle(0x1a1410); g.fillCircle(cx - 4, F - 55, 2.6); g.fillCircle(cx + 4, F - 55, 2.6); g.fillRect(cx - 3, F - 49, 6, 2);
    g.fillStyle(0xd8d2bc); g.fillRect(cx + 10, F - 44, 3, 18); g.fillRect(cx - 13, F - 44, 3, 18);
    g.fillStyle(0x8f8a7a); g.fillRect(cx + 13, F - 66, 3, 36); // 녹슨 검
    g.fillStyle(0x5e4a30); g.fillRect(cx + 9, F - 32, 11, 3);
  });
  // 해골 궁수
  C('cursed_marksman', (g) => {
    g.fillStyle(0xbfb8a0);
    g.fillRect(cx - 7, F - 20, 4, 20); g.fillRect(cx + 3, F - 20, 4, 20);
    g.fillRect(cx - 8, F - 24, 16, 5); g.fillRect(cx - 2, F - 44, 4, 22);
    for (let i = 0; i < 3; i++) g.fillRect(cx - 9, F - 42 + i * 5, 18, 2);
    g.fillCircle(cx, F - 52, 8);
    g.fillStyle(0x4a3b2a); g.fillRoundedRect(cx - 10, F - 62, 20, 8, 3); // 두건
    g.fillStyle(0x1a1410); g.fillCircle(cx - 3, F - 52, 2.2); g.fillCircle(cx + 3, F - 52, 2.2);
    g.lineStyle(3, 0x7a5230); g.beginPath(); g.arc(cx + 14, F - 40, 16, -1.3, 1.3); g.strokePath();
    g.lineStyle(1, 0xdddddd); g.lineBetween(cx + 18, F - 55, cx + 18, F - 25);
  });
  // 구울
  C('sand_jackal', (g) => {
    g.fillStyle(0x5d7550); g.fillRect(cx - 9, F - 16, 6, 16); g.fillRect(cx + 3, F - 16, 6, 16);
    g.fillStyle(0x7f9a6a); g.fillEllipse(cx + 2, F - 30, 30, 26); // 굽은 몸
    g.fillStyle(0x6b8659); g.fillCircle(cx + 12, F - 40, 9);
    g.fillStyle(0xff4a2a); g.fillCircle(cx + 15, F - 42, 2); g.fillCircle(cx + 10, F - 42, 2);
    g.fillStyle(0x2a1a14); g.fillRect(cx + 9, F - 36, 8, 2);
    g.fillStyle(0x7f9a6a); g.fillRect(cx - 16, F - 34, 6, 18); g.fillRect(cx + 18, F - 32, 6, 16); // 긴 팔
    g.fillStyle(0xeeeeee); g.fillRect(cx - 16, F - 17, 2, 4); g.fillRect(cx - 12, F - 17, 2, 4);
  });
  // 박쥐
  C('scarab_swarm', (g) => {
    g.fillStyle(0x5b4a6e);
    poly(g, [cx, F - 40, cx - 22, F - 50, cx - 16, F - 42, cx - 24, F - 36, cx - 6, F - 36]);
    poly(g, [cx, F - 40, cx + 22, F - 50, cx + 16, F - 42, cx + 24, F - 36, cx + 6, F - 36]);
    g.fillStyle(0x3f3150); g.fillEllipse(cx, F - 39, 12, 14);
    g.fillStyle(0xff5050); g.fillCircle(cx - 2.5, F - 42, 1.5); g.fillCircle(cx + 2.5, F - 42, 1.5);
  });
  // 보물 고블린
  C('tomb_robber', (g) => {
    g.fillStyle(0x6a8a3a); g.fillRect(cx - 7, F - 14, 5, 14); g.fillRect(cx + 2, F - 14, 5, 14);
    g.fillStyle(0x4a3524); g.fillRoundedRect(cx - 10, F - 34, 20, 22, 5);
    g.fillStyle(0x7da34a); g.fillCircle(cx, F - 40, 8);
    poly(g, [cx - 6, F - 42, cx - 16, F - 48, cx - 7, F - 38]); poly(g, [cx + 6, F - 42, cx + 16, F - 48, cx + 7, F - 38]);
    g.fillStyle(0xffe14a); g.fillCircle(cx - 3, F - 41, 1.8); g.fillCircle(cx + 3, F - 41, 1.8);
    // 보물 자루
    g.fillStyle(0x9a7a3a); g.fillCircle(cx - 12, F - 40, 13);
    g.fillStyle(0xf2c537); g.fillCircle(cx - 14, F - 50, 3); g.fillCircle(cx - 8, F - 52, 2.5); g.fillCircle(cx - 16, F - 44, 2);
  });
  // 무덤 군주 (보스) — 더 큰 캔버스
  bake(scene, 'cursed_high_priest', 140, 170, (g) => {
    const x = 70, f = 162;
    g.fillStyle(0x2a2338); poly(g, [x - 40, f, x + 40, f, x + 30, f - 80, x - 30, f - 80]); // 로브
    g.fillStyle(0x3d3254); poly(g, [x - 30, f - 2, x + 30, f - 2, x + 22, f - 74, x - 22, f - 74]);
    g.fillStyle(0x6d5f8f); g.fillRoundedRect(x - 34, f - 112, 68, 42, 10); // 어깨
    g.fillStyle(0xd8d2bc); g.fillCircle(x, f - 120, 17); // 해골
    g.fillStyle(0x7d2fd0); g.fillCircle(x - 6, f - 122, 4); g.fillCircle(x + 6, f - 122, 4);
    g.fillStyle(0x1a1410); g.fillRect(x - 6, f - 110, 12, 3);
    g.fillStyle(0xc9a227); poly(g, [x - 18, f - 132, x - 12, f - 150, x - 6, f - 136, x, f - 154, x + 6, f - 136, x + 12, f - 150, x + 18, f - 132]); // 왕관
    // 거대한 낫/망치
    g.fillStyle(0x5e4a30); g.fillRect(x + 40, f - 150, 6, 120);
    g.fillStyle(0x9aa0a8); g.fillRoundedRect(x + 28, f - 160, 30, 24, 4);
    g.fillStyle(0xd8d2bc); g.fillRect(x - 46, f - 100, 10, 34); g.fillRect(x + 36, f - 100, 10, 30);
  });
}

export const RARITY_COLORS = {
  normal: 0xffffff, socket: 0xa0a0a0, magic: 0x6f8cff, rare: 0xffe14a, unique: 0xff9a2a, rune: 0xff8c1a, runeword: 0xd4af37, consumable: 0x9fd0ff,
} as const;
export const RARITY_CSS = {
  normal: '#ffffff', socket: '#a8a8a8', magic: '#7d97ff', rare: '#ffe14a', unique: '#ff9a2a', rune: '#ff8c1a', runeword: '#d4af37',
  consumable: '#9fd0ff',
} as const;
