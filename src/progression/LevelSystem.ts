import {
  ATTRIBUTE_POINTS_PER_LEVEL,
  DEFAULT_BALANCE_CURVE,
  SKILL_POINTS_PER_LEVEL,
  type BalanceCurveConfig,
} from './ProgressionConfig';
import type { ExperienceSystem } from './ExperienceSystem';

export interface LevelUpStep {
  previousLevel: number;
  newLevel: number;
  attributePointsGained: number;
  skillPointsGained: number;
}

/**
 * Sequential, duplicate-proof level progression controller.
 * Never skips levels silently and emits one LevelUpStep per individual level gained.
 */
export class LevelSystem {
  private level = 1;
  private readonly curve: BalanceCurveConfig;

  constructor(curve: BalanceCurveConfig = DEFAULT_BALANCE_CURVE) {
    this.curve = curve;
  }

  getLevel(): number {
    return this.level;
  }

  getMaxLevel(): number {
    return this.curve.maxLevel;
  }

  isMaxLevel(): boolean {
    return this.level >= this.curve.maxLevel;
  }

  /**
   * Consumes accumulated XP sequentially one level at a time until below next requirement
   * or at maxLevel. Returns an ordered list of individual level-up steps.
   */
  processPendingLevelUps(experience: ExperienceSystem): LevelUpStep[] {
    const steps: LevelUpStep[] = [];
    while (this.level < this.curve.maxLevel) {
      const req = experience.getRequiredForLevel(this.level);
      if (req <= 0 || experience.getXp() < req) {
        break;
      }
      if (!experience.spendXp(req)) {
        break;
      }
      const prev = this.level;
      this.level = prev + 1;
      steps.push({
        previousLevel: prev,
        newLevel: this.level,
        attributePointsGained: ATTRIBUTE_POINTS_PER_LEVEL,
        skillPointsGained: SKILL_POINTS_PER_LEVEL,
      });
    }
    return steps;
  }

  hydrate(level: number): void {
    if (!Number.isFinite(level)) {
      this.level = 1;
      return;
    }
    this.level = Math.max(1, Math.min(this.curve.maxLevel, Math.floor(level)));
  }

  reset(): void {
    this.level = 1;
  }
}
