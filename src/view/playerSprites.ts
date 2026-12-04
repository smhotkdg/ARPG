// v0.14.0 플레이어 도트 스프라이트 로드 (scripts/sprites/*.mjs가 만든 assets/sprites/*)
// 몸체 아틀라스 'player' · 손 덮개 'player_hands' · 무기 회전본 'wpn_<id>' (16방향 가로 띠) · 보조구 'off_<id>'
import Phaser from 'phaser';
import ANCHORS from '../data/weaponAnchors.json';
import WEAPON_META from '../../assets/sprites/weapons/weapons.json';
import playerPng from '../../assets/sprites/player/player.png?url';
import playerJson from '../../assets/sprites/player/player.json?url';
import handsPng from '../../assets/sprites/player/hands.png?url';
import handsJson from '../../assets/sprites/player/hands.json?url';

const weaponPngs = import.meta.glob('../../assets/sprites/weapons/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface AnchorPoint { x: number; y: number; angle: number }
export interface FrameAnchor { mainHand: AnchorPoint; offHand: AnchorPoint; weaponLayer: 'front' | 'back'; edited?: boolean }
export interface WeaponDef { grip: { x: number; y: number }; tip: { x: number; y: number }; twoHanded: boolean; attackAnim: string; size: [number, number]; edited?: boolean }
export interface AnchorData {
  anims: Record<string, { frames: number; cell: [number, number]; foot: [number, number] }>;
  frames: Record<string, FrameAnchor>;
  weapons: Record<string, WeaponDef | { offhand: true; size: [number, number]; grip: { x: number; y: number } }>;
  weaponTypes: Record<string, string>;
  byBase: Record<string, string>;
  offhands: Record<string, string>;
}
export const anchors = ANCHORS as unknown as AnchorData;
export const weaponMeta = WEAPON_META as unknown as Record<string, { size: [number, number]; rot?: { cell: number; dirs: number } }>;

export const ROT_DIRS = 16;
export const rotIndex = (angle: number) => ((Math.round(angle / (360 / ROT_DIRS)) % ROT_DIRS) + ROT_DIRS) % ROT_DIRS;

/** 회전 프레임 d 안에서 쥐는 점 위치 (편집된 grip 기준으로 다시 계산 — scripts/sprites/matrix.mjs와 같은 식) */
export function rotatedGrip(id: string, d: number, grip = (anchors.weapons[id] as WeaponDef).grip) {
  const m = weaponMeta[id]; const S = m.rot!.cell;
  const a = d * (360 / ROT_DIRS) * Math.PI / 180;
  const gx = grip.x + 0.5 - m.size[0] / 2, gy = grip.y + 0.5 - m.size[1] / 2;
  return { x: S / 2 + gx * Math.cos(a) - gy * Math.sin(a), y: S / 2 + gx * Math.sin(a) + gy * Math.cos(a), S };
}

export function preloadPlayerSprites(scene: Phaser.Scene) {
  scene.load.atlas('player', playerPng, playerJson);
  scene.load.atlas('player_hands', handsPng, handsJson);
  for (const [id, m] of Object.entries(weaponMeta)) {
    const rotUrl = weaponPngs[`../../assets/sprites/weapons/${id}_rot.png`];
    const url = weaponPngs[`../../assets/sprites/weapons/${id}.png`];
    if (m.rot && rotUrl) scene.load.spritesheet(`wpn_${id}`, rotUrl, { frameWidth: m.rot.cell, frameHeight: m.rot.cell });
    if (url) scene.load.image(`wpnflat_${id}`, url);
    if (url && !m.rot) scene.load.image(`off_${id}`, url);
  }
}
/** 도트가 번지지 않게 최근접 필터 */
export function setPixelFilters(scene: Phaser.Scene) {
  const keys = ['player', 'player_hands', ...Object.keys(weaponMeta).flatMap((id) => [`wpn_${id}`, `wpnflat_${id}`, `off_${id}`])];
  for (const k of keys) if (scene.textures.exists(k)) scene.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/** 장착 무기(베이스 id·무기 종류) → 무기 그림 id. 베이스 전용 그림이 없으면 무기 종류 기본 그림 */
export function weaponSpriteFor(baseId: string | undefined, weaponType: string | undefined): string | null {
  if (baseId && anchors.byBase[baseId]) return anchors.byBase[baseId];
  if (weaponType && anchors.weaponTypes[weaponType]) return anchors.weaponTypes[weaponType];
  return null;
}
export function offhandSpriteFor(baseId: string | undefined): string | null {
  if (!baseId) return null;
  return anchors.offhands[baseId] ?? null;
}
