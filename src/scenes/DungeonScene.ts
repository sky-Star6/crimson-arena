import Phaser from 'phaser';
import { Actor, WorldBounds } from '../entities/Actor';
import {
  ARENA_MARGIN_X,
  CharacterClass,
  DUNGEON_ROOMS,
  FLOOR_MAX_Y,
  FLOOR_MIN_Y,
  GAME_HEIGHT,
  GAME_WIDTH,
  GameMode,
  PLAYER_CONFIG,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';
import { Projectile, ProjectileConfig } from '../entities/Projectile';
import { DropItem } from '../entities/DropItem';
import { InputManager, SkillSlot } from '../systems/InputManager';
import { ComboRank, CombatSystem } from '../systems/CombatSystem';
import { soundManager } from '../systems/SoundManager';
import { saveManager } from '../systems/SaveManager';

export interface DungeonSceneData {
  charClass?: CharacterClass;
  mode?: GameMode;
}

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  superArmor: boolean;
}

export interface PlayerHudSnapshot {
  className: string;
  accentHex: string;
  state: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  awakening: number;
  ultName: string;
  gold: number;
  combo: number;
  rank: ComboRank;
  roomTitle: string;
  enemiesRemaining: number;
  showGoArrow: boolean;
  cooldowns: Record<SkillSlot, number>;
  dodgeCooldown: number;
  boss: BossHudInfo | null;
}

export interface StageResultData {
  victory: boolean;
  mode: GameMode;
  charClass: CharacterClass;
  waveReached: number;
  clearTimeSec: number;
  maxCombo: number;
  hitsTaken: number;
  goldEarned: number;
  finalRank: ComboRank;
}

/**
 * 크림슨 아레나 메인 전투 씬 (Phase 6: 던전 3개 방 + 무한 투기장 + 드랍 아이템 + 각성기 컷인)
 */
export class DungeonScene extends Phaser.Scene {
  public inputManager!: InputManager;
  private combatSystem!: CombatSystem;
  private player!: Player;
  private enemies: Enemy[] = [];
  private droppedEnemies = new Set<Enemy>();
  private projectiles: Projectile[] = [];
  private drops: DropItem[] = [];
  private cameraTarget!: Phaser.GameObjects.Zone;
  private embers: Array<{
    obj: Phaser.GameObjects.Arc;
    speedY: number;
    drift: number;
    phase: number;
  }> = [];
  private props: Actor[] = [];

  private charClass: CharacterClass = 'knight';
  private mode: GameMode = 'dungeon';

  // Dungeon / Endless progression
  private currentRoomIndex = 0;
  private roomCleared = false;
  private endlessWave = 0;
  private endlessNextScheduled = false;
  private goldEarned = 0;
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

  public init(data?: DungeonSceneData): void {
    this.charClass = data?.charClass ?? saveManager.getData().selectedClass;
    this.mode = data?.mode ?? 'dungeon';
  }

  public create(): void {
    this.enemies = [];
    this.droppedEnemies.clear();
    this.projectiles = [];
    this.drops = [];
    this.props = [];
    this.embers = [];
    this.currentRoomIndex = 0;
    this.roomCleared = false;
    this.endlessWave = 0;
    this.endlessNextScheduled = false;
    this.goldEarned = 0;
    this.elapsedRunTime = 0;
    this.runFinished = false;

    this.cameras.main.fadeIn(240, 11, 5, 9);

    this.inputManager = new InputManager(this);
    this.combatSystem = new CombatSystem(this);

    this.buildArenaBackdrop();
    this.buildArenaProps();
    this.spawnEmbers();

    this.player = new Player(this, 240, 540, this.charClass);

    this.cameraTarget = this.add.zone(GAME_WIDTH / 2, GAME_HEIGHT / 2, 10, 10);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, GAME_HEIGHT);
    this.cameras.main.startFollow(this.cameraTarget, true, 0.12, 1);

    if (this.mode === 'endless') {
      this.activeBounds = {
        minX: ARENA_MARGIN_X,
        maxX: GAME_WIDTH - ARENA_MARGIN_X,
        minY: FLOOR_MIN_Y,
        maxY: FLOOR_MAX_Y,
      };
      this.spawnEndlessWave(1);
    } else {
      this.enterRoom(0);
    }

    soundManager.playBgm('dungeon');

    if (this.scene.isActive('UIScene')) {
      this.scene.stop('UIScene');
    }
    this.scene.launch('UIScene', {
      inputManager: this.inputManager,
      charClass: this.charClass,
    });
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

  private spawnEndlessWave(wave: number): void {
    this.endlessWave = wave;
    const isBossWave = wave % 3 === 0;

    if (isBossWave) {
      this.showBanner(`⚠ WAVE ${wave} — BOSS: 오크 워로드`, '#fb7185');
      soundManager.playBossWarning();
      soundManager.playBgm('boss');
      this.cameras.main.shake(260, 0.008);
      this.enemies.push(new Enemy(this, 1060, 540, 'boss'));
      const escortCount = Math.min(4, 1 + Math.floor(wave / 3));
      for (let i = 0; i < escortCount; i++) {
        this.enemies.push(
          new Enemy(
            this,
            Phaser.Math.Between(760, 1140),
            Phaser.Math.Between(FLOOR_MIN_Y + 25, FLOOR_MAX_Y - 25),
            i % 2 === 0 ? 'goblin' : 'archer',
          ),
        );
      }
    } else {
      this.showBanner(`ENDLESS WAVE ${wave}`, '#fde68a');
      soundManager.playBgm('dungeon');
      const count = Math.min(7, 2 + wave);
      for (let i = 0; i < count; i++) {
        const isArcher = wave >= 2 && i % 3 === 2;
        const spawnX = i % 2 === 0 ? Phaser.Math.Between(820, 1160) : Phaser.Math.Between(120, 420);
        // Avoid spawning right on top of the player
        const safeX = Math.abs(spawnX - this.player.x) < 180 ? 1080 : spawnX;
        this.enemies.push(
          new Enemy(
            this,
            safeX,
            Phaser.Math.Between(FLOOR_MIN_Y + 25, FLOOR_MAX_Y - 25),
            isArcher ? 'archer' : 'goblin',
          ),
        );
      }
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
          triggerAwakeningCutIn: (title, color) => this.showAwakeningCutIn(title, color),
        },
      );

      for (const enemy of this.enemies) {
        enemy.update(dt, this.player, this.combatSystem, this.activeBounds, {
          spawnProjectile: (cfg) => this.spawnProjectile(cfg),
        });

        // Trigger item drops once when an enemy dies
        if (enemy.isDead() && !this.droppedEnemies.has(enemy)) {
          this.droppedEnemies.add(enemy);
          this.spawnEnemyDrops(enemy);
        }
      }

      // Update projectiles
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        const targets = proj.owner === 'player' ? this.enemies : [this.player];
        const hits = proj.update(dt, this.combatSystem, targets);
        if (hits > 0 && proj.owner === 'player') {
          this.player.mp = Math.min(
            this.player.maxMp,
            this.player.mp + hits * (PLAYER_CONFIG.mpOnHit * 0.75),
          );
          this.player.addAwakening(hits * 4);
        }
        if (!proj.alive || proj.x < 0 || proj.x > WORLD_WIDTH) {
          proj.destroy();
          this.projectiles.splice(i, 1);
        }
      }

      // Update ground drop items
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const drop = this.drops[i];
        const picked = drop.update(dt, this.player.x, this.player.y, this.activeBounds);
        if (picked) {
          this.collectDrop(drop);
        }
        if (drop.isExpired()) {
          drop.destroy();
          this.drops.splice(i, 1);
        }
      }

      // Remove faded-out dead enemies
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (this.enemies[i].isReadyToRemove()) {
          this.enemies[i].destroy();
          this.enemies.splice(i, 1);
        }
      }

      this.updateProgression();
    }

    // Smooth camera follow
    if (this.mode === 'endless') {
      this.cameraTarget.x = GAME_WIDTH / 2;
    } else {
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
    }

    // Ambient embers
    for (const ember of this.embers) {
      ember.obj.y -= ember.speedY * dt;
      ember.obj.x += Math.sin(time * 0.002 + ember.phase) * ember.drift * dt;
      if (ember.obj.y < 80) {
        ember.obj.y = FLOOR_MAX_Y;
        ember.obj.x = Phaser.Math.Between(0, WORLD_WIDTH);
      }
    }

    const aliveEnemies = this.enemies.filter((e) => !e.isDead());
    const bossEntity = this.enemies.find((e) => e.archetype === 'boss' && !e.isDead()) ?? null;

    const roomTitle =
      this.mode === 'endless'
        ? `ENDLESS — WAVE ${this.endlessWave} (최고 ${saveManager.getData().bestEndlessWave})`
        : DUNGEON_ROOMS[this.currentRoomIndex].title;

    const snapshot: PlayerHudSnapshot = {
      className: this.player.profile.name,
      accentHex: this.player.profile.accentHex,
      state: this.player.state,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      mp: this.player.mp,
      maxMp: this.player.maxMp,
      awakening: this.player.awakening,
      ultName: this.player.profile.ultName,
      gold: saveManager.getData().gold,
      combo: this.combatSystem.comboCount,
      rank: this.combatSystem.getComboRank(),
      roomTitle,
      enemiesRemaining: aliveEnemies.length,
      showGoArrow:
        this.mode === 'dungeon' &&
        this.roomCleared &&
        this.currentRoomIndex < DUNGEON_ROOMS.length - 1,
      cooldowns: { ...this.player.cooldowns },
      dodgeCooldown: this.player.dodgeCooldown,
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

  private spawnEnemyDrops(enemy: Enemy): void {
    if (enemy.archetype === 'boss') {
      this.drops.push(
        new DropItem(this, enemy.x, enemy.y, 'gold', 85),
        new DropItem(this, enemy.x - 24, enemy.y, 'hp', 65),
        new DropItem(this, enemy.x + 24, enemy.y, 'mp', 50),
      );
      return;
    }

    // Guaranteed gold coin
    const goldAmt = enemy.archetype === 'archer' ? 22 : 16;
    this.drops.push(new DropItem(this, enemy.x, enemy.y, 'gold', goldAmt));

    // 40% chance for HP or MP potion
    const roll = Math.random();
    if (roll < 0.24) {
      this.drops.push(new DropItem(this, enemy.x + 12, enemy.y, 'hp', 45));
    } else if (roll < 0.4) {
      this.drops.push(new DropItem(this, enemy.x + 12, enemy.y, 'mp', 35));
    }
  }

  private collectDrop(drop: DropItem): void {
    soundManager.playPickup();
    let label = '';
    let color = '#fde047';

    if (drop.kind === 'hp') {
      this.player.heal(drop.amount, 0);
      label = `+${drop.amount} HP`;
      color = '#fb7185';
    } else if (drop.kind === 'mp') {
      this.player.heal(0, drop.amount);
      label = `+${drop.amount} MP`;
      color = '#7dd3fc';
    } else {
      saveManager.addGold(drop.amount);
      this.goldEarned += drop.amount;
      label = `+${drop.amount} G`;
      color = '#fde047';
    }

    const txt = this.add
      .text(this.player.x, this.player.y - this.player.z - 104, label, {
        fontSize: '18px',
        fontStyle: 'bold',
        color,
        stroke: '#160a12',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(1600);

    this.tweens.add({
      targets: txt,
      y: txt.y - 38,
      alpha: 0,
      duration: 650,
      ease: 'Cubic.easeOut',
      onComplete: () => txt.destroy(),
    });
  }

  private updateProgression(): void {
    if (this.runFinished) return;

    if (this.player.isDead()) {
      this.runFinished = true;
      soundManager.stopBgm();
      soundManager.playGameOver();
      if (this.mode === 'endless') {
        saveManager.updateBestWave(this.endlessWave);
      }
      this.time.delayedCall(900, () => {
        this.emitStageResult(false);
      });
      return;
    }

    const aliveCount = this.enemies.filter((e) => !e.isDead()).length;

    if (this.mode === 'endless') {
      if (aliveCount === 0 && !this.endlessNextScheduled) {
        this.endlessNextScheduled = true;
        const waveBonus = 25 + this.endlessWave * 10;
        saveManager.addGold(waveBonus);
        this.goldEarned += waveBonus;
        saveManager.updateBestWave(this.endlessWave);
        this.showBanner(`WAVE ${this.endlessWave} CLEAR! (+${waveBonus} G)`, '#86efac');

        this.time.delayedCall(1700, () => {
          if (!this.runFinished) {
            this.endlessNextScheduled = false;
            this.spawnEndlessWave(this.endlessWave + 1);
          }
        });
      }
      return;
    }

    // Dungeon 3-room mode
    if (!this.roomCleared && aliveCount === 0) {
      this.roomCleared = true;

      if (this.currentRoomIndex < DUNGEON_ROOMS.length - 1) {
        const nextRoom = DUNGEON_ROOMS[this.currentRoomIndex + 1];
        this.activeBounds.maxX = nextRoom.maxX - ARENA_MARGIN_X;
        this.showBanner('AREA CLEAR — 앞으로 이동하세요!', '#86efac');
      } else {
        this.runFinished = true;
        const clearBonus = 120;
        saveManager.addGold(clearBonus);
        this.goldEarned += clearBonus;
        soundManager.stopBgm();
        soundManager.playVictory();
        this.showBanner(`🏆 DUNGEON CLEAR! (+${clearBonus} G)`, '#fde047');
        this.time.delayedCall(1200, () => {
          this.emitStageResult(true);
        });
      }
    }

    if (this.roomCleared && this.currentRoomIndex < DUNGEON_ROOMS.length - 1) {
      const nextRoom = DUNGEON_ROOMS[this.currentRoomIndex + 1];
      if (this.player.x >= nextRoom.triggerX) {
        this.enterRoom(this.currentRoomIndex + 1);
      }
    }
  }

  private emitStageResult(victory: boolean): void {
    const score =
      (victory ? 60 : this.mode === 'endless' ? Math.min(70, this.endlessWave * 12) : 0) +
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
      mode: this.mode,
      charClass: this.charClass,
      waveReached: this.endlessWave,
      clearTimeSec: this.elapsedRunTime,
      maxCombo: this.combatSystem.maxCombo,
      hitsTaken: this.player.hitsTaken,
      goldEarned: this.goldEarned,
      finalRank,
    };
    this.events.emit('stage-result', result);
  }

  private showAwakeningCutIn(title: string, accentColor: number): void {
    // Brief subtle dim so the battlefield & awakening explosion remain clearly visible
    const dim = this.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x050206, 0.35)
      .setScrollFactor(0)
      .setDepth(2100);

    // Sleek upper-screen anime cut-in banner (keeps the arena floor & skill VFX unobstructed!)
    const bandY = 172;
    const band = this.add
      .rectangle(GAME_WIDTH / 2, bandY, GAME_WIDTH, 128, 0x12060c, 0.9)
      .setStrokeStyle(3, accentColor, 1)
      .setScrollFactor(0)
      .setDepth(2104)
      .setScale(1, 0.1);

    const accentStripe = this.add
      .rectangle(GAME_WIDTH / 2, bandY, GAME_WIDTH, 114, accentColor, 0.22)
      .setScrollFactor(0)
      .setDepth(2105)
      .setScale(1, 0.1);

    const cutInTargets: Phaser.GameObjects.GameObject[] = [dim, band, accentStripe];

    const portraitKey = `portrait_${this.charClass}`;
    if (this.textures.exists(portraitKey)) {
      const portrait = this.add
        .image(140, bandY, portraitKey)
        .setDisplaySize(196, 146)
        .setScrollFactor(0)
        .setDepth(2108)
        .setAlpha(0);

      const frame = this.add
        .rectangle(140, bandY, 196, 146)
        .setStrokeStyle(3, 0xfef08a, 0.95)
        .setScrollFactor(0)
        .setDepth(2109)
        .setAlpha(0);

      cutInTargets.push(portrait, frame);

      this.tweens.add({
        targets: [portrait, frame],
        x: 245,
        alpha: 1,
        duration: 150,
        ease: 'Back.easeOut',
      });
    }

    const label = this.add
      .text(GAME_WIDTH / 2 + 240, bandY - 12, `⚡ ${title} ⚡`, {
        fontSize: '38px',
        fontStyle: 'bold italic',
        color: '#ffffff',
        stroke: '#160a12',
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(2110)
      .setAlpha(0);

    const subLabel = this.add
      .text(GAME_WIDTH / 2 + 240, bandY + 30, 'CRIMSON AWAKENING', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#fde047',
        letterSpacing: 5,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(2110)
      .setAlpha(0);

    cutInTargets.push(label, subLabel);

    this.tweens.add({
      targets: [band, accentStripe],
      scaleY: 1,
      duration: 120,
      ease: 'Back.easeOut',
    });
    this.tweens.add({
      targets: [label, subLabel],
      x: GAME_WIDTH / 2 + 95,
      alpha: 1,
      duration: 150,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        // Fast fade-out right before the awakening explosion erupts!
        this.tweens.add({
          targets: cutInTargets,
          alpha: 0,
          delay: 260,
          duration: 180,
          onComplete: () => {
            for (const obj of cutInTargets) {
              obj.destroy();
            }
          },
        });
      },
    });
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
    if (this.textures.exists('arena_bg')) {
      // Seamless mirrored 2D anime arena segments spanning the entire 3-room WORLD_WIDTH
      const segmentW = GAME_WIDTH;
      for (let i = 0; i < 3; i++) {
        const bg = this.add
          .image(segmentW / 2 + i * segmentW, GAME_HEIGHT / 2, 'arena_bg')
          .setDisplaySize(segmentW, GAME_HEIGHT)
          .setDepth(-90);
        if (i % 2 === 1) {
          bg.setFlipX(true);
        }
      }

      // Subtle floor readability overlay & crimson combat zone border
      const floorOverlay = this.add.graphics().setDepth(-40);
      floorOverlay.fillStyle(0x0a0409, 0.22);
      floorOverlay.fillRect(0, FLOOR_MIN_Y, WORLD_WIDTH, FLOOR_MAX_Y - FLOOR_MIN_Y + 24);
      floorOverlay.lineStyle(2, 0x9f1239, 0.55);
      floorOverlay.lineBetween(0, FLOOR_MIN_Y, WORLD_WIDTH, FLOOR_MIN_Y);
      floorOverlay.lineBetween(0, FLOOR_MAX_Y + 24, WORLD_WIDTH, FLOOR_MAX_Y + 24);

      const circleX = this.mode === 'endless' ? GAME_WIDTH / 2 : 2760;
      floorOverlay.lineStyle(4, 0xe11d48, 0.45);
      floorOverlay.strokeEllipse(circleX, 545, 420, 150);
      floorOverlay.lineStyle(2, 0xfef08a, 0.3);
      floorOverlay.strokeEllipse(circleX, 545, 290, 102);
      return;
    }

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

    // Crimson Arena Rune Circles (Center for Endless + Boss Altar in Room 3)
    const circleX = this.mode === 'endless' ? GAME_WIDTH / 2 : 2760;
    floor.lineStyle(4, 0x9f1239, 0.45);
    floor.strokeEllipse(circleX, 545, 420, 150);
    floor.lineStyle(2, 0xe11d48, 0.35);
    floor.strokeEllipse(circleX, 545, 290, 102);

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
    const pillarPositions =
      this.mode === 'endless'
        ? [
            { x: 260, y: 440 },
            { x: 1020, y: 440 },
          ]
        : [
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
