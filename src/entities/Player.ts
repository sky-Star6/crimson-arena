import Phaser from 'phaser';
import {
  CharacterClass,
  CLASS_PROFILES,
  CLASS_SKILLS,
  ClassProfile,
  PLAYER_CONFIG,
  SKILLS,
} from '../config/gameConfig';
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
import { saveManager } from '../systems/SaveManager';

export type PlayerState =
  | 'idle'
  | 'walk'
  | 'dash'
  | 'dodge'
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
  | 'awakening'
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
  triggerAwakeningCutIn: (title: string, accentColor: number) => void;
}

/**
 * 크림슨 아레나 플레이어 캐릭터 (Phase 6: 3개 직업, 영구 강화, 무적 회피 V, 각성기 F)
 */
export class Player extends Actor implements CombatTarget {
  public readonly charClass: CharacterClass;
  public readonly profile: ClassProfile;
  public state: PlayerState = 'idle';

  public hp: number;
  public readonly maxHp: number;
  public mp: number;
  public readonly maxMp: number;
  public awakening = 0; // 0 ~ 100
  public hitsTaken = 0;

  public readonly cooldowns: Record<SkillSlot, number> = {
    wave: 0,
    spin: 0,
    meteor: 0,
  };
  public dodgeCooldown = 0;

  public readonly hurtRadiusX = 24;
  public readonly hurtHeightZ = 92;

  private readonly damageMult: number;
  private readonly critBonus: number;
  private readonly cooldownMult: number;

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
  private ultBurstFired = false;
  private skillMultiTicks = 0;
  private railgunBeam: Phaser.GameObjects.Graphics | null = null;

  private dodgeTimer = 0;
  private hurtTimer = 0;
  private invulnTimer = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, charClass: CharacterClass) {
    super(scene, x, y);
    this.charClass = charClass;
    this.profile = CLASS_PROFILES[charClass];

    const bonuses = saveManager.getBonuses();
    this.maxHp = this.profile.maxHp + bonuses.bonusHp;
    this.hp = this.maxHp;
    this.maxMp = this.profile.maxMp;
    this.mp = this.maxMp;
    this.damageMult = this.profile.damageMult * bonuses.damageMult;
    this.critBonus = this.profile.critBonus + bonuses.critBonus;
    this.cooldownMult = bonuses.cooldownMult;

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

    this.swordArm = this.createWeaponArm();
    this.swordArm.setPosition(4, -62);
    this.rig.add(this.swordArm);

    this.syncVisuals();
  }

  public addAwakening(amount: number): void {
    if (this.state === 'awakening' || this.state === 'dead') return;
    this.awakening = Math.min(100, this.awakening + amount);
  }

  public heal(hpAmount: number, mpAmount: number): void {
    if (this.isDead()) return;
    this.hp = Math.min(this.maxHp, this.hp + hpAmount);
    this.mp = Math.min(this.maxMp, this.mp + mpAmount);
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
    const trim = this.profile.accentColor;

    g.fillStyle(this.charClass === 'gunner' ? 0x1e293b : 0x2f2533, 1);
    g.fillRoundedRect(-14, -18, 28, 36, 7);
    g.fillStyle(this.charClass === 'assassin' ? 0x3b1f4b : 0x4b3d52, 1);
    g.fillRoundedRect(-10, -14, 20, 14, 4);

    // Class-colored collar & sash
    g.fillStyle(trim, 1);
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
    g.fillStyle(this.charClass === 'gunner' ? 0x0f172a : 0x1b141f, 1);
    g.fillCircle(0, 0, 14);
    g.fillTriangle(-12, -8, -22, -2, -11, 5);
    g.fillTriangle(-10, -12, -18, -12, -8, -4);
    g.fillStyle(0xe8cbb8, 1);
    g.fillRoundedRect(-5, -7, 15, 15, 5);
    g.fillStyle(this.charClass === 'assassin' ? 0x2e1065 : 0x1b141f, 1);
    g.fillRoundedRect(-11, -14, 22, 9, 4);
    // Glowing class-colored eye/visor
    g.fillStyle(this.profile.accentColor, 1);
    g.fillRect(3, -2, this.charClass === 'gunner' ? 7 : 4, 3);
    c.add(g);
    return c;
  }

  private createWeaponArm(): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const g = this.scene.add.graphics();
    g.fillStyle(0x3a2d40, 1);
    g.fillRoundedRect(-4, -4, 18, 9, 4);
    g.fillStyle(0x5b4a63, 1);
    g.fillRoundedRect(10, -5, 8, 10, 3);

    if (this.charClass === 'gunner') {
      // Sleek Energy Twin-Blaster
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(14, -7, 26, 9, 3);
      g.fillStyle(0x38bdf8, 1);
      g.fillRect(22, -5, 16, 3);
      g.fillStyle(0x475569, 1);
      g.fillRect(14, 1, 7, 9);
    } else if (this.charClass === 'assassin') {
      // Twin Curved Shadow Dagger
      g.fillStyle(0x2a1f24, 1);
      g.fillRect(14, -8, 4, 14);
      g.fillStyle(0xc084fc, 1);
      g.beginPath();
      g.moveTo(15, -8);
      g.lineTo(22, -8);
      g.lineTo(28, -42);
      g.lineTo(17, -50);
      g.lineTo(14, -36);
      g.closePath();
      g.fillPath();
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(18, -40, 2, 28);
    } else {
      // Crimson Greatsword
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
    }

    c.add(g);
    return c;
  }

  private drawCape(flutter: number): void {
    this.cape.clear();
    const primary =
      this.charClass === 'assassin'
        ? 0x581c87
        : this.charClass === 'gunner'
          ? 0x0c4a6e
          : 0x8f1530;
    const secondary =
      this.charClass === 'assassin'
        ? 0x3b0764
        : this.charClass === 'gunner'
          ? 0x082f49
          : 0x5e0c20;

    this.cape.fillStyle(primary, 0.95);
    this.cape.beginPath();
    this.cape.moveTo(-8, -72);
    this.cape.lineTo(6, -72);
    this.cape.lineTo(-10 - flutter * 18, -16 - Math.abs(flutter) * 6);
    this.cape.lineTo(-26 - flutter * 24, -22 - Math.abs(flutter) * 10);
    this.cape.closePath();
    this.cape.fillPath();

    this.cape.fillStyle(secondary, 0.9);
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
    if (
      this.state === 'dodge' ||
      this.state === 'skillMeteor' ||
      (this.state === 'skillSpin' && this.charClass === 'assassin') ||
      this.state === 'awakening' ||
      this.state === 'dead'
    ) {
      return false;
    }
    return this.invulnTimer <= 0 && this.hp > 0;
  }

  public takeHit(hit: ResolvedHit): void {
    this.hp = Math.max(0, this.hp - hit.damage);
    this.hitsTaken += 1;
    this.addAwakening(10);
    this.invulnTimer = 0.75;
    this.vx = hit.dirX * hit.knockbackX;
    this.vy = 0;
    soundManager.playPlayerHurt();

    if (this.hp <= 0) {
      this.state = 'dead';
      this.vz = Math.max(hit.launchZ, 320);
      return;
    }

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
    const meta = CLASS_SKILLS[this.charClass][slot];
    return this.cooldowns[slot] <= 0 && this.mp >= meta.mpCost;
  }

  private tryStartDodge(moveX: number, moveY: number): boolean {
    if (this.dodgeCooldown > 0 || !this.isGrounded()) return false;
    this.dodgeCooldown = PLAYER_CONFIG.dodgeCooldown * this.cooldownMult;
    this.dodgeTimer = PLAYER_CONFIG.dodgeDuration;
    this.state = 'dodge';

    const dirX = Math.abs(moveX) > 0.1 ? Math.sign(moveX) : this.facing;
    this.facing = dirX >= 0 ? 1 : -1;
    this.vx = dirX * PLAYER_CONFIG.dodgeSpeed;
    this.vy = moveY * 220;
    soundManager.playDodge();
    this.spawnDust(this.x, this.y, 7);
    return true;
  }

  private tryStartAwakening(callbacks: PlayerSkillCallbacks): boolean {
    if (this.awakening < 100 || !this.isGrounded()) return false;
    this.awakening = 0;
    this.state = 'awakening';
    this.attackElapsed = 0;
    this.ultBurstFired = false;
    this.vx = 0;
    this.vy = 0;
    soundManager.playAwakening();
    callbacks.triggerAwakeningCutIn(this.profile.ultName, this.profile.accentColor);
    return true;
  }

  private tryStartSkill(slot: SkillSlot, moveX: number): boolean {
    if (!this.canCastSkill(slot)) {
      return false;
    }

    const meta = CLASS_SKILLS[this.charClass][slot];
    this.mp = Math.max(0, this.mp - meta.mpCost);
    this.cooldowns[slot] = meta.cooldown * this.cooldownMult;

    if (moveX > 0.1) this.facing = 1;
    else if (moveX < -0.1) this.facing = -1;

    this.attackElapsed = 0;
    this.slashSpawned = false;
    this.bufferedAttack = false;
    this.bufferedUppercut = false;
    this.skillMultiTicks = 0;
    this.clearRailgunBeam();

    if (slot === 'wave') {
      this.state = 'skillWave';
      this.vx = this.charClass === 'gunner' ? -this.facing * 260 : this.facing * 90;
      this.vy = 0;
      if (this.charClass === 'gunner') soundManager.playGunshot();
      else soundManager.playSkill('wave');
    } else if (slot === 'spin') {
      this.state = 'skillSpin';
      this.spinTickTimer = 0;
      if (this.charClass === 'assassin') {
        // Shadow Step: high-speed invulnerable blink slash!
        this.vx = this.facing * 980;
        this.vy = 0;
        this.currentAttackId = 0;
        soundManager.playDodge();
      } else if (this.charClass === 'gunner') {
        // Cluster Grenade toss
        this.vx = -this.facing * 80;
        this.vy = 0;
        soundManager.playJump();
      } else {
        this.vx = this.facing * 120;
        this.vy = 0;
        soundManager.playSkill('spin');
      }
    } else {
      this.state = 'skillMeteor';
      this.meteorSlammed = false;
      this.spinTickTimer = 0;
      if (this.charClass === 'knight') {
        this.vz = 860;
        this.vx = this.facing * 240;
        this.vy = 0;
        soundManager.playJump();
        this.spawnDust(this.x, this.y, 10);
      } else if (this.charClass === 'assassin') {
        // Blade Dance: phantom flurry
        this.vx = 0;
        this.vy = 0;
        soundManager.playSkill('spin');
      } else {
        // Crimson Railgun: charge & fire beam
        this.vx = 0;
        this.vy = 0;
        soundManager.playSkill('wave');
      }
    }
    return true;
  }

  private clearRailgunBeam(): void {
    if (this.railgunBeam) {
      this.railgunBeam.destroy();
      this.railgunBeam = null;
    }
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
      this.vx += this.facing * (this.charClass === 'gunner' ? -40 : data.lungeX);
    } else {
      const lunge = this.charClass === 'gunner' ? (kind === 'uppercut' ? -70 : 25) : data.lungeX;
      this.vx = this.facing * lunge;
      this.vy *= 0.2;
    }

    if (this.charClass === 'gunner') {
      soundManager.playGunshot();
    } else if (kind === 'uppercut') {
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
    this.cooldowns.wave = Math.max(0, this.cooldowns.wave - dt);
    this.cooldowns.spin = Math.max(0, this.cooldowns.spin - dt);
    this.cooldowns.meteor = Math.max(0, this.cooldowns.meteor - dt);
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);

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
    } else if (this.state === 'dodge') {
      this.rig.setAlpha(0.65);
    } else {
      this.rig.setAlpha(1);
    }

    const move = input.getMoveVector();
    const attackPressed = input.consumeAttackPressed();
    const uppercutPressed = input.consumeUppercutPressed();
    const jumpPressed = input.consumeJumpPressed();
    const dodgePressed = input.consumeDodgePressed();
    const ultPressed = input.consumeUltPressed();
    const skillPressed = input.consumeSkillPressed();

    // 0. Dodge Roll state (full invulnerability)
    if (this.state === 'dodge') {
      this.dodgeTimer -= dt;
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.spawnDashAfterimage(0x38bdf8);
        this.afterimageTimer = 0.045;
      }
      this.updatePhysics(dt, bounds);
      if (this.dodgeTimer <= 0) {
        this.state = 'idle';
        this.vx *= 0.35;
      }
      this.finishFrame(dt);
      return;
    }

    // 0.5 Awakening Ultimate state (F)
    if (this.state === 'awakening') {
      this.attackElapsed += dt;
      this.updatePhysics(dt, bounds);

      // Fire the big arena explosion right as the cut-in clears!
      if (!this.ultBurstFired && this.attackElapsed >= 0.48) {
        this.ultBurstFired = true;
        this.spawnAwakeningExplosion();
        soundManager.playSkill('meteor');
        this.scene.cameras.main.shake(380, 0.02);

        combat.resolveAttack(
          {
            id: combat.nextAttackId(),
            attacker: this,
            offsetX: 0,
            halfWidth: 680,
            depthTolerance: 280,
            minZ: 0,
            maxZ: 400,
            damage: Math.round(280 * this.damageMult),
            knockbackX: 420,
            launchZ: 720,
            hitstun: 0.65,
            hitstop: 0.11,
            shakeIntensity: 0.018,
            critChance: 0.85,
            color: this.profile.accentColor,
          },
          enemies,
          true,
        );
      }

      if (this.attackElapsed >= 1.05) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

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

    // 2. Skill A: Knight=Slash Wave | Assassin=Phantom Daggers | Gunner=Plasma Shotgun
    if (this.state === 'skillWave') {
      this.attackElapsed += dt;
      this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
      this.updatePhysics(dt, bounds);

      if (!this.slashSpawned && this.attackElapsed >= 0.06) {
        this.slashSpawned = true;
        if (this.charClass === 'assassin') {
          // 3-Way Violet Shadow Daggers
          this.spawnSlashArc('slash1', 0xc084fc);
          const spreads = [-135, 0, 135];
          for (const vy of spreads) {
            callbacks.spawnProjectile({
              x: this.x + this.facing * 36,
              y: this.y,
              z: this.z + 46,
              facing: this.facing,
              speed: 860,
              vy,
              lifetime: 0.62,
              damage: Math.round(36 * this.damageMult),
              knockbackX: 110,
              launchZ: 0,
              piercing: false,
              owner: 'player',
              kind: 'dagger',
              critChance: 0.35 + this.critBonus,
              color: 0xc084fc,
            });
          }
        } else if (this.charClass === 'gunner') {
          // 5-Pellet Plasma Shotgun + Recoil Backstep
          const spreads = [-190, -95, 0, 95, 190];
          for (const vy of spreads) {
            callbacks.spawnProjectile({
              x: this.x + this.facing * 44,
              y: this.y,
              z: this.z + 48,
              facing: this.facing,
              speed: 920,
              vy,
              lifetime: 0.42,
              damage: Math.round(28 * this.damageMult),
              knockbackX: 185,
              launchZ: 120,
              piercing: false,
              owner: 'player',
              kind: 'bullet',
              critChance: 0.28 + this.critBonus,
              color: 0x38bdf8,
            });
          }
          this.scene.cameras.main.shake(90, 0.005);
        } else {
          // Knight: Piercing Crimson Slash Wave
          this.spawnSlashArc('slash3', this.profile.accentColor);
          callbacks.spawnProjectile({
            x: this.x + this.facing * 52,
            y: this.y,
            z: this.z,
            facing: this.facing,
            speed: 780,
            lifetime: 0.78,
            damage: Math.round(64 * this.damageMult),
            knockbackX: 240,
            launchZ: 180,
            piercing: true,
            owner: 'player',
            kind: 'wave',
            critChance: 0.22 + this.critBonus,
            color: this.profile.accentColor,
          });
        }
      }

      if (this.attackElapsed >= 0.3) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

    // 3. Skill S: Knight=Spin Slash | Assassin=Shadow Step | Gunner=Cluster Grenades
    if (this.state === 'skillSpin') {
      this.attackElapsed += dt;

      if (this.charClass === 'assassin') {
        // Invulnerable Blink Slash slicing through enemies to their back!
        this.updatePhysics(dt, bounds);
        this.afterimageTimer -= dt;
        if (this.afterimageTimer <= 0) {
          this.spawnDashAfterimage(0x9333ea);
          this.spawnPhantomXSlash(this.x, this.y - 46, 0xc084fc);
          this.afterimageTimer = 0.04;
        }
        if (this.currentAttackId === 0) {
          this.currentAttackId = combat.nextAttackId();
        }
        const hits = combat.resolveAttack(
          {
            id: this.currentAttackId,
            attacker: this,
            offsetX: 10,
            halfWidth: 74,
            depthTolerance: 56,
            minZ: 0,
            maxZ: 135,
            damage: Math.round(82 * this.damageMult),
            knockbackX: 140,
            launchZ: 240,
            hitstun: 0.42,
            hitstop: 0.045,
            shakeIntensity: 0.006,
            critChance: 0.45 + this.critBonus,
            color: 0xc084fc,
          },
          enemies,
          true,
        );
        if (hits > 0) this.addAwakening(hits * 7);

        if (this.attackElapsed >= 0.24) {
          this.vx = 0;
          this.facing = this.facing === 1 ? -1 : 1; // Turn to face enemies' back!
          this.state = 'idle';
        }
        this.finishFrame(dt);
        return;
      }

      if (this.charClass === 'gunner') {
        // Lob 3 Cluster Grenades in staggered parabolic arcs
        this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
        this.updatePhysics(dt, bounds);

        if (!this.slashSpawned && this.attackElapsed >= 0.08) {
          this.slashSpawned = true;
          const speeds = [220, 365, 510];
          const vys = [-55, 0, 55];
          speeds.forEach((spd, idx) => {
            callbacks.spawnProjectile({
              x: this.x + this.facing * 28,
              y: this.y,
              z: this.z + 52,
              facing: this.facing,
              speed: spd,
              vy: vys[idx],
              vz: 520 + idx * 35,
              lifetime: 1.8,
              damage: Math.round(58 * this.damageMult),
              knockbackX: 210,
              launchZ: 460,
              piercing: true,
              owner: 'player',
              kind: 'grenade',
              critChance: 0.26 + this.critBonus,
              color: 0xf97316,
            });
          });
        }

        if (this.attackElapsed >= 0.34) {
          this.state = 'idle';
        }
        this.finishFrame(dt);
        return;
      }

      // Knight: Spin Slash
      this.vx = Phaser.Math.Linear(this.vx, move.x * 190, Math.min(1, 10 * dt));
      this.vy = Phaser.Math.Linear(this.vy, move.y * 130, Math.min(1, 10 * dt));
      this.updatePhysics(dt, bounds);

      callbacks.pullNearbyEnemies(this.x, this.y, 185, 230, dt);

      this.spinTickTimer -= dt;
      if (this.spinTickTimer <= 0 && this.attackElapsed < 0.56) {
        this.spinTickTimer = 0.13;
        this.spawnSpinRing();
        soundManager.playSkill('spin');
        const hits = combat.resolveAttack(
          {
            id: combat.nextAttackId(),
            attacker: this,
            offsetX: 0,
            halfWidth: 128,
            depthTolerance: 64,
            minZ: 0,
            maxZ: 140,
            damage: Math.round(25 * this.damageMult),
            knockbackX: 40,
            launchZ: this.attackElapsed > 0.4 ? 320 : 120,
            hitstun: 0.3,
            hitstop: 0.025,
            shakeIntensity: 0.004,
            critChance: 0.25 + this.critBonus,
            color: SKILLS.spin.color,
          },
          enemies,
          true,
        );
        if (hits > 0) this.addAwakening(hits * 3);
      }

      if (this.attackElapsed >= 0.62) {
        this.state = 'idle';
      }
      this.finishFrame(dt);
      return;
    }

    // 4. Skill D: Knight=Meteor Slam | Assassin=Blade Dance | Gunner=Crimson Railgun
    if (this.state === 'skillMeteor') {
      this.attackElapsed += dt;

      if (this.charClass === 'assassin') {
        // Blade Dance: 6-hit phantom X-slash flurry around the assassin!
        this.updatePhysics(dt, bounds);
        this.spinTickTimer -= dt;
        if (this.spinTickTimer <= 0 && this.skillMultiTicks < 6) {
          this.skillMultiTicks += 1;
          this.spinTickTimer = 0.1;
          const isFinal = this.skillMultiTicks === 6;
          soundManager.playSlash(isFinal ? 3 : 2);
          this.spawnPhantomXSlash(
            this.x + Phaser.Math.Between(-90, 90),
            this.y - 46 + Phaser.Math.Between(-24, 24),
            isFinal ? 0xfef08a : 0xe879f9,
          );
          this.spawnDashAfterimage(0xc084fc);

          const hits = combat.resolveAttack(
            {
              id: combat.nextAttackId(),
              attacker: this,
              offsetX: 20,
              halfWidth: 175,
              depthTolerance: 86,
              minZ: 0,
              maxZ: 175,
              damage: Math.round((isFinal ? 56 : 24) * this.damageMult),
              knockbackX: isFinal ? 260 : 35,
              launchZ: isFinal ? 620 : 110,
              hitstun: 0.36,
              hitstop: isFinal ? 0.075 : 0.022,
              shakeIntensity: isFinal ? 0.011 : 0.0035,
              critChance: 0.45 + this.critBonus,
              color: isFinal ? 0xfef08a : 0xe879f9,
            },
            enemies,
            true,
          );
          if (hits > 0) this.addAwakening(hits * 3);
        }

        if (this.attackElapsed >= 0.72) {
          this.state = 'idle';
        }
        this.finishFrame(dt);
        return;
      }

      if (this.charClass === 'gunner') {
        // Crimson Railgun: charge 0.14s then fire giant full-screen laser beam!
        this.updatePhysics(dt, bounds);

        if (this.attackElapsed >= 0.14 && this.attackElapsed < 0.64) {
          this.drawRailgunBeam();
          this.spinTickTimer -= dt;
          if (this.spinTickTimer <= 0 && this.skillMultiTicks < 5) {
            this.skillMultiTicks += 1;
            this.spinTickTimer = 0.095;
            soundManager.playGunshot();
            const hits = combat.resolveAttack(
              {
                id: combat.nextAttackId(),
                attacker: this,
                offsetX: 460,
                halfWidth: 460,
                depthTolerance: 56,
                minZ: 0,
                maxZ: 150,
                damage: Math.round(34 * this.damageMult),
                knockbackX: 165,
                launchZ: this.skillMultiTicks === 5 ? 360 : 80,
                hitstun: 0.34,
                hitstop: 0.022,
                shakeIntensity: 0.007,
                critChance: 0.32 + this.critBonus,
                color: 0xf43f5e,
              },
              enemies,
              true,
            );
            if (hits > 0) this.addAwakening(hits * 3);
          }
        } else {
          this.clearRailgunBeam();
        }

        if (this.attackElapsed >= 0.72) {
          this.clearRailgunBeam();
          this.state = 'idle';
        }
        this.finishFrame(dt);
        return;
      }

      // Knight: Meteor Slam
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
        const hits = combat.resolveAttack(
          {
            id: combat.nextAttackId(),
            attacker: this,
            offsetX: 25,
            halfWidth: 198,
            depthTolerance: 92,
            minZ: 0,
            maxZ: 190,
            damage: Math.round(128 * this.damageMult),
            knockbackX: 320,
            launchZ: 640,
            hitstun: 0.5,
            hitstop: 0.095,
            shakeIntensity: 0.015,
            critChance: 0.35 + this.critBonus,
            color: SKILLS.meteor.color,
          },
          enemies,
          true,
        );
        if (hits > 0) this.addAwakening(hits * 6);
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
      const spd = this.profile.attackSpeedMult;
      this.attackElapsed += dt * spd;

      // Dodge or Ult or Skill can cancel out of basic attacks!
      if (dodgePressed && this.tryStartDodge(move.x, move.y)) {
        this.finishFrame(dt);
        return;
      }
      if (ultPressed && this.tryStartAwakening(callbacks)) {
        this.finishFrame(dt);
        return;
      }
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
        if (this.charClass === 'gunner' && this.state !== 'uppercut') {
          const isThird = this.state === 'attack3';
          callbacks.spawnProjectile({
            x: this.x + this.facing * 42,
            y: this.y,
            z: this.z + 48,
            facing: this.facing,
            speed: isThird ? 980 : 860,
            lifetime: isThird ? 0.65 : 0.55,
            damage: Math.round(data.damage * this.damageMult),
            knockbackX: isThird ? 260 : 95,
            launchZ: isThird ? 220 : 0,
            piercing: isThird,
            owner: 'player',
            kind: 'bullet',
            critChance: data.critChance + this.critBonus,
            color: isThird ? 0xf43f5e : 0x38bdf8,
          });
        } else {
          this.spawnSlashArc(
            data.slashStyle,
            this.charClass === 'assassin' ? 0xc084fc : data.color,
          );
        }
      }

      // Melee hitboxes (Knight, Assassin, and Gunner's close-range Z blast)
      const isMeleeActive =
        (this.charClass !== 'gunner' || this.state === 'uppercut') &&
        this.attackElapsed >= data.activeStart &&
        this.attackElapsed <= data.activeEnd;

      if (isMeleeActive) {
        const spec: AttackSpec = {
          id: this.currentAttackId,
          attacker: this,
          offsetX: data.offsetX,
          halfWidth: data.halfWidth,
          depthTolerance: data.depthTolerance,
          minZ: this.z + data.minZ,
          maxZ: this.z + data.maxZ,
          damage: Math.round(data.damage * this.damageMult),
          knockbackX: data.knockbackX,
          launchZ: data.launchZ,
          hitstun: data.hitstun,
          hitstop: data.hitstop,
          shakeIntensity: data.shakeIntensity,
          critChance: data.critChance + this.critBonus,
          color: this.charClass === 'assassin' ? 0xc084fc : data.color,
        };
        const hits = combat.resolveAttack(spec, enemies, true);
        if (hits > 0) {
          this.mp = Math.min(this.maxMp, this.mp + hits * PLAYER_CONFIG.mpOnHit);
          this.addAwakening(hits * 6);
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

    // 6. Normal movement / jump / start new attack, dodge, skill, ult
    const isMoving = Math.abs(move.x) > 0.05 || Math.abs(move.y) > 0.05;
    const wantsDash = input.isDashing() && isMoving;
    const grounded = this.isGrounded();

    if (move.x > 0.05) this.facing = 1;
    else if (move.x < -0.05) this.facing = -1;

    if (grounded && ultPressed && this.tryStartAwakening(callbacks)) {
      this.finishFrame(dt);
      return;
    }
    if (grounded && dodgePressed && this.tryStartDodge(move.x, move.y)) {
      this.finishFrame(dt);
      return;
    }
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
    const speedX = activeDash ? this.profile.dashSpeedX : this.profile.walkSpeedX;
    const speedY = activeDash ? this.profile.dashSpeedY : this.profile.walkSpeedY;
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
        this.spawnDashAfterimage(this.profile.accentColor);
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
    let swordAngle = this.charClass === 'gunner' ? 0 : 0.25;
    let capeFlutter = 0.15 + Math.sin(this.animTime * 4) * 0.08;
    let spinFlip = 1;

    switch (this.state) {
      case 'idle': {
        bodyBob = Math.sin(this.animTime * 4.2) * 2.5;
        swordAngle = this.charClass === 'gunner' ? 0 : 0.22 + Math.sin(this.animTime * 4.2) * 0.05;
        break;
      }
      case 'walk': {
        const cycle = this.animTime * 11;
        bodyBob = Math.abs(Math.sin(cycle)) * -5;
        bodyTilt = 0.08;
        backLegAngle = Math.sin(cycle) * 0.55;
        frontLegAngle = -Math.sin(cycle) * 0.55;
        swordAngle = this.charClass === 'gunner' ? 0.05 : 0.45 + Math.sin(cycle) * 0.15;
        capeFlutter = 0.5 + Math.sin(cycle) * 0.15;
        break;
      }
      case 'dash': {
        const cycle = this.animTime * 18;
        bodyBob = Math.abs(Math.sin(cycle)) * -7 + 3;
        bodyTilt = 0.28;
        backLegAngle = Math.sin(cycle) * 0.85;
        frontLegAngle = -Math.sin(cycle) * 0.85;
        swordAngle = this.charClass === 'gunner' ? -0.15 : 1.25 + Math.sin(cycle) * 0.08;
        capeFlutter = 1.15 + Math.sin(cycle) * 0.2;
        break;
      }
      case 'dodge': {
        bodyTilt = 0.55;
        bodyBob = 10;
        capeFlutter = 1.4;
        break;
      }
      case 'jump': {
        bodyBob = -4;
        bodyTilt = 0.1;
        backLegAngle = 0.45;
        frontLegAngle = -0.35;
        swordAngle = this.charClass === 'gunner' ? 0 : -0.25;
        capeFlutter = 0.7;
        break;
      }
      case 'fall': {
        bodyBob = -2;
        bodyTilt = -0.05;
        backLegAngle = 0.25;
        frontLegAngle = -0.15;
        swordAngle = this.charClass === 'gunner' ? 0.1 : 0.1;
        capeFlutter = 0.95;
        break;
      }
      case 'attack1': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.attack1.duration, 0, 1);
        bodyTilt = this.charClass === 'gunner' ? -0.08 : 0.22;
        frontLegAngle = -0.35;
        backLegAngle = 0.35;
        swordAngle =
          this.charClass === 'gunner'
            ? -0.18 * (1 - p)
            : Phaser.Math.Linear(-1.2, 2.1, Math.min(1, p * 1.9));
        capeFlutter = 0.9;
        break;
      }
      case 'attack2': {
        const p = Phaser.Math.Clamp(this.attackElapsed / ATTACK_DATA.attack2.duration, 0, 1);
        bodyTilt = this.charClass === 'gunner' ? -0.1 : 0.15;
        frontLegAngle = -0.4;
        backLegAngle = 0.4;
        swordAngle =
          this.charClass === 'gunner'
            ? -0.22 * (1 - p)
            : Phaser.Math.Linear(2.2, -1.1, Math.min(1, p * 1.8));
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
          this.charClass === 'gunner'
            ? -0.3 * (1 - p)
            : p < 0.25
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
        swordAngle =
          this.charClass === 'gunner'
            ? 0.2
            : Phaser.Math.Linear(-1.3, 2.2, Math.min(1, p * 2.0));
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
      case 'awakening': {
        bodyBob = -14 * Math.sin(Math.min(1, this.attackElapsed / 0.85) * Math.PI);
        swordAngle = -1.4;
        capeFlutter = 1.6;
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

  private spawnSlashArc(style: AttackFrameData['slashStyle'], color: number): void {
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
    g.arc(0, 0, radius, Phaser.Math.DegToRad(startDeg), Phaser.Math.DegToRad(endDeg), anticlockwise);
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

    const crack = this.scene.add
      .graphics()
      .setPosition(this.x + this.facing * 20, this.y)
      .setDepth(this.y - 3);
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

  private spawnPhantomXSlash(x: number, y: number, color: number): void {
    const g = this.scene.add.graphics().setPosition(x, y).setDepth(y + 40);
    g.lineStyle(8, color, 0.85);
    g.lineBetween(-48, -42, 48, 42);
    g.lineBetween(-48, 42, 48, -42);
    g.lineStyle(3, 0xffffff, 0.95);
    g.lineBetween(-42, -36, 42, 36);
    g.lineBetween(-42, 36, 42, -36);

    this.scene.tweens.add({
      targets: g,
      scale: 1.45,
      alpha: 0,
      duration: 210,
      ease: 'Cubic.easeOut',
      onComplete: () => g.destroy(),
    });
  }

  private drawRailgunBeam(): void {
    if (!this.railgunBeam) {
      this.railgunBeam = this.scene.add.graphics().setDepth(this.y + 30);
    }
    const g = this.railgunBeam;
    g.clear();
    const startX = this.x + this.facing * 42;
    const beamY = this.y - this.z - 52;
    const endX = startX + this.facing * 920;
    const pulse = 1 + Math.sin(this.attackElapsed * 65) * 0.25;

    g.lineStyle(40 * pulse, 0xf43f5e, 0.45);
    g.lineBetween(startX, beamY, endX, beamY);
    g.lineStyle(22 * pulse, 0x38bdf8, 0.85);
    g.lineBetween(startX, beamY, endX, beamY);
    g.lineStyle(9 * pulse, 0xffffff, 1);
    g.lineBetween(startX, beamY, endX, beamY);
  }

  private spawnAwakeningExplosion(): void {
    const color = this.profile.accentColor;

    if (this.charClass === 'assassin') {
      // Phantom Blade Storm: 16 lightning X-slashes across the entire arena!
      for (let i = 0; i < 16; i++) {
        const sx = this.x + Phaser.Math.Between(-480, 480);
        const sy = this.y + Phaser.Math.Between(-110, 80);
        this.scene.time.delayedCall(i * 22, () => {
          this.spawnPhantomXSlash(sx, sy - 36, i % 2 === 0 ? 0xe879f9 : 0xfef08a);
        });
      }
      return;
    }

    if (this.charClass === 'gunner') {
      // Orbital Crimson Cannon: 5 giant satellite beams crashing from sky!
      const offsets = [-360, -180, 0, 180, 360];
      offsets.forEach((dx, idx) => {
        this.scene.time.delayedCall(idx * 60, () => {
          const bx = this.x + dx;
          const beam = this.scene.add
            .rectangle(bx, this.y - 260, 74, 580, idx % 2 === 0 ? 0xf43f5e : 0x38bdf8, 0.82)
            .setDepth(1420);
          const core = this.scene.add
            .rectangle(bx, this.y - 260, 26, 580, 0xffffff, 0.96)
            .setDepth(1425);
          const impact = this.scene.add
            .ellipse(bx, this.y, 130, 52, 0xfef08a, 0.65)
            .setDepth(1415);

          this.scene.tweens.add({
            targets: [beam, core, impact],
            scaleX: 1.9,
            alpha: 0,
            duration: 380,
            ease: 'Cubic.easeOut',
            onComplete: () => {
              beam.destroy();
              core.destroy();
              impact.destroy();
            },
          });
        });
      });
      return;
    }

    // Knight: Crimson Apocalypse shockwave + crimson pillars
    const ring = this.scene.add
      .ellipse(this.x, this.y - 30, 160, 70, color, 0.4)
      .setStrokeStyle(8, 0xfef08a, 1)
      .setDepth(1400);

    this.scene.tweens.add({
      targets: ring,
      scaleX: 8.5,
      scaleY: 7.5,
      alpha: 0,
      duration: 520,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });

    for (let i = 0; i < 9; i++) {
      const sx = this.x + Phaser.Math.Between(-360, 360);
      const sy = this.y + Phaser.Math.Between(-90, 60);
      const beam = this.scene.add
        .rectangle(sx, sy - 140, 26, 360, i % 2 === 0 ? color : 0xfef08a, 0.72)
        .setRotation(Phaser.Math.FloatBetween(-0.45, 0.45))
        .setDepth(1410);

      this.scene.tweens.add({
        targets: beam,
        scaleX: 2.2,
        alpha: 0,
        duration: 420,
        delay: i * 25,
        ease: 'Quad.easeOut',
        onComplete: () => beam.destroy(),
      });
    }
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

  private spawnDashAfterimage(tint: number): void {
    const ghost = this.scene.add.graphics();
    ghost.fillStyle(tint, 0.3);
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
