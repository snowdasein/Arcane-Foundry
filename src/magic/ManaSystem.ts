/**
 * Centralized mana resource pool with configurable maximum and regeneration rate.
 */
export class ManaSystem {
  public maxMana: number;
  private currentMana: number;
  public regenPerSecond: number;

  constructor(maxMana = 100, regenPerSecond = 11) {
    this.maxMana = Math.max(1, maxMana);
    this.currentMana = this.maxMana;
    this.regenPerSecond = Math.max(0, regenPerSecond);
  }

  setMaxMana(nextMax: number, preserveFraction = false): void {
    if (!Number.isFinite(nextMax) || nextMax <= 0) return;
    const prevFrac = this.maxMana > 0 ? this.currentMana / this.maxMana : 1;
    this.maxMana = Math.max(1, Math.round(nextMax));
    if (preserveFraction) {
      this.currentMana = Math.max(0, Math.min(this.maxMana, this.maxMana * prevFrac));
    } else {
      this.currentMana = Math.min(this.currentMana, this.maxMana);
    }
  }

  setRegen(nextRegen: number): void {
    if (!Number.isFinite(nextRegen) || nextRegen < 0) return;
    this.regenPerSecond = nextRegen;
  }

  getCurrent(): number {
    return this.currentMana;
  }

  getFraction(): number {
    return this.currentMana / this.maxMana;
  }

  canAfford(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    return this.currentMana + 1e-6 >= amount;
  }

  consume(amount: number): boolean {
    if (!this.canAfford(amount)) return false;
    this.currentMana = Math.max(0, this.currentMana - amount);
    return true;
  }

  restore(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.currentMana = Math.min(this.maxMana, this.currentMana + amount);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.currentMana < this.maxMana) {
      this.currentMana = Math.min(this.maxMana, this.currentMana + this.regenPerSecond * dt);
    }
  }

  reset(): void {
    this.currentMana = this.maxMana;
  }
}
