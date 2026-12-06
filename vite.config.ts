import { defineConfig } from 'vitest/config';
import { writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// v0.14.0 앵커 편집기(?anchors) · v0.19.0 손 리그 편집기(?handrig) 저장: 개발 서버에서만 src/data/*.json에 쓴다
const saveAnchors = (): Plugin => ({
  name: 'save-anchors',
  configureServer(server) {
    server.middlewares.use('/__save-anchors', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        try { JSON.parse(body); writeFileSync('src/data/weaponAnchors.json', body); res.end('ok'); } catch { res.statusCode = 400; res.end('bad json'); }
      });
    });
    // v0.19.0 손 분리형 리그 편집기(?handrig) → src/data/handAnims.json
    server.middlewares.use('/__save-hand-anims', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        try { JSON.parse(body); writeFileSync('src/data/handAnims.json', body); res.end('ok'); } catch { res.statusCode = 400; res.end('bad json'); }
      });
    });
  },
});

// 웹 빌드(플레이테스트 공유용 GitHub Pages)는 저장소 이름 경로 /ARPG/ 로 서빙된다.
// 워크플로가 BASE_PATH=/<저장소 이름>/ 을 넘기므로 그 값이 우선. 로컬 dev/preview·Electron은 상대 경로('./').
export default defineConfig(({ command }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' && process.env.GITHUB_ACTIONS ? '/ARPG/' : './'),
  plugins: [saveAnchors()],
  build: { chunkSizeWarningLimit: 2000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
