import { getAllowedBehaviorsForDelivery, SPELL_LIMITS } from '../magic/SpellValidator';
import { deepCloneSpell, deriveShortLabel } from '../magic-editor/spellEditor';
import type {
  BehaviorType,
  CastingConfiguration,
  DeliveryConfiguration,
  DeliveryType,
  EffectConfiguration,
  EffectType,
  SecondaryFusionDelivery,
  SpellDefinition,
} from '../magic/types';
import { getSpellFusionGeneration } from './FusionValidator';
import {
  FUSION_ENGINE_VERSION,
  type FusionMergeSummary,
  type FusionOptions,
  type FusionRule,
} from './types';

function slugifyIdPart(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 18) || 'spell'
  );
}

/**
 * Generates a deterministic, validator-safe unique ID starting with an alphanumeric character.
 */
export function generateFusedSpellId(
  baseSpell: SpellDefinition,
  catalystSpell: SpellDefinition,
  rule: FusionRule,
  existingIds?: Iterable<string>,
): string {
  const baseSlug = slugifyIdPart(baseSpell.name);
  const catSlug = slugifyIdPart(catalystSpell.name);
  const ruleSlug = slugifyIdPart(rule.id).slice(0, 12);
  const candidateBase = `fused_${ruleSlug}_${baseSlug}_${catSlug}`.slice(0, 56).replace(/_+$/g, '');
  const taken = new Set<string>(existingIds ?? []);
  if (!taken.has(candidateBase)) return candidateBase;
  let counter = 2;
  while (taken.has(`${candidateBase}_${counter}`.slice(0, 64))) {
    counter++;
  }
  return `${candidateBase}_${counter}`.slice(0, 64);
}

function mergeDelivery(
  base: DeliveryConfiguration,
  catalyst: DeliveryConfiguration,
  rule: FusionRule,
): {
  delivery: DeliveryConfiguration;
  resultingType: DeliveryType;
  deliveryPair: string;
  generatedSecondary?: SecondaryFusionDelivery;
  note: string;
} {
  const bd = base.type;
  const cd = catalyst.type;
  const pair = `${bd} + ${cd}`;

  // Base delivery structure stays dominant unless catalyst elevates a self spell
  let resultingType: DeliveryType = bd;
  let delivery: DeliveryConfiguration = { ...base };
  let generatedSecondary: SecondaryFusionDelivery | undefined;
  let note = `Uses ${bd} delivery enhanced by ${cd} characteristics.`;

  if (bd === 'projectile' && cd === 'projectile') {
    delivery.speed = (base.speed + catalyst.speed) * 0.5;
    delivery.range = Math.max(base.range, catalyst.range);
    delivery.radius = Math.max(base.radius, catalyst.radius);
    delivery.lifetimeSeconds = Math.max(base.lifetimeSeconds, catalyst.lifetimeSeconds);
    note = 'Dual projectile fusion blends velocity and preserves maximum reach.';
  } else if (bd === 'projectile' && cd === 'beam') {
    delivery.speed = Math.max(base.speed, 18);
    delivery.range = Math.max(base.range, catalyst.range);
    generatedSecondary = {
      kind: 'impact_beam',
      element: rule.secondaryElement,
      radius: 0,
      range: Math.min(18, Math.max(8, catalyst.range * 0.72)),
      durationSeconds: 0.34,
      tickIntervalSeconds: 0,
      maxTargets: 3,
      powerRatio: 0.58,
    };
    note = 'Projectile impact triggers a piercing secondary energy beam along its flight line.';
  } else if (bd === 'beam' && cd === 'projectile') {
    delivery.range = Math.max(base.range, catalyst.range * 0.9);
    delivery.width = Math.max(base.width, Math.min(1.0, catalyst.radius * 1.4));
    note = 'Beam widens and gains projectile-grade impact traits.';
  } else if ((bd === 'projectile' && (cd === 'aoe' || cd === 'targeted')) || (bd === 'targeted' && cd === 'aoe')) {
    delivery.range = Math.max(base.range, catalyst.range);
    generatedSecondary = {
      kind: 'impact_area',
      element: rule.secondaryElement,
      radius: Math.max(2.6, Math.min(5.2, catalyst.radius * 0.88)),
      range: 0,
      durationSeconds: Math.max(2.2, catalyst.durationSeconds * 2.4),
      tickIntervalSeconds: 0.8,
      maxTargets: 0,
      powerRatio: 0.5,
      statusType: rule.secondaryBehavior?.statusType,
      statusDuration: rule.secondaryBehavior?.statusDuration,
      statusMagnitude: rule.secondaryBehavior?.statusMagnitude,
    };
    note = 'Impact deploys a lingering area zone inheriting the catalyst blast radius.';
  } else if (bd === 'beam' && cd === 'beam') {
    delivery.range = Math.max(base.range, catalyst.range);
    delivery.width = Math.min(1.2, Math.max(base.width, catalyst.width) * 1.15);
    delivery.durationSeconds = Math.max(base.durationSeconds, catalyst.durationSeconds);
    note = 'Convergent beam merges reach, width, and duration.';
  } else if ((bd === 'self' && cd === 'aoe') || (bd === 'aoe' && cd === 'self')) {
    resultingType = 'aoe';
    delivery = {
      ...base,
      type: 'aoe',
      radius: Math.max(base.radius, catalyst.radius),
      durationSeconds: Math.max(base.durationSeconds, catalyst.durationSeconds),
      offsetY: 0.55,
    };
    note = 'Expands self aura outward into a radiating AoE pulse.';
  } else if (bd === 'self' && cd !== 'self') {
    resultingType = cd;
    delivery = { ...catalyst };
    note = `Adapts self-cast base into ${cd} delivery from catalyst.`;
  } else if (bd === 'aoe' && cd === 'targeted') {
    resultingType = 'targeted';
    delivery.range = Math.max(10, catalyst.range);
    delivery.radius = Math.max(base.radius * 0.85, catalyst.radius);
    delivery.offsetY = 0.05;
    note = 'Projects AoE outward to a targeted ground point.';
  }

  // Rule's iconic elemental secondary behavior takes precedence when present
  const finalSecondary = rule.secondaryBehavior
    ? { ...rule.secondaryBehavior }
    : generatedSecondary;

  if (rule.secondaryBehavior) {
    if (rule.secondaryBehavior.kind === 'chain_lightning') {
      note = `Impact triggers conductive chain lightning arcing to up to ${rule.secondaryBehavior.maxTargets} nearby targets.`;
    } else if (rule.secondaryBehavior.kind === 'impact_area') {
      note = `Impact leaves a lingering ${rule.secondaryBehavior.radius}m elemental zone for ${rule.secondaryBehavior.durationSeconds}s.`;
    } else if (rule.secondaryBehavior.kind === 'impact_beam') {
      note = `Impact releases a secondary ${rule.secondaryBehavior.range}m energy beam.`;
    }
  }

  return {
    delivery,
    resultingType,
    deliveryPair: pair,
    generatedSecondary: finalSecondary,
    note,
  };
}

function mergeCasting(
  base: CastingConfiguration,
  catalyst: CastingConfiguration,
): { casting: CastingConfiguration; note: string } {
  // Prefer responsive instant/charged over forcing unwanted continuous upkeep unless base is continuous
  if (base.type === 'channeling' || base.type === 'continuous') {
    return {
      casting: { ...base },
      note: `${base.type} (base sustained cast)`,
    };
  }
  if (base.type === 'charged' || catalyst.type === 'charged') {
    return {
      casting: {
        type: 'charged',
        chargeTimeSeconds: Math.min(1.8, Math.max(0.45, base.type === 'charged' ? base.chargeTimeSeconds : catalyst.chargeTimeSeconds)),
        maxChargeMultiplier: Math.min(2.0, Math.max(base.type === 'charged' ? base.maxChargeMultiplier : 1.35, catalyst.type === 'charged' ? catalyst.maxChargeMultiplier : 1.35)),
        maxChannelSeconds: base.maxChannelSeconds,
        channelManaPerSecond: base.channelManaPerSecond,
      },
      note: 'charged (release-amplified)',
    };
  }
  return { casting: { ...base }, note: 'instant' };
}

function mergeBehaviors(
  base: SpellDefinition,
  catalyst: SpellDefinition,
  resultingDelivery: DeliveryType,
): {
  behavior: SpellDefinition['behavior'];
  preserved: BehaviorType[];
  removed: string[];
} {
  const allowed = new Set<BehaviorType>(getAllowedBehaviorsForDelivery(resultingDelivery));
  const mergedSet = new Set<BehaviorType>();
  const removed: string[] = [];

  for (const trait of [...base.behavior.traits, ...catalyst.behavior.traits]) {
    if (!allowed.has(trait)) {
      removed.push(`Behavior "${trait}" (incompatible with ${resultingDelivery})`);
      continue;
    }
    mergedSet.add(trait);
  }

  // Resolve mutual incompatibilities deterministically (base preference)
  if (mergedSet.has('stationary')) {
    const conflicts: BehaviorType[] = ['homing', 'returning', 'bouncing'];
    for (const c of conflicts) {
      if (mergedSet.has(c)) {
        if (base.behavior.traits.includes('stationary')) {
          mergedSet.delete(c);
          removed.push(`Behavior "${c}" (conflicts with stationary)`);
        } else {
          mergedSet.delete('stationary');
          removed.push(`Behavior "stationary" (replaced by ${c})`);
          break;
        }
      }
    }
    // Also prevent a moving straight projectile base from freezing in place when inheriting stationary
    if (
      resultingDelivery === 'projectile' &&
      mergedSet.has('stationary') &&
      mergedSet.has('straight') &&
      !base.behavior.traits.includes('stationary')
    ) {
      mergedSet.delete('stationary');
      removed.push('Behavior "stationary" (incompatible with moving projectile)');
    }
  }
  if (mergedSet.has('orbiting') && mergedSet.has('returning')) {
    if (base.behavior.traits.includes('returning')) {
      mergedSet.delete('orbiting');
      removed.push('Behavior "orbiting" (conflicts with returning)');
    } else {
      mergedSet.delete('returning');
      removed.push('Behavior "returning" (conflicts with orbiting)');
    }
  }

  if (mergedSet.size === 0) {
    mergedSet.add(
      resultingDelivery === 'aoe' || resultingDelivery === 'targeted'
        ? 'explosive'
        : resultingDelivery === 'self'
          ? 'stationary'
          : 'straight',
    );
  }

  const behavior: SpellDefinition['behavior'] = {
    traits: Array.from(mergedSet),
    useGravity: base.behavior.useGravity && !mergedSet.has('homing'),
    gravityScale: Math.max(base.behavior.gravityScale, catalyst.behavior.gravityScale),
    homingTurnRateRadPerSec: Math.max(base.behavior.homingTurnRateRadPerSec, catalyst.behavior.homingTurnRateRadPerSec),
    homingRange: Math.max(base.behavior.homingRange, catalyst.behavior.homingRange),
    maxPierces: Math.max(base.behavior.maxPierces, catalyst.behavior.maxPierces),
    maxBounces: Math.max(base.behavior.maxBounces, catalyst.behavior.maxBounces),
    bounceDamping: Math.max(base.behavior.bounceDamping, catalyst.behavior.bounceDamping),
    explosionRadius: Math.max(base.behavior.explosionRadius, catalyst.behavior.explosionRadius),
    explosionFalloff: Math.min(base.behavior.explosionFalloff, catalyst.behavior.explosionFalloff),
    knockbackStrength: Math.max(base.behavior.knockbackStrength, catalyst.behavior.knockbackStrength),
    orbitRadius: Math.max(base.behavior.orbitRadius, catalyst.behavior.orbitRadius),
    orbitAngularSpeed: Math.max(base.behavior.orbitAngularSpeed, catalyst.behavior.orbitAngularSpeed),
  };

  return { behavior, preserved: Array.from(mergedSet), removed };
}

function mergeEffects(
  baseEffects: readonly EffectConfiguration[],
  catalystEffects: readonly EffectConfiguration[],
  bonusEffects: readonly EffectConfiguration[] | undefined,
): {
  effects: EffectConfiguration[];
  removed: string[];
  generated: string[];
} {
  const byKey = new Map<string, EffectConfiguration>();
  const removed: string[] = [];
  const generated: string[] = [];

  const insert = (fx: EffectConfiguration, source: 'base' | 'catalyst' | 'bonus') => {
    const cloned = { ...fx };
    // Ensure healing/shield never carry invalid enemy-only filter
    if ((cloned.type === 'healing' || cloned.type === 'shield') && cloned.targetFilter === 'enemy') {
      cloned.targetFilter = 'self';
    }
    const key = `${cloned.type}:${cloned.targetFilter}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, cloned);
      if (source === 'bonus') {
        generated.push(`Synergy effect: ${cloned.type.replace(/_/g, ' ')}`);
      }
      return;
    }
    // Deterministically merge duplicate effect types (diminishing additive blend)
    const stronger = Math.max(existing.magnitude, cloned.magnitude);
    const weaker = Math.min(existing.magnitude, cloned.magnitude);
    existing.magnitude = Number((stronger + weaker * 0.25).toFixed(2));
    existing.durationSeconds = Math.max(existing.durationSeconds, cloned.durationSeconds);
    if (cloned.type === 'burn' || cloned.type === 'dot') {
      existing.tickIntervalSeconds = Math.min(
        existing.tickIntervalSeconds || 0.75,
        cloned.tickIntervalSeconds || 0.75,
      );
      if (existing.durationSeconds > 0 && existing.tickIntervalSeconds > existing.durationSeconds) {
        existing.tickIntervalSeconds = existing.durationSeconds;
      }
    }
  };

  for (const fx of baseEffects) insert(fx, 'base');
  for (const fx of catalystEffects) insert(fx, 'catalyst');
  if (bonusEffects) {
    for (const fx of bonusEffects) insert(fx, 'bonus');
  }

  const all = Array.from(byKey.values());
  if (all.length > SPELL_LIMITS.maxEffects) {
    const trimmed = all.slice(SPELL_LIMITS.maxEffects);
    for (const t of trimmed) {
      removed.push(`Effect "${t.type.replace(/_/g, ' ')}" (max ${SPELL_LIMITS.maxEffects} effects limit)`);
    }
    return { effects: all.slice(0, SPELL_LIMITS.maxEffects), removed, generated };
  }

  return { effects: all, removed, generated };
}

/**
 * Deterministically merges two SpellDefinitions using a matched FusionRule.
 * Does NOT mutate or overwrite either input spell.
 */
export function buildFusedSpell(
  baseInput: SpellDefinition,
  catalystInput: SpellDefinition,
  rule: FusionRule,
  options?: FusionOptions,
): { spell: SpellDefinition; mergeSummary: FusionMergeSummary } {
  const baseSpell = deepCloneSpell(baseInput);
  const catalystSpell = deepCloneSpell(catalystInput);

  const deliveryMerge = mergeDelivery(baseSpell.delivery, catalystSpell.delivery, rule);
  const castingMerge = mergeCasting(baseSpell.casting, catalystSpell.casting);
  const behaviorMerge = mergeBehaviors(baseSpell, catalystSpell, deliveryMerge.resultingType);
  const effectsMerge = mergeEffects(baseSpell.effects, catalystSpell.effects, rule.bonusEffects);

  const generatedFeatures: string[] = [...effectsMerge.generated];
  if (deliveryMerge.generatedSecondary) {
    if (deliveryMerge.generatedSecondary.kind === 'chain_lightning') {
      generatedFeatures.push(
        `Chain lightning (up to ${deliveryMerge.generatedSecondary.maxTargets} targets, ${deliveryMerge.generatedSecondary.range}m)`,
      );
    } else if (deliveryMerge.generatedSecondary.kind === 'impact_beam') {
      generatedFeatures.push(`Impact beam (${deliveryMerge.generatedSecondary.range}m secondary ray)`);
    } else if (deliveryMerge.generatedSecondary.kind === 'impact_area') {
      generatedFeatures.push(
        `Elemental zone (${deliveryMerge.generatedSecondary.radius}m radius, ${deliveryMerge.generatedSecondary.durationSeconds}s)`,
      );
    }
  }

  const rawName = (options?.customName?.trim() || rule.resultNameTemplate).slice(0, SPELL_LIMITS.maxNameLength);
  const rawDescription = (
    options?.customDescription?.trim() ||
    `${rule.description} Fused from ${baseSpell.name} and ${catalystSpell.name}.`
  ).slice(0, SPELL_LIMITS.maxDescriptionLength);

  const id = generateFusedSpellId(baseSpell, catalystSpell, rule, options?.existingIds);
  const generation = Math.max(getSpellFusionGeneration(baseSpell), getSpellFusionGeneration(catalystSpell)) + 1;

  const fused: SpellDefinition = {
    id,
    name: rawName,
    shortLabel: deriveShortLabel(rawName),
    description: rawDescription,
    element: rule.resultElement,
    manaCost: Math.round((baseSpell.manaCost + catalystSpell.manaCost) * 0.5),
    cooldownSeconds: Number(((baseSpell.cooldownSeconds + catalystSpell.cooldownSeconds) * 0.5).toFixed(2)),
    casting: castingMerge.casting,
    delivery: deliveryMerge.delivery,
    behavior: behaviorMerge.behavior,
    effects: effectsMerge.effects,
    elementalComposition: rule.composition.map((c) => ({ ...c })),
    secondaryBehavior: deliveryMerge.generatedSecondary ? { ...deliveryMerge.generatedSecondary } : undefined,
    fusionMeta: {
      sourceSpellIds: [baseSpell.id, catalystSpell.id],
      sourceSpellNames: [baseSpell.name, catalystSpell.name],
      fusionRuleId: rule.id,
      ruleName: rule.name,
      fusionVersion: FUSION_ENGINE_VERSION,
      createdAtIso: options?.timestampIso ?? 'deterministic',
      secondaryElement: rule.secondaryElement !== rule.resultElement ? rule.secondaryElement : undefined,
      generation,
    },
    version: 2,
  };

  const combinedEffects: EffectType[] = fused.effects.map((fx) => fx.type);
  const mergeSummary: FusionMergeSummary = {
    deliveryPair: deliveryMerge.deliveryPair,
    resultingDelivery: deliveryMerge.resultingType,
    resultingCasting: castingMerge.note,
    preservedBehaviors: behaviorMerge.preserved,
    combinedEffects,
    removedIncompatible: [...behaviorMerge.removed, ...effectsMerge.removed],
    generatedFeatures,
    resultingBehaviorNote: deliveryMerge.note,
  };

  return { spell: fused, mergeSummary };
}
