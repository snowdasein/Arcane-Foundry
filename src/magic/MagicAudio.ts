import { getElementDefinition } from './ElementSystem';
import type { ElementId } from './types';

/**
 * Procedural Web Audio synthesizer for spell casting, impacts, healing, and
 * denial feedback. Driven directly by ElementDefinition.sound configurations
 * with zero external audio downloads.
 */
export class MagicAudio {
  private ctx: AudioContext | null = null;
  private isMutedFn: () => boolean;

  constructor(isMutedFn: () => boolean) {
    this.isMutedFn = isMutedFn;
  }

  private ensureContext(): AudioContext | null {
    if (this.isMutedFn()) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  playCast(element: ElementId, powerMultiplier = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const cfg = getElementDefinition(element).sound;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = cfg.waveform;
    osc.frequency.setValueAtTime(cfg.castBaseHz * Math.min(1.4, 0.9 + powerMultiplier * 0.12), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.castEndHz), now + 0.16);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.048, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  playImpact(element: ElementId, isExplosion: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const cfg = getElementDefinition(element).sound;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isExplosion ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isExplosion ? cfg.impactBaseHz * 1.15 : cfg.impactBaseHz, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + (isExplosion ? 0.26 : 0.11));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(isExplosion ? 0.07 : 0.036, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (isExplosion ? 0.28 : 0.13));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isExplosion ? 0.3 : 0.14));
  }

  playDenied(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.025, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
