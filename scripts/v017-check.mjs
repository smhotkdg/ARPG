// v0.17.0 검증 (Playwright 실제 입력): 보스 후 포탈 두 개 · 구역 출구 확인 · 공격 이동/허공 공격 방지 · 보급품 · 총기 사격 · 8방향
// 사용: npm run build && node scripts/v017-check.mjs [check|video|all]
// 훅(window.__debug)은 상황 준비·판정에만 쓰고, 클릭·키는 page.mouse / page.keyboard로 넣는다.
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const OUT = 'docs/screenshots'; const VID = 'docs/videos';
mkdirSync(OUT, { recursive: true }); mkdirSync(VID, { recursive: true });
const PORT = 4198;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; let pass = 0, fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); ok ? pass++ : fail++; };
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const G = 'window.__game.scene.getScene("Game")';

async function boot(page, { clear = true } = {}) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?notut&rawdt`);
  if (clear) { await page.evaluate(() => localStorage.clear()); await page.reload(); }
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 30000 });
}
async function depart(page) {
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, null, { timeout: 30000 });
  await sleep(600);
}
const gameTime = (page) => ev(page, () => window.__game.scene.getScene('Game').world.time);
async function waitGame(page, sec) { const t0 = await gameTime(page); const lim = Date.now() + sec * 8000 + 4000; while ((await gameTime(page)) - t0 < sec && Date.now() < lim) await sleep(50); }
const client = (page, x, y, lift = 0) => ev(page, ([x, y, l]) => window.__debug.toClient(x, y, l), [x, y, lift]);
const pos = (page) => ev(page, () => window.__debug.playerPos());
const gate = (page) => ev(page, () => window.__debug.gate());
async function clickTile(page, x, y, lift = 0, opts = {}) { for (let i = 0; i < 3; i++) { const c = await client(page, x, y, lift); await page.mouse.move(c.x, c.y); await sleep(i < 2 ? 180 : 60); } if (opts.shift) await page.keyboard.down('Shift'); await page.mouse.down(); await sleep(opts.hold ?? 80); await page.mouse.up(); if (opts.shift) await page.keyboard.up('Shift'); }
/** 몬스터 위에 커서 올리기: 카메라가 커서 방향으로 살짝 앞당겨지므로(룩어헤드) 몇 번 다시 맞춘다 */
async function hoverMonster(page, id, lift = 20) {
  for (let i = 0; i < 6; i++) {
    const m = await ev(page, (id) => window.__debug.monster(id), id); const c = await client(page, m.x, m.y, lift);
    await page.mouse.move(c.x, c.y); await sleep(160);
    if (await ev(page, (id) => window.__game.scene.getScene('Game').ctrl.hovered?.id === id, id)) return true;
  }
  return false;
}
async function waitFor(page, fn, arg, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(page, fn, arg)) return true; await sleep(80); } return false; }
/** 확인창 버튼을 진짜로 클릭 (0.9초 잠금 뒤) */
async function clickGateBtn(page, sel) { await sleep(1000); const b = await page.$(sel); if (!b) return false; await b.click(); await sleep(200); return true; }
async function gotoBossAndKill(page) {
  await ev(page, () => window.__debug.gotoBoss());
  await page.waitForFunction(() => { const s = window.__game.scene.getScene('Game'); return s.world?.monsters.some((m) => m.isBoss) && !s.leaving; }, null, { timeout: 30000 });
  await sleep(400);
  await ev(page, () => { window.__debug.invuln(); window.__debug.killBoss(false); });
  await waitFor(page, () => window.__debug.portals().length === 2, null, 10000);
  for (let i = 0; i < 12; i++) { await ev(page, () => window.__debug.pickFirstChoice()); await sleep(100); }
  await sleep(500);
}

async function testPortals(page, record = false) {
  await depart(page);
  await gotoBossAndKill(page);
  const po = await ev(page, () => window.__debug.portals());
  const ground0 = (await ev(page, () => window.__debug.ground())).length;
  check('보스 처치 → 포탈 두 개 (탈출 밧줄 · 심연의 균열)', po.length === 2 && po.some((p) => p.kind === 'rope') && po.some((p) => p.kind === 'rift'), JSON.stringify(po));
  check('두 포탈이 3타일 이상 떨어짐', Math.hypot(po[0].x - po[1].x, po[0].y - po[1].y) >= 3);
  const nearLoot = await ev(page, (po) => { const s = window.__game.scene.getScene('Game'); return s.loot.items.filter((g) => po.some((p) => Math.hypot(g.x - p.x, g.y - p.y) < 1.4)).length; }, po);
  check('보스 전리품이 포탈 자리를 피해 떨어짐', nearLoot === 0, `바닥 ${ground0}개 · 포탈 1.4타일 안 ${nearLoot}개`);
  { const r = po[0], q = po[1]; await ev(page, ([x, y]) => window.__debug.setPlayer(x, y), [(r.x + q.x) / 2 - 1.5, (r.y + q.y) / 2 - 1.5]); await sleep(900); }
  await page.screenshot({ path: `${OUT}/v017-boss-portals.png` });
  // 포탈 위를 걸어서 지나가도 아무 일 없음 (실제 클릭으로 포탈 너머 바닥까지 걷기)
  const rope = po.find((p) => p.kind === 'rope'); const rift = po.find((p) => p.kind === 'rift');
  await ev(page, (r) => window.__debug.setPlayer(r.x - 1.6, r.y), rope);
  await sleep(200);
  await clickTile(page, rope.x + 1.2, rope.y + 0.1);
  await waitGame(page, 1.6);
  const p1 = await pos(page);
  check('포탈을 밟고 지나가도 확인창 없음', !(await gate(page)) && await ev(page, () => window.__game.scene.isActive('Game')), `플레이어 ${p1.x.toFixed(1)},${p1.y.toFixed(1)} · 밧줄 ${rope.x},${rope.y}`);
  // 포탈 클릭 → (걸어가서) 확인창
  await ev(page, (r) => window.__debug.setPlayer(r.x - 4, r.y + 0.5), rift);
  await sleep(150);
  await clickTile(page, rope.x, rope.y, 40);
  const opened = await waitFor(page, () => !!window.__debug.gate(), null, 10000);
  const g1 = await gate(page);
  const warn = await page.$eval('.overlay.gate .gate-left', (e) => e.textContent).catch(() => '');
  check('탈출 밧줄 클릭 → 걸어가서 확인창 (바닥에 남은 아이템 경고)', opened && g1?.mode === 'extract' && /남은 아이템/.test(warn), warn);
  await sleep(1000);
  await page.screenshot({ path: `${OUT}/v017-gate-extract.png` });
  // ESC = 머무르기
  await page.keyboard.press('Escape'); await sleep(250);
  check('ESC → 머무른다 (확인창 닫힘, 게임 계속)', !(await gate(page)) && await ev(page, () => window.__game.scene.isActive('Game')));
  // 다시 줍기: 전리품 옆으로 가서 G
  const bag0 = await ev(page, () => window.__debug.bagCount());
  const g0 = await ev(page, () => { const s = window.__game.scene.getScene('Game'); const gi = s.loot.items.find((g) => g.drop.type === 'item'); return gi ? { x: gi.x, y: gi.y } : null; });
  if (g0) { await ev(page, (g) => window.__debug.setPlayer(g.x - 0.3, g.y), g0); await sleep(150); for (let i = 0; i < 5; i++) { await page.keyboard.press('g'); await sleep(250); } }
  const bag1 = await ev(page, () => window.__debug.bagCount());
  check('확인창을 닫고 다시 줍기 (G)', bag1 > bag0, `가방 ${bag0} → ${bag1}`);
  // 심연의 균열: E로 확인창 → 머무른다 버튼 클릭
  await ev(page, (r) => window.__debug.setPlayer(r.x - 0.8, r.y), rift); await sleep(200);
  await page.keyboard.press('e'); await sleep(200);
  const g2 = await gate(page);
  check('심연의 균열 근처 E → 더 깊이 확인창', g2?.mode === 'deeper');
  await sleep(1000);
  await page.screenshot({ path: `${OUT}/v017-gate-deeper.png` });
  await clickGateBtn(page, '.overlay.gate .gate-stay');
  check('[머무른다] 클릭 → 닫힘', !(await gate(page)));
  // 탈출: 밧줄 근처 E → [탈출한다]
  await ev(page, (r) => window.__debug.setPlayer(r.x - 0.8, r.y), rope); await sleep(200);
  await page.keyboard.press('e'); await sleep(200);
  await clickGateBtn(page, '.overlay.gate .gate-go');
  const res = await waitFor(page, () => window.__game.scene.isActive('Result'), null, 8000);
  check('[탈출한다] → 결과 화면', res);
}

async function testZone(page) {
  await depart(page);
  await ev(page, () => { window.__debug.invuln(); window.__debug.clearMonsters(); });
  const ex = await ev(page, () => window.__debug.exitPos());
  // 출구를 밟고 지나가도 이동 안 함
  await ev(page, (e) => window.__debug.setPlayer(e.x - 1.5, e.y), ex); await sleep(150);
  await clickTile(page, ex.x + 1.0, ex.y);
  await waitGame(page, 1.6);
  check('구역 출구를 지나가도 다음 구역으로 안 넘어감', (await ev(page, () => window.__debug.mapIndex())) === 0 && !(await gate(page)));
  // E → 확인창(항상 묻기)
  await ev(page, (e) => window.__debug.setPlayer(e.x - 0.6, e.y), ex); await sleep(150);
  await ev(page, () => window.__debug.dropAt(0.6, 0.4, 'rare'));
  await page.keyboard.press('e'); await sleep(250);
  const z = await gate(page);
  const txt = await page.$eval('.overlay.gate', (e) => e.textContent).catch(() => '');
  check('출구 근처 E → 확인창 (남은 아이템·드문 오브젝트·정예·탐험률)', z?.mode === 'zone' && /탐험률/.test(txt) && /정예/.test(txt) && /희귀 이상/.test(txt) && /돌아올 수 없다/.test(txt));
  await sleep(1000);
  await page.screenshot({ path: `${OUT}/v017-gate-zone.png` });
  await clickGateBtn(page, '.overlay.gate .gate-stay');
  check('[머무른다] → 같은 구역', (await ev(page, () => window.__debug.mapIndex())) === 0 && !(await gate(page)));
  // 체크박스(희귀 이상 남았을 때만) — 희귀가 남아 있으니 여전히 묻는다
  await page.keyboard.press('e'); await sleep(1100);
  await page.click('.overlay.gate .gate-check input'); await sleep(100);
  const setting = await ev(page, () => window.__game.scene.getScene('Game') && JSON.parse(localStorage.getItem('arpg-profile') ?? localStorage.getItem(Object.keys(localStorage)[0]) ?? '{}')?.settings?.exitConfirm);
  check('확인창 체크박스 "희귀 이상 남았을 때만 묻기" → 설정에 저장', setting === 'rare', String(setting));
  await clickGateBtn(page, '.overlay.gate .gate-stay');
  // 희귀 아이템을 주우면(없으면) 바로 이동
  await ev(page, () => { window.__debug.setSetting('exitConfirm', 'rare'); const s = window.__game.scene.getScene('Game'); for (const gi of [...s.loot.items]) s.loot.remove(gi); });
  await page.keyboard.press('e');
  const moved = await waitFor(page, () => window.__debug.mapIndex() === 1, null, 8000);
  check('설정 "희귀 이상 남았을 때만": 희귀 없음 → 확인 없이 다음 구역', moved);
  await page.waitForFunction(() => { const s = window.__game.scene.getScene('Game'); return s.world?.player && !s.leaving; }, null, { timeout: 20000 }); await sleep(500);
  // 희귀 남음 → 묻는다
  await ev(page, () => { window.__debug.invuln(); window.__debug.clearMonsters(); });
  const ex2 = await ev(page, () => window.__debug.exitPos());
  await ev(page, (e) => { window.__debug.setPlayer(e.x - 0.6, e.y); window.__debug.dropAt(0.6, 0.4, 'unique'); }, ex2); await sleep(150);
  await page.keyboard.press('e'); await sleep(250);
  check('설정 "희귀 이상 남았을 때만": 유니크 남음 → 확인창', (await gate(page))?.mode === 'zone');
  await page.keyboard.press('Escape'); await sleep(200);
  // 묻지 않기 → 바로 이동 (클릭으로)
  await ev(page, () => window.__debug.setSetting('exitConfirm', 'never'));
  await ev(page, (e) => window.__debug.setPlayer(e.x - 3, e.y), ex2); await sleep(150);
  await clickTile(page, ex2.x, ex2.y, 40);
  const moved2 = await waitFor(page, () => window.__debug.mapIndex() === 2, null, 10000);
  check('설정 "묻지 않기" + 출구 클릭 → 걸어가서 바로 다음 구역', moved2);
  await ev(page, () => window.__debug.setSetting('exitConfirm', 'always'));
}

async function testAttackMove(page) {
  await depart(page);
  await ev(page, () => { const d = window.__debug; d.invuln(); d.clearMonsters(); d.gotoOpen(4); d.equipWeapon('field_machete'); });
  await sleep(200);
  const P = await pos(page);
  // 사거리 밖 적: 커서를 올리면 붉은 사거리 + "사거리 밖"
  const mid = await ev(page, () => { const d = window.__debug; const id = d.spawnMonsterAt('mummy_laborer', 3.6, 0.2); const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 900; m.aggro = false; m.stunUntil = w.time + 999; return id; });
  await waitGame(page, 0.5);
  const m0 = await ev(page, (id) => window.__debug.monster(id), mid);
  await hoverMonster(page, mid);
  const rs = await ev(page, () => window.__debug.rangeState());
  check('사거리 밖 적 위 커서 → 붉은 사거리 표시 + "사거리 밖"', rs.shown && rs.out, JSON.stringify(rs));
  await hoverMonster(page, mid); await page.screenshot({ path: `${OUT}/v017-range-out.png` });
  // 클릭 → 걸어가서 공격
  const c0 = await ev(page, () => window.__debug.counters());
  await hoverMonster(page, mid);
  await page.mouse.down(); await sleep(80); await page.mouse.up();
  const pd = await ev(page, () => window.__debug.pending());
  await waitGame(page, 2.2);
  const c1 = await ev(page, () => window.__debug.counters()); const m1 = await ev(page, (id) => window.__debug.monster(id), mid); const P1 = await pos(page);
  check('사거리 밖 적 클릭 → 걸어가서 공격', c1.swings > c0.swings && m1.hp < m0.hp && Math.hypot(P1.x - P.x, P1.y - P.y) > 0.8, `휘두름 ${c1.swings - c0.swings} · 피해 ${Math.round(m0.hp - m1.hp)} · 이동 ${Math.hypot(P1.x - P.x, P1.y - P.y).toFixed(1)} · 대상 ${JSON.stringify(pd)} · 거리 ${Math.hypot(m1.x - P1.x, m1.y - P1.y).toFixed(1)}`);
  // 빈 바닥 클릭 → 걷기 (허공 공격 없음)
  await ev(page, () => window.__debug.clearMonsters());
  const P2 = await pos(page); const c2 = await ev(page, () => window.__debug.counters());
  await clickTile(page, P2.x - 2.2, P2.y + 0.4);
  await waitGame(page, 1.2);
  const P3 = await pos(page); const c3 = await ev(page, () => window.__debug.counters());
  check('빈 바닥 클릭 → 휘두르지 않고 걷는다', c3.swings === c2.swings && Math.hypot(P3.x - P2.x, P3.y - P2.y) > 1, `휘두름 +${c3.swings - c2.swings} · 이동 ${Math.hypot(P3.x - P2.x, P3.y - P2.y).toFixed(1)}`);
  // 누른 채 유지 → 계속 걷기
  // Shift+클릭 → 제자리 공격
  const c4 = await ev(page, () => window.__debug.counters());
  await clickTile(page, P3.x + 1.5, P3.y, 0, { shift: true, hold: 120 });
  await waitGame(page, 0.6);
  const P4 = await pos(page); const c5 = await ev(page, () => window.__debug.counters());
  check('Shift+클릭 → 제자리 공격', c5.swings > c4.swings && Math.hypot(P4.x - P3.x, P4.y - P3.y) < 0.3, `휘두름 +${c5.swings - c4.swings} · 이동 ${Math.hypot(P4.x - P3.x, P4.y - P3.y).toFixed(2)}`);
  // 보정: 커서 주변 1.2타일 안 적 → 대상
  const mid2 = await ev(page, () => { const d = window.__debug; const id = d.spawnMonsterAt('mummy_laborer', 3, -0.4); const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 900; m.aggro = false; m.stunUntil = w.time + 999; return id; });
  const mm = await ev(page, (id) => window.__debug.monster(id), mid2);
  await clickTile(page, mm.x - 0.7, mm.y + 0.6);
  await waitGame(page, 1.8);
  const mm2 = await ev(page, (id) => window.__debug.monster(id), mid2);
  check('적 옆 빈 바닥(1.2타일 안) 클릭 → 그 적을 대상으로 공격 이동', mm2.hp < mm.hp, `피해 ${Math.round(mm.hp - mm2.hp)}`);
  // 허공 공격 방지 끄기 → 빈 바닥 클릭이 휘두름
  await ev(page, () => { window.__debug.setSetting('whiffGuard', false); window.__debug.clearMonsters(); });
  await waitGame(page, 0.8);
  const P5 = await pos(page); const c6 = await ev(page, () => window.__debug.counters());
  await clickTile(page, P5.x - 2, P5.y + 0.3, 0, { hold: 100 });
  await waitGame(page, 0.5);
  const c7 = await ev(page, () => window.__debug.counters());
  check('설정 "허공 공격 방지" 끔 → 빈 바닥 클릭이 휘두름 (옛 방식)', c7.swings > c6.swings);
  await ev(page, () => window.__debug.setSetting('whiffGuard', true));
  // 공격 버튼 누르는 동안 사거리 표시
  const mid3 = await ev(page, () => { const d = window.__debug; const id = d.spawnMonsterAt('mummy_laborer', 1, 0.2); const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 900; m.aggro = false; return id; });
  const m3 = await ev(page, (id) => window.__debug.monster(id), mid3);
  void m3; await hoverMonster(page, mid3); await page.mouse.down(); await sleep(300);
  const rs2 = await ev(page, () => window.__debug.rangeState());
  await page.screenshot({ path: `${OUT}/v017-range-attack.png` });
  await page.mouse.up();
  check('공격 버튼을 누르는 동안 사거리 표시 (사거리 안 = 기본색)', rs2.shown && !rs2.out);
}

async function testSupply(page) {
  // 마을: 기본 보급 받기(실제 클릭) → 창고로 끌기 거부 · 우클릭 메뉴 판매 0/분해 불가
  await page.click('.btn.kit'); await sleep(300);
  const lo = await ev(page, () => { const p = window.__debug.profileSummary(); return p.loadout; });
  check('기본 보급 받기 → 반입 칸 3개', lo === 3);
  const stash0 = await ev(page, () => window.__debug.profileSummary().stash);
  // 끌어서 창고로
  const w = await page.$('.equip-slot[data-slot="weapon"] .inv-item'); const sg = await page.$('.stash-grid-col .inv-grid, .stash-grid-col [class*="grid"]');
  if (w && sg) {
    const a = await w.boundingBox(); const b = await sg.boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + 40, b.y + 40, { steps: 8 }); await sleep(100); await page.mouse.up(); await sleep(300);
  }
  const stash1 = await ev(page, () => window.__debug.profileSummary().stash);
  const toast = await page.$eval('body', (b) => b.textContent.includes('창고에 둘 수 없습니다')).catch(() => false);
  check('보급품 → 창고로 끌기 거부 (안내 메시지)', stash1 === stash0 && !!w, `창고 ${stash0} → ${stash1} · 안내 ${toast}`);
  // 우클릭 메뉴
  const w2 = await page.$('.equip-slot[data-slot="weapon"] .inv-item');
  await w2.click({ button: 'right' }); await sleep(250);
  const menu = await page.$$eval('.ctx-menu .ctx-item', (xs) => xs.map((x) => ({ t: x.textContent, off: x.classList.contains('off'), title: x.title })));
  const sellRow = menu.find((m) => m.t.startsWith('판매')); const salv = menu.find((m) => m.t.startsWith('분해')); const toStash = menu.find((m) => m.t.startsWith('창고로'));
  check('우클릭 메뉴: 판매 0골드·비활성 / 분해 비활성 / 창고로 비활성', sellRow?.off && /0 골드/.test(sellRow.t) && salv?.off && toStash?.off, JSON.stringify(menu.map((m) => `${m.t}${m.off ? '(off)' : ''}`)));
  await page.screenshot({ path: `${OUT}/v017-supply-menu.png` });
  // 비활성 판매 클릭해도 골드 그대로
  const gold0 = await ev(page, () => window.__debug.profileSummary().gold);
  await page.click('.ctx-menu .ctx-item.off >> text=판매').catch(() => {});
  await sleep(200);
  check('보급품 판매 시도 → 골드 변화 없음', (await ev(page, () => window.__debug.profileSummary().gold)) === gold0);
  await page.keyboard.press('Escape'); await sleep(150);
  // 툴팁
  const w3 = await page.$('.equip-slot[data-slot="weapon"] .inv-item'); const bb = await w3.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(400);
  const tt = await page.$eval('.tooltip', (e) => e.textContent).catch(() => '');
  check('툴팁: "보급품 … 가치 없음 · 판매·분해·납품·기증 불가"', /보급품/.test(tt) && /가치 없음/.test(tt));
  await page.screenshot({ path: `${OUT}/v017-supply-tooltip.png` });
  // 받기 반복해도 더 생기지 않는다
  await page.mouse.move(5, 5);
  for (let i = 0; i < 3; i++) { await page.click('.btn.kit'); await sleep(120); }
  check('기본 보급 반복 받기 → 창고 늘지 않음', (await ev(page, () => window.__debug.profileSummary().stash)) === stash0);
}

async function testGun(page, weapon = 'double_shotgun') {
  await ev(page, ([wb]) => { const d = window.__debug; d.invuln(); d.clearMonsters(); d.gotoOpen(4); d.equipWeapon(wb); }, [weapon]);
  await sleep(200);
  const P = await pos(page);
  const mid = await ev(page, () => { const d = window.__debug; const id = d.spawnMonsterAt('mummy_laborer', 3.2, -1.6); const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 5000; m.aggro = false; m.stunUntil = w.time + 999; return id; });
  await hoverMonster(page, mid, 24); await page.mouse.down();
  const samples = [];
  const t0 = await gameTime(page);
  while ((await gameTime(page)) - t0 < 2.4) { samples.push(await ev(page, () => ({ t: window.__game.scene.getScene('Game').world.time, ...window.__debug.rigFacing() }))); await sleep(30); }
  await page.mouse.up();
  const shoot = samples.filter((s) => s.anim === 'shoot');
  const after = shoot.filter((s) => s.t - t0 > 0.5);
  const raised = after.filter((s) => /_0$/.test(s.key)).length;
  const angErr = after.filter((s) => s.weaponAngle !== null && !/_2$/.test(s.key)).map((s) => Math.abs((((s.weaponAngle - s.aim) % 360) + 540) % 360 - 180));
  const maxErr = angErr.length ? Math.max(...angErr) : 999;
  const shots = samples.at(-1).shots - samples[0].shots;
  check(`총기(${weapon}) 연사: 0.5초 뒤로는 들어 올리기(1번) 프레임으로 돌아가지 않음`, after.length > 5 && raised === 0, `샘플 ${after.length} · 1번 ${raised} · 발사 ${shots}`);
  check(`총기(${weapon}) 각도 = 실제 조준 방향 (반동 프레임 제외 오차 ≤ 12°)`, maxErr <= 12, `최대 오차 ${maxErr.toFixed(1)}°`);
  const tip = after.find((s) => s.tip)?.tip; const pc = await ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; return { x: p.view.root.x, y: p.view.root.y }; });
  check(`총구(tip)가 플레이어 앞·위에 있음`, !!tip && tip.y < pc.y - 10, tip ? `tip ${Math.round(tip.x - pc.x)},${Math.round(tip.y - pc.y)}` : '');
  void P;
}

async function testFacing(page) {
  await ev(page, () => { const d = window.__debug; d.invuln(); d.clearMonsters(); d.gotoOpen(4); d.equipWeapon('field_machete'); });
  await page.mouse.move(640, 360);
  const seq = [];
  const keys = [['d'], ['d', 's'], ['s'], ['s', 'a'], ['a'], ['a', 'w'], ['w'], ['w', 'd'], ['d']];
  const f0 = await ev(page, () => window.__debug.rigFacing().turns);
  for (const ks of keys) {
    for (const k of ks) await page.keyboard.down(k);
    const t0 = await gameTime(page);
    while ((await gameTime(page)) - t0 < 0.45) { seq.push((await ev(page, () => window.__debug.rigFacing())).dir8); await sleep(40); }
    for (const k of ks) await page.keyboard.up(k);
  }
  const f1 = await ev(page, () => window.__debug.rigFacing().turns);
  const dirs = seq.filter((d, i) => i === 0 || d !== seq[i - 1]);
  check('WASD로 한 바퀴: 8방향을 차례로 (깜빡임 없음)', new Set(dirs).size === 8 && f1 - f0 <= 10, `전환 ${f1 - f0}회 · ${dirs.join('→')}`);
  // 그림 방향: 정면·정측면·정후면 사용
  const draws = await ev(page, () => window.__debug.rigFacing());
  void draws;
}

async function record(name, fn) {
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
    await boot(page);
    await testSupply(page);
    await testPortals(page);
    await boot(page);
    await testZone(page);
    await boot(page);
    await testAttackMove(page);
    await testFacing(page);
    await testGun(page, 'double_shotgun');
    await testGun(page, 'six_shooter');
    await page.close();
  }
  if (which === 'video' || which === 'all') {
    await record('v017-boss-portals', async (page) => { await boot(page); await testPortals(page); });
    await record('v017-zone-exit', async (page) => { await boot(page); await testZone(page); });
    await record('v017-attack-move', async (page) => { await boot(page); await testAttackMove(page); });
    await record('v017-facing-circle', async (page) => { await boot(page); await depart(page); for (let i = 0; i < 2; i++) await testFacing(page); });
    // 무기 6종 × 8방향 공격 (정지 → 이동하며)
    for (const [id, base] of [['machete', 'field_machete'], ['felling_blade', 'great_cleaver'], ['pickaxe', 'great_pickaxe'], ['crowbar', 'whaling_harpoon'], ['revolver', 'six_shooter'], ['shotgun', 'double_shotgun']]) {
      await record(`v017-weapon-${id}`, async (page) => {
        await boot(page); await depart(page);
        await ev(page, (b) => { const d = window.__debug; d.invuln(); d.clearMonsters(); d.gotoOpen(4); d.equipWeapon(b); }, base);
        const P = await pos(page);
        for (let k = 0; k < 8; k++) {   // 정지 사격: 8방향
          const a = k * Math.PI / 4; const c = await client(page, P.x + Math.cos(a) * 2.5, P.y + Math.sin(a) * 2.5, 20);
          await page.mouse.move(c.x, c.y); await page.keyboard.down('Shift'); await page.mouse.down(); await waitGame(page, 0.7); await page.mouse.up(); await page.keyboard.up('Shift');
        }
        // 이동하며 사격: 원을 그리며 WASD + 커서는 화면 가운데 위쪽
        await page.mouse.move(640, 220);
        for (const ks of [['d'], ['s'], ['a'], ['w']]) {
          for (const kk of ks) await page.keyboard.down(kk);
          await page.keyboard.down('Shift'); await page.mouse.down(); await waitGame(page, 0.9); await page.mouse.up(); await page.keyboard.up('Shift');
          for (const kk of ks) await page.keyboard.up(kk);
        }
      });
    }
  }
} finally {
  console.log(`\n${pass}/${pass + fail} 통과 · 페이지 오류 ${errors.length}`, errors.slice(0, 5));
  await browser.close(); server.httpServer.close();
}
