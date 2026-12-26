import type { EnemyRewardEvent } from './EnemyTypes';

/**
 * Lightweight single-entry defeat & reward registry for Phase 7.
 * Prepares clean reward events without introducing permanent progression yet.
 */
export class EnemyLootSystem {
  private readonly rewardedIds = new Set<string>();
  private totalEncounterScore = 0;
  private defeatedCount = 0;

  registerDefeat(event: EnemyRewardEvent): boolean {
    if (this.rewardedIds.has(event.enemyId)) {
      return false;
    }
    this.rewardedIds.add(event.enemyId);
    this.totalEncounterScore += Math.max(0, Math.round(event.points));
    this.defeatedCount += 1;
    return true;
  }

  hasRegistered(enemyId: string): boolean {
    return this.rewardedIds.has(enemyId);
  }

  getTotalScore(): number {
    return this.totalEncounterScore;
  }

  getDefeatedCount(): number {
    return this.defeatedCount;
  }

  reset(): void {
    this.rewardedIds.clear();
    this.totalEncounterScore = 0;
    this.defeatedCount = 0;
  }
}
