// v0.9.0 UI 스택: 열린 패널을 연 순서대로 기록하고, ESC는 가장 위의 패널 하나만 닫는다.
// 닫을 수 없는 선택창(레벨업·탈출 선택·사망)은 여기에 넣지 않는다 — 각 씬이 따로 막는다.
export interface UiEntry { id: string; close: () => void; el?: HTMLElement }

export class UiStack {
  private items: UiEntry[] = [];
  /** 같은 id가 이미 있으면 맨 위로 옮긴다 */
  push(e: UiEntry) {
    this.items = this.items.filter((x) => x.id !== e.id);
    this.items.push(e);
    // 나중에 연 패널이 위에 보이게 (40번대 — 선택창(80)·일시정지(90)보다 아래)
    this.items.forEach((x, i) => { if (x.el) x.el.style.zIndex = String(40 + i); });
  }
  remove(id: string) { this.items = this.items.filter((x) => x.id !== id); }
  has(id: string) { return this.items.some((x) => x.id === id); }
  top(): UiEntry | null { return this.items[this.items.length - 1] ?? null; }
  get size() { return this.items.length; }
  ids() { return this.items.map((x) => x.id); }
  /** 맨 위 하나를 닫는다. 닫은 게 있으면 true */
  closeTop(): boolean {
    const e = this.items.pop();
    if (!e) return false;
    // 검증용 기록 (window.__uiLog 배열이 있을 때만)
    (globalThis as unknown as { __uiLog?: string[] }).__uiLog?.push(`${e.id} @${Math.round(performance.now())} ${new Error().stack?.split(String.fromCharCode(10)).slice(2, 5).join(' < ')}`);
    e.close();
    return true;
  }
  clear() { this.items = []; }
}
export const uiStack = new UiStack();
