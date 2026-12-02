// 맵에 몬스터 무리 배치 (monsters.json의 spawns 설정 사용)
import { getMonster, SPAWNS } from '../core/data';
import type { Room } from '../core/mapgen';
import { rng } from '../core/rng';
import type { World } from './World';

function randomIn(w: World, room: Room) {
  for (let i = 0; i < 20; i++) {
    const p = { x: rng.int(room.x + 1, room.x + room.w - 2), y: rng.int(room.y + 1, room.y + room.h - 2) };
    if (w.map.isFloor(p.x, p.y)) return p;
  }
  return null;
}

export function populateField(w: World) {
  const cfg = SPAWNS.field;
  const rooms = w.map.rooms.slice(1); // 시작 방 제외
  const packs = rng.int(cfg.packs[0], cfg.packs[1]);
  for (let i = 0; i < packs; i++) {
    const room = rooms[i % rooms.length];
    const center = randomIn(w, room);
    if (!center) continue;
    const id = rng.weighted(cfg.weights as Record<string, number>);
    const def = getMonster(id);
    const size = def.groupSize ? rng.int(def.groupSize[0], def.groupSize[1]) : rng.int(cfg.packSize[0], cfg.packSize[1]);
    const eliteIdx = id !== 'scarab_swarm' && rng.chance(cfg.eliteChance) ? 0 : -1;
    const prefix = eliteIdx >= 0 ? w.randomElitePrefix() : null;
    for (let k = 0; k < size; k++) {
      const at = { x: center.x + rng.range(-1.5, 1.5), y: center.y + rng.range(-1.5, 1.5) };
      if (!w.map.walkableR(at.x, at.y, 0.3)) { at.x = center.x; at.y = center.y; }
      w.spawnMonster(id, at, { elite: k === eliteIdx ? prefix : null });
    }
  }
  if (rng.chance(cfg.goblinChance)) {
    const room = rng.pick(rooms.slice(1));
    const at = room && randomIn(w, room);
    if (at) w.spawnMonster('tomb_robber', at);
  }
}
