import { clamp } from '../utils/math';

/**
 * Validated enemy health pool independent of player-only survival state.
 */
export class EnemyHealthSystem {
  private readonly maxHealth: number;
  private currentHealth: number;
  private alive = true;
  private hitFlashTimer = 0;

  constructor(maxHealth: number) {
    this.maxHealth = Number.isFinite(maxHealth) && maxHealth > 0 ? Math.max(1, Math.round(maxHealth)) : 100;
    this.currentHealth = this.maxHealth;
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

  getHitFlashTimer(): number {
    return this.hitFlashTimer;
  }

  applyLoss(amount: number): { lost: number; died: boolean } {
    if (!this.alive || !Number.isFinite(amount) || amount <= 0) {
      return { lost: 0, died: false };
    }
    const loss = Math.min(this.currentHealth, Math.max(1, Math.round(amount)));
    this.currentHealth = clamp(this.currentHealth - loss, 0, this.maxHealth);
    this.hitFlashTimer = 0.22;
    if (this.currentHealth <= 0) {
      this.currentHealth = 0;
      this.alive = false;
      return { lost: loss, died: true };
    }
    return { lost: loss, died: false };
  }

  applyHealing(amount: number): number {
    if (!this.alive || !Number.isFinite(amount) || amount <= 0) return 0;
    const missing = this.maxHealth - this.currentHealth;
    const heal = Math.min(missing, Math.round(amount));
    if (heal > 0) {
      this.currentHealth = clamp(this.currentHealth + heal, 0, this.maxHealth);
    }
    return heal;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
  }

  reset(): void {
    this.currentHealth = this.maxHealth;
    this.alive = true;
    this.hitFlashTimer = 0;
  }
}
