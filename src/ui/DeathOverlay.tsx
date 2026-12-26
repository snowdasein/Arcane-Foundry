import { RotateCcw, Skull } from 'lucide-react';
import type { CombatDamageElement } from '../combat/DamageTypes';

interface DeathOverlayProps {
  visible: boolean;
  cause: string;
  element: CombatDamageElement;
  deathCount: number;
  onRespawn: () => void;
}

/**
 * Clean first-person death screen with large touch-friendly respawn button.
 * Explicitly avoids backdrop-filter to preserve mobile WebGL performance.
 */
export function DeathOverlay({
  visible,
  cause,
  element,
  deathCount,
  onRespawn,
}: DeathOverlayProps) {
  if (!visible) return null;

  return (
    <div
      data-testid="death-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="You have fallen"
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 18, 0.78)' }}
    >
      <div className="w-full max-w-sm rounded-xl border border-red-400/35 bg-[#12161f]/95 p-6 text-center shadow-2xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-red-400/40 bg-red-500/15 text-red-300">
          <Skull className="h-6 w-6" />
        </div>

        <h2 className="text-2xl font-bold tracking-wide text-red-100">
          You Have Fallen
        </h2>

        <p className="mt-2 text-xs uppercase tracking-[0.16em] text-red-300/90">
          {cause || 'Overwhelming Damage'}
        </p>

        <div className="mt-4 flex items-center justify-center gap-3 text-[11px] text-slate-300">
          <span className="rounded border border-white/15 bg-white/5 px-2.5 py-1 uppercase tracking-wider">
            {element}
          </span>
          <span className="rounded border border-white/15 bg-white/5 px-2.5 py-1">
            Falls: {deathCount}
          </span>
        </div>

        <p className="mt-3 text-xs text-slate-400">
          Your forged and fused spells remain safely saved.
        </p>

        <button
          type="button"
          data-testid="btn-respawn"
          onClick={onRespawn}
          className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-lg border border-amber-300/50 bg-amber-500/90 px-5 py-3 text-sm font-bold uppercase tracking-wider text-slate-950 transition hover:bg-amber-400 active:scale-[0.98]"
        >
          <RotateCcw className="h-4 w-4" />
          Respawn
        </button>
        <p className="mt-2 text-[11px] text-slate-500">
          Press R or Enter on desktop
        </p>
      </div>
    </div>
  );
}
