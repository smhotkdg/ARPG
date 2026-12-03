// 간단한 봇 플레이테스트: 액션 모드로 가장 가까운 적을 공격하며 필드를 진행하고 체력/처치/레벨을 기록한다.
// 사용: npm run build && node scripts/bot-playtest.mjs [초=120]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { setTimeout as sleep } from 'node:timers/promises';
const SECS = Number(process.argv[2] ?? 120);
const server = await preview({ preview: { port: 4185, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
await page.goto('http://localhost:4185/?notut'); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.__game?.scene?.isActive('Town'));
await page.evaluate(() => window.__debug.depart());
const log = []; let minPct = 1; const t0 = Date.now(); let lastLog = -1;
while (Date.now() - t0 < SECS * 1000) {
  const st = await page.evaluate(() => {
    const s = window.__game.scene.getScene('Game');
    if (!window.__game.scene.isActive('Game') || !s.world?.player) return null;
    const w = s.world, p = w.player, c = s.ctrl;
    c.updatePointer = () => {};
    document.querySelector('.overlay.levelup .choice')?.__pick?.();
    if (p.dead) return { dead: true };
    const ms = w.monsters.filter((m) => !m.dead && m.def.id !== 'tomb_robber' && Math.hypot(m.x - p.x, m.y - p.y) < 14);
    const m = ms.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const g = s.loot.items.find((gi) => gi.drop.type === 'globe' && Math.hypot(gi.x - p.x, gi.y - p.y) < 6);
    if (g && p.hp < p.maxHp * 0.6) { c.pointerDown = false; if (!p.path.length) c.moveTo(g); }
    else if (m) {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      c.pointerTile = { x: m.x, y: m.y };
      if (d < 1.7) { c.pointerDown = true; c.pressKind = "attack"; p.path = []; if (p.mana > 20 && Math.random() < 0.15) c.castSlot(0); }
      else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.1) c.moveTo(m); }
    } else {
      c.pointerDown = false;
      const far = w.monsters.find((x) => !x.dead && x.def.id !== 'tomb_robber');
      const goal = far ?? w.map.exit;
      if (!p.path.length) c.moveTo(goal);
    }
    return { hp: Math.round(p.hp), max: p.maxHp, map: s.hud.mapName, info: document.querySelector('.hud-info')?.textContent, xp: document.querySelector('.xp-text')?.textContent };
  });
  if (!st) { await sleep(200); continue; }
  if (st.dead) { log.push(`사망 ${Math.round((Date.now() - t0) / 1000)}s`); break; }
  minPct = Math.min(minPct, st.hp / st.max);
  const sec = Math.floor((Date.now() - t0) / 15000);
  if (sec !== lastLog) { lastLog = sec; log.push(`${sec * 15}s ${st.map} hp ${st.hp}/${st.max} ${st.info} ${st.xp}`); }
  await sleep(100);
}
console.log(log.join('\n'));
console.log(`최저 체력 ${Math.round(minPct * 100)}%`);
if (errs.length) console.log('errors', errs);
await browser.close(); await server.close();
