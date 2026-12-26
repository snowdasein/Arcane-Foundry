import { useEffect, useRef } from 'react';

export interface CombatFeedbackDomRefs {
  damageVignette: HTMLDivElement | null;
  lowHealthVignette: HTMLDivElement | null;
  shieldFlash: HTMLDivElement | null;
  healFlash: HTMLDivElement | null;
  directionArc: HTMLDivElement | null;
  hitFeedbackLabel: HTMLDivElement | null;
  playerStatusStrip: HTMLDivElement | null;
}

interface CombatFeedbackOverlayProps {
  visible: boolean;
  onBindRefs: (refs: { current: CombatFeedbackDomRefs }) => void;
}

/**
 * High-frequency combat feedback overlay driven purely via DOM refs (zero 60Hz React re-renders).
 * Keeps the center aiming reticle clear on both desktop and Android touchscreens.
 */
export function CombatFeedbackOverlay({ visible, onBindRefs }: CombatFeedbackOverlayProps) {
  const refs = useRef<CombatFeedbackDomRefs>({
    damageVignette: null,
    lowHealthVignette: null,
    shieldFlash: null,
    healFlash: null,
    directionArc: null,
    hitFeedbackLabel: null,
    playerStatusStrip: null,
  });

  useEffect(() => {
    onBindRefs(refs);
  }, [onBindRefs]);

  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
      aria-hidden="true"
    >
      {/* Low-health persistent pulsing warning edge */}
      <div
        ref={(el) => {
          refs.current.lowHealthVignette = el;
        }}
        className="absolute inset-0 transition-opacity duration-75"
        style={{
          opacity: 0,
          boxShadow: 'inset 0 0 92px 26px rgba(186, 28, 36, 0.72)',
        }}
      />

      {/* Incoming damage flash vignette */}
      <div
        ref={(el) => {
          refs.current.damageVignette = el;
        }}
        className="absolute inset-0"
        style={{
          opacity: 0,
          boxShadow: 'inset 0 0 110px 32px rgba(220, 42, 42, 0.85)',
        }}
      />

      {/* Shield absorb / break shimmer border */}
      <div
        ref={(el) => {
          refs.current.shieldFlash = el;
        }}
        className="absolute inset-0"
        style={{
          opacity: 0,
          boxShadow: 'inset 0 0 78px 18px rgba(102, 206, 255, 0.72)',
        }}
      />

      {/* Healing pulse border */}
      <div
        ref={(el) => {
          refs.current.healFlash = el;
        }}
        className="absolute inset-0"
        style={{
          opacity: 0,
          boxShadow: 'inset 0 0 72px 16px rgba(74, 222, 128, 0.56)',
        }}
      />

      {/* Directional damage arc centered around reticle without blocking center sightline */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          ref={(el) => {
            refs.current.directionArc = el;
          }}
          className="relative h-36 w-36 sm:h-44 sm:w-44"
          style={{
            opacity: 0,
            transform: 'rotate(0deg)',
          }}
        >
          <div
            className="absolute left-1/2 top-0 h-3 w-16 -translate-x-1/2 rounded-full"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,82,82,0) 0%, rgba(255,96,96,0.95) 50%, rgba(255,82,82,0) 100%)',
              boxShadow: '0 0 14px rgba(255, 72, 72, 0.8)',
            }}
          />
          <div
            className="absolute left-1/2 top-1.5 h-1.5 w-8 -translate-x-1/2 rounded-full bg-[#ffd0d0]"
            style={{ opacity: 0.85 }}
          />
        </div>
      </div>

      {/* Compact transient combat feedback readout above center-bottom */}
      <div
        ref={(el) => {
          refs.current.hitFeedbackLabel = el;
        }}
        className="absolute left-1/2 top-[34%] -translate-x-1/2 rounded bg-[#0c1018]/85 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase text-amber-200 border border-white/15"
        style={{ opacity: 0 }}
      />

      {/* Active player status strip positioned cleanly below top-left HP/Mana cluster */}
      <div
        ref={(el) => {
          refs.current.playerStatusStrip = el;
        }}
        data-testid="player-status-strip"
        className="absolute left-3 top-[92px] sm:left-4 sm:top-[104px] flex flex-wrap gap-1 max-w-[210px]"
      />
    </div>
  );
}
