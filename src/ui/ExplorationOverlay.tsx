import { Compass, Lock, MapPin, MessageSquare, Navigation, Sparkles, X } from 'lucide-react';
import type { EngineSnapshot } from '../core/state';
import type { RegionId } from '../world-exploration/WorldTypes';

interface ExplorationOverlayProps {
  snapshot: EngineSnapshot;
  panelOpen: boolean;
  onClosePanel: () => void;
  onInteract: () => void;
  onTravelToRegion: (regionId: RegionId, connectionId?: string) => void;
}

/**
 * Minimal, non-obstructive world exploration UI:
 * - Brief transition feedback veil (no loading screen)
 * - Discovery / unlock / transition / locked-region toast
 * - Generous proximity interact prompt (desktop [G] + >=44px Android tap target)
 * - Collapsible compact Regions & Exploration panel (solid rgba, zero backdrop-filter)
 */
export function ExplorationOverlay({
  snapshot,
  panelOpen,
  onClosePanel,
  onInteract,
  onTravelToRegion,
}: ExplorationOverlayProps) {
  const { world, worldToast, worldTransitionActive, narrative } = snapshot;
  const nearby =
    snapshot.activeArena === 'sanctum' &&
    !snapshot.playerDead &&
    narrative.activeDialogue === null
      ? world.nearbyInteractable
      : null;

  return (
    <>
      {/* Brief visual fade on region transition (non-blocking, no loading screen) */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-10 pointer-events-none bg-[#0b1320] transition-opacity duration-300 ${
          worldTransitionActive ? 'opacity-45' : 'opacity-0'
        }`}
      />

      {/* Compact discovery / region transition / lock feedback toast */}
      {worldToast && (
        <div
          data-testid="world-toast"
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 top-[62px] sm:top-[58px] z-20 pointer-events-none max-w-[92vw] sm:max-w-[460px] px-3.5 py-2 rounded-md border text-xs font-semibold tracking-wide shadow-[0_8px_24px_rgba(8,12,20,0.55)] flex items-center gap-2 ${
            worldToast.kind === 'locked'
              ? 'bg-[#2f1f18]/95 border-[#d9924c]/75 text-[#ffe6c9]'
              : worldToast.kind === 'discovery'
                ? 'bg-[#173038]/95 border-[#6ce5ec]/80 text-[#e4fdff]'
                : worldToast.kind === 'unlock'
                  ? 'bg-[#2b2615]/95 border-[#f0c973]/85 text-[#fff2cc]'
                  : 'bg-[#182435]/95 border-[#c49a52]/70 text-[#f7f2e8]'
          }`}
        >
          {worldToast.kind === 'locked' ? (
            <Lock className="w-3.5 h-3.5 text-[#f0a85b] shrink-0" />
          ) : worldToast.kind === 'discovery' || worldToast.kind === 'unlock' ? (
            <Sparkles className="w-3.5 h-3.5 text-[#6ce5ec] shrink-0" />
          ) : (
            <Compass className="w-3.5 h-3.5 text-[#f5cf6e] shrink-0" />
          )}
          <span className="truncate">{worldToast.text}</span>
        </div>
      )}

      {/* Proximity interact prompt (desktop [G] hint + tappable Android button >=44px) */}
      {nearby && !panelOpen && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-[112px] sm:bottom-[92px] z-20 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            data-testid="world-interact-button"
            onClick={(e) => {
              e.currentTarget.blur();
              onInteract();
            }}
            className={`min-h-[44px] px-3.5 py-2 rounded-lg border shadow-[0_8px_24px_rgba(8,12,20,0.62)] flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
              nearby.locked
                ? 'bg-[#2c1f17]/95 hover:bg-[#38271c] border-[#d4934f]/75 text-[#ffe8cc]'
                : nearby.kind === 'npc'
                  ? 'bg-[#172c38]/95 hover:bg-[#203c4c] border-[#f0c973]/80 text-[#fff6dc]'
                  : nearby.kind === 'region_entrance'
                    ? 'bg-[#15283a]/95 hover:bg-[#1e3850] border-[#6ce5ec]/75 text-[#e8fdff]'
                    : nearby.discovered
                      ? 'bg-[#1b2833]/92 hover:bg-[#233442] border-[#6ce5ec]/40 text-[#d8eaed]'
                      : 'bg-[#292316]/95 hover:bg-[#38301c] border-[#f0c973]/80 text-[#fff3d1]'
            }`}
          >
            <span className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded bg-[#0c141f] border border-[#c49a52]/65 text-[10px] font-bold text-[#f7f2e8]">
              G
            </span>
            {nearby.locked ? (
              <Lock className="w-4 h-4 text-[#f0a85b] shrink-0" />
            ) : nearby.kind === 'npc' ? (
              <MessageSquare className="w-4 h-4 text-[#f5cf6e] shrink-0" />
            ) : nearby.kind === 'region_entrance' ? (
              <Navigation className="w-4 h-4 text-[#6ce5ec] shrink-0" />
            ) : (
              <MapPin className="w-4 h-4 text-[#f5cf6e] shrink-0" />
            )}
            <div className="leading-tight">
              <div className="text-xs font-semibold whitespace-nowrap">{nearby.label}</div>
              <div className="text-[10px] opacity-85 whitespace-nowrap">
                {nearby.locked
                  ? nearby.lockReason ?? 'Locked'
                  : nearby.kind === 'npc'
                    ? nearby.subtitle ?? 'Tap or press G to speak'
                    : nearby.kind === 'region_entrance'
                      ? `Travel to ${nearby.subtitle ?? 'Region'}`
                      : nearby.discovered
                        ? 'Already discovered'
                        : 'Tap or press G to discover'}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Compact Collapsible World & Regions Drawer */}
      {panelOpen && (
        <div
          data-testid="world-regions-panel"
          className="fixed left-1/2 -translate-x-1/2 top-[60px] sm:left-auto sm:translate-x-0 sm:right-3 sm:top-[58px] z-30 pointer-events-auto w-[min(94vw,356px)] max-h-[72vh] overflow-y-auto rounded-lg bg-[#141f2e]/96 border border-[#c49a52]/60 shadow-[0_14px_36px_rgba(6,10,18,0.7)] text-[#f7f2e8]"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#c49a52]/30">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-4 h-4 text-[#6ce5ec] shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold leading-tight truncate">
                  {world.currentRegionName}
                </div>
                <div className="text-[10px] text-[#cbbda4] truncate">
                  {world.discoveredPointIds.length}/{world.totalDiscoverablePoints} landmarks ·{' '}
                  {world.visitedRegionIds.length}/{world.allRegions.length} regions visited
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close World Panel"
              onClick={onClosePanel}
              className="w-9 h-9 rounded flex items-center justify-center bg-[#1e2d40] hover:bg-[#2a3f57] border border-[#c49a52]/35 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3.5 flex flex-col gap-3 text-xs">
            {/* Active region summary */}
            <div className="rounded-md bg-[#0f1824] border border-[#c49a52]/25 p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-semibold text-[#efe7d6]">
                  {world.currentRegionSubtitle}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${
                    world.currentRegionStatus === 'explorable'
                      ? 'bg-[#17363d] border-[#6ce5ec]/60 text-[#aef7fb]'
                      : 'bg-[#2a2417] border-[#c49a52]/60 text-[#f2d699]'
                  }`}
                >
                  {world.currentRegionStatus === 'explorable' ? 'Explorable' : 'Foundational'}
                </span>
              </div>
              <p className="text-[11px] text-[#c7c0b0] leading-snug">
                {world.currentRegionDescription}
              </p>
              {world.saveBlockedByFutureVersion && (
                <p className="mt-1.5 text-[10px] text-[#f5b971]">
                  Newer world save detected; saving paused to preserve original data.
                </p>
              )}
            </div>

            {/* Landmarks inside active region */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbbda4] mb-1.5">
                Region Landmarks
              </div>
              <div className="flex flex-col gap-1.5">
                {world.currentRegionPoints.map((pt) => (
                  <div
                    key={pt.id}
                    className={`rounded border px-2.5 py-1.5 flex items-start justify-between gap-2 ${
                      pt.discovered
                        ? 'bg-[#162d33]/85 border-[#6ce5ec]/40'
                        : 'bg-[#111924] border-[#c49a52]/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#f7f2e8] truncate">
                        {pt.name}
                      </div>
                      <div className="text-[10px] text-[#b9c2cc] leading-tight">
                        {pt.discovered ? pt.description : 'Visit beacon and press G to discover.'}
                      </div>
                    </div>
                    <span
                      className={`text-[9px] font-bold uppercase tracking-wider shrink-0 mt-0.5 ${
                        pt.discovered ? 'text-[#6ce5ec]' : 'text-[#cbbda4]'
                      }`}
                    >
                      {pt.discovered ? 'Found' : 'Open'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Connected Entrances */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbbda4] mb-1.5">
                Connected Entrances
              </div>
              <div className="flex flex-col gap-1.5">
                {world.connections.map((conn) => (
                  <button
                    key={conn.id}
                    type="button"
                    data-testid={`travel-${conn.targetRegionId}`}
                    onClick={() => {
                      if (conn.unlocked) {
                        onTravelToRegion(conn.targetRegionId, conn.id);
                        onClosePanel();
                      } else {
                        onTravelToRegion(conn.targetRegionId, conn.id);
                      }
                    }}
                    className={`min-h-[42px] w-full rounded-md border px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      conn.unlocked
                        ? 'bg-[#1a2c3e] hover:bg-[#233b52] border-[#6ce5ec]/45 text-[#eafcff]'
                        : 'bg-[#211a18] hover:bg-[#2b211e] border-[#c49a52]/30 text-[#d4bfa4]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate flex items-center gap-1.5">
                        {conn.unlocked ? (
                          <Navigation className="w-3 h-3 text-[#6ce5ec] shrink-0" />
                        ) : (
                          <Lock className="w-3 h-3 text-[#f0a85b] shrink-0" />
                        )}
                        <span className="truncate">{conn.targetName}</span>
                      </div>
                      <div className="text-[10px] opacity-80 truncate">
                        {conn.unlocked
                          ? `${conn.targetStatus === 'explorable' ? 'Explorable' : 'Foundational'} · ${conn.discoveredCount}/${conn.totalPoints} landmarks`
                          : conn.lockReason ?? 'Locked'}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wide shrink-0 text-[#f5cf6e]">
                      {conn.unlocked ? 'Travel' : 'Locked'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* All 5 World Regions Overview */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbbda4] mb-1.5">
                All Realms
              </div>
              <div className="flex flex-wrap gap-1.5">
                {world.allRegions.map((reg) => {
                  const isCurrent = reg.id === world.currentRegionId;
                  return (
                    <span
                      key={reg.id}
                      className={`px-2 py-1 rounded border text-[10px] font-medium ${
                        isCurrent
                          ? 'bg-[#359ca3]/30 border-[#6ce5ec]/75 text-[#eafcff]'
                          : reg.unlocked
                            ? 'bg-[#1a2636] border-[#c49a52]/35 text-[#e6dfd2]'
                            : 'bg-[#1a171c] border-[#59515e]/45 text-[#9e97a3]'
                      }`}
                    >
                      {reg.unlocked ? '' : '🔒 '}
                      {reg.name}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
