import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  DialogueManager,
  INITIAL_DIALOGUE_TREES,
  INITIAL_NPC_DEFINITIONS,
  INITIAL_QUEST_DEFINITIONS,
  LocalNarrativeStorage,
  MemoryNarrativeStorage,
  NARRATIVE_STORAGE_KEY,
  NarrativeManager,
  NpcManager,
  type DialogueTreeDef,
  type NarrativeContext,
  type NpcDefinition,
  type QuestDefinition,
} from '../narrative';
import {
  LocalProgressionStorage,
  PROGRESSION_STORAGE_KEY,
  ProgressionManager,
} from '../progression';
import {
  MemoryWorldStorage,
  REGION_DEFINITIONS,
  WORLD_STORAGE_KEY,
  WorldManager,
  type KeyValueStorageLike,
} from '../world-exploration';
import { createRegionNpcs } from '../world/NpcRenderer';

function createFakeStorage(initial?: Record<string, string>): KeyValueStorageLike & {
  data: Map<string, string>;
  setItemCalls: number;
  failNextSetItem: boolean;
} {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  const store = {
    data,
    setItemCalls: 0,
    failNextSetItem: false,
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.setItemCalls += 1;
      if (store.failNextSetItem) {
        store.failNextSetItem = false;
        throw new Error('QuotaExceededError');
      }
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
  return store;
}

function makeCtx(
  world: WorldManager,
  progression: ProgressionManager,
  narrative: NarrativeManager,
): NarrativeContext {
  return {
    activeRegionId: world.getCurrentRegionId(),
    playerLevel: progression.levels.getLevel(),
    discoveredPointIds: world.exploration.getDiscoveredSet(),
    getRegionFlag: (r, k) => world.exploration.getFlag(r, k),
    getQuestState: (q) => narrative.quests.getState(q),
  };
}

function createHarness(options?: {
  narrativeStorage?: MemoryNarrativeStorage | LocalNarrativeStorage;
  progressionStorage?: LocalProgressionStorage;
  worldStorage?: MemoryWorldStorage;
  npcs?: readonly NpcDefinition[];
  dialogues?: readonly DialogueTreeDef[];
  quests?: readonly QuestDefinition[];
}) {
  const world = new WorldManager({
    storage: options?.worldStorage ?? new MemoryWorldStorage(),
    persistDebounceMs: 0,
  });
  const progression = new ProgressionManager({
    storage: options?.progressionStorage ?? new LocalProgressionStorage(createFakeStorage()),
    persistDebounceMs: 0,
  });
  const narrative = new NarrativeManager({
    npcs: options?.npcs,
    dialogues: options?.dialogues,
    quests: options?.quests,
    storage: options?.narrativeStorage ?? new MemoryNarrativeStorage(),
    persistDebounceMs: 0,
  });

  world.setExternalInteractablesProvider((regionId) =>
    narrative.getNpcInteractables(regionId, makeCtx(world, progression, narrative)),
  );
  world.interactions.registerHandler('npc', (target) => {
    const res = narrative.interactWithNpc(target.id, makeCtx(world, progression, narrative));
    return {
      ok: res.ok,
      kind: 'npc',
      interactableId: target.id,
      message: res.ok ? `Speaking with ${res.displayName}` : res.reason ?? 'Rejected',
      reason: res.reason,
    };
  });

  world.onEvent((ev) => {
    if (ev.type === 'point_discovered') narrative.handleDiscovery(ev.pointId);
    if (ev.type === 'region_changed') narrative.handleRegionChanged();
  });

  return { world, progression, narrative };
}

// ==================================================
// 1. Content Validation & NPC Registration
// ==================================================

test('Phase 10.2 (T1): initial Sanctum Courtyard NPC, dialogue, and quest content validates cleanly', () => {
  const { world, narrative } = createHarness();
  const check = narrative.validateContent(world.regions);
  assert.equal(check.ok, true, check.errors.join('; '));
  assert.equal(narrative.npcs.list().length, INITIAL_NPC_DEFINITIONS.length);
  assert.equal(narrative.npcs.has('npc_archivist_lyra'), true);
  assert.equal(narrative.dialogues.hasCycles('dlg_archivist_lyra'), false);
});

test('Phase 10.2 (T2): NPC registration rejects duplicate IDs, non-finite coords, invalid radius, and out-of-bounds positions', () => {
  const { world } = createHarness();
  const sanctum = world.regions.get('sanctum_courtyard')!;
  const mgr = new NpcManager();
  const valid: NpcDefinition = { ...INITIAL_NPC_DEFINITIONS[0] };

  assert.equal(mgr.register(valid, sanctum.arenaRadius).ok, true);
  assert.equal(mgr.register(valid, sanctum.arenaRadius).ok, false);
  assert.equal(
    mgr.register({ ...valid, id: 'npc_nan', position: { x: NaN, y: 0, z: 0 } }, sanctum.arenaRadius).ok,
    false,
  );
  assert.equal(
    mgr.register({ ...valid, id: 'npc_bad_yaw', yaw: Infinity }, sanctum.arenaRadius).ok,
    false,
  );
  assert.equal(
    mgr.register({ ...valid, id: 'npc_bad_rad', interactRadius: 0 }, sanctum.arenaRadius).ok,
    false,
  );
  assert.equal(
    mgr.register(
      { ...valid, id: 'npc_oob', position: { x: sanctum.arenaRadius + 5, y: 0, z: 0 } },
      sanctum.arenaRadius,
    ).ok,
    false,
  );
});

// ==================================================
// 2. Region Isolation & WorldManager Integration
// ==================================================

test('Phase 10.2 (T3): NPCs route through WorldManager interaction framework and enforce active-region isolation', () => {
  const { world, progression, narrative } = createHarness();

  // Active Sanctum Courtyard exposes Archivist Lyra
  const sanctumItems = world.getActiveInteractables('sanctum_courtyard');
  const lyraItem = sanctumItems.find((i) => i.id === 'npc_archivist_lyra');
  assert.ok(lyraItem);
  assert.equal(lyraItem.kind, 'npc');

  // Nearest interaction right next to Lyra opens dialogue
  const nearRes = world.interactNearest(
    { x: lyraItem.position.x - 0.5, y: 0, z: lyraItem.position.z + 0.5 },
    0.5,
    -0.5,
  );
  assert.ok(nearRes);
  assert.equal(nearRes.ok, true);
  assert.equal(nearRes.kind, 'npc');
  assert.equal(narrative.dialogues.isOpen(), true);

  // Traveling to Ember Foundry closes dialogue cleanly and excludes Sanctum NPC
  const travel = world.transitionToRegion('ember_foundry', 'conn_sanctum_to_ember');
  assert.equal(travel.ok, true);
  assert.equal(narrative.dialogues.isOpen(), false);
  assert.equal(
    world.getActiveInteractables('ember_foundry').some((i) => i.id === 'npc_archivist_lyra'),
    false,
  );

  // Stale NPC reference from previous region is rejected
  const staleRes = world.interactWith(lyraItem);
  assert.equal(staleRes.ok, false);

  const directStale = narrative.interactWithNpc(
    'npc_archivist_lyra',
    makeCtx(world, progression, narrative),
  );
  assert.equal(directStale.ok, false);
});

test('Phase 10.2 (T4): unavailable NPC is rejected until availability condition is met', () => {
  const gatedNpc: NpcDefinition = {
    ...INITIAL_NPC_DEFINITIONS[0],
    id: 'npc_gated',
    defaultDialogueId: 'dlg_gated',
    availability: { minPlayerLevel: 3 },
  };
  const gatedDlg: DialogueTreeDef = {
    id: 'dlg_gated',
    npcId: 'npc_gated',
    entryNodeId: 'hi',
    nodes: { hi: { id: 'hi', speakerName: 'Gated', text: 'Welcome.' } },
  };
  const { world, progression, narrative } = createHarness({
    npcs: [gatedNpc],
    dialogues: [gatedDlg],
    quests: [],
  });

  const denied = narrative.interactWithNpc('npc_gated', makeCtx(world, progression, narrative));
  assert.equal(denied.ok, false);
  assert.equal(world.getActiveInteractables('sanctum_courtyard').some((i) => i.id === 'npc_gated'), false);

  progression.grantReward({
    rewardId: 'test:lvl3',
    sourceType: 'objective',
    label: 'Level boost',
    xp: 400,
    repeatable: false,
  });
  assert.ok(progression.levels.getLevel() >= 3);
  const allowed = narrative.interactWithNpc('npc_gated', makeCtx(world, progression, narrative));
  assert.equal(allowed.ok, true);
});

// ==================================================
// 3. Dialogue Integrity, Cycle Guard & Re-Entrancy
// ==================================================

test('Phase 10.2 (T5): opening dialogue is read-only and never auto-accepts quests or grants rewards', () => {
  const { world, progression, narrative } = createHarness();
  const xpBefore = progression.getSnapshot().totalXpEarned;

  const openRes = narrative.interactWithNpc(
    'npc_archivist_lyra',
    makeCtx(world, progression, narrative),
  );
  assert.equal(openRes.ok, true);

  const snap = narrative.getSnapshot(makeCtx(world, progression, narrative));
  assert.equal(snap.activeDialogue?.nodeId, 'intro');
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'available');
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'locked');
  assert.equal(progression.getSnapshot().totalXpEarned, xpBefore);
});

test('Phase 10.2 (T6): dialogue detects cycles, rejects invalid choices, and prevents re-entrant double execution', () => {
  const cyclicTree: DialogueTreeDef = {
    id: 'dlg_cycle',
    npcId: 'npc_a',
    entryNodeId: 'a',
    nodes: {
      a: {
        id: 'a',
        speakerName: 'A',
        text: 'Loop',
        choices: [{ id: 'go_b', label: 'B', nextNodeId: 'b' }],
      },
      b: {
        id: 'b',
        speakerName: 'A',
        text: 'Back',
        choices: [{ id: 'go_a', label: 'A', nextNodeId: 'a' }],
      },
    },
  };
  const dm = new DialogueManager([cyclicTree]);
  assert.equal(dm.hasCycles('dlg_cycle'), true);

  const ctx: NarrativeContext = {
    activeRegionId: 'sanctum_courtyard',
    playerLevel: 1,
    discoveredPointIds: new Set(),
    getRegionFlag: () => false,
    getQuestState: () => undefined,
  };
  assert.equal(dm.openDialogue('npc_a', 'dlg_cycle', ctx).ok, true);

  const badChoice = dm.selectChoice('nonexistent', ctx, () => ({ ok: true }));
  assert.equal(badChoice.ok, false);

  // Re-entrancy check
  let innerAttemptOk = true;
  let executions = 0;
  dm.selectChoice('go_b', ctx, () => {
    executions += 1;
    const inner = dm.selectChoice('go_a', ctx, () => ({ ok: true }));
    innerAttemptOk = inner.ok;
    return { ok: true };
  });
  // `go_b` has no actions, so test re-entrancy on a choice with an action
  const actionTree: DialogueTreeDef = {
    id: 'dlg_act',
    npcId: 'npc_a',
    entryNodeId: 'start',
    nodes: {
      start: {
        id: 'start',
        speakerName: 'A',
        text: 'Act',
        choices: [
          {
            id: 'fire',
            label: 'Fire',
            actions: [{ type: 'accept_quest', questId: 'q1' }],
          },
        ],
      },
    },
  };
  const dm2 = new DialogueManager([actionTree]);
  dm2.openDialogue('npc_a', 'dlg_act', ctx);
  dm2.selectChoice('fire', ctx, () => {
    executions += 1;
    const inner = dm2.selectChoice('fire', ctx, () => {
      executions += 1;
      return { ok: true };
    });
    innerAttemptOk = inner.ok;
    return { ok: true };
  });
  assert.equal(executions, 1);
  assert.equal(innerAttemptOk, false);
});

// ==================================================
// 4. Full 2-Quest Sanctum Courtyard Chain & Real Rewards
// ==================================================

test('Phase 10.2 (T7): complete 2-quest chain grants real ProgressionManager rewards exactly once and unlocks Q2 only after Q1 claim', () => {
  const { world, progression, narrative } = createHarness();
  const grant = (p: Parameters<typeof progression.grantReward>[0]) => progression.grantReward(p);
  const flag = (r: string, k: string, v: boolean) => world.setRegionFlag(r, k, v);

  // Speak with Lyra -> intro -> explicitly accept Q1
  assert.equal(
    narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok,
    true,
  );
  const acceptQ1 = narrative.selectDialogueChoice(
    'intro_accept_q1',
    makeCtx(world, progression, narrative),
    grant,
    flag,
  );
  assert.equal(acceptQ1.ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'active');
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'locked');

  narrative.closeDialogue();

  // Discover both Q1 landmarks inside Sanctum Courtyard
  assert.equal(world.discoverPoint('sanctum_obelisk').ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'active');
  assert.equal(world.discoverPoint('sanctum_west_brazier').ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'completed');
  // Q2 still locked until Q1 reward is claimed!
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'locked');

  // Return to Lyra -> entryRoutes selects q1_turnin
  assert.equal(
    narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok,
    true,
  );
  assert.equal(
    narrative.getSnapshot(makeCtx(world, progression, narrative)).activeDialogue?.nodeId,
    'q1_turnin',
  );

  // Claim Q1 reward through dialogue choice
  const claimQ1 = narrative.selectDialogueChoice(
    'q1_claim_reward',
    makeCtx(world, progression, narrative),
    grant,
    flag,
  );
  assert.equal(claimQ1.ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'claimed');
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'available');

  const afterQ1 = progression.getSnapshot();
  assert.equal(afterQ1.totalXpEarned, 65);
  assert.equal(afterQ1.skillPoints, 1);
  assert.equal(afterQ1.elementMastery.find((m) => m.element === 'arcane')?.xp, 15);

  // Double-claim Q1 rejected and does NOT duplicate rewards
  const dupQ1 = narrative.claimQuestReward('quest_courtyard_survey', grant, afterQ1.level);
  assert.equal(dupQ1.ok, false);
  assert.equal(progression.getSnapshot().totalXpEarned, 65);

  // Accept Q2 directly from q2_offer node
  assert.equal(
    narrative.getSnapshot(makeCtx(world, progression, narrative)).activeDialogue?.nodeId,
    'q2_offer',
  );
  const acceptQ2 = narrative.selectDialogueChoice(
    'q2_accept',
    makeCtx(world, progression, narrative),
    grant,
    flag,
  );
  assert.equal(acceptQ2.ok, true);
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'active');
  narrative.closeDialogue();

  // Discover East Colonnade Marker -> Q2 still awaits speaking with Lyra
  assert.equal(world.discoverPoint('sanctum_east_archive').ok, true);
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'active');

  // Speak with Lyra -> completes obj_report_to_lyra AND routes immediately to q2_turnin!
  assert.equal(
    narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok,
    true,
  );
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'completed');
  assert.equal(
    narrative.getSnapshot(makeCtx(world, progression, narrative)).activeDialogue?.nodeId,
    'q2_turnin',
  );

  // Claim Q2 reward
  const claimQ2 = narrative.selectDialogueChoice(
    'q2_claim_reward',
    makeCtx(world, progression, narrative),
    grant,
    flag,
  );
  assert.equal(claimQ2.ok, true);
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'claimed');

  const afterQ2 = progression.getSnapshot();
  assert.equal(afterQ2.totalXpEarned, 160);
  assert.equal(afterQ2.unlockTokens, 1);
  assert.equal(afterQ2.elementMastery.find((m) => m.element === 'arcane')?.xp, 40);
  assert.equal(
    narrative.getSnapshot(makeCtx(world, progression, narrative)).activeDialogue?.nodeId,
    'epilogue',
  );
});

test('Phase 10.2 (T8): already-discovered landmarks reconcile cleanly when Q1 is accepted (no soft-lock)', () => {
  const { world, progression, narrative } = createHarness();
  world.discoverPoint('sanctum_obelisk');
  world.discoverPoint('sanctum_west_brazier');

  const res = narrative.acceptQuest('quest_courtyard_survey', makeCtx(world, progression, narrative));
  assert.equal(res.ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'completed');
});

test('Phase 10.2 (T9): synthetic quest handles defeat_enemy, defeat_boss, and interact_world events safely', () => {
  const combatQuest: QuestDefinition = {
    id: 'quest_synthetic_combat',
    title: 'Trial of Ash',
    description: 'Test combat and world objectives.',
    explicitAccept: true,
    objectives: [
      { id: 'o_enemy', type: 'defeat_enemy', label: 'Defeat 2 acolytes', targetId: 'acolyte', requiredCount: 2 },
      { id: 'o_boss', type: 'defeat_boss', label: 'Defeat Warden', targetId: 'obsidian_warden', requiredCount: 1 },
      { id: 'o_obj', type: 'interact_world', label: 'Ring Bell', targetId: 'bell_1', requiredCount: 1 },
    ],
    reward: { label: '25 XP', xp: 25 },
  };
  const { world, progression, narrative } = createHarness({ quests: [combatQuest] });

  // Events before accepting do NOT advance the quest
  narrative.handleEnemyDefeated('acolyte');
  assert.equal(narrative.quests.getState('quest_synthetic_combat'), 'available');

  narrative.acceptQuest('quest_synthetic_combat', makeCtx(world, progression, narrative));
  narrative.handleEnemyDefeated('acolyte');
  narrative.handleEnemyDefeated('wrong_enemy');
  assert.equal(narrative.quests.getState('quest_synthetic_combat'), 'active');
  narrative.handleEnemyDefeated('acolyte');
  narrative.handleBossDefeated('obsidian_warden');
  assert.equal(narrative.quests.getState('quest_synthetic_combat'), 'active');
  narrative.handleWorldInteraction('bell_1');
  assert.equal(narrative.quests.getState('quest_synthetic_combat'), 'completed');
});

test('Phase 10.2 (T10): failed reward leaves quest completed and retryable without losing state', () => {
  const { world, progression, narrative } = createHarness();
  world.discoverPoint('sanctum_obelisk');
  world.discoverPoint('sanctum_west_brazier');
  narrative.acceptQuest('quest_courtyard_survey', makeCtx(world, progression, narrative));
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'completed');

  const failed = narrative.claimQuestReward(
    'quest_courtyard_survey',
    () => ({
      granted: false,
      duplicate: false,
      rewardId: 'quest_reward:quest_courtyard_survey',
      label: '',
      xpGranted: 0,
      bonusXpGranted: 0,
      levelsGained: 0,
      skillPointsGranted: 0,
      attributePointsGranted: 0,
      unlockTokensGranted: 0,
      newUnlocks: [],
      firstDefeatBonusApplied: false,
    }),
    1,
  );
  assert.equal(failed.ok, false);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'completed');

  // Retrying with real ProgressionManager succeeds once
  const retried = narrative.claimQuestReward(
    'quest_courtyard_survey',
    (p) => progression.grantReward(p),
    1,
  );
  assert.equal(retried.ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'claimed');
  assert.equal(progression.getSnapshot().totalXpEarned, 65);
});

// ==================================================
// 5. Persistence Isolation, Sanitization & Future-Schema Safety
// ==================================================

test('Phase 10.2 (T11): narrative storage is isolated from world/progression, survives reload, and prevents duplicate reward after reload', () => {
  const fake = createFakeStorage();
  const storage1 = new LocalNarrativeStorage(NARRATIVE_STORAGE_KEY, fake);
  const progStorage = new LocalProgressionStorage(createFakeStorage());
  const h1 = createHarness({ narrativeStorage: storage1, progressionStorage: progStorage });

  h1.world.discoverPoint('sanctum_obelisk');
  h1.world.discoverPoint('sanctum_west_brazier');
  h1.narrative.acceptQuest('quest_courtyard_survey', makeCtx(h1.world, h1.progression, h1.narrative));
  h1.narrative.claimQuestReward('quest_courtyard_survey', (p) => h1.progression.grantReward(p), 1);
  h1.narrative.interactWithNpc('npc_archivist_lyra', makeCtx(h1.world, h1.progression, h1.narrative));
  assert.equal(h1.narrative.dialogues.isOpen(), true);
  h1.narrative.saveNow();

  // Isolated key only — never touches world or progression keys in this fake store
  assert.equal(fake.data.has(NARRATIVE_STORAGE_KEY), true);
  assert.equal(fake.data.has(WORLD_STORAGE_KEY), false);
  assert.equal(fake.data.has(PROGRESSION_STORAGE_KEY), false);

  // Active dialogue window state is NOT persisted
  const raw = JSON.parse(fake.data.get(NARRATIVE_STORAGE_KEY)!) as Record<string, unknown>;
  assert.equal('activeDialogue' in raw, false);

  // Reload into fresh manager — quest stays claimed, reward cannot duplicate, dialogue starts closed
  const storage2 = new LocalNarrativeStorage(NARRATIVE_STORAGE_KEY, fake);
  const h2 = createHarness({ narrativeStorage: storage2, progressionStorage: progStorage });
  assert.equal(h2.narrative.dialogues.isOpen(), false);
  assert.equal(h2.narrative.quests.getState('quest_courtyard_survey'), 'claimed');
  assert.equal(h2.narrative.quests.getState('quest_sanctum_attunement'), 'available');

  const xpBefore = h2.progression.getSnapshot().totalXpEarned;
  const dupClaim = h2.narrative.claimQuestReward(
    'quest_courtyard_survey',
    (p) => h2.progression.grantReward(p),
    1,
  );
  assert.equal(dupClaim.ok, false);
  assert.equal(h2.progression.getSnapshot().totalXpEarned, xpBefore);
});

test('Phase 10.2 (T12): malformed saves sanitize cleanly, future schema v99 is preserved byte-for-byte, and failed writes retry', () => {
  const corrupt = createFakeStorage({
    [NARRATIVE_STORAGE_KEY]: JSON.stringify({
      schemaVersion: 1,
      quests: {
        ghost_quest: { state: 'claimed', objectiveProgress: {} },
        quest_courtyard_survey: {
          state: 'active',
          objectiveProgress: { obj_discover_obelisk: 999, bogus_obj: 5 },
        },
      },
      talkedNpcIds: ['npc_archivist_lyra', 'npc_ghost'],
      savedAtMs: 1,
    }),
  });
  const loaded = createHarness({
    narrativeStorage: new LocalNarrativeStorage(NARRATIVE_STORAGE_KEY, corrupt),
  });
  assert.equal(loaded.narrative.quests.getState('quest_courtyard_survey'), 'active');
  const q1Snap = loaded.narrative
    .getSnapshot(makeCtx(loaded.world, loaded.progression, loaded.narrative))
    .quests.find((q) => q.id === 'quest_courtyard_survey')!;
  // Clamped to required count (1) and unknown objective stripped
  assert.equal(q1Snap.objectives.find((o) => o.id === 'obj_discover_obelisk')?.current, 1);
  assert.equal(q1Snap.objectives.length, 2);

  // Future schema preserved verbatim
  const futureJson = JSON.stringify({ schemaVersion: 99, quests: { future_q: { state: 'active' } } });
  const futureFake = createFakeStorage({ [NARRATIVE_STORAGE_KEY]: futureJson });
  const futureMgr = createHarness({
    narrativeStorage: new LocalNarrativeStorage(NARRATIVE_STORAGE_KEY, futureFake),
  });
  assert.equal(futureMgr.narrative.isSaveBlockedByFutureVersion(), true);
  futureMgr.narrative.acceptQuest('quest_courtyard_survey', makeCtx(futureMgr.world, futureMgr.progression, futureMgr.narrative));
  assert.equal(futureMgr.narrative.saveNow(), false);
  assert.equal(futureFake.data.get(NARRATIVE_STORAGE_KEY), futureJson);

  // Deduplication & write-failure retry
  const retryFake = createFakeStorage();
  const retryMgr = createHarness({
    narrativeStorage: new LocalNarrativeStorage(NARRATIVE_STORAGE_KEY, retryFake),
  });
  retryMgr.narrative.saveNow();
  const writesAfterInit = retryFake.setItemCalls;
  retryMgr.narrative.saveNow();
  assert.equal(retryFake.setItemCalls, writesAfterInit);

  retryFake.failNextSetItem = true;
  retryMgr.narrative.acceptQuest('quest_courtyard_survey', makeCtx(retryMgr.world, retryMgr.progression, retryMgr.narrative));
  assert.equal(retryMgr.narrative.flushPendingPersistence(), true);
  const reloaded = JSON.parse(retryFake.data.get(NARRATIVE_STORAGE_KEY)!) as {
    quests: Record<string, { state: string }>;
  };
  assert.equal(reloaded.quests.quest_courtyard_survey.state, 'active');
});

// ==================================================
// 6. 3D NPC Renderer Resource Cleanup
// ==================================================

test('Phase 10.2 (T13): NpcRenderer disposes all owned geometries/materials idempotently without disposing shared textures', () => {
  const sharedTex = new THREE.Texture();
  let sharedDisposed = false;
  sharedTex.dispose = () => {
    sharedDisposed = true;
  };

  const npcSnap = {
    id: INITIAL_NPC_DEFINITIONS[0].id,
    regionId: INITIAL_NPC_DEFINITIONS[0].regionId,
    displayName: INITIAL_NPC_DEFINITIONS[0].displayName,
    title: INITIAL_NPC_DEFINITIONS[0].title,
    position: INITIAL_NPC_DEFINITIONS[0].position,
    yaw: INITIAL_NPC_DEFINITIONS[0].yaw,
    indicator: 'available' as const,
    visual: INITIAL_NPC_DEFINITIONS[0].visual,
  };

  for (let i = 0; i < 3; i++) {
    const handle = createRegionNpcs('sanctum_courtyard', [npcSnap], sharedTex);
    handle.update(i * 0.5, npcSnap.id);
    const before = handle.getResourceStats();
    assert.ok(before.geometriesCreated > 0);
    assert.ok(before.materialsCreated > 0);
    assert.equal(before.isDisposed, false);

    handle.dispose();
    const after = handle.getResourceStats();
    assert.equal(after.geometriesDisposed, after.geometriesCreated);
    assert.equal(after.materialsDisposed, after.materialsCreated);
    assert.equal(after.isDisposed, true);

    // Double dispose is idempotent
    handle.dispose();
    const after2 = handle.getResourceStats();
    assert.equal(after2.geometriesDisposed, after.geometriesCreated);
    assert.equal(after2.materialsDisposed, after.materialsCreated);
  }

  assert.equal(sharedDisposed, false);
});

// Smoke sanity check ensuring exported constants match Sanctum Courtyard region ID
test('Phase 10.2 (T14): all initial NPCs and dialogue trees bind to valid regions and non-empty labels', () => {
  const regionIds = new Set(REGION_DEFINITIONS.map((r) => r.id));
  for (const npc of INITIAL_NPC_DEFINITIONS) {
    assert.equal(regionIds.has(npc.regionId), true);
    assert.ok(npc.displayName.trim().length > 0);
  }
  for (const tree of INITIAL_DIALOGUE_TREES) {
    assert.ok(tree.nodes[tree.entryNodeId]);
  }
  for (const q of INITIAL_QUEST_DEFINITIONS) {
    assert.ok(q.objectives.length > 0);
    assert.ok(q.reward.xp > 0);
  }
});
