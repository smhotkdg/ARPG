import './core/relic';   // 유물 드랍·이름·가치 훅 등록
import Phaser from 'phaser';
import './ui/ui.css';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { TownScene } from './scenes/TownScene';
import { ResultScene } from './scenes/ResultScene';
import { VIEW } from './config';
import { isDesktop, toggleFullscreen } from './platform';

export const GAME_W = VIEW.logicalW;   // UI 기준 좌표계
export const GAME_H = VIEW.logicalH;

// 월드 텍스트는 카메라 줌(1.5배)으로 확대되므로 고해상도로 렌더링해 선명하게 유지
const origText = Phaser.GameObjects.GameObjectFactory.prototype.text;
Phaser.GameObjects.GameObjectFactory.prototype.text = function (x: number, y: number, text: string | string[], style?: Phaser.Types.GameObjects.Text.TextStyle) {
  return origText.call(this, x, y, text, { resolution: 2, ...(style ?? {}) });
};

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW.renderW,
  height: VIEW.renderH,
  backgroundColor: '#0b0a10',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true, roundPixels: false },
  scene: [BootScene, TownScene, GameScene, ResultScene],
  disableContextMenu: true,
  input: { keyboard: { capture: [32, 9, 18] } }, // Space, Tab, Alt 브라우저 기본 동작 막기
});

// DOM UI 루트를 캔버스와 같은 위치·비율로 맞춘다 (1280×720 기준 좌표계 유지)
function layoutUI() {
  const ui = document.getElementById('ui-root')!;
  const c = game.canvas?.getBoundingClientRect();
  if (!c) return;
  ui.style.left = `${c.left}px`;
  ui.style.top = `${c.top}px`;
  ui.style.transform = `scale(${c.width / GAME_W})`;
}
game.scale.on('resize', layoutUI);
window.addEventListener('resize', () => setTimeout(layoutUI, 0));
game.events.once('ready', layoutUI);
setTimeout(layoutUI, 100);

// Alt 키: 브라우저 메뉴 포커스 방지 (아이템 라벨 토글에 사용)
window.addEventListener('keydown', (e) => { if (e.key === 'Alt') e.preventDefault(); });
// 브라우저 실행 시 Alt+Enter 전체 화면 (데스크톱 빌드는 메인 프로세스가 처리)
window.addEventListener('keydown', (e) => {
  if (!isDesktop && e.key === 'Enter' && e.altKey) { e.preventDefault(); void toggleFullscreen(); }
});

// 디버그/스크린샷용 핸들
(window as unknown as { __game: Phaser.Game }).__game = game;
