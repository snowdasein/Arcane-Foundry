import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  InteractionFramework,
  LocalWorldStorage,
  MemoryWorldStorage,
  REGION_DEFINITIONS,
  RegionManager,
  WORLD_SCHEMA_VERSION,
  WORLD_STORAGE_KEY,
  WorldManager,
  deserializeWorldSave,
  sanitizeAndMigrateWorldSave,
  type KeyValueStorageLike,
  type WorldEvent,
  type WorldSaveData,
} from '../world-exploration';
import {
  LocalProgressionStorage,
  PROGRESSION_STORAGE_KEY,
  ProgressionManager,
} from '../progression';
import { createRegionInteractables, createRegionWorld } from '../world/RegionWorldRenderer';
import type { ProceduralTextureBundle } from '../world/textures';

function createFakeStorage(): KeyValueStorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

function createFailingWriteStorage(initial?: Record<string, string>): KeyValueStorageLike & {
  store: Map<string, string>;
  writeAttempts: number;
  failWrites: boolean;
} {
  const store = new Map<string, string>(initial ? Object.entries(initial) : []);
  const api = {
    store,
    writeAttempts: 0,
    failWrites: true,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      api.writeAttempts += 1;
      if (api.failWrites) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
  return api;
}

function createMockTextureBundleWithSpy() {
  const disposed: string[] = [];
  const makeTex = (name: string) => {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const origDispose = t.dispose.bind(t);
    t.dispose = () => {
      disposed.push(name);
      origDispose();
    };
    return t as unknown as THREE.CanvasTexture;
  };
  const stoneAlbedo = makeTex('stoneAlbedo');
  const stoneBump = makeTex('stoneBump');
  const stoneRoughness = makeTex('stoneRoughness');
  const daisRuneMap = makeTex('daisRuneMap');
  const contactShadow = makeTex('contactShadow');
  const bundle: ProceduralTextureBundle = {
    stoneAlbedo,
    stoneBump,
    stoneRoughness,
    daisRuneMap,
    contactShadow,
    dispose: () => {
      stoneAlbedo.dispose();
      stoneBump.dispose();
      stoneRoughness.dispose();
      daisRuneMap.dispose();
      contactShadow.dispose();
    },
  };
  return { bundle, disposed };
}

// ---------- Discovery Validation (7 required regression scenarios) ----------

test('Phase 10.1.1 (1): discovering a point in the current active region succeeds', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const res = world.discoverPoint('sanctum_obelisk');
  assert.equal(res.ok, true);
  assert.equal(res.regionId, 'sanctum_courtyard');
  assert.equal(res.newlyDiscovered, true);
  assert.equal(world.exploration.isDiscovered('sanctum_obelisk'), true);
  assert.equal(events.filter((e) => e.type === 'point_discovered').length, 1);
  assert.equal(storage.saveCount, 1);
});

test('Phase 10.1.1 (2): discovering a point in another unlocked region fails', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  assert.equal(world.regions.isUnlocked('ember_foundry'), true);
  assert.equal(world.getCurrentRegionId(), 'sanctum_courtyard');

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const res = world.discoverPoint('ember_crucible');
  assert.equal(res.ok, false);
  assert.equal(res.newlyDiscovered, false);
  assert.deepEqual(res.newlyUnlockedRegions, []);
  assert.match(res.reason ?? '', /ember_foundry.*sanctum_courtyard/i);
  assert.equal(world.exploration.isDiscovered('ember_crucible'), false);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, 0);
});

test('Phase 10.1.1 (3): discovering a point in a locked region fails', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  assert.equal(world.regions.isUnlocked('frostspire_ridge'), false);
  assert.equal(world.regions.isUnlocked('obsidian_citadel'), false);

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const frost = world.discoverPoint('frost_monolith');
  assert.equal(frost.ok, false);
  assert.equal(frost.newlyDiscovered, false);
  assert.match(frost.reason ?? '', /locked region/i);
  assert.equal(world.exploration.isDiscovered('frost_monolith'), false);

  const citadel = world.discoverPoint('citadel_throne_seal');
  assert.equal(citadel.ok, false);
  assert.equal(citadel.newlyDiscovered, false);
  assert.match(citadel.reason ?? '', /locked region/i);
  assert.equal(world.exploration.isDiscovered('citadel_throne_seal'), false);

  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, 0);
});

test('Phase 10.1.1 (4): discovering unknown, empty, or whitespace point IDs fails', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  for (const badId of ['does_not_exist', '', '   ']) {
    const res = world.discoverPoint(badId);
    assert.equal(res.ok, false);
    assert.equal(res.newlyDiscovered, false);
    assert.deepEqual(res.newlyUnlockedRegions, []);
  }
  assert.deepEqual(world.exploration.getDiscoveredIds(), []);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, 0);
});

test('Phase 10.1.1 (5): discovering the same point twice is idempotent', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  const first = world.discoverPoint('sanctum_west_brazier');
  const second = world.discoverPoint('sanctum_west_brazier');

  assert.equal(first.ok, true);
  assert.equal(first.newlyDiscovered, true);
  assert.equal(second.ok, true);
  assert.equal(second.newlyDiscovered, false);
  assert.deepEqual(second.newlyUnlockedRegions, []);
  assert.deepEqual(world.exploration.getDiscoveredIds(), ['sanctum_west_brazier']);
  assert.equal(events.filter((e) => e.type === 'point_discovered').length, 1);
  assert.equal(storage.saveCount, 1);
});

test('Phase 10.1.1 (6): rejected discoveries do not mutate world state or trigger saves/events', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });
  world.discoverPoint('sanctum_obelisk');
  const savesBefore = storage.saveCount;
  const beforeSnap = world.toSaveData();

  const events: WorldEvent[] = [];
  world.onEvent((e) => events.push(e));

  assert.equal(world.discoverPoint('ember_crucible').ok, false);
  assert.equal(world.discoverPoint('frost_monolith').ok, false);
  assert.equal(world.discoverPoint('obs_astrolabe').ok, false);
  assert.equal(world.discoverPoint('invalid_point').ok, false);

  const afterSnap = world.toSaveData();
  assert.deepEqual(afterSnap.discoveredPointIds, beforeSnap.discoveredPointIds);
  assert.deepEqual(afterSnap.unlockedRegionIds, beforeSnap.unlockedRegionIds);
  assert.deepEqual(afterSnap.visitedRegionIds, beforeSnap.visitedRegionIds);
  assert.deepEqual(afterSnap.regionFlags, beforeSnap.regionFlags);
  assert.equal(afterSnap.currentRegionId, beforeSnap.currentRegionId);
  assert.equal(events.length, 0);
  assert.equal(storage.saveCount, savesBefore);
});

test('Phase 10.1.1 (7): switching to a valid region allows its points and blocks the previous region points', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });

  assert.equal(world.transitionToRegion('ember_foundry').ok, true);
  assert.equal(world.getCurrentRegionId(), 'ember_foundry');

  // Previous region point now rejected while inside ember_foundry
  const oldPoint = world.discoverPoint('sanctum_west_brazier');
  assert.equal(oldPoint.ok, false);
  assert.equal(world.exploration.isDiscovered('sanctum_west_brazier'), false);

  // Active region point succeeds
  const activePoint = world.discoverPoint('ember_crucible');
  assert.equal(activePoint.ok, true);
  assert.equal(activePoint.newlyDiscovered, true);
  assert.equal(world.exploration.isDiscovered('ember_crucible'), true);

  // Returning preserves ember_crucible discovery and re-enables Sanctum points
  assert.equal(world.transitionToRegion('sanctum_courtyard').ok, true);
  assert.equal(world.exploration.isDiscovered('ember_crucible'), true);
  assert.equal(world.discoverPoint('ember_slag_vent').ok, false);
  assert.equal(world.discoverPoint('sanctum_west_brazier').ok, true);
});

// ---------- Transition & Region Content Validation ----------

test('Phase 10.1.1: invalid transitions do not partially mutate state and bidirectional spawns stay in bounds', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  const beforeRegion = world.getCurrentRegionId();

  assert.equal(world.transitionToRegion('nonexistent_region').ok, false);
  assert.equal(world.getCurrentRegionId(), beforeRegion);
  assert.equal(world.transitionToRegion('obsidian_citadel').ok, false);
  assert.equal(world.getCurrentRegionId(), beforeRegion);

  // Unlock all regions to verify every connection works and spawns inside arenaRadius
  world.unlockRegion('frostspire_ridge');
  world.unlockRegion('sunken_observatory');
  world.unlockRegion('obsidian_citadel');

  for (const def of REGION_DEFINITIONS) {
    assert.equal(world.transitionToRegion(def.id).ok, true);
    for (const conn of def.connections) {
      const target = world.regions.get(conn.targetRegionId);
      assert.ok(target, `Connection "${conn.id}" target "${conn.targetRegionId}" must exist`);
      const dist = Math.hypot(conn.destinationSpawn.x, conn.destinationSpawn.z);
      assert.ok(
        Number.isFinite(dist) && dist < target.arenaRadius,
        `Spawn for "${conn.id}" (${dist.toFixed(2)}m) must lie inside target arenaRadius (${target.arenaRadius}m)`,
      );
      const tRes = world.transitionToRegion(conn.targetRegionId, conn.id);
      assert.equal(tRes.ok, true);
      assert.equal(world.getCurrentRegionId(), conn.targetRegionId);
      assert.ok(Number.isFinite(tRes.spawn.x) && Number.isFinite(tRes.spawn.y) && Number.isFinite(tRes.spawn.z));
      assert.ok(Number.isFinite(tRes.yaw));
      // Jump back to source for next connection check
      world.transitionToRegion(def.id);
    }
  }
});

test('Phase 10.1.1: all five regions have valid unique content definitions, ownership, and unlock refs', () => {
  const mgr = new RegionManager(REGION_DEFINITIONS);
  const defs = mgr.list();
  assert.equal(defs.length, 5);

  const regionIds = new Set(defs.map((d) => d.id));
  const regionNames = new Set(defs.map((d) => d.displayName));
  assert.equal(regionIds.size, 5);
  assert.equal(regionNames.size, 5);

  const allPointIds = new Set<string>();
  const allConnIds = new Set<string>();

  for (const def of defs) {
    assert.ok(def.status === 'explorable' || def.status === 'foundational');
    if (def.id === 'sanctum_courtyard') {
      assert.equal(def.status, 'explorable');
      assert.equal(def.unlockedByDefault, true);
    } else {
      assert.equal(def.status, 'foundational');
    }
    assert.ok(Number.isFinite(def.arenaRadius) && def.arenaRadius > 0);
    assert.ok(Number.isFinite(def.lighting.fogDensity) && def.lighting.fogDensity > 0);
    assert.ok(Number.isFinite(def.lighting.keyLightIntensity) && def.lighting.keyLightIntensity >= 0);

    for (const pt of def.explorationPoints) {
      assert.equal(pt.regionId, def.id, `Point "${pt.id}" regionId mismatch`);
      assert.equal(allPointIds.has(pt.id), false, `Duplicate global point ID "${pt.id}"`);
      allPointIds.add(pt.id);
    }
    for (const conn of def.connections) {
      assert.equal(allConnIds.has(conn.id), false, `Duplicate global connection ID "${conn.id}"`);
      allConnIds.add(conn.id);
      assert.ok(regionIds.has(conn.targetRegionId), `Unknown targetRegionId "${conn.targetRegionId}"`);
    }
  }

  for (const def of defs) {
    for (const reqPt of def.unlockRequirement?.requiredDiscoveries ?? []) {
      assert.ok(allPointIds.has(reqPt), `Unlock requirement references unknown discovery "${reqPt}"`);
    }
    for (const reqReg of def.unlockRequirement?.requiredVisitedRegions ?? []) {
      assert.ok(regionIds.has(reqReg), `Unlock requirement references unknown region "${reqReg}"`);
    }
  }

  // Reject malformed region registrations cleanly
  const sample = REGION_DEFINITIONS[0];
  assert.equal(
    mgr.register({ ...sample, id: 'bad_radius', arenaRadius: NaN }).ok,
    false,
  );
  assert.equal(
    mgr.register({
      ...sample,
      id: 'bad_owner',
      explorationPoints: [{ ...sample.explorationPoints[0], regionId: 'other_region' }],
    }).ok,
    false,
  );
});

// ---------- Persistence Hardening ----------

test('Phase 10.1.1: persistence sanitizes invalid discoveries, duplicates, malformed data, and keeps future versions intact', () => {
  const knownRegionIds = new Set(REGION_DEFINITIONS.map((r) => r.id));
  const knownPointIds = new Set(
    REGION_DEFINITIONS.flatMap((r) => r.explorationPoints.map((p) => p.id)),
  );

  // Malformed JSON
  assert.equal(deserializeWorldSave('{broken json', 'sanctum_courtyard').ok, false);
  assert.equal(deserializeWorldSave('   ', 'sanctum_courtyard').ok, false);
  assert.equal(sanitizeAndMigrateWorldSave([1, 2, 3]).ok, false);

  // Incomplete + duplicated + invalid discovery IDs + unknown regions
  const cleaned = sanitizeAndMigrateWorldSave(
    {
      schemaVersion: WORLD_SCHEMA_VERSION,
      currentRegionId: 'ghost_region',
      unlockedRegionIds: ['ember_foundry', 'ember_foundry', 'fake_zone'],
      discoveredPointIds: ['sanctum_obelisk', 'sanctum_obelisk', 'bogus_point', 42, '   '],
      regionFlags: {
        sanctum_courtyard: { intro_seen: true },
        deleted_region: { stale: true },
      },
    },
    'sanctum_courtyard',
    { knownRegionIds, knownPointIds },
  );
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.data?.currentRegionId, 'sanctum_courtyard');
  assert.deepEqual(cleaned.data?.unlockedRegionIds, ['sanctum_courtyard', 'ember_foundry']);
  assert.deepEqual(cleaned.data?.discoveredPointIds, ['sanctum_obelisk']);
  assert.deepEqual(cleaned.data?.regionFlags, { sanctum_courtyard: { intro_seen: true } });
  assert.ok(cleaned.warnings.length >= 3);

  // Hydrating raw unvalidated save into WorldManager also strips invalid point/region entries
  const storage = new MemoryWorldStorage();
  const warnings: WorldEvent[] = [];
  const world = new WorldManager({ storage, autoHydrate: false, persistDebounceMs: 0 });
  world.onEvent((e) => warnings.push(e));
  const badSave: WorldSaveData = {
    schemaVersion: WORLD_SCHEMA_VERSION,
    currentRegionId: 'sanctum_courtyard',
    unlockedRegionIds: ['sanctum_courtyard', 'not_real'],
    visitedRegionIds: ['sanctum_courtyard'],
    discoveredPointIds: ['sanctum_obelisk', 'sanctum_obelisk', 'invented_landmark'],
    completedObjectiveIds: [],
    regionFlags: { ghost_region: { x: true }, sanctum_courtyard: { lit: true } },
    savedAtMs: Date.now(),
  };
  const dropped = world.hydrateFromSave(badSave);
  assert.ok(dropped >= 3);
  assert.deepEqual(world.exploration.getDiscoveredIds(), ['sanctum_obelisk']);
  assert.deepEqual(world.exploration.exportFlags(), { sanctum_courtyard: { lit: true } });
  assert.equal(warnings.some((e) => e.type === 'storage_warning'), true);

  // Future schema version preserved byte-for-byte without overwriting
  const futurePayload = JSON.stringify({ schemaVersion: 99, currentRegionId: 'obsidian_citadel' });
  const fake = createFakeStorage();
  fake.setItem(WORLD_STORAGE_KEY, futurePayload);
  const futureWorld = new WorldManager({
    storage: new LocalWorldStorage(WORLD_STORAGE_KEY, fake),
    persistDebounceMs: 0,
  });
  assert.equal(futureWorld.isSaveBlockedByFutureVersion(), true);
  assert.equal(futureWorld.saveNow(), false);
  futureWorld.discoverPoint('sanctum_obelisk');
  assert.equal(fake.getItem(WORLD_STORAGE_KEY), futurePayload);

  // Progression save remains strictly untouched
  const progFake = createFakeStorage();
  const prog = new ProgressionManager({ storage: new LocalProgressionStorage(progFake) });
  prog.saveNow();
  const progSnapshotBefore = progFake.getItem(PROGRESSION_STORAGE_KEY);
  const isolatedWorld = new WorldManager({
    storage: new LocalWorldStorage(WORLD_STORAGE_KEY, progFake),
    persistDebounceMs: 0,
  });
  isolatedWorld.discoverPoint('sanctum_obelisk');
  isolatedWorld.saveNow();
  assert.equal(progFake.getItem(PROGRESSION_STORAGE_KEY), progSnapshotBefore);
});

test('Phase 10.1.1: repeated saves with unchanged state skip redundant writes and failed writes preserve pending state', () => {
  const storage = new MemoryWorldStorage();
  const world = new WorldManager({ storage, persistDebounceMs: 0 });

  world.discoverPoint('sanctum_obelisk');
  assert.equal(storage.saveCount, 1);

  // Repeated no-op saves do not write again
  assert.equal(world.saveNow(), true);
  assert.equal(world.saveNow(), true);
  assert.equal(world.flushPendingPersistence(), true);
  assert.equal(storage.saveCount, 1);

  // Repeating identical region flag does not write again
  assert.equal(world.setRegionFlag('sanctum_courtyard', 'visited_gate', true), true);
  assert.equal(storage.saveCount, 2);
  assert.equal(world.setRegionFlag('sanctum_courtyard', 'visited_gate', true), false);
  assert.equal(storage.saveCount, 2);

  // Storage failure returns false, keeps dirty state, and retries cleanly on recovery
  const flaky = createFailingWriteStorage();
  const flakyWorld = new WorldManager({
    storage: new LocalWorldStorage(WORLD_STORAGE_KEY, flaky),
    persistDebounceMs: 0,
  });
  const warnings: WorldEvent[] = [];
  flakyWorld.onEvent((e) => warnings.push(e));
  flakyWorld.discoverPoint('sanctum_obelisk');
  assert.equal(warnings.some((e) => e.type === 'storage_warning'), true);
  const attemptsBeforeRetry = flaky.writeAttempts;
  assert.equal(attemptsBeforeRetry >= 1, true);

  flaky.failWrites = false;
  assert.equal(flakyWorld.flushPendingPersistence(), true);
  assert.equal(flaky.writeAttempts, attemptsBeforeRetry + 1);
  assert.ok(flaky.store.get(WORLD_STORAGE_KEY)?.includes('sanctum_obelisk'));
});

// ---------- Interaction Framework Hardening ----------

test('Phase 10.1.1: InteractionFramework blocks re-entrant calls and ignores NaN/stale region targets', () => {
  const framework = new InteractionFramework();
  let executions = 0;
  framework.registerHandler('object', (target) => {
    executions += 1;
    // Attempt nested re-entrant call for the exact same interaction
    const nested = framework.interact(target);
    assert.equal(nested.ok, false);
    assert.match(nested.reason ?? '', /re-entrant/i);
    return { ok: true, kind: target.kind, interactableId: target.id, message: 'done' };
  });

  const sampleTarget = {
    id: 'relic_1',
    kind: 'object' as const,
    regionId: 'sanctum_courtyard',
    label: 'Test Relic',
    position: { x: 0, y: 0, z: 0 },
    radius: 2.5,
  };
  assert.equal(framework.interact(sampleTarget).ok, true);
  assert.equal(executions, 1);

  // Non-finite coordinates are safely ignored
  assert.equal(framework.findNearestInteractable([sampleTarget], { x: NaN, y: 0, z: 0 }), null);
  assert.equal(
    framework.findNearestInteractable(
      [{ ...sampleTarget, position: { x: Infinity, y: 0, z: 0 } }],
      { x: 0, y: 0, z: 0 },
    ),
    null,
  );

  // Stale interactable from another region is rejected by WorldManager.interactNearest
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  const sanctumPt = REGION_DEFINITIONS[0].explorationPoints[0];
  world.updateNearbyInteractable(sanctumPt.position);
  assert.ok(world.getNearbyInteractable());
  // Manually simulate stale check by calling clear/transition path
  assert.equal(world.transitionToRegion('ember_foundry').ok, true);
  assert.equal(world.getNearbyInteractable(), null);
});

// ---------- Three.js Resource Cleanup Audit ----------

test('Phase 10.1.1: RegionWorldRenderer disposes region resources without disposing shared textures', () => {
  const { bundle, disposed } = createMockTextureBundleWithSpy();
  const scene = new THREE.Scene();
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  const accentMap: Record<string, number> = {};
  for (const r of REGION_DEFINITIONS) accentMap[r.id] = r.palette.accentHex;

  const ember = world.regions.get('ember_foundry')!;
  for (let i = 0; i < 3; i++) {
    const regionHandle = createRegionWorld(bundle, ember);
    const interactHandle = createRegionInteractables(
      ember,
      world.getActiveInteractables('ember_foundry'),
      accentMap,
    );
    scene.add(regionHandle.group);
    scene.add(interactHandle.group);
    assert.equal(scene.children.length, 2);

    regionHandle.dispose();
    regionHandle.dispose(); // idempotent double-dispose
    interactHandle.dispose();
    interactHandle.dispose();

    const rs = regionHandle.getResourceStats();
    const is = interactHandle.getResourceStats();
    assert.equal(rs.isDisposed, true);
    assert.equal(rs.geometriesDisposed, rs.geometriesCreated);
    assert.equal(rs.materialsDisposed, rs.materialsCreated);
    assert.equal(is.isDisposed, true);
    assert.equal(is.geometriesDisposed, is.geometriesCreated);
    assert.equal(is.materialsDisposed, is.materialsCreated);
    assert.equal(scene.children.length, 0);
  }

  // Shared ProceduralTextureBundle must NOT have been disposed by region teardown
  assert.deepEqual(disposed, []);
  bundle.dispose();
  assert.equal(disposed.length, 5);
});
