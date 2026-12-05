// 1단계: 원본 분석. assets/raw/*.png → assets/raw-analysis/report.json + 미리보기, assets/raw/sheets.json(칸 설정) 자동 생성
// 사용: node scripts/sprites/analyze.mjs
// sheets.json이 이미 있고 "locked": true인 항목은 덮어쓰지 않는다(사람이 고친 값 보존).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, load, save, opaque, get, components, hsl, blank, blit, rect, resizeNearest, onChecker, readJson, writeJson } from './lib.mjs';

const OUT = path.join(ROOT, 'assets/raw-analysis');
const SHEETS = path.join(RAW, 'sheets.json');

/** 파일별 의도 (manifest·프롬프트 기준) */
const BASE_BODY = {
  player_reference_se_ne: { anim: 'reference', rows: 1, cols: 2, kind: 'reference' },
  player_concept_4views: { anim: 'concept', rows: 1, cols: 4, kind: 'concept' },
  player_idle: { anim: 'idle', rows: 2, cols: 4 },
  player_run: { anim: 'run', rows: 2, cols: 6 },
  player_slash: { anim: 'slash', rows: 2, cols: 5 },
  player_heavy: { anim: 'heavy', rows: 2, cols: 5 },
  player_thrust: { anim: 'thrust', rows: 2, cols: 4 },
  player_shoot: { anim: 'shoot', rows: 2, cols: 4 },
  player_roll: { anim: 'roll', rows: 2, cols: 5 },
  player_hit: { anim: 'hit', rows: 2, cols: 2 },
  player_death: { anim: 'death', rows: 2, cols: 6 },
  player_cast: { anim: 'cast', rows: 2, cols: 4 },
};
/** v0.17.0 추가 시트 규칙
 *  - player_<동작>_v2.png: 같은 규격(남동·북동 2행)의 다시 뽑은 그림 → 원본 대신 쓴다(원본은 superseded)
 *  - player_<동작>_sen.png: 3행(위에서부터 s 정면 · e 정측면 · n 정후면), 열 수는 원본과 같음 */
const DIRS_BY_ROWS = { 2: ['se', 'ne'], 3: ['s', 'e', 'n'] };
const BODY = { ...BASE_BODY };
for (const [name, it] of Object.entries(BASE_BODY)) {
  if (it.kind) continue;
  if (fs.existsSync(path.join(RAW, `${name}_v2.png`))) BODY[`${name}_v2`] = { ...it, replaces: name };
  if (fs.existsSync(path.join(RAW, `${name}_sen.png`))) BODY[`${name}_sen`] = { ...it, rows: 3 };
}
const SUPERSEDED = new Set(Object.values(BODY).map((b) => b.replaces).filter(Boolean));
const WEAPONS = {
  weapon_machete: { id: 'machete', target: [32, 8] },
  weapon_felling_blade: { id: 'felling_blade', target: [48, 12] },
  weapon_pickaxe: { id: 'pickaxe', target: [44, 16] },
  weapon_crowbar_harpoon: { id: 'crowbar', target: [52, 8] },
  weapon_revolver: { id: 'revolver', target: [24, 12] },
  weapon_shotgun: { id: 'shotgun', target: [46, 12] },
  offhand_lantern: { id: 'lantern', target: [14, 18], offhand: true },
  offhand_shield: { id: 'shield', target: [18, 18], offhand: true },
};

/** 빈 줄로 나뉜 구간 [start, end] (minGap 이상 비어야 나눔) */
function bands(counts, minGap, minFill = 1) {
  const out = []; let s = -1, gap = 0;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] >= minFill) { if (s < 0) s = i; gap = 0; }
    else if (s >= 0) { gap++; if (gap >= minGap) { out.push([s, i - gap]); s = -1; gap = 0; } }
  }
  if (s >= 0) out.push([s, counts.length - 1 - gap]);
  return out;
}

/** 배경 종류: 투명 / 흰색 / 체크무늬 / 단색 */
function background(img) {
  const edge = [];
  for (let x = 0; x < img.w; x += 4) { edge.push(get(img, x, 0), get(img, x, img.h - 1)); }
  for (let y = 0; y < img.h; y += 4) { edge.push(get(img, 0, y), get(img, img.w - 1, y)); }
  const transparent = edge.filter((c) => c[3] < 16).length / edge.length;
  if (transparent > 0.95) return 'transparent';
  const op = edge.filter((c) => c[3] >= 16);
  const white = op.filter((c) => c[0] > 235 && c[1] > 235 && c[2] > 235).length / op.length;
  if (white > 0.9) return 'white';
  const grays = new Set(op.map((c) => (c[0] >> 3)));
  if (grays.size <= 3) return 'checker';
  return 'solid-or-mixed';
}

/** 실제 도트 배율: 가로 같은 색 연속 길이(2 이상)의 최빈값 */
function pixelScale(img, box) {
  const hist = new Map();
  for (let y = box.y; y < box.y + box.h; y += 3) {
    let run = 0, prev = null;
    for (let x = box.x; x < box.x + box.w; x++) {
      const c = get(img, x, y);
      const k = c[3] < 128 ? -1 : ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
      if (k === prev) run++; else { if (prev !== null && prev !== -1 && run >= 2) hist.set(run, (hist.get(run) ?? 0) + 1); run = 1; prev = k; }
    }
  }
  // 근접 길이를 묶어(±1) 가장 많이 나온 길이
  let best = 0, bestN = 0;
  for (const [k] of hist) { const n = (hist.get(k - 1) ?? 0) + hist.get(k) + (hist.get(k + 1) ?? 0); if (k >= 4 && n > bestN) { bestN = n; best = k; } }
  return best;
}

/** 금속(무채색 중간 밝기)·나무 덩어리 → 무기가 그려졌는지 */
function weaponPixels(img, box) {
  let metal = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) {
    const c = get(img, x, y); if (c[3] < 128) continue;
    const [, s, l] = hsl(c);
    if (s < 0.07 && l > 0.42 && l < 0.85) metal++;
  }
  return metal;
}

/** 머리(헬멧) 폭: 위쪽 30% 안의 크림색 가장 넓은 가로 줄 — 자세에 상관없이 크기 기준으로 쓴다 */
function helmetWidth(img, box) {
  let best = 0;
  for (let y = box.y; y < box.y + box.h * 0.45; y++) {
    let run = 0, mx = 0;
    for (let x = box.x; x < box.x + box.w; x++) {
      const c = get(img, x, y);
      const cream = c[3] >= 128 && c[0] > 200 && c[1] > 185 && c[2] > 140 && c[0] - c[2] > 20;
      if (cream) { run++; if (run > mx) mx = run; } else if (run > 0 && !(c[3] >= 128 && c[0] > 150)) run = 0;
    }
    if (mx > best) best = mx;
  }
  return best;
}

function detectFrames(img, intent) {
  const rowCounts = new Array(img.h).fill(0), warnings = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (opaque(img, x, y)) rowCounts[y]++;
  let rows = bands(rowCounts, 12, 2).filter(([a, b]) => b - a > 30);
  if (rows.length !== intent.rows) warnings.push(`행 수 ${rows.length} (의도 ${intent.rows})`);
  if (rows.length > intent.rows) {   // 높이 순으로 의도 수만 남기고 위아래 순서 유지
    rows = rows.map((r, i) => ({ r, i, h: r[1] - r[0] })).sort((a, b) => b.h - a.h).slice(0, intent.rows).sort((a, b) => a.i - b.i).map((o) => o.r);
  }
  const frames = [];
  rows.forEach(([y0, y1], ri) => {
    const colCounts = new Array(img.w).fill(0);
    for (let y = y0; y <= y1; y++) for (let x = 0; x < img.w; x++) if (opaque(img, x, y)) colCounts[x]++;
    let segs = bands(colCounts, 6, 1).filter(([a, b]) => b - a >= 2);
    // 좁은 조각(떨어진 파편·손)은 가까운 덩어리에 붙인다
    const wide = Math.max(...segs.map(([a, b]) => b - a));
    let merged = true;
    while (merged && segs.length > 1) {
      merged = false;
      for (let i = 0; i < segs.length; i++) {
        const [a, b] = segs[i];
        if (b - a > wide * 0.28) continue;
        const left = segs[i - 1], right = segs[i + 1];
        const gl = left ? a - left[1] : Infinity, gr = right ? right[0] - b : Infinity;
        if (gl === Infinity && gr === Infinity) break;
        if (gl <= gr) { left[1] = b; segs.splice(i, 1); } else { right[0] = a; segs.splice(i, 1); }
        warnings.push(`행${ri + 1}: 좁은 조각(${b - a + 1}px)을 이웃 프레임에 합침`);
        merged = true; break;
      }
    }
    if (segs.length !== intent.cols) warnings.push(`행${ri + 1}: 프레임 ${segs.length}개 (의도 ${intent.cols})`);
    segs.forEach(([x0, x1], ci) => {
      // 세로 범위는 그 열 안의 실제 불투명 범위로 좁힌다
      let fy0 = Infinity, fy1 = -1;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (opaque(img, x, y)) { if (y < fy0) fy0 = y; if (y > fy1) fy1 = y; }
      frames.push({ row: ri, col: ci, x: x0, y: fy0, w: x1 - x0 + 1, h: fy1 - fy0 + 1 });
    });
  });
  return { frames, warnings };
}

fs.mkdirSync(OUT, { recursive: true });
const report = { generated: new Date().toISOString(), files: {} };
const prevSheets = fs.existsSync(SHEETS) ? readJson(SHEETS) : { sheets: {} };
const sheets = {
  _readme: '자동 생성(scripts/sprites/analyze.mjs). 프레임 박스는 원본 픽셀 좌표 [x, y, w, h]. 사람이 고친 항목은 "locked": true로 두면 다시 분석해도 유지된다. dir: se=남동, ne=북동, s=정면, e=정측면(오른쪽), n=정후면. kind superseded = _v2가 대신함.',
  sheets: {},
};

for (const file of fs.readdirSync(RAW).filter((f) => f.endsWith('.png')).sort()) {
  const name = file.replace('.png', '');
  const img = load(path.join(RAW, file));
  const bg = background(img);
  let partial = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0 && img.data[i] < 255) partial++;
  const entry = { size: [img.w, img.h], background: bg, partialAlphaPct: +(partial / (img.w * img.h) * 100).toFixed(1), warnings: [] };
  if (entry.partialAlphaPct > 5) entry.warnings.push(`반투명 픽셀 ${entry.partialAlphaPct}% — 알파 이진화(128) 필요`);
  if (bg !== 'transparent') entry.warnings.push(`배경: ${bg} — 플러드필 제거 대상`);

  if (BODY[name]) {
    const intent = BODY[name];
    const { frames, warnings } = detectFrames(img, intent);
    entry.warnings.push(...warnings);
    const comps = components(img).filter((c) => c.n > 30);
    const big = comps[0]?.n ?? 1;
    const frags = comps.filter((c) => c.n < big * 0.02);
    if (frags.length) entry.warnings.push(`떨어진 작은 조각 ${frags.length}개 (가장 큰 것 ${frags[0].n}px)`);
    entry.frames = frames.map((f) => {
      const box = { x: f.x, y: f.y, w: f.w, h: f.h };
      const metal = weaponPixels(img, box);
      const fr = { ...f, height: f.h, helmetW: helmetWidth(img, box), pixelScale: pixelScale(img, box), metalPx: metal };
      if (metal > f.w * f.h * 0.02) entry.warnings.push(`행${f.row + 1} 프레임${f.col + 1}: 금속색 ${metal}px — 무기가 그려졌을 수 있음`);
      return fr;
    });
    entry.intent = intent;
    const heights = entry.frames.map((f) => f.h);
    entry.heightRange = [Math.min(...heights), Math.max(...heights)];
    entry.frame1Height = entry.frames[0]?.h;
    const hw = entry.frames.map((f) => f.helmetW).filter((v) => v > 0).sort((a, b) => a - b);
    entry.helmetWidthMedian = hw[Math.floor(hw.length / 2)] ?? 0;
    const ps = entry.frames.map((f) => f.pixelScale).filter(Boolean).sort((a, b) => a - b);
    entry.pixelScale = ps[Math.floor(ps.length / 2)] ?? 0;
    if (intent.kind !== 'concept') {
      const prev = prevSheets.sheets?.[name];
      const dirs = intent.rows === 1 ? ['se', 'ne'].slice(0, intent.cols) : DIRS_BY_ROWS[intent.rows];
      sheets.sheets[name] = prev?.locked ? prev : {
        anim: intent.anim, kind: SUPERSEDED.has(name) ? 'superseded' : intent.kind ?? 'body', rows: intent.rows, cols: intent.cols, dirs,
        ...(intent.replaces ? { replaces: intent.replaces } : {}),
        frames: entry.frames.map((f) => ({ row: f.row, col: f.col, dir: intent.rows === 1 ? (f.col === 0 ? 'se' : 'ne') : dirs[f.row], box: [f.x, f.y, f.w, f.h] })),
        warnings: entry.warnings,
      };
    }
  } else if (WEAPONS[name]) {
    const comps = components(img).filter((c) => c.n > 30);
    const main = comps[0];
    const frags = comps.slice(1).filter((c) => c.n < main.n * 0.05);
    if (comps.length > 1) entry.warnings.push(`덩어리 ${comps.length}개 (작은 조각 ${frags.length}개는 무시)`);
    const w = WEAPONS[name];
    // 본체와 가까운(겹치거나 붙은) 덩어리는 포함
    let x0 = main.x, y0 = main.y, x1 = main.x + main.w, y1 = main.y + main.h;
    for (const c of comps.slice(1)) {
      if (c.n < main.n * 0.05) continue;
      x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x + c.w); y1 = Math.max(y1, c.y + c.h);
    }
    entry.box = [x0, y0, x1 - x0, y1 - y0];
    entry.pixelScale = pixelScale(img, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    entry.aspect = +((x1 - x0) / (y1 - y0)).toFixed(2);
    entry.targetAspect = +(w.target[0] / w.target[1]).toFixed(2);
    if (!w.offhand && Math.abs(entry.aspect / entry.targetAspect - 1) > 0.25) entry.warnings.push(`가로세로비 ${entry.aspect} (목표 ${entry.targetAspect}) — 긴 변 기준으로 맞추고 비율 유지`);
    const prev = prevSheets.sheets?.[name];
    sheets.sheets[name] = prev?.locked ? prev : { kind: w.offhand ? 'offhand' : 'weapon', id: w.id, target: w.target, box: entry.box, warnings: entry.warnings };
  }
  report.files[name] = entry;

  // 미리보기: 축소 + 프레임 박스 표시
  const scale = Math.min(1, 900 / img.w);
  const pv = onChecker(resizeNearest(img, Math.round(img.w * scale), Math.round(img.h * scale)), 6);
  const boxes = entry.frames ? entry.frames.map((f) => [f.x, f.y, f.w, f.h]) : entry.box ? [entry.box] : [];
  for (const [bx, by, bw, bh] of boxes) {
    const x = Math.round(bx * scale), y = Math.round(by * scale), w = Math.round(bw * scale), h = Math.round(bh * scale);
    rect(pv, x, y, w, 1, [255, 60, 60]); rect(pv, x, y + h, w, 1, [255, 60, 60]);
    rect(pv, x, y, 1, h, [255, 60, 60]); rect(pv, x + w, y, 1, h, [255, 60, 60]);
  }
  save(path.join(OUT, `${name}.png`), pv);
}

// 크기 기준: 대기 시트 1번 프레임(서 있는 자세)의 키
const idle = report.files.player_idle;
report.baseline = { sheet: 'player_idle', frame1Height: idle.frame1Height, helmetWidth: idle.helmetWidthMedian, targetHeight: 52 };
for (const [name, e] of Object.entries(report.files)) {
  if (!e.frames || name === 'player_concept_4views') continue;
  e.sizeVsIdle = { byFrame1: +(e.frame1Height / idle.frame1Height).toFixed(3), byHelmet: +(e.helmetWidthMedian / idle.helmetWidthMedian).toFixed(3) };
  if (Math.abs(e.sizeVsIdle.byHelmet - 1) > 0.08) e.warnings.push(`캐릭터 크기가 대기 시트와 ${(e.sizeVsIdle.byHelmet * 100 - 100).toFixed(0)}% 다름 (헬멧 폭 기준) — 시트 보정 배율 적용`);
  if (sheets.sheets[name] && !sheets.sheets[name].locked) sheets.sheets[name].warnings = e.warnings;
}
writeJson(path.join(OUT, 'report.json'), report);
writeJson(SHEETS, sheets);
for (const [name, e] of Object.entries(report.files)) {
  console.log(`${name.padEnd(26)} ${e.background.padEnd(12)} frames=${e.frames?.length ?? '-'} h=${e.heightRange ?? '-'} f1=${e.frame1Height ?? '-'} helmet=${e.helmetWidthMedian ?? '-'} px=${e.pixelScale} ${e.sizeVsIdle ? JSON.stringify(e.sizeVsIdle) : ''}`);
  for (const w of e.warnings) console.log('   ! ' + w);
}
