/**
 * Persistence schema types for player preferences and versioned custom spell storage.
 * Preserves Phase 1 SavedSpellLibrary contract for backward compatibility.
 */

import type { QualityTier } from '../core/config';
import type { SpellBlueprint, SpellDefinition } from '../magic/types';

export interface PlayerDevicePreferences {
  qualityTier: QualityTier;
  muted: boolean;
}

export interface SavedSpellDefinitionsLibrary {
  schemaVersion: number;
  updatedAtIso: string;
  spells: SpellDefinition[];
}

// Preserved Phase 1 contract
export interface SavedSpellLibrary {
  ownerId: string;
  schemaVersion: number;
  updatedAtIso: string;
  spells: SpellBlueprint[];
}
