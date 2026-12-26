import type { StorageLike } from '../persistence/spellStorage';
import { sanitizeAndMigrateProgressionSave } from './PlayerProgression';
import type { ProgressionSaveData, ProgressionStorageAdapter } from './ProgressionTypes';

export const PROGRESSION_STORAGE_KEY = 'arcane_foundry.progression.v1';

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or blocked storage
  }
  return null;
}

/**
 * Versioned localStorage implementation of ProgressionStorageAdapter.
 * Clean seam allowing a future cloud-sync adapter without modifying progression logic.
 */
export class LocalProgressionStorage implements ProgressionStorageAdapter {
  private readonly storage: StorageLike | null;
  private readonly key: string;

  constructor(storage: StorageLike | null = getBrowserStorage(), key = PROGRESSION_STORAGE_KEY) {
    this.storage = storage;
    this.key = key;
  }

  load(): {
    data: ProgressionSaveData | null;
    warnings: string[];
    migrated: boolean;
    incompatibleVersion?: boolean;
  } {
    if (!this.storage) {
      return { data: null, warnings: [], migrated: false };
    }
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      return { data: null, warnings: ['Unable to read progression storage.'], migrated: false };
    }
    if (!raw) {
      return { data: null, warnings: [], migrated: false };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { data: null, warnings: ['Saved progression JSON was corrupted; recovered with defaults.'], migrated: false };
    }
    const result = sanitizeAndMigrateProgressionSave(parsed);
    if (result.incompatibleVersion) {
      // Do NOT return overwritten defaults or mutate storage — keep original newer save intact!
      return {
        data: null,
        warnings: result.warnings,
        migrated: false,
        incompatibleVersion: true,
      };
    }
    if (result.migrated) {
      // Preserve raw pre-migration JSON before writing migrated save
      try {
        this.storage.setItem(`${this.key}.backup`, raw);
      } catch {
        // Best-effort backup; continue migration safely
      }
      this.save(result.data);
    }
    return { data: result.data, warnings: result.warnings, migrated: result.migrated };
  }

  save(data: ProgressionSaveData): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.key);
    } catch {
      // Ignore storage errors on clear
    }
  }
}

export function exportProgressionToJson(data: ProgressionSaveData): string {
  return JSON.stringify(data, null, 2);
}

export function importProgressionFromJson(rawJson: string): {
  ok: boolean;
  data?: ProgressionSaveData;
  errors: string[];
  warnings: string[];
} {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, errors: ['Imported progression JSON is empty.'], warnings: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['File does not contain valid JSON.'], warnings: [] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['Imported JSON must be a progression object.'], warnings: [] };
  }
  const res = sanitizeAndMigrateProgressionSave(parsed);
  if (res.incompatibleVersion) {
    return {
      ok: false,
      errors: res.warnings,
      warnings: res.warnings,
    };
  }
  return { ok: true, data: res.data, errors: [], warnings: res.warnings };
}
