// 사운드 placeholder. 실제 효과음 에셋이 생기면 이 함수만 교체하면 된다.
export type SfxName =
  | 'hit' | 'crit' | 'swing' | 'monsterDie' | 'playerHurt' | 'pickup' | 'drop' | 'dropRare' | 'dropUnique' | 'dropRune'
  | 'levelUp' | 'socket' | 'runeword' | 'skill' | 'bossRoar' | 'portal' | 'gold' | 'ui' | 'jackpot' | 'fail' | 'break';
let enabledLog = false;
export function playSfx(name: SfxName) {
  if (enabledLog) console.debug('[sfx]', name);
}
export function setSfxLog(v: boolean) { enabledLog = v; }
