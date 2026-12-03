// 현재 조작 모드의 키 설정 조회 (판 중·베이스캠프 공통)
import { keyLabel, keymapOf, SKILL_ACTIONS, type BindAction, type Keymap } from '../core/keybinds';
import { profile } from './profile';

export const currentKeymap = (): Keymap => keymapOf(profile.settings.controlMode, profile.settings.keybinds);
export const keyOf = (a: BindAction) => keyLabel(currentKeymap()[a]);
export const skillKeyLabels = () => SKILL_ACTIONS.map((a) => keyOf(a));
