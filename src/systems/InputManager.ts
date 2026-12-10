import Phaser from 'phaser';

export interface MoveVector {
  x: number;
  y: number;
}

export type SkillSlot = 'wave' | 'spin' | 'meteor';

/**
 * PC 키보드 + 모바일 가상 패드 입력 통합 매니저 (Phase 6)
 * - 이동: 방향키 (← ↑ → ↓)
 * - 기본 공격: Space
 * - 어퍼컷 / 블래스트: Z
 * - 점프: C
 * - 대시: Shift
 * - 무적 회피: V
 * - 스킬 1~3: A, S, D
 * - 각성기 (궁극기): F
 */
export class InputManager {
  private readonly scene: Phaser.Scene;

  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private keySpace: Phaser.Input.Keyboard.Key | null = null;
  private keyZ: Phaser.Input.Keyboard.Key | null = null;
  private keyC: Phaser.Input.Keyboard.Key | null = null;
  private keyShift: Phaser.Input.Keyboard.Key | null = null;
  private keyV: Phaser.Input.Keyboard.Key | null = null;
  private keyF: Phaser.Input.Keyboard.Key | null = null;
  private keyA: Phaser.Input.Keyboard.Key | null = null;
  private keyS: Phaser.Input.Keyboard.Key | null = null;
  private keyD: Phaser.Input.Keyboard.Key | null = null;

  private jumpQueued = false;
  private prevJumpDown = false;
  private attackQueued = false;
  private prevAttackDown = false;
  private uppercutQueued = false;
  private prevUppercutDown = false;
  private dodgeQueued = false;
  private prevDodgeDown = false;
  private ultQueued = false;
  private prevUltDown = false;

  private skillQueued: SkillSlot | null = null;
  private prevADown = false;
  private prevSDown = false;
  private prevDDown = false;

  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchDashHeld = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    const kb = this.scene.input.keyboard;
    if (kb) {
      this.cursors = kb.createCursorKeys();
      this.keySpace = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
      this.keyZ = kb.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
      this.keyC = kb.addKey(Phaser.Input.Keyboard.KeyCodes.C);
      this.keyShift = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
      this.keyV = kb.addKey(Phaser.Input.Keyboard.KeyCodes.V);
      this.keyF = kb.addKey(Phaser.Input.Keyboard.KeyCodes.F);
      this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A);
      this.keyS = kb.addKey(Phaser.Input.Keyboard.KeyCodes.S);
      this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    }
  }

  public setTouchMove(x: number, y: number): void {
    this.touchMoveX = Phaser.Math.Clamp(x, -1, 1);
    this.touchMoveY = Phaser.Math.Clamp(y, -1, 1);
  }

  public setTouchDash(active: boolean): void {
    this.touchDashHeld = active;
  }

  public triggerTouchJump(): void {
    this.jumpQueued = true;
  }

  public triggerTouchAttack(): void {
    this.attackQueued = true;
  }

  public triggerTouchUppercut(): void {
    this.uppercutQueued = true;
  }

  public triggerTouchDodge(): void {
    this.dodgeQueued = true;
  }

  public triggerTouchUlt(): void {
    this.ultQueued = true;
  }

  public triggerTouchSkill(slot: SkillSlot): void {
    this.skillQueued = slot;
  }

  public update(_nowMs: number): void {
    const jumpDown = Boolean(this.keyC?.isDown);
    if (jumpDown && !this.prevJumpDown) this.jumpQueued = true;
    this.prevJumpDown = jumpDown;

    const attackDown = Boolean(this.keySpace?.isDown);
    if (attackDown && !this.prevAttackDown) this.attackQueued = true;
    this.prevAttackDown = attackDown;

    const uppercutDown = Boolean(this.keyZ?.isDown);
    if (uppercutDown && !this.prevUppercutDown) this.uppercutQueued = true;
    this.prevUppercutDown = uppercutDown;

    const dodgeDown = Boolean(this.keyV?.isDown);
    if (dodgeDown && !this.prevDodgeDown) this.dodgeQueued = true;
    this.prevDodgeDown = dodgeDown;

    const ultDown = Boolean(this.keyF?.isDown);
    if (ultDown && !this.prevUltDown) this.ultQueued = true;
    this.prevUltDown = ultDown;

    const aDown = Boolean(this.keyA?.isDown);
    if (aDown && !this.prevADown) this.skillQueued = 'wave';
    this.prevADown = aDown;

    const sDown = Boolean(this.keyS?.isDown);
    if (sDown && !this.prevSDown) this.skillQueued = 'spin';
    this.prevSDown = sDown;

    const dDown = Boolean(this.keyD?.isDown);
    if (dDown && !this.prevDDown) this.skillQueued = 'meteor';
    this.prevDDown = dDown;
  }

  public getMoveVector(): MoveVector {
    let kbX = 0;
    let kbY = 0;

    if (this.cursors?.left.isDown) kbX -= 1;
    if (this.cursors?.right.isDown) kbX += 1;
    if (this.cursors?.up.isDown) kbY -= 1;
    if (this.cursors?.down.isDown) kbY += 1;

    if (kbX !== 0 && kbY !== 0) {
      const inv = 1 / Math.SQRT2;
      kbX *= inv;
      kbY *= inv;
    }

    if (kbX !== 0 || kbY !== 0) {
      return { x: kbX, y: kbY };
    }

    const touchMag = Math.hypot(this.touchMoveX, this.touchMoveY);
    if (touchMag > 0.12) {
      return { x: this.touchMoveX, y: this.touchMoveY };
    }

    return { x: 0, y: 0 };
  }

  public isDashing(): boolean {
    const shiftHeld = Boolean(this.keyShift?.isDown);
    const touchOuterRing = Math.hypot(this.touchMoveX, this.touchMoveY) > 0.92;
    return shiftHeld || this.touchDashHeld || touchOuterRing;
  }

  public consumeJumpPressed(): boolean {
    if (this.jumpQueued) {
      this.jumpQueued = false;
      return true;
    }
    return false;
  }

  public consumeAttackPressed(): boolean {
    if (this.attackQueued) {
      this.attackQueued = false;
      return true;
    }
    return false;
  }

  public consumeUppercutPressed(): boolean {
    if (this.uppercutQueued) {
      this.uppercutQueued = false;
      return true;
    }
    return false;
  }

  public consumeDodgePressed(): boolean {
    if (this.dodgeQueued) {
      this.dodgeQueued = false;
      return true;
    }
    return false;
  }

  public consumeUltPressed(): boolean {
    if (this.ultQueued) {
      this.ultQueued = false;
      return true;
    }
    return false;
  }

  public consumeSkillPressed(): SkillSlot | null {
    const slot = this.skillQueued;
    this.skillQueued = null;
    return slot;
  }
}
