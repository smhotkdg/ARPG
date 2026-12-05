// v0.14.0 개발자 도구: 무기 앵커 편집기 (?anchors 로 연다)
// 클릭 = 손 위치 · 휠 = 각도 · F = 앞/뒤 레이어 · Tab = 주/보조 손 · ←/→ 프레임 · ↑/↓ 동작 · Space 재생 · M 좌우 반전 미리보기 · D 남동/북동
// 저장: 개발 서버(npm run dev)면 src/data/weaponAnchors.json에 바로 쓰고, 아니면 JSON 다운로드
import { anchors as initial, rotIndex, rotatedGrip, weaponMeta, type AnchorData, type FrameAnchor, type WeaponDef } from '../view/playerSprites';
import playerPng from '../../assets/sprites/player/player.png?url';
import playerJson from '../../assets/sprites/player/player.json?url';

const weaponPngs = import.meta.glob('../../assets/sprites/weapons/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const Z = 8;

function loadImg(url: string) { return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }

export async function startAnchorEditor() {
  const data: AnchorData = JSON.parse(JSON.stringify(initial));
  const atlas = await (await fetch(playerJson)).json() as { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> };
  const body = await loadImg(playerPng);
  const wImgs: Record<string, HTMLImageElement> = {};
  for (const id of Object.keys(weaponMeta)) {
    const u = weaponPngs[`../../assets/sprites/weapons/${id}_rot.png`] ?? weaponPngs[`../../assets/sprites/weapons/${id}.png`];
    if (u) wImgs[id] = await loadImg(u);
  }
  const anims = Object.keys(data.anims).filter((a) => a !== 'reference');
  const weaponIds = Object.keys(data.weapons).filter((w) => !(data.weapons[w] as { offhand?: boolean }).offhand);
  const offIds = Object.keys(data.weapons).filter((w) => (data.weapons[w] as { offhand?: boolean }).offhand);
  const DIRS = ['s', 'se', 'e', 'ne', 'n'];   // v0.17.0 그림 방향 (sw·w·nw는 M 반전 미리보기)
  const DIR_KO: Record<string, string> = { s: '정면', se: '남동', e: '정측면', ne: '북동', n: '정후면' };
  const MIR_KO: Record<string, string> = { s: '정면 반전', se: '남서', e: '서', ne: '북서', n: '정후면 반전' };
  const st = { anim: 'slash', dir: 'se' as string, frame: 0, weapon: 'machete', off: '' as string, hand: 'main' as 'main' | 'off', mirror: false, playing: false, dirty: false };

  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;background:#1a1612;color:#e8dcb8;font:14px "Malgun Gothic",sans-serif;';
  const root = document.createElement('div'); root.style.cssText = 'display:flex;gap:16px;padding:12px;';
  const cv = document.createElement('canvas'); cv.width = 96 * Z; cv.height = 64 * Z + 40; cv.style.cssText = 'background:#3a342c;cursor:crosshair;image-rendering:pixelated;';
  const side = document.createElement('div'); side.style.cssText = 'width:420px;display:flex;flex-direction:column;gap:8px;';
  root.append(cv, side); document.body.append(root);
  const sel = (opts: string[], val: string, on: (v: string) => void) => {
    const s = document.createElement('select'); for (const o of opts) s.add(new Option(o, o)); s.value = val; s.onchange = () => { on(s.value); draw(); }; return s;
  };
  const row = (label: string, el: HTMLElement) => { const d = document.createElement('label'); d.textContent = label + ' '; d.append(el); side.append(d); return el; };
  const animSel = row('동작', sel(anims, st.anim, (v) => { st.anim = v; st.frame = 0; })) as HTMLSelectElement;
  row('무기', sel(weaponIds, st.weapon, (v) => { st.weapon = v; }));
  row('보조구', sel(['', ...offIds], '', (v) => { st.off = v; }));
  const info = document.createElement('pre'); info.style.cssText = 'background:#0e0c0a;padding:8px;white-space:pre-wrap;margin:0;'; side.append(info);
  const help = document.createElement('div');
  help.innerHTML = '클릭 = 손 위치 · 휠 = 각도(Shift: 1°) · <b>F</b> 앞/뒤 · <b>Tab</b> 주/보조 손 · <b>←/→</b> 프레임 · <b>↑/↓</b> 동작 · <b>D</b> 방향(정면·남동·정측면·북동·정후면) · <b>M</b> 좌우 반전(남서·북서) 미리보기 · <b>Space</b> 재생 · <b>G</b> 무기 쥐는 점을 클릭 위치로';
  side.append(help);
  const save = document.createElement('button'); save.textContent = '저장'; save.style.cssText = 'padding:8px;font-size:16px;'; side.append(save);
  const status = document.createElement('div'); side.append(status);
  const ctx = cv.getContext('2d')!; ctx.imageSmoothingEnabled = false;

  const key = () => `${st.anim}_${st.dir}_${st.frame}`;
  const fr = (): FrameAnchor => data.frames[key()];
  const cell = () => data.anims[st.anim].cell;
  let gripMode = false;

  function draw() {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#3a342c'; ctx.fillRect(0, 0, cv.width, cv.height);
    const c = cell(); const f = atlas.frames[key()]?.frame; const a = fr(); if (!f || !a) return;
    // 칸 격자
    ctx.strokeStyle = '#4a4238'; for (let x = 0; x <= c[0]; x += 8) { ctx.beginPath(); ctx.moveTo(x * Z, 0); ctx.lineTo(x * Z, c[1] * Z); ctx.stroke(); }
    ctx.save();
    if (st.mirror) { ctx.translate(c[0] * Z, 0); ctx.scale(-1, 1); }
    const drawWeapon = () => {
      const wd = data.weapons[st.weapon] as WeaponDef; const img = wImgs[st.weapon]; if (!img) return;
      const d = rotIndex(a.mainHand.angle); const g = rotatedGrip(st.weapon, d, wd.grip);
      ctx.drawImage(img, d * g.S, 0, g.S, g.S, (a.mainHand.x + 0.5 - g.x) * Z, (a.mainHand.y + 0.5 - g.y) * Z, g.S * Z, g.S * Z);
    };
    const drawOff = () => { if (!st.off || (data.weapons[st.weapon] as WeaponDef).twoHanded) return; const img = wImgs[st.off]; if (!img) return; ctx.drawImage(img, (a.offHand.x - img.width / 2) * Z, (a.offHand.y - img.height * 0.3) * Z, img.width * Z, img.height * Z); };
    if (a.weaponLayer === 'back') drawWeapon();
    if (st.dir === 'ne' || st.dir === 'n') drawOff();
    ctx.drawImage(body, f.x, f.y, f.w, f.h, 0, 0, f.w * Z, f.h * Z);
    if (a.weaponLayer === 'front') drawWeapon();
    if (st.dir !== 'ne' && st.dir !== 'n') drawOff();
    // 앵커 표시
    const mark = (p: { x: number; y: number; angle: number }, col: string, on: boolean) => {
      const x = (p.x + 0.5) * Z, y = (p.y + 0.5) * Z;
      ctx.strokeStyle = col; ctx.lineWidth = on ? 3 : 1.5; ctx.beginPath(); ctx.arc(x, y, Z * 0.9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y); const r = p.angle * Math.PI / 180; ctx.lineTo(x + Math.cos(r) * Z * 4, y + Math.sin(r) * Z * 4); ctx.stroke();
    };
    mark(a.mainHand, '#ff5050', st.hand === 'main'); mark(a.offHand, '#50a0ff', st.hand === 'off');
    ctx.restore();
    ctx.fillStyle = '#e8dcb8'; ctx.font = '16px sans-serif';
    ctx.fillText(`${key()}  ${st.mirror ? `(${MIR_KO[st.dir]} 미리보기)` : DIR_KO[st.dir]}  레이어 ${a.weaponLayer}${a.edited ? '  · 수정됨' : ''}${gripMode ? '  · [쥐는 점 지정 중]' : ''}`, 8, c[1] * Z + 26);
    info.textContent = JSON.stringify({ frame: key(), ...a, weapon: { id: st.weapon, ...(data.weapons[st.weapon] as WeaponDef) } }, null, 1);
    animSel.value = st.anim;
  }
  const touch = () => { fr().edited = true; st.dirty = true; status.textContent = '저장 안 됨'; };
  const cur = () => (st.hand === 'main' ? fr().mainHand : fr().offHand);

  cv.addEventListener('mousedown', (e) => {
    const r = cv.getBoundingClientRect(); const c = cell();
    let x = Math.floor((e.clientX - r.left) / Z), y = Math.floor((e.clientY - r.top) / Z);
    if (st.mirror) x = c[0] - 1 - x;
    if (y >= c[1]) return;
    if (gripMode) {
      // 무기 쥐는 점: 현재 손 위치 기준으로 클릭한 곳이 쥐는 점이 되도록 무기 좌표계로 되돌린다
      const a = fr(); const wd = data.weapons[st.weapon] as WeaponDef; const m = weaponMeta[st.weapon];
      const d = rotIndex(a.mainHand.angle); const ang = d * 22.5 * Math.PI / 180;
      const g = rotatedGrip(st.weapon, d, wd.grip);
      const px = x - a.mainHand.x + g.x - g.S / 2, py = y - a.mainHand.y + g.y - g.S / 2;
      const ux = px * Math.cos(ang) + py * Math.sin(ang), uy = -px * Math.sin(ang) + py * Math.cos(ang);
      wd.grip = { x: Math.round(ux + m.size[0] / 2 - 0.5), y: Math.round(uy + m.size[1] / 2 - 0.5) }; wd.edited = true; st.dirty = true;
      gripMode = false; draw(); return;
    }
    cur().x = x; cur().y = y; touch(); draw();
  });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const step = e.shiftKey ? 1 : 22.5; const p = cur(); p.angle = Math.round((p.angle + (e.deltaY > 0 ? step : -step)) * 10) / 10; touch(); draw(); }, { passive: false });
  let playT: number | null = null;
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement) (e.target as HTMLElement).blur();
    const n = data.anims[st.anim].frames;
    if (e.key === 'ArrowRight') st.frame = (st.frame + 1) % n;
    else if (e.key === 'ArrowLeft') st.frame = (st.frame + n - 1) % n;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const i = anims.indexOf(st.anim); st.anim = anims[(i + (e.key === 'ArrowUp' ? anims.length - 1 : 1)) % anims.length]; st.frame = 0; }
    else if (e.key === 'f' || e.key === 'F') { fr().weaponLayer = fr().weaponLayer === 'front' ? 'back' : 'front'; touch(); }
    else if (e.key === 'Tab') st.hand = st.hand === 'main' ? 'off' : 'main';
    else if (e.key === 'm' || e.key === 'M') st.mirror = !st.mirror;
    else if (e.key === 'd' || e.key === 'D') { const have = DIRS.filter((d) => atlas.frames[`${st.anim}_${d}_0`]); st.dir = have[(have.indexOf(st.dir) + 1) % have.length] ?? 'se'; }
    else if (e.key === 'g' || e.key === 'G') gripMode = !gripMode;
    else if (e.key === ' ') {
      st.playing = !st.playing;
      if (playT !== null) { clearInterval(playT); playT = null; }
      if (st.playing) playT = window.setInterval(() => { st.frame = (st.frame + 1) % data.anims[st.anim].frames; draw(); }, 110);
    } else return;
    e.preventDefault(); draw();
  });
  save.onclick = async () => {
    const json = JSON.stringify(data, null, 2) + '\n';
    try {
      const r = await fetch('/__save-anchors', { method: 'POST', body: json });
      if (!r.ok) throw new Error(String(r.status));
      status.textContent = 'src/data/weaponAnchors.json 저장됨'; st.dirty = false; return;
    } catch { /* 개발 서버가 아님 → 다운로드 */ }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = 'weaponAnchors.json'; a.click();
    status.textContent = '개발 서버가 아니라 JSON을 내려받았습니다 — src/data/weaponAnchors.json에 덮어쓰세요';
  };
  draw();
}
