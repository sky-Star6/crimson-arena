import Phaser from 'phaser';
import {
  CharacterClass,
  CLASS_PROFILES,
  CLASS_SKILLS,
  GAME_HEIGHT,
  GAME_WIDTH,
  GameMode,
} from '../config/gameConfig';
import { soundManager } from '../systems/SoundManager';
import { saveManager, UPGRADE_CATALOG, UpgradeKey } from '../systems/SaveManager';

/**
 * 크림슨 아레나 타이틀 화면 (Phase 6: 직업 3종 선택, 던전/무한 모드 선택, 영구 강화 상점)
 */
export class TitleScene extends Phaser.Scene {
  private selectedClass: CharacterClass = 'knight';
  private classCards = new Map<CharacterClass, Phaser.GameObjects.Rectangle>();
  private goldText!: Phaser.GameObjects.Text;
  private shopContainer: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('TitleScene');
  }

  public create(): void {
    this.classCards.clear();
    this.shopContainer = null;
    this.selectedClass = saveManager.getData().selectedClass;

    // Illustrated 2D Dark-Fantasy Arena Backdrop
    if (this.textures.exists('arena_bg')) {
      this.add
        .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'arena_bg')
        .setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
      this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x0a0308, 0.52);
    } else {
      const bg = this.add.graphics();
      bg.fillGradientStyle(0x090307, 0x090307, 0x2b0a18, 0x160710, 1);
      bg.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    }

    for (let i = 0; i < 20; i++) {
      const ember = this.add.circle(
        Phaser.Math.Between(60, GAME_WIDTH - 60),
        Phaser.Math.Between(80, GAME_HEIGHT - 40),
        Phaser.Math.FloatBetween(1.5, 3.2),
        Phaser.Math.RND.pick([0xff2e55, 0xfbbf24, 0xff7b54]),
        Phaser.Math.FloatBetween(0.3, 0.8),
      );
      this.tweens.add({
        targets: ember,
        y: ember.y - Phaser.Math.Between(90, 200),
        alpha: 0,
        duration: Phaser.Math.Between(2200, 4200),
        repeat: -1,
        delay: Phaser.Math.Between(0, 2000),
      });
    }

    // Title Header
    this.add
      .text(GAME_WIDTH / 2, 84, 'CRIMSON ARENA', {
        fontSize: '62px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#450a0a',
        strokeThickness: 9,
        letterSpacing: 5,
      })
      .setOrigin(0.5);

    this.add
      .text(GAME_WIDTH / 2, 136, '2.5D BELT-SCROLL ACTION RPG', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#fda4af',
        letterSpacing: 4,
      })
      .setOrigin(0.5);

    // Top-right Gold & Shop Button
    const goldBadge = this.add
      .rectangle(GAME_WIDTH - 250, 44, 150, 40, 0x160a12, 0.9)
      .setStrokeStyle(2, 0xf59e0b, 0.9);
    this.goldText = this.add
      .text(goldBadge.x, goldBadge.y, `💰 ${saveManager.getData().gold} G`, {
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#fde047',
      })
      .setOrigin(0.5);

    const shopBtn = this.add
      .rectangle(GAME_WIDTH - 96, 44, 132, 40, 0x7c2d12, 0.95)
      .setStrokeStyle(2, 0xfbbf24, 0.9)
      .setInteractive({ useHandCursor: true });
    this.add
      .text(shopBtn.x, shopBtn.y, '🛠 강화 상점', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    shopBtn.on('pointerdown', () => {
      soundManager.unlock();
      this.openUpgradeShop();
    });

    // Character Class Selection Cards
    this.buildClassSelector();

    // Mode Entry Buttons
    this.buildModeButtons();

    // Bottom Compact Controls Guide
    this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT - 34,
        '방향키 이동  |  Space 공격  |  Z 어퍼컷  |  C 점프  |  Shift 대시  |  V 회피(무적)  |  A·S·D 스킬  |  F 각성기',
        {
          fontSize: '13px',
          color: '#cbd5e1',
        },
      )
      .setOrigin(0.5);

    this.input.keyboard?.on('keydown-ENTER', () => {
      if (!this.shopContainer) {
        this.startGame('dungeon');
      }
    });
  }

  private buildClassSelector(): void {
    this.add
      .text(GAME_WIDTH / 2, 188, '직업 선택', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#fde68a',
      })
      .setOrigin(0.5);

    const classes: CharacterClass[] = ['knight', 'assassin', 'gunner'];
    const cardW = 316;
    const cardH = 278;
    const gap = 32;
    const startX = GAME_WIDTH / 2 - (cardW + gap);
    const y = 338;

    classes.forEach((cls, idx) => {
      const profile = CLASS_PROFILES[cls];
      const x = startX + idx * (cardW + gap);

      const card = this.add
        .rectangle(x, y, cardW, cardH, 0x140810, 0.9)
        .setStrokeStyle(3, profile.accentColor, 0.55)
        .setInteractive({ useHandCursor: true });

      this.classCards.set(cls, card);

      // Anime Character Portrait in upper card frame
      const portraitKey = `portrait_${cls}`;
      if (this.textures.exists(portraitKey)) {
        this.add
          .image(x, y - 58, portraitKey)
          .setDisplaySize(cardW - 20, 146);
        this.add
          .rectangle(x, y - 58, cardW - 20, 146)
          .setStrokeStyle(2, profile.accentColor, 0.85);
      }

      this.add
        .text(x, y + 32, profile.name, {
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#160a12',
          strokeThickness: 4,
        })
        .setOrigin(0.5);

      this.add
        .text(x, y + 56, profile.subtitle, {
          fontSize: '12px',
          fontStyle: 'bold',
          color: profile.accentHex,
        })
        .setOrigin(0.5);

      const skillSet = CLASS_SKILLS[cls];
      this.add
        .text(
          x,
          y + 88,
          `A ${skillSet.wave.name} · S ${skillSet.spin.name}\nD ${skillSet.meteor.name}`,
          {
            fontSize: '12px',
            color: '#e2e8f0',
            align: 'center',
            lineSpacing: 4,
          },
        )
        .setOrigin(0.5);

      this.add
        .text(x, y + 122, `F 각성기: ${profile.ultName}`, {
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#fde047',
        })
        .setOrigin(0.5);

      card.on('pointerdown', () => {
        soundManager.unlock();
        soundManager.playPickup();
        this.selectedClass = cls;
        saveManager.setSelectedClass(cls);
        this.refreshClassHighlight();
      });
    });

    this.refreshClassHighlight();
  }

  private refreshClassHighlight(): void {
    this.classCards.forEach((card, cls) => {
      const profile = CLASS_PROFILES[cls];
      const active = cls === this.selectedClass;
      card.setStrokeStyle(active ? 4 : 2, active ? 0xfef08a : profile.accentColor, active ? 1 : 0.45);
      card.setFillStyle(active ? 0x26101f : 0x140810, active ? 0.96 : 0.82);
      card.setScale(active ? 1.03 : 1);
    });
  }

  private buildModeButtons(): void {
    const y = 574;

    // 1. Dungeon Mode Button
    const dungeonBtn = this.add
      .rectangle(GAME_WIDTH / 2 - 190, y, 330, 74, 0xb91c3a, 0.95)
      .setStrokeStyle(3, 0xfef08a, 0.9)
      .setInteractive({ useHandCursor: true });

    this.add
      .text(dungeonBtn.x, y - 10, '⚔  던전 모드 입장', {
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    this.add
      .text(dungeonBtn.x, y + 18, '3개 방 돌파 + 오크 워로드 보스전', {
        fontSize: '13px',
        color: '#ffe4e6',
      })
      .setOrigin(0.5);

    dungeonBtn.on('pointerover', () => dungeonBtn.setFillStyle(0xe11d48, 1));
    dungeonBtn.on('pointerout', () => dungeonBtn.setFillStyle(0xb91c3a, 0.95));
    dungeonBtn.on('pointerdown', () => this.startGame('dungeon'));

    // 2. Endless Arena Mode Button
    const bestWave = saveManager.getData().bestEndlessWave;
    const endlessBtn = this.add
      .rectangle(GAME_WIDTH / 2 + 190, y, 330, 74, 0x581c87, 0.95)
      .setStrokeStyle(3, 0xd8b4fe, 0.9)
      .setInteractive({ useHandCursor: true });

    this.add
      .text(endlessBtn.x, y - 10, '🔥  무한 투기장', {
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    this.add
      .text(
        endlessBtn.x,
        y + 18,
        bestWave > 0 ? `끝없는 웨이브 (최고 WAVE ${bestWave})` : '끝없는 웨이브 · 골드 파밍',
        {
          fontSize: '13px',
          color: '#f3e8ff',
        },
      )
      .setOrigin(0.5);

    endlessBtn.on('pointerover', () => endlessBtn.setFillStyle(0x7e22ce, 1));
    endlessBtn.on('pointerout', () => endlessBtn.setFillStyle(0x581c87, 0.95));
    endlessBtn.on('pointerdown', () => this.startGame('endless'));
  }

  private openUpgradeShop(): void {
    if (this.shopContainer) return;

    this.shopContainer = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2).setDepth(2000);
    this.renderShopContents();
  }

  private renderShopContents(): void {
    if (!this.shopContainer) return;
    this.shopContainer.removeAll(true);

    const data = saveManager.getData();
    this.goldText.setText(`💰 ${data.gold} G`);

    const backdrop = this.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x050206, 0.78)
      .setInteractive();

    const panel = this.add
      .rectangle(0, 0, 660, 470, 0x160a12, 0.98)
      .setStrokeStyle(3, 0xf59e0b, 0.95);

    const title = this.add
      .text(-290, -196, '🛠 영구 강화 상점', {
        fontSize: '28px',
        fontStyle: 'bold',
        color: '#fde047',
      })
      .setOrigin(0, 0.5);

    const goldLabel = this.add
      .text(290, -196, `보유 골드: ${data.gold} G`, {
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#fef08a',
      })
      .setOrigin(1, 0.5);

    this.shopContainer.add([backdrop, panel, title, goldLabel]);

    UPGRADE_CATALOG.forEach((item, idx) => {
      const rowY = -110 + idx * 78;
      const lv = data.upgrades[item.key];
      const cost = saveManager.getUpgradeCost(item.key);
      const canBuy = cost !== null && data.gold >= cost;

      const rowBg = this.add
        .rectangle(0, rowY, 588, 64, 0x24121e, 0.95)
        .setStrokeStyle(1.5, 0x5c2438, 0.9);

      const nameTxt = this.add
        .text(-272, rowY - 11, `${item.label}   (Lv.${lv} / ${item.maxLevel})`, {
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0, 0.5);

      const descTxt = this.add
        .text(-272, rowY + 14, item.desc, {
          fontSize: '13px',
          color: '#cbd5e1',
        })
        .setOrigin(0, 0.5);

      const buyBtn = this.add
        .rectangle(212, rowY, 134, 42, canBuy ? 0xd97706 : 0x334155, 1)
        .setStrokeStyle(2, canBuy ? 0xfef08a : 0x64748b, 0.9);

      if (canBuy) {
        buyBtn.setInteractive({ useHandCursor: true });
        buyBtn.on('pointerdown', () => {
          if (saveManager.buyUpgrade(item.key as UpgradeKey)) {
            soundManager.playUpgrade();
            this.renderShopContents();
          }
        });
      }

      const buyLabel = this.add
        .text(212, rowY, cost === null ? 'MAX' : `${cost} G 강화`, {
          fontSize: '15px',
          fontStyle: 'bold',
          color: canBuy ? '#ffffff' : '#94a3b8',
        })
        .setOrigin(0.5);

      this.shopContainer!.add([rowBg, nameTxt, descTxt, buyBtn, buyLabel]);
    });

    // Close Button
    const closeBtn = this.add
      .rectangle(0, 192, 180, 48, 0xb91c3a, 1)
      .setStrokeStyle(2, 0xfda4af, 0.9)
      .setInteractive({ useHandCursor: true });
    const closeTxt = this.add
      .text(0, 192, '닫기', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    closeBtn.on('pointerdown', () => {
      this.shopContainer?.destroy();
      this.shopContainer = null;
    });

    this.shopContainer.add([closeBtn, closeTxt]);
  }

  private startGame(mode: GameMode): void {
    soundManager.unlock();
    soundManager.playSlash(3);
    this.cameras.main.fadeOut(220, 11, 5, 9);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('DungeonScene', {
        charClass: this.selectedClass,
        mode,
      });
    });
  }
}
