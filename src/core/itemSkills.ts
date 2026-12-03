// v0.12.0 아이템 ↔ 스킬 연결 (Phaser 비의존): 발동·변환·변형 부여 모으기, 아이템이 강화하는 스킬, 빌드 연결 판정
import { CARDS, getBase, getSkill } from './data';
import { itemEffects } from './stats';
import type { ConvertMeta, Equipment, EquipItem, Item, ProcMeta } from './types';
import { SLOTS } from './types';

export const SPECIAL_GRANTS: Record<string, string> = {
  __dash_teleport: '구르기가 순간이동으로 바뀐다 (무적 유지, 벽 너머로는 못 감)',
  __potion_poison: '구급 상자를 쓰면 주변 적에게 독 장판 (4초, 0.5초마다 공격력 40%)',
};
const cardById = new Map(CARDS.map((c) => [c.id, c]));

export interface EquipSpecials {
  procs: (ProcMeta & { chance: number; source: string })[];
  converts: (ConvertMeta & { pct: number; source: string })[];
  /** 부여된 변형 카드 id (전용 효과는 __로 시작) */
  grants: { card: string; source: string }[];
  potionSlots: number;
}

/** 장착 중인 장비의 발동·변환·변형 부여·구급 상자 칸 */
export function equipSpecials(eq: Partial<Equipment>): EquipSpecials {
  const out: EquipSpecials = { procs: [], converts: [], grants: [], potionSlots: 0 };
  for (const s of SLOTS) {
    const it = eq[s]; if (!it) continue;
    const src = it.name;
    for (const e of itemEffects(it)) {
      if (e.stat === 'procChance' && e.proc) out.procs.push({ ...e.proc, chance: e.value, source: src });
      if (e.stat === 'convertPct' && e.convert) out.converts.push({ ...e.convert, pct: e.value, source: src });
      if (e.stat === 'grantVariant' && e.grant) out.grants.push({ card: e.grant, source: src });
    }
    if (s === 'belt') out.potionSlots = getBase(it.baseId).potionSlots ?? 0;
  }
  return out;
}

/** 변환 비율 (%, 최대 100): 스킬 id · 근접/원거리 태그 · 전체 */
export function convertFor(sp: EquipSpecials, skillId: string | null, tag: 'melee' | 'ranged'): { fire: number; cold: number } {
  const r = { fire: 0, cold: 0 };
  for (const c of sp.converts) if (c.skill === 'all' || c.skill === tag || c.skill === skillId) r[c.to] += c.pct;
  const t = r.fire + r.cold;
  if (t > 100) { r.fire = (r.fire / t) * 100; r.cold = (r.cold / t) * 100; }
  return r;
}

export interface SkillLink { skill: string; kind: 'main' | 'card' | 'variant' | 'proc' | 'convert'; text: string }
/** 이 아이템이 강화·발동하는 스킬 목록 (툴팁·바닥 라벨·스킬 정보 창) */
export function itemSkillLinks(it: Item): SkillLink[] {
  if (it.kind !== 'equip' || it.unid) return [];
  const out: SkillLink[] = [];
  if (it.mainSkill) out.push({ skill: it.mainSkill, kind: 'main', text: '주력 스킬' });
  for (const sm of [it.skillMod, it.skillMod2]) if (sm) { const c = cardById.get(sm.card); if (c) out.push({ skill: c.skill, kind: 'card', text: `${c.name} +${sm.stacks}` }); }
  for (const e of itemEffects(it)) {
    if (e.stat === 'grantVariant' && e.grant && !e.grant.startsWith('__')) { const c = cardById.get(e.grant); if (c) out.push({ skill: c.skill, kind: 'variant', text: `변형: ${c.name} — ${c.text}` }); }
    if (e.stat === 'procChance' && e.proc) out.push({ skill: e.proc.skill, kind: 'proc', text: `${({ hit: '적중', struck: '피격', kill: '처치', dash: '구르기', potion: '구급 상자 사용' })[e.proc.trigger]} 시 ${e.value}% 확률로 발동` });
    if (e.stat === 'convertPct' && e.convert && e.convert.skill !== 'all' && e.convert.skill !== 'melee' && e.convert.skill !== 'ranged') out.push({ skill: e.convert.skill, kind: 'convert', text: `피해의 ${e.value}% → ${e.convert.to === 'fire' ? '화염' : '냉기'}` });
  }
  return out;
}

/** 빌드(주력 + 보유 스킬)와 연결되는 스킬 (주력 스킬 자체는 제외 — 무기마다 있으므로) */
export function buildLinks(it: Item, build: { main: string | null; skills: string[] }): SkillLink[] {
  const own = new Set([build.main, ...build.skills].filter(Boolean) as string[]);
  return itemSkillLinks(it).filter((l) => l.kind !== 'main' && l.kind !== 'proc' && own.has(l.skill));
}

/** 스킬별 장비 강화 출처 (HUD 배지·스킬 정보 창) */
export function equipSourcesFor(eq: Partial<Equipment>, skillId: string): { item: EquipItem; text: string }[] {
  const out: { item: EquipItem; text: string }[] = [];
  for (const s of SLOTS) {
    const it = eq[s]; if (!it) continue;
    for (const l of itemSkillLinks(it)) if (l.skill === skillId && l.kind !== 'main') out.push({ item: it, text: l.text });
  }
  return out;
}
export const skillName = (id: string) => { try { return getSkill(id).name; } catch { return id; } };
