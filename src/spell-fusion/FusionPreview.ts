import { calculateSpellStats } from '../magic-editor/spellEditor';
import type { SpellDefinition } from '../magic/types';
import type {
  FusionBalanceReport,
  FusionMergeSummary,
  FusionPreviewModel,
  FusionRule,
} from './types';

/**
 * Builds the UI preview model directly from the actual FusionResultBuilder output
 * so previews always match the exact fused spell that will be saved and cast.
 */
export function buildFusionPreview(
  fusedSpell: SpellDefinition,
  rule: FusionRule,
  mergeSummary: FusionMergeSummary,
  balanceReport: FusionBalanceReport,
): FusionPreviewModel {
  const stats = calculateSpellStats(fusedSpell);
  return {
    spell: fusedSpell,
    ruleId: rule.id,
    ruleName: rule.name,
    interactionLabel: rule.visual.blendLabel,
    synergyKind: rule.synergyKind,
    synergyNote: rule.synergyBehavior,
    conflictNote: rule.conflictBehavior,
    visual: rule.visual,
    composition: fusedSpell.elementalComposition ?? rule.composition,
    deliveryType: fusedSpell.delivery.type,
    secondaryBehavior: fusedSpell.secondaryBehavior,
    mergeSummary,
    balanceReport,
    primaryStats: {
      manaCost: stats.manaCost,
      cooldownSeconds: stats.cooldownSeconds,
      estimatedDamage: stats.totalDamage,
      estimatedHealing: stats.totalHealing,
      estimatedShield: stats.totalShield,
      rangeMeters: stats.rangeMeters,
      durationSeconds: stats.durationSeconds,
      castTimeSeconds: stats.castTimeSeconds,
    },
  };
}
