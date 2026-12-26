interface PauseModalProps {
  onResume: () => void;
  onOpenForge: () => void;
  onReset: () => void;
  onTitle: () => void;
}

/**
 * Focused Pause modal matching the Sanctum world palette.
 */
export function PauseModal({ onResume, onOpenForge, onReset, onTitle }: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0d141e]/68"
    >
      <div className="w-full max-w-xs sm:max-w-sm rounded-lg bg-[#172333] border border-[#c49a52]/55 p-6 shadow-2xl text-center">
        <h2
          id="pause-modal-title"
          className="font-display text-2xl font-semibold text-[#f7f2e8] tracking-wide mb-2"
        >
          Paused
        </h2>
        <p className="text-xs text-[#c8d1dc] mb-6">
          First-person arena · simulation paused
        </p>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResume();
            }}
            className="min-h-[46px] w-full rounded-md bg-[#c49a52] hover:bg-[#d4ac64] text-[#141d29] font-semibold text-sm transition-colors cursor-pointer"
          >
            Resume
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenForge();
            }}
            className="min-h-[44px] w-full rounded-md bg-[#234352] hover:bg-[#2b5466] text-[#eafcff] font-medium text-sm border border-[#6ce5ec]/45 transition-colors cursor-pointer"
          >
            Open Spell Forge
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReset();
            }}
            className="min-h-[44px] w-full rounded-md bg-[#223247] hover:bg-[#2c405a] text-[#f4efe6] font-medium text-sm border border-[#c49a52]/30 transition-colors cursor-pointer"
          >
            Reset Position &amp; View
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTitle();
            }}
            className="min-h-[44px] w-full rounded-md bg-transparent hover:bg-[#223247]/70 text-[#d8cdb8] font-medium text-sm border border-[#d8cdb8]/25 transition-colors cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}
