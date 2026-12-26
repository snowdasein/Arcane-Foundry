/**
 * Unified Phase 3 strict TypeScript contracts for the data-driven Magic Core.
 * Preserves Phase 1 blueprint/fusion type aliases so magic-editor and spell-fusion
 * contract modules remain fully compatible.
 */

export type ElementId =
  | 'fire'
  | 'water'
  | 'ice'
  | 'lightning'
  | 'earth'
  | 'wind'
  | 'arcane'
  | 'light'
  | 'darkness';

export interface ElementPalette {
  primaryHex: number;
  secondaryHex: number;
  coreHex: number;
  uiAccent: string;
}

export interface ElementSoundConfig {
  castBaseHz: number;
  castEndHz: number;
  impactBaseHz: number;
  waveform: 'sine' | 'triangle' | 'sawtooth' | 'square';
}

export interface ElementDefinition {
  id: ElementId;
  displayName: string;
  baseDamageMultiplier: number;
  particleBehavior: 'rising_embers' | 'droplets' | 'crystal_shards' | 'electric_arcs' | 'rock_chunks' | 'swirl' | 'arcane_glyphs' | 'radiant_motifs' | 'void_wisps';
  palette: ElementPalette;
  sound: ElementSoundConfig;
  properties: Record<string, number | boolean | string>;
  /** Interactions reserved for future elemental combination/fusion systems */
  supportedInteractions: readonly ElementId[];
}

export type CastingType = 'instant' | 'charged' | 'channeling' | 'continuous';
export type DeliveryType = 'projectile' | 'beam' | 'aoe' | 'self' | 'targeted';
export type BehaviorType =
  | 'straight'
  | 'homing'
  | 'explosive'
  | 'piercing'
  | 'bouncing'
  | 'orbiting'
  | 'returning'
  | 'stationary'
  | 'persistent';

export type EffectType =
  | 'direct_damage'
  | 'area_damage'
  | 'healing'
  | 'shield'
  | 'knockback'
  | 'slow'
  | 'freeze'
  | 'burn'
  | 'stun'
  | 'dot';

export type StatusEffectType = 'burn' | 'freeze' | 'slow' | 'stun' | 'dot' | 'shield';
export type StackingPolicy = 'refresh' | 'stack' | 'replace_stronger' | 'ignore';

export interface CastingConfiguration {
  type: CastingType;
  /** Seconds to fully charge a charged cast (0 for instant) */
  chargeTimeSeconds: number;
  /** Max charge damage/healing multiplier */
  maxChargeMultiplier: number;
  /** Maximum hold duration for channeling/continuous spells */
  maxChannelSeconds: number;
  /** Mana drained per second while channeling */
  channelManaPerSecond: number;
}

export interface DeliveryConfiguration {
  type: DeliveryType;
  speed: number;
  radius: number;
  range: number;
  width: number;
  lifetimeSeconds: number;
  durationSeconds: number;
  tickIntervalSeconds: number;
  offsetY: number;
}

export interface BehaviorConfiguration {
  traits: readonly BehaviorType[];
  useGravity: boolean;
  gravityScale: number;
  homingTurnRateRadPerSec: number;
  homingRange: number;
  maxPierces: number;
  maxBounces: number;
  bounceDamping: number;
  explosionRadius: number;
  explosionFalloff: number;
  knockbackStrength: number;
  orbitRadius: number;
  orbitAngularSpeed: number;
}

export interface EffectConfiguration {
  type: EffectType;
  magnitude: number;
  durationSeconds: number;
  tickIntervalSeconds: number;
  stacking: StackingPolicy;
  targetFilter: 'enemy' | 'ally' | 'self' | 'any';
}

export interface SpellComponent {
  id: string;
  category: 'casting' | 'delivery' | 'behavior' | 'effect';
  label: string;
  params: Record<string, number | boolean | string>;
}

export interface ElementalCompositionEntry {
  element: ElementId;
  /** Normalized positive weight (typically summing to ~1.0) */
  weight: number;
  role: 'primary' | 'secondary' | 'catalyst';
}

export type SecondaryBehaviorKind = 'impact_area' | 'impact_beam' | 'chain_lightning';

export interface SecondaryFusionDelivery {
  kind: SecondaryBehaviorKind;
  element: ElementId;
  /** Area radius in meters (for impact_area) */
  radius: number;
  /** Max arc/beam range in meters (for impact_beam / chain_lightning) */
  range: number;
  /** Lifetime in seconds for spawned zone or visual beam */
  durationSeconds: number;
  /** Periodic pulse interval for impact_area (0 = single pulse) */
  tickIntervalSeconds: number;
  /** Max targets for chain_lightning */
  maxTargets: number;
  /** Damage ratio relative to primary hit (0.1 - 1.0) */
  powerRatio: number;
  statusType?: StatusEffectType;
  statusDuration?: number;
  statusMagnitude?: number;
}

export interface SpellFusionMetadata {
  sourceSpellIds: readonly [string, string];
  sourceSpellNames: readonly [string, string];
  fusionRuleId: string;
  ruleName: string;
  fusionVersion: number;
  createdAtIso: string;
  secondaryElement?: ElementId;
  /** Fusion depth: 1 for combining two base spells, up to max allowed generation */
  generation: number;
}

export interface SpellEvolutionMetadata {
  baseSpellId: string;
  baseSpellName: string;
  rootSpellId: string;
  tier: number;
  archetype: 'precision' | 'sustained' | 'defensive' | 'tactical';
}

export interface SpellDefinition {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  element: ElementId;
  manaCost: number;
  cooldownSeconds: number;
  casting: CastingConfiguration;
  delivery: DeliveryConfiguration;
  behavior: BehaviorConfiguration;
  effects: readonly EffectConfiguration[];
  components?: readonly SpellComponent[];
  elementalComposition?: readonly ElementalCompositionEntry[];
  secondaryBehavior?: SecondaryFusionDelivery;
  fusionMeta?: SpellFusionMetadata;
  evolutionMeta?: SpellEvolutionMetadata;
  version: number;
}

export interface Vec3Mutable {
  x: number;
  y: number;
  z: number;
}

export interface ProjectileState {
  active: boolean;
  id: number;
  executionId: number;
  spellId: string;
  element: ElementId;
  secondaryElement?: ElementId;
  ownerId: string;
  position: Vec3Mutable;
  velocity: Vec3Mutable;
  origin: Vec3Mutable;
  radius: number;
  speed: number;
  ageSeconds: number;
  lifetimeSeconds: number;
  maxDistance: number;
  traveledDistance: number;
  piercesRemaining: number;
  bouncesRemaining: number;
  returning: boolean;
  orbitAngle: number;
  powerMultiplier: number;
  hitTargetIds: Set<string>;
}

export interface ActiveBeamState {
  id: number;
  executionId: number;
  spellId: string;
  element: ElementId;
  secondaryElement?: ElementId;
  ownerId: string;
  origin: Vec3Mutable;
  endPoint: Vec3Mutable;
  range: number;
  width: number;
  ageSeconds: number;
  durationSeconds: number;
  tickAccumulator: number;
  tickIntervalSeconds: number;
  powerMultiplier: number;
  isDetached?: boolean;
}

export interface ActiveAreaState {
  id: number;
  executionId: number;
  spellId: string;
  element: ElementId;
  secondaryElement?: ElementId;
  ownerId: string;
  center: Vec3Mutable;
  radius: number;
  ageSeconds: number;
  durationSeconds: number;
  triggered: boolean;
  tickAccumulator: number;
  tickIntervalSeconds: number;
  powerMultiplier: number;
  isHeal: boolean;
  isTargetedSpike: boolean;
  isSecondaryZone?: boolean;
}

export interface SpellExecutionContext {
  executionId: number;
  spell: SpellDefinition;
  ownerId: string;
  origin: Vec3Mutable;
  direction: Vec3Mutable;
  targetPoint?: Vec3Mutable;
  powerMultiplier: number;
  timestampMs: number;
}

export interface DamageData {
  executionId: number;
  spellId?: string;
  sourceId: string;
  targetId: string;
  element: ElementId;
  rawAmount: number;
  finalAmount: number;
  isHealing: boolean;
  isPeriodic: boolean;
  knockback?: Vec3Mutable;
}

export interface StatusEffectInstance {
  id: number;
  type: StatusEffectType;
  element: ElementId;
  sourceId: string;
  spellId?: string;
  executionId?: number;
  remainingSeconds: number;
  durationSeconds: number;
  magnitude: number;
  tickIntervalSeconds: number;
  tickAccumulator: number;
  stacks: number;
}

export type TargetKind = 'player' | 'dummy' | 'npc' | 'monster';

export interface TargetEntity {
  id: string;
  name: string;
  kind: TargetKind;
  position: Vec3Mutable;
  homePosition: Vec3Mutable;
  velocity: Vec3Mutable;
  radius: number;
  height: number;
  maxHealth: number;
  health: number;
  shield: number;
  alive: boolean;
  statusEffects: StatusEffectInstance[];
  hitFlashTimer: number;
  lastDamageText: string;
  lastDamageIsHeal: boolean;
  lastDamageTimer: number;
}

export type MagicEventPayload =
  | { kind: 'cast'; spell: SpellDefinition; origin: Vec3Mutable; direction: Vec3Mutable; powerMultiplier: number }
  | { kind: 'cast_denied'; spellId: string; reason: 'invalid' | 'mana' | 'cooldown' | 'not_found' }
  | { kind: 'impact'; element: ElementId; position: Vec3Mutable; radius: number; isExplosion: boolean }
  | { kind: 'damage'; data: DamageData; position: Vec3Mutable }
  | { kind: 'status_applied'; targetId: string; type: StatusEffectType; element: ElementId; spellId?: string; executionId?: number; amount?: number }
  | { kind: 'targets_reset' };

// --- Preserved Phase 1 Compatibility Aliases ---
export type SpellElement = 'ember' | 'frost' | 'gale' | 'volt' | 'terra' | 'aether';
export type SpellDeliveryForm = 'bolt' | 'beam' | 'wave' | 'sigil' | 'orb' | 'nova';

export interface SpellComponentRef {
  componentId: string;
  slot: 'form' | 'element' | 'modifier';
  weight: number;
}

export interface SpellBlueprint {
  id: string;
  name: string;
  authorPlayerId: string;
  delivery: SpellDeliveryForm;
  primaryElement: SpellElement;
  components: SpellComponentRef[];
  manaCost: number;
  cooldownSeconds: number;
  castWindupSeconds: number;
  version: number;
}
