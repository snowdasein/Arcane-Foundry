import { validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition } from '../magic/types';
import { MAX_FUSION_GENERATION, type FusionCompatibilityResult } from './types';

export function getSpellFusionGeneration(spell: SpellDefinition | null | undefined): number {
  if (!spell?.fusionMeta) return 0;
  return Math.max(0, Math.floor(spell.fusionMeta.generation || 0));
}

/**
 * Validates whether two spells can be deterministically fused.
 * Prevents missing spells, invalid definitions, accidental self-fusion, and runaway nesting depth.
 */
export function validateFusionInputs(
  baseSpell: SpellDefinition | null | undefined,
  catalystSpell: SpellDefinition | null | undefined,
): FusionCompatibilityResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!baseSpell) {
    errors.push('Select a Base spell to fuse.');
  }
  if (!catalystSpell) {
    errors.push('Select a Catalyst spell to fuse.');
  }
  if (!baseSpell || !catalystSpell) {
    return {
      compatible: false,
      errors,
      warnings,
      baseGeneration: getSpellFusionGeneration(baseSpell),
      catalystGeneration: getSpellFusionGeneration(catalystSpell),
      resultingGeneration: 0,
    };
  }

  if (baseSpell.id === catalystSpell.id) {
    errors.push('A spell cannot be fused with itself. Choose two distinct spells.');
  }

  const baseCheck = validateSpellDefinition(baseSpell);
  if (!baseCheck.valid) {
    errors.push(`Base spell "${baseSpell.name}" is invalid: ${baseCheck.errors[0]}`);
  }

  const catCheck = validateSpellDefinition(catalystSpell);
  if (!catCheck.valid) {
    errors.push(`Catalyst spell "${catalystSpell.name}" is invalid: ${catCheck.errors[0]}`);
  }

  const baseGen = getSpellFusionGeneration(baseSpell);
  const catGen = getSpellFusionGeneration(catalystSpell);
  const resultingGen = Math.max(baseGen, catGen) + 1;

  if (resultingGen > MAX_FUSION_GENERATION) {
    errors.push(
      `Fusion depth limit reached (max generation ${MAX_FUSION_GENERATION}). Fuse an earlier-generation spell instead.`,
    );
  } else if (resultingGen === MAX_FUSION_GENERATION) {
    warnings.push(`Resulting spell is at max fusion generation (${MAX_FUSION_GENERATION}) and cannot be fused further.`);
  }

  // Soft synergy warnings for contrasting combinations
  if (baseSpell.delivery.type === 'self' && catalystSpell.delivery.type === 'projectile') {
    warnings.push('Self-cast base fused with projectile catalyst converts into a focused ranged strike.');
  } else if (baseSpell.delivery.type === 'projectile' && catalystSpell.delivery.type === 'self') {
    warnings.push('Healing/shield catalyst properties are adapted for safe self-application alongside offensive hits.');
  }

  return {
    compatible: errors.length === 0,
    errors,
    warnings,
    baseGeneration: baseGen,
    catalystGeneration: catGen,
    resultingGeneration: resultingGen,
  };
}

/**
 * Validates the constructed fused SpellDefinition against the authoritative Magic Core validator.
 */
export function validateFusedSpellOutput(spell: SpellDefinition): { valid: boolean; errors: string[] } {
  return validateSpellDefinition(spell);
}
