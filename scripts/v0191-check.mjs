// v0.19.1 검증: 몸 좌우 반전(픽셀) · 이동 중 바라보는 방향(실제 키·마우스) · 발굴 피격 후 이어 파기 반복 · 영상
// 사용: npm run build && node scripts/v0191-check.mjs [flip|facing|dig|video|all] [반복 수(dig)]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { PNG } from 'pngjs';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const DIG_N = Number(process.argv[3] ?? 50);
const SHOT = 'docs/screenshots/v0191'; const VID = 'docs/videos';
mkdirSync(SHOT, { recursive: true }); mkdirSync(VID, { recursive: true });
const PORT = 4199;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; let pass = 0, fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); ok ? pass++ : fail++; };
const ev = (page, fn, arg) => page.evaluate(fn, arg);

async function boot(page) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?notut&rawdt`);
  await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 30000 });
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, null, { timeout: 30000 });
  await sleep(600);
}
const client = (page, x, y, lift = 0) => ev(page, ([x, y, l]) => window.__debug.toClient(x, y, l), [x, y, lift]);
const pos = (page) => ev(page, () => window.__debug.playerPos());
const rf = (page) => ev(page, () => window.__debug.rigFacing());
const topUp = (page) => ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; p.hp = p.maxHp = Math.max(p.maxHp, 5000); p.mana = p.stats.maxMana; });
async function setup(page, weapon, off = null) {
  await ev(page, ([w, o]) => { const d = window.__debug; d.clearMonsters(); d.gotoOpen(6) ?? d.gotoOpen(4) ?? d.gotoOpen(3); const p = window.__game.scene.getScene('Game').world.player; p.path = []; p.pending = null; return d.equipKit(w, o); }, [weapon, off]);
  await topUp(page); await sleep(250);
}
async function moveTo(page, x, y, lift = 0) { for (let i = 0; i < 3; i++) { const c = await client(page, x, y, lift); await page.mouse.move(c.x, c.y); await sleep(60); } }
const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

// ---------------- 0) 좌우 반전: 실제 렌더 픽셀 ----------------
// 배경(플레이어 숨김)과의 차이로 실루엣을 뽑고, 서쪽 실루엣이 '동쪽 실루엣의 거울'과 겹치는지(IoU) 본다.
// 반전이 두 번 걸리면(버그) 서쪽 그림 = 동쪽 그림 그대로라 거울과는 덜 겹치고 원본과 더 겹친다.
function silhouette(buf, bgBuf) {
  const a = PNG.sync.read(buf), b = PNG.sync.read(bgBuf); const m = new Uint8Array(a.width * a.height);
  for (let i = 0; i < m.length; i++) { const k = i * 4; const d = Math.abs(a.data[k] - b.data[k]) + Math.abs(a.data[k + 1] - b.data[k + 1]) + Math.abs(a.data[k + 2] - b.data[k + 2]); m[i] = d > 40 ? 1 : 0; }
  return { m, w: a.width, h: a.height };
}
function iou(A, B, mirror) {
  let best = 0;
  for (let s = -4; s <= 4; s++) {   // 캐릭터 화면 x가 정수가 아닐 수 있어 몇 px 밀어 가며 최댓값
    let inter = 0, uni = 0;
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
      const bx = mirror ? A.w - 1 - x + s : x + s; const bv = bx >= 0 && bx < A.w ? B.m[y * A.w + bx] : 0; const av = A.m[y * A.w + x];
      if (av && bv) inter++; if (av || bv) uni++;
    }
    best = Math.max(best, uni ? inter / uni : 0);
  }
  return best;
}
/** 실루엣 안 픽셀의 평균 RGB 차이 (mirror = B를 좌우로 뒤집어 비교). 몇 px 밀어 가며 최솟값 */
function colorDiff(aBuf, bBuf, mask, mirror) {
  const a = PNG.sync.read(aBuf), b = PNG.sync.read(bBuf); let best = Infinity;
  for (let s = -4; s <= 4; s++) {
    let sum = 0, n = 0;
    for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
      if (!mask.m[y * a.width + x]) continue;
      const bx = mirror ? a.width - 1 - x + s : x + s; if (bx < 0 || bx >= a.width) continue;
      const i = (y * a.width + x) * 4, j = (y * a.width + bx) * 4;
      sum += Math.abs(a.data[i] - b.data[j]) + Math.abs(a.data[i + 1] - b.data[j + 1]) + Math.abs(a.data[i + 2] - b.data[j + 2]); n++;
    }
    if (n) best = Math.min(best, sum / n);
  }
  return best;
}
async function waitCam(page) {
  let last = null;
  for (let i = 0; i < 60; i++) {
    const c = await ev(page, () => { const cam = window.__game.scene.getScene('Game').cameras.main; return `${cam.scrollX.toFixed(2)},${cam.scrollY.toFixed(2)},${cam.zoom}`; });
    if (c === last) return; last = c; await sleep(150);
  }
}
async function flipTest(page, art) {
  await ev(page, (a) => window.__debug.setArt(a), art);
  await setup(page, 'field_machete'); await ev(page, () => window.__debug.bodyOnly(true));
  const W = 90, H = 100;
  const shotAt = async () => { const P = await pos(page); const c = await client(page, P.x, P.y, 0); return page.screenshot({ clip: { x: Math.round(c.x) - W / 2, y: Math.round(c.y) - H + 12, width: W, height: H } }); };
  await waitCam(page);   // 순간 이동 뒤 카메라가 따라와 멈출 때까지
  await ev(page, () => window.__debug.face(1, 0)); await sleep(500); const east = await shotAt(); const fe = await rf(page);
  await ev(page, () => window.__debug.face(-1, 0)); await sleep(500); const west = await shotAt(); const fw = await rf(page);
  await ev(page, () => window.__debug.hidePlayer(true)); await sleep(200); const bg = await shotAt();   // 배경(같은 카메라 위치)
  await ev(page, () => window.__debug.hidePlayer(false));
  await ev(page, () => window.__debug.bodyOnly(false));
  writeFileSync(`${SHOT}/flip-${art}-east.png`, east); writeFileSync(`${SHOT}/flip-${art}-west.png`, west);
  const E = silhouette(east, bg), Wm = silhouette(west, bg);
  const mir = iou(Wm, E, true);
  // 옆모습 실루엣은 거의 좌우 대칭이라 모양만으로는 약하다 → 실루엣 안의 색(얼굴·가방 위치)을 비교
  const dm = colorDiff(west, east, Wm, true), ds = colorDiff(west, east, Wm, false);
  check(`[${art}] 서쪽 그림 = 동쪽 그림의 좌우 거울 (실제 렌더 픽셀)`, mir > 0.85 && dm < ds * 0.6, `실루엣 거울 IoU ${mir.toFixed(3)} · 색 차이 거울 ${dm.toFixed(1)} / 그대로 ${ds.toFixed(1)}`);
  check(`[${art}] 반전은 flipX 하나 (배율은 양수)`, fw.bodyFlipX === true && fe.bodyFlipX === false && fw.bodyScaleX > 0, `west flipX ${fw.bodyFlipX} scaleX ${fw.bodyScaleX?.toFixed(2)}`);
}

// ---------------- 1) 이동 중 바라보는 방향 ----------------
// 화면 기준: A = 왼쪽(180°) · D = 오른쪽(0°) · W = 위(−90°) · S = 아래(90°)
const KEYDIR = { A: 180, D: 0, W: -90, S: 90, WA: -135, WD: -45, SA: 135, SD: 45 };
async function runKeys(page, keys, ms) {
  const a = await pos(page);
  for (const k of keys) await page.keyboard.down(k); await sleep(ms); const f = await rf(page); for (const k of keys) await page.keyboard.up(k);
  const b = await pos(page); f.moved = Math.hypot(b.x - a.x, b.y - a.y);
  if (f.moved < 0.3) console.log(`  (경고) ${keys.join('')}: 거의 움직이지 않음 ${f.moved.toFixed(2)} @ ${a.x.toFixed(1)},${a.y.toFixed(1)}`);
  return f;
}
async function facingTests(page, art) {
  await ev(page, (a) => window.__debug.setArt(a), art);
  await ev(page, () => window.__debug.setMoveFacing('move'));
  await setup(page, 'field_machete', 'leather_shield');
  const W = 1280;
  // 신고 상황: 커서 왼쪽 + A
  await page.mouse.move(120, 360); await sleep(100);
  let f = await runKeys(page, ['A'], 700);
  check(`[${art}] 커서 왼쪽 + A → 왼쪽을 본다`, angDiff(f.aim, 180) < 30 && f.bodyFlipX === true, `aim ${f.aim.toFixed(0)} flipX ${f.bodyFlipX}`);
  // 커서 오른쪽 끝 고정 + 방향키
  await setup(page, 'field_machete', 'leather_shield');
  await page.mouse.move(W - 10, 360); await sleep(100);
  for (const [k, deg] of Object.entries(KEYDIR)) {
    await setup(page, 'field_machete', 'leather_shield'); await page.mouse.move(W - 10, 360);
    f = await runKeys(page, k.split(''), 650);
    check(`[${art}] 커서 오른쪽 끝 + ${k} → ${deg}° 방향`, angDiff(f.aim, deg) < 32, `aim ${f.aim.toFixed(0)} (dir8 ${f.dir8})`);
  }
  // 공격 버튼 누른 채 A → 커서(오른쪽) 유지 · 떼고 0.25초 뒤 왼쪽
  await setup(page, 'field_machete', 'leather_shield');
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.4, -1.4));
  await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 1e6; m.speed = 0; m.def = { ...m.def, damage: 0 }; }, id);
  const m = await ev(page, (id) => window.__debug.monster(id), id); const mc = await client(page, m.x, m.y, 18);
  await page.mouse.move(mc.x, mc.y); await sleep(100);
  await page.keyboard.down('Shift'); await page.mouse.down(); await page.keyboard.down('A');
  const P0 = await pos(page); const mAng = Math.atan2(mc.y - (await client(page, P0.x, P0.y, 18)).y, mc.x - (await client(page, P0.x, P0.y, 18)).x) * 180 / Math.PI;
  let worst = 0; for (let i = 0; i < 12; i++) { await sleep(80); const g = await rf(page); if (i >= 2) worst = Math.max(worst, angDiff(g.aim, mAng)); }
  check(`[${art}] 공격 버튼 누른 채 A → 커서(몬스터) 쪽을 본다`, worst < 60, `커서 쪽에서 최대 ${worst.toFixed(0)}° 벗어남`);
  await page.mouse.up(); await page.keyboard.up('Shift');
  // 진행 중인 스윙(+후딜)이 끝날 때까지는 공격 방향 고정(v0.18.0) → 끝난 뒤 aimHoldSec(0.25초) 동안 커서 유지 → 이동 방향
  const t0w = Date.now(); while (Date.now() - t0w < 3000 && (await ev(page, () => !!window.__game.scene.getScene('Game').world.player.swing))) await sleep(15);
  await sleep(90); const early = await rf(page);
  // 소프트웨어 렌더러는 게임 시간이 실제보다 느리므로 게임 시간으로 잰다: 스윙 끝 + 0.4초(게임)
  const t1w = Date.now(); while (Date.now() - t1w < 4000 && (await ev(page, () => { const g = window.__game.scene.getScene('Game'); return g.world.time - g.ctrl.lastAttackAt; })) < 0.4) await sleep(15);
  const late = await rf(page); await page.keyboard.up('A');
  check(`[${art}] 버튼을 떼고 스윙이 끝난 뒤 0.25초 → 이동 방향(왼쪽)으로 돌아선다`, angDiff(early.aim, 180) > 90 && angDiff(late.aim, 180) < 35, `스윙 끝+0.09초 ${early.aim.toFixed(0)} → +0.4초(게임) ${late.aim.toFixed(0)}`);
  // 우클릭 막기 누른 채 이동 → 커서 방향
  await setup(page, 'field_machete', 'leather_shield'); await page.mouse.move(W - 10, 360); await sleep(80);
  await page.mouse.down({ button: 'right' }); f = await runKeys(page, ['A'], 700); await page.mouse.up({ button: 'right' });
  check(`[${art}] 우클릭 막기 누른 채 A → 커서(오른쪽) 유지`, angDiff(f.aim, 0) < 40, `aim ${f.aim.toFixed(0)}`);
  // 클릭 이동 → 이동 방향 (가는 도중 커서를 반대쪽으로 옮겨도)
  await setup(page, 'field_machete'); let P = await pos(page);
  const lc = await client(page, P.x - 3, P.y + 3, 0); await page.mouse.move(lc.x, lc.y); await page.mouse.down(); await sleep(80); await page.mouse.up();
  await page.mouse.move(W - 10, 100); await sleep(400); f = await rf(page);
  check(`[${art}] 클릭 이동 → 이동 방향(왼쪽)`, angDiff(f.aim, 180) < 35, `aim ${f.aim.toFixed(0)}`);
  // 깜빡임: A로 2초 직진하는 동안 방향 전환 횟수
  await setup(page, 'field_machete'); await page.mouse.move(W - 10, 360);
  const t0 = (await rf(page)).turns; await runKeys(page, ['A'], 2000); const t1 = (await rf(page)).turns;
  check(`[${art}] 직진 중 방향이 깜빡이지 않는다`, t1 - t0 <= 1, `전환 ${t1 - t0}회`);
  // 트윈스틱 설정 → 항상 커서
  await ev(page, () => window.__debug.setMoveFacing('cursor'));
  await setup(page, 'field_machete'); await page.mouse.move(W - 10, 360); await sleep(80);
  f = await runKeys(page, ['A'], 700);
  check(`[${art}] 설정 '항상 커서' → A로 가도 커서(오른쪽)`, angDiff(f.aim, 0) < 40, `aim ${f.aim.toFixed(0)}`);
  await ev(page, () => window.__debug.setMoveFacing('move'));
  if (art === 'hand') {
    await setup(page, 'field_machete'); await page.mouse.move(W - 10, 360);
    await page.keyboard.down('A'); await sleep(700); const d = await ev(page, () => window.__debug.handRig()); await page.keyboard.up('A');
    check('[hand] 이동 방향을 볼 땐 무기를 내려 든다', d.carry > 0.9, `carry ${d.carry.toFixed(2)}`);
  }
}

// ---------------- 2) 발굴: 맞고 다시 눌러 이어 파기 반복 ----------------
async function digRound(page) {
  await page.mouse.down({ button: 'right' });
  const t0 = Date.now(); while (Date.now() - t0 < 1500 && !(await ev(page, () => window.__debug.digState()))) await sleep(10);
  const end = Date.now() + 4000;
  while (Date.now() < end) { const s = await ev(page, () => window.__debug.digState()); if (!s || s.phase === 'spin') break; await sleep(10); }
  await sleep(150);
  await page.mouse.up({ button: 'right' });
}
async function digStress(page, n) {
  await ev(page, () => window.__debug.setArt('hand'));
  let ok = 0; const bad = [];
  for (let i = 0; i < n; i++) {
    await setup(page, 'field_machete');
    const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
    await moveTo(page, site.x, site.y, 0);
    await page.mouse.down({ button: 'right' }); await sleep(150 + (i % 5) * 60);
    await ev(page, () => window.__game.scene.getScene('Game').world.damagePlayer(5, 'phys', null));
    await sleep((i % 3) * 60);
    await page.mouse.up({ button: 'right' });
    await sleep(80 + (i % 4) * 100);
    await moveTo(page, site.x, site.y, 0);
    await digRound(page);
    await sleep(200);
    const s = (await ev(page, () => window.__debug.digSites())).find((x) => x.id === site.id);
    if (s && s.round === 1) ok++; else bad.push({ i, round: s?.round, rc: await ev(page, () => window.__debug.rc()) });
  }
  check(`발굴 중 피격 → 다시 우클릭으로 이어 파기 (${n}회 반복)`, ok === n, `${ok}/${n}${bad.length ? ' ' + JSON.stringify(bad.slice(0, 3)) : ''}`);
}
// 발굴 바늘: 히트스톱 중에도 돈다
async function digHitstop(page) {
  await setup(page, 'field_machete');
  const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
  await waitCam(page); await moveTo(page, site.x, site.y, 0);
  await page.mouse.down({ button: 'right' });
  const tw = Date.now(); while (Date.now() - tw < 3000 && (await ev(page, () => window.__debug.digState()?.phase)) !== 'spin') await sleep(15);
  await sleep(100);
  const a = await ev(page, () => { const g = window.__game.scene.getScene('Game'); g.world.hitstop(1500); return window.__debug.digState()?.t ?? -1; });
  await sleep(250);
  const b = await ev(page, () => ({ t: window.__debug.digState()?.t ?? -1, frozen: window.__game.scene.getScene('Game').world.frozen }));
  await page.mouse.up({ button: 'right' });
  check('발굴 바늘은 히트스톱 중에도 돈다 (실시간)', b.frozen && b.t > a + 0.04, `히트스톱 중(${b.frozen}) ${a.toFixed(2)} → ${b.t.toFixed(2)}`);
}
// 쉬는 시간(pause)에 누른 채로 있으면 준비되는 순간 다음 회차 시작
async function digQueued(page) {
  await setup(page, 'field_machete');
  const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
  await waitCam(page); await moveTo(page, site.x, site.y, 0);
  await page.mouse.down({ button: 'right' });
  let tw = Date.now(); while (Date.now() - tw < 3000 && (await ev(page, () => window.__debug.digState()?.phase)) !== 'spin') await sleep(15);
  await page.mouse.up({ button: 'right' });   // 1회차 판정 → 쉬는 시간
  tw = Date.now(); while (Date.now() - tw < 3000 && (await ev(page, () => window.__debug.digState()?.phase)) !== 'pause') await sleep(10);
  await page.mouse.down({ button: 'right' });   // 쉬는 시간 중에 누름
  tw = Date.now(); let ph = null; while (Date.now() - tw < 5000) { ph = await ev(page, () => window.__debug.digState()?.phase); if (ph === 'spin') break; await sleep(15); }
  await page.mouse.up({ button: 'right' }); await sleep(300);
  const s2 = (await ev(page, () => window.__debug.digSites())).find((x) => x.id === site.id);
  check('발굴 쉬는 시간에 누른 채 → 준비되는 순간 다음 회차 (누름이 버려지지 않음)', ph === 'spin' && s2.round === 2, `단계 ${ph} · 회차 ${s2.round}`);
}
// 스카라베 떼 패링 창
async function scarabParry(page) {
  await setup(page, 'field_machete', 'leather_shield');
  const r = await ev(page, () => { const g = window.__game.scene.getScene('Game'); const w = g.world; const id = window.__debug.spawnMonsterAt('scarab_swarm', 0.7, 0); const m = w.monsters.find((o) => o.id === id); return m.def.parryWindowBonus ?? 0; });
  check('스카라베 떼 패링 창 +0.2초 (몬스터 데이터 parryWindowBonus)', Math.abs(r - 0.2) < 1e-6, `${r}`);
}

// ---------------- 영상 ----------------
async function video() {
  const TMP = `${VID}/_tmp0191`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, recordVideo: { dir: TMP, size: { width: 960, height: 540 } } });
  const t0 = Date.now(); const pg = await ctx.newPage(); await boot(pg);
  await ev(pg, () => window.__debug.zoom(1.8)); await sleep(600);
  const start = (Date.now() - t0) / 1000;
  await ev(pg, () => window.__debug.setMoveFacing('move'));
  await setup(pg, 'field_machete', 'leather_shield');
  await pg.mouse.move(80, 270); for (const k of ['A', 'D']) { await pg.keyboard.down(k); await sleep(1000); await pg.keyboard.up(k); }
  await pg.mouse.move(950, 270);
  for (const k of ['A', 'D', 'W', 'S', 'WA', 'SD']) { const ks = k.split(''); for (const x of ks) await pg.keyboard.down(x); await sleep(900); for (const x of ks) await pg.keyboard.up(x); }
  await pg.keyboard.down('Shift'); await pg.mouse.down(); await pg.keyboard.down('A'); await sleep(1200); await pg.mouse.up(); await pg.keyboard.up('Shift'); await sleep(1000); await pg.keyboard.up('A');
  await pg.mouse.down({ button: 'right' }); await pg.keyboard.down('A'); await sleep(1200); await pg.keyboard.up('A'); await pg.mouse.up({ button: 'right' });
  await ev(pg, () => window.__debug.setMoveFacing('cursor'));
  for (const k of ['A', 'D']) { await pg.keyboard.down(k); await sleep(1000); await pg.keyboard.up(k); }
  await ev(pg, () => window.__debug.setMoveFacing('move'));
  await ev(pg, () => window.__debug.setArt('legacy'));
  for (const k of ['A', 'D']) { await pg.keyboard.down(k); await sleep(1000); await pg.keyboard.up(k); }
  await sleep(500); await ctx.close();
  const f = readdirSync(TMP).find((x) => x.endsWith('.webm'));
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.max(0, start - 0.3)), '-i', `${TMP}/${f}`, '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-r', '30', `${VID}/v0191-facing.webm`]);
  rmSync(TMP, { recursive: true, force: true });
  console.log(`영상 → ${VID}/v0191-facing.webm`);
}

const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await boot(page);
if (which === 'flip' || which === 'all') { await flipTest(page, 'hand'); await flipTest(page, 'legacy'); }
if (which === 'facing' || which === 'all') { await facingTests(page, 'hand'); if (process.argv[3] !== 'hand') await facingTests(page, 'legacy'); }
if (which === 'dig' || which === 'all') { await digHitstop(page); await digQueued(page); await scarabParry(page); await digStress(page, DIG_N); }
if (which === 'video' || which === 'all') await video();
console.log(`\n${pass} PASS / ${fail} FAIL`);
if (errors.length) console.log('page errors:\n' + [...new Set(errors)].slice(0, 10).join('\n'));
await browser.close(); await server.close();
