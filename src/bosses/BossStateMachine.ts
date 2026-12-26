import type { BossState } from './BossTypes';

const VALID_BOSS_TRANSITIONS: Record<BossState, readonly BossState[]> = {
  inactive: ['intro', 'idle', 'chase', 'defeated', 'dead'],
  intro: ['idle', 'chase', 'transitioning', 'defeated', 'dead'],
  idle: ['chase', 'attack', 'cast', 'reposition', 'transitioning', 'staggered', 'enraged', 'defeated', 'dead'],
  chase: ['idle', 'attack', 'cast', 'reposition', 'transitioning', 'staggered', 'enraged', 'defeated', 'dead'],
  attack: ['chase', 'idle', 'reposition', 'transitioning', 'staggered', 'enraged', 'defeated', 'dead'],
  cast: ['chase', 'idle', 'reposition', 'transitioning', 'staggered', 'enraged', 'defeated', 'dead'],
  reposition: ['chase', 'idle', 'attack', 'cast', 'transitioning', 'staggered', 'enraged', 'defeated', 'dead'],
  transitioning: ['idle', 'chase', 'enraged', 'defeated', 'dead'],
  staggered: ['idle', 'chase', 'reposition', 'transitioning', 'enraged', 'defeated', 'dead'],
  enraged: ['chase', 'idle', 'attack', 'cast', 'reposition', 'transitioning', 'staggered', 'defeated', 'dead'],
  defeated: ['dead'],
  dead: [], // Strictly terminal until explicit reset()
};

/**
 * Deterministic finite state machine guarding boss lifecycles against impossible states
 * (e.g. attacking during phase transitions, acting while staggered, acting after death).
 */
export class BossStateMachine {
  private state: BossState;
  private timeInState = 0;

  constructor(initial: BossState = 'inactive') {
    this.state = initial;
  }

  getState(): BossState {
    return this.state;
  }

  getTimeInState(): number {
    return this.timeInState;
  }

  isDeadOrDefeated(): boolean {
    return this.state === 'defeated' || this.state === 'dead';
  }

  canAct(): boolean {
    return (
      this.state !== 'inactive' &&
      this.state !== 'intro' &&
      this.state !== 'transitioning' &&
      this.state !== 'staggered' &&
      this.state !== 'defeated' &&
      this.state !== 'dead'
    );
  }

  canStartAttackOrCast(): boolean {
    return (
      this.canAct() &&
      this.state !== 'attack' &&
      this.state !== 'cast'
    );
  }

  canTransition(next: BossState): boolean {
    if (next === this.state) return false;
    return VALID_BOSS_TRANSITIONS[this.state].includes(next);
  }

  transition(next: BossState): boolean {
    if (!this.canTransition(next)) return false;
    this.state = next;
    this.timeInState = 0;
    return true;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.timeInState += dt;
  }

  reset(initial: BossState = 'inactive'): void {
    this.state = initial;
    this.timeInState = 0;
  }
}
