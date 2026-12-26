import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Droplets,
  Flame,
  GitMerge,
  Moon,
  Mountain,
  Play,
  Plus,
  RotateCcw,
  Save,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { ELEMENT_ORDER, getElementDefinition } from '../magic/ElementSystem';
import type {
  BehaviorType,
  CastingType,
  DeliveryType,
  EffectConfiguration,
  EffectType,
  ElementId,
  SpellDefinition,
  StackingPolicy,
} from '../magic/types';
import {
  BEHAVIOR_OPTIONS,
  CASTING_OPTIONS,
  DELIVERY_OPTIONS,
  EFFECT_OPTIONS,
  ELEMENT_METADATA,
  STACKING_OPTIONS,
  TARGET_FILTER_OPTIONS,
  addEffectToSpell,
  calculateSpellStats,
  createBlankSpellDraft,
  deepCloneSpell,
  getCompatibleBehaviors,
  removeEffectFromSpell,
  setCastingType,
  setDeliveryType,
  toggleBehaviorTrait,
  updateEffectInSpell,
  validateSpellForForge,
} from '../magic-editor/spellEditor';
import type { SpellForgeTab } from '../magic-editor/types';
import { exportSpellToJson, importSpellFromJson } from '../persistence/spellStorage';
import { FusionPanel } from './FusionPanel';
import { SpellForgePreview } from './SpellForgePreview';

interface SpellForgeModalProps {
  allSpells: readonly SpellDefinition[];
  savedSpells: readonly SpellDefinition[];
  initialDraft?: SpellDefinition | null;
  initialEditingId?: string | null;
  onSave: (draft: SpellDefinition, editingId?: string | null) => { ok: boolean; spell?: SpellDefinition; errors: string[] };
  onDelete: (spellId: string) => void;
  onTestSpell: (draft: SpellDefinition) => { ok: boolean; errors: string[] };
  onPreviewElement: (element: ElementId | null) => void;
  onClose: () => void;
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
 * Complete Spell Forge visual magic crafting workstation.
 * Uses the exact same SpellDefinition schema, ElementSystem, and authoritative
 * SpellValidator as the live MagicCore runtime.
 * - Desktop (>=1024px): 3-column workstation (Element/Library, Configuration, Preview/Stats).
 * - Mobile (<1024px): Touch-first tabbed interface with >=44px controls and zero overflow.
 */
export function SpellForgeModal({
  allSpells,
  savedSpells,
  initialDraft,
  initialEditingId = null,
  onSave,
  onDelete,
  onTestSpell,
  onPreviewElement,
  onClose,
}: SpellForgeModalProps) {
  const [forgeMode, setForgeMode] = useState<'craft' | 'fusion'>('craft');
  const [draft, setDraft] = useState<SpellDefinition>(() =>
    initialDraft ? deepCloneSpell(initialDraft) : createBlankSpellDraft('fire'),
  );
  const [editingId, setEditingId] = useState<string | null>(initialEditingId);
  const [activeTab, setActiveTab] = useState<SpellForgeTab>('element');
  const [effectToAdd, setEffectToAdd] = useState<EffectType>('burn');
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateSpellForForge(draft), [draft]);
  const stats = useMemo(() => calculateSpellStats(draft), [draft]);
  const compatibleBehaviors = useMemo(
    () => getCompatibleBehaviors(draft.delivery.type),
    [draft.delivery.type],
  );
  const activeElement = getElementDefinition(draft.element);
  const activeElementMeta = ELEMENT_METADATA[draft.element];

  // Live-tint the first-person staff crystal as the user selects elements inside the Forge
  useEffect(() => {
    onPreviewElement(draft.element);
    return () => onPreviewElement(null);
  }, [draft.element, onPreviewElement]);

  const showToast = (kind: 'ok' | 'error', text: string) => {
    setStatusBanner({ kind, text });
  };

  const handleReset = () => {
    setDraft(createBlankSpellDraft(draft.element));
    setEditingId(null);
    showToast('ok', 'Editor reset to a clean blank spell.');
  };

  const handleLoadSaved = (spell: SpellDefinition) => {
    setDraft(deepCloneSpell(spell));
    setEditingId(spell.id);
    showToast('ok', `Loaded "${spell.name}" for editing.`);
  };

  const handleDeleteSaved = (spell: SpellDefinition) => {
    onDelete(spell.id);
    if (editingId === spell.id) {
      setEditingId(null);
    }
    showToast('ok', `Deleted "${spell.name}".`);
  };

  const handleSave = () => {
    const result = onSave(draft, editingId);
    if (!result.ok) {
      showToast('error', result.errors[0] || 'Spell configuration is invalid.');
      return;
    }
    if (result.spell) {
      setDraft(deepCloneSpell(result.spell));
      setEditingId(result.spell.id);
      showToast('ok', `Saved "${result.spell.name}" to your Spell Bar.`);
    }
  };

  const handleTest = () => {
    const result = onTestSpell(draft);
    if (!result.ok) {
      showToast('error', result.errors[0] || 'Fix validation errors before testing.');
    }
  };

  const handleExport = () => {
    const json = exportSpellToJson(draft);
    const slug =
      draft.name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'custom_spell';
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.spell.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', `Exported "${draft.name}" as JSON.`);
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const imported = importSpellFromJson(raw);
      if (!imported.ok || !imported.spell) {
        showToast('error', imported.errors[0] || 'Invalid spell JSON file.');
        return;
      }
      setDraft(imported.spell);
      setEditingId(null);
      showToast('ok', `Imported "${imported.spell.name}". Review and click Save Spell.`);
    };
    reader.onerror = () => showToast('error', 'Failed to read the selected JSON file.');
    reader.readAsText(file);
  };

  const updateField = <K extends keyof SpellDefinition>(key: K, value: SpellDefinition[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateDeliveryNum = (key: keyof SpellDefinition['delivery'], val: number) => {
    setDraft((prev) => ({ ...prev, delivery: { ...prev.delivery, [key]: val } }));
  };

  const updateCastingNum = (key: keyof SpellDefinition['casting'], val: number) => {
    setDraft((prev) => ({ ...prev, casting: { ...prev.casting, [key]: val } }));
  };

  const updateBehaviorNum = (key: keyof SpellDefinition['behavior'], val: number) => {
    setDraft((prev) => ({ ...prev, behavior: { ...prev.behavior, [key]: val } }));
  };

  const hasTrait = (trait: BehaviorType) => draft.behavior.traits.includes(trait);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="spell-forge-title"
      data-testid="spell-forge-modal"
      className="fixed inset-0 z-40 flex flex-col bg-[#0c131d]/92 text-[#f4efe6] safe-top safe-bottom safe-x overflow-hidden"
    >
      {/* Hidden JSON importer */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Sticky Top Header */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-5 py-2.5 bg-[#131d2b] border-b border-[#c49a52]/45">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-8 h-8 rounded-md flex items-center justify-center border border-[#c49a52]/55 shrink-0"
            style={{ backgroundColor: `${activeElement.palette.uiAccent}24` }}
          >
            <ElementIcon element={draft.element} className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="spell-forge-title"
              className="font-display text-base sm:text-xl font-semibold tracking-wider text-[#f7f2e8] leading-tight truncate"
            >
              Spell Forge
            </h2>
            <p className="text-[11px] text-[#c8d1dc] truncate">
              {forgeMode === 'fusion'
                ? 'Fusing two spells'
                : `${editingId ? 'Editing saved spell' : 'Crafting new spell'} · ${activeElement.displayName}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Craft vs Fusion Mode Switch */}
          <div
            role="tablist"
            aria-label="Spell Forge mode"
            className="flex items-center rounded-md bg-[#0e1621] border border-[#c49a52]/40 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={forgeMode === 'craft'}
              data-testid="forge-mode-craft"
              onClick={() => setForgeMode('craft')}
              className={`min-h-[34px] px-2.5 sm:px-3 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                forgeMode === 'craft'
                  ? 'bg-[#c49a52] text-[#111924]'
                  : 'text-[#d8cdb8] hover:text-white'
              }`}
            >
              Craft
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={forgeMode === 'fusion'}
              data-testid="forge-mode-fusion"
              onClick={() => setForgeMode('fusion')}
              className={`min-h-[34px] px-2.5 sm:px-3 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                forgeMode === 'fusion'
                  ? 'bg-[#359ca3] text-[#0c1622]'
                  : 'text-[#d8cdb8] hover:text-white'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5" />
              Fusion
            </button>
          </div>

          <button
            type="button"
            data-testid="forge-close-button"
            aria-label="Close Spell Forge"
            onClick={onClose}
            className="w-10 h-10 rounded-md bg-[#1d2b3e] hover:bg-[#273952] border border-[#c49a52]/45 flex items-center justify-center text-[#f4efe6] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Inline Feedback Banner */}
      {statusBanner && (
        <div
          role="status"
          data-testid="forge-status-banner"
          className={`shrink-0 flex items-center justify-between gap-2 px-4 py-2 text-xs font-medium border-b ${
            statusBanner.kind === 'ok'
              ? 'bg-[#17363a] border-[#4cc9d0]/45 text-[#d7fafc]'
              : 'bg-[#3d1c20] border-[#e05d4f]/55 text-[#ffd9d4]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {statusBanner.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#5ee6ee]" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#ff877a]" />
            )}
            <span className="truncate">{statusBanner.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-current/70 hover:text-current text-xs cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {forgeMode === 'fusion' ? (
        <FusionPanel
          allSpells={allSpells}
          onSaveFusion={(fusedSpell) => onSave(fusedSpell, null)}
          onTestFusion={(fusedSpell) => onTestSpell(fusedSpell)}
          onPreviewElement={onPreviewElement}
          onStatus={showToast}
        />
      ) : (
        <>
          {/* Mobile Touch-First Tab Bar (< lg) */}
          <nav
            aria-label="Spell Forge sections"
            className="lg:hidden shrink-0 grid grid-cols-4 gap-1 p-1.5 bg-[#111a26] border-b border-[#c49a52]/30"
          >
        {(
          [
            { id: 'element', label: 'Element' },
            { id: 'build', label: 'Build' },
            { id: 'effects', label: 'Effects' },
            { id: 'preview', label: 'Preview' },
          ] as { id: SpellForgeTab; label: string }[]
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`forge-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] rounded text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#c49a52] text-[#111924]'
                  : 'bg-[#192536] text-[#d8cdb8] hover:bg-[#223247]'
              }`}
            >
              {tab.label}
              {tab.id === 'effects' && draft.effects.length > 0 ? ` (${draft.effects.length})` : ''}
            </button>
          );
        })}
      </nav>

      {/* Main Responsive Workstation Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[290px_1fr_310px]">
        {/* LEFT COLUMN — Identity, 9 Elements, Saved Library */}
        <section
          className={`${
            activeTab === 'element' ? 'flex' : 'hidden'
          } lg:flex flex-col gap-4 p-4 lg:overflow-y-auto border-r border-[#c49a52]/25 bg-[#101824]`}
        >
          {/* Spell Name & Description */}
          <div className="flex flex-col gap-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
              Spell Identity
            </h3>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#c8d1dc]">Name</span>
              <input
                type="text"
                data-testid="forge-name-input"
                maxLength={40}
                value={draft.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="e.g. Solar Lance"
                className="min-h-[44px] lg:min-h-[38px] w-full rounded-md bg-[#182435] border border-[#c49a52]/40 px-3 text-sm text-[#f7f2e8] focus:outline-none focus:border-[#6ce5ec]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[#c8d1dc]">Description</span>
              <textarea
                rows={2}
                maxLength={140}
                value={draft.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Short combat description"
                className="w-full rounded-md bg-[#182435] border border-[#c49a52]/40 px-3 py-2 text-xs text-[#f7f2e8] resize-none focus:outline-none focus:border-[#6ce5ec]"
              />
            </label>
          </div>

          {/* 9 Elements Palette Grid */}
          <div className="flex flex-col gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
              Element
            </h3>
            <div className="grid grid-cols-3 gap-1.5">
              {ELEMENT_ORDER.map((id) => {
                const def = getElementDefinition(id);
                const selected = draft.element === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`forge-element-${id}`}
                    aria-pressed={selected}
                    onClick={() => updateField('element', id)}
                    className={`min-h-[48px] rounded-md border flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#203349] border-[#6ce5ec] text-white'
                        : 'bg-[#162131] border-[#c49a52]/25 text-[#d9d2c4] hover:border-[#c49a52]/65'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-white/30"
                      style={{ backgroundColor: def.palette.uiAccent }}
                    />
                    <span className="text-[10px] font-semibold">{def.displayName}</span>
                  </button>
                );
              })}
            </div>
            <div className="rounded-md bg-[#162131] border border-[#c49a52]/30 p-2.5 text-xs">
              <div className="flex items-center justify-between font-semibold text-[#f7f2e8] mb-0.5">
                <span>{activeElementMeta.identity}</span>
                <span className="tabular-nums text-[11px] text-[#6ce5ec]">
                  {activeElement.baseDamageMultiplier.toFixed(2)}× power
                </span>
              </div>
              <p className="text-[11px] text-[#c8d1dc] leading-snug">
                {activeElementMeta.description}
              </p>
            </div>
          </div>

          {/* Saved Custom Spells Library */}
          <div className="flex flex-col gap-2 pt-2 border-t border-[#c49a52]/20">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Saved Library ({savedSpells.length})
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="forge-import-button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Import spell JSON"
                  className="min-h-[34px] px-2 rounded bg-[#182435] hover:bg-[#223247] border border-[#c49a52]/35 text-[10px] font-semibold text-[#f4efe6] flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Import
                </button>
                <button
                  type="button"
                  data-testid="forge-export-button"
                  onClick={handleExport}
                  title="Export current spell as JSON"
                  className="min-h-[34px] px-2 rounded bg-[#182435] hover:bg-[#223247] border border-[#c49a52]/35 text-[10px] font-semibold text-[#f4efe6] flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  Export
                </button>
              </div>
            </div>

            {savedSpells.length === 0 ? (
              <p className="text-[11px] text-[#9fb0c4] bg-[#141d29] rounded-md border border-[#c49a52]/20 p-2.5">
                No custom spells saved yet. Craft one and press Save Spell.
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {savedSpells.map((sp) => {
                  const spElem = getElementDefinition(sp.element);
                  const isEditingThis = editingId === sp.id;
                  return (
                    <div
                      key={sp.id}
                      data-testid={`saved-spell-${sp.id}`}
                      className={`flex items-center justify-between gap-2 p-2 rounded-md border ${
                        isEditingThis
                          ? 'bg-[#1f334a] border-[#6ce5ec]/70'
                          : 'bg-[#15202e] border-[#c49a52]/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadSaved(sp)}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: spElem.palette.uiAccent }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#f7f2e8] truncate">
                            {sp.name}
                          </div>
                          <div className="text-[10px] text-[#b4c2d4] truncate">
                            {sp.fusionMeta ? `fused Gen ${sp.fusionMeta.generation} · ` : ''}
                            {sp.delivery.type} · {sp.manaCost} mana · {sp.effects.length} fx
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${sp.name}`}
                        data-testid={`delete-spell-${sp.id}`}
                        onClick={() => handleDeleteSaved(sp)}
                        className="w-9 h-9 rounded bg-[#2a1d24] hover:bg-[#42232a] border border-[#e05d4f]/40 flex items-center justify-center text-[#ff998e] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* CENTER COLUMN — Casting, Delivery, Behaviors, Effects, Economy */}
        <section
          className={`${
            activeTab === 'build' || activeTab === 'effects' ? 'flex' : 'hidden'
          } lg:flex flex-col gap-5 p-4 lg:overflow-y-auto bg-[#0e151f]`}
        >
          {/* Casting / Delivery / Behaviors / Economy (Build tab on mobile) */}
          <div className={`${activeTab === 'build' ? 'flex' : 'hidden'} lg:flex flex-col gap-4`}>
            {/* Casting Configuration */}
            <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Casting Type
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CASTING_OPTIONS.map((opt) => {
                  const active = draft.casting.type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`forge-casting-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => setDraft((prev) => setCastingType(prev, opt.id as CastingType))}
                      className={`min-h-[44px] sm:min-h-[38px] px-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#c49a52] border-[#f0d8a8] text-[#111924]'
                          : 'bg-[#1a2738] border-[#c49a52]/25 text-[#d9d2c4] hover:border-[#c49a52]/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {draft.casting.type === 'charged' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <NumberSlider
                    label="Charge Time (s)"
                    min={0.2}
                    max={3.5}
                    step={0.05}
                    value={draft.casting.chargeTimeSeconds}
                    onChange={(v) => updateCastingNum('chargeTimeSeconds', v)}
                  />
                  <NumberSlider
                    label="Max Charge Mult"
                    min={1.1}
                    max={3.0}
                    step={0.05}
                    value={draft.casting.maxChargeMultiplier}
                    onChange={(v) => updateCastingNum('maxChargeMultiplier', v)}
                  />
                </div>
              )}
              {(draft.casting.type === 'channeling' || draft.casting.type === 'continuous') && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <NumberSlider
                    label="Max Duration (s)"
                    min={0.5}
                    max={8}
                    step={0.1}
                    value={draft.casting.maxChannelSeconds}
                    onChange={(v) => updateCastingNum('maxChannelSeconds', v)}
                  />
                  <NumberSlider
                    label="Mana / sec"
                    min={0}
                    max={40}
                    step={1}
                    value={draft.casting.channelManaPerSecond}
                    onChange={(v) => updateCastingNum('channelManaPerSecond', v)}
                  />
                </div>
              )}
            </div>

            {/* Delivery Configuration */}
            <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Delivery Method
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {DELIVERY_OPTIONS.map((opt) => {
                  const active = draft.delivery.type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`forge-delivery-${opt.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        setDraft((prev) => setDeliveryType(prev, opt.id as DeliveryType))
                      }
                      className={`min-h-[44px] sm:min-h-[38px] px-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#359ca3] border-[#a8f5f9] text-[#0c1622]'
                          : 'bg-[#1a2738] border-[#c49a52]/25 text-[#d9d2c4] hover:border-[#6ce5ec]/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Relevant delivery parameters only */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                {draft.delivery.type === 'projectile' && (
                  <>
                    <NumberSlider
                      label="Speed (m/s)"
                      min={1}
                      max={40}
                      step={0.5}
                      value={draft.delivery.speed}
                      onChange={(v) => updateDeliveryNum('speed', v)}
                    />
                    <NumberSlider
                      label="Radius (m)"
                      min={0.15}
                      max={2.0}
                      step={0.05}
                      value={draft.delivery.radius}
                      onChange={(v) => updateDeliveryNum('radius', v)}
                    />
                    <NumberSlider
                      label="Lifetime (s)"
                      min={0.4}
                      max={10}
                      step={0.1}
                      value={draft.delivery.lifetimeSeconds}
                      onChange={(v) => updateDeliveryNum('lifetimeSeconds', v)}
                    />
                  </>
                )}
                {draft.delivery.type === 'beam' && (
                  <>
                    <NumberSlider
                      label="Range (m)"
                      min={4}
                      max={40}
                      step={0.5}
                      value={draft.delivery.range}
                      onChange={(v) => updateDeliveryNum('range', v)}
                    />
                    <NumberSlider
                      label="Width (m)"
                      min={0.15}
                      max={2.5}
                      step={0.05}
                      value={draft.delivery.width}
                      onChange={(v) => updateDeliveryNum('width', v)}
                    />
                    <NumberSlider
                      label="Duration (s)"
                      min={0.2}
                      max={4}
                      step={0.05}
                      value={draft.delivery.durationSeconds}
                      onChange={(v) => updateDeliveryNum('durationSeconds', v)}
                    />
                  </>
                )}
                {(draft.delivery.type === 'aoe' || draft.delivery.type === 'self') && (
                  <>
                    <NumberSlider
                      label="Radius (m)"
                      min={1}
                      max={12}
                      step={0.2}
                      value={draft.delivery.radius}
                      onChange={(v) => updateDeliveryNum('radius', v)}
                    />
                    <NumberSlider
                      label="Duration (s)"
                      min={0.2}
                      max={6}
                      step={0.1}
                      value={draft.delivery.durationSeconds}
                      onChange={(v) => updateDeliveryNum('durationSeconds', v)}
                    />
                  </>
                )}
                {draft.delivery.type === 'targeted' && (
                  <>
                    <NumberSlider
                      label="Max Range (m)"
                      min={3}
                      max={30}
                      step={0.5}
                      value={draft.delivery.range}
                      onChange={(v) => updateDeliveryNum('range', v)}
                    />
                    <NumberSlider
                      label="Impact Radius (m)"
                      min={1}
                      max={8}
                      step={0.2}
                      value={draft.delivery.radius}
                      onChange={(v) => updateDeliveryNum('radius', v)}
                    />
                    <NumberSlider
                      label="Duration (s)"
                      min={0.3}
                      max={5}
                      step={0.1}
                      value={draft.delivery.durationSeconds}
                      onChange={(v) => updateDeliveryNum('durationSeconds', v)}
                    />
                  </>
                )}
              </div>
            </div>

            {/* Behavior Traits (filtered to compatible options for current delivery) */}
            <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 flex flex-col gap-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Behaviors ({draft.delivery.type})
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {BEHAVIOR_OPTIONS.filter((opt) => compatibleBehaviors.includes(opt.id)).map(
                  (opt) => {
                    const active = hasTrait(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`forge-behavior-${opt.id}`}
                        aria-pressed={active}
                        title={opt.description}
                        onClick={() => setDraft((prev) => toggleBehaviorTrait(prev, opt.id))}
                        className={`min-h-[40px] sm:min-h-[34px] px-3 rounded border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#2a4d62] border-[#6ce5ec] text-[#eafcff]'
                            : 'bg-[#1a2738] border-[#c49a52]/25 text-[#c8d1dc] hover:border-[#c49a52]/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  },
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {draft.delivery.type === 'projectile' && (
                  <label className="flex items-center gap-2 min-h-[38px] col-span-2 sm:col-span-3 text-xs text-[#e8e1d2] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.behavior.useGravity}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          behavior: { ...prev.behavior, useGravity: e.target.checked },
                        }))
                      }
                      className="w-4 h-4 accent-[#c49a52]"
                    />
                    Apply Gravity Arc
                  </label>
                )}
                {draft.delivery.type === 'projectile' && draft.behavior.useGravity && (
                  <NumberSlider
                    label="Gravity Scale"
                    min={0.05}
                    max={1.5}
                    step={0.05}
                    value={draft.behavior.gravityScale}
                    onChange={(v) => updateBehaviorNum('gravityScale', v)}
                  />
                )}
                {hasTrait('homing') && (
                  <>
                    <NumberSlider
                      label="Homing Turn"
                      min={0.5}
                      max={10}
                      step={0.25}
                      value={draft.behavior.homingTurnRateRadPerSec}
                      onChange={(v) => updateBehaviorNum('homingTurnRateRadPerSec', v)}
                    />
                    <NumberSlider
                      label="Homing Range"
                      min={4}
                      max={28}
                      step={1}
                      value={draft.behavior.homingRange}
                      onChange={(v) => updateBehaviorNum('homingRange', v)}
                    />
                  </>
                )}
                {hasTrait('explosive') && (
                  <NumberSlider
                    label="Blast Radius (m)"
                    min={1}
                    max={9}
                    step={0.25}
                    value={draft.behavior.explosionRadius}
                    onChange={(v) => updateBehaviorNum('explosionRadius', v)}
                  />
                )}
                {hasTrait('piercing') && (
                  <NumberSlider
                    label="Max Pierces"
                    min={1}
                    max={8}
                    step={1}
                    value={draft.behavior.maxPierces}
                    onChange={(v) => updateBehaviorNum('maxPierces', v)}
                  />
                )}
                {hasTrait('bouncing') && (
                  <NumberSlider
                    label="Max Bounces"
                    min={1}
                    max={6}
                    step={1}
                    value={draft.behavior.maxBounces}
                    onChange={(v) => updateBehaviorNum('maxBounces', v)}
                  />
                )}
                {hasTrait('orbiting') && (
                  <>
                    <NumberSlider
                      label="Orbit Radius (m)"
                      min={1}
                      max={6}
                      step={0.2}
                      value={draft.behavior.orbitRadius}
                      onChange={(v) => updateBehaviorNum('orbitRadius', v)}
                    />
                    <NumberSlider
                      label="Orbit Speed"
                      min={1}
                      max={9}
                      step={0.2}
                      value={draft.behavior.orbitAngularSpeed}
                      onChange={(v) => updateBehaviorNum('orbitAngularSpeed', v)}
                    />
                  </>
                )}
              </div>
            </div>

            {/* Economy (Mana & Cooldown) */}
            <div className="rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <NumberInputWithRange
                label="Mana Cost"
                testId="forge-mana-input"
                min={0}
                max={100}
                step={1}
                value={draft.manaCost}
                onChange={(v) => updateField('manaCost', v)}
              />
              <NumberInputWithRange
                label="Cooldown (seconds)"
                testId="forge-cooldown-input"
                min={0}
                max={30}
                step={0.1}
                value={draft.cooldownSeconds}
                onChange={(v) => updateField('cooldownSeconds', v)}
              />
            </div>
          </div>

          {/* Multi-Effect Stacker (Effects tab on mobile, always visible on desktop) */}
          <div
            className={`${
              activeTab === 'effects' ? 'flex' : 'hidden'
            } lg:flex flex-col gap-3 rounded-lg bg-[#141e2c] border border-[#c49a52]/30 p-3.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
                Effects ({draft.effects.length}/6)
              </h3>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Choose effect to add"
                  value={effectToAdd}
                  onChange={(e) => setEffectToAdd(e.target.value as EffectType)}
                  className="min-h-[40px] sm:min-h-[34px] rounded bg-[#1a2738] border border-[#c49a52]/40 px-2 text-xs text-[#f7f2e8]"
                >
                  {EFFECT_OPTIONS.map((fx) => (
                    <option key={fx.id} value={fx.id}>
                      {fx.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="forge-add-effect-button"
                  disabled={draft.effects.length >= 6}
                  onClick={() => setDraft((prev) => addEffectToSpell(prev, effectToAdd))}
                  className="min-h-[40px] sm:min-h-[34px] px-3 rounded bg-[#c49a52] hover:bg-[#d4ac64] disabled:opacity-45 text-[#111924] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>

            {draft.effects.length === 0 ? (
              <p className="text-xs text-[#ff998e] bg-[#361b1f] border border-[#e05d4f]/45 rounded p-2.5">
                Add at least one effect so this spell has combat impact.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {draft.effects.map((fx, index) => (
                  <EffectEditorCard
                    key={`${fx.type}-${index}`}
                    effect={fx}
                    index={index}
                    onUpdate={(patch) =>
                      setDraft((prev) => updateEffectInSpell(prev, index, patch))
                    }
                    onRemove={() => setDraft((prev) => removeEffectFromSpell(prev, index))}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN — Live Preview, Stats, Validation, Actions */}
        <aside
          className={`${
            activeTab === 'preview' ? 'flex' : 'hidden'
          } lg:flex flex-col gap-3.5 p-4 lg:overflow-y-auto border-l border-[#c49a52]/25 bg-[#101824]`}
        >
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
              Live Preview
            </h3>
            <SpellForgePreview spell={draft} />
          </div>

          {/* Calculated Spell Stats Grid */}
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d8cdb8]">
              Calculated Stats
            </h3>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <StatTile label="Est. Damage" value={String(stats.totalDamage)} accent="#ff9a73" />
              <StatTile label="Est. Healing" value={String(stats.totalHealing)} accent="#7cf0a4" />
              <StatTile label="Shield Gain" value={String(stats.totalShield)} accent="#f5cf6e" />
              <StatTile label="Mana Cost" value={String(stats.manaCost)} accent="#6ce5ec" />
              <StatTile label="Cooldown" value={`${stats.cooldownSeconds.toFixed(1)}s`} />
              <StatTile label="Range / Rad" value={`${stats.rangeMeters.toFixed(1)}m`} />
              <StatTile label="Duration" value={`${stats.durationSeconds.toFixed(1)}s`} />
              <StatTile label="Cast Time" value={`${stats.castTimeSeconds.toFixed(2)}s`} />
            </div>
          </div>

          {/* Authoritative SpellValidator Diagnostics */}
          <div
            data-testid="forge-validation-panel"
            className={`rounded-md border p-3 text-xs ${
              validation.valid
                ? 'bg-[#132b2f] border-[#4cc9d0]/45 text-[#d7fafc]'
                : 'bg-[#361b1f] border-[#e05d4f]/55 text-[#ffd9d4]'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold mb-1">
              {validation.valid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#5ee6ee] shrink-0" />
                  <span>Valid · Ready for Arena</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-[#ff877a] shrink-0" />
                  <span>{validation.errors.length} Validation Issue(s)</span>
                </>
              )}
            </div>
            {!validation.valid && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-snug">
                {validation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Primary Actions */}
          <div className="flex flex-col gap-2 pt-1 mt-auto">
            <button
              type="button"
              data-testid="forge-test-button"
              disabled={!validation.valid}
              onClick={handleTest}
              className="min-h-[46px] w-full rounded-md bg-[#2a8698] hover:bg-[#359db2] disabled:opacity-45 border border-[#8ceef2]/65 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Test Spell in Arena
            </button>

            <button
              type="button"
              data-testid="forge-save-button"
              disabled={!validation.valid}
              onClick={handleSave}
              className="min-h-[46px] w-full rounded-md bg-[#c49a52] hover:bg-[#d4ac64] disabled:opacity-45 border border-[#f0d8a8]/65 text-[#111924] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {editingId ? 'Update Saved Spell' : 'Save Spell'}
            </button>

            <button
              type="button"
              data-testid="forge-reset-button"
              onClick={handleReset}
              className="min-h-[40px] w-full rounded-md bg-[#182435] hover:bg-[#223247] border border-[#c49a52]/35 text-[#d8cdb8] font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Editor
            </button>
          </div>
        </aside>
      </div>
        </>
      )}
    </div>
  );
}

function StatTile({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded bg-[#162131] border border-[#c49a52]/20 px-2.5 py-1.5">
      <div className="text-[10px] text-[#aebcd0]">{label}</div>
      <div className="text-sm font-bold tabular-nums" style={{ color: accent || '#f7f2e8' }}>
        {value}
      </div>
    </div>
  );
}

function NumberSlider({
  label,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-[11px] text-[#c8d1dc]">
        <span>{label}</span>
        <span className="tabular-nums font-semibold text-[#f7f2e8]">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : min}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-6 accent-[#c49a52] cursor-pointer"
      />
    </label>
  );
}

function NumberInputWithRange({
  label,
  testId,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  testId: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#d8cdb8]">{label}</span>
        <input
          type="number"
          data-testid={testId}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-20 min-h-[34px] rounded bg-[#1a2738] border border-[#c49a52]/40 px-2 text-xs text-right tabular-nums text-[#f7f2e8]"
        />
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, Number.isFinite(value) ? value : min))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-6 accent-[#359ca3] cursor-pointer"
      />
    </div>
  );
}

function EffectEditorCard({
  effect,
  index,
  onUpdate,
  onRemove,
}: {
  effect: EffectConfiguration;
  index: number;
  onUpdate: (patch: Partial<EffectConfiguration>) => void;
  onRemove: () => void;
}) {
  const needsDuration =
    effect.type === 'burn' ||
    effect.type === 'dot' ||
    effect.type === 'slow' ||
    effect.type === 'freeze' ||
    effect.type === 'stun' ||
    effect.type === 'shield';
  const needsTick = effect.type === 'burn' || effect.type === 'dot';
  const meta = EFFECT_OPTIONS.find((o) => o.id === effect.type);

  return (
    <div className="rounded-md bg-[#192638] border border-[#c49a52]/30 p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#f7f2e8]">
          {index + 1}. {meta?.label || effect.type}
        </span>
        <button
          type="button"
          aria-label={`Remove ${meta?.label || effect.type}`}
          onClick={onRemove}
          className="w-8 h-8 rounded bg-[#2a1d24] hover:bg-[#42232a] text-[#ff998e] flex items-center justify-center cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <NumberSlider
          label={effect.type === 'slow' ? 'Slow Ratio' : 'Magnitude'}
          min={effect.type === 'slow' ? 0.1 : 1}
          max={effect.type === 'slow' ? 0.95 : 100}
          step={effect.type === 'slow' ? 0.05 : 1}
          value={effect.magnitude}
          onChange={(v) => onUpdate({ magnitude: v })}
        />

        {needsDuration && (
          <NumberSlider
            label="Duration (s)"
            min={0.3}
            max={12}
            step={0.1}
            value={effect.durationSeconds}
            onChange={(v) => onUpdate({ durationSeconds: v })}
          />
        )}

        {needsTick && (
          <NumberSlider
            label="Tick (s)"
            min={0.15}
            max={Math.max(0.5, effect.durationSeconds || 2)}
            step={0.05}
            value={effect.tickIntervalSeconds}
            onChange={(v) => onUpdate({ tickIntervalSeconds: v })}
          />
        )}

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[#c8d1dc]">Target</span>
          <select
            value={effect.targetFilter}
            onChange={(e) =>
              onUpdate({ targetFilter: e.target.value as EffectConfiguration['targetFilter'] })
            }
            className="min-h-[34px] rounded bg-[#141e2c] border border-[#c49a52]/35 px-2 text-xs text-[#f7f2e8]"
          >
            {TARGET_FILTER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[#c8d1dc]">Stacking</span>
          <select
            value={effect.stacking}
            onChange={(e) => onUpdate({ stacking: e.target.value as StackingPolicy })}
            className="min-h-[34px] rounded bg-[#141e2c] border border-[#c49a52]/35 px-2 text-xs text-[#f7f2e8]"
          >
            {STACKING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
