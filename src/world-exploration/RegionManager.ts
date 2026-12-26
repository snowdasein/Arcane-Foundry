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

  private static isFiniteVec3(pos: { x: number; y: number; z: number } | undefined): boolean {
    return (
      Boolean(pos) &&
      typeof pos!.x === 'number' &&
      typeof pos!.y === 'number' &&
      typeof pos!.z === 'number' &&
      Number.isFinite(pos!.x) &&
      Number.isFinite(pos!.y) &&
      Number.isFinite(pos!.z)
    );
  }

  /**
   * Project-wide playable-bound convention (matches src/player/state.ts radial clamp):
   * inclusive circle centered at (0, 0) where hypot(x, z) <= arenaRadius.
   */
  static isWithinArenaBounds(
    pos: { x: number; y: number; z: number } | undefined,
    arenaRadius: number,
  ): boolean {
    if (
      !RegionManager.isFiniteVec3(pos) ||
      typeof arenaRadius !== 'number' ||
      !Number.isFinite(arenaRadius) ||
      arenaRadius <= 0
    ) {
      return false;
    }
    return Math.hypot(pos!.x, pos!.z) <= arenaRadius;
  }

  register(def: RegionDefinition): RegisterRegionResult {
    const id = typeof def?.id === 'string' ? def.id.trim() : '';
    if (!id) {
      return { ok: false, reason: 'Region ID must be a non-empty string.' };
    }
    if (this.regions.has(id)) {
      return { ok: false, reason: `Region ID "${id}" is already registered.` };
    }
    if (!def.displayName || !def.displayName.trim()) {
      return { ok: false, reason: `Region "${id}" requires a displayName.` };
    }
    if (typeof def.arenaRadius !== 'number' || !Number.isFinite(def.arenaRadius) || def.arenaRadius <= 0) {
      return { ok: false, reason: `Region "${id}" requires a positive finite arenaRadius.` };
    }
    if (!RegionManager.isFiniteVec3(def.defaultSpawn)) {
      return { ok: false, reason: `Region "${id}" requires a finite defaultSpawn.` };
    }
    if (!RegionManager.isWithinArenaBounds(def.defaultSpawn, def.arenaRadius)) {
      const dist = Math.hypot(def.defaultSpawn.x, def.defaultSpawn.z);
      return {
        ok: false,
        reason: `Region "${id}" defaultSpawn distance (${dist.toFixed(3)}) exceeds arenaRadius (${def.arenaRadius}).`,
      };
    }
    if (typeof def.defaultYaw !== 'number' || !Number.isFinite(def.defaultYaw)) {
      return { ok: false, reason: `Region "${id}" requires a finite defaultYaw.` };
    }

    const seenConnIds = new Set<string>();
    for (let i = 0; i < def.connections.length; i++) {
      const conn = def.connections[i];
      const connId = typeof conn?.id === 'string' ? conn.id.trim() : '';
      if (!connId || seenConnIds.has(connId)) {
        return { ok: false, reason: `Region "${id}" has an invalid or duplicate connection ID "${conn?.id}".` };
      }
      seenConnIds.add(connId);
      const targetId = typeof conn.targetRegionId === 'string' ? conn.targetRegionId.trim() : '';
      if (!targetId) {
        return { ok: false, reason: `Connection "${connId}" in region "${id}" requires a non-empty targetRegionId.` };
      }
      if (
        !RegionManager.isFiniteVec3(conn.entrancePosition) ||
        !RegionManager.isFiniteVec3(conn.destinationSpawn) ||
        typeof conn.destinationYaw !== 'number' ||
        !Number.isFinite(conn.destinationYaw)
      ) {
        return { ok: false, reason: `Connection "${connId}" in region "${id}" has non-finite coordinates.` };
      }
      if (
        conn.interactRadius !== undefined &&
        (typeof conn.interactRadius !== 'number' || !Number.isFinite(conn.interactRadius) || conn.interactRadius <= 0)
      ) {
        return { ok: false, reason: `Connection "${connId}" in region "${id}" requires a positive finite interactRadius.` };
      }
      const targetArenaRadius =
        targetId === id ? def.arenaRadius : this.regions.get(targetId)?.arenaRadius;
      if (
        targetArenaRadius !== undefined &&
        !RegionManager.isWithinArenaBounds(conn.destinationSpawn, targetArenaRadius)
      ) {
        const dist = Math.hypot(conn.destinationSpawn.x, conn.destinationSpawn.z);
        return {
          ok: false,
          reason: `Connection "${connId}" destinationSpawn distance (${dist.toFixed(3)}) exceeds target region "${targetId}" arenaRadius (${targetArenaRadius}).`,
        };
      }
    }

    const seenPointIds = new Set<string>();
    for (let i = 0; i < def.explorationPoints.length; i++) {
      const pt = def.explorationPoints[i];
      const ptId = typeof pt?.id === 'string' ? pt.id.trim() : '';
      if (!ptId || seenPointIds.has(ptId)) {
        return { ok: false, reason: `Region "${id}" has an invalid or duplicate exploration point ID "${pt?.id}".` };
      }
      if (pt.regionId !== id) {
        return {
          ok: false,
          reason: `Exploration point "${ptId}" regionId "${pt.regionId}" does not match owning region "${id}".`,
        };
      }
      if (!RegionManager.isFiniteVec3(pt.position)) {
        return { ok: false, reason: `Exploration point "${ptId}" in region "${id}" has non-finite position.` };
      }
      if (
        pt.interactRadius !== undefined &&
        (typeof pt.interactRadius !== 'number' || !Number.isFinite(pt.interactRadius) || pt.interactRadius <= 0)
      ) {
        return { ok: false, reason: `Exploration point "${ptId}" in region "${id}" requires a positive finite interactRadius.` };
      }
      seenPointIds.add(ptId);
    }

    this.regions.set(id, def);
    if (def.unlockedByDefault) {
      this.unlockedIds.add(id);
    }
    return { ok: true };
  }

  /**
   * Validates all registered region connections (including forward-referenced targets)
   * against their target region existence and inclusive arenaRadius bounds.
   */
  validateConnections(): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    for (const def of this.regions.values()) {
      for (let i = 0; i < def.connections.length; i++) {
        const conn = def.connections[i];
        const target = this.regions.get(conn.targetRegionId);
        if (!target) {
          errors.push(
            `Connection "${conn.id}" in "${def.id}" references unknown target region "${conn.targetRegionId}".`,
          );
          continue;
        }
        if (!RegionManager.isWithinArenaBounds(conn.destinationSpawn, target.arenaRadius)) {
          const dist = RegionManager.isFiniteVec3(conn.destinationSpawn)
            ? Math.hypot(conn.destinationSpawn.x, conn.destinationSpawn.z).toFixed(3)
            : 'non-finite';
          errors.push(
            `Connection "${conn.id}" destinationSpawn (${dist}) violates target region "${target.id}" arenaRadius (${target.arenaRadius}).`,
          );
        }
        if (typeof conn.destinationYaw !== 'number' || !Number.isFinite(conn.destinationYaw)) {
          errors.push(`Connection "${conn.id}" in "${def.id}" has non-finite destinationYaw.`);
        }
      }
    }
    return { ok: errors.length === 0, errors };
  }

  getAllExplorationPointIds(): Set<string> {
    const ids = new Set<string>();
    for (const def of this.regions.values()) {
      for (let i = 0; i < def.explorationPoints.length; i++) {
        ids.add(def.explorationPoints[i].id);
      }
    }
    return ids;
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
