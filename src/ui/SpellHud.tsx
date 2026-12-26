import {
  Flame,
  Heart,
  Mountain,
  RotateCcw,
  Shield,
  Snowflake,
  Sparkles,
  Sun,
  Wind,
  Zap,
  Moon,
  Droplets,
} from 'lucide-react';
import { getElementDefinition } from '../magic/ElementSystem';
import type { ElementId, SpellDefinition } from '../magic/types';
import { FORGE_PREVIEW_SPELL_ID } from '../magic-editor/spellEditor';

export interface SpellHudDomRefs {
  manaFill: HTMLDivElement | null;
  manaText: HTMLSpanElement | null;
  hpFill: HTMLDivElement | null;
  hpText: HTMLSpanElement | null;
  shieldFill: HTMLDivElement | null;
  shieldBadge: HTMLSpanElement | null;
  chargeContainer: HTMLDivElement | null;
  chargeFill: HTMLDivElement | null;
  chargeLabel: HTMLSpanElement | null;
  spellCooldownOverlays: Record<string, HTMLDivElement | null>;
  spellCooldownTexts: Record<string, HTMLSpanElement | null>;
  spellButtons: Record<string, HTMLButtonElement | null>;
  targetLabels: Record<
    string,
    {
      root: HTMLDivElement | null;
      hpFill: HTMLDivElement | null;
      hpText: HTMLSpanElement | null;
      statusText: HTMLSpanElement | null;
      damageText: HTMLSpanElement | null;
    }
  >;
}

interface SpellHudProps {
  spells: readonly SpellDefinition[];
  targetIds: readonly { id: string; name: string }[];
  selectedSpellId: string;
  onSelectSpell: (spellId: string) => void;
  onResetTargets: () => void;
  showResetTargets?: boolean;
  refs: React.MutableRefObject<SpellHudDomRefs>;
}

function ElementIcon({ element, className }: { element: ElementId; className?: string }) {
  switch (element) {
    case 'fire':
      return <Flame className={className} />;
    case 'water':
      return <Droplets className={className} />;
    case 'ice':
      return <Snowflake className={className} />;
    case 'lightning':
      return <Zap className={className} />;
    case 'earth':
      return <Mountain className={className} />;
    case 'wind':
      return <Wind className={className} />;
    case 'arcane':
      return <Sparkles className={className} />;
    case 'light':
      return <Sun className={className} />;
    case 'darkness':
      return <Moon className={className} />;
  }
}

/**
 * High-performance Magic HUD:
 * - React renders static shells once; GameEngine updates mana, cooldown sweeps,
 *   charge gauge, and projected target HP/status labels directly via DOM refs
 *   so 60Hz updates cause zero React re-renders.
 * - Avoids backdrop-filter over active WebGL and keeps every target accessible
 *   on both 390×844 portrait phones and 844×390 landscape phones.
 */
export function SpellHud({
  spells,
  targetIds,
  selectedSpellId,
  onSelectSpell,
  onResetTargets,
  showResetTargets = true,
  refs,
}: SpellHudProps) {
  const ensureTargetSlot = (id: string) => {
    if (!refs.current.targetLabels[id]) {
      refs.current.targetLabels[id] = {
        root: null,
        hpFill: null,
        hpText: null,
        statusText: null,
        damageText: null,
      };
    }
    return refs.current.targetLabels[id];
  };

  return (
    <div className="fixed inset-0 z-[12] pointer-events-none select-none">
      {/* Projected 3D Training Target HP / Damage / Status Labels */}
      {targetIds.map((t) => (
        <div
          key={t.id}
          ref={(el) => {
            ensureTargetSlot(t.id).root = el;
          }}
          data-testid={`target-label-${t.id}`}
          className="fixed top-0 left-0 -translate-x-1/2 -translate-y-full pointer-events-none flex flex-col items-center gap-0.5 will-change-transform"
          style={{ opacity: 0 }}
        >
          <span
            ref={(el) => {
              ensureTargetSlot(t.id).damageText = el;
            }}
            className="text-xs font-extrabold tracking-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] min-h-[14px]"
          />
          <span
            ref={(el) => {
              ensureTargetSlot(t.id).statusText = el;
            }}
            className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#141d29]/88 text-[#ffe6a8] border border-[#c49a52]/40 hidden"
          />
          <div className="min-w-[82px] bg-[#141d29]/88 border border-[#c49a52]/55 rounded px-1.5 py-0.5 shadow-sm">
            <div className="flex items-center justify-between gap-2 text-[8px] font-semibold text-[#ede6d8] leading-none mb-0.5">
              <span className="whitespace-nowrap">{t.name}</span>
              <span
                ref={(el) => {
                  ensureTargetSlot(t.id).hpText = el;
                }}
                className="tabular-nums text-[#c8d1dc] whitespace-nowrap"
              >
                100%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-sm bg-[#273446] overflow-hidden">
              <div
                ref={(el) => {
                  ensureTargetSlot(t.id).hpFill = el;
                }}
                className="h-full bg-[#e05d4f] transition-[width] duration-75"
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </div>
      ))}

      {/* Top-left compact Resource Bars + Reset Targets (nested under brand title, or below BossHud on narrow portrait boss fights) */}
      <div
        data-testid="player-vitals-hud"
        className={`fixed left-3 sm:left-4 flex flex-col gap-1.5 pointer-events-none ${
          showResetTargets
            ? 'top-[56px] sm:top-[60px]'
            : 'top-[calc(max(12px,env(safe-area-inset-top))+128px)] sm:top-[60px]'
        }`}
        style={{ maxWidth: '176px' }}
      >
        <div className="w-[162px] sm:w-[176px] rounded-md bg-[#141d29]/86 border border-[#c49a52]/45 px-2.5 py-1.5 shadow-[0_4px_12px_rgba(8,12,20,0.38)]">
          {/* Player Health */}
          <div className="flex items-center justify-between text-[10px] font-semibold text-[#f4efe6] leading-none mb-1">
            <span className="flex items-center gap-1">
              <Heart className="w-2.5 h-2.5 text-[#f07668]" />
              HP
            </span>
            <span className="flex items-center gap-1 tabular-nums">
              <span
                ref={(el) => {
                  refs.current.hpText = el;
                }}
              >
                100/100
              </span>
              <span
                ref={(el) => {
                  refs.current.shieldBadge = el;
                }}
                className="hidden items-center gap-0.5 text-[9px] text-[#f5cf6e] font-bold"
              >
                <Shield className="w-2.5 h-2.5" />
                0
              </span>
            </span>
          </div>
          <div className="w-full h-1.5 rounded-sm bg-[#253244] overflow-hidden mb-1">
            <div
              ref={(el) => {
                refs.current.hpFill = el;
              }}
              data-testid="hp-bar-fill"
              className="h-full bg-[#df6557] transition-[width] duration-75"
              style={{ width: '100%' }}
            />
          </div>
          {/* Shield Absorption Bar */}
          <div className="w-full h-1 rounded-sm bg-[#1b2938] overflow-hidden mb-1.5">
            <div
              ref={(el) => {
                refs.current.shieldFill = el;
              }}
              data-testid="shield-bar-fill"
              className="h-full bg-gradient-to-r from-[#4fb8ff] to-[#a9e8ff] transition-[width] duration-75"
              style={{ width: '0%' }}
            />
          </div>

          {/* Mana Resource Pool */}
          <div className="flex items-center justify-between text-[10px] font-semibold text-[#d9f8f8] leading-none mb-1">
            <span className="flex items-center gap-1">
              <Sparkles className="w-2.5 h-2.5 text-[#48dce6]" />
              Mana
            </span>
            <span
              ref={(el) => {
                refs.current.manaText = el;
              }}
              data-testid="mana-value"
              className="tabular-nums"
            >
              100/100
            </span>
          </div>
          <div className="w-full h-2 rounded-sm bg-[#1f2e42] overflow-hidden border border-[#48dce6]/25">
            <div
              ref={(el) => {
                refs.current.manaFill = el;
              }}
              className="h-full bg-gradient-to-r from-[#2c8fb8] to-[#5ee6ee]"
              style={{ width: '100%' }}
            />
          </div>
        </div>

        {showResetTargets && (
          <button
            type="button"
            data-testid="reset-targets-button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onResetTargets}
            style={{ touchAction: 'none' }}
            className="pointer-events-auto self-start inline-flex items-center gap-1.5 rounded-md bg-[#162131]/88 border border-[#c49a52]/50 hover:border-[#6ce5ec]/70 px-2.5 py-1 text-[10px] font-semibold text-[#f4efe6] shadow-sm transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#c49a52]" />
            Reset Targets
          </button>
        )}
      </div>

      {/* Active Charge / Channel Gauge */}
      <div
        ref={(el) => {
          refs.current.chargeContainer = el;
        }}
        data-testid="cast-charge-bar"
        className="fixed left-1/2 -translate-x-1/2 bottom-[210px] sm:bottom-[82px] w-[180px] sm:w-[210px] rounded-md bg-[#141d29]/90 border border-[#6ce5ec]/55 px-2.5 py-1.5 shadow-md hidden"
      >
        <div className="flex items-center justify-between text-[10px] font-semibold text-[#e6fcff] mb-1">
          <span
            ref={(el) => {
              refs.current.chargeLabel = el;
            }}
          >
            Charging…
          </span>
        </div>
        <div className="w-full h-2 rounded-sm bg-[#223247] overflow-hidden">
          <div
            ref={(el) => {
              refs.current.chargeFill = el;
            }}
            className="h-full bg-gradient-to-r from-[#48dce6] to-[#f4cf73]"
            style={{ width: '0%' }}
          />
        </div>
      </div>

      {/* Dynamic Spell Selector Strip (8 initial + player-forged custom spells)
          - Portrait phones (<640px): Positioned cleanly above joystick/action buttons
          - Landscape phones & desktop (>=640px): Centered along bottom between controls */}
      <div
        className="fixed left-1/2 -translate-x-1/2 bottom-[154px] sm:bottom-4 max-w-[calc(100vw-16px)] sm:max-w-[calc(100vw-296px)] overflow-x-auto no-scrollbar px-1 py-0.5 flex items-center gap-1 sm:gap-1.5 pointer-events-auto"
        style={{
          paddingBottom: 'max(2px, env(safe-area-inset-bottom))',
          touchAction: 'pan-x',
        }}
        role="toolbar"
        aria-label="Spell bar"
      >
        {spells.map((spell, idx) => {
          const elem = getElementDefinition(spell.element);
          const secElem = spell.fusionMeta?.secondaryElement
            ? getElementDefinition(spell.fusionMeta.secondaryElement)
            : null;
          const isSelected = spell.id === selectedSpellId;
          const isFused = Boolean(spell.fusionMeta) || spell.id.startsWith('fused_');
          const isCustom =
            spell.id.startsWith('custom_') || isFused || spell.id === FORGE_PREVIEW_SPELL_ID;
          const stripeStyle = secElem
            ? {
                backgroundImage: `linear-gradient(90deg, ${elem.palette.uiAccent} 0%, ${secElem.palette.uiAccent} 100%)`,
              }
            : { backgroundColor: elem.palette.uiAccent };
          return (
            <button
              key={spell.id}
              type="button"
              ref={(el) => {
                refs.current.spellButtons[spell.id] = el;
              }}
              data-testid={`spell-slot-${spell.id}`}
              data-selected={isSelected ? 'true' : 'false'}
              data-fused={isFused ? 'true' : 'false'}
              aria-label={`${spell.name} (${spell.manaCost} mana)`}
              title={`${idx < 9 ? `${idx + 1}: ` : ''}${spell.name} — ${spell.manaCost} mana`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelectSpell(spell.id)}
              className={`relative shrink-0 overflow-hidden w-[42px] h-[46px] sm:w-[54px] sm:h-[58px] rounded-md border flex flex-col items-center justify-center transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#1f3149]/95 border-[#6ce5ec] shadow-[0_0_0_1px_rgba(108,229,236,0.55),0_4px_12px_rgba(0,0,0,0.45)]'
                  : isCustom
                    ? 'bg-[#18283a]/90 border-[#6ce5ec]/45 hover:border-[#6ce5ec]/85'
                    : 'bg-[#141d29]/86 border-[#c49a52]/40 hover:border-[#c49a52]/80'
              }`}
            >
              {/* Element accent top stripe (dual-element gradient for fused spells) */}
              <span
                aria-hidden="true"
                className="absolute top-0 left-0 right-0 h-[3px]"
                style={stripeStyle}
              />

              {/* Desktop hotkey hint (1–9) */}
              {idx < 9 && (
                <span
                  aria-hidden="true"
                  className="hidden sm:block absolute top-1 left-1 text-[8px] font-bold text-[#c8d1dc]/75 leading-none"
                >
                  {idx + 1}
                </span>
              )}

              {/* Subtle marker for player-forged custom spells */}
              {isCustom && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#f5cf6e]"
                />
              )}

              <ElementIcon
                element={spell.element}
                className="w-4 h-4 sm:w-5 sm:h-5 mb-0.5 shrink-0"
              />
              <span className="text-[8.5px] sm:text-[9.5px] font-semibold text-[#f4efe6] leading-none truncate max-w-[38px] sm:max-w-[50px]">
                {spell.shortLabel}
              </span>

              {/* Cooldown vertical curtain overlay */}
              <div
                ref={(el) => {
                  refs.current.spellCooldownOverlays[spell.id] = el;
                }}
                aria-hidden="true"
                className="absolute bottom-0 left-0 right-0 bg-[#080d14]/86 pointer-events-none"
                style={{ height: '0%' }}
              />
              <span
                ref={(el) => {
                  refs.current.spellCooldownTexts[spell.id] = el;
                }}
                className="absolute inset-0 flex items-center justify-center pb-3.5 sm:pb-4 text-[11px] font-extrabold text-[#fff6dc] tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,1)] pointer-events-none"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
