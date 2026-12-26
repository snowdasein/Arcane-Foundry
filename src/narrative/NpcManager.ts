import { RegionManager } from '../world-exploration/RegionManager';
import type { InteractableInstance, RegionId } from '../world-exploration/WorldTypes';
import type {
  NarrativeContext,
  NpcAvailabilityCondition,
  NpcDefinition,
  NpcId,
  NpcQuestIndicator,
  NpcSnapshot,
} from './NarrativeTypes';

export interface RegisterNpcResult {
  ok: boolean;
  reason?: string;
}

/**
 * Pure registry and active-region availability manager for NPC definitions.
 * Enforces unique stable IDs, valid coordinates, and region-scoped lookup so
 * NPCs from inactive, unknown, or locked regions can never be interacted with.
 */
export class NpcManager {
  private readonly definitions = new Map<NpcId, NpcDefinition>();
  private readonly talkedNpcIds = new Set<NpcId>();

  constructor(initialNpcs: readonly NpcDefinition[] = []) {
    for (let i = 0; i < initialNpcs.length; i++) {
      this.register(initialNpcs[i]);
    }
  }

  register(def: NpcDefinition, regionArenaRadius?: number): RegisterNpcResult {
    const id = typeof def?.id === 'string' ? def.id.trim() : '';
    if (!id) {
      return { ok: false, reason: 'NPC ID must be a non-empty string.' };
    }
    if (this.definitions.has(id)) {
      return { ok: false, reason: `NPC ID "${id}" is already registered.` };
    }
    if (!def.displayName || !def.displayName.trim()) {
      return { ok: false, reason: `NPC "${id}" requires a displayName.` };
    }
    const regionId = typeof def.regionId === 'string' ? def.regionId.trim() : '';
    if (!regionId) {
      return { ok: false, reason: `NPC "${id}" requires a regionId.` };
    }
    if (
      !def.position ||
      !Number.isFinite(def.position.x) ||
      !Number.isFinite(def.position.y) ||
      !Number.isFinite(def.position.z)
    ) {
      return { ok: false, reason: `NPC "${id}" requires a finite position.` };
    }
    if (
      regionArenaRadius !== undefined &&
      !RegionManager.isWithinArenaBounds(def.position, regionArenaRadius)
    ) {
      return {
        ok: false,
        reason: `NPC "${id}" position exceeds region "${regionId}" arenaRadius (${regionArenaRadius}).`,
      };
    }
    if (typeof def.yaw !== 'number' || !Number.isFinite(def.yaw)) {
      return { ok: false, reason: `NPC "${id}" requires a finite yaw.` };
    }
    if (typeof def.interactRadius !== 'number' || !Number.isFinite(def.interactRadius) || def.interactRadius <= 0) {
      return { ok: false, reason: `NPC "${id}" requires a positive finite interactRadius.` };
    }
    if (!def.defaultDialogueId || !def.defaultDialogueId.trim()) {
      return { ok: false, reason: `NPC "${id}" requires a defaultDialogueId.` };
    }

    this.definitions.set(id, def);
    return { ok: true };
  }

  has(npcId: NpcId): boolean {
    return this.definitions.has(npcId);
  }

  get(npcId: NpcId): NpcDefinition | undefined {
    return this.definitions.get(npcId);
  }

  list(): NpcDefinition[] {
    return Array.from(this.definitions.values());
  }

  validateAgainstRegions(regions: RegionManager): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    for (const def of this.definitions.values()) {
      const region = regions.get(def.regionId);
      if (!region) {
        errors.push(`NPC "${def.id}" references unknown region "${def.regionId}".`);
        continue;
      }
      if (!RegionManager.isWithinArenaBounds(def.position, region.arenaRadius)) {
        errors.push(`NPC "${def.id}" position exceeds region "${def.regionId}" arenaRadius (${region.arenaRadius}).`);
      }
    }
    return { ok: errors.length === 0, errors };
  }

  static isAvailabilityMet(
    cond: NpcAvailabilityCondition | undefined,
    ctx: NarrativeContext,
  ): boolean {
    if (!cond) return true;
    if (typeof cond.minPlayerLevel === 'number' && ctx.playerLevel < cond.minPlayerLevel) {
      return false;
    }
    if (cond.requiredDiscoveries) {
      for (let i = 0; i < cond.requiredDiscoveries.length; i++) {
        if (!ctx.discoveredPointIds.has(cond.requiredDiscoveries[i])) {
          return false;
        }
      }
    }
    if (cond.requiredClaimedQuestIds) {
      for (let i = 0; i < cond.requiredClaimedQuestIds.length; i++) {
        if (ctx.getQuestState(cond.requiredClaimedQuestIds[i]) !== 'claimed') {
          return false;
        }
      }
    }
    if (cond.requiredRegionFlags) {
      for (let i = 0; i < cond.requiredRegionFlags.length; i++) {
        const f = cond.requiredRegionFlags[i];
        if (ctx.getRegionFlag(f.regionId, f.key) !== f.value) {
          return false;
        }
      }
    }
    return true;
  }

  isNpcAvailableInRegion(
    npcId: NpcId,
    activeRegionId: RegionId,
    ctx: NarrativeContext,
  ): boolean {
    const def = this.definitions.get(npcId);
    if (!def) return false;
    if (def.regionId !== activeRegionId) return false;
    return NpcManager.isAvailabilityMet(def.availability, ctx);
  }

  getActiveRegionNpcs(regionId: RegionId, ctx: NarrativeContext): NpcDefinition[] {
    const out: NpcDefinition[] = [];
    for (const def of this.definitions.values()) {
      if (def.regionId !== regionId) continue;
      if (NpcManager.isAvailabilityMet(def.availability, ctx)) {
        out.push(def);
      }
    }
    return out;
  }

  getActiveRegionSnapshots(
    regionId: RegionId,
    ctx: NarrativeContext,
    getIndicator: (npcId: NpcId) => NpcQuestIndicator,
  ): NpcSnapshot[] {
    return this.getActiveRegionNpcs(regionId, ctx).map((def) => ({
      id: def.id,
      regionId: def.regionId,
      displayName: def.displayName,
      title: def.title,
      position: { ...def.position },
      yaw: def.yaw,
      indicator: getIndicator(def.id),
      visual: { ...def.visual },
    }));
  }

  buildRegionInteractables(
    regionId: RegionId,
    ctx: NarrativeContext,
    getIndicator: (npcId: NpcId) => NpcQuestIndicator,
  ): InteractableInstance[] {
    const npcs = this.getActiveRegionNpcs(regionId, ctx);
    return npcs.map((def) => {
      const indicator = getIndicator(def.id);
      const subtitle =
        indicator === 'claimable'
          ? 'Reward ready · Speak'
          : indicator === 'available'
            ? 'Quest available · Speak'
            : indicator === 'active'
              ? 'Active quest · Speak'
              : def.title;
      return {
        id: def.id,
        kind: 'npc' as const,
        regionId: def.regionId,
        label: def.displayName,
        subtitle,
        position: { ...def.position },
        radius: def.interactRadius,
      };
    });
  }

  recordInteraction(npcId: NpcId): boolean {
    if (!this.definitions.has(npcId)) return false;
    if (this.talkedNpcIds.has(npcId)) return false;
    this.talkedNpcIds.add(npcId);
    return true;
  }

  hasTalkedTo(npcId: NpcId): boolean {
    return this.talkedNpcIds.has(npcId);
  }

  getTalkedNpcIds(): NpcId[] {
    return Array.from(this.talkedNpcIds);
  }

  hydrateTalkedIds(ids: readonly string[]): number {
    this.talkedNpcIds.clear();
    let dropped = 0;
    for (let i = 0; i < ids.length; i++) {
      const raw = ids[i];
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || !this.definitions.has(clean)) {
        dropped += 1;
        continue;
      }
      this.talkedNpcIds.add(clean);
    }
    return dropped;
  }

  reset(): void {
    this.talkedNpcIds.clear();
  }
}
