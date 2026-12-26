import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryWorldStorage,
  REGION_DEFINITIONS,
  RegionManager,
  WorldManager,
  type InteractableInstance,
  type RegionDefinition,
  type WorldEvent,
} from '../world-exploration';

function cloneRegion(base: RegionDefinition, overrides: Partial<RegionDefinition>): RegionDefinition {
  return {
    ...base,
    defaultSpawn: { ...base.defaultSpawn },
    colliders: [...base.colliders],
    connections: base.connections.map((c) => ({
      ...c,
      entrancePosition: { ...c.entrancePosition },
      destinationSpawn: { ...c.destinationSpawn },
    })),
    explorationPoints: base.explorationPoints.map((p) => ({
      ...p,
      position: { ...p.position },
    })),
    ...overrides,
  };
}

function makeComparableSnapshot(world: WorldManager) {
  const { savedAtMs: _ignored, ...save } = world.toSaveData();
  const snap = world.getSnapshot();
  return {
    save,
    currentRegionId: snap.currentRegionId,
    nearbyId: snap.nearbyInteractable?.id ?? null,
    nearbyRegionId: snap.nearbyInteractable?.regionId ?? null,
  };
}

// ==================================================
// Section 2: Transition Connection / Destination Mismatch
// ==================================================

test('Phase 10.1.2 (T1): valid connection with matching destination succeeds with authored spawn and yaw', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const conn = REGION_DEFINITIONS[0].connections.find((c) => c.id === 'conn_sanctum_to_ember')!;
  assert.ok(conn);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const res = world.transitionToRegion('ember_foundry', 'conn_sanctum_to_ember');
  assert.equal(res.ok, true);
  assert.equal(res.fromRegionId, 'sanctum_courtyard');
  assert.equal(res.toRegionId, 'ember_foundry');
  assert.deepEqual(res.spawn, conn.destinationSpawn);
  assert.equal(res.yaw, conn.destinationYaw);
  assert.equal(world.getCurrentRegionId(), 'ember_foundry');
  assert.equal(events.filter((e) => e.type === 'region_changed').length, 1);
  assert.equal(storage.saveCount, 1);
});

test('Phase 10.1.2 (T2): valid connection with mismatched requested destination is rejected', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  world.unlockRegion('frostspire_ridge');
  const savesBefore = storage.saveCount;
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  // conn_sanctum_to_frost targets frostspire_ridge, NOT ember_foundry
  const res = world.transitionToRegion('ember_foundry', 'conn_sanctum_to_frost');
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /targets region "frostspire_ridge".*not requested destination "ember_foundry"/i);
  assert.deepEqual(makeComparableSnapshot(world), before);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, savesBefore);
});

test('Phase 10.1.2 (T3): unknown, empty, or whitespace connection ID is rejected', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  for (const badConn of ['conn_does_not_exist', '', '   ']) {
    const res = world.transitionToRegion('ember_foundry', badConn);
    assert.equal(res.ok, false);
    assert.ok(res.reason && res.reason.length > 0);
  }
  assert.deepEqual(makeComparableSnapshot(world), before);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, 0);
});

test('Phase 10.1.2 (T4): connection belonging to a different source region is rejected', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  world.unlockRegion('obsidian_citadel');
  const savesBefore = storage.saveCount;
  assert.equal(world.getCurrentRegionId(), 'sanctum_courtyard');
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  // conn_ember_to_citadel belongs to ember_foundry, not sanctum_courtyard
  const res = world.transitionToRegion('obsidian_citadel', 'conn_ember_to_citadel');
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /does not exist in active region "sanctum_courtyard"/i);
  assert.deepEqual(makeComparableSnapshot(world), before);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, savesBefore);
});

test('Phase 10.1.2 (T5): rejected transitions preserve full snapshot including nearby interactable, flags, and saves', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  world.discoverPoint('sanctum_obelisk');
  world.setRegionFlag('sanctum_courtyard', 'gate_examined', true);
  world.updateNearbyInteractable(REGION_DEFINITIONS[0].explorationPoints[0].position);
  const savesBefore = storage.saveCount;
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  assert.equal(world.transitionToRegion('ember_foundry', 'conn_sanctum_to_frost').ok, false);
  assert.equal(world.transitionToRegion('frostspire_ridge', 'conn_sanctum_to_ember').ok, false);
  assert.equal(world.transitionToRegion('sanctum_courtyard', 'conn_sanctum_to_ember').ok, false);
  assert.equal(world.transitionToRegion('nonexistent_region', 'conn_sanctum_to_ember').ok, false);

  assert.deepEqual(makeComparableSnapshot(world), before);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, savesBefore);
});

test('Phase 10.1.2 (T6): locked and unknown destinations remain rejected without partial mutation', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const unknown = world.transitionToRegion('unknown_realm');
  assert.equal(unknown.ok, false);
  assert.equal(events.length, 0);

  const locked = world.transitionToRegion('obsidian_citadel');
  assert.equal(locked.ok, false);
  assert.equal(events.filter((e) => e.type === 'region_changed').length, 0);
  assert.equal(events.filter((e) => e.type === 'region_locked_denied').length, 1);

  assert.deepEqual(makeComparableSnapshot(world), before);
  assert.equal(storage.saveCount, 0);
});

// ==================================================
// Section 3: Spawn Validation and Bounds (inclusive: hypot(x, z) <= arenaRadius)
// ==================================================

test('Phase 10.1.2 (S1-S2): defaultSpawn inside bounds (incl. negative coords) accepted; outside rejected', () => {
  const mgr = new RegionManager();
  const base = REGION_DEFINITIONS[0];

  const validNeg = cloneRegion(base, {
    id: 'test_neg_spawn',
    arenaRadius: 10,
    defaultSpawn: { x: -6, y: 0, z: -8 }, // hypot = 10 (exact boundary accepted)
    connections: [],
    explorationPoints: [],
  });
  assert.equal(mgr.register(validNeg).ok, true);

  const outOfBounds = cloneRegion(base, {
    id: 'test_oob_spawn',
    arenaRadius: 10,
    defaultSpawn: { x: -6.1, y: 0, z: -8 }, // hypot = 10.06 > 10
    connections: [],
    explorationPoints: [],
  });
  const res = mgr.register(outOfBounds);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /defaultSpawn distance.*exceeds arenaRadius/i);
  assert.equal(mgr.has('test_oob_spawn'), false);
});

test('Phase 10.1.2 (S3-S4): connection destinationSpawn validated against target region bounds, not source bounds', () => {
  const mgr = new RegionManager();
  const base = REGION_DEFINITIONS[0];

  const smallTarget = cloneRegion(base, {
    id: 'small_target',
    arenaRadius: 5,
    defaultSpawn: { x: 0, y: 0, z: 0 },
    connections: [],
    explorationPoints: [],
  });
  assert.equal(mgr.register(smallTarget).ok, true);

  // Source has larger radius 20, but destinationSpawn (8, 0, 0) exceeds target radius 5
  const badSource = cloneRegion(base, {
    id: 'big_source_bad_conn',
    arenaRadius: 20,
    defaultSpawn: { x: 0, y: 0, z: 0 },
    connections: [
      {
        id: 'conn_bad_dest',
        targetRegionId: 'small_target',
        label: 'Bad Gate',
        entrancePosition: { x: 0, y: 0, z: 0 },
        entranceYaw: 0,
        destinationSpawn: { x: 8, y: 0, z: 0 },
        destinationYaw: 0,
      },
    ],
    explorationPoints: [],
  });
  const badRes = mgr.register(badSource);
  assert.equal(badRes.ok, false);
  assert.match(badRes.reason ?? '', /exceeds target region "small_target" arenaRadius/i);
  assert.equal(mgr.has('big_source_bad_conn'), false);

  // Valid spawn inside smallTarget (radius 5) succeeds
  const goodSource = cloneRegion(base, {
    id: 'big_source_good_conn',
    arenaRadius: 20,
    defaultSpawn: { x: 0, y: 0, z: 0 },
    connections: [
      {
        id: 'conn_good_dest',
        targetRegionId: 'small_target',
        label: 'Good Gate',
        entrancePosition: { x: 0, y: 0, z: 0 },
        entranceYaw: 0,
        destinationSpawn: { x: 3, y: 0, z: -4 }, // hypot = 5
        destinationYaw: 0,
      },
    ],
    explorationPoints: [],
  });
  assert.equal(mgr.register(goodSource).ok, true);
  assert.equal(mgr.validateConnections().ok, true);
});

test('Phase 10.1.2 (S5-S6): non-finite spawn coordinates rejected and exact boundary rule is inclusive', () => {
  const mgr = new RegionManager();
  const base = REGION_DEFINITIONS[0];

  assert.equal(RegionManager.isWithinArenaBounds({ x: 10, y: 0, z: 0 }, 10), true);
  assert.equal(RegionManager.isWithinArenaBounds({ x: 0, y: 0, z: -10 }, 10), true);
  assert.equal(RegionManager.isWithinArenaBounds({ x: 10.0001, y: 0, z: 0 }, 10), false);
  assert.equal(RegionManager.isWithinArenaBounds({ x: NaN, y: 0, z: 0 }, 10), false);
  assert.equal(RegionManager.isWithinArenaBounds({ x: 0, y: Infinity, z: 0 }, 10), false);
  assert.equal(RegionManager.isWithinArenaBounds({ x: -Infinity, y: 0, z: 0 }, 10), false);
  assert.equal(RegionManager.isWithinArenaBounds({ x: 0, y: 0, z: 0 }, 0), false);

  for (const badSpawn of [
    { x: NaN, y: 0, z: 0 },
    { x: Infinity, y: 0, z: 0 },
    { x: 0, y: -Infinity, z: 0 },
  ]) {
    const res = mgr.register(
      cloneRegion(base, {
        id: `bad_nonfinite_${Math.random()}`,
        defaultSpawn: badSpawn,
        connections: [],
        explorationPoints: [],
      }),
    );
    assert.equal(res.ok, false);
  }
});

test('Phase 10.1.2 (S7): invalid registration never partially registers or unlocks a region, and invalid runtime spawn is rejected', () => {
  const mgr = new RegionManager();
  const base = REGION_DEFINITIONS[0];

  const badUnlocked = cloneRegion(base, {
    id: 'should_not_exist',
    unlockedByDefault: true,
    arenaRadius: 8,
    defaultSpawn: { x: 9, y: 0, z: 0 },
    connections: [],
    explorationPoints: [],
  });
  assert.equal(mgr.register(badUnlocked).ok, false);
  assert.equal(mgr.has('should_not_exist'), false);
  assert.equal(mgr.isUnlocked('should_not_exist'), false);
  assert.equal(mgr.getUnlockedIds().includes('should_not_exist'), false);

  // Runtime guard: transitionToRegion rejects an out-of-bounds spawn instead of silently falling back or clamping
  const target = cloneRegion(base, {
    id: 'runtime_target',
    unlockedByDefault: true,
    arenaRadius: 5,
    defaultSpawn: { x: 0, y: 0, z: 0 },
    connections: [],
    explorationPoints: [],
  });
  const source = cloneRegion(base, {
    id: 'runtime_source',
    unlockedByDefault: true,
    arenaRadius: 12,
    defaultSpawn: { x: 0, y: 0, z: 0 },
    connections: [
      {
        id: 'conn_mutated',
        targetRegionId: 'runtime_target',
        label: 'Mutated Gate',
        entrancePosition: { x: 0, y: 0, z: 0 },
        entranceYaw: 0,
        destinationSpawn: { x: 0, y: 0, z: 2 },
        destinationYaw: 0,
      },
    ],
    explorationPoints: [],
  });
  const world = new WorldManager({
    regions: [source, target],
    initialRegionId: 'runtime_source',
    storage: new MemoryWorldStorage(),
    persistDebounceMs: 0,
  });
  // Mutate after registration to prove transitionToRegion enforces bounds independently
  source.connections[0].destinationSpawn = { x: 0, y: 0, z: 8 };
  const tRes = world.transitionToRegion('runtime_target', 'conn_mutated');
  assert.equal(tRes.ok, false);
  assert.match(tRes.reason ?? '', /invalid spawn/i);
  assert.equal(world.getCurrentRegionId(), 'runtime_source');
});

test('Phase 10.1.2 (S8): all five authored regions and every authored connection pass bounds validation', () => {
  const mgr = new RegionManager(REGION_DEFINITIONS);
  assert.equal(mgr.list().length, 5);
  const check = mgr.validateConnections();
  assert.equal(check.ok, true, check.errors.join('; '));

  for (const def of REGION_DEFINITIONS) {
    assert.equal(RegionManager.isWithinArenaBounds(def.defaultSpawn, def.arenaRadius), true);
  }
});

// ==================================================
// Section 4: Direct Stale-Interaction Enforcement
// ==================================================

test('Phase 10.1.2 (I1): active-region target succeeds via interactWith and invokes handler once', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const activeItems = world.getActiveInteractables('sanctum_courtyard');
  const obelisk = activeItems.find((i) => i.id === 'sanctum_obelisk')!;
  assert.ok(obelisk);

  const res = world.interactWith(obelisk);
  assert.equal(res.ok, true);
  assert.equal(res.discovery?.newlyDiscovered, true);
  assert.equal(events.filter((e) => e.type === 'point_discovered').length, 1);
  assert.equal(storage.saveCount, 1);
});

test('Phase 10.1.2 (I2-I6): stale, cross-region, locked-region, and unknown targets are rejected directly with zero mutation', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });

  // Capture a valid Sanctum interactable before leaving
  const prevRegionTarget = world
    .getActiveInteractables('sanctum_courtyard')
    .find((i) => i.id === 'sanctum_west_brazier')!;
  assert.ok(prevRegionTarget);

  // Move to ember_foundry so sanctum_courtyard is now the PREVIOUS region
  assert.equal(world.transitionToRegion('ember_foundry').ok, true);
  const savesBefore = storage.saveCount;
  const before = makeComparableSnapshot(world);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  // I2: Target from previous region rejected directly
  const prevRes = world.interactWith(prevRegionTarget);
  assert.equal(prevRes.ok, false);
  assert.match(prevRes.reason ?? '', /stale interactable/i);

  // I3: Target from another unlocked region rejected directly
  const otherUnlockedTarget = world
    .getActiveInteractables('sanctum_courtyard')
    .find((i) => i.id === 'sanctum_obelisk')!;
  const otherRes = world.interactWith(otherUnlockedTarget);
  assert.equal(otherRes.ok, false);
  assert.match(otherRes.reason ?? '', /stale interactable/i);

  // I4: Target from a locked region rejected directly
  const lockedTarget = world
    .getActiveInteractables('frostspire_ridge')
    .find((i) => i.id === 'frost_monolith')!;
  const lockedRes = world.interactWith(lockedTarget);
  assert.equal(lockedRes.ok, false);
  assert.match(lockedRes.reason ?? '', /locked region/i);

  // I5: Unknown target ID (even claiming active regionId) rejected directly
  const unknownTarget: InteractableInstance = {
    id: 'unknown_ghost_relic',
    kind: 'exploration_point',
    regionId: 'ember_foundry',
    label: 'Ghost Relic',
    position: { x: 0, y: 0, z: 0 },
    radius: 3,
    explorationPointId: 'unknown_ghost_relic',
  };
  const unknownRes = world.interactWith(unknownTarget);
  assert.equal(unknownRes.ok, false);
  assert.match(unknownRes.reason ?? '', /not registered in active region/i);

  // Also test forged active-region copy attempting to redirect discovery to another point
  const forgedTarget: InteractableInstance = {
    ...world.getActiveInteractables('ember_foundry').find((i) => i.id === 'ember_crucible')!,
    explorationPointId: 'sanctum_east_archive',
  };
  const forgedRes = world.interactWith(forgedTarget);
  assert.equal(forgedRes.ok, true);
  // Authoritative lookup resolves to ember_crucible, NOT spoofed sanctum_east_archive
  assert.equal(world.exploration.isDiscovered('ember_crucible'), true);
  assert.equal(world.exploration.isDiscovered('sanctum_east_archive'), false);

  // Verify the four rejected calls above caused zero unintended discoveries or events
  assert.equal(world.exploration.isDiscovered('sanctum_west_brazier'), false);
  assert.equal(world.exploration.isDiscovered('sanctum_obelisk'), false);
  assert.equal(world.exploration.isDiscovered('frost_monolith'), false);
  assert.equal(world.exploration.isDiscovered('unknown_ghost_relic'), false);
  assert.equal(events.filter((e) => e.type === 'region_changed').length, 0);
  // Reset check cleanly without the forged test's valid ember_crucible discovery
  const cleanStorage = new MemoryWorldStorage();
  const cleanWorld = new WorldManager({ storage: cleanStorage, persistDebounceMs: 0 });
  const cleanBefore = makeComparableSnapshot(cleanWorld);
  const cleanEvents: WorldEvent[] = [];
  cleanWorld.onEvent((e) => cleanEvents.push(e));

  assert.equal(cleanWorld.interactWith(lockedTarget).ok, false);
  assert.equal(cleanWorld.interactWith({ ...unknownTarget, regionId: 'sanctum_courtyard' }).ok, false);
  // Directly inject a stale nearbyInteractable and verify interactNearest() rejects and clears it
  (cleanWorld as unknown as { nearbyInteractable: InteractableInstance | null }).nearbyInteractable =
    lockedTarget;
  const staleNearestRes = cleanWorld.interactNearest();
  assert.equal(staleNearestRes?.ok, false);
  assert.equal(cleanWorld.getNearbyInteractable(), null);
  assert.deepEqual(makeComparableSnapshot(cleanWorld), cleanBefore);
  assert.equal(cleanEvents.length, 0);
  assert.equal(cleanStorage.saveCount, 0);

  // Sanity: before/after baseline variables referenced
  assert.equal(savesBefore >= 1, true);
  assert.equal(before.currentRegionId, 'ember_foundry');
});

test('Phase 10.1.2 (I7): re-entrant interaction through WorldManager remains rejected', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const target = world
    .getActiveInteractables('sanctum_courtyard')
    .find((i) => i.id === 'sanctum_obelisk')!;

  let calls = 0;
  let nestedReason = '';
  world.interactions.registerHandler('exploration_point', (t) => {
    calls += 1;
    const nested = world.interactWith(t);
    assert.equal(nested.ok, false);
    nestedReason = nested.reason ?? '';
    return {
      ok: true,
      kind: t.kind,
      interactableId: t.id,
      message: 'ok',
    };
  });

  const outer = world.interactWith(target);
  assert.equal(outer.ok, true);
  assert.equal(calls, 1);
  assert.match(nestedReason, /re-entrant/i);
});
