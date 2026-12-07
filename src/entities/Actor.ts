import Phaser from 'phaser';
import {
  ARENA_MARGIN_X,
  FLOOR_MAX_Y,
  FLOOR_MIN_Y,
  GRAVITY,
  WORLD_WIDTH,
} from '../config/gameConfig';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const DEFAULT_WORLD_BOUNDS: WorldBounds = {
  minX: ARENA_MARGIN_X,
  maxX: WORLD_WIDTH - ARENA_MARGIN_X,
  minY: FLOOR_MIN_Y,
  maxY: FLOOR_MAX_Y,
};

/**
 * 2.5D 벨트스크롤 액터 기반 클래스
 * - (x, y)는 바닥 평면 좌표, z >= 0은 공중 높이
 * - 그림자는 (x, y)에, 캐릭터 비주얼은 (x, y - z)에 렌더링
 * - depth = y로 실시간 앞뒤 정렬
 */
export class Actor {
  public readonly scene: Phaser.Scene;

  public x: number;
  public y: number;
  public z = 0;

  public vx = 0;
  public vy = 0;
  public vz = 0;

  public facing: 1 | -1 = 1;

  public readonly shadow: Phaser.GameObjects.Ellipse;
  public readonly visual: Phaser.GameObjects.Container;

  protected shadowBaseWidth = 62;
  protected shadowBaseHeight = 20;
  protected wasGrounded = true;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    this.scene = scene;
    this.x = x;
    this.y = y;

    this.shadow = scene.add.ellipse(
      x,
      y,
      this.shadowBaseWidth,
      this.shadowBaseHeight,
      0x000000,
      0.45,
    );
    this.visual = scene.add.container(x, y);

    this.syncVisuals();
  }

  public isGrounded(): boolean {
    return this.z <= 0.001;
  }

  public updatePhysics(dt: number, bounds: WorldBounds = DEFAULT_WORLD_BOUNDS): void {
    this.wasGrounded = this.isGrounded();

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.z > 0 || this.vz > 0) {
      this.z += this.vz * dt;
      this.vz -= GRAVITY * dt;

      if (this.z <= 0) {
        this.z = 0;
        const impactSpeed = Math.abs(this.vz);
        this.vz = 0;
        if (!this.wasGrounded) {
          this.onLand(impactSpeed);
        }
      }
    }

    this.x = Phaser.Math.Clamp(this.x, bounds.minX, bounds.maxX);
    this.y = Phaser.Math.Clamp(this.y, bounds.minY, bounds.maxY);

    this.syncVisuals();
  }

  public syncVisuals(): void {
    this.shadow.setPosition(this.x, this.y);
    this.shadow.setDepth(this.y - 1);

    const heightFactor = Phaser.Math.Clamp(1 - this.z / 340, 0.42, 1);
    this.shadow.setScale(heightFactor, heightFactor);
    this.shadow.setAlpha(0.45 * heightFactor);

    this.visual.setPosition(this.x, this.y - this.z);
    this.visual.setDepth(this.y);
  }

  protected onLand(_impactSpeed: number): void {
    // Subclasses override for landing animation / particles
  }

  public destroy(): void {
    this.shadow.destroy();
    this.visual.destroy();
  }
}
