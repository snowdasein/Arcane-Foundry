import { UNLOCK_CATALOG } from './ProgressionConfig';
import type { ElementalMasterySystem } from './ElementalMasterySystem';
import type { UnlockEntryDefinition } from './ProgressionTypes';

/**
 * Manages level, mastery, boss, encounter, and token-based unlocks for spells,
 * spell evolution modifiers, and Spell Forge components.
 */
export class UnlockSystem {
  private readonly unlockedIds = new Set<string>();
  private unlockTokens = 0;

  getTokens(): number {
    return this.unlockTokens;
  }

  addTokens(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.unlockTokens += Math.floor(amount);
  }

  getUnlockedIds(): string[] {
    return Array.from(this.unlockedIds);
  }

  isUnlocked(unlockId: string): boolean {
    return this.unlockedIds.has(unlockId);
  }

  getEntry(unlockId: string): UnlockEntryDefinition | undefined {
    return UNLOCK_CATALOG.find((u) => u.id === unlockId);
  }

  getCatalog(): readonly UnlockEntryDefinition[] {
    return UNLOCK_CATALOG;
  }

  grantDirect(unlockId: string): UnlockEntryDefinition | null {
    const entry = this.getEntry(unlockId);
    if (!entry || this.unlockedIds.has(unlockId)) return null;
    this.unlockedIds.add(unlockId);
    return entry;
  }

  /**
   * Automatically grants any catalog entries whose passive requirements (level, mastery, boss, encounter)
   * are satisfied without requiring unlock tokens.
   */
  evaluatePassiveUnlocks(
    playerLevel: number,
    elementMastery: ElementalMasterySystem,
    defeatedBossIds: ReadonlySet<string>,
    clearedEncounterIds: ReadonlySet<string>,
  ): UnlockEntryDefinition[] {
    const newlyUnlocked: UnlockEntryDefinition[] = [];
    for (let i = 0; i < UNLOCK_CATALOG.length; i++) {
      const entry = UNLOCK_CATALOG[i];
      if (this.unlockedIds.has(entry.id)) continue;
      const req = entry.requirements;
      if (req.unlockTokens && req.unlockTokens > 0) continue; // Token unlocks must be claimed explicitly

      const levelOk = !req.minLevel || playerLevel >= req.minLevel;
      const masteryOk =
        !req.elementMastery ||
        elementMastery.getLevel(req.elementMastery.element) >= req.elementMastery.minLevel;
      const bossOk = !req.bossDefeated || defeatedBossIds.has(req.bossDefeated);
      const encOk = !req.encounterCleared || clearedEncounterIds.has(req.encounterCleared);

      if (levelOk && masteryOk && bossOk && encOk) {
        this.unlockedIds.add(entry.id);
        newlyUnlocked.push(entry);
      }
    }
    return newlyUnlocked;
  }

  claimWithToken(
    unlockId: string,
    playerLevel: number,
    elementMastery: ElementalMasterySystem,
    defeatedBossIds: ReadonlySet<string>,
    clearedEncounterIds: ReadonlySet<string>,
  ): { ok: boolean; entry?: UnlockEntryDefinition; reason?: string } {
    const entry = this.getEntry(unlockId);
    if (!entry) return { ok: false, reason: 'Unlock entry not found.' };
    if (this.unlockedIds.has(unlockId)) return { ok: false, reason: 'Already unlocked.' };
    const req = entry.requirements;
    if (req.minLevel && playerLevel < req.minLevel) {
      return { ok: false, reason: `Requires Level ${req.minLevel}.` };
    }
    if (req.elementMastery && elementMastery.getLevel(req.elementMastery.element) < req.elementMastery.minLevel) {
      return {
        ok: false,
        reason: `Requires ${req.elementMastery.element} Mastery ${req.elementMastery.minLevel}.`,
      };
    }
    if (req.bossDefeated && !defeatedBossIds.has(req.bossDefeated)) {
      return { ok: false, reason: `Defeat ${req.bossDefeated.replace('_', ' ')} first.` };
    }
    if (req.encounterCleared && !clearedEncounterIds.has(req.encounterCleared)) {
      return { ok: false, reason: `Clear ${req.encounterCleared} first.` };
    }
    const cost = req.unlockTokens ?? 0;
    if (this.unlockTokens < cost) {
      return { ok: false, reason: `Requires ${cost} Unlock Token${cost === 1 ? '' : 's'}.` };
    }
    this.unlockTokens -= cost;
    this.unlockedIds.add(unlockId);
    return { ok: true, entry };
  }

  hydrate(unlockedIds: unknown, unlockTokens: number): void {
    this.unlockedIds.clear();
    if (Array.isArray(unlockedIds)) {
      const validIds = new Set(UNLOCK_CATALOG.map((u) => u.id));
      for (let i = 0; i < unlockedIds.length; i++) {
        const id = unlockedIds[i];
        if (typeof id === 'string' && validIds.has(id)) {
          this.unlockedIds.add(id);
        }
      }
    }
    this.unlockTokens =
      typeof unlockTokens === 'number' && Number.isFinite(unlockTokens) && unlockTokens >= 0
        ? Math.floor(unlockTokens)
        : 0;
  }

  reset(): void {
    this.unlockedIds.clear();
    this.unlockTokens = 0;
  }
}
