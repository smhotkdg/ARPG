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
    case 'relic': {
      c.fillStyle = '#6a5a40'; c.beginPath(); c.ellipse(cx, H * 0.58, W * 0.32, H * 0.3, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#8a7a58'; c.beginPath(); c.ellipse(cx - W * 0.06, H * 0.5, W * 0.18, H * 0.16, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(30,20,10,.6)'; c.font = `${Math.round(H * 0.34)}px "Segoe UI Historic", serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', cx, H * 0.6);
      c.strokeStyle = '#c9a227'; c.lineWidth = 1; c.beginPath(); c.ellipse(cx, H * 0.58, W * 0.32, H * 0.3, 0, 0, Math.PI * 2); c.stroke();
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
    // ---- v0.8.0 원정대 장비 ----
    case 'machete': case 'sabre': {
      c.fillStyle = metal(c, cx - 6, 0, 12, 0);
      if (icon === 'sabre') { c.beginPath(); c.moveTo(cx - 3, H - 28); c.quadraticCurveTo(cx + 10, H * 0.4, cx + 2, 6); c.lineTo(cx + 5, 8); c.quadraticCurveTo(cx + 13, H * 0.4, cx + 3, H - 28); c.fill(); }
      else { c.beginPath(); c.moveTo(cx - 4, H - 28); c.lineTo(cx - 4, 14); c.quadraticCurveTo(cx + 2, 4, cx + 7, 10); c.lineTo(cx + 5, H - 28); c.fill(); }
      c.fillStyle = '#4a2e18'; c.fillRect(cx - 4, H - 28, 9, 20);
      c.fillStyle = '#c9a227'; c.fillRect(cx - 7, H - 29, 15, 3);
      break;
    }
    case 'cleaver': {
      c.fillStyle = '#5b3b1e'; c.fillRect(cx - 3, H - 34, 6, 30);
      c.fillStyle = metal(c, cx - 14, 0, 28, 0);
      c.beginPath(); c.moveTo(cx - 8, H - 34); c.lineTo(cx - 10, 10); c.quadraticCurveTo(cx + 6, 2, cx + 14, 14); c.lineTo(cx + 8, H - 34); c.fill();
      c.fillStyle = 'rgba(120,60,20,.35)'; c.fillRect(cx - 6, 30, 10, 18);   // 녹
      break;
    }
    case 'pickaxe': {
      c.fillStyle = '#6a4a2a'; c.fillRect(cx - 3, 18, 6, H - 22);
      c.fillStyle = metal(c, 0, 0, W, 0);
      c.beginPath(); c.moveTo(cx - W * 0.42, 26); c.quadraticCurveTo(cx, 6, cx + W * 0.42, 26); c.lineTo(cx + W * 0.42, 30); c.quadraticCurveTo(cx, 14, cx - W * 0.42, 30); c.fill();
      break;
    }
    case 'crowbar': {
      c.fillStyle = '#7a3a2a'; c.fillRect(cx - 3, 12, 6, H - 18);
      c.strokeStyle = '#7a3a2a'; c.lineWidth = 6; c.beginPath(); c.arc(cx + 6, 14, 8, Math.PI, Math.PI * 1.9); c.stroke();
      break;
    }
    case 'harpoon': {
      c.fillStyle = '#6a4a2a'; c.fillRect(cx - 2.5, 24, 5, H - 28);
      c.fillStyle = metal(c, cx - 8, 0, 16, 0);
      c.beginPath(); c.moveTo(cx, 3); c.lineTo(cx + 5, 22); c.lineTo(cx + 9, 18); c.lineTo(cx + 3, 30); c.lineTo(cx - 3, 30); c.lineTo(cx - 9, 18); c.lineTo(cx - 5, 22); c.fill();
      c.strokeStyle = '#c8b890'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx + 3, 34); c.quadraticCurveTo(cx + 12, H * 0.6, cx + 4, H - 8); c.stroke();
      break;
    }
    case 'revolver': case 'rifle': case 'shotgun': {
      const long = icon !== 'revolver';
      c.fillStyle = '#5a3a20'; c.beginPath(); c.roundRect(cx - 6, H - (long ? 36 : 30), 12, long ? 30 : 22, 4); c.fill();  // 개머리/손잡이
      c.fillStyle = metal(c, cx - 4, 0, 8, 0);
      c.fillRect(cx - 3, long ? 6 : H * 0.3, icon === 'shotgun' ? 7 : 5, long ? H - 40 : H * 0.42);
      if (icon === 'shotgun') c.fillRect(cx + 4, 6, 4, H - 40);
      if (icon === 'revolver') { c.fillStyle = '#6a6a70'; c.beginPath(); c.arc(cx, H * 0.62, 7, 0, Math.PI * 2); c.fill(); }
      break;
    }
    case 'minercap': {
      c.fillStyle = '#6a5a3a'; c.beginPath(); c.ellipse(cx, H * 0.6, W * 0.36, H * 0.3, 0, Math.PI, 0); c.fill();
      c.fillRect(cx - W * 0.42, H * 0.58, W * 0.84, 6);
      c.fillStyle = '#ffd860'; c.beginPath(); c.arc(cx, H * 0.42, 5, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'pith': case 'pith2': {
      c.fillStyle = icon === 'pith2' ? '#f4ecd0' : '#e8dcb8';
      c.beginPath(); c.ellipse(cx, H * 0.66, W * 0.46, H * 0.12, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(cx, H * 0.55, W * 0.3, H * 0.3, 0, Math.PI, 0); c.fill();
      c.fillStyle = icon === 'pith2' ? '#8a2a20' : '#9a845a'; c.fillRect(cx - W * 0.3, H * 0.5, W * 0.6, 4);
      break;
    }
    case 'khaki': case 'vest': case 'duster': {
      const col = icon === 'khaki' ? '#b09a68' : icon === 'vest' ? '#7a5030' : '#8a7a5a';
      c.fillStyle = col;
      c.beginPath(); c.moveTo(cx - W * 0.3, H * 0.12); c.lineTo(cx + W * 0.3, H * 0.12); c.lineTo(cx + W * 0.42, H * (icon === 'duster' ? 0.95 : 0.85)); c.lineTo(cx - W * 0.42, H * (icon === 'duster' ? 0.95 : 0.85)); c.fill();
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(cx - 1, H * 0.14, 2, H * 0.7);
      if (icon !== 'vest') { c.fillStyle = col; c.fillRect(cx - W * 0.48, H * 0.14, W * 0.14, H * 0.4); c.fillRect(cx + W * 0.34, H * 0.14, W * 0.14, H * 0.4); }
      c.fillStyle = '#c9a227'; c.fillRect(cx - W * 0.2, H * 0.3, 5, 5);
      break;
    }
    case 'plate_shield': {
      c.fillStyle = '#7a7e84'; c.beginPath(); c.roundRect(W * 0.14, H * 0.12, W * 0.72, H * 0.76, 6); c.fill();
      c.fillStyle = '#4a4e54'; for (const [x, y] of [[0.22, 0.2], [0.72, 0.2], [0.22, 0.78], [0.72, 0.78]]) { c.beginPath(); c.arc(W * x, H * y, 3, 0, Math.PI * 2); c.fill(); }
      break;
    }
    case 'lantern': case 'lantern_small': {
      const g = c.createRadialGradient(cx, H * 0.55, 2, cx, H * 0.55, W * 0.5);
      g.addColorStop(0, 'rgba(255,220,120,.9)'); g.addColorStop(1, 'rgba(255,160,40,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = '#3a2a1a'; c.fillRect(cx - W * 0.22, H * 0.28, W * 0.44, 4); c.fillRect(cx - W * 0.22, H * 0.78, W * 0.44, 5);
      c.strokeStyle = '#3a2a1a'; c.lineWidth = 3; c.strokeRect(cx - W * 0.2, H * 0.3, W * 0.4, H * 0.48);
      c.beginPath(); c.arc(cx, H * 0.24, W * 0.12, Math.PI, 0); c.stroke();
      c.fillStyle = '#ffcf60'; c.beginPath(); c.ellipse(cx, H * 0.55, 4, 9, 0, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'gloves': case 'chaingloves': case 'gauntlets': case 'workgloves': case 'brassgloves': {
      const col = icon === 'gloves' ? '#8a5a30' : icon === 'workgloves' ? '#b0a070' : icon === 'brassgloves' ? '#b8963a' : icon === 'chaingloves' ? '#8a929c' : '#b8c2cc';
      c.fillStyle = col;
      c.beginPath(); c.roundRect(cx - W * 0.28, H * 0.3, W * 0.5, H * 0.5, 6); c.fill();
      for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(cx - W * 0.28 + i * W * 0.125, H * 0.1, W * 0.1, H * 0.28, 3); c.fill(); }
      c.beginPath(); c.roundRect(cx + W * 0.18, H * 0.36, W * 0.16, H * 0.14, 4); c.fill();
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(cx - W * 0.3, H * 0.74, W * 0.54, H * 0.12);
      break;
    }
    // ---------- v0.12.0 장신구 · 새 베이스 ----------
    case 'keffiyeh': {
      c.fillStyle = '#e8dcb8'; c.beginPath(); c.ellipse(cx, H * 0.45, W * 0.36, H * 0.3, 0, Math.PI, 0); c.fill();
      c.fillRect(cx - W * 0.36, H * 0.45, W * 0.72, H * 0.12);
      c.fillStyle = '#b04a3a'; for (let i = 0; i < 4; i++) c.fillRect(cx - W * 0.3 + i * W * 0.16, H * 0.3, W * 0.06, H * 0.27);
      c.fillStyle = '#e8dcb8'; c.beginPath(); c.moveTo(cx + W * 0.2, H * 0.55); c.lineTo(cx + W * 0.36, H * 0.88); c.lineTo(cx + W * 0.08, H * 0.6); c.fill();
      c.fillStyle = '#2a1a10'; c.fillRect(cx - W * 0.36, H * 0.43, W * 0.72, 3);
      break;
    }
    case 'pendant': case 'charm': case 'scarab_amulet': case 'locket': case 'idol': {
      c.strokeStyle = '#c9a227'; c.lineWidth = 1.6; c.beginPath(); c.arc(cx, H * 0.18, W * 0.3, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
      const col = icon === 'pendant' ? '#dfe6ee' : icon === 'charm' ? '#c04a3a' : icon === 'scarab_amulet' ? '#3aa8a0' : icon === 'locket' ? '#b8963a' : '#8a5ac0';
      c.fillStyle = col; c.beginPath();
      if (icon === 'idol') { c.roundRect(cx - 5, H * 0.45, 10, H * 0.42, 3); }
      else if (icon === 'scarab_amulet') { c.ellipse(cx, H * 0.66, W * 0.2, H * 0.22, 0, 0, Math.PI * 2); }
      else c.arc(cx, H * 0.64, W * 0.2, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(cx - 3, H * 0.58, 2, 0, Math.PI * 2); c.fill();
      if (icon === 'locket') { c.strokeStyle = '#3a2a1a'; c.beginPath(); c.moveTo(cx, H * 0.52); c.lineTo(cx + 3, H * 0.68); c.stroke(); }
      break;
    }
    case 'signet': case 'ring_brass': case 'ring_bone': case 'ring_gem': case 'ring_gold': {
      const band = icon === 'ring_bone' ? '#e8dcb8' : icon === 'ring_brass' ? '#b8963a' : icon === 'ring_gold' ? '#ffd860' : '#c9a227';
      c.strokeStyle = band; c.lineWidth = 4; c.beginPath(); c.arc(cx, H * 0.6, W * 0.26, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.beginPath(); c.arc(cx, H * 0.6, W * 0.2, 0, Math.PI * 2); c.stroke();
      if (icon === 'signet') { c.fillStyle = '#c9a227'; c.fillRect(cx - 6, H * 0.18, 12, 10); c.fillStyle = '#5a3a10'; c.fillRect(cx - 2, H * 0.21, 4, 4); }
      if (icon === 'ring_gem') { c.fillStyle = '#40c8c0'; c.beginPath(); c.arc(cx, H * 0.3, 5, 0, Math.PI * 2); c.fill(); }
      break;
    }
    case 'belt_rope': case 'belt': case 'bandolier': case 'belt_medic': {
      const col = icon === 'belt_rope' ? '#b8a070' : icon === 'belt_medic' ? '#d8d0c0' : '#6a4a2a';
      c.fillStyle = col; c.fillRect(2, H * 0.36, W - 4, H * 0.3);
      c.fillStyle = '#c9a227'; c.fillRect(cx - 6, H * 0.3, 12, H * 0.42); c.fillStyle = col; c.fillRect(cx - 3, H * 0.4, 6, H * 0.22);
      if (icon === 'bandolier') { c.fillStyle = '#b8963a'; for (let i = 0; i < 6; i++) c.fillRect(6 + i * (W - 12) / 6, H * 0.18, 4, H * 0.24); }
      if (icon === 'belt_medic') { c.fillStyle = '#c03030'; c.fillRect(W * 0.18, H * 0.42, 8, 3); c.fillRect(W * 0.18 + 2.5, H * 0.36, 3, 15); }
      if (icon === 'belt_rope') { c.strokeStyle = '#8a6a40'; c.lineWidth = 1; for (let x = 6; x < W - 4; x += 6) { c.beginPath(); c.moveTo(x, H * 0.36); c.lineTo(x + 4, H * 0.66); c.stroke(); } }
      break;
    }
    case 'boots': case 'boots_heavy': case 'boots_tall': case 'boots_wade': case 'boots_climb': {
      const col = icon === 'boots_wade' ? '#4a5a4a' : icon === 'boots_tall' ? '#3a2416' : icon === 'boots_climb' ? '#8a6a40' : icon === 'boots_heavy' ? '#4a3a2a' : '#b08a5a';
      const top = icon === 'boots_tall' || icon === 'boots_wade' ? H * 0.1 : H * 0.3;
      for (const ox of [-W * 0.22, W * 0.1]) {
        c.fillStyle = col; c.beginPath(); c.roundRect(cx + ox - 2, top, W * 0.18, H * 0.8 - top, 3); c.fill();
        c.beginPath(); c.roundRect(cx + ox - 2, H * 0.66, W * 0.3, H * 0.16, 4); c.fill();
        c.fillStyle = '#1e140c'; c.fillRect(cx + ox - 2, H * 0.8, W * 0.3, 3);
        if (icon === 'boots_heavy') { c.fillStyle = '#c0c8d0'; for (let i = 0; i < 3; i++) c.fillRect(cx + ox + i * 5, H * 0.83, 2, 2); }
        if (icon === 'boots_climb') { c.strokeStyle = '#e8dcb8'; c.lineWidth = 1; for (let y = top + 4; y < H * 0.62; y += 5) { c.beginPath(); c.moveTo(cx + ox, y); c.lineTo(cx + ox + W * 0.14, y + 2); c.stroke(); } }
      }
      break;
    }
    default:
      c.fillStyle = '#888'; c.fillRect(4, 4, W - 8, H - 8);
  }
}

/** 고대 석판: 하급 사암 · 중급 청록 유약 · 상급 보랏빛 흑요석 위에 문양 */
const TABLET_STONE: Record<string, [string, string, string]> = {
  lesser: ['#c8a86a', '#7a5e34', '#4a2e10'], middle: ['#3aa8a0', '#14504c', '#e8fff8'], greater: ['#6a4a9a', '#1e1030', '#d8b0ff'],
};
function drawRune(c: Ctx, glyph: string, W: number, H: number, tier = 'lesser') {
  const [hi, lo, ink] = TABLET_STONE[tier] ?? TABLET_STONE.lesser;
  const g = c.createRadialGradient(W * 0.4, H * 0.35, 2, W / 2, H / 2, W * 0.6);
  g.addColorStop(0, hi); g.addColorStop(1, lo);
  c.fillStyle = g;
  c.beginPath(); c.roundRect(3, 3, W - 6, H - 6, 8); c.fill();
  c.strokeStyle = '#7a6a50'; c.lineWidth = 1.5; c.stroke();
  c.shadowColor = tier === 'greater' ? '#b070ff' : tier === 'middle' ? '#60e0d0' : '#ff9a40'; c.shadowBlur = 8;
  c.fillStyle = ink;
  c.font = `bold ${Math.round(H * 0.62)}px "Segoe UI Historic", "Segoe UI Symbol", "Noto Sans Runic", serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(glyph, W / 2, H / 2 + 1);
  c.shadowBlur = 0;
}

/** 아이콘 캐시 키 */
function iconKey(item: Item) {
  if (item.kind === 'rune') return `rune:${item.runeId}`;
  if (item.kind === 'consumable') return `cons:${item.cid}:${item.tier ?? 0}:${item.relic?.size ?? 0}`;
  return `eq:${item.baseId}`;
}

export function iconCanvas(item: Item): HTMLCanvasElement {
  const key = iconKey(item);
  let cv = cache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  if (item.kind === 'rune') {
    cv.width = CELL; cv.height = CELL;
    drawRune(cv.getContext('2d')!, getRune(item.runeId).glyph, CELL, CELL, getRune(item.runeId).tier);
  } else if (item.kind === 'consumable') {
    const d = consumableDef(item.cid);
    const sz = item.relic ? item.relic.size : 0;
    cv.width = (sz || d.w) * CELL; cv.height = (sz || d.h) * CELL;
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
