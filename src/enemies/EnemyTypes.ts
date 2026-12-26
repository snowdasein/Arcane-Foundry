import type { DefeatAttribution } from '../combat/DamageAttribution';
import type {
  CombatDamageElement,
  DamageCategory,
  DefenseProfile,
  ShieldInstance,
  WorldPoint,
} from '../combat/DamageTypes';
import type { ElementId, StatusEffectType } from '../magic/types';

export type EnemyArchetypeId = 'arcane_stalker' | 'elemental_arcanist' | 'void_warden';

export type EnemyState =
  | 'idle'
  | 'patrol'
  | 'investigate'
  | 'alert'
  | 'chase'
  | 'attack'
  | 'cast'
  | 'evade'
  | 'stunned'
  | 'frozen'
  | 'burning'
  | 'dead'
  | 'returning';

export type AttackPhase = 'none' | 'preparation' | 'telegraph' | 'active' | 'recovery' | 'cooldown';

export type EnemyAttackKind = 'melee' | 'projectile' | 'area';

export interface EnemyAttackDefinition {
  id: string;
  label: string;
  kind: EnemyAttackKind;
  element: CombatDamageElement;
  category: DamageCategory;
  damage: number;
  range: number;
  /** Splash radius for 'area', hit arc width factor for 'melee', collision radius for 'projectile' */
  radius: number;
  projectileSpeed: number;
  /** Horizontal cone half-angle in radians for melee hits */
  coneHalfAngleRad: number;
  preparationSeconds: number;
  telegraphSeconds: number;
  activeSeconds: number;
  recoverySeconds: number;
  cooldownSeconds: number;
  interruptible: boolean;
  /** Optional status effect applied on hit */
  statusEffect?: {
    type: StatusEffectType;
    element: ElementId;
    magnitude: number;
    durationSeconds: number;
    tickIntervalSeconds: number;
  };
  /** Optional knockback applied along hit direction */
  knockback?: number;
}

export interface EnemyPerceptionConfig {
  detectionRadius: number;
  loseTargetRadius: number;
  fieldOfViewRad: number;
  updateIntervalSeconds: number;
  memoryDurationSeconds: number;
  eyeHeight: number;
}

export interface EnemyMovementConfig {
  walkSpeed: number;
  chaseSpeed: number;
  retreatSpeed: number;
  strafeSpeed: number;
  acceleration: number;
  deceleration: number;
  turnSpeedRadPerSec: number;
  preferredMinRange: number;
  preferredMaxRange: number;
  patrolRadius: number;
}

export interface EnemyArchetypeConfig {
  id: EnemyArchetypeId;
  displayName: string;
  maxHealth: number;
  radius: number;
  height: number;
  armor: number;
  damageReduction: number;
  resistances: Partial<Record<CombatDamageElement, number>>;
  maxShieldCapacity: number;
  shieldAbility?: {
    amount: number;
    durationSeconds: number;
    cooldownSeconds: number;
  };
  perception: EnemyPerceptionConfig;
  movement: EnemyMovementConfig;
  attacks: readonly EnemyAttackDefinition[];
  rewardPoints: number;
  accentHex: number;
  bodyHex: number;
  secondaryHex: number;
}

export interface EnemyProjectileState {
  active: boolean;
  id: number;
  ownerEnemyId: string;
  attackId: string;
  element: CombatDamageElement;
  position: WorldPoint;
  velocity: WorldPoint;
  radius: number;
  damage: number;
  ageSeconds: number;
  maxLifetimeSeconds: number;
  statusEffect?: EnemyAttackDefinition['statusEffect'];
}

export interface EnemyAreaTelegraph {
  id: number;
  ownerEnemyId: string;
  attackId: string;
  element: CombatDamageElement;
  center: WorldPoint;
  radius: number;
  elapsedSeconds: number;
  telegraphSeconds: number;
  activeSeconds: number;
  damage: number;
  hitPlayer: boolean;
  statusEffect?: EnemyAttackDefinition['statusEffect'];
}

export interface EnemyRewardEvent {
  enemyId: string;
  archetypeId: EnemyArchetypeId;
  enemyName: string;
  points: number;
  position: WorldPoint;
  timestampMs: number;
  /** Monotonic per-spawn sequence number that does not reset on encounter resets. */
  spawnRunSequence?: number;
  /** Verified damage attribution for the defeat. */
  attribution?: DefeatAttribution;
}

export interface EnemyInspectionSnapshot {
  id: string;
  archetypeId: EnemyArchetypeId;
  name: string;
  state: EnemyState;
  attackPhase: AttackPhase;
  activeAttackLabel: string;
  health: number;
  maxHealth: number;
  shield: number;
  armor: number;
  hasLineOfSight: boolean;
  distanceToPlayer: number;
  activeStatuses: readonly StatusEffectType[];
  alive: boolean;
}

export interface EnemyManagerEvent {
  type:
    | 'enemy_spawned'
    | 'enemy_damaged'
    | 'enemy_shield_broken'
    | 'enemy_defeated'
    | 'enemy_attack_started'
    | 'enemy_attack_hit'
    | 'enemy_attack_interrupted'
    | 'encounter_started'
    | 'encounter_cleared'
    | 'reward_granted';
  enemyId?: string;
  archetypeId?: EnemyArchetypeId;
  element?: CombatDamageElement;
  amount?: number;
  reward?: EnemyRewardEvent;
  encounterName?: string;
  position?: WorldPoint;
}

export interface EnemyDefenseInit {
  armor: number;
  damageReduction: number;
  resistances: Partial<Record<CombatDamageElement, number>>;
}

export interface EnemyDamageInput {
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

export interface EnemyDamageResult {
  applied: boolean;
  finalAmount: number;
  shieldAbsorbed: number;
  healthLost: number;
  wasResisted: boolean;
  wasVulnerable: boolean;
  brokeShield: boolean;
  triggeredDeath: boolean;
  remainingHealth: number;
  remainingShield: number;
}

export interface EnemyShieldSummary {
  total: number;
  shields: readonly ShieldInstance[];
}

export interface EnemyTargetView {
  position: WorldPoint;
  velocity: WorldPoint;
  alive: boolean;
  radius: number;
  height: number;
}

export type EnemyDefenseSnapshot = DefenseProfile;
