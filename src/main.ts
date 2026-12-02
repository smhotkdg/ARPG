import Phaser from 'phaser';
import './ui/ui.css';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { TownScene } from './scenes/TownScene';
import { ResultScene } from './scenes/ResultScene';

export const GAME_W = 1280;
export const GAME_H = 720;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_W,
  height: GAME_H,
  backgroundColor: '#0b0a10',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true, roundPixels: false },
  scene: [BootScene, TownScene, GameScene, ResultScene],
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

// 디버그/스크린샷용 핸들
(window as unknown as { __game: Phaser.Game }).__game = game;
