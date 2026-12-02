import { describe, expect, it } from 'vitest';
import { createItem } from '../src/core/items';
import { matchRuneword, socketRune } from '../src/core/runewords';
import { addFragment, addRunes, defaultProfile, discoverRuneword, loadProfile, saveProfile, synthesize, synthTarget } from '../src/core/save';
import { RUNEWORDS } from '../src/core/data';

describe('룬워드 판정', () => {
  it('정확한 순서로 채우면 룬워드로 변환 (이름 변경)', () => {
    const w = createItem('rusty_machete', 'normal', 2);
    expect(socketRune(w, 'flame')).toEqual({ ok: true, runeword: null });
    const r = socketRune(w, 'falcon');
    expect(r.ok && r.runeword?.id).toBe('sun_ember');
    expect(w.runeword).toBe('sun_ember');
    expect(w.name).toBe('태양신의 불씨');
  });
  it('순서가 틀리면 룬워드 아님 (개별 효과만)', () => {
    const w = createItem('rusty_machete', 'normal', 2);
    socketRune(w, 'falcon'); socketRune(w, 'flame');
    expect(w.runeword).toBeUndefined();
    expect(w.socketed).toEqual(['falcon', 'flame']);
  });
  it('소켓 수가 다르면 룬워드 아님', () => {
    const w = createItem('dig_pickaxe', 'normal', 3);
    socketRune(w, 'flame'); socketRune(w, 'falcon');
    expect(matchRuneword(w)).toBeNull();
    socketRune(w, 'scarab');
    expect(w.runeword).toBeUndefined();
  });
  it('베이스 부위가 다르면 룬워드 아님', () => {
    const h = createItem('iron_plate_shield', 'normal', 3);
    for (const r of ['scarab', 'scales', 'ankh']) socketRune(h, r);
    expect(h.runeword).toBeUndefined();
    const helm = createItem('pith_helmet', 'normal', 3);
    for (const r of ['scarab', 'scales', 'ankh']) socketRune(helm, r);
    expect(helm.runeword).toBe('pharaoh_wealth');
  });
  it('가시 왕관 / 서리 맹세(원안 이사-알기즈-이사 복원)', () => {
    const s = createItem('iron_plate_shield', 'normal', 3);
    for (const r of ['scorpion', 'bull', 'scorpion']) socketRune(s, r);
    expect(s.runeword).toBe('scorpion_crown');
    const a = createItem('leather_vest', 'normal', 3);
    for (const r of ['moon', 'wing', 'moon']) socketRune(a, r);
    expect(a.runeword).toBe('moon_oath');
    const old = createItem('leather_vest', 'normal', 3);
    for (const r of ['moon', 'ankh', 'moon']) socketRune(old, r);
    expect(old.runeword).toBeUndefined();   // 옛 조합으로는 새로 완성되지 않음 (이미 완성된 아이템은 id로 유효)
  });
  it('일반 등급이 아니면 장착 불가, 가득 차면 불가', () => {
    const m = createItem('pith_helmet', 'magic', 0);
    expect(socketRune(m, 'scarab').ok).toBe(false);
    const w = createItem('rusty_machete', 'normal', 2);
    socketRune(w, 'scarab'); socketRune(w, 'scarab');
    expect(socketRune(w, 'scarab').ok).toBe(false);
  });
});

describe('도감 · 고문서 조각', () => {
  it('조각마다 힌트 단계 공개, 진행 중인 룬워드 우선, 3단계 후 다음', () => {
    const p = defaultProfile();
    const a = addFragment(p)!; const b = addFragment(p)!; const c = addFragment(p)!;
    expect([a.level, b.level, c.level]).toEqual([1, 2, 3]);
    expect(a.runewordId).toBe(b.runewordId);
    const d = addFragment(p)!;
    expect(d.runewordId).not.toBe(a.runewordId);
    expect(d.level).toBe(1);
  });
  it('발견한 룬워드는 힌트 대상에서 제외, 모두 알면 룬워드 힌트 없음', () => {
    const p = defaultProfile();
    for (const rw of RUNEWORDS) expect(discoverRuneword(p, rw.id)).toBe(true);
    expect(discoverRuneword(p, 'sun_ember')).toBe(false);
    expect(addFragment(p)?.runewordId).toBeUndefined();   // v0.5.0: 룬워드를 다 알면 공명 힌트로 넘어간다 (resonance.test.ts)
  });
});

describe('세이브 · 룬 합성', () => {
  it('저장/불러오기 왕복', () => {
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = defaultProfile();
    addRunes(p, ['scarab', 'scarab', 'moon']); discoverRuneword(p, 'sun_ember'); addFragment(p);
    saveProfile(p, kv);
    const q = loadProfile(kv);
    expect(q.runeStorage).toEqual({ scarab: 2, moon: 1 });
    expect(q.codex).toEqual(['sun_ember']);
    expect(q.fragments).toBe(1);
  });
  it('같은 룬 3개 → 다음 순번 1개, 미구현 룬으로는 불가', () => {
    const p = defaultProfile();
    addRunes(p, ['scarab', 'scarab', 'scarab', 'scarab']);
    expect(synthesize(p, 'scarab')).toBe('bull');
    expect(p.runeStorage).toEqual({ scarab: 1, bull: 1 });
    expect(synthesize(p, 'scarab')).toBeNull();
    expect(synthTarget('ankh')?.id).toBe('storm'); // v0.4.0: 24룬 전부 효과 구현 → 합성이 24번까지 이어진다
    expect(synthTarget('dawn_star')?.id).toBe('abyss_gate');
    expect(synthTarget('abyss_gate')).toBeNull();          // 24번 다음은 없음
  });
});
