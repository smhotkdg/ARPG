// 궁수 추격 측정: 전사가 궁수에게 직진만 할 때 1.4타일까지 붙는 시간 (10회)
// 사용: npm run build && node scripts/archer-chase.mjs
import { chromium } from 'playwright';
import { preview } from 'vite';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 4185;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${PORT}/?notut`); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 15000 });
await sleep(400);
await page.evaluate(() => window.__debug.depart());
await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 15000 });
await sleep(600);
const times = [];
for (let i = 0; i < 10; i++) {
  const t = await page.evaluate((i) => new Promise((resolve) => {
    const s = window.__game.scene.getScene('Game'); const w = s.world; const p = w.player;
    for (const m of w.monsters) { m.dead = true; m.view.destroy(); }
    w.monsters = [];
    const rooms = [...w.map.rooms].sort((a, b) => b.w * b.h - a.w * a.h);
    const r = rooms[i % Math.min(4, rooms.length)];
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const a = w.spawnMonster('cursed_marksman', c, {}); a.aggro = true; a.aggroTime = w.time;
    const ang = (i / 10) * Math.PI * 2;
    let placed = false;
    for (let d = 5; d >= 3 && !placed; d -= 0.5) {
      const x = c.x + Math.cos(ang) * d, y = c.y + Math.sin(ang) * d;
      if (w.map.walkableR(x, y, 0.3)) { p.x = x; p.y = y; placed = true; }
    }
    if (!placed) { p.x = c.x + 3; p.y = c.y; }
    p.invulnUntil = w.time + 9999; p.hp = p.maxHp;
    const t0 = w.time;
    const step = () => {
      if (a.dead) { s.events.off('update', step); resolve(-1); return; }
      const dx = a.x - p.x, dy = a.y - p.y; const d = Math.hypot(dx, dy);
      if (d <= 1.4) { s.events.off('update', step); resolve(w.time - t0); return; }
      if (w.time - t0 > 15) { s.events.off('update', step); resolve(15); return; }
      const sp = p.stats.moveSpeed * (1 / 60);
      w.moveActor(p, (dx / d) * sp, (dy / d) * sp, true);
    };
    s.events.on('update', step);
  }), i);
  times.push(t);
}
const valid = times.filter((t) => t >= 0);
console.log('times:', times.map((t) => t.toFixed(2)).join(', '));
console.log('avg:', (valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2), 's  max:', Math.max(...valid).toFixed(2));
if (errors.length) console.log('errors:', errors);
await browser.close(); await new Promise((r) => server.httpServer.close(r));
