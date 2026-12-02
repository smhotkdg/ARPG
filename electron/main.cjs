// 데스크톱(PC/Steam) 실행용 Electron 메인 프로세스
const { app, BrowserWindow, ipcMain, globalShortcut, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const steam = require('./steam.cjs');

const isDev = !!process.env.ELECTRON_DEV_URL;
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'window.json');

function loadWindowSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')); } catch { return { fullscreen: true }; }
}
function saveWindowSettings(s) {
  try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(s)); } catch { /* 무시 */ }
}

// 한 번에 하나만 실행 (Steam 게임 관례)
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function createWindow() {
  const ws = loadWindowSettings();
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  // 창 모드 기본 크기: 화면에 들어가는 가장 큰 16:9 (최대 1920×1080)
  const w = Math.min(1920, Math.floor(sw * 0.9)), h = Math.round((w * 9) / 16);
  win = new BrowserWindow({
    width: w, height: Math.min(h, sh), minWidth: 1280, minHeight: 720,
    useContentSize: true,
    fullscreen: !!ws.fullscreen,
    backgroundColor: '#050407',
    title: 'Rune ARPG',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: isDev || !app.isPackaged,
      backgroundThrottling: false,   // 창 포커스를 잃어도 게임 루프 유지
    },
  });
  win.setMenu(null);
  win.setAspectRatio(16 / 9);
  win.once('ready-to-show', () => win.show());
  win.webContents.setVisualZoomLevelLimits(1, 1);   // Ctrl+휠 확대 막기
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    // F11 / Alt+Enter: 전체 화면 전환
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) { toggleFullscreen(); e.preventDefault(); }
    // 새로고침/확대 단축키 막기 (실수로 게임이 초기화되지 않게)
    if (!isDev && (input.control || input.meta) && ['r', 'R', '=', '-', '+', '0'].includes(input.key)) e.preventDefault();
    if (!isDev && input.key === 'F5') e.preventDefault();
  });
  win.on('leave-full-screen', () => saveWindowSettings({ fullscreen: false }));
  win.on('enter-full-screen', () => saveWindowSettings({ fullscreen: true }));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (isDev) win.loadURL(process.env.ELECTRON_DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function toggleFullscreen() {
  if (!win) return;
  win.setFullScreen(!win.isFullScreen());
}

ipcMain.handle('desktop:toggleFullscreen', () => { toggleFullscreen(); return win?.isFullScreen() ?? false; });
ipcMain.handle('desktop:isFullscreen', () => win?.isFullScreen() ?? false);
ipcMain.on('desktop:quit', () => app.quit());
ipcMain.handle('steam:status', () => steam.status());
ipcMain.on('steam:achievement', (_e, id) => steam.unlockAchievement(id));

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  steam.init();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
