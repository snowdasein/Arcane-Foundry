import type { CombatDamageElement } from '../combat/DamageTypes';
import type { ShieldSystem } from '../combat/ShieldSystem';
import type { BossConfig } from './BossTypes';

/**
 * Implements each boss's signature counterplay mechanic:
 * - Ember Tyrant: Water/Ice hits build Quench meter -> shatters molten plating + stagger vulnerability
 * - Abyssal Archon: Rotating Astral Barrier -> breaking barrier staggers + opens vulnerability window
 * - Void Colossus: Heavy Bastion Ward + Core Exposure after slams / shield break
 */
export class BossAbilitySystem {
  private readonly config: BossConfig;
  private counterMeter = 0;
  private exposureRemaining = 0;
  private shieldCooldownRemaining = 2.0;

  constructor(config: BossConfig) {
    this.config = config;
  }

  getCounterProgress(): number {
    if (this.config.mechanic.kind === 'elemental_meltdown') {
      return Math.max(0, Math.min(1, this.counterMeter / Math.max(1, this.config.mechanic.triggerThreshold)));
    }
    if (this.exposureRemaining > 0) {
      return Math.max(0, Math.min(1, this.exposureRemaining / Math.max(0.1, this.config.mechanic.windowDurationSeconds)));
    }
    return 0;
  }

  isCoreExposed(): boolean {
    return this.exposureRemaining > 0;
  }

  getVulnerabilityMultiplier(): number {
    return this.exposureRemaining > 0 ? this.config.mechanic.vulnerabilityMultiplier : 1.0;
  }

  getStatusText(currentShield: number): string {
    if (this.exposureRemaining > 0) {
      return this.config.mechanic.kind === 'elemental_meltdown'
        ? `QUENCHED ${this.exposureRemaining.toFixed(1)}s`
        : this.config.mechanic.kind === 'astral_barrier'
          ? `EXPOSED ${this.exposureRemaining.toFixed(1)}s`
          : `CORE OPEN ${this.exposureRemaining.toFixed(1)}s`;
    }
    if (this.config.mechanic.kind === 'elemental_meltdown') {
      return `Quench ${Math.round(this.getCounterProgress() * 100)}% (Water/Ice)`;
    }
    if (currentShield > 0) {
      return this.config.mechanic.kind === 'astral_barrier'
        ? `Barrier ${Math.round(currentShield)} (Light/Wind)`
        : `Ward ${Math.round(currentShield)} (Light/Fire)`;
    }
    return this.config.mechanic.kind === 'core_exposure'
      ? 'Watch for Slam Opening'
      : 'Shield Recharging';
  }

  /**
   * Registers an elemental hit against the boss's signature counterplay mechanic.
   * Returns true if the hit triggered a stagger/vulnerability window.
   */
  onIncomingElementHit(element: CombatDamageElement, finalDamage: number): boolean {
    const mech = this.config.mechanic;
    if (mech.kind === 'elemental_meltdown' && mech.counterElements.includes(element)) {
      this.counterMeter += Math.max(12, finalDamage * 1.15);
      if (this.counterMeter >= mech.triggerThreshold) {
        this.counterMeter = 0;
        this.exposureRemaining = mech.windowDurationSeconds;
        return true;
      }
    }
    return false;
  }

  /**
   * Opens vulnerability window after shattering Astral Barrier or Void Ward.
   */
  onShieldBroken(): boolean {
    const mech = this.config.mechanic;
    if (mech.kind === 'astral_barrier' || mech.kind === 'core_exposure') {
      this.exposureRemaining = mech.windowDurationSeconds;
      this.shieldCooldownRemaining = Math.max(mech.shieldCooldownSeconds, mech.windowDurationSeconds + 4.5);
      return true;
    }
    return false;
  }

  /**
   * Opens Void Colossus chest core right after major ground slam attacks.
   */
  triggerCoreExposure(): void {
    this.exposureRemaining = Math.max(this.exposureRemaining, this.config.mechanic.windowDurationSeconds);
  }

  update(
    dt: number,
    inCombat: boolean,
    shields: ShieldSystem,
    currentPhase: number,
    isTransitioning: boolean,
  ): { shieldActivated: boolean; exposureEnded: boolean } {
    let shieldActivated = false;
    let exposureEnded = false;
    if (!Number.isFinite(dt) || dt <= 0) return { shieldActivated, exposureEnded };

    if (this.exposureRemaining > 0) {
      this.exposureRemaining = Math.max(0, this.exposureRemaining - dt);
      if (this.exposureRemaining <= 0) {
        exposureEnded = true;
      }
    }

    // Slow quench decay when player stops applying counter-elements
    if (this.config.mechanic.kind === 'elemental_meltdown' && this.counterMeter > 0 && this.exposureRemaining <= 0) {
      this.counterMeter = Math.max(0, this.counterMeter - dt * 2.5);
    }

    // Manage boss shield rotations (Astral Barrier in P2+, Void Bastion Ward in P1+)
    const mech = this.config.mechanic;
    const minPhaseForShield = mech.kind === 'astral_barrier' ? 2 : 1;
    if (
      inCombat &&
      !isTransitioning &&
      mech.shieldAmount > 0 &&
      currentPhase >= minPhaseForShield &&
      this.exposureRemaining <= 0 &&
      shields.getTotal() <= 0
    ) {
      this.shieldCooldownRemaining -= dt;
      if (this.shieldCooldownRemaining <= 0) {
        const granted = shields.grant({
          amount: mech.shieldAmount,
          durationSeconds: mech.shieldDurationSeconds,
          sourceId: `${this.config.id}_ward`,
          label: mech.label,
          element: this.config.id === 'abyssal_archon' ? 'arcane' : 'darkness',
        });
        if (granted) {
          this.shieldCooldownRemaining =
            currentPhase >= 3 ? mech.shieldCooldownSeconds * 0.85 : mech.shieldCooldownSeconds;
          shieldActivated = true;
        }
      }
    }

    return { shieldActivated, exposureEnded };
  }

  reset(): void {
    this.counterMeter = 0;
    this.exposureRemaining = 0;
    this.shieldCooldownRemaining = 2.0;
  }
}
