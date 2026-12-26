import type { DefeatAttribution } from '../combat/DamageAttribution';
import type { BossConfig, BossRewardEvent } from './BossTypes';

/**
 * Single-entry defeat & reward registry for boss encounters.
 * Prevents duplicate rewards across simultaneous hits, death frames, or encounter resets.
 */
export class BossRewardSystem {
  private readonly grantedEncounterKeys = new Set<string>();
  private readonly rewardedBossIds = new Set<string>();
  private totalScore = 0;
  private totalDefeats = 0;

  registerDefeat(
    config: BossConfig,
    encounterRunId: number,
    attribution?: DefeatAttribution,
  ): BossRewardEvent | null {
    const key = `${config.id}#${encounterRunId}`;
    if (this.grantedEncounterKeys.has(key)) {
      return null;
    }
    this.grantedEncounterKeys.add(key);
    this.rewardedBossIds.add(config.id);
    const points = Math.max(0, Math.round(config.reward.points));
    this.totalScore += points;
    this.totalDefeats += 1;

    return {
      rewardId: `reward_${config.id}_${encounterRunId}`,
      bossId: config.id,
      bossName: config.name,
      title: config.reward.title,
      points,
      lootTags: [...config.reward.lootTags],
      timestampMs: Date.now(),
      attribution,
    };
  }

  hasDefeated(bossId: string): boolean {
    return this.rewardedBossIds.has(bossId);
  }

  getTotalScore(): number {
    return this.totalScore;
  }

  getDefeatedCount(): number {
    return this.totalDefeats;
  }

  resetEncounterRewards(): void {
    // Encounter reset keeps unique rewarded run history so resetting never duplicates the same run reward,
    // while allowing a brand-new encounter run ID to reward once on legitimate defeat.
  }

  hardReset(): void {
    this.grantedEncounterKeys.clear();
    this.rewardedBossIds.clear();
    this.totalScore = 0;
    this.totalDefeats = 0;
  }
}
