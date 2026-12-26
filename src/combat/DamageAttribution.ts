import { isValidElementId } from '../magic/ElementSystem';
import type { ElementId } from '../magic/types';
import type { CombatDamageElement, DamageCategory } from './DamageTypes';

const ELEMENT_ORDER: readonly ElementId[] = [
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

const ELEMENT_INDEX: Record<ElementId, number> = {
  fire: 0,
  water: 1,
  ice: 2,
  lightning: 3,
  earth: 4,
  wind: 5,
  arcane: 6,
  light: 7,
  darkness: 8,
};

export interface DamageSourceRecord {
  sourceEntityId: string;
  sourceSpellId?: string;
  element: CombatDamageElement;
  category: DamageCategory;
  executionId?: number;
  isPeriodic: boolean;
  amount: number;
  causedDeath: boolean;
}

export interface DefeatAttribution {
  /** True only when the final lethal hit came from the player ('player'). */
  isPlayerKill: boolean;
  /** Element credited for the kill; undefined for environmental/non-player kills or physical damage. */
  element?: ElementId;
  /** Spell ID responsible for the lethal blow, if player spell. */
  sourceSpellId?: string;
  /** Exact source entity ID responsible for the lethal blow. */
  sourceEntityId: string;
  /** Damage category of the lethal blow. */
  category: DamageCategory;
  /** Spell execution ID responsible for the lethal blow, when available. */
  executionId?: number;
  /** True if a periodic/DoT tick dealt the final blow. */
  isPeriodic: boolean;
  /** Element with the highest cumulative player damage against this target (diagnostic/tie-breaker). */
  dominantPlayerElement?: ElementId;
  /** Total validated player damage dealt to this target across all elements. */
  totalPlayerDamage: number;
}

/**
 * Lightweight, allocation-free damage source attribution tracker reused by
 * both EnemyEntity and BossEntity. Preserves the exact lethal damage event
 * (direct, area, DoT, delayed, secondary fusion, or non-player/environmental)
 * alongside cumulative player elemental contributions.
 */
export class DamageAttributionTracker {
  private readonly playerTotals = new Float64Array(ELEMENT_ORDER.length);
  private totalPlayerDamage = 0;
  private hasLethal = false;
  private readonly lethalRecord: DamageSourceRecord = {
    sourceEntityId: '',
    sourceSpellId: undefined,
    element: 'physical',
    category: 'direct',
    executionId: undefined,
    isPeriodic: false,
    amount: 0,
    causedDeath: false,
  };
  private hasLast = false;
  private readonly lastRecord: DamageSourceRecord = {
    sourceEntityId: '',
    sourceSpellId: undefined,
    element: 'physical',
    category: 'direct',
    executionId: undefined,
    isPeriodic: false,
    amount: 0,
    causedDeath: false,
  };

  record(
    sourceEntityId: string,
    element: CombatDamageElement,
    category: DamageCategory,
    amount: number,
    isPeriodic: boolean,
    causedDeath: boolean,
    sourceSpellId?: string,
    executionId?: number,
  ): void {
    if (!Number.isFinite(amount) || amount <= 0) return;

    this.hasLast = true;
    this.lastRecord.sourceEntityId = sourceEntityId;
    this.lastRecord.sourceSpellId = sourceSpellId;
    this.lastRecord.element = element;
    this.lastRecord.category = category;
    this.lastRecord.executionId = executionId;
    this.lastRecord.isPeriodic = isPeriodic;
    this.lastRecord.amount = amount;
    this.lastRecord.causedDeath = causedDeath;

    if (sourceEntityId === 'player') {
      this.totalPlayerDamage += amount;
      if (isValidElementId(element)) {
        this.playerTotals[ELEMENT_INDEX[element]] += amount;
      }
    }

    if (causedDeath && !this.hasLethal) {
      this.hasLethal = true;
      this.lethalRecord.sourceEntityId = sourceEntityId;
      this.lethalRecord.sourceSpellId = sourceSpellId;
      this.lethalRecord.element = element;
      this.lethalRecord.category = category;
      this.lethalRecord.executionId = executionId;
      this.lethalRecord.isPeriodic = isPeriodic;
      this.lethalRecord.amount = amount;
      this.lethalRecord.causedDeath = true;
    }
  }

  getDominantPlayerElement(): ElementId | undefined {
    let bestIdx = -1;
    let bestVal = 0;
    for (let i = 0; i < this.playerTotals.length; i++) {
      const val = this.playerTotals[i];
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    return bestIdx >= 0 ? ELEMENT_ORDER[bestIdx] : undefined;
  }

  /**
   * Resolves deterministic defeat attribution.
   * Prefers the verified final lethal damage event; never falls back to currently selected spells.
   * Environmental / non-player lethal blows yield `isPlayerKill: false` and `element: undefined`.
   */
  resolveDefeatAttribution(): DefeatAttribution {
    const dominantPlayerElement = this.getDominantPlayerElement();
    const record = this.hasLethal ? this.lethalRecord : this.hasLast ? this.lastRecord : null;

    if (!record) {
      return {
        isPlayerKill: false,
        element: undefined,
        sourceSpellId: undefined,
        sourceEntityId: 'unknown',
        category: 'direct',
        executionId: undefined,
        isPeriodic: false,
        dominantPlayerElement,
        totalPlayerDamage: this.totalPlayerDamage,
      };
    }

    const isPlayerKill = record.sourceEntityId === 'player';
    const element = isPlayerKill && isValidElementId(record.element) ? record.element : undefined;

    return {
      isPlayerKill,
      element,
      sourceSpellId: isPlayerKill ? record.sourceSpellId : undefined,
      sourceEntityId: record.sourceEntityId,
      category: record.category,
      executionId: record.executionId,
      isPeriodic: record.isPeriodic,
      dominantPlayerElement,
      totalPlayerDamage: this.totalPlayerDamage,
    };
  }

  getElementContribution(element: ElementId): number {
    return this.playerTotals[ELEMENT_INDEX[element]];
  }

  reset(): void {
    this.playerTotals.fill(0);
    this.totalPlayerDamage = 0;
    this.hasLethal = false;
    this.hasLast = false;
    this.lethalRecord.sourceEntityId = '';
    this.lethalRecord.sourceSpellId = undefined;
    this.lethalRecord.executionId = undefined;
    this.lethalRecord.causedDeath = false;
    this.lastRecord.sourceEntityId = '';
    this.lastRecord.sourceSpellId = undefined;
    this.lastRecord.executionId = undefined;
    this.lastRecord.causedDeath = false;
  }
}
