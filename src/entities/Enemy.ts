import Phaser from 'phaser';
import { Actor, WorldBounds } from './Actor';
import {
  AttackSpec,
  CombatSystem,
  CombatTarget,
  ResolvedHit,
} from '../systems/CombatSystem';
import { ProjectileConfig } from './Projectile';
import { soundManager } from '../systems/SoundManager';

export type EnemyArchetype = 'goblin' | 'archer' | 'boss';

export type EnemyState =
  | 'idle'
  | 'chase'
  | 'windup'
  | 'attack'
  | 'bossChargeWindup'
  | 'bossCharge'
  | 'bossSlamWindup'
  | 'bossSlam'
  | 'hurt'
  | 'airborne'
  | 'down'
  | 'dead';

export interface EnemyCallbacks {
  spawnProjectile: (cfg: ProjectileConfig) => void;
}

/**
 * 몬스터 & 보스 통합 클래스 (Phase 3)
 * - goblin: 근접 고블린 전사
 * - archer: 원거리 고블린 궁수 (거리 유지 + 화살 발사)
 * - boss: 오크 워로드 (고체력, 슈퍼아머, 붉은 경고 장판 돌진/대지 내려찍기)
 */
export class Enemy extends Actor implements CombatTarget {
  public readonly archetype: EnemyArchetype;
  public readonly displayName: string;
  public state: EnemyState = 'idle';

  public hp: number;
  public readonly maxHp: number;
  public readonly hurtRadiusX: number;
  public readonly hurtHeightZ: number;

  public superArmor = false;

  private readonly rig: Phaser.GameObjects.Container;
  private readonly backLeg: Phaser.GameObjects.Container;
  private readonly frontLeg: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Container;
  private readonly weaponArm: Phaser.GameObjects.Container;
  private readonly flashOverlay: Phaser.GameObjects.Graphics;
  private readonly superArmorAura: Phaser.GameObjects.Graphics;

  private readonly hpBg: Phaser.GameObjects.Rectangle;
  private readonly hpFill: Phaser.GameObjects.Rectangle;
  private readonly telegraphMark: Phaser.GameObjects.Text;
  private telegraphShape: Phaser.GameObjects.Shape | null = null;

  private animTime = 0;
  private stateTimer = 0;
  private attackCooldown = 1.0;
  private bossSpecialCooldown = 3.2;
  private currentAttackId = 0;
  private wakeupInvuln = 0;
  private flashTimer = 0;
  private bounceCount = 0;
  private deadTimer = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    archetype: EnemyArchetype = 'goblin',
  ) {
    super(scene, x, y);
    this.archetype = archetype;

    if (archetype === 'boss') {
      this.displayName = '오크 워로드';
      this.maxHp = 980;
      this.hurtRadiusX = 44;
      this.hurtHeightZ = 128;
      this.shadowBaseWidth = 96;
      this.shadowBaseHeight = 28;
    } else if (archetype === 'archer') {
      this.displayName = '고블린 궁수';
      this.maxHp = 180;
      this.hurtRadiusX = 22;
      this.hurtHeightZ = 76;
      this.shadowBaseWidth = 48;
      this.shadowBaseHeight = 16;
    } else {
      this.displayName = '고블린 전사';
      this.maxHp = 240;
      this.hurtRadiusX = 24;
      this.hurtHeightZ = 78;
      this.shadowBaseWidth = 54;
      this.shadowBaseHeight = 18;
    }
    this.hp = this.maxHp;

    const scale = archetype === 'boss' ? 1.55 : 1;

    this.rig = scene.add.container(0, 0);
    this.visual.add(this.rig);

    // Super-Armor crimson aura (for boss patterns)
    this.superArmorAura = scene.add.graphics();
    this.superArmorAura.lineStyle(5, 0xff1e42, 0.9);
    this.superArmorAura.strokeRoundedRect(-24 * scale, -84 * scale, 48 * scale, 84 * scale, 14);
    this.superArmorAura.setVisible(false);
    this.rig.add(this.superArmorAura);

    this.backLeg = this.createLeg(archetype);
    this.backLeg.setPosition(-5 * scale, -24 * scale);
    this.rig.add(this.backLeg);

    this.frontLeg = this.createLeg(archetype);
    this.frontLeg.setPosition(5 * scale, -24 * scale);
    this.rig.add(this.frontLeg);

    this.body = this.createBody(archetype);
    this.body.setPosition(0, -44 * scale);
    this.rig.add(this.body);

    this.weaponArm = this.createWeaponArm(archetype);
    this.weaponArm.setPosition(6 * scale, -46 * scale);
    this.rig.add(this.weaponArm);

    this.flashOverlay = scene.add.graphics();
    this.flashOverlay.fillStyle(0xffffff, 0.85);
    this.flashOverlay.fillRoundedRect(-17 * scale, -74 * scale, 34 * scale, 70 * scale, 10);
    this.flashOverlay.setVisible(false);
    this.rig.add(this.flashOverlay);

    // Overhead HP bar (normal mobs only; boss has dedicated top HUD bar)
    const barY = archetype === 'boss' ? -148 : -88;
    this.hpBg = scene.add
      .rectangle(0, barY, 52, 7, 0x11070d, 0.85)
      .setStrokeStyle(1, 0x4b1d2e, 0.9)
      .setVisible(archetype !== 'boss');
    this.hpFill = scene.add
      .rectangle(-25, barY, 50, 5, archetype === 'archer' ? 0xf59e0b : 0xef4444, 1)
      .setOrigin(0, 0.5)
      .setVisible(archetype !== 'boss');
    this.visual.add([this.hpBg, this.hpFill]);

    this.telegraphMark = scene.add
      .text(0, barY - 20, '!', {
        fontSize: archetype === 'boss' ? '32px' : '22px',
        fontStyle: 'bold',
        color: '#fbbf24',
        stroke: '#7f1d1d',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setVisible(false);
    this.visual.add(this.telegraphMark);

    this.syncVisuals();
  }

  private createLeg(kind: EnemyArchetype): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    const s = kind === 'boss' ? 1.55 : 1;
    const skin = kind === 'boss' ? 0x3b4d2b : kind === 'archer' ? 0x3a5a40 : 0x3f6339;
    g.fillStyle(skin, 1);
    g.fillRoundedRect(-4 * s, 0, 8 * s, 14 * s, 3);
    g.fillStyle(kind === 'boss' ? 0x1f1921 : 0x2b201b, 1);
    g.fillRoundedRect(-5 * s, 11 * s, 10 * s, 13 * s, 3);
    c.add(g);
    return c;
  }

  private createBody(kind: EnemyArchetype): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    const s = kind === 'boss' ? 1.55 : 1;

    if (kind === 'boss') {
      // Massive Orc Warlord Armor & Crimson Mantle
      g.fillStyle(0x271e29, 1);
      g.fillRoundedRect(-17 * s, -16 * s, 34 * s, 32 * s, 7);
      g.fillStyle(0x9f1239, 1);
      g.fillRect(-16 * s, 6 * s, 32 * s, 7 * s);
      // Spiked shoulder pauldrons
      g.fillStyle(0x475569, 1);
      g.fillCircle(-16 * s, -12 * s, 9 * s);
      g.fillCircle(16 * s, -12 * s, 9 * s);
      // Orc Head + Tusks + Horned Helm
      g.fillStyle(0x3f5e2a, 1);
      g.fillCircle(0, -24 * s, 13 * s);
      // Glowing crimson boss eyes
      g.fillStyle(0xff1e42, 1);
      g.fillRect(3 * s, -27 * s, 5 * s, 3 * s);
      // Tusks
      g.fillStyle(0xfef3c7, 1);
      g.fillTriangle(5 * s, -16 * s, 9 * s, -21 * s, 10 * s, -15 * s);
      // Iron Horned Helmet
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(-13 * s, -38 * s, 26 * s, 12 * s, 5);
      g.fillStyle(0xe2e8f0, 1);
      g.fillTriangle(-12 * s, -34 * s, -24 * s, -48 * s, -6 * s, -38 * s);
      g.fillTriangle(12 * s, -34 * s, 24 * s, -48 * s, 6 * s, -38 * s);
    } else if (kind === 'archer') {
      // Hooded Goblin Archer
      g.fillStyle(0x2d3a2f, 1);
      g.fillRoundedRect(-12, -14, 24, 28, 6);
      g.fillStyle(0x9a3412, 1);
      g.fillRect(-12, 4, 24, 5);
      // Head
      g.fillStyle(0x527a44, 1);
      g.fillCircle(0, -22, 12);
      g.fillTriangle(-10, -24, -22, -27, -10, -18);
      // Hood
      g.fillStyle(0x7c2d12, 1);
      g.fillRoundedRect(-13, -36, 26, 13, 6);
      g.fillStyle(0xfbbf24, 1);
      g.fillRect(3, -24, 4, 3);
    } else {
      // Goblin Warrior
      g.fillStyle(0x4a3126, 1);
      g.fillRoundedRect(-13, -14, 26, 28, 6);
      g.fillStyle(0x6e4736, 1);
      g.fillRect(-12, 6, 24, 5);
      g.fillStyle(0x527a44, 1);
      g.fillCircle(0, -22, 13);
      g.fillTriangle(-11, -24, -24, -28, -11, -18);
      g.fillTriangle(11, -24, 21, -28, 11, -18);
      g.fillStyle(0xfacc15, 1);
      g.fillRect(3, -25, 4, 3);
      g.fillStyle(0x3f3a42, 1);
      g.fillRoundedRect(-12, -36, 24, 10, 5);
    }

    c.add(g);
    return c;
  }

  private createWeaponArm(kind: EnemyArchetype): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    const s = kind === 'boss' ? 1.55 : 1;

    if (kind === 'boss') {
      // Giant Orc Battleaxe
      g.fillStyle(0x3f5e2a, 1);
      g.fillRoundedRect(-4 * s, -5 * s, 18 * s, 10 * s, 4);
      g.fillStyle(0x451a03, 1);
      g.fillRect(11 * s, -54 * s, 6 * s, 60 * s);
      // Double-sided crimson-edged axe head
      g.fillStyle(0x94a3b8, 1);
      g.fillRoundedRect(-2 * s, -62 * s, 32 * s, 22 * s, 6);
      g.fillStyle(0xe11d48, 0.9);
      g.fillRect(26 * s, -60 * s, 4 * s, 18 * s);
    } else if (kind === 'archer') {
      // Curved Shortbow
      g.fillStyle(0x527a44, 1);
      g.fillRoundedRect(-3, -4, 14, 8, 3);
      g.lineStyle(4, 0x92400e, 1);
      g.beginPath();
      g.arc(8, 0, 18, Phaser.Math.DegToRad(-75), Phaser.Math.DegToRad(75), false);
      g.strokePath();
      g.lineStyle(1.5, 0xe2e8f0, 0.85);
      g.lineBetween(12, -17, 12, 17);
    } else {
      g.fillStyle(0x527a44, 1);
      g.fillRoundedRect(-3, -4, 15, 8, 3);
      g.fillStyle(0x5c3d2e, 1);
      g.fillRect(10, -34, 6, 36);
      g.fillStyle(0x94a3b8, 1);
      g.fillRoundedRect(8, -42, 12, 14, 3);
    }

    c.add(g);
    return c;
  }

  public isDead(): boolean {
    return this.state === 'dead';
  }

  public isReadyToRemove(): boolean {
    return this.state === 'dead' && this.deadTimer <= 0;
  }

  public isHittable(): boolean {
    return (
      this.state !== 'dead' &&
      this.state !== 'down' &&
      this.wakeupInvuln <= 0
    );
  }

  public takeHit(hit: ResolvedHit): void {
    this.hp = Math.max(0, this.hp - hit.damage);
    this.hpFill.setDisplaySize(50 * (this.hp / this.maxHp), 5);

    this.flashTimer = 0.09;
    this.flashOverlay.setVisible(true);

    if (this.hp <= 0) {
      this.clearTelegraph();
      this.superArmor = false;
      this.superArmorAura.setVisible(false);
      this.telegraphMark.setVisible(false);
      this.state = 'dead';
      this.deadTimer = this.archetype === 'boss' ? 1.4 : 0.85;
      this.vx = hit.dirX * hit.knockbackX;
      this.vz = Math.max(hit.launchZ, 380);
      this.hpBg.setVisible(false);
      this.hpFill.setVisible(false);
      return;
    }

    // Super-Armor ignores stun, knockback, and launch!
    if (this.superArmor) {
      return;
    }

    this.clearTelegraph();
    this.telegraphMark.setVisible(false);
    this.facing = hit.dirX === 1 ? -1 : 1;

    // Boss has higher weight (reduced knockback/launch)
    const kbScale = this.archetype === 'boss' ? 0.45 : 1;
    this.vx = hit.dirX * hit.knockbackX * kbScale;
    this.vy = 0;

    if (
      (hit.launchZ > 0 || !this.isGrounded()) &&
      (this.archetype !== 'boss' || hit.launchZ >= 550)
    ) {
      this.state = 'airborne';
      const launchScale = this.archetype === 'boss' ? 0.72 : 1;
      this.vz = hit.launchZ > 0 ? hit.launchZ * launchScale : Math.max(this.vz, 300);
      this.bounceCount = 0;
    } else {
      this.state = 'hurt';
      this.stateTimer = hit.hitstun * (this.archetype === 'boss' ? 0.65 : 1);
    }
  }

  private clearTelegraph(): void {
    if (this.telegraphShape) {
      this.telegraphShape.destroy();
      this.telegraphShape = null;
    }
  }

  public update(
    dt: number,
    player: Actor & CombatTarget,
    combat: CombatSystem,
    bounds: WorldBounds,
    callbacks: EnemyCallbacks,
  ): void {
    this.animTime += dt;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashOverlay.setVisible(false);
      }
    }

    this.superArmorAura.setVisible(this.superArmor && !this.isDead());
    if (this.superArmor) {
      this.superArmorAura.setAlpha(0.55 + Math.sin(this.animTime * 22) * 0.35);
    }

    if (this.wakeupInvuln > 0) {
      this.wakeupInvuln = Math.max(0, this.wakeupInvuln - dt);
      this.rig.setAlpha(Math.floor(this.wakeupInvuln * 16) % 2 === 0 ? 0.5 : 1);
    } else if (this.state !== 'dead') {
      this.rig.setAlpha(1);
    }

    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.bossSpecialCooldown > 0) this.bossSpecialCooldown -= dt;

    switch (this.state) {
      case 'dead': {
        this.deadTimer -= dt;
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 3 * dt));
        this.updatePhysics(dt, bounds);
        this.rig.setRotation(-Math.PI * 0.48 * this.facing);
        this.rig.setPosition(0, -10);
        this.rig.setAlpha(Phaser.Math.Clamp(this.deadTimer / 0.7, 0, 1));
        return;
      }

      case 'airborne': {
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 2.2 * dt));
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-0.55 * this.facing);
        this.rig.setPosition(0, 0);
        return;
      }

      case 'down': {
        this.stateTimer -= dt;
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-Math.PI * 0.45 * this.facing);
        this.rig.setPosition(0, -8);

        if (this.stateTimer <= 0) {
          this.state = 'idle';
          this.wakeupInvuln = 0.55;
          this.rig.setRotation(0);
          this.rig.setPosition(0, 0);
        }
        return;
      }

      case 'hurt': {
        this.stateTimer -= dt;
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-0.26 * this.facing);
        this.rig.setPosition(Math.sin(this.animTime * 60) * 3, 0);

        if (this.stateTimer <= 0) {
          this.state = 'chase';
          this.rig.setRotation(0);
          this.rig.setPosition(0, 0);
        }
        return;
      }

      // Boss Pattern 1: Super-Armor Bull Charge
      case 'bossChargeWindup': {
        this.stateTimer -= dt;
        this.vx = 0;
        this.vy = 0;
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-0.22 * this.facing);
        this.weaponArm.setRotation(-1.5);

        if (this.telegraphShape) {
          this.telegraphShape.setAlpha(0.22 + Math.sin(this.animTime * 28) * 0.14);
        }

        if (this.stateTimer <= 0) {
          this.clearTelegraph();
          this.telegraphMark.setVisible(false);
          this.state = 'bossCharge';
          this.stateTimer = 0.58;
          this.currentAttackId = combat.nextAttackId();
          this.vx = this.facing * 590;
        }
        return;
      }

      case 'bossCharge': {
        this.stateTimer -= dt;
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(0.28 * this.facing);
        this.weaponArm.setRotation(1.4);

        combat.resolveAttack(
          {
            id: this.currentAttackId,
            attacker: this,
            offsetX: 30,
            halfWidth: 58,
            depthTolerance: 42,
            minZ: 0,
            maxZ: 120,
            damage: 28,
            knockbackX: 340,
            launchZ: 280,
            hitstun: 0.35,
            hitstop: 0.06,
            shakeIntensity: 0.008,
            critChance: 0.1,
            color: 0xff1e42,
          },
          [player],
          false,
        );

        if (this.stateTimer <= 0) {
          this.superArmor = false;
          this.state = 'idle';
          this.vx = 0;
          this.attackCooldown = 1.1;
          this.bossSpecialCooldown = 3.8;
          this.rig.setRotation(0);
        }
        return;
      }

      // Boss Pattern 2: Super-Armor Earth Slam
      case 'bossSlamWindup': {
        this.stateTimer -= dt;
        this.vx = 0;
        this.vy = 0;
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-0.15 * this.facing);
        this.weaponArm.setRotation(-2.0);

        if (this.telegraphShape) {
          this.telegraphShape.setAlpha(0.22 + Math.sin(this.animTime * 28) * 0.14);
        }

        if (this.stateTimer <= 0) {
          this.clearTelegraph();
          this.telegraphMark.setVisible(false);
          this.state = 'bossSlam';
          this.stateTimer = 0.42;
          this.currentAttackId = combat.nextAttackId();
          this.spawnBossShockwave();
          soundManager.playSkill('meteor');
          this.scene.cameras.main.shake(180, 0.012);

          combat.resolveAttack(
            {
              id: this.currentAttackId,
              attacker: this,
              offsetX: 10,
              halfWidth: 165,
              depthTolerance: 82,
              minZ: 0,
              maxZ: 110,
              damage: 34,
              knockbackX: 280,
              launchZ: 380,
              hitstun: 0.4,
              hitstop: 0.075,
              shakeIntensity: 0.012,
              critChance: 0.1,
              color: 0xf97316,
            },
            [player],
            false,
          );
        }
        return;
      }

      case 'bossSlam': {
        this.stateTimer -= dt;
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(0.3 * this.facing);
        this.weaponArm.setRotation(2.2);

        if (this.stateTimer <= 0) {
          this.superArmor = false;
          this.state = 'idle';
          this.attackCooldown = 1.2;
          this.bossSpecialCooldown = 4.0;
          this.rig.setRotation(0);
        }
        return;
      }

      case 'windup': {
        this.stateTimer -= dt;
        this.vx = 0;
        this.vy = 0;
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(-0.18 * this.facing);
        this.weaponArm.setRotation(this.archetype === 'archer' ? -0.25 : -1.4);

        if (this.stateTimer <= 0) {
          this.telegraphMark.setVisible(false);
          this.state = 'attack';
          this.stateTimer = 0.28;
          this.currentAttackId = combat.nextAttackId();

          if (this.archetype === 'archer') {
            callbacks.spawnProjectile({
              x: this.x + this.facing * 28,
              y: this.y,
              z: 42,
              facing: this.facing,
              speed: 440,
              lifetime: 1.4,
              damage: 14,
              knockbackX: 120,
              launchZ: 0,
              piercing: false,
              owner: 'enemy',
              kind: 'arrow',
            });
          } else {
            this.vx = this.facing * (this.archetype === 'boss' ? 160 : 120);
          }
        }
        return;
      }

      case 'attack': {
        this.stateTimer -= dt;
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
        this.updatePhysics(dt, bounds);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(0.22 * this.facing);
        this.weaponArm.setRotation(this.archetype === 'archer' ? 0.1 : 1.65);

        if (this.archetype !== 'archer' && this.stateTimer > 0.1) {
          const isBoss = this.archetype === 'boss';
          const spec: AttackSpec = {
            id: this.currentAttackId,
            attacker: this,
            offsetX: isBoss ? 68 : 44,
            halfWidth: isBoss ? 56 : 34,
            depthTolerance: isBoss ? 38 : 26,
            minZ: 0,
            maxZ: isBoss ? 120 : 85,
            damage: isBoss ? 22 : 14,
            knockbackX: isBoss ? 240 : 160,
            launchZ: 0,
            hitstun: 0.25,
            hitstop: 0.04,
            shakeIntensity: isBoss ? 0.007 : 0.004,
            critChance: 0.05,
            color: 0xf97316,
          };
          combat.resolveAttack(spec, [player], false);
        }

        if (this.stateTimer <= 0) {
          this.state = 'idle';
          this.attackCooldown =
            this.archetype === 'archer'
              ? Phaser.Math.FloatBetween(1.6, 2.3)
              : Phaser.Math.FloatBetween(1.1, 1.7);
          this.rig.setRotation(0);
        }
        return;
      }

      case 'idle':
      case 'chase': {
        const dx = player.x - this.x;
        const dy = player.y - this.y;
        const distX = Math.abs(dx);
        const distY = Math.abs(dy);

        this.facing = dx >= 0 ? 1 : -1;

        // Boss special patterns (with Super-Armor & Red Ground Telegraph)
        if (this.archetype === 'boss' && this.bossSpecialCooldown <= 0) {
          if (distX < 170 && distY < 70) {
            this.startBossSlam();
            return;
          }
          if (distX >= 140 && distX < 460 && distY < 58) {
            this.startBossCharge();
            return;
          }
        }

        // Archer AI: maintain mid-range distance and line up Y to fire arrows
        if (this.archetype === 'archer') {
          if (distX >= 160 && distX <= 420 && distY < 32 && this.attackCooldown <= 0) {
            this.state = 'windup';
            this.stateTimer = 0.48;
            this.telegraphMark.setVisible(true);
            this.vx = 0;
            this.vy = 0;
            return;
          }

          let moveX = 0;
          if (distX < 180) moveX = -Math.sign(dx || 1);
          else if (distX > 340) moveX = Math.sign(dx);
          const moveY = distY > 18 ? Math.sign(dy) : 0;

          this.state = moveX !== 0 || moveY !== 0 ? 'chase' : 'idle';
          this.vx = Phaser.Math.Linear(this.vx, moveX * 115, Math.min(1, 8 * dt));
          this.vy = Phaser.Math.Linear(this.vy, moveY * 95, Math.min(1, 8 * dt));
        } else {
          // Melee AI (Goblin / Boss)
          const attackRangeX = this.archetype === 'boss' ? 105 : 74;
          const attackRangeY = this.archetype === 'boss' ? 36 : 26;

          if (distX < attackRangeX && distY < attackRangeY && this.attackCooldown <= 0) {
            this.state = 'windup';
            this.stateTimer = this.archetype === 'boss' ? 0.5 : 0.42;
            this.telegraphMark.setVisible(true);
            this.vx = 0;
            this.vy = 0;
            return;
          }

          const desiredStopX = this.archetype === 'boss' ? 88 : 62;
          if (distX > desiredStopX || distY > 18) {
            this.state = 'chase';
            const moveX = distX > desiredStopX ? Math.sign(dx) : 0;
            const moveY = distY > 14 ? Math.sign(dy) : 0;
            const speedX = this.archetype === 'boss' ? 112 : 128;
            const speedY = this.archetype === 'boss' ? 80 : 92;
            this.vx = Phaser.Math.Linear(this.vx, moveX * speedX, Math.min(1, 8 * dt));
            this.vy = Phaser.Math.Linear(this.vy, moveY * speedY, Math.min(1, 8 * dt));
          } else {
            this.state = 'idle';
            this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
            this.vy = Phaser.Math.Linear(this.vy, 0, Math.min(1, 10 * dt));
          }
        }

        this.updatePhysics(dt, bounds);

        const moving = Math.hypot(this.vx, this.vy) > 12;
        const cycle = this.animTime * (this.archetype === 'boss' ? 7 : 9);
        this.rig.setScale(this.facing, 1);
        this.rig.setRotation(moving ? 0.08 * this.facing : 0);
        this.rig.setPosition(
          0,
          moving ? -Math.abs(Math.sin(cycle)) * 4 : Math.sin(this.animTime * 3.5) * 2,
        );
        this.backLeg.setRotation(moving ? Math.sin(cycle) * 0.5 : 0);
        this.frontLeg.setRotation(moving ? -Math.sin(cycle) * 0.5 : 0);
        this.weaponArm.setRotation(moving ? 0.25 + Math.sin(cycle) * 0.15 : 0.15);
      }
    }
  }

  private startBossCharge(): void {
    this.state = 'bossChargeWindup';
    this.stateTimer = 0.72;
    this.superArmor = true;
    this.telegraphMark.setVisible(true);
    this.clearTelegraph();

    const laneWidth = 360;
    this.telegraphShape = this.scene.add
      .rectangle(
        this.x + this.facing * (laneWidth / 2),
        this.y,
        laneWidth,
        74,
        0xff1e42,
        0.28,
      )
      .setStrokeStyle(3, 0xff4d6d, 0.9)
      .setDepth(this.y - 2);
  }

  private startBossSlam(): void {
    this.state = 'bossSlamWindup';
    this.stateTimer = 0.85;
    this.superArmor = true;
    this.telegraphMark.setVisible(true);
    this.clearTelegraph();

    this.telegraphShape = this.scene.add
      .ellipse(this.x + 10, this.y, 330, 140, 0xff1e42, 0.26)
      .setStrokeStyle(4, 0xfbbf24, 0.92)
      .setDepth(this.y - 2);
  }

  private spawnBossShockwave(): void {
    const wave = this.scene.add
      .ellipse(this.x + 10, this.y, 120, 48, 0xf97316, 0.4)
      .setStrokeStyle(6, 0xfef08a, 0.95)
      .setDepth(this.y + 4);

    this.scene.tweens.add({
      targets: wave,
      scaleX: 2.9,
      scaleY: 2.8,
      alpha: 0,
      duration: 360,
      ease: 'Cubic.easeOut',
      onComplete: () => wave.destroy(),
    });
  }

  protected override onLand(impactSpeed: number): void {
    if (this.state === 'airborne') {
      if (this.bounceCount === 0 && impactSpeed > 320) {
        this.bounceCount += 1;
        this.vz = impactSpeed * 0.34;
        this.vx *= 0.65;
        this.spawnImpactDust();
      } else {
        this.state = 'down';
        this.stateTimer = this.archetype === 'boss' ? 0.45 : 0.65;
        this.spawnImpactDust();
      }
    } else if (this.state === 'dead' && impactSpeed > 240) {
      this.spawnImpactDust();
    }
  }

  private spawnImpactDust(): void {
    for (let i = 0; i < 5; i++) {
      const puff = this.scene.add.circle(
        this.x + Phaser.Math.Between(-18, 18),
        this.y + Phaser.Math.Between(-4, 4),
        Phaser.Math.Between(3, 6),
        0xc4a4b0,
        0.55,
      );
      puff.setDepth(this.y - 0.5);
      this.scene.tweens.add({
        targets: puff,
        x: puff.x + Phaser.Math.Between(-24, 24),
        y: puff.y - Phaser.Math.Between(6, 16),
        alpha: 0,
        scale: 1.6,
        duration: 240,
        onComplete: () => puff.destroy(),
      });
    }
  }

  public override destroy(): void {
    this.clearTelegraph();
    super.destroy();
  }
}
