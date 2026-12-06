// v0.9.0 입력 테스트: Playwright로 실제 마우스 클릭·키 입력을 재현해 조작 규칙을 확인한다 (디버그 훅은 상황 준비·판정에만 사용).
// 사용: npm run build && node scripts/input-tests.mjs
import { chromium } from 'playwright';
import { preview } from 'vite';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 4181;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); console.log('PAGEERROR', (e.stack ?? '').split(String.fromCharCode(10)).slice(0, 6).join(' | ')); });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const results = [];
const ev = (fn, arg) => page.evaluate(fn, arg);
const dbg = (name, ...args) => page.evaluate(([n, a]) => window.__debug[n](...a), [name, args]);
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
async function waitFor(fn, ms = 3000, arg) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ev(fn, arg)) return true; await sleep(50); }
  return false;
}

async function boot(clearSave, townCheck) {
  await page.goto(`http://localhost:${PORT}/?notut`);
  if (clearSave) { await ev(() => localStorage.clear()); await page.reload(); }
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 15000 });
  await sleep(400);
  if (townCheck) await townCheck();
  await ev(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 15000 });
  await sleep(2200);   // 배너·페이드
}
/** 깨끗한 판: 몬스터 제거, 무적, 넓은 방 가운데로 */
async function fresh() {
  // 남아 있는 레벨업 선택창이 있으면 먼저 고른다 (선택창은 다른 입력을 막는다)
  for (let k = 0; k < 5 && await ev(() => !!document.querySelector('.overlay.levelup')); k++) { await sleep(1000); await dbg('pickFirstChoice'); await sleep(200); }
  await dbg('clearMonsters'); await dbg('invuln'); await dbg('emptyBag');
  await ev(() => { const s = window.__game.scene.getScene('Game'); for (const g of [...s.loot.items]) s.loot.remove(g); });
  await dbg('gotoOpen', 4);
  await sleep(500);   // 카메라 따라오기
}
const freezeMonster = (id) => ev((mid) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === mid); m.stunUntil = 1e9; m.aggro = false; }, id);
const counters = () => dbg('counters');
/** 커서를 옮기면 카메라가 커서 쪽으로 살짝 끌려가므로(시야 앞당김), 옮기고 → 기다리고 → 다시 계산해 수렴시킨다 */
async function aimAt(posFn) {
  let pt = null;
  for (let k = 0; k < 6; k++) { pt = await posFn(); if (!pt) return null; await page.mouse.move(pt.x, pt.y); await sleep(250); }
  return await posFn();
}
const ground = () => dbg('ground');

try {
  await boot(true, async () => {
    // 베이스캠프 ESC: 시설 탭 → 기본 탭으로, 아무것도 없으면 일시정지 메뉴
    await page.locator('.fac-btn', { hasText: '보급관' }).click(); await sleep(150);
    await page.keyboard.press('Escape'); await sleep(150);
    const tabBack = await page.locator('.fac-btn.on', { hasText: '석판 보관함' }).count();
    await page.keyboard.press('Escape'); await sleep(150);
    const menu = await page.locator('.pause-menu').count();
    await page.keyboard.press('Escape'); await sleep(150);
    check('베이스캠프 ESC: 시설 탭 닫기 → 일시정지 메뉴 → 닫기', tabBack === 1 && menu === 1 && (await page.locator('.pause-menu').count()) === 0);
  });

  // ---- 1. 몬스터가 라벨 바로 위에 있어도 라벨 클릭 = 줍기 (공격 없음) ----
  await fresh();
  let gid = await dbg('dropAt', 2.5, 0.3, 'rare');
  await sleep(300);
  const mid = await dbg('spawnMonsterAt', 'mummy_laborer', 2.5, 0.3);
  await freezeMonster(mid);
  await sleep(500);
  let lc = await aimAt(() => dbg('labelClient', gid));
  const hoveredMonster = await ev(() => !!window.__game.scene.getScene('Game').ctrl.hovered);
  const cursor1 = (await dbg('uiState')).cursor;
  let c0 = await counters(); let bag0 = await dbg('bagCount');
  await page.mouse.click(lc.x, lc.y);
  const picked = await waitFor((g) => !window.__debug.ground().includes(g), 3000, gid);
  let c1 = await counters();
  check('라벨 클릭: 커서 아래 몬스터가 있어도 공격 없이 걸어가서 줍기', picked && c1.swings === c0.swings && (await dbg('bagCount')) === bag0 + 1,
    `몬스터 호버=${hoveredMonster}, 휘두름 ${c1.swings - c0.swings}, 커서=${cursor1}`);
  check('커서 모양: 라벨 위 = 손', cursor1 === 'item');
  // 커서: 몬스터 위 = 검
  const mc = await ev((id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === id); return window.__debug.toClient(m.x, m.y, m.view.height * 0.5); }, mid);
  await page.mouse.move(mc.x, mc.y); await sleep(120);
  check('커서 모양: 몬스터 위 = 검', (await dbg('uiState')).cursor === 'attack');

  // ---- 2. 공격 유지 중 커서가 라벨을 지나가도 줍지 않는다 ----
  await fresh();
  gid = await dbg('dropAt', 2.2, -0.2, 'unique');
  await sleep(900);
  const pp = await dbg('playerPos');
  const empty = await dbg('toClient', pp.x - 1.5, pp.y + 1.5, 0);
  c0 = await counters();
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await sleep(250);
  lc = await dbg('labelClient', gid);
  await page.mouse.move(lc.x, lc.y, { steps: 6 });
  await sleep(700);
  await page.mouse.up();
  c1 = await counters();
  check('좌클릭 유지 공격 중 라벨 위로 지나가도 줍기로 안 바뀜', (await ground()).includes(gid) && c1.swings > c0.swings, `휘두름 ${c1.swings - c0.swings}`);

  // ---- 3. G 빠른 줍기 (누르고 있으면 연속) · 자동 줍기 켬/끔 ----
  await fresh();
  const ids = [await dbg('dropAt', 0.9, 0, 'normal'), await dbg('dropAt', 0, 1.0, 'magic'), await dbg('dropAt', -0.8, 0.4, 'rare')];
  await sleep(900);
  bag0 = await dbg('bagCount');
  await page.keyboard.down('g'); await sleep(650); await page.keyboard.up('g');
  await sleep(100);
  const left = (await ground()).filter((x) => ids.includes(x));
  check('G 누르고 있기: 반경 안 3개 연속 줍기', left.length === 0 && (await dbg('bagCount')) === bag0 + 3, `남은 ${left.length}`);
  // 희귀 우선: 일반·유니크를 같은 거리에 두고 G 한 번
  await fresh();
  const nId = await dbg('dropAt', 1.0, 0, 'normal'); const uId = await dbg('dropAt', 0, 1.0, 'unique');
  await sleep(900);
  await page.keyboard.press('g'); await sleep(150);
  const g2 = await ground();
  check('G 한 번: 등급 높은 것 먼저', !g2.includes(uId) && g2.includes(nId));
  // 범위 밖 → 걸어가서 줍기
  await fresh();
  const farId = await dbg('dropAt', 3.5, 0, 'magic');
  await sleep(900);
  await page.keyboard.press('g');
  check('G: 범위 밖이면 걸어가서 줍기', await waitFor((g) => !window.__debug.ground().includes(g), 3000, farId));
  // 자동 줍기
  await fresh();
  await dbg('setSetting', 'autoPickup', true);
  const r1 = await dbg('dropAt', 0.2, 0.1, 'rune');
  const autoOn = await waitFor((g) => !window.__debug.ground().includes(g), 2000, r1);
  await dbg('setSetting', 'autoPickup', false);
  const r2 = await dbg('dropAt', 0.2, 0.1, 'rune');
  await sleep(1500);
  const autoOff = (await ground()).includes(r2);
  await dbg('setSetting', 'autoPickup', true);
  check('자동 줍기 켬: 석판 밟으면 줍기 / 끔: 그대로', autoOn && autoOff);
  // 가방 가득 → 메시지
  await fresh(); await dbg('fillBag');
  const fullId = await dbg('dropAt', 0.8, 0, 'rare'); await sleep(900);
  await page.keyboard.press('g'); await sleep(200);
  const fullMsg = await ev(() => window.__game.scene.getScene('Game').children.list.some((o) => o.type === 'Text' && o.text === '가방이 가득 찼다'));
  check('가방이 가득 차면 "가방이 가득 찼다"', fullMsg && (await ground()).includes(fullId));

  // ---- 4. Tab 주변 패널 ----
  await fresh();
  const weap = await dbg('dropAt', 1.2, 0, 'rare', 'officers_sabre');
  const a1 = await dbg('dropAt', 0, 1.2, 'magic');
  const a2 = await dbg('dropAt', -1.0, 0, 'rare');
  const a3 = await dbg('dropAt', 0.8, 0.8, 'normal');
  const a4 = await dbg('dropAt', -0.6, -0.9, 'magic');
  await sleep(900);
  await page.keyboard.press('Tab');
  await sleep(300);
  const rows = await page.locator('.nearby-row').count();
  check('Tab: 가방 + 주변 목록 열림', (await dbg('uiState')).inv && rows >= 5, `목록 ${rows}줄`);
  // 클릭 → 가방
  bag0 = await dbg('bagCount');
  await page.locator(`.nearby-row[data-gid="${a1}"]`).click();
  await sleep(150);
  check('주변 목록 클릭 → 가방 빈 칸', (await dbg('bagCount')) === bag0 + 1 && !(await ground()).includes(a1));
  // Shift+클릭 → 안전 주머니 (2×2라 작은 것만 — 실패하면 안내만)
  const safe0 = await dbg('safeCount');
  await page.keyboard.down('Shift');
  await page.locator(`.nearby-row[data-gid="${a4}"]`).click();
  await page.keyboard.up('Shift');
  await sleep(150);
  const safeOk = (await dbg('safeCount')) === safe0 + 1 || (await ground()).includes(a4);
  check('Shift+클릭 → 안전 주머니 (공간 없으면 바닥에 그대로)', safeOk, `안전 ${safe0}→${await dbg('safeCount')}`);
  // Ctrl+클릭 → 바로 장착
  const w0 = await dbg('equipped', 'weapon');
  await page.keyboard.down('Control');
  await page.locator(`.nearby-row[data-gid="${weap}"]`).click();
  await page.keyboard.up('Control');
  await sleep(150);
  const w1 = await dbg('equipped', 'weapon');
  check('Ctrl+클릭 → 바로 장착', w1 !== w0 && !(await ground()).includes(weap));
  // 드래그 → 가방의 원하는 칸
  bag0 = await dbg('bagCount');
  const row = await page.locator(`.nearby-row[data-gid="${a2}"]`).boundingBox();
  const grid = await page.locator('.inv-panel .inv-grid[data-grid="bag"]').boundingBox();
  await page.mouse.move(row.x + 20, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(grid.x + grid.width - 40, grid.y + grid.height - 40, { steps: 8 });
  await page.mouse.up();
  await sleep(150);
  check('주변 목록 → 가방 칸으로 드래그', (await dbg('bagCount')) === bag0 + 1 && !(await ground()).includes(a2));
  // 가방 → 주변 목록으로 드래그 = 버리기
  const g0 = (await ground()).length;
  const it = await page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item').first().boundingBox();
  const list = await page.locator('.nearby-list').boundingBox();
  await page.mouse.move(it.x + 10, it.y + 10);
  await page.mouse.down();
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2, { steps: 8 });
  await page.mouse.up();
  await sleep(200);
  check('가방 아이템을 주변 목록으로 드래그 = 바닥에 버리기', (await ground()).length === g0 + 1);
  // 패널이 열린 동안 공격 막힘 (패널 밖 화면 클릭)
  c0 = await counters();
  await page.mouse.click(70, 420); await sleep(400);
  c1 = await counters();
  check('패널 열린 동안 공격 막힘', c1.swings === c0.swings);
  // 열린 상태에서 WASD 이동 → 목록 실시간 갱신
  await sleep(200);
  const before = await page.locator(`.nearby-row[data-gid="${a3}"]`).count();
  const p0 = await dbg('playerPos');
  await page.keyboard.down('d'); await sleep(900); await page.keyboard.up('d');
  await sleep(400);
  const p1 = await dbg('playerPos');
  const after = await page.locator(`.nearby-row[data-gid="${a3}"]`).count();
  check('패널 열린 채 WASD 이동 + 주변 목록 실시간 갱신', Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1.5 && before === 1 && after === 0, `이동 ${Math.hypot(p1.x - p0.x, p1.y - p0.y).toFixed(1)}타일`);
  // 모두 줍기
  await dbg('setPlayer', p0.x, p0.y); await sleep(400);
  await page.locator('.nearby-foot .btn').click(); await sleep(200);
  check('모두 줍기', (await page.locator('.nearby-row').count()) === 0);
  await page.keyboard.press('Tab'); await sleep(150);
  check('Tab 다시 누르면 닫힘', !(await dbg('uiState')).inv);

  // ---- 5. ESC 스택 · 일시정지 · 선택창 ----
  await fresh();
  await ev(() => { window.__uiLog = []; });
  await page.keyboard.press('i'); await sleep(100);
  await page.keyboard.press('k'); await sleep(100);
  let st = await dbg('uiState');
  const both = st.inv && st.codex && st.stack.join() === 'inventory,codex';
  await page.keyboard.press('Escape'); await sleep(100);
  const s1 = await dbg('uiState');
  await page.keyboard.press('Escape'); await sleep(100);
  const s2 = await dbg('uiState');
  check('ESC: 가방 → 도감 순으로 열고 ESC 두 번에 도감 → 가방 순으로 닫힘', both && !s1.codex && s1.inv && !s2.inv, JSON.stringify([st, s1, s2]) + ' LOG ' + JSON.stringify(await ev(() => window.__uiLog)));
  await page.keyboard.press('Escape'); await sleep(300);
  const s3 = await dbg('uiState'); const t0 = (await counters()).time;
  await sleep(500);
  const t1 = (await counters()).time;
  check('열린 패널이 없으면 ESC = 일시정지 (월드 정지)', s3.paused && t1 === t0 && (await page.locator('.pause-menu').count()) === 1, `월드 시간 ${t0.toFixed(3)} → ${t1.toFixed(3)}`);
  await page.keyboard.press('Escape'); await sleep(300);
  const t2 = (await counters()).time;
  check('ESC 한 번 더 = 계속하기', !(await dbg('uiState')).paused && t2 > t1);
  await dbg('levelUp'); await sleep(400);
  await page.keyboard.press('Escape'); await sleep(120);
  const lv = await ev(() => { const o = document.querySelector('.overlay.levelup'); return { exists: !!o, shake: !!o?.classList.contains('must-choose') }; });
  check('레벨업 선택창은 ESC로 안 닫힘 (흔들림 표시)', lv.exists && lv.shake && !(await dbg('uiState')).paused);
  await sleep(1000); await dbg('pickFirstChoice'); await sleep(300);

  // ---- 6. 키 설정 변경 → 새 키로 동작, 새로고침 후 유지 ----
  await page.keyboard.press('Escape'); await sleep(200);
  await page.locator('.pause-menu .btn', { hasText: '키 설정' }).click(); await sleep(150);
  await page.locator('.keycap[data-action="inventory"]').click(); await sleep(100);
  await page.keyboard.press('b'); await sleep(150);
  const capLabel = await page.locator('.keycap[data-action="inventory"]').textContent();
  await page.keyboard.press('Escape'); await sleep(100);   // 키 설정 → 메인
  await page.keyboard.press('Escape'); await sleep(200);   // 메인 → 계속
  await page.keyboard.press('i'); await sleep(120);
  const iNow = (await dbg('uiState')).inv;
  await page.keyboard.press('b'); await sleep(120);
  const bNow = (await dbg('uiState')).inv;
  await page.keyboard.press('b'); await sleep(100);
  check('키 설정: 가방을 B로 바꾸면 B로 열리고 I는 안 열림', capLabel.trim() === 'B' && !iNow && bNow);
  const hudKey = await page.locator('.skill-row .skill-slot:not(.lmb):not(.dash):not(.rc-slot) .sk-key').first().textContent();
  await boot(false);
  await page.keyboard.press('b'); await sleep(150);
  check('새로고침 후에도 키 설정 유지', (await dbg('uiState')).inv);
  await page.keyboard.press('b'); await sleep(100);
  check('HUD 스킬 슬롯에 현재 키 이름', hudKey.trim() === 'Q');

  // ---- 7. 스윙 중 스킬 키 → 버퍼 후 발동 ----
  await fresh();
  await dbg('giveSkill', 'battle_cry');
  const slot = await dbg('slotOf', 'battle_cry');
  const keyName = ['q', 'e', 'r', 'f'][slot];
  const m2 = await dbg('spawnMonsterAt', 'mummy_laborer', 1.0, 0); await freezeMonster(m2);
  await ev((id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === id); m.hp = m.maxHp = 1e6; }, m2);
  await sleep(300);
  const mpos = await ev((id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === id); return window.__debug.toClient(m.x, m.y, m.view.height * 0.5); }, m2);
  await page.mouse.move(mpos.x, mpos.y);
  await page.mouse.down();
  await waitFor(() => !!window.__game.scene.getScene('Game').world.player.swing, 2000);
  c0 = await counters();
  const inSwing = await ev(() => !!window.__game.scene.getScene('Game').world.player.swing);
  await page.keyboard.press(keyName);
  const castInSwing = (await counters()).casts;
  await page.mouse.up();
  await waitFor((n) => window.__debug.counters().casts > n, 4000, c0.casts);   // 월드 시간은 히트스톱 동안 멈추므로 실제 시간으로 기다리지 않는다
  c1 = await counters();
  const failMsg = await ev(() => document.querySelector('.skill-fail-msg')?.textContent);
  check('스윙 중 누른 스킬 키 → 버퍼에 보관했다가 스윙 끝나고 발동', inSwing && castInSwing === c0.casts && c1.casts === c0.casts + 1,
    `슬롯 ${slot} 키 ${keyName} 스윙중=${inSwing} 시전 ${c0.casts}→${castInSwing}→${c1.casts} 메시지=${failMsg}`);
  // 누르고 떼서 시전
  await dbg('setSetting', 'castMode', 'release');
  await waitFor(() => { const p = window.__game.scene.getScene('Game').world.player; return !p.swing && !p.motion; }, 3000);
  await ev(() => { const p = window.__game.scene.getScene('Game').world.player; p.skillCd = {}; p.charges = {}; p.mana = 999; });
  c0 = await counters();
  await page.keyboard.down(keyName); await sleep(350);
  const midCast = (await counters()).casts;
  const preview = await ev(() => window.__game.scene.getScene('Game').ctrl.preview.commandBuffer.length > 0);
  await page.keyboard.up(keyName);
  await waitFor((n) => window.__debug.counters().casts > n, 3000, c0.casts);
  c1 = await counters();
  await dbg('setSetting', 'castMode', 'instant');
  check('누르고 떼서 시전: 누르는 동안 범위 표시, 떼면 발동', midCast === c0.casts && preview && c1.casts === c0.casts + 1);

  // ---- 8. 클래식 Shift+클릭 제자리 공격 ----
  await fresh();
  await dbg('setSetting', 'controlMode', 'classic');
  const q0 = await dbg('playerPos'); c0 = await counters();
  const far = await dbg('toClient', q0.x + 3, q0.y + 1.5, 0);
  await page.keyboard.down('Shift');
  await page.mouse.move(far.x, far.y); await page.mouse.down(); await sleep(700); await page.mouse.up();
  await page.keyboard.up('Shift');
  const q1 = await dbg('playerPos'); c1 = await counters();
  check('클래식 Shift+클릭: 이동 없이 그 방향으로 공격', Math.hypot(q1.x - q0.x, q1.y - q0.y) < 0.05 && c1.swings > c0.swings, `휘두름 ${c1.swings - c0.swings}`);
  await page.mouse.click(far.x, far.y); await sleep(600);
  const q2 = await dbg('playerPos');
  check('클래식 그냥 클릭은 이동', Math.hypot(q2.x - q0.x, q2.y - q0.y) > 0.5);
  await dbg('setSetting', 'controlMode', 'action');

  // ---- 9. v0.10.0 미니맵 · 큰 지도 ----
  await fresh();
  const mm0 = await dbg('minimapIcons');
  const box = await page.locator('.minimap').boundingBox();
  check('미니맵: 오른쪽 위 표시 (지역 이름과 안 겹침)', !!box && box.x > 1000 && box.y < 40, JSON.stringify(box));
  const z0 = await ev(() => window.__game.scene.getScene('Game').minimap.zoom);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 200); await sleep(150);   // 축소 (기본값이 최대 확대)
  const z1 = await ev(() => window.__game.scene.getScene('Game').minimap.zoom);
  await page.mouse.wheel(0, -200); await sleep(150);  // 확대
  const z2 = await ev(() => window.__game.scene.getScene('Game').minimap.zoom);
  check('미니맵 위에서 휠: 축소/확대', z1 < z0 && z2 > z1, `${z0} → ${z1} → ${z2}`);
  // 안개: 이동하면 밝혀진 칸이 늘고, 먼 방은 아직 어둡다
  const farRoom = await ev(() => { const s = window.__game.scene.getScene("Game"); const m = s.world.map; const p = s.world.player; const r = [...m.rooms].sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y))[0]; const c = m.roomCenter(r); return { c, lit: s.minimap.isRevealed(c.x, c.y) }; });
  await page.keyboard.down('s'); await sleep(900); await page.keyboard.up('s'); await sleep(250);
  const mm1 = await dbg('minimapIcons');
  check('미니맵 안개: 탐험한 곳만 밝혀짐 (이동하면 늘고, 먼 방은 어둠)', mm1.revealed > mm0.revealed && !farRoom.lit, `${mm0.revealed} → ${mm1.revealed}칸`);
  // 아이콘 방향: 화면에서 오른쪽에 있는 드문 오브젝트는 미니맵에서도 오른쪽
  const pp9 = await dbg('playerPos');
  await ev(() => { const s = window.__game.scene.getScene('Game'); s.traps?.destroy(); s.traps = null; });   // 바위가 오브젝트를 깨지 않게
  const off = await ev(() => { const s = window.__game.scene.getScene('Game'); const p = s.world.player; for (const k of [1.5, 1, 2, 2.5]) if (s.world.map.isFloor(Math.round(p.x + k), Math.round(p.y - k))) return k; return 1; });
  const placedId = await dbg('placeBreakable', 'gilded_jar', off, -off, 'rare');   // 타일 (+1.5,-1.5) = 화면 오른쪽 (이미 밝혀진 곳)
  await sleep(150);
  const mm2 = await dbg('minimapIcons');
  const rareIc = mm2.drawn.find((i) => i.kind === 'rare');
  check('미니맵 아이콘 위치가 실제 방향과 일치 (화면 오른쪽 → 미니맵 오른쪽)', !!rareIc && rareIc.px - mm2.proj.x > 4 && Math.abs(rareIc.py - mm2.proj.y) < 3, rareIc ? `dx=${(rareIc.px - mm2.proj.x).toFixed(1)} dy=${(rareIc.py - mm2.proj.y).toFixed(1)}` : `아이콘 없음 ${JSON.stringify(mm2.icons.map((i) => i.kind))} placed=${placedId} obj=${JSON.stringify(await ev((id) => { const m = window.__game.scene.getScene('Game').world.monsters.find((x) => x.id === id); const s = window.__game.scene.getScene('Game'); return m ? { dead: m.dead, x: m.x, y: m.y, lit: s.minimap.isRevealed(m.x, m.y), inObj: s.breakables?.objects.includes(m), p: s.world.player.x + ',' + s.world.player.y } : 'gone'; }, placedId))} st=${JSON.stringify(await dbg('breakableStats'))} lit=${mm2.revealed}`);
  void pp9;
  // 큰 지도 M: 열린 채 이동·전투 가능, M/ESC로 닫힘
  await page.keyboard.press('m'); await sleep(200);
  const bigOpen = (await page.locator('.bigmap').count()) === 1 && (await dbg('uiState')).stack.includes('bigmap');
  const m0 = await dbg('playerPos');
  await page.keyboard.down('a'); await sleep(500); await page.keyboard.up('a'); await sleep(100);
  const m1 = await dbg('playerPos');
  c0 = await counters();
  const emp = await dbg('toClient', m1.x + 1, m1.y + 1, 0);
  await page.mouse.move(emp.x, emp.y); await page.mouse.down(); await sleep(500); await page.mouse.up();
  c1 = await counters();
  await page.keyboard.press('Escape'); await sleep(150);
  const closedEsc = (await page.locator('.bigmap').count()) === 0;
  await page.keyboard.press('m'); await sleep(120); await page.keyboard.press('m'); await sleep(120);
  check('큰 지도(M): 열린 채 이동·공격 가능, ESC·M으로 닫힘', bigOpen && Math.hypot(m1.x - m0.x, m1.y - m0.y) > 0.5 && c1.swings > c0.swings && closedEsc && (await page.locator('.bigmap').count()) === 0);
  await dbg('setSetting', 'minimap', false); await sleep(200);
  const hidden = await page.locator('.minimap').isHidden();
  await dbg('setSetting', 'minimap', true); await sleep(200);
  check('설정: 미니맵 끄기/켜기', hidden && await page.locator('.minimap').isVisible());

  // ---- 10. v0.10.0 파괴 오브젝트 ----
  await fresh();
  const jar = await dbg('placeBreakable', 'supply_crate', 1.3, 0.2);
  await sleep(300);
  const jp = await aimAt(() => ev((id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === id); return m ? window.__debug.toClient(m.x, m.y, 20) : null; }, jar));
  const curJar = (await dbg('uiState')).cursor;
  await page.mouse.down();
  const broke = await waitFor((id) => !window.__game.scene.getScene('Game').world.monsters.some((x) => x.id === id && !x.dead), 4000, jar);
  await page.mouse.up();
  const st10 = await dbg('breakableStats');
  check('파괴 오브젝트: 커서 = 검, 클릭 유지로 부숨 (보급 상자 2타)', curJar === 'attack' && broke && st10.broken >= 1, `커서=${curJar}`);
  // 라벨이 오브젝트 위에 겹치면 줍기 우선
  await fresh();
  const jar2 = await dbg('placeBreakable', 'clay_jar', 2.2, 0.3);
  const it2 = await dbg('dropAt', 2.2, 0.3, 'rare');
  await sleep(900);
  const lab = await aimAt(() => dbg('labelClient', it2));
  c0 = await counters();
  await page.mouse.click(lab.x, lab.y);
  const got = await waitFor((g) => !window.__debug.ground().includes(g), 3000, it2);
  c1 = await counters();
  const jarAlive = await ev((id) => window.__game.scene.getScene('Game').world.monsters.some((x) => x.id === id && !x.dead), jar2);
  check('라벨 클릭은 파괴 오브젝트보다 우선 (줍기만, 공격 없음)', got && c1.swings === c0.swings && jarAlive, `주움=${got} 휘두름=${c1.swings - c0.swings} 단지=${jarAlive} 라벨=${JSON.stringify(lab)}`);
  // 처치 수·경험치에 안 들어간다
  const k0 = await ev(() => Number(document.querySelector('.hud-info')?.textContent?.match(/처치 (\d+)/)?.[1] ?? -1));
  await dbg('breakNow', jar2); await sleep(200);
  const k1 = await ev(() => Number(document.querySelector('.hud-info')?.textContent?.match(/처치 (\d+)/)?.[1] ?? -1));
  check('파괴 오브젝트는 처치 수에 들어가지 않음', k0 === k1 && k0 >= 0);

  // ---- 11. v0.11.0 장비 정리 (베이스캠프, 실제 우클릭) ----
  await page.goto(`http://localhost:${PORT}/?notut`); await ev(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 15000 }); await sleep(400);
  await ev(() => window.__debug.stockStash(6)); await sleep(300);
  const stashItems = page.locator('.inv-grid[data-grid="stash"] .inv-item');
  const n0 = await stashItems.count();
  await stashItems.first().click({ button: 'right' }); await sleep(150);
  const menuOk = (await page.locator('.ctx-menu .ctx-item').count()) >= 5;
  await page.locator('.ctx-menu .ctx-item', { hasText: '잠금' }).first().click(); await sleep(150);
  const badge = await page.locator('.inv-grid[data-grid="stash"] .lock-badge').count();
  await stashItems.first().click({ button: 'right' }); await sleep(150);
  const sellOff = await page.locator('.ctx-menu .ctx-item.off').filter({ hasText: /^판매/ }).count();
  await page.keyboard.press('Escape'); await sleep(100);
  check('우클릭 메뉴: 잠금 → 자물쇠 표시, 잠긴 아이템은 판매 불가, ESC로 메뉴 닫기', menuOk && badge === 1 && sellOff === 1 && (await page.locator('.ctx-menu').count()) === 0);
  const gold0 = await ev(() => window.__debug.profileSummary().gold);
  await stashItems.nth(1).click({ button: 'right' }); await sleep(120);
  await page.locator('.ctx-menu .ctx-item').filter({ hasText: /^판매/ }).click(); await sleep(200);
  const gold1 = await ev(() => window.__debug.profileSummary().gold);
  check('우클릭 › 판매 (보급관에 가지 않아도)', (await stashItems.count()) === n0 - 1 && gold1 > gold0, `${gold0} → ${gold1}`);
  const mat0 = await ev(() => JSON.stringify(window.__debug.materials()));
  await stashItems.nth(1).click({ button: 'right' }); await sleep(120);
  await page.locator('.ctx-menu .ctx-item').filter({ hasText: /^분해/ }).click(); await sleep(200);
  if (await page.locator('.confirm-box').count()) { await page.locator('.confirm-box .btn', { hasText: '분해' }).click(); await sleep(150); }
  const mat1 = await ev(() => JSON.stringify(window.__debug.materials()));
  check('우클릭 › 분해 → 재료', mat1 !== mat0 && (await stashItems.count()) === n0 - 2, `${mat0} → ${mat1}`);
  await stashItems.nth(1).click({ button: 'right' }); await sleep(120);
  await page.locator('.ctx-menu .ctx-item').filter({ hasText: /^버리기/ }).click(); await sleep(150);
  const confirmShown = (await page.locator('.confirm-box').count()) === 1;
  await page.locator('.confirm-box .btn', { hasText: '버리기' }).click(); await sleep(150);
  check('우클릭 › 버리기 → 확인 창 후 삭제', confirmShown && (await stashItems.count()) === n0 - 3);
  await ev(() => window.__debug.stockStash(6)); await sleep(200);
  const stBefore = await stashItems.count();
  await page.locator('.bulk-btn').click(); await sleep(250);
  await page.locator('.bulk-box .btn', { hasText: '레어 이하' }).click(); await sleep(150);
  const targetsText = await page.locator('.bulk-box .town-sec').textContent();
  await page.locator('.bulk-box .btn.danger, .bulk-box .btn.go').filter({ hasText: /개 (분해|판매)/ }).click(); await sleep(250);
  const stAfter = await stashItems.count();
  const lockedLeft = await page.locator('.inv-grid[data-grid="stash"] .lock-badge').count();
  check('일괄 정리: 미리보기(제외 이유 표시) → 처리, 잠긴 것은 남음', stAfter < stBefore && lockedLeft === 1 && /잠금 1/.test(targetsText), `${stBefore} → ${stAfter} · ${targetsText.trim()}`);

  // ---- 12. v0.11.0 튜토리얼 (주소에 notut 없이) ----
  await page.goto(`http://localhost:${PORT}/`); await ev(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 15000 }); await sleep(900);
  const tut1 = await page.locator('.tutorial .tut-title').textContent().catch(() => '');
  const spotOn = await page.locator('.tutorial .tut-spot').isVisible().catch(() => false);
  for (let k = 0; k < 10 && await page.locator('.tutorial').count(); k++) { await page.locator('.tutorial .btn.go').click(); await sleep(250); }
  check('튜토리얼: 베이스캠프 첫 진입에 자동 표시(스포트라이트) → 끝까지 넘김', /베이스캠프/.test(tut1) && (await page.locator('.tutorial').count()) === 0, tut1);
  await page.reload(); await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town')); await sleep(900);
  check('튜토리얼: 두 번째 진입에는 안 나옴', (await page.locator('.tutorial').count()) === 0);
  await page.locator('.town-stash h2 .tut-help').click(); await sleep(250);
  const again = await page.locator('.tutorial .tut-title').textContent().catch(() => '');
  const spotAgain = await page.locator('.tutorial .tut-spot').isVisible().catch(() => false);
  await page.keyboard.press('Escape'); await sleep(200);
  check('? 버튼으로 다시 보기, ESC로 건너뛰기', /창고 · 반입/.test(again) && (await page.locator('.tutorial').count()) === 0 && spotAgain, again);
  await page.locator('.fac-btn', { hasText: '보급관' }).click(); await sleep(300);
  const vendorTut = await page.locator('.tutorial .tut-title').textContent().catch(() => '');
  await page.keyboard.press('Escape'); await sleep(150);
  check('시설 탭 첫 진입 튜토리얼 (보급관)', /보급관/.test(vendorTut));
  // 원정 첫 출발: 게임 일시정지
  await ev(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 15000 });
  await waitFor(() => !!document.querySelector('.tutorial'), 5000);
  const tA = (await counters()).time; await sleep(600); const tB = (await counters()).time;
  const runTut = await page.locator('.tutorial .tut-title').textContent().catch(() => '');
  await page.keyboard.press('Escape'); await sleep(400);
  const tC = (await counters()).time;
  check('원정 첫 출발 튜토리얼: 표시 중엔 게임 정지, ESC로 건너뛰면 재개', /첫 원정/.test(runTut) && tA === tB && tC > tB, `${runTut} ${tA}/${tB}/${tC}`);
  // 설정 › 초기화
  await page.keyboard.press('Escape'); await sleep(200);
  await page.locator('.pause-menu .btn', { hasText: '설정' }).first().click(); await sleep(150);
  await page.locator('.pause-menu .btn', { hasText: '튜토리얼 전체 다시 보기' }).click(); await sleep(150);
  const seenAfterReset = await ev(() => JSON.parse(localStorage.getItem('rune-arpg/save/v3')).settings.tutorialsSeen.length);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(200);
  check('설정: 튜토리얼 전체 초기화', seenAfterReset === 0);

  // ---- 13. v0.11.0 흔들림 ----
  const shake = await ev(() => {
    const s = window.__game.scene.getScene('Game'); const fx = s.world.fx; const cam = s.cameras.main; const out = {};
    for (const [lv, name] of [[0, '끔'], [1, '약하게'], [2, '보통'], [3, '강하게']]) {
      window.__debug.setSetting('shake', lv); fx.lastShake = { at: -1, k: 0 }; cam.shakeEffect.reset();
      fx.shake(0.008, 100); out[name] = cam.shakeEffect.isRunning ? +cam.shakeEffect.intensity.x.toFixed(5) : 0;
    }
    window.__debug.setSetting('shake', 1); cam.shakeEffect.reset(); fx.lastShake = { at: -1, k: 0 };
    fx.shake(0.008, 100); const first = cam.shakeEffect.intensity.x; fx.shake(0.004, 100); const second = cam.shakeEffect.intensity.x;
    return { out, cooldownKept: first === second, def: JSON.parse(localStorage.getItem('rune-arpg/save/v3')).settings.shake };
  });
  check('흔들림 단계: 끔 0 < 약하게 < 보통 < 강하게, 약하게 = 예전의 35%, 0.12초 안 약한 호출 무시', shake.out['끔'] === 0 && shake.out['약하게'] > 0 && shake.out['약하게'] < shake.out['보통'] && shake.out['보통'] < shake.out['강하게'] && Math.abs(shake.out['약하게'] - 0.008 * 0.35) < 1e-4 && shake.cooldownKept, JSON.stringify(shake.out));
  await dbg('clearMonsters'); await dbg('invuln');
  const mid13 = await dbg('spawnMonsterAt', 'mummy_laborer', 1.0, 0);
  await ev((id) => { const s = window.__game.scene.getScene('Game'); const m = s.world.monsters.find((x) => x.id === id); m.stunUntil = 1e9; m.hp = m.maxHp = 1e6; s.world.player.stats.critChance = 0; s.cameras.main.shakeEffect.reset(); }, mid13);
  let shook = false;
  for (let k = 0; k < 6; k++) {
    await ev((id) => { const s = window.__game.scene.getScene('Game'); const w = s.world; const m = w.monsters.find((x) => x.id === id); w.player.stats.critChance = 0; w.player.combo = 0; w.playerHit(m, 1, { main: true }); }, mid13);
    shook = shook || await ev(() => window.__game.scene.getScene('Game').cameras.main.shakeEffect.isRunning);
    await sleep(60);
  }
  check('기본 공격 일반 타격(치명타 아님)은 흔들림 없음', !shook);

  // ---- 14. v0.12.0 장신구 · 아이템↔스킬 연결 (실제 키·마우스) ----
  {
  await page.goto(`http://localhost:${PORT}/?notut`); await ev(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 15000 }); await sleep(300);
  await ev(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 15000 });
  await sleep(1500);
  await fresh();
  await ev(() => { window.__debug.giveSkill('explosive_arrow'); window.__debug.equipShowcase(); }); await sleep(200);
  await page.keyboard.press('i'); await sleep(250);
  const slots10 = await page.locator('.inv-panel .equip-slot').count();
  const filled = await page.locator('.inv-panel .equip-slot[data-slot="ring1"] .inv-item, .inv-panel .equip-slot[data-slot="ring2"] .inv-item, .inv-panel .equip-slot[data-slot="amulet"] .inv-item, .inv-panel .equip-slot[data-slot="belt"] .inv-item, .inv-panel .equip-slot[data-slot="boots"] .inv-item').count();
  check('새 장비창: 10칸(목걸이·반지 2·벨트·신발), 장신구 장착 표시', slots10 === 10 && filled === 5, `${slots10}칸, 장신구 ${filled}`);
  const amu = await page.locator('.inv-panel .equip-slot[data-slot="amulet"] .inv-item').boundingBox();
  await page.mouse.move(amu.x + 10, amu.y + 10); await sleep(250);
  const tipIcons = await page.locator('.tooltip .sk-ic').count();
  const tipLinks = await page.locator('.tooltip .tt-links').count();
  const tipNoOwn = await page.locator('.tooltip .tt-noown').count();
  check('툴팁: 스킬 옵션 줄에 스킬 아이콘 · 미보유 표시 · "강화하는 스킬" 요약', tipIcons >= 2 && tipLinks === 1 && tipNoOwn >= 1, `아이콘 ${tipIcons}`);
  // 반지 → 가방의 빈 칸으로 끌었다가 다시 반지 칸으로 (실제 드래그)
  const ringEl = page.locator('.inv-panel .equip-slot[data-slot="ring2"] .inv-item');
  const rb = await ringEl.boundingBox(); const bag = await page.locator('.inv-panel .inv-grid[data-grid="bag"]').boundingBox();
  await page.mouse.move(rb.x + 10, rb.y + 10); await page.mouse.down(); await page.mouse.move(bag.x + bag.width - 20, bag.y + bag.height - 20, { steps: 6 }); await page.mouse.up(); await sleep(150);
  const ring2Empty = (await page.locator('.inv-panel .equip-slot[data-slot="ring2"] .inv-item').count()) === 0;
  const ringInBag = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item').last();
  const rb2 = await ringInBag.boundingBox(); const slotR2 = await page.locator('.inv-panel .equip-slot[data-slot="ring2"]').boundingBox();
  await page.mouse.move(rb2.x + 10, rb2.y + 10); await page.mouse.down(); await page.mouse.move(slotR2.x + 18, slotR2.y + 18, { steps: 6 }); await page.mouse.up(); await sleep(150);
  check('반지: 칸에서 빼고 두 번째 반지 칸에 다시 끼우기 (드래그)', ring2Empty && (await page.locator('.inv-panel .equip-slot[data-slot="ring2"] .inv-item').count()) === 1);
  await page.keyboard.press('i'); await sleep(150);
  // 벨트 구급 상자: 숫자 1로 사용
  await ev(() => { const p = window.__game.scene.getScene('Game').world.player; p.hp = p.maxHp * 0.4; });
  const pot0 = await dbg('potions'); const hp0 = await ev(() => window.__game.scene.getScene('Game').world.player.hp);
  await page.keyboard.press('1'); await sleep(200);
  const pot1 = await dbg('potions'); const hp1 = await ev(() => window.__game.scene.getScene('Game').world.player.hp);
  check('벨트 구급 상자: 숫자 1로 사용 → 회복, 칸 감소 (HUD 표시)', pot1.n === pot0.n - 1 && hp1 > hp0 && (await page.locator('.potion-belt .pt.full').count()) === pot1.n, `${pot0.n}→${pot1.n}, 체력 ${Math.round(hp0)}→${Math.round(hp1)}`);
  // 구급 상자 줍기 → 벨트에 보관 (즉시 회복 아님)
  await ev(() => { const s = window.__game.scene.getScene('Game'); const p = s.world.player; s.loot.spawn({ type: 'globe' }, { x: p.x + 0.3, y: p.y }); });
  await sleep(900);
  const pot2 = await dbg('potions');
  check('구급 상자를 밟으면 벨트에 보관', pot2.n === pot1.n + 1, `${pot1.n}→${pot2.n}`);
  // 스킬 정보 창 (액션 모드 기본 C)
  await page.keyboard.press('c'); await sleep(250);
  const siCards = await page.locator('.skill-info .si-card').count();
  const siSrc = await page.locator('.skill-info .si-src').count();
  if (siSrc) { await page.locator('.skill-info .si-src').first().click(); await sleep(300); }
  const flashed = await page.locator('.inv-panel .inv-item.flash').count();
  check('스킬 정보 창(C): 스킬별 기본→카드→장비→최종, 장비 줄 클릭 → 가방·장비창에서 반짝', siCards >= 2 && siSrc >= 1 && flashed === 1, `카드 ${siCards}, 장비 줄 ${siSrc}`);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(200);
  // HUD 배지 · 강화 출처
  await dbg('equipLinkedRing'); await sleep(250);
  const badge = await page.locator('.skill-row .skill-slot.lmb .sk-eqb').count();
  const title = await page.locator('.skill-row .skill-slot.lmb').getAttribute('title');
  check('HUD 스킬 슬롯: 장비 강화 배지 + 강화 출처(카드·장비)', badge >= 1 && /강화 출처/.test(title ?? '') && /장비/.test(title ?? ''), (title ?? '').split('\n').slice(-2).join(' / '));
  // 빌드 연결 아이템: 바닥 라벨 ★ + 줍기 알림
  const lid = await dbg('dropLinkedRing'); await sleep(900);
  const ltext = await dbg('labelText', lid);
  check('빌드(주력)와 연결된 장비: 바닥 라벨 앞에 ★ + 스킬 글리프', /^★/.test(ltext ?? ''), ltext);
  // 레벨업: 장비가 강화하는 스킬 카드에만 '장비 시너지'
  const syn = await dbg('synergySet');
  await dbg('levelUp'); await sleep(1100);
  const marks = await ev(() => [...document.querySelectorAll('.overlay.levelup .choice')].map((c) => ({ skill: c.dataset.skill, badge: !!c.querySelector('.synergy-badge') })));
  await dbg('pickFirstChoice'); await sleep(200);
  check('레벨업: 장비가 강화하는 스킬의 선택지에만 "장비 시너지" 배지', marks.length === 3 && marks.every((m) => m.badge === syn.includes(m.skill)), JSON.stringify(marks));
  }

  // ---- 15. v0.13.0 바닥 라벨 · 줍기 · 각인 홈 (실제 마우스) ----
  {
    await fresh(); await sleep(300);
    const spriteClient = (gid) => ev((id) => { const s = window.__game.scene.getScene('Game'); const g = s.loot.byId(id); return g ? window.__debug.worldToClient(g.sprite.x, g.sprite.y) : null; }, gid);
    // 떨림: 일반·마법 8개 한 지점, 커서로 원을 그려도 라벨이 안 움직임
    const pile = await dbg('pileAt', 2.2, 0.2, 8);
    await sleep(1000);
    let c = await aimAt(() => spriteClient(pile[0]));
    await sleep(300);
    const snap = () => ev(() => window.__game.scene.getScene('Game').loot.items.map((g) => `${g.id}:${g.label.visible ? 1 : 0}:${Math.round(g.label.x)},${Math.round(g.label.y)}`).join('|'));
    let prev = await snap(); let changes = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) { const a = ((Date.now() - t0) / 3000) * Math.PI * 2; await page.mouse.move(c.x + Math.cos(a) * 22, c.y + Math.sin(a) * 14); await sleep(50); const cur = await snap(); if (cur !== prev) changes++; prev = cur; }
    const lay = await dbg('lootLayout');
    check('라벨 떨림 없음: 8개 더미 위에서 3초 원을 그려도 라벨 위치·표시 변화 0회 (더미 전체 공개 유지)', changes === 0 && lay.labels.length >= 8, `변화 ${changes}회, 공개 라벨 ${lay.labels.length}`);
    // 근처 공개 → 라벨 클릭 → 범위 밖이면 걸어가서 줍기
    const targetGid = lay.labels.find((l) => pile.includes(l.id)).id;
    const lc0 = await aimAt(() => dbg('labelClient', targetGid));
    const pos0 = await dbg('playerPos');
    await page.mouse.click(lc0.x, lc0.y);
    const pickedFar = await waitFor((g) => !window.__debug.ground().includes(g), 4000, targetGid);
    const pos1 = await dbg('playerPos');
    check('라벨 클릭: 범위(1.6타일) 밖이면 걸어가서 줍기', pickedFar && Math.hypot(pos1.x - pos0.x, pos1.y - pos0.y) > 0.3);
    // 범위 안이면 걷지 않고 바로
    await fresh(); await sleep(200);
    const near1 = await dbg('dropAt', 1.0, 0.2, 'rare'); const near2 = await dbg('dropAt', 0.2, 1.1, 'rare');
    await sleep(900);
    const l1 = await aimAt(() => dbg('labelClient', near1));
    const q0 = await dbg('playerPos'); const cc0 = await counters();
    await page.mouse.click(l1.x, l1.y); await sleep(150);
    const q1 = await dbg('playerPos');
    check('라벨 클릭: 범위 안이면 걷지 않고 바로 줍기', !(await ground()).includes(near1) && Math.hypot(q1.x - q0.x, q1.y - q0.y) < 0.05);
    // 연속 줍기: 라벨을 누른 채 다른 라벨 위로
    const n3 = await dbg('dropAt', -0.9, 0.3, 'rare'); const n4 = await dbg('dropAt', 0.3, -1.0, 'unique');
    await sleep(900);
    const a1 = await aimAt(() => dbg('labelClient', near2));
    await page.mouse.down();
    for (const g of [n3, n4]) { const lc = await dbg('labelClient', g); if (lc) { await page.mouse.move(lc.x, lc.y, { steps: 8 }); await sleep(120); } }
    await page.mouse.up(); await sleep(150);
    const left3 = (await ground()).filter((g) => [near2, n3, n4].includes(g));
    const cc1 = await counters();
    check('연속 줍기: 라벨을 누른 채 다른 라벨 위로 끌면 차례로 줍고 공격으로 안 바뀜', left3.length === 0 && cc1.swings === cc0.swings, `남은 ${left3.length}, 휘두름 ${cc1.swings - cc0.swings}`);
    void a1;
    // 접힌 더미 → 공개 → 클릭
    await fresh(); await sleep(200);
    const pile2 = await dbg('pileAt', 3.0, 0.4, 6);
    await page.mouse.move(60, 560); await sleep(900);
    const lay2 = await dbg('lootLayout');
    const collapsedOk = lay2.collapsed.some((x) => x.count === 6);
    await aimAt(() => spriteClient(pile2[1])); await sleep(200);
    const lay3 = await dbg('lootLayout');
    const lc2 = await aimAt(() => dbg('labelClient', pile2[2]));
    await page.mouse.click(lc2.x, lc2.y);
    const got2 = await waitFor((g) => !window.__debug.ground().includes(g), 4000, pile2[2]);
    check('접힌 더미("유물 더미 · 6개") → 커서를 가져가면 펼침 → 라벨 클릭으로 줍기', collapsedOk && lay3.labels.filter((l) => pile2.includes(l.id)).length === 6 && got2);
    // 가방 가득: 라벨 붉게 흔들림, 메시지 1초에 한 번
    await fresh(); await dbg('fillBag'); await sleep(100);
    const fg = await dbg('dropAt', 0.9, 0.3, 'rare'); await sleep(900);
    const fl = await aimAt(() => dbg('labelClient', fg));
    await page.mouse.click(fl.x, fl.y); await sleep(40);
    const red = await ev((id) => window.__game.scene.getScene('Game').loot.byId(id).label.style.backgroundColor, fg);
    await page.mouse.click(fl.x, fl.y); await sleep(60); await page.mouse.click(fl.x, fl.y); await sleep(100);
    const msgs = await ev(() => window.__game.scene.getScene('Game').children.list.filter((o) => o.type === 'Text' && o.text === '가방이 가득 찼다').length);
    check('가방 가득: 라벨이 붉게 흔들리고, 연속 클릭해도 메시지는 1초에 한 번', /140,\s*20,\s*20/.test(red) && msgs === 1, `색 ${red}, 메시지 ${msgs}`);
    await dbg('emptyBag');
    // 각인 홈: 아이템 그림 위 홈, 고대 주문 금빛, 석판 끌기 미리보기
    await ev(() => window.__debug.socketShowcase());
    await page.keyboard.press('i'); await sleep(300);
    const holes = await ev(() => [...document.querySelectorAll('.inv-panel .inv-grid[data-grid="bag"] .inv-item')].map((e) => e.querySelectorAll('.sk-hole').length));
    const glow = await page.locator('.inv-panel .inv-item.rw-glow .sock-lines').count();
    const runeEl = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item.rune').first(); const rr = await runeEl.boundingBox();
    const tgt = await page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item').nth(2).boundingBox();
    await page.mouse.move(rr.x + 10, rr.y + 10); await page.mouse.down(); await page.mouse.move(tgt.x + 15, tgt.y + 40, { steps: 6 }); await sleep(250);
    const prevText = await page.locator('.sock-preview').textContent().catch(() => '');
    const nextHole = await page.locator('.inv-item.sock-target .sk-hole.next').count();
    await page.mouse.move(rr.x + 10, rr.y + 10, { steps: 4 }); await page.mouse.up(); await sleep(150);
    await page.keyboard.press('i'); await sleep(150);
    check('각인 홈: 그림 위 홈 1~6개, 고대 주문 금빛 선, 석판 끌면 다음 홈 번호·진행도', holes.slice(0, 6).join(',') === '1,2,3,4,5,3' && holes.includes(6) && glow >= 1 && nextHole === 1 && /\d\/\d/.test(prevText ?? ''), `홈 ${holes.join(',')} · "${prevText}"`);
  }
} catch (e) {
  console.error(e);
  check('스크립트 오류 없음', false, String(e));
} finally {
  check('페이지 오류 0건', errors.length === 0, errors.slice(0, 3).join(' | '));
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} 통과`);
  await browser.close();
  server.httpServer.close();
  process.exit(fail ? 1 : 0);
}
