// v0.15.0 효과음: ZzFX 절차적 생성(에셋 없음) + Web Audio 재생. 소리별 파라미터는 data/sfx.json.
// 파일 경로(file)가 있으면 그 파일을 우선 재생하므로 나중에 실제 에셋으로 바꿔 끼울 수 있다.
import SFX from '../data/sfx.json';
import { zzfxG, ZZFX_RATE } from './zzfx';

export type SfxName = string;
interface SoundDef { zzfx?: number[]; file?: string; vol?: number; alias?: string }
const SOUNDS = SFX.sounds as Record<string, SoundDef>;

let ctx: AudioContext | null = null;
let master: GainNode | null = null, sfxBus: GainNode | null = null, ambBus: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
const fileBuffers = new Map<string, AudioBuffer | 'loading' | 'failed'>();
const playing = new Map<string, number>();
const vol = { master: SFX.defaults.master, sfx: SFX.defaults.sfx, ambient: SFX.defaults.ambient, muted: false };
let enabledLog = false;
/** 검증용: 소리별 재생 횟수 */
export const sfxStats: Record<string, number> = {};

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    ambBus = ctx.createGain(); ambBus.connect(master);
    applyVolumes();
    // 브라우저 자동 재생 정책: 첫 입력 때 다시 깨운다
    const resume = () => { void ctx?.resume(); };
    window.addEventListener('pointerdown', resume, { capture: true });
    window.addEventListener('keydown', resume, { capture: true });
  } catch { ctx = null; }
  return ctx;
}
function applyVolumes() {
  if (!master || !sfxBus || !ambBus || !ctx) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(vol.muted ? 0 : vol.master, t, 0.02);
  sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.02);
  ambBus.gain.setTargetAtTime(vol.ambient, t, 0.05);
}
export function setAudioSettings(s: { master?: number; sfx?: number; ambient?: number; muted?: boolean }) {
  Object.assign(vol, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)));
  applyVolumes();
}

function resolve(name: string): [string, SoundDef] | null {
  let n = name; let d = SOUNDS[n];
  for (let i = 0; d?.alias && i < 3; i++) { n = d.alias; d = SOUNDS[n]; }
  return d ? [n, d] : null;
}
function bufferFor(name: string, d: SoundDef): AudioBuffer | null {
  if (!ctx) return null;
  if (d.file) {
    const f = fileBuffers.get(d.file);
    if (f && f !== 'loading' && f !== 'failed') return f;
    if (!f) {
      fileBuffers.set(d.file, 'loading');
      fetch(d.file).then((r) => r.arrayBuffer()).then((ab) => ctx!.decodeAudioData(ab)).then((b) => fileBuffers.set(d.file!, b)).catch(() => fileBuffers.set(d.file!, 'failed'));
    }
  }
  let b = buffers.get(name);
  if (!b && d.zzfx) {
    const p = [...d.zzfx]; p[1] = 0;   // 무작위는 재생할 때 피치로
    const samples = zzfxG(...(p as Parameters<typeof zzfxG>));
    b = ctx.createBuffer(1, Math.max(1, samples.length), ZZFX_RATE);
    b.getChannelData(0).set(samples);
    buffers.set(name, b);
  }
  return b ?? null;
}

/** 효과음 재생. opts.vol 배율, opts.pitch 배율(1=원래), opts.bus='ambient'면 환경음 볼륨 */
export function playSfx(name: SfxName, opts: { vol?: number; pitch?: number; bus?: 'sfx' | 'ambient'; delay?: number } = {}) {
  if (enabledLog) console.debug('[sfx]', name);
  const r = resolve(name);
  sfxStats[name] = (sfxStats[name] ?? 0) + 1;
  if (!r) return;
  const [key, d] = r;
  const c = ensure(); if (!c || vol.muted) return;
  const lim = (SFX.maxConcurrent as Record<string, number>)[key] ?? SFX.maxConcurrent._default;
  if ((playing.get(key) ?? 0) >= lim) return;
  const buf = bufferFor(key, d); if (!buf) return;
  const src = c.createBufferSource(); src.buffer = buf;
  src.playbackRate.value = (opts.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * SFX.pitchVar);
  const g = c.createGain(); g.gain.value = (d.vol ?? 1) * (opts.vol ?? 1) * (1 + (Math.random() * 2 - 1) * SFX.volVar);
  src.connect(g); g.connect(opts.bus === 'ambient' ? ambBus! : sfxBus!);
  playing.set(key, (playing.get(key) ?? 0) + 1);
  src.onended = () => { playing.set(key, Math.max(0, (playing.get(key) ?? 1) - 1)); g.disconnect(); };
  src.start(c.currentTime + (opts.delay ?? 0));
}
export function setSfxLog(v: boolean) { enabledLog = v; }

// ---------------- 무기·재질·스킬 소리 고르기 ----------------
const W = SFX.weapons as unknown as Record<string, { swing: string; hit: string; shell?: string }>;
export function weaponSounds(weaponType: string | null, baseId?: string) {
  const w = W[weaponType ?? '_unarmed'] ?? W._unarmed;
  const gun = baseId ? (SFX.gunByBase as Record<string, string>)[baseId] : undefined;
  return { swing: gun ?? w.swing, hit: w.hit, shell: w.shell };
}
export function skillSound(id: string, tag: string) {
  return (SFX.skills as Record<string, string>)[id] ?? (SFX.skillDefault as Record<string, string>)[tag] ?? 'skill';
}
/** 타격 = 충격음 + 재질음 (+ 치명타 고음 레이어) */
export function playHit(impact: string, material: string | null, o: { crit?: boolean; big?: boolean } = {}) {
  const v = o.big ? 1.35 : 1;
  playSfx(impact, { vol: v, pitch: o.big ? 0.85 : 1 });
  if (material) playSfx(`mat_${material}`, { vol: 0.8 * v });
  if (o.crit) playSfx('crit');
}

// ---------------- 환경음 ----------------
interface AmbientCfg { wind: number; drips: number; insects: number; hum: number }
let amb: { nodes: AudioNode[]; timer: number | null; cfg: AmbientCfg } | null = null;
export function startAmbient(key: string) {
  stopAmbient();
  const c = ensure(); if (!c || !ambBus) return;
  const cfg = (SFX.ambient as unknown as Record<string, AmbientCfg>)[key] ?? (SFX.ambient as unknown as Record<string, AmbientCfg>)['1'];
  const nodes: AudioNode[] = [];
  if (cfg.wind > 0) {
    // 갈색 잡음 → 대역 통과(천천히 흔들림)
    const len = c.sampleRate * 4; const nb = c.createBuffer(1, len, c.sampleRate); const ch = nb.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; ch[i] = last * 3.5; }
    const src = c.createBufferSource(); src.buffer = nb; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.7;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.09; const lg = c.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(bp.frequency);
    const g = c.createGain(); g.gain.value = cfg.wind * 0.5;
    src.connect(bp); bp.connect(g); g.connect(ambBus); src.start(); lfo.start();
    nodes.push(src, lfo, g, bp, lg);
  }
  if (cfg.hum > 0) {
    for (const [f, d] of [[48, 0], [48.7, 0], [96.3, 0.3]] as [number, number][]) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = c.createGain(); g.gain.value = cfg.hum * (d ? 0.06 : 0.14);
      const lfo = c.createOscillator(); lfo.frequency.value = 0.13 + d; const lg = c.createGain(); lg.gain.value = cfg.hum * 0.05; lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(ambBus); o.start(); lfo.start(); nodes.push(o, g, lfo, lg);
    }
  }
  // 물방울·벌레는 무작위 간격으로 짧은 소리
  const timer = (cfg.drips > 0 || cfg.insects > 0) ? window.setInterval(() => {
    if (cfg.drips > 0 && Math.random() < cfg.drips * 0.25) playSfx('drip', { bus: 'ambient', pitch: 0.7 + Math.random() * 0.8, vol: 0.5 + Math.random() * 0.5 });
    if (cfg.insects > 0 && Math.random() < cfg.insects * 0.25) playSfx('insect', { bus: 'ambient', pitch: 0.8 + Math.random() * 0.5, vol: 0.6 });
  }, 250) : null;
  amb = { nodes, timer, cfg };
}
export function stopAmbient() {
  if (!amb) return;
  for (const n of amb.nodes) { try { (n as AudioScheduledSourceNode).stop?.(); } catch { /* 이미 멈춤 */ } n.disconnect(); }
  if (amb.timer !== null) clearInterval(amb.timer);
  amb = null;
}

// ---------------- 저체력 심장 박동 ----------------
let beatTimer: number | null = null; let beatRate = 0; let beatInt = 0;
/** intensity 0이면 멈춤, 0~1이면 낮을수록 느리게 */
export function setHeartbeat(intensity: number, minSec = 0.55, maxSec = 1.1) {
  const rate = intensity <= 0 ? 0 : maxSec - (maxSec - minSec) * intensity;
  beatInt = intensity;
  if (Math.abs(rate - beatRate) < 0.05) return;
  beatRate = rate;
  if (beatTimer !== null) { clearTimeout(beatTimer); beatTimer = null; }
  if (rate <= 0) return;
  const tick = () => { playSfx('heartbeat', { vol: 0.6 + beatInt * 0.5 }); playSfx('heartbeat', { vol: 0.4, pitch: 0.9, delay: 0.16 }); beatTimer = window.setTimeout(tick, beatRate * 1000); };
  tick();
}
