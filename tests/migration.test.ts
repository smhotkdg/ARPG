import { describe, expect, it } from 'vitest';
import { BASES, getBase, getMonster, getRune, getRuneword, getUnique, RUNES, RUNEWORDS, UNIQUES, MONSTERS, WEAPON_TYPES } from '../src/core/data';
import { RESONANCES } from '../src/core/resonance';
import { BASE_IDS, INCANTATION_IDS, MONSTER_IDS, RESONANCE_IDS, TABLET_IDS, UNIQUE_IDS, WEAPON_TYPE_IDS } from '../src/core/idmap';
import { loadProfile, SAVE_KEY, SAVE_KEY_V2 } from '../src/core/save';
import type { EquipItem, RuneItem } from '../src/core/types';

const kvOf = () => { const mem = new Map<string, string>(); return { mem, kv: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } }; };

describe('v0.8.0 id 매핑 표', () => {
  it('모든 기존 id가 새 id로 대응되고, 새 id가 실제 데이터에 있다 (빠짐·중복 없음)', () => {
    const check = (map: Record<string, string>, n: number, exists: (id: string) => unknown) => {
      expect(Object.keys(map)).toHaveLength(n);
      expect(new Set(Object.values(map)).size).toBe(n);
      for (const v of Object.values(map)) expect(() => exists(v), v).not.toThrow();
    };
    check(TABLET_IDS, RUNES.length, getRune);
    check(INCANTATION_IDS, RUNEWORDS.length - 3, getRuneword);   // v0.12.0 새 주문 3종은 옛 id 없음
    check(RESONANCE_IDS, RESONANCES.length, (id) => { if (!RESONANCES.some((r) => r.id === id)) throw new Error(id); });
    check(BASE_IDS, 27 - 1, getBase);           // v0.8.0 시점 베이스(광부 랜턴 제외). v0.12.0에 늘어난 베이스는 옛 id 없음
    check(UNIQUE_IDS, 4, getUnique);   // v0.8.0 시점 유니크 4종
    check(MONSTER_IDS, MONSTERS.filter((m) => !['shield_mummy', 'blast_scarab'].includes(m.id)).length, getMonster);   // v0.16.0 새 몬스터는 옛 id 없음
    check(WEAPON_TYPE_IDS, Object.keys(WEAPON_TYPES).length, (id) => { if (!(id in WEAPON_TYPES)) throw new Error(id); });
  });

  it('v2 세이브(기존 id)를 변환하면 그대로 로드된다: 석판·도감·힌트·공명·장비·소켓·주문·유니크·의뢰·전시실', () => {
    const { mem, kv } = kvOf();
    const sword = { kind: 'equip', baseId: 'short_sword', rarity: 'normal', name: '불씨', affixes: [], sockets: 2, socketed: ['kenaz', 'raidho'], runeword: 'ember', rwRolls: [10, 9], mainSkill: 'bash' };
    const uniq = { kind: 'equip', baseId: 'war_axe', rarity: 'unique', name: '묘지기의 망치', uniqueId: 'gravekeeper_axe', affixes: [], sockets: 0, socketed: [], mainSkill: 'smash' };
    const helm = { kind: 'equip', baseId: 'iron_helm', rarity: 'normal', name: '철 투구', affixes: [], sockets: 0, socketed: [] };
    mem.set(SAVE_KEY_V2, JSON.stringify({
      version: 2, runeStorage: { fehu: 2, isa: 1 }, pouch: ['kenaz'], codex: ['ember', 'frost_oath'], hints: { dawn: 2 }, fragments: 3, gold: 777,
      resonances: ['steam_burst'], resonanceHints: { light_thorns: 1 },
      stash: { cols: 10, rows: 8, entries: [{ item: uniq, x: 0, y: 0 }, { item: { kind: 'rune', runeId: 'othala' }, x: 3, y: 0 }] },
      safePouch: { cols: 2, rows: 2, entries: [] }, loadout: { weapon: sword, helm },
      collector: [{ type: 'runes', rune: 'gebo', count: 3 }, { type: 'mainSkill', skill: 'pierce', weaponType: 'spear' }],
      gallery: [helm], stats: { runs: 5, maxDepth: 3 },
    }));
    const p = loadProfile(kv);
    expect(p.runeStorage).toEqual({ scarab: 2, moon: 1 });
    expect(p.pouch).toEqual(['flame']);
    expect(p.codex).toEqual(['sun_ember', 'moon_oath']);
    expect(p.hints).toEqual({ morning_star: 2 });
    expect(p.resonances).toEqual(['sun_moon_clash']);
    expect(p.resonanceHints).toEqual({ stinging_dawn: 1 });
    const w = p.loadout.weapon!;
    expect(w.baseId).toBe('rusty_machete');
    expect(w.socketed).toEqual(['flame', 'falcon']);
    expect(w.runeword).toBe('sun_ember');
    expect(w.name).toBe('태양신의 불씨');
    expect(p.loadout.helm!.baseId).toBe('pith_helmet');
    const [u, r] = p.stash.items() as [EquipItem, RuneItem];
    expect(u.uniqueId).toBe('lost_foreman_pick');
    expect(u.baseId).toBe('dig_pickaxe');
    expect(r.runeId).toBe('abyss_gate');
    expect(p.collector[0]).toMatchObject({ rune: 'scales' });
    expect(p.collector[1]).toMatchObject({ weaponType: 'harpoon' });
    expect((p.gallery[0] as EquipItem).baseId).toBe('pith_helmet');   // 박물관 전시로 이동 (기증 아님 — 돌려받을 수 있음)
    expect(p.gold).toBe(777);
    expect(mem.has(SAVE_KEY)).toBe(true);
    // 변환 후 v3로 다시 로드해도 그대로
    const q = loadProfile(kv);
    expect(q.loadout.weapon!.runeword).toBe('sun_ember');
    expect(q.runeStorage).toEqual({ scarab: 2, moon: 1 });
  });
});
