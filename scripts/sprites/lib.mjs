// 스프라이트 파이프라인 공용 함수 (pngjs만 사용, 원본 assets/raw는 읽기만 한다)
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
export const RAW = path.join(ROOT, 'assets/raw');

/** 이미지: { w, h, data: Uint8Array RGBA } */
export function load(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  return { w: png.width, h: png.height, data: new Uint8Array(png.data) };
}
export function save(file, img) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const png = new PNG({ width: img.w, height: img.h });
  png.data = Buffer.from(img.data);
  fs.writeFileSync(file, PNG.sync.write(png));
}
export function blank(w, h) { return { w, h, data: new Uint8Array(w * h * 4) }; }
export const idx = (img, x, y) => (y * img.w + x) * 4;
export function get(img, x, y) { const i = idx(img, x, y); return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; }
export function set(img, x, y, c) { const i = idx(img, x, y); img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3] ?? 255; }
export const ALPHA_T = 128;
export const opaque = (img, x, y) => x >= 0 && y >= 0 && x < img.w && y < img.h && img.data[idx(img, x, y) + 3] >= ALPHA_T;

export function crop(img, x0, y0, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x0 + x, sy = y0 + y;
    if (sx < 0 || sy < 0 || sx >= img.w || sy >= img.h) continue;
    set(out, x, y, get(img, sx, sy));
  }
  return out;
}
/** src를 dst의 (ox, oy)에 불투명 픽셀만 덮어 그린다 */
export function blit(dst, src, ox, oy, scale = 1) {
  for (let y = 0; y < src.h * scale; y++) for (let x = 0; x < src.w * scale; x++) {
    const c = get(src, Math.floor(x / scale), Math.floor(y / scale));
    if (c[3] < ALPHA_T) continue;
    const dx = ox + x, dy = oy + y;
    if (dx < 0 || dy < 0 || dx >= dst.w || dy >= dst.h) continue;
    set(dst, dx, dy, [c[0], c[1], c[2], 255]);
  }
}
export function fill(img, c) { for (let i = 0; i < img.w * img.h; i++) img.data.set(c, i * 4); }
export function rect(img, x0, y0, w, h, c) { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < img.w && y < img.h) set(img, x, y, c); }

/** 불투명 영역 경계 상자 (없으면 null) */
export function bbox(img) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (opaque(img, x, y)) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** 8방향 연결 성분. 반환: [{ n, x, y, w, h, pixels? }] */
export function components(img, keepPixels = false) {
  const seen = new Uint8Array(img.w * img.h);
  const out = [];
  const stack = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const k = y * img.w + x;
    if (seen[k] || !opaque(img, x, y)) continue;
    seen[k] = 1; stack.push(k);
    let n = 0, x0 = x, x1 = x, y0 = y, y1 = y; const px = keepPixels ? [] : null;
    while (stack.length) {
      const c = stack.pop(); const cx = c % img.w, cy = (c - cx) / img.w; n++;
      if (px) px.push(c);
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= img.w || ny >= img.h) continue;
        const nk = ny * img.w + nx;
        if (seen[nk] || !opaque(img, nx, ny)) continue;
        seen[nk] = 1; stack.push(nk);
      }
    }
    out.push({ n, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels: px });
  }
  return out.sort((a, b) => b.n - a.n);
}

export const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
export const toHex = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
/** 지각 보정 RGB 거리 (redmean) */
export function cdist(a, b) {
  const rm = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}
export function hsl(c) {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2;
  const s = mx === mn ? 0 : l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
  let h = 0;
  if (mx !== mn) { if (mx === r) h = (g - b) / (mx - mn) + (g < b ? 6 : 0); else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4; h *= 60; }
  return [h, s, l];
}

/**
 * 블록 최빈색 축소: 목표 픽셀마다 해당 원본 블록에서 가장 많은 불투명 색(4비트 양자화 묶음의 평균)을 고른다.
 * 블록의 불투명 비율이 cover 미만이면 투명.
 */
export function blockModeDownscale(src, outW, outH, sx0, sy0, block, cover = 0.45, smooth = false) {
  const out = blank(outW, outH);
  for (let ty = 0; ty < outH; ty++) for (let tx = 0; tx < outW; tx++) {
    const ax = sx0 + tx * block, ay = sy0 + ty * block;
    const bx0 = Math.floor(ax), by0 = Math.floor(ay), bx1 = Math.ceil(ax + block), by1 = Math.ceil(ay + block);
    // 블록 가장자리 번짐을 피하려고 안쪽 70%만 본다
    const ix0 = Math.floor(ax + block * 0.15), iy0 = Math.floor(ay + block * 0.15), ix1 = Math.ceil(ax + block * 0.85), iy1 = Math.ceil(ay + block * 0.85);
    let total = 0, op = 0; const bins = new Map();
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
      if (x < 0 || y < 0 || x >= src.w || y >= src.h) { total++; continue; }
      total++;
      const c = get(src, x, y);
      if (c[3] < ALPHA_T) continue;
      op++;
      if (x < ix0 || x >= ix1 || y < iy0 || y >= iy1) continue;
      const key = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
      const b = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += c[0]; b.g += c[1]; b.b += c[2]; bins.set(key, b);
    }
    if (op / Math.max(1, total) < cover || bins.size === 0) continue;
    let best = null;
    if (smooth) {
      // 어두운 외곽선이 블록의 35% 이상이면 외곽선, 아니면 밝은 쪽 평균 (AI 질감 얼룩 제거)
      const all = [...bins.values()]; const n = all.reduce((s, b) => s + b.n, 0);
      const lum = (b) => (b.r + b.g + b.b) / (3 * b.n);
      const dark = all.filter((b) => lum(b) < 48); const dn = dark.reduce((s, b) => s + b.n, 0);
      const pick = dn / n >= 0.35 ? dark : all.filter((b) => lum(b) >= 48);
      best = pick.reduce((a, b) => ({ n: a.n + b.n, r: a.r + b.r, g: a.g + b.g, b: a.b + b.b }), { n: 0, r: 0, g: 0, b: 0 });
    } else for (const b of bins.values()) if (!best || b.n > best.n) best = b;
    set(out, tx, ty, [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n), 255]);
  }
  return out;
}

/** 팔레트 매핑 (알파 0/255) */
export function mapPalette(img, pal) {
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const c = get(img, x, y);
    if (c[3] < ALPHA_T) { set(img, x, y, [0, 0, 0, 0]); continue; }
    let best = pal[0], bd = Infinity;
    for (const p of pal) { const d = cdist(c, p); if (d < bd) { bd = d; best = p; } }
    set(img, x, y, [best[0], best[1], best[2], 255]);
  }
}

/** 외곽 1px: 투명과 맞닿은 밝은 픽셀을 외곽선 색으로 (끊긴 외곽선 메우기). 반환: 바꾼 수 */
export function fixOutline(img, outline, lumMax = 0.34) {
  const changes = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (!opaque(img, x, y)) continue;
    const edge = !opaque(img, x - 1, y) || !opaque(img, x + 1, y) || !opaque(img, x, y - 1) || !opaque(img, x, y + 1);
    if (!edge) continue;
    const l = hsl(get(img, x, y))[2];
    if (l > lumMax) changes.push([x, y]);
  }
  for (const [x, y] of changes) set(img, x, y, outline);
  return changes.length;
}

/** 외톨이 픽셀 제거 (4방향 이웃이 하나도 없는 불투명 점) */
export function removeSpecks(img) {
  let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (!opaque(img, x, y)) continue;
    let k = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (opaque(img, x + dx, y + dy)) k++;
    if (k === 0) { set(img, x, y, [0, 0, 0, 0]); n++; }
  }
  return n;
}

export function scaleNearest(img, k) {
  const out = blank(img.w * k, img.h * k);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) set(out, x, y, get(img, Math.floor(x / k), Math.floor(y / k)));
  return out;
}
/** 체크무늬 배경 위에 그린 미리보기 (투명 확인용) */
export function onChecker(img, cell = 8) {
  const out = blank(img.w, img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const c = get(img, x, y); const a = c[3] / 255;
    const bg = ((Math.floor(x / cell) + Math.floor(y / cell)) % 2) ? 70 : 92;
    set(out, x, y, [Math.round(c[0] * a + bg * (1 - a)), Math.round(c[1] * a + bg * (1 - a)), Math.round(c[2] * a + bg * (1 - a)), 255]);
  }
  return out;
}
/** 최근접 축소 (미리보기용) */
export function resizeNearest(img, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(out, x, y, get(img, Math.floor(x * img.w / w), Math.floor(y * img.h / h)));
  return out;
}
export function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
export function writeJson(file, v) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(v, null, 2) + '\n'); }
