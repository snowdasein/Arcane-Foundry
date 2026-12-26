import type { ElementId, StatusEffectType } from '../magic/types';

/**
 * Combat damage elements cover all 9 Magic Core elements plus physical impacts.
 */
export type CombatDamageElement = ElementId | 'physical';

export type DamageCategory = 'direct' | 'area' | 'dot' | 'secondary_fusion';

export type DefensePresetId = 'balanced' | 'fire_ward' | 'frost_vulnerable' | 'arcane_bastion';

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

export const COMBAT_LIMITS = {
  DEFAULT_MAX_HEALTH: 100,
  MIN_RESISTANCE: -0.75, // Up to +75% vulnerability
  MAX_RESISTANCE: 0.75, // Up to 75% elemental resistance (no accidental permanent immunity)
  MAX_ARMOR: 500,
  ARMOR_MITIGATION_K: 100, // armor / (armor + K)
  MAX_DAMAGE_REDUCTION: 0.75, // Combined % DR capped at 75%
  MAX_FLAT_REDUCTION: 40,
  MAX_SHIELD_CAPACITY: 500,
} as const;

export const ALL_COMBAT_ELEMENTS: readonly CombatDamageElement[] = [
  'physical',
  'fire',
  'water',
  'ice',
  'lightning',
  'earth',
  'wind',
  'arcane',
  'light',
  'darkness',
] as const;

export interface DamageRequest {
  rawAmount: number;
  element: CombatDamageElement;
  category: DamageCategory;
  sourceId: string;
  sourceLabel?: string;
  /** Optional world position of attacker/hazard for directional feedback arcs */
  origin?: WorldPoint;
  /** Bypass armor mitigation (e.g., true-damage test hits or internal effects) */
  ignoreArmor?: boolean;
  /** Bypass shield pool */
  ignoreShield?: boolean;
  /** Explicitly flag lethal hit (still respects death guard; respects immunity unless ignored) */
  ignoreImmunity?: boolean;
  /** Optional timestamp (ms) for deterministic logs/replays */
  timestampMs?: number;
}

export interface DefenseProfile {
  armor: number;
  /** Percentage general damage reduction [0..0.75] */
  damageReduction: number;
  /** Flat damage reduction applied after percentage mitigations [0..40] */
  flatReduction: number;
  /** Per-element resistance (+ resists, - vulnerable) clamped to [-0.75..0.75] */
  resistances: Partial<Record<CombatDamageElement, number>>;
  /** Temporary immunity remaining seconds (> 0 blocks incoming damage) */
  immunitySeconds: number;
}

export interface DamageCalculationBreakdown {
  rawAmount: number;
  element: CombatDamageElement;
  category: DamageCategory;
  resistanceApplied: number;
  armorMitigationFraction: number;
  damageReductionFraction: number;
  flatReductionApplied: number;
  finalAmount: number;
  wasResisted: boolean;
  wasVulnerable: boolean;
  blockedByDeath: boolean;
  blockedByImmunity: boolean;
  invalidInput: boolean;
}

export interface DamageOutcome {
  applied: boolean;
  breakdown: DamageCalculationBreakdown;
  shieldAbsorbed: number;
  shieldsBroken: number;
  healthLost: number;
  remainingHealth: number;
  remainingShield: number;
  triggeredDeath: boolean;
  origin?: WorldPoint;
  sourceId: string;
  sourceLabel?: string;
}

export interface ShieldInstance {
  id: number;
  sourceId: string;
  label: string;
  element: CombatDamageElement;
  capacity: number;
  remaining: number;
  durationSeconds: number;
  remainingSeconds: number;
  regenPerSecond: number;
  /** Higher priority shields absorb first; ties break by shortest remaining duration */
  priority: number;
}

export interface ShieldGrantOptions {
  amount: number;
  durationSeconds: number;
  sourceId?: string;
  label?: string;
  element?: CombatDamageElement;
  regenPerSecond?: number;
  priority?: number;
}

export interface PlayerStatusSummary {
  type: StatusEffectType;
  element: ElementId;
  remainingSeconds: number;
  stacks: number;
}

export interface PlayerCombatSnapshot {
  health: number;
  maxHealth: number;
  shield: number;
  maxShieldCapacity: number;
  shieldCount: number;
  alive: boolean;
  isDead: boolean;
  deathCount: number;
  lastDeathCause: string;
  lastDamageElement: CombatDamageElement;
  armor: number;
  damageReduction: number;
  immunitySeconds: number;
  resistances: Partial<Record<CombatDamageElement, number>>;
  defensePreset: DefensePresetId | 'custom';
  lowHealth: boolean;
}
