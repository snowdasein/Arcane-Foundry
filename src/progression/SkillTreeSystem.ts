import { SKILL_TREE_NODES } from './ProgressionConfig';
import type { ElementalMasterySystem } from './ElementalMasterySystem';
import type { SkillNodeDefinition } from './ProgressionTypes';

/**
 * Manages the 5-branch skill tree with prerequisite checks, level & elemental mastery gates,
 * point validation, and clean full respec refunds.
 */
export class SkillTreeSystem {
  private readonly unlocked = new Set<string>();
  private availablePoints = 0;

  getAvailablePoints(): number {
    return this.availablePoints;
  }

  addPoints(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.availablePoints += Math.floor(amount);
  }

  getUnlockedIds(): string[] {
    return Array.from(this.unlocked);
  }

  isUnlocked(skillId: string): boolean {
    return this.unlocked.has(skillId);
  }

  getNode(skillId: string): SkillNodeDefinition | undefined {
    return SKILL_TREE_NODES.find((n) => n.id === skillId);
  }

  canUnlock(
    skillId: string,
    playerLevel: number,
    elementMastery: ElementalMasterySystem,
  ): { ok: boolean; reason?: string } {
    const node = this.getNode(skillId);
    if (!node) return { ok: false, reason: 'Skill node not found.' };
    if (this.unlocked.has(skillId)) return { ok: false, reason: 'Already unlocked.' };
    if (playerLevel < node.minLevel) {
      return { ok: false, reason: `Requires Level ${node.minLevel}.` };
    }
    if (this.availablePoints < node.cost) {
      return { ok: false, reason: `Requires ${node.cost} skill point${node.cost === 1 ? '' : 's'}.` };
    }
    for (let i = 0; i < node.prerequisites.length; i++) {
      if (!this.unlocked.has(node.prerequisites[i])) {
        const prereq = this.getNode(node.prerequisites[i]);
        return { ok: false, reason: `Requires ${prereq?.name ?? node.prerequisites[i]}.` };
      }
    }
    if (node.requiredElement) {
      const m = elementMastery.getLevel(node.requiredElement.element);
      if (m < node.requiredElement.minMastery) {
        return {
          ok: false,
          reason: `Requires ${node.requiredElement.element} Mastery ${node.requiredElement.minMastery}.`,
        };
      }
    }
    return { ok: true };
  }

  unlock(
    skillId: string,
    playerLevel: number,
    elementMastery: ElementalMasterySystem,
  ): { ok: boolean; node?: SkillNodeDefinition; reason?: string } {
    const check = this.canUnlock(skillId, playerLevel, elementMastery);
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }
    const node = this.getNode(skillId)!;
    this.availablePoints -= node.cost;
    this.unlocked.add(skillId);
    return { ok: true, node };
  }

  respec(): number {
    let refunded = 0;
    this.unlocked.forEach((id) => {
      const node = this.getNode(id);
      if (node) refunded += node.cost;
    });
    this.unlocked.clear();
    this.availablePoints += refunded;
    return refunded;
  }

  hydrate(unlockedIds: unknown, availablePoints: number): void {
    this.unlocked.clear();
    if (Array.isArray(unlockedIds)) {
      const validIds = new Set(SKILL_TREE_NODES.map((n) => n.id));
      for (let i = 0; i < unlockedIds.length; i++) {
        const id = unlockedIds[i];
        if (typeof id === 'string' && validIds.has(id)) {
          this.unlocked.add(id);
        }
      }
    }
    this.availablePoints =
      typeof availablePoints === 'number' && Number.isFinite(availablePoints) && availablePoints >= 0
        ? Math.floor(availablePoints)
        : 0;
  }

  reset(): void {
    this.unlocked.clear();
    this.availablePoints = 0;
  }
}
