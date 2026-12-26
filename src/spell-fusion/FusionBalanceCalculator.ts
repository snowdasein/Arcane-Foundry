import { calculateCompositeElementMultiplier } from '../magic/DamageSystem';
import { SPELL_LIMITS } from '../magic/SpellValidator';
import type { SpellDefinition } from '../magic/types';
import type { FusionBalanceReport, FusionRule, StatDelta } from './types';

/**
 * Centralized, configurable balancing coefficients for fused spells.
 * Prevents runaway power creep while rewarding meaningful elemental/component synergies.
 */
export const FUSION_BALANCE_CONFIG = {
  baseCostRatio: 0.56,
  catalystCostRatio: 0.44,
  perExtraEffectManaPenalty: 3.5,
  perExtraEffectCooldownPenalty: 0.12,
  dotManaWeight: 4.0,
  ccManaWeight: 5.5,
  secondaryBehaviorManaCost: 7.0,
  secondaryBehaviorCooldownAdd: 0.35,
  homingManaPenalty: 4.0,
  piercingManaPenalty: 3.5,
  explosiveManaPenalty: 4.5,
  persistentManaPenalty: 4.0,
  channelManaPenalty: 3.0,
  maxFusedDamagePerEffect: 95,
  maxFusedHealingPerEffect: 90,
  maxFusedShieldPerEffect: 85,
  maxFusedManaCost: 110,
  maxFusedCooldownSeconds: 18,
  minFusedManaCost: 8,
  minFusedCooldownSeconds: 0.45,
} as const;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function estimateSpellDamage(spell: SpellDefinition): number {
  const mult = calculateCompositeElementMultiplier(spell.elementalComposition, spell.element);
  let total = 0;
  for (const fx of spell.effects) {
    if (fx.type === 'direct_damage' || fx.type === 'area_damage') {
      total += fx.magnitude * mult;
    } else if (fx.type === 'burn' || fx.type === 'dot') {
      const ticks =
        fx.durationSeconds > 0 && fx.tickIntervalSeconds > 0
          ? Math.floor(fx.durationSeconds / fx.tickIntervalSeconds)
          : 0;
      total += fx.magnitude * mult * ticks;
    }
  }
  return Math.round(total);
}

function estimateSpellHealing(spell: SpellDefinition): number {
  const mult = calculateCompositeElementMultiplier(spell.elementalComposition, spell.element);
  let total = 0;
  for (const fx of spell.effects) {
    if (fx.type === 'healing') {
      total += fx.magnitude * mult;
    }
  }
  return Math.round(total);
}

/**
 * Computes and applies balanced stats to a freshly merged fused SpellDefinition,
 * returning both the balanced spell and a structured delta report for UI preview.
 */
export function balanceFusedSpell(
  baseSpell: SpellDefinition,
  catalystSpell: SpellDefinition,
  mergedSpell: SpellDefinition,
  rule: FusionRule,
): { spell: SpellDefinition; report: FusionBalanceReport } {
  const cfg = FUSION_BALANCE_CONFIG;
  const mods = rule.balanceModifiers;
  const limitsApplied: string[] = [];
  const warnings: string[] = [];

  // 1. Complexity & trait accounting
  const traits = new Set(mergedSpell.behavior.traits);
  let complexityScore = Math.max(0, mergedSpell.effects.length - 1) * 0.14;
  let traitManaAdd = 0;

  if (mergedSpell.effects.some((e) => e.type === 'burn' || e.type === 'dot')) {
    traitManaAdd += cfg.dotManaWeight;
    complexityScore += 0.12;
  }
  if (mergedSpell.effects.some((e) => e.type === 'freeze' || e.type === 'stun' || e.type === 'slow')) {
    traitManaAdd += cfg.ccManaWeight;
    complexityScore += 0.14;
  }
  if (traits.has('homing')) {
    traitManaAdd += cfg.homingManaPenalty;
    complexityScore += 0.12;
  }
  if (traits.has('piercing')) {
    traitManaAdd += cfg.piercingManaPenalty;
    complexityScore += 0.1;
  }
  if (traits.has('explosive')) {
    traitManaAdd += cfg.explosiveManaPenalty;
    complexityScore += 0.14;
  }
  if (traits.has('persistent')) {
    traitManaAdd += cfg.persistentManaPenalty;
    complexityScore += 0.1;
  }
  if (mergedSpell.casting.type === 'channeling' || mergedSpell.casting.type === 'continuous') {
    traitManaAdd += cfg.channelManaPenalty;
    complexityScore += 0.1;
  }
  if (mergedSpell.secondaryBehavior) {
    traitManaAdd += cfg.secondaryBehaviorManaCost;
    complexityScore += 0.22;
  }

  // 2. Balance mana cost
  const blendedMana = baseSpell.manaCost * cfg.baseCostRatio + catalystSpell.manaCost * cfg.catalystCostRatio;
  let rawMana = blendedMana * mods.manaMultiplier + traitManaAdd * 0.55;
  let manaCapped = false;
  if (rawMana > cfg.maxFusedManaCost) {
    rawMana = cfg.maxFusedManaCost;
    manaCapped = true;
    limitsApplied.push(`Mana cost capped at ${cfg.maxFusedManaCost}`);
  }
  const manaCost = Math.round(clamp(rawMana, cfg.minFusedManaCost, SPELL_LIMITS.maxManaCost));

  // 3. Balance cooldown
  const blendedCd = baseSpell.cooldownSeconds * cfg.baseCostRatio + catalystSpell.cooldownSeconds * cfg.catalystCostRatio;
  let rawCd =
    blendedCd * mods.cooldownMultiplier +
    Math.max(0, mergedSpell.effects.length - 2) * cfg.perExtraEffectCooldownPenalty +
    (mergedSpell.secondaryBehavior ? cfg.secondaryBehaviorCooldownAdd : 0);
  let cdCapped = false;
  if (rawCd > cfg.maxFusedCooldownSeconds) {
    rawCd = cfg.maxFusedCooldownSeconds;
    cdCapped = true;
    limitsApplied.push(`Cooldown capped at ${cfg.maxFusedCooldownSeconds}s`);
  }
  const cooldownSeconds = Number(clamp(rawCd, cfg.minFusedCooldownSeconds, SPELL_LIMITS.maxCooldownSeconds).toFixed(2));

  // 4. Balance effects magnitude with power dampening for high effect count
  const effectCountDamp =
    mergedSpell.effects.length <= 2
      ? 1.0
      : mergedSpell.effects.length === 3
        ? 0.94
        : mergedSpell.effects.length === 4
          ? 0.88
          : 0.82;

  let damageCapped = false;
  const balancedEffects = mergedSpell.effects.map((fx) => {
    const next = { ...fx };
    if (fx.type === 'direct_damage' || fx.type === 'area_damage') {
      const scaled = fx.magnitude * mods.damageMultiplier * effectCountDamp;
      if (scaled > cfg.maxFusedDamagePerEffect) {
        damageCapped = true;
        limitsApplied.push(`Effect damage clamped to ${cfg.maxFusedDamagePerEffect}`);
      }
      next.magnitude = Math.round(clamp(scaled, 4, cfg.maxFusedDamagePerEffect));
    } else if (fx.type === 'burn' || fx.type === 'dot') {
      next.magnitude = Math.round(clamp(fx.magnitude * mods.damageMultiplier * 0.95, 2, 24));
      next.durationSeconds = Number(
        clamp(fx.durationSeconds * mods.durationMultiplier, Math.max(0.75, fx.tickIntervalSeconds || 0.75), SPELL_LIMITS.maxDurationSeconds).toFixed(2),
      );
      if (next.tickIntervalSeconds <= 0) next.tickIntervalSeconds = 0.75;
      if (next.tickIntervalSeconds > next.durationSeconds) next.tickIntervalSeconds = next.durationSeconds;
    } else if (fx.type === 'healing') {
      next.magnitude = Math.round(clamp(fx.magnitude * mods.healingMultiplier * effectCountDamp, 6, cfg.maxFusedHealingPerEffect));
    } else if (fx.type === 'shield') {
      next.magnitude = Math.round(clamp(fx.magnitude * mods.healingMultiplier * 0.95, 8, cfg.maxFusedShieldPerEffect));
      next.durationSeconds = Number(clamp(fx.durationSeconds * mods.durationMultiplier, 2, 12).toFixed(2));
    } else if (fx.type === 'knockback') {
      next.magnitude = Number(clamp(fx.magnitude * Math.max(0.95, mods.speedMultiplier), 2, SPELL_LIMITS.maxKnockback).toFixed(1));
    } else if (fx.type === 'slow') {
      next.magnitude = Number(clamp(fx.magnitude, 0.15, 0.7).toFixed(2));
      next.durationSeconds = Number(clamp(fx.durationSeconds * mods.durationMultiplier, 0.8, 6).toFixed(2));
    } else if (fx.type === 'freeze' || fx.type === 'stun') {
      next.durationSeconds = Number(clamp(fx.durationSeconds * Math.min(1.05, mods.durationMultiplier), 0.4, 2.8).toFixed(2));
    }
    return next;
  });

  // 5. Balance delivery spatial parameters
  const delivery = { ...mergedSpell.delivery };
  delivery.speed = Number(clamp(delivery.speed * mods.speedMultiplier, 4, SPELL_LIMITS.maxSpeed).toFixed(1));
  delivery.range = Number(clamp(delivery.range * mods.rangeMultiplier, 4, SPELL_LIMITS.maxRange).toFixed(1));
  delivery.radius = Number(
    clamp(
      delivery.radius * (delivery.type === 'projectile' ? Math.min(1.2, mods.radiusMultiplier) : mods.radiusMultiplier),
      0.2,
      SPELL_LIMITS.maxRadius,
    ).toFixed(2),
  );
  if (delivery.type !== 'projectile') {
    delivery.durationSeconds = Number(clamp(delivery.durationSeconds * mods.durationMultiplier, 0.25, SPELL_LIMITS.maxDurationSeconds).toFixed(2));
  } else {
    delivery.lifetimeSeconds = Number(clamp(delivery.lifetimeSeconds * Math.max(0.95, mods.durationMultiplier * 0.95), 0.8, SPELL_LIMITS.maxLifetimeSeconds).toFixed(2));
  }

  // Balance explosion radius on explosive trait
  const behavior = { ...mergedSpell.behavior, traits: [...mergedSpell.behavior.traits] };
  if (behavior.traits.includes('explosive')) {
    behavior.explosionRadius = Number(
      clamp(Math.max(2.2, behavior.explosionRadius) * mods.radiusMultiplier, 1.5, SPELL_LIMITS.maxExplosionRadius).toFixed(2),
    );
  }

  // Balance casting times
  const casting = { ...mergedSpell.casting };
  if (casting.type === 'charged') {
    casting.chargeTimeSeconds = Number(clamp(casting.chargeTimeSeconds, 0.35, 2.2).toFixed(2));
    casting.maxChargeMultiplier = Number(clamp(casting.maxChargeMultiplier, 1.2, 2.2).toFixed(2));
  }

  const balancedSpell: SpellDefinition = {
    ...mergedSpell,
    manaCost,
    cooldownSeconds,
    casting,
    delivery,
    behavior,
    effects: balancedEffects,
  };

  if (manaCost >= 55) {
    warnings.push('High mana cost — reserve for burst combos or wait for mana regeneration.');
  }
  if (cooldownSeconds >= 5.5) {
    warnings.push('Extended cooldown reflects strong combined effects or secondary zone.');
  }

  const baseDmg = estimateSpellDamage(baseSpell);
  const catDmg = estimateSpellDamage(catalystSpell);
  const resDmg = estimateSpellDamage(balancedSpell);
  const baseHeal = estimateSpellHealing(baseSpell);
  const catHeal = estimateSpellHealing(catalystSpell);
  const resHeal = estimateSpellHealing(balancedSpell);

  const avgMana = (baseSpell.manaCost + catalystSpell.manaCost) * 0.5;
  const avgCd = (baseSpell.cooldownSeconds + catalystSpell.cooldownSeconds) * 0.5;
  const avgDmg = (baseDmg + catDmg) * 0.5;
  const avgRange =
    ((baseSpell.delivery.type === 'aoe' || baseSpell.delivery.type === 'self' ? baseSpell.delivery.radius : baseSpell.delivery.range) +
      (catalystSpell.delivery.type === 'aoe' || catalystSpell.delivery.type === 'self' ? catalystSpell.delivery.radius : catalystSpell.delivery.range)) *
    0.5;
  const resRange =
    balancedSpell.delivery.type === 'aoe' || balancedSpell.delivery.type === 'self'
      ? balancedSpell.delivery.radius
      : balancedSpell.delivery.range;

  const deltas: StatDelta[] = [
    {
      label: 'Mana Cost',
      baseValue: baseSpell.manaCost,
      catalystValue: catalystSpell.manaCost,
      resultValue: manaCost,
      unit: '',
      deltaFromAverage: Math.round(manaCost - avgMana),
      capped: manaCapped,
    },
    {
      label: 'Cooldown',
      baseValue: Number(baseSpell.cooldownSeconds.toFixed(1)),
      catalystValue: Number(catalystSpell.cooldownSeconds.toFixed(1)),
      resultValue: Number(cooldownSeconds.toFixed(1)),
      unit: 's',
      deltaFromAverage: Number((cooldownSeconds - avgCd).toFixed(1)),
      capped: cdCapped,
    },
    {
      label: 'Est. Damage',
      baseValue: baseDmg,
      catalystValue: catDmg,
      resultValue: resDmg,
      unit: '',
      deltaFromAverage: Math.round(resDmg - avgDmg),
      capped: damageCapped,
    },
    {
      label: 'Range / Radius',
      baseValue: Number((baseSpell.delivery.type === 'aoe' || baseSpell.delivery.type === 'self' ? baseSpell.delivery.radius : baseSpell.delivery.range).toFixed(1)),
      catalystValue: Number((catalystSpell.delivery.type === 'aoe' || catalystSpell.delivery.type === 'self' ? catalystSpell.delivery.radius : catalystSpell.delivery.range).toFixed(1)),
      resultValue: Number(resRange.toFixed(1)),
      unit: 'm',
      deltaFromAverage: Number((resRange - avgRange).toFixed(1)),
    },
  ];

  if (baseHeal > 0 || catHeal > 0 || resHeal > 0) {
    deltas.push({
      label: 'Healing',
      baseValue: baseHeal,
      catalystValue: catHeal,
      resultValue: resHeal,
      unit: '',
      deltaFromAverage: Math.round(resHeal - (baseHeal + catHeal) * 0.5),
    });
  }

  return {
    spell: balancedSpell,
    report: {
      powerBudget: Math.round(resDmg + resHeal + (balancedSpell.secondaryBehavior ? 24 : 0)),
      complexityFactor: Number((1 + complexityScore).toFixed(2)),
      synergyAdjustment: Number((mods.damageMultiplier - 1).toFixed(2)),
      deltas,
      warnings,
      limitsApplied,
    },
  };
}
