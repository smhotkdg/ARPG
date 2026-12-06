// v0.18.0 우클릭 행동: 발굴 → 보조구(막기·비추기) → 무기 특수(차지 강타·끌어당기기·정조준) → 밀쳐내기.
// 판정·수치는 core/rightClick.ts(+ data/rightClick.json), 몸체 자세는 view/animRules.ts RC_POSES (v0.19.0에서 그림만 교체).
import Phaser from 'phaser';
import { RC, RC_NAMES, RC_GLYPH, RC_STYLE, aimBonus, aimSway, blockedDamage, chargeStage, chargeStrike, inFrontArc, isParry, pullPlan, rcActionFor, type RcAction } from '../core/rightClick';
import { dist, tileToScreen, type Vec } from '../core/iso';
import { rng } from '../core/rng';
import { getSkill } from '../core/data';
import { isTwoHanded, weaponTypeOf } from '../core/weapons';
import { playSfx } from '../audio/sfx';
import { RC_POSES, chargeShakePx } from '../view/animRules';
import type { Monster, PlayerProjectile, Projectile } from './actors';
import type { World } from './World';
import type { PlayerController } from './PlayerController';
import type { DigSystem, DigSiteState } from './Dig';
import { run } from './RunState';

const DEG = Math.PI / 180;
interface Push { m: { x: number; y: number; radius: number }; vx: number; vy: number; left: number; isPlayer?: boolean }

export class RightClickSystem {
  /** 지금 장비·상황의 우클릭 행동 (누르고 있는 동안은 누른 순간의 행동으로 고정) */
  action: RcAction = 'kick';
  held = false;
  private active: RcAction | null = null;
  private pressedAt = -9;
  private parryCdUntil = 0;
  private kickCdUntil = 0;
  private pullCdUntil = 0;
  private chargeT = 0; private chargeStageNow = 0;
  private aimT = 0;
  private digSite: DigSiteState | null = null;
  private pushes: Push[] = [];
  private harpoon: { pr: PlayerProjectile; pulled: Monster | null; until: number } | null = null;
  private gfx: Phaser.GameObjects.Graphics;
  private revealT = 0;
  /** 비추기로 정체가 드러난 위험 오브젝트 표시 */
  private marks: { m: Monster; img: Phaser.GameObjects.Image }[] = [];
  /** 검증용 카운터 */
  readonly counters = { parries: 0, blocks: 0, guardBreaks: 0, reflects: 0, charges: [] as number[], pulls: 0, bossPulls: 0, kicks: 0, aimHeld: 0, litMonsters: 0, revealedTraps: 0, revealedHazards: 0, oilUsed: 0, fails: 0 };
  /** 연결 (GameScene) */
  revealTraps: ((from: Vec, dir: Vec, range: number, halfRad: number) => number) | null = null;

  constructor(private scene: Phaser.Scene, private w: World, private ctrl: PlayerController, private dig: DigSystem | null) {
    this.gfx = scene.add.graphics().setDepth(-3320);
    w.guard = (amount, type, source, from, proj) => this.guard(amount, type, source, from, proj);
    w.rcPose = () => this.pose();
    w.rcAim = () => (this.active === 'aim' && this.held ? aimBonus(this.aimT, this.w.player.stats.aimCritDamagePct ?? 0) : null);
    ctrl.rc = { moveMul: () => this.moveMul(), blocksAttack: () => this.blocksAttack(), onDash: () => this.onDash(), aiming: () => this.active === 'aim' && this.held };
  }

  private get p() { return this.w.player; }
  /** 커서(타일)를 향한 정규화 방향 */
  private aimDir(): Vec { return this.ctrl.aimDir(); }

  /** 장비·위치로 지금 행동 다시 고르기 (발굴 흔적 위 + 손이 닿는 거리면 발굴) */
  resolve(): RcAction {
    const wpn = run.equipment.weapon;
    const site = this.dig?.siteAt(this.ctrl.pointerTile, this.p) ?? null;
    return rcActionFor(run.equipment, weaponTypeOf(wpn), !!wpn && isTwoHanded(wpn), !!site);
  }
  /** 장비만 보고 정한 행동 (발굴 제외) — HUD·튜토리얼 */
  equipAction(): RcAction { const wpn = run.equipment.weapon; return rcActionFor(run.equipment, weaponTypeOf(wpn), !!wpn && isTwoHanded(wpn), false); }

  // ================= 입력 =================
  down() {
    const p = this.p; const w = this.w;
    if (p.dead || this.held || this.ctrl.inputBlocked() || this.ctrl.attackBlocked()) return;
    this.ctrl.updatePointer();
    const a = this.resolve();
    this.action = a; this.held = true; this.pressedAt = w.time;
    switch (a) {
      case 'dig': {
        const s = this.dig!.siteAt(this.ctrl.pointerTile, p);
        if (!s) { this.held = false; return; }
        this.active = 'dig'; this.digSite = s;
        p.path = []; p.pending = null; this.ctrl.cancelPickup();
        this.dig!.press(s);
        return;
      }
      case 'block': this.active = 'block'; p.pending = null; playSfx('block', { vol: 0.4, pitch: 1.4 }); return;
      case 'light':
        if (run.oil <= 0.5) { this.fail('기름 없음'); this.held = false; return; }
        this.active = 'light'; this.revealT = 0; return;
      case 'charge': this.active = 'charge'; this.chargeT = 0; this.chargeStageNow = 0; p.pending = null; return;
      case 'aim': this.active = 'aim'; this.aimT = 0; return;
      case 'pull': this.held = false; this.pull(); return;
      case 'kick': this.held = false; this.kick(); return;
    }
  }
  up() {
    if (!this.held) return;
    this.held = false;
    const a = this.active; this.active = null;
    if (a === 'charge') this.releaseCharge();
    else if (a === 'dig') this.dig?.release();
    this.gfx.clear();
  }
  /** 구르기: 차지·정조준·막기 해제, 발굴 중단 */
  onDash() {
    if (this.active === 'charge' && this.chargeT > 0.1) this.w.fx.floatingText(this.p.x, this.p.y, this.p.view.height + 6, '차지 취소', '#c0c0c0', 12);
    if (this.active === 'dig') this.dig?.interrupt('구르기 — 발굴 중단');
    if (this.active && this.active !== 'aim' && this.active !== 'light') { this.active = null; this.held = false; }
  }
  /** 이동 속도 배율: 막기 50% · 차지 40% · 정조준 40% · 발굴 0 */
  moveMul() {
    if (!this.held || !this.active) return 1;
    switch (this.active) {
      case 'block': return RC.block.moveMul;
      case 'charge': return RC.charge.moveMul;
      case 'aim': return RC.aim.moveMul;
      case 'dig': return 0;
      default: return 1;
    }
  }
  /** 막기·차지·발굴 중에는 좌클릭 공격이 나가지 않는다 */
  blocksAttack() { return this.held && (this.active === 'block' || this.active === 'charge' || this.active === 'dig'); }

  private fail(msg: string) {
    const p = this.p; this.counters.fails++;
    this.w.fx.floatingText(p.x, p.y, p.view.height + 8, msg, '#c8c8c8', 13);
    playSfx('fail');
  }

  // ================= 몸체 자세 · 바라볼 방향 =================
  private pose() {
    if (!this.held || !this.active) return null;
    const p = this.p;
    const faceTo = (t: Vec) => { const s = tileToScreen(t.x - p.x, t.y - p.y); return Math.hypot(s.x, s.y) > 0.5 ? s : null; };
    if (this.active === 'dig') {
      const s = this.digSite; const r = this.dig?.active;
      const P = RC_POSES.dig;
      // 바늘이 돌 때만 내려치기 반복, 쉴 때는 들어 올린 자세
      return { hold: { anim: P.anim, frame: P.frame, loopFps: r?.phase === 'spin' ? P.loopFps : undefined }, rc: { kind: 'dig' as const, stage: r?.phase === 'spin' ? 1 : 0 }, face: s ? faceTo(s) : null };
    }
    const P = RC_POSES[this.active];
    return { hold: { anim: P.anim, frame: P.frame, shake: this.active === 'charge' ? chargeShakePx(this.chargeStageNow) : undefined }, rc: { kind: this.active, stage: this.active === 'charge' ? this.chargeStageNow : 0 }, face: faceTo(this.ctrl.pointerTile) };
  }

  // ================= 막기 · 패링 =================
  private guard(amount: number, _type: string, source: Monster | null, from: Vec, proj: Projectile | null): number | null {
    const p = this.p; const w = this.w;
    if (!this.held || this.active !== 'block' || p.motion) return amount;
    const ad = this.aimDir();
    if (!inFrontArc(Math.atan2(ad.y, ad.x), Math.atan2(from.y - p.y, from.x - p.x))) return amount;
    // v0.19.1 예비동작이 아주 짧은 몬스터(스카라베 떼 0.18초)는 몬스터 데이터 parryWindowBonus만큼 패링 창을 넓힌다
    const bonus = source?.def.parryWindowBonus ?? 0;
    if (isParry(this.pressedAt, w.time, RC.block.parryWindow + bonus) && w.time >= this.parryCdUntil) { this.parry(source, proj, from); return null; }
    const cost = RC.block.manaPerBlock;
    if (p.mana < cost) {
      // 기력이 모자라면 방어가 뚫린다: 피해 그대로 + 짧은 경직
      this.counters.guardBreaks++;
      p.slowUntil = Math.max(p.slowUntil, w.time + RC.block.guardBreakStun);
      w.fx.floatingText(p.x, p.y, p.view.height + 10, '방어 뚫림!', '#ff8060', 14);
      return amount;
    }
    p.mana -= cost; this.counters.blocks++;
    w.fx.sparks(p.x + ad.x * 0.35, p.y + ad.y * 0.35, 34, 0xa0d0ff, 7, 1);
    playSfx('block');
    p.view.attackLunge(-tileToScreen(ad.x, ad.y).x / 40, -tileToScreen(ad.x, ad.y).y / 40, 4, 60);
    return blockedDamage(amount, p.stats.blockDrPct ?? 0);
  }
  private parry(source: Monster | null, proj: Projectile | null, from: Vec) {
    const p = this.p; const w = this.w; const s = p.stats;
    this.counters.parries++;
    this.parryCdUntil = w.time + RC.block.parryCooldown;
    p.sureCritUntil = w.time + RC.block.parryCritSec;
    if (s.parryHealPct > 0) w.healPlayer(p.maxHp * s.parryHealPct / 100);
    // 금속음 · 섬광
    playSfx('parry');
    w.fx.screenFlash(0xffffff, 0.16, 120);
    w.rig?.playRc('parry');
    w.fx.ring(p.x, p.y, 1.1, 0xe8f4ff, 260, true);
    w.fx.sparks(p.x + (from.x - p.x) * 0.3, p.y + (from.y - p.y) * 0.3, 36, 0xffffff, 16, 1.4);
    w.fx.callout(p.x, p.y, p.view.height + 14, '패링!', '#e8f4ff');
    w.hitstop(90);
    if (proj) {
      // 투사체 반사: 쏜 몬스터 쪽으로 되돌린다
      this.counters.reflects++;
      const tgt = proj.from && !proj.from.dead ? proj.from : null;
      const dx = tgt ? tgt.x - p.x : -proj.vx, dy = tgt ? tgt.y - p.y : -proj.vy; const d = Math.hypot(dx, dy) || 1;
      w.firePlayerProjectile({
        from: p, dir: { x: dx / d, y: dy / d }, speed: RC.block.reflectSpeed, range: 10, width: 0.4, texture: 'arrow', tint: 0xe8f4ff,
        onHit: (m) => { w.playerHit(m, RC.block.reflectDamagePct / 100, { ranged: true, strong: true, knockback: 0.4, color: '#e8f4ff' }); },
      });
    }
    if (source && !source.dead) {
      if (source.stagger) w.parryStagger(source, RC.block.parryStaggerPct);
      if (!source.isBoss) { this.ctrl.runner.stun(source, RC.block.parryStun); source.windup = 0; }
      source.view.hitReact(source.x - p.x, true);
    }
    this.w.emit('parried');
  }

  // ================= 차지 강타 =================
  private releaseCharge() {
    const p = this.p; const w = this.w;
    if (this.chargeT < RC.charge.minSec) return;
    const stage = chargeStage(this.chargeT, p.stats.chargeSpeedPct ?? 0);
    const st = chargeStrike(stage);
    this.counters.charges.push(stage);
    const dir = this.aimDir(); const runner = this.ctrl.runner;
    const mainId = runner.mainId(); const def = getSkill(mainId);
    const color = Phaser.Display.Color.HexStringToColor(def.color ?? '#ffd080').color;
    const cx = p.x + dir.x * 0.6, cy = p.y + dir.y * 0.6;
    const half = (RC.charge.arcDeg / 2) * DEG;
    const stMul = st.staggerMul * (1 + (p.stats.chargeStaggerPct ?? 0) / 100);
    for (const m of [...w.monsters]) {
      if (m.dead || !runner.inCone(m, p.x, p.y, dir, st.radius, half)) continue;
      const killed = runner.hit(m, mainId, st.damagePct, { strong: stage >= 2, knockback: 0.4 + stage * 0.15, hitstop: 60 + stage * 20, staggerMul: stMul });
      if (!killed && st.knockdown && !m.breakable) w.knockdown(m, RC.charge.knockdownSec);
    }
    // 연출: 단계가 높을수록 크게 (주력 스킬 계열 색)
    w.fx.ring(cx, cy, st.radius, color, 320 + stage * 60, true);
    w.fx.ring(cx, cy, st.radius * 1.15, 0xfff0c0, 300);
    w.fx.crack(cx, cy);
    w.fx.dust(cx, cy, 4 + stage * 2, 1 + stage * 0.2);
    w.fx.shake(0.004 + stage * 0.002, 120 + stage * 30);
    if (stage >= 3) { w.fx.zoomPunch(0.03, 110); w.fx.callout(p.x, p.y, p.view.height + 10, '최대 차지!', '#ffd25a'); }
    playSfx('skill_slam', { vol: 0.8 + stage * 0.15 });
    this.w.rig?.play('heavy', 0.3);
    p.attackCd = Math.max(p.attackCd, RC.charge.recoverSec);
    const sp = tileToScreen(dir.x, dir.y); const l = Math.hypot(sp.x, sp.y) || 1;
    p.view.attackLunge(sp.x / l, sp.y / l, 16 + stage * 4, 90);
  }

  // ================= 끌어당기기 =================
  private pullTarget(): Monster | null {
    const p = this.p; const R = RC.pull;
    const h = this.ctrl.hovered;
    if (h && !h.dead && !h.breakable && dist(p, h) <= R.range + h.radius) return h;
    let best: Monster | null = null, bd = R.assistRadius;
    for (const m of this.w.monsters) {
      if (m.dead || m.breakable || dist(p, m) > R.range + m.radius) continue;
      const d = Math.hypot(m.x - this.ctrl.pointerTile.x, m.y - this.ctrl.pointerTile.y);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  private pull() {
    const p = this.p; const w = this.w; const R = RC.pull;
    if (w.time < this.pullCdUntil) { this.fail(`끌어당기기 — ${(this.pullCdUntil - w.time).toFixed(1)}초`); return; }
    if (p.motion || p.swing) { this.fail('지금은 못 던짐'); return; }
    const t = this.pullTarget();
    if (!t) { this.fail('끌어당길 대상 없음'); return; }
    this.pullCdUntil = w.time + R.cooldown * (1 - (p.stats.pullCdPct ?? 0) / 100);
    const dx = t.x - p.x, dy = t.y - p.y; const d = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / d, y: dy / d };
    playSfx('harpoon');
    this.w.rig?.playRc('pull');
    const pr = w.firePlayerProjectile({
      from: p, dir, speed: R.speed, range: R.range + 0.6, width: 0.45, pierce: 0, texture: 'bullet', tint: 0xd8d0c0, scale: 1.4,
      onHit: (m) => { if (!m.breakable) this.doPull(m); else w.damageMonster(m, 1, { from: p }); },
    });
    this.harpoon = { pr, pulled: null, until: w.time + R.range / R.speed + 0.1 };
  }
  private doPull(m: Monster) {
    const p = this.p; const w = this.w; const R = RC.pull;
    this.counters.pulls++;
    const d = dist(p, m);
    const kind = m.isBoss ? 'boss' : m.isElite ? 'elite' : 'normal';
    const plan = pullPlan(d - m.radius, kind);
    this.ctrl.runner.hit(m, this.ctrl.runner.mainId(), R.damagePct, { knockback: 0, hitstop: 50 });
    if (m.dead) return;
    const ux = (m.x - p.x) / (d || 1), uy = (m.y - p.y) / (d || 1);
    if (plan.who === 'player') {
      // 보스: 내가 보스 쪽으로 끌려간다
      this.counters.bossPulls++;
      const to = this.ctrl.lastWalkableOnLine(p, { x: p.x + ux * plan.dist, y: p.y + uy * plan.dist });
      p.motion = { fromX: p.x, fromY: p.y, toX: to.x, toY: to.y, t: 0, dur: R.pullSec * 1.4, arc: 0, onStep: () => w.fx.afterimage(p.view, 0xd8d0c0, 140) };
      w.fx.callout(p.x, p.y, p.view.height + 8, '끌려간다!', '#d8d0c0');
    } else if (plan.dist > 0.05) {
      this.pushes.push({ m, vx: -ux * plan.dist / R.pullSec, vy: -uy * plan.dist / R.pullSec, left: R.pullSec });
      m.windup = 0;
    }
    const stun = p.stats.pullStunSec ?? 0;
    if (stun > 0 && plan.who === 'target') this.ctrl.runner.stun(m, stun);
    this.harpoon = this.harpoon ? { ...this.harpoon, pulled: m, until: w.time + R.pullSec + 0.1 } : null;
    w.fx.sparks(m.x, m.y, m.view.height * 0.5, 0xd8d0c0, 8, 1);
    playSfx('hit_pierce');
  }

  // ================= 밀쳐내기 =================
  private kick() {
    const p = this.p; const w = this.w; const K = RC.kick;
    if (w.time < this.kickCdUntil) { this.fail(`밀쳐내기 — ${(this.kickCdUntil - w.time).toFixed(1)}초`); return; }
    if (p.motion || p.swing) return;
    this.kickCdUntil = w.time + K.cooldown;
    this.counters.kicks++;
    const dir = this.aimDir(); const half = (K.arcDeg / 2) * DEG;
    const bonus = 1 + (p.stats.kickPushPct ?? 0) / 100;
    this.w.rig?.playRc('kick');
    const sp = tileToScreen(dir.x, dir.y); const l = Math.hypot(sp.x, sp.y) || 1;
    p.view.attackLunge(sp.x / l, sp.y / l, 14, 80);
    playSfx('kick');
    w.fx.slash(p.x + dir.x * 0.6, p.y + dir.y * 0.6, 26, Math.atan2(sp.y, sp.x), 0xf0e0c0, 0.7, 120, 1);
    for (const m of [...w.monsters]) {
      if (m.dead || !this.ctrl.runner.inCone(m, p.x, p.y, dir, K.range, half)) continue;
      if (m.breakable) { w.damageMonster(m, 1, { from: p }); continue; }
      w.playerHit(m, K.damagePct / 100 * bonus, { knockback: 0, hitstop: 45, procs: false });
      if (m.dead) continue;
      this.ctrl.runner.stun(m, K.stun);
      if (!m.isBoss) {
        const dx = m.x - p.x, dy = m.y - p.y; const d = Math.hypot(dx, dy) || 1;
        const push = K.push * bonus * (m.isElite ? 0.6 : 1);
        this.pushes.push({ m, vx: dx / d * push / K.pushSec, vy: dy / d * push / K.pushSec, left: K.pushSec });
        m.windup = 0;
      }
    }
  }

  // ================= 매 프레임 =================
  update(dt: number) {
    const p = this.p; const w = this.w; const g = this.gfx;
    g.clear();
    // 밀어내기·당기기 (벽에서 멈춤)
    for (const ps of this.pushes) {
      const k = Math.min(dt, ps.left); ps.left -= dt;
      w.moveActor(ps.m as never, ps.vx * k, ps.vy * k);
    }
    this.pushes = this.pushes.filter((ps) => ps.left > 0 && !(ps.m as Monster).dead);
    // 작살 줄
    if (this.harpoon) {
      const h = this.harpoon; const end = h.pulled && !h.pulled.dead ? h.pulled : !h.pr.ended ? h.pr : null;
      if (!end || w.time > h.until) this.harpoon = null;
      else {
        const a = tileToScreen(p.x, p.y); const b = tileToScreen(end.x, end.y);
        g.lineStyle(2, 0x2a2018, 0.9).lineBetween(a.x, a.y - 30, b.x, b.y - 28);
        g.lineStyle(1, 0xd8c8a8, 0.9).lineBetween(a.x, a.y - 30, b.x, b.y - 28);
      }
    }
    for (const mk of this.marks) if (mk.m.dead) mk.img.destroy();
    this.marks = this.marks.filter((mk) => !mk.m.dead);
    if (!this.held) {
      if (!p.dead) this.action = this.resolve();
      return;
    }
    if (p.dead || this.ctrl.inputBlocked()) { this.up(); return; }
    // 장비가 바뀌어 행동이 달라지면 끝낸다 (발굴은 위치 행동이라 제외)
    if (this.active && this.active !== 'dig' && this.equipAction() !== this.active) { this.up(); return; }
    switch (this.active) {
      case 'block': this.drawBlock(); break;
      case 'light': this.updateLight(dt); break;
      case 'charge': this.updateCharge(dt); break;
      case 'aim': this.aimT += dt; this.counters.aimHeld += dt; this.drawAim(); break;
      case 'dig': if (!this.dig?.digging) { this.held = false; this.active = null; } break;
    }
  }
  private drawBlock() {
    const p = this.p; const g = this.gfx; const d = this.aimDir(); const a0 = Math.atan2(d.y, d.x); const half = (RC.block.arcDeg / 2) * DEG;
    const parryOpen = isParry(this.pressedAt, this.w.time) && this.w.time >= this.parryCdUntil;
    const pts: Phaser.Math.Vector2[] = [];
    for (let k = 0; k <= 16; k++) { const a = a0 - half + (2 * half * k) / 16; const s = tileToScreen(p.x + Math.cos(a) * 0.9, p.y + Math.sin(a) * 0.9); pts.push(new Phaser.Math.Vector2(s.x, s.y)); }
    g.lineStyle(parryOpen ? 4 : 2.5, parryOpen ? 0xffffff : 0x9fc8ff, parryOpen ? 1 : 0.75).strokePoints(pts, false);
  }
  private updateLight(dt: number) {
    const p = this.p; const w = this.w; const L = RC.light; const g = this.gfx;
    const use = L.oilPerSec * (1 - (p.stats.oilEfficiencyPct ?? 0) / 100) * dt;
    run.oil = Math.max(0, run.oil - use); this.counters.oilUsed += use;
    if (run.oil <= 0) { this.fail('기름이 떨어졌다'); this.up(); return; }
    const d = this.aimDir(); const half = (L.arcDeg / 2) * DEG; const a0 = Math.atan2(d.y, d.x);
    // 빛 부채꼴 (가산 합성)
    const pts: Phaser.Math.Vector2[] = [];
    const s0 = tileToScreen(p.x, p.y); pts.push(new Phaser.Math.Vector2(s0.x, s0.y));
    for (let k = 0; k <= 14; k++) { const a = a0 - half + (2 * half * k) / 14; const s = tileToScreen(p.x + Math.cos(a) * L.range, p.y + Math.sin(a) * L.range); pts.push(new Phaser.Math.Vector2(s.x, s.y)); }
    g.fillStyle(0xffd080, 0.2 + Math.sin(w.time * 9) * 0.02).fillPoints(pts, true);
    g.lineStyle(1, 0xffe0a0, 0.35).strokePoints(pts, true);
    let lit = 0;
    for (const m of w.monsters) {
      if (m.dead || !this.ctrl.runner.inCone(m, p.x, p.y, d, L.range, half)) continue;
      m.litUntil = w.time + 0.2; lit++;
      if (m.breakable?.hazard && !m.patternData.revealed) {
        // 위험한 파괴 오브젝트: 정체를 드러낸다 (붉은 기운 + 경고)
        m.patternData.revealed = 1; this.counters.revealedHazards++;
        const sp = tileToScreen(m.x, m.y);
        const mark = this.scene.add.image(sp.x, sp.y, 'ring').setTint(m.breakable.hazard === 'gas' ? 0x90ff60 : 0xc060ff).setScale(0.7, 0.7).setDepth(-3500).setBlendMode(Phaser.BlendModes.ADD);
        this.scene.tweens.add({ targets: mark, alpha: 0.35, duration: 500, yoyo: true, repeat: -1 });
        this.marks.push({ m, img: mark });
        w.fx.floatingText(m.x, m.y, 34, m.breakable.hazard === 'gas' ? '독가스 단지!' : '저주받은 항아리!', '#ff9a7a', 12);
        playSfx('lantern_reveal');
      }
    }
    this.counters.litMonsters = Math.max(this.counters.litMonsters, lit);
    this.revealT -= dt;
    if (this.revealT <= 0) {
      this.revealT = 0.15;
      this.dig?.revealInCone(p, d, L.range, half);
      this.counters.revealedTraps += this.revealTraps?.(p, d, L.range, half) ?? 0;
    }
  }
  private updateCharge(dt: number) {
    const p = this.p; const w = this.w; const C = RC.charge; const g = this.gfx;
    this.chargeT = Math.min(C.maxSec, this.chargeT + dt);
    const st = chargeStage(this.chargeT, p.stats.chargeSpeedPct ?? 0);
    if (st > this.chargeStageNow) {
      this.chargeStageNow = st;
      playSfx('charge_step', { pitch: 1 + st * 0.18 });
      w.fx.ring(p.x, p.y, 0.6 + st * 0.15, [0xffe0a0, 0xffc060, 0xff8a30][st - 1] ?? 0xffffff, 220, true);
      if (st >= C.stages.length) w.fx.sparks(p.x, p.y, 30, 0xffd25a, 10, 1.2);
    }
    // 3단계 빛: 발밑 원이 단계마다 밝아지고 커진다 + 진행 원호
    const s = tileToScreen(p.x, p.y);
    const col = [0x9a8060, 0xffe0a0, 0xffc060, 0xff8a30][st];
    g.fillStyle(col, 0.12 + st * 0.08).fillEllipse(s.x, s.y, 50 + st * 10, 25 + st * 5);
    const frac = this.chargeT / C.maxSec;
    g.lineStyle(3, col, 0.9).beginPath().arc(s.x, s.y - p.view.height - 14, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac).strokePath();
    // 사거리 미리보기 (그 단계의 반경)
    const r = chargeStrike(st).radius; const d = this.aimDir(); const a0 = Math.atan2(d.y, d.x); const half = (C.arcDeg / 2) * DEG;
    const pts: Phaser.Math.Vector2[] = [new Phaser.Math.Vector2(s.x, s.y)];
    for (let k = 0; k <= 16; k++) { const a = a0 - half + (2 * half * k) / 16; const q = tileToScreen(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); pts.push(new Phaser.Math.Vector2(q.x, q.y)); }
    g.lineStyle(1.5, col, 0.6).strokePoints(pts, true);
  }
  private drawAim() {
    const p = this.p; const g = this.gfx;
    const id = this.ctrl.runner.mainId(); const q = this.ctrl.runner.params(id);
    const range = (q.range ?? 9) * (1 + RC.aim.rangePct / 100);
    const d = this.aimDir(); const sway = aimSway(this.aimT) * DEG;
    const dx = d.x * Math.cos(sway) - d.y * Math.sin(sway), dy = d.x * Math.sin(sway) + d.y * Math.cos(sway);
    const a = tileToScreen(p.x, p.y); const b = tileToScreen(p.x + dx * range, p.y + dy * range);
    const settled = this.aimT >= RC.aim.settleSec;
    g.lineStyle(1.5, settled ? 0xff5040 : 0xffb090, settled ? 0.85 : 0.5).lineBetween(a.x, a.y - 30, b.x, b.y - 30);
    g.fillStyle(settled ? 0xff5040 : 0xffb090, 0.9).fillCircle(b.x, b.y - 30, 2.5);
  }

  // ================= HUD =================
  hud(): { action: RcAction; name: string; glyph: string; style: string; res: { kind: 'oil' | 'mana' | 'cd' | 'charge' | 'none'; frac: number; text: string }; active: boolean } {
    const a = this.held && this.active ? this.active : this.action; const w = this.w; const p = this.p;
    let res: { kind: 'oil' | 'mana' | 'cd' | 'charge' | 'none'; frac: number; text: string } = { kind: 'none', frac: 1, text: '' };
    if (a === 'light') res = { kind: 'oil', frac: run.oil / RC.light.oilMax, text: `기름 ${Math.round(run.oil)}` };
    else if (a === 'block') res = { kind: 'mana', frac: Math.min(1, p.mana / Math.max(1, RC.block.manaPerBlock * 5)), text: `기력 ${Math.floor(p.mana)}` };
    else if (a === 'kick') res = { kind: 'cd', frac: Math.max(0, (this.kickCdUntil - w.time) / RC.kick.cooldown), text: '' };
    else if (a === 'pull') res = { kind: 'cd', frac: Math.max(0, (this.pullCdUntil - w.time) / RC.pull.cooldown), text: '' };
    else if (a === 'charge' && this.held) res = { kind: 'charge', frac: this.chargeT / RC.charge.maxSec, text: `${this.chargeStageNow}단계` };
    return { action: a, name: RC_NAMES[a], glyph: RC_GLYPH[a], style: RC_STYLE[a], res, active: this.held };
  }
  /** 검증용 상태 */
  debugState() {
    return { action: this.action, active: this.active, held: this.held, oil: run.oil, chargeT: this.chargeT, stage: this.chargeStageNow, aimT: this.aimT, kickCd: Math.max(0, this.kickCdUntil - this.w.time), pullCd: Math.max(0, this.pullCdUntil - this.w.time), sureCrit: this.p.sureCritUntil > this.w.time, ...this.counters, charges: [...this.counters.charges] };
  }
  /** 기름통 (파괴 오브젝트) */
  addOil(n: number) { run.oil = Math.min(RC.light.oilMax, run.oil + n); const p = this.p; this.w.fx.floatingText(p.x, p.y, p.view.height + 8, `랜턴 기름 +${Math.round(n)}`, '#ffd080', 13); }
  rollBarrel(tier: string): number { const ch = RC.light.barrelChance[tier] ?? 0; if (!rng.chance(ch)) return 0; const [lo, hi] = RC.light.oilPerBarrel; return rng.int(lo, hi); }

  destroy() { this.gfx.destroy(); for (const mk of this.marks) mk.img.destroy(); this.w.guard = null; this.w.rcPose = null; this.w.rcAim = null; }
}
