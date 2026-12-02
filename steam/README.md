# Steam 배포 메모

- `steam_appid.txt`: Steamworks 앱 ID를 한 줄로 적어 이 폴더에 두면 빌드 시 실행 파일 옆으로 복사됩니다. (개발 중 테스트용 Spacewar 앱 ID는 `480`)
- `npm i steamworks.js` 후 `electron/steam.cjs`가 자동으로 초기화합니다 (오버레이·업적).
- Steam 업로드용 폴더: `npm run dist:steam` → `release/win-unpacked/` 를 SteamPipe 디포로 업로드.
