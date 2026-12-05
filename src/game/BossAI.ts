// 보스 '저주받은 대제사장': 내려찍기 장판 · 미라 소환 · 돌진 3패턴 + 근접 공격
import { dist, tileToScreen } from '../core/iso';
import { rng } from '../core/rng';
import { playSfx } from '../audio/sfx';
import type { Monster } from './actors';
import type { World } from './World';

const PATTERNS = ['slam', 'summon', 'charge', 'sandpool'] as const;

export function updateBoss(w: World, m: Monster, dt: number, d: number, slowMul: number) {
  const b = m.def.boss!;
  const p = w.player;
  const enraged = m.hp < m.maxHp * 0.5;
  m.patternT -= dt;

  // 진행 중인 패턴
  if (m.pattern === 'charge-wind') {
    m.patternData.t -= dt;
    if (m.patternData.t <= 0) { m.pattern = 'charge-go'; playSfx('bossRoar'); w.fx.shake(0.004, 150); }
    return;
  }
  if (m.pattern === 'charge-go') {
    const pd = m.patternData;
    const step = b.charge.speed * dt;
    const moved = w.moveActor(m, pd.dx * step, pd.dy * step);
    pd.left -= step;
    if (!pd.hit && Math.hypot(p.x - m.x, p.y - m.y) < b.charge.width + m.radius) {
      pd.hit = 1;
      w.damagePlayer(rng.range(b.charge.damage[0], b.charge.damage[1]), 'phys', m);
      w.fx.shake(0.008, 160);
    }
    if (pd.left <= 0 || !moved) {
      m.pattern = null;
      clearTelegraph(m);
      w.fx.crack(m.x, m.y);
    }
    return;
  }
  if (m.pattern === 'slam' || m.pattern === 'summon') {
    m.patternData.t -= dt;
    if (m.patternData.t <= 0) m.pattern = null;
    return;
  }

  // 새 패턴 선택
  if (m.patternT <= 0 && d < 12) {
    m.patternT = b.patternCooldown * (enraged ? 0.65 : 1);
    let pick = rng.pick(PATTERNS);
    const summons = w.monsters.filter((o) => o.summonedBy === m && !o.dead).length;
    const maxSum = enraged ? b.summon.enragedMax ?? b.summon.max : b.summon.max;
    if (pick === 'summon' && summons >= maxSum) pick = 'slam';
    if (pick === 'sandpool' && !b.sandpool) pick = 'slam';
    if (pick === 'charge' && d < 2.5) pick = 'slam';
    startPattern(w, m, pick, enraged);
    return;
  }

  // 기본: 추격 + 근접 공격
  const reach = m.def.attackRange + m.radius + p.radius;
  if (m.windup > 0) {
    m.windup -= dt * slowMul;
    if (m.windup <= 0) {
      const sp = tileToScreen(p.x - m.x, p.y - m.y); const l = Math.hypot(sp.x, sp.y) || 1;
      m.view.attackLunge(sp.x / l, sp.y / l, 16, 120);
      if (dist(m, p) <= reach + 0.4) w.damagePlayer(rng.range(m.damage[0], m.damage[1]), 'phys', m);
      m.attackCd = m.attackCooldown;
    }
    return;
  }
  if (d <= reach && m.attackCd <= 0) { m.windup = 0.5; m.view.windup(500); return; }
  if (d > reach * 0.9) w.steerTowards(m, p, m.speed * slowMul * (enraged ? 1.25 : 1), dt);
}

const telegraphs = new WeakMap<Monster, () => void>();
function clearTelegraph(m: Monster) { telegraphs.get(m)?.(); telegraphs.delete(m); }

function startPattern(w: World, m: Monster, kind: typeof PATTERNS[number], enraged: boolean) {
  const b = m.def.boss!;
  const p = w.player;
  m.view.windup(400);
  if (kind === 'slam') {
    // 플레이어 위치에 순차 장판 (경고 후 폭발)
    const n = b.slam.count + (enraged ? 1 : 0);
    m.pattern = 'slam';
    m.patternData = { t: 0.35 * n + 0.4 };
    for (let i = 0; i < n; i++) {
      w.schedule(i * 0.35, () => {
        const tx = p.x + (i === 0 ? 0 : rng.range(-1.2, 1.2)), ty = p.y + (i === 0 ? 0 : rng.range(-1.2, 1.2));
        const off = w.fx.telegraphCircle(tx, ty, b.slam.radius, b.slam.telegraph * 1000, 0xff3030);
        w.schedule(b.slam.telegraph, () => {
          off();
          w.fx.ring(tx, ty, b.slam.radius, 0xffa060, 300, true);
          w.fx.crack(tx, ty);
          w.fx.shake(0.006, 120);
          playSfx('hit');
          if (!m.dead && Math.hypot(p.x - tx, p.y - ty) <= b.slam.radius) w.damagePlayer(rng.range(b.slam.damage[0], b.slam.damage[1]), 'phys', null);
        });
      });
    }
    m.view.attackLunge(0, 1, 18, 200);
  } else if (kind === 'sandpool') {
    // v0.16.0 모래 늪: 플레이어 주변에 늪 장판 → 예고 뒤 몇 초간 머무르면 피해 (1페이즈부터)
    const sp = b.sandpool!;
    m.pattern = 'slam'; m.patternData = { t: 0.6 };
    w.fx.floatingText(m.x, m.y, m.view.height + 10, '모래여, 삼켜라!', '#e0c080', 15);
    playSfx('skill_curse', { pitch: 0.7 });
    for (let i = 0; i < sp.count + (enraged ? 1 : 0); i++) {
      const tx = p.x + (i === 0 ? 0 : rng.range(-sp.spread, sp.spread)), ty = p.y + (i === 0 ? 0 : rng.range(-sp.spread, sp.spread));
      if (!w.map.walkable(tx, ty)) continue;
      const off = w.fx.telegraphCircle(tx, ty, sp.radius, sp.telegraph * 1000, 0xd8a040);
      w.schedule(sp.telegraph, () => {
        off();
        const pool = w.scene.add.image(0, 0, 'ring').setTint(0xc09040).setAlpha(0.55);
        const s = tileToScreen(tx, ty); pool.setPosition(s.x, s.y).setScale(sp.radius * 1.6, sp.radius * 0.8).setDepth(-3400);
        for (let k = 0; k < sp.duration / 0.5; k++) w.schedule(k * 0.5, () => {
          if (Math.random() < 0.5) w.fx.dust(tx + rng.range(-0.6, 0.6), ty + rng.range(-0.6, 0.6), 2, 0.6);
          if (!m.dead && Math.hypot(p.x - tx, p.y - ty) <= sp.radius) { w.damagePlayer(rng.range(sp.damage[0], sp.damage[1]), 'phys', null); p.slowUntil = Math.max(p.slowUntil, w.time + 0.6); }
        });
        w.schedule(sp.duration, () => pool.destroy());
      });
    }
  } else if (kind === 'summon') {
    m.pattern = 'summon';
    m.patternData = { t: 1.0 };
    playSfx('bossRoar');
    w.fx.ring(m.x, m.y, 3, 0x9a40ff, 600, true);
    w.fx.floatingText(m.x, m.y, m.view.height + 10, '일어나라, 내 종들이여!', '#c080ff', 16);
    const cnt = enraged ? b.summon.enragedCount ?? b.summon.count : b.summon.count;   // v0.16.0 격노 시 소환 수 증가
    for (let i = 0; i < cnt; i++) {
      const a = (i / cnt) * Math.PI * 2 + rng.range(0, 1);
      let at = { x: m.x + Math.cos(a) * 2.2, y: m.y + Math.sin(a) * 2.2 };
      if (!w.map.walkableR(at.x, at.y, 0.3)) at = { x: m.x, y: m.y };
      w.schedule(0.5, () => {
        if (m.dead) return;
        w.fx.ring(at.x, at.y, 0.9, 0x9a40ff, 400, true);
        const s = w.spawnMonster(b.summon.monster, at);
        s.summonedBy = m; s.aggro = true; s.aggroTime = w.time; s.xp = Math.round(s.xp * 0.5);
      });
    }
  } else {
    // 돌진: 경고선 → 직선 돌진
    const dx = p.x - m.x, dy = p.y - m.y; const l = Math.hypot(dx, dy) || 1;
    const nx = dx / l, ny = dy / l;
    const len = b.charge.distance;
    m.pattern = 'charge-wind';
    m.patternData = { t: b.charge.telegraph, dx: nx, dy: ny, left: len, hit: 0 };
    const off = w.fx.telegraphLine(m.x, m.y, m.x + nx * len, m.y + ny * len, b.charge.width * 2, 0xff3030);
    telegraphs.set(m, off);
    m.view.setFacing(tileToScreen(nx, ny).x);
  }
}
