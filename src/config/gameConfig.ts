export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;

export const WORLD_WIDTH = 3360;
export const FLOOR_MIN_Y = 420;
export const FLOOR_MAX_Y = 668;
export const ARENA_MARGIN_X = 64;

export const GRAVITY = 2150;

export type CharacterClass = 'knight' | 'assassin' | 'gunner';
export type GameMode = 'dungeon' | 'endless';

export interface ClassProfile {
  id: CharacterClass;
  name: string;
  subtitle: string;
  description: string;
  accentColor: number;
  accentHex: string;
  maxHp: number;
  maxMp: number;
  walkSpeedX: number;
  walkSpeedY: number;
  dashSpeedX: number;
  dashSpeedY: number;
  damageMult: number;
  attackSpeedMult: number;
  critBonus: number;
  ultName: string;
}

export const CLASS_PROFILES: Record<CharacterClass, ClassProfile> = {
  knight: {
    id: 'knight',
    name: '크림슨 나이트',
    subtitle: '대검 검사 · 밸런스형',
    description: '높은 체력과 넓은 대검 검기 3단 콤보, 강력한 충격파 스킬',
    accentColor: 0xe11d48,
    accentHex: '#fb7185',
    maxHp: 240,
    maxMp: 100,
    walkSpeedX: 280,
    walkSpeedY: 185,
    dashSpeedX: 520,
    dashSpeedY: 245,
    damageMult: 1.0,
    attackSpeedMult: 1.0,
    critBonus: 0,
    ultName: '크림슨 아포칼립스',
  },
  assassin: {
    id: 'assassin',
    name: '섀도우 어쌔신',
    subtitle: '쌍검 암살자 · 초고속 크리티컬',
    description: '압도적인 이동·공격 속도와 높은 치명타, 그림자 연격',
    accentColor: 0xa855f7,
    accentHex: '#d8b4fe',
    maxHp: 195,
    maxMp: 110,
    walkSpeedX: 340,
    walkSpeedY: 220,
    dashSpeedX: 620,
    dashSpeedY: 285,
    damageMult: 0.92,
    attackSpeedMult: 1.32,
    critBonus: 0.18,
    ultName: '팬텀 블레이드 스톰',
  },
  gunner: {
    id: 'gunner',
    name: '블러드 거너',
    subtitle: '쌍권총 거너 · 중원거리 화력',
    description: '빠른 에너지 탄환 연사와 근접 샷건 블래스트, 광역 폭격',
    accentColor: 0x0ea5e9,
    accentHex: '#7dd3fc',
    maxHp: 205,
    maxMp: 120,
    walkSpeedX: 295,
    walkSpeedY: 195,
    dashSpeedX: 540,
    dashSpeedY: 255,
    damageMult: 0.95,
    attackSpeedMult: 1.15,
    critBonus: 0.08,
    ultName: '오비탈 크림슨 캐논',
  },
};

export const PLAYER_CONFIG = {
  jumpVelocity: 740,
  airControlFactor: 0.92,
  mpRegenPerSec: 6.5,
  mpOnHit: 4,
  dodgeCooldown: 1.4,
  dodgeDuration: 0.3,
  dodgeSpeed: 640,
} as const;

export interface SkillMeta {
  key: 'A' | 'S' | 'D';
  name: string;
  mpCost: number;
  cooldown: number;
  color: number;
}

export const CLASS_SKILLS: Record<CharacterClass, Record<'wave' | 'spin' | 'meteor', SkillMeta>> = {
  knight: {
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
  },
  assassin: {
    wave: {
      key: 'A',
      name: '팬텀 대거',
      mpCost: 14,
      cooldown: 2.4,
      color: 0xc084fc,
    },
    spin: {
      key: 'S',
      name: '섀도우 스텝',
      mpCost: 22,
      cooldown: 4.8,
      color: 0x9333ea,
    },
    meteor: {
      key: 'D',
      name: '블레이드 댄스',
      mpCost: 38,
      cooldown: 9.0,
      color: 0xe879f9,
    },
  },
  gunner: {
    wave: {
      key: 'A',
      name: '플라즈마 샷건',
      mpCost: 16,
      cooldown: 3.0,
      color: 0x38bdf8,
    },
    spin: {
      key: 'S',
      name: '클러스터 수류탄',
      mpCost: 26,
      cooldown: 5.8,
      color: 0xf97316,
    },
    meteor: {
      key: 'D',
      name: '크림슨 레일건',
      mpCost: 42,
      cooldown: 9.5,
      color: 0xf43f5e,
    },
  },
};

export const SKILLS = CLASS_SKILLS.knight;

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
