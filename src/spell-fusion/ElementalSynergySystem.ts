import { getElementDefinition } from '../magic/ElementSystem';
import type { ElementId } from '../magic/types';
import type { ElementalInteractionSpec, FusionBalanceModifiers, FusionVisualIdentity } from './types';

function makeVisual(
  primaryElement: ElementId,
  secondaryElement: ElementId,
  blendLabel: string,
  auraStyle: FusionVisualIdentity['auraStyle'],
): FusionVisualIdentity {
  const p = getElementDefinition(primaryElement);
  const s = getElementDefinition(secondaryElement);
  return {
    primaryElement,
    secondaryElement,
    primaryAccent: p.palette.uiAccent,
    secondaryAccent: s.palette.uiAccent,
    blendLabel,
    auraStyle,
  };
}

const DEFAULT_MODIFIERS: FusionBalanceModifiers = {
  manaMultiplier: 1.15,
  cooldownMultiplier: 1.15,
  damageMultiplier: 1.05,
  healingMultiplier: 1.05,
  radiusMultiplier: 1.05,
  rangeMultiplier: 1.02,
  speedMultiplier: 1.0,
  durationMultiplier: 1.08,
};

/**
 * Declarative elemental interaction matrix covering all 9 elements.
 * Order-sensitive pairs differentiate Base -> Catalyst intent deterministically.
 */
export const ELEMENTAL_INTERACTIONS: readonly ElementalInteractionSpec[] = [
  // Fire + Water (order-sensitive)
  {
    id: 'fire_water_steam',
    baseElement: 'fire',
    catalystElement: 'water',
    orderSensitive: true,
    resultName: 'Steam Tempest',
    synergyKind: 'reaction_zone',
    description: 'Flash-boils incoming water into a scalding steam zone that slows and damages foes inside.',
    synergyNote: 'Impact leaves a lingering scalding vapor cloud (area denial + slow).',
    conflictNote: 'Direct burst damage slightly tempered to fuel sustained vapor coverage.',
    composition: [
      { element: 'fire', weight: 0.6, role: 'primary' },
      { element: 'water', weight: 0.4, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.18, damageMultiplier: 0.94, radiusMultiplier: 1.24, durationMultiplier: 1.35 },
    visual: makeVisual('fire', 'water', 'Scalding Steam', 'steam'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'water',
      radius: 3.6,
      range: 0,
      durationSeconds: 3.2,
      tickIntervalSeconds: 0.8,
      maxTargets: 0,
      powerRatio: 0.55,
      statusType: 'slow',
      statusDuration: 1.8,
      statusMagnitude: 0.35,
    },
  },
  {
    id: 'water_fire_scalding_surge',
    baseElement: 'water',
    catalystElement: 'fire',
    orderSensitive: true,
    resultName: 'Scalding Surge',
    synergyKind: 'reaction_zone',
    description: 'Superheats a hydraulic strike into boiling geysers that burn targets caught in the mist.',
    synergyNote: 'Creates a superheated mist zone applying periodic burn damage.',
    conflictNote: 'Slightly higher cooldown for boiling reaction stability.',
    composition: [
      { element: 'water', weight: 0.55, role: 'primary' },
      { element: 'fire', weight: 0.45, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.16, cooldownMultiplier: 1.2, damageMultiplier: 1.0, radiusMultiplier: 1.18, durationMultiplier: 1.25 },
    visual: makeVisual('water', 'fire', 'Boiling Mist', 'steam'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'fire',
      radius: 3.1,
      range: 0,
      durationSeconds: 2.8,
      tickIntervalSeconds: 0.75,
      maxTargets: 0,
      powerRatio: 0.6,
      statusType: 'burn',
      statusDuration: 2.2,
      statusMagnitude: 4,
    },
  },

  // Fire + Ice (Thermal Shock)
  {
    id: 'fire_ice_thermal_shock',
    baseElement: 'fire',
    catalystElement: 'ice',
    orderSensitive: false,
    resultName: 'Thermal Shock',
    synergyKind: 'thermal_shock',
    description: 'Violent hot-cold contrast shatters brittle targets with amplified burst impact.',
    synergyNote: 'Combines thermal impact with brittle shock damage and chill control.',
    conflictNote: 'Opposing elements shorten freeze/burn durations while raising peak shock damage.',
    composition: [
      { element: 'fire', weight: 0.5, role: 'primary' },
      { element: 'ice', weight: 0.5, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.24, cooldownMultiplier: 1.28, damageMultiplier: 1.18, durationMultiplier: 0.85 },
    visual: makeVisual('fire', 'ice', 'Thermal Shatter', 'thermal_shock'),
    bonusEffects: [
      {
        type: 'slow',
        magnitude: 0.42,
        durationSeconds: 2.0,
        tickIntervalSeconds: 0,
        stacking: 'refresh',
        targetFilter: 'enemy',
      },
    ],
  },

  // Fire + Wind (Firestorm)
  {
    id: 'fire_wind_firestorm',
    baseElement: 'fire',
    catalystElement: 'wind',
    orderSensitive: false,
    resultName: 'Firestorm',
    synergyKind: 'kinetic_expansion',
    description: 'Gale currents fan flames outward for wider radius, faster speed, and forceful knockback.',
    synergyNote: 'Expands splash radius and velocity while driving burning embers forward.',
    composition: [
      { element: 'fire', weight: 0.6, role: 'primary' },
      { element: 'wind', weight: 0.4, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.18, damageMultiplier: 1.06, radiusMultiplier: 1.32, rangeMultiplier: 1.16, speedMultiplier: 1.2 },
    visual: makeVisual('fire', 'wind', 'Blazing Gale', 'firestorm'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'fire',
      radius: 3.4,
      range: 0,
      durationSeconds: 2.2,
      tickIntervalSeconds: 0.75,
      maxTargets: 0,
      powerRatio: 0.48,
      statusType: 'burn',
      statusDuration: 2.0,
      statusMagnitude: 4,
    },
  },

  // Water + Lightning (Conductive Storm)
  {
    id: 'water_lightning_conductive',
    baseElement: 'water',
    catalystElement: 'lightning',
    orderSensitive: false,
    resultName: 'Conductive Storm',
    synergyKind: 'chain_conduction',
    description: 'Electrifies saturated targets, arcing high-voltage lightning to nearby valid enemies.',
    synergyNote: 'Triggers real conductive chain lightning jumps between up to 3 nearby targets.',
    composition: [
      { element: 'lightning', weight: 0.55, role: 'primary' },
      { element: 'water', weight: 0.45, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.26, cooldownMultiplier: 1.26, damageMultiplier: 1.04, speedMultiplier: 1.15 },
    visual: makeVisual('lightning', 'water', 'Storm Conduit', 'conductive'),
    defaultSecondaryBehavior: {
      kind: 'chain_lightning',
      element: 'lightning',
      radius: 0,
      range: 8.5,
      durationSeconds: 0.34,
      tickIntervalSeconds: 0,
      maxTargets: 3,
      powerRatio: 0.65,
      statusType: 'stun',
      statusDuration: 0.65,
      statusMagnitude: 1,
    },
  },

  // Water + Ice (Glacial Wave)
  {
    id: 'water_ice_glacial',
    baseElement: 'water',
    catalystElement: 'ice',
    orderSensitive: false,
    resultName: 'Glacial Surge',
    synergyKind: 'reaction_zone',
    description: 'Flash-freezes flowing water into a crystalline frost zone locking enemies down.',
    synergyNote: 'Deploys a persistent frost zone that chills and slows enemies inside.',
    composition: [
      { element: 'ice', weight: 0.6, role: 'primary' },
      { element: 'water', weight: 0.4, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.14, cooldownMultiplier: 1.18, radiusMultiplier: 1.22, durationMultiplier: 1.3 },
    visual: makeVisual('ice', 'water', 'Permafrost', 'glacial'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'ice',
      radius: 3.4,
      range: 0,
      durationSeconds: 3.4,
      tickIntervalSeconds: 0.85,
      maxTargets: 0,
      powerRatio: 0.42,
      statusType: 'slow',
      statusDuration: 2.2,
      statusMagnitude: 0.48,
    },
  },

  // Earth + Fire (Molten Eruption)
  {
    id: 'earth_fire_molten',
    baseElement: 'earth',
    catalystElement: 'fire',
    orderSensitive: false,
    resultName: 'Molten Eruption',
    synergyKind: 'reaction_zone',
    description: 'Fuses shattered stone with roaring magma, leaving a burning lava pool on impact.',
    synergyNote: 'Spawns a heavy molten area zone dealing sustained fire damage over time.',
    composition: [
      { element: 'earth', weight: 0.52, role: 'primary' },
      { element: 'fire', weight: 0.48, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.24, cooldownMultiplier: 1.28, damageMultiplier: 1.1, radiusMultiplier: 1.2, speedMultiplier: 0.92 },
    visual: makeVisual('earth', 'fire', 'Molten Core', 'molten'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'fire',
      radius: 3.5,
      range: 0,
      durationSeconds: 3.6,
      tickIntervalSeconds: 0.9,
      maxTargets: 0,
      powerRatio: 0.58,
      statusType: 'burn',
      statusDuration: 2.4,
      statusMagnitude: 5,
    },
  },

  // Earth + Wind (Sandstorm)
  {
    id: 'earth_wind_sandstorm',
    baseElement: 'earth',
    catalystElement: 'wind',
    orderSensitive: false,
    resultName: 'Sandstorm Vortex',
    synergyKind: 'reaction_zone',
    description: 'Whips crushed stone into a scouring dust vortex that slows and pelts foes.',
    synergyNote: 'Spawns a wide dust cloud hindering enemy movement while dealing chip damage.',
    composition: [
      { element: 'earth', weight: 0.5, role: 'primary' },
      { element: 'wind', weight: 0.5, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.14, cooldownMultiplier: 1.14, damageMultiplier: 0.98, radiusMultiplier: 1.3, rangeMultiplier: 1.12 },
    visual: makeVisual('earth', 'wind', 'Scouring Dust', 'sandstorm'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'earth',
      radius: 4.0,
      range: 0,
      durationSeconds: 3.4,
      tickIntervalSeconds: 0.85,
      maxTargets: 0,
      powerRatio: 0.44,
      statusType: 'slow',
      statusDuration: 2.0,
      statusMagnitude: 0.4,
    },
  },

  // Lightning + Fire (Plasma Surge)
  {
    id: 'lightning_fire_plasma',
    baseElement: 'lightning',
    catalystElement: 'fire',
    orderSensitive: false,
    resultName: 'Plasma Surge',
    synergyKind: 'chain_conduction',
    description: 'Superheats electrical discharge into arcing plasma capable of jumping between targets.',
    synergyNote: 'Combines high-voltage chaining with scorching plasma heat.',
    composition: [
      { element: 'lightning', weight: 0.55, role: 'primary' },
      { element: 'fire', weight: 0.45, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.28, cooldownMultiplier: 1.3, damageMultiplier: 1.12, speedMultiplier: 1.12 },
    visual: makeVisual('lightning', 'fire', 'Overcharged Plasma', 'conductive'),
    defaultSecondaryBehavior: {
      kind: 'chain_lightning',
      element: 'lightning',
      radius: 0,
      range: 7.2,
      durationSeconds: 0.3,
      tickIntervalSeconds: 0,
      maxTargets: 2,
      powerRatio: 0.55,
      statusType: 'burn',
      statusDuration: 2.2,
      statusMagnitude: 4,
    },
  },

  // Ice + Wind (Blizzard Gale)
  {
    id: 'ice_wind_blizzard',
    baseElement: 'ice',
    catalystElement: 'wind',
    orderSensitive: false,
    resultName: 'Blizzard Gale',
    synergyKind: 'kinetic_expansion',
    description: 'Carries razor frost on howling winds for extended range and wide chill zones.',
    synergyNote: 'Wider freezing zone plus faster travel and knockback synergy.',
    composition: [
      { element: 'ice', weight: 0.55, role: 'primary' },
      { element: 'wind', weight: 0.45, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.16, cooldownMultiplier: 1.16, radiusMultiplier: 1.28, rangeMultiplier: 1.15, speedMultiplier: 1.16 },
    visual: makeVisual('ice', 'wind', 'Frost Squall', 'glacial'),
    defaultSecondaryBehavior: {
      kind: 'impact_area',
      element: 'ice',
      radius: 3.6,
      range: 0,
      durationSeconds: 2.8,
      tickIntervalSeconds: 0.85,
      maxTargets: 0,
      powerRatio: 0.4,
      statusType: 'slow',
      statusDuration: 2.2,
      statusMagnitude: 0.45,
    },
  },

  // Ice + Lightning (Superconduct)
  {
    id: 'ice_lightning_superconduct',
    baseElement: 'ice',
    catalystElement: 'lightning',
    orderSensitive: false,
    resultName: 'Superconduct',
    synergyKind: 'chain_conduction',
    description: 'Chilled air lowers electrical resistance, arcing crisp frost-shocks across nearby foes.',
    synergyNote: 'Chains crisp electrical jolts with slowing rime across adjacent enemies.',
    composition: [
      { element: 'lightning', weight: 0.5, role: 'primary' },
      { element: 'ice', weight: 0.5, role: 'secondary' },
    ],
    balanceModifiers: { ...DEFAULT_MODIFIERS, manaMultiplier: 1.24, cooldownMultiplier: 1.24, damageMultiplier: 1.08 },
    visual: makeVisual('ice', 'lightning', 'Rime Arc', 'conductive'),
    defaultSecondaryBehavior: {
      kind: 'chain_lightning',
      element: 'lightning',
      radius: 0,
      range: 7.5,
      durationSeconds: 0.3,
      tickIntervalSeconds: 0,
      maxTargets: 2,
      powerRatio: 0.58,
      statusType: 'slow',
      statusDuration: 1.8,
      statusMagnitude: 0.4,
    },
  },

  // Light + Darkness (Twilight Equilibrium — high risk / high reward)
  {
    id: 'light_darkness_twilight',
    baseElement: 'light',
    catalystElement: 'darkness',
    orderSensitive: false,
    resultName: 'Twilight Equilibrium',
    synergyKind: 'equilibrium',
    description: 'Collides radiant restoration with consuming void for volatile high-output magic.',
    synergyNote: 'Unlocks amplified output combining opposing radiant and shadow properties.',
    conflictNote: 'High instability raises mana cost and cooldown significantly.',
    composition: [
      { element: 'light', weight: 0.5, role: 'primary' },
      { element: 'darkness', weight: 0.5, role: 'secondary' },
    ],
    balanceModifiers: {
      manaMultiplier: 1.38,
      cooldownMultiplier: 1.4,
      damageMultiplier: 1.22,
      healingMultiplier: 1.15,
      radiusMultiplier: 1.16,
      rangeMultiplier: 1.08,
      speedMultiplier: 1.04,
      durationMultiplier: 1.12,
    },
    visual: makeVisual('light', 'darkness', 'Radiant Void', 'twilight'),
    bonusEffects: [
      {
        type: 'dot',
        magnitude: 5,
        durationSeconds: 3.0,
        tickIntervalSeconds: 0.75,
        stacking: 'refresh',
        targetFilter: 'enemy',
      },
    ],
  },
];

/**
 * Finds a direct elemental interaction spec honoring order sensitivity.
 */
export function findElementalInteraction(
  baseElement: ElementId,
  catalystElement: ElementId,
): ElementalInteractionSpec | undefined {
  // 1. Exact ordered match first
  for (const spec of ELEMENTAL_INTERACTIONS) {
    if (spec.baseElement === baseElement && spec.catalystElement === catalystElement) {
      return spec;
    }
  }
  // 2. Reverse match only when not order-sensitive
  for (const spec of ELEMENTAL_INTERACTIONS) {
    if (
      !spec.orderSensitive &&
      spec.baseElement === catalystElement &&
      spec.catalystElement === baseElement
    ) {
      return spec;
    }
  }
  return undefined;
}

/**
 * Builds an Arcane catalyst amplification interaction for any partner element.
 */
export function buildArcaneCatalystInteraction(
  baseElement: ElementId,
  catalystElement: ElementId,
): ElementalInteractionSpec {
  const nonArcane = baseElement === 'arcane' ? catalystElement : baseElement;
  const nonArcaneDef = getElementDefinition(nonArcane);
  return {
    id: `arcane_harmonic_${nonArcane}`,
    baseElement,
    catalystElement,
    orderSensitive: false,
    resultName: `Harmonic ${nonArcaneDef.displayName}`,
    synergyKind: 'amplification',
    description: `Arcane resonance stabilizes and amplifies ${nonArcaneDef.displayName.toLowerCase()} energy for greater reach and precision.`,
    synergyNote: 'Arcane acts as a harmonic amplifier boosting range, speed, and damage efficiency.',
    composition:
      baseElement === 'arcane'
        ? [
            { element: catalystElement, weight: 0.65, role: 'primary' },
            { element: 'arcane', weight: 0.35, role: 'catalyst' },
          ]
        : [
            { element: baseElement, weight: 0.65, role: 'primary' },
            { element: 'arcane', weight: 0.35, role: 'catalyst' },
          ],
    balanceModifiers: {
      manaMultiplier: 1.12,
      cooldownMultiplier: 1.1,
      damageMultiplier: 1.12,
      healingMultiplier: 1.12,
      radiusMultiplier: 1.12,
      rangeMultiplier: 1.18,
      speedMultiplier: 1.14,
      durationMultiplier: 1.12,
    },
    visual: makeVisual(nonArcane, 'arcane', 'Arcane Harmonic', 'harmonic'),
  };
}

/**
 * Builds a clean fallback interaction for same-element or uncovered dual pairs.
 */
export function buildResonantFallbackInteraction(
  baseElement: ElementId,
  catalystElement: ElementId,
): ElementalInteractionSpec {
  const baseDef = getElementDefinition(baseElement);
  const catDef = getElementDefinition(catalystElement);
  const isSame = baseElement === catalystElement;
  return {
    id: isSame ? `resonant_${baseElement}` : `hybrid_${baseElement}_${catalystElement}`,
    baseElement,
    catalystElement,
    orderSensitive: false,
    resultName: isSame
      ? `Greater ${baseDef.displayName}`
      : `${baseDef.displayName}-${catDef.displayName} Hybrid`,
    synergyKind: isSame ? 'reinforcement' : 'amplification',
    description: isSame
      ? `Concentrates pure ${baseDef.displayName.toLowerCase()} essence into a reinforced spell form.`
      : `Blends ${baseDef.displayName.toLowerCase()} structure with ${catDef.displayName.toLowerCase()} properties for balanced hybrid casting.`,
    synergyNote: isSame
      ? 'Pure elemental reinforcement boosts potency with minimal instability.'
      : 'Dual-element weighting averages scaling and merges compatible traits.',
    composition: isSame
      ? [{ element: baseElement, weight: 1.0, role: 'primary' }]
      : [
          { element: baseElement, weight: 0.6, role: 'primary' },
          { element: catalystElement, weight: 0.4, role: 'secondary' },
        ],
    balanceModifiers: isSame
      ? {
          manaMultiplier: 1.14,
          cooldownMultiplier: 1.12,
          damageMultiplier: 1.14,
          healingMultiplier: 1.14,
          radiusMultiplier: 1.12,
          rangeMultiplier: 1.08,
          speedMultiplier: 1.06,
          durationMultiplier: 1.1,
        }
      : { ...DEFAULT_MODIFIERS },
    visual: makeVisual(
      baseElement,
      catalystElement,
      isSame ? `Pure ${baseDef.displayName}` : `${baseDef.displayName} / ${catDef.displayName}`,
      'resonant',
    ),
  };
}
