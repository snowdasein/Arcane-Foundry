import { calculateCompositeElementMultiplier } from '../magic/DamageSystem';
import { getElementDefinition } from '../magic/ElementSystem';
import {
  getAllowedBehaviorsForDelivery,
  validateSpellDefinition,
  type SpellValidationResult,
} from '../magic/SpellValidator';
import type {
  BehaviorType,
  CastingType,
  DeliveryType,
  EffectConfiguration,
  EffectType,
  ElementId,
  SpellDefinition,
  StackingPolicy,
} from '../magic/types';
import type {
  BehaviorOptionMeta,
  CastingOptionMeta,
  DeliveryOptionMeta,
  EffectOptionMeta,
  ElementMeta,
  SpellStats,
  StackingOptionMeta,
} from './types';

export const FORGE_PREVIEW_SPELL_ID = 'forge_preview_active';

export const ELEMENT_METADATA: Record<ElementId, ElementMeta> = {
  fire: { id: 'fire', identity: 'Thermal Offense', description: 'High-damage ember bursts that ignite targets over time.' },
  water: { id: 'water', identity: 'Fluid Control', description: 'Balanced hydraulic surges suited to sweeping waves and combos.' },
  ice: { id: 'ice', identity: 'Cryo Lock', description: 'Crisp crystalline shards that chill and freeze enemies in place.' },
  lightning: { id: 'lightning', identity: 'High Velocity', description: 'Instantaneous voltage strikes with top elemental damage scaling.' },
  earth: { id: 'earth', identity: 'Heavy Impact', description: 'Weighty stone eruptions that slow, stagger, and launch foes.' },
  wind: { id: 'wind', identity: 'Kinetic Force', description: 'Swift gale pulses built for knockback and battlefield spacing.' },
  arcane: { id: 'arcane', identity: 'Pure Harmonic', description: 'Stable homing energy tuned for precision and piercing orbs.' },
  light: { id: 'light', identity: 'Restoration', description: 'Radiant golden magic ideal for self-healing and protective shields.' },
  darkness: { id: 'darkness', identity: 'Void Drain', description: 'Concentrated shadow energy suited to sustained draining beams.' },
};

export const CASTING_OPTIONS: readonly CastingOptionMeta[] = [
  { id: 'instant', label: 'Instant', description: 'Fires immediately on cast press.' },
  { id: 'charged', label: 'Charged', description: 'Hold to amplify damage/healing, release to fire.' },
  { id: 'channeling', label: 'Channeling', description: 'Sustains effect while held, draining mana per second.' },
  { id: 'continuous', label: 'Continuous', description: 'Uninterrupted hold stream with steady mana upkeep.' },
];

export const DELIVERY_OPTIONS: readonly DeliveryOptionMeta[] = [
  { id: 'projectile', label: 'Projectile', description: 'Travels forward from your casting hand along aim.' },
  { id: 'beam', label: 'Beam', description: 'Straight energy ray striking targets instantly.' },
  { id: 'aoe', label: 'Area of Effect', description: 'Expands outward around your position.' },
  { id: 'self', label: 'Self-Cast', description: 'Radiates on yourself for heals, shields, or buffs.' },
  { id: 'targeted', label: 'Targeted', description: 'Erupts at the ground point under your crosshair.' },
];

export const BEHAVIOR_OPTIONS: readonly BehaviorOptionMeta[] = [
  { id: 'straight', label: 'Straight', description: 'Direct trajectory aligned with the camera aim.' },
  { id: 'homing', label: 'Homing', description: 'Curves smoothly toward nearby targets in view.' },
  { id: 'explosive', label: 'Explosive', description: 'Detonates in a splash radius on impact or expiry.' },
  { id: 'piercing', label: 'Piercing', description: 'Passes through multiple enemies before stopping.' },
  { id: 'bouncing', label: 'Bouncing', description: 'Ricochets off the ground and courtyard stone.' },
  { id: 'orbiting', label: 'Orbiting', description: 'Circles around your position for its lifetime.' },
  { id: 'returning', label: 'Returning', description: 'Reverses back to the caster halfway through flight.' },
  { id: 'stationary', label: 'Stationary', description: 'Holds fixed in place once summoned.' },
  { id: 'persistent', label: 'Persistent', description: 'Continues hitting across duration or multiple targets.' },
];

export const EFFECT_OPTIONS: readonly EffectOptionMeta[] = [
  { id: 'direct_damage', label: 'Direct Damage', description: 'Immediate hit damage on struck targets.' },
  { id: 'area_damage', label: 'Area Damage', description: 'Splash damage across the spell radius.' },
  { id: 'healing', label: 'Healing', description: 'Restores health points to valid targets.' },
  { id: 'shield', label: 'Shield', description: 'Grants temporary absorbing barrier strength.' },
  { id: 'knockback', label: 'Knockback', description: 'Pushes enemies radially away from impact.' },
  { id: 'slow', label: 'Slow', description: 'Reduces target movement speed for a duration.' },
  { id: 'freeze', label: 'Freeze', description: 'Locks targets completely stationary while active.' },
  { id: 'burn', label: 'Burn', description: 'Applies fire damage ticking over time.' },
  { id: 'stun', label: 'Stun', description: 'Briefly immobilizes struck targets.' },
  { id: 'dot', label: 'Damage Over Time', description: 'Periodic ticking elemental damage.' },
];

export const STACKING_OPTIONS: readonly StackingOptionMeta[] = [
  { id: 'refresh', label: 'Refresh', description: 'Resets duration on reapply.' },
  { id: 'stack', label: 'Stack', description: 'Adds an extra concurrent instance.' },
  { id: 'replace_stronger', label: 'Replace Stronger', description: 'Keeps whichever power is higher.' },
  { id: 'ignore', label: 'Ignore', description: 'Does not overwrite an active effect.' },
];

export const TARGET_FILTER_OPTIONS: readonly { id: EffectConfiguration['targetFilter']; label: string }[] = [
  { id: 'enemy', label: 'Enemies' },
  { id: 'self', label: 'Self' },
  { id: 'ally', label: 'Allies' },
  { id: 'any', label: 'Any' },
];

export function deriveShortLabel(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  if (!cleaned) return 'Custom';
  const firstWord = cleaned.split(/\s+/)[0];
  return firstWord.length <= 6 ? firstWord : firstWord.slice(0, 6);
}

export function generateCustomSpellId(name: string, existingIds?: Iterable<string>): string {
  const baseSlug =
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'custom_spell';
  const taken = new Set<string>(existingIds ?? []);
  const prefix = `custom_${baseSlug}`;
  if (!taken.has(prefix)) return prefix;
  let counter = 2;
  while (taken.has(`${prefix}_${counter}`)) {
    counter++;
  }
  return `${prefix}_${counter}`;
}

export function deepCloneSpell(spell: SpellDefinition): SpellDefinition {
  return {
    ...spell,
    casting: { ...spell.casting },
    delivery: { ...spell.delivery },
    behavior: {
      ...spell.behavior,
      traits: [...spell.behavior.traits],
    },
    effects: spell.effects.map((fx) => ({ ...fx })),
    components: spell.components ? spell.components.map((c) => ({ ...c, params: { ...c.params } })) : undefined,
    elementalComposition: spell.elementalComposition
      ? spell.elementalComposition.map((entry) => ({ ...entry }))
      : undefined,
    secondaryBehavior: spell.secondaryBehavior
      ? { ...spell.secondaryBehavior }
      : undefined,
    fusionMeta: spell.fusionMeta
      ? {
          ...spell.fusionMeta,
          sourceSpellIds: [spell.fusionMeta.sourceSpellIds[0], spell.fusionMeta.sourceSpellIds[1]],
          sourceSpellNames: [spell.fusionMeta.sourceSpellNames[0], spell.fusionMeta.sourceSpellNames[1]],
        }
      : undefined,
  };
}

export function createBlankSpellDraft(element: ElementId = 'fire'): SpellDefinition {
  const elemDef = getElementDefinition(element);
  return {
    id: `custom_${element}_bolt`,
    name: `${elemDef.displayName} Bolt`,
    shortLabel: elemDef.displayName.slice(0, 6),
    description: `Custom ${elemDef.displayName.toLowerCase()} spell forged in the Arcane Foundry.`,
    element,
    manaCost: 16,
    cooldownSeconds: 1.0,
    casting: {
      type: 'instant',
      chargeTimeSeconds: 0.75,
      maxChargeMultiplier: 1.6,
      maxChannelSeconds: 2.0,
      channelManaPerSecond: 10,
    },
    delivery: {
      type: 'projectile',
      speed: 16,
      radius: 0.32,
      range: 24,
      width: 0.45,
      lifetimeSeconds: 2.4,
      durationSeconds: 0.65,
      tickIntervalSeconds: 0.25,
      offsetY: 1.38,
    },
    behavior: {
      traits: ['straight'],
      useGravity: false,
      gravityScale: 0.15,
      homingTurnRateRadPerSec: 3.4,
      homingRange: 14,
      maxPierces: 2,
      maxBounces: 2,
      bounceDamping: 0.72,
      explosionRadius: 2.8,
      explosionFalloff: 0.4,
      knockbackStrength: 6.0,
      orbitRadius: 2.2,
      orbitAngularSpeed: 3.2,
    },
    effects: [
      element === 'light'
        ? {
            type: 'healing',
            magnitude: 24,
            durationSeconds: 0,
            tickIntervalSeconds: 0,
            stacking: 'ignore',
            targetFilter: 'self',
          }
        : {
            type: 'direct_damage',
            magnitude: 22,
            durationSeconds: 0,
            tickIntervalSeconds: 0,
            stacking: 'ignore',
            targetFilter: 'enemy',
          },
    ],
    version: 1,
  };
}

export function getCompatibleBehaviors(deliveryType: DeliveryType): readonly BehaviorType[] {
  return getAllowedBehaviorsForDelivery(deliveryType);
}

export function setCastingType(spell: SpellDefinition, type: CastingType): SpellDefinition {
  const next = deepCloneSpell(spell);
  next.casting.type = type;
  if (type === 'charged') {
    next.casting.chargeTimeSeconds = Math.max(0.25, next.casting.chargeTimeSeconds || 0.8);
    next.casting.maxChargeMultiplier = Math.max(1.2, next.casting.maxChargeMultiplier || 1.65);
  } else if (type === 'channeling' || type === 'continuous') {
    next.casting.maxChannelSeconds = Math.max(0.6, next.casting.maxChannelSeconds || 2.2);
    next.casting.channelManaPerSecond = Math.max(0, next.casting.channelManaPerSecond || 10);
  }
  return next;
}

export function setDeliveryType(spell: SpellDefinition, type: DeliveryType): SpellDefinition {
  const next = deepCloneSpell(spell);
  next.delivery.type = type;
  const allowed = getAllowedBehaviorsForDelivery(type);
  next.behavior.traits = next.behavior.traits.filter((t) => allowed.includes(t));

  if (type === 'projectile') {
    next.delivery.speed = Math.max(2, next.delivery.speed || 15);
    next.delivery.radius = Math.max(0.15, Math.min(2.0, next.delivery.radius || 0.32));
    next.delivery.lifetimeSeconds = Math.max(0.4, next.delivery.lifetimeSeconds || 2.4);
    next.delivery.range = Math.max(4, next.delivery.range || 24);
    if (next.behavior.traits.length === 0) next.behavior.traits = ['straight'];
  } else if (type === 'beam') {
    next.delivery.range = Math.max(4, next.delivery.range || 20);
    next.delivery.width = Math.max(0.18, Math.min(2.0, next.delivery.width || 0.4));
    next.delivery.durationSeconds = Math.max(0.2, next.delivery.durationSeconds || 0.35);
    next.delivery.tickIntervalSeconds = Math.max(0.1, next.delivery.tickIntervalSeconds || 0.25);
    if (next.behavior.traits.length === 0) next.behavior.traits = ['straight'];
  } else if (type === 'aoe') {
    next.delivery.radius = Math.max(1.5, next.delivery.radius || 4.2);
    next.delivery.durationSeconds = Math.max(0.3, next.delivery.durationSeconds || 0.55);
    next.delivery.offsetY = 0.65;
    if (next.behavior.traits.length === 0) next.behavior.traits = ['explosive'];
  } else if (type === 'self') {
    next.delivery.radius = Math.max(1.5, next.delivery.radius || 3.4);
    next.delivery.durationSeconds = Math.max(0.35, next.delivery.durationSeconds || 0.75);
    next.delivery.offsetY = 0.12;
    next.behavior.traits = ['stationary'];
  } else if (type === 'targeted') {
    next.delivery.range = Math.max(4, next.delivery.range || 12);
    next.delivery.radius = Math.max(1.2, next.delivery.radius || 2.8);
    next.delivery.durationSeconds = Math.max(0.4, next.delivery.durationSeconds || 0.85);
    next.delivery.offsetY = 0.05;
    next.behavior.traits = ['stationary', 'explosive'];
  }
  return next;
}

export function toggleBehaviorTrait(spell: SpellDefinition, trait: BehaviorType): SpellDefinition {
  const allowed = getAllowedBehaviorsForDelivery(spell.delivery.type);
  if (!allowed.includes(trait)) return spell;
  const next = deepCloneSpell(spell);
  const current = new Set<BehaviorType>(next.behavior.traits);

  if (current.has(trait)) {
    current.delete(trait);
  } else {
    current.add(trait);
    // Keep mutually incompatible combinations clean automatically when toggling
    if (trait === 'stationary') {
      current.delete('homing');
      current.delete('returning');
      current.delete('bouncing');
    } else if (trait === 'homing' || trait === 'returning' || trait === 'bouncing') {
      current.delete('stationary');
    }
    if (trait === 'orbiting') current.delete('returning');
    if (trait === 'returning') current.delete('orbiting');
  }
  next.behavior.traits = Array.from(current);
  return next;
}

export function createDefaultEffect(type: EffectType): EffectConfiguration {
  switch (type) {
    case 'direct_damage':
      return { type, magnitude: 22, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'enemy' };
    case 'area_damage':
      return { type, magnitude: 26, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'enemy' };
    case 'healing':
      return { type, magnitude: 25, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'self' };
    case 'shield':
      return { type, magnitude: 24, durationSeconds: 6, tickIntervalSeconds: 0, stacking: 'replace_stronger', targetFilter: 'self' };
    case 'knockback':
      return { type, magnitude: 7.5, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'enemy' };
    case 'slow':
      return { type, magnitude: 0.4, durationSeconds: 2.5, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' };
    case 'freeze':
      return { type, magnitude: 1, durationSeconds: 1.8, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' };
    case 'burn':
      return { type, magnitude: 6, durationSeconds: 3.0, tickIntervalSeconds: 0.75, stacking: 'refresh', targetFilter: 'enemy' };
    case 'stun':
      return { type, magnitude: 1, durationSeconds: 1.1, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' };
    case 'dot':
      return { type, magnitude: 5, durationSeconds: 3.2, tickIntervalSeconds: 0.8, stacking: 'stack', targetFilter: 'enemy' };
  }
}

export function addEffectToSpell(spell: SpellDefinition, type: EffectType): SpellDefinition {
  const next = deepCloneSpell(spell);
  if (next.effects.length >= 6) return next;
  next.effects = [...next.effects, createDefaultEffect(type)];
  return next;
}

export function updateEffectInSpell(
  spell: SpellDefinition,
  index: number,
  patch: Partial<EffectConfiguration>,
): SpellDefinition {
  if (index < 0 || index >= spell.effects.length) return spell;
  const next = deepCloneSpell(spell);
  next.effects = next.effects.map((fx, i) => (i === index ? { ...fx, ...patch } : fx));
  return next;
}

export function removeEffectFromSpell(spell: SpellDefinition, index: number): SpellDefinition {
  if (index < 0 || index >= spell.effects.length) return spell;
  const next = deepCloneSpell(spell);
  next.effects = next.effects.filter((_, i) => i !== index);
  return next;
}

export function calculateSpellStats(spell: SpellDefinition): SpellStats {
  const mult = calculateCompositeElementMultiplier(spell.elementalComposition, spell.element);
  let totalDamage = 0;
  let totalHealing = 0;
  let totalShield = 0;
  let maxEffectDuration = 0;

  for (const fx of spell.effects) {
    maxEffectDuration = Math.max(maxEffectDuration, fx.durationSeconds || 0);
    if (fx.type === 'direct_damage' || fx.type === 'area_damage') {
      totalDamage += fx.magnitude * mult;
    } else if (fx.type === 'burn' || fx.type === 'dot') {
      const ticks =
        fx.durationSeconds > 0 && fx.tickIntervalSeconds > 0
          ? Math.floor(fx.durationSeconds / fx.tickIntervalSeconds)
          : 0;
      totalDamage += fx.magnitude * mult * ticks;
    } else if (fx.type === 'healing') {
      totalHealing += fx.magnitude * mult;
    } else if (fx.type === 'shield') {
      totalShield += fx.magnitude;
    }
  }

  const chargeMult = spell.casting.type === 'charged' ? spell.casting.maxChargeMultiplier : 1;
  const castTimeSeconds =
    spell.casting.type === 'charged'
      ? spell.casting.chargeTimeSeconds
      : spell.casting.type === 'channeling' || spell.casting.type === 'continuous'
        ? spell.casting.maxChannelSeconds
        : 0;

  const durationSeconds =
    spell.delivery.type === 'projectile'
      ? Math.max(spell.delivery.lifetimeSeconds, maxEffectDuration)
      : Math.max(spell.delivery.durationSeconds, maxEffectDuration);

  const rangeMeters =
    spell.delivery.type === 'self' || spell.delivery.type === 'aoe'
      ? spell.delivery.radius
      : spell.delivery.range;

  return {
    manaCost: spell.manaCost,
    cooldownSeconds: spell.cooldownSeconds,
    totalDamage: Math.round(totalDamage * chargeMult),
    totalHealing: Math.round(totalHealing * chargeMult),
    totalShield: Math.round(totalShield),
    durationSeconds: Number(durationSeconds.toFixed(1)),
    rangeMeters: Number(rangeMeters.toFixed(1)),
    castTimeSeconds: Number(castTimeSeconds.toFixed(2)),
    effectCount: spell.effects.length,
    elementMultiplier: mult,
  };
}

export function validateSpellForForge(spell: SpellDefinition): SpellValidationResult {
  return validateSpellDefinition(spell);
}

/**
 * Packages a draft into a clean registered SpellDefinition (derives shortLabel & id if empty).
 */
export function finalizeCustomSpell(
  draft: SpellDefinition,
  existingIds: Iterable<string>,
  editingExistingId?: string | null,
): SpellDefinition {
  const cleanName = draft.name.trim();
  const taken = new Set<string>(existingIds);
  const preserveFusedId =
    !editingExistingId &&
    Boolean(draft.fusionMeta) &&
    draft.id.startsWith('fused_') &&
    !taken.has(draft.id);
  const id =
    editingExistingId?.trim() ||
    (preserveFusedId ? draft.id : generateCustomSpellId(cleanName, taken));
  return {
    ...deepCloneSpell(draft),
    id,
    name: cleanName,
    shortLabel: deriveShortLabel(cleanName),
    description: draft.description.trim(),
    version: Math.max(1, draft.version || 1),
  };
}
