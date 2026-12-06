// 스탯 계산은 이 모듈에서만 처리한다. (Phaser 비의존 — 단위 테스트 대상)
import { AFFIXES, getBase, getQuality, getRune, getRuneword, getUnique, SKILL_CONFIG, WEAPON_TYPES } from './data';
const affixMap = new Map(AFFIXES.map((a) => [a.id, a]));
const affixById = (id: string) => affixMap.get(id) ?? null;
import type { Effect, EquipItem, Equipment, Slot, StatKey } from './types';
import { activeResonances } from './resonance';
import { SLOTS } from './types';
import COMBAT from '../data/combat.json';

export const PLAYER_BASE = {
  // v0.15.0 기력 자연 회복은 대폭 하향(combat.json) — 주력 적중으로 모은다
  maxHp: 130, maxMana: 50, hpRegen: 1.4, manaRegen: COMBAT.resource.manaRegen, critChance: 5, critDamage: 50, moveSpeed: 5.0,
  unarmed: { minDamage: 1, maxDamage: 3, attackSpeed: 1.3 },
};
export const RES_CAP = 75;

export interface Stats {
  minDamage: number; maxDamage: number; attacksPerSecond: number;
  damagePct: number; fireDamage: number; coldDamage: number;
  maxHp: number; maxMana: number; hpRegen: number; manaRegen: number; lifeOnKill: number;
  armor: number; damageReduction: number; fireRes: number; coldRes: number;
  moveSpeed: number; moveSpeedPct: number; attackSpeedPct: number;
  goldFind: number; magicFind: number; bleedChance: number; reflectPct: number;
  critChance: number; critDamage: number; fireExplodeChance: number; freezeOnHitChance: number; slowOnHit: number;
  // v0.4.0
  frostShardOnKill: number; lowHpDamagePct: number; manaOnKill: number; damageReductionPct: number; uniqueFind: number;
  cursedDamagePct: number; xpPct: number; itemQuantity: number; cooldownReduction: number; skillDamagePct: number;
  hailstormOnKill: number; lightLanceChance: number; healAura: number; mainSkillDamagePct: number; lanternSlow: number;
  dashDistancePct: number; dashCdPct: number; dashEmpowerPct: number; dashShockwave: number;
  potionHealPct: number; potionHastePct: number; potionManaPct: number; meleeSkillDamagePct: number; rangedSkillDamagePct: number;
  // v0.15.0
  manaGenPct: number; staggerPct: number; shatterDamagePct: number; arterialDamagePct: number; toxicBlastDamagePct: number; execCritDamagePct: number;
  // v0.16.0 계열 피해 %
  fireSkillPct: number; coldSkillPct: number; poisonSkillPct: number; bleedSkillPct: number; earthSkillPct: number; lightSkillPct: number; curseSkillPct: number;
  // v0.18.0 우클릭 행동
  parryHealPct: number; blockDrPct: number; lightDamagePct: number; oilEfficiencyPct: number; chargeStaggerPct: number; chargeSpeedPct: number;
  pullStunSec: number; pullCdPct: number; aimCritDamagePct: number; kickPushPct: number; digLuckPct: number;
  resonances: string[];   // 활성 주문 공명 id
}

/** 기본 스탯 상한 */
export const CAPS = { damageReductionPct: 50, cooldownReduction: 40 };

/** 품질이 반영된 베이스 스탯 (피해·방어도에 배율, 공격 속도는 그대로) */
export function baseStats(item: EquipItem): Effect[] {
  const mul = getQuality(item.quality).statMul;
  return getBase(item.baseId).stats.map((e) => (e.stat === 'attackSpeed' ? e : { stat: e.stat, value: Math.round(e.value * mul) }));
}
/** 고대 주문 효과 (굴린 값, 없으면 범위 하한) */
export function runewordEffects(item: EquipItem): Effect[] {
  if (!item.runeword) return [];
  return getRuneword(item.runeword).effects.map((e, i) => ({ stat: e.stat, value: item.rwRolls?.[i] ?? e.value[0] }));
}

const ARMOR_SLOTS: Slot[] = ['helm', 'armor', 'shield', 'gloves'];

/** 아이템 하나가 주는 모든 효과 (베이스 + 옵션 + 유니크 + 석판 + 고대 주문). */
export function itemEffects(item: EquipItem): Effect[] {
  const base = getBase(item.baseId);
  const out: Effect[] = baseStats(item);
  for (const a of item.affixes) {
    const def = a.affixId ? affixById(a.affixId) : null;   // v0.12.0 발동·변환 메타
    out.push({ stat: a.stat, value: a.value, ...(def?.proc ? { proc: def.proc } : {}), ...(def?.convert ? { convert: def.convert } : {}) });
  }
  if (item.uniqueId) out.push(...getUnique(item.uniqueId).effects);
  const table = base.slot === 'weapon' ? 'weapon' : 'armor';
  for (const r of item.socketed) out.push(...getRune(r)[table]);
  out.push(...runewordEffects(item));
  return out;
}

/** 무기 기본 피해/공속은 "베이스" 값이므로 합산 대상에서 분리한다. */
const WEAPON_BASE_KEYS: StatKey[] = ['minDamage', 'maxDamage', 'attackSpeed'];

export function sumEffects(effects: Effect[]): Partial<Record<StatKey, number>> {
  const s: Partial<Record<StatKey, number>> = {};
  for (const e of effects) s[e.stat] = (s[e.stat] ?? 0) + e.value;
  return s;
}

export interface StatInput {
  level: number;
  equipment: Partial<Equipment>;
  buffs?: Effect[];       // 전투 함성 등 일시 효과
}

export function computeStats(input: StatInput): Stats {
  const { level, equipment } = input;
  const weapon = equipment.weapon ?? null;
  const all: Effect[] = [];
  const twoHanded = !!weapon && !!getBase(weapon.baseId).weaponType && WEAPON_TYPES[getBase(weapon.baseId).weaponType!].twoHanded;
  for (const slot of SLOTS) {
    const it = equipment[slot];
    if (!it) continue;
    if (slot === 'shield' && twoHanded) continue;   // 양손 무기면 보조구 무효
    for (const e of itemEffects(it)) {
      if (slot === 'weapon' && WEAPON_BASE_KEYS.includes(e.stat)) continue;
      all.push(e);
    }
  }
  if (input.buffs) all.push(...input.buffs);
  const res = activeResonances(equipment);
  for (const r of res) all.push(...r.effects);
  const per = SKILL_CONFIG.perLevel;
  const lv = Math.max(0, level - 1);
  all.push({ stat: 'maxHp', value: per.maxHp * lv }, { stat: 'maxMana', value: per.maxMana * lv }, { stat: 'damagePct', value: per.damagePct * lv });
  const s = sumEffects(all);
  const v = (k: StatKey) => s[k] ?? 0;

  let baseMin = PLAYER_BASE.unarmed.minDamage, baseMax = PLAYER_BASE.unarmed.maxDamage, baseAps = PLAYER_BASE.unarmed.attackSpeed;
  if (weapon) {
    const ws = sumEffects(baseStats(weapon));
    baseMin = ws.minDamage ?? baseMin; baseMax = ws.maxDamage ?? baseMax; baseAps = ws.attackSpeed ?? baseAps;
  }
  const dmgMul = 1 + v('damagePct') / 100;
  const minDamage = Math.max(1, Math.round((baseMin + v('flatDamage') + v('minDamage')) * dmgMul));
  const maxDamage = Math.max(minDamage, Math.round((baseMax + v('flatDamage') + v('maxDamage')) * dmgMul));
  const armor = Math.max(0, v('armor'));
  return {
    minDamage, maxDamage,
    attacksPerSecond: round2(baseAps * Math.max(0.3, 1 + v('attackSpeedPct') / 100)),
    damagePct: v('damagePct'),
    fireDamage: v('fireDamage'), coldDamage: v('coldDamage'),
    maxHp: Math.round(PLAYER_BASE.maxHp + v('maxHp')),
    maxMana: Math.round(PLAYER_BASE.maxMana + v('maxMana')),
    hpRegen: round2((PLAYER_BASE.hpRegen + v('hpRegen')) * (1 + v('hpRegenPct') / 100) + v('healAura')),
    manaRegen: round2(PLAYER_BASE.manaRegen + v('manaRegen')),
    lifeOnKill: v('lifeOnKill'),
    armor, damageReduction: armorReduction(armor),
    fireRes: Math.min(RES_CAP, v('fireRes') + v('allRes')), coldRes: Math.min(RES_CAP, v('coldRes') + v('allRes')),
    moveSpeedPct: v('moveSpeedPct'), attackSpeedPct: v('attackSpeedPct'),
    moveSpeed: round2(PLAYER_BASE.moveSpeed * Math.max(0.5, 1 + v('moveSpeedPct') / 100)),
    goldFind: v('goldFind'), magicFind: v('magicFind'),
    bleedChance: Math.min(100, v('bleedChance')), reflectPct: v('reflectPct'),
    critChance: Math.min(75, PLAYER_BASE.critChance + v('critChance')), critDamage: PLAYER_BASE.critDamage + v('critDamage'),
    fireExplodeChance: v('fireExplodeChance'), freezeOnHitChance: v('freezeOnHitChance'), slowOnHit: v('slowOnHit') > 0 ? 1 : 0,
    frostShardOnKill: Math.min(100, v('frostShardOnKill')), lowHpDamagePct: v('lowHpDamagePct'), manaOnKill: v('manaOnKill'),
    damageReductionPct: Math.min(CAPS.damageReductionPct, v('damageReductionPct')), uniqueFind: v('uniqueFind'),
    cursedDamagePct: v('cursedDamagePct'), xpPct: v('xpPct'), itemQuantity: v('itemQuantity'),
    cooldownReduction: Math.min(CAPS.cooldownReduction, v('cooldownReduction')), skillDamagePct: v('skillDamagePct'),
    hailstormOnKill: Math.min(100, v('hailstormOnKill')), lightLanceChance: Math.min(100, v('lightLanceChance')), healAura: v('healAura'),
    mainSkillDamagePct: v('mainSkillDamagePct'), lanternSlow: v('lanternSlow'),
    dashDistancePct: v('dashDistancePct'), dashCdPct: Math.min(60, v('dashCdPct')), dashEmpowerPct: v('dashEmpowerPct'), dashShockwave: v('dashShockwave'),
    potionHealPct: v('potionHealPct'), potionHastePct: v('potionHastePct'), potionManaPct: v('potionManaPct'),
    meleeSkillDamagePct: v('meleeSkillDamagePct'), rangedSkillDamagePct: v('rangedSkillDamagePct'),
    manaGenPct: v('manaGenPct'), staggerPct: v('staggerPct'),
    shatterDamagePct: v('shatterDamagePct'), arterialDamagePct: v('arterialDamagePct'), toxicBlastDamagePct: v('toxicBlastDamagePct'), execCritDamagePct: v('execCritDamagePct'),
    fireSkillPct: v('fireSkillPct'), coldSkillPct: v('coldSkillPct'), poisonSkillPct: v('poisonSkillPct'), bleedSkillPct: v('bleedSkillPct'),
    earthSkillPct: v('earthSkillPct'), lightSkillPct: v('lightSkillPct'), curseSkillPct: v('curseSkillPct'),
    parryHealPct: v('parryHealPct'), blockDrPct: Math.min(20, v('blockDrPct')), lightDamagePct: v('lightDamagePct'), oilEfficiencyPct: Math.min(60, v('oilEfficiencyPct')),
    chargeStaggerPct: v('chargeStaggerPct'), chargeSpeedPct: Math.min(60, v('chargeSpeedPct')), pullStunSec: v('pullStunSec'), pullCdPct: Math.min(50, v('pullCdPct')),
    aimCritDamagePct: v('aimCritDamagePct'), kickPushPct: v('kickPushPct'), digLuckPct: Math.min(60, v('digLuckPct')),
    resonances: res.map((r) => r.id),
  };
}

/** 방어도 → 물리 피해 감소율 (최대 60%) */
export function armorReduction(armor: number) { return Math.min(0.6, armor / (armor + 90)); }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 비교 툴팁용: 장착 교체 시 스탯 변화 */
export const COMPARE_KEYS: { key: keyof Stats; label: string; fmt?: (n: number) => string }[] = [
  { key: 'minDamage', label: '최소 피해' }, { key: 'maxDamage', label: '최대 피해' },
  { key: 'attacksPerSecond', label: '초당 공격', fmt: (n) => n.toFixed(2) },
  { key: 'fireDamage', label: '화염 피해' }, { key: 'coldDamage', label: '냉기 피해' },
  { key: 'maxHp', label: '최대 체력' }, { key: 'maxMana', label: '최대 기력' },
  { key: 'armor', label: '방어도' }, { key: 'hpRegen', label: '체력 재생/s', fmt: (n) => n.toFixed(1) },
  { key: 'manaRegen', label: '기력 회복/s', fmt: (n) => n.toFixed(1) }, { key: 'lifeOnKill', label: '처치 시 체력' },
  { key: 'fireRes', label: '화염 저항%' }, { key: 'coldRes', label: '냉기 저항%' },
  { key: 'moveSpeed', label: '이동 속도', fmt: (n) => n.toFixed(2) },
  { key: 'goldFind', label: '골드 획득%' }, { key: 'magicFind', label: '매직 발견%' },
  { key: 'critChance', label: '치명타%' }, { key: 'bleedChance', label: '출혈 확률%' }, { key: 'reflectPct', label: '피해 반사%' },
  { key: 'fireExplodeChance', label: '화염 폭발%' }, { key: 'freezeOnHitChance', label: '피격 빙결%' },
  { key: 'damageReductionPct', label: '피해 감소%' }, { key: 'cooldownReduction', label: '재사용 감소%' },
  { key: 'skillDamagePct', label: '스킬 피해%' }, { key: 'cursedDamagePct', label: '망령 추가 피해%' },
  { key: 'lowHpDamagePct', label: '위기 시 피해%' }, { key: 'manaOnKill', label: '처치 시 기력' },
  { key: 'uniqueFind', label: '유니크 발견%' }, { key: 'itemQuantity', label: '아이템 수량%' }, { key: 'xpPct', label: '경험치%' },
  { key: 'frostShardOnKill', label: '처치 냉기 파편%' }, { key: 'hailstormOnKill', label: '처치 우박 폭풍%' },
  { key: 'lightLanceChance', label: '빛의 창%' }, { key: 'mainSkillDamagePct', label: '주력 스킬 피해%' },
  { key: 'dashDistancePct', label: '구르기 거리%' }, { key: 'dashCdPct', label: '구르기 재사용 감소%' }, { key: 'dashEmpowerPct', label: '구르기 후 강타%' },
  { key: 'manaGenPct', label: '기력 생성%' }, { key: 'staggerPct', label: '무력화%' },
  { key: 'potionHealPct', label: '구급 상자 회복%' }, { key: 'meleeSkillDamagePct', label: '근접 스킬 피해%' }, { key: 'rangedSkillDamagePct', label: '원거리 스킬 피해%' },
];

export function diffStats(before: Stats, after: Stats) {
  const out: { label: string; before: number; after: number; delta: number; fmt?: (n: number) => string }[] = [];
  for (const c of COMPARE_KEYS) {
    if (typeof after[c.key] !== 'number') continue;
    const d = round2((after[c.key] as number) - (before[c.key] as number));
    if (d !== 0) out.push({ label: c.label, before: before[c.key] as number, after: after[c.key] as number, delta: d, fmt: c.fmt });
  }
  return out;
}

/** 경험치 곡선: 다음 레벨까지 필요한 경험치 */
export function xpToNext(level: number) {
  const c = SKILL_CONFIG.xpCurve;
  return Math.round(c.base * Math.pow(level, c.exponent));
}

export const STAT_LABELS: Record<StatKey, (v: number) => string> = {
  minDamage: (v) => `최소 피해 +${v}`, maxDamage: (v) => `최대 피해 +${v}`, attackSpeed: (v) => `공격 속도 ${v}`,
  flatDamage: (v) => `피해 +${v}`, damagePct: (v) => `피해 ${sign(v)}%`,
  fireDamage: (v) => `화염 피해 +${v}`, coldDamage: (v) => `냉기 피해 +${v}`,
  attackSpeedPct: (v) => `공격 속도 ${sign(v)}%`, moveSpeedPct: (v) => `이동 속도 ${sign(v)}%`,
  maxHp: (v) => `최대 체력 ${sign(v)}`, maxMana: (v) => `최대 기력 ${sign(v)}`,
  hpRegen: (v) => `체력 재생 +${v}/s`, manaRegen: (v) => `기력 회복 +${v}/s`, lifeOnKill: (v) => `처치 시 체력 회복 +${v}`,
  armor: (v) => `방어도 ${sign(v)}`, fireRes: (v) => `화염 저항 +${v}%`, coldRes: (v) => `냉기 저항 +${v}%`,
  goldFind: (v) => `골드 획득 +${v}%`, magicFind: (v) => `매직 아이템 발견 +${v}%`,
  bleedChance: (v) => `출혈 확률 ${v}%`, reflectPct: (v) => `받은 피해 ${v}% 반사`,
  critChance: (v) => `치명타 확률 +${v}%`, critDamage: (v) => `치명타 피해 +${v}%`,
  fireExplodeChance: (v) => `타격 시 ${v}% 화염 폭발`, freezeOnHitChance: (v) => `피격 시 ${v}% 주변 빙결`, slowOnHit: () => `타격 시 둔화`,
  frostShardOnKill: (v) => `처치 시 ${v}% 냉기 파편`, lowHpDamagePct: (v) => `체력 35% 이하일 때 피해 +${v}%`,
  manaOnKill: (v) => `처치 시 기력 +${v}`, damageReductionPct: (v) => `받는 피해 -${v}%`,
  uniqueFind: (v) => `유니크 발견 +${v}%`, allRes: (v) => `모든 저항 +${v}%`, cursedDamagePct: (v) => `망령에게 피해 +${v}%`,
  hpRegenPct: (v) => `체력 재생 +${v}%`, xpPct: (v) => `경험치 +${v}%`, itemQuantity: (v) => `아이템 드랍 수량 +${v}%`,
  cooldownReduction: (v) => `재사용 대기시간 -${v}%`, skillDamagePct: (v) => `스킬 피해 +${v}%`,
  hailstormOnKill: (v) => `처치 시 ${v}% 우박 폭풍`, lightLanceChance: (v) => `타격 시 ${v}% 빛의 창`, healAura: (v) => `회복 오라: 체력 +${v}/s`, mainSkillDamagePct: (v) => `주력 스킬 피해 +${v}%`, lanternSlow: (v) => `랜턴 불빛: 주변 ${v}타일 적 둔화`,
  procChance: (v) => `${v}% 확률로 스킬 발동`, convertPct: (v) => `피해의 ${v}%를 속성으로 변환`, grantVariant: () => '스킬 변형 부여',
  dashDistancePct: (v) => `구르기 거리 +${v}%`, dashCdPct: (v) => `구르기 재사용 -${v}%`, dashEmpowerPct: (v) => `구르기 후 1초간 다음 공격 피해 +${v}%`, dashShockwave: (v) => `구르기 끝에 충격파 (${v}% 피해)`,
  potionHealPct: (v) => `구급 상자 회복량 +${v}%`, potionHastePct: (v) => `구급 상자 사용 시 3초간 공격 속도 +${v}%`, potionManaPct: (v) => `구급 상자 사용 시 기력 ${v}% 회복`,
  meleeSkillDamagePct: (v) => `근접 스킬 피해 +${v}%`, rangedSkillDamagePct: (v) => `원거리 스킬 피해 +${v}%`,
  manaGenPct: (v) => `주력 적중 시 기력 생성 +${v}%`, staggerPct: (v) => `무력화 게이지 축적 +${v}%`,
  shatterDamagePct: (v) => `파쇄 피해 +${v}%`, arterialDamagePct: (v) => `동맥 절단 피해 +${v}%`, toxicBlastDamagePct: (v) => `독연 폭발 피해 +${v}%`, execCritDamagePct: (v) => `확정 치명타 피해 +${v}%`,
  fireSkillPct: (v) => `화염 계열 피해 +${v}%`, coldSkillPct: (v) => `냉기 계열 피해 +${v}%`, poisonSkillPct: (v) => `독 계열 피해 +${v}%`, bleedSkillPct: (v) => `출혈 계열 피해 +${v}%`,
  earthSkillPct: (v) => `대지 계열 피해 +${v}%`, lightSkillPct: (v) => `빛 계열 피해 +${v}%`, curseSkillPct: (v) => `저주 계열 피해 +${v}%`,
  parryHealPct: (v) => `패링 시 체력 ${v}% 회복`, blockDrPct: (v) => `막기 피해 감소 +${v}%p`, lightDamagePct: (v) => `비추는 적에게 피해 +${v}%`, oilEfficiencyPct: (v) => `랜턴 기름 소모 -${v}%`,
  chargeStaggerPct: (v) => `차지 강타 무력화 +${v}%`, chargeSpeedPct: (v) => `차지 속도 +${v}%`, pullStunSec: (v) => `끌어당긴 적 ${v}초 기절`, pullCdPct: (v) => `끌어당기기 재사용 -${v}%`,
  aimCritDamagePct: (v) => `정조준 치명타 피해 +${v}%`, kickPushPct: (v) => `밀쳐내기 거리·피해 +${v}%`, digLuckPct: (v) => `발굴 좋은 구간 +${v}%`,
};
const sign = (v: number) => (v >= 0 ? `+${v}` : `${v}`);
export function describeEffect(e: Effect) { return STAT_LABELS[e.stat](e.value); }
/** 범위 표기 (도감: '화염 폭발 8~14%') */
export function describeRange(stat: StatKey, lo: number, hi: number) { return STAT_LABELS[stat](`${lo}~${hi}` as unknown as number); }
