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
  // 플레이어 총탄 (밝고 길게) · 투척 도끼 · 덫 · 깃발
  bake(scene, 'player_arrow', 34, 8, (g) => {
    g.fillStyle(0xfff4d8); g.fillRect(0, 3, 26, 2);
    g.fillStyle(0xffffff); poly(g, [26, 0, 34, 4, 26, 8]);
    g.fillStyle(0x9fd0ff); g.fillRect(0, 1, 6, 2); g.fillRect(0, 5, 6, 2);
  });
  // 총탄 궤적 (리볼버·엽총)
  bake(scene, 'bullet', 30, 6, (g) => {
    for (let i = 0; i < 24; i++) { g.fillStyle(0xffe8a0, (i / 24) * 0.8); g.fillRect(i, 2, 1, 2); }
    g.fillStyle(0xffffff); g.fillRect(24, 1, 6, 4);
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

  // 탐험가: 피스 헬멧 + 카키 작업복 (마지막 남은 원정대원)
  C('warrior', (g) => {
    g.fillStyle(0x5a4a32); g.fillRect(cx - 9, F - 20, 7, 20); g.fillRect(cx + 2, F - 20, 7, 20); // 바지
    g.fillStyle(0x3a2a1a); g.fillRect(cx - 10, F - 5, 9, 5); g.fillRect(cx + 1, F - 5, 9, 5);   // 장화
    g.fillStyle(0xb09a68); g.fillRoundedRect(cx - 13, F - 48, 26, 30, 6); // 카키 작업복
    g.fillStyle(0x9a845a); g.fillRect(cx - 1, F - 48, 2, 26); g.fillRect(cx - 11, F - 42, 8, 6); g.fillRect(cx + 3, F - 42, 8, 6); // 앞섶·주머니
    g.fillStyle(0x6a4a2a); g.fillRect(cx - 13, F - 24, 26, 4); // 가죽 벨트
    g.fillStyle(0x8a6a40); poly(g, [cx - 13, F - 46, cx + 13, F - 28, cx + 13, F - 25, cx - 13, F - 43]); // 어깨 가방끈
    g.fillStyle(0xe0b48a); g.fillCircle(cx, F - 55, 8.5); // 얼굴
    g.fillStyle(0xe8dcb8); g.fillEllipse(cx, F - 61, 30, 8); // 피스 헬멧 챙
    g.fillStyle(0xf0e6c8); g.fillEllipse(cx, F - 66, 20, 14);
    g.fillStyle(0x9a845a); g.fillRect(cx - 10, F - 63, 20, 2); // 띠
    // 마체테 (오른쪽)
    g.fillStyle(0xc8ccd0); poly(g, [cx + 16, F - 34, cx + 20, F - 34, cx + 22, F - 70, cx + 16, F - 66]);
    g.fillStyle(0x5b3b1e); g.fillRect(cx + 15, F - 34, 6, 9);
    // 랜턴 (왼쪽 허리)
    g.fillStyle(0x5a4a30); g.fillRect(cx - 22, F - 42, 10, 3);
    g.fillStyle(0xffc860, 0.9); g.fillRoundedRect(cx - 21, F - 40, 8, 11, 2);
    g.fillStyle(0x3a2a1a); g.fillRect(cx - 21, F - 30, 8, 2);
  });

  // 미라 일꾼: 붕대 감은 몸 + 곡괭이
  C('mummy_laborer', (g) => {
    g.fillStyle(0xc8b890);
    g.fillRect(cx - 9, F - 22, 7, 22); g.fillRect(cx + 2, F - 22, 7, 22);
    g.fillRoundedRect(cx - 11, F - 48, 22, 28, 5);
    g.fillCircle(cx, F - 55, 9);
    g.fillStyle(0x9a8a66);
    for (let i = 0; i < 6; i++) g.fillRect(cx - 11, F - 46 + i * 5, 22, 1.5);   // 붕대 줄
    for (let i = 0; i < 3; i++) g.fillRect(cx - 9, F - 60 + i * 4, 18, 1.5);
    g.fillStyle(0xffb040); g.fillCircle(cx - 3.5, F - 56, 1.8); g.fillCircle(cx + 3.5, F - 56, 1.8); // 빛나는 눈
    g.fillStyle(0xc8b890); g.fillRect(cx + 10, F - 44, 4, 18); g.fillRect(cx - 14, F - 44, 4, 18);
    g.fillStyle(0xe0d4b0, 0.8); poly(g, [cx - 14, F - 26, cx - 18, F - 14, cx - 15, F - 14]);   // 늘어진 붕대
    g.fillStyle(0x5e4a30); g.fillRect(cx + 14, F - 62, 3, 36); // 곡괭이 자루
    g.fillStyle(0x7a7a72); poly(g, [cx + 4, F - 62, cx + 26, F - 66, cx + 27, F - 63, cx + 6, F - 59]);
  });
  // 망령 사수: 저주받은 원정대원 (낡은 작업복 + 소총, 창백한 빛)
  C('cursed_marksman', (g) => {
    g.fillStyle(0x4a4a3a); g.fillRect(cx - 8, F - 20, 6, 20); g.fillRect(cx + 2, F - 20, 6, 20);
    g.fillStyle(0x6a7060); g.fillRoundedRect(cx - 11, F - 46, 22, 28, 5);
    g.fillStyle(0x50564a); g.fillRect(cx - 11, F - 24, 22, 3);
    g.fillStyle(0xa8c8b8, 0.9); g.fillCircle(cx, F - 53, 8); // 창백한 얼굴
    g.fillStyle(0x8a8670); g.fillEllipse(cx, F - 59, 24, 6); g.fillEllipse(cx, F - 63, 16, 10); // 해진 헬멧
    g.fillStyle(0x60ffd0); g.fillCircle(cx - 3, F - 53, 1.8); g.fillCircle(cx + 3, F - 53, 1.8);
    g.fillStyle(0x5a3a20); g.fillRect(cx + 6, F - 40, 22, 4); // 소총
    g.fillStyle(0x6a6a70); g.fillRect(cx + 22, F - 41, 12, 2);
    g.fillStyle(0x60ffd0, 0.18); g.fillEllipse(cx, F - 40, 34, 52);
  });
  // 모래 재칼: 낮고 긴 네발 짐승
  C('sand_jackal', (g) => {
    g.fillStyle(0x8a6a3a); g.fillRect(cx - 14, F - 14, 4, 14); g.fillRect(cx - 6, F - 14, 4, 14); g.fillRect(cx + 6, F - 14, 4, 14); g.fillRect(cx + 13, F - 14, 4, 14);
    g.fillStyle(0xb0884a); g.fillEllipse(cx, F - 20, 36, 14); // 몸
    g.fillStyle(0xa07a40); poly(g, [cx + 14, F - 26, cx + 28, F - 30, cx + 32, F - 24, cx + 18, F - 18]); // 주둥이
    g.fillStyle(0xb0884a); g.fillCircle(cx + 16, F - 27, 6);
    g.fillStyle(0x8a6a3a); poly(g, [cx + 12, F - 30, cx + 13, F - 42, cx + 17, F - 31]); poly(g, [cx + 17, F - 31, cx + 19, F - 42, cx + 21, F - 30]); // 귀
    g.fillStyle(0xffd040); g.fillCircle(cx + 19, F - 28, 1.6);
    g.fillStyle(0x8a6a3a); poly(g, [cx - 17, F - 22, cx - 28, F - 30, cx - 18, F - 18]); // 꼬리
  });
  // 스카라베 떼: 검푸른 딱정벌레 무리
  C('scarab_swarm', (g) => {
    const bug = (x: number, y: number, s: number) => {
      g.fillStyle(0x1e3a32); g.fillEllipse(x, y, 10 * s, 13 * s);
      g.fillStyle(0x3a7a62); g.fillEllipse(x - 2 * s, y - 2 * s, 4 * s, 6 * s);
      g.fillStyle(0x10201a); g.fillRect(x - 0.5, y - 6 * s, 1, 12 * s);
      g.fillStyle(0x2a4a40); g.fillCircle(x, y - 7 * s, 2.5 * s);
    };
    bug(cx, F - 40, 1.2); bug(cx - 13, F - 34, 0.9); bug(cx + 12, F - 46, 0.9); bug(cx + 10, F - 30, 0.7); bug(cx - 9, F - 50, 0.7);
  });
  // v0.16.0 방패 미라: 미라 일꾼보다 크고, 방패는 따로(mummy_shield) 방향을 따라 그린다
  C('shield_mummy', (g) => {
    g.fillStyle(0xb0a07a);
    g.fillRect(cx - 10, F - 22, 8, 22); g.fillRect(cx + 2, F - 22, 8, 22);
    g.fillRoundedRect(cx - 13, F - 50, 26, 30, 5);
    g.fillCircle(cx, F - 57, 9.5);
    g.fillStyle(0x857552);
    for (let i = 0; i < 6; i++) g.fillRect(cx - 13, F - 48 + i * 5, 26, 1.5);
    for (let i = 0; i < 3; i++) g.fillRect(cx - 9, F - 62 + i * 4, 18, 1.5);
    g.fillStyle(0x6a3a20); g.fillRect(cx - 14, F - 50, 28, 4);   // 어깨 띠
    g.fillStyle(0xffb040); g.fillCircle(cx - 3.5, F - 58, 1.8); g.fillCircle(cx + 3.5, F - 58, 1.8);
    g.fillStyle(0x5e4a30); g.fillRect(cx - 16, F - 46, 4, 20);
  });
  bake(scene, 'mummy_shield', 18, 26, (g) => {
    g.fillStyle(0x3a2a18); g.fillRoundedRect(0, 0, 18, 26, 4);
    g.fillStyle(0x7a6040); g.fillRoundedRect(2, 2, 14, 22, 3);
    g.fillStyle(0xc8a860); g.fillRect(8, 3, 2, 20); g.fillRect(3, 11, 12, 2);
    g.fillStyle(0x9a845a); g.fillCircle(9, 12, 3);
  });
  bake(scene, 'guard_arc', 72, 40, (g) => {
    // 정면 120°를 표시하는 반원 띠 (오른쪽이 정면)
    g.lineStyle(3, 0x9fc8ff, 1);
    g.beginPath(); g.arc(36, 20, 30, -Math.PI / 3, Math.PI / 3, false); g.strokePath();
    g.lineStyle(1, 0x9fc8ff, 0.6);
    g.beginPath(); g.arc(36, 20, 24, -Math.PI / 3, Math.PI / 3, false); g.strokePath();
  });
  // v0.16.0 자폭 스카라베: 등에 불붙은 기름 주머니
  C('blast_scarab', (g) => {
    g.fillStyle(0x3a1a10); g.fillEllipse(cx, F - 10, 22, 14);
    g.fillStyle(0xa04020); g.fillEllipse(cx, F - 13, 18, 11);
    g.fillStyle(0xff8030); g.fillEllipse(cx - 2, F - 16, 9, 6);
    g.fillStyle(0xffd060); g.fillCircle(cx - 2, F - 17, 2.2);
    g.fillStyle(0x1a0a06); g.fillCircle(cx + 9, F - 12, 3);
    g.fillStyle(0x2a1408); for (let i = -1; i <= 1; i++) { g.fillRect(cx - 12, F - 10 + i * 3, 4, 1.5); g.fillRect(cx + 8, F - 10 + i * 3, 4, 1.5); }
  });
  // 도굴꾼: 유물 자루를 든 도둑 (복면)
  C('tomb_robber', (g) => {
    g.fillStyle(0x3a3028); g.fillRect(cx - 7, F - 16, 5, 16); g.fillRect(cx + 2, F - 16, 5, 16);
    g.fillStyle(0x6a5038); g.fillRoundedRect(cx - 10, F - 38, 20, 24, 5);
    g.fillStyle(0xd0a070); g.fillCircle(cx, F - 45, 7.5);
    g.fillStyle(0x2a2420); g.fillRect(cx - 8, F - 45, 16, 6); // 복면
    g.fillStyle(0x4a3a2a); g.fillEllipse(cx, F - 51, 18, 6); // 모자
    // 유물 자루
    g.fillStyle(0x9a7a4a); g.fillCircle(cx - 13, F - 40, 12);
    g.fillStyle(0xf2c537); g.fillCircle(cx - 15, F - 50, 3); g.fillCircle(cx - 9, F - 52, 2.5);
    g.fillStyle(0x60e0d0); g.fillRect(cx - 18, F - 47, 4, 4);
  });
  // 저주받은 대제사장 (보스): 황금 가면 + 보랏빛 의식복 + 홀
  bake(scene, 'cursed_high_priest', 140, 170, (g) => {
    const x = 70, f = 162;
    g.fillStyle(0x2a1a38); poly(g, [x - 42, f, x + 42, f, x + 30, f - 82, x - 30, f - 82]); // 의식복
    g.fillStyle(0x4a2a5a); poly(g, [x - 30, f - 2, x + 30, f - 2, x + 22, f - 76, x - 22, f - 76]);
    g.fillStyle(0xc9a227); for (let i = 0; i < 4; i++) g.fillRect(x - 24 + i * 2, f - 60 + i * 14, 48 - i * 4, 3); // 금띠
    g.fillStyle(0x3a2a48); g.fillRoundedRect(x - 34, f - 114, 68, 42, 10); // 어깨
    g.fillStyle(0xc9a227); poly(g, [x - 22, f - 140, x + 22, f - 140, x + 16, f - 96, x - 16, f - 96]); // 머리 장식 (네메스)
    g.fillStyle(0xe8c050); g.fillRoundedRect(x - 13, f - 134, 26, 30, 6); // 황금 가면
    g.fillStyle(0x7d2fd0); g.fillCircle(x - 5, f - 122, 3.5); g.fillCircle(x + 5, f - 122, 3.5);
    g.fillStyle(0x3a2a10); g.fillRect(x - 5, f - 110, 10, 2);
    g.fillStyle(0xc8b890); g.fillRect(x - 46, f - 100, 10, 34); g.fillRect(x + 36, f - 100, 10, 30); // 붕대 팔
    // 홀 (앙크 지팡이)
    g.fillStyle(0x8a6a20); g.fillRect(x + 42, f - 150, 5, 124);
    g.lineStyle(5, 0xe8c050); g.strokeEllipse(x + 44, f - 158, 16, 20);
    g.fillStyle(0xe8c050); g.fillRect(x + 34, f - 148, 20, 4);
  });
}

/** 유적 층 바이옴: 바닥 4종 · 벽 · 장식 (색은 depths.json biome). 키에 바이옴 번호가 붙는다 */
export function ensureBiomeTextures(scene: Phaser.Scene, idx: number, b: { floor: string[]; wall: string; wallTop: string; accent: string; decor: string[] }) {
  const hex = (h: string) => Phaser.Display.Color.HexStringToColor(h).color;
  const fl = b.floor.map(hex); const wall = hex(b.wall); const top = hex(b.wallTop); const acc = hex(b.accent);
  fl.forEach((c, i) => bake(scene, `floor_b${idx}_${i}`, TILE_W, TILE_H, (g) => {
    g.fillStyle(c); diamond(g, TILE_W / 2, TILE_H / 2, TILE_W, TILE_H);
    g.fillStyle(0x000000, 0.2); diamond(g, TILE_W / 2, TILE_H / 2 + 1, TILE_W - 4, TILE_H - 4);
    g.fillStyle(c, 1); diamond(g, TILE_W / 2, TILE_H / 2, TILE_W - 6, TILE_H - 5);
    g.lineStyle(1, 0x000000, 0.18); g.lineBetween(16 + i * 4, 10, 30 + i * 3, 18); // 석판 줄눈
    g.fillStyle(0xffffff, 0.05); g.fillEllipse(20 + i * 6, 12 + (i % 2) * 4, 10, 3);
    if (idx === 1 && i === 2) { g.fillStyle(0x80e0e0, 0.25); g.fillEllipse(32, 17, 26, 8); }        // 물웅덩이 반짝임
    if (idx === 2 && i % 2) { g.fillStyle(0x6a9a40, 0.35); g.fillEllipse(24, 16, 12, 4); }           // 이끼
    if (idx === 3 && i === 1) { g.lineStyle(1, acc, 0.35); g.strokeEllipse(32, 16, 14, 6); }         // 해독 불가 문양
  }));
  const WALL_H = 30;
  bake(scene, `wall_b${idx}`, TILE_W, TILE_H + WALL_H, (g) => {
    const t = 16;
    g.fillStyle(Phaser.Display.Color.ValueToColor(wall).darken(20).color); poly(g, [0, t, 32, t + 16, 32, t + 16 + WALL_H, 0, t + WALL_H]);
    g.fillStyle(wall); poly(g, [64, t, 32, t + 16, 32, t + 16 + WALL_H, 64, t + WALL_H]);
    g.fillStyle(top); diamond(g, 32, t, TILE_W, TILE_H);
    g.fillStyle(Phaser.Display.Color.ValueToColor(top).lighten(8).color); diamond(g, 32, t, TILE_W - 10, TILE_H - 6);
    g.lineStyle(1, 0x000000, 0.5); g.lineBetween(8, t + 14, 8, t + 32); g.lineBetween(46, t + 22, 46, t + 42);
    g.fillStyle(acc, 0.25); g.fillRect(14, t + 22, 10, 2); // 벽화 흔적
  });
  // 장식 (방 모서리에만, 이동을 막는다)
  const D = (key: string, draw: (g: G) => void) => bake(scene, `decor_${key}`, TILE_W, TILE_H + 40, draw);
  const base = (g: G) => { g.fillStyle(0x000000, 0.3); g.fillEllipse(32, 40 + 18, 30, 10); };
  D('sarcophagus', (g) => { base(g); g.fillStyle(0x8a6a40); g.fillRoundedRect(18, 14, 28, 44, 8); g.fillStyle(0xc9a227); g.fillRoundedRect(23, 18, 18, 14, 6); g.fillStyle(0x3a2a10); g.fillRect(28, 24, 2, 2); g.fillRect(34, 24, 2, 2); });
  D('jar', (g) => { base(g); g.fillStyle(0xa86a3a); g.fillEllipse(32, 42, 22, 28); g.fillStyle(0x8a5228); g.fillRect(26, 24, 12, 6); g.fillStyle(0x3a2a1a); g.fillRect(24, 40, 16, 2); });
  D('mural', (g) => { base(g); g.fillStyle(0x7a6040); g.fillRect(16, 10, 32, 48); g.fillStyle(0xd08040); g.fillCircle(32, 24, 5); g.fillStyle(0x3a6a8a); g.fillRect(22, 34, 20, 3); g.fillRect(26, 42, 12, 3); });
  D('puddle', (g) => { g.fillStyle(0x40a0a0, 0.55); g.fillEllipse(32, 52, 40, 14); g.fillStyle(0xc0ffff, 0.4); g.fillEllipse(26, 50, 10, 3); });
  D('fallen_statue', (g) => { base(g); g.fillStyle(0x5a7a7a); g.fillRoundedRect(10, 40, 44, 14, 6); g.fillStyle(0x6a8a8a); g.fillCircle(48, 40, 9); g.fillStyle(0x2a3a3a); g.fillRect(46, 38, 2, 2); });
  D('roots', (g) => { base(g); g.lineStyle(4, 0x5a3a20); g.beginPath(); g.moveTo(10, 56); g.lineTo(26, 30); g.lineTo(34, 12); g.strokePath(); g.beginPath(); g.moveTo(54, 54); g.lineTo(38, 34); g.strokePath(); g.fillStyle(0x4a7a30); g.fillCircle(34, 12, 7); });
  D('vines', (g) => { base(g); g.fillStyle(0x3a6a28); for (let i = 0; i < 6; i++) g.fillEllipse(20 + (i % 3) * 12, 14 + i * 7, 10, 6); g.fillStyle(0x5a3a20); g.fillRect(30, 8, 3, 50); });
  D('steps', (g) => { for (let i = 0; i < 4; i++) { g.fillStyle(i % 2 ? 0x4e6a3a : 0x5a7a44); g.fillRect(12 + i * 3, 22 + i * 9, 40 - i * 6, 9); } });
  D('twisted_pillar', (g) => { base(g); g.fillStyle(0x3a2a52); for (let i = 0; i < 8; i++) g.fillEllipse(32 + Math.sin(i * 0.9) * 6, 56 - i * 6, 16, 8); g.fillStyle(acc, 0.6); g.fillCircle(32, 8, 4); });
  D('glyph_stone', (g) => { base(g); g.fillStyle(0x2a1e3a); g.fillRoundedRect(20, 16, 24, 40, 4); g.lineStyle(1.5, acc, 0.9); g.strokeCircle(32, 30, 6); g.lineBetween(26, 44, 38, 40); });
}

export const RARITY_COLORS = {
  normal: 0xffffff, socket: 0xa0a0a0, magic: 0x6f8cff, rare: 0xffe14a, unique: 0xff9a2a, rune: 0xff8c1a, runeword: 0xd4af37, consumable: 0x9fd0ff,
} as const;
export const RARITY_CSS = {
  normal: '#ffffff', socket: '#a8a8a8', magic: '#7d97ff', rare: '#ffe14a', unique: '#ff9a2a', rune: '#ff8c1a', runeword: '#d4af37',
  consumable: '#9fd0ff',
} as const;

// ================= v0.10.0 파괴 가능한 오브젝트 =================
/** 파괴 오브젝트 텍스처 (48×60, 발끝 y=54). key: brk_<id>, 잔해: brk_rubble_<id> */
export const BRK_W = 48, BRK_H = 60, BRK_FOOT = 54;
export function ensureBreakableTextures(scene: Phaser.Scene, types: { id: string; color: string }[]) {
  const hex = (h: string) => Phaser.Display.Color.HexStringToColor(h).color;
  const dk = (c: number, n: number) => Phaser.Display.Color.ValueToColor(c).darken(n).color;
  const lt = (c: number, n: number) => Phaser.Display.Color.ValueToColor(c).lighten(n).color;
  for (const t of types) {
    const c = hex(t.color);
    bake(scene, `brk_${t.id}`, BRK_W, BRK_H, (g) => {
      g.fillStyle(0x000000, 0.32); g.fillEllipse(24, 54, 30, 9);
      const jar = (w: number, h: number, neck = 10) => {
        g.fillStyle(dk(c, 18)); g.fillEllipse(24, 54 - h / 2, w, h);
        g.fillStyle(c); g.fillEllipse(22, 53 - h / 2, w - 4, h - 3);
        g.fillStyle(lt(c, 18), 0.7); g.fillEllipse(17, 48 - h / 2, 5, h * 0.45);
        g.fillStyle(dk(c, 25)); g.fillRect(24 - neck / 2, 54 - h - 4, neck, 7);
        g.fillStyle(lt(c, 10)); g.fillRect(24 - neck / 2 - 2, 54 - h - 6, neck + 4, 3);
      };
      const box = (w: number, h: number) => {
        g.fillStyle(dk(c, 25)); g.fillRect(24 - w / 2, 54 - h, w, h);
        g.fillStyle(c); g.fillRect(24 - w / 2 + 2, 54 - h + 2, w - 4, h - 4);
        g.fillStyle(lt(c, 15)); g.fillRect(24 - w / 2, 54 - h, w, 4);
      };
      switch (t.id) {
        case 'clay_jar': jar(24, 30); g.lineStyle(1.5, dk(c, 35)); g.lineBetween(14, 40, 34, 40); break;
        case 'water_jar': jar(22, 32, 8); g.fillStyle(0x9fe0f0, 0.6); g.fillEllipse(24, 22, 8, 3); break;
        case 'root_jar': jar(24, 30); g.lineStyle(2.5, 0x4a3a1a); g.beginPath(); g.moveTo(12, 50); g.lineTo(22, 32); g.lineTo(34, 26); g.strokePath(); g.fillStyle(0x4a7a30); g.fillCircle(34, 26, 3); break;
        case 'twisted_jar': g.fillStyle(0x000000, 0.32); g.fillEllipse(24, 54, 30, 9); for (let i = 0; i < 6; i++) { g.fillStyle(i % 2 ? c : dk(c, 15)); g.fillEllipse(24 + Math.sin(i * 1.1) * 4, 50 - i * 5, 22 - i * 1.5, 9); } g.fillStyle(0xc0a0ff, 0.7); g.fillCircle(24, 26, 2); break;
        case 'gilded_jar': jar(26, 32, 11); g.lineStyle(2, 0xfff0a0); g.strokeEllipse(24, 38, 22, 6); g.fillStyle(0xffffff, 0.9); g.fillCircle(17, 32, 2); break;
        case 'pearl_clam_jar': jar(26, 28, 12); g.fillStyle(0xf8f0ff); g.fillCircle(24, 22, 4); g.fillStyle(0xd8a8c0, 0.8); g.fillEllipse(24, 40, 18, 5); break;
        case 'supply_crate': box(30, 24); g.lineStyle(2, dk(c, 40)); g.lineBetween(9, 30, 39, 54); g.lineBetween(39, 30, 9, 54); g.fillStyle(0xd8c8a0); g.fillRect(19, 36, 10, 6); break;
        case 'rotten_crate': box(30, 22); g.fillStyle(0x3a5a20, 0.8); g.fillEllipse(14, 34, 9, 5); g.fillEllipse(32, 50, 10, 5); g.lineStyle(1.5, 0x2a1a0a); g.lineBetween(10, 40, 38, 42); break;
        case 'small_sarcophagus': g.fillStyle(dk(c, 25)); g.fillRoundedRect(12, 12, 24, 42, 9); g.fillStyle(c); g.fillRoundedRect(14, 14, 20, 38, 8); g.fillStyle(0xd4af37); g.fillRoundedRect(17, 17, 14, 11, 5); g.fillStyle(0x2a1a0a); g.fillRect(20, 21, 2, 2); g.fillRect(26, 21, 2, 2); g.fillStyle(0x3a6a8a); g.fillRect(17, 34, 14, 2); break;
        case 'broken_statue': g.fillStyle(dk(c, 20)); g.fillRect(14, 40, 20, 14); g.fillStyle(c); g.fillRect(16, 22, 16, 20); g.fillCircle(24, 18, 7); g.fillStyle(dk(c, 35)); g.fillTriangle(30, 12, 34, 22, 26, 20); g.lineStyle(1, dk(c, 40)); g.lineBetween(18, 28, 26, 36); break;
        case 'offering_box': box(26, 20); g.fillStyle(0xc9a227); g.fillRect(21, 40, 6, 5); g.fillStyle(0x2a3a3a); g.fillRect(14, 36, 20, 2); break;
        case 'offering_basket': g.fillStyle(dk(c, 20)); g.fillEllipse(24, 46, 30, 18); g.fillStyle(c); g.fillEllipse(24, 44, 28, 15); g.lineStyle(1, dk(c, 35)); for (let i = 0; i < 5; i++) g.lineBetween(12 + i * 6, 38, 14 + i * 6, 52); g.fillStyle(0xc04040); g.fillCircle(19, 37, 3); g.fillStyle(0xe8c040); g.fillCircle(27, 36, 3); break;
        case 'jade_box': box(28, 22); g.fillStyle(0xd0ffe8, 0.8); g.fillRect(14, 36, 20, 2); g.fillStyle(0xffd060); g.fillCircle(24, 44, 3); g.fillStyle(0xffffff, 0.9); g.fillCircle(13, 35, 1.6); break;
        case 'egg_sac': g.fillStyle(dk(c, 20)); g.fillEllipse(24, 40, 28, 28); g.fillStyle(c); g.fillEllipse(22, 38, 24, 24); g.fillStyle(0xffc0e0, 0.5); g.fillCircle(17, 33, 4); g.fillCircle(28, 42, 3); g.lineStyle(1.5, dk(c, 40)); g.strokeEllipse(24, 40, 28, 28); break;
        case 'abyss_reliquary': box(28, 26); g.fillStyle(0x1a0a2a); g.fillRect(14, 34, 20, 14); g.fillStyle(0xd0a0ff); g.fillEllipse(24, 41, 10, 5); g.fillStyle(0x1a0a2a); g.fillCircle(24, 41, 2); break;
        default: jar(24, 28);
      }
    });
    // 잔해: 깨진 조각 몇 개
    bake(scene, `brk_rubble_${t.id}`, BRK_W, BRK_H, (g) => {
      g.fillStyle(0x000000, 0.25); g.fillEllipse(24, 54, 34, 9);
      const pts = [[14, 52, 7, 4], [26, 54, 9, 5], [34, 50, 6, 4], [20, 48, 5, 3], [30, 56, 5, 3]];
      for (const [x, y, w, h] of pts) { g.fillStyle(dk(c, 10 + (x % 3) * 8)); g.fillEllipse(x, y, w, h); }
    });
  }
}
