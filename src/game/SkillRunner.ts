// 스킬 실행: 주력 스킬(모양 엔진) + 액티브 18종 + 변형 카드(mod) 공통 처리.
// 수치는 skills.json / skillCards.json, 계산은 core/skills.ts. 이 파일은 "보이는 것과 맞는 것"만 담당한다.
import Phaser from 'phaser';
import { dist, tileToScreen, type Vec } from '../core/iso';
import { getSkill, MAIN_COMBO } from '../core/data';
import { getMod, skillMods, skillParams } from '../core/skills';
import { mainSkillOf } from '../core/weapons';
import { rng } from '../core/rng';
import type { Effect, SkillDef } from '../core/types';
import { depthOf as depthOfTile } from '../core/iso';
import { playSfx, weaponSounds } from '../audio/sfx';
import { weaponTypeOf } from '../core/weapons';
import COMBAT from '../data/combat.json';
import type { Monster, PlayerProjectile, Projectile } from './actors';
import { BURN_COLOR, POISON_COLOR, type HitOptions, type World } from './World';
import type { PlayerController } from './PlayerController';
import { run } from './RunState';
import { passiveMod, passiveOn, passiveParams } from './passives';

type Prm = Record<string, number>;
const DEG = Math.PI / 180;

export class SkillRunner {
  constructor(private w: World, private ctrl: PlayerController, private scene: Phaser.Scene) {
    w.on('blocked', (src: Monster | null) => this.onBlocked(src));
    w.on('arrowBlocked', (pr: Projectile) => this.onArrowBlocked(pr));
  }
  private get p() { return this.w.player; }

  params(id: string): Prm { return skillParams(id, run.cards, this.p.equipCards); }
  /** 변형 효과: 레벨업 카드 + 장비가 부여한 카드 (v0.12.0 유니크 변형 부여) */
  mod(id: string, m: string) { return getMod(id, { ...run.cards, ...this.p.equipCards }, m); }
  mainId() { return mainSkillOf(run.equipment); }

  // ================= 비용 · 충전 =================
  maxCharges(id: string) { return this.mod(id, 'charges')?.charges ?? 1; }
  charges(id: string) {
    const p = this.p; const w = this.w; const max = this.maxCharges(id);
    if (p.charges[id] === undefined) p.charges[id] = max;
    while (p.charges[id] < max && w.time >= (p.skillCd[id] ?? 0)) {
      p.charges[id]++;
      if (p.charges[id] < max) p.skillCd[id] = w.time + this.cooldown(id);
    }
    return p.charges[id];
  }
  cooldown(id: string) { return (getSkill(id).cooldown ?? 0) * (1 - this.p.stats.cooldownReduction / 100); }
  canCast(id: string): 'ok' | 'cd' | 'mana' {
    if (this.charges(id) <= 0) return 'cd';
    if ((getSkill(id).mana ?? 0) > this.p.mana) return 'mana';
    return 'ok';
  }
  /** 기력·충전 소모. 정신 집중 패시브: 일부 환급 + 다른 스킬 대기 감소 */
  pay(id: string) {
    const p = this.p; const w = this.w; const def = getSkill(id);
    const cost = def.mana ?? 0;
    p.mana -= cost;
    const full = this.charges(id) >= this.maxCharges(id);
    p.charges[id]--;
    if (def.cooldown && (full || w.time >= (p.skillCd[id] ?? 0))) p.skillCd[id] = w.time + this.cooldown(id);
    if (passiveOn('mana_flow')) {
      p.mana = Math.min(p.stats.maxMana, p.mana + cost * passiveParams('mana_flow').refundPct / 100);
      const fc = passiveMod('mana_flow', 'flowCdr');
      if (fc) for (const k of Object.keys(p.skillCd)) if (k !== id) p.skillCd[k] -= fc.seconds;
    }
  }

  // ================= 공통 타격 + 변형 카드 =================
  /** 스킬 타격: 피해 계산은 World.playerHit, 여기서는 스킬별 보너스와 변형(mod)을 처리 */
  hit(m: Monster, id: string, pct: number, o: HitOptions = {}): boolean {
    if (m.dead) return false;
    const def = getSkill(id);
    const main = def.kind === 'main';
    let bonus = o.bonusPct ?? 0; let critBonus = o.critBonus ?? 0; let knockback = o.knockback;
    const lh = this.mod(id, 'lowHpBonus');
    if (lh && m.hp / m.maxHp * 100 <= lh.threshold) bonus += lh.bonus;
    critBonus += this.mod(id, 'critBonus')?.crit ?? 0;
    const pb = this.mod(id, 'pointBlank');
    if (pb && dist(this.p, m) <= pb.range) { bonus += pb.bonus; knockback = Math.max(knockback ?? 0, pb.knockback); }
    const hadBleed = m.bleeds.length > 0;
    const killed = this.w.playerHit(m, pct / 100, { ...o, skillId: id, main, skill: !main, ranged: o.ranged ?? def.tag === 'ranged', bonusPct: bonus, critBonus, knockback });
    this.applyMods(id, m, killed, hadBleed);
    return killed;
  }
  /** 적중 시 공통 변형: 끌어당김·출혈·화상·기절·둔화·취약·처치 시 폭발 */
  private applyMods(id: string, m: Monster, killed: boolean, hadBleed: boolean) {
    const w = this.w; const p = this.p;
    for (const { mod, params: q } of skillMods(id, run.cards)) {
      if (mod === 'explodeOnKill') {
        if (killed && (!q.needBleed || hadBleed)) { const x = m.x, y = m.y; w.schedule(0.05, () => this.explosion(x, y, q.radius, id, q.damage, 0xff4040)); }
        continue;
      }
      if (killed || m.dead) continue;
      if (mod === 'pull' && !m.isBoss) {
        const dx = p.x - m.x, dy = p.y - m.y; const d = Math.hypot(dx, dy) || 1;
        const k = Math.max(0, d - 1.0) * (q.pull ?? 0.6) * 9;
        m.knockVx = (dx / d) * k; m.knockVy = (dy / d) * k; m.knockT = 0.14;
      } else if (mod === 'bleed') w.applyBleed(m, w.rollPlayerDamage((q.bleed ?? 30) / 100), q.duration ?? 3);
      else if (mod === 'burn') { m.bleeds.push({ dps: w.rollPlayerDamage((q.burn ?? 30) / 100), until: w.time + (q.duration ?? 3), color: '#ff9040' }); w.applyBurn(m, q.duration ?? 3); }
      else if (mod === 'poison') { m.bleeds.push({ dps: w.rollPlayerDamage((q.poison ?? 25) / 100), until: w.time + (q.duration ?? 4), color: '#b8e060' }); w.applyPoison(m, q.duration ?? 4); }
      else if (mod === 'stun') { this.stun(m, q.stun ?? 0.5); if (q.knockup) this.knockup(m); }
      else if (mod === 'slow') m.slowUntil = Math.max(m.slowUntil, w.time + (q.duration ?? 2));
      else if (mod === 'vuln') this.vuln(m, q.vuln ?? 15, q.duration ?? 3);
    }
  }
  stun(m: Monster, t: number) {
    this.w.staggerFromStun(m, t);   // v0.15.0 기절 효과는 무력화 게이지도 쌓는다
    const dur = m.isBoss ? t * 0.25 : t;
    if (m.stunUntil < this.w.time + dur) {
      if (m.stunUntil < this.w.time) this.w.fx.floatingText(m.x, m.y, m.view.height + 6, '기절', '#ffe070', 12);
      m.stunUntil = this.w.time + dur;
    }
    if (!m.isBoss) m.windup = 0;
  }
  vuln(m: Monster, pct: number, t: number) {
    m.vulnPct = m.vulnUntil > this.w.time ? Math.max(m.vulnPct, pct) : pct;
    m.vulnUntil = Math.max(m.vulnUntil, this.w.time + t);
  }
  knockup(m: Monster) {
    m.view.lift = 0;
    this.scene.tweens.add({ targets: m.view, lift: 30, duration: 160, yoyo: true, ease: 'Quad.easeOut' });
  }
  explosion(x: number, y: number, r: number, id: string, pct: number, color = 0xff8a30) {
    const w = this.w;
    w.fx.ring(x, y, r, color, 340, true);
    w.fx.ring(x, y, r * 1.2, 0xfff0c0, 300);
    w.fx.sparks(x, y, 20, color, 14, 1.3);
    w.fx.shake(0.005, 120);
    for (const m of w.monstersInRadius(x, y, r)) this.hit(m, id, pct, { knockback: 0.6, hitstop: 40, color: '#ffb060' });
  }

  // ================= 도형 판정 =================
  inCone(m: Monster, cx: number, cy: number, dir: Vec, r: number, halfAng: number) {
    const dx = m.x - cx, dy = m.y - cy; const d = Math.hypot(dx, dy);
    if (d > r + m.radius) return false;
    if (d < 0.35) return true;
    return Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y) / d))) <= halfAng;
  }
  inLine(m: Monster, x0: number, y0: number, dir: Vec, len: number, width: number) {
    const rx = m.x - x0, ry = m.y - y0; const along = rx * dir.x + ry * dir.y;
    if (along < -0.3 || along > len + m.radius) return false;
    return Math.abs(rx * dir.y - ry * dir.x) <= width + m.radius;
  }
  rotate(d: Vec, deg: number): Vec { const a = deg * DEG; return { x: d.x * Math.cos(a) - d.y * Math.sin(a), y: d.x * Math.sin(a) + d.y * Math.cos(a) }; }
  screenAng(d: Vec) { const s = tileToScreen(d.x, d.y); return Math.atan2(s.y, s.x); }

  // ================= 주력 스킬 =================
  /** 주력 스킬 도달 거리 (클래식 모드 접근 거리, 조준 보정 범위) */
  mainReach(): number {
    const id = this.mainId(); const def = getSkill(id); const q = this.params(id);
    switch (def.shape) {
      case 'cone': return q.radius * 0.85;
      case 'circle': return (q.offset ?? 0) + q.radius * 0.8;
      case 'line': return q.length * 0.85;
      case 'single': return q.range;
      case 'projectile': return q.range * 0.85;
      default: return 1.2;
    }
  }
  /** 주력 공격 1회 시간 배율 (atkSpeed) */
  mainSpeed() { return this.params(this.mainId()).atkSpeed ?? 1; }

  /** 주력 스킬 발동 (스윙 타격 시점) */
  mainAttack(dir: Vec, target: Monster | null) {
    const p = this.p; const w = this.w;
    const id = this.mainId(); const def = getSkill(id); const q = this.params(id);
    const melee = def.tag !== 'ranged';
    if (w.time > p.comboUntil) p.combo = 0;
    p.combo++;
    p.swingSeq++;   // v0.15.0 기력 생성은 휘두름 단위로 상한
    p.comboUntil = w.time + MAIN_COMBO.resetAfter;
    const finisher = melee && p.combo % MAIN_COMBO.every === 0;
    const hits = Math.max(1, Math.round(q.hits ?? 1));
    for (let k = 0; k < hits; k++) {
      const last = k === hits - 1;
      const go = () => this.mainHit(id, def, q, dir, target, last, finisher && last, k);
      if (k === 0) go(); else w.schedule(k * (q.interval ?? 0.1), go);
    }
    if (finisher) { w.fx.shake(0.008, 130); w.fx.zoomPunch(0.03, 90); }
  }

  private mainHit(id: string, def: SkillDef, q: Prm, dir: Vec, target: Monster | null, last: boolean, finisher: boolean, k: number) {
    const p = this.p; const w = this.w;
    if (p.dead) return;
    const color = Phaser.Display.Color.HexStringToColor(def.color ?? '#ffffff').color;
    const ang = this.screenAng(dir);
    const dmgMul = (finisher ? MAIN_COMBO.damageMul : 1) * (this.mod(id, 'wide')?.damageMul ?? 1);
    const pct = q.damage * dmgMul;
    let kb = (q.knockback ?? 0.4) * (finisher ? MAIN_COMBO.knockbackMul : 1);
    if (id === 'sweep' && !last) kb = 0.3;
    const sp = tileToScreen(dir.x, dir.y); const l = Math.hypot(sp.x, sp.y) || 1;
    p.view.attackLunge(sp.x / l, sp.y / l, finisher ? 28 : 18, finisher ? 110 : 80);
    // v0.15.0 전진 스텝: 근접 타격 때 앞으로 살짝 미끄러짐 (벽 충돌 규칙 그대로)
    if (k === 0 && def.tag !== 'ranged') w.moveActor(p, dir.x * COMBAT.step.melee * (finisher ? 1.5 : 1), dir.y * COMBAT.step.melee * (finisher ? 1.5 : 1));
    const onHit = (m: Monster) => {
      const killed = this.hit(m, id, pct, { knockback: kb, hitstop: finisher ? 95 : 60, strong: finisher });
      if (killed) return;
      if (q.bleed) w.applyBleed(m, w.rollPlayerDamage((q.bleed * (this.mod(id, 'bleedStack')?.bleedMul ?? 1)) / 100), q.duration ?? 3);
      if (q.stun) this.stun(m, q.stun);
      this.applyStatus(m, q, { skipBleed: true, skipStun: true });   // v0.16.0 새 주력의 화상·독·빙결·둔화·넘어짐
      const sl = this.mod(id, 'stunLast');
      if (sl && last) this.stun(m, sl.stun);
    };
    let hits = 0;
    switch (def.shape) {
      case 'cone': {
        const half = (q.angle / 2) * DEG;
        for (const m of [...w.monsters]) if (!m.dead && this.inCone(m, p.x, p.y, dir, q.radius, half)) { hits++; onHit(m); }
        this.fxCone(def, p.x + dir.x * q.radius * 0.45, p.y + dir.y * q.radius * 0.45, ang, q.radius, color, finisher, k);
        break;
      }
      case 'circle': {
        const off = q.offset ?? 0;
        const cx = p.x + dir.x * off, cy = p.y + dir.y * off;
        for (const m of w.monstersInRadius(cx, cy, q.radius)) { hits++; onHit(m); }
        this.fxCircle(def, cx, cy, q.radius, color, finisher);
        const af = this.mod(id, 'aftershock');
        if (af) w.schedule(af.delay, () => { w.fx.ring(cx, cy, q.radius, color, 260, true); w.fx.crack(cx, cy); for (const m of w.monstersInRadius(cx, cy, q.radius)) this.hit(m, id, q.damage * af.damage / 100, { knockback: 0.3, hitstop: 40 }); });
        break;
      }
      case 'line': {
        const tw = this.mod(id, 'threeWay');
        const dirs = tw ? [-30, 0, 30].map((a) => this.rotate(dir, a)) : [dir];
        const hitSet = new Set<number>();
        for (const d of dirs) {
          const len = this.clipLine(p, d, q.length);
          for (const m of [...w.monsters]) if (!m.dead && !hitSet.has(m.id) && this.inLine(m, p.x, p.y, d, len, q.width)) {
            hitSet.add(m.id); hits++;
            if (tw) { const killed = this.hit(m, id, pct * tw.damageMul, { knockback: kb, hitstop: 60 }); if (!killed && q.bleed) w.applyBleed(m, w.rollPlayerDamage(q.bleed / 100), 3); }
            else onHit(m);
          }
          this.fxLine(def, p.x, p.y, d, len, color, finisher);
          const lg = this.mod(id, 'lingering');
          if (lg) w.addField({ pts: this.linePoints(p, d, len), r: q.width, dpsMul: lg.dps / 100, until: w.time + lg.duration, tick: 0.3, color });
        }
        break;
      }
      case 'single': {
        const t = target && !target.dead && dist(p, target) <= q.range + target.radius + 0.4 ? target : this.ctrl.aimTarget(q.range);
        if (t) {
          hits++; onHit(t);
          this.fxSmash(t.x, t.y, color, finisher);
          const sw = this.mod(id, 'shockSpread');
          if (sw) {
            const d2 = { x: (t.x - p.x) / (dist(p, t) || 1), y: (t.y - p.y) / (dist(p, t) || 1) };
            for (const m of [...w.monsters]) if (!m.dead && m !== t && this.inCone(m, t.x, t.y, d2, sw.radius, (sw.angle / 2) * DEG)) this.hit(m, id, sw.damage, { knockback: 0.5, hitstop: 40 });
            w.fx.ring(t.x, t.y, sw.radius, 0xffc060, 300);
          }
        } else if (w.rig?.kind !== 'hand') w.fx.slash(p.x + dir.x * 0.8, p.y + dir.y * 0.8, 30, ang, color, 1.1, 160, 1);
        break;
      }
      case 'projectile': {
        const count = Math.max(1, Math.round(q.count ?? 1));
        // v0.18.0 정조준(우클릭): 사거리 +30%, 치명타 +25%, 탄 퍼짐 0 (안정되기 전엔 흔들림만큼 남음)
        const ab = w.rcAim?.() ?? null;
        const qq: Prm = ab ? { ...q, range: (q.range ?? 9) * ab.rangeMul } : q;
        const spread = (q.spread ?? 0) * (ab ? ab.spreadMul : 1);
        const ms = this.mod(id, 'multiShot');
        const wide = this.mod(id, 'wideProjectile');
        const pierce = Math.round(q.pierce ?? 0) + (passiveMod('marksman', 'pierceAll')?.pierce ?? 0);
        for (let i = 0; i < count; i++) {
          const a = count === 1 ? 0 : -spread / 2 + (spread * i) / (count - 1);
          this.arrow(id, this.rotate(dir, a), qq, pct * (ms?.damageMul ?? 1) * (wide?.damageMul ?? 1), pierce, (wide?.widthMul ?? 1) * 0.35, color, (m) => { if (!m.dead) this.applyStatus(m, q); },
            ab ? { critBonus: ab.critBonus, critDamageBonus: ab.critDamagePct } : undefined);
        }
        if (w.rig?.kind !== 'hand') w.fx.slash(p.x + dir.x * 0.5, p.y + dir.y * 0.5, 34, ang, 0xfff0d0, 0.55, 120, 1);
        // v0.15.0 총성 + 반동(살짝 밀림) + 탄피
        const ws = weaponSounds(weaponTypeOf(run.equipment.weapon), run.equipment.weapon?.baseId);
        playSfx(ws.swing);
        w.moveActor(p, -dir.x * COMBAT.step.gunRecoil, -dir.y * COMBAT.step.gunRecoil);
        p.view.attackLunge(-sp.x / l, -sp.y / l, 6, 60);
        w.fx.shellCasing(p.x, p.y, ang, w.rig?.gripWorld());
        if (ws.shell) playSfx(ws.shell, { delay: 0.28 });
        return;
      }
    }
  }

  /** 총탄 1발 (주력·액티브 공용). 맞으면 불꽃 + 박힘, 끝에서 폭발 변형 */
  arrow(id: string, dir: Vec, q: Prm, pct: number, pierce: number, width: number, color: number, extra: (m: Monster) => void = () => {}, hitExtra?: HitOptions) {
    const w = this.w; const p = this.p;
    const endEx = this.mod(id, 'endExplode');
    // v0.17.0 총구 섬광·탄 궤적은 무기 끝(tip)에서 + 리그 반동
    const muzzle = w.gunFired();
    { const sp = tileToScreen(dir.x, dir.y); w.fx.muzzleFlash(p.x, p.y, Math.atan2(sp.y, sp.x), muzzle); }
    w.firePlayerProjectile({
      from: p, dir, speed: (q.speed ?? 16) * 1.25, range: q.range ?? 9, width, pierce, texture: 'bullet', tint: color, muzzle,
      onHit: (m, pr) => {
        const killed = this.hit(m, id, pct, { knockback: q.knockback ?? 0.25, hitstop: 40, ranged: true, ...hitExtra, critBonus: (hitExtra?.critBonus ?? 0) });
        w.fx.sparks(m.x, m.y, m.view.height * 0.55, 0xfff0c0, 8, 1);
        if (!killed) w.fx.dust(m.x, m.y, 2, 0.5);   // 총탄 먼지
        extra(m);
      },
      onEnd: endEx ? (pr: PlayerProjectile) => this.explosion(pr.x, pr.y, endEx.radius, id, endEx.damage) : undefined,
    });
  }

  /** 직선이 벽에 막히는 지점까지 */
  clipLine(from: Vec, d: Vec, len: number) {
    for (let t = 0.3; t <= len; t += 0.3) if (!this.w.map.walkable(from.x + d.x * t, from.y + d.y * t)) return Math.max(0.6, t - 0.2);
    return len;
  }
  linePoints(from: Vec, d: Vec, len: number) {
    const out: Vec[] = [];
    for (let t = 0.7; t <= len; t += 0.7) out.push({ x: from.x + d.x * t, y: from.y + d.y * t });
    return out;
  }

  // ---- 주력 연출 ----
  private side = 1;
  private fxCone(def: SkillDef, cx: number, cy: number, ang: number, r: number, color: number, finisher: boolean, k: number) {
    const w = this.w; const s = Math.max(0.9, r / 1.4);
    this.side *= -1;
    if (def.fx === 'wave') {
      for (let i = 0; i < 3; i++) w.schedule(i * 0.04, () => w.fx.slash(cx, cy, 20, ang, color, s * (0.7 + i * 0.25), 200, 1));
      w.fx.sparks(cx, cy, 20, color, 10, 1.2);
    } else if (def.fx === 'shield') {
      w.fx.slash(cx, cy, 28, ang, 0x9fc8ff, s * 0.9, 160, this.side);
      w.fx.ring(cx, cy, 0.9, 0x9fc8ff, 220, true);
      w.fx.streak(cx, cy, ang);
    } else if (def.fx === 'rend') {
      w.fx.slash(cx, cy, 34, ang + 0.5, 0xff3030, s, 170, 1);
      w.schedule(0.05, () => w.fx.slash(cx, cy, 34, ang - 0.5, 0xff7070, s, 170, -1));
    } else if (w.rig?.kind === 'hand') {
      // v0.19.0 손 분리형: 초승달 대신 무기 끝 궤적(HandRig)이 휘두름을 그린다 — 마무리 타격만 짧은 섬광
      if (finisher) w.fx.sparks(cx, cy, 24, 0xffe0a0, 10, 1.1);
    } else {
      w.fx.slash(cx, cy, 34, ang, color, s * (finisher ? 1.35 : 1.1), finisher ? 230 : 170, this.side);
      if (finisher || k > 0) w.fx.slash(cx, cy, 30, ang, 0xffe0a0, s, 200, -this.side);
    }
    if (finisher) w.fx.ring(cx, cy, r * 0.8, 0xffe0a0, 260);
  }
  private fxCircle(def: SkillDef, cx: number, cy: number, r: number, color: number, finisher: boolean) {
    const w = this.w; const p = this.p;
    if (def.fx === 'spin') {
      this.scene.tweens.add({ targets: p.view.body, angle: { from: 0, to: 360 }, duration: 240, ease: 'Cubic.easeOut' });
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const off = tileToScreen(Math.cos(a), Math.sin(a));
        w.schedule(k * 0.04, () => w.fx.slash(p.x + Math.cos(a) * r * 0.6, p.y + Math.sin(a) * r * 0.6, 30, Math.atan2(off.y, off.x) + Math.PI / 2, color, 1.1, 180, 1));
      }
      w.fx.ring(cx, cy, r, color, 260, finisher);
    } else this.fxSmash(cx, cy, color, finisher, r);
  }
  private fxSmash(x: number, y: number, color: number, finisher: boolean, r = 1.1) {
    const w = this.w;
    w.fx.slash(x, y, 28, Math.PI / 2, color, finisher ? 1.6 : 1.3, 200, 1);
    w.fx.ring(x, y, r, color, 280, true);
    w.fx.crack(x, y);
    w.fx.dust(x, y, finisher ? 8 : 4, 1.2);
    if (finisher) w.fx.shake(0.009, 110);   // 일반 타격은 흔들림 없음
    if (finisher) { w.fx.spikes(x, y, 4); w.fx.screenFlash(0xffa040, 0.08, 100); }
  }
  private fxLine(def: SkillDef, x: number, y: number, d: Vec, len: number, color: number, finisher: boolean) {
    const w = this.w;
    if (def.fx === 'thrust') {
      w.fx.beam(x + d.x * 0.3, y + d.y * 0.3, x + d.x * len, y + d.y * len, color, finisher ? 7 : 4, 160);
      w.fx.streak(x + d.x * len * 0.5, y + d.y * len * 0.5, this.screenAng(d), color);
    } else {
      const steps = Math.ceil(len / 0.7);
      for (let i = 1; i <= steps; i++) {
        const px = x + d.x * i * 0.7, py = y + d.y * i * 0.7;
        w.schedule(i * 0.03, () => { w.fx.crack(px, py); if (i % 2) w.fx.spikes(px, py, 2); });
      }
      if (finisher) w.fx.shake(0.009, 160);
    }
  }

  // ================= v0.16.0 상태 부여 (params 공통 키) =================
  /** burn·poison·bleed(%·duration) / freeze(초, freezeChance%) / slow(초) / stun(초) / knockdown / vuln(%) / weaken(%) */
  applyStatus(m: Monster, q: Prm, o: { skipBleed?: boolean; skipStun?: boolean } = {}) {
    const w = this.w; if (m.dead || m.breakable) return;
    const dur = q.duration ?? 3;
    if (q.burn) { m.bleeds.push({ dps: w.rollPlayerDamage(q.burn / 100), until: w.time + dur, color: BURN_COLOR }); w.applyBurn(m, dur); }
    if (q.poison) { m.bleeds.push({ dps: w.rollPlayerDamage(q.poison / 100), until: w.time + Math.max(dur, 3), color: POISON_COLOR }); w.applyPoison(m, Math.max(dur, 3)); }
    if (q.bleed && !o.skipBleed) w.applyBleed(m, w.rollPlayerDamage(q.bleed / 100), dur);
    if (q.freeze && (!q.freezeChance || rng.chance(q.freezeChance / 100))) w.freeze(m, q.freeze);
    if (q.slow) m.slowUntil = Math.max(m.slowUntil, w.time + q.slow);
    if (q.stun && !o.skipStun) this.stun(m, q.stun);
    if (q.knockdown) w.knockdown(m, 0.6);
    if (q.vuln) this.vuln(m, q.vuln, dur);
    if (q.weaken) { m.weakenUntil = Math.max(m.weakenUntil, w.time + dur); m.weakenPct = q.weaken; }
  }

  // ================= v0.16.0 공통 액티브 (skills.json impl) =================
  /** cone·nova·blast·line·projectile·field·buff·turret·summon — 새 액티브는 데이터만으로 동작한다 */
  private castGeneric(id: string, def: SkillDef, q: Prm, point: Vec, dir: Vec, ang: number) {
    const w = this.w; const p = this.p;
    const color = Phaser.Display.Color.HexStringToColor(def.color ?? '#ffffff').color;
    const heavy = (def.stagger ?? 100) >= 150;
    const onHit = (m: Monster, pct = q.damage, extra: HitOptions = {}) => {
      if (m.dead) return true;
      const killed = this.hit(m, id, pct, { knockback: heavy ? 0.7 : 0.35, hitstop: heavy ? 70 : 45, strong: heavy, ...extra });
      if (!killed) this.applyStatus(m, q);
      return killed;
    };
    const after = this.mod(id, 'aftershock');
    switch (def.impl) {
      case 'cone': {
        const half = (q.angle / 2) * DEG;
        for (const m of [...w.monsters]) if (!m.dead && this.inCone(m, p.x, p.y, dir, q.radius, half)) onHit(m);
        this.fxCone(def, p.x + dir.x * q.radius * 0.45, p.y + dir.y * q.radius * 0.45, ang, q.radius, color, true, 0);
        w.moveActor(p, dir.x * 0.15, dir.y * 0.15);
        break;
      }
      case 'nova': {
        const go = (mul: number) => {
          w.fx.ring(p.x, p.y, q.radius, color, 360, true); w.fx.ring(p.x, p.y, q.radius * 1.2, 0xfff0d0, 300);
          w.fx.dust(p.x, p.y, heavy ? 10 : 4, 1.4); if (heavy) { w.fx.crack(p.x, p.y); w.fx.shake(0.006, 120); }
          for (const m of w.monstersInRadius(p.x, p.y, q.radius)) onHit(m, q.damage * mul);
        };
        go(1);
        if (after) w.schedule(after.delay, () => go(after.damage / 100));
        break;
      }
      case 'blast': {
        const at = this.ctrl.lastWalkableOnLine(p, clampTarget(p, point, q.range ?? 4));
        const go = () => {
          w.fx.ring(at.x, at.y, q.radius, color, 380, true); w.fx.ring(at.x, at.y, q.radius * 1.25, 0xfff0c0, 320);
          w.fx.sparks(at.x, at.y, 24, color, 14, 1.3); w.fx.crack(at.x, at.y);
          if (heavy) { w.fx.shake(0.007, 140); w.fx.dust(at.x, at.y, 10, 1.6); }
          for (const m of w.monstersInRadius(at.x, at.y, q.radius)) onHit(m);
        };
        if (q.delay) {
          const off = w.fx.telegraphCircle(at.x, at.y, q.radius, q.delay * 1000, color);
          w.schedule(q.delay, () => { off(); go(); });
        } else go();
        break;
      }
      case 'line': {
        const len = this.clipLine(p, dir, q.length);
        w.fx.beam(p.x, p.y, p.x + dir.x * len, p.y + dir.y * len, color, 9, 260);
        w.fx.streak(p.x + dir.x * len * 0.5, p.y + dir.y * len * 0.5, ang, color);
        for (const m of [...w.monsters]) if (!m.dead && this.inLine(m, p.x, p.y, dir, len, q.width)) onHit(m);
        w.fx.screenFlash(color, 0.06, 90);
        break;
      }
      case 'projectile': {
        const count = Math.max(1, Math.round(q.count ?? 1)); const spread = q.spread ?? 0;
        const explode = (x: number, y: number) => {
          w.fx.ring(x, y, q.radius, color, 340, true); w.fx.sparks(x, y, 20, color, 12, 1.3); w.fx.shake(0.004, 100);
          playSfx('skill_explode', { vol: 0.8 });
          for (const m of w.monstersInRadius(x, y, q.radius)) onHit(m);
          if (q.field) w.addField({ pts: [{ x, y }], r: q.radius * 0.8, dpsMul: 0.5, until: w.time + q.field, tick: 0.5, color, status: def.family === 'fire' ? 'burn' : def.family === 'poison' ? 'poison' : undefined });
        };
        const muzzle = w.gunFired();
        for (let i = 0; i < count; i++) {
          const a = count === 1 ? 0 : -spread / 2 + (spread * i) / (count - 1);
          const d = this.rotate(dir, a);
          let boomed = false;
          w.firePlayerProjectile({
            from: p, dir: d, speed: (q.speed ?? 16) * 1.25, range: q.range ?? 9, width: 0.35, pierce: q.radius ? 0 : Math.round(q.pierce ?? 0), texture: 'bullet', tint: color, muzzle,
            onHit: (m) => { if (q.radius) { boomed = true; explode(m.x, m.y); } else onHit(m, q.damage, { ranged: true }); },
            onEnd: (pr) => { if (q.radius && !boomed) explode(pr.x, pr.y); },
          });
        }
        { const sp = tileToScreen(dir.x, dir.y); w.fx.muzzleFlash(p.x, p.y, Math.atan2(sp.y, sp.x), muzzle); }
        break;
      }
      case 'field': {
        const c = { x: p.x, y: p.y };
        const status = def.family === 'fire' ? 'burn' : def.family === 'poison' ? 'poison' : undefined;
        w.addField({ pts: [c], r: q.radius, dpsMul: (q.damage / 100) * 2, until: w.time + q.duration, tick: 0.5, color, status });
        w.fx.ring(c.x, c.y, q.radius, color, 400, true);
        const pull = this.mod(id, 'pull'); const weak = this.mod(id, 'weaken');
        for (let s = 0; s < q.duration; s += 0.5) w.schedule(s, () => {
          w.fx.dust(c.x + rng.range(-1, 1), c.y + rng.range(-1, 1), 3, 1);
          for (const m of w.monstersInRadius(c.x, c.y, q.radius)) {
            if (m.breakable) continue;
            if (q.slow) m.slowUntil = Math.max(m.slowUntil, w.time + 0.7);
            if (weak) { m.weakenUntil = Math.max(m.weakenUntil, w.time + weak.duration); m.weakenPct = weak.weaken; }
            if (pull && !m.isBoss) { const dx = c.x - m.x, dy = c.y - m.y; const d = Math.hypot(dx, dy) || 1; m.knockVx = (dx / d) * pull.pull * 6; m.knockVy = (dy / d) * pull.pull * 6; m.knockT = 0.12; }
          }
        });
        break;
      }
      case 'buff': {
        const eff: Effect[] = [];
        for (const k of ['attackSpeedPct', 'bleedChance', 'damageReductionPct', 'manaGenPct'] as const) if (q[k]) eff.push({ stat: k, value: q[k] });
        const ts = this.mod(id, 'tonicSpeed'); if (ts) eff.push({ stat: 'moveSpeedPct', value: ts.moveSpeedPct });
        const fc = this.mod(id, 'frenzyCrit'); if (fc) eff.push({ stat: 'critChance', value: fc.crit });
        p.buffs = p.buffs.filter((b) => b.id !== id);
        p.buffs.push({ id, until: w.time + q.duration, effects: eff });
        w.markStatsDirty();
        if (q.restore) p.mana = Math.min(p.stats.maxMana, p.mana + q.restore);
        const wh = this.mod(id, 'willHeal'); if (wh) w.healPlayer(p.maxHp * wh.healPct / 100);
        const tc = this.mod(id, 'tonicCdr'); if (tc) for (const k of Object.keys(p.skillCd)) if (k !== id) p.skillCd[k] -= tc.seconds;
        w.fx.ring(p.x, p.y, 1.4, color, 420, true); w.fx.ring(p.x, p.y, 2, color, 500);
        break;
      }
      case 'turret': {
        const at = this.ctrl.lastWalkableOnLine(p, clampTarget(p, point, q.place ?? 4));
        const sp = tileToScreen(at.x, at.y);
        const glow = this.scene.add.image(sp.x, sp.y - 6, 'glow').setTint(color).setBlendMode(Phaser.BlendModes.ADD).setScale(1.4, 0.8).setDepth(-3300);
        const tex = this.scene.textures.exists('off_lantern') ? 'off_lantern' : 'spark';
        const post = this.scene.add.image(sp.x, sp.y, tex).setOrigin(0.5, 1).setScale(2).setDepth(depthOfTile(at.x, at.y));
        const end = w.time + q.duration;
        const tick = () => {
          if (w.time >= end || p.dead) { glow.destroy(); post.destroy(); return; }
          glow.setAlpha(0.6 + Math.random() * 0.3);
          const t = w.monsters.filter((m) => !m.dead && !m.breakable && Math.hypot(m.x - at.x, m.y - at.y) <= q.range).sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
          if (t) { w.fx.beam(at.x, at.y, t.x, t.y, color, 4, 160, 40); onHit(t, q.damage, { knockback: 0.15, hitstop: 0, fromProc: true }); }
          w.schedule(q.interval, tick);
        };
        w.schedule(0.3, tick);
        break;
      }
      case 'summon': {
        const n = Math.max(1, Math.round(q.count)); const end = w.time + q.duration;
        const burst = this.mod(id, 'familiarBurst');
        for (let i = 0; i < n; i++) {
          const img = this.scene.add.image(0, 0, this.scene.textures.exists('scarab_swarm') ? 'scarab_swarm' : 'spark').setScale(0.45).setTint(color).setDepth(100);
          const st = { x: p.x, y: p.y, a: (i / n) * Math.PI * 2, busy: 0 };
          const place = () => { const s = tileToScreen(st.x, st.y); img.setPosition(s.x, s.y - 10).setDepth(depthOfTile(st.x, st.y) + 0.5); };
          const tick = () => {
            if (w.time >= end || p.dead) {
              if (burst) { w.fx.ring(st.x, st.y, burst.radius, color, 300, true); for (const m of w.monstersInRadius(st.x, st.y, burst.radius)) onHit(m, burst.damage); }
              img.destroy(); return;
            }
            st.a += 0.35;
            const t = w.monsters.filter((m) => !m.dead && !m.breakable && Math.hypot(m.x - p.x, m.y - p.y) < 4).sort((a, b) => Math.hypot(a.x - st.x, a.y - st.y) - Math.hypot(b.x - st.x, b.y - st.y))[0];
            if (t && w.time >= st.busy) { st.x = t.x + Math.cos(st.a) * 0.3; st.y = t.y + Math.sin(st.a) * 0.3; onHit(t, q.damage, { knockback: 0.05, hitstop: 0, fromProc: true }); st.busy = w.time + q.interval; }
            else if (!t) { st.x = p.x + Math.cos(st.a) * 0.9; st.y = p.y + Math.sin(st.a) * 0.9; }
            place();
            w.schedule(0.1, tick);
          };
          place(); w.schedule(0.1 + i * 0.05, tick);
        }
        break;
      }
    }
  }

  // ================= 액티브 스킬 =================
  /** 즉발·지점형 액티브 */
  castActive(id: string, target: Monster | null, point: Vec) {
    const w = this.w; const p = this.p; const q = this.params(id);
    const dir = normDir(p, point);
    const ang = this.screenAng(dir);
    p.view.setFacing(tileToScreen(dir.x, dir.y).x);
    switch (id) {
      case 'leap': return this.leap(id, q, point);
      case 'charge': return this.charge(id, q, dir, ang);
      case 'chain_hook': return this.chainHook(id, q, dir);
      case 'tremor': return this.tremor(id, q);
      case 'counter': return this.counter(id, q);
      case 'rush': return this.rush(id, q, dir, ang, Math.round(q.dashes));
      case 'fissure': return this.fissure(id, q, dir);
      case 'arrow_rain': return this.arrowRain(id, q, point);
      case 'barrage': return this.barrage(id, q);
      case 'explosive_arrow': return this.explosiveArrow(id, q, dir);
      case 'trap': return this.trap(id, q, point, dir);
      case 'disengage': return this.disengage(id, q, dir);
      case 'battle_cry': return this.battleCry(id, q);
      case 'taunt': return this.taunt(id, q);
      case 'war_banner': return this.warBanner(id, q);
      case 'throw_axe': return this.throwAxe(id, q, dir);
      case 'execute': case 'mark': if (target) this.castSingle(id, target); return;
    }
    const def = getSkill(id);
    if (def.impl) this.castGeneric(id, def, q, point, dir, ang);
    void w;
  }
  /** 단일 대상 액티브 (처형·표식) — 접근 후 스윙 타격 시점 */
  castSingle(id: string, t: Monster) {
    const w = this.w; const p = this.p; const q = this.params(id);
    if (id === 'execute') {
      const low = t.hp / t.maxHp * 100 <= q.threshold;
      const sp = tileToScreen(t.x - p.x, t.y - p.y);
      w.fx.slash(t.x, t.y, 36, Math.atan2(sp.y, sp.x) + 0.3, 0xff2020, low ? 1.7 : 1.3, 220, 1);
      const killed = this.hit(t, id, q.damage + (low ? q.bonus : 0), { knockback: 0.6, hitstop: low ? 130 : 90, strong: true, color: low ? '#ff3030' : undefined });
      if (low) { w.fx.screenFlash(0xff2020, 0.15, 160); w.fx.zoomPunch(0.05, 110); w.fx.callout(t.x, t.y, t.view.height + 10, '처형!', '#ff4040'); }
      if (killed) {
        p.mana = Math.min(p.stats.maxMana, p.mana + q.manaRefund);
        if (this.mod(id, 'cdResetOnKill')) { p.skillCd[id] = 0; p.charges[id] = this.maxCharges(id); w.fx.floatingText(p.x, p.y, p.view.height + 20, '재사용 초기화', '#ff8080', 13); }
      }
    } else if (id === 'mark') {
      t.markedUntil = w.time + q.duration;
      t.patternData.markCrit = this.mod(id, 'critBonus')?.crit ?? 0;
      this.vuln(t, q.vuln, q.duration);
      w.fx.ring(t.x, t.y, 1.0, 0xff70d0, 400, true);
      w.fx.ring(t.x, t.y, 1.6, 0xff70d0, 500);
      w.fx.beam(p.x, p.y, t.x, t.y, 0xff70d0, 3, 200);
      w.fx.floatingText(t.x, t.y, t.view.height + 10, `표식 +${Math.round(q.vuln)}%`, '#ff90e0', 14);
    }
  }

  private leap(id: string, q: Prm, point: Vec) {
    const w = this.w; const p = this.p;
    let to = clampTarget(p, point, q.range);
    to = this.ctrl.lastWalkableOnLine(p, to);
    p.invulnUntil = Math.max(p.invulnUntil, w.time + 0.4);
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: 0.4, arc: 90,
      onStep: () => { if (Math.random() < 0.5) w.fx.afterimage(p.view, 0xd0b080, 220); },
      onEnd: () => {
        w.fx.ring(p.x, p.y, q.radius, 0xd0b080, 340, true);
        w.fx.ring(p.x, p.y, q.radius * 1.5, 0xfff0c0, 420);
        w.fx.crack(p.x, p.y); w.fx.spikes(p.x, p.y, 5); w.fx.dust(p.x, p.y, 12, 2);
        w.fx.shake(0.012, 200); w.fx.zoomPunch(0.05, 100); w.fx.screenFlash(0xfff0c0, 0.12, 120);
        for (const m of w.monstersInRadius(p.x, p.y, q.radius)) this.hit(m, id, q.damage, { knockback: 1.1, hitstop: 90, strong: true });
      },
    };
  }

  private charge(id: string, q: Prm, dir: Vec, ang: number) {
    const w = this.w; const p = this.p;
    const to = this.ctrl.lastWalkableOnLine(p, { x: p.x + dir.x * q.distance, y: p.y + dir.y * q.distance });
    const hit = new Set<number>();
    const wall = this.mod(id, 'wallStun'); const guard = this.mod(id, 'postInvuln');
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: Math.max(0.12, dist(p, to) / 16), arc: 0,
      onStep: (x, y) => {
        w.fx.afterimage(p.view, 0x80b0ff, 240);
        if (Math.random() < 0.6) w.fx.streak(x, y, ang);
        for (const m of w.monstersInRadius(x, y, 0.9)) {
          if (hit.has(m.id)) continue;
          hit.add(m.id);
          const killed = this.hit(m, id, q.damage, { knockback: q.knockback, hitstop: 70, strong: true });
          w.fx.sparks(m.x, m.y, 30, 0x9fc8ff, 12, 1.3);
          w.fx.shake(0.008, 90);
          if (wall && !killed && !w.map.walkableR(m.x + dir.x * 1.2, m.y + dir.y * 1.2, m.radius)) {
            const mm = m;
            w.schedule(0.12, () => { if (mm.dead) return; this.stun(mm, wall.stun); this.hit(mm, id, wall.damage, { hitstop: 80, strong: true }); w.fx.callout(mm.x, mm.y, mm.view.height, '쾅!', '#9fc8ff'); });
          }
        }
      },
      onEnd: () => { w.fx.dust(p.x, p.y, 6, 1.2); w.fx.ring(p.x, p.y, 1.2, 0x9fc8ff, 250); if (guard) p.invulnUntil = Math.max(p.invulnUntil, w.time + guard.duration); },
    };
  }

  private chainHook(id: string, q: Prm, dir: Vec) {
    const w = this.w; const p = this.p;
    const range = this.clipLine(p, dir, q.range);
    const n = Math.max(1, Math.round(q.chains));
    const cands = w.monsters.filter((m) => !m.dead && this.inLine(m, p.x, p.y, dir, range, 0.55))
      .sort((a, b) => ((a.x - p.x) * dir.x + (a.y - p.y) * dir.y) - ((b.x - p.x) * dir.x + (b.y - p.y) * dir.y)).slice(0, n);
    const endX = cands.length ? cands[cands.length - 1].x : p.x + dir.x * range, endY = cands.length ? cands[cands.length - 1].y : p.y + dir.y * range;
    w.fx.beam(p.x, p.y, endX, endY, 0xc0c8d0, 3, 260, 34);
    cands.forEach((m, i) => w.schedule(0.08 + i * 0.06, () => {
      if (m.dead) return;
      const killed = this.hit(m, id, q.damage, { knockback: 0, hitstop: 80, strong: true });
      if (killed || m.isBoss) return;
      const tx = p.x + dir.x * (1.0 + i * 0.6), ty = p.y + dir.y * (1.0 + i * 0.6);
      if (w.map.walkableR(tx, ty, m.radius)) { m.x = tx; m.y = ty; }
      w.fx.dust(m.x, m.y, 4, 0.8);
      m.windup = 0;
    }));
    if (!cands.length) w.fx.floatingText(p.x, p.y, p.view.height, '빗나감', '#aaaaaa', 12);
  }

  private tremor(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    const r = q.radius * (this.mod(id, 'clearProjectiles')?.radiusMul ?? 1);
    const stun = q.stun + (this.mod(id, 'stunPlus')?.stun ?? 0);
    for (let k = 0; k < 3; k++) w.schedule(k * 0.08, () => w.fx.ring(p.x, p.y, r * (0.5 + k * 0.25), 0xd8b070, 320, k === 0));
    w.fx.dust(p.x, p.y, 14, 2); w.fx.shake(0.012, 260); w.fx.zoomPunch(0.04, 110);
    p.view.windup(180);
    for (const m of w.monstersInRadius(p.x, p.y, r)) if (!this.hit(m, id, q.damage, { knockback: 0.3, hitstop: 60, strong: true })) { this.stun(m, stun); this.knockup(m); }
    if (this.mod(id, 'clearProjectiles')) {
      for (const pr of w.projectiles) if (Math.hypot(pr.x - p.x, pr.y - p.y) <= r) { pr.ttl = 0; w.fx.sparks(pr.x, pr.y, 30, 0xd8b070, 5, 0.8); }
    }
  }

  private counter(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    p.blockUntil = w.time + q.duration;
    p.swing = { t: 0, total: q.duration, impactAt: 0, impacted: true, action: { kind: 'skill', skillId: id, target: null, point: { x: p.x, y: p.y } } };
    w.fx.ring(p.x, p.y, 1.1, 0xa0d0ff, Math.round(q.duration * 1000), true);
    w.fx.ring(p.x, p.y, 1.4, 0xffffff, 300);
    p.view.flash(120);
  }
  private onBlocked(src: Monster | null) {
    const w = this.w; const p = this.p; const q = this.params('counter');
    w.fx.callout(p.x, p.y, p.view.height, '막기!', '#a0d0ff');
    w.fx.screenFlash(0xa0d0ff, 0.12, 120); w.hitstop(90);
    if (src && !src.dead && dist(p, src) <= 3) {
      const sp = tileToScreen(src.x - p.x, src.y - p.y);
      w.fx.slash(src.x, src.y, 34, Math.atan2(sp.y, sp.x), 0xa0d0ff, 1.5, 200, 1);
      this.hit(src, 'counter', q.damage, { knockback: 1.2, hitstop: 110, strong: true });
    }
    this.blockBuff();
  }
  private onArrowBlocked(pr: Projectile) {
    const w = this.w; const p = this.p;
    const rf = this.mod('counter', 'reflectToShooter');
    if (rf && pr.from && !pr.from.dead) {
      const from = pr.from;
      w.fx.beam(p.x, p.y, from.x, from.y, 0xa0d0ff, 3, 220);
      w.schedule(0.1, () => this.hit(from, 'counter', rf.damage, { knockback: 0.5, hitstop: 60, ranged: true }));
    }
    this.blockBuff();
  }
  private blockBuff() {
    const b = this.mod('counter', 'blockBuff');
    if (!b) return;
    const p = this.p;
    p.buffs = p.buffs.filter((x) => x.id !== 'counter');
    p.buffs.push({ id: 'counter', until: this.w.time + b.duration, effects: [{ stat: 'damagePct', value: b.damagePct }] });
    this.w.markStatsDirty();
  }

  private rush(id: string, q: Prm, dir: Vec, ang: number, left: number) {
    const w = this.w; const p = this.p;
    const to = this.ctrl.lastWalkableOnLine(p, { x: p.x + dir.x * q.distance, y: p.y + dir.y * q.distance });
    const hit = new Set<number>();
    p.invulnUntil = Math.max(p.invulnUntil, w.time + 0.2);
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: Math.max(0.08, dist(p, to) / 18), arc: 4,
      onStep: (x, y) => {
        w.fx.afterimage(p.view, 0xffd080, 200);
        if (Math.random() < 0.5) w.fx.streak(x, y, ang, 0xffd080);
        for (const m of w.monstersInRadius(x, y, 0.95)) {
          if (hit.has(m.id)) continue;
          hit.add(m.id);
          this.hit(m, id, q.damage, { knockback: 0.4, hitstop: 45 });
        }
      },
      onEnd: () => {
        w.fx.dust(p.x, p.y, 4, 0.8);
        if (left > 1) w.schedule(0.06, () => { if (!p.dead && !p.motion) this.rush(id, q, dir, ang, left - 1); });
        else {
          const fw = this.mod(id, 'finishWhirl');
          if (fw) {
            this.scene.tweens.add({ targets: p.view.body, angle: { from: 0, to: 360 }, duration: 260 });
            w.fx.ring(p.x, p.y, fw.radius, 0xffd080, 300, true);
            for (const m of w.monstersInRadius(p.x, p.y, fw.radius)) this.hit(m, id, fw.damage, { knockback: 0.8, hitstop: 70, strong: true });
          }
        }
      },
    };
  }

  private fissure(id: string, q: Prm, dir: Vec) {
    const w = this.w; const p = this.p;
    const tw = this.mod(id, 'threeWay'); const lg = this.mod(id, 'lingering');
    const dirs = tw ? [-25, 0, 25].map((a) => this.rotate(dir, a)) : [dir];
    const hit = new Set<number>();
    p.swing = { t: 0, total: 0.3, impactAt: 0, impacted: true, action: { kind: 'skill', skillId: id, target: null, point: { x: p.x, y: p.y } } };
    const dsp = tileToScreen(dir.x, dir.y);
    p.view.attackLunge(dsp.x > 0 ? 1 : -1, 0.5, 18, 120);
    w.fx.slash(p.x + dir.x * 0.6, p.y + dir.y * 0.6, 20, Math.PI / 2, 0xffa050, 1.6, 200, 1);
    w.fx.zoomPunch(0.045, 120); w.fx.screenFlash(0xffa050, 0.1, 120);
    for (const d of dirs) {
      const steps = Math.ceil(q.length / 0.7);
      const pts: Vec[] = [];
      for (let i = 1; i <= steps; i++) {
        const x = p.x + d.x * i * 0.7, y = p.y + d.y * i * 0.7;
        if (!w.map.walkable(x, y)) break;
        pts.push({ x, y });
        w.schedule(i * 0.04, () => {
          w.fx.crack(x, y); w.fx.spikes(x, y, 3);
          if (i % 2 === 0) w.fx.dust(x, y, 3, 0.8);
          for (const m of w.monstersInRadius(x, y, q.width)) {
            if (hit.has(m.id)) continue;
            hit.add(m.id);
            if (!this.hit(m, id, q.damage * (tw?.damageMul ?? 1), { knockback: 0.6, hitstop: 60, strong: true })) { m.knockT = 0; this.knockup(m); }
          }
        });
      }
      if (lg) w.addField({ pts, r: q.width, dpsMul: lg.dps / 100, until: w.time + lg.duration, tick: 0.4, color: 0xff9040 });
    }
    w.fx.shake(0.012, 400);
  }

  private arrowRain(id: string, q: Prm, point: Vec) {
    const w = this.w; const p = this.p;
    const c = this.ctrl.lastWalkableOnLine(p, clampTarget(p, point, q.range));
    const waves = Math.round(q.waves);
    w.fx.telegraphCircle(c.x, c.y, q.radius, 300, 0xe0e8ff);
    for (let k = 0; k < waves; k++) {
      w.schedule(0.25 + k * 0.22, () => {
        for (let i = 0; i < 6; i++) {
          const a = rng.range(0, Math.PI * 2), r = rng.range(0, q.radius);
          w.fx.streak(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, Math.PI / 2, 0xe0e8ff);
        }
        w.fx.ring(c.x, c.y, q.radius, 0xe0e8ff, 200);
        for (const m of w.monstersInRadius(c.x, c.y, q.radius)) this.hit(m, id, q.damage, { knockback: 0.1, hitstop: 20, ranged: true });
      });
    }
  }

  private barrage(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    const n = Math.max(1, Math.round(q.arrows));
    p.channelUntil = w.time + q.duration;
    const ps = this.mod(id, 'pierceShots'); const sp = this.mod(id, 'spreadShots');
    for (let i = 0; i < n; i++) {
      w.schedule((i * q.duration) / n, () => {
        if (p.dead) return;
        let d = this.ctrl.aimDir();
        if (sp) d = this.rotate(d, rng.range(-sp.spread / 2, sp.spread / 2));
        p.view.setFacing(tileToScreen(d.x, d.y).x);
        this.arrow(id, d, { speed: 18, range: 9, knockback: 0.15 }, q.damage, ps?.pierce ?? 0, 0.35, 0xf0e0c0);
        playSfx('swing');
      });
    }
  }

  private explosiveArrow(id: string, q: Prm, dir: Vec) {
    const w = this.w; const p = this.p;
    const cl = this.mod(id, 'cluster');
    const boom = (x: number, y: number) => {
      this.explosion(x, y, q.radius, id, q.damage, 0xff7a20);
      w.fx.screenFlash(0xff8030, 0.08, 100);
      if (cl) for (let i = 0; i < cl.count; i++) {
        const a = (i / cl.count) * Math.PI * 2 + rng.range(0, 1);
        const bx = x + Math.cos(a) * q.radius, by = y + Math.sin(a) * q.radius;
        w.schedule(0.15 + i * 0.07, () => this.explosion(bx, by, q.radius * 0.55, id, cl.damage, 0xffa040));
      }
    };
    let done = false;
    w.firePlayerProjectile({
      from: p, dir, speed: q.speed, range: 9, width: 0.4, pierce: 0, texture: 'player_arrow', tint: 0xff9040, scale: 1.2,
      onHit: (m) => { done = true; boom(m.x, m.y); },
      onEnd: (pr) => { if (!done) boom(pr.x, pr.y); },
    });
  }

  private trap(id: string, q: Prm, point: Vec, dir: Vec) {
    const w = this.w; const p = this.p;
    const n = Math.max(1, Math.round(q.traps));
    const c = this.ctrl.lastWalkableOnLine(p, clampTarget(p, point, q.range));
    const perp = { x: -dir.y, y: dir.x };
    for (let i = 0; i < n; i++) {
      const off = n === 1 ? 0 : (i - (n - 1) / 2) * 1.4;
      const x = c.x + perp.x * off, y = c.y + perp.y * off;
      if (!w.map.walkable(x, y)) continue;
      const s = tileToScreen(x, y);
      const sprite = this.scene.add.image(s.x, s.y, 'trap').setDepth(-3400);
      w.traps.push({
        x, y, r: q.radius, until: w.time + 20, sprite,
        onTrigger: () => {
          w.fx.ring(x, y, q.radius, 0xc0a060, 320, true);
          w.fx.spikes(x, y, 5); w.fx.shake(0.006, 120);
          for (const m of w.monstersInRadius(x, y, q.radius)) {
            if (!this.hit(m, id, q.damage, { knockback: 0, hitstop: 70, strong: true, ranged: true })) m.rootUntil = Math.max(m.rootUntil, w.time + q.root);
          }
        },
      });
    }
    // 덫은 최대 (설치 수 × 2)개
    while (w.traps.length > n * 2) { const t = w.traps.shift()!; t.sprite.destroy(); }
  }

  private disengage(id: string, q: Prm, aim: Vec) {
    const w = this.w; const p = this.p;
    const back = { x: -aim.x, y: -aim.y };
    const to = this.ctrl.lastWalkableOnLine(p, { x: p.x + back.x * q.distance, y: p.y + back.y * q.distance });
    const inv = this.mod(id, 'postInvuln');
    p.invulnUntil = Math.max(p.invulnUntil, w.time + 0.35 + (inv?.duration ?? 0));
    const n = Math.max(1, Math.round(q.arrows));
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? 0 : -10 + (20 * i) / (n - 1);
      this.arrow(id, this.rotate(aim, a), { speed: 18, range: 9, knockback: 0.5 }, q.damage, 0, 0.35, 0xa0e0b0);
    }
    p.motion = {
      fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: 0.22, arc: 14,
      onStep: () => w.fx.afterimage(p.view, 0xa0e0b0, 220),
      onEnd: () => w.fx.dust(p.x, p.y, 4, 0.8),
    };
  }

  private battleCry(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    p.buffs = p.buffs.filter((b) => b.id !== 'battle_cry');
    p.buffs.push({ id: 'battle_cry', until: w.time + q.duration, effects: [{ stat: 'damagePct', value: Math.round(q.damagePct) }] });
    w.markStatsDirty();
    for (let k = 0; k < 3; k++) w.schedule(k * 0.11, () => w.fx.ring(p.x, p.y, 2.5 + k * 1.2, 0xffc040, 500, k === 0));
    w.fx.sparks(p.x, p.y, 40, 0xffd060, 20, 1.6);
    w.fx.floatingText(p.x, p.y, p.view.height + 34, `공격력 +${Math.round(q.damagePct)}%`, '#ffc040', 18);
    w.fx.screenFlash(0xffc040, 0.18, 220); w.fx.shake(0.007, 220); w.fx.zoomPunch(0.04, 120);
    p.view.windup(200);
    const fear = this.mod(id, 'intimidate');
    for (const m of w.monstersInRadius(p.x, p.y, fear?.radius ?? 3)) {
      if (!m.isBoss) { m.knockVx = (m.x - p.x) * 3; m.knockVy = (m.y - p.y) * 3; m.knockT = 0.12; m.view.hitReact(m.x - p.x); }
      if (fear) { m.weakenUntil = w.time + q.duration; m.weakenPct = fear.weaken; }
    }
  }

  private taunt(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    const v = this.mod(id, 'vuln'); const dr = this.mod(id, 'tauntDr');
    let n = 0;
    for (const m of w.monstersInRadius(p.x, p.y, q.radius)) {
      m.tauntUntil = w.time + q.duration; m.aggro = true; n++;
      if (v) this.vuln(m, v.vuln, q.duration);
      w.fx.floatingText(m.x, m.y, m.view.height + 4, '!', '#ff7040', 18);
    }
    if (dr) { p.tauntDrUntil = w.time + q.duration; p.tauntDrPct = dr.dr; }
    for (let k = 0; k < 2; k++) w.schedule(k * 0.12, () => w.fx.ring(p.x, p.y, q.radius * (0.6 + k * 0.4), 0xff7040, 420, k === 0));
    w.fx.shake(0.006, 160);
    w.fx.floatingText(p.x, p.y, p.view.height + 30, `도발 ${n}`, '#ff9060', 16);
  }

  private warBanner(id: string, q: Prm) {
    const w = this.w; const p = this.p;
    const max = this.mod(id, 'twoBanners') ? 2 : 1;
    const s = tileToScreen(p.x, p.y);
    const sprite = this.scene.add.image(s.x, s.y, 'ring').setTint(0xffd040).setScale(q.radius * 1.15, q.radius * 1.15).setDepth(-3500).setBlendMode(Phaser.BlendModes.ADD);
    const flag = this.scene.add.image(s.x, s.y, 'banner').setOrigin(0.15, 1).setDepth(s.y + 1);
    w.banners.push({
      x: p.x, y: p.y, r: q.radius, until: w.time + q.duration, sprite, flag, slow: !!this.mod(id, 'bannerSlow'),
      effects: [{ stat: 'attackSpeedPct', value: Math.round(q.attackSpeedPct) }, { stat: 'hpRegen', value: q.hpRegen }],
    });
    while (w.banners.length > max) { const b = w.banners.shift()!; b.sprite.destroy(); b.flag.destroy(); }
    w.fx.ring(p.x, p.y, q.radius, 0xffd040, 400, true);
    w.fx.sparks(p.x, p.y, 40, 0xffe080, 14, 1.2);
  }

  private throwAxe(id: string, q: Prm, dir: Vec) {
    const w = this.w; const p = this.p;
    const tw = this.mod(id, 'threeWay'); const boom = this.mod(id, 'boomerang');
    const dirs = tw ? [-20, 0, 20].map((a) => this.rotate(dir, a)) : [dir];
    for (const d of dirs) {
      const fire = (from: Vec, dd: Vec, range: number, back: boolean) => w.firePlayerProjectile({
        from, dir: dd, speed: q.speed, range, width: 0.5, pierce: Math.round(q.pierce), texture: 'axe', spin: 18,
        onHit: (m) => { this.hit(m, id, q.damage * (tw?.damageMul ?? 1), { knockback: 0.6, hitstop: 60, strong: true }); w.fx.sparks(m.x, m.y, 30, 0xd0d8e0, 10, 1.1); },
        onEnd: !back && boom ? (pr) => { const bd = normDir(pr, p); fire({ x: pr.x, y: pr.y }, bd, Math.max(1.5, dist(pr, p)), true); } : undefined,
      });
      fire(p, d, q.range, false);
    }
  }

  // ================= 처치 시 =================
  onKill(m: Monster) {
    const w = this.w; const p = this.p;
    if (passiveOn('kill_haste')) {
      const q = passiveParams('kill_haste'); const atk = passiveMod('kill_haste', 'hasteAttack');
      p.hasteUntil = w.time + q.duration;
      p.buffs = p.buffs.filter((b) => b.id !== 'haste');
      p.buffs.push({ id: 'haste', until: p.hasteUntil, effects: [{ stat: 'moveSpeedPct', value: Math.round(q.moveSpeedPct) }, ...(atk ? [{ stat: 'attackSpeedPct' as const, value: atk.attackSpeedPct }] : [])] });
      w.markStatsDirty();
    }
    const hk = passiveMod('lifesteal', 'healOnKill');
    if (hk) w.healPlayer(p.maxHp * hk.pct / 100);
    const ex = this.mod('battle_cry', 'extendOnKill');
    const cry = p.buffs.find((b) => b.id === 'battle_cry');
    if (ex && cry && run.skills.includes('battle_cry')) cry.until += ex.seconds;
    if (m.markedUntil > w.time && this.mod('mark', 'spreadOnKill')) {
      const next = w.monsters.filter((o) => !o.dead && o !== m && dist(o, m) < 6).sort((a, b) => dist(a, m) - dist(b, m))[0];
      if (next) { this.castSingleMarkTransfer(m, next); }
    }
  }
  private castSingleMarkTransfer(from: Monster, to: Monster) {
    const w = this.w; const q = this.params('mark');
    to.markedUntil = w.time + q.duration; to.patternData.markCrit = from.patternData.markCrit ?? 0;
    this.vuln(to, q.vuln, q.duration);
    w.fx.beam(from.x, from.y, to.x, to.y, 0xff70d0, 3, 220);
    w.fx.ring(to.x, to.y, 1.0, 0xff70d0, 300, true);
  }
}

export function normDir(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x, dy = to.y - from.y; const d = Math.hypot(dx, dy);
  if (d < 0.01) return { x: 0.707, y: 0.707 };
  return { x: dx / d, y: dy / d };
}
export function clampTarget(from: Vec, to: Vec, max: number): Vec {
  const d = dist(from, to);
  if (d <= max) return { ...to };
  return { x: from.x + ((to.x - from.x) / d) * max, y: from.y + ((to.y - from.y) / d) * max };
}
