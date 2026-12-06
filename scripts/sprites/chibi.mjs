// v0.19.0 손 분리형 몸체(칩, 팔 없음) 정리 + 무기 32방향 회전본
// 입력: assets/raw/chibi/chibi_<s|se|e|ne|n>.png (1행 × 6칸: 1~2 대기, 3~6 달리기) — 원본은 읽기만 한다
// 출력: assets/sprites/chibi/chibi.png + chibi.json(아틀라스) · assets/sprites/chibi/<무기>_rot32.png + weapons32.json
//       docs/screenshots/chibi/<방향>.png(원본 / 정리 결과 8배) · sheet.png(전체) · assets/raw-analysis/chibi-report.json
// 사용: node scripts/sprites/chibi.mjs
import fs from 'node:fs';
import path from 'node:path';
import {
  RAW, ROOT, load, save, blank, crop, blit, get, set, opaque, bbox, toHex, cdist, hsl, rect,
  blockModeDownscale, mapPalette, fixOutline, removeSpecks, scaleNearest, onChecker, resizeNearest, readJson, writeJson, ALPHA_T,
} from './lib.mjs';

const SRC = path.join(RAW, 'chibi');
const OUT = path.join(ROOT, 'assets/sprites/chibi');
const CMP = path.join(ROOT, 'docs/screenshots/chibi');
const DIRS = ['s', 'se', 'e', 'ne', 'n'];
const CELL = 48;
const TARGET_H = 40;              // 대기 1번 프레임 캐릭터 키
const FOOT_FROM_BOTTOM = 3;       // 발 기준선: 칸 바닥에서 3px 위 → y = 44
const FOOT_Y = CELL - 1 - FOOT_FROM_BOTTOM;
const FRAMES = 6;
const ANIMS = { idle: [0, 1], run: [2, 3, 4, 5] };
const report = { generated: new Date().toISOString(), targetH: TARGET_H, sheets: {}, issues: [], palette: [] };

/** 알파 이진화 사본 */
function binarized(img) { const o = { w: img.w, h: img.h, data: new Uint8Array(img.data) }; for (let i = 3; i < o.data.length; i += 4) o.data[i] = o.data[i] >= ALPHA_T ? 255 : 0; return o; }

/** 6칸 검출: 세로 투영(불투명 열)에서 빈 구간으로 나눈 덩어리. 6개보다 많으면 가까운 덩어리를 합치고, 적으면 균등 분할로 대신 */
function detectFrames(img, n = FRAMES) {
  const col = new Array(img.w).fill(0);
  for (let x = 0; x < img.w; x++) for (let y = 0; y < img.h; y++) if (opaque(img, x, y)) col[x]++;
  let runs = []; let s = -1;
  for (let x = 0; x <= img.w; x++) {
    const on = x < img.w && col[x] > 0;
    if (on && s < 0) s = x;
    if (!on && s >= 0) { runs.push([s, x - 1]); s = -1; }
  }
  // 아주 작은 조각(먼지)은 버린다
  runs = runs.filter(([a, b]) => b - a > 6 || col.slice(a, b + 1).reduce((p, q) => p + q, 0) > 40);
  while (runs.length > n) {
    let bi = 0, bg = Infinity;
    for (let i = 0; i < runs.length - 1; i++) { const g = runs[i + 1][0] - runs[i][1]; if (g < bg) { bg = g; bi = i; } }
    runs.splice(bi, 2, [runs[bi][0], runs[bi + 1][1]]);
  }
  let method = 'gap';
  if (runs.length < n) { method = 'even'; const w = img.w / n; runs = Array.from({ length: n }, (_, i) => [Math.round(i * w), Math.round((i + 1) * w) - 1]); }
  return {
    method,
    boxes: runs.map(([a, b]) => {
      const sub = crop(img, a, 0, b - a + 1, img.h); const bb = bbox(sub);
      return bb ? [a + bb.x, bb.y, bb.w, bb.h] : [a, 0, b - a + 1, img.h];
    }),
  };
}

/** 머리(위 45%) 가로 중심 — 달리기 다리 벌림에 흔들리지 않는 기준 */
function headCenterX(img) {
  const b = bbox(img); if (!b) return img.w / 2;
  let sx = 0, n = 0;
  for (let y = b.y; y < b.y + b.h * 0.45; y++) for (let x = b.x; x < b.x + b.w; x++) if (opaque(img, x, y)) { sx += x; n++; }
  return n ? sx / n : b.x + b.w / 2;
}

/** 팔레트: 모든 프레임 색을 k-means로 묶어 많이 쓴 대표색 (가까운 색은 합침) */
function extractPalette(imgs, k = 24, max = 20) {
  const pts = [];
  for (const img of imgs) for (let i = 0; i < img.w * img.h; i++) if (img.data[i * 4 + 3] >= ALPHA_T) pts.push([img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]);
  pts.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
  let cent = Array.from({ length: k }, (_, i) => pts[Math.floor((i + 0.5) * pts.length / k)].slice());
  let sizes = [];
  for (let it = 0; it < 16; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (const p of pts) { let bi = 0, bd = Infinity; cent.forEach((c, i) => { const d = cdist(p, c); if (d < bd) { bd = d; bi = i; } }); const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
    cent = acc.map((a, i) => a[3] ? [Math.round(a[0] / a[3]), Math.round(a[1] / a[3]), Math.round(a[2] / a[3])] : cent[i]);
    sizes = acc.map((a) => a[3]);
  }
  const order = cent.map((c, i) => ({ c, n: sizes[i] })).sort((a, b) => b.n - a.n);
  const out = [];
  for (const { c, n } of order) {
    if (n < pts.length * 0.003) continue;
    if (out.some((o) => cdist(o, c) < 22)) continue;
    out.push(c); if (out.length >= max) break;
  }
  return out;
}

// =============== 몸체 ===============
const raws = {}; const small = {}; const idleH = {};
for (const d of DIRS) {
  const file = path.join(SRC, `chibi_${d}.png`);
  if (!fs.existsSync(file)) { report.issues.push(`chibi_${d}.png 없음`); continue; }
  const orig = load(file); const bin = binarized(orig);
  const { method, boxes } = detectFrames(bin);
  raws[d] = { orig, bin, boxes };
  idleH[d] = boxes[0][3];
  report.sheets[d] = { size: [orig.w, orig.h], detect: method, idleH: boxes[0][3], frames: boxes.map((b) => ({ box: b })) };
}
// 시트마다 대기 1번 키로 배율을 맞춘다 (= 시트별 보정). ±8% 넘게 다른 시트는 경고
const meanH = Object.values(idleH).reduce((a, b) => a + b, 0) / Object.values(idleH).length;
for (const d of Object.keys(raws)) {
  const r = raws[d]; const scale = TARGET_H / idleH[d]; const block = 1 / scale;
  const ratio = idleH[d] / meanH;
  report.sheets[d].scale = +scale.toFixed(5); report.sheets[d].blockPx = +block.toFixed(2); report.sheets[d].heightVsMean = +ratio.toFixed(3);
  if (Math.abs(ratio - 1) > 0.08) report.issues.push(`chibi_${d}: 대기 1번 키 ${idleH[d]}px = 평균의 ${(ratio * 100).toFixed(0)}% (±8% 초과) → 보정 배율 적용`);
  small[d] = r.boxes.map(([bx, by, bw, bh]) => blockModeDownscale(r.bin, Math.ceil(bw * scale) + 2, Math.ceil(bh * scale) + 2, bx - block, by - block, block, 0.45, true));
  // 프레임별 키 차이 (대기 2번·달리기) — 원본에서 키가 크게 달라지면 기록
  r.boxes.forEach((b, i) => { const k = b[3] / idleH[d]; if (i > 0 && Math.abs(k - 1) > 0.1) report.issues.push(`chibi_${d} ${i + 1}번: 키가 1번의 ${(k * 100).toFixed(0)}%`); });
}
const PAL = extractPalette(Object.values(small).flat());
const OUTLINE = PAL.reduce((a, c) => (hsl(c)[2] < hsl(a)[2] ? c : a), PAL[0]);
report.palette = PAL.map(toHex);

const cells = {};   // `${anim}_${dir}_${i}` → 48×48
const meta = { chest: {}, height: {}, width: {} };
for (const d of Object.keys(small)) {
  const rows = [];
  small[d].forEach((img, i) => {
    mapPalette(img, PAL); removeSpecks(img); fixOutline(img, OUTLINE);
    const b = bbox(img);
    const out = blank(CELL, CELL);
    const oy = FOOT_Y - (b.y + b.h - 1);
    let ox = Math.round(CELL / 2 - headCenterX(img));
    if (b.x + ox < 0) ox = -b.x; if (b.x + b.w + ox > CELL) ox = CELL - b.x - b.w;
    if (b.y + oy < 0) report.issues.push(`chibi_${d} ${i + 1}번: 칸(48) 위로 넘침 (키 ${b.h})`);
    blit(out, img, ox, oy);
    const anim = i < 2 ? 'idle' : 'run'; const k = `${anim}_${d}_${anim === 'idle' ? i : i - 2}`;
    cells[k] = out;
    if (i === 0) { meta.height[d] = b.h; meta.width[d] = b.w; }
    report.sheets[d].frames[i].out = { key: k, h: b.h, w: b.w };
    // 비교: 원본(같은 높이로) / 정리 결과 8배
    const K = 8; const H = CELL * K; const [bx, by, bw, bh] = raws[d].boxes[i];
    const rs = (b.h * K) / bh; const rw = Math.round(bw * rs);
    const a = onChecker(resizeNearest(crop(raws[d].orig, bx, by, bw, bh), rw, Math.round(bh * rs)), 8);
    const c = onChecker(scaleNearest(out, K), 8);
    const pair = blank(rw + c.w + 16, H); rect(pair, 0, 0, pair.w, pair.h, [30, 26, 22, 255]);
    blit(pair, a, 0, (FOOT_Y + 1) * K - a.h); blit(pair, c, rw + 16, 0);
    rows.push(pair);
  });
  const w = rows.reduce((s, r) => s + r.w + 10, 0); const sheet = blank(w, CELL * 8); rect(sheet, 0, 0, sheet.w, sheet.h, [18, 16, 14, 255]);
  let x = 0; for (const r of rows) { blit(sheet, r, x, 0); x += r.w + 10; }
  save(path.join(CMP, `${d}.png`), sheet);
}
// 아틀라스: 행 = 방향, 열 = idle 0·1 + run 0~3
const dirsHave = DIRS.filter((d) => small[d]);
const atlas = blank(CELL * FRAMES, CELL * dirsHave.length);
const frames = {};
dirsHave.forEach((d, r) => {
  const keys = [...ANIMS.idle.map((_, i) => `idle_${d}_${i}`), ...ANIMS.run.map((_, i) => `run_${d}_${i}`)];
  keys.forEach((k, c) => {
    blit(atlas, cells[k], c * CELL, r * CELL);
    frames[k] = { frame: { x: c * CELL, y: r * CELL, w: CELL, h: CELL }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: CELL, h: CELL }, sourceSize: { w: CELL, h: CELL } };
  });
  // 가슴 높이: 발에서 키의 42% 위 (손 리그 기준점)
  meta.chest[d] = { x: CELL / 2, y: Math.round(FOOT_Y - meta.height[d] * 0.42) };
});
save(path.join(OUT, 'chibi.png'), atlas);
writeJson(path.join(OUT, 'chibi.json'), {
  frames,
  meta: { app: 'scripts/sprites/chibi.mjs', image: 'chibi.png', size: { w: atlas.w, h: atlas.h }, scale: '1', cell: CELL, foot: [CELL / 2, FOOT_Y], dirs: dirsHave, anims: { idle: ANIMS.idle.length, run: ANIMS.run.length }, ...meta, palette: report.palette },
});
save(path.join(CMP, 'sheet.png'), onChecker(scaleNearest(atlas, 4), 8));

// =============== 무기 32방향 회전본 (기존 정리 결과 assets/sprites/weapons/<id>.png에서) ===============
const ROT = 32;
const WDIR = path.join(ROOT, 'assets/sprites/weapons');
const anchors = readJson(path.join(ROOT, 'src/data/weaponAnchors.json'));
const w32 = {};
for (const [id, def] of Object.entries(anchors.weapons)) {
  if (def.offhand) continue;
  const flat = load(path.join(WDIR, `${id}.png`));
  const pal = []; for (let i = 0; i < flat.w * flat.h; i++) if (flat.data[i * 4 + 3] >= ALPHA_T) { const c = [flat.data[i * 4], flat.data[i * 4 + 1], flat.data[i * 4 + 2]]; if (!pal.some((p) => p[0] === c[0] && p[1] === c[1] && p[2] === c[2])) pal.push(c); }
  const K = 8; const big = scaleNearest(flat, K);
  const S = Math.ceil(Math.hypot(flat.w, flat.h)) + 4;
  const strip = blank(S * ROT, S);
  const cx = flat.w / 2, cy = flat.h / 2;
  for (let d = 0; d < ROT; d++) {
    const a = (d * 360 / ROT) * Math.PI / 180; const ca = Math.cos(a), sa = Math.sin(a);
    const bigOut = blank(S * K, S * K); const C = S * K / 2;
    for (let y = 0; y < S * K; y++) for (let x = 0; x < S * K; x++) {
      const rx = x + 0.5 - C, ry = y + 0.5 - C;
      const sx = rx * ca + ry * sa + cx * K, sy = -rx * sa + ry * ca + cy * K;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= big.w || iy >= big.h) continue;
      const c = get(big, ix, iy); if (c[3] >= ALPHA_T) set(bigOut, x, y, c);
    }
    const sm = blockModeDownscale(bigOut, S, S, 0, 0, K, 0.5);
    mapPalette(sm, pal); removeSpecks(sm);
    blit(strip, sm, d * S, 0);
  }
  save(path.join(OUT, `${id}_rot32.png`), strip);
  w32[id] = { size: [flat.w, flat.h], cell: S, dirs: ROT };
}
writeJson(path.join(OUT, 'weapons32.json'), w32);

writeJson(path.join(ROOT, 'assets/raw-analysis/chibi-report.json'), report);
console.log('dirs', dirsHave.join(','), 'palette', PAL.length);
for (const d of dirsHave) console.log(` ${d}: 감지 ${report.sheets[d].detect} · 대기 키 ${idleH[d]}px · 블록 ${report.sheets[d].blockPx}px · 결과 키 ${meta.height[d]} · 가슴 ${JSON.stringify(meta.chest[d])}`);
for (const i of report.issues) console.log(' ! ' + i);
