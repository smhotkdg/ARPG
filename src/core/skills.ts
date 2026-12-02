// 스킬 수치 계산 (순수 함수)
import { getSkill } from './data';

/** rank 단계의 스킬 파라미터 = params + perRank*(rank-1) */
export function skillParams(id: string, rank: number): Record<string, number> {
  const def = getSkill(id);
  const out: Record<string, number> = { ...def.params };
  for (const [k, v] of Object.entries(def.perRank)) out[k] = Math.round(((out[k] ?? 0) + v * (rank - 1)) * 100) / 100;
  return out;
}

export function describeSkill(id: string, rank: number) {
  const p = skillParams(id, Math.max(1, rank));
  return getSkill(id).description.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? '?'));
}
