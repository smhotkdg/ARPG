// v0.9.0 키 설정 (Phaser 비의존). 기본값은 data/keybinds.json, 사용자 값은 profile.settings.keybinds[모드].
import data from '../data/keybinds.json';

export type ControlModeKey = 'action' | 'classic';
export type BindAction = 'skill1' | 'skill2' | 'skill3' | 'skill4' | 'dash' | 'pickup' | 'nearby' | 'inventory' | 'codex' | 'map' | 'potion' | 'skillInfo' | 'interact' | 'rightClick';
/** v0.17.0 문맥 키: 다른 행동과 키를 같이 써도 된다 (근처에 상호작용 대상이 있을 때만 먼저 처리) */
export const CONTEXT_ACTIONS: BindAction[] = ['interact'];
export type Keymap = Record<BindAction, string>;
export type KeybindOverrides = Partial<Record<ControlModeKey, Partial<Keymap>>>;

export const BIND_ACTIONS = Object.keys(data.actions) as BindAction[];
export const BIND_NAMES = data.actions as Record<BindAction, string>;
export const SKILL_ACTIONS: BindAction[] = ['skill1', 'skill2', 'skill3', 'skill4'];
export const defaultKeymap = (mode: ControlModeKey): Keymap => ({ ...(data.defaults[mode] as Keymap) });
export const reservedKeys = (mode: ControlModeKey): string[] => data.reserved[mode];

/** 기본값 + 사용자 값 */
export function keymapOf(mode: ControlModeKey, ov: KeybindOverrides | undefined): Keymap {
  return { ...defaultKeymap(mode), ...(ov?.[mode] ?? {}) };
}

/** KeyboardEvent.code → 키 이름 (한글 입력 상태에서도 물리 키 기준) */
export function codeToKey(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `NUM${code.slice(6)}`;
  if (/^F\d{1,2}$/.test(code)) return code;
  const map: Record<string, string> = {
    Space: 'SPACE', Tab: 'TAB', Escape: 'ESCAPE', AltLeft: 'ALT', AltRight: 'ALT', ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT',
    ControlLeft: 'CTRL', ControlRight: 'CTRL', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', CapsLock: 'CAPS',
  };
  return map[code] ?? code.toUpperCase();
}

/** v0.18.0 마우스 버튼 → 키 이름 (MouseEvent.button: 1 휠, 2 오른쪽, 3·4 옆 버튼). 왼쪽 버튼(0)은 지정할 수 없다 */
export function mouseButtonKey(button: number): string | null {
  return ({ 1: 'MOUSE3', 2: 'MOUSE2', 3: 'MOUSE4', 4: 'MOUSE5' } as Record<number, string>)[button] ?? null;
}

/** 화면 표시용 키 이름 */
export function keyLabel(key: string): string {
  return ({ SPACE: 'Space', TAB: 'Tab', ESCAPE: 'Esc', SHIFT: 'Shift', CTRL: 'Ctrl', CAPS: 'Caps', MOUSE2: '우클릭', MOUSE3: '휠 클릭', MOUSE4: '마우스 4', MOUSE5: '마우스 5' } as Record<string, string>)[key] ?? key;
}

/** 키 이름 → 행동 (문맥 키는 그 키를 쓰는 다른 행동이 없을 때만) */
export function actionOfKey(map: Keymap, key: string): BindAction | null {
  for (const a of BIND_ACTIONS) if (map[a] === key && !CONTEXT_ACTIONS.includes(a)) return a;
  for (const a of CONTEXT_ACTIONS) if (map[a] === key) return a;
  return null;
}

export type RebindResult = { ok: true; swappedWith: BindAction | null } | { ok: false; reason: string };
/**
 * 키 다시 지정. 다른 행동이 쓰던 키면 서로 맞바꾼다. 예약 키(액션 모드의 WASD, ESC, Alt, Shift·Ctrl)는 거부.
 * ov를 직접 고친다.
 */
export function rebind(ov: KeybindOverrides, mode: ControlModeKey, action: BindAction, key: string): RebindResult {
  if (reservedKeys(mode).includes(key) || key === 'SHIFT' || key === 'CTRL') return { ok: false, reason: `${keyLabel(key)} 키는 지정할 수 없습니다` };
  const cur = keymapOf(mode, ov);
  const prev = cur[action];
  if (prev === key) return { ok: true, swappedWith: null };
  // 문맥 키(상호작용)는 다른 행동과 겹쳐도 맞바꾸지 않는다
  const other = CONTEXT_ACTIONS.includes(action) ? null : (BIND_ACTIONS.find((a) => cur[a] === key && !CONTEXT_ACTIONS.includes(a)) ?? null);
  const next: Partial<Keymap> = { ...(ov[mode] ?? {}), [action]: key };
  if (other) next[other] = prev;
  // 기본값과 같은 항목은 지워 둔다 (기본값이 바뀌면 따라가도록)
  const def = defaultKeymap(mode);
  for (const a of Object.keys(next) as BindAction[]) if (next[a] === def[a]) delete next[a];
  ov[mode] = next;
  return { ok: true, swappedWith: other };
}

export function resetKeybinds(ov: KeybindOverrides, mode: ControlModeKey) { delete ov[mode]; }
