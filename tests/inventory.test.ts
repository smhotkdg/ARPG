import { describe, expect, it } from 'vitest';
import { Inventory } from '../src/core/inventory';
import { createItem, createRune } from '../src/core/items';

describe('인벤토리 그리드', () => {
  it('크기 있는 아이템 배치/충돌', () => {
    const inv = new Inventory(10, 6);
    const sword = createItem('rusty_machete'); // 1x3
    expect(inv.place(sword, 0, 0)).toBe(true);
    const axe = createItem('dig_pickaxe'); // 2x3
    expect(inv.canPlace(axe, 0, 0)).toBe(false);
    expect(inv.canPlace(axe, 1, 0)).toBe(true);
    expect(inv.canPlace(axe, 9, 0)).toBe(false); // 경계 밖
    expect(inv.canPlace(axe, 0, 4)).toBe(false);
    expect(inv.itemAt(0, 2)?.item.uid).toBe(sword.uid);
  });
  it('가득 차면 add 실패', () => {
    const inv = new Inventory(2, 3);
    expect(inv.add(createItem('dig_pickaxe'))).toBe(true);
    expect(inv.add(createRune('scarab'))).toBe(false);
  });
  it('이동 시 자기 자신은 충돌 무시', () => {
    const inv = new Inventory(4, 4);
    const helm = createItem('pith_helmet');
    inv.place(helm, 0, 0);
    expect(inv.place(helm, 1, 1)).toBe(true);
    expect(inv.get(helm.uid)).toMatchObject({ x: 1, y: 1 });
  });
});
