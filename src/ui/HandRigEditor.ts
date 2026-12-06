// v0.19.0 개발자 도구: 손 분리형 리그 동작 편집기 (?handrig 로 연다)
// 동작 선택 · 재생/일시정지/프레임 단위 이동 · 단계별 키프레임 슬라이더 · 무기 교체 · 8방향 미리보기 · handAnims.json 저장 · supportGrip 편집(무기 그림 클릭)
// 그림은 게임과 같은 규칙(view/handAnims.ts)으로 2D 캔버스에 그린다 (Phaser 없이).
import { anchors as anchorData } from '../view/playerSprites';
import { chibiMeta, weapons32 } from '../view/chibiSprites';
import {
  HAND, attackSchedule, gripClass, handPos, handsInFront, poseAngle, restPose, rotPoint, sampleAnim, weaponFlipped, weaponFrame,
  withPose, type HandData, type Pose,
} from '../view/handAnims';
import chibiPng from '../../assets/sprites/chibi/chibi.png?url';
import chibiJson from '../../assets/sprites/chibi/chibi.json?url';

const rotPngs = import.meta.glob('../../assets/sprites/chibi/*_rot32.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const flatPngs = import.meta.glob('../../assets/sprites/weapons/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const loadImg = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

type W = { grip: { x: number; y: number }; tip: { x: number; y: number }; size: [number, number]; twoHanded?: boolean; attackAnim?: string; supportGrip?: { x: number; y: number }; offhand?: boolean };
const POSE_KEYS: [keyof Pose, number, number, number][] = [
  ['ma', -180, 180, 1], ['mr', 0, 24, 0.5], ['mz', -6, 20, 0.5], ['oa', -180, 180, 1], ['or', 0, 24, 0.5], ['oz', -6, 20, 0.5],
  ['w', -200, 200, 1], ['lean', -30, 30, 1], ['sq', 0.6, 1.4, 0.01], ['push', -6, 6, 0.5], ['spin', -360, 360, 5],
  ['hide', 0, 1, 1], ['dark', 0, 1, 0.05], ['glow', 0, 1, 0.05], ['flash', 0, 1, 1], ['offFlash', 0, 1, 1],
];
const DIR8: [string, number][] = [['e', 0], ['se', 27], ['s', 90], ['sw', 153], ['w', 180], ['nw', -153], ['n', -90], ['ne', -27]];

export async function startHandRigEditor() {
  const data = JSON.parse(JSON.stringify(HAND)) as HandData;
  const anchors = JSON.parse(JSON.stringify(anchorData)) as { weapons: Record<string, W> };
  const atlas = await (await fetch(chibiJson)).json() as { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> };
  const chibi = await loadImg(chibiPng);
  const rot: Record<string, HTMLImageElement> = {}; const flat: Record<string, HTMLImageElement> = {};
  for (const id of Object.keys(weapons32)) rot[id] = await loadImg(rotPngs[`../../assets/sprites/chibi/${id}_rot32.png`]);
  for (const id of Object.keys(anchors.weapons)) { const u = flatPngs[`../../assets/sprites/weapons/${id}.png`]; if (u) flat[id] = await loadImg(u); }
  const fist = document.createElement('canvas'); { const n = data.rig.handSize; fist.width = fist.height = n; const g = fist.getContext('2d')!; const r = n / 2; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.hypot(x + 0.5 - r, y + 0.5 - r); if (d > r) continue; g.fillStyle = d > r - 1.05 ? data.rig.outline : y >= n - 2 ? data.rig.skinShade : data.rig.skin; g.fillRect(x, y, 1, 1); } }

  const st = { anim: 'slash', weapon: 'machete', off: '' as '' | 'shield' | 'lantern', aim: 27, t: 0, playing: true, speed: 0.5, phase: 0, dirty: false, total: 0.45 };
  document.body.style.cssText = 'margin:0;background:#1a1612;color:#e8dcc8;font:13px sans-serif;display:flex;height:100vh;overflow:hidden';
  const side = document.createElement('div'); side.style.cssText = 'width:330px;padding:10px;overflow:auto;border-right:1px solid #443;flex:none';
  const main = document.createElement('div'); main.style.cssText = 'flex:1;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px;overflow:auto';
  document.body.append(side, main);
  const big = document.createElement('canvas'); big.width = 520; big.height = 360; big.style.cssText = 'image-rendering:pixelated;background:#5a4a36;cursor:crosshair';
  const row8 = document.createElement('canvas'); row8.width = 8 * 120; row8.height = 120; row8.style.cssText = 'image-rendering:pixelated;background:#4a3c2c';
  const gripC = document.createElement('canvas'); gripC.style.cssText = 'image-rendering:pixelated;background:#2a2420;cursor:crosshair';
  const help = document.createElement('div'); help.style.cssText = 'opacity:.75;max-width:900px';
  help.textContent = '큰 그림: 마우스로 조준 방향 · Space 재생/정지 · ←/→ 한 프레임(1/60초) · 아래 무기 그림을 클릭하면 보조 손 위치(supportGrip) · 저장 = src/data/handAnims.json + weaponAnchors.json (개발 서버)';
  main.append(big, row8, gripC, help);

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css = '', text = '') => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const sel = (opts: string[], val: string, on: (v: string) => void) => { const s = el('select', 'width:100%;margin:2px 0 8px'); for (const o of opts) { const op = el('option'); op.value = o; op.textContent = o; s.append(op); } s.value = val; s.onchange = () => on(s.value); return s; };
  const status = el('div', 'margin-top:8px;color:#ffd27a');
  const phaseBox = el('div');

  const wIds = Object.keys(weapons32);
  side.append(el('b', '', '동작'), sel(Object.keys(data.anims).concat(Object.keys(data.holds).filter((k) => !k.startsWith('_')).map((k) => `hold:${k}`)), st.anim, (v) => { st.anim = v; st.t = 0; st.phase = 0; build(); }));
  side.append(el('b', '', '무기'), sel(wIds.concat(['(없음)']), st.weapon, (v) => { st.weapon = v; drawGrip(); }));
  side.append(el('b', '', '보조구'), sel(['', 'shield', 'lantern'], st.off, (v) => { st.off = v as typeof st.off; }));
  const spd = el('input'); spd.type = 'range'; spd.min = '0.05'; spd.max = '1'; spd.step = '0.05'; spd.value = String(st.speed); spd.oninput = () => { st.speed = +spd.value; };
  side.append(el('b', '', '재생 속도'), spd);
  const tot = el('input'); tot.type = 'range'; tot.min = '0.15'; tot.max = '1.2'; tot.step = '0.01'; tot.value = String(st.total); const totL = el('span', '', ` 공격 길이 ${st.total}s`);
  tot.oninput = () => { st.total = +tot.value; totL.textContent = ` 공격 길이 ${st.total}s (공격 속도 시험: 준비가 먼저 준다)`; };
  side.append(el('div', 'margin-top:6px'), tot, totL);
  const btns = el('div', 'display:flex;gap:4px;margin:8px 0');
  const b = (t: string, f: () => void) => { const x = el('button', 'flex:1;padding:6px', t); x.onclick = f; btns.append(x); return x; };
  b('⏯', () => { st.playing = !st.playing; }); b('◀', () => { st.playing = false; st.t = Math.max(0, st.t - 1 / 60); }); b('▶', () => { st.playing = false; st.t += 1 / 60; });
  side.append(btns, phaseBox);
  const save = el('button', 'width:100%;padding:8px;font-size:15px;margin-top:10px', '저장'); side.append(save, status);

  function build() {
    phaseBox.innerHTML = '';
    const isHold = st.anim.startsWith('hold:');
    const items = isHold ? [{ name: st.anim.slice(5), pose: data.holds[st.anim.slice(5)].pose, ph: null as null | { dur: number; ease?: string } }] : data.anims[st.anim].phases.map((p) => ({ name: p.name, pose: p.pose, ph: p }));
    items.forEach((it, i) => {
      const box = el('details', 'border:1px solid #554;margin:4px 0;padding:4px'); if (i === st.phase || isHold) box.open = true;
      box.append(el('summary', 'cursor:pointer', `${i + 1}. ${it.name}${it.ph && (it.ph as { strike?: boolean }).strike ? ' ⚔ 타격' : ''}`));
      if (it.ph) {
        const ph = it.ph;
        const d = el('input'); d.type = 'number'; d.step = '0.01'; d.value = String(ph.dur); d.style.width = '70px'; d.onchange = () => { ph.dur = +d.value; st.dirty = true; };
        const e = sel(['linear', 'quadIn', 'quadOut', 'cubicIn', 'cubicOut', 'sineInOut', 'bounceOut'], ph.ease ?? 'linear', (v) => { ph.ease = v; st.dirty = true; }); e.style.width = '120px';
        const r = el('div'); r.append('길이 ', d, ' 이징 ', e); box.append(r);
      }
      for (const [k, lo, hi, step] of POSE_KEYS) {
        const on = k in it.pose; const line = el('div', 'display:flex;align-items:center;gap:4px');
        const cb = el('input'); cb.type = 'checkbox'; cb.checked = on; cb.title = '끄면 쉬는 자세 값을 따름';
        const sl = el('input'); sl.type = 'range'; sl.min = String(lo); sl.max = String(hi); sl.step = String(step); sl.style.flex = '1';
        const rv = restPose('one', null)[k]; sl.value = String((it.pose as Record<string, number>)[k] ?? rv); sl.disabled = !on;
        const lb = el('span', 'width:86px', `${k} ${sl.value}`);
        cb.onchange = () => { if (cb.checked) (it.pose as Record<string, number>)[k] = +sl.value; else delete (it.pose as Record<string, number>)[k]; sl.disabled = !cb.checked; st.dirty = true; };
        sl.oninput = () => { (it.pose as Record<string, number>)[k] = +sl.value; lb.textContent = `${k} ${sl.value}`; st.dirty = true; st.phase = i; };
        line.append(cb, lb, sl); box.append(line);
      }
      phaseBox.append(box);
    });
  }

  // ---------- 그리기 (게임과 같은 규칙) ----------
  const wdef = () => (st.weapon in anchors.weapons ? anchors.weapons[st.weapon] : null);
  function poseAt(): { pose: Pose; trail: boolean } {
    const w = wdef(); const rest = restPose(gripClass(w), st.off || null, data);
    if (st.anim.startsWith('hold:')) return { pose: withPose(rest, data.holds[st.anim.slice(5)].pose), trail: false };
    const def = data.anims[st.anim]; const strike = def.phases.some((p) => p.strike) && ['slash', 'heavy', 'thrust', 'shoot', 'shoot_rifle'].includes(st.anim);
    const timing: Record<string, number> = { slash: 0.42, heavy: 0.56, thrust: 0.3, shoot: 0.22, shoot_rifle: 0.22 };
    const durs = strike ? attackSchedule(def, st.total, st.total * timing[st.anim]) : def.phases.map((p) => p.dur);
    const total = durs.reduce((a, c) => a + c, 0) + (def.loop ? 0 : 0.25);
    const tt = def.loop ? st.t : st.t % total;
    const s = sampleAnim(def, durs, tt, rest, rest); st.phase = s.phase;
    return { pose: s.pose, trail: s.trail };
  }
  function drawRig(g: CanvasRenderingContext2D, ox: number, oy: number, K: number, aim: number, pose: Pose, front0: boolean) {
    const w = wdef(); const mir = weaponFlipped(aim, Math.abs(aim) > 90); const front = handsInFront(aim, front0);
    const dir = DIR8.reduce((a, c) => (Math.abs(((aim - c[1]) % 360 + 540) % 360 - 180) < Math.abs(((aim - a[1]) % 360 + 540) % 360 - 180) ? c : a));
    const mirror: Record<string, string> = { sw: 'se', w: 'e', nw: 'ne' }; const draw = mirror[dir[0]] ?? dir[0]; const flip = !!mirror[dir[0]];
    const side = Math.cos(aim * Math.PI / 180) < 0 ? -1 : 1;
    const ux = Math.cos(aim * Math.PI / 180), uy = Math.sin(aim * Math.PI / 180) * data.rig.ySquash;
    const bx = Math.round(ux * pose.push), by = Math.round(uy * pose.push);
    const foot = chibiMeta.foot; const chest = chibiMeta.chest[draw];
    const cx = bx + (chest.x - foot[0]) * (flip ? -1 : 1), cy = by + Math.round((chest.y - foot[1]) * pose.sq);
    g.imageSmoothingEnabled = false;
    const body = () => {
      const f = atlas.frames[`idle_${draw}_0`].frame;
      g.save(); g.translate(ox + bx * K, oy + by * K); g.rotate((pose.lean + pose.spin) * side * Math.PI / 180);
      g.scale((flip ? -1 : 1) * (1 + (1 - pose.sq) * 0.6), pose.sq);
      if (pose.dark > 0) g.filter = `brightness(${1 - pose.dark})`;
      g.drawImage(chibi, f.x, f.y, f.w, f.h, -foot[0] * K, -foot[1] * K, f.w * K, f.h * K); g.restore();
    };
    const hide = pose.hide > 0.5;
    const mp = handPos(aim, pose.ma, pose.mr, pose.mz, mir, data.rig.ySquash); const mx = Math.round(cx + mp.x), my = Math.round(cy + mp.y);
    const op = handPos(aim, pose.oa, pose.or, pose.oz, mir, data.rig.ySquash); let sx = Math.round(cx + op.x), sy = Math.round(cy + op.y);
    const parts: (() => void)[] = [];
    let tipP: { x: number; y: number } | null = null;
    if (w && !hide && weapons32[st.weapon]) {
      const meta = weapons32[st.weapon]; const ang = poseAngle(aim, pose.w, mir); const f = weaponFrame(ang, mir, meta.dirs);
      const gp = rotPoint(meta.size, meta.cell, meta.dirs, f.frame, w.grip); const gx = f.flipX ? meta.cell - gp.x : gp.x;
      const pt = (q: { x: number; y: number }) => { const r = rotPoint(meta.size, meta.cell, meta.dirs, f.frame, q); return { x: mx + ((f.flipX ? meta.cell - r.x : r.x) - gx), y: my + (r.y - gp.y) }; };
      tipP = pt(w.tip);
      const two = w.twoHanded && (w.supportGrip); if (two && !st.anim.startsWith('hold:b') && !st.anim.startsWith('hold:l')) { const s2 = pt(w.supportGrip!); sx = Math.round(s2.x); sy = Math.round(s2.y); }
      parts.push(() => { g.save(); g.translate(ox + (mx - gx) * K, oy + (my - gp.y) * K); if (f.flipX) { g.translate(meta.cell * K, 0); g.scale(-1, 1); } g.drawImage(rot[st.weapon], f.frame * meta.cell, 0, meta.cell, meta.cell, 0, 0, meta.cell * K, meta.cell * K); g.restore(); });
    }
    if (st.off && !hide && !(w?.twoHanded)) {
      const id = st.off === 'shield' ? 'leather_shield' : 'storm_lantern'; const od = anchors.weapons[id] as W | undefined; const im = flat[id];
      if (od && im) parts.push(() => { g.save(); g.translate(ox + sx * K, oy + sy * K); if (side < 0) g.scale(-1, 1); if (pose.offFlash > 0.3) g.filter = 'brightness(3)'; g.drawImage(im, -(od.grip.x + 0.5) * K, -(od.grip.y + 0.5) * K, od.size[0] * K, od.size[1] * K); g.restore(); });
    }
    if (!hide) {
      const n = data.rig.handSize;
      parts.push(() => g.drawImage(fist, ox + (sx - n / 2) * K, oy + (sy - n / 2) * K, n * K, n * K));
      parts.push(() => g.drawImage(fist, ox + (mx - n / 2) * K, oy + (my - n / 2) * K, n * K, n * K));
    }
    if (front) { body(); parts.forEach((p) => p()); } else { parts.forEach((p) => p()); body(); }
    return tipP;
  }

  const trail: { x: number; y: number; a: number }[] = [];
  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (st.playing) st.t += dt * st.speed;
    const { pose, trail: on } = poseAt();
    const g = big.getContext('2d')!; g.clearRect(0, 0, big.width, big.height);
    g.fillStyle = '#00000040'; g.beginPath(); g.ellipse(260, 250, 60, 24, 0, 0, Math.PI * 2); g.fill();
    const K = 5; const tip = drawRig(g, 260, 250, K, st.aim, pose, true);
    if (on && tip) trail.push({ x: 260 + tip.x * K, y: 250 + tip.y * K, a: 1 });
    for (const p of trail) p.a -= dt * st.speed / data.rig.trailSec;
    while (trail.length && trail[0].a <= 0) trail.shift();
    for (let i = 1; i < trail.length; i++) { g.strokeStyle = `rgba(255,240,208,${trail[i].a})`; g.lineWidth = 6 * trail[i].a; g.beginPath(); g.moveTo(trail[i - 1].x, trail[i - 1].y); g.lineTo(trail[i].x, trail[i].y); g.stroke(); }
    g.fillStyle = '#ffd27a'; g.fillText(`${st.anim} · t=${st.t.toFixed(3)}s · 단계 ${st.phase + 1} · 조준 ${st.aim.toFixed(0)}°${st.dirty ? ' · 저장 안 됨' : ''}`, 8, 16);
    const g8 = row8.getContext('2d')!; g8.clearRect(0, 0, row8.width, row8.height);
    DIR8.forEach(([n, a], i) => { g8.fillStyle = '#ffffff60'; g8.fillText(n, i * 120 + 4, 12); drawRig(g8, i * 120 + 60, 92, 2, a, poseAtAim(a), a > 0); });
    requestAnimationFrame(frame);
  }
  const poseAtAim = (a: number) => { void a; return poseAt().pose; };
  big.onmousemove = (e) => { const r = big.getBoundingClientRect(); st.aim = Math.atan2(e.clientY - r.top - 200, e.clientX - r.left - 260) * 180 / Math.PI; };
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === ' ') st.playing = !st.playing; else if (e.key === 'ArrowLeft') { st.playing = false; st.t = Math.max(0, st.t - 1 / 60); } else if (e.key === 'ArrowRight') { st.playing = false; st.t += 1 / 60; } else return;
    e.preventDefault();
  });

  // supportGrip 편집: 무기 원본(평면)을 크게 보여 주고 클릭한 칸을 보조 손 위치로
  const GK = 8;
  function drawGrip() {
    const w = wdef(); const im = flat[st.weapon]; if (!w || !im) { gripC.width = 1; return; }
    gripC.width = w.size[0] * GK; gripC.height = w.size[1] * GK; const g = gripC.getContext('2d')!; g.imageSmoothingEnabled = false;
    g.drawImage(im, 0, 0, gripC.width, gripC.height);
    const mark = (p: { x: number; y: number } | undefined, c: string) => { if (!p) return; g.strokeStyle = c; g.lineWidth = 2; g.strokeRect(p.x * GK + 1, p.y * GK + 1, GK - 2, GK - 2); };
    mark(w.grip, '#ff5050'); mark(w.supportGrip, '#50c0ff'); mark(w.tip, '#ffd27a');
  }
  gripC.onclick = (e) => {
    const w = wdef(); if (!w) return; const r = gripC.getBoundingClientRect();
    w.supportGrip = { x: Math.floor((e.clientX - r.left) / GK), y: Math.floor((e.clientY - r.top) / GK) }; st.dirty = true; drawGrip();
    status.textContent = `${st.weapon} supportGrip = (${w.supportGrip.x}, ${w.supportGrip.y}) — 빨강 grip · 파랑 보조 손 · 노랑 tip`;
  };

  save.onclick = async () => {
    const put = async (url: string, json: string, file: string) => {
      try { const r = await fetch(url, { method: 'POST', body: json }); if (r.ok) return `${file} 저장됨`; } catch { /* 개발 서버 아님 */ }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = file.split('/').pop()!; a.click();
      return `${file}: 개발 서버가 아니라 내려받음`;
    };
    // weaponAnchors.json은 원본 전체(anims 포함)에 supportGrip만 바꿔 쓴다
    const full = JSON.parse(JSON.stringify(anchorData)) as { weapons: Record<string, W> };
    for (const [id, w] of Object.entries(anchors.weapons)) if (w.supportGrip) full.weapons[id].supportGrip = w.supportGrip;
    const m1 = await put('/__save-hand-anims', JSON.stringify(data, null, 2) + '\n', 'src/data/handAnims.json');
    const m2 = await put('/__save-anchors', JSON.stringify(full, null, 2) + '\n', 'src/data/weaponAnchors.json');
    status.textContent = `${m1} · ${m2}`; st.dirty = false;
  };

  build(); drawGrip(); requestAnimationFrame(frame);
}
