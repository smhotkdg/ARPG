// 7단계 검증: 무기 6종 × 8방향 × 동작 대표 프레임 합성 → docs/screenshots/sprites/weapon-matrix.png
// 게임(view/PlayerRig.ts)과 같은 규칙으로 합성한다: 뒤 레이어 무기 → 몸체 → 앞 레이어 무기 → 손 덮개. 남서·북서는 좌우 반전.
// 사용: node scripts/sprites/matrix.mjs
import path from 'node:path';
import { ROOT, load, save, blank, get, set, crop, blit, rect, scaleNearest, readJson, ALPHA_T } from './lib.mjs';

const P = path.join(ROOT, 'assets/sprites/player');
const A = readJson(path.join(ROOT, 'src/data/weaponAnchors.json'));
const meta = readJson(path.join(ROOT, 'assets/sprites/weapons/weapons.json'));
const hands = load(path.join(P, 'hands.png'));
const handsJ = readJson(path.join(P, 'hands.json'));

export function rotIndex(angle, dirs = 16) { return ((Math.round(angle / (360 / dirs)) % dirs) + dirs) % dirs; }

function compose(weapon, key) {
  const body = load(path.join(P, 'frames', key + '.png'));
  const fr = A.frames[key]; const W = A.weapons[weapon]; const m = meta[weapon];
  const pad = 32;
  const out = blank(body.w + pad * 2, body.h + pad * 2);
  const rot = load(path.join(ROOT, `assets/sprites/weapons/${weapon}_rot.png`));
  const S = m.rot.cell; const d = rotIndex(fr.mainHand.angle);
  // 회전본의 쥐는 점은 편집된 grip 기준으로 다시 계산
  const a = d * 22.5 * Math.PI / 180; const gx = W.grip.x + 0.5 - m.size[0] / 2, gy = W.grip.y + 0.5 - m.size[1] / 2;
  const rgx = S / 2 + gx * Math.cos(a) - gy * Math.sin(a), rgy = S / 2 + gx * Math.sin(a) + gy * Math.cos(a);
  const wimg = crop(rot, d * S, 0, S, S);
  const wx = Math.round(pad + fr.mainHand.x - rgx), wy = Math.round(pad + fr.mainHand.y - rgy);
  if (fr.weaponLayer === 'back') blit(out, wimg, wx, wy);
  blit(out, body, pad, pad);
  if (fr.weaponLayer === 'front') {
    blit(out, wimg, wx, wy);
    const hfr = handsJ.frames[key].frame; blit(out, crop(hands, hfr.x, hfr.y, hfr.w, hfr.h), pad, pad);
  }
  return out;
}
function mirror(img) { const o = blank(img.w, img.h); for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) set(o, img.w - 1 - x, y, get(img, x, y)); return o; }

const list = Object.keys(A.weapons).filter((w) => !A.weapons[w].offhand);
const cols = [];
// v0.17.0 8방향: s·se·e·ne·n은 그림, sw·w·nw는 se·e·ne 좌우 반전
const MIRROR = { sw: 'se', w: 'e', nw: 'ne' };
for (const dir of ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw']) for (const pick of ['idle:0', 'atk:2']) cols.push({ dir, pick });
const CW = 128, CH = 128;
const sheet = blank(cols.length * CW, list.length * CH);
rect(sheet, 0, 0, sheet.w, sheet.h, [64, 58, 48, 255]);
list.forEach((w, ri) => {
  cols.forEach(({ dir, pick }, ci) => {
    const [anim0, col] = pick.split(':');
    const anim = anim0 === 'atk' ? A.weapons[w].attackAnim : anim0;
    const base = MIRROR[dir] ?? dir;
    let img = compose(w, `${anim}_${base}_${col}`);
    if (dir !== base) img = mirror(img);
    if ((ri + ci) % 2) rect(sheet, ci * CW, ri * CH, CW, CH, [72, 66, 54, 255]);
    blit(sheet, img, ci * CW + Math.round((CW - img.w) / 2), ri * CH + Math.round((CH - img.h) / 2));
  });
});
save(path.join(ROOT, 'docs/screenshots/sprites/weapon-matrix.png'), scaleNearest(sheet, 2));
// 동작 전체 프레임 시트 (무기별 공격 동작, 남동·북동) — 앵커 손볼 프레임 찾기용
for (const w of list) {
  const anim = A.weapons[w].attackAnim; const n = A.anims[anim].frames;
  const all = [...['idle', 'run', anim, 'cast', 'hit', 'roll'].flatMap((an) => ['s', 'se', 'e', 'ne', 'n'].map((d) => ({ an, d })))];
  const maxN = Math.max(...all.map(({ an }) => A.anims[an].frames));
  const s = blank(maxN * CW, all.length * CH); rect(s, 0, 0, s.w, s.h, [64, 58, 48, 255]);
  all.forEach(({ an, d }, ri) => { for (let c = 0; c < A.anims[an].frames; c++) { const img = compose(w, `${an}_${d}_${c}`); blit(s, img, c * CW + Math.round((CW - img.w) / 2), ri * CH + Math.round((CH - img.h) / 2)); } });
  save(path.join(ROOT, `docs/screenshots/sprites/anim-${w}.png`), scaleNearest(s, 2));
  void n;
}
console.log('ok');
