// v0.9.0 상황별 커서 (CSS cursor, SVG 데이터 URI): 기본 / 몬스터 위(검) / 아이템 라벨 위(손) / 상호작용 대상 위(문)
export type CursorKind = 'default' | 'attack' | 'item' | 'interact';

const svg = (body: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>${body}</svg>`)}")`;
const ARROW = "<path d='M3 2 L3 24 L9 18 L13 28 L17 26 L13 17 L21 17 Z' fill='#e8d8b0' stroke='#2a1c0c' stroke-width='1.6' stroke-linejoin='round'/>";
const SWORD = "<path d='M4 4 L8 4 L22 18 L18 22 L4 8 Z' fill='#d8dce8' stroke='#20242c' stroke-width='1.4'/><path d='M17 23 L23 17 L26 20 L20 26 Z' fill='#8a5a2a' stroke='#20242c' stroke-width='1.2'/><path d='M23 23 L28 28' stroke='#5a3a1a' stroke-width='3' stroke-linecap='round'/><path d='M6 6 L20 20' stroke='#ffffff' stroke-width='1' opacity='.7'/>";
const HAND = "<path d='M11 15 L11 5 Q11 3 13 3 Q15 3 15 5 L15 13 L15 10 Q15 8 17 8 Q19 8 19 10 L19 13 L19 11 Q19 9 21 9 Q23 9 23 11 L23 14 L23 13 Q23 11 25 11 Q27 11 27 13 L27 20 Q27 28 19 29 L16 29 Q12 29 9 25 L5 19 Q4 17 6 16 Q8 15 10 18 Z' fill='#f0d8a8' stroke='#3a2410' stroke-width='1.4' stroke-linejoin='round'/>";
const DOOR = "<path d='M6 29 L6 7 Q6 3 16 3 Q26 3 26 7 L26 29 Z' fill='#6a4a26' stroke='#20140a' stroke-width='1.6'/><path d='M10 29 L10 9 Q10 7 16 7 Q22 7 22 9 L22 29 Z' fill='#2a1a0c'/><circle cx='19' cy='19' r='1.6' fill='#e8c060'/><path d='M3 29 L29 29' stroke='#9fd0ff' stroke-width='2'/>";

export const CURSOR_ICONS: Record<CursorKind, string> = {
  default: `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${ARROW}</svg>`)}`,
  attack: `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${SWORD}</svg>`)}`,
  item: `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${HAND}</svg>`)}`,
  interact: `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${DOOR}</svg>`)}`,
};
export const CURSOR_NAMES: Record<CursorKind, string> = { default: '기본', attack: '몬스터·파괴 오브젝트 위 (공격)', item: '바닥 아이템 위 (줍기)', interact: '출구·무너진 갱 위 (상호작용)' };

export const CURSORS: Record<CursorKind, string> = {
  default: `${svg(ARROW)} 3 2, default`,
  attack: `${svg(SWORD)} 5 5, crosshair`,
  item: `${svg(HAND)} 13 4, pointer`,
  interact: `${svg(DOOR)} 16 16, pointer`,
};
