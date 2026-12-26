import { calculateCombatDamage } from '../combat/DamageCalculator';
import type { ShieldGrantOptions } from '../combat/DamageTypes';
import { ShieldSystem } from '../combat/ShieldSystem';
import type { EnemyDefenseSystem } from './EnemyDefenseSystem';
import type { EnemyHealthSystem } from './EnemyHealthSystem';
import type { EnemyDamageInput, EnemyDamageResult } from './EnemyTypes';

/**
 * Reuses Phase 6's pure calculateCombatDamage and ShieldSystem for enemies
 * without duplicating damage math or referencing player-only state.
 */
export class EnemyDamageSystem {
  public readonly shields: ShieldSystem;
  private readonly health: EnemyHealthSystem;
  private readonly defense: EnemyDefenseSystem;

  constructor(
    health: EnemyHealthSystem,
    defense: EnemyDefenseSystem,
    maxShieldCapacity: number,
  ) {
    this.health = health;
    this.defense = defense;
    this.shields = new ShieldSystem(maxShieldCapacity);
  }

  applyDamage(input: EnemyDamageInput): EnemyDamageResult {
    const breakdown = calculateCombatDamage(
      {
        rawAmount: input.rawAmount,
        element: input.element,
        category: input.category,
        sourceId: input.sourceId,
        ignoreArmor: input.ignoreArmor,
        ignoreShield: input.ignoreShield,
        timestampMs: input.timestampMs,
      },
      this.defense.getProfile(),
      { isDead: !this.health.isAlive() },
    );

    if (
      breakdown.invalidInput ||
      breakdown.blockedByDeath ||
      breakdown.blockedByImmunity ||
      breakdown.finalAmount <= 0
    ) {
      return {
        applied: false,
        finalAmount: 0,
        shieldAbsorbed: 0,
        healthLost: 0,
        wasResisted: breakdown.wasResisted,
        wasVulnerable: breakdown.wasVulnerable,
        brokeShield: false,
        triggeredDeath: false,
        remainingHealth: this.health.getCurrent(),
        remainingShield: this.shields.getTotal(),
      };
    }

    let remaining = breakdown.finalAmount;
    let shieldAbsorbed = 0;
    let brokeShield = false;

    if (!input.ignoreShield && this.shields.getTotal() > 0) {
      const abs = this.shields.absorb(remaining);
      shieldAbsorbed = abs.absorbed;
      remaining = abs.unabsorbed;
      brokeShield = abs.brokenShields.length > 0;
    }

    const loss = remaining > 0 ? this.health.applyLoss(remaining) : { lost: 0, died: false };
    if (loss.died) {
      this.shields.clear();
      this.defense.clearImmunity();
    }

    return {
      applied: true,
      finalAmount: breakdown.finalAmount,
      shieldAbsorbed,
      healthLost: loss.lost,
      wasResisted: breakdown.wasResisted,
      wasVulnerable: breakdown.wasVulnerable,
      brokeShield,
      triggeredDeath: loss.died,
      remainingHealth: this.health.getCurrent(),
      remainingShield: this.shields.getTotal(),
    };
  }

  grantShield(options: ShieldGrantOptions): boolean {
    if (!this.health.isAlive()) return false;
    return this.shields.grant(options) !== null;
  }

  update(dt: number): void {
    this.defense.update(dt);
    this.shields.update(dt);
  }

  reset(): void {
    this.shields.clear();
  }
}
