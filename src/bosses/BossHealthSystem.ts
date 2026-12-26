/**
 * Validated, NaN/Infinity-safe boss health pool with hit-flash tracking
 * and single-death guard.
 */
export class BossHealthSystem {
  private readonly maxHealth: number;
  private currentHealth: number;
  private hitFlashTimer = 0;
  private dead = false;

  constructor(maxHealth: number) {
    this.maxHealth = Number.isFinite(maxHealth) && maxHealth > 0 ? maxHealth : 600;
    this.currentHealth = this.maxHealth;
  }

  getMax(): number {
    return this.maxHealth;
  }

  getCurrent(): number {
    return this.currentHealth;
  }

  getFraction(): number {
    return this.maxHealth > 0 ? this.currentHealth / this.maxHealth : 0;
  }

  isAlive(): boolean {
    return !this.dead && this.currentHealth > 0;
  }

  getHitFlashTimer(): number {
    return this.hitFlashTimer;
  }

  applyLoss(amount: number): { lost: number; died: boolean } {
    if (this.dead || !Number.isFinite(amount) || amount <= 0) {
      return { lost: 0, died: false };
    }
    const prev = this.currentHealth;
    this.currentHealth = Math.max(0, prev - amount);
    this.hitFlashTimer = 0.2;
    const lost = prev - this.currentHealth;
    if (this.currentHealth <= 0) {
      this.dead = true;
      return { lost, died: true };
    }
    return { lost, died: false };
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
  }

  reset(): void {
    this.currentHealth = this.maxHealth;
    this.hitFlashTimer = 0;
    this.dead = false;
  }
}
