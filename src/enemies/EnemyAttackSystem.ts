import type { AttackPhase, EnemyAttackDefinition } from './EnemyTypes';

export interface AttackTickResult {
  phaseChanged: boolean;
  enteredActive: boolean;
  finished: boolean;
  attack: EnemyAttackDefinition | null;
}

/**
 * Manages the explicit 5-phase attack lifecycle:
 * preparation -> telegraph -> active -> recovery -> cooldown.
 * Ensures readable player reaction windows and clean interruption.
 */
export class EnemyAttackSystem {
  private readonly attacks: readonly EnemyAttackDefinition[];
  private readonly cooldowns = new Map<string, number>();

  private activeAttack: EnemyAttackDefinition | null = null;
  private phase: AttackPhase = 'none';
  private phaseTimer = 0;
  private activeFired = false;
  private lastAttackIndex = -1;

  constructor(attacks: readonly EnemyAttackDefinition[]) {
    this.attacks = attacks;
  }

  getPhase(): AttackPhase {
    return this.phase;
  }

  getActiveAttack(): EnemyAttackDefinition | null {
    return this.activeAttack;
  }

  getPhaseProgress(): number {
    if (!this.activeAttack || this.phase === 'none' || this.phase === 'cooldown') return 0;
    const dur = this.getPhaseDuration(this.activeAttack, this.phase);
    if (dur <= 0) return 1;
    return Math.min(1, Math.max(0, 1 - this.phaseTimer / dur));
  }

  isBusy(): boolean {
    return (
      this.phase === 'preparation' ||
      this.phase === 'telegraph' ||
      this.phase === 'active' ||
      this.phase === 'recovery'
    );
  }

  isCooldownReady(attackId: string): boolean {
    return (this.cooldowns.get(attackId) ?? 0) <= 0;
  }

  pickReadyAttack(distanceToTarget: number): EnemyAttackDefinition | null {
    if (this.attacks.length === 0) return null;
    // Rotate through attacks so multi-pattern casters alternate elemental bolts
    for (let offset = 1; offset <= this.attacks.length; offset++) {
      const idx = (this.lastAttackIndex + offset) % this.attacks.length;
      const atk = this.attacks[idx];
      if (this.isCooldownReady(atk.id) && distanceToTarget <= atk.range + 0.25) {
        this.lastAttackIndex = idx;
        return atk;
      }
    }
    return null;
  }

  private getPhaseDuration(atk: EnemyAttackDefinition, phase: AttackPhase): number {
    switch (phase) {
      case 'preparation':
        return Math.max(0.05, atk.preparationSeconds);
      case 'telegraph':
        return Math.max(0.05, atk.telegraphSeconds);
      case 'active':
        return Math.max(0.05, atk.activeSeconds);
      case 'recovery':
        return Math.max(0.05, atk.recoverySeconds);
      default:
        return 0;
    }
  }

  beginAttack(attack: EnemyAttackDefinition): boolean {
    if (this.isBusy()) return false;
    this.activeAttack = attack;
    this.phase = 'preparation';
    this.phaseTimer = this.getPhaseDuration(attack, 'preparation');
    this.activeFired = false;
    return true;
  }

  interrupt(force = false): boolean {
    if (!this.activeAttack || !this.isBusy()) return false;
    if (!force && !this.activeAttack.interruptible) return false;
    // Put interrupted attack on half cooldown so enemy cannot instantly spam it back
    this.cooldowns.set(this.activeAttack.id, this.activeAttack.cooldownSeconds * 0.5);
    this.activeAttack = null;
    this.phase = 'none';
    this.phaseTimer = 0;
    this.activeFired = false;
    return true;
  }

  update(dt: number): AttackTickResult {
    const result: AttackTickResult = {
      phaseChanged: false,
      enteredActive: false,
      finished: false,
      attack: this.activeAttack,
    };
    if (!Number.isFinite(dt) || dt <= 0) return result;

    // Tick cooldowns for all attacks
    this.cooldowns.forEach((rem, id) => {
      const next = Math.max(0, rem - dt);
      if (next <= 0) this.cooldowns.delete(id);
      else this.cooldowns.set(id, next);
    });

    if (!this.activeAttack || this.phase === 'none' || this.phase === 'cooldown') {
      return result;
    }

    this.phaseTimer -= dt;
    if (this.phaseTimer > 0) {
      return result;
    }

    result.phaseChanged = true;
    const atk = this.activeAttack;

    if (this.phase === 'preparation') {
      this.phase = 'telegraph';
      this.phaseTimer = this.getPhaseDuration(atk, 'telegraph');
      return result;
    }

    if (this.phase === 'telegraph') {
      this.phase = 'active';
      this.phaseTimer = this.getPhaseDuration(atk, 'active');
      if (!this.activeFired) {
        this.activeFired = true;
        result.enteredActive = true;
      }
      return result;
    }

    if (this.phase === 'active') {
      this.phase = 'recovery';
      this.phaseTimer = this.getPhaseDuration(atk, 'recovery');
      return result;
    }

    if (this.phase === 'recovery') {
      this.cooldowns.set(atk.id, Math.max(0.1, atk.cooldownSeconds));
      result.finished = true;
      result.attack = atk;
      this.activeAttack = null;
      this.phase = 'none';
      this.phaseTimer = 0;
      this.activeFired = false;
      return result;
    }

    return result;
  }

  reset(): void {
    this.cooldowns.clear();
    this.activeAttack = null;
    this.phase = 'none';
    this.phaseTimer = 0;
    this.activeFired = false;
    this.lastAttackIndex = -1;
  }
}
