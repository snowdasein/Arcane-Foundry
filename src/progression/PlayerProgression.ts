import { isValidElementId } from '../magic/ElementSystem';
import { SPELL_LIMITS } from '../magic/SpellValidator';
import {
  BASE_ATTRIBUTE_VALUE,
  createDefaultElementMasteryMap,
  DEFAULT_ATTRIBUTES,
  MAX_ATTRIBUTE_VALUE,
  MAX_ELEMENT_MASTERY_LEVEL,
  MAX_PLAYER_LEVEL,
  MAX_SPELL_EVOLUTION_TIER,
  MAX_SPELL_MASTERY_LEVEL,
  PROGRESSION_SCHEMA_VERSION,
} from './ProgressionConfig';
import {
  ALL_ATTRIBUTES,
  ALL_ELEMENTS,
  type ElementMasteryEntry,
  type ProgressionSaveData,
  type SpellEvolutionArchetype,
  type SpellMasteryEntry,
} from './ProgressionTypes';

const MAX_SAFE_COUNTER = 1_000_000_000;
const VALID_ARCHETYPES: readonly SpellEvolutionArchetype[] = [
  'precision',
  'sustained',
  'defensive',
  'tactical',
];

export function createEmptyProgressionSave(): ProgressionSaveData {
  return {
    schemaVersion: PROGRESSION_SCHEMA_VERSION,
    updatedAtIso: new Date().toISOString(),
    level: 1,
    xp: 0,
    totalXpEarned: 0,
    attributePoints: 0,
    skillPoints: 0,
    unlockTokens: 0,
    respecCount: 0,
    attributes: { ...DEFAULT_ATTRIBUTES },
    unlockedSkills: [],
    elementMastery: createDefaultElementMasteryMap(),
    spellMastery: {},
    unlockedIds: [],
    claimedRewardIds: [],
    firstDefeatBossIds: [],
    clearedEncounterIds: [],
    claimedFirstBonusKeys: [],
    stats: {
      enemiesDefeated: 0,
      bossesDefeated: 0,
      encountersCompleted: 0,
      totalDamageDealt: 0,
      totalHealingDone: 0,
      totalShieldAbsorbed: 0,
    },
  };
}

function safeNonNegInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return Math.min(MAX_SAFE_COUNTER, Math.floor(value));
}

function dedupeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
}

function sanitizeElementMastery(
  raw: unknown,
  warnings: string[],
): ProgressionSaveData['elementMastery'] {
  const defaults = createDefaultElementMasteryMap();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  let droppedInvalid = false;
  for (const key of Object.keys(obj)) {
    if (!isValidElementId(key)) {
      droppedInvalid = true;
    }
  }
  if (droppedInvalid) {
    warnings.push('Ignored unknown elemental mastery entries during save sanitization.');
  }
  for (let i = 0; i < ALL_ELEMENTS.length; i++) {
    const el = ALL_ELEMENTS[i];
    const src = obj[el];
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    const s = src as Partial<ElementMasteryEntry>;
    const level = Math.max(1, Math.min(MAX_ELEMENT_MASTERY_LEVEL, safeNonNegInt(s.level, 1)));
    defaults[el] = {
      element: el,
      level,
      xp: level >= MAX_ELEMENT_MASTERY_LEVEL ? 0 : safeNonNegInt(s.xp, 0),
      totalHits: safeNonNegInt(s.totalHits, 0),
      totalDamage: safeNonNegInt(s.totalDamage, 0),
      totalHealing: safeNonNegInt(s.totalHealing, 0),
      totalShieldAbsorbed: safeNonNegInt(s.totalShieldAbsorbed, 0),
      statusesApplied: safeNonNegInt(s.statusesApplied, 0),
      encountersUsed: safeNonNegInt(s.encountersUsed, 0),
    };
  }
  return defaults;
}

function sanitizeSpellMastery(
  raw: unknown,
  warnings: string[],
): Record<string, SpellMasteryEntry> {
  const out: Record<string, SpellMasteryEntry> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let droppedInvalid = false;
  for (const [key, src] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanKey || !src || typeof src !== 'object' || Array.isArray(src)) {
      droppedInvalid = true;
      continue;
    }
    const s = src as Partial<SpellMasteryEntry>;
    const level = Math.max(1, Math.min(MAX_SPELL_MASTERY_LEVEL, safeNonNegInt(s.level, 1)));
    const evolutionTier = Math.max(0, Math.min(MAX_SPELL_EVOLUTION_TIER, safeNonNegInt(s.evolutionTier, 0)));
    const spellId = typeof s.spellId === 'string' && s.spellId.trim() ? s.spellId.trim() : cleanKey;
    const archetype =
      typeof s.archetype === 'string' && VALID_ARCHETYPES.includes(s.archetype as SpellEvolutionArchetype)
        ? (s.archetype as SpellEvolutionArchetype)
        : 'precision';
    out[cleanKey] = {
      spellId,
      spellName:
        typeof s.spellName === 'string' && s.spellName.trim()
          ? s.spellName.trim().slice(0, SPELL_LIMITS.maxNameLength)
          : spellId,
      element: typeof s.element === 'string' && isValidElementId(s.element) ? s.element : 'arcane',
      isCustom: Boolean(s.isCustom),
      isFused: Boolean(s.isFused),
      isEvolved: s.isEvolved ? true : undefined,
      evolutionBaseSpellId:
        typeof s.evolutionBaseSpellId === 'string' && s.evolutionBaseSpellId.trim()
          ? s.evolutionBaseSpellId.trim()
          : undefined,
      archetype,
      level,
      xp: level >= MAX_SPELL_MASTERY_LEVEL ? 0 : safeNonNegInt(s.xp, 0),
      casts: safeNonNegInt(s.casts, 0),
      hits: safeNonNegInt(s.hits, 0),
      damageDealt: safeNonNegInt(s.damageDealt, 0),
      healingDone: safeNonNegInt(s.healingDone, 0),
      shieldGranted: safeNonNegInt(s.shieldGranted, 0),
      statusApplied: safeNonNegInt(s.statusApplied, 0),
      evolutionTier,
      evolvedSpellIds: dedupeStringArray(s.evolvedSpellIds),
      unlockedModifiers: dedupeStringArray(s.unlockedModifiers),
    };
  }
  if (droppedInvalid) {
    warnings.push('Dropped malformed spell mastery entries during save sanitization.');
  }
  return out;
}

/**
 * Validates, sanitizes, and migrates arbitrary parsed JSON into a safe v1 ProgressionSaveData.
 * Refuses incompatible future schema versions without silently downgrading or overwriting them.
 */
export function sanitizeAndMigrateProgressionSave(raw: unknown): {
  data: ProgressionSaveData;
  warnings: string[];
  migrated: boolean;
  incompatibleVersion?: boolean;
} {
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push('Progression save data was malformed; initialized fresh defaults.');
    return { data: createEmptyProgressionSave(), warnings, migrated: false };
  }

  const obj = raw as Record<string, unknown>;
  const version =
    typeof obj.schemaVersion === 'number' && Number.isFinite(obj.schemaVersion)
      ? obj.schemaVersion
      : 0;

  if (version > PROGRESSION_SCHEMA_VERSION) {
    warnings.push(
      `Saved progression uses newer schema v${version} (supported: v${PROGRESSION_SCHEMA_VERSION}). Refusing to downgrade or overwrite.`,
    );
    return {
      data: createEmptyProgressionSave(),
      warnings,
      migrated: false,
      incompatibleVersion: true,
    };
  }

  let migrated = false;
  if (version < PROGRESSION_SCHEMA_VERSION) {
    migrated = true;
    warnings.push(`Migrated progression save from schema v${version} to v${PROGRESSION_SCHEMA_VERSION}.`);
  }

  const base = createEmptyProgressionSave();
  const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, safeNonNegInt(obj.level, 1)));
  const xp = safeNonNegInt(obj.xp, 0);
  const totalXpEarned = Math.max(xp, safeNonNegInt(obj.totalXpEarned, xp));

  const rawAttrs =
    obj.attributes && typeof obj.attributes === 'object' && !Array.isArray(obj.attributes)
      ? (obj.attributes as Record<string, unknown>)
      : {};
  for (let i = 0; i < ALL_ATTRIBUTES.length; i++) {
    const id = ALL_ATTRIBUTES[i];
    const v = rawAttrs[id];
    base.attributes[id] =
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(BASE_ATTRIBUTE_VALUE, Math.min(MAX_ATTRIBUTE_VALUE, Math.floor(v)))
        : BASE_ATTRIBUTE_VALUE;
  }

  const rawStats =
    obj.stats && typeof obj.stats === 'object' && !Array.isArray(obj.stats)
      ? (obj.stats as Record<string, unknown>)
      : {};

  const firstDefeatBossIds = dedupeStringArray(obj.firstDefeatBossIds);
  const clearedEncounterIds = dedupeStringArray(obj.clearedEncounterIds);
  const claimedFirstBonusSet = new Set<string>(dedupeStringArray(obj.claimedFirstBonusKeys));
  for (let i = 0; i < firstDefeatBossIds.length; i++) {
    claimedFirstBonusSet.add(`boss_first:${firstDefeatBossIds[i]}`);
  }
  for (let i = 0; i < clearedEncounterIds.length; i++) {
    claimedFirstBonusSet.add(`encounter_first:${clearedEncounterIds[i]}`);
  }

  return {
    data: {
      schemaVersion: PROGRESSION_SCHEMA_VERSION,
      updatedAtIso: typeof obj.updatedAtIso === 'string' && obj.updatedAtIso.trim()
        ? obj.updatedAtIso
        : new Date().toISOString(),
      level,
      xp,
      totalXpEarned,
      attributePoints: safeNonNegInt(obj.attributePoints, 0),
      skillPoints: safeNonNegInt(obj.skillPoints, 0),
      unlockTokens: safeNonNegInt(obj.unlockTokens, 0),
      respecCount: safeNonNegInt(obj.respecCount, 0),
      attributes: base.attributes,
      unlockedSkills: dedupeStringArray(obj.unlockedSkills),
      elementMastery: sanitizeElementMastery(obj.elementMastery, warnings),
      spellMastery: sanitizeSpellMastery(obj.spellMastery, warnings),
      unlockedIds: dedupeStringArray(obj.unlockedIds),
      claimedRewardIds: dedupeStringArray(obj.claimedRewardIds),
      firstDefeatBossIds,
      clearedEncounterIds,
      claimedFirstBonusKeys: Array.from(claimedFirstBonusSet),
      stats: {
        enemiesDefeated: safeNonNegInt(rawStats.enemiesDefeated, 0),
        bossesDefeated: safeNonNegInt(rawStats.bossesDefeated, 0),
        encountersCompleted: safeNonNegInt(rawStats.encountersCompleted, 0),
        totalDamageDealt: safeNonNegInt(rawStats.totalDamageDealt, 0),
        totalHealingDone: safeNonNegInt(rawStats.totalHealingDone, 0),
        totalShieldAbsorbed: safeNonNegInt(rawStats.totalShieldAbsorbed, 0),
      },
    },
    warnings,
    migrated,
  };
}
