// v0.15.0~ 전투·난이도 측정 봇: 무기 × 지하 층 × 시드로 한 층(필드 3 + 보스)을 끝까지 돌며 지표를 모은다
// 지표: 사망·최저 체력·체력 50% 이하 구간 수·보스 처치 시간·층 클리어 시간·레벨·주력 휘두름 대 액티브 사용 비율
// 판단은 게임 로직 단계마다(GameScene의 window.__botStep 훅) 하므로 컴퓨터 부하와 상관없이 같은 반응 속도로 논다.
// 사용: npm run build && node scripts/bot-combat.mjs --weapons kit,cleaver --depths 1,2 --seeds 1,2,3 [--port 4191] [--out docs/bot/x.json] [--parallel 3] [--limit 600] [--dist dist] [--verbose]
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
const PAR = Number(arg('parallel', 3));
const LIMIT = Number(arg('limit', 600));   // 게임 시간 상한(초)
const DIST = arg('dist', 'dist');
const SPEED = Number(arg('speed', 4));
const VERBOSE = process.argv.includes('--verbose');

const server = await preview({ preview: { port: PORT, strictPort: true }, build: { outDir: DIST }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** 페이지 안에서 로직 단계마다 도는 봇 */
function installBot() {
  const B = { black: new Set(), lx: 0, ly: 0, lt: 0, target: null, world: null, minHp: 1, below: false, below50: 0, bossStart: null, bossTime: null };
  window.__botStats = B;
  window.__botStep = (s) => {
    const w = s.world, p = w?.player, c = s.ctrl;
    if (!p || p.dead || s.leaving) return;
    if (B.world !== w) { B.world = w; B.black = new Set(); B.lt = w.time; B.lx = p.x; B.ly = p.y; B.target = null; }
    c.updatePointer = () => {};
    const r = p.hp / p.maxHp; B.minHp = Math.min(B.minHp, r);
    if (r < 0.5 && !B.below) { B.below50++; B.below = true; } else if (r >= 0.55) B.below = false;
    // 막힘 감지: 3초 동안 0.4타일도 못 움직였는데 휘두르는 중이 아니면 그 대상을 뺀다. 맵에서 170초가 지나면 출구로
    if (Math.hypot(p.x - B.lx, p.y - B.ly) > 0.4) { B.lx = p.x; B.ly = p.y; B.lt = w.time; }
    else if (w.time - B.lt > 3 && !p.swing && B.target) { B.black.add(B.target); B.lt = w.time; }
    const boss = w.monsters.find((x) => x.isBoss && !x.dead);
    if (boss?.aggro && B.bossStart === null) B.bossStart = { t: w.time };
    const rush = !s.isBossMap && w.time > 170;
    const reach = c.runner.mainReach() + 0.4;
    // 최소한의 회피: 보스 장판·돌진 예고, 곧 터질 자폭 스카라베가 가까우면 반대쪽으로 구르기
    const danger = w.monsters.find((x) => !x.dead && ((x.isBoss && (x.pattern === 'slam' || x.pattern === 'charge-wind') && Math.hypot(x.x - p.x, x.y - p.y) < 4) || ((x.patternData?.fuse ?? 0) > 0 && Math.hypot(x.x - p.x, x.y - p.y) < 2)));
    if (danger && w.time >= p.dashCd && !p.motion) {
      const dx = p.x - danger.x, dy = p.y - danger.y; const l = Math.hypot(dx, dy) || 1;
      c.pointerTile = { x: p.x + (dx / l) * 3 + (dy / l) * 1.5, y: p.y + (dy / l) * 3 - (dx / l) * 1.5 };
      c.dash(); return;
    }
    const ms = rush ? [] : w.monsters.filter((m) => !m.dead && !m.breakable && !B.black.has(m.id) && m.def.id !== 'tomb_robber' && Math.hypot(m.x - p.x, m.y - p.y) < 14);
    const m = ms.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const g = s.loot.items.find((gi) => gi.drop.type === 'globe' && Math.hypot(gi.x - p.x, gi.y - p.y) < 6);
    if (g && r < 0.5) { c.pointerDown = false; if (!p.path.length) c.moveTo(g); return; }
    if (m) {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      B.target = m.id;
      c.pointerTile = { x: m.x, y: m.y }; c.hovered = m;
      if (d < 5) for (let i = 0; i < 4; i++) { const id = window.__debug.slots()[i]; if (id && c.runner.canCast(id) === 'ok' && !c.slotLocked(i)) { c.castSlot(i); break; } }
      if (d < reach) { c.pointerDown = true; c.pressKind = 'attack'; p.path = []; }
      else { c.pointerDown = false; if (!p.path.length || Math.random() < 0.05) c.moveTo(m); }
    } else {
      c.pointerDown = false; c.hovered = null;
      const far = rush ? null : w.monsters.find((x) => !x.dead && !x.breakable && !B.black.has(x.id) && x.def.id !== 'tomb_robber');
      B.target = far?.id ?? null;
      // v0.17.0 출구·포탈은 밟아도 안 넘어가므로 가까이 가면 상호작용 (확인창은 바깥 루프가 고른다)
      const goal = s.isBossMap ? (far ?? s.portals?.[0] ?? w.map.exit) : (far ?? w.map.exit);
      if (!p.path.length) c.moveTo(goal);
      if (!far && Math.hypot(goal.x - p.x, goal.y - p.y) < 1.4) s.tryInteract();
    }
  };
}

async function runOne(weapon, depth, seed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://localhost:${PORT}/?notut&rawdt&simspeed=${SPEED}`, { timeout: 120000 });
  await page.evaluate(() => localStorage.clear()); await page.reload({ timeout: 120000 });
  await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'), null, { timeout: 120000 });
  await page.evaluate(() => window.__debug.depart());
  await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player, null, { timeout: 120000 });
  await page.evaluate(([seed, depth, base]) => {
    const d = window.__debug; d.reseed?.(seed * 7919 + depth);
    if (base) d.equipWeapon(base);
    d.setDepth(depth);
  }, [seed, depth, BASES[weapon]]);
  await sleep(500);
  await page.evaluate(installBot);
  const res = { weapon, depth, seed, dead: false, minHp: 1, below50: 0, bossTime: null, clearTime: null, level: 1, kills: 0, swings: 0, casts: 0, mapTimes: [], gameTime: 0, timeout: false, errors: 0 };
  let last = { t: 0, sw: 0, ca: 0 }; let acc = 0; let swAcc = 0, caAcc = 0; const t0 = Date.now(); let lastLog = Date.now();
  while (true) {
    if (Date.now() - t0 > LIMIT * 1000 * 6 + 60000) { res.timeout = true; res.realTimeout = true; break; }
    const st = await page.evaluate(() => {
      const g = window.__game; if (!g.scene.isActive('Game')) return { inactive: true };
      const s = g.scene.getScene('Game'); if (!s.world?.player || s.leaving) return { loading: true };
      document.querySelector('.overlay.levelup .choice')?.__pick?.();
      const gate = document.querySelector('.overlay.gate .gate-go');
      if (gate) { const ex = !!document.querySelector('.overlay.gate-extract'); gate.__pick?.(); if (ex) return { extracted: true, t: s.world.time }; }
      const w = s.world, p = w.player, B = window.__botStats;
      if (B.bossStart && !w.monsters.some((x) => x.isBoss && !x.dead) && B.bossTime === null) B.bossTime = w.time - B.bossStart.t;
      return { dead: p.dead, t: w.time, hp: p.hp, max: p.maxHp, swings: s.ctrl.swingCount, casts: s.ctrl.castCount, minHp: B.minHp, below50: B.below50, bossTime: B.bossTime,
        kills: document.querySelector('.hud-info')?.textContent ?? '', level: document.querySelector('.xp-text')?.textContent ?? '', map: s.hud.mapName };
    });
    if (st.inactive || st.loading) { await sleep(150); continue; }
    if (st.extracted) { res.clearTime = +(acc + st.t).toFixed(1); break; }
    // 맵이 바뀌면 (world.time이 0부터) 누적
    if (st.t + 0.5 < last.t) { res.mapTimes.push(+last.t.toFixed(1)); acc += last.t; swAcc += last.sw; caAcc += last.ca; }
    last = { t: st.t, sw: st.swings, ca: st.casts };
    res.minHp = st.minHp; res.below50 = st.below50; res.swings = swAcc + st.swings; res.casts = caAcc + st.casts;
    if (st.bossTime !== null) res.bossTime = +st.bossTime.toFixed(1);
    const km = /처치 (\d+)/.exec(st.kills); if (km) res.kills = +km[1];
    const lm = /Lv (\d+)/.exec(st.level); if (lm) res.level = +lm[1];
    if (st.dead) { res.dead = true; break; }
    if (acc + st.t > LIMIT) { res.timeout = true; break; }
    if (VERBOSE && Date.now() - lastLog > 20000) { lastLog = Date.now(); console.log(`  [${weapon} d${depth} s${seed}] ${st.map} t=${(acc + st.t).toFixed(0)} hp=${Math.round(st.hp)}/${st.max} ${st.kills} ${st.level}`); }
    await sleep(200);
  }
  res.gameTime = +(acc + last.t).toFixed(1);
  res.minHp = +(res.minHp * 100).toFixed(0);
  res.errors = errs.length;
  await ctx.close();
  return res;
}

function summarize(results) {
  const groups = {};
  for (const r of results) (groups[`${r.weapon}|${r.depth}`] ??= []).push(r);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const lines = ['| 무기 | 층 | 판 | 사망 | 최저 체력 | 50% 이하 구간 | 보스 처치(초) | 층 클리어(초) | 레벨 | 휘두름/액티브 |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const [k, rs] of Object.entries(groups).sort()) {
    const [w, d] = k.split('|');
    const boss = rs.filter((r) => r.bossTime !== null).map((r) => r.bossTime);
    const clear = rs.filter((r) => r.clearTime).map((r) => r.clearTime);
    const ratio = avg(rs.filter((r) => r.casts).map((r) => r.swings / r.casts));
    lines.push(`| ${w} | ${d} | ${rs.length} | ${rs.filter((r) => r.dead).length} | ${avg(rs.map((r) => r.minHp)).toFixed(0)}% | ${avg(rs.map((r) => r.below50)).toFixed(1)} | ${boss.length ? avg(boss).toFixed(0) : '-'} | ${clear.length ? avg(clear).toFixed(0) : '-'} | ${avg(rs.map((r) => r.level)).toFixed(1)} | ${Number.isNaN(ratio) ? '-' : ratio.toFixed(1)} |`);
  }
  return lines.join('\n');
}

const jobs = [];
for (const w of weapons) for (const d of depths) for (const s of seeds) jobs.push([w, d, s]);
const results = [];
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.min(PAR, jobs.length) }, async () => {
  while (queue.length) {
    const [w, d, s] = queue.shift();
    for (let attempt = 0; attempt < 2; attempt++) {
      try { const r = await runOne(w, d, s); results.push(r); console.log(JSON.stringify(r)); break; }
      catch (e) { console.log('ERR', w, d, s, String(e).slice(0, 160)); }
    }
  }
}));
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 1));
console.log(summarize(results));
await browser.close(); server.httpServer.close();
