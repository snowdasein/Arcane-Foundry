import { Award, CheckCircle2, Circle, Lock, ScrollText, X } from 'lucide-react';
import type { NarrativeSnapshot, QuestId, QuestSnapshot } from '../narrative/NarrativeTypes';

interface QuestPanelProps {
  narrative: NarrativeSnapshot;
  panelOpen: boolean;
  showTracker: boolean;
  onOpenPanel: () => void;
  onClosePanel: () => void;
  onAcceptQuest: (questId: QuestId) => void;
  onClaimReward: (questId: QuestId) => void;
}

function QuestCard({
  quest,
  onAcceptQuest,
  onClaimReward,
}: {
  quest: QuestSnapshot;
  onAcceptQuest: (questId: QuestId) => void;
  onClaimReward: (questId: QuestId) => void;
}) {
  const isClaimable = quest.state === 'completed';
  const isActive = quest.state === 'active';
  const isAvailable = quest.state === 'available';
  const isClaimed = quest.state === 'claimed';

  return (
    <div
      data-testid={`quest-card-${quest.id}`}
      className={`rounded-md border p-2.5 flex flex-col gap-2 ${
        isClaimable
          ? 'bg-[#2c2514]/95 border-[#f5cf6e]/80'
          : isActive
            ? 'bg-[#132634]/95 border-[#6ce5ec]/55'
            : isAvailable
              ? 'bg-[#1b2434]/95 border-[#c49a52]/55'
              : isClaimed
                ? 'bg-[#121c26]/80 border-[#6ce5ec]/25 opacity-80'
                : 'bg-[#14171f]/80 border-[#59515e]/40 opacity-70'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#f7f2e8] leading-snug">{quest.title}</div>
          <div className="text-[11px] text-[#c7c0b0] leading-snug mt-0.5">{quest.description}</div>
        </div>
        <span
          className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border shrink-0 ${
            isClaimable
              ? 'bg-[#423415] border-[#f5cf6e]/80 text-[#fff1c2]'
              : isActive
                ? 'bg-[#14333d] border-[#6ce5ec]/65 text-[#aef7fb]'
                : isAvailable
                  ? 'bg-[#2e2618] border-[#c49a52]/65 text-[#f2d699]'
                  : isClaimed
                    ? 'bg-[#16282e] border-[#6ce5ec]/35 text-[#8fd9de]'
                    : 'bg-[#1c1a21] border-[#615966]/45 text-[#a19aa8]'
          }`}
        >
          {isClaimable
            ? 'Claim'
            : isClaimed
              ? 'Done'
              : quest.state === 'locked'
                ? 'Locked'
                : quest.state}
        </span>
      </div>

      {/* Objectives */}
      <div className="flex flex-col gap-1">
        {quest.objectives.map((obj) => (
          <div
            key={obj.id}
            className="flex items-center justify-between gap-2 text-[11px] leading-tight"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {obj.done ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#6ce5ec] shrink-0" />
              ) : quest.state === 'locked' ? (
                <Lock className="w-3 h-3 text-[#9a92a1] shrink-0" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-[#cbbda4]/75 shrink-0" />
              )}
              <span className={obj.done ? 'line-through text-[#9fb9bd]' : 'text-[#eae3d6]'}>
                {obj.label}
              </span>
            </div>
            <span className="tabular-nums text-[10px] font-semibold text-[#d7cfbf] shrink-0">
              {obj.current}/{obj.required}
            </span>
          </div>
        ))}
      </div>

      {/* Reward & Action */}
      <div className="pt-1 border-t border-[#c49a52]/20 flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10px] font-medium text-[#f5cf6e] flex items-center gap-1">
          <Award className="w-3 h-3 shrink-0" />
          {quest.reward.label}
        </span>
        {isAvailable && quest.canAccept && (
          <button
            type="button"
            data-testid={`quest-accept-${quest.id}`}
            onClick={() => onAcceptQuest(quest.id)}
            className="min-h-[38px] sm:min-h-[32px] px-3 rounded bg-[#1d4a54] hover:bg-[#26606d] border border-[#6ce5ec]/75 text-[#eaffff] text-[11px] font-semibold cursor-pointer"
          >
            Accept
          </button>
        )}
        {isClaimable && quest.canClaim && (
          <button
            type="button"
            data-testid={`quest-claim-${quest.id}`}
            onClick={() => onClaimReward(quest.id)}
            className="min-h-[38px] sm:min-h-[32px] px-3 rounded bg-[#c49a52] hover:bg-[#d8ad62] border border-[#f7df9d] text-[#111924] text-[11px] font-bold cursor-pointer"
          >
            Claim Reward
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Compact quest UI:
 * - Tiny non-obstructive tracked quest strip (top-left under title, only when active/claimable)
 * - Collapsible Quest Log drawer (desktop [J] or HUD Quests button, solid rgba, >=44px mobile buttons)
 */
export function QuestPanel({
  narrative,
  panelOpen,
  showTracker,
  onOpenPanel,
  onClosePanel,
  onAcceptQuest,
  onClaimReward,
}: QuestPanelProps) {
  const tracked = narrative.trackedQuest;

  return (
    <>
      {/* Minimal top-left active/claimable quest objective strip (never blocks controls) */}
      {showTracker && !panelOpen && tracked && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="quest-tracker-strip"
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenPanel();
          }}
          className="fixed left-3 top-[58px] sm:top-[64px] z-10 pointer-events-auto max-w-[min(62vw,250px)] rounded-md bg-[#131e2c]/86 hover:bg-[#1a293c]/92 border border-[#c49a52]/45 px-2.5 py-1.5 text-left shadow-[0_6px_18px_rgba(6,10,18,0.45)] cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#f5cf6e] leading-none">
            <ScrollText className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {tracked.state === 'completed' ? 'Reward Ready' : tracked.title}
            </span>
          </div>
          {tracked.state === 'completed' ? (
            <div className="text-[11px] text-[#fff2cc] mt-1 truncate">
              Tap or press J to claim reward
            </div>
          ) : (
            <div className="flex flex-col gap-0.5 mt-1">
              {tracked.objectives.slice(0, 2).map((obj) => (
                <div
                  key={obj.id}
                  className={`text-[10px] leading-tight flex items-center justify-between gap-2 ${
                    obj.done ? 'text-[#7fd6db] line-through' : 'text-[#ece5d8]'
                  }`}
                >
                  <span className="truncate">{obj.label}</span>
                  <span className="tabular-nums shrink-0 opacity-90">
                    {obj.current}/{obj.required}
                  </span>
                </div>
              ))}
            </div>
          )}
        </button>
      )}

      {/* Collapsible Quest Log Drawer */}
      {panelOpen && (
        <div
          data-testid="quest-panel"
          className="fixed left-1/2 -translate-x-1/2 top-[60px] sm:left-auto sm:translate-x-0 sm:right-3 sm:top-[58px] z-30 pointer-events-auto w-[min(94vw,364px)] max-h-[72vh] overflow-y-auto rounded-lg bg-[#141f2e]/96 border border-[#c49a52]/60 shadow-[0_14px_36px_rgba(6,10,18,0.7)] text-[#f7f2e8]"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#c49a52]/30">
            <div className="flex items-center gap-2 min-w-0">
              <ScrollText className="w-4 h-4 text-[#f5cf6e] shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold leading-tight truncate">
                  Quest Ledger
                </div>
                <div className="text-[10px] text-[#cbbda4] truncate">
                  {narrative.activeQuestCount} active · {narrative.claimableQuestCount} claimable ·{' '}
                  {narrative.claimedQuestCount}/{narrative.quests.length} completed
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close Quest Ledger"
              onClick={onClosePanel}
              className="w-9 h-9 rounded flex items-center justify-center bg-[#1e2d40] hover:bg-[#2a3f57] border border-[#c49a52]/35 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3.5 flex flex-col gap-2.5">
            {narrative.saveBlockedByFutureVersion && (
              <p className="text-[10px] text-[#f5b971] rounded border border-[#f5b971]/40 bg-[#2c2114] px-2.5 py-1.5">
                Newer quest save detected; saving paused to preserve original data.
              </p>
            )}
            {narrative.quests.map((quest) => (
              <QuestCard
                key={quest.id}
                quest={quest}
                onAcceptQuest={onAcceptQuest}
                onClaimReward={onClaimReward}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}
