import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  GitMerge,
  Play,
  Save,
  Sparkles,
} from 'lucide-react';
import { getElementDefinition } from '../magic/ElementSystem';
import type { ElementId, SpellDefinition } from '../magic/types';
import { defaultFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { getSpellFusionGeneration } from '../spell-fusion/FusionValidator';
import { FusionPreviewCanvas } from './FusionPreviewCanvas';

interface FusionPanelProps {
  allSpells: readonly SpellDefinition[];
  onSaveFusion: (fusedSpell: SpellDefinition) => { ok: boolean; spell?: SpellDefinition; errors: string[] };
  onTestFusion: (fusedSpell: SpellDefinition) => { ok: boolean; errors: string[] };
  onPreviewElement: (element: ElementId | null) => void;
  onStatus: (kind: 'ok' | 'error', text: string) => void;
}

/**
 * Dedicated Spell Fusion workspace inside Spell Forge.
 * Driven exclusively by the deterministic SpellFusionEngine and FusionResultBuilder output.
 * Never overwrites source spells — always saves as a new unique SpellDefinition.
 */
export function FusionPanel({
  allSpells,
  onSaveFusion,
  onTestFusion,
  onPreviewElement,
  onStatus,
}: FusionPanelProps) {
  const selectableSpells = useMemo(
    () => allSpells.filter((s) => s.id !== 'forge_preview_active'),
    [allSpells],
  );

  const [baseId, setBaseId] = useState<string>(() => selectableSpells[0]?.id ?? '');
  const [catalystId, setCatalystId] = useState<string>(() => selectableSpells[2]?.id ?? selectableSpells[1]?.id ?? '');
  const [customName, setCustomName] = useState<string>('');
  const [customDescription, setCustomDescription] = useState<string>('');

  // Keep selections valid if a custom spell is deleted
  useEffect(() => {
    if (!selectableSpells.some((s) => s.id === baseId) && selectableSpells[0]) {
      setBaseId(selectableSpells[0].id);
    }
    if (!selectableSpells.some((s) => s.id === catalystId) && selectableSpells[1]) {
      setCatalystId(selectableSpells[1].id);
    }
  }, [selectableSpells, baseId, catalystId]);

  const baseSpell = useMemo(
    () => selectableSpells.find((s) => s.id === baseId) ?? null,
    [selectableSpells, baseId],
  );
  const catalystSpell = useMemo(
    () => selectableSpells.find((s) => s.id === catalystId) ?? null,
    [selectableSpells, catalystId],
  );

  const existingIds = useMemo(() => selectableSpells.map((s) => s.id), [selectableSpells]);

  // Compute deterministic fusion result for preview & actions
  const fusionResult = useMemo(
    () =>
      defaultFusionEngine.fuse(baseSpell, catalystSpell, {
        existingIds,
        customName: customName.trim() || undefined,
        customDescription: customDescription.trim() || undefined,
        timestampIso: new Date().toISOString().slice(0, 10),
      }),
    [baseSpell, catalystSpell, existingIds, customName, customDescription],
  );

  // Clear custom overrides when switching input spells so generated names refresh cleanly
  useEffect(() => {
    setCustomName('');
    setCustomDescription('');
  }, [baseId, catalystId]);

  // Tint first-person crystal to previewed fused element
  useEffect(() => {
    if (fusionResult.ok && fusionResult.spell) {
      onPreviewElement(fusionResult.spell.element);
    }
  }, [fusionResult, onPreviewElement]);

  const handleSwap = () => {
    setBaseId(catalystId);
    setCatalystId(baseId);
  };

  const handleSave = () => {
    if (!fusionResult.ok || !fusionResult.spell) {
      onStatus('error', fusionResult.errors[0] || 'Fusion is not valid.');
      return;
    }
    const res = onSaveFusion(fusionResult.spell);
    if (!res.ok) {
      onStatus('error', res.errors[0] || 'Could not save fused spell.');
      return;
    }
    if (res.spell) {
      onStatus('ok', `Fused and saved "${res.spell.name}"! Source spells were kept intact.`);
    }
  };

  const handleTest = () => {
    if (!fusionResult.ok || !fusionResult.spell) {
      onStatus('error', fusionResult.errors[0] || 'Fix compatibility issues before testing.');
      return;
    }
    const res = onTestFusion(fusionResult.spell);
    if (!res.ok) {
      onStatus('error', res.errors[0] || 'Could not start fusion test.');
    }
  };

  const preview = fusionResult.preview ?? null;

  return (
    <div
      data-testid="fusion-panel"
      className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[310px_1fr_320px]"
    >
      {/* LEFT — Base & Catalyst Selection */}
      <section className="flex flex-col gap-3.5 p-4 lg:overflow-y-auto border-b lg:border-b-0 lg:border-r border-[#c49a52]/25 bg-[#101824]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8] flex items-center gap-1.5">
            <GitMerge className="w-3.5 h-3.5 text-[#6ce5ec]" />
            Fusion Inputs
          </h3>
          <button
            type="button"
            data-testid="fusion-swap-button"
            onClick={handleSwap}
            className="min-h-[34px] px-2.5 rounded bg-[#1a293c] hover:bg-[#233750] border border-[#c49a52]/40 text-[11px] font-semibold text-[#f4efe6] flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeftRight className="w-3 h-3 text-[#c49a52]" />
            Swap Order
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-[#d8cdb8]">Base Spell (Structure)</span>
          <select
            data-testid="fusion-base-select"
            value={baseId}
            onChange={(e) => setBaseId(e.target.value)}
            className="min-h-[44px] w-full rounded-md bg-[#182435] border border-[#c49a52]/45 px-2.5 text-xs text-[#f7f2e8]"
          >
            {selectableSpells.map((s) => {
              const gen = getSpellFusionGeneration(s);
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({getElementDefinition(s.element).displayName} · {s.delivery.type}
                  {gen > 0 ? ` · Gen ${gen}` : ''})
                </option>
              );
            })}
          </select>
        </label>

        {baseSpell && <SourceSpellCard label="Base" spell={baseSpell} />}

        <label className="flex flex-col gap-1 pt-1">
          <span className="text-[11px] font-semibold text-[#d8cdb8]">Catalyst Spell (Infusion)</span>
          <select
            data-testid="fusion-catalyst-select"
            value={catalystId}
            onChange={(e) => setCatalystId(e.target.value)}
            className="min-h-[44px] w-full rounded-md bg-[#182435] border border-[#6ce5ec]/45 px-2.5 text-xs text-[#f7f2e8]"
          >
            {selectableSpells.map((s) => {
              const gen = getSpellFusionGeneration(s);
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({getElementDefinition(s.element).displayName} · {s.delivery.type}
                  {gen > 0 ? ` · Gen ${gen}` : ''})
                </option>
              );
            })}
          </select>
        </label>

        {catalystSpell && <SourceSpellCard label="Catalyst" spell={catalystSpell} />}

        <p className="text-[10.5px] text-[#9fb0c4] leading-snug pt-1">
          Order matters for reactive pairs (e.g. Fire + Water creates Steam Tempest; Water + Fire creates Scalding Surge). Both source spells remain unchanged.
        </p>
      </section>

      {/* CENTER — Interaction Analysis, Component Merge, Balance Deltas */}
      <section className="flex flex-col gap-4 p-4 lg:overflow-y-auto bg-[#0e151f]">
        {/* Compatibility Banner */}
        <div
          data-testid="fusion-compatibility"
          className={`rounded-md border p-3 text-xs ${
            fusionResult.ok
              ? 'bg-[#132b2f] border-[#4cc9d0]/45 text-[#d7fafc]'
              : 'bg-[#361b1f] border-[#e05d4f]/55 text-[#ffd9d4]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            {fusionResult.ok ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-[#5ee6ee] shrink-0" />
                <span>
                  Compatible · Rule: {fusionResult.rule?.name} (Gen {fusionResult.compatibility.resultingGeneration})
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-[#ff877a] shrink-0" />
                <span>{fusionResult.errors[0] || 'Incompatible spell combination'}</span>
              </>
            )}
          </div>
          {fusionResult.warnings.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#ffe5b5] list-disc pl-4">
              {fusionResult.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Elemental Interaction & Composition */}
        {preview && (
          <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#f5cf6e]" />
                Elemental Synergy: {preview.interactionLabel}
              </h3>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6ce5ec]">
                {preview.synergyKind.replace(/_/g, ' ')}
              </span>
            </div>

            {/* Dual-element ratio bar */}
            <div className="w-full h-3 rounded overflow-hidden flex border border-white/15">
              {preview.composition.map((c, idx) => (
                <div
                  key={`${c.element}-${idx}`}
                  style={{
                    width: `${Math.round(c.weight * 100)}%`,
                    backgroundColor: getElementDefinition(c.element).palette.uiAccent,
                  }}
                  title={`${getElementDefinition(c.element).displayName}: ${Math.round(c.weight * 100)}%`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-[#e8e1d2]">
              {preview.composition.map((c, idx) => (
                <span key={`${c.element}-${idx}`} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: getElementDefinition(c.element).palette.uiAccent }}
                  />
                  {getElementDefinition(c.element).displayName} {Math.round(c.weight * 100)}% ({c.role})
                </span>
              ))}
            </div>
            <p className="text-xs text-[#d7fafc] leading-snug">{preview.synergyNote}</p>
            {preview.conflictNote && (
              <p className="text-[11px] text-[#ffd7a8] leading-snug">
                Tradeoff: {preview.conflictNote}
              </p>
            )}
          </div>
        )}

        {/* Component Merge Summary */}
        {preview && (
          <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-2.5 text-xs">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
              Component Combination
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <InfoRow label="Delivery Pair" value={preview.mergeSummary.deliveryPair} />
              <InfoRow label="Result Delivery" value={preview.mergeSummary.resultingDelivery} />
              <InfoRow label="Casting Mode" value={preview.mergeSummary.resultingCasting} />
              <InfoRow
                label="Behaviors"
                value={preview.mergeSummary.preservedBehaviors.join(', ') || 'none'}
              />
            </div>
            <p className="text-[11px] text-[#c8d1dc] leading-snug">
              {preview.mergeSummary.resultingBehaviorNote}
            </p>
            <div className="text-[11px] text-[#e8e1d2]">
              <span className="font-semibold text-[#d8cdb8]">Combined Effects: </span>
              {preview.mergeSummary.combinedEffects.map((e) => e.replace(/_/g, ' ')).join(', ')}
            </div>
            {preview.mergeSummary.generatedFeatures.length > 0 && (
              <div className="rounded bg-[#173038] border border-[#4cc9d0]/35 px-2.5 py-2 text-[11px] text-[#caf8fa]">
                <span className="font-semibold">Generated Fusion Mechanics: </span>
                {preview.mergeSummary.generatedFeatures.join(' · ')}
              </div>
            )}
            {preview.mergeSummary.removedIncompatible.length > 0 && (
              <div className="rounded bg-[#2d1f21] border border-[#e05d4f]/35 px-2.5 py-2 text-[11px] text-[#ffc9c2]">
                <span className="font-semibold">Removed Incompatible: </span>
                {preview.mergeSummary.removedIncompatible.join(' · ')}
              </div>
            )}
          </div>
        )}

        {/* Balance Calculator Delta Table */}
        {preview && (
          <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Balance Adjustments
              </h3>
              <span className="text-[10px] text-[#aebcd0] tabular-nums">
                Complexity {preview.balanceReport.complexityFactor}× · Budget {preview.balanceReport.powerBudget}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] tabular-nums">
                <thead>
                  <tr className="text-[#9fb0c4] border-b border-[#c49a52]/20 text-left">
                    <th className="py-1 font-semibold">Stat</th>
                    <th className="py-1 font-semibold text-right">Base</th>
                    <th className="py-1 font-semibold text-right">Cat.</th>
                    <th className="py-1 font-semibold text-right">Fused</th>
                    <th className="py-1 font-semibold text-right">Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.balanceReport.deltas.map((d) => {
                    const sign = d.deltaFromAverage > 0 ? '+' : '';
                    return (
                      <tr key={d.label} className="border-b border-white/5 text-[#e8e1d2]">
                        <td className="py-1.5 font-medium">{d.label}</td>
                        <td className="py-1.5 text-right text-[#b4c2d4]">
                          {d.baseValue}
                          {d.unit}
                        </td>
                        <td className="py-1.5 text-right text-[#b4c2d4]">
                          {d.catalystValue}
                          {d.unit}
                        </td>
                        <td className="py-1.5 text-right font-bold text-[#6ce5ec]">
                          {d.resultValue}
                          {d.unit}
                          {d.capped ? '*' : ''}
                        </td>
                        <td
                          className={`py-1.5 text-right font-semibold ${
                            d.deltaFromAverage > 0
                              ? 'text-[#f5cf6e]'
                              : d.deltaFromAverage < 0
                                ? 'text-[#8fd9a8]'
                                : 'text-[#aebcd0]'
                          }`}
                        >
                          {sign}
                          {d.deltaFromAverage}
                          {d.unit}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {preview.balanceReport.limitsApplied.length > 0 && (
              <p className="text-[10px] text-[#ffd7a8]">
                * {Array.from(new Set(preview.balanceReport.limitsApplied)).join(' · ')}
              </p>
            )}
          </div>
        )}
      </section>

      {/* RIGHT — Live Preview, Editable Identity, Confirm / Save */}
      <aside className="flex flex-col gap-3 p-4 lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-[#c49a52]/25 bg-[#101824]">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
            Live Fusion Preview
          </h3>
          <FusionPreviewCanvas preview={preview} />
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[#c8d1dc]">Fused Spell Name</span>
          <input
            type="text"
            data-testid="fusion-name-input"
            maxLength={40}
            value={customName}
            placeholder={preview?.spell.name || 'Generated name'}
            onChange={(e) => setCustomName(e.target.value)}
            className="min-h-[42px] lg:min-h-[38px] w-full rounded-md bg-[#182435] border border-[#c49a52]/40 px-3 text-sm text-[#f7f2e8] focus:outline-none focus:border-[#6ce5ec]"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[#c8d1dc]">Description</span>
          <textarea
            rows={3}
            maxLength={180}
            value={customDescription}
            placeholder={preview?.spell.description || 'Generated description'}
            onChange={(e) => setCustomDescription(e.target.value)}
            className="w-full rounded-md bg-[#182435] border border-[#c49a52]/40 px-3 py-2 text-xs text-[#f7f2e8] resize-none focus:outline-none focus:border-[#6ce5ec]"
          />
        </label>

        {preview && (
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <MiniStat label="Mana Cost" value={String(preview.primaryStats.manaCost)} accent="#6ce5ec" />
            <MiniStat label="Cooldown" value={`${preview.primaryStats.cooldownSeconds.toFixed(1)}s`} />
            <MiniStat label="Est. Damage" value={String(preview.primaryStats.estimatedDamage)} accent="#ff9a73" />
            <MiniStat label="Range / Rad" value={`${preview.primaryStats.rangeMeters.toFixed(1)}m`} />
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1 mt-auto">
          <button
            type="button"
            data-testid="fusion-test-button"
            disabled={!fusionResult.ok}
            onClick={handleTest}
            className="min-h-[46px] w-full rounded-md bg-[#2a8698] hover:bg-[#359db2] disabled:opacity-45 border border-[#8ceef2]/65 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Test Fusion in Arena
          </button>

          <button
            type="button"
            data-testid="fusion-save-button"
            disabled={!fusionResult.ok}
            onClick={handleSave}
            className="min-h-[46px] w-full rounded-md bg-[#c49a52] hover:bg-[#d4ac64] disabled:opacity-45 border border-[#f0d8a8]/65 text-[#111924] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Confirm &amp; Save Fusion
          </button>
        </div>
      </aside>
    </div>
  );
}

function SourceSpellCard({ label, spell }: { label: string; spell: SpellDefinition }) {
  const elem = getElementDefinition(spell.element);
  const sec = spell.fusionMeta?.secondaryElement
    ? getElementDefinition(spell.fusionMeta.secondaryElement)
    : null;
  return (
    <div className="rounded-md bg-[#162131] border border-[#c49a52]/25 p-2.5 text-[11px] flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-[#f7f2e8] truncate">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: elem.palette.uiAccent }} />
          {sec && (
            <span className="w-2.5 h-2.5 -ml-2.5 rounded-full shrink-0 border border-[#162131]" style={{ backgroundColor: sec.palette.uiAccent }} />
          )}
          {spell.name}
        </span>
        <span className="text-[10px] text-[#aebcd0] uppercase shrink-0">{label}</span>
      </div>
      <div className="text-[#b4c2d4] flex flex-wrap gap-x-2">
        <span>{spell.delivery.type}</span>
        <span>·</span>
        <span>{spell.casting.type}</span>
        <span>·</span>
        <span>{spell.manaCost} mana</span>
        <span>·</span>
        <span>{spell.cooldownSeconds}s</span>
      </div>
      <div className="text-[#9fb0c4] truncate">
        {spell.effects.map((e) => e.type.replace(/_/g, ' ')).join(', ')}
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-[#192638] px-2.5 py-1.5 border border-white/5">
      <div className="text-[10px] text-[#9fb0c4]">{label}</div>
      <div className="font-semibold text-[#f4efe6] truncate">{value}</div>
    </div>
  );
}

function MiniStat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded bg-[#162131] border border-[#c49a52]/20 px-2.5 py-1.5">
      <div className="text-[10px] text-[#aebcd0]">{label}</div>
      <div className="text-sm font-bold tabular-nums" style={{ color: accent || '#f7f2e8' }}>
        {value}
      </div>
    </div>
  );
}
