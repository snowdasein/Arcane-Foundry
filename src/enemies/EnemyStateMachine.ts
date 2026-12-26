import type { EnemyState } from './EnemyTypes';

/**
 * Deterministic finite state machine enforcing valid enemy state transitions.
 * Prevents impossible combinations (e.g. dead enemies attacking, stunned enemies casting,
 * frozen enemies chasing/moving).
 */
const VALID_ENEMY_TRANSITIONS: Record<EnemyState, readonly EnemyState[]> = {
  idle: ['patrol', 'alert', 'investigate', 'chase', 'attack', 'cast', 'stunned', 'frozen', 'burning', 'dead'],
  patrol: ['idle', 'alert', 'investigate', 'chase', 'returning', 'stunned', 'frozen', 'burning', 'dead'],
  investigate: ['idle', 'patrol', 'alert', 'chase', 'returning', 'stunned', 'frozen', 'burning', 'dead'],
  alert: ['chase', 'attack', 'cast', 'evade', 'investigate', 'returning', 'stunned', 'frozen', 'burning', 'dead'],
  chase: ['alert', 'attack', 'cast', 'evade', 'investigate', 'returning', 'idle', 'stunned', 'frozen', 'burning', 'dead'],
  attack: ['chase', 'evade', 'alert', 'investigate', 'returning', 'idle', 'stunned', 'frozen', 'burning', 'dead'],
  cast: ['chase', 'evade', 'alert', 'investigate', 'returning', 'idle', 'stunned', 'frozen', 'burning', 'dead'],
  evade: ['chase', 'attack', 'cast', 'alert', 'investigate', 'returning', 'stunned', 'frozen', 'burning', 'dead'],
  stunned: ['alert', 'chase', 'investigate', 'returning', 'idle', 'frozen', 'burning', 'dead'],
  frozen: ['alert', 'chase', 'investigate', 'returning', 'idle', 'stunned', 'burning', 'dead'],
  burning: ['idle', 'patrol', 'alert', 'chase', 'attack', 'cast', 'evade', 'investigate', 'returning', 'stunned', 'frozen', 'dead'],
  returning: ['idle', 'patrol', 'alert', 'investigate', 'chase', 'stunned', 'frozen', 'burning', 'dead'],
  dead: [], // Terminal state — requires explicit reset() only upon entity respawn/reset
};

export class EnemyStateMachine {
  private state: EnemyState;
  private stateTimeSeconds = 0;

  constructor(initial: EnemyState = 'idle') {
    this.state = initial;
  }

  getState(): EnemyState {
    return this.state;
  }

  getTimeInState(): number {
    return this.stateTimeSeconds;
  }

  isDead(): boolean {
    return this.state === 'dead';
  }

  canMove(): boolean {
    return this.state !== 'dead' && this.state !== 'frozen' && this.state !== 'stunned';
  }

  canAct(): boolean {
    return (
      this.state !== 'dead' &&
      this.state !== 'frozen' &&
      this.state !== 'stunned'
    );
  }

  canStartAttackOrCast(): boolean {
    return (
      this.state !== 'dead' &&
      this.state !== 'frozen' &&
      this.state !== 'stunned' &&
      this.state !== 'attack' &&
      this.state !== 'cast'
    );
  }

  canTransition(next: EnemyState): boolean {
    if (next === this.state) return false;
    return VALID_ENEMY_TRANSITIONS[this.state].includes(next);
  }

  transition(next: EnemyState): boolean {
    if (!this.canTransition(next)) return false;
    this.state = next;
    this.stateTimeSeconds = 0;
    return true;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.stateTimeSeconds += dt;
  }

  forceReset(initial: EnemyState = 'idle'): void {
    this.state = initial;
    this.stateTimeSeconds = 0;
  }
}
