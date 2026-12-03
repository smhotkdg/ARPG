// 함정 도입 전후 비교: 같은 조건(지하 N층, T초)으로 함정 끔/켬 각각 R회 → 사망 수·최저 체력·함정 피해 횟수
// 사용: npm run build && node scripts/bot-traps.mjs [초=60] [회=3] [층=3]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { setTimeout as sleep } from 'node:timers/promises';
const T = Number(process.argv[2] ?? 60), R = Number(process.argv[3] ?? 3), DEPTH = Number(process.argv[4] ?? 3);
const server = await preview({ preview: { port: 4187, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const out = { off: [], on: [] };
for (const mode of ['off', 'on']) for (let k = 0; k < R; k++) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://localhost:4187/?notut'); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive('Town'));
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player);
  await page.evaluate(([m, d]) => { window.__debug.setTrapsDisabled(m === 'off'); window.__debug.giveCard?.('bash.dmg', 3); window.__debug.setDepth(d); }, [mode, DEPTH]);
  await page.waitForFunction((d) => window.__debug.depth?.() === d && window.__game.scene.getScene('Game').world?.player, DEPTH);
  await page.evaluate(() => { const s = window.__game.scene.getScene('Game'); s.world.player.hp = s.world.player.maxHp; });
  let minPct = 1, dead = false; const t0 = Date.now();
  while (Date.now() - t0 < T * 1000) {
    const st = await page.evaluate(() => {
      const s = window.__game.scene.getScene('Game'); if (!window.__game.scene.isActive('Game') || !s.world?.player) return null;
      const w = s.world, p = w.player, c = s.ctrl; c.updatePointer = () => {};
      document.querySelector('.overlay.levelup .choice')?.__pick?.();
      if (p.dead) return { dead: true };
      const ms = w.monsters.filter((m) => !m.dead && m.def.id !== 'tomb_robber' && Math.hypot(m.x - p.x, m.y - p.y) < 14).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
      const m = ms[0];
      if (m) { const d = Math.hypot(m.x - p.x, m.y - p.y); c.pointerTile = { x: m.x, y: m.y }; if (d < 1.9) { c.pointerDown = true; c.pressKind = "attack"; p.path = []; } else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.1) c.moveTo(m); } }
      else { c.pointerDown = false; const far = w.monsters.find((x) => !x.dead); if (!p.path.length) c.moveTo(far ?? w.map.exit); }
      return { hp: p.hp, max: p.maxHp };
    });
    if (!st) { await sleep(200); continue; }
    if (st.dead) { dead = true; break; }
    minPct = Math.min(minPct, st.hp / st.max);
    await sleep(100);
  }
  out[mode].push({ dead, minHp: Math.round(minPct * 100), errors: errs.length });
  console.log(mode, k, JSON.stringify(out[mode][k]));
  await page.close();
}
const sum = (a) => ({ deaths: a.filter((x) => x.dead).length, avgMin: Math.round(a.reduce((s, x) => s + x.minHp, 0) / a.length), errors: a.reduce((s, x) => s + x.errors, 0) });
console.log(`\n| 함정 | 판 수 | 사망 | 평균 최저 체력 | 오류 |\n|---|---|---|---|---|\n| 끔 | ${R} | ${sum(out.off).deaths} | ${sum(out.off).avgMin}% | ${sum(out.off).errors} |\n| 켬 | ${R} | ${sum(out.on).deaths} | ${sum(out.on).avgMin}% | ${sum(out.on).errors} |`);
await browser.close(); await server.close();
