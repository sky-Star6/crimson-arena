import Phaser from 'phaser';
import { Actor } from './Actor';
import { CombatSystem, CombatTarget } from '../systems/CombatSystem';

export type ProjectileOwner = 'player' | 'enemy';

export interface ProjectileConfig {
  x: number;
  y: number;
  z: number;
  facing: 1 | -1;
  speed: number;
  lifetime: number;
  damage: number;
  knockbackX: number;
  launchZ: number;
  piercing: boolean;
  owner: ProjectileOwner;
  kind: 'wave' | 'arrow' | 'bullet';
  critChance?: number;
  color?: number;
}

/**
 * 2.5D 투사체 (슬래시 웨이브 / 고블린 화살 / 거너 에너지 탄환)
 */
export class Projectile extends Actor {
  public readonly owner: ProjectileOwner;
  public alive = true;

  private readonly piercing: boolean;
  private readonly damage: number;
  private readonly knockbackX: number;
  private readonly launchZ: number;
  private readonly kind: 'wave' | 'arrow' | 'bullet';
  private readonly critChance: number;
  private readonly color: number;
  private readonly attackId: number;
  private lifetime: number;

  constructor(
    scene: Phaser.Scene,
    combat: CombatSystem,
    cfg: ProjectileConfig,
  ) {
    super(scene, cfg.x, cfg.y);
    this.z = cfg.z;
    this.facing = cfg.facing;
    this.vx = cfg.facing * cfg.speed;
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
      (cfg.kind === 'bullet' ? 0x38bdf8 : cfg.kind === 'wave' ? 0xf43f5e : 0xf97316);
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
      // High-velocity plasma/crimson bullet with glowing tail
      g.fillStyle(this.color, 0.45);
      g.fillRoundedRect(-26, -6, 36, 12, 6);
      g.fillStyle(0xffffff, 0.98);
      g.fillRoundedRect(-8, -3, 22, 6, 3);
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
    this.syncVisuals();

    const hits = combat.resolveAttack(
      {
        id: this.attackId,
        attacker: this,
        offsetX: 0,
        halfWidth: this.kind === 'wave' ? 42 : this.kind === 'bullet' ? 24 : 18,
        depthTolerance: this.kind === 'wave' ? 42 : this.kind === 'bullet' ? 32 : 24,
        minZ: this.z - 28,
        maxZ: this.z + (this.kind === 'wave' ? 120 : 60),
        damage: this.damage,
        knockbackX: this.knockbackX,
        launchZ: this.launchZ,
        hitstun: this.kind === 'wave' ? 0.34 : 0.24,
        hitstop: this.kind === 'wave' ? 0.04 : 0.02,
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
}
