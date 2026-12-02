// 개발용: Vite 개발 서버를 띄우고 Electron 창에서 연다 (핫 리로드)
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron';

const server = await createServer({ server: { port: 5173 } });
await server.listen();
const url = `http://localhost:${server.config.server.port}/`;
const child = spawn(electronPath, ['.'], { stdio: 'inherit', env: { ...process.env, ELECTRON_DEV_URL: url } });
child.on('close', async (code) => { await server.close(); process.exit(code ?? 0); });
