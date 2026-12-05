// v0.16.0 검증: 새 스킬 31종 시전(오류·피해·상태) · 새 주력 5종 · 방패 미라·자폭 스카라베 · 계열 표시(툴팁·스킬 정보 창·레벨업) 스크린샷
// 사용: npm run build && node scripts/v016-skills.mjs [check|shots|all]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const OUT = 'docs/screenshots'; mkdirSync(OUT, { recursive: true });
const PORT = 4197;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; let pass = 0, fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); ok ? pass++ : fail++; };
const ev = (page, fn, arg) => page.evaluate(fn, arg);

async function open(page) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?notut&rawdt`);
  await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 30000 });
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 30000 });
  await sleep(500);
}
const gameTime = (page) => ev(page, () => window.__game.scene.getScene('Game').world.time);
async function waitGame(page, sec) { const t0 = await gameTime(page); const lim = Date.now() + sec * 8000 + 4000; while ((await gameTime(page)) - t0 < sec && Date.now() < lim) await sleep(60); }
const arena = (page, ids) => ev(page, (ids) => {
  const d = window.__debug; d.clearMonsters(); const w = window.__game.scene.getScene('Game').world; const st = d.mapInfo().start;
  w.player.x = st.x; w.player.y = st.y; w.player.path = []; w.player.pending = null; w.player.invulnUntil = w.time + 999; w.player.dead = false;
  if (window.__game.scene.getScene('Game').modal) d.pickFirstChoice();
  return ids.map(([id, dx, dy]) => { const mid = d.spawnMonsterAt(id, dx, dy); const m = w.monsters.find((o) => o.id === mid); m.maxHp = m.hp = 600; m.aggro = true; return mid; });
}, ids);

const ACTIVES = ['flame_cleave', 'ground_slam', 'blood_frenzy', 'ice_crush', 'venom_slash', 'sun_strike', 'curse_brand', 'sand_whirl',
  'incendiary_round', 'frost_volley', 'poison_dart', 'ricochet_shot', 'flare_shot', 'seismic_charge', 'sentry_lantern', 'scarab_familiar', 'iron_will', 'mana_tonic'];
const MAINS = [['blood_reap', 'great_cleaver'], ['quake_slam', 'great_pickaxe'], ['venom_spear', 'whaling_harpoon'], ['ember_slash', 'field_machete'], ['frost_shot', 'six_shooter']];

try {
  if (which === 'check' || which === 'all') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await open(page);
    for (const id of ACTIVES) {
      const ranged = ['incendiary_round', 'frost_volley', 'poison_dart', 'ricochet_shot', 'flare_shot', 'seismic_charge'].includes(id);
      await ev(page, (r) => window.__debug.equipWeapon(r ? 'six_shooter' : 'great_cleaver'), ranged);
      const mids = await arena(page, [['mummy_laborer', 1.6, 0.3], ['mummy_laborer', 1.9, -0.5], ['sand_jackal', 2.4, 0.6]]);
      await ev(page, (id) => { const d = window.__debug; d.clearSlots(); d.giveSkill(id); d.setMana(999); }, id);
      const before = await ev(page, (mids) => { const w = window.__game.scene.getScene('Game').world; return mids.map((i) => w.monsters.find((m) => m.id === i)?.hp ?? 0).reduce((a, b) => a + b, 0); }, mids);
      const c = await ev(page, (mid) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === mid); return window.__debug.toClient(m.x, m.y, 20); }, mids[0]);
      await page.mouse.move(c.x, c.y);
      const slot = await ev(page, (id) => window.__debug.slotOf(id), id);
      await page.keyboard.press(['q', 'e', 'r', 'f'][slot]);
      await waitGame(page, id === 'seismic_charge' ? 2 : id === 'sentry_lantern' || id === 'scarab_familiar' ? 3 : 1.2);
      const r = await ev(page, ([mids, id]) => {
        const w = window.__game.scene.getScene('Game').world; const p = w.player;
        const hp = mids.map((i) => w.monsters.find((m) => m.id === i)?.hp ?? 0).reduce((a, b) => a + b, 0);
        const st = mids.map((i) => w.monsters.find((m) => m.id === i)).filter(Boolean).map((m) => ({ burn: m.burnUntil > w.time, poison: m.poisonUntil > w.time, frozen: m.frozenUntil > w.time, slow: m.slowUntil > w.time, vuln: m.vulnUntil > w.time, kd: m.knockdownUntil > w.time, bleed: m.bleeds.length > 0 }));
        return { hp, st, buff: p.buffs.map((b) => b.id), casts: window.__game.scene.getScene('Game').ctrl.castCount };
      }, [mids, id]);
      const buff = ['blood_frenzy', 'iron_will', 'mana_tonic'].includes(id);
      const ok = buff ? r.buff.includes(id) : r.hp < before;
      check(`새 액티브 ${id}`, ok && r.casts > 0, buff ? `버프 ${r.buff.join(',')}` : `피해 ${Math.round(before - r.hp)} · 상태 ${JSON.stringify(r.st[0] ?? {})}`);
      if (['flame_cleave', 'ice_crush', 'sentry_lantern', 'scarab_familiar', 'seismic_charge', 'incendiary_round'].includes(id)) await page.screenshot({ path: `${OUT}/v016-skill-${id}.png` });
    }
    // 새 주력 5종
    for (const [main, base] of MAINS) {
      await ev(page, ([b, m]) => window.__debug.equipWeapon(b, m), [base, main]);
      const mids = await arena(page, [['mummy_laborer', 1.2, 0.2], ['mummy_laborer', 1.3, -0.3]]);
      const t0 = await gameTime(page);
      while ((await gameTime(page)) - t0 < 2.5) {
        await ev(page, (mid) => { const w = window.__game.scene.getScene('Game').world; const p = w.player; const m = w.monsters.find((o) => o.id === mid && !o.dead); if (m && !p.pending && !p.swing) p.pending = { kind: 'basic', target: m, dir: { x: m.x - p.x, y: m.y - p.y } }; }, mids[0]);
        await sleep(60);
      }
      const r = await ev(page, ([mids, main]) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === mids[0]); return { main: window.__debug.mainSkill(), hp: m?.hp ?? 0, burn: m ? m.burnUntil > w.time : false, poison: m ? m.poisonUntil > w.time : false, bleed: m ? m.bleeds.length > 0 : false, slow: m ? m.slowUntil > w.time : false, kd: w.combatStats.knockdowns }; }, [mids, main]);
      check(`새 주력 ${main}`, r.main === main && r.hp < 600, JSON.stringify(r));
    }
    // 방패 미라: 정면은 막고 뒤는 빈틈
    {
      await ev(page, () => window.__debug.equipWeapon('great_cleaver', 'cleave'));
      const [sid] = await arena(page, [['shield_mummy', 1.4, 0]]);
      await ev(page, (sid) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === sid); m.patternData.face = Math.atan2(w.player.y - m.y, w.player.x - m.x); m.stunUntil = w.time + 30; m.stunUntil = 0; }, sid);
      await waitGame(page, 0.3);
      const front = await ev(page, (sid) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === sid); m.windup = 0; m.attackCd = 99; m.stunUntil = 0; m.patternData.face = Math.atan2(w.player.y - m.y, w.player.x - m.x); const h0 = m.hp; w.damageMonster(m, 100, { from: w.player }); return h0 - m.hp; }, sid);
      const back = await ev(page, (sid) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === sid); const h0 = m.hp; w.damageMonster(m, 100, { from: { x: m.x + (m.x - w.player.x), y: m.y + (m.y - w.player.y) } }); return h0 - m.hp; }, sid);
      check('방패 미라: 정면 80% 막음, 뒤는 그대로', front <= 25 && back >= 90, `정면 ${front} · 뒤 ${back}`);
      await page.screenshot({ path: `${OUT}/v016-shield-mummy.png` });
    }
    // 자폭 스카라베: 다가와 터짐 / 미리 깨면 안전
    {
      const [bid] = await arena(page, [['blast_scarab', 2.5, 0.2]]);
      await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.player.invulnUntil = 0; w.player.hp = w.player.maxHp; });
      const hp0 = await ev(page, () => window.__game.scene.getScene('Game').world.player.hp);
      let shot = false;
      const t0 = await gameTime(page);
      while ((await gameTime(page)) - t0 < 4) {
        const f = await ev(page, (bid) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === bid); return m ? m.patternData.fuse ?? 0 : -1; }, bid);
        if (f > 0 && !shot) { shot = true; await page.screenshot({ path: `${OUT}/v016-blast-scarab.png` }); }
        if (f < 0) break;
        await sleep(60);
      }
      const hp1 = await ev(page, () => window.__game.scene.getScene('Game').world.player.hp);
      check('자폭 스카라베: 다가와 터지면 피해', hp1 < hp0, `${Math.round(hp0)} → ${Math.round(hp1)}`);
      const [b2] = await arena(page, [['blast_scarab', 2.5, 0.2]]);
      await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.player.invulnUntil = 0; w.player.hp = w.player.maxHp; });
      await ev(page, (b2) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === b2); w.damageMonster(m, 999, { from: w.player }); }, b2);
      await waitGame(page, 1.5);
      const hp2 = await ev(page, () => { const w = window.__game.scene.getScene('Game').world; return w.player.hp / w.player.maxHp; });
      check('자폭 스카라베: 미리 깨면 안전', hp2 >= 0.999, `${(hp2 * 100).toFixed(0)}%`);
    }
    // 계열 표시: 스킬 정보 창·레벨업
    await ev(page, () => { const d = window.__debug; d.equipWeapon('field_machete', 'ember_slash'); d.clearSlots(); d.giveSkill('flame_cleave'); d.giveCard('flame_cleave.dmg', 2); d.giveSkill('ember_expert'); });
    await page.keyboard.press('c'); await sleep(400);
    const fam = await ev(page, () => document.querySelector('.fam-badge')?.textContent ?? '');
    check('스킬 정보 창 계열 표시', fam.includes('화염'), fam);
    await page.screenshot({ path: `${OUT}/v016-skill-info-family.png` });
    await page.keyboard.press('Escape'); await sleep(200);
    await ev(page, () => window.__debug.levelUp()); await sleep(900);
    await page.screenshot({ path: `${OUT}/v016-levelup-family.png` });
    const lv = await ev(page, () => [...document.querySelectorAll('.overlay.levelup .fam')].map((e) => e.textContent).join(','));
    console.log('  레벨업 계열 꼬리표:', lv || '(이번 선택지엔 새 스킬 없음)');
    await ev(page, () => window.__debug.pickFirstChoice());
    // 무기 툴팁의 계열 줄
    await page.keyboard.press('i'); await sleep(400);
    const wb = await page.locator('.inv-panel .equip-slot[data-slot="weapon"] .inv-item').boundingBox();
    if (wb) { await page.mouse.move(wb.x + 10, wb.y + 10); await sleep(400); }
    const tf = await ev(page, () => document.querySelector('.tooltip .tt-fam')?.textContent ?? '');
    check('무기 툴팁 계열 표시', tf.includes('화염'), tf);
    await page.screenshot({ path: `${OUT}/v016-tooltip-family.png` });
    await page.keyboard.press('i');
    await page.close();
  }
} finally {
  console.log(`\n${pass}/${pass + fail} 통과 · 페이지 오류 ${errors.length}`, errors.slice(0, 6));
  await browser.close(); server.httpServer.close();
}
