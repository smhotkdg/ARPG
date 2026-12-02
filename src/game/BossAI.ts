// 보스 AI (M4에서 패턴 구현)
import type { Monster } from './actors';
import type { World } from './World';
export function updateBoss(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  w.steerTowards(m, w.player, m.speed * slowMul, dt);
}
