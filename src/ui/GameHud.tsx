import { Award, Compass, Flame, Pause, RotateCcw, ScrollText, SlidersHorizontal, Swords, Volume2, VolumeX } from 'lucide-react';
import { QUALITY_ORDER, QUALITY_PRESETS, type QualityTier } from '../core/config';
import type { EngineSnapshot } from '../core/state';

interface GameHudProps {
  snapshot: EngineSnapshot;
  controlsOpen: boolean;
  forgeOpen: boolean;
  combatTestOpen: boolean;
  progressionOpen: boolean;
  worldOpen: boolean;
  questsOpen: boolean;
  onToggleControls: () => void;
  onOpenForge: () => void;
  onToggleCombatTest: () => void;
  onToggleProgression: () => void;
  onToggleWorld: () => void;
  onToggleQuests: () => void;
  onSelectSensitivity: (value: number) => void;
  onSelectQuality: (tier: QualityTier) => void;
  onToggleMute: () => void;
  onResetCamera: () => void;
  onPause: () => void;
}

/**
 * Low-occlusion world-matched HUD keeping the entire bottom thumb zone free for
 * the virtual joystick, Sprint, Cast, and Jump controls on mobile Android screens.
 * Scene Controls (Camera Sensitivity, Render Quality) expand cleanly below the
 * top-right utility row with solid rgba backing (zero backdrop-filter).
 */
export function GameHud({
  snapshot,
  controlsOpen,
  forgeOpen,
  combatTestOpen,
  progressionOpen,
  worldOpen,
  questsOpen,
  onToggleControls,
  onOpenForge,
  onToggleCombatTest,
  onToggleProgression,
  onToggleWorld,
  onToggleQuests,
  onSelectSensitivity,
  onSelectQuality,
  onToggleMute,
  onResetCamera,
  onPause,
}: GameHudProps) {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between safe-top safe-bottom safe-x">
      {/* Perimeter Top Row */}
      <div className="flex flex-col items-end gap-2 w-full">
        <div className="flex items-start justify-between gap-2 w-full">
          <div className="pt-1.5 sm:pt-1 pl-0.5 min-w-0">
            <div className="font-display text-[13px] sm:text-lg font-semibold tracking-wide text-[#f7f2e8] hud-text-shadow leading-none whitespace-nowrap">
              Arcane Foundry
            </div>
            <div className="text-[10px] sm:text-xs text-[#efe7d6] hud-text-shadow mt-1 tabular-nums whitespace-nowrap truncate">
              <span className="hidden sm:inline">
                {snapshot.activeArena === 'sanctum'
                  ? snapshot.world.currentRegionName
                  : snapshot.bossHud.arenaName || 'Boss Arena'}{' '}
                ·{' '}
              </span>
              {Math.round(snapshot.viewportWidth)}×{Math.round(snapshot.viewportHeight)} ·{' '}
              {snapshot.effectiveDpr.toFixed(1)}x DPR
            </div>
          </div>

          {/* Utility buttons (>=44px tap target on touchscreens) */}
          <div className="flex flex-wrap justify-end items-center gap-1 sm:gap-2 pointer-events-auto shrink-0 max-w-[78vw] sm:max-w-none">
            <button
              type="button"
              tabIndex={-1}
              data-testid="open-forge-button"
              aria-label="Open Spell Forge"
              aria-pressed={forgeOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenForge();
              }}
              className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3.5 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 border font-semibold text-[11px] sm:text-xs tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                forgeOpen
                  ? 'bg-[#359ca3] border-[#a8f5f9] text-[#0c1622]'
                  : 'bg-[#21334a]/90 hover:bg-[#2a425e] border-[#6ce5ec]/65 text-[#eafcff]'
              }`}
            >
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f5b041] shrink-0" />
              <span className="hidden sm:inline">Spell Forge</span>
              <span className="sm:hidden">Forge</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="open-combat-test-button"
              aria-label="Combat Test Arena"
              aria-pressed={combatTestOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCombatTest();
              }}
              className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 border font-semibold text-[11px] sm:text-xs tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                combatTestOpen
                  ? 'bg-[#b84a40] border-[#ffaaa0] text-white'
                  : 'bg-[#2a1f24]/90 hover:bg-[#3a2830] border-[#e07b6c]/55 text-[#ffece8]'
              }`}
            >
              <Swords className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f29182] shrink-0" />
              <span className="hidden sm:inline">Combat</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="open-world-button"
              aria-label="World Regions"
              aria-pressed={worldOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleWorld();
              }}
              className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 border font-semibold text-[11px] sm:text-xs tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                worldOpen
                  ? 'bg-[#359ca3] border-[#a8f5f9] text-[#0c1622]'
                  : 'bg-[#172836]/90 hover:bg-[#1f3649] border-[#6ce5ec]/50 text-[#e4fbff]'
              }`}
            >
              <Compass className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#6ce5ec] shrink-0" />
              <span className="hidden sm:inline">World</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="open-quests-button"
              aria-label="Quest Ledger"
              aria-pressed={questsOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleQuests();
              }}
              className={`relative min-h-[44px] sm:min-h-[40px] px-2 sm:px-3 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 border font-semibold text-[11px] sm:text-xs tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                questsOpen
                  ? 'bg-[#c49a52] border-[#f0d8a8] text-[#111924]'
                  : 'bg-[#1b2738]/90 hover:bg-[#24344b] border-[#c49a52]/55 text-[#f7f2e8]'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f5cf6e] shrink-0" />
              <span className="hidden sm:inline">Quests</span>
              {(snapshot.narrative.claimableQuestCount > 0 ||
                snapshot.narrative.availableQuestCount > 0) && (
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full absolute top-1 right-1 ${
                    snapshot.narrative.claimableQuestCount > 0
                      ? 'bg-[#f5cf6e]'
                      : 'bg-[#6ce5ec]'
                  }`}
                />
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="open-progression-button"
              aria-label="Open Progression"
              aria-pressed={progressionOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleProgression();
              }}
              className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 border font-semibold text-[11px] sm:text-xs tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                progressionOpen
                  ? 'bg-[#c49a52] border-[#f0d8a8] text-[#111924]'
                  : 'bg-[#1c2330]/90 hover:bg-[#273145] border-[#c49a52]/55 text-[#f7f2e8]'
              }`}
            >
              <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f5cf6e] shrink-0" />
              <span className="hidden sm:inline">Lv {snapshot.progression.level}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Scene Controls"
              aria-expanded={controlsOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleControls();
              }}
              className={`w-11 h-11 sm:w-10 sm:h-10 rounded-md flex items-center justify-center border transition-colors cursor-pointer ${
                controlsOpen
                  ? 'bg-[#c49a52] border-[#ecd5a4] text-[#141d29]'
                  : 'bg-[#182435]/85 hover:bg-[#223248]/95 border-[#c49a52]/45 text-[#f4efe6]'
              }`}
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={snapshot.muted ? 'Unmute audio' : 'Mute audio'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-md flex items-center justify-center bg-[#182435]/85 hover:bg-[#223248]/95 border border-[#c49a52]/45 text-[#f4efe6] transition-colors cursor-pointer"
            >
              {snapshot.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Reset camera view"
              onClick={(e) => {
                e.currentTarget.blur();
                onResetCamera();
              }}
              className="hidden sm:flex w-10 h-10 rounded-md items-center justify-center bg-[#182435]/85 hover:bg-[#223248]/95 border border-[#c49a52]/45 text-[#f4efe6] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-md flex items-center justify-center bg-[#182435]/85 hover:bg-[#223248]/95 border border-[#c49a52]/45 text-[#f4efe6] transition-colors cursor-pointer"
            >
              <Pause className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Collapsible Scene Settings Panel (anchored top-right, clear of joystick & thumb arc) */}
        {controlsOpen && (
          <div className="pointer-events-auto w-full max-w-[310px] rounded-lg bg-[#162131]/94 border border-[#c49a52]/50 p-3.5 shadow-[0_12px_32px_rgba(8,12,20,0.58)]">
            <div className="flex flex-col gap-3">
              {/* First-Person Look Sensitivity */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-[#d8cdb8]">
                  <label htmlFor="camera-sensitivity-slider" className="font-medium tracking-wide">
                    Look Sensitivity
                  </label>
                  <span className="tabular-nums text-[#f4efe6]">
                    {Math.round((snapshot.cameraSensitivity / 0.0052) * 100)}%
                  </span>
                </div>
                <input
                  id="camera-sensitivity-slider"
                  type="range"
                  min={0.002}
                  max={0.012}
                  step={0.0004}
                  value={snapshot.cameraSensitivity}
                  onChange={(e) => onSelectSensitivity(Number(e.target.value))}
                  className="w-full h-7 accent-[#c49a52] cursor-pointer"
                />
              </div>

              {/* Rendering Quality Tier */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[#d8cdb8] tracking-wide">
                  Render Quality
                </span>
                <div className="flex items-center gap-1 p-1 rounded-md bg-[#0f1722]/90">
                  {QUALITY_ORDER.map((tier) => {
                    const active = snapshot.quality === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        aria-pressed={active}
                        title={QUALITY_PRESETS[tier].description}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSelectQuality(tier);
                        }}
                        className={`min-h-[38px] sm:min-h-[34px] flex-1 px-2 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#359ca3] text-[#0f1722]'
                            : 'text-[#d9d2c4] hover:text-white hover:bg-[#1e2d40]'
                        }`}
                      >
                        {QUALITY_PRESETS[tier].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetCamera();
                }}
                className="sm:hidden min-h-[40px] w-full rounded-md bg-[#223247] hover:bg-[#2c405a] text-[#f4efe6] font-medium text-xs border border-[#c49a52]/35 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset View &amp; Position
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
