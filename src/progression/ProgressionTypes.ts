import type { BossId } from '../bosses/BossTypes';
import type { CombatDamageElement } from '../combat/DamageTypes';
import type { EnemyArchetypeId } from '../enemies/EnemyTypes';
import type { ElementId, SpellDefinition } from '../magic/types';

export const ALL_ELEMENTS: readonly ElementId[] = [
  'fire',
  'water',
  'ice',
  'lightning',
  'earth',
  'wind',
  'arcane',
  'light',
  'darkness',
];

export type AttributeId = 'vitality' | 'arcanePower' | 'focus' | 'resilience' | 'agility';

export const ALL_ATTRIBUTES: readonly AttributeId[] = [
  'vitality',
  'arcanePower',
  'focus',
  'resilience',
  'agility',
];

export type SkillBranchId = 'offensive' | 'defensive' | 'elemental' | 'mobility' | 'arcane';

export type ProgressionTabId =
  | 'overview'
  | 'attributes'
  | 'skills'
  | 'elements'
  | 'spells'
  | 'unlocks';

export type MasterySourceKind =
  | 'spell_hit'
  | 'effective_heal'
  | 'shield_absorb'
  | 'status_applied'
  | 'enemy_defeat'
  | 'encounter_complete'
  | 'boss_defeat';

export type SpellEvolutionArchetype = 'precision' | 'sustained' | 'defensive' | 'tactical';

export interface PlayerAttributes {
  vitality: number;
  arcanePower: number;
  focus: number;
  resilience: number;
  agility: number;
}

export interface ElementRuntimeModifier {
  damageMult: number;
  healMult: number;
  shieldMult: number;
  statusDurationMult: number;
  statusMagnitudeMult: number;
  knockbackMult: number;
  manaCostMult: number;
  extraChainTargets: number;
  extraAreaRadius: number;
  interruptBonus: number;
}

export interface DerivedPlayerStats {
  maxHealth: number;
  healthRegenPerSec: number;
  maxMana: number;
  manaRegenPerSec: number;
  spellDamageMult: number;
  spellHealMult: number;
  shieldPowerMult: number;
  manaCostMult: number;
  cooldownMult: number;
  armorBonus: number;
  damageReductionBonus: number;
  moveSpeedMult: number;
  castRecoveryMult: number;
  chargeSpeedMult: number;
  extraResistance: Partial<Record<CombatDamageElement, number>>;
  extraChainTargets: number;
  fusionPowerBonus: number;
  elementModifiers: Record<ElementId, ElementRuntimeModifier>;
}

export interface ElementMasteryEntry {
  element: ElementId;
  level: number;
  xp: number;
  totalHits: number;
  totalDamage: number;
  totalHealing: number;
  totalShieldAbsorbed: number;
  statusesApplied: number;
  encountersUsed: number;
}

export interface SpellMasteryEntry {
  spellId: string;
  spellName: string;
  element: ElementId;
  isCustom: boolean;
  isFused: boolean;
  isEvolved?: boolean;
  evolutionBaseSpellId?: string;
  archetype: SpellEvolutionArchetype;
  level: number;
  xp: number;
  casts: number;
  hits: number;
  damageDealt: number;
  healingDone: number;
  shieldGranted: number;
  statusApplied: number;
  evolutionTier: number;
  evolvedSpellIds: string[];
  unlockedModifiers: string[];
}

export interface SkillNodeDefinition {
  id: string;
  branch: SkillBranchId;
  name: string;
  description: string;
  tradeOff: string;
  cost: number;
  minLevel: number;
  prerequisites: readonly string[];
  requiredElement?: { element: ElementId; minMastery: number };
  effects: {
    spellDamageMult?: number;
    spellHealMult?: number;
    shieldPowerMult?: number;
    manaCostMult?: number;
    cooldownMult?: number;
    maxHealthBonus?: number;
    maxManaBonus?: number;
    armorBonus?: number;
    moveSpeedMult?: number;
    chargeSpeedMult?: number;
    statusMagnitudeMult?: number;
    extraChainTargets?: number;
    fusionPowerBonus?: number;
    elementResistAll?: number;
  };
}

export type UnlockCategory = 'spell' | 'modifier' | 'forge_component';

export interface UnlockRequirement {
  minLevel?: number;
  elementMastery?: { element: ElementId; minLevel: number };
  bossDefeated?: BossId;
  unlockTokens?: number;
  encounterCleared?: string;
}

export interface UnlockEntryDefinition {
  id: string;
  name: string;
  category: UnlockCategory;
  description: string;
  element?: ElementId;
  requirements: UnlockRequirement;
  spellTemplate?: SpellDefinition;
  forgeComponentId?: string;
  modifierEffectText?: string;
}

export interface RewardSourcePayload {
  rewardId: string;
  sourceType: 'enemy' | 'elite' | 'encounter' | 'boss' | 'objective';
  label: string;
  xp: number;
  masteryXp?: number;
  element?: ElementId;
  skillPoints?: number;
  unlockTokens?: number;
  /** When false, rewardId is treated as globally unique across runs/reloads. Defaults to true for scoped encounter/enemy/boss runs. */
  repeatable?: boolean;
  firstDefeatBonusKey?: string;
  firstDefeatBonusXp?: number;
  firstDefeatSkillPoints?: number;
  firstDefeatUnlockTokens?: number;
  unlockIds?: readonly string[];
  enemyArchetypeId?: EnemyArchetypeId;
  bossId?: BossId;
  encounterId?: string;
  timestampMs?: number;
}

export interface RewardGrantResult {
  granted: boolean;
  duplicate: boolean;
  rewardId: string;
  label: string;
  xpGranted: number;
  bonusXpGranted: number;
  levelsGained: number;
  skillPointsGranted: number;
  attributePointsGranted: number;
  unlockTokensGranted: number;
  newUnlocks: string[];
  firstDefeatBonusApplied: boolean;
}

export interface ProgressionSaveData {
  schemaVersion: number;
  updatedAtIso: string;
  level: number;
  xp: number;
  totalXpEarned: number;
  attributePoints: number;
  skillPoints: number;
  unlockTokens: number;
  respecCount: number;
  attributes: PlayerAttributes;
  unlockedSkills: string[];
  elementMastery: Record<ElementId, ElementMasteryEntry>;
  spellMastery: Record<string, SpellMasteryEntry>;
  unlockedIds: string[];
  claimedRewardIds: string[];
  firstDefeatBossIds: string[];
  clearedEncounterIds: string[];
  claimedFirstBonusKeys?: string[];
  stats: {
    enemiesDefeated: number;
    bossesDefeated: number;
    encountersCompleted: number;
    totalDamageDealt: number;
    totalHealingDone: number;
    totalShieldAbsorbed: number;
  };
}

export interface ProgressionStorageAdapter {
  load(): {
    data: ProgressionSaveData | null;
    warnings: string[];
    migrated: boolean;
    incompatibleVersion?: boolean;
  };
  save(data: ProgressionSaveData): boolean;
  clear(): void;
}

export type ProgressionEvent =
  | { type: 'xp_gained'; amount: number; totalXp: number; sourceLabel: string }
  | { type: 'level_up'; previousLevel: number; newLevel: number; attributePointsGained: number; skillPointsGained: number }
  | { type: 'attribute_changed'; attribute: AttributeId; value: number; remainingPoints: number }
  | { type: 'respec'; scope: 'attributes' | 'skills'; refundedPoints: number }
  | { type: 'elemental_mastery_up'; element: ElementId; newLevel: number }
  | { type: 'spell_mastery_up'; spellId: string; spellName: string; newLevel: number }
  | { type: 'spell_evolved'; baseSpellId: string; evolvedSpell: SpellDefinition; tier: number }
  | { type: 'skill_unlocked'; skillId: string; branch: SkillBranchId; name: string }
  | { type: 'unlock_granted'; unlockId: string; name: string; category: UnlockCategory }
  | { type: 'reward_claimed'; result: RewardGrantResult }
  | { type: 'progression_reset' }
  | { type: 'state_loaded'; level: number; migrated: boolean };

export interface RewardBannerItem {
  id: string;
  label: string;
  detail: string;
  accent: 'xp' | 'level' | 'boss' | 'mastery' | 'unlock';
  timestampMs: number;
}

export interface ProgressionSnapshot {
  level: number;
  maxLevel: number;
  xp: number;
  xpForNextLevel: number;
  xpProgressFraction: number;
  totalXpEarned: number;
  attributePoints: number;
  skillPoints: number;
  unlockTokens: number;
  respecCount: number;
  attributes: PlayerAttributes;
  derivedStats: DerivedPlayerStats;
  unlockedSkills: readonly string[];
  elementMastery: readonly ElementMasteryEntry[];
  spellMastery: readonly SpellMasteryEntry[];
  unlockedIds: readonly string[];
  firstDefeatBossIds: readonly string[];
  clearedEncounterIds: readonly string[];
  claimedRewardCount: number;
  recentRewards: readonly RewardBannerItem[];
  stats: ProgressionSaveData['stats'];
}
