import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import '../src/core/relic';
import { BASES, UNIQUES } from '../src/core/data';
import { createItem, generateItem, uniquePool } from '../src/core/items';
import { buildLinks, convertFor, equipSpecials, itemSkillLinks } from '../src/core/itemSkills';
import { computeStats } from '../src/core/stats';
import { defaultProfile, emptyEquipment, fromSaved, toSaved } from '../src/core/save';
import { equipSlotFor, fitsSlot } from '../src/core/types';

const N = 100_000;
const uniq = (id: string) => { const u = UNIQUES.find((x) => x.id === id)!; const it = createItem(u.base, 'unique'); it.uniqueId = u.id; it.name = u.name; return it; };

describe('v0.12.0 새 장비 칸', () => {
  it('반지 2칸: 빈 칸 우선, 반지 베이스는 두 칸 모두에 맞음', () => {
    const eq = emptyEquipment();
    expect(equipSlotFor('ring', eq)).toBe('ring1');
    eq.ring1 = createItem('signet_ring');
    expect(equipSlotFor('ring', eq)).toBe('ring2');
    expect(fitsSlot('ring', 'ring2')).toBe(true); expect(fitsSlot('ring', 'amulet')).toBe(false);
    expect(equipSlotFor('boots', eq)).toBe('boots');
  });
  it('장신구 스탯이 합산된다 (반지 2개 모두)', () => {
    const eq = emptyEquipment();
    eq.ring1 = createItem('signet_ring'); eq.ring2 = createItem('signet_ring'); eq.boots = createItem('desert_boots');
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.damagePct).toBe(8); expect(s.moveSpeedPct).toBe(6);
  });
  it('옛 세이브(장비 5칸)도 새 칸을 빈 칸으로 채운다', () => {
    const p = defaultProfile();
    const saved = JSON.parse(JSON.stringify(toSaved(p)));
    for (const k of ['amulet', 'ring1', 'ring2', 'belt', 'boots']) delete saved.loadout[k];
    const q = fromSaved(saved);
    expect(q.loadout.ring1).toBeNull(); expect(q.loadout.boots).toBeNull();
  });
  it('새 부위 드랍 비중 = 베이스 수 비율 (10만 회 ±1%)', () => {
    const r = new Rng(12); const c: Record<string, number> = {};
    for (let i = 0; i < N; i++) { const it = generateItem(r, { rarity: 'magic' }); const s = BASES.find((b) => b.id === it.baseId)!.slot; c[s] = (c[s] ?? 0) + 1; }
    for (const s of ['amulet', 'ring', 'belt', 'boots']) {
      const want = (BASES.filter((b) => b.slot === s).length / BASES.length) * 100;
      expect(Math.abs(((c[s] ?? 0) / N) * 100 - want), s).toBeLessThanOrEqual(1);
    }
  });
  it('유니크 깊이 분포: 깊이 조건에 맞는 유니크가 고르게 (10만 회 ±1%)', () => {
    for (const depth of [1, 3]) {
      const pool = uniquePool(depth); const r = new Rng(30 + depth); const c: Record<string, number> = {};
      for (let i = 0; i < N; i++) { const it = generateItem(r, { rarity: 'unique', depth }); c[it.uniqueId!] = (c[it.uniqueId!] ?? 0) + 1; }
      expect(Object.keys(c).sort()).toEqual(pool.map((u) => u.id).sort());
      for (const u of pool) expect(Math.abs((c[u.id] / N) * 100 - 100 / pool.length), u.id).toBeLessThanOrEqual(1);
    }
    expect(uniquePool(1).length).toBeLessThan(uniquePool(4).length);
  });
  it('반지만 스킬 전용 옵션 2줄까지', () => {
    const r = new Rng(40); let ring2 = 0; let other2 = 0;
    for (let i = 0; i < 4000; i++) {
      const ringIt = generateItem(r, { rarity: 'rare', baseId: 'turquoise_ring' }); if (ringIt.skillMod2) ring2++;
      const helm = generateItem(r, { rarity: 'rare', baseId: 'pith_helmet' }); if (helm.skillMod2) other2++;
    }
    expect(ring2).toBeGreaterThan(50); expect(other2).toBe(0);
  });
});

describe('v0.12.0 발동 · 변환 · 변형 부여 · 벨트', () => {
  it('장착 장비에서 발동·변환·변형 부여·구급 상자 칸을 모은다', () => {
    const eq = emptyEquipment();
    eq.amulet = uniq('priest_eye_charm');       // 변형 mark.spread + 적중 시 저주의 사슬
    eq.ring1 = uniq('robber_wedding_ring');     // 변형 rend.burst + 처치 시 폭발 화살
    eq.belt = createItem('bandolier');
    const sp = equipSpecials(eq);
    expect(sp.grants.map((g) => g.card).sort()).toEqual(['mark.spread', 'rend.burst']);
    expect(sp.procs.map((p) => `${p.trigger}:${p.skill}`).sort()).toEqual(['hit:proc_curse_chain', 'kill:explosive_arrow']);
    expect(sp.potionSlots).toBe(3);
  });
  it('변환: 대상(전체·근접·원거리·스킬) 판정, 합계 100% 상한', () => {
    const sp = { procs: [], grants: [], potionSlots: 0, converts: [
      { skill: 'all', to: 'fire' as const, pct: 30, source: 'a' }, { skill: 'ranged', to: 'cold' as const, pct: 35, source: 'b' },
      { skill: 'rend', to: 'fire' as const, pct: 80, source: 'c' } ] };
    expect(convertFor(sp, 'bash', 'melee')).toEqual({ fire: 30, cold: 0 });
    expect(convertFor(sp, 'rapid_shot', 'ranged')).toEqual({ fire: 30, cold: 35 });
    const r = convertFor(sp, 'rend', 'melee'); expect(Math.round(r.fire + r.cold)).toBe(100);
  });
  it('아이템 → 연결 스킬, 빌드 연결 판정', () => {
    const sh = uniq('hunter_last_shotgun');
    const links = itemSkillLinks(sh);
    expect(links.some((l) => l.skill === 'spread_shot' && l.kind === 'variant')).toBe(true);
    expect(buildLinks(sh, { main: 'spread_shot', skills: [] })).toHaveLength(1);
    expect(buildLinks(sh, { main: 'bash', skills: [] })).toHaveLength(0);
    const unid = generateItem(new Rng(1), { rarity: 'rare', unidentified: true });
    expect(itemSkillLinks(unid)).toEqual([]);
  });
});
