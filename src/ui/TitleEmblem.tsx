/**
 * Bespoke inline SVG crest & typographic lockup for Arcane Foundry.
 * Uses brass, ivory, and dark slate outer strokes matching the 3D Sanctum world.
 */
export function TitleEmblem() {
  return (
    <div className="flex flex-col items-center select-none">
      <svg
        width="68"
        height="68"
        viewBox="0 0 68 68"
        fill="none"
        aria-hidden="true"
        className="mb-3 drop-shadow-[0_4px_12px_rgba(12,18,28,0.65)]"
      >
        <circle cx="34" cy="34" r="28" stroke="#c8a15d" strokeWidth="2" opacity="0.92" />
        <circle cx="34" cy="34" r="22" stroke="#182334" strokeWidth="4" opacity="0.6" />
        <circle cx="34" cy="34" r="22" stroke="#6ce5ec" strokeWidth="1.25" opacity="0.85" />
        <path
          d="M34 8L40 28L60 34L40 40L34 60L28 40L8 34L28 28L34 8Z"
          fill="#1b293b"
          stroke="#c8a15d"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M34 18L42 34L34 50L26 34L34 18Z"
          fill="#359ca3"
          stroke="#e8f9f8"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="34" cy="34" r="3.2" fill="#f7f0e2" />
      </svg>

      <h1
        className="font-display text-[clamp(2rem,5.5vw,3.4rem)] font-bold tracking-[0.06em] text-[#f8f3ea] leading-tight text-center"
        style={{
          textShadow:
            '0 2px 6px rgba(14, 21, 32, 0.88), 0 6px 24px rgba(14, 21, 32, 0.55)',
        }}
      >
        Arcane Foundry
      </h1>
    </div>
  );
}
