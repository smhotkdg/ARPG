// v0.17.0 방향 히스테리시스 · 공격 이동 판정 · 보스 포탈 자리 · 출구 확인 · 상호작용 키
import { describe, expect, it } from 'vitest';
import { angDiff, nearestDir, pickDir, resolveDir, RIG, tileAngle, type Dir8 } from '../src/core/facing';
import { actionClick, assistTarget, inReach } from '../src/core/controls';
import { exploredPct, inAvoid, leftoverSummary, pickPortalSpots, shouldAskExit } from '../src/core/portals';
import { actionOfKey, defaultKeymap, keymapOf, rebind, type KeybindOverrides } from '../src/core/keybinds';
import { generateBossArena } from '../src/core/mapgen';
import { spreadDrops } from '../src/core/labelLayout';
import ANCHORS from '../src/data/weaponAnchors.json';

describe('v0.17.0 방향 (8방향 · 히스테리시스 · 최소 유지)', () => {
  it('화면 방향 → 타일 각도 → 가장 가까운 방향 (화면 오른쪽 = e, 아래 = s, 2:1 대각선 = se)', () => {
    expect(nearestDir(tileAngle(1, 0))).toBe('e'); expect(nearestDir(tileAngle(0, 1))).toBe('s'); expect(nearestDir(tileAngle(0, -1))).toBe('n'); expect(nearestDir(tileAngle(-1, 0))).toBe('w');
    expect(nearestDir(tileAngle(64, 32))).toBe('se'); expect(nearestDir(tileAngle(64, -32))).toBe('ne'); expect(nearestDir(tileAngle(-64, 32))).toBe('sw'); expect(nearestDir(tileAngle(-64, -32))).toBe('nw');
    expect(angDiff(170, -170)).toBe(-20);
  });
  it('경계 근처에서 왔다 갔다 해도 방향이 깜빡이지 않는다 (±hysteresisDeg)', () => {
    // se(0)와 s(45)의 경계 = 22.5°. 18°~27° 사이를 흔들어도 처음 방향 유지
    let d: Dir8 = 'se'; let changes = 0;
    for (let i = 0; i < 200; i++) { const a = 22.5 + Math.sin(i) * 4.5; const n = pickDir(a, d, 1); if (n !== d) changes++; d = n; }
    expect(changes).toBe(0);
    // 경계를 히스테리시스만큼 넘으면 바뀐다
    expect(pickDir(22.5 + RIG.hysteresisDeg + 1, 'se', 1)).toBe('s');
    expect(pickDir(22.5 + RIG.hysteresisDeg - 1, 'se', 1)).toBe('se');
    // 화면 대각선(2:1)으로 움직이기 시작하면 정측면에서 남동으로 바뀐다 (화면 각도로 고르면 삼켜지던 문제)
    expect(pickDir(tileAngle(64, 32), 'e', 1)).toBe('se');
  });
  it('방향을 바꾼 직후 minHoldSec 동안은 유지', () => {
    expect(pickDir(90, 'se', RIG.minHoldSec / 2)).toBe('se');
    expect(pickDir(90, 'se', RIG.minHoldSec + 0.01)).toBe('sw');
  });
  it('원을 그리며 돌면 8방향을 차례로 한 번씩 지난다 (중복 전환 없음)', () => {
    let d: Dir8 | null = null; const seq: Dir8[] = []; let t = 1;
    for (let a = 0; a <= 360; a += 3) { const n = pickDir(a, d, t); if (n !== d) { seq.push(n); t = 0; } d = n; t += 0.05; }
    expect(seq.length).toBe(9);   // e → se → s → sw → w → nw → n → ne → e
    expect(new Set(seq).size).toBe(8);
  });
  it('그림 방향: sw·w·nw는 반전, 그림이 없는 동작은 가장 가까운 방향으로 대체', () => {
    const all = new Set(['s', 'se', 'e', 'ne', 'n']);
    expect(resolveDir('w', all)).toEqual({ draw: 'e', flip: true });
    expect(resolveDir('sw', all)).toEqual({ draw: 'se', flip: true });
    expect(resolveDir('s', all)).toEqual({ draw: 's', flip: false });
    const two = new Set(['se', 'ne']);   // v0.14.0처럼 2방향만
    expect(resolveDir('s', two).draw).toBe('se');
    expect(resolveDir('n', two).draw).toBe('ne');
    expect(resolveDir('e', two).draw).toMatch(/se|ne/);
    expect(resolveDir('w', two).flip).toBe(true);
  });
  it('아틀라스: 모든 동작에 s·se·e·ne·n 그림이 있다 (새 _sen 시트 연결)', () => {
    const frames = (ANCHORS as unknown as { frames: Record<string, unknown>; anims: Record<string, { frames: number }> });
    for (const anim of ['idle', 'run', 'slash', 'heavy', 'thrust', 'shoot', 'roll', 'hit', 'death', 'cast'])
      for (const d of ['s', 'se', 'e', 'ne', 'n']) for (let i = 0; i < frames.anims[anim].frames; i++) expect(frames.frames[`${anim}_${d}_${i}`], `${anim}_${d}_${i}`).toBeTruthy();
  });
});

describe('v0.17.0 공격 이동 · 허공 공격 방지', () => {
  it('판정: Shift → 제자리 · 대상 → 쫓아가서 · 사거리 안 앞 적 → 휘두름 · 없음 → 걷기(방지 켬)/휘두름(끔)', () => {
    expect(actionClick({ shift: true, target: true, ahead: true, whiffGuard: true })).toBe('inplace');
    expect(actionClick({ shift: false, target: true, ahead: false, whiffGuard: true })).toBe('chase');
    expect(actionClick({ shift: false, target: false, ahead: true, whiffGuard: true })).toBe('swing');
    expect(actionClick({ shift: false, target: false, ahead: false, whiffGuard: true })).toBe('walk');
    expect(actionClick({ shift: false, target: false, ahead: false, whiffGuard: false })).toBe('swing');
  });
  it('커서 주변 보정 반경(1.2타일) 안의 가장 가까운 적', () => {
    const ms = [{ x: 5, y: 5, id: 1 }, { x: 6.1, y: 5, id: 2 }, { x: 9, y: 9, id: 3 }];
    expect(assistTarget(ms, { x: 5.9, y: 5 })?.id).toBe(2);
    expect(assistTarget(ms, { x: 7.5, y: 7.5 })).toBeNull();
  });
  it('사거리 판정 = 발동 판정 (사거리 + 대상 반지름 + 플레이어 반지름 절반)', () => {
    const p = { x: 0, y: 0, radius: 0.3 }; const m = { x: 2, y: 0, radius: 0.4 };
    expect(inReach(p, m, 1.5)).toBe(true);
    expect(inReach(p, m, 1.4)).toBe(false);
  });
});

describe('v0.17.0 보스 포탈 · 출구 확인', () => {
  const map = generateBossArena();
  const arena = map.rooms[1];
  const walk = (x: number, y: number) => map.walkableR(x, y, 0.45);
  it('포탈 두 개: 아레나 안 · 서로 3타일 이상 · 전리품 분산 반경 밖 (보스가 어디서 쓰러져도)', () => {
    for (const death of [map.exit, { x: arena.x + 3, y: arena.y + 3 }, { x: arena.x + arena.w - 3, y: arena.y + arena.h - 4 }, { x: arena.x + 2, y: arena.y + arena.h - 2 }]) {
      const [a, b] = pickPortalSpots(arena, death, walk);
      for (const s of [a, b]) {
        expect(walk(s.x, s.y)).toBe(true);
        expect(s.x >= arena.x && s.x < arena.x + arena.w && s.y >= arena.y && s.y < arena.y + arena.h).toBe(true);
        expect(Math.hypot(s.x - death.x, s.y - death.y)).toBeGreaterThan(3.2);
      }
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(3);
    }
  });
  it('보스 드랍은 포탈 자리를 피한다 (금지 영역)', () => {
    const death = map.exit;
    const spots = pickPortalSpots(arena, death, walk);
    const avoid = spots.map((s) => ({ ...s, r: 1.4 }));
    const drops = spreadDrops(death.x, death.y, 40, [], (x, y) => map.walkableR(x, y, 0.2) && !inAvoid(x, y, avoid));
    for (const d of drops) expect(inAvoid(d.x, d.y, avoid)).toBe(false);
  });
  it('남은 아이템 요약 (희귀 이상 = 우선순위 6 이상) · 출구 확인 설정', () => {
    const s = leftoverSummary([{ rank: 1, kind: 'item' }, { rank: 6, kind: 'item' }, { rank: 7, kind: 'rune' }, { rank: 0, kind: 'gold' }, { rank: 3, kind: 'fragment' }]);
    expect(s).toEqual({ n: 3, rare: 2 });
    expect(shouldAskExit('always', 0)).toBe(true);
    expect(shouldAskExit('rare', 0)).toBe(false);
    expect(shouldAskExit('rare', 1)).toBe(true);
    expect(shouldAskExit('never', 5)).toBe(false);
    expect(exploredPct([1, 0, 1, 1], (i) => i !== 3)).toBe(67);
  });
});

describe('v0.17.0 상호작용 키 (문맥 키)', () => {
  it('기본 E — 액션 모드 스킬 2(E)와 같은 키여도 그 키의 행동은 스킬 (상호작용은 근처에 대상이 있을 때만 먼저)', () => {
    const km = defaultKeymap('action');
    expect(km.interact).toBe('E');
    expect(actionOfKey(km, 'E')).toBe('skill2');
    const ov: KeybindOverrides = {};
    // 상호작용을 다른 키로 옮겨도 맞바꾸지 않는다
    expect(rebind(ov, 'action', 'interact', 'Q')).toEqual({ ok: true, swappedWith: null });
    expect(keymapOf('action', ov).skill1).toBe('Q');
    // 아무도 안 쓰는 키면 상호작용으로
    rebind(ov, 'action', 'interact', 'X');
    expect(actionOfKey(keymapOf('action', ov), 'X')).toBe('interact');
    // 스킬을 상호작용 키로 옮겨도 상호작용은 그대로
    expect(rebind(ov, 'action', 'skill3', 'X').ok).toBe(true);
    expect(keymapOf('action', ov).interact).toBe('X');
  });
});
