import { useState } from 'react';
import {
  Award,
  Download,
  Lock,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { SpellDefinition } from '../magic/types';
import {
  ATTRIBUTE_METADATA,
  ELEMENT_MASTERY_DESCRIPTIONS,
  MAX_ATTRIBUTE_VALUE,
  MAX_ELEMENT_MASTERY_LEVEL,
  MAX_SPELL_EVOLUTION_TIER,
  MAX_SPELL_MASTERY_LEVEL,
  SKILL_BRANCHES,
  SKILL_TREE_NODES,
  UNLOCK_CATALOG,
  xpRequiredForElementMastery,
  xpRequiredForSpellMastery,
} from '../progression/ProgressionConfig';
import {
  ALL_ATTRIBUTES,
  type AttributeId,
  type ProgressionSnapshot,
  type ProgressionTabId,
  type SkillBranchId,
} from '../progression/ProgressionTypes';

interface ProgressionMenuProps {
  snapshot: ProgressionSnapshot;
  spells: readonly SpellDefinition[];
  onAllocateAttribute: (attribute: AttributeId) => { ok: boolean; reason?: string };
  onRespecAttributes: () => number;
  onUnlockSkill: (skillId: string) => { ok: boolean; reason?: string };
  onRespecSkills: () => number;
  onClaimUnlock: (unlockId: string) => { ok: boolean; reason?: string };
  onEvolveSpell: (spellId: string) => { ok: boolean; evolvedSpell?: SpellDefinition; errors: string[] };
  onResetProgression: () => void;
  onExportJson: () => string;
  onImportJson: (raw: string) => { ok: boolean; errors: string[]; warnings: string[] };
  onClose: () => void;
}

const TABS: readonly { id: ProgressionTabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'attributes', label: 'Attributes' },
  { id: 'skills', label: 'Skill Tree' },
  { id: 'elements', label: 'Elements' },
  { id: 'spells', label: 'Spells' },
  { id: 'unlocks', label: 'Unlocks' },
];

const BRANCH_ORDER: readonly SkillBranchId[] = [
  'offensive',
  'defensive',
  'elemental',
  'mobility',
  'arcane',
];

function formatRequirementSummary(entry: (typeof UNLOCK_CATALOG)[number]): string {
  const parts: string[] = [];
  if (entry.requirements.minLevel) parts.push(`Level ${entry.requirements.minLevel}`);
  if (entry.requirements.elementMastery) {
    parts.push(
      `${ELEMENT_MASTERY_DESCRIPTIONS[entry.requirements.elementMastery.element].name} Mastery ${entry.requirements.elementMastery.minLevel}`,
    );
  }
  if (entry.requirements.bossDefeated) {
    parts.push(`Defeat ${entry.requirements.bossDefeated.replace(/_/g, ' ')}`);
  }
  if (entry.requirements.encounterCleared) {
    parts.push(`Clear ${entry.requirements.encounterCleared}`);
  }
  if (entry.requirements.unlockTokens) {
    parts.push(`${entry.requirements.unlockTokens} Token`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'No requirements';
}

export function ProgressionMenu({
  snapshot,
  spells,
  onAllocateAttribute,
  onRespecAttributes,
  onUnlockSkill,
  onRespecSkills,
  onClaimUnlock,
  onEvolveSpell,
  onResetProgression,
  onExportJson,
  onImportJson,
  onClose,
}: ProgressionMenuProps) {
  const [activeTab, setActiveTab] = useState<ProgressionTabId>('overview');
  const [selectedBranch, setSelectedBranch] = useState<SkillBranchId>('offensive');
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [importDraft, setImportDraft] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  const showNotice = (text: string, isError = false) => {
    setFeedback({ text, isError });
  };

  const xpPercent = Math.round(snapshot.xpProgressFraction * 100);
  const spellMap = new Map(spells.map((s) => [s.id, s]));
  const unlockedSkillSet = new Set(snapshot.unlockedSkills);
  const unlockedIdSet = new Set(snapshot.unlockedIds);
  const elementMasteryMap = new Map(snapshot.elementMastery.map((e) => [e.element, e]));
  const defeatedBossSet = new Set(snapshot.firstDefeatBossIds);
  const derived = snapshot.derivedStats;

  const handleExport = () => {
    const json = onExportJson();
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arcane-foundry-progress-lv${snapshot.level}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showNotice('Progression exported to JSON file.');
    } catch {
      showNotice('Unable to download export file.', true);
    }
  };

  const handleImportSubmit = () => {
    const res = onImportJson(importDraft);
    if (!res.ok) {
      showNotice(res.errors[0] || 'Import failed.', true);
      return;
    }
    setShowImportBox(false);
    setImportDraft('');
    showNotice(res.warnings[0] || 'Progression save imported.');
  };

  return (
    <div
      data-testid="progression-menu"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0b111a]/82 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Player Progression"
    >
      <div className="flex max-h-[calc(100dvh-16px)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#c49a52]/40 bg-[#121a26] text-[#f4efe6] shadow-2xl sm:max-h-[calc(100dvh-32px)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold tracking-wide text-[#f7f2e8] sm:text-lg">
              Progression
            </h2>
            <p className="truncate text-xs tabular-nums text-[#b8c4d4]">
              Level {snapshot.level} / {snapshot.maxLevel} · {snapshot.attributePoints} Attr pts · {snapshot.skillPoints} Skill pts · {snapshot.unlockTokens} Tokens
            </p>
          </div>
          <button
            type="button"
            data-testid="close-progression-button"
            onClick={onClose}
            aria-label="Close Progression"
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-[#1b2636] text-[#f4efe6] hover:bg-[#25354b] sm:h-10 sm:w-10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Progression sections"
          className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#0e1520] px-3 py-1.5 sm:px-4"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`progression-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  setFeedback(null);
                }}
                className={`min-h-[40px] shrink-0 cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#c49a52] text-[#111924]'
                    : 'text-[#c9d4e2] hover:bg-white/6 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Inline notice */}
        {feedback && (
          <div
            role="status"
            className={`shrink-0 border-b px-4 py-2 text-xs ${
              feedback.isError
                ? 'border-red-500/30 bg-red-950/50 text-red-200'
                : 'border-[#6ce5ec]/30 bg-[#132c38] text-[#dffbff]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* Experience Bar */}
              <div className="border-b border-white/10 pb-4">
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <div className="font-display text-lg font-semibold text-[#f7f2e8] sm:text-xl">
                    Level {snapshot.level}
                  </div>
                  <div className="text-xs tabular-nums text-[#c4d0de]">
                    {snapshot.xpForNextLevel > 0
                      ? `${snapshot.xp} / ${snapshot.xpForNextLevel} XP (${xpPercent}%)`
                      : 'Max Level Reached'}
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#1e2b3d]">
                  <div
                    className="h-full bg-[#c49a52] transition-[width] duration-150"
                    style={{ width: `${xpPercent}%` }}
                  />
                </div>
                <p className="mt-2 text-xs tabular-nums text-[#9fb0c4]">
                  Lifetime XP: {snapshot.totalXpEarned} · Defeated: {snapshot.stats.enemiesDefeated} foes, {snapshot.stats.bossesDefeated} bosses · Encounters cleared: {snapshot.stats.encountersCompleted}
                </p>
              </div>

              {/* Derived Runtime Stats Summary */}
              <div>
                <h3 className="mb-3 text-sm font-semibold text-[#f4efe6]">Active Combat Statistics</h3>
                <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-3">
                  <StatRow label="Max Health" value={`${derived.maxHealth} HP`} />
                  <StatRow label="Max Mana" value={`${derived.maxMana}`} />
                  <StatRow label="Mana Regen" value={`${derived.manaRegenPerSec}/s`} />
                  <StatRow label="Spell Damage" value={`${Math.round(derived.spellDamageMult * 100)}%`} />
                  <StatRow label="Healing Power" value={`${Math.round(derived.spellHealMult * 100)}%`} />
                  <StatRow label="Shield Strength" value={`${Math.round(derived.shieldPowerMult * 100)}%`} />
                  <StatRow label="Mana Cost" value={`${Math.round(derived.manaCostMult * 100)}%`} />
                  <StatRow label="Cooldowns" value={`${Math.round(derived.cooldownMult * 100)}%`} />
                  <StatRow label="Move Speed" value={`${Math.round(derived.moveSpeedMult * 100)}%`} />
                  <StatRow label="Armor Bonus" value={`+${derived.armorBonus}`} />
                  <StatRow label="Damage Reduction" value={`+${Math.round(derived.damageReductionBonus * 100)}%`} />
                  <StatRow label="Fusion Bonus" value={`+${Math.round(derived.fusionPowerBonus * 100)}%`} />
                </div>
              </div>

              {/* Recent Rewards */}
              <div className="border-t border-white/10 pt-4">
                <h3 className="mb-2 text-sm font-semibold text-[#f4efe6]">Recent Rewards</h3>
                {snapshot.recentRewards.length === 0 ? (
                  <p className="text-xs text-[#9fb0c4]">
                    Defeat Sanctum foes, complete encounters, or challenge a boss to earn XP, mastery, and unlocks.
                  </p>
                ) : (
                  <div className="divide-y divide-white/8">
                    {snapshot.recentRewards.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <span className="font-medium text-[#f4efe6]">{item.label}</span>
                        <span className="tabular-nums text-[#d8b46d]">{item.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Local Save Controls */}
              <div className="border-t border-white/10 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#1b2636] px-3 py-2 text-xs font-medium text-[#f4efe6] hover:bg-[#243449]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportBox((v) => !v)}
                    className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#1b2636] px-3 py-2 text-xs font-medium text-[#f4efe6] hover:bg-[#243449]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetProgression();
                      showNotice('Progression reset to Level 1. Custom and fused spells were preserved.');
                    }}
                    className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-red-400/35 bg-[#2a191c] px-3 py-2 text-xs font-medium text-red-200 hover:bg-[#3a2226]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Progress
                  </button>
                </div>
                {showImportBox && (
                  <div className="mt-3 space-y-2">
                    <textarea
                      value={importDraft}
                      onChange={(e) => setImportDraft(e.target.value)}
                      rows={4}
                      placeholder="Paste exported progression JSON here"
                      className="w-full rounded-md border border-white/15 bg-[#0e1520] p-2.5 font-mono text-xs text-[#e8eef7] focus:border-[#c49a52] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleImportSubmit}
                        className="min-h-[40px] cursor-pointer rounded-md bg-[#c49a52] px-4 py-2 text-xs font-semibold text-[#111924] hover:bg-[#d3ab65]"
                      >
                        Apply Import
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowImportBox(false)}
                        className="min-h-[40px] cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs text-[#c4d0de]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'attributes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <p className="text-xs text-[#c4d0de] tabular-nums">
                  Available Attribute Points: <strong className="text-[#f5cf6e]">{snapshot.attributePoints}</strong> · Cap per attribute: {MAX_ATTRIBUTE_VALUE}
                </p>
                <button
                  type="button"
                  data-testid="respec-attributes-button"
                  onClick={() => {
                    const refunded = onRespecAttributes();
                    showNotice(
                      refunded > 0
                        ? `Refunded ${refunded} attribute points.`
                        : 'No allocated attribute points to refund.',
                    );
                  }}
                  className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#1b2636] px-3 py-1.5 text-xs font-medium text-[#f4efe6] hover:bg-[#25354b]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Respec
                </button>
              </div>

              <div className="divide-y divide-white/8">
                {ALL_ATTRIBUTES.map((id) => {
                  const meta = ATTRIBUTE_METADATA[id];
                  const val = snapshot.attributes[id];
                  const canSpend = snapshot.attributePoints > 0 && val < MAX_ATTRIBUTE_VALUE;
                  return (
                    <div key={id} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#f7f2e8]">{meta.label}</span>
                          <span className="text-xs tabular-nums text-[#d8b46d]">{val}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#b8c4d4]">{meta.description}</p>
                        <p className="mt-0.5 text-[11px] text-[#8ea1b8]">{meta.effectSummary}</p>
                      </div>
                      <button
                        type="button"
                        data-testid={`alloc-${id}`}
                        disabled={!canSpend}
                        onClick={() => {
                          const res = onAllocateAttribute(id);
                          if (!res.ok) showNotice(res.reason || 'Unable to allocate point.', true);
                        }}
                        className={`min-h-[44px] min-w-[68px] shrink-0 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                          canSpend
                            ? 'cursor-pointer bg-[#c49a52] text-[#111924] hover:bg-[#d6b06b]'
                            : 'cursor-not-allowed border border-white/10 bg-white/5 text-[#6d7c8f]'
                        }`}
                      >
                        +1
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'skills' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <p className="text-xs tabular-nums text-[#c4d0de]">
                  Available Skill Points: <strong className="text-[#f5cf6e]">{snapshot.skillPoints}</strong>
                </p>
                <button
                  type="button"
                  data-testid="respec-skills-button"
                  onClick={() => {
                    const refunded = onRespecSkills();
                    showNotice(
                      refunded > 0
                        ? `Refunded ${refunded} skill points.`
                        : 'No learned skills to refund.',
                    );
                  }}
                  className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#1b2636] px-3 py-1.5 text-xs font-medium text-[#f4efe6] hover:bg-[#25354b]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Respec
                </button>
              </div>

              <div className="no-scrollbar flex gap-1 overflow-x-auto pb-1">
                {BRANCH_ORDER.map((branchId) => {
                  const active = selectedBranch === branchId;
                  return (
                    <button
                      key={branchId}
                      type="button"
                      onClick={() => setSelectedBranch(branchId)}
                      className={`min-h-[38px] shrink-0 cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                        active
                          ? 'bg-[#2a3f59] text-[#eafcff] border border-[#6ce5ec]/55'
                          : 'border border-white/10 text-[#b8c4d4] hover:text-white'
                      }`}
                    >
                      {SKILL_BRANCHES[branchId].label}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-[#9fb0c4]">{SKILL_BRANCHES[selectedBranch].description}</p>

              <div className="divide-y divide-white/8">
                {SKILL_TREE_NODES.filter((n) => n.branch === selectedBranch).map((node) => {
                  const learned = unlockedSkillSet.has(node.id);
                  const prereqsMet = node.prerequisites.every((p) => unlockedSkillSet.has(p));
                  const levelMet = snapshot.level >= node.minLevel;
                  const masteryMet =
                    !node.requiredElement ||
                    (elementMasteryMap.get(node.requiredElement.element)?.level ?? 1) >=
                      node.requiredElement.minMastery;
                  const affordable = snapshot.skillPoints >= node.cost;
                  const canBuy = !learned && prereqsMet && levelMet && masteryMet && affordable;

                  return (
                    <div key={node.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#f7f2e8]">{node.name}</span>
                          <span className="text-[11px] text-[#9fb0c4]">
                            Level {node.minLevel} · {node.cost} pt
                            {node.requiredElement
                              ? ` · ${ELEMENT_MASTERY_DESCRIPTIONS[node.requiredElement.element].name} ${node.requiredElement.minMastery}`
                              : ''}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#d6dfeb]">{node.description}</p>
                        <p className="mt-0.5 text-[11px] text-[#e0a27a]">Trade-off: {node.tradeOff}</p>
                      </div>
                      <button
                        type="button"
                        data-testid={`skill-${node.id}`}
                        disabled={!canBuy}
                        onClick={() => {
                          const res = onUnlockSkill(node.id);
                          showNotice(res.ok ? `Learned ${node.name}.` : res.reason || 'Cannot unlock skill.', !res.ok);
                        }}
                        className={`min-h-[44px] shrink-0 rounded-md px-4 py-2 text-xs font-semibold ${
                          learned
                            ? 'border border-[#6ce5ec]/40 bg-[#18333f] text-[#a9f3f7]'
                            : canBuy
                              ? 'cursor-pointer bg-[#c49a52] text-[#111924] hover:bg-[#d6b06b]'
                              : 'cursor-not-allowed border border-white/10 bg-white/5 text-[#6d7c8f]'
                        }`}
                      >
                        {learned ? 'Learned' : 'Unlock'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'elements' && (
            <div className="divide-y divide-white/8">
              {snapshot.elementMastery.map((entry) => {
                const meta = ELEMENT_MASTERY_DESCRIPTIONS[entry.element];
                const req = xpRequiredForElementMastery(entry.level);
                const pct = req > 0 ? Math.min(100, Math.round((entry.xp / req) * 100)) : 100;
                return (
                  <div key={entry.element} className="py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="text-sm font-semibold text-[#f7f2e8]">{meta.name}</span>
                      </div>
                      <span className="text-xs tabular-nums text-[#c4d0de]">
                        Mastery {entry.level} / {MAX_ELEMENT_MASTERY_LEVEL}
                        {req > 0 ? ` · ${entry.xp}/${req} XP` : ' · Max'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1e2b3d]">
                      <div className="h-full" style={{ width: `${pct}%`, backgroundColor: meta.color }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-0.5 text-[11px] text-[#9fb0c4]">
                      <span>{meta.perkSummary}</span>
                      <span className="tabular-nums">
                        {entry.totalHits} hits · {entry.totalDamage} dmg · {entry.totalHealing} heal · {entry.totalShieldAbsorbed} ward
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'spells' && (
            <div className="space-y-2">
              <p className="border-b border-white/10 pb-2 text-xs text-[#9fb0c4]">
                Hit enemies, heal, shield, or apply statuses to level spells. Evolving creates a new upgraded spell without overwriting the original.
              </p>
              <div className="divide-y divide-white/8">
                {spells.map((spell) => {
                  const mastery = snapshot.spellMastery.find((m) => m.spellId === spell.id);
                  const level = mastery?.level ?? 1;
                  const xp = mastery?.xp ?? 0;
                  const req = xpRequiredForSpellMastery(level);
                  const tier = mastery?.evolutionTier ?? 0;
                  const neededLevel = tier === 0 ? 3 : tier === 1 ? 6 : 99;
                  const canEvolve = tier < MAX_SPELL_EVOLUTION_TIER && level >= neededLevel;

                  return (
                    <div key={spell.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#f7f2e8]">{spell.name}</span>
                          <span className="text-[11px] text-[#9fb0c4]">
                            {ELEMENT_MASTERY_DESCRIPTIONS[spell.element].name}
                            {spell.fusionMeta ? ' · Fused' : spell.id.startsWith('custom_') ? ' · Custom' : ''}
                            {' · '}Mastery {level}/{MAX_SPELL_MASTERY_LEVEL}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] tabular-nums text-[#b8c4d4]">
                          {mastery
                            ? `${mastery.hits} hits · ${mastery.damageDealt} dmg · ${mastery.healingDone} heal · ${mastery.shieldGranted} ward · ${xp}/${req || 0} XP`
                            : 'Use this spell in combat to begin mastery progression.'}
                        </p>
                        {mastery && mastery.unlockedModifiers.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-[#7de0be]">
                            Evolved modifiers: {mastery.unlockedModifiers.join(' · ')}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        data-testid={`evolve-${spell.id}`}
                        disabled={!canEvolve}
                        onClick={() => {
                          const res = onEvolveSpell(spell.id);
                          showNotice(
                            res.ok && res.evolvedSpell
                              ? `Evolved ${res.evolvedSpell.name} added to your spell bar.`
                              : res.errors[0] || 'Cannot evolve yet.',
                            !res.ok,
                          );
                        }}
                        className={`flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold ${
                          tier >= MAX_SPELL_EVOLUTION_TIER
                            ? 'border border-[#6ce5ec]/35 bg-[#16303b] text-[#9decf0]'
                            : canEvolve
                              ? 'cursor-pointer bg-[#c49a52] text-[#111924] hover:bg-[#d6b06b]'
                              : 'cursor-not-allowed border border-white/10 bg-white/5 text-[#6d7c8f]'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {tier >= MAX_SPELL_EVOLUTION_TIER
                          ? 'Max Evolved'
                          : `Evolve (Lv ${neededLevel})`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'unlocks' && (
            <div className="space-y-2">
              <p className="border-b border-white/10 pb-2 text-xs tabular-nums text-[#9fb0c4]">
                Unlock Tokens: <strong className="text-[#f5cf6e]">{snapshot.unlockTokens}</strong> · Initial, custom, and fused spells are always preserved.
              </p>
              <div className="divide-y divide-white/8">
                {UNLOCK_CATALOG.map((entry) => {
                  const unlocked = unlockedIdSet.has(entry.id);
                  const tokenCost = entry.requirements.unlockTokens ?? 0;
                  const levelOk = !entry.requirements.minLevel || snapshot.level >= entry.requirements.minLevel;
                  const bossOk =
                    !entry.requirements.bossDefeated || defeatedBossSet.has(entry.requirements.bossDefeated);
                  const masteryOk =
                    !entry.requirements.elementMastery ||
                    (elementMasteryMap.get(entry.requirements.elementMastery.element)?.level ?? 1) >=
                      entry.requirements.elementMastery.minLevel;
                  const canClaim = !unlocked && tokenCost > 0 && levelOk && bossOk && masteryOk && snapshot.unlockTokens >= tokenCost;
                  const inSpellBook = entry.spellTemplate ? spellMap.has(entry.spellTemplate.id) : false;

                  return (
                    <div key={entry.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#f7f2e8]">{entry.name}</span>
                          <span className="text-[11px] text-[#9fb0c4]">
                            {entry.category.replace('_', ' ')} · {formatRequirementSummary(entry)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#b8c4d4]">{entry.description}</p>
                        {entry.modifierEffectText && (
                          <p className="mt-0.5 text-[11px] text-[#7de0be]">{entry.modifierEffectText}</p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {unlocked ? (
                          <span className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#7de0be]">
                            <Award className="h-4 w-4" />
                            {inSpellBook ? 'Unlocked & Ready' : 'Unlocked'}
                          </span>
                        ) : tokenCost > 0 ? (
                          <button
                            type="button"
                            disabled={!canClaim}
                            onClick={() => {
                              const res = onClaimUnlock(entry.id);
                              showNotice(
                                res.ok ? `Unlocked ${entry.name}.` : res.reason || 'Requirements not met.',
                                !res.ok,
                              );
                            }}
                            className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-semibold ${
                              canClaim
                                ? 'cursor-pointer bg-[#c49a52] text-[#111924] hover:bg-[#d6b06b]'
                                : 'cursor-not-allowed border border-white/10 bg-white/5 text-[#6d7c8f]'
                            }`}
                          >
                            Claim ({tokenCost})
                          </button>
                        ) : (
                          <span className="inline-flex min-h-[36px] items-center gap-1 text-xs text-[#8ea1b8]">
                            <Lock className="h-3.5 w-3.5" />
                            Locked
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-white/6 py-1.5">
      <span className="text-[#9fb0c4]">{label}</span>
      <span className="font-mono font-semibold tabular-nums text-[#f4efe6]">{value}</span>
    </div>
  );
}
