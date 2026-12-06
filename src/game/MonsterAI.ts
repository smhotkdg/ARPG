// 몬스터 행동. behavior 타입별로 분기한다.
import { dist, tileToScreen } from '../core/iso';
import { lineWalkable } from '../core/pathfinding';
import { rng } from '../core/rng';
import { playSfx } from '../audio/sfx';
import type { Monster } from './actors';
import type { World } from './World';
import { updateBoss } from './BossAI';
import MONSTERS_JSON from '../data/monsters.json';
import { RC } from '../core/rightClick';
const MONSTER_AI = (MONSTERS_JSON as unknown as { ai: { surround: { startDist: number; arcPerMonster: number }; rangedBehind: number } }).ai;

export function updateMonster(w: World, m: Monster, dt: number) {
  if (m.breakable) return;   // 파괴 오브젝트: 행동 없음
  if (w.time < m.frozenUntil || w.time < m.stunUntil) return;
  const p = w.player;
  const slowMul = (w.time < m.slowUntil ? 0.55 : 1) * (m.def.cursed && w.time < m.litUntil ? 1 - RC.light.cursedSlowPct / 100 : 1);   // v0.18.0 랜턴 빛: 저주 계열 둔화
  m.attackCd -= dt * slowMul;
  const d = dist(m, p);

  if (!m.aggro) {
    if (d < m.def.aggroRange && lineWalkable(w.map, m, p, 0.1)) { m.aggro = true; m.aggroTime = w.time; }
    else { wander(w, m, dt); return; }
  }
  if (p.dead) { wander(w, m, dt); return; }

  // 도발: 원거리도 활을 내리고 달려든다 (근접 후려치기)
  if (w.time < m.tauntUntil && m.def.behavior === 'ranged') { taunted(w, m, dt, d, slowMul); return; }
  // v0.16.0 방패 미라: 방패 방향은 플레이어 쪽으로 천천히 돈다 (옆·뒤를 노릴 틈)
  if (m.def.frontBlock) turnShield(w, m, dt);
  switch (m.def.behavior) {
    case 'melee': case 'swarm': if (m.def.dash && jackalDash(w, m, dt, d, slowMul)) break; melee(w, m, dt, d, slowMul); break;
    case 'bomber': bomber(w, m, dt, d, slowMul); break;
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
    } else w.steerTowards(m, surroundPoint(w, m, reach), m.speed * slowMul, dt);
  }
}

/**
 * v0.16.0 둘러싸기: 가까운 근접 몬스터들이 플레이어 둘레의 서로 다른 각도로 다가간다 (한쪽으로 몰리지 않게).
 * 각 몬스터는 자기 id로 정한 자리(플레이어 기준 각도)를 갖고, 멀리 있을 땐 그냥 다가오다 3타일 안에서 자리로 벌어진다.
 */
function surroundPoint(w: World, m: Monster, reach: number) {
  const p = w.player; const AI = MONSTER_AI;
  const d = dist(m, p);
  if (d > AI.surround.startDist) return p;
  const near = w.monsters.filter((o) => !o.dead && !o.breakable && (o.def.behavior === 'melee' || o.def.behavior === 'bomber') && dist(o, p) < AI.surround.startDist + 1.5);
  const n = Math.max(1, near.length);
  const idx = Math.max(0, near.sort((a, b) => a.id - b.id).indexOf(m));
  // 플레이어 → 무리 중심 방향을 기준으로 고르게 펼친다
  const cx = near.reduce((s, o) => s + o.x, 0) / n - p.x, cy = near.reduce((s, o) => s + o.y, 0) / n - p.y;
  const base = Math.atan2(cy, cx);
  const spread = Math.min(Math.PI * 2, AI.surround.arcPerMonster * n);
  const a = base - spread / 2 + spread * ((idx + 0.5) / n);
  const r = Math.max(0.5, reach * 0.85);
  const goal = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
  return w.map.walkableR(goal.x, goal.y, m.radius) ? goal : p;
}

/** v0.16.0 모래 재칼: 짧은 돌진 (예비동작 → 빠르게 직선 돌진, 닿으면 피해) */
function jackalDash(w: World, m: Monster, dt: number, d: number, slowMul: number): boolean {
  const p = w.player; const c = m.def.dash!; const pd = m.patternData;
  if (pd.dashState === 1) {   // 예비동작
    pd.dashT -= dt * slowMul;
    if (pd.dashT <= 0) { pd.dashState = 2; pd.dashT = c.distance / c.speed; pd.dashHit = 0; playSfx('skill_dash', { vol: 0.5, pitch: 1.3 }); }
    return true;
  }
  if (pd.dashState === 2) {   // 돌진
    const step = c.speed * dt * slowMul;
    const moved = w.moveActor(m, pd.dashX * step, pd.dashY * step);
    pd.dashT -= dt;
    if (!pd.dashHit && dist(m, p) < m.radius + p.radius + 0.25) { pd.dashHit = 1; w.damagePlayer(rng.range(m.damage[0], m.damage[1]) * c.damageMul, 'phys', m); }
    if (Math.random() < 0.4) w.fx.dust(m.x, m.y, 1, 0.5);
    if (pd.dashT <= 0 || !moved) { pd.dashState = 0; pd.dashCd = w.time + c.cooldown; m.attackCd = Math.max(m.attackCd, 0.5); }
    return true;
  }
  if (d > c.minRange && d < c.maxRange && w.time >= (pd.dashCd ?? 0) && m.windup <= 0 && lineWalkable(w.map, m, p, 0.2)) {
    pd.dashState = 1; pd.dashT = c.telegraph;
    const dx = p.x - m.x, dy = p.y - m.y; const l = Math.hypot(dx, dy) || 1;
    pd.dashX = dx / l; pd.dashY = dy / l;
    faceTo(m, p.x, p.y);
    m.view.windup(c.telegraph * 1000);
    const off = w.fx.telegraphLine(m.x, m.y, m.x + pd.dashX * c.distance, m.y + pd.dashY * c.distance, 0.5, 0xffa040);
    w.schedule(c.telegraph, off);
    return true;
  }
  return false;
}

/** v0.16.0 방패 미라: 방패가 향한 방향(타일 각도)을 플레이어 쪽으로 turnRate°/초로 돌린다. 공격 중에는 방패가 내려간다 */
function turnShield(w: World, m: Monster, dt: number) {
  const p = w.player; const pd = m.patternData;
  const want = Math.atan2(p.y - m.y, p.x - m.x);
  if (pd.face === undefined) pd.face = want;
  let diff = want - pd.face; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
  const rate = (m.def.turnRate ?? 90) * Math.PI / 180 * dt * (w.time < m.slowUntil ? 0.5 : 1);
  pd.face += Math.max(-rate, Math.min(rate, diff));
}

/** v0.16.0 자폭 스카라베: 다가와 불붙은 채 잠깐 떨다가 터진다. 터지기 전에 깨면 안전 */
function bomber(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  const p = w.player; const b = m.def.bomb!; const pd = m.patternData;
  if (pd.fuse > 0) {
    pd.fuse -= dt;
    m.view.setAlpha(Math.sin(w.time * 40) > 0 ? 1 : 0.55);
    if (pd.fuse <= 0) {
      const x = m.x, y = m.y;
      w.fx.ring(x, y, b.radius, 0xff7020, 320, true); w.fx.ring(x, y, b.radius * 1.2, 0xffd080, 280);
      w.fx.sparks(x, y, 20, 0xffa040, 16, 1.4); w.fx.shake(0.005, 120);
      playSfx('skill_explode', { vol: 0.9 });
      if (dist({ x, y }, p) < b.radius + p.radius) w.damagePlayer(rng.range(m.damage[0], m.damage[1]) * b.damageMul, 'fire', null);
      for (const o of w.monstersInRadius(x, y, b.radius)) if (o !== m && !o.breakable) w.damageMonster(o, rng.range(m.damage[0], m.damage[1]) * b.damageMul * 0.5, { color: '#ff9a40', from: { x, y }, knockback: 0.4 });
      // 스스로 터진 것은 처치가 아니다 (경험치·드랍 없음)
      m.patternData.exploded = 1; m.dead = true; m.hp = 0; m.view.destroy();
    }
    return;
  }
  if (d <= b.trigger) {
    pd.fuse = b.fuse;
    const off = w.fx.telegraphCircle(m.x, m.y, b.radius, b.fuse * 1000, 0xff6020);
    w.schedule(b.fuse, off);
    playSfx('trap_warn', { pitch: 1.6 });
    return;
  }
  const t = w.time * 5 + m.id;
  w.steerTowards(m, { x: p.x + Math.cos(t) * 0.4, y: p.y + Math.sin(t) * 0.4 }, m.speed * slowMul, dt);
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
  // v0.16.0 근접 몬스터가 있으면 그 뒤(플레이어 반대편)에 선다
  const shield = w.monsters.find((o) => !o.dead && !o.breakable && o.def.behavior === 'melee' && dist(o, p) < 3.5 && dist(o, m) < 5);
  if (shield && d < def.attackRange + 1 && w.time >= m.retreatCdUntil) {
    const sx = shield.x - p.x, sy = shield.y - p.y; const sl = Math.hypot(sx, sy) || 1;
    const goal = { x: shield.x + (sx / sl) * MONSTER_AI.rangedBehind, y: shield.y + (sy / sl) * MONSTER_AI.rangedBehind };
    if (dist(m, goal) > 0.8 && w.map.walkableR(goal.x, goal.y, m.radius)) {
      w.steerTowards(m, goal, m.speed * 0.8 * slowMul, dt);
      if (m.attackCd <= 0 && los && d <= def.attackRange) startWindup(m, 'shot', 0.45);
      return;
    }
  }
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
