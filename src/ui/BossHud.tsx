import { Crown, Flame, Shield, Sparkles, Trophy, Zap } from 'lucide-react';
import type { BossHudSnapshot } from '../bosses/BossTypes';

interface BossHudProps {
  snapshot: BossHudSnapshot;
}

/**
 * Compact top-center Boss Health & Phase HUD kept well clear of center aiming,
 * top-left player vitals, and top-right utility buttons on desktop & mobile viewports.
 */
export function BossHud({ snapshot }: BossHudProps) {
  if (!snapshot.active) return null;

  const hpPct = Math.max(0, Math.min(100, Math.round(snapshot.healthFraction * 100)));
  const shieldCap = Math.max(1, snapshot.maxShield || snapshot.maxHealth);
  const shieldPct = snapshot.shield > 0 ? Math.min(100, Math.round((snapshot.shield / shieldCap) * 100)) : 0;
  const isVictory = snapshot.encounterStage === 'victory' || snapshot.health <= 0;
  const showMeter = snapshot.mechanicProgress > 0.01 && !isVictory;

  return (
    <div
      data-testid="boss-hud"
      className="pointer-events-none fixed left-1/2 top-[calc(max(12px,env(safe-area-inset-top))+50px)] z-20 w-[min(360px,calc(100vw-24px))] -translate-x-1/2 sm:top-[calc(max(12px,env(safe-area-inset-top))+46px)] sm:w-[min(400px,calc(100vw-32px))] lg:top-[max(12px,env(safe-area-inset-top))] lg:w-[min(430px,42vw)]"
    >
      <div className="rounded-lg border border-amber-300/35 bg-[#12131c]/92 px-2.5 py-1 shadow-xl sm:px-3 sm:py-1.5 lg:px-3.5 lg:py-2">
        {/* Title Row + Phase Pips */}
        <div className="mb-0.5 flex items-center justify-between gap-2 lg:mb-1">
          <div className="flex min-w-0 items-center gap-1.5">
            {isVictory ? (
              <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            ) : (
              <Crown className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            )}
            <div className="min-w-0 truncate">
              <span
                data-testid="boss-hud-name"
                className="font-display text-[11px] font-bold tracking-wide text-[#f7f0e0] sm:text-xs"
              >
                {snapshot.name}
              </span>
              <span className="ml-1.5 hidden text-[10px] text-slate-400 lg:inline">
                {snapshot.title}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1" data-testid="boss-hud-phases">
            {Array.from({ length: snapshot.totalPhases }, (_, i) => {
              const p = i + 1;
              const current = p === snapshot.phase;
              const past = p < snapshot.phase;
              return (
                <span
                  key={p}
                  className={`rounded px-1 py-px text-[9px] font-bold uppercase ${
                    current
                      ? snapshot.isEnraged
                        ? 'bg-red-600/90 text-white'
                        : 'bg-amber-400/90 text-[#12131c]'
                      : past
                        ? 'bg-slate-600/70 text-slate-300'
                        : 'bg-white/10 text-slate-400'
                  }`}
                >
                  P{p}
                </span>
              );
            })}
          </div>
        </div>

        {/* Health Bar + Shield Overlay */}
        <div className="relative h-2 w-full overflow-hidden rounded-full border border-white/15 bg-black/60 lg:h-3">
          <div
            data-testid="boss-hud-hp-fill"
            className="h-full transition-[width] duration-100"
            style={{
              width: `${hpPct}%`,
              background: isVictory
                ? '#4ade80'
                : snapshot.isEnraged
                  ? 'linear-gradient(90deg, #b91c1c, #f97316)'
                  : snapshot.coreExposed
                    ? 'linear-gradient(90deg, #ca8a04, #facc15)'
                    : 'linear-gradient(90deg, #991b1b, #e11d48)',
            }}
          />
          {shieldPct > 0 && (
            <div
              data-testid="boss-hud-shield-fill"
              className="absolute inset-y-0 left-0 bg-cyan-400/55 transition-[width] duration-100"
              style={{ width: `${shieldPct}%` }}
            />
          )}
        </div>

        {/* HP Numbers + Status Badges */}
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] lg:mt-1 lg:text-[10px]">
          <div className="flex items-center gap-1.5 font-mono font-bold text-slate-200">
            <span data-testid="boss-hud-hp-text">
              {isVictory ? 'VANQUISHED' : `${Math.round(snapshot.health)}/${Math.round(snapshot.maxHealth)} (${hpPct}%)`}
            </span>
            {snapshot.shield > 0 && !isVictory && (
              <span className="inline-flex items-center gap-0.5 text-cyan-300">
                <Shield className="h-2.5 w-2.5" />
                {Math.round(snapshot.shield)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {snapshot.isTransitioning && (
              <span className="inline-flex items-center gap-0.5 rounded bg-white/15 px-1.5 py-px font-bold uppercase text-amber-200">
                <Sparkles className="h-2.5 w-2.5" />
                Phase Shift
              </span>
            )}
            {snapshot.isEnraged && !isVictory && (
              <span className="inline-flex items-center gap-0.5 rounded bg-red-600/80 px-1.5 py-px font-bold uppercase text-white">
                <Flame className="h-2.5 w-2.5" />
                Enrage
              </span>
            )}
            {snapshot.isStaggered && !isVictory && (
              <span className="inline-flex items-center gap-0.5 rounded bg-yellow-500/85 px-1.5 py-px font-bold uppercase text-[#12131c]">
                <Zap className="h-2.5 w-2.5" />
                Staggered
              </span>
            )}
            {snapshot.coreExposed && !isVictory && (
              <span className="rounded bg-amber-300/90 px-1.5 py-px font-bold uppercase text-[#12131c]">
                Core Open
              </span>
            )}
          </div>
        </div>

        {/* Signature Mechanic Hint / Progress */}
        {!isVictory && snapshot.mechanicStatusText && (
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] text-slate-300">
            <span className="truncate">{snapshot.mechanicStatusText}</span>
            {showMeter && (
              <div className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full bg-sky-400"
                  style={{ width: `${Math.round(Math.min(1, snapshot.mechanicProgress) * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
