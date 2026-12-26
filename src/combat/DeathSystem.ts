import type { CombatDamageElement } from './DamageTypes';

export interface DeathRecord {
  cause: string;
  element: CombatDamageElement;
  sourceId: string;
  timestampMs: number;
  deathCount: number;
}

/**
 * Single-entry death lifecycle guard preventing duplicate death transitions
 * when multiple hits/DoTs land in the same frame.
 */
export class DeathSystem {
  private dead = false;
  private deathCount = 0;
  private lastRecord: DeathRecord | null = null;

  isDead(): boolean {
    return this.dead;
  }

  getDeathCount(): number {
    return this.deathCount;
  }

  getLastDeath(): DeathRecord | null {
    return this.lastRecord ? { ...this.lastRecord } : null;
  }

  getLastCause(): string {
    return this.lastRecord?.cause ?? '';
  }

  /**
   * Marks the entity dead exactly once per life.
   * Returns a DeathRecord on the transition, or null if already dead.
   */
  triggerDeath(
    cause: string,
    element: CombatDamageElement,
    sourceId: string,
    timestampMs: number = Date.now(),
  ): DeathRecord | null {
    if (this.dead) {
      return null;
    }
    this.dead = true;
    this.deathCount += 1;
    this.lastRecord = {
      cause: cause || 'Overwhelming Damage',
      element,
      sourceId,
      timestampMs,
      deathCount: this.deathCount,
    };
    return { ...this.lastRecord };
  }

  /**
   * Clears active dead state upon respawn while preserving cumulative deathCount.
   */
  clearOnRespawn(): void {
    this.dead = false;
  }

  resetAll(): void {
    this.dead = false;
    this.deathCount = 0;
    this.lastRecord = null;
  }
}
