import { INITIAL_SPELLS } from './SpellDefinitions';
import { validateSpellDefinition } from './SpellValidator';
import type { SpellDefinition } from './types';

/**
 * Dynamic registry of validated SpellDefinitions. Future Spell Editor and
 * Spell Fusion modules can register custom player creations at runtime.
 */
export class SpellRegistry {
  private readonly spells = new Map<string, SpellDefinition>();

  constructor(initialSpells: readonly SpellDefinition[] = INITIAL_SPELLS) {
    for (const spell of initialSpells) {
      this.register(spell);
    }
  }

  register(spell: SpellDefinition): { ok: boolean; errors: string[] } {
    const validation = validateSpellDefinition(spell);
    if (!validation.valid) {
      return { ok: false, errors: validation.errors };
    }
    this.spells.set(spell.id, spell);
    return { ok: true, errors: [] };
  }

  unregister(spellId: string): boolean {
    return this.spells.delete(spellId);
  }

  get(spellId: string): SpellDefinition | undefined {
    return this.spells.get(spellId);
  }

  has(spellId: string): boolean {
    return this.spells.has(spellId);
  }

  list(): readonly SpellDefinition[] {
    return Array.from(this.spells.values());
  }

  clear(): void {
    this.spells.clear();
  }
}
