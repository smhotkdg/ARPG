// v0.19.0 손 분리형 리그 검증 · 영상 (Playwright 실제 입력)
// 사용: npm run build && node scripts/v019-check.mjs [matrix|check|video|all] [영상 이름 일부]
// 훅(window.__debug)은 상황 준비·판정에만 쓰고, 이동·클릭·키는 page.mouse / page.keyboard로 넣는다.
import { chromium } from 'playwright';
import { preview } from 'vite';
import { PNG } from 'pngjs';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const only = process.argv[3] ?? '';
const SHOT = 'docs/screenshots/chibi'; const VID = 'docs/videos';
mkdirSync(SHOT, { recursive: true }); mkdirSync(VID, { recursive: true });
const PORT = 4198;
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
}
async function depart(page) {
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, null, { timeout: 30000 });
  await sleep(600);
}
const client = (page, x, y, lift = 0) => ev(page, ([x, y, l]) => window.__debug.toClient(x, y, l), [x, y, lift]);
const pos = (page) => ev(page, () => window.__debug.playerPos());
const hr = (page) => ev(page, () => window.__debug.handRig());
const topUp = (page) => ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; p.hp = p.maxHp = Math.max(p.maxHp, 5000); p.mana = p.stats.maxMana; });
async function setup(page, weapon, off = null) {
  await ev(page, ([w, o]) => { const d = window.__debug; d.clearMonsters(); d.gotoOpen(5); const p = window.__game.scene.getScene('Game').world.player; p.path = []; p.pending = null; return d.equipKit(w, o); }, [weapon, off]);
  await topUp(page); await sleep(250);
}
async function moveTo(page, x, y, lift = 0) { for (let i = 0; i < 3; i++) { const c = await client(page, x, y, lift); await page.mouse.move(c.x, c.y); await sleep(60); } }

const KITS = [
  ['field_machete', null, '마체테'], ['great_cleaver', null, '벌목도'], ['dig_pickaxe', null, '곡괭이'],
  ['harpoon', null, '작살(쇠지렛대)'], ['six_shooter', null, '리볼버'], ['double_shotgun', null, '엽총'],
  ['field_machete', 'leather_shield', '마체테+방패'], ['field_machete', 'storm_lantern', '마체테+랜턴'],
];
// 화면 각도 8방향: 동·남동·남·남서·서·북서·북·북동 (등각 투영: 대각선은 tile 대각선 = 화면 ±26.6°가 아니라 8방향 리그 기준 각도)
const DIRS = [['e', 1, 0], ['se', 2, 1], ['s', 0, 1], ['sw', -2, 1], ['w', -1, 0], ['nw', -2, -1], ['n', 0, -1], ['ne', 2, -1]];

// PNG 이어 붙이기
function upscale(buf, k) {
  const im = PNG.sync.read(buf); const o = new PNG({ width: im.width * k, height: im.height * k });
  for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) { const si = ((y / k | 0) * im.width + (x / k | 0)) * 4, di = (y * o.width + x) * 4; for (let c = 0; c < 4; c++) o.data[di + c] = im.data[si + c]; }
  return PNG.sync.write(o);
}
function grid(tiles, cols, cw, ch, pad = 2) {
  const rows = Math.ceil(tiles.length / cols);
  const out = new PNG({ width: cols * (cw + pad) + pad, height: rows * (ch + pad) + pad });
  out.data.fill(0); for (let i = 0; i < out.data.length; i += 4) { out.data[i] = 24; out.data[i + 1] = 20; out.data[i + 2] = 16; out.data[i + 3] = 255; }
  tiles.forEach((buf, i) => {
    const im = PNG.sync.read(buf); const ox = pad + (i % cols) * (cw + pad), oy = pad + Math.floor(i / cols) * (ch + pad);
    PNG.bitblt(im, out, 0, 0, Math.min(cw, im.width), Math.min(ch, im.height), ox, oy);
  });
  return PNG.sync.write(out);
}

async function matrix(page) {
  const tiles = []; const W = 84, H = 84, K = 3;
  await setup(page, KITS[0][0], null); await sleep(800);
  for (const [wb, ob, name] of KITS) {
    await setup(page, wb, ob);
    for (const [, x, y] of DIRS) {
      await ev(page, ([x, y]) => window.__debug.face(x, y), [x, y]);
      await sleep(350);
      const P = await pos(page); const c = await client(page, P.x, P.y, 26);
      tiles.push(upscale(await page.screenshot({ clip: { x: c.x - W / 2, y: c.y - H / 2 + 6, width: W, height: H } }), K));
    }
    console.log('matrix', name);
  }
  writeFileSync(`${SHOT}/weapon-matrix.png`, grid(tiles, 8, W * K, H * K));
  console.log(`→ ${SHOT}/weapon-matrix.png (행: ${KITS.map((k) => k[2]).join(' · ')} / 열: ${DIRS.map((d) => d[0]).join(' ')})`);
}

// 느린 재생으로 공격 한 번을 프레임 띠로 (행 = 무기)
async function strips(page) {
  const tiles = []; const W = 100, H = 84, K = 2, N = 16;
  await setup(page, KITS[0][0], null); await sleep(600);
  for (const [wb, ob] of KITS.slice(0, 6)) {
    await setup(page, wb, ob); await sleep(300);
    const gun = wb === 'six_shooter' || wb === 'double_shotgun';
    const id = await ev(page, (d) => window.__debug.spawnMonsterAt('mummy_laborer', d, 0.5), gun ? 3 : 0.9);
    await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 1e6; m.speed = 0; m.def = { ...m.def, damage: 0 }; }, id);
    const m = await ev(page, (id) => window.__debug.monster(id), id);
    const c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y); await sleep(200);
    await ev(page, () => window.__debug.slow(0.1));
    await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(250); await page.mouse.up(); await page.keyboard.up('Shift');
    for (let i = 0; i < N; i++) {
      const P = await pos(page); const pc = await client(page, P.x, P.y, 26);
      tiles.push(upscale(await page.screenshot({ clip: { x: pc.x - W / 2 + 10, y: pc.y - H / 2 + 4, width: W, height: H } }), K)); await sleep(240);
    }
    await ev(page, () => window.__debug.slow(1)); await sleep(500);
  }
  writeFileSync(`${SHOT}/attack-strips.png`, grid(tiles, N, W * K, H * K));
  console.log(`→ ${SHOT}/attack-strips.png`);
}

// ---------------- 검증 ----------------
async function checks(page) {
  await setup(page, 'field_machete');
  // 조준이 위(북)면 손이 몸 뒤, 아래(남)면 앞 · 왼쪽이면 무기 반전
  await ev(page, () => window.__debug.face(0, -1)); await sleep(400);
  const up = await hr(page);
  await ev(page, () => window.__debug.face(0, 1)); await sleep(400);
  const down = await hr(page);
  check('위를 보면 손·무기가 몸 뒤, 아래를 보면 앞', up && down && !up.front && down.front, `${up?.front}/${down?.front}`);
  await ev(page, () => window.__debug.face(-1, 0.1)); await sleep(400);
  const left = await hr(page);
  await ev(page, () => window.__debug.face(1, 0.1)); await sleep(400);
  const right = await hr(page);
  check('왼쪽을 겨누면 무기 상하 반전, 오른쪽이면 아님', left?.mirrored === true && right?.mirrored === false);
  // 공격: 스윙 중 동작 이름 · 궤적
  const P = await pos(page);
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.2, 0.2));
  const m = await ev(page, (id) => window.__debug.monster(id), id);
  const c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y); await sleep(150);
  await page.mouse.down(); let sawSlash = false, sawTrail = 0;
  for (let i = 0; i < 40; i++) { const d = await hr(page); if (d?.mode === 'slash') sawSlash = true; sawTrail = Math.max(sawTrail, d?.trail ?? 0); await sleep(25); }
  await page.mouse.up();
  check('마체테 기본 공격 = 손 동작 slash · 무기 끝 궤적', sawSlash && sawTrail >= 2, `궤적 점 최대 ${sawTrail}`);
  // 구르기: 손 숨김
  await ev(page, () => window.__debug.clearMonsters());
  await page.keyboard.down('Space'); await sleep(60); await page.keyboard.up('Space');
  let hid = false; for (let i = 0; i < 12; i++) { const d = await hr(page); if (d?.mode === 'roll' && !d.hands[0].v) hid = true; await sleep(20); }
  check('구르기: 몸 회전 · 손 숨김', hid);
  // 설정 전환: 기존 ↔ 손 분리형
  const k1 = await ev(page, () => window.__debug.setArt('legacy'));
  const k2 = await ev(page, () => window.__debug.setArt('hand'));
  check('설정 "플레이어 그림" 전환 (기존 ↔ 손 분리형)', k1 === 'legacy' && k2 === 'hand', `${k1} → ${k2}`);
  void P;
}

// ---------------- 영상 ----------------
const TMP = 'docs/videos/_tmp';
async function clip(name, fn, art = 'hand') {
  if (only && !name.includes(only)) return;
  rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, recordVideo: { dir: TMP, size: { width: 960, height: 540 } } });
  const t0 = Date.now(); const pg = await ctx.newPage();
  await boot(pg); await depart(pg);
  await ev(pg, (a) => window.__debug.setArt(a), art);
  await ev(pg, () => window.__debug.zoom(1.8));
  await sleep(800);
  const start = (Date.now() - t0) / 1000;
  await fn(pg);
  await sleep(600);
  await ctx.close();
  const f = readdirSync(TMP).find((x) => x.endsWith('.webm'));
  // 부팅 구간을 잘라 낸다 (영상은 페이지를 만든 순간부터 녹화됨)
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.max(0, start - 0.3)), '-i', `${TMP}/${f}`, '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-r', '30', `${VID}/${name}.webm`]);
  rmSync(TMP, { recursive: true, force: true });
  console.log(`영상 → ${VID}/${name}.webm`);
}
const noHurt = (page, id) => ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); if (m) { m.hp = m.maxHp = 1e6; } }, id);
async function holdKeys(page, keys, ms) { for (const k of keys) await page.keyboard.down(k); await sleep(ms); for (const k of keys) await page.keyboard.up(k); }

async function videos() {
  // 1) 커서 고정 · WASD로 원 그리며 달리기 (손·무기가 늘 커서를 겨눔)
  await clip('v019-circle-run', async (page) => {
    await setup(page, 'six_shooter'); const P = await pos(page);
    await moveTo(page, P.x + 3, P.y - 3, 10);
    const seq = [['W'], ['W', 'D'], ['D'], ['D', 'S'], ['S'], ['S', 'A'], ['A'], ['A', 'W']];
    for (let lap = 0; lap < 2; lap++) for (const k of seq) await holdKeys(page, k, 380);
    await setup(page, 'double_shotgun'); const Q = await pos(page); await moveTo(page, Q.x - 3, Q.y + 2, 10);
    for (const k of seq) await holdKeys(page, k, 380);
  });
  // 2) 무기 6종 × 10초 공격
  await clip('v019-weapons', async (page) => {
    for (const [wb] of KITS.slice(0, 6)) {
      await setup(page, wb);
      const gun = wb === 'six_shooter' || wb === 'double_shotgun';
      const ids = [];
      for (const [dx, dy] of gun ? [[3, 1], [2.5, -2], [-3, 1.5]] : [[1, 0.4], [0.6, -1], [-1, 0.6]]) { const id = await ev(page, ([x, y]) => window.__debug.spawnMonsterAt('mummy_laborer', x, y), [dx, dy]); await noHurt(page, id); ids.push(id); }
      const end = Date.now() + 10000; let i = 0;
      while (Date.now() < end) {
        await topUp(page);
        const m = await ev(page, (id) => window.__debug.monster(id), ids[i % ids.length]); i++;
        if (!m) continue;
        const c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y);
        await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(3200); await page.mouse.up(); await page.keyboard.up('Shift');
      }
    }
  });
  // 3) 우클릭 6종 + 발굴
  await clip('v019-rightclick', async (page) => {
    // 막기 · 패링 (방패)
    await setup(page, 'field_machete', 'leather_shield');
    let id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.3, 0)); await noHurt(page, id);
    let P = await pos(page); await moveTo(page, P.x + 2, P.y, 20);
    await page.mouse.down({ button: 'right' }); for (let i = 0; i < 20; i++) { await topUp(page); await sleep(150); } await page.mouse.up({ button: 'right' });
    for (let k = 0; k < 4; k++) { await page.mouse.down({ button: 'right' }); await sleep(450); await page.mouse.up({ button: 'right' }); await sleep(600); }
    // 비추기 (랜턴)
    await setup(page, 'field_machete', 'storm_lantern'); P = await pos(page); await moveTo(page, P.x + 2, P.y - 1, 10);
    await page.mouse.down({ button: 'right' }); await sleep(2500); await page.mouse.up({ button: 'right' }); await sleep(400);
    // 차지 강타 (양손 벌목도)
    await setup(page, 'great_cleaver'); id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.4, 0.3)); await noHurt(page, id);
    P = await pos(page); await moveTo(page, P.x + 1.4, P.y + 0.3, 18);
    for (let k = 0; k < 2; k++) { await page.mouse.down({ button: 'right' }); await sleep(2200); await page.mouse.up({ button: 'right' }); await sleep(900); }
    // 끌어당기기 (작살)
    await setup(page, 'harpoon');
    for (let k = 0; k < 2; k++) { id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 4, 0.5)); await noHurt(page, id); const m = await ev(page, (id) => window.__debug.monster(id), id); const c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y); await sleep(200); await page.mouse.down({ button: 'right' }); await sleep(150); await page.mouse.up({ button: 'right' }); await sleep(1500); await ev(page, () => window.__debug.clearMonsters()); }
    // 정조준 (리볼버) — 누른 채 쏘기
    await setup(page, 'six_shooter'); id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 4, -1)); await noHurt(page, id);
    let m = await ev(page, (id) => window.__debug.monster(id), id); let c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y);
    await page.mouse.down({ button: 'right' }); await sleep(1200); await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(1800); await page.mouse.up(); await page.keyboard.up('Shift'); await page.mouse.up({ button: 'right' }); await sleep(400);
    // 밀쳐내기 (방패 없는 한손)
    await setup(page, 'field_machete');
    for (let k = 0; k < 3; k++) { id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1, 0.3)); await noHurt(page, id); m = await ev(page, (id) => window.__debug.monster(id), id); c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y); await sleep(150); await page.mouse.down({ button: 'right' }); await sleep(120); await page.mouse.up({ button: 'right' }); await sleep(1100); await ev(page, () => window.__debug.clearMonsters()); }
    // 발굴 (흔적 위 우클릭: 바늘 타이밍 3회)
    await setup(page, 'dig_pickaxe');
    const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
    await moveTo(page, site.x, site.y, 0);
    for (let r = 0; r < 3; r++) {
      await topUp(page);
      await page.mouse.down({ button: 'right' });
      const t0 = Date.now(); while (Date.now() - t0 < 1500 && !(await ev(page, () => window.__debug.digState()))) await sleep(10);
      const end = Date.now() + 6000;
      while (Date.now() < end) { const s = await ev(page, () => window.__debug.digState()); if (!s) break; if (s.phase === 'spin') { const ang = s.t / 1.5 * 360; const mid = s.zone.start + s.zone.width / 2; if (ang >= mid - s.zone.width * 0.25) break; } await sleep(8); }
      await page.mouse.up({ button: 'right' });
      const e2 = Date.now() + 3000; while (Date.now() < e2) { const s = await ev(page, () => window.__debug.digState()); if (!s || s.phase === 'ready') break; await sleep(30); }
    }
    await sleep(1200);
  });
  // 4) 구르기 · 피격 · 사망
  await clip('v019-roll-hit-death', async (page) => {
    await setup(page, 'great_cleaver'); const P = await pos(page);
    for (const [dx, dy] of [[3, 0], [-3, 1], [0, 3], [1, -3]]) { await moveTo(page, P.x + dx, P.y + dy, 0); await sleep(200); await page.keyboard.press('Space'); await sleep(900); }
    for (let k = 0; k < 5; k++) { await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.damagePlayer(20, 'phys', null); }); await sleep(700); }
    await ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; p.maxHp = 100; p.hp = 5; });
    await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.damagePlayer(500, 'phys', null); });
    await sleep(3500);
  });
}
// 5) 비교: 기존 / 손 분리형 같은 동작을 찍어 좌우로 붙임 (ffmpeg)
async function compare() {
  const run = async (page) => {
    for (const wb of ['field_machete', 'great_cleaver', 'double_shotgun']) {
      await setup(page, wb); const gun = wb === 'double_shotgun';
      const id = await ev(page, (g) => window.__debug.spawnMonsterAt('mummy_laborer', g ? 3 : 1, 0.4), gun); await noHurt(page, id);
      const m = await ev(page, (id) => window.__debug.monster(id), id); const c = await client(page, m.x, m.y, 18); await page.mouse.move(c.x, c.y);
      await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(3500); await page.mouse.up(); await page.keyboard.up('Shift');
      const P = await pos(page); await moveTo(page, P.x - 3, P.y + 1, 0); await page.mouse.down(); await sleep(900); await page.mouse.up(); await sleep(400);
    }
  };
  await clip('_cmp-legacy', run, 'legacy');
  await clip('_cmp-hand', run, 'hand');
  if (only && !'v019-compare'.includes(only) && !only.includes('cmp')) return;
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${VID}/_cmp-legacy.webm`, '-i', `${VID}/_cmp-hand.webm`, '-filter_complex',
    "[0:v]drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='legacy':x=12:y=12:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.5[a];[1:v]drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='hand rig v0.19':x=12:y=12:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.5[b];[a][b]hstack=inputs=2:shortest=1",
    '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', `${VID}/v019-compare.webm`]);
  rmSync(`${VID}/_cmp-legacy.webm`); rmSync(`${VID}/_cmp-hand.webm`);
  console.log(`영상 → ${VID}/v019-compare.webm`);
}

// ?handrig 편집기 화면
if (which === 'editor' || which === 'all') {
  const ep = await (await browser.newContext({ viewport: { width: 1360, height: 820 } })).newPage();
  ep.on('pageerror', (e) => errors.push(String(e)));
  await ep.goto(`http://localhost:${PORT}/?handrig`); await sleep(4000);
  await ep.mouse.move(760, 260); await sleep(1200);
  await ep.screenshot({ path: `${SHOT}/handrig-editor.png` });
  check('?handrig 편집기가 열린다 (캔버스·슬라이더)', await ep.evaluate(() => document.querySelectorAll('canvas').length >= 3 && document.querySelectorAll('input[type=range]').length > 10));
  await ep.close();
}
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await boot(page); await depart(page);
if (which === 'matrix' || which === 'all') await matrix(page);
if (which === 'strips' || which === 'all') await strips(page);
if (which === 'check' || which === 'all') await checks(page);
if (which === 'video' || which === 'all') { await videos(); await compare(); }
console.log(`\n${pass} PASS / ${fail} FAIL`);
if (errors.length) console.log('page errors:\n' + [...new Set(errors)].slice(0, 10).join('\n'));
await browser.close(); await server.close();
void readFileSync;
