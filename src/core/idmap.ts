// v0.8.0 컨셉 전환: 기존 id → 새 id 매핑 (세이브 마이그레이션 전용). 이 파일은 데이터 변환 스크립트로 만들었다.
export const TABLET_IDS: Record<string, string> = {
  fehu: 'scarab',
  uruz: 'bull',
  thurisaz: 'scorpion',
  ansuz: 'eye',
  raidho: 'falcon',
  kenaz: 'flame',
  gebo: 'scales',
  wunjo: 'ankh',
  hagalaz: 'storm',
  naudiz: 'jackal',
  isa: 'moon',
  jera: 'sheaf',
  eihwaz: 'pillar',
  perthro: 'fate_thread',
  algiz: 'wing',
  sowilo: 'sun_disc',
  tiwaz: 'kings_spear',
  berkano: 'life_tree',
  ehwaz: 'feathered_serpent',
  mannaz: 'kings_face',
  laguz: 'wave',
  ingwaz: 'golden_mask',
  dagaz: 'dawn_star',
  othala: 'abyss_gate',
};
export const INCANTATION_IDS: Record<string, string> = {
  ember: 'sun_ember',
  merchants_blessing: 'pharaoh_wealth',
  crown_of_thorns: 'scorpion_crown',
  frost_oath: 'moon_oath',
  winters_gate: 'storm_gate',
  sunspear: 'sun_disc_spear',
  dawn: 'morning_star',
  twilight_king: 'abyss_king',
};
export const RESONANCE_IDS: Record<string, string> = {
  steam_burst: 'sun_moon_clash',
  light_thorns: 'stinging_dawn',
  frozen_vault: 'moonlit_treasury',
  dawnspear: 'first_light',
  eternal_winter: 'endless_night',
  regal_thorns: 'abyssal_majesty',
};
export const BASE_IDS: Record<string, string> = {
  short_sword: 'rusty_machete',
  broad_sword: 'field_machete',
  knight_sword: 'officers_sabre',
  claymore: 'rusty_cleaver',
  grand_blade: 'great_cleaver',
  flanged_mace: 'hand_pick',
  war_axe: 'dig_pickaxe',
  maul: 'great_pickaxe',
  short_spear: 'crowbar',
  pike: 'harpoon',
  halberd: 'whaling_harpoon',
  short_bow: 'six_shooter',
  long_bow: 'lever_rifle',
  war_bow: 'double_shotgun',
  leather_cap: 'miners_cap',
  iron_helm: 'pith_helmet',
  great_helm: 'leaders_pith',
  quilted_armor: 'khaki_coveralls',
  chain_mail: 'leather_vest',
  plate_cuirass: 'canvas_duster',
  buckler: 'leather_shield',
  round_shield: 'iron_plate_shield',
  tower_shield: 'storm_lantern',
  leather_gloves: 'leather_gloves',
  chain_gloves: 'work_gloves',
  gauntlets: 'brass_gloves',
};
export const UNIQUE_IDS: Record<string, string> = {
  gravekeeper_axe: 'lost_foreman_pick',
  crownless_king: 'vanished_leader_helm',
  ashen_cuirass: 'burnt_surveyor_coat',
  deepwarden_grip: 'abyss_witness_gloves',
};
export const MONSTER_IDS: Record<string, string> = {
  skeleton_warrior: 'mummy_laborer',
  skeleton_archer: 'cursed_marksman',
  ghoul: 'sand_jackal',
  bat: 'scarab_swarm',
  treasure_goblin: 'tomb_robber',
  grave_lord: 'cursed_high_priest',
};
export const WEAPON_TYPE_IDS: Record<string, string> = {
  greatsword: 'cleaver',
  hammer: 'pickaxe',
  spear: 'harpoon',
  sword: 'machete',
  bow: 'firearm',
};

// ---------- v2 → v3 세이브 변환 ----------
type Json = Record<string, unknown>;
const m = (table: Record<string, string>, id: unknown) => (typeof id === 'string' ? table[id] ?? id : id);
const mapKeys = (table: Record<string, string>, o: unknown) =>
  Object.fromEntries(Object.entries((o as Record<string, number>) ?? {}).map(([k, v]) => [table[k] ?? k, v]));

/** 저장된 아이템 1개의 id 변환 */
export function migrateItemIds(it: Json): Json {
  if (!it) return it;
  if (it.kind === 'rune') return { ...it, runeId: m(TABLET_IDS, it.runeId) };
  if (it.kind !== 'equip') return it;
  return {
    ...it,
    baseId: m(BASE_IDS, it.baseId),
    uniqueId: it.uniqueId ? m(UNIQUE_IDS, it.uniqueId) : undefined,
    runeword: it.runeword ? m(INCANTATION_IDS, it.runeword) : undefined,
    socketed: ((it.socketed as string[]) ?? []).map((r) => m(TABLET_IDS, r)),
  };
}
const migrateGrid = (g: Json | undefined) => (g ? { ...g, entries: ((g.entries as Json[]) ?? []).map((e) => ({ ...e, item: migrateItemIds(e.item as Json) })) } : g);

/** v2 세이브(JSON) → v3: 석판·주문·공명·베이스·유니크·무기 종류 id 변환. 전시실 진열품은 박물관 전시로(기증 아님) */
export function migrateSaveV2toV3(s: Json): Json {
  const loadout: Json = {};
  for (const [k, v] of Object.entries((s.loadout as Json) ?? {})) loadout[k] = v ? migrateItemIds(v as Json) : null;
  const collector = ((s.collector as Json[]) ?? []).map((r) => ({
    ...r,
    ...(r.rune ? { rune: m(TABLET_IDS, r.rune) } : {}),
    ...(r.weaponType ? { weaponType: m(WEAPON_TYPE_IDS, r.weaponType) } : {}),
  }));
  const vendor = s.vendor as Json | undefined;
  return {
    ...s,
    version: 3,
    runeStorage: mapKeys(TABLET_IDS, s.runeStorage),
    pouch: ((s.pouch as string[]) ?? []).map((r) => m(TABLET_IDS, r)),
    codex: ((s.codex as string[]) ?? []).map((r) => m(INCANTATION_IDS, r)),
    hints: mapKeys(INCANTATION_IDS, s.hints),
    resonances: ((s.resonances as string[]) ?? []).map((r) => m(RESONANCE_IDS, r)),
    resonanceHints: mapKeys(RESONANCE_IDS, s.resonanceHints),
    stash: migrateGrid(s.stash as Json), safePouch: migrateGrid(s.safePouch as Json), loadout,
    vendor: vendor ? { ...vendor, stock: ((vendor.stock as Json[]) ?? []).map((e) => ({ ...e, item: migrateItemIds(e.item as Json) })) } : vendor,
    collector,
    gallery: ((s.gallery as Json[]) ?? []).map(migrateItemIds),
  };
}
