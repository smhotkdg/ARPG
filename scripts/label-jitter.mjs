// 바닥 라벨 떨림 재현: 한 지점에 일반·마법 아이템 8개 → 커서를 그 위에서 천천히 원을 그리며 3초 이동 →
// 라벨 위치·표시 상태가 바뀐 횟수를 50ms마다 기록. 영상은 docs/videos/label-jitter-<태그>.webm
// 사용: npm run build && node scripts/label-jitter.mjs <태그(before|after)>
import { chromium } from 'playwright';
import { preview } from 'vite';
import { renameSync, existsSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const TAG = process.argv[2] ?? 'after';
const server = await preview({ preview: { port: 4191, strictPort: true }, logLevel: 'warn' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: 'docs/videos/_tmp', size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
const ev = (fn, a) => page.evaluate(fn, a);
await page.goto('http://localhost:4191/?notut'); await ev(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.__game?.scene?.isActive?.('Town'));
await ev(() => window.__debug.depart());
await page.waitForFunction(() => window.__game.scene.isActive('Game') && window.__game.scene.getScene('Game').world?.player);
await sleep(1500);
await ev(() => { const d = window.__debug; d.clearMonsters(); d.invuln(); d.gotoOpen(4); });
await sleep(600);
await ev(() => { const s = window.__game.scene.getScene('Game'); const p = s.world.player; for (let i = 0; i < 8; i++) window.__debug.dropAt(2.2 + (i % 3) * 0.12, 0.2 + Math.floor(i / 3) * 0.12, i % 2 ? 'magic' : 'normal'); void s; void p; });
await sleep(1200);
// 카메라가 커서 쪽으로 끌리는 것(시야 앞당김)을 수렴시키며 더미 중심(첫 아이템 스프라이트)을 겨눈다
const aim = () => ev(() => { const s = window.__game.scene.getScene('Game'); const g = s.loot.items[0]; return window.__debug.worldToClient(g.sprite.x, g.sprite.y); });
let center = await aim();
for (let k = 0; k < 6; k++) { await page.mouse.move(center.x, center.y); await sleep(300); center = await aim(); }
const snap = () => ev(() => window.__game.scene.getScene('Game').loot.items.map((g) => `${g.id}:${g.label.visible ? 1 : 0}:${Math.round(g.label.x)},${Math.round(g.label.y)}`).join('|'));
let prev = await snap(); let changes = 0; let samples = 0; const changedFrames = [];
const t0 = Date.now();
while (Date.now() - t0 < 3000) {
  const a = ((Date.now() - t0) / 3000) * Math.PI * 2;
  await page.mouse.move(center.x + Math.cos(a) * 22, center.y + Math.sin(a) * 14);
  await sleep(50);
  const cur = await snap(); samples++;
  if (cur !== prev) { changes++; changedFrames.push(samples); }
  prev = cur;
}
const visible = await ev(() => window.__game.scene.getScene('Game').loot.items.filter((g) => g.label.visible).length);
console.log(JSON.stringify({ tag: TAG, samples, changes, changedFrames: changedFrames.slice(0, 20), visibleAtEnd: visible }));
await sleep(300);
const v = page.video(); await page.close(); await ctx.close();
const path = await v.path();
const out = `docs/videos/label-jitter-${TAG}.webm`;
if (existsSync(out)) rmSync(out);
renameSync(path, out);
rmSync('docs/videos/_tmp', { recursive: true, force: true });
await browser.close(); await server.close();
