import type { DefeatAttribution } from '../combat/DamageAttribution';
import type {
  CombatDamageElement,
  DamageCategory,
  DefenseProfile,
  WorldPoint,
} from '../combat/DamageTypes';
import type { ElementId, StatusEffectType } from '../magic/types';
import type { ArenaCollider } from '../world/colliders';

export type BossId = 'ember_tyrant' | 'abyssal_archon' | 'void_colossus';

export type BossState =
  | 'inactive'
  | 'intro'
  | 'idle'
  | 'chase'
  | 'attack'
  | 'cast'
  | 'reposition'
  | 'transitioning'
  | 'staggered'
  | 'enraged'
  | 'defeated'
  | 'dead';

export type BossAttackPhase =
  | 'none'
  | 'preparation'
  | 'telegraph'
  | 'active'
  | 'recovery'
  | 'cooldown';

export type BossAttackKind =
  | 'melee'
  | 'projectile_volley'
  | 'homing_projectile'
  | 'beam'
  | 'area_zone'
  | 'expanding_wave';

export type EncounterStage = 'idle' | 'intro' | 'active' | 'victory';

export interface BossStatusPayload {
  type: StatusEffectType;
  element: ElementId;
  magnitude: number;
  durationSeconds: number;
  tickIntervalSeconds: number;
}

export interface BossAttackDefinition {
  id: string;
  label: string;
  kind: BossAttackKind;
  element: CombatDamageElement;
  category: DamageCategory;
  damage: number;
  range: number;
  minRange: number;
  radius: number;
  projectileCount: number;
  projectileSpeed: number;
  spreadAngleRad: number;
  coneHalfAngleRad: number;
  /** Number of ground danger zones spawned for area_zone attacks */
  zoneCount: number;
  /** Duration of persistent lingering hazard after area_zone impact */
  hazardDurationSeconds: number;
  /** Wave expansion speed in m/s for expanding_wave */
  waveSpeed: number;
  /** Wave thickness in meters */
  waveThickness: number;
  /** Beam length for beam attacks */
  beamLength: number;
  /** Beam half-width in meters */
  beamHalfWidth: number;
  /** Homing turn rate in rad/sec for homing_projectile */
  homingTurnRate: number;
  preparationSeconds: number;
  telegraphSeconds: number;
  activeSeconds: number;
  recoverySeconds: number;
  cooldownSeconds: number;
  interruptible: boolean;
  /** Phases in which this attack is eligible (1-based) */
  phases: readonly number[];
  /** Optional boss mechanic flag: exposing core right after slam finishes */
  exposesCoreAfter?: boolean;
  /** Optional boss mechanic flag: triggers shield pulse on activation */
  grantsShieldAmount?: number;
  statusEffect?: BossStatusPayload;
}

export interface BossPhaseDefinition {
  phase: number;
  label: string;
  /** Boss transitions INTO this phase when HP fraction <= threshold (1.0 for Phase 1) */
  enterHealthFraction: number;
  /** Optional explicit max duration before time-based escalation (0 = disabled) */
  maxDurationSeconds: number;
  isEnraged: boolean;
  transitionDurationSeconds: number;
  transitionInvulnerable: boolean;
  /** Armor override while in this phase */
  armor: number;
  /** Global cooldown multiplier (e.g. 0.72 in enraged phase) */
  cooldownMultiplier: number;
  /** Move speed multiplier relative to base speed */
  moveSpeedMultiplier: number;
  /** Attack damage multiplier relative to base damage */
  damageMultiplier: number;
  /** Optional shockwave pulse pushed outward when transition completes */
  transitionBurstDamage: number;
  transitionBurstRadius: number;
  transitionBurstElement: CombatDamageElement;
}

export interface BossSignatureMechanicConfig {
  kind: 'elemental_meltdown' | 'astral_barrier' | 'core_exposure';
  label: string;
  description: string;
  /** Elements that counter this mechanic strongly */
  counterElements: readonly CombatDamageElement[];
  /** Threshold to trigger stagger/vulnerability (e.g. chill hits for Ember Tyrant) */
  triggerThreshold: number;
  /** Bonus vulnerability multiplier when exposed/staggered (e.g. 1.45 = +45% dmg) */
  vulnerabilityMultiplier: number;
  /** Duration of stagger/exposure window in seconds */
  windowDurationSeconds: number;
  /** Shield amount granted by barrier/bastion abilities */
  shieldAmount: number;
  shieldDurationSeconds: number;
  shieldCooldownSeconds: number;
  /** Optional armor multiplier while core is exposed (e.g. 0.35) */
  exposedArmorMultiplier: number;
}

export interface BossArenaConfig {
  id: string;
  name: string;
  radius: number;
  playerSpawn: WorldPoint;
  playerYaw: number;
  bossSpawn: WorldPoint;
  bossYaw: number;
  floorHex: number;
  trimHex: number;
  accentHex: number;
  fogHex: number;
  fogDensity: number;
  skyTopHex: number;
  skyMidHex: number;
  skyHorizonHex: number;
  colliders: readonly ArenaCollider[];
}

export interface BossConfig {
  id: BossId;
  name: string;
  title: string;
  maxHealth: number;
  radius: number;
  height: number;
  baseSpeed: number;
  turnSpeedRadPerSec: number;
  preferredMinRange: number;
  preferredMaxRange: number;
  baseArmor: number;
  baseDamageReduction: number;
  resistances: Partial<Record<CombatDamageElement, number>>;
  maxShieldCapacity: number;
  introDurationSeconds: number;
  phases: readonly BossPhaseDefinition[];
  attacks: readonly BossAttackDefinition[];
  mechanic: BossSignatureMechanicConfig;
  arena: BossArenaConfig;
  accentHex: number;
  bodyHex: number;
  secondaryHex: number;
  coreHex: number;
  reward: {
    points: number;
    title: string;
    lootTags: readonly string[];
  };
}

export interface BossProjectileState {
  active: boolean;
  id: number;
  bossId: BossId;
  attackId: string;
  element: CombatDamageElement;
  position: WorldPoint;
  velocity: WorldPoint;
  speed: number;
  radius: number;
  damage: number;
  homingTurnRate: number;
  ageSeconds: number;
  maxLifetimeSeconds: number;
  statusEffect?: BossStatusPayload;
}

export interface BossTelegraphState {
  id: number;
  bossId: BossId;
  attackId: string;
  kind: 'zone' | 'hazard' | 'wave' | 'beam';
  element: CombatDamageElement;
  origin: WorldPoint;
  /** Direction vector for beam attacks */
  direction: WorldPoint;
  currentRadius: number;
  maxRadius: number;
  waveSpeed: number;
  waveThickness: number;
  beamLength: number;
  beamHalfWidth: number;
  elapsedSeconds: number;
  telegraphSeconds: number;
  activeSeconds: number;
  hazardDurationSeconds: number;
  damage: number;
  tickAccumulator: number;
  tickIntervalSeconds: number;
  triggeredImpact: boolean;
  hitPlayerWave: boolean;
  statusEffect?: BossStatusPayload;
}

export interface BossRewardEvent {
  rewardId: string;
  bossId: BossId;
  bossName: string;
  title: string;
  points: number;
  lootTags: readonly string[];
  timestampMs: number;
  /** Verified damage attribution for the defeat. */
  attribution?: DefeatAttribution;
}

export interface BossHudSnapshot {
  active: boolean;
  encounterStage: EncounterStage;
  bossId: BossId | null;
  name: string;
  title: string;
  arenaName: string;
  state: BossState;
  phase: number;
  totalPhases: number;
  phaseLabel: string;
  health: number;
  maxHealth: number;
  healthFraction: number;
  shield: number;
  maxShield: number;
  armor: number;
  isEnraged: boolean;
  isInvulnerable: boolean;
  isTransitioning: boolean;
  isStaggered: boolean;
  coreExposed: boolean;
  activeAttackLabel: string;
  attackPhase: BossAttackPhase;
  mechanicLabel: string;
  mechanicProgress: number; // 0..1 counterplay meter
  mechanicStatusText: string;
  distanceToPlayer: number;
  hasLineOfSight: boolean;
  defeatedCount: number;
  totalBossScore: number;
}

export interface BossDamageInput {
  rawAmount: number;
  element: CombatDamageElement;
  category: DamageCategory;
  sourceId: string;
  spellId?: string;
  executionId?: number;
  isPeriodic?: boolean;
  ignoreArmor?: boolean;
  ignoreShield?: boolean;
  timestampMs?: number;
}

export interface BossDamageResult {
  applied: boolean;
  blockedByInvulnerability: boolean;
  finalAmount: number;
  shieldAbsorbed: number;
  healthLost: number;
  wasResisted: boolean;
  wasVulnerable: boolean;
  brokeShield: boolean;
  triggeredStagger: boolean;
  triggeredDeath: boolean;
  remainingHealth: number;
  remainingShield: number;
}

export interface BossEvent {
  type:
    | 'encounter_started'
    | 'boss_activated'
    | 'boss_damaged'
    | 'boss_shield_activated'
    | 'boss_shield_broken'
    | 'boss_core_exposed'
    | 'boss_staggered'
    | 'boss_phase_transition_started'
    | 'boss_phase_changed'
    | 'boss_enraged'
    | 'boss_attack_started'
    | 'boss_attack_hit'
    | 'boss_defeated'
    | 'reward_granted'
    | 'encounter_victory'
    | 'encounter_reset';
  bossId?: BossId;
  phase?: number;
  element?: CombatDamageElement;
  amount?: number;
  label?: string;
  reward?: BossRewardEvent;
}

export type BossDefenseSnapshot = DefenseProfile;
