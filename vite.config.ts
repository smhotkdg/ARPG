import { defineConfig } from 'vitest/config';

// GitHub Pages: 저장소 이름 경로(/rune-arpg/)로 서빙된다. 로컬 dev/preview는 루트.
// BASE_PATH 환경변수로 덮어쓸 수 있다.
export default defineConfig(({ command }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' && process.env.GITHUB_ACTIONS ? '/rune-arpg/' : './'),
  build: { chunkSizeWarningLimit: 2000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
