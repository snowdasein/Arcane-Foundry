import type {
  NarrativeContext,
  NpcId,
  NpcQuestIndicator,
  QuestActionResult,
  QuestDefinition,
  QuestId,
  QuestObjectiveType,
  QuestPlayerState,
  QuestSnapshot,
  QuestState,
  RewardGrantFn,
} from './NarrativeTypes';

export interface RegisterQuestResult {
  ok: boolean;
  reason?: string;
}

const VALID_OBJECTIVE_TYPES: ReadonlySet<QuestObjectiveType> = new Set([
  'discover_point',
  'interact_npc',
  'interact_world',
  'defeat_enemy',
  'defeat_boss',
]);

const VALID_QUEST_STATES: ReadonlySet<QuestState> = new Set([
  'locked',
  'available',
  'active',
  'completed',
  'claimed',
]);

export interface QuestProgressUpdate {
  questId: QuestId;
  objectiveId: string;
  label: string;
  current: number;
  required: number;
  questCompleted: boolean;
  questTitle: string;
}

/**
 * Authoritative pure quest engine.
 * - Definitions are strictly immutable and separate from per-player runtime state.
 * - Progression updates are driven strictly by authoritative game events, never UI state.
 * - Reward claims route through ProgressionManager.grantReward() and are strictly idempotent.
 * - Re-entrancy guard prevents duplicate completion or double reward claiming.
 */
export class QuestManager {
  private readonly definitions = new Map<QuestId, QuestDefinition>();
  private readonly states = new Map<QuestId, QuestPlayerState>();
  private mutating = false;

  constructor(initialQuests: readonly QuestDefinition[] = []) {
    for (let i = 0; i < initialQuests.length; i++) {
      this.register(initialQuests[i]);
    }
    this.evaluateAvailability(1);
  }

  register(def: QuestDefinition): RegisterQuestResult {
    const id = typeof def?.id === 'string' ? def.id.trim() : '';
    if (!id) {
      return { ok: false, reason: 'Quest ID must be a non-empty string.' };
    }
    if (this.definitions.has(id)) {
      return { ok: false, reason: `Quest ID "${id}" is already registered.` };
    }
    if (!def.title || !def.title.trim()) {
      return { ok: false, reason: `Quest "${id}" requires a title.` };
    }
    if (!Array.isArray(def.objectives) || def.objectives.length === 0) {
      return { ok: false, reason: `Quest "${id}" requires at least one objective.` };
    }

    const seenObjIds = new Set<string>();
    for (let i = 0; i < def.objectives.length; i++) {
      const obj = def.objectives[i];
      const objId = typeof obj?.id === 'string' ? obj.id.trim() : '';
      if (!objId || seenObjIds.has(objId)) {
        return { ok: false, reason: `Quest "${id}" has invalid or duplicate objective ID "${obj?.id}".` };
      }
      if (!VALID_OBJECTIVE_TYPES.has(obj.type)) {
        return { ok: false, reason: `Objective "${objId}" in quest "${id}" has unsupported type "${obj.type}".` };
      }
      if (!obj.targetId || !obj.targetId.trim()) {
        return { ok: false, reason: `Objective "${objId}" in quest "${id}" requires a targetId.` };
      }
      if (
        typeof obj.requiredCount !== 'number' ||
        !Number.isInteger(obj.requiredCount) ||
        obj.requiredCount <= 0
      ) {
        return { ok: false, reason: `Objective "${objId}" in quest "${id}" requires a positive integer requiredCount.` };
      }
      seenObjIds.add(objId);
    }

    const r = def.reward;
    if (
      !r ||
      typeof r.xp !== 'number' ||
      !Number.isFinite(r.xp) ||
      r.xp < 0 ||
      (r.masteryXp !== undefined && (!Number.isFinite(r.masteryXp) || r.masteryXp < 0)) ||
      (r.skillPoints !== undefined && (!Number.isFinite(r.skillPoints) || r.skillPoints < 0)) ||
      (r.unlockTokens !== undefined && (!Number.isFinite(r.unlockTokens) || r.unlockTokens < 0))
    ) {
      return { ok: false, reason: `Quest "${id}" has invalid reward values.` };
    }

    this.definitions.set(id, def);
    this.states.set(id, this.createInitialState(def));
    return { ok: true };
  }

  private createInitialState(def: QuestDefinition): QuestPlayerState {
    const objectiveProgress: Record<string, number> = {};
    for (let i = 0; i < def.objectives.length; i++) {
      objectiveProgress[def.objectives[i].id] = 0;
    }
    const hasPrereqs = Boolean(def.prerequisiteQuestIds && def.prerequisiteQuestIds.length > 0);
    const hasLevelGate = typeof def.minPlayerLevel === 'number' && def.minPlayerLevel > 1;
    return {
      state: hasPrereqs || hasLevelGate ? 'locked' : 'available',
      objectiveProgress,
    };
  }

  has(questId: QuestId): boolean {
    return this.definitions.has(questId);
  }

  getDefinition(questId: QuestId): QuestDefinition | undefined {
    return this.definitions.get(questId);
  }

  getState(questId: QuestId): QuestState | undefined {
    return this.states.get(questId)?.state;
  }

  private arePrerequisitesMet(def: QuestDefinition, playerLevel: number): boolean {
    if (typeof def.minPlayerLevel === 'number' && playerLevel < def.minPlayerLevel) {
      return false;
    }
    if (def.prerequisiteQuestIds) {
      for (let i = 0; i < def.prerequisiteQuestIds.length; i++) {
        const prereqId = def.prerequisiteQuestIds[i];
        const prereqState = this.states.get(prereqId)?.state;
        if (prereqState !== 'claimed') {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Unlocks any `locked` quests whose prerequisites and level requirements are satisfied.
   * Returns newly unlocked quest IDs.
   */
  evaluateAvailability(playerLevel: number): QuestId[] {
    const unlocked: QuestId[] = [];
    for (const [questId, def] of this.definitions.entries()) {
      const st = this.states.get(questId);
      if (!st || st.state !== 'locked') continue;
      if (this.arePrerequisitesMet(def, playerLevel)) {
        st.state = 'available';
        unlocked.push(questId);
      }
    }
    return unlocked;
  }

  acceptQuest(questId: QuestId, ctx: Pick<NarrativeContext, 'playerLevel' | 'discoveredPointIds'>): {
    result: QuestActionResult;
    updates: QuestProgressUpdate[];
  } {
    if (this.mutating) {
      return {
        result: { ok: false, questId, reason: 'Quest update already in progress.' },
        updates: [],
      };
    }

    const cleanId = typeof questId === 'string' ? questId.trim() : '';
    const def = this.definitions.get(cleanId);
    const st = this.states.get(cleanId);
    if (!def || !st) {
      return {
        result: { ok: false, questId: cleanId, reason: `Quest "${cleanId}" is not registered.` },
        updates: [],
      };
    }

    this.evaluateAvailability(ctx.playerLevel);

    if (st.state === 'active' || st.state === 'completed' || st.state === 'claimed') {
      return {
        result: { ok: false, questId: cleanId, reason: `Quest "${def.title}" is already ${st.state}.` },
        updates: [],
      };
    }
    if (st.state !== 'available' || !this.arePrerequisitesMet(def, ctx.playerLevel)) {
      return {
        result: { ok: false, questId: cleanId, reason: `Prerequisites for "${def.title}" are not yet met.` },
        updates: [],
      };
    }

    this.mutating = true;
    try {
      st.state = 'active';
      st.acceptedAtMs = Date.now();
      const updates: QuestProgressUpdate[] = [];

      // Reconcile already-discovered exploration points so players cannot be soft-locked
      for (let i = 0; i < def.objectives.length; i++) {
        const obj = def.objectives[i];
        if (obj.type === 'discover_point' && ctx.discoveredPointIds.has(obj.targetId)) {
          const prev = st.objectiveProgress[obj.id] ?? 0;
          if (prev < obj.requiredCount) {
            st.objectiveProgress[obj.id] = obj.requiredCount;
            updates.push({
              questId: cleanId,
              objectiveId: obj.id,
              label: obj.label,
              current: obj.requiredCount,
              required: obj.requiredCount,
              questCompleted: false,
              questTitle: def.title,
            });
          }
        }
      }

      if (this.checkAndMarkCompleted(def, st)) {
        if (updates.length > 0) {
          updates[updates.length - 1].questCompleted = true;
        }
      }

      return {
        result: { ok: true, questId: cleanId },
        updates,
      };
    } finally {
      this.mutating = false;
    }
  }

  private checkAndMarkCompleted(def: QuestDefinition, st: QuestPlayerState): boolean {
    if (st.state !== 'active') return false;
    for (let i = 0; i < def.objectives.length; i++) {
      const obj = def.objectives[i];
      if ((st.objectiveProgress[obj.id] ?? 0) < obj.requiredCount) {
        return false;
      }
    }
    st.state = 'completed';
    st.completedAtMs = Date.now();
    return true;
  }

  /**
   * Advances matching objectives across all currently `active` quests.
   * Non-active quests (locked, available, completed, claimed) are never modified.
   */
  recordEvent(
    type: QuestObjectiveType,
    targetId: string,
    amount = 1,
  ): QuestProgressUpdate[] {
    if (this.mutating) return [];
    const cleanTarget = typeof targetId === 'string' ? targetId.trim() : '';
    if (!cleanTarget || !Number.isFinite(amount) || amount <= 0) return [];
    const inc = Math.max(1, Math.floor(amount));

    this.mutating = true;
    try {
      const updates: QuestProgressUpdate[] = [];
      for (const [questId, def] of this.definitions.entries()) {
        const st = this.states.get(questId);
        if (!st || st.state !== 'active') continue;

        let changedAny = false;
        for (let i = 0; i < def.objectives.length; i++) {
          const obj = def.objectives[i];
          if (obj.type !== type || obj.targetId !== cleanTarget) continue;
          const prev = st.objectiveProgress[obj.id] ?? 0;
          if (prev >= obj.requiredCount) continue;
          const next = Math.min(obj.requiredCount, prev + inc);
          if (next === prev) continue;
          st.objectiveProgress[obj.id] = next;
          changedAny = true;
          updates.push({
            questId,
            objectiveId: obj.id,
            label: obj.label,
            current: next,
            required: obj.requiredCount,
            questCompleted: false,
            questTitle: def.title,
          });
        }

        if (changedAny && this.checkAndMarkCompleted(def, st)) {
          updates[updates.length - 1].questCompleted = true;
        }
      }
      return updates;
    } finally {
      this.mutating = false;
    }
  }

  /**
   * Claims a completed quest's reward via the existing ProgressionManager reward pipeline.
   * Strictly idempotent across repeated clicks, duplicate events, and reloads.
   */
  claimReward(
    questId: QuestId,
    grantReward: RewardGrantFn,
    playerLevel: number,
  ): { result: QuestActionResult; unlockedQuests: QuestId[] } {
    if (this.mutating) {
      return {
        result: { ok: false, questId, reason: 'Reward claim already in progress.' },
        unlockedQuests: [],
      };
    }

    const cleanId = typeof questId === 'string' ? questId.trim() : '';
    const def = this.definitions.get(cleanId);
    const st = this.states.get(cleanId);
    if (!def || !st) {
      return {
        result: { ok: false, questId: cleanId, reason: `Quest "${cleanId}" is not registered.` },
        unlockedQuests: [],
      };
    }

    if (st.state === 'claimed') {
      return {
        result: { ok: false, questId: cleanId, reason: `Reward for "${def.title}" has already been claimed.` },
        unlockedQuests: [],
      };
    }
    if (st.state !== 'completed') {
      return {
        result: { ok: false, questId: cleanId, reason: `Quest "${def.title}" is not yet completed.` },
        unlockedQuests: [],
      };
    }

    this.mutating = true;
    try {
      const rewardResult = grantReward({
        rewardId: `quest_reward:${cleanId}`,
        sourceType: 'objective',
        label: def.title,
        xp: def.reward.xp,
        masteryXp: def.reward.masteryXp,
        element: def.reward.element,
        skillPoints: def.reward.skillPoints,
        unlockTokens: def.reward.unlockTokens,
        repeatable: false,
      });

      if (!rewardResult.granted && !rewardResult.duplicate) {
        return {
          result: {
            ok: false,
            questId: cleanId,
            reason: 'Unable to grant quest reward right now; try again.',
            reward: rewardResult,
          },
          unlockedQuests: [],
        };
      }

      st.state = 'claimed';
      st.claimedAtMs = Date.now();
      const unlockedQuests = this.evaluateAvailability(playerLevel);

      return {
        result: { ok: true, questId: cleanId, reward: rewardResult },
        unlockedQuests,
      };
    } finally {
      this.mutating = false;
    }
  }

  getNpcIndicator(npcId: NpcId): NpcQuestIndicator {
    let hasActive = false;
    let hasAvailable = false;
    for (const [questId, def] of this.definitions.entries()) {
      const st = this.states.get(questId);
      if (!st) continue;
      if (st.state === 'completed' && def.turnInNpcId === npcId) {
        return 'claimable';
      }
      if (st.state === 'available' && def.giverNpcId === npcId) {
        hasAvailable = true;
      }
      if (
        st.state === 'active' &&
        (def.giverNpcId === npcId || def.turnInNpcId === npcId)
      ) {
        hasActive = true;
      }
    }
    if (hasAvailable) return 'available';
    if (hasActive) return 'active';
    return 'none';
  }

  exportStates(): Record<QuestId, QuestPlayerState> {
    const out: Record<QuestId, QuestPlayerState> = {};
    for (const [questId, st] of this.states.entries()) {
      out[questId] = {
        state: st.state,
        objectiveProgress: { ...st.objectiveProgress },
        ...(st.acceptedAtMs !== undefined ? { acceptedAtMs: st.acceptedAtMs } : {}),
        ...(st.completedAtMs !== undefined ? { completedAtMs: st.completedAtMs } : {}),
        ...(st.claimedAtMs !== undefined ? { claimedAtMs: st.claimedAtMs } : {}),
      };
    }
    return out;
  }

  /**
   * Safely hydrates persisted quest state, ignoring unknown quest/objective IDs
   * and clamping progress integers to `[0, requiredCount]`.
   */
  hydrate(rawStates: Record<QuestId, QuestPlayerState>, playerLevel: number): number {
    let droppedCount = 0;
    for (const [questId, def] of this.definitions.entries()) {
      this.states.set(questId, this.createInitialState(def));
    }

    if (rawStates && typeof rawStates === 'object') {
      for (const [questId, entry] of Object.entries(rawStates)) {
        const def = this.definitions.get(questId);
        if (!def || !entry || typeof entry !== 'object') {
          droppedCount += 1;
          continue;
        }
        const target = this.states.get(questId)!;
        if (VALID_QUEST_STATES.has(entry.state)) {
          target.state = entry.state;
        } else {
          droppedCount += 1;
        }

        if (entry.objectiveProgress && typeof entry.objectiveProgress === 'object') {
          const validObjMap = new Map(def.objectives.map((o) => [o.id, o.requiredCount]));
          for (const [objId, rawCount] of Object.entries(entry.objectiveProgress)) {
            const req = validObjMap.get(objId);
            if (req === undefined) {
              droppedCount += 1;
              continue;
            }
            if (typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount >= 0) {
              target.objectiveProgress[objId] = Math.min(req, Math.floor(rawCount));
            } else {
              droppedCount += 1;
            }
          }
        }

        if (typeof entry.acceptedAtMs === 'number' && Number.isFinite(entry.acceptedAtMs)) {
          target.acceptedAtMs = Math.floor(entry.acceptedAtMs);
        }
        if (typeof entry.completedAtMs === 'number' && Number.isFinite(entry.completedAtMs)) {
          target.completedAtMs = Math.floor(entry.completedAtMs);
        }
        if (typeof entry.claimedAtMs === 'number' && Number.isFinite(entry.claimedAtMs)) {
          target.claimedAtMs = Math.floor(entry.claimedAtMs);
        }

        // Integrity check: an `active` quest with all objectives already complete becomes `completed`
        if (target.state === 'active') {
          this.checkAndMarkCompleted(def, target);
        }
        // Integrity check: a `completed` or `claimed` quest shows full progress on its objectives
        if (target.state === 'completed' || target.state === 'claimed') {
          for (let i = 0; i < def.objectives.length; i++) {
            const o = def.objectives[i];
            target.objectiveProgress[o.id] = o.requiredCount;
          }
        }
      }
    }

    this.evaluateAvailability(playerLevel);
    return droppedCount;
  }

  getSnapshots(playerLevel: number): QuestSnapshot[] {
    this.evaluateAvailability(playerLevel);
    const out: QuestSnapshot[] = [];
    for (const [questId, def] of this.definitions.entries()) {
      const st = this.states.get(questId)!;
      out.push({
        id: def.id,
        title: def.title,
        description: def.description,
        giverNpcId: def.giverNpcId,
        turnInNpcId: def.turnInNpcId,
        regionId: def.regionId,
        state: st.state,
        objectives: def.objectives.map((o) => {
          const current = Math.min(o.requiredCount, st.objectiveProgress[o.id] ?? 0);
          return {
            id: o.id,
            type: o.type,
            label: o.label,
            current,
            required: o.requiredCount,
            done: current >= o.requiredCount,
          };
        }),
        reward: { ...def.reward },
        canAccept: st.state === 'available',
        canClaim: st.state === 'completed',
      });
    }
    return out;
  }

  reset(playerLevel: number): void {
    for (const [questId, def] of this.definitions.entries()) {
      this.states.set(questId, this.createInitialState(def));
    }
    this.evaluateAvailability(playerLevel);
  }
}
