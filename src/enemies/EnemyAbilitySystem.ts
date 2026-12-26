import type { EnemyDamageSystem } from './EnemyDamageSystem';
import type { EnemyArchetypeConfig } from './EnemyTypes';

/**
 * Manages defensive archetype abilities (e.g., Void Warden's rotating ward shield).
 */
export class EnemyAbilitySystem {
  private readonly shieldConfig: EnemyArchetypeConfig['shieldAbility'];
  private shieldCooldown = 0;

  constructor(config: EnemyArchetypeConfig) {
    this.shieldConfig = config.shieldAbility;
    this.shieldCooldown = 0;
  }

  update(dt: number, inCombat: boolean, damageSystem: EnemyDamageSystem, healthFraction: number): boolean {
    if (!this.shieldConfig || !Number.isFinite(dt) || dt <= 0) return false;
    if (this.shieldCooldown > 0) {
      this.shieldCooldown = Math.max(0, this.shieldCooldown - dt);
    }
    if (
      inCombat &&
      this.shieldCooldown <= 0 &&
      damageSystem.shields.getTotal() <= 0 &&
      healthFraction <= 0.92
    ) {
      const granted = damageSystem.grantShield({
        amount: this.shieldConfig.amount,
        durationSeconds: this.shieldConfig.durationSeconds,
        sourceId: 'warden_ward',
        label: 'Void Ward',
        element: 'darkness',
      });
      if (granted) {
        this.shieldCooldown = this.shieldConfig.cooldownSeconds;
        return true;
      }
    }
    return false;
  }

  reset(): void {
    this.shieldCooldown = 0;
  }
}
