// 렌더러(게임)에 노출하는 최소한의 데스크톱 API
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggleFullscreen'),
  isFullscreen: () => ipcRenderer.invoke('desktop:isFullscreen'),
  quit: () => ipcRenderer.send('desktop:quit'),
  steam: {
    status: () => ipcRenderer.invoke('steam:status'),
    unlockAchievement: (id) => ipcRenderer.send('steam:achievement', id),
  },
});
