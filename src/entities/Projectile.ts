import Phaser from 'phaser';
import { Actor } from './Actor';
import { FLOOR_MAX_Y, FLOOR_MIN_Y, GRAVITY } from '../config/gameConfig';
import { CombatSystem, CombatTarget } from '../systems/CombatSystem';
import { soundManager } from '../systems/SoundManager';

export type ProjectileOwner = 'player' | 'enemy';
export type ProjectileKind = 'wave' | 'arrow' | 'bullet' | 'dagger' | 'grenade';

export interface ProjectileConfig {
  x: number;
  y: number;
  z: number;
  facing: 1 | -1;
  speed: number;
  vy?: number;
  vz?: number;
  lifetime: number;
  damage: number;
  knockbackX: number;
  launchZ: number;
  piercing: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  critChance?: number;
  color?: number;
}

/**
 * 2.5D 투사체 (슬래시 웨이브 / 고블린 화살 / 거너 탄환 / 어쌔신 표창 / 거너 폭발 수류탄)
 */
export class Projectile extends Actor {
  public readonly owner: ProjectileOwner;
  public alive = true;

  private readonly piercing: boolean;
  private readonly damage: number;
  private readonly knockbackX: number;
  private readonly launchZ: number;
  private readonly kind: ProjectileKind;
  private readonly critChance: number;
  private readonly color: number;
  private readonly attackId: number;
  private lifetime: number;
  private spinGraphic: Phaser.GameObjects.Graphics | null = null;

  constructor(
    scene: Phaser.Scene,
    combat: CombatSystem,
    cfg: ProjectileConfig,
  ) {
    super(scene, cfg.x, cfg.y);
    this.z = cfg.z;
    this.facing = cfg.facing;
    this.vx = cfg.facing * cfg.speed;
    this.vy = cfg.vy ?? 0;
    this.vz = cfg.vz ?? 0;
    this.lifetime = cfg.lifetime;
    this.damage = cfg.damage;
    this.knockbackX = cfg.knockbackX;
    this.launchZ = cfg.launchZ;
    this.piercing = cfg.piercing;
    this.owner = cfg.owner;
    this.kind = cfg.kind;
    this.critChance = cfg.critChance ?? (cfg.owner === 'player' ? 0.22 : 0.05);
    this.color =
      cfg.color ??
      (cfg.kind === 'bullet'
        ? 0x38bdf8
        : cfg.kind === 'dagger'
          ? 0xc084fc
          : cfg.kind === 'grenade'
            ? 0xf97316
            : cfg.kind === 'wave'
              ? 0xf43f5e
              : 0xf97316);
    this.attackId = combat.nextAttackId();

    this.shadowBaseWidth = cfg.kind === 'wave' ? 48 : 22;
    this.shadowBaseHeight = cfg.kind === 'wave' ? 14 : 8;

    const g = scene.add.graphics();
    if (cfg.kind === 'wave') {
      g.lineStyle(18, this.color, 0.72);
      g.beginPath();
      g.arc(-10, -48, 56, Phaser.Math.DegToRad(-78), Phaser.Math.DegToRad(78), false);
      g.strokePath();

      g.lineStyle(7, 0xffffff, 0.96);
      g.beginPath();
      g.arc(-8, -48, 52, Phaser.Math.DegToRad(-70), Phaser.Math.DegToRad(70), false);
      g.strokePath();
    } else if (cfg.kind === 'bullet') {
      g.fillStyle(this.color, 0.45);
      g.fillRoundedRect(-26, -6, 36, 12, 6);
      g.fillStyle(0xffffff, 0.98);
      g.fillRoundedRect(-8, -3, 22, 6, 3);
    } else if (cfg.kind === 'dagger') {
      // Glowing violet shadow kunai/dagger
      g.fillStyle(this.color, 0.45);
      g.fillTriangle(-24, -6, 22, 0, -24, 6);
      g.fillStyle(0xffffff, 0.95);
      g.fillTriangle(-8, -3, 20, 0, -8, 3);
      g.fillStyle(0x581c87, 1);
      g.fillRect(-18, -2, 10, 4);
    } else if (cfg.kind === 'grenade') {
      // Plasma cluster grenade
      g.fillStyle(0x1e293b, 1);
      g.fillCircle(0, 0, 9);
      g.lineStyle(2.5, this.color, 1);
      g.strokeCircle(0, 0, 9);
      g.fillStyle(0xfef08a, 1);
      g.fillCircle(0, 0, 3.5);
      this.spinGraphic = g;
    } else {
      g.fillStyle(0x92400e, 1);
      g.fillRect(-16, -2, 26, 4);
      g.fillStyle(0xe2e8f0, 1);
      g.fillTriangle(10, -6, 22, 0, 10, 6);
      g.fillStyle(0xf97316, 1);
      g.fillTriangle(-16, -5, -10, 0, -16, 5);
    }

    this.visual.add(g);
    this.visual.setScale(this.facing, 1);
    this.syncVisuals();
  }

  public update(dt: number, combat: CombatSystem, targets: CombatTarget[]): number {
    if (!this.alive) return 0;

    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return 0;
    }

    this.x += this.vx * dt;
    this.y = Phaser.Math.Clamp(this.y + this.vy * dt, FLOOR_MIN_Y - 12, FLOOR_MAX_Y + 12);

    // Parabolic grenade physics -> explodes on landing!
    if (this.kind === 'grenade') {
      this.z += this.vz * dt;
      this.vz -= GRAVITY * 0.85 * dt;
      if (this.spinGraphic) {
        this.spinGraphic.rotation += 12 * dt;
      }
      this.syncVisuals();

      if (this.z <= 0) {
        this.z = 0;
        this.alive = false;
        return this.explodeGrenade(combat, targets);
      }
      return 0;
    }

    this.syncVisuals();

    const hits = combat.resolveAttack(
      {
        id: this.attackId,
        attacker: this,
        offsetX: 0,
        halfWidth: this.kind === 'wave' ? 42 : this.kind === 'bullet' || this.kind === 'dagger' ? 24 : 18,
        depthTolerance: this.kind === 'wave' ? 42 : this.kind === 'bullet' || this.kind === 'dagger' ? 30 : 24,
        minZ: this.z - 28,
        maxZ: this.z + (this.kind === 'wave' ? 120 : 60),
        damage: this.damage,
        knockbackX: this.knockbackX,
        launchZ: this.launchZ,
        hitstun: this.kind === 'wave' ? 0.34 : 0.24,
        hitstop: this.kind === 'wave' ? 0.04 : 0.018,
        shakeIntensity: this.kind === 'wave' ? 0.004 : 0.002,
        critChance: this.critChance,
        color: this.color,
      },
      targets,
      this.owner === 'player',
    );

    if (hits > 0 && !this.piercing) {
      this.alive = false;
    }
    return hits;
  }

  private explodeGrenade(combat: CombatSystem, targets: CombatTarget[]): number {
    soundManager.playSkill('meteor');
    this.scene.cameras.main.shake(120, 0.007);

    // Fiery explosion ring + flash sphere
    const ring = this.scene.add
      .ellipse(this.x, this.y, 70, 28, this.color, 0.45)
      .setStrokeStyle(5, 0xfef08a, 0.95)
      .setDepth(this.y + 8);

    this.scene.tweens.add({
      targets: ring,
      scaleX: 2.6,
      scaleY: 2.4,
      alpha: 0,
      duration: 280,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });

    const core = this.scene.add
      .circle(this.x, this.y - 24, 34, 0xfef08a, 0.85)
      .setDepth(this.y + 10);

    this.scene.tweens.add({
      targets: core,
      scale: 2.1,
      alpha: 0,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => core.destroy(),
    });

    return combat.resolveAttack(
      {
        id: this.attackId,
        attacker: this,
        offsetX: 0,
        halfWidth: 105,
        depthTolerance: 58,
        minZ: 0,
        maxZ: 140,
        damage: this.damage,
        knockbackX: this.knockbackX,
        launchZ: this.launchZ,
        hitstun: 0.38,
        hitstop: 0.04,
        shakeIntensity: 0.006,
        critChance: this.critChance,
        color: this.color,
      },
      targets,
      this.owner === 'player',
    );
  }
}
