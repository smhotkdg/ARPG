import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BASES, CARDS, SKILLS, SKILL_CONFIG, WEAPON_TYPES, getSkill } from '../src/core/data';
import { applyChoice, choicePools, rollChoices, type BuildState, type ChoiceCategory } from '../src/core/progression';
import { addCard, cardAvailable, cardsOfSkill, skillParams } from '../src/core/skills';
import { inactiveMainCards, mainSkillOf, rollMainSkill, skillUsable, swapPreview, weaponTag } from '../src/core/weapons';
import { createItem, generateItem, rollSkillMod } from '../src/core/items';
import { emptyEquipment } from '../src/core/save';
import { xpToNext } from '../src/core/stats';
import type { WeaponType } from '../src/core/types';

const N = 100_000;
const st = (over: Partial<BuildState> = {}): BuildState => ({ skills: [], slots: [null, null, null, null], cards: {}, mainSkill: 'cleave', tag: 'melee', ...over });

describe('스킬 데이터 무결성', () => {
  it('모든 카드가 존재하는 스킬을 가리키고, 수치 카드의 param이 스킬 params에 있다', () => {
    const ids = new Set(SKILLS.map((s) => s.id));
    for (const c of CARDS) {
      expect(ids.has(c.skill), c.id).toBe(true);
      if (c.kind === 'num') { expect(getSkill(c.skill).params, c.id).toHaveProperty(c.param!); expect(c.mul !== undefined || c.add !== undefined, c.id).toBe(true); }
      else { expect(c.group, c.id).toBeTruthy(); expect(c.mod, c.id).toBeTruthy(); }
      if (c.params) for (const k of Object.keys(c.params)) expect(getSkill(c.skill).params, `${c.id}.${k}`).toHaveProperty(k);
    }
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
  });
  it('설명의 {param}이 전부 params에 있고, 태그·종류가 빠짐없다', () => {
    for (const s of SKILLS) {
      for (const m of s.description.matchAll(/\{(\w+)\}/g)) expect(s.params, `${s.id}:{${m[1]}}`).toHaveProperty(m[1]);
      expect(['melee', 'ranged', 'common']).toContain(s.tag);
      expect(['main', 'active', 'passive', 'proc']).toContain(s.kind);
      if (s.kind === 'main') expect(s.shape, s.id).toBeTruthy();
      if (s.kind === 'active') { expect(s.mana, s.id).toBeGreaterThan(0); expect(s.cooldown, s.id).toBeGreaterThan(0); expect(s.target, s.id).toBeTruthy(); }
    }
  });
  it('주력 카드 6장 이상, 3지선다 스킬 4장 이상, 스킬마다 변형 그룹(2장 이상) 1개 이상', () => {
    for (const s of SKILLS) {
      if (s.hidden || s.kind === 'proc') continue;   // 발동 전용(v0.12.0)은 카드 없음
      const cs = cardsOfSkill(s.id);
      expect(cs.length, s.id).toBeGreaterThanOrEqual(s.kind === 'main' ? 6 : 4);
      const groups = new Map<string, number>();
      for (const c of cs) if (c.kind === 'variant') groups.set(c.group!, (groups.get(c.group!) ?? 0) + 1);
      expect([...groups.values()].some((n) => n >= 2), s.id).toBe(true);
    }
  });
  it('명세 목록 (v0.16.0): 주력 20 · 근접 16 · 원거리 12 · 공용 8 · 패시브 16 · 발동 6~8', () => {
    const vis = SKILLS.filter((s) => !s.hidden);
    expect(vis.filter((s) => s.kind === 'main').length).toBe(20);
    const act = vis.filter((s) => s.kind === 'active');
    expect(act.filter((s) => s.tag === 'melee').length).toBe(16);
    expect(act.filter((s) => s.tag === 'ranged').length).toBe(12);
    expect(act.filter((s) => s.tag === 'common').length).toBe(8);
    expect(vis.filter((s) => s.kind === 'passive').length).toBe(16);
    const procs = SKILLS.filter((s) => s.kind === 'proc').length;
    expect(procs).toBeGreaterThanOrEqual(6); expect(procs).toBeLessThanOrEqual(8);
  });
  it('무기 종류 5개 × 베이스 2~3종, 주력 후보는 주력 스킬이고 태그가 맞다', () => {
    for (const [t, def] of Object.entries(WEAPON_TYPES)) {
      const bases = BASES.filter((b) => b.weaponType === t);
      expect(bases.length, t).toBeGreaterThanOrEqual(2); expect(bases.length, t).toBeLessThanOrEqual(4);   // v0.12.0 종류마다 +1
      for (const id of Object.keys(def.mains)) { expect(getSkill(id).kind).toBe('main'); expect(getSkill(id).tag).toBe(def.tag); }
    }
    for (const b of BASES.filter((x) => x.slot === 'weapon')) expect(b.weaponType, b.id).toBeTruthy();
  });
});

describe('주력 스킬', () => {
  it('굴림 분포 = 무기 종류별 가중치 ±1% (10만 회)', () => {
    for (const [t, def] of Object.entries(WEAPON_TYPES) as [WeaponType, typeof WEAPON_TYPES.firearm][]) {
      const rng = new Rng(t.length * 101);
      const counts: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const m = rollMainSkill(rng, t); counts[m] = (counts[m] ?? 0) + 1; }
      const total = Object.values(def.mains).reduce((a, b) => a + b, 0);
      for (const [id, w] of Object.entries(def.mains)) expect(Math.abs((counts[id] / N) * 100 - (w / total) * 100), `${t}.${id}`).toBeLessThanOrEqual(1);
    }
  });
  it('생성된 무기는 주력 스킬을 가진다 (일반 등급 포함), 방어구는 없다', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 2000; i++) {
      const it = generateItem(rng);
      const w = BASES.find((b) => b.id === it.baseId)!.weaponType;
      if (w) expect(Object.keys(WEAPON_TYPES[w].mains)).toContain(it.mainSkill);
      else expect(it.mainSkill).toBeUndefined();
    }
  });
  it('무기 없음 = 맨손, 활 = 원거리 태그', () => {
    expect(mainSkillOf(emptyEquipment())).toBe('fists');
    const eq = emptyEquipment(); eq.weapon = createItem('lever_rifle'); eq.weapon.mainSkill = 'spread_shot';
    expect(mainSkillOf(eq)).toBe('spread_shot');
    expect(weaponTag(eq)).toBe('ranged');
  });
});

describe('강화 카드', () => {
  it('수치형은 최대 3중첩까지 누적, 변형형은 같은 그룹에서 하나만', () => {
    const cards: Record<string, number> = {};
    for (let i = 0; i < 5; i++) addCard(cards, 'gs_whirl.radius');
    expect(cards['gs_whirl.radius']).toBe(3);
    expect(skillParams('gs_whirl', cards).radius).toBeCloseTo(1.6 * 1.6, 2);
    expect(addCard(cards, 'gs_whirl.pull')).toBe(true);
    expect(addCard(cards, 'gs_whirl.bleed')).toBe(false);
    expect(cardAvailable(CARDS.find((c) => c.id === 'gs_whirl.bleed')!, cards)).toBe(false);
  });
  it('변형 카드의 params 덮어쓰기 (예: 연속 찌르기 4연타)', () => {
    expect(skillParams('triple_thrust', {}).hits).toBe(3);
    expect(skillParams('triple_thrust', { 'triple_thrust.four': 1 }).hits).toBe(4);
  });
  it('장비 스킬 옵션은 추가 중첩으로 더해진다 (최대치를 넘을 수 있음)', () => {
    expect(skillParams('pierce_arrow', { 'pierce_arrow.pierce': 3 }, { 'pierce_arrow.pierce': 2 }).pierce).toBe(3 + 5);
  });
});

describe('레벨업 선택', () => {
  it('선택지 종류 분포 ≈ 가중치 (주력 40 / 보유 25 / 새 스킬 20 / 패시브 15, ±3%p)', () => {
    const rng = new Rng(11);
    const counts: Record<ChoiceCategory, number> = { mainCard: 0, ownedCard: 0, newSkill: 0, passive: 0 };
    let total = 0;
    for (let i = 0; i < 20000; i++) {
      const s = st({ skills: ['leap', 'charge'], slots: ['leap', 'charge', null, null] });
      for (const c of rollChoices(rng, s)) { counts[c.type]++; total++; }
    }
    const w = SKILL_CONFIG.levelUp.weights; const wt = Object.values(w).reduce((a, b) => a + b, 0);
    for (const k of Object.keys(w) as ChoiceCategory[]) expect(Math.abs((counts[k] / total) * 100 - (w[k] / wt) * 100), k).toBeLessThanOrEqual(3);
  });
  it('3장, 중복 없음, 같은 종류만 3장은 나오지 않는다 (다른 종류가 있을 때)', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 3000; i++) {
      const cs = rollChoices(rng, st({ skills: ['leap'], slots: ['leap', null, null, null] }));
      expect(cs).toHaveLength(3);
      const keys = cs.map((c) => ('cardId' in c ? c.cardId : c.skillId));
      expect(new Set(keys).size).toBe(3);
      expect(new Set(cs.map((c) => c.type)).size).toBeGreaterThan(1);
    }
  });
  it('액티브가 없으면 새 스킬 1장 보장', () => {
    const rng = new Rng(5);
    for (let i = 0; i < 500; i++) expect(rollChoices(rng, st()).some((c) => c.type === 'newSkill')).toBe(true);
  });
  it('태그 필터: 활이면 근접 전용 스킬·카드가, 근접 무기면 원거리 전용이 나오지 않는다', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 3000; i++) {
      for (const c of rollChoices(rng, st({ tag: 'ranged', mainSkill: 'rapid_shot', skills: ['leap', 'arrow_rain'], slots: ['leap', 'arrow_rain', null, null] }))) {
        const id = 'cardId' in c ? CARDS.find((x) => x.id === c.cardId)!.skill : c.skillId;
        expect(skillUsable(id, 'ranged'), id).toBe(true);
      }
      for (const c of rollChoices(rng, st({ tag: 'melee', skills: ['arrow_rain', 'leap'], slots: ['arrow_rain', 'leap', null, null] }))) {
        const id = 'cardId' in c ? CARDS.find((x) => x.id === c.cardId)!.skill : c.skillId;
        expect(getSkill(id).tag, id).not.toBe('ranged');
      }
    }
  });
  it('슬롯이 가득 차면 새 스킬은 낮은 확률(replaceChance)로만 "교체"로 등장, 고르면 교체된 스킬의 카드가 사라진다', () => {
    const rng = new Rng(13);
    const full = st({ skills: ['leap', 'charge', 'tremor', 'rush'], slots: ['leap', 'charge', 'tremor', 'rush'] });
    let withNew = 0; const R = 4000;
    for (let i = 0; i < R; i++) {
      const cs = rollChoices(rng, full);
      const n = cs.find((c) => c.type === 'newSkill');
      if (n) { withNew++; expect(n.type === 'newSkill' && n.replace).toBe(true); }
    }
    expect(withNew / R).toBeLessThan(SKILL_CONFIG.levelUp.replaceChance + 0.03);
    expect(withNew).toBeGreaterThan(0);
    const s2 = st({ skills: ['leap', 'charge', 'tremor', 'rush'], slots: ['leap', 'charge', 'tremor', 'rush'], cards: { 'charge.dmg': 2, 'leap.dmg': 1 } });
    expect(applyChoice(s2, { type: 'newSkill', skillId: 'fissure', replace: true }, 1)).toBe(1);
    expect(s2.slots).toEqual(['leap', 'fissure', 'tremor', 'rush']);
    expect(s2.skills).not.toContain('charge');
    expect(s2.cards['charge.dmg']).toBeUndefined();
    expect(s2.cards['leap.dmg']).toBe(1);
  });
  it('후보 풀: 주력 카드는 현재 주력 스킬 것만', () => {
    const pools = choicePools(st({ mainSkill: 'pierce' }));
    expect(pools.mainCard.every((c) => c.skill === 'pierce')).toBe(true);
    expect(pools.mainCard.length).toBe(cardsOfSkill('pierce').length);
  });
});

describe('무기 교체', () => {
  it('주력 카드는 주력별로 보관되고, 같은 주력 무기를 다시 들면 다시 켜진다', () => {
    const cards = { 'cleave.dmg': 2, 'cleave.radius': 1, 'pierce.dmg': 1 };
    expect(inactiveMainCards(cards, 'pierce')).toBe(3);
    expect(inactiveMainCards(cards, 'cleave')).toBe(1);
    const eq = emptyEquipment(); eq.weapon = createItem('crowbar'); eq.weapon.mainSkill = 'pierce';
    const back = createItem('rusty_cleaver'); back.mainSkill = 'cleave';
    const pv = swapPreview(eq, back, ['leap'], cards);
    expect(pv.mainChanges).toBe(true);
    expect(pv.restoredCards).toBe(3);
    expect(pv.locked).toEqual([]);
  });
  it('근접 ↔ 활: 반대쪽 전용 스킬이 잠기고 공용은 유지', () => {
    const eq = emptyEquipment(); eq.weapon = createItem('rusty_cleaver'); eq.weapon.mainSkill = 'cleave';
    const bow = createItem('lever_rifle'); bow.mainSkill = 'rapid_shot';
    const pv = swapPreview(eq, bow, ['leap', 'battle_cry', 'charge', 'rage'], {});
    expect(pv.tagChanges).toBe(true);
    expect(pv.locked.sort()).toEqual(['charge', 'leap']);
  });
});

describe('스킬 전용 장비 옵션', () => {
  it('스마트 드랍 비율 = smartChance(30%) ±1%, 스마트일 때는 현재 스킬 카드만', () => {
    const rng = new Rng(17);
    let smart = 0;
    for (let i = 0; i < N; i++) {
      const r = rollSkillMod(rng, ['cleave', 'leap']);
      if (r.smart) { smart++; expect(['cleave', 'leap']).toContain(r.card.split('.')[0]); }
    }
    expect(Math.abs((smart / N) * 100 - 30)).toBeLessThanOrEqual(1);
  });
  it('레어에만, 아이템당 최대 1줄, 수치형 카드', () => {
    const rng = new Rng(19);
    let n = 0;
    for (let i = 0; i < 5000; i++) {
      const it = generateItem(rng);
      if (it.skillMod) { n++; expect(it.rarity).toBe('rare'); expect(CARDS.find((c) => c.id === it.skillMod!.card)!.kind).toBe('num'); }
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe('경험치', () => {
  it('경험치 곡선 단조 증가', () => {
    for (let l = 1; l < 30; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
  });
});

describe('세이브 마이그레이션 (v0.6.0)', () => {
  it('창고의 기존 무기에 주력 스킬을 부여하고, 바뀐 베이스 이름·유니크 이름을 정리한다', async () => {
    const { loadProfile, SAVE_KEY } = await import('../src/core/save');
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const oldAxe = { kind: 'equip', baseId: 'dig_pickaxe', rarity: 'normal', name: '전투 도끼', affixes: [], sockets: 0, socketed: [] };
    const oldUnique = { kind: 'equip', baseId: 'dig_pickaxe', rarity: 'unique', name: '묘지기의 도끼', uniqueId: 'lost_foreman_pick', affixes: [], sockets: 0, socketed: [] };
    const helm = { kind: 'equip', baseId: 'pith_helmet', rarity: 'magic', name: '튼튼한 철 투구', affixes: [], sockets: 0, socketed: [] };
    mem.set(SAVE_KEY, JSON.stringify({ version: 2, stash: { cols: 10, rows: 8, entries: [{ item: oldAxe, x: 0, y: 0 }, { item: oldUnique, x: 2, y: 0 }, { item: helm, x: 4, y: 0 }] }, loadout: {} }));
    const p = loadProfile(kv);
    const [axe, uniq, h] = p.stash.items() as import('../src/core/types').EquipItem[];
    expect(Object.keys(WEAPON_TYPES.pickaxe.mains)).toContain(axe.mainSkill);
    expect(axe.name).toBe('원정대 곡괭이');
    expect(uniq.name).toBe('실종된 발굴반장의 곡괭이');
    expect(uniq.mainSkill).toBeTruthy();
    expect(h.mainSkill).toBeUndefined();
    expect(h.name).toBe('튼튼한 철 투구');
  });
});
