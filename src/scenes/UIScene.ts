import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, SKILLS } from '../config/gameConfig';
import { InputManager, SkillSlot } from '../systems/InputManager';
import { soundManager } from '../systems/SoundManager';
import type { PlayerHudSnapshot, StageResultData } from './DungeonScene';

interface UISceneData {
  inputManager: InputManager;
}

interface SkillButtonUI {
  slot: SkillSlot;
  bg: Phaser.GameObjects.Rectangle;
  cdMask: Phaser.GameObjects.Rectangle;
  cdText: Phaser.GameObjects.Text;
}

/**
 * 상단 HUD + 보스 HP 바 + 스킬 쿨타임 바 + GO -> 화살표 + 결과 화면 + 모바일 가상 패드
 */
export class UIScene extends Phaser.Scene {
  private inputManager!: InputManager;
  private statusText!: Phaser.GameObjects.Text;
  private hpFill!: Phaser.GameObjects.Rectangle;
  private mpFill!: Phaser.GameObjects.Rectangle;
  private roomText!: Phaser.GameObjects.Text;

  // Boss HP HUD
  private bossContainer!: Phaser.GameObjects.Container;
  private bossNameText!: Phaser.GameObjects.Text;
  private bossHpFill!: Phaser.GameObjects.Rectangle;
  private bossArmorBadge!: Phaser.GameObjects.Text;

  // GO -> Arrow
  private goArrow!: Phaser.GameObjects.Text;

  // Combo HUD
  private comboContainer!: Phaser.GameObjects.Container;
  private comboNumberText!: Phaser.GameObjects.Text;
  private comboRankText!: Phaser.GameObjects.Text;
  private lastComboCount = 0;

  // Skill Bar UI
  private skillButtons: SkillButtonUI[] = [];

  // Result Modal
  private resultContainer: Phaser.GameObjects.Container | null = null;

  // Virtual Joystick state
  private joyBaseX = 148;
  private joyBaseY = GAME_HEIGHT - 134;
  private joyRadius = 64;
  private joyKnob!: Phaser.GameObjects.Arc;
  private joyPointerId: number | null = null;

  constructor() {
    super('UIScene');
  }

  public init(data: UISceneData): void {
    this.inputManager = data.inputManager;
    this.skillButtons = [];
    this.resultContainer = null;
    this.lastComboCount = 0;
  }

  public create(): void {
    this.input.addPointer(3);
    this.input.once('pointerdown', () => soundManager.unlock());

    this.buildTopHud();
    this.buildMuteToggle();
    this.buildBossHud();
    this.buildComboHud();
    this.buildGoArrow();
    this.buildSkillBar();
    this.buildVirtualJoystick();
    this.buildActionButtons();

    const dungeonScene = this.scene.get('DungeonScene');
    dungeonScene.events.on('player-hud-update', this.handlePlayerUpdate, this);
    dungeonScene.events.on('stage-result', this.showStageResult, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      dungeonScene.events.off('player-hud-update', this.handlePlayerUpdate, this);
      dungeonScene.events.off('stage-result', this.showStageResult, this);
    });
  }

  private buildTopHud(): void {
    const panel = this.add.graphics();
    panel.fillStyle(0x0d060b, 0.78);
    panel.fillRoundedRect(20, 18, 344, 94, 10);
    panel.lineStyle(2, 0x8f1530, 0.85);
    panel.strokeRoundedRect(20, 18, 344, 94, 10);

    panel.fillStyle(0xb91c3a, 1);
    panel.fillCircle(58, 65, 24);
    panel.lineStyle(2, 0xe5b85c, 0.9);
    panel.strokeCircle(58, 65, 24);

    this.add
      .text(58, 65, '⚔', { fontSize: '22px', color: '#ffffff' })
      .setOrigin(0.5);

    this.add.text(94, 28, 'CRIMSON KNIGHT', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#f8fafc',
      letterSpacing: 1,
    });

    // HP Bar
    this.add.rectangle(94, 59, 246, 14, 0x2a141c, 1).setOrigin(0, 0.5);
    this.hpFill = this.add.rectangle(94, 59, 246, 14, 0xe11d48, 1).setOrigin(0, 0.5);

    // MP Bar
    this.add.rectangle(94, 78, 204, 10, 0x141d2e, 1).setOrigin(0, 0.5);
    this.mpFill = this.add.rectangle(94, 78, 204, 10, 0x38bdf8, 1).setOrigin(0, 0.5);

    this.statusText = this.add.text(94, 90, 'HP 240/240  MP 100', {
      fontSize: '12px',
      color: '#cbd5e1',
      fontFamily: 'Consolas, monospace',
    });

    // Top-right Room & Controls Panel
    const guideBg = this.add.graphics();
    guideBg.fillStyle(0x0d060b, 0.74);
    guideBg.fillRoundedRect(GAME_WIDTH - 492, 18, 472, 62, 10);
    guideBg.lineStyle(1, 0x5c2438, 0.8);
    guideBg.strokeRoundedRect(GAME_WIDTH - 492, 18, 472, 62, 10);

    this.roomText = this.add.text(GAME_WIDTH - 476, 27, 'ROOM 1 — 투기장 입구', {
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#fde68a',
    });
    this.add.text(
      GAME_WIDTH - 476,
      49,
      '방향키 이동 | Space 공격 | Z 어퍼컷 | C 점프 | Shift 대시 | A·S·D 스킬',
      {
        fontSize: '12px',
        color: '#e2e8f0',
      },
    );
  }

  private buildMuteToggle(): void {
    const x = 396;
    const y = 44;
    const bg = this.add
      .circle(x, y, 22, 0x160a12, 0.85)
      .setStrokeStyle(2, 0x8f1530, 0.9)
      .setInteractive({ useHandCursor: true });

    const icon = this.add
      .text(x, y, soundManager.muted ? '🔇' : '🔊', {
        fontSize: '18px',
      })
      .setOrigin(0.5);

    const toggle = () => {
      soundManager.unlock();
      const muted = soundManager.toggleMute();
      icon.setText(muted ? '🔇' : '🔊');
    };

    bg.on('pointerdown', toggle);
    this.input.keyboard?.on('keydown-M', toggle);
  }

  private buildBossHud(): void {
    this.bossContainer = this.add.container(GAME_WIDTH / 2, 114).setVisible(false);

    const bg = this.add
      .rectangle(0, 0, 540, 44, 0x12060c, 0.85)
      .setStrokeStyle(2, 0xe11d48, 0.9);

    this.bossNameText = this.add
      .text(-252, -13, 'BOSS — 오크 워로드', {
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#fda4af',
      })
      .setOrigin(0, 0.5);

    this.bossArmorBadge = this.add
      .text(252, -13, 'SUPER ARMOR', {
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(1, 0.5)
      .setVisible(false);

    const barBg = this.add.rectangle(-252, 8, 504, 14, 0x2d0f1a, 1).setOrigin(0, 0.5);
    this.bossHpFill = this.add.rectangle(-252, 8, 504, 14, 0xdc2626, 1).setOrigin(0, 0.5);

    this.bossContainer.add([bg, this.bossNameText, this.bossArmorBadge, barBg, this.bossHpFill]);
  }

  private buildComboHud(): void {
    this.comboContainer = this.add.container(GAME_WIDTH - 130, 152).setVisible(false);

    this.comboRankText = this.add
      .text(0, -18, 'D', {
        fontSize: '44px',
        fontStyle: 'bold italic',
        color: '#fbbf24',
        stroke: '#7f1d1d',
        strokeThickness: 6,
      })
      .setOrigin(0.5);

    this.comboNumberText = this.add
      .text(0, 26, '0 HIT', {
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#1e0b16',
        strokeThickness: 5,
      })
      .setOrigin(0.5);

    this.comboContainer.add([this.comboRankText, this.comboNumberText]);
  }

  private buildGoArrow(): void {
    this.goArrow = this.add
      .text(GAME_WIDTH - 120, GAME_HEIGHT / 2 - 40, 'GO ➔', {
        fontSize: '40px',
        fontStyle: 'bold',
        color: '#fde047',
        stroke: '#7f1d1d',
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setVisible(false);

    this.tweens.add({
      targets: this.goArrow,
      x: GAME_WIDTH - 96,
      duration: 460,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  private buildSkillBar(): void {
    const slots: SkillSlot[] = ['wave', 'spin', 'meteor'];
    const startX = GAME_WIDTH / 2 - 126;
    const y = GAME_HEIGHT - 64;

    slots.forEach((slot, idx) => {
      const meta = SKILLS[slot];
      const x = startX + idx * 126;

      const bg = this.add
        .rectangle(x, y, 108, 72, 0x160a12, 0.85)
        .setStrokeStyle(2, meta.color, 0.9)
        .setInteractive({ useHandCursor: true });

      this.add
        .text(x - 42, y - 24, meta.key, {
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#fde68a',
        })
        .setOrigin(0, 0.5);

      this.add
        .text(x + 42, y - 24, `MP ${meta.mpCost}`, {
          fontSize: '11px',
          color: '#7dd3fc',
        })
        .setOrigin(1, 0.5);

      this.add
        .text(x, y + 8, meta.name, {
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0.5);

      const cdMask = this.add
        .rectangle(x, y, 108, 72, 0x050205, 0.72)
        .setVisible(false);

      const cdText = this.add
        .text(x, y, '', {
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0.5)
        .setVisible(false);

      bg.on('pointerdown', () => {
        this.inputManager.triggerTouchSkill(slot);
      });

      this.skillButtons.push({ slot, bg, cdMask, cdText });
    });
  }

  private buildVirtualJoystick(): void {
    const base = this.add.circle(this.joyBaseX, this.joyBaseY, this.joyRadius, 0x160b12, 0.45);
    base.setStrokeStyle(2, 0xf43f5e, 0.55);

    this.add
      .circle(this.joyBaseX, this.joyBaseY, this.joyRadius * 0.45, 0xffffff, 0.04)
      .setStrokeStyle(1, 0xffffff, 0.12);

    this.joyKnob = this.add
      .circle(this.joyBaseX, this.joyBaseY, 26, 0xe11d48, 0.72)
      .setStrokeStyle(2, 0xfda4af, 0.9);

    const hitZone = this.add
      .zone(this.joyBaseX, this.joyBaseY, this.joyRadius * 2.8, this.joyRadius * 2.8)
      .setInteractive();

    hitZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.joyPointerId === null) {
        this.joyPointerId = pointer.id;
        this.updateJoystickFromPointer(pointer);
      }
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.id === this.joyPointerId && pointer.isDown) {
        this.updateJoystickFromPointer(pointer);
      }
    });

    const releaseStick = (pointer: Phaser.Input.Pointer) => {
      if (pointer.id === this.joyPointerId) {
        this.joyPointerId = null;
        this.joyKnob.setPosition(this.joyBaseX, this.joyBaseY);
        this.inputManager.setTouchMove(0, 0);
      }
    };

    this.input.on('pointerup', releaseStick);
    this.input.on('pointerupoutside', releaseStick);
  }

  private updateJoystickFromPointer(pointer: Phaser.Input.Pointer): void {
    const dx = pointer.x - this.joyBaseX;
    const dy = pointer.y - this.joyBaseY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.joyRadius);
    const angle = Math.atan2(dy, dx);

    this.joyKnob.setPosition(
      this.joyBaseX + Math.cos(angle) * clamped,
      this.joyBaseY + Math.sin(angle) * clamped,
    );

    const normX = clamped > 6 ? (Math.cos(angle) * clamped) / this.joyRadius : 0;
    const normY = clamped > 6 ? (Math.sin(angle) * clamped) / this.joyRadius : 0;
    this.inputManager.setTouchMove(normX, normY);
  }

  private buildActionButtons(): void {
    this.createTouchButton(
      GAME_WIDTH - 108,
      GAME_HEIGHT - 110,
      50,
      'ATK',
      0xe11d48,
      () => this.inputManager.triggerTouchAttack(),
    );

    this.createTouchButton(
      GAME_WIDTH - 196,
      GAME_HEIGHT - 178,
      38,
      'UP',
      0xd97706,
      () => this.inputManager.triggerTouchUppercut(),
    );

    this.createTouchButton(
      GAME_WIDTH - 224,
      GAME_HEIGHT - 86,
      38,
      'JUMP',
      0x2563eb,
      () => this.inputManager.triggerTouchJump(),
    );

    this.createTouchButton(
      GAME_WIDTH - 96,
      GAME_HEIGHT - 216,
      34,
      'DASH',
      0x7c3aed,
      () => this.inputManager.setTouchDash(true),
      () => this.inputManager.setTouchDash(false),
    );
  }

  private createTouchButton(
    x: number,
    y: number,
    radius: number,
    label: string,
    color: number,
    onDown: () => void,
    onUp?: () => void,
  ): void {
    const btn = this.add
      .circle(x, y, radius, color, 0.48)
      .setStrokeStyle(2, 0xffffff, 0.65)
      .setInteractive({ useHandCursor: true });

    const txt = this.add
      .text(x, y, label, {
        fontSize: radius >= 48 ? '16px' : '13px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    btn.on('pointerdown', () => {
      btn.setFillStyle(color, 0.88);
      btn.setScale(0.92);
      txt.setScale(0.92);
      onDown();
    });

    const reset = () => {
      btn.setFillStyle(color, 0.48);
      btn.setScale(1);
      txt.setScale(1);
      onUp?.();
    };

    btn.on('pointerup', reset);
    btn.on('pointerout', reset);
  }

  private handlePlayerUpdate(snapshot: PlayerHudSnapshot): void {
    const hpRatio = Phaser.Math.Clamp(snapshot.hp / snapshot.maxHp, 0, 1);
    const mpRatio = Phaser.Math.Clamp(snapshot.mp / snapshot.maxMp, 0, 1);
    this.hpFill.setDisplaySize(246 * hpRatio, 14);
    this.mpFill.setDisplaySize(204 * mpRatio, 10);

    this.statusText.setText(
      `HP ${Math.round(snapshot.hp)}/${snapshot.maxHp}  MP ${Math.round(snapshot.mp)}/${snapshot.maxMp}`,
    );

    this.roomText.setText(`${snapshot.roomTitle}   (적 ${snapshot.enemiesRemaining})`);
    this.goArrow.setVisible(snapshot.showGoArrow);

    // Boss HP Bar
    if (snapshot.boss) {
      this.bossContainer.setVisible(true);
      this.bossNameText.setText(`BOSS — ${snapshot.boss.name}`);
      const bossRatio = Phaser.Math.Clamp(snapshot.boss.hp / snapshot.boss.maxHp, 0, 1);
      this.bossHpFill.setDisplaySize(504 * bossRatio, 14);
      this.bossArmorBadge.setVisible(snapshot.boss.superArmor);
    } else {
      this.bossContainer.setVisible(false);
    }

    // Skill Cooldowns & MP availability
    for (const btn of this.skillButtons) {
      const cd = snapshot.cooldowns[btn.slot];
      const meta = SKILLS[btn.slot];
      const enoughMp = snapshot.mp >= meta.mpCost;

      if (cd > 0.05) {
        btn.cdMask.setVisible(true);
        btn.cdText.setVisible(true).setText(cd.toFixed(1));
        btn.bg.setAlpha(0.55);
      } else if (!enoughMp) {
        btn.cdMask.setVisible(true);
        btn.cdText.setVisible(false);
        btn.bg.setAlpha(0.55);
      } else {
        btn.cdMask.setVisible(false);
        btn.cdText.setVisible(false);
        btn.bg.setAlpha(0.95);
      }
    }

    // Combo Counter
    if (snapshot.combo > 0) {
      this.comboContainer.setVisible(true);
      if (snapshot.combo !== this.lastComboCount) {
        this.lastComboCount = snapshot.combo;
        this.comboNumberText.setText(`${snapshot.combo} HIT`);
        this.comboRankText.setText(snapshot.rank);

        const rankColor = snapshot.rank.startsWith('S')
          ? '#fbbf24'
          : snapshot.rank === 'A'
            ? '#fb7185'
            : '#e2e8f0';
        this.comboRankText.setColor(rankColor);

        this.tweens.killTweensOf(this.comboContainer);
        this.comboContainer.setScale(1.3);
        this.tweens.add({
          targets: this.comboContainer,
          scale: 1,
          duration: 140,
          ease: 'Back.easeOut',
        });
      }
    } else if (this.lastComboCount !== 0) {
      this.lastComboCount = 0;
      this.comboContainer.setVisible(false);
    }
  }

  private showStageResult(result: StageResultData): void {
    if (this.resultContainer) return;

    this.resultContainer = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2).setDepth(3000);

    const backdrop = this.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x050206, 0.72)
      .setInteractive();

    const modal = this.add
      .rectangle(0, 0, 520, 390, 0x140810, 0.96)
      .setStrokeStyle(3, result.victory ? 0xfbbf24 : 0xe11d48, 0.95);

    const heading = this.add
      .text(0, -138, result.victory ? 'DUNGEON CLEAR!' : 'YOU DIED', {
        fontSize: '42px',
        fontStyle: 'bold',
        color: result.victory ? '#fde047' : '#fb7185',
        stroke: '#2a0812',
        strokeThickness: 6,
      })
      .setOrigin(0.5);

    const mins = Math.floor(result.clearTimeSec / 60);
    const secs = (result.clearTimeSec % 60).toFixed(1).padStart(4, '0');

    const stats = this.add
      .text(
        0,
        -28,
        `클리어 타임   ${mins}:${secs}\n최대 콤보       ${result.maxCombo} HIT\n피격 횟수       ${result.hitsTaken} 회\n\n최종 랭크       ${result.finalRank}`,
        {
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#f8fafc',
          align: 'center',
          lineSpacing: 10,
        },
      )
      .setOrigin(0.5);

    const retryBtn = this.add
      .rectangle(-105, 130, 180, 54, 0xb91c3a, 1)
      .setStrokeStyle(2, 0xfef08a, 0.9)
      .setInteractive({ useHandCursor: true });
    const retryTxt = this.add
      .text(-105, 130, '다시 도전', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    retryBtn.on('pointerdown', () => {
      this.scene.stop('UIScene');
      this.scene.start('DungeonScene');
    });

    const titleBtn = this.add
      .rectangle(105, 130, 180, 54, 0x334155, 1)
      .setStrokeStyle(2, 0xcbd5e1, 0.8)
      .setInteractive({ useHandCursor: true });
    const titleTxt = this.add
      .text(105, 130, '타이틀로', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    titleBtn.on('pointerdown', () => {
      soundManager.stopBgm();
      this.scene.stop('UIScene');
      this.scene.stop('DungeonScene');
      this.scene.start('TitleScene');
    });

    this.resultContainer.add([
      backdrop,
      modal,
      heading,
      stats,
      retryBtn,
      retryTxt,
      titleBtn,
      titleTxt,
    ]);
  }
}
