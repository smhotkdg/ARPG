// 계정 영구 저장 (localStorage). v2: 타르코프식 탈출 구조 — 창고(장비 그리드)·은행 골드·안전 주머니·반입 장비.
// 석판 보관함 · 해독 도감 · 해독 노트 힌트 진행도도 여기에 있다.
import type { KeybindOverrides } from './keybinds';
import type { JunkOffer, Materials } from './salvage';
import facilitiesJson from '../data/facilities.json';
import { ECONOMY, RUNEWORDS, getBase, getRuneword, getRune, getUnique, runeByOrder } from './data';
import { rollMainSkill } from './weapons';
import { migrateSaveV2toV3 } from './idmap';
import { rng as globalRng } from './rng';
import { Inventory, gridFromData, gridToData, type GridData } from './inventory';
import { deserializeItem, looksLikeSupply, runeImplemented, serializeItem, type StoredItem } from './items';
import { rollRunewordValues } from './runewords';
import { applyMilestones, milestoneBonuses, RESONANCES } from './resonance';
import type { Equipment, EquipItem, Item, Slot } from './types';
import type { CollectorRequest, FacilityId, Quest, StockEntry } from './hideout';
import type { GambleKind } from './gamble';
import { SLOTS } from './types';

export const SAVE_KEY = 'rune-arpg/save/v3';
export const SAVE_KEY_V2 = 'rune-arpg/save/v2';
export const SAVE_KEY_V1 = 'rune-arpg/save/v1';

/** action: WASD 이동 + 마우스 조준 공격 / classic: 클릭 이동·클릭 공격(디아블로식) */
export type ControlMode = 'action' | 'classic';

export interface ProfileStats { runs: number; bossKills: number; deaths: number; maxDepth: number; extracts: number }

/** 런타임 프로필 (아이템은 Inventory/Equipment 객체로 들고 있고, 저장할 때만 직렬화) */
export interface Profile {
  version: 2;
  runeStorage: Record<string, number>;   // 석판 id → 개수
  codex: string[];                        // 발견한 고대 주문 id
  hints: Record<string, number>;          // 고대 주문 id → 힌트 단계(0~3)
  fragments: number;                      // 누적 해독 노트
  pouch: string[];                        // 석판 가방: 다음 출발 때 가져갈 석판 (창고에서 빠진 상태, 죽으면 잃음)
  gold: number;                           // 은행 골드
  stash: Inventory;                       // 장비 창고 그리드
  safePouch: Inventory;                   // 안전 주머니 (출발 시 비어 있어야 함, 크기 정보 보관)
  loadout: Equipment;                     // 다음 출발 때 장착하고 나갈 장비
  stashUpgrades: number;                  // 대장간 창고 확장 구매 횟수
  resonances: string[];                   // 발견한 주문 공명 id
  resonanceHints: Record<string, number>; // 공명 id → 힌트 단계(0~2)
  title: string | null;                   // 도감 마일스톤 칭호
  // v0.7.0 베이스캠프 · 도박
  crystals: number;                       // 심연 파편
  facilities: Record<FacilityId, number>; // 시설 단계 (0~3)
  vendor: { stock: StockEntry[]; soldGold: number };
  collector: CollectorRequest[];
  quests: Quest[];
  questRerollUsed: number;                // 이번 방문에서 쓴 의뢰 교체 수
  gallery: Item[];                        // 박물관 (반입 불가)
  records: { bestExtractValue: number; bestDepthRecorded: number; jackpots: { kind: string; text: string; at: number }[] };
  pity: Partial<Record<GambleKind, number>>;
  museum: { fame: number; donations: { name: string; fame: number; at: number }[] };   // v0.8.0 박물관 (기증은 돌려받을 수 없음)
  materials: Materials;                   // v0.11.0 분해 재료 (고철·정제 부품·고대 정수)
  overflow: Item[];                       // v0.11.0 임시 보관함 (창고가 가득 찬 채 탈출한 장비, 출발 전에 비워야 함)
  junkCart: { offers: JunkOffer[]; arrivedAt: number } | null;   // v0.11.0 고물상 수레
  stats: ProfileStats;
  settings: Settings;
  reactions: string[];                    // v0.15.0 처음 일으킨 상태 반응 (도감 반응 페이지)
  supplyMigrated?: boolean;              // v0.17.0 옛 기본 보급품 표시를 붙였는가
}

/** 저장 형식 (JSON) */
interface SavedProfile {
  version: 2;
  runeStorage: Record<string, number>; codex: string[]; hints: Record<string, number>; fragments: number;
  pouch: string[]; gold: number; stashUpgrades?: number; resonances?: string[]; resonanceHints?: Record<string, number>;
  stash: GridData; safePouch: GridData; loadout: Partial<Record<Slot, StoredItem | null>>;
  stats: Partial<ProfileStats>; settings: Partial<Profile['settings']>;
  crystals?: number; facilities?: Partial<Record<FacilityId, number>>;
  vendor?: { stock: { item: StoredItem; price: number }[]; soldGold: number };
  collector?: CollectorRequest[]; quests?: Quest[]; gallery?: StoredItem[];
  records?: Profile['records']; pity?: Profile['pity']; museum?: Profile['museum'];
  materials?: Partial<Materials>; overflow?: StoredItem[]; junkCart?: Profile['junkCart'];
  reactions?: string[];
  /** v0.17.0 옛 기본 보급품에 보급품 표시를 붙였는가 (한 번만) */
  supplyMigrated?: boolean;
}

/** v0.9.0 설정: 조작 모드 · 자동 줍기 · 라벨 · 흔들림 · 시전 방식 · 키 설정 · 미니맵 */
export interface Settings {
  controlMode: ControlMode;
  autoPickup: boolean;            // 석판·해독 노트 밟으면 줍기
  alwaysLabels: boolean;          // 바닥 라벨 항상 표시 (끄면 Alt)
  shake: number;                  // 화면 흔들림 세기 단계 (fx.json levels 인덱스: 끔·약하게·보통·강하게)
  castMode: 'instant' | 'release';// 즉시 시전 / 누르고 떼서 시전(범위 미리보기)
  keybinds: KeybindOverrides;
  minimap: boolean;
  minimapSize: 's' | 'm' | 'l';
  tutorialsSeen: string[];        // v0.11.0 본 튜토리얼
  zoomFx: boolean;                // v0.11.0 줌 효과
  shakeV11?: boolean;             // v0.11.0 흔들림 기본값 '약하게'로 한 번 맞춤
  socketDisplay: 'always' | 'hover';   // v0.13.0 아이템 그림 위 각인 홈 표시
  pixelCrisp: boolean;
  /** v0.19.0 플레이어 그림: 손 분리형(기본) / 기존 몸체 프레임 */
  playerArt?: 'hand' | 'legacy';
  /** v0.19.1 이동 중 바라보는 방향: 'move' 이동 방향(기본) / 'cursor' 항상 커서(트윈스틱 — v0.19.0 손 분리형 동작) */
  moveFacing?: 'move' | 'cursor';            // v0.14.0 도트 선명 모드 (플레이어 스프라이트 정수 배율 + 픽셀 반올림)
  // v0.15.0 소리·전투 표시
  masterVolume: number; sfxVolume: number; ambientVolume: number; muted: boolean;
  damageNumbers: 'all' | 'merged' | 'crit' | 'off';
  lowHpFx: boolean;               // 저체력 붉은 비네트 + 심장 박동
  // v0.17.0 조작
  whiffGuard: boolean;            // 허공 공격 방지: 액션 모드에서 적이 없는 바닥을 누르면 휘두르지 않고 걷는다 (Shift+클릭은 제자리 공격)
  rangeDisplay: 'always' | 'attack' | 'off';   // 주력 사거리 표시
  exitConfirm: 'always' | 'rare' | 'never';    // 구역 출구 확인창: 항상 / 희귀 이상이 남았을 때만 / 묻지 않기
  digAssist: boolean;             // v0.18.0 발굴 타이밍 보조 (좋은 구간 넓게)
}
export const defaultSettings = (): Settings => ({ controlMode: 'action', autoPickup: true, alwaysLabels: false, shake: 1, castMode: 'instant', keybinds: {}, minimap: true, minimapSize: 'm', tutorialsSeen: [], zoomFx: true, shakeV11: true, socketDisplay: 'always', pixelCrisp: true,
  masterVolume: 0.8, sfxVolume: 0.9, ambientVolume: 0.55, muted: false, damageNumbers: 'merged', lowHpFx: true,
  whiffGuard: true, rangeDisplay: 'attack', exitConfirm: 'always', digAssist: false });

export const emptyEquipment = (): Equipment => ({ weapon: null, helm: null, armor: null, shield: null, gloves: null, amulet: null, ring1: null, ring2: null, belt: null, boots: null });

export function defaultProfile(): Profile {
  return {
    version: 2, runeStorage: {}, codex: [], hints: {}, fragments: 0, pouch: [], gold: 0,
    stash: new Inventory(ECONOMY.stash.cols, ECONOMY.stash.rows),
    safePouch: new Inventory(ECONOMY.safePouch.cols, ECONOMY.safePouch.rows),
    loadout: emptyEquipment(), stashUpgrades: 0, resonances: [], resonanceHints: {}, title: null,
    crystals: 0, facilities: { stash: 0, blacksmith: 0, appraiser: 0, altar: 0 }, vendor: { stock: [], soldGold: 0 },
    collector: [], quests: [], questRerollUsed: 0, gallery: [],
    records: { bestExtractValue: 0, bestDepthRecorded: 0, jackpots: [] }, pity: {}, museum: { fame: 0, donations: [] }, materials: { scrap: 0, parts: 0, essence: 0 }, overflow: [], junkCart: null,
    stats: { runs: 0, bossKills: 0, deaths: 0, maxDepth: 0, extracts: 0 },
    settings: defaultSettings(),
    reactions: [],
  };
}

type KV = Pick<Storage, 'getItem' | 'setItem'>;
const storage = (): KV | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };

export function toSaved(p: Profile): SavedProfile {
  const loadout: SavedProfile['loadout'] = {};
  for (const s of SLOTS) loadout[s] = p.loadout[s] ? serializeItem(p.loadout[s]!) : null;
  return {
    version: 2, runeStorage: p.runeStorage, codex: p.codex, hints: p.hints, fragments: p.fragments, pouch: p.pouch, gold: p.gold,
    stash: gridToData(p.stash), safePouch: gridToData(p.safePouch), loadout, stashUpgrades: p.stashUpgrades,
    resonances: p.resonances, resonanceHints: p.resonanceHints, stats: p.stats, settings: p.settings,
    crystals: p.crystals, facilities: p.facilities,
    vendor: { stock: p.vendor.stock.map((e) => ({ item: serializeItem(e.item), price: e.price })), soldGold: p.vendor.soldGold },
    collector: p.collector, quests: p.quests, gallery: p.gallery.map(serializeItem), records: p.records, pity: p.pity, museum: p.museum,
    materials: p.materials, overflow: p.overflow.map(serializeItem), junkCart: p.junkCart, reactions: p.reactions, supplyMigrated: true,
  };
}

export function fromSaved(s: Partial<SavedProfile>): Profile {
  const d = defaultProfile();
  const stash = gridFromData(s.stash, ECONOMY.stash.cols, ECONOMY.stash.rows);
  const safe = gridFromData(s.safePouch, ECONOMY.safePouch.cols, ECONOMY.safePouch.rows);
  const p: Profile = {
    ...d,
    runeStorage: { ...(s.runeStorage ?? {}) }, codex: [...(s.codex ?? [])], hints: { ...(s.hints ?? {}) },
    fragments: s.fragments ?? 0, pouch: [...(s.pouch ?? [])], gold: s.gold ?? 0,
    stash: stash.inv, safePouch: safe.inv, loadout: emptyEquipment(), stashUpgrades: s.stashUpgrades ?? 0,
    resonances: [...(s.resonances ?? [])], resonanceHints: { ...(s.resonanceHints ?? {}) },
    stats: { ...d.stats, ...(s.stats ?? {}) }, settings: { ...d.settings, ...(s.settings ?? {}), keybinds: { ...(s.settings?.keybinds ?? {}) }, tutorialsSeen: [...(s.settings?.tutorialsSeen ?? [])] },
    crystals: s.crystals ?? 0, facilities: { ...d.facilities, ...(s.facilities ?? {}) },
    vendor: { stock: (s.vendor?.stock ?? []).map((e) => ({ item: deserializeItem(e.item), price: e.price })), soldGold: s.vendor?.soldGold ?? 0 },
    collector: [...(s.collector ?? [])], quests: [...(s.quests ?? [])], questRerollUsed: 0,
    gallery: (s.gallery ?? []).map(deserializeItem),
    records: { ...d.records, ...(s.records ?? {}) }, pity: { ...(s.pity ?? {}) },
    museum: { fame: s.museum?.fame ?? 0, donations: [...(s.museum?.donations ?? [])] },
    materials: { ...d.materials, ...(s.materials ?? {}) }, overflow: (s.overflow ?? []).map(deserializeItem), junkCart: s.junkCart ?? null,
    reactions: [...(s.reactions ?? [])],
  };
  // v0.11.0: 흔들림 단계가 4단계(끔/약하게/보통/강하게)로 바뀌며 기존 프로필도 한 번 '약하게'로 맞춘다
  if (!s.settings?.shakeV11) { p.settings.shake = 1; p.settings.shakeV11 = true; }
  for (const slot of SLOTS) {
    const it = s.loadout?.[slot];
    if (it) p.loadout[slot] = deserializeItem(it) as EquipItem;
  }
  for (const it of [...SLOTS.map((sl) => p.loadout[sl]), ...p.stash.items()]) {
    if (!it || it.kind !== 'equip') continue;
    // v0.4.0 이전 고대 주문 아이템: 수치 범위가 생겼으므로 한 번 굴려 준다
    if (it.runeword && !it.rwRolls) rollRunewordValues(it);
    // v0.6.0: 무기에 주력 스킬 부여 (무기 종류는 베이스 기준), 이름이 바뀐 베이스·유니크 정리
    const base = getBase(it.baseId);
    if (base.weaponType && !it.mainSkill) it.mainSkill = rollMainSkill(globalRng, base.weaponType);
    if (it.uniqueId) it.name = getUnique(it.uniqueId).name;
    else if (it.runeword) it.name = getRuneword(it.runeword).name;
    else if (it.rarity === 'normal' && !it.unid) it.name = base.name;
  }
  // v0.17.0 옛 세이브: 기본 보급품(기본 보급 베이스 + 일반 등급 + 옵션·각인 홈 없음)에 보급품 표시 (한 번만 — 이후 주운 같은 모양의 장비는 건드리지 않음)
  if (!s.supplyMigrated) for (const it of [...SLOTS.map((sl) => p.loadout[sl]), ...p.stash.items(), ...p.overflow]) if (it && looksLikeSupply(it)) (it as EquipItem).supply = true;
  p.supplyMigrated = true;
  // 저장된 자리에 못 놓은 아이템은 창고 빈자리에 다시 넣는다 (창고를 줄이지 않는 한 생기지 않음)
  for (const it of [...stash.overflow, ...safe.overflow]) storeItem(p, it);
  applyMilestones(p);
  return p;
}

/**
 * v1 → v2 마이그레이션.
 * 석판 보관함·도감·힌트·조각·통계·설정은 유지하고, 석판 가방의 석판은 창고로 되돌린다.
 */
export function migrateV1(v1: Record<string, unknown>): Profile {
  const p = defaultProfile();
  p.runeStorage = { ...((v1.runeStorage as Record<string, number>) ?? {}) };
  for (const r of (v1.pouch as string[]) ?? []) p.runeStorage[r] = (p.runeStorage[r] ?? 0) + 1;
  p.codex = [...((v1.codex as string[]) ?? [])];
  p.hints = { ...((v1.hints as Record<string, number>) ?? {}) };
  p.fragments = (v1.fragments as number) ?? 0;
  p.stats = { ...p.stats, ...((v1.stats as Partial<ProfileStats>) ?? {}) };
  p.settings = { ...p.settings, ...((v1.settings as Partial<Profile['settings']>) ?? {}) };
  return p;
}

export function loadProfile(kv: KV | null = storage()): Profile {
  try {
    const raw = kv?.getItem(SAVE_KEY);
    if (raw) return fromSaved(JSON.parse(raw) as Partial<SavedProfile>);
    // v0.8.0: v2 세이브는 id 매핑 표로 변환 (core/idmap.ts)
    const v2 = kv?.getItem(SAVE_KEY_V2);
    if (v2) {
      const p = fromSaved(migrateSaveV2toV3(JSON.parse(v2)) as Partial<SavedProfile>);
      saveProfile(p, kv);
      return p;
    }
    const old = kv?.getItem(SAVE_KEY_V1);
    if (old) {
      const v1 = JSON.parse(old) as Record<string, unknown>;
      const mapped = migrateSaveV2toV3({ runeStorage: v1.runeStorage, pouch: v1.pouch, codex: v1.codex, hints: v1.hints }) as Record<string, unknown>;
      const p = migrateV1({ ...v1, ...mapped });
      saveProfile(p, kv);
      return p;
    }
    return defaultProfile();
  } catch { return defaultProfile(); }
}
export function saveProfile(p: Profile, kv: KV | null = storage()) {
  try { kv?.setItem(SAVE_KEY, JSON.stringify(toSaved(p))); } catch { /* 저장 불가 환경 무시 */ }
}

/** 아이템을 계정에 보관: 석판은 석판 보관함, 장비는 창고 그리드. 창고가 가득 차면 false */
export function storeItem(p: Profile, item: Item): boolean {
  if (item.kind === 'equip' && item.supply) return false;   // v0.17.0 보급품은 창고에 두지 않는다
  if (item.kind === 'rune') { addRunes(p, [item.runeId]); return true; }
  return p.stash.add(item);
}

// ---------- 도감 / 힌트 ----------
export function isDiscovered(p: Profile, id: string) { return p.codex.includes(id); }
/** 처음 완성한 고대 주문면 도감 등록 후 true */
export function discoverRuneword(p: Profile, id: string): boolean {
  if (p.codex.includes(id)) return false;
  p.codex.push(id);
  p.hints[id] = 3;
  return true;
}

/**
 * 해독 노트 1개 획득: 아직 모르는 고대 주문 하나의 힌트를 한 단계 공개.
 * 진행 중인(힌트가 가장 많이 열린) 고대 주문을 우선, 없으면 목록 순서대로.
 */
export function addFragment(p: Profile): { runewordId?: string; resonanceId?: string; level: number } | null {
  p.fragments++;
  const candidates = RUNEWORDS.filter((rw) => !p.codex.includes(rw.id) && (p.hints[rw.id] ?? 0) < 3);
  if (!candidates.length) {
    // 고대 주문을 다 알면 미발견 공명의 조합을 한 단계씩 공개 (1: 첫 고대 주문, 2: 둘 다)
    const res = RESONANCES.filter((r) => !p.resonances.includes(r.id) && (p.resonanceHints[r.id] ?? 0) < 2)
      .sort((a, b) => (p.resonanceHints[b.id] ?? 0) - (p.resonanceHints[a.id] ?? 0));
    if (!res.length) return null;
    p.resonanceHints[res[0].id] = (p.resonanceHints[res[0].id] ?? 0) + 1;
    return { resonanceId: res[0].id, level: p.resonanceHints[res[0].id] };
  }
  candidates.sort((a, b) => (p.hints[b.id] ?? 0) - (p.hints[a.id] ?? 0));
  const target = candidates[0];
  p.hints[target.id] = (p.hints[target.id] ?? 0) + 1;
  return { runewordId: target.id, level: p.hints[target.id] };
}

// ---------- 석판 보관함 / 합성 ----------
export function addRunes(p: Profile, runeIds: string[]) {
  for (const r of runeIds) p.runeStorage[r] = (p.runeStorage[r] ?? 0) + 1;
}
export function takeRune(p: Profile, runeId: string): boolean {
  if ((p.runeStorage[runeId] ?? 0) <= 0) return false;
  p.runeStorage[runeId]--;
  if (p.runeStorage[runeId] === 0) delete p.runeStorage[runeId];
  return true;
}
export const pouchSize = (p?: Profile) => ECONOMY.runePouch + (p ? milestoneBonuses(p).runePouch : 0);
export function putInPouch(p: Profile, runeId: string): boolean {
  if (p.pouch.length >= pouchSize(p) || !takeRune(p, runeId)) return false;
  p.pouch.push(runeId);
  return true;
}
export function removeFromPouch(p: Profile, index: number) {
  const r = p.pouch.splice(index, 1)[0];
  if (r) addRunes(p, [r]);
}
export const SYNTH_COST = 3;
/** 합성 비용 (해독 탁자 단계 반영) */
export function synthCost(p?: Profile) {
  if (!p) return { runes: SYNTH_COST, gold: 0 };
  const lv = p.facilities?.altar ?? 0;
  const e = facilitiesJson.facilities.altar.effects;   // 해독 탁자 (facilities.json)
  return { runes: e.synthCost[lv], gold: e.synthGold[lv], bonus: e.synthBonusChance[lv] };
}
/** 같은 석판 3개 → 다음 순번 석판 1개. 결과 석판의 효과가 아직 없으면 불가. */
export function synthTarget(runeId: string) {
  const next = runeByOrder(getRune(runeId).order + 1);
  return next && runeImplemented(next.id) ? next : null;
}
export function synthesize(p: Profile, runeId: string, rng: { chance: (x: number) => boolean } = globalRng): string | null {
  const next = synthTarget(runeId);
  const c = synthCost(p);
  if (!next || (p.runeStorage[runeId] ?? 0) < c.runes || p.gold < c.gold) return null;
  p.runeStorage[runeId] -= c.runes;
  p.gold -= c.gold;
  if (p.runeStorage[runeId] === 0) delete p.runeStorage[runeId];
  const n = c.bonus && rng.chance(c.bonus) ? 2 : 1;
  p.runeStorage[next.id] = (p.runeStorage[next.id] ?? 0) + n;
  return next.id;
}
