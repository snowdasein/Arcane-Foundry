import type {
  RegionId,
  WorldRegionFlagMap,
  WorldSaveData,
  WorldStorageAdapter,
  WorldStorageReadResult,
} from './WorldTypes';

export const WORLD_STORAGE_KEY = 'arcane_foundry.world.v1';
export const WORLD_SCHEMA_VERSION = 1;

function dedupeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

function sanitizeRegionFlags(raw: unknown): WorldRegionFlagMap {
  const out: WorldRegionFlagMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [regionId, entry] of Object.entries(raw as Record<string, unknown>)) {
    const cleanRegion = regionId.trim();
    if (!cleanRegion || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const inner: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
      const cleanKey = k.trim();
      if (cleanKey && typeof v === 'boolean') {
        inner[cleanKey] = v;
      }
    }
    if (Object.keys(inner).length > 0) {
      out[cleanRegion] = inner;
    }
  }
  return out;
}

export function createDefaultWorldSave(defaultRegionId: RegionId = 'sanctum_courtyard'): WorldSaveData {
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    currentRegionId: defaultRegionId,
    unlockedRegionIds: [defaultRegionId],
    visitedRegionIds: [defaultRegionId],
    discoveredPointIds: [],
    completedObjectiveIds: [],
    regionFlags: {},
    savedAtMs: Date.now(),
  };
}

export interface WorldSaveValidationOptions {
  knownRegionIds?: ReadonlySet<string>;
  knownPointIds?: ReadonlySet<string>;
}

/**
 * Validates, sanitizes, and migrates a raw deserialized world save payload.
 * Rejects future schema versions (`> WORLD_SCHEMA_VERSION`) without mutating stored data.
 */
export function sanitizeAndMigrateWorldSave(
  raw: unknown,
  defaultRegionId: RegionId = 'sanctum_courtyard',
  validation?: WorldSaveValidationOptions,
): WorldStorageReadResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings,
      errors: ['World save payload is not a valid object.'],
    };
  }

  const obj = raw as Record<string, unknown>;
  let migrated = false;

  if (obj.schemaVersion !== undefined) {
    if (
      typeof obj.schemaVersion !== 'number' ||
      !Number.isFinite(obj.schemaVersion) ||
      !Number.isInteger(obj.schemaVersion) ||
      obj.schemaVersion < 0
    ) {
      if (typeof obj.schemaVersion === 'number' && obj.schemaVersion > WORLD_SCHEMA_VERSION) {
        return {
          ok: false,
          data: null,
          migrated: false,
          futureVersionRejected: true,
          warnings,
          errors: [
            `World save schema version ${obj.schemaVersion} is newer than supported version ${WORLD_SCHEMA_VERSION}. Preserving original save without overwriting.`,
          ],
        };
      }
      warnings.push('Invalid schemaVersion in world save; attempting safe v1 migration.');
      migrated = true;
    } else if (obj.schemaVersion > WORLD_SCHEMA_VERSION) {
      return {
        ok: false,
        data: null,
        migrated: false,
        futureVersionRejected: true,
        warnings,
        errors: [
          `World save schema version ${obj.schemaVersion} is newer than supported version ${WORLD_SCHEMA_VERSION}. Preserving original save without overwriting.`,
        ],
      };
    } else if (obj.schemaVersion < WORLD_SCHEMA_VERSION) {
      warnings.push(`Migrated world save from schema v${obj.schemaVersion} to v${WORLD_SCHEMA_VERSION}.`);
      migrated = true;
    }
  } else {
    warnings.push('Legacy untagged world save migrated to v1.');
    migrated = true;
  }

  let currentRegionId =
    typeof obj.currentRegionId === 'string' && obj.currentRegionId.trim()
      ? (obj.currentRegionId.trim() as RegionId)
      : defaultRegionId;
  if (currentRegionId !== obj.currentRegionId) {
    warnings.push(`Invalid or missing currentRegionId; defaulted to "${defaultRegionId}".`);
  }
  if (validation?.knownRegionIds && !validation.knownRegionIds.has(currentRegionId)) {
    warnings.push(`Unknown currentRegionId "${currentRegionId}"; defaulted to "${defaultRegionId}".`);
    currentRegionId = defaultRegionId;
  }

  let unlockedRegionIds = dedupeStringArray(obj.unlockedRegionIds) as RegionId[];
  if (validation?.knownRegionIds) {
    const filtered = unlockedRegionIds.filter((id) => validation.knownRegionIds!.has(id));
    if (filtered.length !== unlockedRegionIds.length) {
      warnings.push(`Dropped ${unlockedRegionIds.length - filtered.length} unknown unlocked region ID(s).`);
    }
    unlockedRegionIds = filtered;
  }
  if (!unlockedRegionIds.includes(defaultRegionId)) {
    unlockedRegionIds.unshift(defaultRegionId);
  }

  let visitedRegionIds = dedupeStringArray(obj.visitedRegionIds) as RegionId[];
  if (validation?.knownRegionIds) {
    const filtered = visitedRegionIds.filter((id) => validation.knownRegionIds!.has(id));
    if (filtered.length !== visitedRegionIds.length) {
      warnings.push(`Dropped ${visitedRegionIds.length - filtered.length} unknown visited region ID(s).`);
    }
    visitedRegionIds = filtered;
  }
  if (!visitedRegionIds.includes(currentRegionId)) {
    visitedRegionIds.push(currentRegionId);
  }

  let discoveredPointIds = dedupeStringArray(obj.discoveredPointIds);
  if (validation?.knownPointIds) {
    const filtered = discoveredPointIds.filter((id) => validation.knownPointIds!.has(id));
    if (filtered.length !== discoveredPointIds.length) {
      warnings.push(`Dropped ${discoveredPointIds.length - filtered.length} unknown exploration point ID(s).`);
    }
    discoveredPointIds = filtered;
  }

  const completedObjectiveIds = dedupeStringArray(obj.completedObjectiveIds);
  const rawFlags = sanitizeRegionFlags(obj.regionFlags);
  const regionFlags: WorldRegionFlagMap = {};
  for (const [regionId, entry] of Object.entries(rawFlags)) {
    if (validation?.knownRegionIds && !validation.knownRegionIds.has(regionId)) {
      warnings.push(`Dropped flags for unknown region "${regionId}".`);
      continue;
    }
    regionFlags[regionId] = entry;
  }

  const savedAtMs =
    typeof obj.savedAtMs === 'number' && Number.isFinite(obj.savedAtMs) && obj.savedAtMs >= 0
      ? Math.floor(obj.savedAtMs)
      : Date.now();

  return {
    ok: true,
    data: {
      schemaVersion: WORLD_SCHEMA_VERSION,
      currentRegionId,
      unlockedRegionIds,
      visitedRegionIds,
      discoveredPointIds,
      completedObjectiveIds,
      regionFlags,
      savedAtMs,
    },
    migrated,
    futureVersionRejected: false,
    warnings,
    errors,
  };
}

export function serializeWorldSave(data: WorldSaveData): string {
  return JSON.stringify({
    ...data,
    schemaVersion: WORLD_SCHEMA_VERSION,
  });
}

export function deserializeWorldSave(
  rawJson: string,
  defaultRegionId: RegionId = 'sanctum_courtyard',
  validation?: WorldSaveValidationOptions,
): WorldStorageReadResult {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: ['World save JSON string is empty.'],
    };
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return sanitizeAndMigrateWorldSave(parsed, defaultRegionId, validation);
  } catch (err) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: [err instanceof Error ? err.message : 'Failed to parse world save JSON.'],
    };
  }
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Isolated localStorage adapter for world exploration state (`arcane_foundry.world.v1`).
 * Never reads or writes progression (`arcane_foundry.progression.v1`) or custom spells.
 */
export class LocalWorldStorage implements WorldStorageAdapter {
  private readonly key: string;
  private readonly storageOverride?: KeyValueStorageLike;

  constructor(key: string = WORLD_STORAGE_KEY, storageOverride?: KeyValueStorageLike) {
    this.key = key;
    this.storageOverride = storageOverride;
  }

  private getStorage(): KeyValueStorageLike | null {
    if (this.storageOverride) return this.storageOverride;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      return null;
    }
    return null;
  }

  load(): WorldStorageReadResult {
    const storage = this.getStorage();
    if (!storage) {
      return {
        ok: true,
        data: null,
        migrated: false,
        futureVersionRejected: false,
        warnings: [],
        errors: [],
      };
    }
    try {
      const raw = storage.getItem(this.key);
      if (raw === null) {
        return {
          ok: true,
          data: null,
          migrated: false,
          futureVersionRejected: false,
          warnings: [],
          errors: [],
        };
      }
      const res = deserializeWorldSave(raw);
      if (res.ok && res.migrated) {
        try {
          storage.setItem(`${this.key}.backup`, raw);
        } catch {
          res.warnings.push('Unable to store pre-migration backup of world save.');
        }
      }
      return res;
    } catch (err) {
      return {
        ok: false,
        data: null,
        migrated: false,
        futureVersionRejected: false,
        warnings: [],
        errors: [err instanceof Error ? err.message : 'World storage read failed.'],
      };
    }
  }

  save(data: WorldSaveData): boolean {
    const storage = this.getStorage();
    if (!storage) return false;
    try {
      storage.setItem(this.key, serializeWorldSave(data));
      return true;
    } catch {
      return false;
    }
  }

  clear(): boolean {
    const storage = this.getStorage();
    if (!storage) return false;
    try {
      storage.removeItem(this.key);
      return true;
    } catch {
      return false;
    }
  }
}

export class MemoryWorldStorage implements WorldStorageAdapter {
  private snapshot: WorldSaveData | null = null;
  public saveCount = 0;

  load(): WorldStorageReadResult {
    if (!this.snapshot) {
      return {
        ok: true,
        data: null,
        migrated: false,
        futureVersionRejected: false,
        warnings: [],
        errors: [],
      };
    }
    return {
      ok: true,
      data: JSON.parse(JSON.stringify(this.snapshot)) as WorldSaveData,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: [],
    };
  }

  save(data: WorldSaveData): boolean {
    this.snapshot = JSON.parse(JSON.stringify(data)) as WorldSaveData;
    this.saveCount += 1;
    return true;
  }

  clear(): boolean {
    this.snapshot = null;
    return true;
  }
}
