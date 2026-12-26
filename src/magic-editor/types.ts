/**
 * Unified Phase 4 architectural contracts for Spell Forge (visual spell editor).
 * Preserves legacy Phase 1 draft aliases while operating directly on SpellDefinition.
 */

import type {
  BehaviorType,
  CastingType,
  DeliveryType,
  EffectType,
  ElementId,
  SpellBlueprint,
  SpellComponentRef,
  SpellDefinition,
  StackingPolicy,
} from '../magic/types';

export type SpellForgeTab = 'element' | 'build' | 'effects' | 'preview';

export interface SpellStats {
  manaCost: number;
  cooldownSeconds: number;
  totalDamage: number;
  totalHealing: number;
  totalShield: number;
  durationSeconds: number;
  rangeMeters: number;
  castTimeSeconds: number;
  effectCount: number;
  elementMultiplier: number;
}

export interface SpellForgeDraft {
  spell: SpellDefinition;
  isDirty: boolean;
  editingExistingId: string | null;
  validationErrors: string[];
}

export interface OptionMeta<T extends string> {
  id: T;
  label: string;
  description: string;
}

export interface ElementMeta {
  id: ElementId;
  description: string;
  identity: string;
}

export type CastingOptionMeta = OptionMeta<CastingType>;
export type DeliveryOptionMeta = OptionMeta<DeliveryType>;
export type BehaviorOptionMeta = OptionMeta<BehaviorType>;
export type EffectOptionMeta = OptionMeta<EffectType>;
export type StackingOptionMeta = OptionMeta<StackingPolicy>;

// --- Preserved Phase 1 Compatibility Contracts ---
export interface MagicEditorDraft {
  blueprint: SpellBlueprint;
  isDirty: boolean;
  validationErrors: string[];
}

export interface EditorSlotConstraint {
  slot: SpellComponentRef['slot'];
  minCount: number;
  maxCount: number;
}
