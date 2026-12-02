// 아이템 아이콘을 2D 캔버스에 코드로 그린다. 인벤토리(DOM)와 바닥 아이템(Phaser 텍스처) 모두 사용.
import { consumableDef } from '../core/items';
import { getBase, getRune } from '../core/data';
import type { Item } from '../core/types';

export const CELL = 34;
const cache = new Map<string, HTMLCanvasElement>();

type Ctx = CanvasRenderingContext2D;

const metal = (c: Ctx, x: number, y: number, w: number, h: number) => {
  const g = c.createLinearGradient(x, y, x + w, y);
  g.addColorStop(0, '#6c7580'); g.addColorStop(0.5, '#dfe6ee'); g.addColorStop(1, '#7d8792');
  return g;
};

function drawEquip(c: Ctx, icon: string, W: number, H: number) {
  const cx = W / 2;
  c.lineJoin = 'round';
  switch (icon) {
    case 'sword': {
      c.fillStyle = metal(c, cx - 5, 0, 10, 0);
      c.beginPath(); c.moveTo(cx, 6); c.lineTo(cx + 5, 14); c.lineTo(cx + 5, H - 30); c.lineTo(cx - 5, H - 30); c.lineTo(cx - 5, 14); c.fill();
      c.fillStyle = '#c9a227'; c.fillRect(cx - 12, H - 30, 24, 5);
      c.fillStyle = '#5b3b1e'; c.fillRect(cx - 3, H - 25, 6, 16);
      c.fillStyle = '#c9a227'; c.beginPath(); c.arc(cx, H - 7, 4, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'greatsword': {
      c.fillStyle = metal(c, cx - 8, 0, 16, 0);
      c.beginPath(); c.moveTo(cx, 4); c.lineTo(cx + 8, 16); c.lineTo(cx + 8, H - 34); c.lineTo(cx - 8, H - 34); c.lineTo(cx - 8, 16); c.fill();
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(cx - 1, 14, 2, H - 50);
      c.fillStyle = '#c9a227'; c.fillRect(cx - 20, H - 34, 40, 6);
      c.fillStyle = '#5b3b1e'; c.fillRect(cx - 3, H - 28, 6, 20);
      c.fillStyle = '#c9a227'; c.beginPath(); c.arc(cx, H - 6, 4, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'spear': {
      c.fillStyle = '#6a4a2a'; c.fillRect(cx - 2.5, 26, 5, H - 30);
      c.fillStyle = metal(c, cx - 7, 0, 14, 0);
      c.beginPath(); c.moveTo(cx, 3); c.lineTo(cx + 7, 22); c.lineTo(cx, 30); c.lineTo(cx - 7, 22); c.fill();
      c.fillStyle = '#c9a227'; c.fillRect(cx - 5, 29, 10, 3);
      break;
    }
    case 'bow': {
      c.strokeStyle = '#8a5a2a'; c.lineWidth = 5;
      c.beginPath(); c.moveTo(cx - 4, 6); c.quadraticCurveTo(cx + 16, H / 2, cx - 4, H - 6); c.stroke();
      c.strokeStyle = '#e8e0c8'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(cx - 4, 6); c.lineTo(cx - 4, H - 6); c.stroke();
      c.fillStyle = '#c9a227'; c.fillRect(cx + 2, H / 2 - 6, 5, 12);
      break;
    }
    case 'scroll': {
      c.fillStyle = '#e8dcb0'; c.fillRect(W * 0.2, H * 0.2, W * 0.6, H * 0.6);
      c.fillStyle = '#b89a60'; c.fillRect(W * 0.15, H * 0.16, W * 0.7, 4); c.fillRect(W * 0.15, H * 0.8, W * 0.7, 4);
      c.fillStyle = '#6a4a2a'; for (let i = 0; i < 3; i++) c.fillRect(W * 0.28, H * (0.32 + i * 0.13), W * 0.44, 2);
      c.fillStyle = '#9fd0ff'; c.beginPath(); c.arc(cx, H * 0.5, 3, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'chest1': case 'chest2': case 'chest3': {
      const col = icon === 'chest3' ? '#7a3aa8' : icon === 'chest2' ? '#3a6aa8' : '#6a4a2a';
      c.fillStyle = col; c.fillRect(W * 0.1, H * 0.32, W * 0.8, H * 0.56);
      c.fillStyle = '#2a1e12'; c.fillRect(W * 0.1, H * 0.48, W * 0.8, 4);
      c.fillStyle = '#c9a227'; c.fillRect(W * 0.1, H * 0.3, W * 0.8, 4); c.fillRect(cx - 5, H * 0.44, 10, 12);
      c.strokeStyle = '#ffd860'; c.lineWidth = 1; c.strokeRect(W * 0.1, H * 0.32, W * 0.8, H * 0.56);
      c.fillStyle = 'rgba(160,120,255,.6)'; c.font = `${Math.round(H * 0.3)}px serif`; c.textAlign = 'center'; c.fillText('✦', cx, H * 0.26);
      break;
    }
    case 'axe': {
      c.fillStyle = '#6a4a2a'; c.fillRect(cx - 3, 10, 6, H - 14);
      c.fillStyle = metal(c, cx - 26, 0, 52, 0);
      c.beginPath(); c.moveTo(cx + 2, 12); c.quadraticCurveTo(cx + 30, 8, cx + 28, 44); c.quadraticCurveTo(cx + 16, 34, cx + 2, 38); c.fill();
      c.beginPath(); c.moveTo(cx - 2, 16); c.quadraticCurveTo(cx - 20, 18, cx - 18, 36); c.lineTo(cx - 2, 32); c.fill();
      break;
    }
    case 'mace': {
      c.fillStyle = '#5b3b1e'; c.fillRect(cx - 3, 30, 6, H - 36);
      c.fillStyle = metal(c, cx - 11, 0, 22, 0);
      c.beginPath(); c.arc(cx, 22, 11, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#9aa4ae';
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; c.fillRect(cx + Math.cos(a) * 12 - 3, 22 + Math.sin(a) * 12 - 3, 6, 6); }
      c.fillStyle = '#c9a227'; c.fillRect(cx - 6, H - 10, 12, 4);
      break;
    }
    case 'cap': {
      c.fillStyle = '#8a5a30'; c.beginPath(); c.ellipse(cx, H * 0.62, W * 0.38, H * 0.36, 0, Math.PI, 0); c.fill();
      c.fillStyle = '#6a4220'; c.fillRect(cx - W * 0.42, H * 0.6, W * 0.84, 8);
      break;
    }
    case 'helm': case 'greathelm': {
      c.fillStyle = metal(c, cx - W * 0.36, 0, W * 0.72, 0);
      c.beginPath(); c.ellipse(cx, H * 0.55, W * 0.36, H * 0.4, 0, Math.PI, 0); c.fill();
      c.fillRect(cx - W * 0.36, H * 0.55, W * 0.72, icon === 'greathelm' ? H * 0.3 : H * 0.14);
      c.fillStyle = '#1a1a1a';
      if (icon === 'greathelm') { c.fillRect(cx - W * 0.25, H * 0.55, W * 0.5, 4); c.fillRect(cx - 2, H * 0.55, 4, H * 0.2); }
      else c.fillRect(cx - 3, H * 0.45, 6, H * 0.25);
      break;
    }
    case 'robe': case 'chain': case 'plate': {
      const col = icon === 'robe' ? '#7a6a4a' : icon === 'chain' ? '#8a929c' : '#b8c2cc';
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(cx - W * 0.42, H * 0.12); c.lineTo(cx - W * 0.16, H * 0.06); c.lineTo(cx, H * 0.16); c.lineTo(cx + W * 0.16, H * 0.06);
      c.lineTo(cx + W * 0.42, H * 0.12); c.lineTo(cx + W * 0.36, H * 0.4); c.lineTo(cx + W * 0.3, H * 0.4); c.lineTo(cx + W * 0.3, H * 0.92);
      c.lineTo(cx - W * 0.3, H * 0.92); c.lineTo(cx - W * 0.3, H * 0.4); c.lineTo(cx - W * 0.36, H * 0.4); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1;
      if (icon === 'chain') for (let y = H * 0.2; y < H * 0.9; y += 5) { c.beginPath(); c.moveTo(cx - W * 0.28, y); c.lineTo(cx + W * 0.28, y); c.stroke(); }
      if (icon === 'plate') { c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(cx - 2, H * 0.18, 4, H * 0.7); }
      if (icon === 'robe') { c.fillStyle = '#5a4a2a'; c.fillRect(cx - W * 0.3, H * 0.55, W * 0.6, 5); }
      break;
    }
    case 'buckler': case 'round': {
      c.fillStyle = icon === 'buckler' ? '#8a929c' : '#7a4f2a';
      c.beginPath(); c.arc(cx, H / 2, Math.min(W, H) * 0.4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#c9a227'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#c9a227'; c.beginPath(); c.arc(cx, H / 2, 5, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'tower': {
      c.fillStyle = '#5a6a8a';
      c.beginPath(); c.moveTo(cx - W * 0.38, H * 0.08); c.lineTo(cx + W * 0.38, H * 0.08); c.lineTo(cx + W * 0.38, H * 0.7);
      c.lineTo(cx, H * 0.94); c.lineTo(cx - W * 0.38, H * 0.7); c.closePath(); c.fill();
      c.strokeStyle = '#c9c9c9'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#c9a227'; c.fillRect(cx - 3, H * 0.2, 6, H * 0.5); c.fillRect(cx - W * 0.2, H * 0.36, W * 0.4, 6);
      break;
    }
    case 'gloves': case 'chaingloves': case 'gauntlets': {
      const col = icon === 'gloves' ? '#8a5a30' : icon === 'chaingloves' ? '#8a929c' : '#b8c2cc';
      c.fillStyle = col;
      c.beginPath(); c.roundRect(cx - W * 0.28, H * 0.3, W * 0.5, H * 0.5, 6); c.fill();
      for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(cx - W * 0.28 + i * W * 0.125, H * 0.1, W * 0.1, H * 0.28, 3); c.fill(); }
      c.beginPath(); c.roundRect(cx + W * 0.18, H * 0.36, W * 0.16, H * 0.14, 4); c.fill();
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(cx - W * 0.3, H * 0.74, W * 0.54, H * 0.12);
      break;
    }
    default:
      c.fillStyle = '#888'; c.fillRect(4, 4, W - 8, H - 8);
  }
}

function drawRune(c: Ctx, glyph: string, W: number, H: number) {
  const g = c.createRadialGradient(W * 0.4, H * 0.35, 2, W / 2, H / 2, W * 0.6);
  g.addColorStop(0, '#5a5560'); g.addColorStop(1, '#25222a');
  c.fillStyle = g;
  c.beginPath(); c.roundRect(3, 3, W - 6, H - 6, 8); c.fill();
  c.strokeStyle = '#7a6a50'; c.lineWidth = 1.5; c.stroke();
  c.shadowColor = '#ff8c1a'; c.shadowBlur = 8;
  c.fillStyle = '#ffb050';
  c.font = `bold ${Math.round(H * 0.62)}px "Segoe UI Historic", "Segoe UI Symbol", "Noto Sans Runic", serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(glyph, W / 2, H / 2 + 1);
  c.shadowBlur = 0;
}

/** 아이콘 캐시 키 */
function iconKey(item: Item) {
  if (item.kind === 'rune') return `rune:${item.runeId}`;
  if (item.kind === 'consumable') return `cons:${item.cid}:${item.tier ?? 0}`;
  return `eq:${item.baseId}`;
}

export function iconCanvas(item: Item): HTMLCanvasElement {
  const key = iconKey(item);
  let cv = cache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  if (item.kind === 'rune') {
    cv.width = CELL; cv.height = CELL;
    drawRune(cv.getContext('2d')!, getRune(item.runeId).glyph, CELL, CELL);
  } else if (item.kind === 'consumable') {
    const d = consumableDef(item.cid);
    cv.width = d.w * CELL; cv.height = d.h * CELL;
    drawEquip(cv.getContext('2d')!, item.cid === 'sealed_chest' ? `chest${item.tier ?? 1}` : d.icon, cv.width, cv.height);
  } else {
    const b = getBase(item.baseId);
    cv.width = b.w * CELL; cv.height = b.h * CELL;
    drawEquip(cv.getContext('2d')!, b.icon, cv.width, cv.height);
  }
  cache.set(key, cv);
  return cv;
}

export function iconUrl(item: Item) { return iconCanvas(item).toDataURL(); }
const urlCache = new Map<string, string>();
export function iconUrlCached(item: Item) {
  const key = iconKey(item);
  let u = urlCache.get(key);
  if (!u) { u = iconUrl(item); urlCache.set(key, u); }
  return u;
}
/** Phaser 텍스처 키 (바닥 아이템용) */
export function ensureIconTexture(scene: Phaser.Scene, item: Item): string {
  const key = `icon_${iconKey(item).replace(/:/g, '_')}`;
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, iconCanvas(item));
  return key;
}
