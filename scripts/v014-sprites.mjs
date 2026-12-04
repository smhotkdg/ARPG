// v0.14.0 검증: 지하 1~4층 대기·달리기·공격 스크린샷, 픽셀 배율 비교, 무기 6종 10초 전투 영상
// 사용: npm run build && node scripts/v014-sprites.mjs [shots|scale|video|all]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const which = process.argv[2] ?? 'all';
const OUT = 'docs/screenshots/sprites';
const VID = 'docs/videos';
mkdirSync(OUT, { recursive: true }); mkdirSync(VID, { recursive: true });
const PORT = 4181;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];

async function open(page) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?notut`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 20000 });
  await sleep(400);
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 20000 });
  await sleep(500);
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const ready = (page) => page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, null, { timeout: 20000 });

/** 플레이어 주변 정리 + 몬스터 배치 */
async function arena(page, monsters = ['mummy_laborer', 'mummy_laborer', 'sand_jackal']) {
  await ev(page, (ms) => {
    const d = window.__debug; d.clearMonsters();
    const w = window.__game.scene.getScene('Game').world; w.player.invulnUntil = w.time + 9999;
    ms.forEach((id, i) => d.spawnMonsterAt(id, 1.6 + i * 0.5, -0.6 + i * 0.7));
  }, monsters);
}
async function attackFor(page, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await ev(page, () => {
      const s = window.__game.scene.getScene('Game'); const w = s.world; const p = w.player;
      const m = w.monsters.filter((x) => !x.dead && !x.breakable).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (!m) { window.__debug.spawnMonsterAt('mummy_laborer', 1.8, 0.4); return; }
      if (!p.pending && !p.swing) p.pending = { kind: 'basic', target: m, dir: { x: m.x - p.x, y: m.y - p.y } };
    });
    await sleep(50);
  }
}
async function walk(page, dx, dy, ms) {
  await ev(page, ([dx, dy]) => { const s = window.__game.scene.getScene('Game'); const p = s.world.player; window.__debug.walkTo(p.x + dx, p.y + dy); }, [dx, dy]);
  await sleep(ms);
}
const WEAPONS = [['rusty_machete', 'machete'], ['rusty_cleaver', 'felling_blade'], ['dig_pickaxe', 'pickaxe'], ['crowbar', 'crowbar'], ['six_shooter', 'revolver'], ['double_shotgun', 'shotgun']];

try {
  if (which === 'shots' || which === 'all') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await open(page);
    for (const depth of [1, 2, 3, 4]) {
      if (depth > 1) { await ev(page, (d) => window.__debug.setDepth(d), depth); await sleep(800); await ready(page); await sleep(500); }
      await ev(page, () => window.__debug.clearMonsters());
      await sleep(300);
      await page.screenshot({ path: `${OUT}/game-d${depth}-idle.png` });
      await walk(page, 3, 1, 350);
      await page.screenshot({ path: `${OUT}/game-d${depth}-run.png` });
      await sleep(600);
      await arena(page);
      await attackFor(page, 700);
      await page.screenshot({ path: `${OUT}/game-d${depth}-attack.png` });
      console.log('depth', depth);
    }
    await page.close();
  }
  if (which === 'scale' || which === 'all') {
    // 픽셀 배율 비교: 기본(×1.5 → 화면 2.25배) / 선명(×4/3 → 2배) / 줌 2(×1.5 → 3배, 시야 축소)
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await open(page);
    await ev(page, () => window.__debug.clearMonsters());
    const modes = [['scale-default', false, 1.5], ['scale-crisp', true, 1.5], ['scale-zoom2', false, 2]];
    for (const [name, crisp, zoom] of modes) {
      await ev(page, ([crisp, zoom]) => {
        window.__debug.setSetting('pixelCrisp', crisp);
        const cam = window.__game.scene.getScene('Game').cameras.main; cam.setZoom(zoom);
      }, [crisp, zoom]);
      await sleep(500);
      await page.screenshot({ path: `${OUT}/${name}.png` });
      // 캐릭터 주변 확대 (실제 화면 픽셀 그대로)
      const c = await ev(page, () => { const p = window.__game.scene.getScene('Game').world.player; return window.__debug.toClient(p.x, p.y); });
      await page.screenshot({ path: `${OUT}/${name}-zoom.png`, clip: { x: c.x - 120, y: c.y - 200, width: 240, height: 240 } });
    }
    await ev(page, () => { window.__debug.setSetting('pixelCrisp', true); window.__game.scene.getScene('Game').cameras.main.setZoom(1.5); });
    await page.close();
  }
  if (which === 'video' || which === 'all') {
    for (const [base, id] of WEAPONS) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: `${VID}/_tmp`, size: { width: 1280, height: 720 } } });
      const page = await ctx.newPage();
      await open(page);
      await ev(page, (b) => window.__debug.equipWeapon(b), base);
      await arena(page, ['mummy_laborer', 'sand_jackal', 'mummy_laborer', 'scarab_swarm']);
      await sleep(300);
      await attackFor(page, 4000);
      await walk(page, -2, 2, 900);
      await walk(page, 2, -3, 900);
      await arena(page, ['mummy_laborer', 'mummy_laborer']);
      await attackFor(page, 3200);
      await ev(page, () => { const w = window.__game.scene.getScene('Game').world; w.player.dead = false; });
      await page.close(); await ctx.close();
      const f = readdirSync(`${VID}/_tmp`).find((x) => x.endsWith('.webm'));
      renameSync(`${VID}/_tmp/${f}`, `${VID}/v014-weapon-${id}.webm`);
      console.log('video', id);
    }
    rmSync(`${VID}/_tmp`, { recursive: true, force: true });
  }
} finally {
  console.log('errors', errors.length, errors.slice(0, 5));
  await browser.close();
  server.httpServer.close();
}
