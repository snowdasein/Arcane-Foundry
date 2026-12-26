import { useEffect, useRef } from 'react';
import { MAX_ACTIVE_ENEMIES_HARD_CAP } from '../enemies/EnemyConfig';

export interface EnemyOverlaySlotRefs {
  root: HTMLDivElement | null;
  nameText: HTMLSpanElement | null;
  stateBadge: HTMLSpanElement | null;
  hpFill: HTMLDivElement | null;
  shieldFill: HTMLDivElement | null;
  hpText: HTMLSpanElement | null;
  statusText: HTMLSpanElement | null;
  damageText: HTMLDivElement | null;
}

export interface EnemyOverlayDomRefs {
  slots: EnemyOverlaySlotRefs[];
}

interface EnemyOverlayProps {
  visible: boolean;
  onBindRefs: (refs: { current: EnemyOverlayDomRefs }) => void;
}

function makeEmptySlot(): EnemyOverlaySlotRefs {
  return {
    root: null,
    nameText: null,
    stateBadge: null,
    hpFill: null,
    shieldFill: null,
    hpText: null,
    statusText: null,
    damageText: null,
  };
}

/**
 * Pooled screen-space enemy health/shield/state/status bars updated strictly via DOM refs
 * in GameEngine.syncEnemyOverlayDom() (zero 60Hz React reconciliation overhead).
 */
export function EnemyOverlay({ visible, onBindRefs }: EnemyOverlayProps) {
  const refs = useRef<EnemyOverlayDomRefs>({
    slots: Array.from({ length: MAX_ACTIVE_ENEMIES_HARD_CAP }, () => makeEmptySlot()),
  });

  useEffect(() => {
    onBindRefs(refs);
  }, [onBindRefs]);

  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
      aria-hidden="true"
    >
      {refs.current.slots.map((_, idx) => (
        <div
          key={idx}
          ref={(el) => {
            refs.current.slots[idx].root = el;
          }}
          className="absolute left-0 top-0 w-[108px] select-none will-change-transform"
          style={{ opacity: 0, transform: 'translate3d(-9999px,-9999px,0)' }}
        >
          <div
            ref={(el) => {
              refs.current.slots[idx].damageText = el;
            }}
            className="mb-0.5 h-3.5 text-center text-[11px] font-bold tracking-wide text-amber-300"
            style={{ opacity: 0, textShadow: '0 1px 3px rgba(0,0,0,0.95)' }}
          />
          <div className="mb-0.5 flex items-center justify-between gap-1 text-[9px] font-semibold uppercase tracking-wide text-slate-100">
            <span
              ref={(el) => {
                refs.current.slots[idx].nameText = el;
              }}
              className="truncate max-w-[68px]"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}
            />
            <span
              ref={(el) => {
                refs.current.slots[idx].stateBadge = el;
              }}
              className="rounded bg-black/70 px-1 py-px text-[8px] text-amber-200"
            />
          </div>
          <div className="relative h-2 w-full overflow-hidden rounded-sm border border-white/25 bg-[#12161f]/90">
            <div
              ref={(el) => {
                refs.current.slots[idx].hpFill = el;
              }}
              className="h-full bg-[#e0524c] transition-[width] duration-75"
              style={{ width: '100%' }}
            />
            <div
              ref={(el) => {
                refs.current.slots[idx].shieldFill = el;
              }}
              className="absolute inset-y-0 left-0 bg-violet-400/75 transition-[width] duration-75"
              style={{ width: '0%' }}
            />
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-1 text-[8px] font-bold text-slate-200">
            <span
              ref={(el) => {
                refs.current.slots[idx].hpText = el;
              }}
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}
            />
            <span
              ref={(el) => {
                refs.current.slots[idx].statusText = el;
              }}
              className="hidden rounded bg-slate-900/90 px-1 py-px text-[7px] uppercase tracking-wider text-cyan-200"
            />
          </div>
        </div>
      ))}
    </div>
  );
}
