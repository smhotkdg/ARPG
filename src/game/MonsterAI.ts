// 몬스터 행동. behavior 타입별로 분기한다.
import { dist, tileToScreen } from '../core/iso';
import { lineWalkable } from '../core/pathfinding';
import { rng } from '../core/rng';
import { playSfx } from '../audio/sfx';
import type { Monster } from './actors';
import type { World } from './World';
import { updateBoss } from './BossAI';

export function updateMonster(w: World, m: Monster, dt: number) {
  if (m.breakable) return;   // 파괴 오브젝트: 행동 없음
  if (w.time < m.frozenUntil || w.time < m.stunUntil) return;
  const p = w.player;
  const slowMul = w.time < m.slowUntil ? 0.55 : 1;
  m.attackCd -= dt * slowMul;
  const d = dist(m, p);

  if (!m.aggro) {
    if (d < m.def.aggroRange && lineWalkable(w.map, m, p, 0.1)) { m.aggro = true; m.aggroTime = w.time; }
    else { wander(w, m, dt); return; }
  }
  if (p.dead) { wander(w, m, dt); return; }

  // 도발: 원거리도 활을 내리고 달려든다 (근접 후려치기)
  if (w.time < m.tauntUntil && m.def.behavior === 'ranged') { taunted(w, m, dt, d, slowMul); return; }
  switch (m.def.behavior) {
    case 'melee': case 'swarm': melee(w, m, dt, d, slowMul); break;
    case 'ranged': ranged(w, m, dt, d, slowMul); break;
    case 'flee': flee(w, m, dt, d); break;
    case 'boss': updateBoss(w, m, dt, d, slowMul); break;
  }
}

function faceTo(m: Monster, tx: number, ty: number) {
  m.view.setFacing(tileToScreen(tx - m.x, ty - m.y).x);
}

function wander(w: World, m: Monster, dt: number) {
  m.wanderT -= dt;
  if (m.wanderT <= 0) {
    m.wanderT = rng.range(1.5, 3.5);
    const a = rng.range(0, Math.PI * 2);
    m.wanderDir = rng.chance(0.5) ? { x: Math.cos(a), y: Math.sin(a) } : { x: 0, y: 0 };
  }
  const sp = m.speed * 0.3 * dt;
  if (m.wanderDir.x || m.wanderDir.y) w.moveActor(m, m.wanderDir.x * sp, m.wanderDir.y * sp);
}

/** 공격 준비(windup) 후 판정. 준비 중에 거리가 벌어지면 빗나간다. */
function melee(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  const p = w.player;
  const reach = m.def.attackRange + m.radius + p.radius;
  if (m.windup > 0) {
    m.windup -= dt * slowMul;
    if (m.windup <= 0) {
      const sp = tileToScreen(p.x - m.x, p.y - m.y); const l = Math.hypot(sp.x, sp.y) || 1;
      m.view.attackLunge(sp.x / l, sp.y / l, 12);
      if (dist(m, p) <= reach + 0.35) {
        w.damagePlayer(rng.range(m.damage[0], m.damage[1]), 'phys', m);
        if (m.fireDamage) w.damagePlayer(rng.range(m.fireDamage[0], m.fireDamage[1]), 'fire', null);
      }
      m.attackCd = m.attackCooldown;
    }
    return;
  }
  if (d <= reach && m.attackCd <= 0) {
    m.windup = m.def.behavior === 'swarm' ? 0.18 : 0.32;
    m.view.windup(m.windup * 1000);
    faceTo(m, p.x, p.y);
    return;
  }
  if (d > reach * 0.9) {
    if (m.def.behavior === 'swarm') {
      // 박쥐: 플레이어 주위를 흔들리며 접근
      const t = w.time * 4 + m.id;
      const ox = Math.cos(t) * 0.8, oy = Math.sin(t * 1.3) * 0.8;
      w.steerTowards(m, { x: p.x + ox, y: p.y + oy }, m.speed * slowMul, dt);
    } else w.steerTowards(m, p, m.speed * slowMul, dt);
  }
}

/**
 * 사수: 거리 유지하며 사격. 후퇴는 한 번에 retreatMaxTime까지만, 이후 retreatCooldown 동안 제자리 사격.
 * 플레이어가 panicRange 안이면 활로 후려친다. 피격 경직(staggerUntil)은 World.damageMonster가 건다.
 */
function ranged(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  const p = w.player; const def = m.def;
  if (w.time < m.staggerUntil) return;
  const keep = def.keepDistance ?? 4;
  const panic = def.panicRange ?? 0;
  if (m.windup > 0) {
    m.windup -= dt * slowMul;
    if (m.windup <= 0) {
      if (m.windupKind === 'bash') {
        const sp = tileToScreen(p.x - m.x, p.y - m.y); const l = Math.hypot(sp.x, sp.y) || 1;
        m.view.attackLunge(sp.x / l, sp.y / l, 10);
        if (dist(m, p) <= panic + 0.4) {
          const md = def.meleeDamage ?? [2, 4];
          const dmgMul = m.damage[0] / def.damage[0];   // 맵·깊이·정예 배율 유지
          w.damagePlayer(rng.range(md[0], md[1]) * dmgMul, 'phys', m);
        }
        playSfx('swing');
      } else {
        w.fireArrow(m, rng.range(m.damage[0], m.damage[1]), def.projectileSpeed ?? 8);
        playSfx('swing');
      }
      m.attackCd = m.attackCooldown;
    }
    return;
  }
  const los = lineWalkable(w.map, m, p, 0.1);
  const endRetreat = () => { if (m.retreatStart >= 0) { m.retreatStart = -1; m.retreatCdUntil = w.time + (def.retreatCooldown ?? 0); } };
  // 근접 당황: 후퇴 대신 활로 후려치기
  if (panic > 0 && d < panic) {
    endRetreat();
    faceTo(m, p.x, p.y);
    if (m.attackCd <= 0) startWindup(m, 'bash', def.meleeWindup ?? 0.35);
    return;
  }
  const maxT = def.retreatMaxTime ?? Infinity;
  if (d < keep - 1.2 && w.time >= m.retreatCdUntil) {
    if (m.retreatStart < 0) m.retreatStart = w.time;
    if (w.time - m.retreatStart <= maxT) {
      const dx = (m.x - p.x) / d, dy = (m.y - p.y) / d;
      const sp = m.speed * (def.retreatSpeedMul ?? 0.8) * slowMul * dt;
      if (!w.moveActor(m, dx * sp, dy * sp) && m.attackCd <= 0 && los) { endRetreat(); startWindup(m, 'shot', 0.45); }
      faceTo(m, p.x, p.y);
      return;
    }
  }
  endRetreat();
  if (d <= def.attackRange && los) {
    if (m.attackCd <= 0) startWindup(m, 'shot', 0.45);
    faceTo(m, p.x, p.y);
  } else {
    w.steerTowards(m, p, m.speed * slowMul, dt);
  }
}
function taunted(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  const p = w.player; const reach = (m.def.panicRange ?? 1.2);
  if (m.windup > 0) { ranged(w, m, dt, d, slowMul); return; }
  if (d <= reach) { faceTo(m, p.x, p.y); if (m.attackCd <= 0) startWindup(m, 'bash', m.def.meleeWindup ?? 0.35); return; }
  w.steerTowards(m, p, m.speed * slowMul, dt);
}
function startWindup(m: Monster, kind: 'shot' | 'bash', t: number) {
  m.windupKind = kind;
  m.windup = t;
  m.view.windup(t * 1000);
}

/** 도굴꾼: 플레이어를 피해 도망치다 일정 시간 후 사라진다 */
function flee(w: World, m: Monster, dt: number, d: number) {
  const p = w.player;
  const despawn = m.def.despawnAfter ?? 15;
  if (w.time - m.aggroTime > despawn) {
    w.fx.ring(m.x, m.y, 1.2, 0xffd84a, 500, true);
    w.fx.floatingText(m.x, m.y, m.view.height, '사라졌다!', '#ffd84a');
    playSfx('portal');
    m.dead = true;
    m.view.destroy();
    return;
  }
  if (d > 9) return;
  // 8방향 중 플레이어와 가장 멀어지는 이동 가능 방향
  let best = { x: 0, y: 0 }, bestScore = -Infinity;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const nx = m.x + dx * 1.2, ny = m.y + dy * 1.2;
    if (!w.map.walkableR(nx, ny, m.radius)) continue;
    const far = m.x + dx * 3, fy = m.y + dy * 3;
    const open = w.map.walkable(far, fy) ? 1.5 : 0;
    const score = Math.hypot(nx - p.x, ny - p.y) + open + rng.range(0, 0.3);
    if (score > bestScore) { bestScore = score; best = { x: dx, y: dy }; }
  }
  const sp = m.speed * dt;
  w.moveActor(m, best.x * sp, best.y * sp);
  m.view.setFacing(tileToScreen(best.x, best.y).x);
}
