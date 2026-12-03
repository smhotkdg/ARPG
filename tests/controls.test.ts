import { describe, expect, it } from 'vitest';
import { actionOfKey, codeToKey, defaultKeymap, keymapOf, rebind, resetKeybinds, type KeybindOverrides } from '../src/core/keybinds';
import { CONTROLS, autoPickKinds, quickPickTarget, sortNearby, type PickCandidate } from '../src/core/controls';
import { UiStack } from '../src/ui/UiStack';
import { defaultProfile, fromSaved, toSaved } from '../src/core/save';

describe('v0.9.0 키 설정', () => {
  it('기본값: 액션 Q/E/R/F, 클래식 Q/W/E/R, 공통 Space·G·Tab·I·K·M', () => {
    expect(['skill1', 'skill2', 'skill3', 'skill4'].map((a) => defaultKeymap('action')[a as 'skill1'])).toEqual(['Q', 'E', 'R', 'F']);
    expect(['skill1', 'skill2', 'skill3', 'skill4'].map((a) => defaultKeymap('classic')[a as 'skill1'])).toEqual(['Q', 'W', 'E', 'R']);
    const k = defaultKeymap('action');
    expect([k.dash, k.pickup, k.nearby, k.inventory, k.codex, k.map]).toEqual(['SPACE', 'G', 'TAB', 'I', 'K', 'M']);
  });
  it('물리 키 코드 → 키 이름 (한글 입력 상태와 무관)', () => {
    expect(codeToKey('KeyQ')).toBe('Q'); expect(codeToKey('Digit3')).toBe('3'); expect(codeToKey('Space')).toBe('SPACE');
    expect(codeToKey('Tab')).toBe('TAB'); expect(codeToKey('Escape')).toBe('ESCAPE'); expect(codeToKey('F5')).toBe('F5');
  });
  it('다시 지정: 겹치면 맞바꾸고, 예약 키는 거부, 기본값으로 되돌리기', () => {
    const ov: KeybindOverrides = {};
    expect(rebind(ov, 'action', 'inventory', 'B')).toEqual({ ok: true, swappedWith: null });
    expect(keymapOf('action', ov).inventory).toBe('B');
    const r = rebind(ov, 'action', 'skill1', 'G');   // G = 빠른 줍기 → 맞바꿈
    expect(r).toEqual({ ok: true, swappedWith: 'pickup' });
    const km = keymapOf('action', ov);
    expect(km.skill1).toBe('G'); expect(km.pickup).toBe('Q');
    expect(actionOfKey(km, 'Q')).toBe('pickup');
    expect(rebind(ov, 'action', 'skill2', 'W').ok).toBe(false);      // 액션 모드 WASD는 이동
    expect(rebind(ov, 'classic', 'skill2', 'W').ok).toBe(true);
    expect(rebind(ov, 'action', 'dash', 'ESCAPE').ok).toBe(false);
    resetKeybinds(ov, 'action');
    expect(keymapOf('action', ov)).toEqual(defaultKeymap('action'));
    expect(keymapOf('classic', ov).skill2).toBe('W');                 // 다른 모드는 그대로
  });
  it('키·설정은 세이브에 저장되고 다시 불러와진다', () => {
    const p = defaultProfile();
    rebind(p.settings.keybinds, 'action', 'inventory', 'B');
    p.settings.autoPickup = false; p.settings.castMode = 'release';
    const q = fromSaved(JSON.parse(JSON.stringify(toSaved(p))));
    expect(keymapOf('action', q.settings.keybinds).inventory).toBe('B');
    expect(q.settings.autoPickup).toBe(false); expect(q.settings.castMode).toBe('release');
    // 옛 세이브(설정에 controlMode만 있음)는 새 항목을 기본값으로 채운다
    const old = fromSaved({ settings: { controlMode: 'classic' } } as never);
    expect(old.settings).toMatchObject({ controlMode: 'classic', autoPickup: true, alwaysLabels: false, minimap: true, keybinds: {} });
  });
});

describe('v0.9.0 줍기 규칙', () => {
  const c = (id: number, x: number, rank: number, kind: PickCandidate['kind'] = 'item'): PickCandidate => ({ id, x, y: 0, kind, rank });
  it('빠른 줍기: 반경 안에서는 등급 우선, 같으면 가까운 것 · 이동 없음', () => {
    const items = [c(1, 0.5, 1), c(2, 1.5, 6), c(3, 1.0, 6), c(4, 3, 9)];
    expect(quickPickTarget(items, { x: 0, y: 0 })).toEqual({ id: 3, walk: false });
  });
  it('반경 밖이면 가장 가까운 것으로 걸어간다, 너무 멀면 없음', () => {
    expect(quickPickTarget([c(1, 5, 1), c(2, 4, 0, 'gold')], { x: 0, y: 0 })).toEqual({ id: 2, walk: true });
    expect(quickPickTarget([c(1, CONTROLS.quickPickupWalkRange + 1, 9)], { x: 0, y: 0 })).toBeNull();
    expect(quickPickTarget([c(1, 0.2, 9, 'globe')], { x: 0, y: 0 })).toBeNull();   // 구급 상자는 밟아서
  });
  it('자동 줍기 대상: 켜면 석판·해독 노트, 끄면 없음 (장비·유물·석관은 항상 제외)', () => {
    expect(autoPickKinds(true)).toEqual(['rune', 'fragment']);
    expect(autoPickKinds(false)).toEqual([]);
  });
  it('주변 목록: 반경 안만, 등급 순', () => {
    const r = sortNearby([c(1, 1, 1), c(2, 2, 8), c(3, 3, 9), c(4, 0.5, 4)], { x: 0, y: 0 });
    expect(r.map((x) => x.id)).toEqual([2, 4, 1]);
  });
});

describe('v0.9.0 UI 스택 (ESC)', () => {
  it('연 순서대로 쌓이고 ESC는 맨 위 하나만 닫는다', () => {
    const st = new UiStack(); const closed: string[] = [];
    st.push({ id: 'inventory', close: () => closed.push('inventory') });
    st.push({ id: 'codex', close: () => closed.push('codex') });
    expect(st.closeTop()).toBe(true); expect(closed).toEqual(['codex']); expect(st.ids()).toEqual(['inventory']);
    st.push({ id: 'codex', close: () => closed.push('codex') });
    st.push({ id: 'inventory', close: () => closed.push('inventory') });   // 다시 열면 맨 위로
    expect(st.ids()).toEqual(['codex', 'inventory']);
    st.closeTop(); st.closeTop();
    expect(closed).toEqual(['codex', 'inventory', 'codex']);
    expect(st.closeTop()).toBe(false);   // 아무것도 없으면 false → 씬이 일시정지 메뉴를 연다
  });
});
