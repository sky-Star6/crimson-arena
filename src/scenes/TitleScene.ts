import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/gameConfig';
import { soundManager } from '../systems/SoundManager';

/**
 * 크림슨 아레나 타이틀 화면
 */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super('TitleScene');
  }

  public create(): void {
    // Deep crimson dark-fantasy sky
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x090307, 0x090307, 0x2b0a18, 0x160710, 1);
    bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Giant crimson moon behind title
    const moonGlow = this.add.circle(GAME_WIDTH / 2, 235, 195, 0xb91c3a, 0.16);
    this.tweens.add({
      targets: moonGlow,
      scale: 1.09,
      alpha: 0.25,
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.add.circle(GAME_WIDTH / 2, 235, 118, 0xd92648, 0.9);
    this.add.circle(GAME_WIDTH / 2 - 28, 212, 34, 0x9f1239, 0.35);

    // Subtle floating embers
    for (let i = 0; i < 24; i++) {
      const ember = this.add.circle(
        Phaser.Math.Between(60, GAME_WIDTH - 60),
        Phaser.Math.Between(80, GAME_HEIGHT - 40),
        Phaser.Math.FloatBetween(1.5, 3.5),
        Phaser.Math.RND.pick([0xff2e55, 0xfbbf24, 0xff7b54]),
        Phaser.Math.FloatBetween(0.3, 0.85),
      );
      this.tweens.add({
        targets: ember,
        y: ember.y - Phaser.Math.Between(90, 220),
        alpha: 0,
        duration: Phaser.Math.Between(2200, 4200),
        repeat: -1,
        delay: Phaser.Math.Between(0, 2000),
      });
    }

    // Title Text
    this.add
      .text(GAME_WIDTH / 2, 210, 'CRIMSON ARENA', {
        fontSize: '74px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#450a0a',
        strokeThickness: 10,
        letterSpacing: 6,
      })
      .setOrigin(0.5);

    this.add
      .text(GAME_WIDTH / 2, 276, '2.5D BELT-SCROLL ACTION RPG', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#fda4af',
        letterSpacing: 5,
      })
      .setOrigin(0.5);

    // Start Button
    const btnBg = this.add
      .rectangle(GAME_WIDTH / 2, 415, 290, 68, 0xb91c3a, 0.92)
      .setStrokeStyle(3, 0xfef08a, 0.9)
      .setInteractive({ useHandCursor: true });

    const btnText = this.add
      .text(GAME_WIDTH / 2, 415, '⚔  던전 입장  (ENTER)', {
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    btnBg.on('pointerover', () => {
      btnBg.setFillStyle(0xe11d48, 1);
      btnBg.setScale(1.04);
      btnText.setScale(1.04);
    });
    btnBg.on('pointerout', () => {
      btnBg.setFillStyle(0xb91c3a, 0.92);
      btnBg.setScale(1);
      btnText.setScale(1);
    });
    btnBg.on('pointerdown', () => this.startGame());

    // Controls summary card
    const card = this.add.graphics();
    card.fillStyle(0x0f060c, 0.78);
    card.fillRoundedRect(GAME_WIDTH / 2 - 360, 505, 720, 145, 12);
    card.lineStyle(1.5, 0x7a1c33, 0.85);
    card.strokeRoundedRect(GAME_WIDTH / 2 - 360, 505, 720, 145, 12);

    this.add
      .text(GAME_WIDTH / 2, 532, '조작 가이드 (PC / 모바일 터치 지원)', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#fde68a',
      })
      .setOrigin(0.5);

    this.add
      .text(
        GAME_WIDTH / 2,
        588,
        '이동: 방향키 (← ↑ → ↓)   |   기본 공격: Space (3단 콤보)   |   어퍼컷: Z\n점프: C   |   대시: Shift   |   스킬: A (웨이브) · S (스핀) · D (메테오)',
        {
          fontSize: '15px',
          color: '#e2e8f0',
          align: 'center',
          lineSpacing: 12,
        },
      )
      .setOrigin(0.5);

    // Allow Enter or Space to start immediately
    const kb = this.input.keyboard;
    if (kb) {
      kb.once('keydown-ENTER', () => this.startGame());
      kb.once('keydown-SPACE', () => this.startGame());
    }
  }

  private startGame(): void {
    soundManager.unlock();
    soundManager.playSlash(3);
    this.cameras.main.fadeOut(220, 11, 5, 9);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('DungeonScene');
    });
  }
}
