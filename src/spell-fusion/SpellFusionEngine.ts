import type { SpellDefinition } from '../magic/types';
import { balanceFusedSpell } from './FusionBalanceCalculator';
import { buildFusionPreview } from './FusionPreview';
import { FusionRegistry } from './FusionRegistry';
import { buildFusedSpell } from './FusionResultBuilder';
import { validateFusedSpellOutput, validateFusionInputs } from './FusionValidator';
import type { FusionOptions, FusionResult, FusionRule } from './types';

/**
 * Facade coordinating the complete deterministic Phase 5 Spell Fusion Engine:
 * Validation -> Rule Lookup -> Component Merge -> Balance Calculation -> Preview -> Final SpellDefinition.
 * Produces standard SpellDefinitions executed exclusively by the existing MagicCore.
 */
export class SpellFusionEngine {
  public readonly registry: FusionRegistry;

  constructor(registry = new FusionRegistry()) {
    this.registry = registry;
  }

  /**
   * Lists all registered fusion rules.
   */
  listRules(): readonly FusionRule[] {
    return this.registry.list();
  }

  /**
   * Runs a full deterministic fusion preview/computation without mutating source spells.
   */
  fuse(
    baseSpell: SpellDefinition | null | undefined,
    catalystSpell: SpellDefinition | null | undefined,
    options?: FusionOptions,
  ): FusionResult {
    const compatibility = validateFusionInputs(baseSpell, catalystSpell);
    if (!compatibility.compatible || !baseSpell || !catalystSpell) {
      return {
        ok: false,
        compatibility,
        errors: compatibility.errors,
        warnings: compatibility.warnings,
      };
    }

    const rule = this.registry.match(baseSpell, catalystSpell);
    compatibility.matchedRuleId = rule.id;

    const { spell: mergedSpell, mergeSummary } = buildFusedSpell(baseSpell, catalystSpell, rule, options);
    const { spell: balancedSpell, report: balanceReport } = balanceFusedSpell(
      baseSpell,
      catalystSpell,
      mergedSpell,
      rule,
    );

    const outputCheck = validateFusedSpellOutput(balancedSpell);
    if (!outputCheck.valid) {
      return {
        ok: false,
        rule,
        compatibility: {
          ...compatibility,
          compatible: false,
          errors: [...compatibility.errors, ...outputCheck.errors],
        },
        mergeSummary,
        balanceReport,
        errors: outputCheck.errors,
        warnings: [...compatibility.warnings, ...balanceReport.warnings],
      };
    }

    const preview = buildFusionPreview(balancedSpell, rule, mergeSummary, balanceReport);
    return {
      ok: true,
      spell: balancedSpell,
      rule,
      compatibility,
      mergeSummary,
      balanceReport,
      preview,
      errors: [],
      warnings: [...compatibility.warnings, ...balanceReport.warnings],
    };
  }
}

export const defaultFusionEngine = new SpellFusionEngine();
