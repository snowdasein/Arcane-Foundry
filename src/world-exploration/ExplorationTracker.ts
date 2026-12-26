import type { RegionId, WorldRegionFlagMap } from './WorldTypes';

/**
 * Tracks discovered exploration point IDs, completed objective IDs, and region-scoped flags
 * strictly independent of temporary Three.js scene objects so scene disposal never resets discovery.
 */
export class ExplorationTracker {
  private readonly discoveredPointIds = new Set<string>();
  private readonly completedObjectiveIds = new Set<string>();
  private readonly regionFlags = new Map<RegionId, Map<string, boolean>>();

  discoverPoint(pointId: string): boolean {
    const clean = typeof pointId === 'string' ? pointId.trim() : '';
    if (!clean) return false;
    if (this.discoveredPointIds.has(clean)) return false;
    this.discoveredPointIds.add(clean);
    return true;
  }

  isDiscovered(pointId: string): boolean {
    return this.discoveredPointIds.has(pointId);
  }

  getDiscoveredIds(): string[] {
    return Array.from(this.discoveredPointIds);
  }

  getDiscoveredSet(): ReadonlySet<string> {
    return this.discoveredPointIds;
  }

  completeObjective(objectiveId: string): boolean {
    const clean = typeof objectiveId === 'string' ? objectiveId.trim() : '';
    if (!clean) return false;
    if (this.completedObjectiveIds.has(clean)) return false;
    this.completedObjectiveIds.add(clean);
    return true;
  }

  isObjectiveCompleted(objectiveId: string): boolean {
    return this.completedObjectiveIds.has(objectiveId);
  }

  getCompletedObjectiveIds(): string[] {
    return Array.from(this.completedObjectiveIds);
  }

  setFlag(regionId: RegionId, key: string, value: boolean): boolean {
    const cleanRegion = typeof regionId === 'string' ? regionId.trim() : '';
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanRegion || !cleanKey) return false;
    const nextVal = Boolean(value);
    let map = this.regionFlags.get(cleanRegion);
    if (!map) {
      map = new Map<string, boolean>();
      this.regionFlags.set(cleanRegion, map);
    }
    if (map.has(cleanKey) && map.get(cleanKey) === nextVal) {
      return false;
    }
    map.set(cleanKey, nextVal);
    return true;
  }

  getFlag(regionId: RegionId, key: string): boolean {
    return this.regionFlags.get(regionId)?.get(key) ?? false;
  }

  exportFlags(): WorldRegionFlagMap {
    const out: WorldRegionFlagMap = {};
    for (const [regionId, map] of this.regionFlags.entries()) {
      const inner: Record<string, boolean> = {};
      for (const [k, v] of map.entries()) {
        inner[k] = v;
      }
      out[regionId] = inner;
    }
    return out;
  }

  hydrate(
    discoveredPointIds: readonly string[],
    completedObjectiveIds: readonly string[],
    regionFlags: WorldRegionFlagMap,
  ): void {
    this.discoveredPointIds.clear();
    this.completedObjectiveIds.clear();
    this.regionFlags.clear();
    for (let i = 0; i < discoveredPointIds.length; i++) {
      const id = discoveredPointIds[i];
      if (typeof id === 'string' && id.trim()) {
        this.discoveredPointIds.add(id.trim());
      }
    }
    for (let i = 0; i < completedObjectiveIds.length; i++) {
      const id = completedObjectiveIds[i];
      if (typeof id === 'string' && id.trim()) {
        this.completedObjectiveIds.add(id.trim());
      }
    }
    if (regionFlags && typeof regionFlags === 'object') {
      for (const [regionId, mapObj] of Object.entries(regionFlags)) {
        if (!mapObj || typeof mapObj !== 'object') continue;
        const inner = new Map<string, boolean>();
        for (const [k, v] of Object.entries(mapObj)) {
          if (typeof v === 'boolean' && k.trim()) {
            inner.set(k.trim(), v);
          }
        }
        if (inner.size > 0) {
          this.regionFlags.set(regionId, inner);
        }
      }
    }
  }

  reset(): void {
    this.discoveredPointIds.clear();
    this.completedObjectiveIds.clear();
    this.regionFlags.clear();
  }
}
