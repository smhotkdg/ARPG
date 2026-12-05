// 2단계: 정리. assets/raw + assets/raw/sheets.json → assets/sprites/player|weapons (*.png + 아틀라스 JSON) + docs/screenshots/sprites 비교 시트
// 사용: node scripts/sprites/analyze.mjs && node scripts/sprites/clean.mjs
import fs from 'node:fs';
import path from 'node:path';
import {
  RAW, ROOT, load, save, blank, crop, blit, get, set, opaque, bbox, components, hex, toHex, cdist, hsl, rect,
  blockModeDownscale, mapPalette, fixOutline, removeSpecks, scaleNearest, onChecker, resizeNearest, readJson, writeJson, ALPHA_T,
} from './lib.mjs';

const OUT_P = path.join(ROOT, 'assets/sprites/player');
const OUT_W = path.join(ROOT, 'assets/sprites/weapons');
const CMP = path.join(ROOT, 'docs/screenshots/sprites');
const sheets = readJson(path.join(RAW, 'sheets.json')).sheets;
const report = { generated: new Date().toISOString(), scale: {}, sheets: {}, weapons: {}, palette: [], issues: [] };

const FIXED = ['#f0e6c8', '#e8dcb8', '#b09a68', '#9a845a', '#5a4a32', '#3a2a1a', '#6a4a2a', '#8a6a40', '#e0b48a', '#1e140c'].map(hex);
const OUTLINE = hex('#1e140c');
const TARGET_H = 52;
const CELL = { w: 64, h: 64 };
/** 동작별 칸 크기 (쓰러진 자세는 가로가 길다) */
const CELL_FOR = { death: { w: 96, h: 64 }, roll: { w: 64, h: 64 } };
const FOOT_FROM_BOTTOM = 4;           // 발 기준선: 칸 바닥에서 4px 위 → y = h - 5
const FLOW_ANIMS = new Set(['roll', 'death']);   // 가로 정렬 대신 원본 칸 안의 흐름 유지

// ---------- 배경 제거 (플러드필) ----------
/** 가장자리에서 이어진 흰색·체크무늬 배경을 투명으로. 외곽선(어두운 색)을 만나면 멈추므로 안쪽 밝은 색(헬멧 크림색)은 보호된다 */
function floodBackground(img) {
  const isBg = (c) => c[3] >= ALPHA_T && hsl(c)[1] < 0.12 && hsl(c)[2] > 0.55;
  const seen = new Uint8Array(img.w * img.h); const st = []; let n = 0;
  const push = (x, y) => { const k = y * img.w + x; if (!seen[k]) { seen[k] = 1; st.push(k); } };
  for (let x = 0; x < img.w; x++) { push(x, 0); push(x, img.h - 1); }
  for (let y = 0; y < img.h; y++) { push(0, y); push(img.w - 1, y); }
  while (st.length) {
    const k = st.pop(); const x = k % img.w, y = (k - x) / img.w;
    const c = get(img, x, y);
    if (c[3] >= ALPHA_T && !isBg(c)) continue;   // 캐릭터 경계
    if (c[3] >= ALPHA_T) { set(img, x, y, [0, 0, 0, 0]); n++; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < img.w && ny < img.h) push(nx, ny);
    }
  }
  return n;
}
/** 알파 이진화 (원본 사본에만 적용) */
function binarize(img) { for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] >= ALPHA_T ? 255 : 0; }

// ---------- 몸체 배율 ----------
const idle = sheets.player_idle;
const idleF1 = idle.frames[0].box[3];
const baseScale = TARGET_H / idleF1;
report.scale = { base: +baseScale.toFixed(5), sourceBlockPx: +(1 / baseScale).toFixed(2), basis: `player_idle 1번 프레임 키 ${idleF1}px → ${TARGET_H}px` };
/** 시트 배율: 1번 프레임(서 있는 자세)의 키를 TARGET_H로 맞춘다 (v0.17.0: 시트마다 그린 크기가 달라 항상 맞춤).
 *  구르기는 1번이 웅크린 자세라, 같은 캔버스 크기·같은 행 수로 그려진 다른 시트(같은 묶음)의 배율을 빌린다. */
const rawSize = (name) => { const r = getRaw(name).orig; return `${r.w}x${r.h}`; };
function sheetScale(name, s) {
  if (s.anim === 'roll') {
    // 남동·북동 구르기 시트가 있으면 1번(웅크림) 키를 그것과 같게 맞춘다 (방향마다 크기가 튀지 않게)
    const twin = Object.entries(sheets).find(([n, o]) => n !== name && o.kind === 'body' && o.anim === 'roll' && o.rows === 2);
    if (twin && s.rows !== 2) { const t = sheetScale(twin[0], twin[1]).scale; const sc = t * twin[1].frames[0].box[3] / s.frames[0].box[3]; return { scale: sc, note: `${twin[0]} 1번 프레임 키에 맞춤` }; }
    const sib = Object.entries(sheets).find(([n, o]) => o.kind === 'body' && o.anim !== 'roll' && o.anim !== 'death' && o.rows === s.rows && rawSize(n) === rawSize(name));
    if (sib) { const sc = sheetScale(sib[0], sib[1]).scale; return { scale: sc, note: `같은 캔버스 시트(${sib[0]}) 배율` }; }
    return { scale: baseScale, note: '구르기 1번 프레임은 웅크린 자세라 보정하지 않음' };
  }
  const f1 = s.frames[0].box[3]; const ratio = f1 / idleF1;
  const k = s.anim === 'death' ? 0.97 : 1;   // 사망 1번은 비틀거리는 자세(살짝 굽음)
  const sc = (TARGET_H * k) / f1;
  if (Math.abs(ratio - 1) > 0.08) report.issues.push(`${name}: 1번 프레임 키 ${f1}px = 대기의 ${(ratio * 100).toFixed(0)}% → 시트 보정 배율 ${(sc / baseScale).toFixed(3)}`);
  return { scale: sc, note: Math.abs(sc / baseScale - 1) < 0.005 ? '공통 배율' : `보정 ×${(sc / baseScale).toFixed(3)}` };
}

// ---------- 축소 + 팔레트 ----------
function downscaleBox(src, box, scale) {
  const [bx, by, bw, bh] = box; const block = 1 / scale;
  const w = Math.ceil(bw * scale) + 2, h = Math.ceil(bh * scale) + 2;
  return blockModeDownscale(src, w, h, bx - block, by - block, block, 0.45, true);
}

/** 보조색 추출: 전체 색을 k-means로 묶고, 고정 팔레트와 충분히 다른 대표색만 (최대 14) */
function extractExtra(imgs, max = 14) {
  const pts = [];
  for (const img of imgs) for (let i = 0; i < img.w * img.h; i++) {
    if (img.data[i * 4 + 3] < ALPHA_T) continue;
    pts.push([img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]);
  }
  if (!pts.length) return [];
  pts.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
  const k = 28;
  let cent = Array.from({ length: k }, (_, i) => pts[Math.floor((i + 0.5) * pts.length / k)].slice());
  let sizes = [];
  for (let it = 0; it < 14; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (const p of pts) { let bi = 0, bd = Infinity; cent.forEach((c, i) => { const d = cdist(p, c); if (d < bd) { bd = d; bi = i; } }); const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
    cent = acc.map((a, i) => a[3] ? [Math.round(a[0] / a[3]), Math.round(a[1] / a[3]), Math.round(a[2] / a[3])] : cent[i]);
    sizes = acc.map((a) => a[3]);
  }
  // 많이 쓰인 색부터, 고정 팔레트·이미 고른 색과 가까우면 제외
  const order = cent.map((c, i) => ({ c, n: sizes[i] })).sort((a, b) => b.n - a.n);
  const out = [];
  for (const { c, n } of order) {
    if (n < pts.length * 0.004) continue;
    if (FIXED.some((f) => cdist(f, c) < 38) || out.some((o) => cdist(o, c) < 34)) continue;
    out.push(c); if (out.length >= max) break;
  }
  return out;
}

// ---------- 정렬 ----------
/** 몸통 무게중심 x: 머리(위 22%)와 다리(아래 28%) 줄만 본다(팔 제외) */
function bodyCenterX(img) {
  const b = bbox(img); if (!b) return img.w / 2;
  let sx = 0, n = 0;
  for (let y = b.y; y < b.y + b.h; y++) {
    const t = (y - b.y) / b.h;
    if (t > 0.22 && t < 0.72) continue;
    for (let x = b.x; x < b.x + b.w; x++) if (opaque(img, x, y)) { sx += x; n++; }
  }
  return n ? sx / n : b.x + b.w / 2;
}

// ---------- 비교 시트 ----------
function comparison(rawImg, rawBox, cleaned, label) {
  // 원본 / 배경 제거·이진화 / 정리 결과 8배 확대
  const k = 8; const H = cleaned.h * k;
  const rs = H / rawBox[3];
  const rw = Math.round(rawBox[2] * rs);
  const a = onChecker(resizeNearest(crop(rawImg.orig, ...rawBox), rw, H), 8);
  const b = onChecker(resizeNearest(crop(rawImg.bin, ...rawBox), rw, H), 8);
  const c = onChecker(scaleNearest(cleaned, k), 8);
  const out = blank(rw * 2 + c.w + 40, H + 4);
  rect(out, 0, 0, out.w, out.h, [30, 26, 22, 255]);
  blit(out, a, 0, 2); blit(out, b, rw + 20, 2); blit(out, c, rw * 2 + 40, 2);
  return out;
}
function stackV(imgs, gap = 6) {
  const w = Math.max(...imgs.map((i) => i.w)); const h = imgs.reduce((s, i) => s + i.h + gap, 0);
  const out = blank(w, h); rect(out, 0, 0, w, h, [18, 16, 14, 255]);
  let y = 0; for (const i of imgs) { blit(out, i, 0, y); y += i.h + gap; }
  return out;
}

// =============== 몸체 ===============
const bodyNames = Object.keys(sheets).filter((n) => sheets[n].kind === 'body' || sheets[n].kind === 'reference');
const rawCache = {};
function getRaw(name) {
  if (rawCache[name]) return rawCache[name];
  const orig = load(path.join(RAW, name + '.png'));
  const bin = load(path.join(RAW, name + '.png'));
  const removed = floodBackground(bin);
  binarize(bin);
  return (rawCache[name] = { orig, bin, removed });
}

const frames = {};   // name → [{ dir, col, img(small), scale }]
for (const name of bodyNames) {
  const s = sheets[name]; const raw = getRaw(name);
  const { scale, note } = sheetScale(name, s);
  report.sheets[name] = { anim: s.anim, scale: +scale.toFixed(5), note, bgRemovedPx: raw.removed, frames: [] };
  frames[name] = s.frames.map((f) => ({ ...f, scale, small: downscaleBox(raw.bin, f.box, scale) }));
}
const PALETTE = [...FIXED, ...extractExtra(Object.values(frames).flat().map((f) => f.small))];
report.palette = PALETTE.map(toHex);

const atlasFrames = {};
const sheetOut = [];   // 모든 프레임 이미지 (패킹)
for (const name of bodyNames) {
  const s = sheets[name]; const raw = getRaw(name);
  const cell = CELL_FOR[s.anim] ?? CELL;
  const cmpRows = [];
  // 흐름 유지 동작: 원본 칸(균등 분할) 안에서의 위치를 그대로 쓴다
  const colW = raw.orig.w / s.cols;
  for (const f of frames[name]) {
    const img = f.small;
    mapPalette(img, PALETTE);
    const specks = removeSpecks(img);
    const outl = fixOutline(img, OUTLINE);
    const b = bbox(img);
    const outImg = blank(cell.w, cell.h);
    const footY = cell.h - 1 - FOOT_FROM_BOTTOM;
    const oy = footY - (b.y + b.h - 1);
    let ox;
    if (FLOW_ANIMS.has(s.anim)) {
      const cellCenterRaw = colW * (f.col + 0.5);
      const offRaw = f.box[0] - cellCenterRaw;          // 원본 칸 가운데 대비 프레임 왼쪽
      ox = Math.round(cell.w / 2 + (offRaw * f.scale) - 1);
    } else ox = Math.round(cell.w / 2 - bodyCenterX(img));
    const fb = { x: b.x + ox, y: b.y + oy, w: b.w, h: b.h };
    if (fb.x < 0 || fb.x + fb.w > cell.w || fb.y < 0) {
      // 칸 밖으로 나가면 안쪽으로 밀고 기록
      const nx = Math.max(0, Math.min(cell.w - fb.w, fb.x)); ox += nx - fb.x;
      report.issues.push(`${name} ${f.dir} ${f.col + 1}: 칸(${cell.w}×${cell.h}) 밖으로 나가 안쪽으로 옮김 (폭 ${fb.w}, 높이 ${fb.h})`);
    }
    blit(outImg, img, ox, oy);
    const key = `${s.anim}_${f.dir}_${f.col}`;
    const fr = { key, img: outImg, anim: s.anim, dir: f.dir, col: f.col, height: b.h, width: b.w };
    sheetOut.push(fr);
    report.sheets[name].frames.push({ key, height: b.h, width: b.w, specks, outlineFixed: outl });
    cmpRows.push(comparison(raw, f.box, outImg, key));
  }
  save(path.join(CMP, `${name}.png`), stackV(cmpRows));
}

// 시트별 키 편차 점검 (서 있는 동작 1번 프레임)
const h1 = (anim) => sheetOut.find((f) => f.anim === anim && f.dir === 'se' && f.col === 0)?.height;
for (const anim of ['idle', 'run', 'slash', 'heavy', 'thrust', 'shoot', 'cast', 'hit', 'reference']) {
  const h = h1(anim); if (!h) continue;
  if (Math.abs(h / TARGET_H - 1) > 0.08) report.issues.push(`${anim}: 정리 후 1번 프레임 키 ${h}px (목표 ${TARGET_H}) — 자세 차이 확인 필요`);
}

// 아틀라스 패킹: 동작별 한 줄
const anims = [...new Set(sheetOut.map((f) => f.anim))];
let atlasW = 0, atlasH = 0; const placed = [];
for (const anim of anims) {
  const fs_ = sheetOut.filter((f) => f.anim === anim);
  let x = 0; const rowH = Math.max(...fs_.map((f) => f.img.h));
  for (const f of fs_) { placed.push({ f, x, y: atlasH }); x += f.img.w; }
  atlasW = Math.max(atlasW, x); atlasH += rowH;
}
const atlas = blank(atlasW, atlasH);
for (const { f, x, y } of placed) {
  blit(atlas, f.img, x, y);
  atlasFrames[f.key] = { frame: { x, y, w: f.img.w, h: f.img.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: f.img.w, h: f.img.h }, sourceSize: { w: f.img.w, h: f.img.h } };
}
save(path.join(OUT_P, 'player.png'), atlas);
const animMeta = {};
for (const anim of anims) {
  const fs_ = sheetOut.filter((f) => f.anim === anim);
  const c = CELL_FOR[anim] ?? CELL;
  animMeta[anim] = { frames: Math.max(...fs_.map((f) => f.col)) + 1, cell: [c.w, c.h], foot: [c.w / 2, c.h - 1 - FOOT_FROM_BOTTOM] };
}
writeJson(path.join(OUT_P, 'player.json'), { frames: atlasFrames, meta: { app: 'scripts/sprites/clean.mjs', image: 'player.png', size: { w: atlasW, h: atlasH }, scale: '1', anims: animMeta, palette: report.palette } });
// 프레임 낱장 (앵커 단계·편집기에서 사용)
for (const f of sheetOut) save(path.join(OUT_P, 'frames', `${f.key}.png`), f.img);

// =============== 무기·보조구 ===============
/** 무기 목표 크기 (긴 변 기준, 비율 유지) */
const weaponMeta = {};
const weaponImgs = {};
const ROT_DIRS = 16;
for (const [name, s] of Object.entries(sheets).filter(([, s]) => s.kind === 'weapon' || s.kind === 'offhand')) {
  const raw = getRaw(name);
  const [bx, by, bw, bh] = s.box;
  const long = Math.max(s.target[0], s.target[1]);
  const scale = long / Math.max(bw, bh);
  const img = downscaleBox(raw.bin, s.box, scale);
  const pal = [...PALETTE, ...extractExtra([img], 8)];
  mapPalette(img, pal); removeSpecks(img); fixOutline(img, OUTLINE, 0.42);
  // 여백 제거
  const b = bbox(img); const tight = crop(img, b.x, b.y, b.w, b.h);
  weaponImgs[s.id] = tight;
  save(path.join(OUT_W, `${s.id}.png`), tight);
  const m = { size: [tight.w, tight.h], target: s.target, scale: +scale.toFixed(5), offhand: s.kind === 'offhand' };
  if (s.kind === 'weapon') {
    // 쥐는 점: 손잡이 쪽(왼쪽) 끝에서 길이의 일정 비율, 그 열의 불투명 픽셀 세로 가운데
    const gripT = { machete: 0.17, felling_blade: 0.2, pickaxe: 0.22, crowbar: 0.3, revolver: 0.22, shotgun: 0.3 }[s.id] ?? 0.2;
    const colMid = (x) => { let y0 = -1, y1 = -1; for (let y = 0; y < tight.h; y++) if (opaque(tight, x, y)) { if (y0 < 0) y0 = y; y1 = y; } return y0 < 0 ? tight.h / 2 : (y0 + y1) / 2; };
    const gx = Math.round(tight.w * gripT);
    // 총은 손잡이가 아래로 내려와 있으므로 손잡이 아래쪽
    const gy = s.id === 'revolver' || s.id === 'shotgun' ? Math.min(tight.h - 2, Math.round(colMid(gx) + tight.h * 0.22)) : Math.round(colMid(gx));
    const tx = tight.w - 1; const ty = Math.round(colMid(tx));
    m.grip = { x: gx, y: gy }; m.tip = { x: tx, y: ty };
    if (Math.abs(tight.w / tight.h - s.target[0] / s.target[1]) / (s.target[0] / s.target[1]) > 0.25) report.issues.push(`${s.id}: 결과 ${tight.w}×${tight.h} (목표 ${s.target.join('×')}) — 원본 비율 유지`);
    // RotSprite: 8배 확대 → 회전(최근접) → 블록 최빈색 축소 → 외곽선 정리
    const K = 8; const big = scaleNearest(tight, K);
    const S = Math.ceil(Math.hypot(tight.w, tight.h)) + 4;
    const rot = blank(S * ROT_DIRS, S);
    const cx = tight.w / 2, cy = tight.h / 2;
    m.rot = { cell: S, dirs: ROT_DIRS, frames: [] };
    for (let d = 0; d < ROT_DIRS; d++) {
      const a = (d * 360 / ROT_DIRS) * Math.PI / 180; const ca = Math.cos(a), sa = Math.sin(a);
      const bigOut = blank(S * K, S * K);
      const C = S * K / 2;
      for (let y = 0; y < S * K; y++) for (let x = 0; x < S * K; x++) {
        const rx = x + 0.5 - C, ry = y + 0.5 - C;
        const sx = rx * ca + ry * sa + cx * K, sy = -rx * sa + ry * ca + cy * K;
        const ix = Math.floor(sx), iy = Math.floor(sy);
        if (ix < 0 || iy < 0 || ix >= big.w || iy >= big.h) continue;
        const c = get(big, ix, iy); if (c[3] >= ALPHA_T) set(bigOut, x, y, c);
      }
      const small = blockModeDownscale(bigOut, S, S, 0, 0, K, 0.5);
      mapPalette(small, pal); removeSpecks(small);
      blit(rot, small, d * S, 0);
      const rp = (p) => { const dx = p.x + 0.5 - cx, dy = p.y + 0.5 - cy; return { x: +(S / 2 + dx * ca - dy * sa).toFixed(1), y: +(S / 2 + dx * sa + dy * ca).toFixed(1) }; };
      m.rot.frames.push({ angle: d * 360 / ROT_DIRS, grip: rp(m.grip), tip: rp(m.tip) });
    }
    save(path.join(OUT_W, `${s.id}_rot.png`), rot);
    save(path.join(CMP, `weapon_${s.id}_rot.png`), onChecker(scaleNearest(rot, 4), 8));
  }
  weaponMeta[s.id] = m;
  const cmp = comparison(raw, s.box, tight, s.id);
  save(path.join(CMP, `${name}.png`), cmp);
  report.weapons[s.id] = { ...m, rot: m.rot ? { cell: m.rot.cell, dirs: m.rot.dirs } : undefined };
}
writeJson(path.join(OUT_W, 'weapons.json'), weaponMeta);

// 크기 비교: 기준 자세 옆에 무기 원래 크기로
{
  const ref = sheetOut.find((f) => f.key === 'idle_se_0').img;
  const ids = Object.keys(weaponImgs);
  const out = blank(ids.length * 70, 70); rect(out, 0, 0, out.w, out.h, [60, 56, 48, 255]);
  ids.forEach((id, i) => { blit(out, ref, i * 70, 2); const w = weaponImgs[id]; blit(out, w, i * 70 + 34 - Math.round(w.w * 0.2), 34 - Math.round(w.h / 2)); });
  save(path.join(CMP, 'weapon-size-check.png'), scaleNearest(out, 4));
}
writeJson(path.join(ROOT, 'assets/raw-analysis/clean-report.json'), report);
console.log('palette', report.palette.length, report.palette.join(' '));
for (const i of report.issues) console.log(' ! ' + i);
console.log('atlas', atlasW, atlasH);
