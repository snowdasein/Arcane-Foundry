import { deepCloneSpell } from '../magic-editor/spellEditor';
import { isValidElementId } from '../magic/ElementSystem';
import { SPELL_LIMITS, validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition } from '../magic/types';
import {
  MAX_SPELL_EVOLUTION_TIER,
  MAX_SPELL_MASTERY_LEVEL,
  xpRequiredForSpellMastery,
} from './ProgressionConfig';
import type { SpellEvolutionArchetype, SpellMasteryEntry } from './ProgressionTypes';

const EVOLUTION_LEVEL_REQUIREMENTS = [0, 3, 6] as const;
const MAX_SAFE_ID_LEN = 64;
const MAX_SAFE_COUNTER = 1_000_000_000;
const VALID_ARCHETYPES: readonly SpellEvolutionArchetype[] = [
  'precision',
  'sustained',
  'defensive',
  'tactical',
];

function safeNonNegCounter(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return Math.min(MAX_SAFE_COUNTER, Math.floor(val));
}

function dedupeNonEmptyStrings(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
}

/** Deterministic 32-bit FNV-1a short base36 hash for collision-free truncated IDs. */
function shortHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function sanitizeIdStem(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^[^a-zA-Z0-9]+/, '');
  return cleaned || 'spell';
}

function buildEvolvedSpellId(
  baseSpell: SpellDefinition,
  tier: number,
  existingIds: ReadonlySet<string>,
): string {
  const rootId = baseSpell.evolutionMeta?.rootSpellId ?? baseSpell.id;
  const stemRaw = sanitizeIdStem(baseSpell.evolutionMeta ? `${rootId}` : baseSpell.id);
  const suffix = `_evo_${tier}`;
  let candidate: string;

  if (stemRaw.length + suffix.length <= MAX_SAFE_ID_LEN && !existingIds.has(`${stemRaw}${suffix}`)) {
    candidate = `${stemRaw}${suffix}`;
  } else {
    const hash = shortHash(`${baseSpell.id}#${tier}`);
    const reserve = suffix.length + hash.length + 1;
    const prefix = stemRaw.slice(0, Math.max(1, MAX_SAFE_ID_LEN - reserve)).replace(/[_-]+$/, '') || 's';
    candidate = `${prefix}_${hash}${suffix}`;
  }

  let collision = 2;
  while (existingIds.has(candidate) && collision < 10_000) {
    const colSuffix = `_c${collision}`;
    const maxBase = Math.max(1, MAX_SAFE_ID_LEN - colSuffix.length);
    const trimmedBase = candidate.slice(0, maxBase).replace(/[_-]+$/, '') || 's';
    candidate = `${trimmedBase}${colSuffix}`;
    collision += 1;
  }
  return candidate.slice(0, MAX_SAFE_ID_LEN);
}

function buildEvolvedName(baseName: string, roman: string): string {
  const cleanBase = baseName.trim().replace(/\s+(II|III)$/, '');
  const suffix = ` ${roman}`;
  const maxStem = Math.max(1, SPELL_LIMITS.maxNameLength - suffix.length);
  return `${cleanBase.slice(0, maxStem).trimEnd()}${suffix}`;
}

function buildEvolvedDescription(
  baseDesc: string,
  roman: string,
  archetype: SpellEvolutionArchetype,
): string {
  const tag = ` (Evolved Tier ${roman} · ${archetype})`;
  const cleaned = baseDesc.replace(/\s*\(Evolved Tier (II|III) · [a-z]+\)\s*$/, '').trim();
  const maxStem = Math.max(0, SPELL_LIMITS.maxDescriptionLength - tag.length);
  const stem = cleaned.length > maxStem ? cleaned.slice(0, Math.max(0, maxStem - 1)).trimEnd() + '…' : cleaned;
  return `${stem}${tag}`.slice(0, SPELL_LIMITS.maxDescriptionLength);
}

export function inferEvolutionArchetype(spell: SpellDefinition): SpellEvolutionArchetype {
  const hasHealOrShield = spell.effects.some((e) => e.type === 'healing' || e.type === 'shield');
  if (hasHealOrShield) return 'defensive';
  if (spell.casting.type === 'channeling' || spell.casting.type === 'continuous' || spell.delivery.type === 'beam') {
    return 'sustained';
  }
  if (spell.delivery.type === 'aoe' || spell.effects.some((e) => e.type === 'slow' || e.type === 'freeze' || e.type === 'stun')) {
    return 'tactical';
  }
  return 'precision';
}

const ARCHETYPE_MODIFIER_LABELS: Record<SpellEvolutionArchetype, readonly string[]> = {
  precision: ['Sharpened Focus', 'Keen Velocity'],
  sustained: ['Steady Channel', 'Resonant Efficiency'],
  defensive: ['Fortified Ward', 'Soothing Pulse'],
  tactical: ['Widened Sigil', 'Lingering Control'],
};

/**
 * Tracks individual spell mastery for original, custom, and fused spells.
 * Evolution produces a new validated SpellDefinition without ever overwriting
 * the original spell definition or breaking Spell Forge / Fusion compatibility.
 */
export class SpellMasterySystem {
  private entries = new Map<string, SpellMasteryEntry>();

  private ensureEntry(spell: SpellDefinition): SpellMasteryEntry {
    let entry = this.entries.get(spell.id);
    if (!entry) {
      entry = {
        spellId: spell.id,
        spellName: spell.name,
        element: spell.element,
        isCustom: spell.id.startsWith('custom_'),
        isFused: Boolean(spell.fusionMeta),
        isEvolved: Boolean(spell.evolutionMeta),
        evolutionBaseSpellId: spell.evolutionMeta?.baseSpellId,
        archetype: inferEvolutionArchetype(spell),
        level: 1,
        xp: 0,
        casts: 0,
        hits: 0,
        damageDealt: 0,
        healingDone: 0,
        shieldGranted: 0,
        statusApplied: 0,
        evolutionTier: 0,
        evolvedSpellIds: [],
        unlockedModifiers: [],
      };
      this.entries.set(spell.id, entry);
    } else {
      entry.spellName = spell.name;
      entry.element = spell.element;
      if (spell.fusionMeta) entry.isFused = true;
      if (spell.evolutionMeta) {
        entry.isEvolved = true;
        entry.evolutionBaseSpellId = spell.evolutionMeta.baseSpellId;
      }
    }
    return entry;
  }

  getEntry(spellId: string): SpellMasteryEntry | undefined {
    const e = this.entries.get(spellId);
    return e ? { ...e, evolvedSpellIds: [...e.evolvedSpellIds], unlockedModifiers: [...e.unlockedModifiers] } : undefined;
  }

  getAll(): SpellMasteryEntry[] {
    return Array.from(this.entries.values())
      .sort((a, b) => b.level - a.level || b.xp - a.xp || a.spellName.localeCompare(b.spellName))
      .map((e) => ({ ...e, evolvedSpellIds: [...e.evolvedSpellIds], unlockedModifiers: [...e.unlockedModifiers] }));
  }

  getMap(): Record<string, SpellMasteryEntry> {
    const out: Record<string, SpellMasteryEntry> = {};
    this.entries.forEach((e, k) => {
      out[k] = { ...e, evolvedSpellIds: [...e.evolvedSpellIds], unlockedModifiers: [...e.unlockedModifiers] };
    });
    return out;
  }

  recordCast(spell: SpellDefinition): void {
    const entry = this.ensureEntry(spell);
    entry.casts += 1;
    // Note: empty-space casts increment cast count statistic only — zero mastery XP.
  }

  recordHit(spell: SpellDefinition, damageAmount: number): { levelsGained: number[]; newLevel: number } {
    if (!Number.isFinite(damageAmount) || damageAmount <= 0) {
      return { levelsGained: [], newLevel: this.entries.get(spell.id)?.level ?? 1 };
    }
    const entry = this.ensureEntry(spell);
    entry.hits += 1;
    entry.damageDealt = Math.min(MAX_SAFE_COUNTER, entry.damageDealt + Math.round(damageAmount));
    const xpGain = Math.min(22, Math.max(2, Math.round(damageAmount * 0.24)));
    return this.grantXp(entry, xpGain);
  }

  recordHealing(spell: SpellDefinition, amount: number): { levelsGained: number[]; newLevel: number } {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { levelsGained: [], newLevel: this.entries.get(spell.id)?.level ?? 1 };
    }
    const entry = this.ensureEntry(spell);
    entry.healingDone = Math.min(MAX_SAFE_COUNTER, entry.healingDone + Math.round(amount));
    const xpGain = Math.min(20, Math.max(3, Math.round(amount * 0.32)));
    return this.grantXp(entry, xpGain);
  }

  recordShield(spell: SpellDefinition, amount: number): { levelsGained: number[]; newLevel: number } {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { levelsGained: [], newLevel: this.entries.get(spell.id)?.level ?? 1 };
    }
    const entry = this.ensureEntry(spell);
    entry.shieldGranted = Math.min(MAX_SAFE_COUNTER, entry.shieldGranted + Math.round(amount));
    const xpGain = Math.min(18, Math.max(2, Math.round(amount * 0.25)));
    return this.grantXp(entry, xpGain);
  }

  recordStatusApplied(spell: SpellDefinition): { levelsGained: number[]; newLevel: number } {
    const entry = this.ensureEntry(spell);
    entry.statusApplied = Math.min(MAX_SAFE_COUNTER, entry.statusApplied + 1);
    return this.grantXp(entry, 5);
  }

  private grantXp(entry: SpellMasteryEntry, amount: number): { levelsGained: number[]; newLevel: number } {
    const levelsGained: number[] = [];
    if (entry.level < MAX_SPELL_MASTERY_LEVEL && amount > 0) {
      entry.xp += amount;
      while (entry.level < MAX_SPELL_MASTERY_LEVEL) {
        const req = xpRequiredForSpellMastery(entry.level);
        if (req <= 0 || entry.xp < req) break;
        entry.xp -= req;
        entry.level += 1;
        levelsGained.push(entry.level);
      }
      if (entry.level >= MAX_SPELL_MASTERY_LEVEL) {
        entry.xp = 0;
      }
    }
    return { levelsGained, newLevel: entry.level };
  }

  canEvolve(spell: SpellDefinition): { ok: boolean; nextTier: number; requiredLevel: number; reason?: string } {
    const entry = this.entries.get(spell.id);
    if (!entry) {
      return { ok: false, nextTier: 1, requiredLevel: EVOLUTION_LEVEL_REQUIREMENTS[1], reason: 'Use this spell in combat to gain mastery first.' };
    }
    if (entry.evolutionTier >= MAX_SPELL_EVOLUTION_TIER) {
      return { ok: false, nextTier: entry.evolutionTier, requiredLevel: 0, reason: 'Maximum evolution tier reached.' };
    }
    const nextTier = entry.evolutionTier + 1;
    const requiredLevel = EVOLUTION_LEVEL_REQUIREMENTS[nextTier] ?? 99;
    if (entry.level < requiredLevel) {
      return {
        ok: false,
        nextTier,
        requiredLevel,
        reason: `Requires Spell Mastery Level ${requiredLevel}.`,
      };
    }
    return { ok: true, nextTier, requiredLevel };
  }

  /**
   * Produces a new validated evolved SpellDefinition keyed under a unique,
   * SAFE_ID_REGEX-compliant ID without mutating or overwriting the base/custom/fused spell.
   */
  evolveSpell(
    baseSpell: SpellDefinition,
    existingIds?: Iterable<string>,
  ): { ok: boolean; evolvedSpell?: SpellDefinition; tier?: number; errors: string[] } {
    const check = this.canEvolve(baseSpell);
    if (!check.ok) {
      return { ok: false, errors: [check.reason ?? 'Cannot evolve spell yet.'] };
    }

    const entry = this.ensureEntry(baseSpell);
    const tier = check.nextTier;
    const cloned = deepCloneSpell(baseSpell);
    const roman = tier === 1 ? 'II' : 'III';

    const reservedIds = new Set<string>(this.entries.keys());
    reservedIds.add(baseSpell.id);
    this.entries.forEach((e) => {
      for (let i = 0; i < e.evolvedSpellIds.length; i++) {
        reservedIds.add(e.evolvedSpellIds[i]);
      }
    });
    if (existingIds) {
      for (const id of existingIds) {
        reservedIds.add(id);
      }
    }

    const evolvedId = buildEvolvedSpellId(baseSpell, tier, reservedIds);
    const rootSpellId = baseSpell.evolutionMeta?.rootSpellId ?? baseSpell.id;

    cloned.id = evolvedId;
    cloned.name = buildEvolvedName(baseSpell.name, roman);
    cloned.shortLabel = `${baseSpell.shortLabel.slice(0, 5)}${roman}`;
    cloned.description = buildEvolvedDescription(baseSpell.description, roman, entry.archetype);
    cloned.version = Math.max(1, baseSpell.version + tier);
    cloned.evolutionMeta = {
      baseSpellId: baseSpell.id,
      baseSpellName: baseSpell.name,
      rootSpellId,
      tier,
      archetype: entry.archetype,
    };

    // Distinct archetype-specific evolution curves with safe caps (never nerf existing stronger stats)
    switch (entry.archetype) {
      case 'precision':
        cloned.delivery = {
          ...cloned.delivery,
          speed:
            cloned.delivery.speed > 0
              ? Math.max(
                  cloned.delivery.speed,
                  Math.min(48, Number((cloned.delivery.speed * (1 + tier * 0.08)).toFixed(2))),
                )
              : 0,
        };
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'direct_damage' || e.type === 'area_damage'
            ? {
                ...e,
                magnitude: Math.max(
                  e.magnitude,
                  Math.min(95, Number((e.magnitude * (1 + tier * 0.08)).toFixed(1))),
                ),
              }
            : { ...e },
        );
        cloned.cooldownSeconds = Math.min(
          cloned.cooldownSeconds,
          Math.max(0.25, Number((cloned.cooldownSeconds * (1 - tier * 0.04)).toFixed(2))),
        );
        break;
      case 'sustained':
        cloned.manaCost = Math.min(cloned.manaCost, Math.max(3, Math.round(cloned.manaCost * (1 - tier * 0.08))));
        cloned.casting = {
          ...cloned.casting,
          channelManaPerSecond:
            cloned.casting.channelManaPerSecond > 0
              ? Math.min(
                  cloned.casting.channelManaPerSecond,
                  Math.max(2, Number((cloned.casting.channelManaPerSecond * (1 - tier * 0.08)).toFixed(1))),
                )
              : 0,
        };
        cloned.effects = cloned.effects.map((e) => ({
          ...e,
          magnitude: Math.max(
            e.magnitude,
            Math.min(90, Number((e.magnitude * (1 + tier * 0.06)).toFixed(1))),
          ),
        }));
        break;
      case 'defensive':
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'healing' || e.type === 'shield'
            ? {
                ...e,
                magnitude: Math.max(
                  e.magnitude,
                  Math.min(95, Number((e.magnitude * (1 + tier * 0.1)).toFixed(1))),
                ),
                durationSeconds:
                  e.durationSeconds > 0
                    ? Math.max(e.durationSeconds, Math.min(12, Number((e.durationSeconds + tier * 1.0).toFixed(1))))
                    : 0,
              }
            : { ...e },
        );
        cloned.cooldownSeconds = Math.min(
          cloned.cooldownSeconds,
          Math.max(0.5, Number((cloned.cooldownSeconds * (1 - tier * 0.05)).toFixed(2))),
        );
        break;
      case 'tactical':
        cloned.delivery = {
          ...cloned.delivery,
          radius:
            cloned.delivery.radius > 0
              ? Math.max(cloned.delivery.radius, Math.min(7.5, Number((cloned.delivery.radius + tier * 0.4).toFixed(2))))
              : 0,
        };
        cloned.behavior = {
          ...cloned.behavior,
          explosionRadius:
            cloned.behavior.explosionRadius > 0
              ? Math.max(
                  cloned.behavior.explosionRadius,
                  Math.min(7.5, Number((cloned.behavior.explosionRadius + tier * 0.4).toFixed(2))),
                )
              : 0,
        };
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'slow' || e.type === 'freeze' || e.type === 'burn' || e.type === 'dot'
            ? {
                ...e,
                durationSeconds: Math.max(
                  e.durationSeconds,
                  Math.min(10, Number((e.durationSeconds + tier * 0.5).toFixed(1))),
                ),
                magnitude:
                  e.type === 'slow'
                    ? Math.max(e.magnitude, Math.min(0.65, Number((e.magnitude + tier * 0.04).toFixed(2))))
                    : e.magnitude,
              }
            : { ...e },
        );
        break;
    }

    const validation = validateSpellDefinition(cloned);
    if (!validation.valid) {
      return { ok: false, errors: validation.errors };
    }

    entry.evolutionTier = tier;
    if (!entry.evolvedSpellIds.includes(evolvedId)) {
      entry.evolvedSpellIds.push(evolvedId);
    }
    const modLabel = ARCHETYPE_MODIFIER_LABELS[entry.archetype][tier - 1] ?? `Tier ${roman}`;
    if (!entry.unlockedModifiers.includes(modLabel)) {
      entry.unlockedModifiers.push(modLabel);
    }

    return { ok: true, evolvedSpell: cloned, tier, errors: [] };
  }

  hydrate(raw: Record<string, Partial<SpellMasteryEntry>> | undefined): void {
    this.entries.clear();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    for (const [key, src] of Object.entries(raw)) {
      if (!src || typeof src !== 'object' || Array.isArray(src) || typeof key !== 'string' || !key.trim()) continue;
      const level =
        typeof src.level === 'number' && Number.isFinite(src.level)
          ? Math.max(1, Math.min(MAX_SPELL_MASTERY_LEVEL, Math.floor(src.level)))
          : 1;
      const tier =
        typeof src.evolutionTier === 'number' && Number.isFinite(src.evolutionTier)
          ? Math.max(0, Math.min(MAX_SPELL_EVOLUTION_TIER, Math.floor(src.evolutionTier)))
          : 0;
      const element = typeof src.element === 'string' && isValidElementId(src.element) ? src.element : 'arcane';
      const archetype =
        typeof src.archetype === 'string' && VALID_ARCHETYPES.includes(src.archetype as SpellEvolutionArchetype)
          ? (src.archetype as SpellEvolutionArchetype)
          : 'precision';
      const spellId = typeof src.spellId === 'string' && src.spellId.trim() ? src.spellId.trim() : key.trim();
      this.entries.set(key.trim(), {
        spellId,
        spellName: typeof src.spellName === 'string' && src.spellName.trim() ? src.spellName.trim().slice(0, SPELL_LIMITS.maxNameLength) : spellId,
        element,
        isCustom: Boolean(src.isCustom),
        isFused: Boolean(src.isFused),
        isEvolved: src.isEvolved ? true : undefined,
        evolutionBaseSpellId:
          typeof src.evolutionBaseSpellId === 'string' && src.evolutionBaseSpellId.trim()
            ? src.evolutionBaseSpellId.trim()
            : undefined,
        archetype,
        level,
        xp: level >= MAX_SPELL_MASTERY_LEVEL ? 0 : safeNonNegCounter(src.xp),
        casts: safeNonNegCounter(src.casts),
        hits: safeNonNegCounter(src.hits),
        damageDealt: safeNonNegCounter(src.damageDealt),
        healingDone: safeNonNegCounter(src.healingDone),
        shieldGranted: safeNonNegCounter(src.shieldGranted),
        statusApplied: safeNonNegCounter(src.statusApplied),
        evolutionTier: tier,
        evolvedSpellIds: dedupeNonEmptyStrings(src.evolvedSpellIds),
        unlockedModifiers: dedupeNonEmptyStrings(src.unlockedModifiers),
      });
    }
  }

  reset(): void {
    this.entries.clear();
  }
}
