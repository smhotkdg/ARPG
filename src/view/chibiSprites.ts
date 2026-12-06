// v0.19.0 손 분리형 몸체(칩) 아틀라스 'chibi' + 무기 32방향 회전본 'wpn32_<id>' 로드 (scripts/sprites/chibi.mjs가 만든 assets/sprites/chibi/*)
import Phaser from 'phaser';
import CHIBI from '../../assets/sprites/chibi/chibi.json';
import W32 from '../../assets/sprites/chibi/weapons32.json';
import chibiPng from '../../assets/sprites/chibi/chibi.png?url';
import chibiJson from '../../assets/sprites/chibi/chibi.json?url';

const rotPngs = import.meta.glob('../../assets/sprites/chibi/*_rot32.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface ChibiMeta {
  cell: number; foot: [number, number]; dirs: string[]; anims: Record<string, number>;
  chest: Record<string, { x: number; y: number }>; height: Record<string, number>; width: Record<string, number>;
}
export const chibiMeta = (CHIBI as unknown as { meta: ChibiMeta }).meta;
export const weapons32 = W32 as unknown as Record<string, { size: [number, number]; cell: number; dirs: number }>;

export function preloadChibiSprites(scene: Phaser.Scene) {
  scene.load.atlas('chibi', chibiPng, chibiJson);
  for (const [id, m] of Object.entries(weapons32)) {
    const url = rotPngs[`../../assets/sprites/chibi/${id}_rot32.png`];
    if (url) scene.load.spritesheet(`wpn32_${id}`, url, { frameWidth: m.cell, frameHeight: m.cell });
  }
}
export function setChibiFilters(scene: Phaser.Scene) {
  for (const k of ['chibi', ...Object.keys(weapons32).map((id) => `wpn32_${id}`)]) if (scene.textures.exists(k)) scene.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
}
