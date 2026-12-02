// Steamworks 연동 자리. steamworks.js 패키지와 steam_appid.txt가 있을 때만 활성화된다.
// 연동 방법: npm i steamworks.js  →  프로젝트 루트(개발) / 실행 파일 옆(배포)에 steam_appid.txt(앱 ID) 배치.
const fs = require('node:fs');
const path = require('node:path');

let client = null;
let reason = 'not initialized';

function readAppId() {
  for (const dir of [process.cwd(), path.dirname(process.execPath)]) {
    try { const id = Number(fs.readFileSync(path.join(dir, 'steam_appid.txt'), 'utf8').trim()); if (id) return id; } catch { /* 없음 */ }
  }
  return null;
}

module.exports = {
  init() {
    const appId = readAppId();
    if (!appId) { reason = 'steam_appid.txt 없음 (Steam 비활성)'; return; }
    try {
      // eslint-disable-next-line global-require
      const steamworks = require('steamworks.js');
      client = steamworks.init(appId);
      steamworks.electronEnableSteamOverlay?.();
      reason = 'ok';
    } catch (e) {
      reason = `steamworks.js 초기화 실패: ${e.message}`;
    }
  },
  status() { return { active: !!client, reason }; },
  unlockAchievement(id) {
    try { client?.achievement.activate(id); } catch { /* 무시 */ }
  },
};
