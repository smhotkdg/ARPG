// v0.12.0 장비 발동 스킬: 적중·피격·처치·구르기·구급 상자 사용 시 확률 발동. 3지선다로 배우지 않은 스킬도 발동된다.
import { getSkill } from '../core/data';
import { skillParams } from '../core/skills';
import { rng } from '../core/rng';
import { dist, type Vec } from '../core/iso';
import type { ProcTrigger } from '../core/types';
import type { Monster } from './actors';
import type { World } from './World';
import { passiveOn, passiveParams } from './passives';
import type { SkillRunner } from './SkillRunner';

const ICD = 0.35;   // 같은 발동 스킬의 최소 간격 (초) — 연쇄 폭주 방지

export class ProcSystem {
  private last = new Map<string, number>();
  /** 검증용 */
  fired: Record<string, number> = {};
  constructor(private w: World, private runner: SkillRunner) {}

  trigger(kind: ProcTrigger, target: Monster | null = null) {
    const sp = this.w.specials; if (!sp) return;
    for (const pr of sp.procs) {
      if (pr.trigger !== kind) continue;
      const mul = passiveOn('trigger_habit') ? 1 + passiveParams('trigger_habit').procMul / 100 : 1;   // v0.16.0 방아쇠 습관
      if (!rng.chance(pr.chance * mul / 100)) continue;
      const t = this.w.time;
      if (t - (this.last.get(pr.skill) ?? -9) < ICD) continue;
      this.last.set(pr.skill, t);
      this.cast(pr.skill, target);
    }
  }

  /** 발동 스킬 시전 (기력·재사용 대기 없음) */
  cast(id: string, target: Monster | null) {
    const w = this.w; const p = w.player; const def = getSkill(id);
    const q = skillParams(id, {}, {});
    this.fired[id] = (this.fired[id] ?? 0) + 1;
    w.fx.floatingText(p.x, p.y, p.view.height + 26, `발동: ${def.name}`, def.color ?? '#ffe0a0', 13);
    const color = Number.parseInt((def.color ?? '#ffffff').slice(1), 16);
    const hit = (m: Monster, pct: number, c = def.color) => w.playerHit(m, pct / 100, { skill: true, fromProc: true, color: c, knockback: 0.2, hitstop: 20 });
    const at: Vec = target && !target.dead ? { x: target.x, y: target.y } : { x: p.x, y: p.y };
    switch (id) {
      case 'arrow_rain': case 'tremor': case 'explosive_arrow':
        this.runner.castActive(id, target, at); return;
      case 'proc_scarabs': {
        const ms = w.monsters.filter((m) => !m.dead && !m.breakable && dist(m, p) <= q.range).sort((a, b) => dist(a, p) - dist(b, p)).slice(0, q.count);
        for (const m of ms) {
          const d = Math.hypot(m.x - p.x, m.y - p.y) || 1;
          w.firePlayerProjectile({ from: p, dir: { x: (m.x - p.x) / d, y: (m.y - p.y) / d }, speed: 8, range: q.range, texture: 'spark', tint: color, scale: 1.4, onHit: (o) => hit(o, q.damage) });
        }
        return;
      }
      case 'proc_curse_chain': {
        let cur: Monster | null = target && !target.dead ? target : w.monsters.find((m) => !m.dead && !m.breakable && dist(m, p) < 5) ?? null;
        const done = new Set<number>(); let from: Vec = p;
        for (let k = 0; k < q.jumps && cur; k++) {
          done.add(cur.id);
          w.fx.beam(from.x, from.y, cur.x, cur.y, color, 4, 220);
          hit(cur, q.damage); cur.slowUntil = Math.max(cur.slowUntil, w.time + q.slow);
          from = cur;
          const c0: Monster = cur;
          cur = w.monsters.filter((m) => !m.dead && !m.breakable && !done.has(m.id) && dist(m, c0) < 4).sort((a, b) => dist(a, c0) - dist(b, c0))[0] ?? null;
        }
        return;
      }
      case 'proc_sandstorm': case 'proc_venom': {
        const c = id === 'proc_venom' ? at : { x: p.x, y: p.y };
        w.fx.ring(c.x, c.y, q.radius, color, 400, true);
        w.addField({ pts: [c], r: q.radius, dpsMul: (q.damage / 100) * 2, until: w.time + q.duration, tick: 0.5, color, status: id === 'proc_venom' ? 'poison' : undefined });
        for (let s = 0; s < q.duration; s += 0.5) w.schedule(s, () => { for (const m of w.monstersInRadius(c.x, c.y, q.radius)) if (!m.breakable) m.slowUntil = Math.max(m.slowUntil, w.time + 0.6); w.fx.dust(c.x + rng.range(-1, 1), c.y + rng.range(-1, 1), 2, 0.8); });
        return;
      }
      case 'proc_sun_flare': {
        w.fx.ring(p.x, p.y, q.radius, color, 380, true); w.fx.screenFlash(0xfff0a0, 0.1, 120);
        for (const m of w.monstersInRadius(p.x, p.y, q.radius)) if (!m.breakable) { hit(m, q.damage); m.stunUntil = Math.max(m.stunUntil, w.time + q.stun); }
        return;
      }
      case 'proc_frost_nova': {
        w.fx.ring(p.x, p.y, q.radius, color, 420, true);
        for (const m of w.monstersInRadius(p.x, p.y, q.radius)) if (!m.breakable) { w.playerHit(m, q.damage / 100, { skill: true, fromProc: true, color: '#9fd8ff', elemental: false }); if (!m.dead) w.freeze(m, q.freeze); }
        return;
      }
    }
  }
}
