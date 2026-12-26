import { getElementDefinition } from './ElementSystem';
import { drainTargetShields } from './MagicEffects';
import type {
  DamageData,
  ElementalCompositionEntry,
  ElementId,
  TargetEntity,
  Vec3Mutable,
} from './types';

/**
 * Tracks executionId:targetId pairs to prevent duplicate single-hit impacts
 * from the same spell instance (e.g., piercing or multi-frame AoE sweeps).
 */
export class DuplicateImpactTracker {
  private readonly seen = new Set<string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 512) {
    this.maxEntries = maxEntries;
  }

  private key(executionId: number, targetId: string): string {
    return `${executionId}:${targetId}`;
  }

  hasHit(executionId: number, targetId: string): boolean {
    return this.seen.has(this.key(executionId, targetId));
  }

  markHit(executionId: number, targetId: string): boolean {
    const k = this.key(executionId, targetId);
    if (this.seen.has(k)) return false;
    if (this.seen.size >= this.maxEntries) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
    this.seen.add(k);
    return true;
  }

  clear(): void {
    this.seen.clear();
  }
}

/**
 * Computes the normalized weighted base damage multiplier across a spell's
 * elemental composition (falls back to single primary element for v1 spells).
 */
export function calculateCompositeElementMultiplier(
  composition: readonly ElementalCompositionEntry[] | undefined,
  fallbackElement: ElementId,
): number {
  if (!composition || composition.length === 0) {
    return getElementDefinition(fallbackElement).baseDamageMultiplier;
  }
  let weightedSum = 0;
  let totalWeight = 0;
  for (let i = 0; i < composition.length; i++) {
    const entry = composition[i];
    if (!Number.isFinite(entry.weight) || entry.weight <= 0) continue;
    const elem = getElementDefinition(entry.element);
    weightedSum += elem.baseDamageMultiplier * entry.weight;
    totalWeight += entry.weight;
  }
  if (totalWeight <= 0) {
    return getElementDefinition(fallbackElement).baseDamageMultiplier;
  }
  return Number((weightedSum / totalWeight).toFixed(4));
}

/**
 * Calculates scaled damage/healing magnitude using element multiplier and charge power.
 */
export function calculateScaledAmount(
  rawMagnitude: number,
  element: ElementId,
  powerMultiplier = 1,
  falloffMultiplier = 1,
  composition?: readonly ElementalCompositionEntry[],
): number {
  if (!Number.isFinite(rawMagnitude) || rawMagnitude <= 0) return 0;
  const elemMult = calculateCompositeElementMultiplier(composition, element);
  const mult = Math.max(0, powerMultiplier) * Math.max(0, falloffMultiplier);
  return Math.max(0, Math.round(rawMagnitude * elemMult * mult));
}

/**
 * Applies damage against any generic TargetEntity (player, dummy, npc, monster),
 * honoring active shields before reducing health.
 */
export function applyDamageToTarget(
  target: TargetEntity,
  amount: number,
  element: ElementId,
  executionId: number,
  sourceId: string,
  isPeriodic = false,
  knockback?: Vec3Mutable,
): DamageData {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  if (!target.alive) {
    return {
      executionId,
      sourceId,
      targetId: target.id,
      element,
      rawAmount: safeAmount,
      finalAmount: 0,
      isHealing: false,
      isPeriodic,
      knockback,
    };
  }

  let remaining = safeAmount;

  if (remaining > 0) {
    const drained = drainTargetShields(target, remaining);
    remaining -= drained;
  }

  const applied = Math.min(target.health, remaining);
  if (applied > 0) {
    target.health = Math.max(0, target.health - applied);
    if (target.health <= 0 && target.kind !== 'player') {
      target.alive = false;
    }
  }

  target.hitFlashTimer = isPeriodic ? 0.14 : 0.24;
  target.lastDamageText = safeAmount > 0 ? (applied > 0 ? `-${safeAmount}` : 'ABSORB') : 'ABSORB';
  target.lastDamageIsHeal = false;
  target.lastDamageTimer = 1.15;

  return {
    executionId,
    sourceId,
    targetId: target.id,
    element,
    rawAmount: safeAmount,
    finalAmount: applied,
    isHealing: false,
    isPeriodic,
    knockback,
  };
}

/**
 * Applies healing clamped cleanly to target.maxHealth.
 */
export function applyHealingToTarget(
  target: TargetEntity,
  amount: number,
  element: ElementId,
  executionId: number,
  sourceId: string,
): DamageData {
  const safeAmount = Math.max(0, Math.round(amount));
  const missing = Math.max(0, target.maxHealth - target.health);
  const healed = Math.min(missing, safeAmount);

  if (healed > 0) {
    target.health += healed;
  }
  if (!target.alive && target.health > 0) {
    target.alive = true;
  }

  target.lastDamageText = `+${safeAmount}`;
  target.lastDamageIsHeal = true;
  target.lastDamageTimer = 1.15;

  return {
    executionId,
    sourceId,
    targetId: target.id,
    element,
    rawAmount: safeAmount,
    finalAmount: healed,
    isHealing: true,
    isPeriodic: false,
  };
}
