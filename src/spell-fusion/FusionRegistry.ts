import type { SpellDefinition } from '../magic/types';
import { createDefaultFusionRules, createDynamicHybridRule } from './FusionRules';
import type { FusionRule } from './types';

/**
 * Deterministic registry for looking up, registering, and listing spell fusion rules.
 * Evaluates exact order-sensitive matches before symmetric rules and dynamic fallbacks.
 */
export class FusionRegistry {
  private readonly rules = new Map<string, FusionRule>();

  constructor(initialRules: readonly FusionRule[] = createDefaultFusionRules()) {
    for (const rule of initialRules) {
      this.register(rule);
    }
  }

  register(rule: FusionRule): void {
    this.rules.set(rule.id, rule);
  }

  unregister(ruleId: string): boolean {
    return this.rules.delete(ruleId);
  }

  get(ruleId: string): FusionRule | undefined {
    return this.rules.get(ruleId);
  }

  list(): readonly FusionRule[] {
    return Array.from(this.rules.values()).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  }

  /**
   * Matches the highest-priority deterministic rule for base + catalyst spells.
   */
  match(baseSpell: SpellDefinition, catalystSpell: SpellDefinition): FusionRule {
    const baseEl = baseSpell.element;
    const catEl = catalystSpell.element;

    const candidates = this.list();

    // 1. Exact ordered match
    for (const rule of candidates) {
      if (rule.baseElement === baseEl && rule.catalystElement === catEl) {
        if (this.deliveryAllowed(rule, baseSpell, catalystSpell)) {
          return rule;
        }
      }
    }

    // 2. Reverse match only when rule is not order-sensitive
    for (const rule of candidates) {
      if (!rule.orderSensitive && rule.baseElement === catEl && rule.catalystElement === baseEl) {
        if (this.deliveryAllowed(rule, baseSpell, catalystSpell)) {
          return rule;
        }
      }
    }

    // 3. Universal deterministic hybrid fallback
    return createDynamicHybridRule(baseEl, catEl);
  }

  private deliveryAllowed(
    rule: FusionRule,
    baseSpell: SpellDefinition,
    catalystSpell: SpellDefinition,
  ): boolean {
    if (!rule.allowedDeliveryPairs || rule.allowedDeliveryPairs.length === 0) return true;
    const bd = baseSpell.delivery.type;
    const cd = catalystSpell.delivery.type;
    return rule.allowedDeliveryPairs.some(([a, b]) => a === bd && b === cd);
  }
}
