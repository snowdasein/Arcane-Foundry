import { DEFAULT_BALANCE_CURVE, type BalanceCurveConfig, xpRequiredForLevel } from './ProgressionConfig';

/**
 * Manages non-negative, finite experience accumulation and progress calculation.
 */
export class ExperienceSystem {
  private xp = 0;
  private totalXpEarned = 0;
  private readonly curve: BalanceCurveConfig;

  constructor(curve: BalanceCurveConfig = DEFAULT_BALANCE_CURVE) {
    this.curve = curve;
  }

  getXp(): number {
    return this.xp;
  }

  getTotalXpEarned(): number {
    return this.totalXpEarned;
  }

  getRequiredForLevel(level: number): number {
    return xpRequiredForLevel(level, this.curve);
  }

  getProgressFraction(level: number): number {
    const req = this.getRequiredForLevel(level);
    if (req <= 0) return 1;
    return Math.max(0, Math.min(1, this.xp / req));
  }

  addXp(amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const gain = Math.round(amount);
    if (gain <= 0) return 0;
    this.xp += gain;
    this.totalXpEarned += gain;
    return gain;
  }

  spendXp(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    if (this.xp < amount) return false;
    this.xp -= amount;
    return true;
  }

  hydrate(xp: number, totalXpEarned: number): void {
    this.xp = Number.isFinite(xp) && xp >= 0 ? Math.floor(xp) : 0;
    this.totalXpEarned =
      Number.isFinite(totalXpEarned) && totalXpEarned >= this.xp
        ? Math.floor(totalXpEarned)
        : this.xp;
  }

  reset(): void {
    this.xp = 0;
    this.totalXpEarned = 0;
  }
}
