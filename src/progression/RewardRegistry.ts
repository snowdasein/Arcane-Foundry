/**
 * Persistent duplicate-reward blocker keyed by stable reward identifiers.
 * Ensures repeated death events, encounter resets, UI replays, or reloads never duplicate rewards.
 */
export class RewardRegistry {
  private readonly claimedRewardIds = new Set<string>();
  private readonly firstDefeatBossIds = new Set<string>();
  private readonly clearedEncounterIds = new Set<string>();

  hasClaimed(rewardId: string): boolean {
    return this.claimedRewardIds.has(rewardId);
  }

  claim(rewardId: string): boolean {
    if (!rewardId || typeof rewardId !== 'string') return false;
    if (this.claimedRewardIds.has(rewardId)) return false;
    this.claimedRewardIds.add(rewardId);
    return true;
  }

  hasDefeatedBossFirstTime(bossId: string): boolean {
    return this.firstDefeatBossIds.has(bossId);
  }

  markBossDefeated(bossId: string): boolean {
    if (!bossId || this.firstDefeatBossIds.has(bossId)) return false;
    this.firstDefeatBossIds.add(bossId);
    return true;
  }

  hasClearedEncounter(encounterId: string): boolean {
    return this.clearedEncounterIds.has(encounterId);
  }

  markEncounterCleared(encounterId: string): boolean {
    if (!encounterId || this.clearedEncounterIds.has(encounterId)) return false;
    this.clearedEncounterIds.add(encounterId);
    return true;
  }

  getClaimedIds(): string[] {
    return Array.from(this.claimedRewardIds);
  }

  getClaimedCount(): number {
    return this.claimedRewardIds.size;
  }

  getFirstDefeatBossIds(): string[] {
    return Array.from(this.firstDefeatBossIds);
  }

  getFirstDefeatBossSet(): ReadonlySet<string> {
    return this.firstDefeatBossIds;
  }

  getClearedEncounterIds(): string[] {
    return Array.from(this.clearedEncounterIds);
  }

  getClearedEncounterSet(): ReadonlySet<string> {
    return this.clearedEncounterIds;
  }

  hydrate(claimedIds: unknown, bossIds: unknown, encounterIds: unknown): void {
    this.claimedRewardIds.clear();
    this.firstDefeatBossIds.clear();
    this.clearedEncounterIds.clear();

    if (Array.isArray(claimedIds)) {
      for (let i = 0; i < claimedIds.length; i++) {
        if (typeof claimedIds[i] === 'string' && claimedIds[i]) {
          this.claimedRewardIds.add(claimedIds[i]);
        }
      }
    }
    if (Array.isArray(bossIds)) {
      for (let i = 0; i < bossIds.length; i++) {
        if (typeof bossIds[i] === 'string' && bossIds[i]) {
          this.firstDefeatBossIds.add(bossIds[i]);
        }
      }
    }
    if (Array.isArray(encounterIds)) {
      for (let i = 0; i < encounterIds.length; i++) {
        if (typeof encounterIds[i] === 'string' && encounterIds[i]) {
          this.clearedEncounterIds.add(encounterIds[i]);
        }
      }
    }
  }

  reset(): void {
    this.claimedRewardIds.clear();
    this.firstDefeatBossIds.clear();
    this.clearedEncounterIds.clear();
  }
}
