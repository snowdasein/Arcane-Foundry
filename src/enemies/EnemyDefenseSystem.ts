import { COMBAT_LIMITS, type CombatDamageElement, type DefenseProfile } from '../combat/DamageTypes';
import { clamp } from '../utils/math';
import type { EnemyDefenseInit } from './EnemyTypes';

/**
 * Reusable enemy defense profile feeding directly into Phase 6's calculateCombatDamage.
 */
export class EnemyDefenseSystem {
  private armor: number;
  private damageReduction: number;
  private flatReduction = 0;
  private immunitySeconds = 0;
  private readonly resistances: Partial<Record<CombatDamageElement, number>> = {};

  constructor(init: EnemyDefenseInit) {
    this.armor = Number.isFinite(init.armor) ? clamp(init.armor, 0, COMBAT_LIMITS.MAX_ARMOR) : 0;
    this.damageReduction = Number.isFinite(init.damageReduction)
      ? clamp(init.damageReduction, 0, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION)
      : 0;
    for (const key of Object.keys(init.resistances) as CombatDamageElement[]) {
      const val = init.resistances[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        this.resistances[key] = clamp(val, COMBAT_LIMITS.MIN_RESISTANCE, COMBAT_LIMITS.MAX_RESISTANCE);
      }
    }
  }

  getArmor(): number {
    return this.armor;
  }

  getResistance(element: CombatDamageElement): number {
    return this.resistances[element] ?? 0;
  }

  grantImmunity(durationSeconds: number): void {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
    this.immunitySeconds = Math.max(this.immunitySeconds, durationSeconds);
  }

  clearImmunity(): void {
    this.immunitySeconds = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.immunitySeconds > 0) {
      this.immunitySeconds = Math.max(0, this.immunitySeconds - dt);
    }
  }

  getProfile(): DefenseProfile {
    return {
      armor: this.armor,
      damageReduction: this.damageReduction,
      flatReduction: this.flatReduction,
      resistances: { ...this.resistances },
      immunitySeconds: this.immunitySeconds,
    };
  }
}
