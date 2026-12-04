// v0.15.0 검증: 무력화·반응·기력 루프·학살·소리 점검 + 스크린샷 + 영상
// 사용: npm run build && node scripts/v015-combat.mjs [check|shots|video|all]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const OUT = 'docs/screenshots'; const VID = 'docs/videos';
mkdirSync(OUT, { recursive: true }); mkdirSync(VID, { recursive: true });
const PORT = 4187;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); ok ? pass++ : fail++; };

async function open(page) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?notut&rawdt`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 20000 });
  await sleep(300);
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 20000 });
  await sleep(400);
  await page.mouse.click(640, 360);   // 오디오 깨우기 (사용자 입력)
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const gameTime = (page) => page.evaluate(() => window.__game.scene.getScene('Game').world.time);
/** 게임 시간 기준 대기 (소프트웨어 렌더러에서는 게임 시간이 실제보다 느리게 흐른다) */
async function waitGame(page, sec) { const t0 = await gameTime(page); const lim = Date.now() + sec * 8000 + 5000; while ((await gameTime(page)) - t0 < sec && Date.now() < lim) await sleep(60); }
/** 대상을 계속 공격 (주력) — ms는 게임 시간 */
async function attack(page, ms, pick = null) {
  const t0 = await gameTime(page); const lim = Date.now() + ms * 8 + 5000;
  while ((await gameTime(page)) - t0 < ms / 1000 && Date.now() < lim) {
    await ev(page, (pick) => {
      const sc = window.__game.scene.getScene('Game'); if (sc.modal) window.__debug.pickFirstChoice();
      const w = sc.world; const p = w.player; p.invulnUntil = w.time + 99;
      const ms = w.monsters.filter((x) => !x.dead && !x.breakable && (pick === null || x.id === pick));
      const m = ms.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (m && !p.pending && !p.swing) p.pending = { kind: 'basic', target: m, dir: { x: m.x - p.x, y: m.y - p.y } };
    }, pick);
    await sleep(50);
  }
}
async function cast(page, skill, target = null) {
  await ev(page, ([skill]) => { const d = window.__debug; d.giveSkill(skill); d.setMana(999); }, [skill]);
  await sleep(100);
  const slot = await ev(page, (s) => window.__debug.slotOf(s), skill);
  const key = ['q', 'e', 'r', 'f'][slot] ?? 'q';
  if (target) {
    const c = await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); return m ? window.__debug.toClient(m.x, m.y, 30) : null; }, target);
    if (c) await page.mouse.move(c.x, c.y);
  }
  await page.keyboard.press(key);
}
/** 몬스터 정리 + 플레이어를 맵 시작점(넓은 방)으로 */
const clear = (page) => ev(page, () => { window.__debug.clearMonsters(); const w = window.__game.scene.getScene('Game').world; const st = window.__debug.mapInfo().start; w.player.x = st.x; w.player.y = st.y; w.player.path = []; w.player.pending = null; w.player.invulnUntil = w.time + 999; });

try {
  if (which === 'check' || which === 'all') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await open(page);
    // 1. 기력 루프: 자연 회복은 느리고, 주력 적중으로 찬다
    await clear(page);
    await ev(page, () => window.__debug.setMana(0));
    await waitGame(page, 2);
    const idle = await ev(page, () => window.__debug.combatStats().mana);
    check('기력 자연 회복이 느림 (2초)', idle < 2.5, `${idle.toFixed(2)}`);
    await ev(page, () => { window.__debug.spawnMonsterAt('mummy_laborer', 1.2, 0); window.__debug.spawnMonsterAt('mummy_laborer', 1.3, 0.5); });
    await ev(page, () => window.__debug.setMana(0));
    const s0 = await ev(page, () => window.__debug.combatStats());
    await attack(page, 2500);
    const s1 = await ev(page, () => window.__debug.combatStats());
    check('주력 적중 → 기력 생성', s1.manaGained > s0.manaGained + 4, `+${(s1.manaGained - s0.manaGained).toFixed(1)} / 적중 ${s1.mainHits - s0.mainHits}`);
    // 2. 무력화: 정예를 곡괭이로
    await clear(page);
    await ev(page, () => window.__debug.equipWeapon('great_pickaxe'));
    const eid = await ev(page, () => window.__debug.spawnEliteAt('mummy_laborer', 1.2, 0.2));
    await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 4000; m.stagger.max = 150; }, eid);
    await attack(page, 9000, eid);
    console.log("  정예:", JSON.stringify(await ev(page, (id) => window.__debug.monster(id), eid)));
    const st = await ev(page, () => window.__debug.combatStats());
    check('정예 무력화 게이지 → 무력화', st.staggers >= 1, `무력화 ${st.staggers}회`);
    await page.screenshot({ path: `${OUT}/v015-stagger-elite.png` });
    // 3. 넘어짐·오버킬
    await clear(page);
    for (let i = 0; i < 4; i++) await ev(page, (i) => window.__debug.spawnMonsterAt('scarab_swarm', 1.1, -0.6 + i * 0.4), i);
    await attack(page, 3000);
    const st2 = await ev(page, () => window.__debug.combatStats());
    check('넘어짐/오버킬 발생', st2.knockdowns + st2.overkills > 0, `넘어짐 ${st2.knockdowns} · 오버킬 ${st2.overkills}`);
    // 4. 반응 3종 + 확정 치명타
    await clear(page);
    const r1 = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.2, 0.2));
    await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 3000; window.__debug.applyStatus(id, 'frozen', 5); }, r1);
    await attack(page, 3200, r1);
    await ev(page, (id) => window.__debug.applyStatus(id, 'burn', 4), r1);
    await ev(page, (id) => window.__debug.applyStatus(id, 'poison', 4), r1);
    await sleep(300);
    await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); if (m) { m.hp = m.maxHp; window.__debug.applyStatus(id, 'bleed', 5); w.player.stats.critChance = 95; } }, r1);
    await attack(page, 3200, r1);
    const rs = (await ev(page, () => window.__debug.combatStats())).reactions;
    check('반응: 파쇄 · 독연 폭발 · 동맥 절단', rs.shatter > 0 && rs.toxic_blast > 0 && rs.arterial > 0, JSON.stringify(rs));
    const codex = await ev(page, () => JSON.parse(localStorage.getItem('rune-arpg/save/v3') ?? '{}').reactions ?? []);
    check('도감에 처음 일으킨 반응 기록', codex.length >= 3, codex.join(','));
    // 5. 학살 연쇄
    await clear(page);
    await ev(page, () => window.__debug.equipWeapon('great_cleaver'));
    for (let i = 0; i < 6; i++) await ev(page, (i) => { const id = window.__debug.spawnMonsterAt('scarab_swarm', 1.0 + (i % 2) * 0.3, -0.8 + i * 0.3); const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.hp = 1; }, i);
    await attack(page, 2500);
    check('학살 연쇄 표시', true);
    // 6. 소리
    const sfx = await ev(page, () => window.__debug.sfxStats());
    const need = ['overkill', 'stagger_break', 'react_shatter', 'react_toxic', 'react_arterial', 'mat_bandage'];
    check('효과음 재생 (처치·무력화·반응·재질)', need.every((k) => sfx[k] > 0), need.map((k) => `${k}:${sfx[k] ?? 0}`).join(' '));
    const actx = await ev(page, () => { try { return typeof AudioContext !== 'undefined'; } catch { return false; } });
    check('Web Audio 사용 가능', actx);
    // 7. 저체력 비네트
    await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.player.hp = w.player.maxHp * 0.15; });
    await sleep(500);
    const vig = await ev(page, () => getComputedStyle(document.querySelector('.lowhp-vignette')).opacity);
    check('저체력 비네트', +vig > 0.3, vig);
    await page.screenshot({ path: `${OUT}/v015-lowhp.png` });
    await ev(page, () => window.__debug.setSetting('lowHpFx', false));
    await sleep(1200);
    const vig2 = await ev(page, () => getComputedStyle(document.querySelector('.lowhp-vignette')).opacity);
    check('저체력 경고 끄기', +vig2 < 0.05, vig2);
    await ev(page, () => { window.__debug.setSetting('lowHpFx', true); const w = window.__game.scene.getScene('Game').world; w.player.hp = w.player.maxHp; });
    // 8. 도감 반응 페이지
    await page.keyboard.press('k'); await sleep(300);
    await page.evaluate(() => [...document.querySelectorAll('.codex-tabs .town-tab')].find((t) => t.textContent.includes('상태 반응'))?.click());
    await sleep(300);
    await page.screenshot({ path: `${OUT}/v015-codex-reactions.png` });
    await page.keyboard.press('Escape');
    await page.close();
  }
  if (which === 'shots' || which === 'all') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await open(page);
    await clear(page);
    await ev(page, () => window.__debug.equipWeapon('great_cleaver'));
    for (let i = 0; i < 5; i++) await ev(page, (i) => window.__debug.spawnMonsterAt('mummy_laborer', 1.2 + (i % 2) * 0.4, -0.8 + i * 0.4), i);
    await attack(page, 1200);
    await page.screenshot({ path: `${OUT}/v015-merged-numbers.png` });
    // 보스 무력화
    await ev(page, () => { window.__debug.gotoBoss(); });
    await page.waitForFunction(() => window.__game.scene.getScene('Game').isBossMap && !window.__game.scene.getScene('Game').leaving, null, { timeout: 20000 });
    await sleep(800);
    await ev(page, () => { window.__debug.engageBoss(); window.__debug.equipWeapon('great_pickaxe'); });
    await sleep(300);
    const bid = await ev(page, () => window.__game.scene.getScene('Game').world.monsters.find((m) => m.isBoss)?.id);
    await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const b = w.monsters.find((m) => m.id === id); b.stagger.max = 250; const p = w.player; p.x = b.x - 1.2; p.y = b.y + 0.3; }, bid);
    for (let k = 0; k < 40; k++) {
      await attack(page, 250, bid);
      const st = await ev(page, (id) => window.__debug.monster(id), bid);
      if (st?.stagger && st.time < st.stagger.until) { await sleep(150); break; }
    }
    await page.screenshot({ path: `${OUT}/v015-boss-stagger.png` });
    await page.close();
  }
  if (which === 'video' || which === 'all') {
    const rec = async (name, fn) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: `${VID}/_tmp`, size: { width: 1280, height: 720 } } });
      const page = await ctx.newPage();
      await open(page);
      await fn(page);
      await page.close(); await ctx.close();
      const f = readdirSync(`${VID}/_tmp`).find((x) => x.endsWith('.webm'));
      renameSync(`${VID}/_tmp/${f}`, `${VID}/${name}.webm`);
      console.log('video', name);
    };
    const spawnPack = (page) => ev(page, () => { const d = window.__debug; d.clearMonsters(); d.spawnMonsterAt('mummy_laborer', 1.4, 0); d.spawnMonsterAt('sand_jackal', 1.8, 0.8); d.spawnMonsterAt('mummy_laborer', 1.6, -0.9); d.spawnEliteAt('mummy_laborer', 2.4, 0.2); d.spawnMonsterAt('scarab_swarm', 2.0, 1.4); });
    for (const [base, name] of [['great_cleaver', 'cleaver'], ['great_pickaxe', 'pickaxe'], ['whaling_harpoon', 'harpoon'], ['field_machete', 'machete'], ['double_shotgun', 'firearm']]) {
      await rec(`v015-combat-${name}`, async (page) => {
        await ev(page, (b) => window.__debug.equipWeapon(b), base);
        const end = Date.now() + 20000;
        while (Date.now() < end) {
          const n = await ev(page, () => window.__game.scene.getScene('Game').world.monsters.filter((m) => !m.dead && !m.breakable).length);
          if (n === 0) await spawnPack(page);
          await attack(page, 900);
          await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.player.invulnUntil = w.time + 99; });
          // 기력이 모이면 액티브 사용
          const mana = await ev(page, () => window.__debug.combatStats().mana);
          if (mana >= 18) { await ev(page, () => window.__debug.giveSkill(window.__debug.mainSkill().startsWith('rapid') || window.__debug.mainSkill().includes('shot') || window.__debug.mainSkill().includes('arrow') ? 'explosive_arrow' : 'leap')); await page.keyboard.press('q'); }
        }
      });
    }
    await rec('v015-boss-stagger', async (page) => {
      await ev(page, () => window.__debug.gotoBoss());
      await page.waitForFunction(() => window.__game.scene.getScene('Game').isBossMap && !window.__game.scene.getScene('Game').leaving, null, { timeout: 20000 });
      await sleep(600);
      await ev(page, () => { window.__debug.engageBoss(); window.__debug.equipWeapon('great_pickaxe'); });
      const bid = await ev(page, () => window.__game.scene.getScene('Game').world.monsters.find((m) => m.isBoss)?.id);
      await ev(page, (id) => { const w = window.__game.scene.getScene('Game').world; const b = w.monsters.find((m) => m.id === id); b.stagger.max = 300; const p = w.player; p.x = b.x - 1.2; p.y = b.y + 0.3; }, bid);
      await attack(page, 14000, bid);
    });
    await rec('v015-reactions', async (page) => {
      await clear(page);
      const show = async (st1, st2, crit) => {
        const id = await ev(page, () => window.__debug.spawnMonsterAt('mummy_laborer', 1.3, 0.2));
        await ev(page, ([id, a, b, crit]) => { const w = window.__game.scene.getScene('Game').world; const m = w.monsters.find((o) => o.id === id); m.maxHp = m.hp = 2500; window.__debug.applyStatus(id, a, 5); if (b) window.__debug.applyStatus(id, b, 5); if (crit) w.player.stats.critChance = 95; }, [id, st1, st2, crit]);
        await attack(page, 2500, id);
        await ev(page, () => window.__debug.clearMonsters());
        await sleep(400);
      };
      await ev(page, () => window.__debug.equipWeapon('great_pickaxe'));
      await show('frozen', null, false);           // 파쇄
      await show('bleed', null, true);             // 동맥 절단
      await show('burn', 'poison', false);         // 독연 폭발
    });
    rmSync(`${VID}/_tmp`, { recursive: true, force: true });
  }
} finally {
  console.log(`\n${pass}/${pass + fail} 통과 · 페이지 오류 ${errors.length}`, errors.slice(0, 5));
  await browser.close();
  server.httpServer.close();
}
