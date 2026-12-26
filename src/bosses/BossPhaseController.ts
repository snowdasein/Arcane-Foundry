import type { BossPhaseDefinition } from './BossTypes';

/**
 * Deterministic multi-phase progression controller.
 * Guarantees each phase is entered at most once, sequentially, and blocks
 * simultaneous multi-phase jumps from overwriting transition logic.
 */
export class BossPhaseController {
  private readonly phases: readonly BossPhaseDefinition[];
  private currentIndex = 0;
  private phaseElapsedSeconds = 0;
  private readonly enteredPhases = new Set<number>();

  constructor(phases: readonly BossPhaseDefinition[]) {
    this.phases = [...phases].sort((a, b) => a.phase - b.phase);
    if (this.phases.length > 0) {
      this.enteredPhases.add(this.phases[0].phase);
    }
  }

  getTotalPhases(): number {
    return Math.max(1, this.phases.length);
  }

  getCurrentPhase(): BossPhaseDefinition {
    return this.phases[this.currentIndex] ?? this.phases[0];
  }

  getCurrentPhaseNumber(): number {
    return this.getCurrentPhase().phase;
  }

  hasEnteredPhase(phaseNumber: number): boolean {
    return this.enteredPhases.has(phaseNumber);
  }

  isEnraged(): boolean {
    return this.getCurrentPhase().isEnraged;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.phaseElapsedSeconds += dt;
  }

  /**
   * Returns the single next eligible phase transition (if health threshold or
   * optional time limit is crossed), or null if none should start right now.
   */
  checkPendingTransition(healthFraction: number, isAlreadyTransitioning: boolean): BossPhaseDefinition | null {
    if (isAlreadyTransitioning) return null;
    const nextIdx = this.currentIndex + 1;
    if (nextIdx >= this.phases.length) return null;

    const nextPhase = this.phases[nextIdx];
    if (this.enteredPhases.has(nextPhase.phase)) return null;

    const hitHpThreshold = healthFraction <= nextPhase.enterHealthFraction;
    const current = this.getCurrentPhase();
    const hitTimeThreshold =
      current.maxDurationSeconds > 0 && this.phaseElapsedSeconds >= current.maxDurationSeconds;

    if (hitHpThreshold || hitTimeThreshold) {
      return nextPhase;
    }
    return null;
  }

  commitTransition(targetPhaseNumber: number): boolean {
    if (this.enteredPhases.has(targetPhaseNumber)) return false;
    const idx = this.phases.findIndex((p) => p.phase === targetPhaseNumber);
    if (idx < 0 || idx <= this.currentIndex) return false;
    this.currentIndex = idx;
    this.phaseElapsedSeconds = 0;
    this.enteredPhases.add(targetPhaseNumber);
    return true;
  }

  reset(): void {
    this.currentIndex = 0;
    this.phaseElapsedSeconds = 0;
    this.enteredPhases.clear();
    if (this.phases.length > 0) {
      this.enteredPhases.add(this.phases[0].phase);
    }
  }
}
