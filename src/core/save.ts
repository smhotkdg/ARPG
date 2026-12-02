// 계정 영구 저장: 룬 창고, 룬워드 도감, 고문서 조각 힌트 진행도 (localStorage)
import { RUNEWORDS, getRune, runeByOrder } from './data';

export const SAVE_KEY = 'rune-arpg/save/v1';

export interface Profile {
  version: 1;
  runeStorage: Record<string, number>;   // 룬 id → 개수
  codex: string[];                        // 발견한 룬워드 id
  hints: Record<string, number>;          // 룬워드 id → 힌트 단계(0~3)
  fragments: number;                      // 누적 고문서 조각
  pouch: string[];                        // 다음 출발 때 가져갈 룬 (최대 3, 창고에서 빠진 상태)
  stats: { runs: number; bossKills: number; deaths: number };
  settings: { controlMode: ControlMode };
}
/** action: WASD 이동 + 마우스 조준 공격 / classic: 클릭 이동·클릭 공격(디아블로식) */
export type ControlMode = 'action' | 'classic';

export function defaultProfile(): Profile {
  return { version: 1, runeStorage: {}, codex: [], hints: {}, fragments: 0, pouch: [], stats: { runs: 0, bossKills: 0, deaths: 0 }, settings: { controlMode: 'action' } };
}

type KV = Pick<Storage, 'getItem' | 'setItem'>;
const storage = (): KV | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };

export function loadProfile(kv: KV | null = storage()): Profile {
  try {
    const raw = kv?.getItem(SAVE_KEY);
    if (!raw) return defaultProfile();
    const p = JSON.parse(raw) as Partial<Profile>;
    const d = defaultProfile();
    return { ...d, ...p, stats: { ...d.stats, ...(p.stats ?? {}) }, settings: { ...d.settings, ...(p.settings ?? {}) }, version: 1 };
  } catch { return defaultProfile(); }
}
export function saveProfile(p: Profile, kv: KV | null = storage()) {
  try { kv?.setItem(SAVE_KEY, JSON.stringify(p)); } catch { /* 저장 불가 환경 무시 */ }
}

// ---------- 도감 / 힌트 ----------
export function isDiscovered(p: Profile, id: string) { return p.codex.includes(id); }
/** 처음 완성한 룬워드면 도감 등록 후 true */
export function discoverRuneword(p: Profile, id: string): boolean {
  if (p.codex.includes(id)) return false;
  p.codex.push(id);
  p.hints[id] = 3;
  return true;
}

/**
 * 고문서 조각 1개 획득: 아직 모르는 룬워드 하나의 힌트를 한 단계 공개.
 * 진행 중인(힌트가 가장 많이 열린) 룬워드를 우선, 없으면 목록 순서대로.
 */
export function addFragment(p: Profile): { runewordId: string; level: number } | null {
  p.fragments++;
  const candidates = RUNEWORDS.filter((rw) => !p.codex.includes(rw.id) && (p.hints[rw.id] ?? 0) < 3);
  if (!candidates.length) return null;
  candidates.sort((a, b) => (p.hints[b.id] ?? 0) - (p.hints[a.id] ?? 0));
  const target = candidates[0];
  p.hints[target.id] = (p.hints[target.id] ?? 0) + 1;
  return { runewordId: target.id, level: p.hints[target.id] };
}

// ---------- 룬 창고 / 합성 ----------
export function addRunes(p: Profile, runeIds: string[]) {
  for (const r of runeIds) p.runeStorage[r] = (p.runeStorage[r] ?? 0) + 1;
}
export function takeRune(p: Profile, runeId: string): boolean {
  if ((p.runeStorage[runeId] ?? 0) <= 0) return false;
  p.runeStorage[runeId]--;
  if (p.runeStorage[runeId] === 0) delete p.runeStorage[runeId];
  return true;
}
export const POUCH_SIZE = 3;
export function putInPouch(p: Profile, runeId: string): boolean {
  if (p.pouch.length >= POUCH_SIZE || !takeRune(p, runeId)) return false;
  p.pouch.push(runeId);
  return true;
}
export function removeFromPouch(p: Profile, index: number) {
  const r = p.pouch.splice(index, 1)[0];
  if (r) addRunes(p, [r]);
}
export const SYNTH_COST = 3;
/** 같은 룬 3개 → 다음 순번 룬 1개. 결과 룬이 프로토타입에 없으면 불가. */
export function synthTarget(runeId: string) {
  const next = runeByOrder(getRune(runeId).order + 1);
  return next && next.inPrototype ? next : null;
}
export function synthesize(p: Profile, runeId: string): string | null {
  const next = synthTarget(runeId);
  if (!next || (p.runeStorage[runeId] ?? 0) < SYNTH_COST) return null;
  p.runeStorage[runeId] -= SYNTH_COST;
  if (p.runeStorage[runeId] === 0) delete p.runeStorage[runeId];
  p.runeStorage[next.id] = (p.runeStorage[next.id] ?? 0) + 1;
  return next.id;
}
