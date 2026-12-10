import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/gameConfig';

/**
 * 게임 시작 시 2D 다크 판타지 애니메이션 배경 및 직업 초상화 에셋을 프리로딩하는 씬
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  public preload(): void {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    this.add.rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x0b0509);
    this.add
      .text(cx, cy - 38, 'CRIMSON ARENA', {
        fontSize: '32px',
        fontStyle: 'bold',
        color: '#fde68a',
        letterSpacing: 4,
      })
      .setOrigin(0.5);

    const barBg = this.add
      .rectangle(cx, cy + 16, 360, 14, 0x24101a)
      .setStrokeStyle(2, 0x9f1239);
    const barFill = this.add
      .rectangle(cx - 178, cy + 16, 0, 10, 0xe11d48)
      .setOrigin(0, 0.5);

    const pctText = this.add
      .text(cx, cy + 44, 'Loading 0%', {
        fontSize: '13px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      barFill.setDisplaySize(356 * value, 10);
      pctText.setText(`Loading ${Math.round(value * 100)}%`);
    });

    this.load.on('complete', () => {
      barBg.destroy();
      barFill.destroy();
      pctText.destroy();
    });

    // Load optimized 2D anime fantasy art assets
    this.load.image('arena_bg', './assets/arena_bg.jpg');
    this.load.image('portrait_knight', './assets/portrait_knight.jpg');
    this.load.image('portrait_assassin', './assets/portrait_assassin.jpg');
    this.load.image('portrait_gunner', './assets/portrait_gunner.jpg');
  }

  public create(): void {
    this.scene.start('TitleScene');
  }
}
