// Playwright로 게임을 띄워 마일스톤별 스크린샷을 docs/screenshots/에 저장한다.
// 사용: npm run build && node scripts/screenshots.mjs [m1|m2|m3|m4|all]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });
const PORT = 4179;

const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

async function boot(clearSave = true) {
  await page.goto(`http://localhost:${PORT}/?notut`);
  if (clearSave) await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town') || window.__game?.scene?.isActive?.('Game'), null, { timeout: 15000 });
  await sleep(600);
}
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('saved', name); };

/** 게임 씬 진입(거점이 있으면 출발) */
async function enterGame() {
  await ev(() => { const g = window.__game; if (g.scene.isActive('Town')) window.__debug.depart(); });
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 15000 });
  await sleep(500);
}

/** 가장 가까운 몬스터 옆으로 순간이동 후 계속 공격 (ms 동안) */
async function fightNearest(ms = 900) {
  await ev(() => {
    const s = window.__game.scene.getScene('Game'); const w = s.world; const p = w.player;
    const m = w.monsters.filter((x) => !x.isBoss).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (!m) return;
    for (const o of w.monsters) if (o !== m && Math.hypot(o.x - m.x, o.y - m.y) < 4) o.aggro = true;
    p.x = m.x - 1.1; p.y = m.y + 0.2; p.invulnUntil = w.time + 999;
  });
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await ev(() => {
      const s = window.__game.scene.getScene('Game'); const w = s.world; const p = w.player;
      const m = w.monsters.filter((x) => !x.isBoss).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (m && !p.pending && !p.swing) {
        p.pending = { kind: 'basic', target: m, dir: { x: m.x - p.x, y: m.y - p.y } };
      }
    });
    await sleep(60);
  }
}

try {
  if (which === 'm1' || which === 'all') {
    await boot();
    await enterGame();
    await shot('m1-field');
    console.log('fps', await ev(() => window.__game.loop.actualFps));
    await fightNearest(1500);
    await shot('m1-combat');
    await fightNearest(1200);
    await shot('m1-combat2');
  }
  if (which === 'm2' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => window.__debug.spawnLoot(10));
    await sleep(700);
    await shot('m2-loot');
    await page.keyboard.down('Alt'); await sleep(150);
    await shot('m2-loot-alt');
    await page.keyboard.up('Alt');
    await ev(() => window.__debug.fillInventory());
    await page.keyboard.press('i'); await sleep(300);
    await shot('m2-inventory');
    const box = await page.locator('.inv-grid .inv-item').first().boundingBox();
    if (box) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await sleep(250); await shot('m2-compare-tooltip'); }
  }
  if (which === 'm3' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => window.__debug.runewordSetup());
    await page.keyboard.press('i'); await sleep(300);
    await shot('m3-sockets');
    await ev(() => window.__debug.completeRuneword());
    await sleep(500);
    await shot('m3-runeword-complete');
    await page.keyboard.press('i'); await sleep(200);
    await ev(() => window.__debug.addFragments(4));
    await sleep(1200);
    await shot('m3-fragment-toast');
    await sleep(3500);
    await page.keyboard.press('k'); await sleep(300);
    await shot('m3-codex');
  }
  if (which === 'm4' || which === 'all') {
    await boot();
    await shot('m4-town');
    await ev(() => window.__debug.grantRunes());
    await sleep(200);
    await shot('m4-town-runes');
    await enterGame();
    await ev(() => window.__debug.levelUp());
    await sleep(400);
    await shot('m4-levelup');
    await ev(() => window.__debug.pickFirstChoice());
    await ev(() => window.__debug.spawnShowcase());
    await sleep(900);
    await shot('m4-monsters');
    await ev(() => window.__debug.gotoBoss());
    await page.waitForFunction(() => window.__game.scene.getScene('Game').world?.monsters.some((m) => m.isBoss), null, { timeout: 15000 });
    await ev(() => window.__debug.engageBoss());
    await page.waitForFunction(() => ['slam', 'charge-wind'].includes(window.__game.scene.getScene('Game').world.monsters.find((m) => m.isBoss)?.pattern), null, { timeout: 20000 }).catch(() => {});
    await sleep(450);
    await shot('m4-boss');
    await ev(() => window.__debug.killBoss());
    await sleep(600);
    for (let i = 0; i < 12; i++) { await ev(() => window.__debug.pickFirstChoice()); await sleep(120); }
    await sleep(1600);
    await ev(() => window.__debug.openGate('rope'));   // v0.17.0 포탈은 클릭/E로만 확인창
    await sleep(1000);
    await shot('m4-return-stone');
    await ev(() => window.__debug.chooseReturn());
    await sleep(1200);
    await shot('m4-result');
    await boot(false);
    await enterGame();
    await ev(() => window.__debug.killPlayer());
    await sleep(2600);
    await shot('m4-death');
  }
  if (which === 'v030' || which === 'all') {
    // v0.3.0 탈출 구조: 거점 창고, 안전 주머니, 봉인된 탈출구, 탈출 선택, 사망 정산
    await boot();
    await ev(() => window.__debug.stockStash(7));
    await ev(() => window.__debug.grantRunes());
    await sleep(300);
    await shot('v030-town-stash');
    await enterGame();
    await ev(() => { window.__debug.fillInventory(); window.__debug.putInSafe(2); });
    await page.keyboard.press('i'); await sleep(300);
    await shot('v030-inventory-safe');
    await page.keyboard.press('i'); await sleep(200);
    await ev(() => window.__debug.gotoSealed());
    await sleep(400);
    await ev(() => window.__debug.startChannel());
    await sleep(1500);
    await shot('v030-sealed-channel');
    await sleep(2600);
    await shot('v030-result-extract');
    console.log('after sealed extract:', JSON.stringify(await (async () => { await boot(false); return ev(() => window.__debug.profileSummary()); })()));
    await enterGame();
    await ev(() => window.__debug.gotoBoss());
    await page.waitForFunction(() => window.__game.scene.getScene('Game').world?.monsters.some((m) => m.isBoss), null, { timeout: 15000 });
    await ev(() => window.__debug.killBoss());
    await sleep(600);
    for (let i = 0; i < 12; i++) { await ev(() => window.__debug.pickFirstChoice()); await sleep(120); }
    await sleep(1600);
    await ev(() => window.__debug.openGate('rift'));
    await sleep(1000);
    await shot('v030-extract-choice');
    await ev(() => window.__debug.chooseDeeper());
    await page.waitForFunction(() => window.__debug.depth?.() === 2, null, { timeout: 10000 });
    await sleep(900);
    await shot('v030-depth2');
    await ev(() => window.__debug.putInSafe(1));
    await ev(() => window.__debug.killPlayer());
    await sleep(2600);
    await shot('v030-result-death');
    await boot(false);
    console.log('after death:', JSON.stringify(await ev(() => window.__debug.profileSummary())));
  }
  if (which === 'v040' || which === 'all') {
    await boot();
    await ev(() => window.__debug.smithDemo());
    await sleep(300);
    await shot('v040-blacksmith');
    const sel = await page.locator('.town-stash .inv-item.selected').first().boundingBox();
    if (sel) { await page.mouse.move(sel.x + sel.width / 2, sel.y + sel.height / 2); await sleep(250); await shot('v040-runeword-tooltip'); }
    await page.locator('.smith-act').first().locator('button').click().catch(() => {});
    await ev(() => window.__debug.smithSelect(1));
    await sleep(200);
    await shot('v040-blacksmith-axe');
  }
  if (which === 'v050' || which === 'all') {
    await boot();
    await enterGame();
    const res = await ev(() => window.__debug.resonanceSetup());
    console.log('active resonances:', JSON.stringify(res));
    await sleep(900);
    await shot('v050-resonance-banner');
    await sleep(3000);
    await ev(() => window.__debug.steamTest());
    await sleep(260);
    await shot('v050-steam-burst');
    await page.keyboard.press('i'); await sleep(300);
    const w = await page.locator('.equip-slot[data-slot="weapon"] .inv-item').first().boundingBox();
    if (w) { await page.mouse.move(w.x + w.width / 2, w.y + w.height / 2); await sleep(250); await shot('v050-resonance-tooltip'); }
    await page.keyboard.press('i'); await sleep(150);
    await ev(() => window.__debug.codexDemo());
    await sleep(300);
    await shot('v050-codex-runewords');
    await page.locator('.codex-tabs .town-tab').nth(1).click();
    await sleep(200);
    await shot('v050-codex-resonance');
  }
  if (which === 'v060' || which === 'all') {
    // 주력 15종 · 액티브 18종을 전부 써 보며 런타임 오류 확인 + 대표 장면 캡처
    await boot();
    await enterGame();
    const mains = { short_sword: ['bash', 'shield_bash', 'rend'], claymore: ['gs_whirl', 'cleave', 'sweep'], maul: ['smash', 'quake_line', 'shockwave'], pike: ['pierce', 'triple_thrust', 'spear_sweep'], long_bow: ['rapid_shot', 'pierce_arrow', 'spread_shot'] };
    const setup = () => ev(() => {
      const s = window.__game.scene.getScene('Game'); const w = s.world; const p = w.player;
      for (const m of w.monsters) { m.dead = true; m.view.destroy(); }
      w.monsters = [];
      p.invulnUntil = w.time + 999; p.mana = 999;
      const spots = [[1.6, 0], [2.4, 0.6], [2.2, -0.8], [3.4, 0.2], [1.2, 1.2], [4.5, 0]];
      for (const [dx, dy] of spots) { const at = { x: p.x + dx, y: p.y + dy }; if (w.map.walkableR(at.x, at.y, 0.3)) { const m = w.spawnMonster('mummy_laborer', at); m.hp = m.maxHp = 300; m.aggro = true; } }
      s.ctrl.pointerTile = { x: p.x + 3, y: p.y }; s.ctrl.updatePointer = () => {};
    });
    for (const [base, ids] of Object.entries(mains)) {
      for (const id of ids) {
        await ev(([b, i]) => window.__debug.equipWeapon(b, i), [base, id]);
        await setup();
        await ev(() => { const s = window.__game.scene.getScene('Game'); s.ctrl.pointerDown = true; s.ctrl.pressKind = 'attack'; });
        await sleep(900);
        await ev(() => { const s = window.__game.scene.getScene('Game'); s.ctrl.pointerDown = false; });
        if (['cleave', 'gs_whirl', 'quake_line', 'pierce', 'spread_shot', 'shield_bash'].includes(id)) await shot(`v060-main-${id}`);
        await sleep(200);
      }
    }
    // 액티브: 근접 무기로 근접·공용, 활로 원거리
    const melee = ['leap', 'charge', 'chain_hook', 'tremor', 'execute', 'counter', 'rush', 'fissure', 'battle_cry', 'taunt', 'war_banner', 'throw_axe'];
    const ranged = ['arrow_rain', 'barrage', 'explosive_arrow', 'trap', 'disengage', 'mark'];
    const tryActive = async (id) => {
      await setup();
      await ev((i) => { const s = window.__game.scene.getScene('Game'); window.__debug.giveSkill(i); const slot = window.__debug.slotOf(i); s.world.player.skillCd[i] = 0; s.world.player.charges[i] = 1; s.ctrl.castSlot(slot); }, id);
      await sleep(id === 'barrage' ? 1300 : 700);
      if (['fissure', 'arrow_rain', 'war_banner', 'chain_hook', 'tremor', 'explosive_arrow'].includes(id)) await shot(`v060-active-${id}`);
      // 슬롯 비우기
      await ev((i) => { const s = window.__game.scene.getScene('Game'); const k = window.__debug.slotOf(i); }, id);
    };
    await ev(() => window.__debug.equipWeapon('rusty_cleaver', 'cleave'));
    for (const id of melee) { await ev(() => { const r = window.__game.scene.getScene('Game'); }); await ev((i) => { window.__debug.clearSlots?.(); }, id); await tryActive(id); }
    await ev(() => window.__debug.equipWeapon('lever_rifle', 'rapid_shot'));
    for (const id of ranged) { await ev(() => window.__debug.clearSlots?.()); await tryActive(id); }
    // 레벨업 선택창 + 무기 교체 툴팁 + HUD 잠금
    await ev(() => { window.__debug.clearSlots?.(); window.__debug.giveSkill('leap'); window.__debug.giveSkill('arrow_rain'); window.__debug.giveCard('cleave.dmg', 2); });
    await sleep(300);
    await shot('v060-hud-locked');
    await ev(() => window.__debug.levelUp());
    await sleep(1200);
    await shot('v060-levelup');
    await ev(() => window.__debug.pickFirstChoice());
    console.log('main skill now:', await ev(() => window.__debug.mainSkill()));
  }
  if (which === 'v070' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => window.__debug.lootDemo());
    await sleep(900);
    await page.keyboard.down('Alt'); await sleep(150);
    await shot('v070-loot-unid-chest');
    await page.keyboard.up('Alt');
    await ev(() => window.__debug.pickAll());
    await sleep(300);
    await page.keyboard.press('i'); await sleep(300);
    const u = await page.locator('.inv-grid .inv-item.rare').first().boundingBox();
    if (u) { await page.mouse.move(u.x + u.width / 2, u.y + u.height / 2); await sleep(250); await shot('v070-unid-tooltip'); }
    await page.keyboard.press('i'); await sleep(200);
    await ev(() => window.__debug.gotoSealed());
    await sleep(300);
    await ev(() => window.__debug.startChannel());
    await sleep(4400);
    await shot('v070-settlement');
    const idBtn = page.locator('.overlay.result .btn.go');
    if (await idBtn.count()) { await idBtn.click(); await sleep(1400); await shot('v070-identify'); await sleep(2500); }
    const done = page.locator('.overlay.identify .btn');
    if (await done.count()) { await done.click(); await sleep(300); await done.click().catch(() => {}); }
    await page.waitForFunction(() => window.__game.scene.isActive('Town'), null, { timeout: 15000 });
    await sleep(400);
    await ev(() => window.__debug.hideoutDemo());
    for (const t of ['vendor', 'collector', 'quests', 'facilities', 'gamble', 'gallery']) {
      await ev((x) => window.__debug.setTab(x), t);
      await sleep(250);
      await shot(`v070-town-${t}`);
    }
    // 도박상 1회 + 봉인 상자 개봉
    await ev(() => window.__debug.setTab('gamble'));
    await page.locator('.gamble-page .hx-row .btn').first().click();
    await sleep(1600);
    await shot('v070-chest-open');
  }
  if (which === 'v080' || which === 'all') {
    await boot();
    await shot('v080-basecamp');
    await enterGame();
    await sleep(600);
    await shot('v080-floor1');
    for (const kind of ['boulder', 'arrowHole', 'floor']) {
      const ok = await ev((k) => window.__debug.gotoTrap(k), kind);
      if (!ok) { console.log('no trap', kind); continue; }
      await sleep(kind === 'boulder' ? 1500 : kind === 'arrowHole' ? 700 : 1300);
      await shot(`v080-trap-${kind}`);
    }
    for (const d of [2, 3, 4]) {
      await ev((x) => window.__debug.setDepth(x), d);
      await page.waitForFunction((x) => window.__debug.depth?.() === x && window.__game.scene.getScene('Game').world?.player, d, { timeout: 15000 });
      await sleep(900);
      await ev(() => { const s = window.__game.scene.getScene('Game'); const w = s.world; for (const m of w.monsters.slice(0, 6)) { m.x = w.player.x + 2 + Math.random(); m.y = w.player.y + Math.random() * 2 - 1; } });
      await sleep(300);
      await shot(`v080-floor${d}`);
    }
    await ev(() => window.__debug.lootDemo());
    await sleep(900);
    await page.keyboard.down('Alt'); await sleep(150);
    await shot('v080-loot');
    await page.keyboard.up('Alt');
    await boot(false);
    await ev(() => window.__debug.relicDemo());
    await ev(() => window.__debug.setTab('appraiser'));
    await sleep(300);
    await shot('v080-appraiser');
    await ev(() => window.__debug.setTab('museum'));
    await sleep(300);
    await shot('v080-museum');
    await ev(() => window.__debug.setTab('runes'));
    await sleep(300);
    await shot('v080-tablets');
  }
  if (which === 'v090' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => { window.__debug.clearMonsters(); window.__debug.invuln(); window.__debug.gotoOpen(4); });
    await sleep(500);
    await ev(() => {
      const d = window.__debug;
      d.dropAt(1.2, 0, 'rare', 'officers_sabre'); d.dropAt(0, 1.2, 'unique'); d.dropAt(-1, 0.3, 'magic'); d.dropAt(0.8, 0.9, 'normal');
      d.dropAt(-0.5, -1, 'rune'); d.dropAt(1.6, -0.6, 'magic'); d.dropAt(-1.4, 1.1, 'fragment');
    });
    await sleep(1000);
    await page.keyboard.press('Tab'); await sleep(400);
    await shot('v090-nearby');
    await page.keyboard.press('Tab'); await sleep(200);
    await page.keyboard.press('Escape'); await sleep(400);
    await shot('v090-pause');
    await page.locator('.pause-menu .btn', { hasText: '설정' }).first().click(); await sleep(250);
    await shot('v090-settings');
    await page.keyboard.press('Escape'); await sleep(150);
    await page.locator('.pause-menu .btn', { hasText: '키 설정' }).click(); await sleep(200);
    await page.locator('.keycap[data-action="pickup"]').click(); await sleep(200);
    await shot('v090-keybinds');
    await page.keyboard.press('Escape'); await sleep(150);   // 지정 취소
    await page.keyboard.press('Escape'); await sleep(150);   // 메인으로
    await page.locator('.pause-menu .btn', { hasText: '조작 안내' }).click(); await sleep(250);
    await shot('v090-guide-cursors');
    await page.keyboard.press('Escape'); await sleep(100); await page.keyboard.press('Escape'); await sleep(300);
    // 실패 이유 표시
    await ev(() => window.__debug.giveSkill('battle_cry'));
    await ev(() => { const p = window.__game.scene.getScene('Game').world.player; p.mana = 0; });
    await page.keyboard.press('q'); await sleep(200);
    await shot('v090-fail-msg');
  }
  if (which === 'v0100' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => { window.__debug.invuln(); });
    // 탐험: 방 몇 개를 순간이동으로 돌며 안개를 밝힌다 (미니맵 갱신)
    const rooms = await ev(() => window.__game.scene.getScene('Game').world.map.rooms.map((r) => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) })));
    for (const r of rooms.slice(0, 4)) { await ev((p) => { window.__debug.setPlayer(p.x, p.y); window.__debug.minimapIcons(); }, r); await sleep(250); }
    await ev((p) => window.__debug.setPlayer(p.x, p.y), rooms[1]);
    await sleep(700);
    const mm = await ev(() => window.__debug.minimapIcons());
    console.log('minimap revealed tiles', mm.revealed, 'icons', JSON.stringify(mm.icons.map((i) => i.kind)));
    await shot('v0100-minimap');
    await page.keyboard.press('m'); await sleep(400);
    await shot('v0100-bigmap');
    await page.keyboard.press('m'); await sleep(200);
    // 드문 오브젝트 (빛) → 부수기
    const rare = await ev(() => window.__debug.gotoBreakable('rare') ?? window.__debug.gotoBreakable('uncommon'));
    await sleep(900);
    await shot('v0100-breakable-rare');
    if (rare) { await ev((id) => { window.__debug.breakNow(id); window.__debug.breakNow(id); window.__debug.breakNow(id); }, rare.id); }
    await sleep(1100);
    await shot('v0100-breakable-drops');
    // 위험 오브젝트: 가까이 가면 흔들림 → 독가스
    await ev(() => { window.__debug.clearMonsters(); });
    const hz = await ev(() => { const p = window.__game.scene.getScene('Game').world.player; return { gas: window.__debug.placeBreakable('clay_jar', 1.2, 0, 'common', 'gas'), cursed: window.__debug.placeBreakable('clay_jar', -1.2, 0.4, 'common', 'cursed'), normal: window.__debug.placeBreakable('clay_jar', 0, 1.4), crate: window.__debug.placeBreakable('supply_crate', 0.6, -1.3), rare: window.__debug.placeBreakable('gilded_jar', -0.8, -1.4, 'rare') }; });
    await sleep(1300);
    await shot('v0100-hazard-cue');
    await ev((id) => window.__debug.breakNow(id), hz.gas); await sleep(700);
    await shot('v0100-hazard-gas');
    await ev((id) => window.__debug.breakNow(id), hz.cursed); await sleep(500);
    await shot('v0100-hazard-cursed');
    for (const d of [2, 3, 4]) {
      await ev((x) => window.__debug.setDepth(x), d);
      await page.waitForFunction((x) => window.__debug.depth?.() === x && window.__game.scene.getScene('Game').world?.player, d, { timeout: 15000 });
      await sleep(800);
      await ev(() => { window.__debug.invuln(); window.__debug.gotoBreakable('rare') ?? window.__debug.gotoBreakable('uncommon') ?? window.__debug.gotoBreakable('common'); });
      await sleep(900);
      await shot(`v0100-floor${d}`);
    }
  }
  if (which === 'v011' || which === 'all') {
    await boot();
    await ev(() => { window.__debug.stockStash(8); window.__debug.cleanupDemo(); });
    await sleep(400);
    await shot('v011-overflow-materials');
    await page.locator('.inv-grid[data-grid="stash"] .inv-item').nth(2).click({ button: 'right' }); await sleep(250);
    await shot('v011-context-menu');
    await page.keyboard.press('Escape'); await sleep(150);
    await page.locator('.bulk-btn').click(); await sleep(300);
    await shot('v011-bulk-cleanup');
    await page.keyboard.press('Escape'); await sleep(150);
    await ev(() => window.__debug.setTab('vendor')); await sleep(300);
    await shot('v011-junk-cart');
    await ev(() => window.__debug.smithDemo()); await sleep(300);
    await shot('v011-smith-materials');
    // 튜토리얼 (notut 없이)
    await page.goto(`http://localhost:${PORT}/`); await page.evaluate(() => localStorage.clear()); await page.reload();
    await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town')); await sleep(1000);
    await page.locator('.tutorial .btn.go').click(); await sleep(350);
    await shot('v011-tutorial-camp');
    await page.keyboard.press('Escape'); await sleep(300);
    await page.keyboard.press('Escape'); await sleep(300);
    await ev(() => window.__debug.depart());
    await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player);
    await page.waitForFunction(() => !!document.querySelector('.tutorial'), null, { timeout: 8000 });
    await page.locator('.tutorial .btn.go').click(); await sleep(350);
    await shot('v011-tutorial-run');
  }
  if (which === 'v012' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => { window.__debug.clearMonsters(); window.__debug.invuln(); window.__debug.gotoOpen(4); window.__debug.giveSkill('explosive_arrow'); window.__debug.equipShowcase(); });
    await sleep(500);
    await page.keyboard.press('i'); await sleep(300);
    await shot('v012-equipment');
    const ring = await page.locator('.inv-panel .equip-slot[data-slot="ring1"] .inv-item').boundingBox();
    await page.mouse.move(ring.x + 10, ring.y + 10); await sleep(300);
    await shot('v012-tooltip-ring');
    const amu = await page.locator('.inv-panel .equip-slot[data-slot="amulet"] .inv-item').boundingBox();
    await page.mouse.move(amu.x + 10, amu.y + 10); await sleep(300);
    await shot('v012-tooltip-amulet');
    await page.keyboard.press('Escape'); await sleep(150);
    await ev(() => { window.__debug.dropAt(1.4, 0, 'unique'); window.__debug.dropAt(-1, 0.6, 'rare'); });
    await ev(() => { const d = window.__debug; const s = window.__game.scene.getScene('Game'); const r = s.loot; const it = s.world.player; void it; void r; d.dropAt(0.6, 1.4, 'rare', 'double_shotgun'); });
    await sleep(1000);
    await page.keyboard.down('Alt'); await sleep(150);
    await shot('v012-labels');
    await page.keyboard.up('Alt');
    await page.keyboard.press('c'); await sleep(300);
    await shot('v012-skill-info');
    await page.keyboard.press('Escape'); await sleep(150);
    await ev(() => window.__debug.levelUp()); await sleep(1200);
    await shot('v012-levelup-synergy');
  }
  if (which === 'v013' || which === 'all') {
    await boot();
    await enterGame();
    await ev(() => { window.__debug.clearMonsters(); window.__debug.invuln(); window.__debug.gotoOpen(4); window.__debug.socketShowcase(); });
    await page.keyboard.press('i'); await sleep(350);
    await shot('v013-sockets-bag');
    const rw = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item.rw-glow').first();
    const rb = await rw.boundingBox(); await page.mouse.move(rb.x + 10, rb.y + 20); await sleep(300);
    await shot('v013-tooltip-sockets');
    // 석판을 끌어 3홈 장비 위로 (태양신의 불씨 진행도 / 홈 가득)
    const runeEl = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item.rune').first();
    const rr = await runeEl.boundingBox();
    const target = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item').nth(1);
    const tb = await target.boundingBox();
    await page.mouse.move(rr.x + 10, rr.y + 10); await page.mouse.down(); await page.mouse.move(tb.x + 15, tb.y + 30, { steps: 6 }); await sleep(400);
    await shot('v013-drag-preview');
    const full = page.locator('.inv-panel .inv-grid[data-grid="bag"] .inv-item.rw-glow').first(); const fb = await full.boundingBox();
    await page.mouse.move(fb.x + 15, fb.y + 30, { steps: 4 }); await sleep(300);
    await shot('v013-drag-bad');
    await page.mouse.move(rr.x + 10, rr.y + 10, { steps: 4 }); await page.mouse.up(); await sleep(150);
    await page.keyboard.press('i'); await sleep(200);
    // 더미: 접힘 → 근처 공개
    await ev(() => { window.__debug.pileAt(2.0, 0.2, 6); window.__debug.pileAt(-1.6, 1.4, 2); });
    await sleep(1200);
    await page.mouse.move(80, 600); await sleep(600);
    await shot('v013-pile-collapsed');
    const aim = () => ev(() => { const s = window.__game.scene.getScene('Game'); const g = s.loot.items.find((x) => s.loot.layout.collapsed.length && x.id === s.loot.layout.collapsed[0].id) ?? s.loot.items[0]; return window.__debug.worldToClient(g.sprite.x, g.sprite.y); });
    for (let k = 0; k < 5; k++) { const a = await aim(); await page.mouse.move(a.x, a.y); await sleep(300); }
    await sleep(300);
    await shot('v013-pile-revealed');
  }
} finally {
  if (errors.length) { console.log('PAGE ERRORS:'); for (const e of errors) console.log('  ', e); }
  await browser.close();
  await server.close();
}
