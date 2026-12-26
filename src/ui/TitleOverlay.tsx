import { TitleEmblem } from './TitleEmblem';

interface TitleOverlayProps {
  onStart: () => void;
}

/**
 * Full-viewport Title Screen layered over the live 3D Sanctum Courtyard camera orbit.
 * Places the title emblem in the calm upper sky and the primary Start button near
 * the lower safe margin so the mage and Sun-Gate Obelisk remain unobstructed.
 */
export function TitleOverlay({ onStart }: TitleOverlayProps) {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between items-center safe-top safe-bottom safe-x">
      {/* Upper sky calm negative space */}
      <div className="pt-4 sm:pt-8 md:pt-10 flex flex-col items-center">
        <TitleEmblem />
      </div>

      {/* Bottom safe area CTA & flat control hint */}
      <div className="relative w-full flex flex-col items-center gap-3.5 pt-10 pb-2 sm:pb-5">
        <div
          aria-hidden="true"
          className="fixed inset-x-0 bottom-0 h-36 -z-10 pointer-events-none"
          style={{
            background:
              'linear-gradient(to top, rgba(16, 24, 36, 0.72) 0%, rgba(16, 24, 36, 0.28) 55%, rgba(16, 24, 36, 0) 100%)',
          }}
        />
        <button
          type="button"
          data-start="true"
          onClick={(e) => {
            e.currentTarget.blur();
            onStart();
          }}
          className="pointer-events-auto min-h-[48px] min-w-[200px] px-8 py-3 rounded-md bg-[#c49a52] hover:bg-[#d4ac64] active:bg-[#b08742] text-[#141d29] font-semibold text-base tracking-wide border border-[#ecd5a4]/70 shadow-[0_6px_22px_rgba(10,16,26,0.5)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6ce5ec] cursor-pointer whitespace-nowrap shrink-0"
        >
          Enter Arena
        </button>

        <p className="text-xs sm:text-[13px] font-medium text-[#f7f2e8] hud-text-shadow text-center tracking-wide">
          WASD / Joystick Move · Mouse / Drag Look · Click / Cast · B Spell Forge · Space Jump · Esc Pause
        </p>
      </div>
    </div>
  );
}
