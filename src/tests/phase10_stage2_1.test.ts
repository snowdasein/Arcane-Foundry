import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryNarrativeStorage,
  NarrativeManager,
  type NarrativeContext,
  type QuestDefinition,
} from '../narrative';
import {
  LocalProgressionStorage,
  ProgressionManager,
} from '../progression';
import {
  GENERIC_WORLD_INTERACTABLE_KINDS,
  MemoryWorldStorage,
  WorldManager,
  type InteractableInstance,
  type KeyValueStorageLike,
  type WorldEvent,
} from '../world-exploration';

function createFakeStorage(): KeyValueStorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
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

function createStage21Harness(options: {
  worldObjects?: InteractableInstance[];
  quests?: readonly QuestDefinition[];
  failTargetIds?: ReadonlySet<string>;
  onGenericInteract?: (target: InteractableInstance) => void;
}) {
  const world = new WorldManager({
    storage: new MemoryWorldStorage(),
    persistDebounceMs: 0,
  });
  const progression = new ProgressionManager({
    storage: new LocalProgressionStorage(createFakeStorage()),
    persistDebounceMs: 0,
  });
  const narrative = new NarrativeManager({
    quests: options.quests,
    storage: new MemoryNarrativeStorage(),
    persistDebounceMs: 0,
  });

  const worldObjects = options.worldObjects ?? [];
  const emittedEvents: WorldEvent[] = [];

  world.setExternalInteractablesProvider((regionId) => [
    ...narrative.getNpcInteractables(regionId, makeCtx(world, progression, narrative)),
    ...worldObjects.filter((obj) => obj.regionId === regionId),
  ]);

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

  for (const kind of GENERIC_WORLD_INTERACTABLE_KINDS) {
    world.interactions.registerHandler(kind, (target) => {
      options.onGenericInteract?.(target);
      if (options.failTargetIds?.has(target.id)) {
        return {
          ok: false,
          kind: target.kind,
          interactableId: target.id,
          message: 'Interaction failed.',
          reason: 'Handler rejected target.',
        };
      }
      return {
        ok: true,
        kind: target.kind,
        interactableId: target.id,
        message: `Activated ${target.label}`,
      };
    });
  }

  world.onEvent((ev) => {
    emittedEvents.push(ev);
    if (ev.type === 'point_discovered') {
      narrative.handleDiscovery(ev.pointId);
    } else if (ev.type === 'world_interacted') {
      narrative.handleWorldInteraction(ev.interactableId);
    } else if (ev.type === 'region_changed') {
      narrative.handleRegionChanged();
    }
  });

  return { world, progression, narrative, emittedEvents };
}

// ==================================================
// 1. Eligible generic world-interaction dispatch
// ==================================================

test('Phase 10.2.1 (T1): eligible generic interactable kinds emit exactly one world_interacted event and advance matching active quest once', () => {
  const objects: InteractableInstance[] = [
    {
      id: 'obj_bell',
      kind: 'object',
      regionId: 'sanctum_courtyard',
      label: 'Courtyard Bell',
      position: { x: -2, y: 0, z: 2 },
      radius: 2.5,
    },
    {
      id: 'mech_lever',
      kind: 'mechanism',
      regionId: 'sanctum_courtyard',
      label: 'Brazier Lever',
      position: { x: -3, y: 0, z: 2 },
      radius: 2.5,
    },
    {
      id: 'qobj_tome',
      kind: 'quest_object',
      regionId: 'sanctum_courtyard',
      label: 'Survey Tome',
      position: { x: -4, y: 0, z: 2 },
      radius: 2.5,
    },
    {
      id: 'puz_dial',
      kind: 'puzzle_component',
      regionId: 'sanctum_courtyard',
      label: 'Starlight Dial',
      position: { x: -5, y: 0, z: 2 },
      radius: 2.5,
    },
  ];
  const quest: QuestDefinition = {
    id: 'quest_generic_all',
    title: 'Inspect Apparatus',
    description: 'Test all 4 generic world-interactable kinds.',
    explicitAccept: true,
    objectives: objects.map((o) => ({
      id: `o_${o.id}`,
      type: 'interact_world',
      label: o.label,
      targetId: o.id,
      requiredCount: 1,
    })),
    reward: { label: '30 XP', xp: 30 },
  };

  const { world, progression, narrative, emittedEvents } = createStage21Harness({
    worldObjects: objects,
    quests: [quest],
  });
  narrative.acceptQuest('quest_generic_all', makeCtx(world, progression, narrative));

  for (const obj of objects) {
    const beforeCount = emittedEvents.filter((e) => e.type === 'world_interacted').length;
    const res = world.interactNearest(obj.position, 0, -1);
    assert.ok(res);
    assert.equal(res.ok, true);
    const afterEvents = emittedEvents.filter((e) => e.type === 'world_interacted');
    assert.equal(afterEvents.length, beforeCount + 1);
    const last = afterEvents[afterEvents.length - 1];
    assert.deepEqual(last, {
      type: 'world_interacted',
      interactableId: obj.id,
      kind: obj.kind,
      regionId: 'sanctum_courtyard',
    });

    // Repeated UI snapshot reads never duplicate progress
    narrative.getSnapshot(makeCtx(world, progression, narrative));
    narrative.getSnapshot(makeCtx(world, progression, narrative));
  }

  assert.equal(narrative.quests.getState('quest_generic_all'), 'completed');
});

test('Phase 10.2.1 (T2): successful interaction with a different ID does not advance non-matching objective', () => {
  const objects: InteractableInstance[] = [
    {
      id: 'obj_target',
      kind: 'object',
      regionId: 'sanctum_courtyard',
      label: 'Target Reliquary',
      position: { x: -2, y: 0, z: 2 },
      radius: 2.5,
    },
    {
      id: 'obj_other',
      kind: 'object',
      regionId: 'sanctum_courtyard',
      label: 'Other Crate',
      position: { x: -6, y: 0, z: 2 },
      radius: 2.5,
    },
  ];
  const quest: QuestDefinition = {
    id: 'quest_match_only',
    title: 'Exact Match',
    description: 'Only obj_target advances progress.',
    explicitAccept: true,
    objectives: [
      { id: 'o1', type: 'interact_world', label: 'Use target', targetId: 'obj_target', requiredCount: 1 },
    ],
    reward: { label: '10 XP', xp: 10 },
  };
  const { world, progression, narrative } = createStage21Harness({
    worldObjects: objects,
    quests: [quest],
  });
  narrative.acceptQuest('quest_match_only', makeCtx(world, progression, narrative));

  const res = world.interactWith(objects[1]);
  assert.equal(res.ok, true);
  const snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_match_only')!;
  assert.equal(snap.state, 'active');
  assert.equal(snap.objectives[0].current, 0);
});

// ==================================================
// 2. Exclusions: NPC, Exploration Point, Region Entrance
// ==================================================

test('Phase 10.2.1 (T3): npc, exploration_point, and region_entrance interactions never emit world_interacted or advance interact_world', () => {
  const quest: QuestDefinition = {
    id: 'quest_exclusion_check',
    title: 'Exclusions',
    description: 'Excluded kinds must never advance interact_world.',
    explicitAccept: true,
    objectives: [
      { id: 'o_npc', type: 'interact_world', label: 'NPC', targetId: 'npc_archivist_lyra', requiredCount: 1 },
      { id: 'o_pt', type: 'interact_world', label: 'Obelisk', targetId: 'sanctum_obelisk', requiredCount: 1 },
      { id: 'o_gate', type: 'interact_world', label: 'Gate', targetId: 'conn_sanctum_to_ember', requiredCount: 1 },
    ],
    reward: { label: '10 XP', xp: 10 },
  };
  const { world, progression, narrative, emittedEvents } = createStage21Harness({ quests: [quest] });
  narrative.acceptQuest('quest_exclusion_check', makeCtx(world, progression, narrative));

  const sanctumItems = world.getActiveInteractables('sanctum_courtyard');
  const npcItem = sanctumItems.find((i) => i.id === 'npc_archivist_lyra')!;
  const obeliskItem = sanctumItems.find((i) => i.id === 'sanctum_obelisk')!;
  const gateItem = sanctumItems.find((i) => i.id === 'conn_sanctum_to_ember')!;

  assert.equal(world.interactWith(npcItem).ok, true);
  narrative.closeDialogue();
  assert.equal(world.interactWith(obeliskItem).ok, true);
  assert.equal(world.interactWith(gateItem).ok, true);

  assert.equal(emittedEvents.some((e) => e.type === 'world_interacted'), false);
  const snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_exclusion_check')!;
  assert.equal(snap.state, 'active');
  assert.equal(snap.objectives.every((o) => o.current === 0), true);
});

// ==================================================
// 3. Rejections: failed, stale, cross-region, unknown, forged, out-of-range, locked, re-entrant
// ==================================================

test('Phase 10.2.1 (T4): failed handler, stale/cross-region/unknown/forged targets, and out-of-range calls never emit world_interacted', () => {
  const sanctumFailObj: InteractableInstance = {
    id: 'obj_fail',
    kind: 'object',
    regionId: 'sanctum_courtyard',
    label: 'Jammed Lever',
    position: { x: -2, y: 0, z: 2 },
    radius: 2.0,
  };
  const emberObj: InteractableInstance = {
    id: 'obj_ember_relic',
    kind: 'quest_object',
    regionId: 'ember_foundry',
    label: 'Ember Relic',
    position: { x: 0, y: 0, z: -2 },
    radius: 2.5,
  };
  const quest: QuestDefinition = {
    id: 'quest_reject_check',
    title: 'Rejections',
    description: 'Invalid interactions never advance progress.',
    explicitAccept: true,
    objectives: [
      { id: 'o_fail', type: 'interact_world', label: 'Fail', targetId: 'obj_fail', requiredCount: 1 },
      { id: 'o_ember', type: 'interact_world', label: 'Ember', targetId: 'obj_ember_relic', requiredCount: 1 },
      { id: 'o_obelisk', type: 'interact_world', label: 'Obelisk', targetId: 'sanctum_obelisk', requiredCount: 1 },
    ],
    reward: { label: '10 XP', xp: 10 },
  };
  const { world, progression, narrative, emittedEvents } = createStage21Harness({
    worldObjects: [sanctumFailObj, emberObj],
    quests: [quest],
    failTargetIds: new Set(['obj_fail']),
  });
  narrative.acceptQuest('quest_reject_check', makeCtx(world, progression, narrative));

  // Failed handler result
  assert.equal(world.interactWith(sanctumFailObj).ok, false);
  // Cross-region stale object
  assert.equal(world.interactWith(emberObj).ok, false);
  // Unknown object ID
  assert.equal(
    world.interactWith({
      id: 'obj_unknown',
      kind: 'object',
      regionId: 'sanctum_courtyard',
      label: 'Ghost',
      position: { x: 0, y: 0, z: 0 },
      radius: 2,
    }).ok,
    false,
  );
  // Forged kind on an exploration point
  assert.equal(
    world.interactWith({
      id: 'sanctum_obelisk',
      kind: 'object',
      regionId: 'sanctum_courtyard',
      label: 'Forged Obelisk',
      position: { x: 0, y: 0, z: 0 },
      radius: 2,
    }).ok,
    false,
  );
  // Out-of-range proximity interaction
  assert.equal(world.interactNearest({ x: 12, y: 0, z: 12 }, 0, -1), null);

  assert.equal(emittedEvents.some((e) => e.type === 'world_interacted'), false);
  const snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_reject_check')!;
  assert.equal(snap.objectives.every((o) => o.current === 0), true);
});

test('Phase 10.2.1 (T5): locked generic interactable is rejected even with forged locked=false and never advances progress', () => {
  const lockedObj: InteractableInstance = {
    id: 'obj_sealed_chest',
    kind: 'quest_object',
    regionId: 'sanctum_courtyard',
    label: 'Sealed Chest',
    position: { x: -2, y: 0, z: 2 },
    radius: 2.5,
    locked: true,
    lockReason: 'Requires Seal Key.',
  };
  const quest: QuestDefinition = {
    id: 'quest_locked_obj',
    title: 'Sealed Chest',
    description: 'Locked target cannot advance progress.',
    explicitAccept: true,
    objectives: [
      { id: 'o_chest', type: 'interact_world', label: 'Open chest', targetId: 'obj_sealed_chest', requiredCount: 1 },
    ],
    reward: { label: '10 XP', xp: 10 },
  };
  let handlerInvoked = false;
  const { world, progression, narrative, emittedEvents } = createStage21Harness({
    worldObjects: [lockedObj],
    quests: [quest],
    onGenericInteract: () => {
      handlerInvoked = true;
    },
  });
  narrative.acceptQuest('quest_locked_obj', makeCtx(world, progression, narrative));

  // Caller attempts to forge locked: false
  const forged = { ...lockedObj, locked: false };
  const res = world.interactWith(forged);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'Requires Seal Key.');
  assert.equal(handlerInvoked, false);
  assert.equal(emittedEvents.some((e) => e.type === 'world_interacted'), false);
  assert.equal(narrative.quests.getState('quest_locked_obj'), 'active');
});

test('Phase 10.2.1 (T6): re-entrant interaction rejection and handler target mutation cannot double-count or forge event payload', () => {
  const obj: InteractableInstance = {
    id: 'mech_rune_switch',
    kind: 'mechanism',
    regionId: 'sanctum_courtyard',
    label: 'Rune Switch',
    position: { x: -2, y: 0, z: 2 },
    radius: 2.5,
  };
  const quest: QuestDefinition = {
    id: 'quest_reentrant',
    title: 'Single Pulse',
    description: 'Count exactly once per valid interaction.',
    explicitAccept: true,
    objectives: [
      { id: 'o_switch', type: 'interact_world', label: 'Activate switch', targetId: 'mech_rune_switch', requiredCount: 2 },
    ],
    reward: { label: '20 XP', xp: 20 },
  };

  let reentrantResultOk = true;
  let worldRef: WorldManager | null = null;
  const { world, progression, narrative, emittedEvents } = createStage21Harness({
    worldObjects: [obj],
    quests: [quest],
    onGenericInteract: (target) => {
      // Attempt re-entrant call and mutate target fields
      const inner = worldRef!.interactWith(obj);
      reentrantResultOk = inner.ok;
      target.id = 'forged_id';
      target.regionId = 'forged_region';
    },
  });
  worldRef = world;
  narrative.acceptQuest('quest_reentrant', makeCtx(world, progression, narrative));

  const res = world.interactWith({ ...obj });
  assert.equal(res.ok, true);
  assert.equal(reentrantResultOk, false);

  const worldEvents = emittedEvents.filter((e) => e.type === 'world_interacted');
  assert.equal(worldEvents.length, 1);
  assert.deepEqual(worldEvents[0], {
    type: 'world_interacted',
    interactableId: 'mech_rune_switch',
    kind: 'mechanism',
    regionId: 'sanctum_courtyard',
  });

  const snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_reentrant')!;
  assert.equal(snap.objectives[0].current, 1);
  assert.equal(snap.state, 'active');
});

test('Phase 10.2.1 (T7): completed and claimed quests cannot gain further objective progress', () => {
  const obj: InteractableInstance = {
    id: 'obj_chime',
    kind: 'object',
    regionId: 'sanctum_courtyard',
    label: 'Sanctum Chime',
    position: { x: -2, y: 0, z: 2 },
    radius: 2.5,
  };
  const quest: QuestDefinition = {
    id: 'quest_cap_check',
    title: 'Ring Chime',
    description: 'Stops progressing once completed or claimed.',
    explicitAccept: true,
    objectives: [
      { id: 'o_chime', type: 'interact_world', label: 'Ring chime', targetId: 'obj_chime', requiredCount: 1 },
    ],
    reward: { label: '25 XP', xp: 25 },
  };
  const { world, progression, narrative } = createStage21Harness({
    worldObjects: [obj],
    quests: [quest],
  });
  narrative.acceptQuest('quest_cap_check', makeCtx(world, progression, narrative));

  assert.equal(world.interactWith(obj).ok, true);
  assert.equal(narrative.quests.getState('quest_cap_check'), 'completed');

  // Extra interaction while completed does not overflow count
  assert.equal(world.interactWith(obj).ok, true);
  let snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_cap_check')!;
  assert.equal(snap.objectives[0].current, 1);
  assert.equal(snap.state, 'completed');

  // Claim reward, then interact again
  const claimed = narrative.claimQuestReward(
    'quest_cap_check',
    (p) => progression.grantReward(p),
    1,
  );
  assert.equal(claimed.ok, true);
  assert.equal(world.interactWith(obj).ok, true);
  snap = narrative
    .getSnapshot(makeCtx(world, progression, narrative))
    .quests.find((q) => q.id === 'quest_cap_check')!;
  assert.equal(snap.objectives[0].current, 1);
  assert.equal(snap.state, 'claimed');
  assert.equal(progression.getSnapshot().totalXpEarned, 25);
});

// ==================================================
// 4. Stage 2 regression: 2-quest chain & reward idempotency
// ==================================================

test('Phase 10.2.1 (T8): existing Stage 2 two-quest Sanctum chain and reward idempotency remain intact', () => {
  const { world, progression, narrative } = createStage21Harness({});
  const grant = (p: Parameters<typeof progression.grantReward>[0]) => progression.grantReward(p);
  const flag = (r: string, k: string, v: boolean) => world.setRegionFlag(r, k, v);

  assert.equal(narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok, true);
  assert.equal(narrative.selectDialogueChoice('intro_accept_q1', makeCtx(world, progression, narrative), grant, flag).ok, true);
  narrative.closeDialogue();

  assert.equal(world.discoverPoint('sanctum_obelisk').ok, true);
  assert.equal(world.discoverPoint('sanctum_west_brazier').ok, true);
  assert.equal(narrative.quests.getState('quest_courtyard_survey'), 'completed');
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'locked');

  assert.equal(narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok, true);
  assert.equal(narrative.selectDialogueChoice('q1_claim_reward', makeCtx(world, progression, narrative), grant, flag).ok, true);
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'available');

  assert.equal(narrative.selectDialogueChoice('q2_accept', makeCtx(world, progression, narrative), grant, flag).ok, true);
  narrative.closeDialogue();
  assert.equal(world.discoverPoint('sanctum_east_archive').ok, true);
  assert.equal(narrative.interactWithNpc('npc_archivist_lyra', makeCtx(world, progression, narrative)).ok, true);
  assert.equal(narrative.quests.getState('quest_sanctum_attunement'), 'completed');
  assert.equal(narrative.selectDialogueChoice('q2_claim_reward', makeCtx(world, progression, narrative), grant, flag).ok, true);

  assert.equal(progression.getSnapshot().totalXpEarned, 160);
  assert.equal(narrative.claimQuestReward('quest_sanctum_attunement', grant, 1).ok, false);
  assert.equal(progression.getSnapshot().totalXpEarned, 160);
});
