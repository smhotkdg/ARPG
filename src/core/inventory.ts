// 크기 있는 아이템 인벤토리 그리드 (Phaser 비의존)
import type { Item } from './types';
import { itemSize } from './items';

export interface InvEntry { item: Item; x: number; y: number }

export class Inventory {
  entries: InvEntry[] = [];
  constructor(readonly cols = 10, readonly rows = 6) {}

  private overlaps(e: InvEntry, x: number, y: number, w: number, h: number) {
    const s = itemSize(e.item);
    return x < e.x + s.w && x + w > e.x && y < e.y + s.h && y + h > e.y;
  }
  canPlace(item: Item, x: number, y: number, ignoreUid?: number) {
    const { w, h } = itemSize(item);
    if (x < 0 || y < 0 || x + w > this.cols || y + h > this.rows) return false;
    return !this.entries.some((e) => e.item.uid !== ignoreUid && this.overlaps(e, x, y, w, h));
  }
  /** 왼쪽 위부터(열 우선) 빈 자리 탐색 */
  findSpace(item: Item, ignoreUid?: number): { x: number; y: number } | null {
    for (let x = 0; x < this.cols; x++) for (let y = 0; y < this.rows; y++) if (this.canPlace(item, x, y, ignoreUid)) return { x, y };
    return null;
  }
  add(item: Item): boolean {
    const s = this.findSpace(item);
    if (!s) return false;
    this.entries.push({ item, ...s });
    return true;
  }
  place(item: Item, x: number, y: number): boolean {
    if (!this.canPlace(item, x, y, item.uid)) return false;
    this.remove(item.uid);
    this.entries.push({ item, x, y });
    return true;
  }
  remove(uid: number): Item | null {
    const i = this.entries.findIndex((e) => e.item.uid === uid);
    if (i < 0) return null;
    return this.entries.splice(i, 1)[0].item;
  }
  get(uid: number) { return this.entries.find((e) => e.item.uid === uid) ?? null; }
  itemAt(x: number, y: number): InvEntry | null {
    return this.entries.find((e) => this.overlaps(e, x, y, 1, 1)) ?? null;
  }
  /** (x,y)에 놓을 때 겹치는 아이템 목록 */
  overlapping(item: Item, x: number, y: number) {
    const { w, h } = itemSize(item);
    return this.entries.filter((e) => e.item.uid !== item.uid && this.overlaps(e, x, y, w, h));
  }
  runes() { return this.entries.filter((e) => e.item.kind === 'rune').map((e) => e.item); }
}
