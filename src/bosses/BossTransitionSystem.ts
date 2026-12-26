import type { BossPhaseDefinition } from './BossTypes';

/**
 * Manages timed boss phase-transition windows and explicit temporary invulnerability.
 * Prevents duplicate transitions and never grants permanent invulnerability.
 */
export class BossTransitionSystem {
  private active = false;
  private targetPhase: BossPhaseDefinition | null = null;
  private remainingSeconds = 0;
  private totalDurationSeconds = 0;

  isActive(): boolean {
    return this.active;
  }

  isInvulnerable(): boolean {
    return this.active && Boolean(this.targetPhase?.transitionInvulnerable);
  }

  getProgress(): number {
    if (!this.active || this.totalDurationSeconds <= 0) return 0;
    return Math.max(0, Math.min(1, 1 - this.remainingSeconds / this.totalDurationSeconds));
  }

  getTargetPhase(): BossPhaseDefinition | null {
    return this.targetPhase;
  }

  begin(phase: BossPhaseDefinition): boolean {
    if (this.active) return false;
    const duration = Math.max(0.25, Math.min(3.5, Number.isFinite(phase.transitionDurationSeconds) ? phase.transitionDurationSeconds : 1.2));
    this.active = true;
    this.targetPhase = phase;
    this.totalDurationSeconds = duration;
    this.remainingSeconds = duration;
    return true;
  }

  update(dt: number): { completed: boolean; phase: BossPhaseDefinition | null } {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) {
      return { completed: false, phase: null };
    }
    this.remainingSeconds -= dt;
    if (this.remainingSeconds <= 0) {
      const donePhase = this.targetPhase;
      this.active = false;
      this.targetPhase = null;
      this.remainingSeconds = 0;
      this.totalDurationSeconds = 0;
      return { completed: true, phase: donePhase };
    }
    return { completed: false, phase: null };
  }

  reset(): void {
    this.active = false;
    this.targetPhase = null;
    this.remainingSeconds = 0;
    this.totalDurationSeconds = 0;
  }
}
