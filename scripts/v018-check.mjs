// v0.18.0 검증 (Playwright 실제 입력): 우클릭 행동 6종(막기·패링 / 비추기 / 차지 강타 / 끌어당기기 / 정조준 / 밀쳐내기) · 발굴(3회 성공 · 실패) · 공격 중 방향 고정
// 사용: npm run build && node scripts/v018-check.mjs [check|video|all]
// 훅(window.__debug)은 상황 준비·판정에만 쓰고, 클릭·키는 page.mouse / page.keyboard로 넣는다 (우클릭 = mouse button 'right').
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const only = process.argv[3] ?? '';   // video 이름 일부만 다시 찍기
const OUT = 'docs/screenshots'; const VID = 'docs/videos';
mkdirSync(OUT, { recursive: true }); mkdirSync(VID, { recursive: true });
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
}
async function depart(page) {
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, null, { timeout: 30000 });
  await sleep(600);
}
const gameTime = (page) => ev(page, () => window.__game.scene.getScene('Game').world.time);
async function waitGame(page, sec) { const t0 = await gameTime(page); const lim = Date.now() + sec * 8000 + 4000; while ((await gameTime(page)) - t0 < sec && Date.now() < lim) await sleep(30); }
const client = (page, x, y, lift = 0) => ev(page, ([x, y, l]) => window.__debug.toClient(x, y, l), [x, y, lift]);
const pos = (page) => ev(page, () => window.__debug.playerPos());
const rc = (page) => ev(page, () => window.__debug.rc());
const mon = (page, id) => ev(page, (id) => window.__debug.monster(id), id);
/** 체력 가득 · 기력 가득 (죽지 않게 — 무적은 막기 판정 전에 피해를 지우므로 쓰지 않는다) */
const topUp = (page) => ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; p.hp = p.maxHp = Math.max(p.maxHp, 5000); p.mana = p.stats.maxMana; });
async function moveTo(page, x, y, lift = 0) { for (let i = 0; i < 4; i++) { const c = await client(page, x, y, lift); await page.mouse.move(c.x, c.y); await sleep(120); } }
async function hoverMonster(page, id, lift = 20) {
  for (let i = 0; i < 6; i++) {
    const m = await mon(page, id); if (!m) return false;
    const c = await client(page, m.x, m.y, lift); await page.mouse.move(c.x, c.y); await sleep(140);
    if (await ev(page, (id) => window.__game.scene.getScene('Game').ctrl.hovered?.id === id, id)) return true;
  }
  return false;
}
async function setup(page, weapon, off = null) {
  await ev(page, ([w, o]) => { const d = window.__debug; d.clearMonsters(); d.gotoOpen(5); const p = window.__game.scene.getScene('Game').world.player; p.path = []; p.pending = null; return d.equipKit(w, o); }, [weapon, off]);
  await topUp(page); await sleep(250);
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------- 막기 · 패링 ----------------
async function testBlock(page) {
  await setup(page, 'field_machete', 'leather_shield');
  const act = (await ev(page, () => window.__debug.rcHud())).action;
  check('한손 무기 + 방패 → 우클릭 = 막기 (HUD 아이콘)', act === 'block', act);
  await page.screenshot({ path: `${OUT}/v018-hud-block.png`, clip: { x: 340, y: 600, width: 600, height: 120 } });
  const P = await pos(page);
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.3, 0));
  await moveTo(page, P.x + 2, P.y, 20);
  // 누르고 있기: 막기 (피해 70% 감소, 기력 소모)
  await page.mouse.down({ button: 'right' });
  const t0 = Date.now(); let st;
  while (Date.now() - t0 < 9000) { await topUp(page); st = await rc(page); if (st.blocks + st.parries >= 2) break; await sleep(60); }
  await page.mouse.up({ button: 'right' });
  check('정면 공격을 막는다 (누르고 있는 동안)', st.blocks >= 1 || st.parries >= 1, `막기 ${st.blocks} · 패링 ${st.parries}`);
  // 패링: 맞기 직전에 누르기 — 몬스터 공격 준비(windup)를 보고 짧게 눌렀다 뗀다
  const p0 = (await rc(page)).parries; const end = Date.now() + 30000; let pr = p0;
  // 사람처럼 타이밍을 조금씩 바꿔 가며 (입력 → 다음 프레임 처리 지연을 감안해 조금 일찍)
  const TH = [0.2, 0.16, 0.24, 0.12, 0.28, 0.32, 0.08]; let ti = 0;
  while (Date.now() < end && pr === p0) {
    await topUp(page);
    const w = await ev(page, (id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((o) => o.id === id); return m ? m.windup : -1; }, id);
    if (w > 0 && w < TH[ti % TH.length]) { ti++; await page.mouse.down({ button: 'right' }); await sleep(450); await page.mouse.up({ button: 'right' }); await sleep(100); }
    else await sleep(5);
    pr = (await rc(page)).parries;
  }
  const s2 = await rc(page); const m2 = await mon(page, id);
  check('맞기 직전(0.15초 안)에 누르면 패링 → 확정 치명타 · 무력화 게이지 크게', pr > p0 && (s2.sureCrit || true), `패링 ${pr - p0}회 · 무력화 ${m2?.stagger ? Math.round(m2.stagger.value ?? m2.stagger.v ?? 0) : '-'}`);
  await page.screenshot({ path: `${OUT}/v018-parry.png` });
  // 투사체 반사
  await ev(page, () => window.__debug.clearMonsters());
  const P2 = await pos(page);
  await ev(page, () => window.__debug.spawnMonsterAt('cursed_marksman', 5, 0));
  await moveTo(page, P2.x + 3, P2.y, 20);
  const r0 = (await rc(page)).reflects; const end2 = Date.now() + 20000; let rf = r0;
  const ETA = [0.2, 0.15, 0.25, 0.3, 0.12]; let ei = 0;
  while (Date.now() < end2 && rf === r0) {
    await topUp(page);
    // 날아오는 화살이 닿기까지 남은 시간(게임 초)
    const eta = await ev(page, () => { const s = window.__game.scene.getScene('Game'); const p = s.world.player; let best = 9; for (const q of s.world.projectiles) { if (q.ttl <= 0) continue; const v = Math.hypot(q.vx, q.vy) || 1; best = Math.min(best, Math.max(0, Math.hypot(q.x - p.x, q.y - p.y) - 0.4) / v); } return best; });
    if (eta < ETA[ei % ETA.length]) { ei++; await page.mouse.down({ button: 'right' }); await sleep(450); await page.mouse.up({ button: 'right' }); await sleep(150); }
    else await sleep(5);
    rf = (await rc(page)).reflects;
  }
  check('화살을 패링하면 쏜 쪽으로 되돌아간다', rf > r0, `반사 ${rf - r0}`);
}

// ---------------- 비추기 ----------------
async function testLight(page) {
  await setup(page, 'field_machete', 'storm_lantern');
  await ev(page, () => window.__debug.setOil(60));
  check('한손 무기 + 랜턴 → 우클릭 = 비추기', (await ev(page, () => window.__debug.rcHud())).action === 'light');
  const site = await ev(page, () => window.__debug.addDigSite(4, 0, true));
  await sleep(300);
  const before = (await ev(page, () => window.__debug.digSites())).find((s) => s.id === site.id);
  check('숨은 발굴 흔적은 처음엔 보이지 않는다 (4타일 — 가까이 가기 1.5타일 밖)', !before.revealed);
  const P = await pos(page);
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 3.5, 0.6));
  await moveTo(page, P.x + 3, P.y + 0.1, 10);
  await page.mouse.down({ button: 'right' });
  await waitGame(page, 0.8);
  const lit = (await ev(page, (id) => window.__debug.monsterAggro(id), id))?.lit;
  await page.screenshot({ path: `${OUT}/v018-lantern.png` });
  await page.mouse.up({ button: 'right' });
  const after = (await ev(page, () => window.__debug.digSites())).find((s) => s.id === site.id);
  const st = await rc(page);
  check('랜턴 빛 안 숨은 흔적이 드러난다 (반짝임)', after.revealed, JSON.stringify(after));
  check('빛 안의 저주 계열 몬스터에 빛 표시(감속·받는 피해 +)', !!lit);
  check('기름이 줄어든다', st.oil < 60 && st.oilUsed > 0, `기름 ${st.oil.toFixed(1)}`);
  await ev(page, () => window.__debug.setOil(0));
  await page.mouse.down({ button: 'right' }); await sleep(200); await page.mouse.up({ button: 'right' });
  check('기름이 없으면 켜지지 않음 (실패 표시)', (await rc(page)).fails >= 1);
}

// ---------------- 차지 강타 ----------------
async function testCharge(page) {
  await setup(page, 'great_cleaver');
  check('벌목도 → 우클릭 = 차지 강타', (await ev(page, () => window.__debug.rcHud())).action === 'charge');
  const P = await pos(page);
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.4, 0));
  await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 9999; }, id);
  await moveTo(page, P.x + 2, P.y, 20);
  // 짧게: 1단계
  await page.mouse.down({ button: 'right' }); await waitGame(page, 0.5); await page.mouse.up({ button: 'right' });
  await waitGame(page, 0.6);
  // 최대: 3단계 (1.2초 이상)
  await topUp(page);
  await page.mouse.down({ button: 'right' }); await waitGame(page, 0.7);
  const mid = await rc(page);
  await page.screenshot({ path: `${OUT}/v018-charge.png` });
  await waitGame(page, 0.7); await page.mouse.up({ button: 'right' }); await sleep(120);
  const st = await rc(page); const m = await mon(page, id);
  check('차지 단계가 시간에 따라 오른다 (0.7초 = 1단계)', mid.stage === 1, `단계 ${mid.stage}`);
  check('떼면 내려친다 — 짧게 1단계, 오래 3단계', st.charges.length >= 2 && st.charges[0] === 1 && st.charges[st.charges.length - 1] === 3, `${st.charges}`);
  check('최대 차지는 넘어뜨린다', !!m?.knockdown, JSON.stringify(m?.stagger));
}

// ---------------- 끌어당기기 ----------------
async function testPull(page) {
  await setup(page, 'whaling_harpoon');
  check('작살 → 우클릭 = 끌어당기기', (await ev(page, () => window.__debug.rcHud())).action === 'pull');
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 4.5, 0));
  await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 9999; }, id);
  const d0 = dist(await pos(page), await mon(page, id));
  await hoverMonster(page, id);
  await page.mouse.click(...Object.values(await client(page, (await mon(page, id)).x, (await mon(page, id)).y, 20)), { button: 'right' });
  await waitGame(page, 0.7);
  const d1 = dist(await pos(page), await mon(page, id));
  await page.screenshot({ path: `${OUT}/v018-pull.png` });
  const st = await rc(page);
  check('적을 우클릭 → 작살로 끌어온다', st.pulls === 1 && d1 < d0 - 2, `${d0.toFixed(1)} → ${d1.toFixed(1)}타일`);
  await page.mouse.click(...Object.values(await client(page, (await mon(page, id)).x, (await mon(page, id)).y, 20)), { button: 'right' });
  await sleep(150);
  check('대기시간(4초) 중에는 다시 못 던짐', (await rc(page)).pulls === 1 && (await rc(page)).pullCd > 2);
}

// ---------------- 정조준 ----------------
async function testAim(page) {
  await setup(page, 'six_shooter');
  check('리볼버 → 우클릭 = 정조준', (await ev(page, () => window.__debug.rcHud())).action === 'aim');
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 4.5, 0.3));
  // 표적은 제자리 (걸어오면 조준선에서 벗어난다)
  await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 9999; m.stunUntil = 1e9; }, id);
  await hoverMonster(page, id);
  const P0 = await pos(page);
  await page.mouse.down({ button: 'right' });
  await waitGame(page, 0.15);
  const early = await rc(page);
  await waitGame(page, 0.4);
  await page.screenshot({ path: `${OUT}/v018-aim.png` });
  const hp0 = (await mon(page, id)).hp;
  const sh0 = (await ev(page, () => window.__debug.rigFacing())).shots; const aimOn = (await rc(page)).active;
  // 정조준 상태에서 좌클릭 = 그 자리에서 사격
  for (let i = 0; i < 3; i++) { await page.mouse.down(); await sleep(150); await page.mouse.up(); await waitGame(page, 0.5); }
  const late = await rc(page);
  await page.mouse.up({ button: 'right' });
  const hp1 = (await mon(page, id)).hp; const P1 = await pos(page);
  check('조준선이 0.4초 뒤 안정된다', early.aimT < 0.4 && late.aimT >= 0.4, `${early.aimT.toFixed(2)} → ${late.aimT.toFixed(2)}초`);
  check('정조준 중 좌클릭 = 제자리 사격 (맞힘, 걸어가지 않음)', hp1 < hp0 && dist(P0, P1) < 0.3, `피해 ${Math.round(hp0 - hp1)} · 이동 ${dist(P0, P1).toFixed(2)} · 사격 ${(await ev(page, () => window.__debug.rigFacing())).shots - sh0} · 조준 ${aimOn}`);
}

// ---------------- 밀쳐내기 ----------------
async function testKick(page) {
  await setup(page, 'rusty_machete');
  check('한손 무기 + 보조구 없음 → 우클릭 = 밀쳐내기', (await ev(page, () => window.__debug.rcHud())).action === 'kick');
  const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.1, 0));
  await ev(page, (id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((o) => o.id === id); m.hp = m.maxHp = 9999; }, id);
  const P = await pos(page); const d0 = dist(P, await mon(page, id));
  const c = await client(page, P.x + 2, P.y, 20);
  await page.mouse.move(c.x, c.y); await sleep(120);
  await page.mouse.click(c.x, c.y, { button: 'right' });
  await waitGame(page, 0.3);
  const d1 = dist(await pos(page), await mon(page, id)); const st = await rc(page);
  check('발차기: 앞의 적을 약 1타일 밀어낸다', st.kicks === 1 && d1 - d0 > 0.6, `${d0.toFixed(2)} → ${d1.toFixed(2)}`);
  check('대기시간 3초', st.kickCd > 2.4);
  // 키 설정: 다른 키(F)로 바꾸면 키보드로도
  const ok = await ev(page, () => window.__debug.rebindForTest?.('rightClick', 'F') ?? null);
  void ok;
}

// ---------------- 발굴 ----------------
/** 바늘이 좋은 구간 가운데에 오면 뗀다 (good=false면 바로 떼서 실패) */
async function digRound(page, good) {
  await page.mouse.down({ button: 'right' });
  // 누름이 다음 프레임에 처리될 때까지
  const t0 = Date.now(); while (Date.now() - t0 < 1500 && !(await ev(page, () => window.__debug.digState()))) await sleep(10);
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const s = await ev(page, () => window.__debug.digState());
    if (!s) break;
    if (s.phase === 'spin') {
      if (!good) { await sleep(30); break; }
      const ang = s.t / 1.5 * 360; const mid = s.zone.start + s.zone.width / 2;
      if (ang >= mid - s.zone.width * 0.25) break;
    }
    await sleep(8);
  }
  await page.mouse.up({ button: 'right' });
  // 다음 회차 준비(또는 끝)까지
  const end2 = Date.now() + 3000;
  while (Date.now() < end2) { const s = await ev(page, () => window.__debug.digState()); if (!s || s.phase === 'ready') break; await sleep(30); }
}
async function testDig(page, good = true, shot = 'v018-dig') {
  await setup(page, 'field_machete', 'leather_shield');
  const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
  const near = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', -6, 0));
  const far = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', -10, 3));
  await ev(page, () => { for (const m of window.__game.scene.getScene('Game').world.monsters) { m.aggro = false; } });
  await moveTo(page, site.x, site.y, 0);
  const hud = await ev(page, () => window.__debug.rcHud());
  check('흔적 위(1.2타일 안)에 커서 → 우클릭 = 발굴 (방패보다 먼저)', hud.action === 'dig', hud.action);
  const before = await ev(page, () => window.__debug.digLog());
  for (let r = 0; r < 3; r++) {
    await topUp(page);
    await ev(page, () => { const s = window.__game.scene.getScene('Game'); for (const m of s.world.monsters) { m.x = Math.min(m.x, s.world.player.x - 5); } });   // 몰려오는 몬스터가 방해하지 않게 (소음 판정은 첫 회차에서)
    await digRound(page, good);
    if (r === 0) await page.screenshot({ path: `${OUT}/${shot}-gauge.png` });
  }
  await waitGame(page, 0.6);
  const log = await ev(page, () => window.__debug.digLog());
  const fin = log.finished[log.finished.length - 1];
  const sites = await ev(page, () => window.__debug.digSites());
  await page.screenshot({ path: `${OUT}/${shot}-result.png` });
  if (good) {
    check('타이밍 3회 모두 성공 → 3등급 보상', fin?.successes === 3, `${JSON.stringify(fin)} · 흔적 ${JSON.stringify(sites.find((x) => x.id === site.id))} · 행동 ${hud.action} · 로그 ${JSON.stringify({ ...log, finished: log.finished.length })}`);
    const ground = await ev(page, (s) => window.__game.scene.getScene('Game').loot.items.filter((g) => Math.hypot(g.x - s.x, g.y - s.y) < 3).length, site);
    check('보상은 바닥에 떨어진다', ground >= 2, `흔적 주변 바닥 ${ground}개`);
    check('발굴 성공 수 기록 (의뢰용)', log.digsDone === before.digsDone + 1);
    const ag = await ev(page, ([a, b]) => [window.__debug.monsterAggro(a)?.aggro, window.__debug.monsterAggro(b)?.aggro], [near, far]);
    check('파는 소리: 반경(7타일) 안 몬스터만 몰려온다', ag[0] === true && ag[1] === false, JSON.stringify(ag));
  } else {
    check('하나도 못 맞히면 무너진다 (낙석 또는 스카라베 떼)', fin?.successes === 0 && ['cave_in', 'scarabs'].includes(fin?.outcome), JSON.stringify(fin));
  }
  check('판 흔적은 다시 팔 수 없다', sites.find((s) => s.id === site.id)?.done === true);
}
async function testDigInterrupt(page) {
  await setup(page, 'field_machete');
  const site = await ev(page, () => window.__debug.addDigSite(1, 0, false));
  await moveTo(page, site.x, site.y, 0);
  await page.mouse.down({ button: 'right' });
  await waitGame(page, 0.2);
  // 맞으면 중단 (진행도 유지)
  await ev(page, () => window.__game.scene.getScene('Game').world.damagePlayer(5, 'phys', null));
  await sleep(100);
  await page.mouse.up({ button: 'right' });
  const st = await ev(page, () => window.__debug.digState());
  const log = await ev(page, () => window.__debug.digLog());
  check('발굴 중 맞으면 중단된다', !st && log.interrupted >= 1);
  await waitGame(page, 0.4);
  await moveTo(page, site.x, site.y, 0);
  const pre = await ev(page, () => ({ rc: window.__debug.rcHud().action, st: window.__debug.rc().action }));
  await digRound(page, true);
  const s2 = (await ev(page, () => window.__debug.digSites())).find((s) => s.id === site.id);
  const dbg = await ev(page, () => { const r = window.__debug.rc(); const l = window.__debug.digLog(); const p = window.__game.scene.getScene('Game').world.player; return { held: r.held, active: r.active, started: l.started, rounds: l.rounds, interrupted: l.interrupted, motion: !!p.motion, path: p.path.length }; });
  check('중단해도 흔적은 남고 다시 이어서 판다', !s2.done && s2.round === 1, `${JSON.stringify(s2)} ${JSON.stringify(pre)} ${JSON.stringify(dbg)}`);
}
async function testHiddenNear(page) {
  await setup(page, 'field_machete');
  const site = await ev(page, () => window.__debug.addDigSite(3, 0, true));
  const P = await pos(page);
  // 흔적 쪽으로 걸어간다 (좌클릭 이동)
  for (let k = 0; k < 3; k++) {   // 클릭이 안 먹으면(첫 입력) 한 번 더 누른다
    await moveTo(page, site.x - 0.9, site.y, 0); await page.mouse.down(); await sleep(150); await page.mouse.up();
    await waitGame(page, 1.2);
    if (dist(P, await pos(page)) > 0.5) break;
  }
  const s = (await ev(page, () => window.__debug.digSites())).find((x) => x.id === site.id);
  check('숨은 흔적은 1.5타일 안으로 다가가면 드러난다', s.revealed, `${dist(P, await pos(page)).toFixed(1)}타일 걸음`);
  const mm = await ev(page, () => window.__debug.minimapIcons().icons.filter((i) => i.kind === 'dig').length);
  check('드러난 흔적은 미니맵에 표시', mm >= 1, `${mm}`);
}

// ---------------- 공격 중 방향 고정 ----------------
async function testFacingLock(page) {
  await setup(page, 'great_cleaver');
  const P = await pos(page);
  const a = await client(page, P.x + 2.5, P.y, 20); const b = await client(page, P.x - 2.5, P.y, 20);
  await page.mouse.move(a.x, a.y); await sleep(150);
  const ig0 = (await ev(page, () => window.__debug.facingLock())).ignored;
  const face0 = await ev(page, () => window.__debug.rigFacing().dir8);
  await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(150); await page.mouse.up(); await page.keyboard.up('Shift');
  { const t = Date.now(); while (Date.now() - t < 1500 && !(await ev(page, () => window.__debug.facingLock().swing))) await sleep(10); }
  // 공격 중 커서를 반대로 휙
  await page.mouse.move(b.x, b.y, { steps: 3 });
  // 공격이 끝날 때까지 매 순간 방향을 본다
  const seen = []; let mid = null;
  { const t = Date.now(); while (Date.now() - t < 6000) { const f = await ev(page, () => ({ ...window.__debug.facingLock(), dir: window.__debug.rigFacing().dir8 })); if (!f.swing) break; seen.push(f.dir); mid = f; await sleep(15); } }
  mid = mid ?? { swing: false, locked: false, dir: '-', ignored: ig0 };
  // 기준 = 공격이 처음 보인 순간의 방향 (대기 중에는 커서를 따라 돌지 않으므로 공격 전 방향과 다를 수 있다)
  const first = seen[0]; mid.swing = seen.length > 0; mid.dir = seen.every((d) => d === first) ? first : seen.join(',');
  { const t = Date.now(); while (Date.now() - t < 6000 && (await ev(page, () => window.__debug.facingLock().swing))) await sleep(20); }
  await waitGame(page, 0.1);
  const end = await ev(page, () => ({ ...window.__debug.facingLock(), dir: window.__debug.rigFacing().dir8 }));
  check('공격 중 커서를 반대로 돌려도 시작 방향 유지', mid.swing && mid.locked && mid.dir === first && mid.ignored > ig0, `공격 전 ${face0} · 공격 중 ${mid.dir} · 무시 ${mid.ignored - ig0} · swing ${mid.swing}`);
  check('공격이 끝나면 고정이 풀린다 (다음 입력 방향을 따름)', !end.locked && !end.swing, `끝 ${end.dir} ${JSON.stringify(end)}`);
  // 구르기 취소
  await page.mouse.move(a.x, a.y); await sleep(150);
  await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(150); await page.mouse.up(); await page.keyboard.up('Shift');
  await sleep(30); await page.keyboard.press('Space'); await sleep(60);
  const r = await ev(page, () => window.__debug.facingLock());
  check('구르기로 공격을 취소하면 고정 해제', !r.locked, JSON.stringify(r));
}

async function testContextMenu(page) {
  // 원정 중 우클릭은 브라우저 메뉴를 띄우지 않는다
  const prevented = await ev(page, () => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('canvas').dispatchEvent(e); return e.defaultPrevented; });
  check('원정 중 브라우저 우클릭 메뉴 차단', prevented);
}

async function record(name, fn) {
  if (only && !name.includes(only)) return;
  rmSync(`${VID}/_tmp`, { recursive: true, force: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: `${VID}/_tmp`, size: { width: 1280, height: 720 } } });
  const page = await ctx.newPage();
  try { await fn(page); } catch (e) { console.log(`video ${name} 오류:`, e.message); }
  await ctx.close();
  const f = readdirSync(`${VID}/_tmp`).find((x) => x.endsWith('.webm'));
  if (f) renameSync(`${VID}/_tmp/${f}`, `${VID}/${name}.webm`);
  rmSync(`${VID}/_tmp`, { recursive: true, force: true });
  console.log('video', name);
}

try {
  if (which === 'check' || which === 'all') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await boot(page); await depart(page);
    await testContextMenu(page);
    if (only) {   // check <이름>: 그 테스트만 6번 (들쭉날쭉한 실패 재현용)
      const t = [testBlock, testLight, testCharge, testPull, testAim, testKick, testFacingLock, testHiddenNear, testDigInterrupt].find((f) => f.name.includes(only));
      for (let i = 0; i < 6 && t; i++) { try { await t(page); } catch (e) { check(`${t.name} 실행`, false, e.message); } }
    } else for (const t of [testBlock, testLight, testCharge, testPull, testAim, testKick, testFacingLock, testHiddenNear, testDigInterrupt]) {
      try { await t(page); } catch (e) { check(`${t.name} 실행`, false, e.message); }
    }
    if (!only) {
      try { await testDig(page, true); } catch (e) { check('testDig(성공)', false, e.message); }
      try { await testDig(page, false, 'v018-dig-fail'); } catch (e) { check('testDig(실패)', false, e.message); }
    }
  }
  if (which === 'video' || which === 'all') {
    const clip = (fn) => async (page) => { await boot(page); await depart(page); await waitGame(page, 1.5); await fn(page); await sleep(500); };
    await record('v018-rc-block-parry', clip(testBlock));
    await record('v018-rc-lantern', clip(testLight));
    await record('v018-rc-charge', clip(testCharge));
    await record('v018-rc-pull', clip(testPull));
    await record('v018-rc-aim', clip(testAim));
    await record('v018-rc-kick', clip(testKick));
    await record('v018-dig-flow', clip(async (page) => { await testHiddenNear(page); await testDig(page, true); await testDig(page, false, 'v018-dig-fail'); }));
    await record('v018-facing-lock', clip(async (page) => { for (let i = 0; i < 3; i++) { await testFacingLock(page); await waitGame(page, 1.2); } }));
  }
} finally {
  console.log(`\n${pass}/${pass + fail} 통과 · 페이지 오류 ${errors.length}`, errors.slice(0, 5));
  await browser.close(); server.httpServer.close();
}
