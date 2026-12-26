/**
 * Phase 5 strict TypeScript contracts for the deterministic, data-driven Spell Fusion System.
 * Preserves Phase 1 architectural aliases for full backward compatibility.
 */

import type {
  BehaviorType,
  DeliveryType,
  EffectConfiguration,
  EffectType,
  ElementalCompositionEntry,
  ElementId,
  SecondaryFusionDelivery,
  SpellBlueprint,
  SpellDefinition,
  SpellElement,
} from '../magic/types';

export const FUSION_ENGINE_VERSION = 1;
export const MAX_FUSION_GENERATION = 3;

export interface FusionVisualIdentity {
  primaryElement: ElementId;
  secondaryElement: ElementId;
  primaryAccent: string;
  secondaryAccent: string;
  blendLabel: string;
  auraStyle: 'steam' | 'thermal_shock' | 'firestorm' | 'conductive' | 'glacial' | 'molten' | 'sandstorm' | 'twilight' | 'harmonic' | 'resonant';
}

export interface FusionBalanceModifiers {
  manaMultiplier: number;
  cooldownMultiplier: number;
  damageMultiplier: number;
  healingMultiplier: number;
  radiusMultiplier: number;
  rangeMultiplier: number;
  speedMultiplier: number;
  durationMultiplier: number;
}

export type FusionSynergyKind =
  | 'amplification'
  | 'reaction_zone'
  | 'chain_conduction'
  | 'thermal_shock'
  | 'kinetic_expansion'
  | 'equilibrium'
  | 'reinforcement';

export interface ElementalInteractionSpec {
  id: string;
  baseElement: ElementId;
  catalystElement: ElementId;
  orderSensitive: boolean;
  resultName: string;
  synergyKind: FusionSynergyKind;
  description: string;
  conflictNote?: string;
  synergyNote: string;
  composition: readonly ElementalCompositionEntry[];
  balanceModifiers: FusionBalanceModifiers;
  visual: FusionVisualIdentity;
  defaultSecondaryBehavior?: SecondaryFusionDelivery;
  bonusEffects?: readonly EffectConfiguration[];
}

export interface FusionRule {
  id: string;
  name: string;
  /** Input element pair; null acts as wildcard for catalyst/same-element fallback */
  baseElement: ElementId | null;
  catalystElement: ElementId | null;
  orderSensitive: boolean;
  /** Optional allowed delivery pairs; if omitted, all standard combinations are allowed */
  allowedDeliveryPairs?: readonly (readonly [DeliveryType, DeliveryType])[];
  resultElement: ElementId;
  secondaryElement: ElementId;
  resultNameTemplate: string;
  description: string;
  synergyKind: FusionSynergyKind;
  synergyBehavior: string;
  conflictBehavior: string;
  composition: readonly ElementalCompositionEntry[];
  balanceModifiers: FusionBalanceModifiers;
  visual: FusionVisualIdentity;
  secondaryBehavior?: SecondaryFusionDelivery;
  bonusEffects?: readonly EffectConfiguration[];
  /** Higher priority wins when multiple rules match */
  priority: number;
}

export interface FusionCompatibilityResult {
  compatible: boolean;
  errors: string[];
  warnings: string[];
  baseGeneration: number;
  catalystGeneration: number;
  resultingGeneration: number;
  matchedRuleId?: string;
}

export interface FusionMergeSummary {
  deliveryPair: string;
  resultingDelivery: DeliveryType;
  resultingCasting: string;
  preservedBehaviors: readonly BehaviorType[];
  combinedEffects: readonly EffectType[];
  removedIncompatible: readonly string[];
  generatedFeatures: readonly string[];
  resultingBehaviorNote: string;
}

export interface StatDelta {
  label: string;
  baseValue: number;
  catalystValue: number;
  resultValue: number;
  unit: string;
  deltaFromAverage: number;
  capped?: boolean;
}

export interface FusionBalanceReport {
  powerBudget: number;
  complexityFactor: number;
  synergyAdjustment: number;
  deltas: readonly StatDelta[];
  warnings: readonly string[];
  limitsApplied: readonly string[];
}

export interface FusionOptions {
  customName?: string;
  customDescription?: string;
  existingIds?: Iterable<string>;
  /** Fixed timestamp string for fully deterministic unit tests */
  timestampIso?: string;
}

export interface FusionPreviewModel {
  spell: SpellDefinition;
  ruleId: string;
  ruleName: string;
  interactionLabel: string;
  synergyKind: FusionSynergyKind;
  synergyNote: string;
  conflictNote?: string;
  visual: FusionVisualIdentity;
  composition: readonly ElementalCompositionEntry[];
  deliveryType: DeliveryType;
  secondaryBehavior?: SecondaryFusionDelivery;
  mergeSummary: FusionMergeSummary;
  balanceReport: FusionBalanceReport;
  primaryStats: {
    manaCost: number;
    cooldownSeconds: number;
    estimatedDamage: number;
    estimatedHealing: number;
    estimatedShield: number;
    rangeMeters: number;
    durationSeconds: number;
    castTimeSeconds: number;
  };
}

export interface FusionResult {
  ok: boolean;
  spell?: SpellDefinition;
  rule?: FusionRule;
  compatibility: FusionCompatibilityResult;
  mergeSummary?: FusionMergeSummary;
  balanceReport?: FusionBalanceReport;
  preview?: FusionPreviewModel;
  errors: string[];
  warnings: string[];
}

// --- Preserved Phase 1 Compatibility Aliases ---
export interface SpellFusionRecipeInput {
  baseSpell: SpellBlueprint;
  catalystSpell: SpellBlueprint;
  catalystRatio: number;
}

export interface SpellFusionRule {
  elements: [SpellElement, SpellElement];
  resultName: string;
  stabilityFactor: number;
}
