import { describe, expect, it } from 'vitest';
import { createItem } from '../src/core/items';
import { matchRuneword, socketRune } from '../src/core/runewords';
import { addFragment, addRunes, defaultProfile, discoverRuneword, loadProfile, saveProfile, synthesize, synthTarget } from '../src/core/save';
import { RUNEWORDS } from '../src/core/data';

describe('룬워드 판정', () => {
  it('정확한 순서로 채우면 룬워드로 변환 (이름 변경)', () => {
    const w = createItem('short_sword', 'normal', 2);
    expect(socketRune(w, 'kenaz')).toEqual({ ok: true, runeword: null });
    const r = socketRune(w, 'raidho');
    expect(r.ok && r.runeword?.id).toBe('ember');
    expect(w.runeword).toBe('ember');
    expect(w.name).toBe('불씨');
  });
  it('순서가 틀리면 룬워드 아님 (개별 효과만)', () => {
    const w = createItem('short_sword', 'normal', 2);
    socketRune(w, 'raidho'); socketRune(w, 'kenaz');
    expect(w.runeword).toBeUndefined();
    expect(w.socketed).toEqual(['raidho', 'kenaz']);
  });
  it('소켓 수가 다르면 룬워드 아님', () => {
    const w = createItem('war_axe', 'normal', 3);
    socketRune(w, 'kenaz'); socketRune(w, 'raidho');
    expect(matchRuneword(w)).toBeNull();
    socketRune(w, 'fehu');
    expect(w.runeword).toBeUndefined();
  });
  it('베이스 부위가 다르면 룬워드 아님', () => {
    const h = createItem('round_shield', 'normal', 3);
    for (const r of ['fehu', 'gebo', 'wunjo']) socketRune(h, r);
    expect(h.runeword).toBeUndefined();
    const helm = createItem('iron_helm', 'normal', 3);
    for (const r of ['fehu', 'gebo', 'wunjo']) socketRune(helm, r);
    expect(helm.runeword).toBe('merchants_blessing');
  });
  it('가시 왕관 / 서리 맹세(원안 이사-알기즈-이사 복원)', () => {
    const s = createItem('round_shield', 'normal', 3);
    for (const r of ['thurisaz', 'uruz', 'thurisaz']) socketRune(s, r);
    expect(s.runeword).toBe('crown_of_thorns');
    const a = createItem('chain_mail', 'normal', 3);
    for (const r of ['isa', 'algiz', 'isa']) socketRune(a, r);
    expect(a.runeword).toBe('frost_oath');
    const old = createItem('chain_mail', 'normal', 3);
    for (const r of ['isa', 'wunjo', 'isa']) socketRune(old, r);
    expect(old.runeword).toBeUndefined();   // 옛 조합으로는 새로 완성되지 않음 (이미 완성된 아이템은 id로 유효)
  });
  it('일반 등급이 아니면 장착 불가, 가득 차면 불가', () => {
    const m = createItem('iron_helm', 'magic', 0);
    expect(socketRune(m, 'fehu').ok).toBe(false);
    const w = createItem('short_sword', 'normal', 2);
    socketRune(w, 'fehu'); socketRune(w, 'fehu');
    expect(socketRune(w, 'fehu').ok).toBe(false);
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
    expect(discoverRuneword(p, 'ember')).toBe(false);
    expect(addFragment(p)?.runewordId).toBeUndefined();   // v0.5.0: 룬워드를 다 알면 공명 힌트로 넘어간다 (resonance.test.ts)
  });
});

describe('세이브 · 룬 합성', () => {
  it('저장/불러오기 왕복', () => {
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = defaultProfile();
    addRunes(p, ['fehu', 'fehu', 'isa']); discoverRuneword(p, 'ember'); addFragment(p);
    saveProfile(p, kv);
    const q = loadProfile(kv);
    expect(q.runeStorage).toEqual({ fehu: 2, isa: 1 });
    expect(q.codex).toEqual(['ember']);
    expect(q.fragments).toBe(1);
  });
  it('같은 룬 3개 → 다음 순번 1개, 미구현 룬으로는 불가', () => {
    const p = defaultProfile();
    addRunes(p, ['fehu', 'fehu', 'fehu', 'fehu']);
    expect(synthesize(p, 'fehu')).toBe('uruz');
    expect(p.runeStorage).toEqual({ fehu: 1, uruz: 1 });
    expect(synthesize(p, 'fehu')).toBeNull();
    expect(synthTarget('wunjo')?.id).toBe('hagalaz'); // v0.4.0: 24룬 전부 효과 구현 → 합성이 24번까지 이어진다
    expect(synthTarget('dagaz')?.id).toBe('othala');
    expect(synthTarget('othala')).toBeNull();          // 24번 다음은 없음
  });
});
