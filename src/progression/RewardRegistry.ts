export interface RewardRegistrySnapshot {
  claimedRewardIds: string[];
  firstDefeatBossIds: string[];
  clearedEncounterIds: string[];
  claimedFirstBonusKeys: string[];
}

/**
 * Persistent duplicate-reward blocker keyed by stable reward identifiers.
 * Ensures repeated death events, encounter resets, UI replays, or reloads never duplicate rewards.
 */
export class RewardRegistry {
  private readonly claimedRewardIds = new Set<string>();
  private readonly firstDefeatBossIds = new Set<string>();
  private readonly clearedEncounterIds = new Set<string>();
  private readonly claimedFirstBonusKeys = new Set<string>();

  hasClaimed(rewardId: string): boolean {
    return this.claimedRewardIds.has(rewardId);
  }

  claim(rewardId: string): boolean {
    if (!rewardId || typeof rewardId !== 'string') return false;
    if (this.claimedRewardIds.has(rewardId)) return false;
    this.claimedRewardIds.add(rewardId);
    return true;
  }

  release(rewardId: string): void {
    this.claimedRewardIds.delete(rewardId);
  }

  hasClaimedFirstBonus(key: string): boolean {
    return this.claimedFirstBonusKeys.has(key);
  }

  claimFirstBonus(key: string): boolean {
    if (!key || typeof key !== 'string') return false;
    if (this.claimedFirstBonusKeys.has(key)) return false;
    this.claimedFirstBonusKeys.add(key);
    return true;
  }

  hasDefeatedBossFirstTime(bossId: string): boolean {
    return this.firstDefeatBossIds.has(bossId);
  }

  markBossDefeated(bossId: string): boolean {
    if (!bossId || this.firstDefeatBossIds.has(bossId)) return false;
    this.firstDefeatBossIds.add(bossId);
    this.claimedFirstBonusKeys.add(`boss_first:${bossId}`);
    return true;
  }

  hasClearedEncounter(encounterId: string): boolean {
    return this.clearedEncounterIds.has(encounterId);
  }

  markEncounterCleared(encounterId: string): boolean {
    if (!encounterId || this.clearedEncounterIds.has(encounterId)) return false;
    this.clearedEncounterIds.add(encounterId);
    this.claimedFirstBonusKeys.add(`encounter_first:${encounterId}`);
    return true;
  }

  snapshot(): RewardRegistrySnapshot {
    return {
      claimedRewardIds: Array.from(this.claimedRewardIds),
      firstDefeatBossIds: Array.from(this.firstDefeatBossIds),
      clearedEncounterIds: Array.from(this.clearedEncounterIds),
      claimedFirstBonusKeys: Array.from(this.claimedFirstBonusKeys),
    };
  }

  restore(snap: RewardRegistrySnapshot): void {
    this.hydrate(
      snap.claimedRewardIds,
      snap.firstDefeatBossIds,
      snap.clearedEncounterIds,
      snap.claimedFirstBonusKeys,
    );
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

  getClaimedFirstBonusKeys(): string[] {
    return Array.from(this.claimedFirstBonusKeys);
  }

  hydrate(
    claimedIds: unknown,
    bossIds: unknown,
    encounterIds: unknown,
    firstBonusKeys?: unknown,
  ): void {
    this.claimedRewardIds.clear();
    this.firstDefeatBossIds.clear();
    this.clearedEncounterIds.clear();
    this.claimedFirstBonusKeys.clear();

    if (Array.isArray(claimedIds)) {
      for (let i = 0; i < claimedIds.length; i++) {
        if (typeof claimedIds[i] === 'string' && claimedIds[i].trim()) {
          this.claimedRewardIds.add(claimedIds[i]);
        }
      }
    }
    if (Array.isArray(bossIds)) {
      for (let i = 0; i < bossIds.length; i++) {
        if (typeof bossIds[i] === 'string' && bossIds[i].trim()) {
          this.firstDefeatBossIds.add(bossIds[i]);
          this.claimedFirstBonusKeys.add(`boss_first:${bossIds[i]}`);
        }
      }
    }
    if (Array.isArray(encounterIds)) {
      for (let i = 0; i < encounterIds.length; i++) {
        if (typeof encounterIds[i] === 'string' && encounterIds[i].trim()) {
          this.clearedEncounterIds.add(encounterIds[i]);
          this.claimedFirstBonusKeys.add(`encounter_first:${encounterIds[i]}`);
        }
      }
    }
    if (Array.isArray(firstBonusKeys)) {
      for (let i = 0; i < firstBonusKeys.length; i++) {
        if (typeof firstBonusKeys[i] === 'string' && firstBonusKeys[i].trim()) {
          this.claimedFirstBonusKeys.add(firstBonusKeys[i]);
        }
      }
    }
  }

  reset(): void {
    this.claimedRewardIds.clear();
    this.firstDefeatBossIds.clear();
    this.clearedEncounterIds.clear();
    this.claimedFirstBonusKeys.clear();
  }
}
