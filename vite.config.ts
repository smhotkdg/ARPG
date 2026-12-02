import { defineConfig } from 'vitest/config';

// 웹 빌드(플레이테스트 공유용 GitHub Pages)는 저장소 이름 경로 /ARPG/ 로 서빙된다.
// 워크플로가 BASE_PATH=/<저장소 이름>/ 을 넘기므로 그 값이 우선. 로컬 dev/preview·Electron은 상대 경로('./').
export default defineConfig(({ command }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' && process.env.GITHUB_ACTIONS ? '/ARPG/' : './'),
  build: { chunkSizeWarningLimit: 2000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
