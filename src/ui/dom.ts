// 작은 DOM 헬퍼. UI는 1280×720 기준 #ui-root 안에 그리고, main.ts가 캔버스 크기에 맞춰 스케일한다.
export const uiRoot = () => document.getElementById('ui-root')!;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
export function clear(e: HTMLElement) { while (e.firstChild) e.removeChild(e.firstChild); }

/** 화면(브라우저) 좌표 → UI 루트(1280×720) 좌표 */
export function toUi(clientX: number, clientY: number) {
  const r = uiRoot().getBoundingClientRect();
  const s = r.width / 1280;
  return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
}
export function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}
