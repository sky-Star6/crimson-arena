import type { CharacterClass } from '../config/gameConfig';

export type UpgradeKey = 'atk' | 'hp' | 'crit' | 'cdr';

export interface SaveData {
  gold: number;
  selectedClass: CharacterClass;
  bestEndlessWave: number;
  upgrades: Record<UpgradeKey, number>;
}

export interface UpgradeInfo {
  key: UpgradeKey;
  label: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export const UPGRADE_CATALOG: UpgradeInfo[] = [
  {
    key: 'atk',
    label: '공격력 강화',
    desc: '레벨당 피해량 +12%',
    maxLevel: 5,
    baseCost: 80,
    costStep: 70,
  },
  {
    key: 'hp',
    label: '최대 체력 강화',
    desc: '레벨당 최대 HP +35',
    maxLevel: 5,
    baseCost: 70,
    costStep: 65,
  },
  {
    key: 'crit',
    label: '치명타 강화',
    desc: '레벨당 크리티컬 +6%',
    maxLevel: 5,
    baseCost: 90,
    costStep: 80,
  },
  {
    key: 'cdr',
    label: '스킬 가속',
    desc: '레벨당 쿨타임 -8%',
    maxLevel: 5,
    baseCost: 100,
    costStep: 90,
  },
];

const STORAGE_KEY = 'crimson_arena_save_v1';

const DEFAULT_SAVE: SaveData = {
  gold: 100,
  selectedClass: 'knight',
  bestEndlessWave: 0,
  upgrades: {
    atk: 0,
    hp: 0,
    crit: 0,
    cdr: 0,
  },
};

/**
 * 골드·직업 선택·영구 강화·무한 투기장 최고 기록을 localStorage에 저장하는 매니저
 */
class SaveManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SAVE);
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return {
        gold: typeof parsed.gold === 'number' ? parsed.gold : DEFAULT_SAVE.gold,
        selectedClass:
          parsed.selectedClass === 'assassin' || parsed.selectedClass === 'gunner'
            ? parsed.selectedClass
            : 'knight',
        bestEndlessWave:
          typeof parsed.bestEndlessWave === 'number' ? parsed.bestEndlessWave : 0,
        upgrades: {
          atk: parsed.upgrades?.atk ?? 0,
          hp: parsed.upgrades?.hp ?? 0,
          crit: parsed.upgrades?.crit ?? 0,
          cdr: parsed.upgrades?.cdr ?? 0,
        },
      };
    } catch {
      return structuredClone(DEFAULT_SAVE);
    }
  }

  private persist(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  public getData(): SaveData {
    return this.data;
  }

  public setSelectedClass(cls: CharacterClass): void {
    this.data.selectedClass = cls;
    this.persist();
  }

  public addGold(amount: number): void {
    this.data.gold += Math.max(0, Math.round(amount));
    this.persist();
  }

  public updateBestWave(wave: number): void {
    if (wave > this.data.bestEndlessWave) {
      this.data.bestEndlessWave = wave;
      this.persist();
    }
  }

  public getUpgradeCost(key: UpgradeKey): number | null {
    const info = UPGRADE_CATALOG.find((u) => u.key === key);
    if (!info) return null;
    const lv = this.data.upgrades[key];
    if (lv >= info.maxLevel) return null;
    return info.baseCost + lv * info.costStep;
  }

  public buyUpgrade(key: UpgradeKey): boolean {
    const cost = this.getUpgradeCost(key);
    if (cost === null || this.data.gold < cost) return false;
    this.data.gold -= cost;
    this.data.upgrades[key] += 1;
    this.persist();
    return true;
  }

  public getBonuses(): {
    damageMult: number;
    bonusHp: number;
    critBonus: number;
    cooldownMult: number;
  } {
    const u = this.data.upgrades;
    return {
      damageMult: 1 + u.atk * 0.12,
      bonusHp: u.hp * 35,
      critBonus: u.crit * 0.06,
      cooldownMult: Math.max(0.55, 1 - u.cdr * 0.08),
    };
  }
}

export const saveManager = new SaveManager();
