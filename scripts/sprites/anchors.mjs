// 3단계: 무기 부착 데이터 초기값 자동 추정 + 손 덮개 레이어
// 입력: assets/sprites/player/frames/*.png, assets/sprites/weapons/weapons.json
// 출력: src/data/weaponAnchors.json (이미 있으면 "edited": true인 프레임은 보존), assets/sprites/player/hands.png + hands.json
// 사용: node scripts/sprites/anchors.mjs [--reset]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, load, save, blank, get, set, opaque, bbox, hex, cdist, readJson, writeJson, blit } from './lib.mjs';

const P = path.join(ROOT, 'assets/sprites/player');
const OUT = path.join(ROOT, 'src/data/weaponAnchors.json');
const atlas = readJson(path.join(P, 'player.json'));
const weapons = readJson(path.join(ROOT, 'assets/sprites/weapons/weapons.json'));
const prev = fs.existsSync(OUT) && !process.argv.includes('--reset') ? readJson(OUT) : null;

const SKIN = ['#e0b48a', '#cf9e74'].map(hex);
const CREAM = ['#f0e6c8', '#e8dcb8', '#e4c9a6'].map(hex);
const isSkin = (c) => c[3] > 0 && SKIN.some((s) => cdist(c, s) < 40);
const isCream = (c) => c[3] > 0 && CREAM.some((s) => cdist(c, s) < 40);

/** 동작 단계별 기본 각도 (남동 기준, 화면 각도: 0=오른쪽, 시계 방향 +). 북동은 −53°(앞 방향 차이) */
const ANGLES = {
  idle: [62, 60, 60, 62], run: [40, 30, 20, 30, 40, 30],
  slash: [-120, -60, 10, 45, 60], heavy: [-100, -40, 45, 60, 40],
  thrust: [20, 24, 26, 24], shoot: [26, 26, 10, 26],
  roll: [60, 120, 200, 300, 40], hit: [80, 60], death: [80, 110, 140, 170, 180, 180], cast: [60, -70, -80, 40],
};
const NE_OFFSET = -53;
/** v0.17.0 방향별 공격 각도 보정 (남동 기준 화면 각도 차이: e −27 · ne −53 · s +63 · n −117) */
const DIR_OFFSET = { se: 0, e: -27, ne: NE_OFFSET, s: 63, n: -117 };
const ATTACK = new Set(['slash', 'heavy', 'thrust', 'shoot']);
/** 무기가 몸 뒤로 가는 프레임 (남동). 북동은 대부분 뒤 */
const SE_BACK = { slash: [0], heavy: [0], cast: [1, 2] };
const NE_FRONT = { slash: [2, 3], thrust: [1, 2], shoot: [0, 1, 2, 3] };

function skinComponents(img) {
  const seen = new Uint8Array(img.w * img.h); const out = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (seen[y * img.w + x] || !isSkin(get(img, x, y))) continue;
    const st = [[x, y]]; seen[y * img.w + x] = 1; const px = [];
    while (st.length) {
      const [cx, cy] = st.pop(); px.push([cx, cy]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= img.w || ny >= img.h || seen[ny * img.w + nx] || !isSkin(get(img, nx, ny))) continue;
        seen[ny * img.w + nx] = 1; st.push([nx, ny]);
      }
    }
    out.push(px);
  }
  return out;
}

const frames = {};
const hands = {};
const keys = Object.keys(atlas.frames).filter((k) => !k.startsWith('reference'));
const issues = [];
for (const key of keys) {
  const [anim, dir, colS] = key.split('_'); const col = +colS;
  const img = load(path.join(P, 'frames', key + '.png'));
  const b = bbox(img);
  const bodyCx = b.x + b.w / 2;
  const headBottom = b.y + b.h * 0.3;
  // 손 후보: 얼굴(위 30%)을 뺀 피부 덩어리
  let cands = skinComponents(img).filter((px) => px.length >= 2).map((px) => {
    const cx = px.reduce((s, p) => s + p[0], 0) / px.length, cy = px.reduce((s, p) => s + p[1], 0) / px.length;
    let cream = 0;
    for (const [x, y] of px) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < img.w && yy < img.h && isCream(get(img, xx, yy))) cream++; }
    // 손 끝: 몸 가운데에서 가장 먼 점
    let far = px[0], fd = -1; for (const p of px) { const d = Math.hypot(p[0] - bodyCx, p[1] - (b.y + b.h * 0.45)); if (d > fd) { fd = d; far = p; } }
    return { px, cx, cy, cream, far };
  });
  const isFace = (c) => c.cy < headBottom && Math.abs(c.cx - bodyCx) < b.w * 0.3;
  const nonFace = cands.filter((c) => !isFace(c) || cands.filter((o) => !isFace(o)).length === 0 && false);
  cands = nonFace.length ? nonFace : cands;
  cands.sort((a, b2) => b2.cream - a.cream || b2.px.length - a.px.length);
  const main = cands[0], off = cands.find((c) => c !== main);
  const fallback = { x: Math.round(bodyCx + 8), y: Math.round(b.y + b.h * 0.55) };
  const mh = main ? { x: Math.round((main.cx * 0.4 + main.far[0] * 0.6)), y: Math.round(main.cy * 0.4 + main.far[1] * 0.6) } : fallback;
  const oh = off ? { x: Math.round(off.cx), y: Math.round(off.cy) } : { x: mh.x - 6, y: mh.y };
  if (!main) issues.push(`${key}: 주먹을 찾지 못함 (기본 위치)`);
  if (main && main.cream === 0) issues.push(`${key}: 붕대 단서 없음 — 주 손 판정 불확실`);
  const base = (ANGLES[anim] ?? [45])[col] ?? 45;
  const angle = ATTACK.has(anim) ? base + (DIR_OFFSET[dir] ?? 0) : base;   // 쉬는 자세(대기·달리기 등)는 방향과 상관없이 아래로 늘어뜨림
  // 레이어: 남동·정면·정측면은 앞(예비동작 일부만 뒤), 북동은 일부만 앞, 정후면은 몸에 가려 항상 뒤
  const layer = dir === 'n' ? 'back' : dir === 'ne' ? ((NE_FRONT[anim] ?? []).includes(col) ? 'front' : 'back') : ((SE_BACK[anim] ?? []).includes(col) ? 'back' : 'front');
  const auto = { mainHand: { x: mh.x, y: mh.y, angle }, offHand: { x: oh.x, y: oh.y, angle: angle + 10 }, weaponLayer: layer };
  const old = prev?.frames?.[key];
  frames[key] = old?.edited ? old : auto;

  // 손 덮개: 주 손 주변 반경 3 안의 피부색 + 맞닿은 외곽선
  const hc = blank(img.w, img.h);
  const hx = frames[key].mainHand.x, hy = frames[key].mainHand.y;
  for (let y = hy - 4; y <= hy + 4; y++) for (let x = hx - 4; x <= hx + 4; x++) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h || Math.hypot(x - hx, y - hy) > 3.2) continue;
    const c = get(img, x, y); if (!opaque(img, x, y)) continue;
    if (isSkin(c)) { set(hc, x, y, c); continue; }
    // 피부와 붙은 어두운 외곽선
    const l = (c[0] + c[1] + c[2]) / 3;
    if (l < 60 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < img.w && y + dy < img.h && isSkin(get(img, x + dx, y + dy)))) set(hc, x, y, c);
  }
  hands[key] = hc;
}

// 손 덮개 아틀라스 (몸체 아틀라스와 같은 프레임 이름·크기)
const ha = blank(atlas.meta.size.w, atlas.meta.size.h);
const hf = {};
for (const [key, img] of Object.entries(hands)) {
  const f = atlas.frames[key].frame; blit(ha, img, f.x, f.y); hf[key] = atlas.frames[key];
}
save(path.join(P, 'hands.png'), ha);
writeJson(path.join(P, 'hands.json'), { frames: hf, meta: { ...atlas.meta, image: 'hands.png' } });

const W = {};
const TWO = { machete: false, felling_blade: true, pickaxe: true, crowbar: true, revolver: false, shotgun: true };
const ANIM = { machete: 'slash', felling_blade: 'heavy', pickaxe: 'heavy', crowbar: 'thrust', revolver: 'shoot', shotgun: 'shoot' };
for (const [id, m] of Object.entries(weapons)) {
  if (m.offhand) { W[id] = { offhand: true, size: m.size, grip: { x: Math.round(m.size[0] / 2), y: Math.round(m.size[1] * 0.3) } }; continue; }
  const old = prev?.weapons?.[id];
  W[id] = old?.edited ? old : { grip: m.grip, tip: m.tip, twoHanded: TWO[id], attackAnim: ANIM[id], size: m.size };
  // v0.17.0 엽총(양손): 보조 손 = 총열 아래 (길이 60% 지점 열의 가장 아래 불투명 픽셀 바로 밑)
  if (id === 'shotgun' && !W[id].foreGrip) {
    const img = load(path.join(ROOT, 'assets/sprites/weapons', id + '.png'));
    const fx = Math.round(img.w * 0.6); let fy = 0;
    for (let y = 0; y < img.h; y++) if (opaque(img, fx, y)) fy = y;
    W[id].foreGrip = { x: fx, y: fy };
  }
}
const out = {
  _comment: '무기 부착 데이터 (scripts/sprites/anchors.mjs가 초기값 생성, ?anchors 편집기로 수정). 좌표는 몸체 칸(동작별 셀) 픽셀, 각도는 화면 기준 0=오른쪽·시계 방향 +. 남서·서·북서는 런타임에 남동·동·북동을 x·각도 좌우 반전. 그림 방향: s 정면 · se 남동 · e 정측면 · ne 북동 · n 정후면. edited: true인 항목은 다시 생성해도 보존.',
  anims: atlas.meta.anims,
  frames,
  weapons: W,
  /** 무기 종류(items.json weaponTypes) → 기본 무기 그림. 베이스별 전용 그림은 bySprite에 베이스 id로 추가 */
  weaponTypes: { machete: 'machete', cleaver: 'felling_blade', pickaxe: 'pickaxe', harpoon: 'crowbar', firearm: 'shotgun' },
  byBase: { six_shooter: 'revolver', flare_pistol: 'revolver', lever_rifle: 'shotgun', double_shotgun: 'shotgun' },
  offhands: { leather_shield: 'shield', iron_plate_shield: 'shield', storm_lantern: 'lantern', miners_lantern: 'lantern', oil_lantern: 'lantern' },
};
writeJson(OUT, out);
console.log('frames', Object.keys(frames).length);
for (const i of issues) console.log(' ! ' + i);
