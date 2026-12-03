// 파괴 오브젝트 도입 전후 비교: 같은 조건(지하 N층 1구역)으로 끔/켬 각각 R회.
// 봇: 가까운 몬스터 처치 → 근처 바닥 아이템 줍기 → (켬) 동선 근처(4타일) 파괴 오브젝트 부수기 → 몬스터가 다 없어지면 다음 층 계단.
// 측정: 층 클리어 시간(게임 시간), 골드, 주운 아이템 수. 무적(사망 변수 제거).
// 같은 시드로 끔/켬을 짝지어 같은 맵·같은 몬스터 배치에서 비교한다 (맵 차이가 결과를 덮지 않게).
// 사용: npm run build && node scripts/bot-breakables.mjs [회=3] [층들=1,3] [제한초=420]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { setTimeout as sleep } from 'node:timers/promises';
const R = Number(process.argv[2] ?? 3);
const DEPTHS = (process.argv[3] ?? '1,3').split(',').map(Number);
const LIMIT = Number(process.argv[4] ?? 420);
const server = await preview({ preview: { port: 4189, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
for (const depth of DEPTHS) for (let k = 0; k < R; k++) for (const mode of ['off', 'on']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://localhost:4189/?notut'); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive('Town'));
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player);
  await page.evaluate(([m, d, seed]) => { window.__debug.setBreakablesDisabled(m === 'off'); window.__debug.setTrapsDisabled(true); window.__debug.reseed(seed); window.__debug.setDepth(d); }, [mode, depth, 1000 + depth * 100 + k]);
  await page.waitForFunction((d) => window.__debug.depth?.() === d && window.__game.scene.getScene('Game').world?.player && !window.__game.scene.getScene('Game').leaving, depth);
  await sleep(300);
  await page.evaluate(() => {
    const s = window.__game.scene.getScene('Game'); const w = s.world;
    w.player.invulnUntil = 1e9; window.__debug.giveCard?.('bash.dmg', 3);
    window.__bot = { items: 0, t0: w.time, gold0: 0, done: false };
  });
  let res = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 900_000) {
    const st = await page.evaluate((limit) => {
      const g = window.__game; const s = g.scene.getScene('Game'); const B = window.__bot;
      if (!g.scene.isActive('Game') || !s.world?.player) return { wait: true };
      const snap = () => ({ time: s.world.time - B.t0, items: B.items, gold: Number(document.querySelector('.hud-info')?.textContent?.match(/골드 (\d+)/)?.[1] ?? 0), ...window.__debug.breakableStats() });
      if (s.leaving) { B.final = B.final ?? snap(); return { leaving: true }; }
      const w = s.world, p = w.player, c = s.ctrl; c.updatePointer = () => {};
      document.querySelector('.overlay.levelup .choice')?.__pick?.();
      const elapsed = w.time - B.t0;
      if (elapsed > limit) { B.final = snap(); return { timeout: true }; }
      const d = (o) => Math.hypot(o.x - p.x, o.y - p.y);
      // 가까운 바닥 아이템 줍기 (골드는 밟으면 자동). 개수만 세고 가방은 비워 둔다
      for (const gi of [...s.loot.items]) {
        if (!gi.landed || gi.drop.type === 'globe' || gi.drop.type === 'crystal' || gi.drop.type === 'gold') continue;
        if (d(gi) < 1.25 && s.tryPickup(gi, 'bag', true, true)) B.items++;
      }
      window.__debug.emptyBag();
      const ms = w.monsters.filter((m) => !m.dead && !m.breakable);
      const loot = s.loot.items.filter((gi) => gi.landed && gi.drop.type !== 'globe' && gi.drop.type !== 'crystal' && d(gi) < 8);
      const brk = w.monsters.filter((m) => !m.dead && m.breakable && d(m) < 4);
      const byD = (a, b) => d(a) - d(b);
      const target = ms.filter((m) => d(m) < 12).sort(byD)[0] ?? loot.sort(byD)[0] ?? brk.sort(byD)[0] ?? ms.sort(byD)[0] ?? null;
      if (target) {
        const isAttack = 'def' in target;
        c.pointerTile = { x: target.x, y: target.y };
        if (isAttack && d(target) < 1.8) { c.pointerDown = true; c.pressKind = 'attack'; p.path = []; }
        else { c.pointerDown = false; c.pressKind = null; if (!p.path.length || Math.random() < 0.08) c.moveTo({ x: target.x, y: target.y }); }
      } else {
        c.pointerDown = false; c.pressKind = null;
        if (!p.path.length) c.moveTo(w.map.exit);
      }
      return { ok: true, elapsed };
    }, LIMIT);
    if (st?.timeout) { res = { timeout: true }; break; }
    if (st?.leaving) break;
    await sleep(120);
  }
  const final = await page.evaluate(() => window.__bot.final);
  const row = { depth, mode, k, time: Math.round(final.time), gold: final.gold, items: final.items, broken: final.broken, total: final.total, timeout: !!res?.timeout, errors: errs.length };
  rows.push(row); console.log(JSON.stringify(row));
  await page.close();
}
const avg = (a, f) => (a.length ? a.reduce((s, x) => s + f(x), 0) / a.length : 0);
console.log('\n| 지하 | 파괴 오브젝트 | 판 수 | 평균 클리어 시간(초) | 평균 골드 | 평균 아이템 | 부순 수 / 배치 수 | 시간 초과 | 오류 |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const depth of DEPTHS) for (const mode of ['off', 'on']) {
  const a = rows.filter((r) => r.depth === depth && r.mode === mode);
  console.log(`| ${depth}층 | ${mode === 'on' ? '켬' : '끔'} | ${a.length} | ${avg(a, (r) => r.time).toFixed(0)} | ${avg(a, (r) => r.gold).toFixed(0)} | ${avg(a, (r) => r.items).toFixed(1)} | ${mode === 'on' ? `${avg(a, (r) => r.broken).toFixed(0)} / ${avg(a, (r) => r.total).toFixed(0)}` : '-'} | ${a.filter((r) => r.timeout).length} | ${a.reduce((s, r) => s + r.errors, 0)} |`);
}
await browser.close(); await server.close();
