// 시드 가능한 RNG (mulberry32). 테스트 재현성을 위해 Math.random 대신 사용.
export class Rng {
  private s: number;
  constructor(seed = Date.now() >>> 0) { this.s = seed >>> 0; }
  /** 같은 상태에서 다시 시작 (봇 비교: 같은 맵으로 전·후 비교) */
  reseed(seed: number) { this.s = seed >>> 0; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number) { return min + this.next() * (max - min); }
  int(min: number, max: number) { return Math.floor(this.range(min, max + 1)); }
  chance(p: number) { return this.next() < p; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  weighted<K extends string>(weights: Record<K, number> | [K, number][]): K {
    const entries = (Array.isArray(weights) ? weights : Object.entries(weights)) as [K, number][];
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [k, w] of entries) { if ((r -= w) < 0) return k; }
    return entries[entries.length - 1][0];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
}
export const rng = new Rng();
