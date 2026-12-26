import { validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition } from '../magic/types';
import { deepCloneSpell, deriveShortLabel } from '../magic-editor/spellEditor';
import type { SavedSpellDefinitionsLibrary } from './types';

export const SPELL_STORAGE_KEY = 'arcane_foundry.custom_spells.v1';
export const SPELL_LIBRARY_SCHEMA_VERSION = 2;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadSpellsResult {
  spells: SpellDefinition[];
  warnings: string[];
}

export interface SaveSpellResult {
  ok: boolean;
  spell?: SpellDefinition;
  spells: SpellDefinition[];
  errors: string[];
}

export interface ImportSpellResult {
  ok: boolean;
  spell?: SpellDefinition;
  errors: string[];
}

function getDefaultStorage(): StorageLike | null {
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
 * Loads and validates all persisted custom spells from localStorage.
 * Safely ignores corrupted entries or invalid JSON and returns diagnostic warnings.
 */
export function loadSavedSpells(storage: StorageLike | null = getDefaultStorage()): LoadSpellsResult {
  if (!storage) {
    return { spells: [], warnings: [] };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(SPELL_STORAGE_KEY);
  } catch {
    return { spells: [], warnings: ['Unable to read browser local storage.'] };
  }
  if (!raw) {
    return { spells: [], warnings: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { spells: [], warnings: ['Saved spell data was corrupted and could not be parsed.'] };
  }

  const warnings: string[] = [];
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as SavedSpellDefinitionsLibrary).spells)
      ? (parsed as SavedSpellDefinitionsLibrary).spells
      : [];

  if (!Array.isArray(parsed) && !(parsed && typeof parsed === 'object' && 'spells' in parsed)) {
    warnings.push('Saved spell library format was unrecognized.');
    return { spells: [], warnings };
  }

  const validSpells: SpellDefinition[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < rawList.length; i++) {
    const candidate = rawList[i] as SpellDefinition;
    const check = validateSpellDefinition(candidate);
    if (!check.valid) {
      warnings.push(`Skipped invalid saved spell at index ${i}: ${check.errors[0]}`);
      continue;
    }
    if (seenIds.has(candidate.id)) {
      warnings.push(`Skipped duplicate spell id "${candidate.id}".`);
      continue;
    }
    seenIds.add(candidate.id);
    validSpells.push({
      ...deepCloneSpell(candidate),
      shortLabel: candidate.shortLabel?.trim() || deriveShortLabel(candidate.name),
    });
  }

  return { spells: validSpells, warnings };
}

function persistSpellList(spells: readonly SpellDefinition[], storage: StorageLike | null): boolean {
  if (!storage) return false;
  const payload: SavedSpellDefinitionsLibrary = {
    schemaVersion: SPELL_LIBRARY_SCHEMA_VERSION,
    updatedAtIso: new Date().toISOString(),
    spells: spells.map((s) => deepCloneSpell(s)),
  };
  try {
    storage.setItem(SPELL_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates and persists (insert or update) a custom spell in local storage.
 */
export function saveCustomSpell(
  spell: SpellDefinition,
  storage: StorageLike | null = getDefaultStorage(),
): SaveSpellResult {
  const check = validateSpellDefinition(spell);
  const existing = loadSavedSpells(storage).spells;
  if (!check.valid) {
    return { ok: false, spells: existing, errors: check.errors };
  }

  const cloned = deepCloneSpell(spell);
  cloned.shortLabel = cloned.shortLabel?.trim() || deriveShortLabel(cloned.name);
  const idx = existing.findIndex((s) => s.id === cloned.id);
  const updated =
    idx >= 0 ? existing.map((s, i) => (i === idx ? cloned : s)) : [...existing, cloned];

  const wrote = persistSpellList(updated, storage);
  if (!wrote) {
    return {
      ok: false,
      spells: existing,
      errors: ['Failed to write spell to browser local storage (storage may be full or disabled).'],
    };
  }
  return { ok: true, spell: cloned, spells: updated, errors: [] };
}

/**
 * Deletes a custom spell by ID from local storage.
 */
export function deleteCustomSpell(
  spellId: string,
  storage: StorageLike | null = getDefaultStorage(),
): SpellDefinition[] {
  const existing = loadSavedSpells(storage).spells;
  const updated = existing.filter((s) => s.id !== spellId);
  persistSpellList(updated, storage);
  return updated;
}

/**
 * Exports a single SpellDefinition as a versioned JSON string suitable for file download.
 */
export function exportSpellToJson(spell: SpellDefinition): string {
  return JSON.stringify(
    {
      schemaVersion: SPELL_LIBRARY_SCHEMA_VERSION,
      exportedAtIso: new Date().toISOString(),
      spell: deepCloneSpell(spell),
    },
    null,
    2,
  );
}

/**
 * Parses and strictly validates an imported JSON spell file string.
 * Supports either the wrapped `{ schemaVersion, spell }` format or a raw `SpellDefinition`.
 */
export function importSpellFromJson(rawJson: string): ImportSpellResult {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, errors: ['Imported JSON is empty.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['File does not contain valid JSON.'] };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, errors: ['Imported JSON must represent a spell object.'] };
  }

  const candidate =
    'spell' in parsed && (parsed as { spell?: unknown }).spell
      ? ((parsed as { spell: unknown }).spell as SpellDefinition)
      : (parsed as SpellDefinition);

  const check = validateSpellDefinition(candidate);
  if (!check.valid) {
    return { ok: false, errors: check.errors };
  }

  const clean = deepCloneSpell(candidate);
  clean.shortLabel = clean.shortLabel?.trim() || deriveShortLabel(clean.name);
  return { ok: true, spell: clean, errors: [] };
}
