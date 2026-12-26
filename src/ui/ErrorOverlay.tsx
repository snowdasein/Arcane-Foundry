interface ErrorOverlayProps {
  message: string;
  onRetry: () => void;
}

export function ErrorOverlay({ message, onRetry }: ErrorOverlayProps) {
  return (
    <div
      role="alert"
      className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#16202e] text-[#f4efe6]"
    >
      <div className="w-full max-w-sm rounded-lg bg-[#1b293b] border border-[#c49a52]/50 p-6 text-center shadow-2xl">
        <h2 className="font-display text-xl font-semibold text-[#f7f2e8] mb-2">
          3D Renderer Unavailable
        </h2>
        <p className="text-sm text-[#c8d1dc] leading-relaxed mb-6">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[46px] px-6 py-2.5 rounded-md bg-[#c49a52] hover:bg-[#d4ac64] text-[#141d29] font-semibold text-sm transition-colors cursor-pointer"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
