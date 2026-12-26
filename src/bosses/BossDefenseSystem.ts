import type { CombatDamageElement, DefenseProfile } from '../combat/DamageTypes';

function clampFinite(val: number, min: number, max: number, fallback = 0): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

/**
 * Produces Phase 6 DefenseProfile snapshots for a boss, cleanly supporting:
 * - phase-specific armor overrides
 * - core-exposure / stagger armor reduction
 * - explicit temporary transition invulnerability (never permanent)
 */
export class BossDefenseSystem {
  private baseArmor: number;
  private damageReduction: number;
  private resistances: Partial<Record<CombatDamageElement, number>>;
  private invulnerable = false;
  private coreExposed = false;
  private exposedArmorMultiplier = 0.3;

  constructor(options: {
    armor: number;
    damageReduction: number;
    resistances: Partial<Record<CombatDamageElement, number>>;
    exposedArmorMultiplier?: number;
  }) {
    this.baseArmor = clampFinite(options.armor, 0, 200, 20);
    this.damageReduction = clampFinite(options.damageReduction, 0, 0.75, 0);
    this.resistances = { ...options.resistances };
    this.exposedArmorMultiplier = clampFinite(options.exposedArmorMultiplier ?? 0.3, 0.1, 1.0, 0.3);
  }

  setArmor(armor: number): void {
    this.baseArmor = clampFinite(armor, 0, 200, this.baseArmor);
  }

  setInvulnerable(active: boolean): void {
    this.invulnerable = active;
  }

  isInvulnerable(): boolean {
    return this.invulnerable;
  }

  setCoreExposed(exposed: boolean): void {
    this.coreExposed = exposed;
  }

  isCoreExposed(): boolean {
    return this.coreExposed;
  }

  getEffectiveArmor(): number {
    return this.coreExposed ? this.baseArmor * this.exposedArmorMultiplier : this.baseArmor;
  }

  getProfile(): DefenseProfile {
    return {
      armor: this.getEffectiveArmor(),
      damageReduction: this.damageReduction,
      flatReduction: 0,
      resistances: this.resistances,
      immunitySeconds: this.invulnerable ? 1 : 0,
    };
  }
}
