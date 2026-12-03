// 무기 5종 봇 플레이테스트: 무기마다 깊이 1(T초) → 깊이 2(T초)를 돌며 처치·레벨·최저 체력·사망을 기록.
// 사용: npm run build && node scripts/bot-weapons.mjs [초=70] [무기...]
import { chromium } from 'playwright';
import { preview } from 'vite';
import { setTimeout as sleep } from 'node:timers/promises';
const T = Number(process.argv[2] ?? 70);
const WEAPONS = process.argv.slice(3).length ? process.argv.slice(3) : ['rusty_cleaver', 'dig_pickaxe', 'harpoon', 'rusty_machete', 'lever_rifle'];
const server = await preview({ preview: { port: 4186, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
for (const weapon of WEAPONS) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://localhost:4186/?notut'); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive('Town'));
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player);
  await sleep(400);
  const main = await page.evaluate((b) => window.__debug.equipWeapon(b), weapon);
  const res = { weapon, main };
  for (const depth of [1, 2]) {
    if (depth === 2) {
      await page.evaluate(() => window.__debug.setDepth(2));
      await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__debug.depth?.() === 2 && window.__game.scene.getScene('Game').world?.player);
      await sleep(400);
    }
    const k0 = await page.evaluate(() => window.__game.scene.getScene('Game') && Number(document.querySelector('.hud-info')?.textContent.match(/처치 (\d+)/)?.[1] ?? 0));
    let minPct = 1, dead = false; const t0 = Date.now();
    while (Date.now() - t0 < T * 1000) {
      const st = await page.evaluate(() => {
        const s = window.__game.scene.getScene('Game');
        if (!window.__game.scene.isActive('Game') || !s.world?.player) return null;
        const w = s.world, p = w.player, c = s.ctrl;
        c.updatePointer = () => {};
        document.querySelector('.overlay.levelup .choice')?.__pick?.();
        if (p.dead) return { dead: true };
        const ranged = window.__debug.mainSkill() && ['rapid_shot', 'pierce_arrow', 'spread_shot'].includes(window.__debug.mainSkill());
        const ms = w.monsters.filter((m) => !m.dead && m.def.id !== 'tomb_robber' && Math.hypot(m.x - p.x, m.y - p.y) < 14);
        const m = ms.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
        const g = s.loot.items.find((gi) => gi.drop.type === 'globe' && Math.hypot(gi.x - p.x, gi.y - p.y) < 6);
        const castAny = () => { for (let i = 0; i < 4; i++) if (run_slots()[i] && Math.random() < 0.08) c.castSlot(i); };
        function run_slots() { return window.__debug.slots?.() ?? []; }
        if (g && p.hp < p.maxHp * 0.6) { c.pointerDown = false; if (!p.path.length) c.moveTo(g); }
        else if (m) {
          const d = Math.hypot(m.x - p.x, m.y - p.y);
          c.pointerTile = { x: m.x, y: m.y };
          if (ranged) {
            if (d < 3.2) { c.pointerDown = false; const ax = p.x + (p.x - m.x) / d * 3, ay = p.y + (p.y - m.y) / d * 3; if (w.map.walkable(ax, ay)) c.moveTo({ x: ax, y: ay }); else { c.pointerDown = true; c.pressKind = "attack"; p.path = []; } }
            else if (d < 8) { c.pointerDown = true; c.pressKind = "attack"; p.path = []; castAny(); }
            else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.1) c.moveTo(m); }
          } else {
            if (d < 1.9) { c.pointerDown = true; c.pressKind = "attack"; p.path = []; castAny(); }
            else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.1) c.moveTo(m); }
          }
        } else {
          c.pointerDown = false;
          const far = w.monsters.find((x) => !x.dead && x.def.id !== 'tomb_robber');
          if (!p.path.length) c.moveTo(far ?? w.map.exit);
        }
        return { hp: p.hp, max: p.maxHp };
      });
      if (!st) { await sleep(200); continue; }
      if (st.dead) { dead = true; break; }
      minPct = Math.min(minPct, st.hp / st.max);
      await sleep(100);
    }
    const info = await page.evaluate(() => ({ kills: Number(document.querySelector('.hud-info')?.textContent.match(/처치 (\d+)/)?.[1] ?? 0), lv: document.querySelector('.xp-text')?.textContent.match(/Lv (\d+)/)?.[1], skills: window.__debug.slots?.() }));
    res[`d${depth}`] = { kills: info.kills - (k0 || 0), level: Number(info.lv), minHp: Math.round(minPct * 100), dead, skills: info.skills };
    if (dead) break;
  }
  res.errors = errs.length;
  rows.push(res);
  console.log(JSON.stringify(res));
  await page.close();
}
console.log('\n| 무기 | 주력 | 깊이1 처치 | 깊이1 Lv | 깊이1 최저 체력 | 깊이2 처치 | 깊이2 Lv | 깊이2 최저 체력 | 사망 |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.weapon} | ${r.main} | ${r.d1?.kills ?? '-'} | ${r.d1?.level ?? '-'} | ${r.d1?.minHp ?? '-'}% | ${r.d2?.kills ?? '-'} | ${r.d2?.level ?? '-'} | ${r.d2?.minHp ?? '-'}% | ${r.d1?.dead ? '깊이1' : r.d2?.dead ? '깊이2' : '없음'} |`);
await browser.close(); await server.close();
