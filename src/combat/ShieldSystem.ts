import { clamp } from '../utils/math';
import {
  COMBAT_LIMITS,
  type ShieldGrantOptions,
  type ShieldInstance,
} from './DamageTypes';

export interface ShieldAbsorbBreakdown {
  element: ShieldInstance['element'];
  amount: number;
  sourceId: string;
}

export interface ShieldAbsorbResult {
  absorbed: number;
  unabsorbed: number;
  brokenShields: ShieldInstance[];
  breakdown: ShieldAbsorbBreakdown[];
}

/**
 * Manages stacked defensive shields with deterministic absorption order
 * (highest priority first, then shortest remaining duration, then FIFO id),
 * total capacity clamping, optional regeneration, and strict expiration cleanup.
 */
export class ShieldSystem {
  private readonly maxCapacity: number;
  private shields: ShieldInstance[] = [];
  private nextId = 1;

  constructor(maxCapacity: number = COMBAT_LIMITS.MAX_SHIELD_CAPACITY) {
    this.maxCapacity = Number.isFinite(maxCapacity)
      ? Math.max(0, Math.round(maxCapacity))
      : COMBAT_LIMITS.MAX_SHIELD_CAPACITY;
  }

  getMaxCapacity(): number {
    return this.maxCapacity;
  }

  getTotal(): number {
    let total = 0;
    for (let i = 0; i < this.shields.length; i++) {
      const s = this.shields[i];
      if (s.remainingSeconds > 0 && s.remaining > 0) {
        total += s.remaining;
      }
    }
    return Math.round(total);
  }

  getActiveShields(): readonly ShieldInstance[] {
    return this.shields.map((s) => ({ ...s }));
  }

  getCount(): number {
    return this.shields.length;
  }

  private sortDeterministic(): void {
    this.shields.sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      if (a.remainingSeconds !== b.remainingSeconds) return a.remainingSeconds - b.remainingSeconds;
      return a.id - b.id;
    });
  }

  grant(options: ShieldGrantOptions): ShieldInstance | null {
    if (!Number.isFinite(options.amount) || options.amount <= 0) return null;
    if (!Number.isFinite(options.durationSeconds) || options.durationSeconds <= 0) return null;

    this.purgeExpired();

    const currentTotal = this.getTotal();
    const headroom = Math.max(0, this.maxCapacity - currentTotal);
    const amount = Math.round(Math.min(options.amount, headroom));
    if (amount <= 0) return null;

    const instance: ShieldInstance = {
      id: this.nextId++,
      sourceId: options.sourceId ?? 'shield',
      label: options.label ?? 'Arcane Ward',
      element: options.element ?? 'arcane',
      capacity: amount,
      remaining: amount,
      durationSeconds: options.durationSeconds,
      remainingSeconds: options.durationSeconds,
      regenPerSecond: Number.isFinite(options.regenPerSecond)
        ? Math.max(0, options.regenPerSecond as number)
        : 0,
      priority: Number.isFinite(options.priority) ? (options.priority as number) : 0,
    };

    this.shields.push(instance);
    this.sortDeterministic();
    return { ...instance };
  }

  /**
   * Purges expired or depleted shield instances and returns them for event emission.
   */
  purgeExpired(): ShieldInstance[] {
    const expired: ShieldInstance[] = [];
    for (let i = this.shields.length - 1; i >= 0; i--) {
      const s = this.shields[i];
      if (s.remainingSeconds <= 0 || s.remaining <= 0) {
        expired.push({ ...s });
        this.shields.splice(i, 1);
      }
    }
    return expired;
  }

  /**
   * Absorbs incoming damage across active shields in deterministic order.
   * Expired shields are purged FIRST so they never absorb damage.
   */
  absorb(damageAmount: number): ShieldAbsorbResult {
    this.purgeExpired();

    const safeDamage = Number.isFinite(damageAmount) ? Math.max(0, Math.round(damageAmount)) : 0;
    if (safeDamage <= 0 || this.shields.length === 0) {
      return { absorbed: 0, unabsorbed: safeDamage, brokenShields: [], breakdown: [] };
    }

    this.sortDeterministic();

    let remainingDamage = safeDamage;
    let totalAbsorbed = 0;
    const brokenShields: ShieldInstance[] = [];
    const breakdown: ShieldAbsorbBreakdown[] = [];

    for (let i = 0; i < this.shields.length && remainingDamage > 0; i++) {
      const s = this.shields[i];
      if (s.remainingSeconds <= 0 || s.remaining <= 0) continue;
      const taken = Math.min(s.remaining, remainingDamage);
      s.remaining = Math.max(0, s.remaining - taken);
      remainingDamage -= taken;
      totalAbsorbed += taken;
      if (taken > 0) {
        breakdown.push({ element: s.element, amount: taken, sourceId: s.sourceId });
      }
      if (s.remaining <= 0) {
        brokenShields.push({ ...s });
      }
    }

    if (brokenShields.length > 0) {
      this.shields = this.shields.filter((s) => s.remaining > 0 && s.remainingSeconds > 0);
    }

    return {
      absorbed: totalAbsorbed,
      unabsorbed: remainingDamage,
      brokenShields,
      breakdown,
    };
  }

  /**
   * Advances shield expiration timers and optional per-shield regeneration.
   */
  update(dt: number): ShieldInstance[] {
    if (!Number.isFinite(dt) || dt <= 0) return [];
    const expired: ShieldInstance[] = [];
    for (let i = this.shields.length - 1; i >= 0; i--) {
      const s = this.shields[i];
      s.remainingSeconds = Math.max(0, s.remainingSeconds - dt);
      if (s.remainingSeconds <= 0 || s.remaining <= 0) {
        expired.push({ ...s });
        this.shields.splice(i, 1);
      } else if (s.regenPerSecond > 0 && s.remaining < s.capacity) {
        s.remaining = clamp(s.remaining + s.regenPerSecond * dt, 0, s.capacity);
      }
    }
    return expired;
  }

  clear(): void {
    this.shields.length = 0;
  }
}
