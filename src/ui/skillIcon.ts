// v0.12.0 스킬 아이콘 (작은 원형 글리프) — 툴팁·바닥 라벨·HUD·스킬 정보 창 공통
import { getSkill } from '../core/data';
import { skillGlyph } from './Hud';
import { run } from '../game/RunState';
import { mainSkillOf } from '../core/weapons';
import type { Equipment } from '../core/types';

export function skillIconHtml(id: string, size: 'sm' | 'lg' = 'sm', dim = false) {
  let color = '#888888';
  try { color = getSkill(id).color ?? color; } catch { /* 없는 스킬 */ }
  return `<span class="sk-ic ${size} ${dim ? 'dim' : ''}" style="background:radial-gradient(circle at 50% 35%, ${color}, #1a1418 85%)">${skillGlyph(id)}</span>`;
}

/** 지금 가진 스킬: 판 중이면 주력 + 3지선다로 얻은 스킬, 베이스캠프면 반입 무기의 주력만 */
export function ownedSkills(eq?: Partial<Equipment>): Set<string> {
  const inRun = !eq || eq === run.equipment;
  const e = (eq ?? run.equipment) as Equipment;
  const main = e.weapon ? mainSkillOf(e) : null;
  return new Set([main, ...(inRun ? run.skills : [])].filter(Boolean) as string[]);
}
