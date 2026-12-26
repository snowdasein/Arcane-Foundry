export function LoadingOverlay() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-40 flex flex-col items-center justify-center p-6 bg-[#16202e] text-[#f4efe6]"
    >
      <div className="w-10 h-10 rounded-full border-2 border-[#c49a52]/30 border-t-[#6ce5ec] animate-spin mb-4" />
      <p className="font-display text-lg tracking-wider text-[#f4efe6]">Arcane Foundry</p>
      <p className="text-xs text-[#b8c4d2] mt-1.5">Preparing 3D sanctum environment…</p>
    </div>
  );
}
