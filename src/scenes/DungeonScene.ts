import Phaser from 'phaser';
import { Actor, WorldBounds } from '../entities/Actor';
import {
  ARENA_MARGIN_X,
  DUNGEON_ROOMS,
  FLOOR_MAX_Y,
  FLOOR_MIN_Y,
  GAME_HEIGHT,
  GAME_WIDTH,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';
import { Projectile, ProjectileConfig } from '../entities/Projectile';
import { InputManager, SkillSlot } from '../systems/InputManager';
import { ComboRank, CombatSystem } from '../systems/CombatSystem';
import { soundManager } from '../systems/SoundManager';

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  superArmor: boolean;
}

export interface PlayerHudSnapshot {
  state: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  combo: number;
  rank: ComboRank;
  roomTitle: string;
  enemiesRemaining: number;
  showGoArrow: boolean;
  cooldowns: Record<SkillSlot, number>;
  boss: BossHudInfo | null;
}

export interface StageResultData {
  victory: boolean;
  clearTimeSec: number;
  maxCombo: number;
  hitsTaken: number;
  finalRank: ComboRank;
}

/**
 * 크림슨 아레나 메인 전투 씬 (Phase 3: 3개 방 던전 진행, 스킬 3종, 궁수 & 오크 워로드 보스전)
 */
export class DungeonScene extends Phaser.Scene {
  public inputManager!: InputManager;
  private combatSystem!: CombatSystem;
  private player!: Player;
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private cameraTarget!: Phaser.GameObjects.Zone;
  private embers: Array<{
    obj: Phaser.GameObjects.Arc;
    speedY: number;
    drift: number;
    phase: number;
  }> = [];
  private props: Actor[] = [];

  // 3-Room progression state
  private currentRoomIndex = 0;
  private roomCleared = false;
  private elapsedRunTime = 0;
  private runFinished = false;
  private activeBounds: WorldBounds = {
    minX: ARENA_MARGIN_X,
    maxX: DUNGEON_ROOMS[0].maxX - ARENA_MARGIN_X,
    minY: FLOOR_MIN_Y,
    maxY: FLOOR_MAX_Y,
  };

  constructor() {
    super('DungeonScene');
  }

  public create(): void {
    this.enemies = [];
    this.projectiles = [];
    this.props = [];
    this.embers = [];
    this.currentRoomIndex = 0;
    this.roomCleared = false;
    this.elapsedRunTime = 0;
    this.runFinished = false;

    this.cameras.main.fadeIn(240, 11, 5, 9);

    this.inputManager = new InputManager(this);
    this.combatSystem = new CombatSystem(this);

    this.buildArenaBackdrop();
    this.buildArenaProps();
    this.spawnEmbers();

    this.player = new Player(this, 220, 540);

    this.cameraTarget = this.add.zone(GAME_WIDTH / 2, GAME_HEIGHT / 2, 10, 10);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, GAME_HEIGHT);
    this.cameras.main.startFollow(this.cameraTarget, true, 0.12, 1);

    this.enterRoom(0);
    soundManager.playBgm('dungeon');

    // Launch HUD + Mobile Virtual Pad overlay
    if (this.scene.isActive('UIScene')) {
      this.scene.stop('UIScene');
    }
    this.scene.launch('UIScene', { inputManager: this.inputManager });
  }

  private enterRoom(index: number): void {
    this.currentRoomIndex = index;
    this.roomCleared = false;

    const room = DUNGEON_ROOMS[index];
    this.activeBounds = {
      minX: room.minX + ARENA_MARGIN_X,
      maxX: room.maxX - ARENA_MARGIN_X,
      minY: FLOOR_MIN_Y,
      maxY: FLOOR_MAX_Y,
    };

    if (index === 0) {
      this.showBanner(room.title, '#fde68a');
      this.enemies.push(
        new Enemy(this, 760, 485, 'goblin'),
        new Enemy(this, 900, 575, 'goblin'),
        new Enemy(this, 1040, 520, 'goblin'),
      );
    } else if (index === 1) {
      this.showBanner(room.title, '#fde68a');
      this.enemies.push(
        new Enemy(this, 1780, 480, 'goblin'),
        new Enemy(this, 1920, 595, 'goblin'),
        new Enemy(this, 2060, 470, 'archer'),
        new Enemy(this, 2120, 610, 'archer'),
      );
    } else {
      this.showBanner('⚠ WARNING — BOSS: 오크 워로드', '#fb7185');
      soundManager.playBossWarning();
      soundManager.playBgm('boss');
      this.cameras.main.shake(300, 0.008);
      this.enemies.push(
        new Enemy(this, 2940, 540, 'boss'),
        new Enemy(this, 2760, 465, 'goblin'),
        new Enemy(this, 2820, 625, 'archer'),
      );
    }
  }

  public override update(time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);

    this.inputManager.update(time);

    if (!this.runFinished) {
      this.elapsedRunTime += dt;
    }

    const inHitstop = this.combatSystem.update(dt);
    if (!inHitstop) {
      this.player.update(
        dt,
        this.inputManager,
        this.combatSystem,
        this.enemies,
        this.activeBounds,
        {
          spawnProjectile: (cfg) => this.spawnProjectile(cfg),
          pullNearbyEnemies: (px, py, radius, strength, stepDt) =>
            this.pullNearbyEnemies(px, py, radius, strength, stepDt),
        },
      );

      for (const enemy of this.enemies) {
        enemy.update(dt, this.player, this.combatSystem, this.activeBounds, {
          spawnProjectile: (cfg) => this.spawnProjectile(cfg),
        });
      }

      // Update projectiles
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        const targets = proj.owner === 'player' ? this.enemies : [this.player];
        proj.update(dt, this.combatSystem, targets);
        if (!proj.alive || proj.x < 0 || proj.x > WORLD_WIDTH) {
          proj.destroy();
          this.projectiles.splice(i, 1);
        }
      }

      // Remove faded-out dead enemies
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (this.enemies[i].isReadyToRemove()) {
          this.enemies[i].destroy();
          this.enemies.splice(i, 1);
        }
      }

      this.updateRoomProgression();
    }

    // Smooth horizontal camera constrained to unlocked area
    const currentRoom = DUNGEON_ROOMS[this.currentRoomIndex];
    const camMinX = currentRoom.minX + GAME_WIDTH / 2;
    const camMaxX = this.roomCleared
      ? WORLD_WIDTH - GAME_WIDTH / 2
      : Math.max(camMinX, currentRoom.maxX - GAME_WIDTH / 2);

    const lookAhead = this.player.facing * 85;
    const desiredCamX = Phaser.Math.Clamp(this.player.x + lookAhead, camMinX, camMaxX);
    this.cameraTarget.x = Phaser.Math.Linear(
      this.cameraTarget.x,
      desiredCamX,
      Math.min(1, 6 * dt),
    );

    // Ambient embers
    for (const ember of this.embers) {
      ember.obj.y -= ember.speedY * dt;
      ember.obj.x += Math.sin(time * 0.002 + ember.phase) * ember.drift * dt;
      if (ember.obj.y < 80) {
        ember.obj.y = FLOOR_MAX_Y;
        ember.obj.x = Phaser.Math.Between(0, WORLD_WIDTH);
      }
    }

    // Build HUD snapshot
    const aliveEnemies = this.enemies.filter((e) => !e.isDead());
    const bossEntity = this.enemies.find((e) => e.archetype === 'boss' && !e.isDead()) ?? null;

    const snapshot: PlayerHudSnapshot = {
      state: this.player.state,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      mp: this.player.mp,
      maxMp: this.player.maxMp,
      combo: this.combatSystem.comboCount,
      rank: this.combatSystem.getComboRank(),
      roomTitle: DUNGEON_ROOMS[this.currentRoomIndex].title,
      enemiesRemaining: aliveEnemies.length,
      showGoArrow: this.roomCleared && this.currentRoomIndex < DUNGEON_ROOMS.length - 1,
      cooldowns: { ...this.player.cooldowns },
      boss: bossEntity
        ? {
            name: bossEntity.displayName,
            hp: bossEntity.hp,
            maxHp: bossEntity.maxHp,
            superArmor: bossEntity.superArmor,
          }
        : null,
    };
    this.events.emit('player-hud-update', snapshot);
  }

  private updateRoomProgression(): void {
    if (this.runFinished) return;

    // Check player defeat
    if (this.player.isDead()) {
      this.runFinished = true;
      soundManager.stopBgm();
      soundManager.playGameOver();
      this.time.delayedCall(900, () => {
        this.emitStageResult(false);
      });
      return;
    }

    const aliveCount = this.enemies.filter((e) => !e.isDead()).length;
    if (!this.roomCleared && aliveCount === 0) {
      this.roomCleared = true;

      if (this.currentRoomIndex < DUNGEON_ROOMS.length - 1) {
        // Open barrier to next room
        const nextRoom = DUNGEON_ROOMS[this.currentRoomIndex + 1];
        this.activeBounds.maxX = nextRoom.maxX - ARENA_MARGIN_X;
        this.showBanner('AREA CLEAR — 앞으로 이동하세요!', '#86efac');
      } else {
        // Final Boss Room Cleared!
        this.runFinished = true;
        soundManager.stopBgm();
        soundManager.playVictory();
        this.showBanner('🏆 DUNGEON CLEAR!', '#fde047');
        this.time.delayedCall(1200, () => {
          this.emitStageResult(true);
        });
      }
    }

    // Trigger next room once player crosses its threshold
    if (this.roomCleared && this.currentRoomIndex < DUNGEON_ROOMS.length - 1) {
      const nextRoom = DUNGEON_ROOMS[this.currentRoomIndex + 1];
      if (this.player.x >= nextRoom.triggerX) {
        this.enterRoom(this.currentRoomIndex + 1);
      }
    }
  }

  private emitStageResult(victory: boolean): void {
    const score =
      (victory ? 60 : 0) +
      Math.min(25, this.combatSystem.maxCombo) +
      Math.max(0, 20 - this.player.hitsTaken * 4) +
      Math.max(0, Math.round(15 - this.elapsedRunTime / 12));

    let finalRank: ComboRank = 'D';
    if (score >= 105) finalRank = 'SSS';
    else if (score >= 95) finalRank = 'SS';
    else if (score >= 85) finalRank = 'S';
    else if (score >= 70) finalRank = 'A';
    else if (score >= 55) finalRank = 'B';
    else if (score >= 35) finalRank = 'C';

    const result: StageResultData = {
      victory,
      clearTimeSec: this.elapsedRunTime,
      maxCombo: this.combatSystem.maxCombo,
      hitsTaken: this.player.hitsTaken,
      finalRank,
    };
    this.events.emit('stage-result', result);
  }

  private spawnProjectile(cfg: ProjectileConfig): void {
    this.projectiles.push(new Projectile(this, this.combatSystem, cfg));
  }

  private pullNearbyEnemies(
    px: number,
    py: number,
    radius: number,
    strength: number,
    dt: number,
  ): void {
    for (const enemy of this.enemies) {
      if (enemy.isDead() || enemy.superArmor) continue;
      const dx = px - enemy.x;
      const dy = py - enemy.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 30 && dist < radius) {
        enemy.x += (dx / dist) * strength * dt;
        enemy.y += (dy / dist) * strength * 0.65 * dt;
      }
    }
  }

  private showBanner(message: string, color: string): void {
    const txt = this.add
      .text(GAME_WIDTH / 2, 185, message, {
        fontSize: '30px',
        fontStyle: 'bold',
        color,
        stroke: '#2a0812',
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(2000)
      .setAlpha(0);

    this.tweens.add({
      targets: txt,
      alpha: 1,
      y: 168,
      duration: 240,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: txt,
          alpha: 0,
          y: 148,
          delay: 1100,
          duration: 300,
          onComplete: () => txt.destroy(),
        });
      },
    });
  }

  private buildArenaBackdrop(): void {
    const sky = this.add.graphics().setScrollFactor(0).setDepth(-100);
    sky.fillGradientStyle(0x0b0409, 0x0b0409, 0x2a0b18, 0x2a0b18, 1);
    sky.fillRect(0, 0, GAME_WIDTH, FLOOR_MIN_Y);

    const moonX = GAME_WIDTH * 0.72;
    const moonY = 148;
    const moonGlow = this.add
      .circle(moonX, moonY, 130, 0xb91c3a, 0.16)
      .setScrollFactor(0.08)
      .setDepth(-95);
    this.tweens.add({
      targets: moonGlow,
      scale: 1.08,
      alpha: 0.24,
      duration: 2800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.add.circle(moonX, moonY, 74, 0xd92648, 0.92).setScrollFactor(0.08).setDepth(-94);
    this.add.circle(moonX - 18, moonY - 12, 22, 0x9f1239, 0.35).setScrollFactor(0.08).setDepth(-93);

    const skyline = this.add.graphics().setScrollFactor(0.35).setDepth(-80);
    skyline.fillStyle(0x160912, 1);
    for (let x = -100; x < WORLD_WIDTH; x += 180) {
      const h = 120 + ((x * 37) % 90);
      skyline.fillRect(x, FLOOR_MIN_Y - h, 70, h);
      skyline.fillTriangle(
        x - 6,
        FLOOR_MIN_Y - h,
        x + 35,
        FLOOR_MIN_Y - h - 56,
        x + 76,
        FLOOR_MIN_Y - h,
      );
    }

    const wall = this.add.graphics().setDepth(-50);
    wall.fillStyle(0x1e131c, 1);
    wall.fillRect(0, 220, WORLD_WIDTH, FLOOR_MIN_Y - 220);

    wall.fillStyle(0x322130, 1);
    wall.fillRect(0, 220, WORLD_WIDTH, 18);
    wall.fillStyle(0x4b2131, 1);
    wall.fillRect(0, FLOOR_MIN_Y - 14, WORLD_WIDTH, 14);

    for (let x = 140; x < WORLD_WIDTH - 80; x += 260) {
      wall.fillStyle(0x120a11, 1);
      wall.fillRoundedRect(x - 52, 260, 104, FLOOR_MIN_Y - 274, {
        tl: 52,
        tr: 52,
        bl: 0,
        br: 0,
      });
      wall.lineStyle(3, 0x3b2638, 1);
      wall.strokeRoundedRect(x - 52, 260, 104, FLOOR_MIN_Y - 274, {
        tl: 52,
        tr: 52,
        bl: 0,
        br: 0,
      });

      if ((x / 260) % 2 < 1) {
        wall.fillStyle(0x881337, 0.9);
        wall.fillRect(x - 18, 272, 36, 94);
        wall.fillTriangle(x - 18, 366, x, 392, x + 18, 366);
        wall.lineStyle(2, 0xd9a84e, 0.7);
        wall.strokeRect(x - 14, 278, 28, 82);
      }

      const torchX = x + 130;
      if (torchX < WORLD_WIDTH - 60) {
        wall.fillStyle(0x3a2d36, 1);
        wall.fillRect(torchX - 6, 318, 12, 22);
        const flameGlow = this.add.circle(torchX, 310, 44, 0xff3b5c, 0.2).setDepth(-45);
        const flameCore = this.add.circle(torchX, 312, 9, 0xff9f43, 0.95).setDepth(-44);
        this.tweens.add({
          targets: [flameGlow, flameCore],
          scaleX: 1.15,
          scaleY: 1.25,
          alpha: 0.75,
          duration: Phaser.Math.Between(240, 420),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }

    const floor = this.add.graphics().setDepth(-40);
    floor.fillGradientStyle(0x281b25, 0x281b25, 0x160d14, 0x160d14, 1);
    floor.fillRect(0, FLOOR_MIN_Y, WORLD_WIDTH, GAME_HEIGHT - FLOOR_MIN_Y);

    // Boss altar crimson rune circle in Room 3
    floor.lineStyle(4, 0x9f1239, 0.45);
    floor.strokeEllipse(2760, 545, 420, 150);
    floor.lineStyle(2, 0xe11d48, 0.35);
    floor.strokeEllipse(2760, 545, 290, 102);

    floor.lineStyle(1, 0x3f2b3b, 0.55);
    const rows = 5;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const y = Phaser.Math.Linear(FLOOR_MIN_Y, FLOOR_MAX_Y + 28, t);
      floor.lineBetween(0, y, WORLD_WIDTH, y);
    }

    for (let x = 0; x <= WORLD_WIDTH; x += 120) {
      floor.lineBetween(x, FLOOR_MIN_Y, x - 36, FLOOR_MAX_Y + 28);
    }

    floor.fillStyle(0x0c060b, 1);
    floor.fillRect(0, FLOOR_MAX_Y + 24, WORLD_WIDTH, GAME_HEIGHT - (FLOOR_MAX_Y + 24));
    floor.lineStyle(2, 0x7a1c33, 0.7);
    floor.lineBetween(0, FLOOR_MIN_Y, WORLD_WIDTH, FLOOR_MIN_Y);
    floor.lineBetween(0, FLOOR_MAX_Y + 24, WORLD_WIDTH, FLOOR_MAX_Y + 24);
  }

  private buildArenaProps(): void {
    const pillarPositions = [
      { x: 640, y: 440 },
      { x: 1620, y: 635 },
      { x: 2420, y: 442 },
      { x: 3180, y: 635 },
    ];

    for (const item of pillarPositions) {
      const prop = new Actor(this, item.x, item.y);
      const g = this.add.graphics();
      g.fillStyle(0x3a2a38, 1);
      g.fillRoundedRect(-24, -108, 48, 108, 5);
      g.fillStyle(0x523c4f, 1);
      g.fillRect(-20, -102, 12, 94);
      g.fillStyle(0x281c26, 1);
      g.fillRoundedRect(-30, -18, 60, 18, 4);
      g.fillStyle(0xe11d48, 0.85);
      g.fillRect(-4, -76, 8, 28);
      g.fillRect(-12, -66, 24, 6);

      prop.visual.add(g);
      prop.syncVisuals();
      this.props.push(prop);
    }
  }

  private spawnEmbers(): void {
    for (let i = 0; i < 36; i++) {
      const arc = this.add.circle(
        Phaser.Math.Between(0, WORLD_WIDTH),
        Phaser.Math.Between(120, FLOOR_MAX_Y),
        Phaser.Math.FloatBetween(1.5, 3.5),
        Phaser.Math.RND.pick([0xff2e55, 0xff7b54, 0xfbbf24]),
        Phaser.Math.FloatBetween(0.35, 0.8),
      );
      arc.setDepth(-30);
      this.embers.push({
        obj: arc,
        speedY: Phaser.Math.FloatBetween(22, 56),
        drift: Phaser.Math.FloatBetween(16, 42),
        phase: Phaser.Math.FloatBetween(0, Math.PI * 2),
      });
    }
  }
}
