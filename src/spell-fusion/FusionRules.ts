import { getElementDefinition } from '../magic/ElementSystem';
import type { ElementId } from '../magic/types';
import {
  buildArcaneCatalystInteraction,
  buildResonantFallbackInteraction,
  ELEMENTAL_INTERACTIONS,
} from './ElementalSynergySystem';
import type { ElementalInteractionSpec, FusionRule } from './types';

function specToRule(spec: ElementalInteractionSpec, priority = 100): FusionRule {
  const primary = spec.composition[0]?.element ?? spec.baseElement;
  const secondary = spec.composition[1]?.element ?? spec.catalystElement;
  return {
    id: spec.id,
    name: spec.resultName,
    baseElement: spec.baseElement,
    catalystElement: spec.catalystElement,
    orderSensitive: spec.orderSensitive,
    resultElement: primary,
    secondaryElement: secondary,
    resultNameTemplate: spec.resultName,
    description: spec.description,
    synergyKind: spec.synergyKind,
    synergyBehavior: spec.synergyNote,
    conflictBehavior:
      spec.conflictNote ?? 'Incompatible traits are resolved deterministically in favor of the base delivery.',
    composition: spec.composition,
    balanceModifiers: spec.balanceModifiers,
    visual: spec.visual,
    secondaryBehavior: spec.defaultSecondaryBehavior,
    bonusEffects: spec.bonusEffects,
    priority,
  };
}

/**
 * Built-in declarative fusion rules derived from the elemental interaction matrix
 * plus Arcane catalyst amplification and universal fallback rules.
 */
export function createDefaultFusionRules(): FusionRule[] {
  const rules: FusionRule[] = ELEMENTAL_INTERACTIONS.map((spec) =>
    specToRule(spec, spec.orderSensitive ? 120 : 100),
  );

  // Add Arcane catalyst wildcard rules for every non-arcane element
  const partnerElements: readonly ElementId[] = [
    'fire',
    'water',
    'ice',
    'lightning',
    'earth',
    'wind',
    'light',
    'darkness',
  ];
  for (const el of partnerElements) {
    const spec = buildArcaneCatalystInteraction(el, 'arcane');
    rules.push(specToRule(spec, 80));
  }

  // Add pure same-element reinforcement rules for every element
  const allElements: readonly ElementId[] = [...partnerElements, 'arcane'];
  for (const el of allElements) {
    const spec = buildResonantFallbackInteraction(el, el);
    rules.push(specToRule(spec, 60));
  }

  return rules;
}

/**
 * Builds a deterministic fallback rule for any uncovered elemental combination.
 */
export function createDynamicHybridRule(
  baseElement: ElementId,
  catalystElement: ElementId,
): FusionRule {
  if (baseElement === 'arcane' || catalystElement === 'arcane') {
    return specToRule(buildArcaneCatalystInteraction(baseElement, catalystElement), 50);
  }
  const spec = buildResonantFallbackInteraction(baseElement, catalystElement);
  const baseDef = getElementDefinition(baseElement);
  const catDef = getElementDefinition(catalystElement);
  return {
    ...specToRule(spec, 10),
    resultNameTemplate:
      baseElement === catalystElement
        ? `Greater ${baseDef.displayName}`
        : `${baseDef.displayName} ${catDef.displayName} Surge`,
  };
}
