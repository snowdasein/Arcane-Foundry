import { useState } from 'react';
import { Award, CheckCircle2, MessageSquare, X } from 'lucide-react';
import type { ActiveDialogueSnapshot, DialogueChoiceId } from '../narrative/NarrativeTypes';

interface DialogueOverlayProps {
  dialogue: ActiveDialogueSnapshot;
  onSelectChoice: (choiceId: DialogueChoiceId) => void;
  onClose: () => void;
}

/**
 * Compact, mobile-safe NPC dialogue overlay styled in the existing Arcane Foundry
 * palette (solid rgba surface, zero backdrop-filter, >=44px choice tap targets).
 * Unmounts completely when closed so mobile controls and camera look stay clear.
 */
export function DialogueOverlay({
  dialogue,
  onSelectChoice,
  onClose,
}: DialogueOverlayProps) {
  const [busyChoiceId, setBusyChoiceId] = useState<string | null>(null);

  const handleChoice = (choiceId: DialogueChoiceId) => {
    if (busyChoiceId !== null) return;
    setBusyChoiceId(choiceId);
    try {
      onSelectChoice(choiceId);
    } finally {
      window.setTimeout(() => setBusyChoiceId(null), 180);
    }
  };

  return (
    <div
      data-testid="dialogue-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Dialogue with ${dialogue.speakerName}`}
      className="fixed inset-x-0 bottom-3 sm:bottom-6 z-40 flex justify-center px-3 safe-bottom pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-[min(96vw,540px)] max-h-[72vh] overflow-y-auto rounded-xl bg-[#131d2c]/96 border border-[#c49a52]/70 shadow-[0_18px_42px_rgba(6,10,18,0.78)] text-[#f7f2e8]">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-[#c49a52]/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#1a2e3e] border border-[#6ce5ec]/60 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4 text-[#6ce5ec]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-semibold text-[#f7f2e8] leading-tight truncate">
                {dialogue.speakerName}
              </div>
              {dialogue.speakerTitle && (
                <div className="text-[11px] text-[#cbbda4] leading-tight truncate">
                  {dialogue.speakerTitle}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Dialogue"
            data-testid="dialogue-close-button"
            onClick={onClose}
            className="w-10 h-10 rounded-md flex items-center justify-center bg-[#1e2d40] hover:bg-[#2a3f57] border border-[#c49a52]/35 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body text */}
        <div className="px-4 py-3.5 text-[13px] sm:text-sm leading-relaxed text-[#ece5d8]">
          {dialogue.text}
        </div>

        {/* Choices */}
        <div className="px-4 pb-3.5 flex flex-col gap-2">
          {dialogue.choices.map((choice) => {
            const isPrimary = choice.style === 'primary';
            const isReward = choice.style === 'reward';
            const isDismiss = choice.style === 'dismiss';
            return (
              <button
                key={choice.id}
                type="button"
                disabled={busyChoiceId !== null}
                data-testid={`dialogue-choice-${choice.id}`}
                onClick={() => handleChoice(choice.id)}
                className={`min-h-[44px] w-full rounded-lg border px-3.5 py-2 text-left text-xs sm:text-[13px] font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                  isReward
                    ? 'bg-[#362b14] hover:bg-[#493a1a] border-[#f5cf6e]/85 text-[#fff4d1]'
                    : isPrimary
                      ? 'bg-[#193d45] hover:bg-[#21525c] border-[#6ce5ec]/80 text-[#e8fdff]'
                      : isDismiss
                        ? 'bg-[#17212f] hover:bg-[#202e42] border-[#c49a52]/30 text-[#cbbda4]'
                        : 'bg-[#1a293a] hover:bg-[#23374d] border-[#c49a52]/45 text-[#f7f2e8]'
                }`}
              >
                {isReward ? (
                  <Award className="w-4 h-4 text-[#f5cf6e] shrink-0" />
                ) : isPrimary ? (
                  <CheckCircle2 className="w-4 h-4 text-[#6ce5ec] shrink-0" />
                ) : null}
                <span className="leading-snug">{choice.label}</span>
              </button>
            );
          })}
          {dialogue.choices.length === 0 && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-lg border border-[#c49a52]/40 bg-[#1a293a] hover:bg-[#23374d] px-3.5 py-2 text-xs font-semibold text-[#f7f2e8] cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
