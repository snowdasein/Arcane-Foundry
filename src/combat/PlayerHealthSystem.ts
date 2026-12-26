import { clamp } from '../utils/math';
import { COMBAT_LIMITS } from './DamageTypes';

export interface PlayerHealthConfig {
  maxHealth?: number;
  regenPerSecond?: number;
  regenDelaySeconds?: number;
  lowHealthThresholdFraction?: number;
}

/**
 * Pure health pool state machine with strict bounds clamping, dead-state guards,
 * configurable delayed regeneration, and NaN/negative input protection.
 */
export class PlayerHealthSystem {
  private maxHealth: number;
  private currentHealth: number;
  private regenPerSecond: number;
  private regenDelaySeconds: number;
  private lowHealthThresholdFraction: number;
  private timeSinceLastDamage = 999;
  private alive = true;

  constructor(config?: PlayerHealthConfig) {
    const rawMax = config?.maxHealth;
    this.maxHealth =
      typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
        ? Math.max(1, Math.round(rawMax))
        : COMBAT_LIMITS.DEFAULT_MAX_HEALTH;
    this.currentHealth = this.maxHealth;

    const rawRegen = config?.regenPerSecond;
    this.regenPerSecond =
      typeof rawRegen === 'number' && Number.isFinite(rawRegen) ? Math.max(0, rawRegen) : 0;

    const rawDelay = config?.regenDelaySeconds;
    this.regenDelaySeconds =
      typeof rawDelay === 'number' && Number.isFinite(rawDelay) ? Math.max(0, rawDelay) : 4;

    const rawThreshold = config?.lowHealthThresholdFraction;
    this.lowHealthThresholdFraction =
      typeof rawThreshold === 'number' && Number.isFinite(rawThreshold)
        ? clamp(rawThreshold, 0.05, 0.6)
        : 0.25;
  }

  getCurrent(): number {
    return this.currentHealth;
  }

  getMax(): number {
    return this.maxHealth;
  }

  getFraction(): number {
    return this.maxHealth > 0 ? this.currentHealth / this.maxHealth : 0;
  }

  isAlive(): boolean {
    return this.alive && this.currentHealth > 0;
  }

  isLowHealth(): boolean {
    return this.isAlive() && this.getFraction() <= this.lowHealthThresholdFraction;
  }

  setMaxHealth(nextMax: number, preserveFraction = false): void {
    if (!Number.isFinite(nextMax) || nextMax <= 0) return;
    const prevFrac = this.getFraction();
    this.maxHealth = Math.max(1, Math.round(nextMax));
    if (preserveFraction && this.alive) {
      this.currentHealth = Math.max(1, Math.round(this.maxHealth * prevFrac));
    } else {
      this.currentHealth = clamp(this.currentHealth, 0, this.maxHealth);
    }
  }

  setRegen(regenPerSecond: number, regenDelaySeconds?: number): void {
    if (Number.isFinite(regenPerSecond)) {
      this.regenPerSecond = Math.max(0, regenPerSecond);
    }
    if (regenDelaySeconds !== undefined && Number.isFinite(regenDelaySeconds)) {
      this.regenDelaySeconds = Math.max(0, regenDelaySeconds);
    }
  }

  /**
   * Reduces health by a validated non-negative amount. Returns actual HP lost
   * and whether this call dropped health to 0.
   */
  applyLoss(amount: number): { healthLost: number; reachedZero: boolean } {
    if (!this.alive || !Number.isFinite(amount) || amount <= 0) {
      return { healthLost: 0, reachedZero: false };
    }
    const loss = Math.min(this.currentHealth, Math.max(0, Math.round(amount)));
    if (loss <= 0) {
      return { healthLost: 0, reachedZero: false };
    }
    this.currentHealth = clamp(this.currentHealth - loss, 0, this.maxHealth);
    this.timeSinceLastDamage = 0;

    if (this.currentHealth <= 0) {
      this.currentHealth = 0;
      this.alive = false;
      return { healthLost: loss, reachedZero: true };
    }
    return { healthLost: loss, reachedZero: false };
  }

  /**
   * Heals living players clamped strictly to maxHealth. Dead players cannot be healed
   * through normal healing calls (use RespawnSystem / resetForRespawn instead).
   */
  applyHealing(amount: number): number {
    if (!this.alive || !Number.isFinite(amount) || amount <= 0) {
      return 0;
    }
    const missing = Math.max(0, this.maxHealth - this.currentHealth);
    const healed = Math.min(missing, Math.round(amount));
    if (healed > 0) {
      this.currentHealth = clamp(this.currentHealth + healed, 0, this.maxHealth);
    }
    return healed;
  }

  /**
   * Framerate-independent delayed health regeneration for living players.
   * Returns amount regenerated (integer delta if crossed).
   */
  update(dt: number): number {
    if (!this.alive || !Number.isFinite(dt) || dt <= 0) return 0;
    const prevElapsed = this.timeSinceLastDamage;
    this.timeSinceLastDamage += dt;
    if (
      this.regenPerSecond <= 0 ||
      this.timeSinceLastDamage < this.regenDelaySeconds ||
      this.currentHealth >= this.maxHealth
    ) {
      return 0;
    }
    const regenTime = Math.min(dt, this.timeSinceLastDamage - this.regenDelaySeconds);
    const actualRegenDt = prevElapsed >= this.regenDelaySeconds ? dt : regenTime;
    if (actualRegenDt <= 0) return 0;
    const before = Math.round(this.currentHealth);
    this.currentHealth = clamp(this.currentHealth + this.regenPerSecond * actualRegenDt, 0, this.maxHealth);
    return Math.max(0, Math.round(this.currentHealth) - before);
  }

  /**
   * Restores health pool cleanly on respawn or arena reset.
   */
  resetForRespawn(): void {
    this.currentHealth = this.maxHealth;
    this.alive = true;
    this.timeSinceLastDamage = 999;
  }
}
