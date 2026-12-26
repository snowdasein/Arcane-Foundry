import type { BossId } from '../bosses/BossTypes';
import type { EnemyArchetypeId } from '../enemies/EnemyTypes';
import type { ElementId, SpellDefinition } from '../magic/types';
import {
  ALL_ELEMENTS,
  type AttributeId,
  type PlayerAttributes,
  type SkillBranchId,
  type SkillNodeDefinition,
  type UnlockEntryDefinition,
} from './ProgressionTypes';

export const PROGRESSION_SCHEMA_VERSION = 1;
export const MAX_PLAYER_LEVEL = 50;
export const MAX_ELEMENT_MASTERY_LEVEL = 10;
export const MAX_SPELL_MASTERY_LEVEL = 10;
export const MAX_SPELL_EVOLUTION_TIER = 2;

export const BASE_ATTRIBUTE_VALUE = 10;
export const MAX_ATTRIBUTE_VALUE = 40;
export const ATTRIBUTE_POINTS_PER_LEVEL = 2;
export const SKILL_POINTS_PER_LEVEL = 1;

export const BASE_PLAYER_MAX_HEALTH = 100;
export const BASE_PLAYER_MAX_MANA = 100;
export const BASE_PLAYER_MANA_REGEN = 11;

/** Hard balance caps preventing uncontrolled scaling or trivialized encounters. */
export const PROGRESSION_CAPS = {
  maxDamageMult: 1.75,
  minDamageMult: 0.75,
  maxHealMult: 1.65,
  maxShieldMult: 1.6,
  minManaCostMult: 0.72,
  minCooldownMult: 0.75,
  maxMoveSpeedMult: 1.18,
  maxChargeSpeedMult: 1.35,
  maxArmorBonus: 45,
  maxDamageReductionBonus: 0.14,
  maxHealthBonus: 260,
  maxManaBonus: 180,
  maxExtraResistance: 0.25,
  maxChainTargetsBonus: 2,
  maxFusionPowerBonus: 0.25,
} as const;

export const DEFAULT_ATTRIBUTES: PlayerAttributes = {
  vitality: BASE_ATTRIBUTE_VALUE,
  arcanePower: BASE_ATTRIBUTE_VALUE,
  focus: BASE_ATTRIBUTE_VALUE,
  resilience: BASE_ATTRIBUTE_VALUE,
  agility: BASE_ATTRIBUTE_VALUE,
};

export interface AttributeMeta {
  id: AttributeId;
  label: string;
  shortLabel: string;
  description: string;
  effectSummary: string;
}

export const ATTRIBUTE_METADATA: Record<AttributeId, AttributeMeta> = {
  vitality: {
    id: 'vitality',
    label: 'Vitality',
    shortLabel: 'VIT',
    description: 'Increases maximum health and out-of-combat health recovery.',
    effectSummary: '+6 Max HP & +0.18 HP/s per point',
  },
  arcanePower: {
    id: 'arcanePower',
    label: 'Arcane Power',
    shortLabel: 'ARC',
    description: 'Strengthens magical damage and healing output with diminishing returns.',
    effectSummary: '+1.6% Spell Power per point (soft cap)',
  },
  focus: {
    id: 'focus',
    label: 'Focus',
    shortLabel: 'FOC',
    description: 'Expands mana reserves and sustains faster mana regeneration.',
    effectSummary: '+4 Max Mana & +0.42 Mana/s per point',
  },
  resilience: {
    id: 'resilience',
    label: 'Resilience',
    shortLabel: 'RES',
    description: 'Reinforces physical and elemental defenses.',
    effectSummary: '+1.2 Armor & +0.35% DR per point',
  },
  agility: {
    id: 'agility',
    label: 'Agility',
    shortLabel: 'AGI',
    description: 'Improves movement pace, cast recovery, and cooldown flow.',
    effectSummary: '+0.6% Speed & +0.7% Cooldown Haste per point',
  },
};

export const ELEMENT_MASTERY_DESCRIPTIONS: Record<
  ElementId,
  { name: string; perkSummary: string; color: string }
> = {
  fire: {
    name: 'Fire',
    perkSummary: 'Improves burn potency, duration, and controlled blast radius.',
    color: '#ef6b3a',
  },
  water: {
    name: 'Water',
    perkSummary: 'Enhances restorative healing, ward absorption, and fluid efficiency.',
    color: '#3ba6e6',
  },
  ice: {
    name: 'Ice',
    perkSummary: 'Deepens slow/freeze control duration within safe CC limits.',
    color: '#7cd8f7',
  },
  lightning: {
    name: 'Lightning',
    perkSummary: 'Boosts interrupt potential and adds chain jump targets at high mastery.',
    color: '#f5d04b',
  },
  earth: {
    name: 'Earth',
    perkSummary: 'Reinforces shielding strength, knockback force, and impact damage.',
    color: '#b48a54',
  },
  wind: {
    name: 'Wind',
    perkSummary: 'Improves knockback control and reduces mana cost on wind casts.',
    color: '#7de0be',
  },
  arcane: {
    name: 'Arcane',
    perkSummary: 'Lowers mana costs and sharpens spell efficiency across casts.',
    color: '#b284f5',
  },
  light: {
    name: 'Light',
    perkSummary: 'Amplifies healing spells and protective barrier strength.',
    color: '#fae282',
  },
  darkness: {
    name: 'Darkness',
    perkSummary: 'Strengthens damage-over-time effects and offensive dark scaling.',
    color: '#956bd4',
  },
};

export interface BalanceCurveConfig {
  baseXp: number;
  linearXp: number;
  polyXp: number;
  polyExponent: number;
  maxLevel: number;
  masteryBaseXp: number;
  masteryStepXp: number;
  spellMasteryBaseXp: number;
  spellMasteryStepXp: number;
}

export const DEFAULT_BALANCE_CURVE: BalanceCurveConfig = {
  baseXp: 100,
  linearXp: 55,
  polyXp: 24,
  polyExponent: 1.5,
  maxLevel: MAX_PLAYER_LEVEL,
  masteryBaseXp: 60,
  masteryStepXp: 45,
  spellMasteryBaseXp: 50,
  spellMasteryStepXp: 40,
};

/**
 * Deterministic experience required to advance from `level` to `level + 1`.
 * Early levels feel snappy (~1-2 skirmishes), late levels remain meaningful without harsh grinding.
 */
export function xpRequiredForLevel(
  level: number,
  curve: BalanceCurveConfig = DEFAULT_BALANCE_CURVE,
): number {
  const safeLevel = Math.max(1, Math.min(curve.maxLevel, Math.floor(Number.isFinite(level) ? level : 1)));
  if (safeLevel >= curve.maxLevel) return 0;
  const d = safeLevel - 1;
  return Math.max(
    50,
    Math.round(curve.baseXp + d * curve.linearXp + Math.pow(d, curve.polyExponent) * curve.polyXp),
  );
}

export function xpRequiredForElementMastery(
  level: number,
  curve: BalanceCurveConfig = DEFAULT_BALANCE_CURVE,
): number {
  const safe = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  if (safe >= MAX_ELEMENT_MASTERY_LEVEL) return 0;
  return Math.round(curve.masteryBaseXp + (safe - 1) * curve.masteryStepXp);
}

export function xpRequiredForSpellMastery(
  level: number,
  curve: BalanceCurveConfig = DEFAULT_BALANCE_CURVE,
): number {
  const safe = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  if (safe >= MAX_SPELL_MASTERY_LEVEL) return 0;
  return Math.round(curve.spellMasteryBaseXp + (safe - 1) * curve.spellMasteryStepXp);
}

export const ENEMY_REWARDS: Record<
  EnemyArchetypeId,
  { xp: number; masteryXp: number; skillPoints: number; isElite?: boolean }
> = {
  arcane_stalker: { xp: 45, masteryXp: 18, skillPoints: 0 },
  elemental_arcanist: { xp: 60, masteryXp: 24, skillPoints: 0 },
  void_warden: { xp: 85, masteryXp: 32, skillPoints: 0, isElite: true },
};

export const ENCOUNTER_REWARDS = {
  sanctum_skirmish: {
    xp: 110,
    masteryXp: 30,
    firstClearBonusXp: 90,
    firstClearTokens: 1,
  },
} as const;

export const BOSS_REWARDS: Record<
  BossId,
  {
    xp: number;
    masteryXp: number;
    firstDefeatBonusXp: number;
    firstDefeatSkillPoints: number;
    firstDefeatUnlockTokens: number;
    unlockIds: readonly string[];
    element: ElementId;
  }
> = {
  ember_tyrant: {
    xp: 260,
    masteryXp: 70,
    firstDefeatBonusXp: 160,
    firstDefeatSkillPoints: 1,
    firstDefeatUnlockTokens: 1,
    unlockIds: ['spell_cinder_nova', 'mod_pyroclasm'],
    element: 'fire',
  },
  abyssal_archon: {
    xp: 300,
    masteryXp: 80,
    firstDefeatBonusXp: 180,
    firstDefeatSkillPoints: 1,
    firstDefeatUnlockTokens: 1,
    unlockIds: ['spell_astral_lance', 'comp_prism_core'],
    element: 'arcane',
  },
  void_colossus: {
    xp: 360,
    masteryXp: 95,
    firstDefeatBonusXp: 220,
    firstDefeatSkillPoints: 1,
    firstDefeatUnlockTokens: 2,
    unlockIds: ['spell_void_rift', 'mod_bastion_echo'],
    element: 'darkness',
  },
};

export const SKILL_BRANCHES: Record<SkillBranchId, { label: string; description: string }> = {
  offensive: {
    label: 'Offensive Magic',
    description: 'Amplify spell output and charged strikes at the cost of sustain or defense.',
  },
  defensive: {
    label: 'Defensive Magic',
    description: 'Fortify health, armor, and barriers while tempering burst damage.',
  },
  elemental: {
    label: 'Elemental Mastery',
    description: 'Sharpen elemental effects, chains, and control synergies.',
  },
  mobility: {
    label: 'Mobility & Technique',
    description: 'Accelerate movement pace, cooldown cadence, and charged releases.',
  },
  arcane: {
    label: 'Arcane Specialization',
    description: 'Improve mana economy and unlock deeper fusion efficiency.',
  },
};

export const SKILL_TREE_NODES: readonly SkillNodeDefinition[] = [
  // Offensive Magic
  {
    id: 'off_kindled_focus',
    branch: 'offensive',
    name: 'Kindled Focus',
    description: 'Boosts all spell damage by 10%.',
    tradeOff: 'Increases mana cost by 5%.',
    cost: 1,
    minLevel: 1,
    prerequisites: [],
    effects: { spellDamageMult: 0.1, manaCostMult: 0.05 },
  },
  {
    id: 'off_overcharge',
    branch: 'offensive',
    name: 'Overcharged Conduit',
    description: 'Charged spells build 18% faster and hit 8% harder.',
    tradeOff: 'Lowers armor by 4.',
    cost: 1,
    minLevel: 3,
    prerequisites: ['off_kindled_focus'],
    effects: { chargeSpeedMult: 0.18, spellDamageMult: 0.08, armorBonus: -4 },
  },
  {
    id: 'off_cataclysm',
    branch: 'offensive',
    name: 'Cataclysmic Sigil',
    description: 'Heavy spell damage amplification (+14%) for decisive finishes.',
    tradeOff: 'Lengthens cooldowns by 6%.',
    cost: 2,
    minLevel: 6,
    prerequisites: ['off_overcharge'],
    effects: { spellDamageMult: 0.14, cooldownMult: 0.06 },
  },

  // Defensive Magic
  {
    id: 'def_wardweave',
    branch: 'defensive',
    name: 'Wardweave Robes',
    description: 'Grants +25 Max HP and +8 Armor.',
    tradeOff: 'Reduces movement speed by 2%.',
    cost: 1,
    minLevel: 1,
    prerequisites: [],
    effects: { maxHealthBonus: 25, armorBonus: 8, moveSpeedMult: -0.02 },
  },
  {
    id: 'def_aegis_resonance',
    branch: 'defensive',
    name: 'Aegis Resonance',
    description: 'Improves shield absorption power by 18% and healing by 10%.',
    tradeOff: 'Reduces raw spell damage by 3%.',
    cost: 1,
    minLevel: 3,
    prerequisites: ['def_wardweave'],
    effects: { shieldPowerMult: 0.18, spellHealMult: 0.1, spellDamageMult: -0.03 },
  },
  {
    id: 'def_sanctum_guard',
    branch: 'defensive',
    name: 'Sanctum Guard',
    description: '+40 Max HP and +6% elemental resistance across all elements.',
    tradeOff: 'Increases cooldowns by 5%.',
    cost: 2,
    minLevel: 6,
    prerequisites: ['def_aegis_resonance'],
    effects: { maxHealthBonus: 40, elementResistAll: 0.06, cooldownMult: 0.05 },
  },

  // Elemental Mastery
  {
    id: 'ele_harmonic_status',
    branch: 'elemental',
    name: 'Harmonic Resonance',
    description: 'Strengthens elemental status effects by 15%.',
    tradeOff: 'Requires 3% more mana per cast.',
    cost: 1,
    minLevel: 2,
    prerequisites: [],
    effects: { statusMagnitudeMult: 0.15, manaCostMult: 0.03 },
  },
  {
    id: 'ele_storm_link',
    branch: 'elemental',
    name: 'Conduit Chain',
    description: 'Adds +1 target jump to chaining spells.',
    tradeOff: 'Slightly widens spell cooldown (+4%).',
    cost: 1,
    minLevel: 4,
    prerequisites: ['ele_harmonic_status'],
    requiredElement: { element: 'lightning', minMastery: 2 },
    effects: { extraChainTargets: 1, cooldownMult: 0.04 },
  },
  {
    id: 'ele_triad_catalyst',
    branch: 'elemental',
    name: 'Elemental Catalyst',
    description: '+8% spell damage and +10% status potency.',
    tradeOff: '-15 Max HP.',
    cost: 2,
    minLevel: 7,
    prerequisites: ['ele_harmonic_status'],
    effects: { spellDamageMult: 0.08, statusMagnitudeMult: 0.1, maxHealthBonus: -15 },
  },

  // Mobility & Combat Technique
  {
    id: 'mob_windstep',
    branch: 'mobility',
    name: 'Windstep Stride',
    description: '+7% movement speed for dodging telegraphs and waves.',
    tradeOff: '-3 Armor.',
    cost: 1,
    minLevel: 1,
    prerequisites: [],
    effects: { moveSpeedMult: 0.07, armorBonus: -3 },
  },
  {
    id: 'mob_quick_cadence',
    branch: 'mobility',
    name: 'Quick Cadence',
    description: 'Reduces spell cooldowns by 10%.',
    tradeOff: 'Trims max shield bonus by 4%.',
    cost: 1,
    minLevel: 3,
    prerequisites: ['mob_windstep'],
    effects: { cooldownMult: -0.1, shieldPowerMult: -0.04 },
  },
  {
    id: 'mob_tempo_master',
    branch: 'mobility',
    name: 'Tempo Mastery',
    description: '+6% movement speed and +14% faster spell charging.',
    tradeOff: 'Raises mana cost by 4%.',
    cost: 2,
    minLevel: 6,
    prerequisites: ['mob_quick_cadence'],
    effects: { moveSpeedMult: 0.06, chargeSpeedMult: 0.14, manaCostMult: 0.04 },
  },

  // Arcane Specialization
  {
    id: 'arc_deep_well',
    branch: 'arcane',
    name: 'Deep Mana Well',
    description: '+30 Max Mana and 8% lower mana costs.',
    tradeOff: '-4% raw spell damage.',
    cost: 1,
    minLevel: 1,
    prerequisites: [],
    effects: { maxManaBonus: 30, manaCostMult: -0.08, spellDamageMult: -0.04 },
  },
  {
    id: 'arc_fusion_echo',
    branch: 'arcane',
    name: 'Fusion Echo',
    description: 'Boosts fused spell effectiveness by 12% and +20 Max Mana.',
    tradeOff: 'Adds +3% cooldown to non-instant casts.',
    cost: 1,
    minLevel: 4,
    prerequisites: ['arc_deep_well'],
    effects: { fusionPowerBonus: 0.12, maxManaBonus: 20, cooldownMult: 0.03 },
  },
  {
    id: 'arc_efficient_weave',
    branch: 'arcane',
    name: 'Efficient Weave',
    description: 'Lowers mana costs by 12% and speeds cooldowns by 6%.',
    tradeOff: 'Lowers maximum health by 15.',
    cost: 2,
    minLevel: 7,
    prerequisites: ['arc_fusion_echo'],
    effects: { manaCostMult: -0.12, cooldownMult: -0.06, maxHealthBonus: -15 },
  },
];

const UNLOCK_CINDER_NOVA: SpellDefinition = {
  id: 'spell_cinder_nova',
  name: 'Cinder Nova',
  shortLabel: 'Nova',
  description: 'A boss-forged radial burst that ignites nearby foes.',
  element: 'fire',
  manaCost: 26,
  cooldownSeconds: 2.2,
  casting: {
    type: 'instant',
    chargeTimeSeconds: 0,
    maxChargeMultiplier: 1,
    maxChannelSeconds: 0,
    channelManaPerSecond: 0,
  },
  delivery: {
    type: 'aoe',
    speed: 0,
    radius: 4.5,
    range: 14,
    width: 0,
    lifetimeSeconds: 1.2,
    durationSeconds: 1.2,
    tickIntervalSeconds: 0.6,
    offsetY: 0.2,
  },
  behavior: {
    traits: ['explosive'],
    useGravity: false,
    gravityScale: 0,
    homingTurnRateRadPerSec: 0,
    homingRange: 0,
    maxPierces: 0,
    maxBounces: 0,
    bounceDamping: 0,
    explosionRadius: 4.5,
    explosionFalloff: 0.35,
    knockbackStrength: 6,
    orbitRadius: 0,
    orbitAngularSpeed: 0,
  },
  effects: [
    { type: 'area_damage', magnitude: 36, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' },
    { type: 'burn', magnitude: 7, durationSeconds: 4, tickIntervalSeconds: 1, stacking: 'refresh', targetFilter: 'enemy' },
  ],
  version: 1,
};

const UNLOCK_ASTRAL_LANCE: SpellDefinition = {
  id: 'spell_astral_lance',
  name: 'Astral Lance',
  shortLabel: 'Lance',
  description: 'A piercing starlight projectile forged from the Observatory.',
  element: 'arcane',
  manaCost: 22,
  cooldownSeconds: 1.4,
  casting: {
    type: 'charged',
    chargeTimeSeconds: 0.85,
    maxChargeMultiplier: 1.45,
    maxChannelSeconds: 0,
    channelManaPerSecond: 0,
  },
  delivery: {
    type: 'projectile',
    speed: 32,
    radius: 0.38,
    range: 42,
    width: 0,
    lifetimeSeconds: 1.6,
    durationSeconds: 0,
    tickIntervalSeconds: 0,
    offsetY: 0,
  },
  behavior: {
    traits: ['straight', 'piercing'],
    useGravity: false,
    gravityScale: 0,
    homingTurnRateRadPerSec: 0,
    homingRange: 0,
    maxPierces: 2,
    maxBounces: 0,
    bounceDamping: 0,
    explosionRadius: 0,
    explosionFalloff: 0,
    knockbackStrength: 4,
    orbitRadius: 0,
    orbitAngularSpeed: 0,
  },
  effects: [
    { type: 'direct_damage', magnitude: 34, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' },
  ],
  version: 1,
};

const UNLOCK_VOID_RIFT: SpellDefinition = {
  id: 'spell_void_rift',
  name: 'Void Rift',
  shortLabel: 'Rift',
  description: 'Tears open a decaying zone that damages enemies over time.',
  element: 'darkness',
  manaCost: 28,
  cooldownSeconds: 2.8,
  casting: {
    type: 'instant',
    chargeTimeSeconds: 0,
    maxChargeMultiplier: 1,
    maxChannelSeconds: 0,
    channelManaPerSecond: 0,
  },
  delivery: {
    type: 'aoe',
    speed: 0,
    radius: 4.0,
    range: 20,
    width: 0,
    lifetimeSeconds: 3.2,
    durationSeconds: 3.2,
    tickIntervalSeconds: 0.75,
    offsetY: 0.1,
  },
  behavior: {
    traits: ['stationary', 'persistent'],
    useGravity: false,
    gravityScale: 0,
    homingTurnRateRadPerSec: 0,
    homingRange: 0,
    maxPierces: 0,
    maxBounces: 0,
    bounceDamping: 0,
    explosionRadius: 0,
    explosionFalloff: 0,
    knockbackStrength: 0,
    orbitRadius: 0,
    orbitAngularSpeed: 0,
  },
  effects: [
    { type: 'dot', magnitude: 14, durationSeconds: 3.2, tickIntervalSeconds: 0.75, stacking: 'refresh', targetFilter: 'enemy' },
    { type: 'slow', magnitude: 0.28, durationSeconds: 2.0, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' },
  ],
  version: 1,
};

const UNLOCK_TIDAL_WARD: SpellDefinition = {
  id: 'spell_tidal_ward',
  name: 'Tidal Ward',
  shortLabel: 'Ward',
  description: 'Surrounds the caster with a refreshing water shield and gentle mend.',
  element: 'water',
  manaCost: 24,
  cooldownSeconds: 3.0,
  casting: {
    type: 'instant',
    chargeTimeSeconds: 0,
    maxChargeMultiplier: 1,
    maxChannelSeconds: 0,
    channelManaPerSecond: 0,
  },
  delivery: {
    type: 'self',
    speed: 0,
    radius: 2.2,
    range: 0,
    width: 0,
    lifetimeSeconds: 0.8,
    durationSeconds: 0.8,
    tickIntervalSeconds: 0,
    offsetY: 0,
  },
  behavior: {
    traits: ['stationary'],
    useGravity: false,
    gravityScale: 0,
    homingTurnRateRadPerSec: 0,
    homingRange: 0,
    maxPierces: 0,
    maxBounces: 0,
    bounceDamping: 0,
    explosionRadius: 0,
    explosionFalloff: 0,
    knockbackStrength: 0,
    orbitRadius: 0,
    orbitAngularSpeed: 0,
  },
  effects: [
    { type: 'shield', magnitude: 32, durationSeconds: 6, tickIntervalSeconds: 0, stacking: 'replace_stronger', targetFilter: 'self' },
    { type: 'healing', magnitude: 18, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'self' },
  ],
  version: 1,
};

export const UNLOCK_CATALOG: readonly UnlockEntryDefinition[] = [
  {
    id: 'spell_tidal_ward',
    name: 'Tidal Ward',
    category: 'spell',
    description: 'Grants a restorative water shield and self-heal.',
    element: 'water',
    requirements: { minLevel: 2 },
    spellTemplate: UNLOCK_TIDAL_WARD,
  },
  {
    id: 'spell_cinder_nova',
    name: 'Cinder Nova',
    category: 'spell',
    description: 'Radial fire blast unlocked by defeating The Ember Tyrant or spending 1 token at Level 4.',
    element: 'fire',
    requirements: { bossDefeated: 'ember_tyrant' },
    spellTemplate: UNLOCK_CINDER_NOVA,
  },
  {
    id: 'spell_astral_lance',
    name: 'Astral Lance',
    category: 'spell',
    description: 'Piercing charged arcane lance earned from The Abyssal Archon.',
    element: 'arcane',
    requirements: { bossDefeated: 'abyssal_archon' },
    spellTemplate: UNLOCK_ASTRAL_LANCE,
  },
  {
    id: 'spell_void_rift',
    name: 'Void Rift',
    category: 'spell',
    description: 'Persistent darkness zone earned from The Void Colossus.',
    element: 'darkness',
    requirements: { bossDefeated: 'void_colossus' },
    spellTemplate: UNLOCK_VOID_RIFT,
  },
  {
    id: 'mod_pyroclasm',
    name: 'Pyroclasm Catalyst',
    category: 'modifier',
    description: 'Fire spell evolution modifier adding controlled blast radius.',
    element: 'fire',
    requirements: { bossDefeated: 'ember_tyrant' },
    modifierEffectText: '+0.6m explosion radius on Fire spells.',
  },
  {
    id: 'mod_bastion_echo',
    name: 'Bastion Echo',
    category: 'modifier',
    description: 'Defensive evolution modifier bolstering shield duration.',
    element: 'earth',
    requirements: { bossDefeated: 'void_colossus' },
    modifierEffectText: '+20% shield strength on defensive casts.',
  },
  {
    id: 'comp_prism_core',
    name: 'Prism Focus Core',
    category: 'forge_component',
    description: 'Spell Forge component unlocked at Arcane Mastery 3 or Abyssal Archon defeat.',
    element: 'arcane',
    requirements: { elementMastery: { element: 'arcane', minLevel: 3 } },
    forgeComponentId: 'prism_focus_core',
  },
  {
    id: 'comp_tempest_vane',
    name: 'Tempest Vane',
    category: 'forge_component',
    description: 'Spell Forge modifier unlocked with 1 Unlock Token at Level 3.',
    element: 'wind',
    requirements: { minLevel: 3, unlockTokens: 1 },
    forgeComponentId: 'tempest_vane',
  },
];

export function createDefaultElementMasteryMap() {
  const map = {} as Record<
    ElementId,
    {
      element: ElementId;
      level: number;
      xp: number;
      totalHits: number;
      totalDamage: number;
      totalHealing: number;
      totalShieldAbsorbed: number;
      statusesApplied: number;
      encountersUsed: number;
    }
  >;
  for (let i = 0; i < ALL_ELEMENTS.length; i++) {
    const element = ALL_ELEMENTS[i];
    map[element] = {
      element,
      level: 1,
      xp: 0,
      totalHits: 0,
      totalDamage: 0,
      totalHealing: 0,
      totalShieldAbsorbed: 0,
      statusesApplied: 0,
      encountersUsed: 0,
    };
  }
  return map;
}
