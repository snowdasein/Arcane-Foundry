import type { BossAttackDefinition, BossAttackPhase } from './BossTypes';

export interface BossAttackStepResult {
  enteredTelegraph: boolean;
  enteredActive: boolean;
  finished: boolean;
  attack: BossAttackDefinition | null;
}

/**
 * Deterministic 5-phase boss attack lifecycle:
 * preparation -> telegraph -> active -> recovery -> cooldown.
 */
export class BossAttackSystem {
  private readonly attacks: readonly BossAttackDefinition[];
  private readonly cooldowns = new Map<string, number>();
  private activeAttack: BossAttackDefinition | null = null;
  private phase: BossAttackPhase = 'none';
  private phaseRemaining = 0;
  private cooldownMultiplier = 1.0;
  private lastAttackIndex = -1;

  constructor(attacks: readonly BossAttackDefinition[]) {
    this.attacks = attacks;
  }

  getActiveAttack(): BossAttackDefinition | null {
    return this.activeAttack;
  }

  getPhase(): BossAttackPhase {
    return this.phase;
  }

  isBusy(): boolean {
    return this.activeAttack !== null && this.phase !== 'none' && this.phase !== 'cooldown';
  }

  setCooldownMultiplier(mult: number): void {
    if (!Number.isFinite(mult)) return;
    this.cooldownMultiplier = Math.max(0.45, Math.min(2.0, mult));
  }

  pickNextAttack(distance: number, currentPhase: number): BossAttackDefinition | null {
    if (this.isBusy() || this.attacks.length === 0) return null;

    const eligible = this.attacks.filter(
      (a) =>
        a.phases.includes(currentPhase) &&
        distance >= a.minRange &&
        distance <= a.range &&
        (this.cooldowns.get(a.id) ?? 0) <= 0,
    );
    if (eligible.length === 0) return null;

    // Rotate through eligible attacks so bosses use rich alternating patterns instead of spamming one move
    const startIdx = (this.lastAttackIndex + 1) % eligible.length;
    const chosen = eligible[startIdx];
    this.lastAttackIndex = startIdx;
    return chosen;
  }

  beginAttack(attack: BossAttackDefinition): boolean {
    if (this.isBusy()) return false;
    this.activeAttack = attack;
    this.phase = 'preparation';
    this.phaseRemaining = Math.max(0.08, attack.preparationSeconds);
    return true;
  }

  interrupt(force = false): boolean {
    if (!this.activeAttack) return false;
    if (!force && !this.activeAttack.interruptible) return false;
    this.cooldowns.set(this.activeAttack.id, Math.max(0.8, this.activeAttack.cooldownSeconds * 0.55));
    this.activeAttack = null;
    this.phase = 'none';
    this.phaseRemaining = 0;
    return true;
  }

  update(dt: number): BossAttackStepResult {
    const out: BossAttackStepResult = {
      enteredTelegraph: false,
      enteredActive: false,
      finished: false,
      attack: this.activeAttack,
    };
    if (!Number.isFinite(dt) || dt <= 0) return out;

    for (const [id, rem] of this.cooldowns.entries()) {
      const next = rem - dt;
      if (next <= 0) this.cooldowns.delete(id);
      else this.cooldowns.set(id, next);
    }

    if (!this.activeAttack || this.phase === 'none') return out;

    this.phaseRemaining -= dt;
    if (this.phaseRemaining > 0) return out;

    const atk = this.activeAttack;
    if (this.phase === 'preparation') {
      this.phase = 'telegraph';
      this.phaseRemaining = Math.max(0.2, atk.telegraphSeconds);
      out.enteredTelegraph = true;
    } else if (this.phase === 'telegraph') {
      this.phase = 'active';
      this.phaseRemaining = Math.max(0.08, atk.activeSeconds);
      out.enteredActive = true;
    } else if (this.phase === 'active') {
      this.phase = 'recovery';
      this.phaseRemaining = Math.max(0.15, atk.recoverySeconds);
    } else if (this.phase === 'recovery') {
      this.cooldowns.set(atk.id, Math.max(0.5, atk.cooldownSeconds * this.cooldownMultiplier));
      this.activeAttack = null;
      this.phase = 'none';
      this.phaseRemaining = 0;
      out.finished = true;
      out.attack = atk;
    }

    return out;
  }

  reset(): void {
    this.cooldowns.clear();
    this.activeAttack = null;
    this.phase = 'none';
    this.phaseRemaining = 0;
    this.lastAttackIndex = -1;
  }
}
