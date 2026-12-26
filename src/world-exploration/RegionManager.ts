import type {
  RegionDefinition,
  RegionId,
  RegionUnlockRequirement,
  WorldUnlockContext,
} from './WorldTypes';

export interface RegisterRegionResult {
  ok: boolean;
  reason?: string;
}

/**
 * Registry and unlock evaluator for Arcane Foundry world regions.
 * Enforces unique non-empty region IDs and tracks unlocked/visited region IDs.
 */
export class RegionManager {
  private readonly regions = new Map<RegionId, RegionDefinition>();
  private readonly unlockedIds = new Set<RegionId>();
  private readonly visitedIds = new Set<RegionId>();

  constructor(initialRegions: readonly RegionDefinition[] = []) {
    for (let i = 0; i < initialRegions.length; i++) {
      this.register(initialRegions[i]);
    }
  }

  register(def: RegionDefinition): RegisterRegionResult {
    const id = typeof def.id === 'string' ? def.id.trim() : '';
    if (!id) {
      return { ok: false, reason: 'Region ID must be a non-empty string.' };
    }
    if (this.regions.has(id)) {
      return { ok: false, reason: `Region ID "${id}" is already registered.` };
    }
    if (!def.displayName || !def.displayName.trim()) {
      return { ok: false, reason: `Region "${id}" requires a displayName.` };
    }
    this.regions.set(id, def);
    if (def.unlockedByDefault) {
      this.unlockedIds.add(id);
    }
    return { ok: true };
  }

  has(regionId: RegionId): boolean {
    return this.regions.has(regionId);
  }

  get(regionId: RegionId): RegionDefinition | undefined {
    return this.regions.get(regionId);
  }

  list(): RegionDefinition[] {
    return Array.from(this.regions.values());
  }

  getIds(): RegionId[] {
    return Array.from(this.regions.keys());
  }

  isUnlocked(regionId: RegionId): boolean {
    const def = this.regions.get(regionId);
    if (!def) return false;
    return def.unlockedByDefault || this.unlockedIds.has(regionId);
  }

  unlock(regionId: RegionId): boolean {
    if (!this.regions.has(regionId)) return false;
    if (this.unlockedIds.has(regionId)) return false;
    this.unlockedIds.add(regionId);
    return true;
  }

  getUnlockedIds(): RegionId[] {
    return Array.from(this.unlockedIds);
  }

  isVisited(regionId: RegionId): boolean {
    return this.visitedIds.has(regionId);
  }

  markVisited(regionId: RegionId): boolean {
    if (!this.regions.has(regionId)) return false;
    if (this.visitedIds.has(regionId)) return false;
    this.visitedIds.add(regionId);
    return true;
  }

  getVisitedIds(): RegionId[] {
    return Array.from(this.visitedIds);
  }

  getLockReason(regionId: RegionId): string | null {
    const def = this.regions.get(regionId);
    if (!def) return 'Unknown region.';
    if (this.isUnlocked(regionId)) return null;
    return def.unlockRequirement?.label ?? 'Locked region.';
  }

  /**
   * Evaluates whether a requirement is satisfied against live progression and discovery state.
   */
  static isRequirementMet(
    req: RegionUnlockRequirement | undefined,
    ctx: WorldUnlockContext,
  ): boolean {
    if (!req) return true;
    if (typeof req.minPlayerLevel === 'number' && ctx.playerLevel < req.minPlayerLevel) {
      return false;
    }
    if (req.requiredDiscoveries) {
      for (let i = 0; i < req.requiredDiscoveries.length; i++) {
        if (!ctx.discoveredPointIds.has(req.requiredDiscoveries[i])) {
          return false;
        }
      }
    }
    if (req.requiredVisitedRegions) {
      for (let i = 0; i < req.requiredVisitedRegions.length; i++) {
        if (!ctx.visitedRegionIds.has(req.requiredVisitedRegions[i])) {
          return false;
        }
      }
    }
    if (req.requiredBossDefeatedIds) {
      for (let i = 0; i < req.requiredBossDefeatedIds.length; i++) {
        if (!ctx.defeatedBossIds.has(req.requiredBossDefeatedIds[i])) {
          return false;
        }
      }
    }
    if (req.requiredElementMastery) {
      const level = ctx.elementMasteryLevels[req.requiredElementMastery.element] ?? 1;
      if (level < req.requiredElementMastery.minLevel) {
        return false;
      }
    }
    return true;
  }

  evaluateUnlocks(ctx: WorldUnlockContext): RegionId[] {
    const newlyUnlocked: RegionId[] = [];
    for (const def of this.regions.values()) {
      if (this.unlockedIds.has(def.id)) continue;
      if (def.unlockedByDefault || RegionManager.isRequirementMet(def.unlockRequirement, ctx)) {
        this.unlockedIds.add(def.id);
        newlyUnlocked.push(def.id);
      }
    }
    return newlyUnlocked;
  }

  hydrateState(unlockedIds: readonly RegionId[], visitedIds: readonly RegionId[]): void {
    this.unlockedIds.clear();
    this.visitedIds.clear();
    for (const def of this.regions.values()) {
      if (def.unlockedByDefault) {
        this.unlockedIds.add(def.id);
      }
    }
    for (let i = 0; i < unlockedIds.length; i++) {
      const id = unlockedIds[i];
      if (this.regions.has(id)) {
        this.unlockedIds.add(id);
      }
    }
    for (let i = 0; i < visitedIds.length; i++) {
      const id = visitedIds[i];
      if (this.regions.has(id)) {
        this.visitedIds.add(id);
      }
    }
  }

  reset(defaultRegionId: RegionId): void {
    this.unlockedIds.clear();
    this.visitedIds.clear();
    for (const def of this.regions.values()) {
      if (def.unlockedByDefault) {
        this.unlockedIds.add(def.id);
      }
    }
    if (this.regions.has(defaultRegionId)) {
      this.unlockedIds.add(defaultRegionId);
      this.visitedIds.add(defaultRegionId);
    }
  }
}
