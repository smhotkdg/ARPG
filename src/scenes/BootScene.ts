import Phaser from 'phaser';
import { generateTextures } from '../view/textures';
import { preloadPlayerSprites, setPixelFilters } from '../view/playerSprites';

export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  preload() { preloadPlayerSprites(this); }
  create() {
    // v0.14.0 개발자 도구: ?anchors 면 게임 대신 무기 앵커 편집기
    if (new URLSearchParams(location.search).has('anchors')) {
      this.game.destroy(true);
      document.getElementById('ui-root')?.remove();
      void import('../ui/AnchorEditor').then((m) => m.startAnchorEditor());
      return;
    }
    setPixelFilters(this);
    generateTextures(this);
    this.scene.start('Town');
  }
}
