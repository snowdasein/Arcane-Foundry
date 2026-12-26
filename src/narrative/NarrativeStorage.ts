import type { KeyValueStorageLike } from '../world-exploration/WorldStorage';
import type {
  NarrativeSaveData,
  NarrativeStorageAdapter,
  NarrativeStorageReadResult,
  QuestPlayerState,
  QuestState,
} from './NarrativeTypes';

export const NARRATIVE_STORAGE_KEY = 'arcane_foundry.narrative.v1';
export const NARRATIVE_SCHEMA_VERSION = 1;

const VALID_STATES: ReadonlySet<QuestState> = new Set([
  'locked',
  'available',
  'active',
  'completed',
  'claimed',
]);

function dedupeStrings(raw: unknown): string[] {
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

export function sanitizeAndMigrateNarrativeSave(raw: unknown): NarrativeStorageReadResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings,
      errors: ['Narrative save payload is not a valid object.'],
    };
  }

  const obj = raw as Record<string, unknown>;
  let migrated = false;

  if (obj.schemaVersion !== undefined) {
    if (typeof obj.schemaVersion === 'number' && obj.schemaVersion > NARRATIVE_SCHEMA_VERSION) {
      return {
        ok: false,
        data: null,
        migrated: false,
        futureVersionRejected: true,
        warnings,
        errors: [
          `Narrative save schema version ${obj.schemaVersion} is newer than supported version ${NARRATIVE_SCHEMA_VERSION}. Preserving original save without overwriting.`,
        ],
      };
    }
    if (
      typeof obj.schemaVersion !== 'number' ||
      !Number.isFinite(obj.schemaVersion) ||
      !Number.isInteger(obj.schemaVersion) ||
      obj.schemaVersion < 0
    ) {
      warnings.push('Invalid schemaVersion in narrative save; attempting safe v1 migration.');
      migrated = true;
    } else if (obj.schemaVersion < NARRATIVE_SCHEMA_VERSION) {
      warnings.push(`Migrated narrative save from v${obj.schemaVersion} to v${NARRATIVE_SCHEMA_VERSION}.`);
      migrated = true;
    }
  } else {
    warnings.push('Legacy untagged narrative save migrated to v1.');
    migrated = true;
  }

  const quests: Record<string, QuestPlayerState> = {};
  if (obj.quests && typeof obj.quests === 'object' && !Array.isArray(obj.quests)) {
    for (const [questId, entry] of Object.entries(obj.quests as Record<string, unknown>)) {
      const cleanId = questId.trim();
      if (!cleanId || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
        warnings.push(`Skipped malformed quest entry "${questId}".`);
        continue;
      }
      const rec = entry as Record<string, unknown>;
      const state: QuestState =
        typeof rec.state === 'string' && VALID_STATES.has(rec.state as QuestState)
          ? (rec.state as QuestState)
          : 'locked';

      const objectiveProgress: Record<string, number> = {};
      if (rec.objectiveProgress && typeof rec.objectiveProgress === 'object' && !Array.isArray(rec.objectiveProgress)) {
        for (const [objId, count] of Object.entries(rec.objectiveProgress as Record<string, unknown>)) {
          const cleanObjId = objId.trim();
          if (cleanObjId && typeof count === 'number' && Number.isFinite(count) && count >= 0) {
            objectiveProgress[cleanObjId] = Math.floor(count);
          }
        }
      }

      const cleanEntry: QuestPlayerState = { state, objectiveProgress };
      if (typeof rec.acceptedAtMs === 'number' && Number.isFinite(rec.acceptedAtMs)) {
        cleanEntry.acceptedAtMs = Math.floor(rec.acceptedAtMs);
      }
      if (typeof rec.completedAtMs === 'number' && Number.isFinite(rec.completedAtMs)) {
        cleanEntry.completedAtMs = Math.floor(rec.completedAtMs);
      }
      if (typeof rec.claimedAtMs === 'number' && Number.isFinite(rec.claimedAtMs)) {
        cleanEntry.claimedAtMs = Math.floor(rec.claimedAtMs);
      }
      quests[cleanId] = cleanEntry;
    }
  }

  const talkedNpcIds = dedupeStrings(obj.talkedNpcIds);
  const savedAtMs =
    typeof obj.savedAtMs === 'number' && Number.isFinite(obj.savedAtMs) && obj.savedAtMs >= 0
      ? Math.floor(obj.savedAtMs)
      : Date.now();

  return {
    ok: true,
    data: {
      schemaVersion: NARRATIVE_SCHEMA_VERSION,
      quests,
      talkedNpcIds,
      savedAtMs,
    },
    migrated,
    futureVersionRejected: false,
    warnings,
    errors,
  };
}

export function serializeNarrativeSave(data: NarrativeSaveData): string {
  return JSON.stringify({
    ...data,
    schemaVersion: NARRATIVE_SCHEMA_VERSION,
  });
}

export function deserializeNarrativeSave(rawJson: string): NarrativeStorageReadResult {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: ['Narrative save JSON string is empty.'],
    };
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return sanitizeAndMigrateNarrativeSave(parsed);
  } catch (err) {
    return {
      ok: false,
      data: null,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: [err instanceof Error ? err.message : 'Failed to parse narrative save JSON.'],
    };
  }
}

/**
 * Isolated versioned localStorage adapter (`arcane_foundry.narrative.v1`).
 * Never touches world exploration, progression, or custom spell saves.
 */
export class LocalNarrativeStorage implements NarrativeStorageAdapter {
  private readonly key: string;
  private readonly storageOverride?: KeyValueStorageLike;

  constructor(key: string = NARRATIVE_STORAGE_KEY, storageOverride?: KeyValueStorageLike) {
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

  load(): NarrativeStorageReadResult {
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
      const res = deserializeNarrativeSave(raw);
      if (res.ok && res.migrated) {
        try {
          storage.setItem(`${this.key}.backup`, raw);
        } catch {
          res.warnings.push('Unable to store pre-migration backup of narrative save.');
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
        errors: [err instanceof Error ? err.message : 'Narrative storage read failed.'],
      };
    }
  }

  save(data: NarrativeSaveData): boolean {
    const storage = this.getStorage();
    if (!storage) return false;
    try {
      storage.setItem(this.key, serializeNarrativeSave(data));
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

export class MemoryNarrativeStorage implements NarrativeStorageAdapter {
  private snapshot: NarrativeSaveData | null = null;
  public saveCount = 0;

  load(): NarrativeStorageReadResult {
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
      data: JSON.parse(JSON.stringify(this.snapshot)) as NarrativeSaveData,
      migrated: false,
      futureVersionRejected: false,
      warnings: [],
      errors: [],
    };
  }

  save(data: NarrativeSaveData): boolean {
    this.snapshot = JSON.parse(JSON.stringify(data)) as NarrativeSaveData;
    this.saveCount += 1;
    return true;
  }

  clear(): boolean {
    this.snapshot = null;
    return true;
  }
}
