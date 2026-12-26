import type { SpellDefinition } from './types';

export type CastPhase = 'idle' | 'charging' | 'channeling';

export interface ActiveCastState {
  phase: CastPhase;
  spell: SpellDefinition | null;
  elapsedSeconds: number;
  maxSeconds: number;
  chargeFraction: number;
}

/**
 * Manages instant, charged, channeling, and continuous cast lifecycles cleanly
 * independent of input devices (works identically for touch buttons and keyboard).
 */
export class SpellCastingController {
  private phase: CastPhase = 'idle';
  private activeSpell: SpellDefinition | null = null;
  private elapsedSeconds = 0;
  private maxSeconds = 0;

  getState(): ActiveCastState {
    const chargeFraction =
      this.phase === 'charging' && this.maxSeconds > 0
        ? Math.min(1, this.elapsedSeconds / this.maxSeconds)
        : this.phase === 'channeling' && this.maxSeconds > 0
          ? Math.max(0, 1 - this.elapsedSeconds / this.maxSeconds)
          : 0;
    return {
      phase: this.phase,
      spell: this.activeSpell,
      elapsedSeconds: this.elapsedSeconds,
      maxSeconds: this.maxSeconds,
      chargeFraction,
    };
  }

  isBusy(): boolean {
    return this.phase !== 'idle';
  }

  isChanneling(): boolean {
    return this.phase === 'channeling';
  }

  isCharging(): boolean {
    return this.phase === 'charging';
  }

  startCharging(spell: SpellDefinition): void {
    this.phase = 'charging';
    this.activeSpell = spell;
    this.elapsedSeconds = 0;
    this.maxSeconds = Math.max(0.1, spell.casting.chargeTimeSeconds);
  }

  startChanneling(spell: SpellDefinition): void {
    this.phase = 'channeling';
    this.activeSpell = spell;
    this.elapsedSeconds = 0;
    this.maxSeconds = Math.max(0.1, spell.casting.maxChannelSeconds);
  }

  releaseCharge(): { spell: SpellDefinition; powerMultiplier: number } | null {
    if (this.phase !== 'charging' || !this.activeSpell) return null;
    const spell = this.activeSpell;
    const frac = this.maxSeconds > 0 ? Math.min(1, this.elapsedSeconds / this.maxSeconds) : 1;
    const powerMultiplier = 1 + (Math.max(1, spell.casting.maxChargeMultiplier) - 1) * frac;
    this.reset();
    return { spell, powerMultiplier };
  }

  update(dt: number): { channelExpired: boolean } {
    if (this.phase === 'idle' || !Number.isFinite(dt) || dt <= 0) {
      return { channelExpired: false };
    }
    this.elapsedSeconds += dt;
    if (this.phase === 'channeling' && this.elapsedSeconds >= this.maxSeconds) {
      this.reset();
      return { channelExpired: true };
    }
    return { channelExpired: false };
  }

  reset(): void {
    this.phase = 'idle';
    this.activeSpell = null;
    this.elapsedSeconds = 0;
    this.maxSeconds = 0;
  }
}
