// v0.18.0 발굴: 흔적(흙더미·숨은 흔적) 배치·드러내기, 타이밍 미니게임(바늘 게이지 3회), 소음으로 몬스터 끌어들이기, 보상·무너짐.
// 규칙·수치는 core/dig.ts + data/rightClick.json dig. 입력은 RightClickSystem이 press/release로 넘긴다.
import Phaser from 'phaser';
import { DIG, DIG_OUTCOME_TEXT, digDrops, digNoiseTargets, needleAngle, needleHit, needleZone, placeDigSites, rollDigOutcome, type NeedleZone } from '../core/dig';
import { RC } from '../core/rightClick';
import { depthOf, dist, tileToScreen, type Vec } from '../core/iso';
import { rng } from '../core/rng';
import { playSfx } from '../audio/sfx';
import type { Drop } from '../core/items';
import type { World } from './World';

export interface DigSiteState {
  id: number; x: number; y: number;
  hidden: boolean; revealed: boolean; done: boolean;
  /** 진행도: 끝낸 회차 수 · 성공 수 · 회차별 결과 (중단돼도 유지) */
  round: number; successes: number; results: boolean[];
  mound: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image;
}
interface DigRun { site: DigSiteState; phase: 'spin' | 'pause' | 'ready'; t: number; zone: NeedleZone; flash: { ok: boolean; at: number } | null; queued?: boolean }

let SITE_ID = 1;

export class DigSystem {
  readonly sites: DigSiteState[] = [];
  private run: DigRun | null = null;
  private gfx: Phaser.GameObjects.Graphics;
  /** 검증용 */
  readonly log = { started: 0, rounds: 0, hits: 0, finished: [] as { successes: number; outcome: string }[], interrupted: 0, revealed: 0, noise: 0 };
  /** 연결 (GameScene): 보상 드랍 · 튜토리얼 · 끝났을 때 */
  onReward: ((at: Vec, drops: Drop[]) => void) | null = null;
  onFirstSeen: (() => void) | null = null;
  onFinished: ((successes: number, outcome: string) => void) | null = null;
  /** 설정·장비 (GameScene이 매 프레임 갱신해도 되는 값) */
  opts: () => { assist: boolean; pickaxe: boolean; luckPct: number; magicFind: number; goldFind: number; depth: number } = () => ({ assist: false, pickaxe: false, luckPct: 0, magicFind: 0, goldFind: 0, depth: 1 });

  constructor(private scene: Phaser.Scene, private w: World, count: number) {
    ensureDigTextures(scene);
    for (const s of placeDigSites(w.map, rng, count)) this.add(s.x, s.y, s.hidden);
    this.gfx = scene.add.graphics().setDepth(1e7 - 40);
    w.on('playerDamaged', () => this.interrupt('피격 — 발굴 중단'));
  }

  /** 흔적 하나 추가 (디버그 장면에서도 사용) */
  add(x: number, y: number, hidden: boolean): DigSiteState {
    const p = tileToScreen(x, y);
    const mound = this.scene.add.image(p.x, p.y, 'dig_mound').setOrigin(0.5, 0.62).setDepth(depthOf(x, y, -0.3)).setAlpha(hidden ? 0 : 0.92);
    const glow = this.scene.add.image(p.x, p.y, 'glow').setTint(0xffe0a0).setBlendMode(Phaser.BlendModes.ADD).setDepth(-3500).setScale(0.9, 0.45).setAlpha(0);
    const s: DigSiteState = { id: SITE_ID++, x, y, hidden, revealed: !hidden, done: false, round: 0, successes: 0, results: [], mound, glow };
    this.sites.push(s);
    return s;
  }

  /** 드러내기 (랜턴 비추기 · 가까이 감) — 반짝임 */
  reveal(s: DigSiteState, how: 'near' | 'light') {
    if (s.revealed || s.done) return;
    s.revealed = true; this.log.revealed++;
    const fx = this.w.fx;
    this.scene.tweens.add({ targets: s.mound, alpha: 0.92, duration: 400 });
    s.glow.setAlpha(0.9);
    this.scene.tweens.add({ targets: s.glow, alpha: 0, duration: 1600, ease: 'Quad.easeIn' });
    fx.sparks(s.x, s.y, 10, 0xffe8a0, 10, 1.1);
    fx.floatingText(s.x, s.y, 26, how === 'light' ? '숨은 흔적!' : '흔적 발견', '#ffd890', 13);
    playSfx('lantern_reveal');
  }
  /** 부채꼴 안의 숨은 흔적 드러내기 (랜턴). dir = 타일 단위 정규화 */
  revealInCone(from: Vec, dir: Vec, range: number, halfRad: number) {
    for (const s of this.sites) {
      if (s.revealed || s.done) continue;
      const dx = s.x - from.x, dy = s.y - from.y; const d = Math.hypot(dx, dy);
      if (d > range) continue;
      if (d > 0.4 && Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y) / d))) > halfRad) continue;
      this.reveal(s, 'light');
    }
  }
  /** 손이 닿는(reach) 드러난 흔적 중 커서(타일)에서 0.9 안 */
  siteAt(cursor: Vec, player: Vec, reach = DIG_REACH()): DigSiteState | null {
    let best: DigSiteState | null = null, bd = 0.9;
    for (const s of this.sites) {
      if (!s.revealed || s.done) continue;
      const d = Math.hypot(s.x - cursor.x, s.y - cursor.y);
      if (d <= bd && dist(player, s) <= reach) { bd = d; best = s; }
    }
    return best;
  }
  /** 커서 아래 흔적 (거리 무관 — 커서 모양·안내용) */
  siteUnder(cursor: Vec) { return this.sites.find((s) => s.revealed && !s.done && Math.hypot(s.x - cursor.x, s.y - cursor.y) <= 0.9) ?? null; }
  get active() { return this.run; }
  get digging() { return !!this.run; }

  /** 우클릭 누름: 파기 시작 / 다음 회차 */
  press(s: DigSiteState) {
    if (s.done) return;
    if (this.run && this.run.site !== s) this.interrupt('');
    if (!this.run) {
      this.run = { site: s, phase: 'ready', t: 0, zone: { start: 0, width: 0 }, flash: null };
      this.log.started++;
      if (s.round === 0) this.w.fx.floatingText(s.x, s.y, 30, '발굴 시작 — 바늘이 빛나는 칸에 올 때 떼라', '#ffe0a0', 12);
    }
    const r = this.run;
    // v0.19.1 쉬는 시간(pause)에 누르면 버리지 않고, 누른 채로 있으면 준비되는 순간 다음 회차를 시작한다
    if (r.phase === 'pause') { r.queued = true; return; }
    if (r.phase !== 'ready') return;
    const o = this.opts();
    r.zone = digZone(r.site.round, o);
    r.phase = 'spin'; r.t = 0;
    this.noise(s);
    playSfx('dig');
    this.w.fx.dust(s.x, s.y, 3, 0.7);
  }
  /** 우클릭 뗌: 바늘 판정 */
  release() {
    const r = this.run; if (r) r.queued = false;
    if (!r || r.phase !== 'spin') return;
    this.judge(needleHit(needleAngle(r.t), r.zone));
  }
  private judge(ok: boolean) {
    const r = this.run!; const s = r.site;
    s.round++; s.results.push(ok); if (ok) s.successes++;
    this.log.rounds++; if (ok) this.log.hits++;
    r.phase = 'pause'; r.t = 0; r.flash = { ok, at: this.w.time };
    playSfx(ok ? 'dig_good' : 'dig_bad');
    this.w.fx.floatingText(s.x, s.y, 40, ok ? '좋아!' : '빗나감', ok ? '#a8ff90' : '#ff9a7a', 14);
    if (ok) this.w.fx.sparks(s.x, s.y, 12, 0xffe8a0, 8, 1);
  }
  /** 흙 소리: 반경 안 몬스터가 몰려온다 */
  private noise(s: DigSiteState) {
    const ms = digNoiseTargets(this.w.monsters, s);
    for (const m of ms) { if (!m.aggro) { m.aggro = true; if (m.aggroTime < 0) m.aggroTime = this.w.time; } }
    this.log.noise += ms.length;
    this.w.fx.ring(s.x, s.y, Math.min(DIG.noiseRadius, 3), 0xc89a5a, 500);
  }
  /** 중단 (피격·이동·구르기) — 진행도는 유지 */
  interrupt(msg: string) {
    const r = this.run; if (!r) return;
    this.run = null; this.gfx.clear();
    this.log.interrupted++;
    if (msg) this.w.fx.floatingText(r.site.x, r.site.y, 34, msg, '#ff9a7a', 13);
  }

  update(dt: number) {
    const p = this.w.player; const w = this.w;
    // 가까이 가면 숨은 흔적이 반짝이며 드러남 · 처음 보이면 튜토리얼
    for (const s of this.sites) {
      if (s.done) continue;
      const d = dist(p, s);
      if (!s.revealed && d <= DIG.revealRadius) this.reveal(s, 'near');
      if (s.revealed && d <= 6 && this.onFirstSeen) { const f = this.onFirstSeen; this.onFirstSeen = null; f(); }
      // 드러난 흔적은 가끔 흙먼지
      if (s.revealed && rng.chance(dt * 0.25)) w.fx.dust(s.x, s.y, 1, 0.3);
    }
    const r = this.run;
    if (!r) return;
    const s = r.site;
    if (p.dead || dist(p, s) > DIG_REACH() + 0.4 || p.motion) { this.interrupt(p.motion ? '구르기 — 발굴 중단' : '흔적에서 벗어남 — 발굴 중단'); return; }
    r.t += dt;
    if (r.phase === 'spin' && needleAngle(r.t) === null) this.judge(false);   // 한 바퀴 안에 떼지 않음
    else if (r.phase === 'pause') {
      const o = this.opts();
      if (r.t >= (o.pickaxe ? DIG.pickaxePause : DIG.roundPause)) {
        if (s.round >= DIG.rounds) this.finish(s);
        else { r.phase = 'ready'; r.t = 0; if (r.queued) { r.queued = false; this.press(s); } }
      }
    }
    if (this.run) this.draw();
  }

  /** 게이지: 흔적 위 작은 원 · 좋은 구간 · 바늘 · 회차 점 */
  private draw() {
    const r = this.run!; const s = r.site; const g = this.gfx; g.clear();
    const sp = tileToScreen(s.x, s.y); const cx = sp.x, cy = sp.y - 46; const R = 17;
    const toRad = (deg: number) => (deg - 90) * Math.PI / 180;   // 0° = 12시, 시계 방향
    g.fillStyle(0x140c06, 0.78).fillCircle(cx, cy, R + 5);
    g.lineStyle(4, 0x4a3a28, 1).beginPath().arc(cx, cy, R, 0, Math.PI * 2).strokePath();
    if (r.phase !== 'ready' || s.round > 0) {
      const z = r.zone;
      if (z.width > 0) {
        g.lineStyle(5, 0xffd25a, r.phase === 'spin' ? 1 : 0.45).beginPath().arc(cx, cy, R, toRad(z.start), toRad(z.start + z.width)).strokePath();
      }
    }
    if (r.phase === 'spin') {
      const a = toRad(needleAngle(r.t) ?? 360);
      g.lineStyle(2.5, 0xffffff, 1).lineBetween(cx, cy, cx + Math.cos(a) * (R + 2), cy + Math.sin(a) * (R + 2));
    } else if (r.phase === 'ready') {
      g.fillStyle(0xffe0a0, 0.6 + Math.sin(this.w.time * 8) * 0.3).fillTriangle(cx - 5, cy - 6, cx - 5, cy + 6, cx + 6, cy);   // '눌러라'
    }
    if (r.flash && this.w.time - r.flash.at < 0.35) g.lineStyle(3, r.flash.ok ? 0x90ff80 : 0xff6040, 1).strokeCircle(cx, cy, R + 7);
    g.fillStyle(0xffffff, 1).fillCircle(cx, cy, 2.5);
    // 회차 점 (성공 초록 · 실패 빨강 · 남은 것 회색)
    for (let i = 0; i < DIG.rounds; i++) {
      const res = s.results[i];
      g.fillStyle(res === undefined ? 0x6a5a48 : res ? 0x8cff70 : 0xff5a40, 1).fillCircle(cx - 12 + i * 12, cy + R + 11, 3.5);
    }
  }

  /** 3회 끝: 보상(바닥에 떨어짐) 또는 무너짐 */
  private finish(s: DigSiteState) {
    this.run = null; this.gfx.clear();
    s.done = true;
    const o = this.opts(); const w = this.w; const p = w.player;
    const outcome = rollDigOutcome(rng, s.successes, o.depth);
    this.log.finished.push({ successes: s.successes, outcome });
    s.mound.setTexture('dig_hole').setAlpha(0.95);
    this.scene.tweens.add({ targets: s.mound, alpha: 0, delay: 8000, duration: 1500 });
    w.fx.dust(s.x, s.y, 8, 1.1);
    const text = DIG_OUTCOME_TEXT[outcome] ?? outcome;
    if (s.successes <= 0) {
      w.fx.callout(s.x, s.y, 40, text, '#ff9a7a');
      w.fx.shake(0.008, 200);
      playSfx('wall_thud');
      if (outcome === 'scarabs') {
        const [lo, hi] = DIG.scarabCount; const n = rng.int(lo, hi);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2; const at = { x: s.x + Math.cos(a) * 0.7, y: s.y + Math.sin(a) * 0.7 };
          if (!w.map.walkableR(at.x, at.y, 0.2)) { at.x = s.x; at.y = s.y; }
          const m = w.spawnMonster(DIG.scarabMonster, at); m.aggro = true; m.aggroTime = w.time;
        }
      } else w.damagePlayer(p.maxHp * DIG.collapseDamagePct / 100, 'phys', null);
    } else {
      w.fx.callout(s.x, s.y, 40, `${text} (${s.successes}/${DIG.rounds})`, outcome === 'jackpot' ? '#ffb040' : '#ffe0a0');
      if (outcome === 'jackpot') { w.fx.screenFlash(0xffe0a0, 0.2, 220); w.fx.shake(0.006, 200); playSfx('jackpot'); } else playSfx('dropRare');
      w.fx.ring(s.x, s.y, 1.2, 0xffd25a, 500, true);
      const drops = digDrops(rng, s.successes, outcome, o.depth, { magicFind: o.magicFind, goldFind: o.goldFind });
      this.onReward?.({ x: s.x, y: s.y }, drops);
    }
    this.onFinished?.(s.successes, outcome);
  }

  /** 미니맵: 드러났고 아직 안 판 흔적 */
  minimapSites() { return this.sites.filter((s) => s.revealed && !s.done); }

  destroy() { this.gfx.destroy(); for (const s of this.sites) { s.mound.destroy(); s.glow.destroy(); } }
}

const DIG_REACH = () => RC.digReach;
/** 회차 구간 (보조·곡괭이·장비 행운) — core/dig 규칙, 게임 전역 rng */
const digZone = (round: number, o: { assist: boolean; pickaxe: boolean; luckPct: number }) => needleZone(rng, round, o);

/** 흙더미 · 판 구덩이 텍스처 (코드로 그림 — 아트 교체 지점) */
function ensureDigTextures(scene: Phaser.Scene) {
  if (!scene.textures.exists('dig_mound')) {
    const c = document.createElement('canvas'); c.width = 44; c.height = 24; const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(22, 16, 20, 7, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7a5a36'; g.beginPath(); g.ellipse(22, 13, 16, 7, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9a7446'; g.beginPath(); g.ellipse(20, 11, 10, 4.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#5a4026'; for (const [x, y] of [[12, 14], [28, 15], [24, 10], [16, 9], [31, 12]]) g.fillRect(x, y, 2, 1);
    g.fillStyle = '#c8b48a'; g.fillRect(25, 8, 3, 2);   // 흙 속 반짝 (도기 조각)
    scene.textures.addCanvas('dig_mound', c); scene.textures.get('dig_mound').setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
  if (!scene.textures.exists('dig_hole')) {
    const c = document.createElement('canvas'); c.width = 44; c.height = 24; const g = c.getContext('2d')!;
    g.fillStyle = '#6a4e30'; g.beginPath(); g.ellipse(22, 13, 18, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#20140a'; g.beginPath(); g.ellipse(22, 13, 12, 5, 0, 0, Math.PI * 2); g.fill();
    scene.textures.addCanvas('dig_hole', c); scene.textures.get('dig_hole').setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
}
