import {
  BASE_ATTRIBUTE_VALUE,
  createDefaultElementMasteryMap,
  DEFAULT_ATTRIBUTES,
  MAX_ATTRIBUTE_VALUE,
  MAX_PLAYER_LEVEL,
  PROGRESSION_SCHEMA_VERSION,
} from './ProgressionConfig';
import { ALL_ATTRIBUTES, type ProgressionSaveData } from './ProgressionTypes';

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
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/**
 * Validates, sanitizes, and migrates arbitrary parsed JSON into a safe v1 ProgressionSaveData.
 * Recovers gracefully from malformed fields without throwing or corrupting custom spell storage.
 */
export function sanitizeAndMigrateProgressionSave(raw: unknown): {
  data: ProgressionSaveData;
  warnings: string[];
  migrated: boolean;
} {
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push('Progression save data was malformed; initialized fresh defaults.');
    return { data: createEmptyProgressionSave(), warnings, migrated: false };
  }

  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0;
  let migrated = false;

  if (version < PROGRESSION_SCHEMA_VERSION) {
    migrated = true;
    warnings.push(`Migrated progression save from schema v${version} to v${PROGRESSION_SCHEMA_VERSION}.`);
  }

  const base = createEmptyProgressionSave();
  const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, safeNonNegInt(obj.level, 1)));
  const xp = safeNonNegInt(obj.xp, 0);
  const totalXpEarned = Math.max(xp, safeNonNegInt(obj.totalXpEarned, xp));

  const rawAttrs = obj.attributes && typeof obj.attributes === 'object' ? (obj.attributes as Record<string, unknown>) : {};
  for (let i = 0; i < ALL_ATTRIBUTES.length; i++) {
    const id = ALL_ATTRIBUTES[i];
    const v = rawAttrs[id];
    base.attributes[id] =
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(BASE_ATTRIBUTE_VALUE, Math.min(MAX_ATTRIBUTE_VALUE, Math.floor(v)))
        : BASE_ATTRIBUTE_VALUE;
  }

  const rawStats = obj.stats && typeof obj.stats === 'object' ? (obj.stats as Record<string, unknown>) : {};

  return {
    data: {
      schemaVersion: PROGRESSION_SCHEMA_VERSION,
      updatedAtIso: typeof obj.updatedAtIso === 'string' ? obj.updatedAtIso : new Date().toISOString(),
      level,
      xp,
      totalXpEarned,
      attributePoints: safeNonNegInt(obj.attributePoints, 0),
      skillPoints: safeNonNegInt(obj.skillPoints, 0),
      unlockTokens: safeNonNegInt(obj.unlockTokens, 0),
      respecCount: safeNonNegInt(obj.respecCount, 0),
      attributes: base.attributes,
      unlockedSkills: Array.isArray(obj.unlockedSkills)
        ? obj.unlockedSkills.filter((x): x is string => typeof x === 'string')
        : [],
      elementMastery:
        obj.elementMastery && typeof obj.elementMastery === 'object'
          ? (obj.elementMastery as ProgressionSaveData['elementMastery'])
          : base.elementMastery,
      spellMastery:
        obj.spellMastery && typeof obj.spellMastery === 'object'
          ? (obj.spellMastery as ProgressionSaveData['spellMastery'])
          : {},
      unlockedIds: Array.isArray(obj.unlockedIds)
        ? obj.unlockedIds.filter((x): x is string => typeof x === 'string')
        : [],
      claimedRewardIds: Array.isArray(obj.claimedRewardIds)
        ? obj.claimedRewardIds.filter((x): x is string => typeof x === 'string')
        : [],
      firstDefeatBossIds: Array.isArray(obj.firstDefeatBossIds)
        ? obj.firstDefeatBossIds.filter((x): x is string => typeof x === 'string')
        : [],
      clearedEncounterIds: Array.isArray(obj.clearedEncounterIds)
        ? obj.clearedEncounterIds.filter((x): x is string => typeof x === 'string')
        : [],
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
