import type { ElementId } from '../magic/types';
import {
  createDefaultElementMasteryMap,
  MAX_ELEMENT_MASTERY_LEVEL,
  xpRequiredForElementMastery,
} from './ProgressionConfig';
import { ALL_ELEMENTS, type ElementMasteryEntry, type MasterySourceKind } from './ProgressionTypes';

/**
 * Tracks independent mastery progression for all nine magical elements.
 * Only meaningful combat/utility actions earn mastery XP (empty-space casts grant zero).
 */
export class ElementalMasterySystem {
  private entries: Record<ElementId, ElementMasteryEntry> = createDefaultElementMasteryMap();

  getEntry(element: ElementId): ElementMasteryEntry {
    return { ...this.entries[element] };
  }

  getMap(): Record<ElementId, ElementMasteryEntry> {
    const copy = {} as Record<ElementId, ElementMasteryEntry>;
    for (let i = 0; i < ALL_ELEMENTS.length; i++) {
      const el = ALL_ELEMENTS[i];
      copy[el] = { ...this.entries[el] };
    }
    return copy;
  }

  getAll(): ElementMasteryEntry[] {
    return ALL_ELEMENTS.map((el) => ({ ...this.entries[el] }));
  }

  getLevel(element: ElementId): number {
    return this.entries[element]?.level ?? 1;
  }

  recordMeaningfulUse(
    element: ElementId,
    source: MasterySourceKind,
    amount: number,
    explicitXp?: number,
  ): { xpAdded: number; levelsGained: number[]; newLevel: number } {
    const entry = this.entries[element];
    if (!entry || !Number.isFinite(amount) || amount < 0) {
      return { xpAdded: 0, levelsGained: [], newLevel: entry?.level ?? 1 };
    }

    let xpGain = 0;
    switch (source) {
      case 'spell_hit':
        if (amount <= 0) return { xpAdded: 0, levelsGained: [], newLevel: entry.level };
        entry.totalHits += 1;
        entry.totalDamage += Math.round(amount);
        xpGain = Math.min(20, Math.max(2, Math.round(amount * 0.2)));
        break;
      case 'effective_heal':
        if (amount <= 0) return { xpAdded: 0, levelsGained: [], newLevel: entry.level };
        entry.totalHealing += Math.round(amount);
        xpGain = Math.min(18, Math.max(2, Math.round(amount * 0.28)));
        break;
      case 'shield_absorb':
        if (amount <= 0) return { xpAdded: 0, levelsGained: [], newLevel: entry.level };
        entry.totalShieldAbsorbed += Math.round(amount);
        xpGain = Math.min(18, Math.max(2, Math.round(amount * 0.25)));
        break;
      case 'status_applied':
        entry.statusesApplied += 1;
        xpGain = 5;
        break;
      case 'enemy_defeat':
        entry.encountersUsed += 1;
        xpGain = explicitXp !== undefined ? Math.max(0, Math.round(explicitXp)) : 18;
        break;
      case 'encounter_complete':
        entry.encountersUsed += 1;
        xpGain = explicitXp !== undefined ? Math.max(0, Math.round(explicitXp)) : 30;
        break;
      case 'boss_defeat':
        entry.encountersUsed += 1;
        xpGain = explicitXp !== undefined ? Math.max(0, Math.round(explicitXp)) : 70;
        break;
    }

    if (explicitXp !== undefined && Number.isFinite(explicitXp) && explicitXp >= 0) {
      xpGain = Math.round(explicitXp);
    }

    const levelsGained: number[] = [];
    if (entry.level < MAX_ELEMENT_MASTERY_LEVEL && xpGain > 0) {
      entry.xp += xpGain;
      while (entry.level < MAX_ELEMENT_MASTERY_LEVEL) {
        const req = xpRequiredForElementMastery(entry.level);
        if (req <= 0 || entry.xp < req) break;
        entry.xp -= req;
        entry.level += 1;
        levelsGained.push(entry.level);
      }
      if (entry.level >= MAX_ELEMENT_MASTERY_LEVEL) {
        entry.xp = 0;
      }
    }

    return { xpAdded: xpGain, levelsGained, newLevel: entry.level };
  }

  hydrate(raw: Partial<Record<ElementId, Partial<ElementMasteryEntry>>> | undefined): void {
    const defaults = createDefaultElementMasteryMap();
    for (let i = 0; i < ALL_ELEMENTS.length; i++) {
      const el = ALL_ELEMENTS[i];
      const src = raw?.[el];
      const base = defaults[el];
      if (!src || typeof src !== 'object') {
        this.entries[el] = base;
        continue;
      }
      const level =
        typeof src.level === 'number' && Number.isFinite(src.level)
          ? Math.max(1, Math.min(MAX_ELEMENT_MASTERY_LEVEL, Math.floor(src.level)))
          : 1;
      this.entries[el] = {
        element: el,
        level,
        xp: level >= MAX_ELEMENT_MASTERY_LEVEL ? 0 : Math.max(0, Math.floor(Number.isFinite(src.xp) ? src.xp! : 0)),
        totalHits: Math.max(0, Math.floor(Number.isFinite(src.totalHits) ? src.totalHits! : 0)),
        totalDamage: Math.max(0, Math.floor(Number.isFinite(src.totalDamage) ? src.totalDamage! : 0)),
        totalHealing: Math.max(0, Math.floor(Number.isFinite(src.totalHealing) ? src.totalHealing! : 0)),
        totalShieldAbsorbed: Math.max(
          0,
          Math.floor(Number.isFinite(src.totalShieldAbsorbed) ? src.totalShieldAbsorbed! : 0),
        ),
        statusesApplied: Math.max(0, Math.floor(Number.isFinite(src.statusesApplied) ? src.statusesApplied! : 0)),
        encountersUsed: Math.max(0, Math.floor(Number.isFinite(src.encountersUsed) ? src.encountersUsed! : 0)),
      };
    }
  }

  reset(): void {
    this.entries = createDefaultElementMasteryMap();
  }
}
