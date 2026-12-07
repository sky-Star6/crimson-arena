import Phaser from 'phaser';
import { PLAYER_CONFIG, SKILLS } from '../config/gameConfig';
import { Actor, WorldBounds } from './Actor';
import { InputManager, SkillSlot } from '../systems/InputManager';
import {
  AttackSpec,
  CombatSystem,
  CombatTarget,
  ResolvedHit,
} from '../systems/CombatSystem';
import { ProjectileConfig } from './Projectile';
import { soundManager } from '../systems/SoundManager';

export type PlayerState =
  | 'idle'
  | 'walk'
  | 'dash'
  | 'jump'
  | 'fall'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'uppercut'
  | 'jumpAttack'
  | 'skillWave'
  | 'skillSpin'
  | 'skillMeteor'
  | 'hurt'
  | 'dead';

interface AttackFrameData {
  duration: number;
  activeStart: number;
  activeEnd: number;
  lungeX: number;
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
  slashStyle: 'slash1' | 'slash2' | 'slash3' | 'uppercut' | 'air';
}

const ATTACK_DATA: Record<
  'attack1' | 'attack2' | 'attack3' | 'uppercut' | 'jumpAttack',
  AttackFrameData
> = {
  attack1: {
    duration: 0.24,
    activeStart: 0.05,
    activeEnd: 0.14,
    lungeX: 150,
    offsetX: 68,
    halfWidth: 64,
    depthTolerance: 42,
    minZ: 0,
    maxZ: 115,
    damage: 24,
    knockbackX: 115,
    launchZ: 0,
    hitstun: 0.28,
    hitstop: 0.042,
    shakeIntensity: 0.0025,
    critChance: 0.15,
    color: 0xff3b5c,
    slashStyle: 'slash1',
  },
  attack2: {
    duration: 0.26,
    activeStart: 0.06,
    activeEnd: 0.16,
    lungeX: 175,
    offsetX: 74,
    halfWidth: 70,
    depthTolerance: 44,
    minZ: 0,
    maxZ: 125,
    damage: 32,
    knockbackX: 135,
    launchZ: 0,
    hitstun: 0.32,
    hitstop: 0.048,
    shakeIntensity: 0.0035,
    critChance: 0.18,
    color: 0xff2a55,
    slashStyle: 'slash2',
  },
  attack3: {
    duration: 0.36,
    activeStart: 0.09,
    activeEnd: 0.2,
    lungeX: 250,
    offsetX: 86,
    halfWidth: 82,
    depthTolerance: 50,
    minZ: 0,
    maxZ: 140,
    damage: 54,
    knockbackX: 340,
    launchZ: 270,
    hitstun: 0.45,
    hitstop: 0.075,
    shakeIntensity: 0.007,
    critChance: 0.28,
    color: 0xf43f5e,
    slashStyle: 'slash3',
  },
  uppercut: {
    duration: 0.34,
    activeStart: 0.06,
    activeEnd: 0.18,
    lungeX: 170,
    offsetX: 62,
    halfWidth: 56,
    depthTolerance: 40,
    minZ: 0,
    maxZ: 155,
    damage: 38,
    knockbackX: 120,
    launchZ: 670,
    hitstun: 0.42,
    hitstop: 0.065,
    shakeIntensity: 0.006,
    critChance: 0.22,
    color: 0xfbbf24,
    slashStyle: 'uppercut',
  },
  jumpAttack: {
    duration: 0.26,
    activeStart: 0.04,
    activeEnd: 0.17,
    lungeX: 60,
    offsetX: 68,
    halfWidth: 68,
    depthTolerance: 44,
    minZ: -20,
    maxZ: 130,
    damage: 34,
    knockbackX: 155,
    launchZ: 340,
    hitstun: 0.34,
    hitstop: 0.05,
    shakeIntensity: 0.004,
    critChance: 0.2,
    color: 0xff4d6d,
    slashStyle: 'air',
  },
};

export interface PlayerSkillCallbacks {
  spawnProjectile: (cfg: ProjectileConfig) => void;
  pullNearbyEnemies: (x: number, y: number, radius: number, strength: number, dt: number) => void;
}

/**
 * 크림슨 아레나 플레이어블 검사 캐릭터 (Phase 3: 액티브 스킬 3종, MP/쿨타임, 사망 처리)
 */
export class Player extends Actor implements CombatTarget {
  public state: PlayerState = 'idle';

  public hp = 240;
  public readonly maxHp = 240;
  public mp = 100;
  public readonly maxMp = 100;
  public hitsTaken = 0;

  public readonly cooldowns: Record<SkillSlot, number> = {
    wave: 0,
    spin: 0,
    meteor: 0,
  };

  public readonly hurtRadiusX = 24;
  public readonly hurtHeightZ = 92;

  private readonly rig: Phaser.GameObjects.Container;
  private readonly cape: Phaser.GameObjects.Graphics;
  private readonly backLeg: Phaser.GameObjects.Container;
  private readonly frontLeg: Phaser.GameObjects.Container;
  private readonly torso: Phaser.GameObjects.Container;
  private readonly head: Phaser.GameObjects.Container;
  private readonly swordArm: Phaser.GameObjects.Container;

  private animTime = 0;
  private squashX = 1;
  private squashY = 1;
  private afterimageTimer = 0;
  private dustTimer = 0;
  private airDashMomentum = false;

  // Combat & skill state
  private attackElapsed = 0;
  private currentAttackId = 0;
  private slashSpawned = false;
  private bufferedAttack = false;
  private bufferedUppercut = false;
  private usedJumpAttack = false;

  private spinTickTimer = 0;
  private meteorSlammed = false;

  private hurtTimer = 0;
  private invulnTimer = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);

    this.rig = scene.add.container(0, 0);
    this.visual.add(this.rig);

    this.cape = scene.add.graphics();
    this.drawCape(0);
    this.rig.add(this.cape);

    this.backLeg = this.createLeg(0x251a24, 0x160f16);
    this.backLeg.setPosition(-6, -34);
    this.rig.add(this.backLeg);

    this.frontLeg = this.createLeg(0x362735, 0x1e151f);
    this.frontLeg.setPosition(6, -34);
    this.rig.add(this.frontLeg);

    this.torso = this.createTorso();
    this.torso.setPosition(0, -56);
    this.rig.add(this.torso);

    this.head = this.createHead();
    this.head.setPosition(0, -84);
    this.rig.add(this.head);

    this.swordArm = this.createSwordArm();
    this.swordArm.setPosition(4, -62);
    this.rig.add(this.swordArm);

    this.syncVisuals();
  }

  private createLeg(thighColor: number, bootColor: number): Phaser.GameObjects.Container {
    const leg = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    g.fillStyle(thighColor, 1);
    g.fillRoundedRect(-5, 0, 10, 18, 4);
    g.fillStyle(bootColor, 1);
    g.fillRoundedRect(-6, 15, 13, 19, 4);
    g.fillStyle(0x6e596c, 1);
    g.fillRect(-4, 15, 9, 4);
    leg.add(g);
    return leg;
  }

  private createTorso(): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    g.fillStyle(0x2f2533, 1);
    g.fillRoundedRect(-14, -18, 28, 36, 7);
    g.fillStyle(0x4b3d52, 1);
    g.fillRoundedRect(-10, -14, 20, 14, 4);
    g.fillStyle(0xb91c3a, 1);
    g.fillRoundedRect(-14, -19, 28, 7, 3);
    g.fillRect(-14, 10, 28, 6);
    g.fillStyle(0xe5b85c, 1);
    g.fillRect(-4, 10, 8, 6);
    g.fillStyle(0x46384d, 1);
    g.fillCircle(-12, -13, 7);
    g.fillCircle(12, -13, 7);
    c.add(g);
    return c;
  }

  private createHead(): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    g.fillStyle(0x1b141f, 1);
    g.fillCircle(0, 0, 14);
    g.fillTriangle(-12, -8, -22, -2, -11, 5);
    g.fillTriangle(-10, -12, -18, -12, -8, -4);
    g.fillStyle(0xe8cbb8, 1);
    g.fillRoundedRect(-5, -7, 15, 15, 5);
    g.fillStyle(0x1b141f, 1);
    g.fillRoundedRect(-11, -14, 22, 9, 4);
    g.fillStyle(0xff2e55, 1);
    g.fillRect(4, -2, 4, 3);
    c.add(g);
    return c;
  }

  private createSwordArm(): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    g.fillStyle(0x3a2d40, 1);
    g.fillRoundedRect(-4, -4, 18, 9, 4);
    g.fillStyle(0x5b4a63, 1);
    g.fillRoundedRect(10, -5, 8, 10, 3);

    g.fillStyle(0x2a1f24, 1);
    g.fillRect(14, -10, 4, 20);
    g.fillStyle(0xd9a84e, 1);
    g.fillRoundedRect(12, -13, 10, 5, 2);

    g.fillStyle(0xcbd5e1, 1);
    g.beginPath();
    g.moveTo(15, -13);
    g.lineTo(24, -13);
    g.lineTo(25, -62);
    g.lineTo(19, -74);
    g.lineTo(14, -62);
    g.closePath();
    g.fillPath();

    g.fillStyle(0xff2a55, 0.9);
    g.fillRect(18, -58, 3, 42);

    c.add(g);
    return c;
  }

  private drawCape(flutter: number): void {
    this.cape.clear();
    this.cape.fillStyle(0x8f1530, 0.95);
    this.cape.beginPath();
    this.cape.moveTo(-8, -72);
    this.cape.lineTo(6, -72);
    this.cape.lineTo(-10 - flutter * 18, -16 - Math.abs(flutter) * 6);
    this.cape.lineTo(-26 - flutter * 24, -22 - Math.abs(flutter) * 10);
    this.cape.closePath();
    this.cape.fillPath();

    this.cape.fillStyle(0x5e0c20, 0.9);
    this.cape.fillTriangle(
      -8,
      -70,
      -10 - flutter * 18,
      -16 - Math.abs(flutter) * 6,
      -18 - flutter * 20,
      -20 - Math.abs(flutter) * 8,
    );
  }

  public isDead(): boolean {
    return this.state === 'dead';
  }

  public isHittable(): boolean {
    // Super-armor / invincible during Meteor Slam leap
    if (this.state === 'skillMeteor' || this.state === 'dead') {
      return false;
    }
    return this.invulnTimer <= 0 && this.hp > 0;
  }

  public takeHit(hit: ResolvedHit): void {
    this.hp = Math.max(0, this.hp - hit.damage);
    this.hitsTaken += 1;
    this.invulnTimer = 0.75;
    this.vx = hit.dirX * hit.knockbackX;
    this.vy = 0;
    soundManager.playPlayerHurt();

    if (this.hp <= 0) {
      this.state = 'dead';
      this.vz = Math.max(hit.launchZ, 320);
      return;
    }

    // Spin Slash has super-armor (takes damage without losing spin)
    if (this.state === 'skillSpin') {
      return;
    }

    this.state = 'hurt';
    this.hurtTimer = Math.min(0.28, hit.hitstun);
    if (hit.launchZ > 0) {
      this.vz = hit.launchZ;
    }
    this.squashX = 0.85;
    this.squashY = 1.15;
  }

  private isBasicAttackState(
    s: PlayerState,
  ): s is 'attack1' | 'attack2' | 'attack3' | 'uppercut' | 'jumpAttack' {
    return (
      s === 'attack1' ||
      s === 'attack2' ||
      s === 'attack3' ||
      s === 'uppercut' ||
      s === 'jumpAttack'
    );
  }

  private canCastSkill(slot: SkillSlot): boolean {
    const meta = SKILLS[slot];
    return this.cooldowns[slot] <= 0 && this.mp >= meta.mpCost;
  }

  private tryStartSkill(
    slot: SkillSlot,
    moveX: number,
  ): boolean {
    if (!this.canCastSkill(slot)) {
      return false;
    }

    const meta = SKILLS[slot];
    this.mp = Math.max(0, this.mp - meta.mpCost);
    this.cooldowns[slot] = meta.cooldown;

    if (moveX > 0.1) this.facing = 1;
    else if (moveX < -0.1) this.facing = -1;

    this.attackElapsed = 0;
    this.slashSpawned = false;
    this.bufferedAttack = false;
    this.bufferedUppercut = false;

    if (slot === 'wave') {
      this.state = 'skillWave';
      this.vx = this.facing * 90;
      this.vy = 0;
      soundManager.playSkill('wave');
    } else if (slot === 'spin') {
      this.state = 'skillSpin';
      this.spinTickTimer = 0;
      this.vx = this.facing * 120;
      this.vy = 0;
      soundManager.playSkill('spin');
    } else {
      this.state = 'skillMeteor';
      this.meteorSlammed = false;
      this.vz = 860;
      this.vx = this.facing * 240;
      this.vy = 0;
      soundManager.playJump();
      this.spawnDust(this.x, this.y, 10);
    }
    return true;
  }

  private startAttack(
    kind: 'attack1' | 'attack2' | 'attack3' | 'uppercut' | 'jumpAttack',
    combat: CombatSystem,
    moveX: number,
  ): void {
    if (moveX > 0.1) this.facing = 1;
    else if (moveX < -0.1) this.facing = -1;

    this.state = kind;
    this.attackElapsed = 0;
    this.currentAttackId = combat.nextAttackId();
    this.slashSpawned = false;
    this.bufferedAttack = false;
    this.bufferedUppercut = false;

    const data = ATTACK_DATA[kind];
    if (kind === 'jumpAttack') {
      this.usedJumpAttack = true;
      this.vx += this.facing * data.lungeX;
    } else {
      this.vx = this.facing * data.lungeX;
      this.vy *= 0.2;
    }

    if (kind === 'uppercut') {
      this.squashX = 0.84;
      this.squashY = 1.2;
      soundManager.playSlash('uppercut');
    } else if (kind === 'jumpAttack') {
      soundManager.playSlash('air');
    } else if (kind === 'attack3') {
      soundManager.playSlash(3);
    } else if (kind === 'attack2') {
      soundManager.playSlash(2);
    } else {
      soundManager.playSlash(1);
    }
  }

  public update(
    dt: number,
    input: InputManager,
    combat: CombatSystem,
    enemies: CombatTarget[],
    bounds: WorldBounds,
    callbacks: PlayerSkillCallbacks,
  ): void {
    // Update cooldowns & MP regen
    this.cooldowns.wave = Math.max(0, this.cooldowns.wave - dt);
    this.cooldowns.spin = Math.max(0, this.cooldowns.spin - dt);
    this.cooldowns.meteor = Math.max(0, this.cooldowns.meteor - dt);

    if (this.state === 'dead') {
      this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 4 * dt));
      this.updatePhysics(dt, bounds);
      this.rig.setAlpha(1);
      this.rig.setRotation(-Math.PI * 0.48 * this.facing);
      this.rig.setPosition(0, -10);
      return;
    }

    this.mp = Math.min(this.maxMp, this.mp + PLAYER_CONFIG.mpRegenPerSec * dt);

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      this.rig.setAlpha(Math.floor(this.invulnTimer * 18) % 2 === 0 ? 0.55 : 1);
    } else {
      this.rig.setAlpha(1);
    }

    const move = input.getMoveVector();
    const attackPressed = input.consumeAttackPressed();
    const uppercutPressed = input.consumeUppercutPressed();
    const jumpPressed = input.consumeJumpPressed();
    const skillPressed = input.consumeSkillPressed();

    // 1. Hurt state
    if (this.state === 'hurt') {
      this.hurtTimer -= dt;
      this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
      this.updatePhysics(dt, bounds);
      if (this.hurtTimer <= 0) {
        this.state = this.isGrounded() ? 'idle' : 'fall';
      }
      this.finishFrame(dt);
      return;
    }

    // 2. Skill 1: Slash Wave (A)
    if (this.state === 'skillWave') {
      this.attackElapsed += dt;
      this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 12 * dt));
      this.updatePhysics(dt, bounds);

      if (!this.slashSpawned && this.attackElapsed >= 0.08) {
        this.slashSpawned = true;
        this.spawnSlashArc('slash3', SKILLS.wave.color);
        callbacks.spawnProjectile({
          x: this.x + this.facing * 52,
          y: this.y,
          z: this.z,
          facing: this.facing,
          speed: 760,
          lifetime: 0.72,
          damage: 62,
          knockbackX: 240,
          launchZ: 180,
          piercing: true,
          owner: 'player',
          kind: 'wave',
        });
      }

      if (this.attackElapsed >= 0.34) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

    // 3. Skill 2: Spin Slash (S)
    if (this.state === 'skillSpin') {
      this.attackElapsed += dt;
      this.vx = Phaser.Math.Linear(this.vx, move.x * 180, Math.min(1, 10 * dt));
      this.vy = Phaser.Math.Linear(this.vy, move.y * 120, Math.min(1, 10 * dt));
      this.updatePhysics(dt, bounds);

      // Pull nearby enemies gently into the vortex
      callbacks.pullNearbyEnemies(this.x, this.y, 175, 220, dt);

      this.spinTickTimer -= dt;
      if (this.spinTickTimer <= 0 && this.attackElapsed < 0.56) {
        this.spinTickTimer = 0.13;
        this.spawnSpinRing();
        soundManager.playSkill('spin');
        combat.resolveAttack(
          {
            id: combat.nextAttackId(),
            attacker: this,
            offsetX: 0,
            halfWidth: 125,
            depthTolerance: 64,
            minZ: 0,
            maxZ: 140,
            damage: 24,
            knockbackX: 40,
            launchZ: this.attackElapsed > 0.4 ? 320 : 120,
            hitstun: 0.3,
            hitstop: 0.025,
            shakeIntensity: 0.004,
            critChance: 0.25,
            color: SKILLS.spin.color,
          },
          enemies,
          true,
        );
      }

      if (this.attackElapsed >= 0.62) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

    // 4. Skill 3: Meteor Slam (D)
    if (this.state === 'skillMeteor') {
      this.attackElapsed += dt;

      // Fast dive once past apex
      if (this.vz < 0 && !this.meteorSlammed) {
        this.vz -= 2800 * dt;
      }

      this.updatePhysics(dt, bounds);

      if (this.isGrounded() && this.attackElapsed > 0.12 && !this.meteorSlammed) {
        this.meteorSlammed = true;
        this.vx = 0;
        this.vy = 0;
        this.squashX = 1.32;
        this.squashY = 0.72;
        this.spawnMeteorShockwave();
        soundManager.playSkill('meteor');
        combat.resolveAttack(
          {
            id: combat.nextAttackId(),
            attacker: this,
            offsetX: 25,
            halfWidth: 195,
            depthTolerance: 92,
            minZ: 0,
            maxZ: 190,
            damage: 125,
            knockbackX: 320,
            launchZ: 640,
            hitstun: 0.5,
            hitstop: 0.095,
            shakeIntensity: 0.015,
            critChance: 0.35,
            color: SKILLS.meteor.color,
          },
          enemies,
          true,
        );
      }

      if (this.meteorSlammed && this.attackElapsed >= 0.78) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

    // 5. Basic Attack states
    if (this.isBasicAttackState(this.state)) {
      const data = ATTACK_DATA[this.state];
      this.attackElapsed += dt;

      // Allow skill cancel out of basic attacks for slick combos!
      if (skillPressed && this.isGrounded() && this.tryStartSkill(skillPressed, move.x)) {
        this.finishFrame(dt);
        return;
      }

      if (attackPressed && (this.state === 'attack1' || this.state === 'attack2')) {
        this.bufferedAttack = true;
      }
      if (uppercutPressed && (this.state === 'attack1' || this.state === 'attack2')) {
        this.bufferedUppercut = true;
      }

      if (this.state !== 'jumpAttack') {
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 12 * dt));
        this.vy = Phaser.Math.Linear(this.vy, 0, Math.min(1, 14 * dt));
      }

      this.updatePhysics(dt, bounds);

      if (!this.slashSpawned && this.attackElapsed >= data.activeStart) {
        this.slashSpawned = true;
        this.spawnSlashArc(data.slashStyle, data.color);
      }

      if (this.attackElapsed >= data.activeStart && this.attackElapsed <= data.activeEnd) {
        const spec: AttackSpec = {
          id: this.currentAttackId,
          attacker: this,
          offsetX: data.offsetX,
          halfWidth: data.halfWidth,
          depthTolerance: data.depthTolerance,
          minZ: this.z + data.minZ,
          maxZ: this.z + data.maxZ,
          damage: data.damage,
          knockbackX: data.knockbackX,
          launchZ: data.launchZ,
          hitstun: data.hitstun,
          hitstop: data.hitstop,
          shakeIntensity: data.shakeIntensity,
          critChance: data.critChance,
          color: data.color,
        };
        const hits = combat.resolveAttack(spec, enemies, true);
        if (hits > 0) {
          this.mp = Math.min(this.maxMp, this.mp + hits * PLAYER_CONFIG.mpOnHit);
        }
      }

      if (
        this.state === 'uppercut' &&
        jumpPressed &&
        this.attackElapsed >= 0.14 &&
        this.isGrounded()
      ) {
        this.vz = PLAYER_CONFIG.jumpVelocity;
        this.state = 'jump';
        this.squashX = 0.82;
        this.squashY = 1.22;
        this.spawnDust(this.x, this.y, 6);
        this.finishFrame(dt);
        return;
      }

      if (this.attackElapsed >= data.activeEnd + 0.03) {
        if (this.bufferedUppercut) {
          this.startAttack('uppercut', combat, move.x);
          this.finishFrame(dt);
          return;
        }
        if (this.bufferedAttack) {
          const next = this.state === 'attack1' ? 'attack2' : 'attack3';
          this.startAttack(next, combat, move.x);
          this.finishFrame(dt);
          return;
        }
      }

      if (this.state === 'jumpAttack' && this.isGrounded()) {
        this.state = 'idle';
      } else if (this.attackElapsed >= data.duration) {
        this.state = this.isGrounded() ? 'idle' : 'fall';
      }

      this.finishFrame(dt);
      return;
    }

    // 6. Normal movement / jump / start new attack or skill
    const isMoving = Math.abs(move.x) > 0.05 || Math.abs(move.y) > 0.05;
    const wantsDash = input.isDashing() && isMoving;
    const grounded = this.isGrounded();

    if (move.x > 0.05) this.facing = 1;
    else if (move.x < -0.05) this.facing = -1;

    if (grounded && skillPressed && this.tryStartSkill(skillPressed, move.x)) {
      this.finishFrame(dt);
      return;
    }
    if (grounded && uppercutPressed) {
      this.startAttack('uppercut', combat, move.x);
      this.finishFrame(dt);
      return;
    }
    if (grounded && attackPressed) {
      this.startAttack('attack1', combat, move.x);
      this.finishFrame(dt);
      return;
    }
    if (!grounded && attackPressed && !this.usedJumpAttack) {
      this.startAttack('jumpAttack', combat, move.x);
      this.finishFrame(dt);
      return;
    }

    if (grounded && jumpPressed) {
      this.vz = PLAYER_CONFIG.jumpVelocity;
      this.airDashMomentum = wantsDash;
      this.usedJumpAttack = false;
      this.squashX = 0.82;
      this.squashY = 1.22;
      soundManager.playJump();
      this.spawnDust(this.x, this.y, 6);
    }

    const activeDash = grounded ? wantsDash : this.airDashMomentum;
    const speedX = activeDash ? PLAYER_CONFIG.dashSpeedX : PLAYER_CONFIG.walkSpeedX;
    const speedY = activeDash ? PLAYER_CONFIG.dashSpeedY : PLAYER_CONFIG.walkSpeedY;
    const control = grounded ? 1 : PLAYER_CONFIG.airControlFactor;

    const targetVx = move.x * speedX;
    const targetVy = move.y * speedY;

    const accel = grounded ? 20 : 10;
    this.vx = Phaser.Math.Linear(this.vx, targetVx * control, Math.min(1, accel * dt));
    this.vy = Phaser.Math.Linear(this.vy, targetVy * control, Math.min(1, accel * dt));

    if (!isMoving && Math.hypot(this.vx, this.vy) < 8) {
      this.vx = 0;
      this.vy = 0;
    }

    this.updatePhysics(dt, bounds);

    if (!this.isGrounded()) {
      this.state = this.vz >= 0 ? 'jump' : 'fall';
    } else {
      this.airDashMomentum = false;
      this.usedJumpAttack = false;
      if (isMoving) {
        this.state = wantsDash ? 'dash' : 'walk';
      } else {
        this.state = 'idle';
      }
    }

    if (this.state === 'dash') {
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.spawnDashAfterimage();
        this.afterimageTimer = 0.055;
      }
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.spawnDust(this.x - this.facing * 14, this.y, 2);
        this.dustTimer = 0.1;
      }
    } else {
      this.afterimageTimer = 0;
      this.dustTimer = 0;
    }

    this.finishFrame(dt);
  }

  private finishFrame(dt: number): void {
    this.squashX = Phaser.Math.Linear(this.squashX, 1, Math.min(1, 14 * dt));
    this.squashY = Phaser.Math.Linear(this.squashY, 1, Math.min(1, 14 * dt));
    this.updateAnimation(dt);
  }

  private updateAnimation(dt: number): void {
    this.animTime += dt;

    let bodyBob = 0;
    let bodyTilt = 0;
    let backLegAngle = 0;
    let frontLegAngle = 0;
    let swordAngle = 0.25;
    let capeFlutter = 0.15 + Math.sin(this.animTime * 4) * 0.08;
    let spinFlip = 1;

    switch (this.state) {
      case 'idle': {
        bodyBob = Math.sin(this.animTime * 4.2) * 2.5;
        swordAngle = 0.22 + Math.sin(this.animTime * 4.2) * 0.05;
        break;
      }
      case 'walk': {
        const cycle = this.animTime * 11;
        bodyBob = Math.abs(Math.sin(cycle)) * -5;
        bodyTilt = 0.08;
        backLegAngle = Math.sin(cycle) * 0.55;
        frontLegAngle = -Math.sin(cycle) * 0.55;
        swordAngle = 0.45 + Math.sin(cycle) * 0.15;
        capeFlutter = 0.5 + Math.sin(cycle) * 0.15;
        break;
      }
      case 'dash': {
        const cycle = this.animTime * 18;
        bodyBob = Math.abs(Math.sin(cycle)) * -7 + 3;
        bodyTilt = 0.28;
        backLegAngle = Math.sin(cycle) * 0.85;
        frontLegAngle = -Math.sin(cycle) * 0.85;
        swordAngle = 1.25 + Math.sin(cycle) * 0.08;
        capeFlutter = 1.15 + Math.sin(cycle) * 0.2;
        break;
      }
      case 'jump': {
        bodyBob = -4;
        bodyTilt = 0.1;
        backLegAngle = 0.45;
        frontLegAngle = -0.35;
        swordAngle = -0.25;
        capeFlutter = 0.7;
        break;
      }
      case 'fall': {
        bodyBob = -2;
        bodyTilt = -0.05;
        backLegAngle = 0.25;
        frontLegAngle = -0.15;
        swordAngle = 0.1;
        capeFlutter = 0.95;
        break;
      }
      case 'attack1': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.attack1.duration, 0, 1);
        bodyTilt = 0.22;
        frontLegAngle = -0.35;
        backLegAngle = 0.35;
        swordAngle = Phaser.Math.Linear(-1.2, 2.1, Math.min(1, p * 1.9));
        capeFlutter = 0.9;
        break;
      }
      case 'attack2': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.attack2.duration, 0, 1);
        bodyTilt = 0.15;
        frontLegAngle = -0.4;
        backLegAngle = 0.4;
        swordAngle = Phaser.Math.Linear(2.2, -1.1, Math.min(1, p * 1.8));
        capeFlutter = 1.0;
        break;
      }
      case 'attack3':
      case 'skillWave': {
        const p = Phaser.Math.Clamp(this.attackElapsed / 0.34, 0, 1);
        bodyTilt = p < 0.25 ? -0.18 : 0.34;
        bodyBob = p < 0.25 ? -6 : 4;
        frontLegAngle = -0.5;
        backLegAngle = 0.5;
        swordAngle =
          p < 0.25
            ? Phaser.Math.Linear(-0.6, -1.7, p / 0.25)
            : Phaser.Math.Linear(-1.7, 2.35, Math.min(1, (p - 0.25) * 2.2));
        capeFlutter = 1.25;
        break;
      }
      case 'uppercut': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.uppercut.duration, 0, 1);
        bodyTilt = -0.18;
        bodyBob = -8 * Math.sin(p * Math.PI);
        frontLegAngle = -0.45;
        backLegAngle = 0.35;
        swordAngle = Phaser.Math.Linear(2.4, -1.35, Math.min(1, p * 2.0));
        capeFlutter = 1.1;
        break;
      }
      case 'jumpAttack': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.jumpAttack.duration, 0, 1);
        bodyTilt = 0.24;
        swordAngle = Phaser.Math.Linear(-1.3, 2.2, Math.min(1, p * 2.0));
        capeFlutter = 1.0;
        break;
      }
      case 'skillSpin': {
        spinFlip = Math.cos(this.attackElapsed * 28) >= 0 ? 1 : -1;
        swordAngle = 1.55;
        bodyBob = -4;
        capeFlutter = 1.4;
        break;
      }
      case 'skillMeteor': {
        if (!this.meteorSlammed) {
          bodyTilt = this.vz > 0 ? -0.2 : 0.35;
          swordAngle = -1.6;
          capeFlutter = 1.3;
        } else {
          bodyTilt = 0.38;
          bodyBob = 6;
          swordAngle = 2.4;
          capeFlutter = 0.9;
        }
        break;
      }
      case 'hurt': {
        bodyTilt = -0.32;
        swordAngle = -0.4;
        capeFlutter = 0.8;
        break;
      }
    }

    this.rig.setScale(this.facing * spinFlip * this.squashX, this.squashY);
    this.rig.setRotation(bodyTilt * this.facing);
    this.rig.setPosition(0, bodyBob);

    this.backLeg.setRotation(backLegAngle);
    this.frontLeg.setRotation(frontLegAngle);
    this.torso.setPosition(0, -56 + bodyBob * 0.2);
    this.head.setPosition(0, -84 + bodyBob * 0.35);
    this.swordArm.setPosition(4, -62 + bodyBob * 0.25);
    this.swordArm.setRotation(swordAngle);

    this.drawCape(capeFlutter);
  }

  private spawnSlashArc(
    style: AttackFrameData['slashStyle'],
    color: number,
  ): void {
    const g = this.scene.add.graphics();
    g.setPosition(this.x + this.facing * 24, this.y - this.z - 54);
    g.setScale(this.facing, 1);
    g.setDepth(this.y + 15);

    const radius = style === 'slash3' ? 116 : style === 'uppercut' ? 86 : 92;
    let startDeg = -70;
    let endDeg = 70;
    let anticlockwise = false;

    if (style === 'slash2') {
      startDeg = 75;
      endDeg = -65;
      anticlockwise = true;
    } else if (style === 'slash3') {
      startDeg = -105;
      endDeg = 80;
    } else if (style === 'uppercut') {
      startDeg = 95;
      endDeg = -95;
      anticlockwise = true;
    } else if (style === 'air') {
      startDeg = -85;
      endDeg = 95;
    }

    g.lineStyle(style === 'slash3' ? 18 : 13, color, 0.78);
    g.beginPath();
    g.arc(
      0,
      0,
      radius,
      Phaser.Math.DegToRad(startDeg),
      Phaser.Math.DegToRad(endDeg),
      anticlockwise,
    );
    g.strokePath();

    g.lineStyle(style === 'slash3' ? 7 : 5, 0xffffff, 0.95);
    g.beginPath();
    g.arc(
      0,
      0,
      radius - 6,
      Phaser.Math.DegToRad(startDeg),
      Phaser.Math.DegToRad(endDeg),
      anticlockwise,
    );
    g.strokePath();

    this.scene.tweens.add({
      targets: g,
      scaleX: this.facing * 1.18,
      scaleY: 1.15,
      alpha: 0,
      duration: style === 'slash3' ? 190 : 140,
      ease: 'Cubic.easeOut',
      onComplete: () => g.destroy(),
    });
  }

  private spawnSpinRing(): void {
    const ring = this.scene.add
      .ellipse(this.x, this.y - this.z - 46, 220, 74, SKILLS.spin.color, 0.22)
      .setStrokeStyle(5, 0xe879f9, 0.9)
      .setDepth(this.y + 16);

    this.scene.tweens.add({
      targets: ring,
      scaleX: 1.25,
      scaleY: 1.2,
      alpha: 0,
      duration: 180,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  private spawnMeteorShockwave(): void {
    // Ground impact rings
    const outer = this.scene.add
      .ellipse(this.x + this.facing * 20, this.y, 120, 44, SKILLS.meteor.color, 0.35)
      .setStrokeStyle(6, 0xfef08a, 0.95)
      .setDepth(this.y + 5);

    this.scene.tweens.add({
      targets: outer,
      scaleX: 3.3,
      scaleY: 3.0,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.easeOut',
      onComplete: () => outer.destroy(),
    });

    // Vertical crimson fire pillar
    const pillar = this.scene.add
      .rectangle(this.x + this.facing * 20, this.y - 110, 96, 220, 0xf43f5e, 0.55)
      .setDepth(this.y + 8);

    this.scene.tweens.add({
      targets: pillar,
      scaleX: 2.2,
      scaleY: 1.2,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeOut',
      onComplete: () => pillar.destroy(),
    });

    // Ground impact cracks (persists briefly on arena floor)
    const crack = this.scene.add.graphics().setPosition(this.x + this.facing * 20, this.y).setDepth(this.y - 3);
    crack.lineStyle(3, 0x090307, 0.85);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Phaser.Math.FloatBetween(-0.2, 0.2);
      const len = Phaser.Math.Between(52, 118);
      crack.lineBetween(0, 0, Math.cos(a) * len, Math.sin(a) * len * 0.38);
    }
    this.scene.tweens.add({
      targets: crack,
      alpha: 0,
      delay: 700,
      duration: 600,
      onComplete: () => crack.destroy(),
    });

    this.spawnDust(this.x + this.facing * 20, this.y, 14);
  }

  protected override onLand(impactSpeed: number): void {
    const intensity = Phaser.Math.Clamp(impactSpeed / 800, 0.4, 1);
    this.squashX = 1 + 0.24 * intensity;
    this.squashY = 1 - 0.22 * intensity;
    this.usedJumpAttack = false;
    this.spawnDust(this.x, this.y, 7);
  }

  private spawnDust(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const puff = this.scene.add.circle(
        x + Phaser.Math.Between(-20, 20),
        y + Phaser.Math.Between(-4, 4),
        Phaser.Math.Between(3, 8),
        0xc4a4b0,
        0.55,
      );
      puff.setDepth(y - 0.5);

      this.scene.tweens.add({
        targets: puff,
        x: puff.x + Phaser.Math.Between(-30, 30) - this.vx * 0.08,
        y: puff.y - Phaser.Math.Between(8, 26),
        scale: 1.8,
        alpha: 0,
        duration: Phaser.Math.Between(220, 380),
        ease: 'Quad.easeOut',
        onComplete: () => puff.destroy(),
      });
    }
  }

  private spawnDashAfterimage(): void {
    const ghost = this.scene.add.graphics();
    ghost.fillStyle(0xff2e55, 0.28);
    ghost.fillRoundedRect(-14, -76, 28, 42, 8);
    ghost.fillCircle(0, -84, 13);
    ghost.fillRoundedRect(-12, -34, 24, 34, 6);
    ghost.setPosition(this.x, this.y - this.z);
    ghost.setScale(this.facing, 1);
    ghost.setDepth(this.y - 0.5);

    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: this.facing * 0.85,
      duration: 180,
      ease: 'Quad.easeOut',
      onComplete: () => ghost.destroy(),
    });
  }
}
