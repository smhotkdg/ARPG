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
  let gold = 0, value = 0, items = 0, runes = 0, extra = 0;
  const kill = (cat: DropCategory) => {
    for (const d of rollDrops(rng, cat, { depth })) {
      if (d.type === 'gold') gold += d.amount;
      else if (d.type === 'item') { items++; value += itemValue(d.item); }
      else if (d.type === 'rune') { runes++; value += itemValue(d.item); }
      else if (d.type === 'crystal' as string) extra++;
    }
  };
  for (let map = 0; map < 3; map++) {
    const packs = rng.int(cfg.packs[0], cfg.packs[1]);
    for (let i = 0; i < packs; i++) {
      const id = rng.weighted(cfg.weights as Record<string, number>);
      const def = getMonster(id);
      const size = def.groupSize ? rng.int(def.groupSize[0], def.groupSize[1]) : rng.int(cfg.packSize[0], cfg.packSize[1]);
      const elite = id !== 'bat' && rng.chance(cfg.eliteChance);
      for (let k = 0; k < size; k++) if (rng.chance(CLEAR)) kill(k === 0 && elite ? 'elite' : def.drop);
    }
    if (rng.chance(cfg.goblinChance) && rng.chance(0.5)) kill('goblin');   // 고블린은 절반 정도만 잡는다고 가정
  }
  kill('boss');
  return { gold, value, items, runes, extra };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log(`runs=${RUNS} clear=${CLEAR}`);
console.log('depth | gold/run | item+rune value | items | runes');
for (const depth of [1, 2, 3]) {
  const rs = Array.from({ length: RUNS }, () => runOnce(depth));
  console.log(`${depth} | ${avg(rs.map((r) => r.gold)).toFixed(0)} | ${avg(rs.map((r) => r.value)).toFixed(0)} | ${avg(rs.map((r) => r.items)).toFixed(1)} | ${avg(rs.map((r) => r.runes)).toFixed(2)}`);
}
