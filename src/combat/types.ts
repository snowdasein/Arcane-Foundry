/**
 * Phase 1 architectural contract for real-time combat preserved for compatibility,
 * plus Phase 6 modular combat system re-exports.
 */

export type DamageSchool = 'kinetic' | 'thermal' | 'cryo' | 'voltaic' | 'aether';

export interface CombatEntityStats {
  maxHealth: number;
  health: number;
  maxMana: number;
  mana: number;
  manaRegenPerSecond: number;
}

export interface RealTimeHitEvent {
  sourceEntityId: string;
  targetEntityId: string;
  school: DamageSchool;
  magnitude: number;
  impactWorldPos: [number, number, number];
  knockbackImpulse: [number, number, number];
  serverTimestampMs: number;
}

export * from './DamageTypes';
export * from './CombatEvents';
export * from './DamageCalculator';
export * from './PlayerDefenseSystem';
export * from './ShieldSystem';
export * from './PlayerHealthSystem';
export * from './DeathSystem';
export * from './RespawnSystem';
export * from './PlayerDamageSystem';
