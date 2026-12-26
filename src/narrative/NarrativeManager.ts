import type { RegionManager } from '../world-exploration/RegionManager';
import type { InteractableInstance, RegionId } from '../world-exploration/WorldTypes';
import { DialogueManager } from './DialogueManager';
import { LocalNarrativeStorage, NARRATIVE_SCHEMA_VERSION } from './NarrativeStorage';
import type {
  DialogueAction,
  DialogueActionResult,
  DialogueChoiceId,
  DialogueSelectResult,
  DialogueTreeDef,
  NarrativeContext,
  NarrativeEvent,
  NarrativeSaveData,
  NarrativeSnapshot,
  NarrativeStorageAdapter,
  NpcDefinition,
  NpcId,
  QuestActionResult,
  QuestDefinition,
  QuestId,
  RewardGrantFn,
} from './NarrativeTypes';
import {
  INITIAL_DIALOGUE_TREES,
  INITIAL_NPC_DEFINITIONS,
  INITIAL_QUEST_DEFINITIONS,
} from './NpcContent';
import { NpcManager, type RegisterNpcResult } from './NpcManager';
import { QuestManager, type QuestProgressUpdate } from './QuestManager';

export interface NarrativeManagerOptions {
  npcs?: readonly NpcDefinition[];
  dialogues?: readonly DialogueTreeDef[];
  quests?: readonly QuestDefinition[];
  storage?: NarrativeStorageAdapter;
  persistDebounceMs?: number;
  autoHydrate?: boolean;
  initialPlayerLevel?: number;
}

/**
 * Thin coordinator tying together NpcManager, DialogueManager, QuestManager,
 * and isolated versioned persistence (`arcane_foundry.narrative.v1`).
 * Never creates parallel progression, reward, or world-state systems.
 */
export class NarrativeManager {
  public readonly npcs: NpcManager;
  public readonly dialogues: DialogueManager;
  public readonly quests: QuestManager;

  private readonly storage: NarrativeStorageAdapter;
  private readonly persistDebounceMs: number;
  private readonly listeners = new Set<(event: NarrativeEvent) => void>();

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPersist = false;
  private saveBlockedByFutureVersion = false;
  private lastSavedSignature: string | null = null;
  private lastPlayerLevel: number;

  constructor(options: NarrativeManagerOptions = {}) {
    this.npcs = new NpcManager(options.npcs ?? INITIAL_NPC_DEFINITIONS);
    this.dialogues = new DialogueManager(options.dialogues ?? INITIAL_DIALOGUE_TREES);
    this.quests = new QuestManager(options.quests ?? INITIAL_QUEST_DEFINITIONS);
    this.storage = options.storage ?? new LocalNarrativeStorage();
    this.persistDebounceMs = Math.max(0, options.persistDebounceMs ?? 400);
    this.lastPlayerLevel = Math.max(1, options.initialPlayerLevel ?? 1);

    if (options.autoHydrate !== false) {
      const loaded = this.storage.load();
      if (loaded.futureVersionRejected) {
        this.saveBlockedByFutureVersion = true;
        this.emit({
          type: 'storage_warning',
          message: loaded.errors[0] ?? 'Newer narrative save detected; original save preserved.',
        });
      } else if (loaded.ok && loaded.data) {
        const dropped = this.hydrateFromSave(loaded.data, this.lastPlayerLevel);
        if (!loaded.migrated && dropped === 0 && loaded.warnings.length === 0) {
          this.lastSavedSignature = this.computeSaveSignature(this.toSaveData());
        }
      } else if (!loaded.ok && loaded.errors.length > 0) {
        this.emit({
          type: 'storage_warning',
          message: loaded.errors[0],
        });
      }
    }
  }

  onEvent(listener: (event: NarrativeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: NarrativeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  isSaveBlockedByFutureVersion(): boolean {
    return this.saveBlockedByFutureVersion;
  }

  /**
   * Registers an NPC validated against the owning region's playable bounds.
   */
  registerNpc(def: NpcDefinition, regions: RegionManager): RegisterNpcResult {
    const region = regions.get(def.regionId);
    if (!region) {
      return { ok: false, reason: `Region "${def.regionId}" is not registered.` };
    }
    return this.npcs.register(def, region.arenaRadius);
  }

  /**
   * Validates all NPC placements, dialogue references, and quest discovery targets.
   */
  validateContent(regions: RegionManager): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    const npcCheck = this.npcs.validateAgainstRegions(regions);
    errors.push(...npcCheck.errors);

    const allPoints = regions.getAllExplorationPointIds();
    for (const npc of this.npcs.list()) {
      const dlg = this.dialogues.get(npc.defaultDialogueId);
      if (!dlg) {
        errors.push(`NPC "${npc.id}" references missing dialogue "${npc.defaultDialogueId}".`);
      } else if (dlg.npcId !== npc.id) {
        errors.push(`Dialogue "${dlg.id}" npcId "${dlg.npcId}" does not match NPC "${npc.id}".`);
      }
    }

    for (const snap of this.quests.getSnapshots(this.lastPlayerLevel)) {
      const def = this.quests.getDefinition(snap.id);
      if (!def) continue;
      if (def.giverNpcId && !this.npcs.has(def.giverNpcId)) {
        errors.push(`Quest "${def.id}" giverNpcId "${def.giverNpcId}" is not registered.`);
      }
      if (def.turnInNpcId && !this.npcs.has(def.turnInNpcId)) {
        errors.push(`Quest "${def.id}" turnInNpcId "${def.turnInNpcId}" is not registered.`);
      }
      if (def.regionId && !regions.has(def.regionId)) {
        errors.push(`Quest "${def.id}" regionId "${def.regionId}" is not registered.`);
      }
      for (const prereq of def.prerequisiteQuestIds ?? []) {
        if (!this.quests.has(prereq)) {
          errors.push(`Quest "${def.id}" prerequisite "${prereq}" is not registered.`);
        }
      }
      for (const obj of def.objectives) {
        if (obj.type === 'discover_point' && !allPoints.has(obj.targetId)) {
          errors.push(`Quest "${def.id}" objective "${obj.id}" references unknown point "${obj.targetId}".`);
        }
        if (obj.type === 'interact_npc' && !this.npcs.has(obj.targetId)) {
          errors.push(`Quest "${def.id}" objective "${obj.id}" references unknown NPC "${obj.targetId}".`);
        }
      }
    }

    return { ok: errors.length === 0, errors };
  }

  private emitProgressUpdates(updates: readonly QuestProgressUpdate[]): void {
    for (let i = 0; i < updates.length; i++) {
      const u = updates[i];
      this.emit({
        type: 'quest_objective_updated',
        questId: u.questId,
        objectiveId: u.objectiveId,
        label: u.label,
        current: u.current,
        required: u.required,
      });
      if (u.questCompleted) {
        this.emit({
          type: 'quest_completed',
          questId: u.questId,
          title: u.questTitle,
        });
      }
    }
    if (updates.length > 0) {
      this.schedulePersist();
    }
  }

  syncPlayerLevel(playerLevel: number): QuestId[] {
    const safeLevel = Math.max(1, Math.floor(playerLevel));
    this.lastPlayerLevel = safeLevel;
    const unlocked = this.quests.evaluateAvailability(safeLevel);
    for (let i = 0; i < unlocked.length; i++) {
      const def = this.quests.getDefinition(unlocked[i]);
      this.emit({
        type: 'quest_unlocked',
        questId: unlocked[i],
        title: def?.title ?? unlocked[i],
      });
    }
    if (unlocked.length > 0) {
      this.schedulePersist();
    }
    return unlocked;
  }

  getNpcInteractables(regionId: RegionId, ctx: NarrativeContext): InteractableInstance[] {
    return this.npcs.buildRegionInteractables(
      regionId,
      ctx,
      (npcId) => this.quests.getNpcIndicator(npcId),
    );
  }

  /**
   * Authoritative NPC interaction entry point.
   * Rejects NPCs belonging to inactive, unknown, or unavailable conditions.
   * Opening dialogue never accepts quests or grants rewards automatically.
   */
  interactWithNpc(
    npcId: NpcId,
    ctx: NarrativeContext,
  ): { ok: boolean; reason?: string; displayName?: string } {
    const def = this.npcs.get(npcId);
    if (!def) {
      return { ok: false, reason: `NPC "${npcId}" is not registered.` };
    }
    if (def.regionId !== ctx.activeRegionId) {
      return {
        ok: false,
        reason: `NPC "${def.displayName}" belongs to region "${def.regionId}", not active region "${ctx.activeRegionId}".`,
      };
    }
    if (!NpcManager.isAvailabilityMet(def.availability, ctx)) {
      return { ok: false, reason: `${def.displayName} is not currently available.` };
    }

    this.lastPlayerLevel = Math.max(1, Math.floor(ctx.playerLevel));
    const newlyTalked = this.npcs.recordInteraction(def.id);
    if (newlyTalked) {
      this.schedulePersist();
    }
    this.emit({
      type: 'npc_interacted',
      npcId: def.id,
      regionId: def.regionId,
      displayName: def.displayName,
    });

    // Advance active `interact_npc` objectives (e.g. reporting back to Lyra)
    const updates = this.quests.recordEvent('interact_npc', def.id, 1);
    this.emitProgressUpdates(updates);

    // Route dialogue using fresh quest state after recording this interaction
    const liveCtx: NarrativeContext = {
      ...ctx,
      getQuestState: (qid) => this.quests.getState(qid),
    };
    const opened = this.dialogues.openDialogue(def.id, def.defaultDialogueId, liveCtx);
    if (!opened.ok || !opened.snapshot) {
      return { ok: false, reason: opened.reason ?? 'Unable to open dialogue.' };
    }
    this.emit({
      type: 'dialogue_opened',
      npcId: def.id,
      treeId: opened.snapshot.treeId,
      nodeId: opened.snapshot.nodeId,
    });
    return { ok: true, displayName: def.displayName };
  }

  selectDialogueChoice(
    choiceId: DialogueChoiceId,
    ctx: NarrativeContext,
    grantReward: RewardGrantFn,
    setRegionFlag?: (regionId: RegionId, key: string, value: boolean) => boolean,
  ): DialogueSelectResult {
    const activeNpcId = this.dialogues.getActiveNpcId();
    const prevTreeId = this.dialogues.getActiveSnapshot(ctx)?.treeId ?? null;
    if (!activeNpcId) {
      return { ok: false, closed: true, reason: 'No active dialogue.', messages: [] };
    }
    const npcDef = this.npcs.get(activeNpcId);
    if (!npcDef || npcDef.regionId !== ctx.activeRegionId) {
      this.closeDialogue();
      return {
        ok: false,
        closed: true,
        reason: 'NPC is no longer in the active region.',
        messages: [],
      };
    }

    const executeAction = (action: DialogueAction): DialogueActionResult => {
      switch (action.type) {
        case 'accept_quest': {
          const res = this.acceptQuest(action.questId, ctx);
          return {
            ok: res.ok,
            reason: res.ok ? `Accepted: ${this.quests.getDefinition(action.questId)?.title ?? action.questId}` : res.reason,
          };
        }
        case 'claim_quest_reward': {
          const res = this.claimQuestReward(action.questId, grantReward, ctx.playerLevel);
          return {
            ok: res.ok,
            reason: res.ok ? `Claimed: ${this.quests.getDefinition(action.questId)?.reward.label ?? action.questId}` : res.reason,
          };
        }
        case 'set_region_flag': {
          if (!setRegionFlag) return { ok: false, reason: 'Region flags unavailable.' };
          setRegionFlag(action.regionId, action.key, action.value);
          return { ok: true };
        }
        case 'record_npc_interaction': {
          const updates = this.quests.recordEvent('interact_npc', action.npcId, 1);
          this.emitProgressUpdates(updates);
          return { ok: true };
        }
        case 'close':
          return { ok: true };
        default:
          return { ok: false, reason: 'Unsupported dialogue action.' };
      }
    };

    const res = this.dialogues.selectChoice(choiceId, ctx, executeAction);
    if (!res.ok) {
      this.emit({
        type: 'dialogue_action_rejected',
        choiceId,
        reason: res.reason ?? 'Choice rejected.',
      });
    }
    if (res.closed && prevTreeId) {
      this.emit({ type: 'dialogue_closed', npcId: activeNpcId, treeId: prevTreeId });
    }
    return res;
  }

  closeDialogue(): void {
    const closed = this.dialogues.closeDialogue();
    if (closed) {
      this.emit({ type: 'dialogue_closed', npcId: closed.npcId, treeId: closed.treeId });
    }
  }

  acceptQuest(
    questId: QuestId,
    ctx: Pick<NarrativeContext, 'playerLevel' | 'discoveredPointIds'>,
  ): QuestActionResult {
    this.lastPlayerLevel = Math.max(1, Math.floor(ctx.playerLevel));
    const { result, updates } = this.quests.acceptQuest(questId, ctx);
    if (result.ok) {
      const def = this.quests.getDefinition(result.questId);
      this.emit({
        type: 'quest_accepted',
        questId: result.questId,
        title: def?.title ?? result.questId,
      });
      this.emitProgressUpdates(updates);
      this.schedulePersist();
    }
    return result;
  }

  claimQuestReward(
    questId: QuestId,
    grantReward: RewardGrantFn,
    playerLevel: number,
  ): QuestActionResult {
    this.lastPlayerLevel = Math.max(1, Math.floor(playerLevel));
    const { result, unlockedQuests } = this.quests.claimReward(questId, grantReward, this.lastPlayerLevel);
    if (!result.ok) {
      this.emit({
        type: 'quest_reward_failed',
        questId: result.questId,
        reason: result.reason ?? 'Reward claim failed.',
      });
      return result;
    }

    const def = this.quests.getDefinition(result.questId);
    this.emit({
      type: 'quest_reward_claimed',
      questId: result.questId,
      title: def?.title ?? result.questId,
      rewardLabel: def?.reward.label ?? '',
      duplicate: Boolean(result.reward?.duplicate),
    });
    for (let i = 0; i < unlockedQuests.length; i++) {
      const qDef = this.quests.getDefinition(unlockedQuests[i]);
      this.emit({
        type: 'quest_unlocked',
        questId: unlockedQuests[i],
        title: qDef?.title ?? unlockedQuests[i],
      });
    }
    this.schedulePersist();
    return result;
  }

  handleDiscovery(pointId: string): void {
    this.emitProgressUpdates(this.quests.recordEvent('discover_point', pointId, 1));
  }

  handleWorldInteraction(interactableId: string): void {
    this.emitProgressUpdates(this.quests.recordEvent('interact_world', interactableId, 1));
  }

  handleEnemyDefeated(archetypeId: string): void {
    this.emitProgressUpdates(this.quests.recordEvent('defeat_enemy', archetypeId, 1));
  }

  handleBossDefeated(bossId: string): void {
    this.emitProgressUpdates(this.quests.recordEvent('defeat_boss', bossId, 1));
  }

  handleRegionChanged(): void {
    this.closeDialogue();
  }

  private computeSaveSignature(save: NarrativeSaveData): string {
    const sortedQuests: Record<string, NarrativeSaveData['quests'][string]> = {};
    for (const qid of Object.keys(save.quests).sort()) {
      const q = save.quests[qid];
      const sortedObj: Record<string, number> = {};
      for (const oid of Object.keys(q.objectiveProgress).sort()) {
        sortedObj[oid] = q.objectiveProgress[oid];
      }
      sortedQuests[qid] = {
        state: q.state,
        objectiveProgress: sortedObj,
      };
    }
    return JSON.stringify({
      schemaVersion: save.schemaVersion,
      quests: sortedQuests,
      talkedNpcIds: [...save.talkedNpcIds].sort(),
    });
  }

  toSaveData(): NarrativeSaveData {
    return {
      schemaVersion: NARRATIVE_SCHEMA_VERSION,
      quests: this.quests.exportStates(),
      talkedNpcIds: this.npcs.getTalkedNpcIds(),
      savedAtMs: Date.now(),
    };
  }

  hydrateFromSave(save: NarrativeSaveData, playerLevel: number): number {
    const droppedQuests = this.quests.hydrate(save.quests, playerLevel);
    const droppedNpcs = this.npcs.hydrateTalkedIds(save.talkedNpcIds);
    const total = droppedQuests + droppedNpcs;
    if (total > 0) {
      this.emit({
        type: 'storage_warning',
        message: `Sanitized ${total} invalid narrative/quest entry(s) on load.`,
      });
    }
    return total;
  }

  private schedulePersist(): void {
    if (this.saveBlockedByFutureVersion) return;
    this.pendingPersist = true;
    if (this.persistDebounceMs === 0) {
      this.saveNow();
      return;
    }
    if (this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushPendingPersistence();
    }, this.persistDebounceMs);
  }

  saveNow(): boolean {
    if (this.saveBlockedByFutureVersion) return false;
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const payload = this.toSaveData();
    const signature = this.computeSaveSignature(payload);
    if (this.lastSavedSignature === signature) {
      this.pendingPersist = false;
      return true;
    }
    const ok = this.storage.save(payload);
    if (ok) {
      this.lastSavedSignature = signature;
      this.pendingPersist = false;
    } else {
      this.pendingPersist = true;
      this.emit({
        type: 'storage_warning',
        message: 'Failed to save quest state; changes remain pending.',
      });
    }
    return ok;
  }

  flushPendingPersistence(): boolean {
    if (!this.pendingPersist) return true;
    return this.saveNow();
  }

  reset(): void {
    this.closeDialogue();
    this.npcs.reset();
    this.quests.reset(this.lastPlayerLevel);
    this.lastSavedSignature = null;
    if (!this.saveBlockedByFutureVersion) {
      this.storage.clear();
      this.saveNow();
    }
  }

  dispose(): void {
    this.flushPendingPersistence();
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.closeDialogue();
    this.listeners.clear();
  }

  getSnapshot(ctx: NarrativeContext): NarrativeSnapshot {
    const quests = this.quests.getSnapshots(ctx.playerLevel);
    const activeQuestCount = quests.filter((q) => q.state === 'active').length;
    const claimableQuestCount = quests.filter((q) => q.state === 'completed').length;
    const availableQuestCount = quests.filter((q) => q.state === 'available').length;
    const claimedQuestCount = quests.filter((q) => q.state === 'claimed').length;

    const trackedQuest =
      quests.find((q) => q.state === 'completed') ??
      quests.find((q) => q.state === 'active') ??
      null;

    return {
      activeRegionNpcs: this.npcs.getActiveRegionSnapshots(
        ctx.activeRegionId,
        ctx,
        (npcId) => this.quests.getNpcIndicator(npcId),
      ),
      activeDialogue: this.dialogues.getActiveSnapshot(ctx),
      quests,
      activeQuestCount,
      claimableQuestCount,
      availableQuestCount,
      claimedQuestCount,
      trackedQuest,
      saveBlockedByFutureVersion: this.saveBlockedByFutureVersion,
    };
  }
}
