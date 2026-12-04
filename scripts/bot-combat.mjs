// v0.15.0~ 전투·난이도 측정 봇: 무기 × 지하 층 × 시드로 한 층(필드 3 + 보스)을 끝까지 돌며 지표를 모은다
// 지표: 사망·최저 체력·체력 50% 이하 구간 수·보스 처치 시간·층 클리어 시간·레벨·주력 휘두름 대 액티브 사용 비율
// 사용: npm run build && node scripts/bot-combat.mjs --weapons machete,cleaver --depths 1,2 --seeds 1,2,3 [--port 4191] [--out docs/bot/x.json] [--parallel 4] [--limit 600]
// 오래된 빌드(측정 전 비교)는 ?simspeed·?rawdt가 없으면 실제 시간으로 돈다(느림).
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASES = { machete: 'rusty_machete', cleaver: 'rusty_cleaver', pickaxe: 'hand_pick', harpoon: 'crowbar', firearm: 'six_shooter', kit: null };
const weapons = arg('weapons', 'kit').split(',');
const depths = arg('depths', '1').split(',').map(Number);
const seeds = arg('seeds', '1,2,3').split(',').map(Number);
const PORT = Number(arg('port', 4191));
const OUT = arg('out', 'docs/bot/bot-combat.json');
const PAR = Number(arg('parallel', 4));
const LIMIT = Number(arg('limit', 600));   // 게임 시간 상한(초)
const DIST = arg('dist', 'dist');
const SPEED = Number(arg('speed', 4));

const server = await preview({ preview: { port: PORT, strictPort: true }, build: { outDir: DIST }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function runOne(weapon, depth, seed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://localhost:${PORT}/?notut&rawdt&simspeed=${SPEED}`);
  await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 30000 });
  await page.evaluate((seed) => { window.__debug.depart(); }, seed);
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 30000 });
  await page.evaluate(([seed, depth, base]) => {
    const d = window.__debug; d.reseed?.(seed * 7919 + depth);
    if (base) d.equipWeapon(base);
    if (depth > 1) d.setDepth(depth); else d.setDepth(1);
  }, [seed, depth, BASES[weapon]]);
  await sleep(500);
  const res = { weapon, depth, seed, dead: false, minHp: 1, below50: 0, bossTime: null, clearTime: null, level: 1, kills: 0, swings: 0, casts: 0, mapTimes: [], gameTime: 0, timeout: false, errors: 0 };
  let last = { mapIndex: -1, t: 0, sw: 0, ca: 0 }; let acc = 0; let swAcc = 0, caAcc = 0; let below = false; let bossStart = null; const t0 = Date.now();
  while (true) {
    if (Date.now() - t0 > LIMIT * 1000 * 6 + 60000) { res.timeout = true; res.realTimeout = true; break; }
    const st = await page.evaluate(() => {
      const g = window.__game; if (!g.scene.isActive('Game')) return { inactive: true, result: g.scene.isActive('Result') };
      const s = g.scene.getScene('Game'); if (!s.world?.player || s.leaving) return { loading: true };
      const w = s.world, p = w.player, c = s.ctrl;
      c.updatePointer = () => {};
      document.querySelector('.overlay.levelup .choice')?.__pick?.();
      const rs = document.querySelector('.overlay.return-stone .choice'); if (rs) { rs.__pick?.(); return { extracted: true }; }
      const run = window.__debug.depth ? { depth: window.__debug.depth() } : {};
      if (p.dead) return { dead: true, t: w.time };
      const ms = w.monsters.filter((m) => !m.dead && !m.breakable && m.def.id !== 'tomb_robber' && Math.hypot(m.x - p.x, m.y - p.y) < 14);
      const m = ms.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      const g2 = s.loot.items.find((gi) => gi.drop.type === 'globe' && Math.hypot(gi.x - p.x, gi.y - p.y) < 6);
      const reach = c.runner.mainReach() + 0.4;
      if (g2 && p.hp < p.maxHp * 0.5) { c.pointerDown = false; if (!p.path.length) c.moveTo(g2); }
      else if (m) {
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        c.pointerTile = { x: m.x, y: m.y }; c.hovered = m;
        // 액티브: 쓸 수 있으면 사용 (대상이 가까울 때)
        if (d < 5) for (let i = 0; i < 4; i++) { const id = window.__debug.slots()[i]; if (id && c.runner.canCast(id) === 'ok' && !c.slotLocked(i)) { c.castSlot(i); break; } }
        if (d < reach) { c.pointerDown = true; c.pressKind = 'attack'; p.path = []; }
        else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.15) c.moveTo(m); }
      } else {
        c.pointerDown = false; c.hovered = null;
        const far = w.monsters.find((x) => !x.dead && !x.breakable && x.def.id !== 'tomb_robber');
        const goal = s.isBossMap ? (far ?? s.exitPortal ?? w.map.exit) : (far ?? w.map.exit);
        if (!p.path.length) c.moveTo(goal);
      }
      const boss = w.monsters.find((x) => x.isBoss);
      return { t: w.time, mapIndex: window.__debug.mapInfo ? s.constructor.name && (window.__game.scene.getScene('Game').isBossMap ? 3 : -1) : 0, boss: s.isBossMap, bossAggro: !!boss?.aggro, bossDead: s.isBossMap && !boss, hp: p.hp, max: p.maxHp, swings: c.swingCount, casts: c.castCount, kills: document.querySelector('.hud-info')?.textContent ?? '', level: document.querySelector('.xp-text')?.textContent ?? '', map: s.hud.mapName };
    });
    if (st.inactive || st.loading) { await sleep(150); if (st.inactive && st.result) break; continue; }
    if (st.extracted) { res.clearTime = acc + last.t; break; }
    if (st.dead) { res.dead = true; res.gameTime = acc + st.t; break; }
    // 맵이 바뀌면 (world.time이 다시 0부터) 누적
    if (st.t + 0.5 < last.t) { res.mapTimes.push(+last.t.toFixed(1)); acc += last.t; swAcc += last.sw; caAcc += last.ca; last.sw = 0; last.ca = 0; }
    last.t = st.t; last.sw = st.swings; last.ca = st.casts;
    const r = st.hp / st.max; res.minHp = Math.min(res.minHp, r);
    if (r < 0.5 && !below) { res.below50++; below = true; } else if (r >= 0.55) below = false;
    if (st.boss && st.bossAggro && bossStart === null) bossStart = acc + st.t;
    if (st.bossDead && bossStart !== null && res.bossTime === null) res.bossTime = +(acc + st.t - bossStart).toFixed(1);
    res.swings = swAcc + st.swings; res.casts = caAcc + st.casts;
    const km = /처치 (\d+)/.exec(st.kills); if (km) res.kills = +km[1];
    const lm = /Lv (\d+)/.exec(st.level); if (lm) res.level = +lm[1];
    if (acc + st.t > LIMIT) { res.timeout = true; break; }
    await sleep(120);
  }
  res.gameTime = +(res.gameTime || acc + last.t).toFixed(1);
  res.minHp = +(res.minHp * 100).toFixed(0);
  res.errors = errs.length;
  await ctx.close();
  return res;
}

const jobs = [];
for (const w of weapons) for (const d of depths) for (const s of seeds) jobs.push([w, d, s]);
const results = [];
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.min(PAR, jobs.length) }, async () => {
  while (queue.length) {
    const [w, d, s] = queue.shift();
    try { const r = await runOne(w, d, s); results.push(r); console.log(JSON.stringify(r)); }
    catch (e) { console.log('ERR', w, d, s, String(e).slice(0, 200)); }
  }
}));
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 1));
// 요약 표
const groups = {};
for (const r of results) (groups[`${r.weapon}|${r.depth}`] ??= []).push(r);
console.log('\n| 무기 | 층 | 판 | 사망 | 최저 체력 | 50% 이하 구간 | 보스 처치(초) | 클리어(초) | 레벨 | 휘두름/액티브 |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
const avg = (a) => a.length ? (a.reduce((x, y) => x + y, 0) / a.length) : NaN;
for (const [k, rs] of Object.entries(groups)) {
  const [w, d] = k.split('|');
  const boss = rs.filter((r) => r.bossTime !== null).map((r) => r.bossTime);
  const clear = rs.filter((r) => r.clearTime).map((r) => r.clearTime);
  const ratio = avg(rs.map((r) => r.casts ? r.swings / r.casts : r.swings));
  console.log(`| ${w} | ${d} | ${rs.length} | ${rs.filter((r) => r.dead).length} | ${avg(rs.map((r) => r.minHp)).toFixed(0)}% | ${avg(rs.map((r) => r.below50)).toFixed(1)} | ${boss.length ? avg(boss).toFixed(0) : '-'} | ${clear.length ? avg(clear).toFixed(0) : '-'} | ${avg(rs.map((r) => r.level)).toFixed(1)} | ${ratio.toFixed(1)} |`);
}
await browser.close(); server.httpServer.close();
