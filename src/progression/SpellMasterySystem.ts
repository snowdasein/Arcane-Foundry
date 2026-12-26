import { deepCloneSpell } from '../magic-editor/spellEditor';
import { validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition } from '../magic/types';
import {
  MAX_SPELL_EVOLUTION_TIER,
  MAX_SPELL_MASTERY_LEVEL,
  xpRequiredForSpellMastery,
} from './ProgressionConfig';
import type { SpellEvolutionArchetype, SpellMasteryEntry } from './ProgressionTypes';

const EVOLUTION_LEVEL_REQUIREMENTS = [0, 3, 6] as const;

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
    entry.damageDealt += Math.round(damageAmount);
    const xpGain = Math.min(22, Math.max(2, Math.round(damageAmount * 0.24)));
    return this.grantXp(entry, xpGain);
  }

  recordHealing(spell: SpellDefinition, amount: number): { levelsGained: number[]; newLevel: number } {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { levelsGained: [], newLevel: this.entries.get(spell.id)?.level ?? 1 };
    }
    const entry = this.ensureEntry(spell);
    entry.healingDone += Math.round(amount);
    const xpGain = Math.min(20, Math.max(3, Math.round(amount * 0.32)));
    return this.grantXp(entry, xpGain);
  }

  recordShield(spell: SpellDefinition, amount: number): { levelsGained: number[]; newLevel: number } {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { levelsGained: [], newLevel: this.entries.get(spell.id)?.level ?? 1 };
    }
    const entry = this.ensureEntry(spell);
    entry.shieldGranted += Math.round(amount);
    const xpGain = Math.min(18, Math.max(2, Math.round(amount * 0.25)));
    return this.grantXp(entry, xpGain);
  }

  recordStatusApplied(spell: SpellDefinition): { levelsGained: number[]; newLevel: number } {
    const entry = this.ensureEntry(spell);
    entry.statusApplied += 1;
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
   * Produces a new validated evolved SpellDefinition keyed under a unique ID
   * without mutating or overwriting the base/custom/fused spell.
   */
  evolveSpell(baseSpell: SpellDefinition): { ok: boolean; evolvedSpell?: SpellDefinition; tier?: number; errors: string[] } {
    const check = this.canEvolve(baseSpell);
    if (!check.ok) {
      return { ok: false, errors: [check.reason ?? 'Cannot evolve spell yet.'] };
    }

    const entry = this.ensureEntry(baseSpell);
    const tier = check.nextTier;
    const cloned = deepCloneSpell(baseSpell);
    const roman = tier === 1 ? 'II' : 'III';
    const evolvedId = `${baseSpell.id}_evo_${tier}`;

    cloned.id = evolvedId;
    cloned.name = `${baseSpell.name} ${roman}`.slice(0, 42);
    cloned.shortLabel = `${baseSpell.shortLabel.slice(0, 5)}${roman}`;
    cloned.description = `${baseSpell.description} (Evolved Tier ${roman} · ${entry.archetype})`;
    cloned.version = Math.max(1, baseSpell.version + tier);

    // Distinct archetype-specific evolution curves with safe caps
    switch (entry.archetype) {
      case 'precision':
        cloned.delivery = {
          ...cloned.delivery,
          speed: cloned.delivery.speed > 0 ? Math.min(48, Number((cloned.delivery.speed * (1 + tier * 0.08)).toFixed(2))) : 0,
        };
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'direct_damage' || e.type === 'area_damage'
            ? { ...e, magnitude: Math.min(95, Number((e.magnitude * (1 + tier * 0.08)).toFixed(1))) }
            : { ...e },
        );
        cloned.cooldownSeconds = Math.max(0.25, Number((cloned.cooldownSeconds * (1 - tier * 0.04)).toFixed(2)));
        break;
      case 'sustained':
        cloned.manaCost = Math.max(3, Math.round(cloned.manaCost * (1 - tier * 0.08)));
        cloned.casting = {
          ...cloned.casting,
          channelManaPerSecond:
            cloned.casting.channelManaPerSecond > 0
              ? Math.max(2, Number((cloned.casting.channelManaPerSecond * (1 - tier * 0.08)).toFixed(1)))
              : 0,
        };
        cloned.effects = cloned.effects.map((e) => ({
          ...e,
          magnitude: Math.min(90, Number((e.magnitude * (1 + tier * 0.06)).toFixed(1))),
        }));
        break;
      case 'defensive':
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'healing' || e.type === 'shield'
            ? {
                ...e,
                magnitude: Math.min(95, Number((e.magnitude * (1 + tier * 0.1)).toFixed(1))),
                durationSeconds: e.durationSeconds > 0 ? Math.min(12, Number((e.durationSeconds + tier * 1.0).toFixed(1))) : 0,
              }
            : { ...e },
        );
        cloned.cooldownSeconds = Math.max(0.5, Number((cloned.cooldownSeconds * (1 - tier * 0.05)).toFixed(2)));
        break;
      case 'tactical':
        cloned.delivery = {
          ...cloned.delivery,
          radius: cloned.delivery.radius > 0 ? Math.min(7.5, Number((cloned.delivery.radius + tier * 0.4).toFixed(2))) : 0,
        };
        cloned.behavior = {
          ...cloned.behavior,
          explosionRadius:
            cloned.behavior.explosionRadius > 0
              ? Math.min(7.5, Number((cloned.behavior.explosionRadius + tier * 0.4).toFixed(2)))
              : 0,
        };
        cloned.effects = cloned.effects.map((e) =>
          e.type === 'slow' || e.type === 'freeze' || e.type === 'burn' || e.type === 'dot'
            ? {
                ...e,
                durationSeconds: Math.min(10, Number((e.durationSeconds + tier * 0.5).toFixed(1))),
                magnitude: e.type === 'slow' ? Math.min(0.65, Number((e.magnitude + tier * 0.04).toFixed(2))) : e.magnitude,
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
    if (!raw || typeof raw !== 'object') return;
    for (const [key, src] of Object.entries(raw)) {
      if (!src || typeof src !== 'object' || typeof key !== 'string' || !key) continue;
      const level =
        typeof src.level === 'number' && Number.isFinite(src.level)
          ? Math.max(1, Math.min(MAX_SPELL_MASTERY_LEVEL, Math.floor(src.level)))
          : 1;
      const tier =
        typeof src.evolutionTier === 'number' && Number.isFinite(src.evolutionTier)
          ? Math.max(0, Math.min(MAX_SPELL_EVOLUTION_TIER, Math.floor(src.evolutionTier)))
          : 0;
      this.entries.set(key, {
        spellId: typeof src.spellId === 'string' && src.spellId ? src.spellId : key,
        spellName: typeof src.spellName === 'string' && src.spellName ? src.spellName : key,
        element: (src.element as SpellDefinition['element']) ?? 'arcane',
        isCustom: Boolean(src.isCustom),
        isFused: Boolean(src.isFused),
        archetype: (src.archetype as SpellEvolutionArchetype) ?? 'precision',
        level,
        xp: level >= MAX_SPELL_MASTERY_LEVEL ? 0 : Math.max(0, Math.floor(Number.isFinite(src.xp) ? src.xp! : 0)),
        casts: Math.max(0, Math.floor(Number.isFinite(src.casts) ? src.casts! : 0)),
        hits: Math.max(0, Math.floor(Number.isFinite(src.hits) ? src.hits! : 0)),
        damageDealt: Math.max(0, Math.floor(Number.isFinite(src.damageDealt) ? src.damageDealt! : 0)),
        healingDone: Math.max(0, Math.floor(Number.isFinite(src.healingDone) ? src.healingDone! : 0)),
        shieldGranted: Math.max(0, Math.floor(Number.isFinite(src.shieldGranted) ? src.shieldGranted! : 0)),
        statusApplied: Math.max(0, Math.floor(Number.isFinite(src.statusApplied) ? src.statusApplied! : 0)),
        evolutionTier: tier,
        evolvedSpellIds: Array.isArray(src.evolvedSpellIds)
          ? src.evolvedSpellIds.filter((x): x is string => typeof x === 'string')
          : [],
        unlockedModifiers: Array.isArray(src.unlockedModifiers)
          ? src.unlockedModifiers.filter((x): x is string => typeof x === 'string')
          : [],
      });
    }
  }

  reset(): void {
    this.entries.clear();
  }
}
