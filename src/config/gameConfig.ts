export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;

export const WORLD_WIDTH = 3360;
export const FLOOR_MIN_Y = 420;
export const FLOOR_MAX_Y = 668;
export const ARENA_MARGIN_X = 64;

export const GRAVITY = 2150;

export const PLAYER_CONFIG = {
  walkSpeedX: 280,
  walkSpeedY: 185,
  dashSpeedX: 520,
  dashSpeedY: 245,
  jumpVelocity: 740,
  airControlFactor: 0.92,
  mpRegenPerSec: 6,
  mpOnHit: 4,
} as const;

export interface SkillMeta {
  key: 'A' | 'S' | 'D';
  name: string;
  mpCost: number;
  cooldown: number;
  color: number;
}

export const SKILLS: Record<'wave' | 'spin' | 'meteor', SkillMeta> = {
  wave: {
    key: 'A',
    name: '슬래시 웨이브',
    mpCost: 18,
    cooldown: 3.5,
    color: 0xf43f5e,
  },
  spin: {
    key: 'S',
    name: '스핀 슬래시',
    mpCost: 26,
    cooldown: 6.0,
    color: 0xa855f7,
  },
  meteor: {
    key: 'D',
    name: '메테오 슬램',
    mpCost: 40,
    cooldown: 10.0,
    color: 0xf59e0b,
  },
};

export interface RoomConfig {
  id: number;
  title: string;
  minX: number;
  maxX: number;
  triggerX: number;
  isBossRoom: boolean;
}

export const DUNGEON_ROOMS: RoomConfig[] = [
  {
    id: 1,
    title: 'ROOM 1 — 투기장 입구',
    minX: 0,
    maxX: 1280,
    triggerX: 0,
    isBossRoom: false,
  },
  {
    id: 2,
    title: 'ROOM 2 — 핏빛 회랑',
    minX: 1040,
    maxX: 2320,
    triggerX: 1180,
    isBossRoom: false,
  },
  {
    id: 3,
    title: 'BOSS — 오크 워로드의 제단',
    minX: 2080,
    maxX: WORLD_WIDTH,
    triggerX: 2220,
    isBossRoom: true,
  },
];
