// 경제 시뮬레이션: 깊이별 1회 탈출(필드 3개 전부 정리 + 보스) 평균 골드·드랍 가치.
// 사용: npx vite-node scripts/econ-sim.ts [runs=2000] [clearRatio=0.85]
import { Rng } from '../src/core/rng';
import { getMonster, SPAWNS } from '../src/core/data';
import { itemValue, rollDrops } from '../src/core/items';
import type { DropCategory } from '../src/core/types';

const RUNS = Number(process.argv[2] ?? 2000);
const CLEAR = Number(process.argv[3] ?? 0.85);   // 필드 몬스터 중 실제로 잡는 비율 (봇 측정 기준)
const rng = new Rng(2024);
const cfg = SPAWNS.field;

function runOnce(depth: number) {
  let gold = 0, value = 0, items = 0, runes = 0, extra = 0, chests = 0;
  const kill = (cat: DropCategory) => {
    for (const d of rollDrops(rng, cat, { depth })) {
      if (d.type === 'gold') gold += d.amount;
      else if (d.type === 'item') { items++; value += itemValue(d.item); }
      else if (d.type === 'rune') { runes++; value += itemValue(d.item); }
      else if (d.type === 'crystal') extra += d.amount;
      else if (d.type === 'consumable' && d.item.cid === 'sealed_chest') chests++;
    }
  };
  for (let map = 0; map < 3; map++) {
    const packs = rng.int(cfg.packs[0], cfg.packs[1]);
    for (let i = 0; i < packs; i++) {
      const id = rng.weighted(cfg.weights as Record<string, number>);
      const def = getMonster(id);
      const size = def.groupSize ? rng.int(def.groupSize[0], def.groupSize[1]) : rng.int(cfg.packSize[0], cfg.packSize[1]);
      const elite = id !== 'scarab_swarm' && rng.chance(cfg.eliteChance);
      for (let k = 0; k < size; k++) if (rng.chance(CLEAR)) kill(k === 0 && elite ? 'elite' : def.drop);
    }
    if (rng.chance(cfg.goblinChance) && rng.chance(0.5)) kill('goblin');   // 고블린은 절반 정도만 잡는다고 가정
  }
  kill('boss');
  return { gold, value, items, runes, extra, chests };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log(`runs=${RUNS} clear=${CLEAR}`);
console.log('depth | gold/run | item+rune value | items | runes | crystals | chests');
const per: Record<number, { gold: number; crystals: number }> = {};
for (const depth of [1, 2, 3]) {
  const rs = Array.from({ length: RUNS }, () => runOnce(depth));
  per[depth] = { gold: avg(rs.map((r) => r.gold)), crystals: avg(rs.map((r) => r.extra)) };
  console.log(`${depth} | ${per[depth].gold.toFixed(0)} | ${avg(rs.map((r) => r.value)).toFixed(0)} | ${avg(rs.map((r) => r.items)).toFixed(1)} | ${avg(rs.map((r) => r.runes)).toFixed(2)} | ${per[depth].crystals.toFixed(2)} | ${avg(rs.map((r) => r.chests)).toFixed(2)}`);
}
// 탈출 1회 = 깊이 1부터 그 깊이까지 누적 (보스마다 계속 진행)
const cum = (d: number) => ({ gold: [1, 2, 3].filter((x) => x <= d).reduce((s, x) => s + per[x].gold, 0), crystals: [1, 2, 3].filter((x) => x <= d).reduce((s, x) => s + per[x].crystals, 0) });
console.log('\n탈출 깊이 | 누적 골드 | 누적 결정');
for (const d of [1, 2, 3]) console.log(`${d} | ${cum(d).gold.toFixed(0)} | ${cum(d).crystals.toFixed(2)}`);
// 시설 비용 대비 필요한 탈출 횟수 (깊이 2 탈출 기준, 골드·결정 중 더 오래 걸리는 쪽)
import facilitiesJson from '../src/data/facilities.json';
const c2 = cum(2);
console.log('\n시설 | 1단계 탈출 횟수 | 1~3단계 누적 탈출 횟수 (깊이 2 탈출 기준)');
for (const [id, f] of Object.entries(facilitiesJson.facilities)) {
  const need = (g: number, c: number) => Math.max(g / c2.gold, c / Math.max(0.01, c2.crystals));
  const l1 = need(f.costs[0].gold, f.costs[0].crystals);
  const all = need(f.costs.reduce((s, x) => s + x.gold, 0), f.costs.reduce((s, x) => s + x.crystals, 0));
  console.log(`${id} | ${l1.toFixed(1)} | ${all.toFixed(1)}`);
}
