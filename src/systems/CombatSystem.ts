import Phaser from 'phaser';
import { Actor } from '../entities/Actor';
import { soundManager } from './SoundManager';

export interface AttackSpec {
  id: number;
  attacker: Actor;
  /** Center X offset in front of attacker (multiplied by attacker.facing) */
  offsetX: number;
  halfWidth: number;
  depthTolerance: number;
  minZ: number;
  maxZ: number;
  damage: number;
  knockbackX: number;
  launchZ: number;
  hitstun: number;
  hitstop: number;
  shakeIntensity: number;
  critChance: number;
  color: number;
}

export interface CombatTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly hurtRadiusX: number;
  readonly hurtHeightZ: number;
  isHittable(): boolean;
  takeHit(hit: ResolvedHit): void;
}

export interface ResolvedHit {
  damage: number;
  isCrit: boolean;
  dirX: 1 | -1;
  knockbackX: number;
  launchZ: number;
  hitstun: number;
}

export type ComboRank = 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';

/**
 * 2.5D 전투 판정, 히트스톱(역경직), 카메라 쉐이크, 타격 이펙트, 콤보 카운터 관리
 */
export class CombatSystem {
  private readonly scene: Phaser.Scene;
  private hitstopRemaining = 0;

  public comboCount = 0;
  public maxCombo = 0;
  private comboTimer = 0;
  private readonly comboTimeout = 2.6;

  private attackIdSeq = 1;
  private readonly hitRegistry = new Map<number, Set<CombatTarget>>();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public nextAttackId(): number {
    this.attackIdSeq += 1;
    // Keep registry small
    if (this.hitRegistry.size > 40) {
      this.hitRegistry.clear();
    }
    return this.attackIdSeq;
  }

  /**
   * Returns true if the combat world is currently frozen in hitstop
   */
  public update(dt: number): boolean {
    if (this.comboCount > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
        this.comboTimer = 0;
      }
    }

    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      return true;
    }
    return false;
  }

  public getComboRank(): ComboRank {
    if (this.comboCount >= 25) return 'SSS';
    if (this.comboCount >= 18) return 'SS';
    if (this.comboCount >= 12) return 'S';
    if (this.comboCount >= 8) return 'A';
    if (this.comboCount >= 5) return 'B';
    if (this.comboCount >= 3) return 'C';
    return 'D';
  }

  public resolveAttack(
    spec: AttackSpec,
    targets: CombatTarget[],
    countsForCombo: boolean,
  ): number {
    let alreadyHit = this.hitRegistry.get(spec.id);
    if (!alreadyHit) {
      alreadyHit = new Set<CombatTarget>();
      this.hitRegistry.set(spec.id, alreadyHit);
    }

    const boxCenterX = spec.attacker.x + spec.offsetX * spec.attacker.facing;
    let hitsLanded = 0;

    for (const target of targets) {
      if (alreadyHit.has(target) || !target.isHittable()) {
        continue;
      }

      const dx = Math.abs(target.x - boxCenterX);
      const dy = Math.abs(target.y - spec.attacker.y);
      const targetMinZ = target.z;
      const targetMaxZ = target.z + target.hurtHeightZ;
      const zOverlap = targetMaxZ >= spec.minZ && targetMinZ <= spec.maxZ;

      if (
        dx <= spec.halfWidth + target.hurtRadiusX &&
        dy <= spec.depthTolerance &&
        zOverlap
      ) {
        alreadyHit.add(target);
        hitsLanded += 1;

        const isCrit = Math.random() < spec.critChance;
        const variance = Phaser.Math.FloatBetween(0.92, 1.08);
        const damage = Math.max(
          1,
          Math.round(spec.damage * variance * (isCrit ? 1.55 : 1)),
        );

        const dirX: 1 | -1 =
          target.x >= spec.attacker.x ? 1 : -1;

        target.takeHit({
          damage,
          isCrit,
          dirX,
          knockbackX: spec.knockbackX,
          launchZ: spec.launchZ,
          hitstun: spec.hitstun,
        });

        const impactX = Phaser.Math.Linear(spec.attacker.x, target.x, 0.72);
        const impactY = target.y - target.z - 48;

        this.spawnHitSparks(impactX, impactY, target.y + 40, isCrit ? 0xfbbf24 : spec.color, isCrit);
        this.spawnDamageNumber(target.x, target.y - target.z - 86, damage, isCrit);
        soundManager.playHit(isCrit);

        if (countsForCombo) {
          this.comboCount += 1;
          this.maxCombo = Math.max(this.maxCombo, this.comboCount);
          this.comboTimer = this.comboTimeout;
        }
      }
    }

    if (hitsLanded > 0) {
      this.hitstopRemaining = Math.max(this.hitstopRemaining, spec.hitstop);
      if (spec.shakeIntensity > 0) {
        this.scene.cameras.main.shake(95, spec.shakeIntensity);
      }
    }

    return hitsLanded;
  }

  private spawnHitSparks(
    x: number,
    y: number,
    depth: number,
    color: number,
    isCrit: boolean,
  ): void {
    // Crisp impact flash ring
    const ring = this.scene.add
      .circle(x, y, isCrit ? 18 : 12, color, 0.45)
      .setStrokeStyle(3, 0xffffff, 0.95)
      .setDepth(depth);

    this.scene.tweens.add({
      targets: ring,
      scale: isCrit ? 2.6 : 1.9,
      alpha: 0,
      duration: 150,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });

    // Cross slash flash
    const slash = this.scene.add.graphics().setPosition(x, y).setDepth(depth + 1);
    slash.lineStyle(isCrit ? 5 : 3, 0xffffff, 0.95);
    const len = isCrit ? 34 : 24;
    slash.lineBetween(-len, -len * 0.5, len, len * 0.5);
    slash.lineStyle(isCrit ? 3 : 2, color, 0.9);
    slash.lineBetween(-len * 0.5, len * 0.7, len * 0.5, -len * 0.7);
    slash.setRotation(Phaser.Math.FloatBetween(-0.4, 0.4));

    this.scene.tweens.add({
      targets: slash,
      scale: 1.45,
      alpha: 0,
      duration: 130,
      ease: 'Quad.easeOut',
      onComplete: () => slash.destroy(),
    });

    // Flying sparks
    const count = isCrit ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const speed = Phaser.Math.FloatBetween(45, isCrit ? 140 : 95);
      const spark = this.scene.add
        .rectangle(x, y, isCrit ? 10 : 7, 3, i % 2 === 0 ? 0xffffff : color, 1)
        .setRotation(angle)
        .setDepth(depth + 1);

      this.scene.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * speed,
        y: y + Math.sin(angle) * speed,
        alpha: 0,
        scaleX: 0.2,
        duration: Phaser.Math.Between(140, 240),
        ease: 'Quad.easeOut',
        onComplete: () => spark.destroy(),
      });
    }
  }

  private spawnDamageNumber(x: number, y: number, damage: number, isCrit: boolean): void {
    const label = isCrit ? `${damage}!` : `${damage}`;
    const txt = this.scene.add
      .text(x + Phaser.Math.Between(-14, 14), y, label, {
        fontSize: isCrit ? '28px' : '21px',
        fontStyle: 'bold',
        color: isCrit ? '#fbbf24' : '#ffffff',
        stroke: isCrit ? '#7f1d1d' : '#1e0b16',
        strokeThickness: isCrit ? 5 : 4,
      })
      .setOrigin(0.5)
      .setDepth(1500);

    if (isCrit) {
      txt.setScale(1.35);
    }

    this.scene.tweens.add({
      targets: txt,
      y: y - (isCrit ? 58 : 42),
      scale: isCrit ? 1.05 : 0.95,
      alpha: 0,
      duration: isCrit ? 620 : 480,
      ease: 'Cubic.easeOut',
      onComplete: () => txt.destroy(),
    });
  }
}
