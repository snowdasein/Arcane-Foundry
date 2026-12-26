import { ExplorationTracker } from './ExplorationTracker';
import { InteractionFramework } from './InteractionFramework';
import { REGION_DEFINITIONS } from './RegionDefinitions';
import { RegionManager } from './RegionManager';
import { LocalWorldStorage, WORLD_SCHEMA_VERSION } from './WorldStorage';
import {
  isGenericWorldInteractableKind,
  type DiscoveryResult,
  type InteractableInstance,
  type InteractionResult,
  type RegionDefinition,
  type RegionId,
  type TransitionResult,
  type Vec3Position,
  type WorldConnectionSnapshot,
  type WorldEvent,
  type WorldSaveData,
  type WorldSnapshot,
  type WorldStorageAdapter,
  type WorldUnlockContext,
} from './WorldTypes';

export interface WorldManagerOptions {
  regions?: readonly RegionDefinition[];
  initialRegionId?: RegionId;
  storage?: WorldStorageAdapter;
  persistDebounceMs?: number;
  autoHydrate?: boolean;
}

const DEFAULT_REGION_ID: RegionId = 'sanctum_courtyard';

/**
 * Pure simulation coordinator for Arcane Foundry world exploration:
 * manages region registry, active region transitions, unlock rules, discovery state,
 * reusable proximity interactions, and debounced isolated persistence.
 */
export class WorldManager {
  public readonly regions: RegionManager;
  public readonly exploration = new ExplorationTracker();
  public readonly interactions = new InteractionFramework();

  private readonly storage: WorldStorageAdapter;
  private readonly defaultRegionId: RegionId;
  private readonly persistDebounceMs: number;
  private readonly listeners = new Set<(event: WorldEvent) => void>();

  private currentRegionId: RegionId;
  private nearbyInteractable: InteractableInstance | null = null;
  private lastUnlockContext: WorldUnlockContext = {
    playerLevel: 1,
    defeatedBossIds: new Set<string>(),
    elementMasteryLevels: {},
    discoveredPointIds: new Set<string>(),
    visitedRegionIds: new Set<string>(),
  };

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPersist = false;
  private saveBlockedByFutureVersion = false;
  private lastSavedSignature: string | null = null;
  private externalInteractablesProvider: ((regionId: RegionId) => InteractableInstance[]) | null = null;

  constructor(options: WorldManagerOptions = {}) {
    const initialRegions = options.regions ?? REGION_DEFINITIONS;
    this.regions = new RegionManager(initialRegions);
    this.defaultRegionId =
      options.initialRegionId && this.regions.has(options.initialRegionId)
        ? options.initialRegionId
        : initialRegions[0]?.id ?? DEFAULT_REGION_ID;
    this.currentRegionId = this.defaultRegionId;
    this.regions.unlock(this.defaultRegionId);
    this.regions.markVisited(this.defaultRegionId);

    this.storage = options.storage ?? new LocalWorldStorage();
    this.persistDebounceMs = Math.max(0, options.persistDebounceMs ?? 400);

    // Stage 1 built-in interaction handlers (extensible for NPCs, quests, mechanisms, puzzles)
    this.interactions.registerHandler('region_entrance', (target) => {
      if (!target.targetRegionId) {
        return {
          ok: false,
          kind: target.kind,
          interactableId: target.id,
          message: 'This passage has no destination.',
          reason: 'Missing targetRegionId.',
        };
      }
      const res = this.transitionToRegion(target.targetRegionId, target.connectionId);
      if (!res.ok) {
        return {
          ok: false,
          kind: target.kind,
          interactableId: target.id,
          message: res.reason ?? 'Region is locked.',
          reason: res.reason,
          transition: res,
        };
      }
      const dest = this.regions.get(target.targetRegionId);
      return {
        ok: true,
        kind: target.kind,
        interactableId: target.id,
        message: `Entered ${dest?.displayName ?? target.targetRegionId}.`,
        transition: res,
      };
    });

    this.interactions.registerHandler('exploration_point', (target) => {
      const pointId = target.explorationPointId ?? target.id;
      const res = this.discoverPoint(pointId);
      if (!res.ok) {
        return {
          ok: false,
          kind: target.kind,
          interactableId: target.id,
          message: res.reason ?? 'Unable to inspect landmark.',
          reason: res.reason,
          discovery: res,
        };
      }
      return {
        ok: true,
        kind: target.kind,
        interactableId: target.id,
        message: res.newlyDiscovered
          ? `Discovered: ${res.name}`
          : `${res.name} (already discovered)`,
        discovery: res,
      };
    });

    if (options.autoHydrate !== false) {
      const loaded = this.storage.load();
      if (loaded.futureVersionRejected) {
        this.saveBlockedByFutureVersion = true;
        this.emit({
          type: 'storage_warning',
          message: loaded.errors[0] ?? 'Newer world save detected; original save preserved.',
        });
      } else if (loaded.ok && loaded.data) {
        const sanitizedCount = this.hydrateFromSave(loaded.data);
        if (!loaded.migrated && sanitizedCount === 0 && loaded.warnings.length === 0) {
          this.lastSavedSignature = this.computeSaveSignature(this.toSaveData());
        }
      } else if (!loaded.ok && loaded.errors.length > 0) {
        this.emit({
          type: 'storage_warning',
          message: loaded.errors[0],
        });
      }
    }
  }

  onEvent(listener: (event: WorldEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: WorldEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  getCurrentRegionId(): RegionId {
    return this.currentRegionId;
  }

  getCurrentRegion(): RegionDefinition {
    const def = this.regions.get(this.currentRegionId) ?? this.regions.get(this.defaultRegionId);
    if (!def) {
      throw new Error(`No registered region found for "${this.currentRegionId}".`);
    }
    return def;
  }

  isSaveBlockedByFutureVersion(): boolean {
    return this.saveBlockedByFutureVersion;
  }

  /**
   * Updates progression context used to evaluate region unlock rules.
   */
  syncUnlockContext(
    partial: Pick<WorldUnlockContext, 'playerLevel' | 'defeatedBossIds' | 'elementMasteryLevels'>,
  ): RegionId[] {
    this.lastUnlockContext = {
      playerLevel: partial.playerLevel,
      defeatedBossIds: new Set(partial.defeatedBossIds),
      elementMasteryLevels: { ...partial.elementMasteryLevels },
      discoveredPointIds: this.exploration.getDiscoveredSet(),
      visitedRegionIds: new Set(this.regions.getVisitedIds()),
    };
    const unlocked = this.regions.evaluateUnlocks(this.lastUnlockContext);
    for (let i = 0; i < unlocked.length; i++) {
      const id = unlocked[i];
      const def = this.regions.get(id);
      this.emit({ type: 'region_unlocked', regionId: id, name: def?.displayName ?? id });
    }
    if (unlocked.length > 0) {
      this.schedulePersist();
    }
    return unlocked;
  }

  private reevaluateUnlocks(): RegionId[] {
    const ctx: WorldUnlockContext = {
      playerLevel: this.lastUnlockContext.playerLevel,
      defeatedBossIds: this.lastUnlockContext.defeatedBossIds,
      elementMasteryLevels: this.lastUnlockContext.elementMasteryLevels,
      discoveredPointIds: this.exploration.getDiscoveredSet(),
      visitedRegionIds: new Set(this.regions.getVisitedIds()),
    };
    const unlocked = this.regions.evaluateUnlocks(ctx);
    for (let i = 0; i < unlocked.length; i++) {
      const id = unlocked[i];
      const def = this.regions.get(id);
      this.emit({ type: 'region_unlocked', regionId: id, name: def?.displayName ?? id });
    }
    return unlocked;
  }

  unlockRegion(regionId: RegionId): boolean {
    const changed = this.regions.unlock(regionId);
    if (changed) {
      const def = this.regions.get(regionId);
      this.emit({ type: 'region_unlocked', regionId, name: def?.displayName ?? regionId });
      this.schedulePersist();
    }
    return changed;
  }

  transitionToRegion(targetRegionId: RegionId, connectionId?: string): TransitionResult {
    const fromRegionId = this.currentRegionId;
    const targetDef = this.regions.get(targetRegionId);
    if (!targetDef) {
      return {
        ok: false,
        fromRegionId,
        toRegionId: targetRegionId,
        spawn: { x: 0, y: 0, z: 0 },
        yaw: 0,
        reason: `Region "${targetRegionId}" does not exist.`,
      };
    }

    const fromDef = this.regions.get(fromRegionId);
    let matchingConn = undefined;
    if (connectionId !== undefined) {
      const cleanConnId = typeof connectionId === 'string' ? connectionId.trim() : '';
      if (!cleanConnId) {
        return {
          ok: false,
          fromRegionId,
          toRegionId: targetRegionId,
          spawn: { x: 0, y: 0, z: 0 },
          yaw: 0,
          reason: 'Connection ID must be a non-empty string when provided.',
        };
      }
      const found = fromDef?.connections.find((c) => c.id === cleanConnId);
      if (!found) {
        return {
          ok: false,
          fromRegionId,
          toRegionId: targetRegionId,
          spawn: { x: 0, y: 0, z: 0 },
          yaw: 0,
          reason: `Connection "${cleanConnId}" does not exist in active region "${fromRegionId}".`,
        };
      }
      if (found.targetRegionId !== targetRegionId) {
        return {
          ok: false,
          fromRegionId,
          toRegionId: targetRegionId,
          spawn: { x: 0, y: 0, z: 0 },
          yaw: 0,
          reason: `Connection "${cleanConnId}" targets region "${found.targetRegionId}", not requested destination "${targetRegionId}".`,
        };
      }
      matchingConn = found;
    } else {
      matchingConn = fromDef?.connections.find((c) => c.targetRegionId === targetRegionId);
    }

    if (!this.regions.isUnlocked(targetRegionId)) {
      const reason = this.regions.getLockReason(targetRegionId) ?? 'Region is locked.';
      this.emit({
        type: 'region_locked_denied',
        regionId: targetRegionId,
        name: targetDef.displayName,
        reason,
      });
      return {
        ok: false,
        fromRegionId,
        toRegionId: targetRegionId,
        spawn: { ...targetDef.defaultSpawn },
        yaw: targetDef.defaultYaw,
        reason,
      };
    }

    const rawSpawn = matchingConn ? matchingConn.destinationSpawn : targetDef.defaultSpawn;
    const rawYaw = matchingConn ? matchingConn.destinationYaw : targetDef.defaultYaw;
    if (!RegionManager.isWithinArenaBounds(rawSpawn, targetDef.arenaRadius)) {
      const label = matchingConn ? `connection "${matchingConn.id}" destinationSpawn` : `region "${targetRegionId}" defaultSpawn`;
      return {
        ok: false,
        fromRegionId,
        toRegionId: targetRegionId,
        spawn: { x: 0, y: 0, z: 0 },
        yaw: 0,
        reason: `Invalid spawn: ${label} is non-finite or outside destination arenaRadius (${targetDef.arenaRadius}).`,
      };
    }
    if (typeof rawYaw !== 'number' || !Number.isFinite(rawYaw)) {
      return {
        ok: false,
        fromRegionId,
        toRegionId: targetRegionId,
        spawn: { x: 0, y: 0, z: 0 },
        yaw: 0,
        reason: `Invalid yaw for transition to region "${targetRegionId}".`,
      };
    }

    const spawn = { ...rawSpawn };
    const yaw = rawYaw;

    if (fromRegionId === targetRegionId) {
      return {
        ok: true,
        fromRegionId,
        toRegionId: targetRegionId,
        spawn,
        yaw,
        alreadyInRegion: true,
      };
    }

    this.currentRegionId = targetRegionId;
    const firstVisit = this.regions.markVisited(targetRegionId);
    this.nearbyInteractable = null;
    this.reevaluateUnlocks();
    this.schedulePersist();
    this.emit({
      type: 'region_changed',
      fromRegionId,
      toRegionId: targetRegionId,
      toName: targetDef.displayName,
      firstVisit,
    });

    return {
      ok: true,
      fromRegionId,
      toRegionId: targetRegionId,
      spawn,
      yaw,
    };
  }

  discoverPoint(pointId: string): DiscoveryResult {
    const cleanId = typeof pointId === 'string' ? pointId.trim() : '';
    if (!cleanId) {
      return {
        ok: false,
        pointId: typeof pointId === 'string' ? pointId : '',
        regionId: this.currentRegionId,
        name: typeof pointId === 'string' ? pointId : '',
        newlyDiscovered: false,
        newlyUnlockedRegions: [],
        reason: 'Exploration point ID must be a non-empty string.',
      };
    }

    if (!this.regions.isUnlocked(this.currentRegionId)) {
      return {
        ok: false,
        pointId: cleanId,
        regionId: this.currentRegionId,
        name: cleanId,
        newlyDiscovered: false,
        newlyUnlockedRegions: [],
        reason: `Active region "${this.currentRegionId}" is locked.`,
      };
    }

    const currentRegion = this.getCurrentRegion();
    const found = currentRegion.explorationPoints.find((pt) => pt.id === cleanId);
    if (!found) {
      const elsewhere = this.findExplorationPoint(cleanId);
      const reason = elsewhere
        ? this.regions.isUnlocked(elsewhere.regionId)
          ? `Exploration point "${cleanId}" belongs to region "${elsewhere.regionId}", not active region "${this.currentRegionId}".`
          : `Exploration point "${cleanId}" belongs to locked region "${elsewhere.regionId}".`
        : `Exploration point "${cleanId}" is not registered in active region "${this.currentRegionId}".`;
      return {
        ok: false,
        pointId: cleanId,
        regionId: this.currentRegionId,
        name: elsewhere?.name ?? cleanId,
        newlyDiscovered: false,
        newlyUnlockedRegions: [],
        reason,
      };
    }

    const newlyDiscovered = this.exploration.discoverPoint(cleanId);
    let newlyUnlockedRegions: RegionId[] = [];
    if (newlyDiscovered) {
      newlyUnlockedRegions = this.reevaluateUnlocks();
      this.schedulePersist();
      this.emit({
        type: 'point_discovered',
        pointId: found.id,
        regionId: found.regionId,
        name: found.name,
      });
    }

    return {
      ok: true,
      pointId: found.id,
      regionId: found.regionId,
      name: found.name,
      newlyDiscovered,
      newlyUnlockedRegions,
    };
  }

  private findExplorationPoint(pointId: string) {
    const all = this.regions.list();
    for (let i = 0; i < all.length; i++) {
      const pts = all[i].explorationPoints;
      for (let j = 0; j < pts.length; j++) {
        if (pts[j].id === pointId) return pts[j];
      }
    }
    return undefined;
  }

  completeObjective(objectiveId: string): boolean {
    const added = this.exploration.completeObjective(objectiveId);
    if (added) {
      this.schedulePersist();
      this.emit({ type: 'objective_completed', objectiveId });
    }
    return added;
  }

  setRegionFlag(regionId: RegionId, key: string, value: boolean): boolean {
    if (!this.regions.has(regionId)) return false;
    const changed = this.exploration.setFlag(regionId, key, value);
    if (changed) {
      this.schedulePersist();
      this.emit({ type: 'flag_set', regionId, key, value });
    }
    return changed;
  }

  setExternalInteractablesProvider(
    provider: ((regionId: RegionId) => InteractableInstance[]) | null,
  ): void {
    this.externalInteractablesProvider = provider;
  }

  getActiveInteractables(regionId: RegionId = this.currentRegionId): InteractableInstance[] {
    const region = this.regions.get(regionId);
    if (!region) return [];
    const list: InteractableInstance[] = [];

    for (let i = 0; i < region.connections.length; i++) {
      const conn = region.connections[i];
      const target = this.regions.get(conn.targetRegionId);
      const unlocked = this.regions.isUnlocked(conn.targetRegionId);
      const lockReason = unlocked ? undefined : this.regions.getLockReason(conn.targetRegionId) ?? undefined;
      list.push({
        id: conn.id,
        kind: 'region_entrance',
        regionId,
        label: conn.label,
        subtitle: target?.displayName ?? conn.targetRegionId,
        position: conn.entrancePosition,
        radius: conn.interactRadius ?? 2.8,
        locked: !unlocked,
        lockReason,
        targetRegionId: conn.targetRegionId,
        connectionId: conn.id,
      });
    }

    for (let i = 0; i < region.explorationPoints.length; i++) {
      const pt = region.explorationPoints[i];
      const discovered = this.exploration.isDiscovered(pt.id);
      list.push({
        id: pt.id,
        kind: 'exploration_point',
        regionId,
        label: pt.name,
        subtitle: discovered ? 'Discovered' : 'Inspect Landmark',
        position: pt.position,
        radius: pt.interactRadius ?? 2.6,
        explorationPointId: pt.id,
        discovered,
      });
    }

    if (this.externalInteractablesProvider) {
      const extras = this.externalInteractablesProvider(regionId);
      for (let i = 0; i < extras.length; i++) {
        const item = extras[i];
        if (item && item.regionId === regionId) {
          list.push(item);
        }
      }
    }

    return list;
  }

  /**
   * Evaluates player proximity against active interactables.
   * Returns `true` only when the highlighted interactable changed (prevents 60Hz React churn).
   */
  updateNearbyInteractable(
    playerPos: Vec3Position,
    lookDirX?: number,
    lookDirZ?: number,
  ): boolean {
    const prev = this.nearbyInteractable;
    const next = this.interactions.findNearestInteractable(
      this.getActiveInteractables(),
      playerPos,
      lookDirX,
      lookDirZ,
    );
    const changed =
      (prev?.id ?? '') !== (next?.id ?? '') ||
      Boolean(prev?.locked) !== Boolean(next?.locked) ||
      Boolean(prev?.discovered) !== Boolean(next?.discovered);
    this.nearbyInteractable = next;
    return changed;
  }

  getNearbyInteractable(): InteractableInstance | null {
    return this.nearbyInteractable;
  }

  clearNearbyInteractable(): void {
    this.nearbyInteractable = null;
  }

  /**
   * Authoritatively validates and dispatches an interaction strictly against
   * interactables currently registered in the active unlocked region.
   */
  interactWith(target: InteractableInstance): InteractionResult {
    if (
      !target ||
      typeof target.id !== 'string' ||
      !target.id.trim() ||
      typeof target.regionId !== 'string' ||
      !target.regionId.trim()
    ) {
      return {
        ok: false,
        kind: target?.kind ?? 'object',
        interactableId: target?.id ?? '',
        message: 'Invalid interaction target.',
        reason: 'Interaction target is missing a valid id or regionId.',
      };
    }

    if (!this.regions.isUnlocked(this.currentRegionId)) {
      if (this.nearbyInteractable?.id === target.id) {
        this.nearbyInteractable = null;
      }
      return {
        ok: false,
        kind: target.kind,
        interactableId: target.id,
        message: 'Active region is locked.',
        reason: `Active region "${this.currentRegionId}" is locked.`,
      };
    }

    if (target.regionId !== this.currentRegionId) {
      if (this.nearbyInteractable?.id === target.id && this.nearbyInteractable.regionId === target.regionId) {
        this.nearbyInteractable = null;
      }
      const reason = !this.regions.has(target.regionId)
        ? `Target "${target.id}" references unknown region "${target.regionId}".`
        : this.regions.isUnlocked(target.regionId)
          ? `Stale interactable "${target.id}" from region "${target.regionId}" rejected in active region "${this.currentRegionId}".`
          : `Interactable "${target.id}" belongs to locked region "${target.regionId}".`;
      return {
        ok: false,
        kind: target.kind,
        interactableId: target.id,
        message: 'That target is no longer in the active region.',
        reason,
      };
    }

    const activeInteractables = this.getActiveInteractables(this.currentRegionId);
    const authoritative = activeInteractables.find(
      (item) => item.id === target.id && item.kind === target.kind && item.regionId === this.currentRegionId,
    );
    if (!authoritative) {
      if (this.nearbyInteractable?.id === target.id) {
        this.nearbyInteractable = null;
      }
      return {
        ok: false,
        kind: target.kind,
        interactableId: target.id,
        message: 'That target is not available here.',
        reason: `Interactable "${target.id}" (${target.kind}) is not registered in active region "${this.currentRegionId}".`,
      };
    }

    const authId = authoritative.id;
    const authKind = authoritative.kind;
    const authRegionId = authoritative.regionId;
    const authLocked = Boolean(authoritative.locked);
    const authLockReason = authoritative.lockReason;
    const isGeneric = isGenericWorldInteractableKind(authKind);

    if (isGeneric && authLocked) {
      return {
        ok: false,
        kind: authKind,
        interactableId: authId,
        message: authLockReason ?? 'That object is currently locked.',
        reason: authLockReason ?? `Interactable "${authId}" (${authKind}) is locked.`,
      };
    }

    const result = this.interactions.interact(authoritative);
    if (result.ok && isGeneric && !authLocked && this.interactions.hasHandler(authKind)) {
      this.emit({
        type: 'world_interacted',
        interactableId: authId,
        kind: authKind,
        regionId: authRegionId,
      });
    }
    return result;
  }

  interactNearest(playerPos?: Vec3Position, lookDirX?: number, lookDirZ?: number): InteractionResult | null {
    if (playerPos) {
      this.updateNearbyInteractable(playerPos, lookDirX, lookDirZ);
    }
    const target = this.nearbyInteractable;
    if (!target) return null;
    return this.interactWith(target);
  }

  private computeSaveSignature(save: WorldSaveData): string {
    const sortedFlags: Record<string, Record<string, boolean>> = {};
    for (const regionId of Object.keys(save.regionFlags).sort()) {
      const src = save.regionFlags[regionId];
      const inner: Record<string, boolean> = {};
      for (const k of Object.keys(src).sort()) {
        inner[k] = src[k];
      }
      sortedFlags[regionId] = inner;
    }
    return JSON.stringify({
      schemaVersion: save.schemaVersion,
      currentRegionId: save.currentRegionId,
      unlockedRegionIds: [...save.unlockedRegionIds].sort(),
      visitedRegionIds: [...save.visitedRegionIds].sort(),
      discoveredPointIds: [...save.discoveredPointIds].sort(),
      completedObjectiveIds: [...save.completedObjectiveIds].sort(),
      regionFlags: sortedFlags,
    });
  }

  toSaveData(): WorldSaveData {
    return {
      schemaVersion: WORLD_SCHEMA_VERSION,
      currentRegionId: this.currentRegionId,
      unlockedRegionIds: this.regions.getUnlockedIds(),
      visitedRegionIds: this.regions.getVisitedIds(),
      discoveredPointIds: this.exploration.getDiscoveredIds(),
      completedObjectiveIds: this.exploration.getCompletedObjectiveIds(),
      regionFlags: this.exploration.exportFlags(),
      savedAtMs: Date.now(),
    };
  }

  hydrateFromSave(save: WorldSaveData): number {
    let droppedCount = 0;
    const validPointIds = this.regions.getAllExplorationPointIds();
    const filteredDiscoveries: string[] = [];
    const seenDiscoveries = new Set<string>();
    for (let i = 0; i < save.discoveredPointIds.length; i++) {
      const raw = save.discoveredPointIds[i];
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || seenDiscoveries.has(clean)) {
        droppedCount += 1;
        continue;
      }
      if (!validPointIds.has(clean)) {
        droppedCount += 1;
        continue;
      }
      seenDiscoveries.add(clean);
      filteredDiscoveries.push(clean);
    }

    const filteredFlags: WorldSaveData['regionFlags'] = {};
    if (save.regionFlags && typeof save.regionFlags === 'object') {
      for (const [regionId, entry] of Object.entries(save.regionFlags)) {
        if (!this.regions.has(regionId)) {
          droppedCount += 1;
          continue;
        }
        filteredFlags[regionId] = entry;
      }
    }

    this.regions.hydrateState(save.unlockedRegionIds, save.visitedRegionIds);
    this.exploration.hydrate(
      filteredDiscoveries,
      save.completedObjectiveIds,
      filteredFlags,
    );
    // Only land in saved region if it is registered and unlocked
    if (this.regions.has(save.currentRegionId) && this.regions.isUnlocked(save.currentRegionId)) {
      this.currentRegionId = save.currentRegionId;
    } else {
      this.currentRegionId = this.defaultRegionId;
    }
    this.regions.markVisited(this.currentRegionId);
    this.lastUnlockContext = {
      ...this.lastUnlockContext,
      discoveredPointIds: this.exploration.getDiscoveredSet(),
      visitedRegionIds: new Set(this.regions.getVisitedIds()),
    };
    this.nearbyInteractable = null;

    if (droppedCount > 0) {
      this.emit({
        type: 'storage_warning',
        message: `Sanitized ${droppedCount} invalid or duplicate world exploration entry(s) on load.`,
      });
    }
    return droppedCount;
  }

  private schedulePersist(): void {
    if (this.saveBlockedByFutureVersion) return;
    this.pendingPersist = true;
    if (this.persistDebounceMs === 0) {
      this.saveNow();
      return;
    }
    if (this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushPendingPersistence();
    }, this.persistDebounceMs);
  }

  saveNow(): boolean {
    if (this.saveBlockedByFutureVersion) return false;
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const payload = this.toSaveData();
    const signature = this.computeSaveSignature(payload);
    if (this.lastSavedSignature === signature) {
      this.pendingPersist = false;
      return true;
    }
    const ok = this.storage.save(payload);
    if (ok) {
      this.lastSavedSignature = signature;
      this.pendingPersist = false;
    } else {
      this.pendingPersist = true;
      this.emit({
        type: 'storage_warning',
        message: 'Failed to save world exploration state; changes remain pending.',
      });
    }
    return ok;
  }

  flushPendingPersistence(): boolean {
    if (!this.pendingPersist) return true;
    return this.saveNow();
  }

  resetWorld(): void {
    this.currentRegionId = this.defaultRegionId;
    this.regions.reset(this.defaultRegionId);
    this.exploration.reset();
    this.lastUnlockContext = {
      ...this.lastUnlockContext,
      discoveredPointIds: this.exploration.getDiscoveredSet(),
      visitedRegionIds: new Set(this.regions.getVisitedIds()),
    };
    this.nearbyInteractable = null;
    this.lastSavedSignature = null;
    if (!this.saveBlockedByFutureVersion) {
      this.storage.clear();
      this.saveNow();
    }
    this.emit({ type: 'world_reset' });
  }

  dispose(): void {
    this.flushPendingPersistence();
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.listeners.clear();
  }

  getSnapshot(): WorldSnapshot {
    const current = this.getCurrentRegion();
    const allRegionDefs = this.regions.list();

    let totalDiscoverablePoints = 0;
    const allRegions = allRegionDefs.map((def) => {
      const discoveredCount = def.explorationPoints.filter((p) =>
        this.exploration.isDiscovered(p.id),
      ).length;
      totalDiscoverablePoints += def.explorationPoints.length;
      const unlocked = this.regions.isUnlocked(def.id);
      return {
        id: def.id,
        name: def.displayName,
        status: def.status,
        unlocked,
        visited: this.regions.isVisited(def.id),
        lockReason: unlocked ? null : this.regions.getLockReason(def.id),
        discoveredCount,
        totalPoints: def.explorationPoints.length,
      };
    });

    const connections: WorldConnectionSnapshot[] = current.connections.map((conn) => {
      const target = this.regions.get(conn.targetRegionId);
      const unlocked = this.regions.isUnlocked(conn.targetRegionId);
      const targetPoints = target?.explorationPoints ?? [];
      return {
        id: conn.id,
        targetRegionId: conn.targetRegionId,
        targetName: target?.displayName ?? conn.targetRegionId,
        targetStatus: target?.status ?? 'foundational',
        label: conn.label,
        unlocked,
        visited: this.regions.isVisited(conn.targetRegionId),
        lockReason: unlocked ? null : this.regions.getLockReason(conn.targetRegionId),
        discoveredCount: targetPoints.filter((p) => this.exploration.isDiscovered(p.id)).length,
        totalPoints: targetPoints.length,
      };
    });

    const currentRegionPoints = current.explorationPoints.map((pt) => ({
      id: pt.id,
      name: pt.name,
      description: pt.description,
      category: pt.category,
      discovered: this.exploration.isDiscovered(pt.id),
    }));

    return {
      currentRegionId: current.id,
      currentRegionName: current.displayName,
      currentRegionSubtitle: current.subtitle,
      currentRegionDescription: current.description,
      currentRegionIdentity: current.environmentIdentity,
      currentRegionStatus: current.status,
      currentRegionBadgeColor: current.palette.badgeColorCss,
      unlockedRegionIds: this.regions.getUnlockedIds(),
      visitedRegionIds: this.regions.getVisitedIds(),
      discoveredPointIds: this.exploration.getDiscoveredIds(),
      totalDiscoverablePoints,
      currentRegionPoints,
      connections,
      allRegions,
      nearbyInteractable: this.nearbyInteractable ? { ...this.nearbyInteractable } : null,
      saveBlockedByFutureVersion: this.saveBlockedByFutureVersion,
    };
  }
}
