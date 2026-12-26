import { isValidElementId } from './ElementSystem';
import type { BehaviorType, DeliveryType, SpellDefinition } from './types';

export interface SpellValidationResult {
  valid: boolean;
  errors: string[];
}

export const SPELL_LIMITS = {
  maxNameLength: 40,
  maxDescriptionLength: 180,
  maxManaCost: 250,
  maxCooldownSeconds: 60,
  maxChargeTimeSeconds: 5,
  maxChargeMultiplier: 3,
  maxChannelSeconds: 12,
  maxChannelManaPerSec: 60,
  maxSpeed: 55,
  maxRadius: 12,
  maxRange: 48,
  maxWidth: 4,
  maxLifetimeSeconds: 15,
  maxDurationSeconds: 15,
  maxTickIntervalSeconds: 5,
  maxEffects: 6,
  maxEffectMagnitude: 200,
  maxPierces: 10,
  maxBounces: 8,
  maxExplosionRadius: 12,
  maxKnockback: 25,
  maxHomingRange: 36,
  maxHomingTurnRate: 12,
  maxOrbitRadius: 8,
  maxOrbitSpeed: 12,
} as const;

const SAFE_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

const PROJECTILE_ONLY_BEHAVIORS: readonly BehaviorType[] = [
  'straight',
  'homing',
  'piercing',
  'bouncing',
  'orbiting',
  'returning',
];

function isFiniteNonNegative(val: number): boolean {
  return Number.isFinite(val) && val >= 0;
}

function isFinitePositive(val: number): boolean {
  return Number.isFinite(val) && val > 0;
}

export function getAllowedBehaviorsForDelivery(deliveryType: DeliveryType): readonly BehaviorType[] {
  if (deliveryType === 'projectile') {
    return [
      'straight',
      'homing',
      'explosive',
      'piercing',
      'bouncing',
      'orbiting',
      'returning',
      'stationary',
      'persistent',
    ];
  }
  if (deliveryType === 'beam') {
    return ['straight', 'persistent'];
  }
  if (deliveryType === 'targeted') {
    return ['stationary', 'explosive'];
  }
  if (deliveryType === 'aoe') {
    return ['explosive', 'persistent'];
  }
  // self
  return ['stationary', 'persistent'];
}

/**
 * Strictly validates a SpellDefinition before registration, saving, import, or execution.
 * Acts as the single authoritative client-side validation source for Magic Core & Spell Forge.
 */
export function validateSpellDefinition(spell: SpellDefinition | null | undefined): SpellValidationResult {
  const errors: string[] = [];
  if (!spell || typeof spell !== 'object') {
    return { valid: false, errors: ['Spell definition is missing.'] };
  }

  // Identity & metadata
  if (!spell.id || typeof spell.id !== 'string' || !spell.id.trim()) {
    errors.push('Spell id must be a non-empty string.');
  } else if (!SAFE_ID_REGEX.test(spell.id.trim())) {
    errors.push('Spell id must use letters, numbers, hyphens, or underscores (1-64 chars).');
  }
  if (!spell.name || typeof spell.name !== 'string' || !spell.name.trim()) {
    errors.push('Spell name must be a non-empty string.');
  } else if (spell.name.trim().length > SPELL_LIMITS.maxNameLength) {
    errors.push(`Spell name must be ${SPELL_LIMITS.maxNameLength} characters or fewer.`);
  }
  if (typeof spell.description === 'string' && spell.description.length > SPELL_LIMITS.maxDescriptionLength) {
    errors.push(`Spell description must be ${SPELL_LIMITS.maxDescriptionLength} characters or fewer.`);
  }
  if (!isValidElementId(spell.element)) {
    errors.push(`Unknown element id "${String(spell.element)}".`);
  }

  // Resource costs
  if (!isFiniteNonNegative(spell.manaCost)) {
    errors.push('manaCost must be a finite non-negative number.');
  } else if (spell.manaCost > SPELL_LIMITS.maxManaCost) {
    errors.push(`manaCost cannot exceed ${SPELL_LIMITS.maxManaCost}.`);
  }
  if (!isFiniteNonNegative(spell.cooldownSeconds)) {
    errors.push('cooldownSeconds must be a finite non-negative number.');
  } else if (spell.cooldownSeconds > SPELL_LIMITS.maxCooldownSeconds) {
    errors.push(`cooldownSeconds cannot exceed ${SPELL_LIMITS.maxCooldownSeconds}s.`);
  }

  // Casting configuration
  if (!spell.casting || typeof spell.casting !== 'object') {
    errors.push('Casting configuration is required.');
  } else if (spell.casting.type === 'charged') {
    if (!isFinitePositive(spell.casting.chargeTimeSeconds)) {
      errors.push('Charged spells must define a positive chargeTimeSeconds.');
    } else if (spell.casting.chargeTimeSeconds > SPELL_LIMITS.maxChargeTimeSeconds) {
      errors.push(`chargeTimeSeconds cannot exceed ${SPELL_LIMITS.maxChargeTimeSeconds}s.`);
    }
    if (!Number.isFinite(spell.casting.maxChargeMultiplier) || spell.casting.maxChargeMultiplier < 1) {
      errors.push('Charged spells must have maxChargeMultiplier of at least 1.0.');
    } else if (spell.casting.maxChargeMultiplier > SPELL_LIMITS.maxChargeMultiplier) {
      errors.push(`maxChargeMultiplier cannot exceed ${SPELL_LIMITS.maxChargeMultiplier}x.`);
    }
  } else if (spell.casting.type === 'channeling' || spell.casting.type === 'continuous') {
    if (!isFinitePositive(spell.casting.maxChannelSeconds)) {
      errors.push('Channeling/continuous spells must define a positive maxChannelSeconds.');
    } else if (spell.casting.maxChannelSeconds > SPELL_LIMITS.maxChannelSeconds) {
      errors.push(`maxChannelSeconds cannot exceed ${SPELL_LIMITS.maxChannelSeconds}s.`);
    }
    if (!isFiniteNonNegative(spell.casting.channelManaPerSecond)) {
      errors.push('channelManaPerSecond must be a finite non-negative number.');
    } else if (spell.casting.channelManaPerSecond > SPELL_LIMITS.maxChannelManaPerSec) {
      errors.push(`channelManaPerSecond cannot exceed ${SPELL_LIMITS.maxChannelManaPerSec}.`);
    }
  }

  // Delivery configuration
  if (!spell.delivery || typeof spell.delivery !== 'object') {
    errors.push('Delivery configuration is required.');
  } else if (spell.delivery.type === 'projectile') {
    if (!isFinitePositive(spell.delivery.speed)) {
      errors.push('Projectile spells must define a positive speed.');
    } else if (spell.delivery.speed > SPELL_LIMITS.maxSpeed) {
      errors.push(`Projectile speed cannot exceed ${SPELL_LIMITS.maxSpeed} m/s.`);
    }
    if (!isFinitePositive(spell.delivery.radius)) {
      errors.push('Projectile spells must define a positive radius.');
    } else if (spell.delivery.radius > SPELL_LIMITS.maxRadius) {
      errors.push(`Projectile radius cannot exceed ${SPELL_LIMITS.maxRadius} m.`);
    }
    if (!isFinitePositive(spell.delivery.lifetimeSeconds)) {
      errors.push('Projectile spells must define a positive lifetimeSeconds.');
    } else if (spell.delivery.lifetimeSeconds > SPELL_LIMITS.maxLifetimeSeconds) {
      errors.push(`Projectile lifetime cannot exceed ${SPELL_LIMITS.maxLifetimeSeconds}s.`);
    }
    if (!isFinitePositive(spell.delivery.range)) {
      errors.push('Projectile spells must define a positive range.');
    } else if (spell.delivery.range > SPELL_LIMITS.maxRange) {
      errors.push(`Projectile range cannot exceed ${SPELL_LIMITS.maxRange} m.`);
    }
  } else if (spell.delivery.type === 'beam') {
    if (!isFinitePositive(spell.delivery.range)) {
      errors.push('Beam spells must define a positive range.');
    } else if (spell.delivery.range > SPELL_LIMITS.maxRange) {
      errors.push(`Beam range cannot exceed ${SPELL_LIMITS.maxRange} m.`);
    }
    if (!isFinitePositive(spell.delivery.durationSeconds)) {
      errors.push('Beam spells must define a positive durationSeconds.');
    } else if (spell.delivery.durationSeconds > SPELL_LIMITS.maxDurationSeconds) {
      errors.push(`Beam duration cannot exceed ${SPELL_LIMITS.maxDurationSeconds}s.`);
    }
    if (!isFinitePositive(spell.delivery.width)) {
      errors.push('Beam spells must define a positive width.');
    } else if (spell.delivery.width > SPELL_LIMITS.maxWidth) {
      errors.push(`Beam width cannot exceed ${SPELL_LIMITS.maxWidth} m.`);
    }
  } else if (
    spell.delivery.type === 'aoe' ||
    spell.delivery.type === 'targeted' ||
    spell.delivery.type === 'self'
  ) {
    if (!isFinitePositive(spell.delivery.radius)) {
      errors.push(`${spell.delivery.type} spells must define a positive radius.`);
    } else if (spell.delivery.radius > SPELL_LIMITS.maxRadius) {
      errors.push(`${spell.delivery.type} radius cannot exceed ${SPELL_LIMITS.maxRadius} m.`);
    }
    if (spell.delivery.type === 'targeted' && spell.delivery.range > SPELL_LIMITS.maxRange) {
      errors.push(`Targeted range cannot exceed ${SPELL_LIMITS.maxRange} m.`);
    }
    if (spell.delivery.durationSeconds > SPELL_LIMITS.maxDurationSeconds) {
      errors.push(`Duration cannot exceed ${SPELL_LIMITS.maxDurationSeconds}s.`);
    }
  }

  // Behavior compatibility & bounds
  if (spell.behavior && Array.isArray(spell.behavior.traits)) {
    const traits = spell.behavior.traits;
    const deliveryType = spell.delivery?.type;
    if (deliveryType) {
      const allowed = getAllowedBehaviorsForDelivery(deliveryType);
      for (const trait of traits) {
        if (PROJECTILE_ONLY_BEHAVIORS.includes(trait) && deliveryType !== 'projectile' && !(deliveryType === 'beam' && trait === 'straight')) {
          errors.push(`Behavior "${trait}" is incompatible with ${deliveryType} delivery.`);
        } else if (!allowed.includes(trait)) {
          errors.push(`Behavior "${trait}" is not supported with ${deliveryType} delivery.`);
        }
      }
    }
    if (traits.includes('stationary') && (traits.includes('homing') || traits.includes('returning') || traits.includes('bouncing'))) {
      errors.push('Stationary behavior cannot be combined with homing, returning, or bouncing.');
    }
    if (traits.includes('orbiting') && traits.includes('returning')) {
      errors.push('Orbiting and returning behaviors cannot be combined.');
    }
    if (traits.includes('homing')) {
      if (!isFinitePositive(spell.behavior.homingRange) || spell.behavior.homingRange > SPELL_LIMITS.maxHomingRange) {
        errors.push(`Homing range must be between 0.1 and ${SPELL_LIMITS.maxHomingRange} m.`);
      }
      if (!isFinitePositive(spell.behavior.homingTurnRateRadPerSec) || spell.behavior.homingTurnRateRadPerSec > SPELL_LIMITS.maxHomingTurnRate) {
        errors.push(`Homing turn rate must be between 0.1 and ${SPELL_LIMITS.maxHomingTurnRate} rad/s.`);
      }
    }
    if (traits.includes('explosive')) {
      if (!isFinitePositive(spell.behavior.explosionRadius) || spell.behavior.explosionRadius > SPELL_LIMITS.maxExplosionRadius) {
        errors.push(`Explosion radius must be between 0.1 and ${SPELL_LIMITS.maxExplosionRadius} m.`);
      }
      if (!isFiniteNonNegative(spell.behavior.explosionFalloff) || spell.behavior.explosionFalloff > 0.95) {
        errors.push('Explosion falloff must be between 0 and 0.95.');
      }
    }
    if (traits.includes('piercing') && (!isFiniteNonNegative(spell.behavior.maxPierces) || spell.behavior.maxPierces > SPELL_LIMITS.maxPierces)) {
      errors.push(`Max pierces must be between 0 and ${SPELL_LIMITS.maxPierces}.`);
    }
    if (traits.includes('bouncing')) {
      if (!isFiniteNonNegative(spell.behavior.maxBounces) || spell.behavior.maxBounces > SPELL_LIMITS.maxBounces) {
        errors.push(`Max bounces must be between 0 and ${SPELL_LIMITS.maxBounces}.`);
      }
      if (!Number.isFinite(spell.behavior.bounceDamping) || spell.behavior.bounceDamping < 0.1 || spell.behavior.bounceDamping > 1) {
        errors.push('Bounce damping must be between 0.1 and 1.0.');
      }
    }
    if (traits.includes('orbiting')) {
      if (!isFinitePositive(spell.behavior.orbitRadius) || spell.behavior.orbitRadius > SPELL_LIMITS.maxOrbitRadius) {
        errors.push(`Orbit radius must be between 0.1 and ${SPELL_LIMITS.maxOrbitRadius} m.`);
      }
      if (!isFinitePositive(spell.behavior.orbitAngularSpeed) || spell.behavior.orbitAngularSpeed > SPELL_LIMITS.maxOrbitSpeed) {
        errors.push(`Orbit speed must be between 0.1 and ${SPELL_LIMITS.maxOrbitSpeed} rad/s.`);
      }
    }
    if (spell.behavior.useGravity && (!Number.isFinite(spell.behavior.gravityScale) || spell.behavior.gravityScale < 0 || spell.behavior.gravityScale > 3)) {
      errors.push('Gravity strength must be between 0 and 3.0.');
    }
  }

  // Effects configuration
  if (!Array.isArray(spell.effects) || spell.effects.length === 0) {
    errors.push('Spell must declare at least one effect configuration.');
  } else {
    if (spell.effects.length > SPELL_LIMITS.maxEffects) {
      errors.push(`A spell can have at most ${SPELL_LIMITS.maxEffects} effects.`);
    }
    for (let i = 0; i < spell.effects.length; i++) {
      const fx = spell.effects[i];
      if (!Number.isFinite(fx.magnitude) || fx.magnitude < 0) {
        errors.push(`Effect[${i}] (${fx.type}) magnitude must be a finite non-negative number.`);
      } else if (fx.magnitude > SPELL_LIMITS.maxEffectMagnitude) {
        errors.push(`Effect[${i}] (${fx.type}) magnitude cannot exceed ${SPELL_LIMITS.maxEffectMagnitude}.`);
      }
      if (!isFiniteNonNegative(fx.durationSeconds)) {
        errors.push(`Effect[${i}] (${fx.type}) durationSeconds must be non-negative.`);
      } else if (fx.durationSeconds > SPELL_LIMITS.maxDurationSeconds) {
        errors.push(`Effect[${i}] (${fx.type}) durationSeconds cannot exceed ${SPELL_LIMITS.maxDurationSeconds}s.`);
      }
      if (!isFiniteNonNegative(fx.tickIntervalSeconds)) {
        errors.push(`Effect[${i}] (${fx.type}) tickIntervalSeconds must be non-negative.`);
      } else if (fx.tickIntervalSeconds > SPELL_LIMITS.maxTickIntervalSeconds) {
        errors.push(`Effect[${i}] (${fx.type}) tickIntervalSeconds cannot exceed ${SPELL_LIMITS.maxTickIntervalSeconds}s.`);
      }

      if (fx.type === 'dot' || fx.type === 'burn') {
        if (!isFinitePositive(fx.durationSeconds)) {
          errors.push(`Effect[${i}] (${fx.type}) requires a positive duration.`);
        }
        if (!isFinitePositive(fx.tickIntervalSeconds)) {
          errors.push(`Effect[${i}] (${fx.type}) requires a positive tick interval.`);
        } else if (fx.durationSeconds > 0 && fx.tickIntervalSeconds > fx.durationSeconds) {
          errors.push(`Effect[${i}] (${fx.type}) tick interval cannot exceed its duration.`);
        }
      }
      if (fx.type === 'slow' || fx.type === 'freeze' || fx.type === 'stun' || fx.type === 'shield') {
        if (!isFinitePositive(fx.durationSeconds)) {
          errors.push(`Effect[${i}] (${fx.type}) requires a positive duration.`);
        }
      }
      if ((fx.type === 'healing' || fx.type === 'shield') && fx.targetFilter === 'enemy') {
        errors.push(`Effect[${i}] (${fx.type}) cannot target enemies only — choose self, ally, or any.`);
      }
    }
  }

  // Optional Phase 5: Elemental composition validation
  if (spell.elementalComposition !== undefined) {
    if (!Array.isArray(spell.elementalComposition) || spell.elementalComposition.length === 0) {
      errors.push('elementalComposition must be a non-empty array when provided.');
    } else if (spell.elementalComposition.length > 3) {
      errors.push('elementalComposition cannot contain more than 3 elements.');
    } else {
      let weightSum = 0;
      for (let i = 0; i < spell.elementalComposition.length; i++) {
        const entry = spell.elementalComposition[i];
        if (!entry || typeof entry !== 'object') {
          errors.push(`elementalComposition[${i}] must be an object.`);
          continue;
        }
        if (!isValidElementId(entry.element)) {
          errors.push(`elementalComposition[${i}] has unknown element "${String(entry.element)}".`);
        }
        if (!isFinitePositive(entry.weight) || entry.weight > 1.5) {
          errors.push(`elementalComposition[${i}] weight must be between 0.01 and 1.5.`);
        } else {
          weightSum += entry.weight;
        }
        if (entry.role !== 'primary' && entry.role !== 'secondary' && entry.role !== 'catalyst') {
          errors.push(`elementalComposition[${i}] role must be primary, secondary, or catalyst.`);
        }
      }
      if (weightSum <= 0) {
        errors.push('elementalComposition weights must sum to a positive value.');
      }
    }
  }

  // Optional Phase 5: Secondary fusion delivery trigger validation
  if (spell.secondaryBehavior !== undefined) {
    const sb = spell.secondaryBehavior;
    if (!sb || typeof sb !== 'object') {
      errors.push('secondaryBehavior must be an object when provided.');
    } else {
      if (sb.kind !== 'impact_area' && sb.kind !== 'impact_beam' && sb.kind !== 'chain_lightning') {
        errors.push(`Unknown secondaryBehavior kind "${String(sb.kind)}".`);
      }
      if (!isValidElementId(sb.element)) {
        errors.push(`secondaryBehavior has unknown element "${String(sb.element)}".`);
      }
      if (!isFiniteNonNegative(sb.radius) || sb.radius > SPELL_LIMITS.maxRadius) {
        errors.push(`secondaryBehavior radius must be between 0 and ${SPELL_LIMITS.maxRadius} m.`);
      }
      if (!isFiniteNonNegative(sb.range) || sb.range > SPELL_LIMITS.maxRange) {
        errors.push(`secondaryBehavior range must be between 0 and ${SPELL_LIMITS.maxRange} m.`);
      }
      if (!isFinitePositive(sb.durationSeconds) || sb.durationSeconds > SPELL_LIMITS.maxDurationSeconds) {
        errors.push(`secondaryBehavior durationSeconds must be between 0.1 and ${SPELL_LIMITS.maxDurationSeconds}s.`);
      }
      if (!isFiniteNonNegative(sb.tickIntervalSeconds) || sb.tickIntervalSeconds > SPELL_LIMITS.maxTickIntervalSeconds) {
        errors.push(`secondaryBehavior tickIntervalSeconds must be between 0 and ${SPELL_LIMITS.maxTickIntervalSeconds}s.`);
      }
      if (!Number.isFinite(sb.maxTargets) || sb.maxTargets < 0 || sb.maxTargets > 8) {
        errors.push('secondaryBehavior maxTargets must be between 0 and 8.');
      }
      if (!Number.isFinite(sb.powerRatio) || sb.powerRatio < 0.05 || sb.powerRatio > 1.2) {
        errors.push('secondaryBehavior powerRatio must be between 0.05 and 1.2.');
      }
      if (sb.statusType !== undefined) {
        const validStatuses = ['burn', 'freeze', 'slow', 'stun', 'dot', 'shield'];
        if (!validStatuses.includes(sb.statusType)) {
          errors.push(`secondaryBehavior has invalid statusType "${String(sb.statusType)}".`);
        }
      }
    }
  }

  // Optional Phase 5: Fusion provenance metadata validation
  if (spell.fusionMeta !== undefined) {
    const fm = spell.fusionMeta;
    if (!fm || typeof fm !== 'object') {
      errors.push('fusionMeta must be an object when provided.');
    } else {
      if (
        !Array.isArray(fm.sourceSpellIds) ||
        fm.sourceSpellIds.length !== 2 ||
        typeof fm.sourceSpellIds[0] !== 'string' ||
        !fm.sourceSpellIds[0].trim() ||
        typeof fm.sourceSpellIds[1] !== 'string' ||
        !fm.sourceSpellIds[1].trim()
      ) {
        errors.push('fusionMeta.sourceSpellIds must contain two non-empty string IDs.');
      }
      if (
        !Array.isArray(fm.sourceSpellNames) ||
        fm.sourceSpellNames.length !== 2 ||
        typeof fm.sourceSpellNames[0] !== 'string' ||
        !fm.sourceSpellNames[0].trim() ||
        typeof fm.sourceSpellNames[1] !== 'string' ||
        !fm.sourceSpellNames[1].trim()
      ) {
        errors.push('fusionMeta.sourceSpellNames must contain two non-empty spell names.');
      }
      if (typeof fm.fusionRuleId !== 'string' || !fm.fusionRuleId.trim()) {
        errors.push('fusionMeta.fusionRuleId must be a non-empty string.');
      }
      if (typeof fm.ruleName !== 'string' || !fm.ruleName.trim()) {
        errors.push('fusionMeta.ruleName must be a non-empty string.');
      }
      if (!Number.isFinite(fm.fusionVersion) || fm.fusionVersion < 1) {
        errors.push('fusionMeta.fusionVersion must be a positive number.');
      }
      if (!Number.isFinite(fm.generation) || fm.generation < 1 || fm.generation > 5) {
        errors.push('fusionMeta.generation must be between 1 and 5.');
      }
      if (fm.secondaryElement !== undefined && !isValidElementId(fm.secondaryElement)) {
        errors.push(`fusionMeta.secondaryElement "${String(fm.secondaryElement)}" is invalid.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
