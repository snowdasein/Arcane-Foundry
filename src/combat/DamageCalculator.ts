import { clamp } from '../utils/math';
import {
  COMBAT_LIMITS,
  type CombatDamageElement,
  type DamageCalculationBreakdown,
  type DamageRequest,
  type DefenseProfile,
} from './DamageTypes';

function clampResistance(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(value as number, COMBAT_LIMITS.MIN_RESISTANCE, COMBAT_LIMITS.MAX_RESISTANCE);
}

/**
 * Pure, validated damage mitigation calculator shared across player combat
 * and future enemy/boss systems. Safe bounds prevent extreme modifier stacking
 * from producing NaN, negative damage, or accidental permanent immunity.
 */
export function calculateCombatDamage(
  request: DamageRequest,
  defense: DefenseProfile,
  options: { isDead: boolean },
): DamageCalculationBreakdown {
  const element: CombatDamageElement = request.element;
  const category = request.category;

  if (!Number.isFinite(request.rawAmount) || request.rawAmount <= 0) {
    return {
      rawAmount: 0,
      element,
      category,
      resistanceApplied: 0,
      armorMitigationFraction: 0,
      damageReductionFraction: 0,
      flatReductionApplied: 0,
      finalAmount: 0,
      wasResisted: false,
      wasVulnerable: false,
      blockedByDeath: options.isDead,
      blockedByImmunity: false,
      invalidInput: !Number.isFinite(request.rawAmount) || request.rawAmount < 0,
    };
  }

  const rawAmount = request.rawAmount;

  if (options.isDead) {
    return {
      rawAmount,
      element,
      category,
      resistanceApplied: 0,
      armorMitigationFraction: 0,
      damageReductionFraction: 0,
      flatReductionApplied: 0,
      finalAmount: 0,
      wasResisted: false,
      wasVulnerable: false,
      blockedByDeath: true,
      blockedByImmunity: false,
      invalidInput: false,
    };
  }

  if (defense.immunitySeconds > 0 && !request.ignoreImmunity) {
    return {
      rawAmount,
      element,
      category,
      resistanceApplied: 0,
      armorMitigationFraction: 0,
      damageReductionFraction: 0,
      flatReductionApplied: 0,
      finalAmount: 0,
      wasResisted: false,
      wasVulnerable: false,
      blockedByDeath: false,
      blockedByImmunity: true,
      invalidInput: false,
    };
  }

  // 1) Elemental resistance / vulnerability
  const resistance = clampResistance(defense.resistances[element]);
  let working = rawAmount * (1 - resistance);

  // 2) Armor mitigation (full effectiveness vs physical, 55% vs elemental direct/area, 25% vs DoT)
  const safeArmor = Number.isFinite(defense.armor)
    ? clamp(defense.armor, 0, COMBAT_LIMITS.MAX_ARMOR)
    : 0;
  let armorMitigationFraction = 0;
  if (!request.ignoreArmor && safeArmor > 0) {
    const baseArmorFraction = safeArmor / (safeArmor + COMBAT_LIMITS.ARMOR_MITIGATION_K);
    const schoolWeight =
      element === 'physical'
        ? 1
        : category === 'dot'
          ? 0.25
          : 0.55;
    armorMitigationFraction = clamp(baseArmorFraction * schoolWeight, 0, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION);
    working *= 1 - armorMitigationFraction;
  }

  // 3) General percentage damage reduction (strictly capped below 100%)
  const dr = Number.isFinite(defense.damageReduction)
    ? clamp(defense.damageReduction, 0, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION)
    : 0;
  if (dr > 0) {
    working *= 1 - dr;
  }

  // 4) Flat reduction (clamped so positive hits still deal at least 1 damage unless immune/shielded)
  const flat = Number.isFinite(defense.flatReduction)
    ? clamp(defense.flatReduction, 0, COMBAT_LIMITS.MAX_FLAT_REDUCTION)
    : 0;
  let flatReductionApplied = 0;
  if (flat > 0 && working > 1) {
    const maxFlat = Math.min(flat, working - 1);
    working -= maxFlat;
    flatReductionApplied = maxFlat;
  }

  const finalAmount = Math.max(1, Math.round(working));

  return {
    rawAmount,
    element,
    category,
    resistanceApplied: resistance,
    armorMitigationFraction,
    damageReductionFraction: dr,
    flatReductionApplied,
    finalAmount,
    wasResisted: resistance > 0.01,
    wasVulnerable: resistance < -0.01,
    blockedByDeath: false,
    blockedByImmunity: false,
    invalidInput: false,
  };
}
