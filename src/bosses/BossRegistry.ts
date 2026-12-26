import type { BossEntity } from './BossEntity';

/**
 * Enforces at most one active boss entity at a time in the boss encounter arena.
 */
export class BossRegistry {
  private activeBoss: BossEntity | null = null;

  register(boss: BossEntity): boolean {
    if (this.activeBoss && this.activeBoss.isAlive()) {
      return false;
    }
    this.activeBoss = boss;
    return true;
  }

  getActive(): BossEntity | null {
    return this.activeBoss;
  }

  getByTargetId(targetId: string): BossEntity | null {
    return this.activeBoss && this.activeBoss.target.id === targetId ? this.activeBoss : null;
  }

  clear(): BossEntity | null {
    const prev = this.activeBoss;
    this.activeBoss = null;
    return prev;
  }
}
