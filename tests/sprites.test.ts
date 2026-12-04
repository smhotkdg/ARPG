// v0.14.0 플레이어 스프라이트 데이터 무결성: 아틀라스 프레임 ↔ 앵커 ↔ 무기 그림 ↔ 무기 종류
import { describe, expect, it } from 'vitest';
import ANCHORS from '../src/data/weaponAnchors.json';
import ATLAS from '../assets/sprites/player/player.json';
import HANDS from '../assets/sprites/player/hands.json';
import WEAPONS from '../assets/sprites/weapons/weapons.json';
import ITEMS from '../src/data/items.json';

const A = ANCHORS as unknown as {
  anims: Record<string, { frames: number; cell: [number, number] }>;
  frames: Record<string, { mainHand: { x: number; y: number; angle: number }; weaponLayer: string }>;
  weapons: Record<string, { attackAnim?: string; offhand?: boolean; grip: { x: number; y: number } }>;
  weaponTypes: Record<string, string>; byBase: Record<string, string>; offhands: Record<string, string>;
};

describe('플레이어 스프라이트 데이터', () => {
  it('모든 동작 × 남동·북동 × 프레임이 아틀라스·손 덮개·앵커에 있다', () => {
    for (const [anim, m] of Object.entries(A.anims)) {
      if (anim === 'reference') continue;
      for (const dir of ['se', 'ne']) for (let i = 0; i < m.frames; i++) {
        const key = `${anim}_${dir}_${i}`;
        expect(ATLAS.frames, key).toHaveProperty(key);
        expect(HANDS.frames, key).toHaveProperty(key);
        const f = A.frames[key];
        expect(f, key).toBeTruthy();
        expect(['front', 'back']).toContain(f.weaponLayer);
        expect(f.mainHand.x).toBeGreaterThanOrEqual(0); expect(f.mainHand.x).toBeLessThan(m.cell[0]);
        expect(f.mainHand.y).toBeGreaterThanOrEqual(0); expect(f.mainHand.y).toBeLessThan(m.cell[1]);
      }
    }
  });
  it('기획 프레임 수와 일치', () => {
    const want: Record<string, number> = { idle: 4, run: 6, slash: 5, heavy: 5, thrust: 4, shoot: 4, roll: 5, hit: 2, death: 6, cast: 4 };
    for (const [a, n] of Object.entries(want)) expect(A.anims[a].frames, a).toBe(n);
  });
  it('무기 종류·베이스·보조구가 모두 그림을 가진다', () => {
    const W = WEAPONS as unknown as Record<string, { size: [number, number]; rot?: { cell: number; dirs: number } }>;
    for (const [t, id] of Object.entries(A.weaponTypes)) { expect(ITEMS.weaponTypes, t).toHaveProperty(t); expect(W[id]?.rot?.dirs, id).toBe(16); }
    for (const id of Object.values(A.byBase)) expect(W[id]?.rot, id).toBeTruthy();
    for (const id of Object.values(A.offhands)) expect(W[id], id).toBeTruthy();
    const bases = new Set(ITEMS.bases.map((b: { id: string }) => b.id));
    for (const b of [...Object.keys(A.byBase), ...Object.keys(A.offhands)]) expect(bases.has(b), b).toBe(true);
    // 모든 방패 슬롯 베이스는 보조구 그림이 있다
    for (const b of ITEMS.bases as { id: string; slot: string }[]) if (b.slot === 'shield') expect(A.offhands, b.id).toHaveProperty(b.id);
  });
  it('무기 공격 동작은 4계열 중 하나, 쥐는 점은 그림 안', () => {
    const W = WEAPONS as unknown as Record<string, { size: [number, number] }>;
    for (const [id, w] of Object.entries(A.weapons)) {
      if (w.offhand) continue;
      expect(['slash', 'heavy', 'thrust', 'shoot']).toContain(w.attackAnim);
      expect(w.grip.x).toBeGreaterThanOrEqual(0); expect(w.grip.x).toBeLessThan(W[id].size[0]);
    }
  });
});
