import Phaser from 'phaser';
import { Actor, WorldBounds } from './Actor';

export type DropKind = 'hp' | 'mp' | 'gold';

/**
 * 몬스터 처치 시 바닥에 떨어지는 2.5D 아이템 (HP 포션 / MP 포션 / 골드)
 */
export class DropItem extends Actor {
  public readonly kind: DropKind;
  public readonly amount: number;
  public collected = false;

  private animTime = 0;
  private lifetime = 16;

  constructor(scene: Phaser.Scene, x: number, y: number, kind: DropKind, amount: number) {
    super(scene, x, y);
    this.kind = kind;
    this.amount = amount;
    this.shadowBaseWidth = 26;
    this.shadowBaseHeight = 10;

    // Pop upward with slight random scatter
    this.z = 26;
    this.vz = Phaser.Math.Between(340, 470);
    this.vx = Phaser.Math.Between(-95, 95);
    this.vy = Phaser.Math.Between(-35, 35);

    const g = scene.add.graphics();
    if (kind === 'hp') {
      // Crimson HP Potion bottle
      g.fillStyle(0xfef2f2, 0.9);
      g.fillRect(-4, -28, 8, 7);
      g.fillStyle(0xe11d48, 1);
      g.fillCircle(0, -14, 11);
      g.fillStyle(0xfda4af, 0.8);
      g.fillCircle(-3, -17, 3);
    } else if (kind === 'mp') {
      // Azure MP Potion bottle
      g.fillStyle(0xe0f2fe, 0.9);
      g.fillRect(-4, -28, 8, 7);
      g.fillStyle(0x0284c7, 1);
      g.fillCircle(0, -14, 11);
      g.fillStyle(0x7dd3fc, 0.8);
      g.fillCircle(-3, -17, 3);
    } else {
      // Gleaming Gold Coin
      g.fillStyle(0xf59e0b, 1);
      g.fillCircle(0, -14, 10);
      g.lineStyle(2, 0xfef08a, 1);
      g.strokeCircle(0, -14, 7);
    }

    this.visual.add(g);
    this.syncVisuals();
  }

  public isExpired(): boolean {
    return this.collected || this.lifetime <= 0;
  }

  public update(dt: number, playerX: number, playerY: number, bounds: WorldBounds): boolean {
    if (this.collected) return false;

    this.animTime += dt;
    this.lifetime -= dt;

    if (this.isGrounded()) {
      this.vx = Phaser.Math.Linear(this.vx, 0, Math.min(1, 10 * dt));
      this.vy = Phaser.Math.Linear(this.vy, 0, Math.min(1, 10 * dt));
    }

    // Gentle magnetic pull when player approaches
    const dx = playerX - this.x;
    const dy = playerY - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 130 && this.animTime > 0.25) {
      const pull = 340 * dt;
      this.x += (dx / Math.max(1, dist)) * pull;
      this.y += (dy / Math.max(1, dist)) * pull;
    }

    this.updatePhysics(dt, bounds);

    // Floating bob animation once settled
    if (this.isGrounded()) {
      this.visual.y = this.y - 4 - Math.sin(this.animTime * 6) * 4;
    }

    if (this.lifetime < 3) {
      this.visual.setAlpha(Math.floor(this.lifetime * 10) % 2 === 0 ? 0.35 : 1);
    }

    if (dist < 38 && this.animTime > 0.2) {
      this.collected = true;
      return true;
    }
    return false;
  }
}
