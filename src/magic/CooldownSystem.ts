/**
 * Centralized per-spell cooldown tracker preventing premature recasting.
 */
export class CooldownSystem {
  private readonly remaining = new Map<string, number>();
  private readonly durations = new Map<string, number>();

  start(spellId: string, durationSeconds: number): void {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      this.remaining.delete(spellId);
      this.durations.delete(spellId);
      return;
    }
    this.remaining.set(spellId, durationSeconds);
    this.durations.set(spellId, durationSeconds);
  }

  isReady(spellId: string): boolean {
    return (this.remaining.get(spellId) ?? 0) <= 0;
  }

  getRemaining(spellId: string): number {
    return Math.max(0, this.remaining.get(spellId) ?? 0);
  }

  getFraction(spellId: string): number {
    const rem = this.getRemaining(spellId);
    const dur = this.durations.get(spellId) ?? 0;
    if (rem <= 0 || dur <= 0) return 0;
    return Math.min(1, rem / dur);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const [id, time] of this.remaining.entries()) {
      const next = time - dt;
      if (next <= 0) {
        this.remaining.delete(id);
      } else {
        this.remaining.set(id, next);
      }
    }
  }

  clear(): void {
    this.remaining.clear();
    this.durations.clear();
  }
}
