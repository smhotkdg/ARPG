import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { getRuneword, getBase, RUNEWORDS, BASES } from '../src/core/data';
import { createItem } from '../src/core/items';
import { socketRune } from '../src/core/runewords';
import { computeStats, STAT_LABELS } from '../src/core/stats';
import {
  activeResonances, applyMilestones, codexCount, codexTotal, discoverResonance, MILESTONES, milestoneBonuses, nextMilestone, RESONANCES,
} from '../src/core/resonance';
import { addFragment, defaultProfile, discoverRuneword, emptyEquipment, loadProfile, pouchSize, saveProfile } from '../src/core/save';
import type { Equipment } from '../src/core/types';

const make = (rwId: string) => {
  const rw = getRuneword(rwId);
  const base = BASES.find((b) => b.slot === rw.slot && b.maxSockets >= rw.sockets)!;
  const it = createItem(base.id, 'normal', rw.sockets);
  for (const r of rw.runes) socketRune(it, r, new Rng(2));
  expect(it.runeword).toBe(rwId);
  return it;
};
const wear = (...ids: string[]): Equipment => {
  const eq = emptyEquipment();
  for (const id of ids) { const it = make(id); eq[getBase(it.baseId).slot] = it; }
  return eq;
};

describe('룬 공명 데이터', () => {
  it('6종, 존재하는 룬워드 2개(서로 다른 부위라 동시 착용 가능), 효과 스탯 유효', () => {
    expect(RESONANCES.length).toBe(6);
    const ids = new Set(RUNEWORDS.map((r) => r.id));
    for (const r of RESONANCES) {
      expect(r.runewords.length).toBe(2);
      for (const id of r.runewords) expect(ids.has(id), `${r.id}:${id}`).toBe(true);
      expect(getRuneword(r.runewords[0]).slot).not.toBe(getRuneword(r.runewords[1]).slot);
      for (const e of r.effects) expect(STAT_LABELS[e.stat]).toBeTypeOf('function');
    }
    expect(new Set(RESONANCES.map((r) => r.runewords.slice().sort().join('+'))).size).toBe(6);
  });
});

describe('룬 공명 발동', () => {
  it('두 룬워드를 동시에 착용해야만 활성, 효과가 computeStats에 합산된다', () => {
    expect(activeResonances(wear('ember')).map((r) => r.id)).toEqual([]);
    const eq = wear('ember', 'frost_oath');
    expect(activeResonances(eq).map((r) => r.id)).toEqual(['steam_burst']);
    const s = computeStats({ level: 1, equipment: eq });
    expect(s.resonances).toEqual(['steam_burst']);
    const without = computeStats({ level: 1, equipment: wear('ember') });
    expect(s.fireDamage - without.fireDamage).toBeGreaterThanOrEqual(4);
  });
  it('여러 공명이 동시에 활성될 수 있다 (겨울의 문 + 서리 맹세 + 상인의 축복)', () => {
    const ids = activeResonances(wear('winters_gate', 'frost_oath', 'merchants_blessing')).map((r) => r.id).sort();
    expect(ids).toEqual(['eternal_winter', 'frozen_vault']);
  });
  it('도감 등록은 처음 한 번만', () => {
    const p = defaultProfile();
    expect(discoverResonance(p, 'steam_burst')).toBe(true);
    expect(discoverResonance(p, 'steam_burst')).toBe(false);
    expect(p.resonances).toEqual(['steam_burst']);
  });
});

describe('도감 마일스톤', () => {
  it('등록 수 = 룬워드 + 공명, 총 14종', () => {
    const p = defaultProfile();
    discoverRuneword(p, 'ember'); discoverResonance(p, 'steam_burst');
    expect(codexCount(p)).toBe(2);
    expect(codexTotal()).toBe(14);
    expect(MILESTONES.map((m) => m.count)).toEqual([2, 4, 6, 9, 12]);
  });
  it('단계별 해금: 안전 주머니·룬 주머니·창고·칭호', () => {
    const p = defaultProfile();
    const all = [...RUNEWORDS.map((r) => ['rw', r.id]), ...RESONANCES.map((r) => ['res', r.id])] as [string, string][];
    const add = (n: number) => { while (codexCount(p) < n) { const [k, id] = all[codexCount(p)]; if (k === 'rw') discoverRuneword(p, id); else discoverResonance(p, id); } applyMilestones(p); };
    expect(p.safePouch.cols * p.safePouch.rows).toBe(4);
    expect(pouchSize(p)).toBe(3);
    add(2); expect([p.safePouch.cols, p.safePouch.rows]).toEqual([2, 3]);
    add(4); expect(pouchSize(p)).toBe(4);
    const rows = p.stash.rows;
    add(6); expect(p.stash.rows).toBe(rows + 2);
    add(9); expect([p.safePouch.cols, p.safePouch.rows]).toEqual([3, 3]);
    expect(p.title).toBeNull();
    add(12); expect(p.title).toBe('룬의 학자');
    expect(nextMilestone(p)).toBeNull();
    // 여러 번 적용해도 같은 결과 (창고 줄이 계속 늘지 않음)
    applyMilestones(p); applyMilestones(p);
    expect(p.stash.rows).toBe(rows + 2);
    expect(milestoneBonuses(p).runePouch).toBe(1);
  });
  it('applyMilestones(prev)는 새로 열린 마일스톤만 돌려준다', () => {
    const p = defaultProfile();
    discoverRuneword(p, 'ember');
    const before = codexCount(p);
    discoverRuneword(p, 'dawn');
    expect(applyMilestones(p, before).map((m) => m.count)).toEqual([2]);
    expect(applyMilestones(p, codexCount(p))).toEqual([]);
  });
  it('저장/불러오기 후에도 공명·힌트·마일스톤 크기 유지', () => {
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = defaultProfile();
    for (const id of ['ember', 'dawn', 'sunspear', 'frost_oath']) discoverRuneword(p, id);
    discoverResonance(p, 'steam_burst'); discoverResonance(p, 'dawnspear');
    p.resonanceHints.light_thorns = 1;
    applyMilestones(p);
    saveProfile(p, kv);
    const q = loadProfile(kv);
    expect(q.resonances).toEqual(['steam_burst', 'dawnspear']);
    expect(q.resonanceHints.light_thorns).toBe(1);
    expect(q.stash.rows).toBe(p.stash.rows);
    expect([q.safePouch.cols, q.safePouch.rows]).toEqual([2, 3]);
  });
  it('룬워드를 다 알면 고문서 조각이 공명 힌트를 공개한다 (2단계)', () => {
    const p = defaultProfile();
    for (const rw of RUNEWORDS) discoverRuneword(p, rw.id);
    const a = addFragment(p)!; const b = addFragment(p)!;
    expect(a.resonanceId).toBeDefined();
    expect(b.resonanceId).toBe(a.resonanceId);
    expect([a.level, b.level]).toEqual([1, 2]);
    const c = addFragment(p)!;
    expect(c.resonanceId).not.toBe(a.resonanceId);
    for (const r of RESONANCES) discoverResonance(p, r.id);
    expect(addFragment(p)).toBeNull();
  });
});
