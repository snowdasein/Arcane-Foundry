import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  LocalWorldStorage,
  MemoryWorldStorage,
  REGION_DEFINITIONS,
  RegionManager,
  WORLD_SCHEMA_VERSION,
  WORLD_STORAGE_KEY,
  WorldManager,
  deserializeWorldSave,
  sanitizeAndMigrateWorldSave,
  serializeWorldSave,
  type KeyValueStorageLike,
  type RegionDefinition,
  type WorldEvent,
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

function createMockTextureBundle(): ProceduralTextureBundle {
  const makeTex = () => new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const stoneAlbedo = makeTex() as unknown as THREE.CanvasTexture;
  const stoneBump = makeTex() as unknown as THREE.CanvasTexture;
  const stoneRoughness = makeTex() as unknown as THREE.CanvasTexture;
  const daisRuneMap = makeTex() as unknown as THREE.CanvasTexture;
  const contactShadow = makeTex() as unknown as THREE.CanvasTexture;
  return {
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
}

// 1. Region registration
test('Phase 10.1 (1): registers five distinct world regions with unique IDs and properties', () => {
  const mgr = new RegionManager(REGION_DEFINITIONS);
  const list = mgr.list();
  assert.equal(list.length, 5);

  const ids = new Set(list.map((r) => r.id));
  assert.equal(ids.size, 5);
  assert.equal(mgr.get('sanctum_courtyard')?.status, 'explorable');
  assert.equal(mgr.get('ember_foundry')?.status, 'foundational');
  assert.equal(mgr.get('frostspire_ridge')?.status, 'foundational');
  assert.equal(mgr.get('sunken_observatory')?.status, 'foundational');
  assert.equal(mgr.get('obsidian_citadel')?.status, 'foundational');

  // Verify regions are visually distinct (unique sky/fog/accent palettes)
  const fogSet = new Set(list.map((r) => r.lighting.fogHex));
  const accentSet = new Set(list.map((r) => r.palette.accentHex));
  assert.equal(fogSet.size, 5);
  assert.equal(accentSet.size, 5);
});

// 2. Duplicate region ID rejection
test('Phase 10.1 (2): rejects duplicate and invalid region ID registration', () => {
  const mgr = new RegionManager(REGION_DEFINITIONS);
  const dup: RegionDefinition = { ...REGION_DEFINITIONS[0] };
  const dupRes = mgr.register(dup);
  assert.equal(dupRes.ok, false);
  assert.match(dupRes.reason ?? '', /already registered/i);

  const emptyRes = mgr.register({ ...dup, id: '   ' });
  assert.equal(emptyRes.ok, false);
  assert.equal(mgr.list().length, 5);
});

// 3. Region unlocking
test('Phase 10.1 (3): unlocks regions from discoveries, player level, and boss defeats', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  assert.equal(world.regions.isUnlocked('frostspire_ridge'), false);
  assert.equal(world.regions.isUnlocked('sunken_observatory'), false);
  assert.equal(world.regions.isUnlocked('obsidian_citadel'), false);

  // Discover both required Sanctum Courtyard landmarks -> unlocks Frostspire Ridge
  world.discoverPoint('sanctum_obelisk');
  assert.equal(world.regions.isUnlocked('frostspire_ridge'), false);
  const second = world.discoverPoint('sanctum_east_archive');
  assert.equal(second.newlyUnlockedRegions.includes('frostspire_ridge'), true);
  assert.equal(world.regions.isUnlocked('frostspire_ridge'), true);

  // Level 2 unlocks Sunken Observatory; defeating Ember Tyrant unlocks Obsidian Citadel
  const unlocked = world.syncUnlockContext({
    playerLevel: 2,
    defeatedBossIds: new Set(['ember_tyrant']),
    elementMasteryLevels: {},
  });
  assert.equal(unlocked.includes('sunken_observatory'), true);
  assert.equal(unlocked.includes('obsidian_citadel'), true);
  assert.equal(world.regions.isUnlocked('sunken_observatory'), true);
  assert.equal(world.regions.isUnlocked('obsidian_citadel'), true);
});

// 4. Locked region transition rejection
test('Phase 10.1 (4): rejects transition into locked regions with requirement message', () => {
  const events: WorldEvent[] = [];
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  world.onEvent((e) => events.push(e));

  const res = world.transitionToRegion('obsidian_citadel');
  assert.equal(res.ok, false);
  assert.equal(world.getCurrentRegionId(), 'sanctum_courtyard');
  assert.match(res.reason ?? '', /ember tyrant/i);
  assert.equal(events.some((e) => e.type === 'region_locked_denied'), true);
});

// 5. Valid region transitions
test('Phase 10.1 (5): performs valid region transition via entrance interaction and preserves destination spawn', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  const emberGate = world
    .getActiveInteractables('sanctum_courtyard')
    .find((i) => i.targetRegionId === 'ember_foundry');
  assert.ok(emberGate);

  // Stand right beside the Ember Foundry entrance and trigger interaction framework
  const result = world.interactNearest(emberGate.position, -1, 0);
  assert.ok(result);
  assert.equal(result.ok, true);
  assert.equal(world.getCurrentRegionId(), 'ember_foundry');
  assert.deepEqual(result.transition?.spawn, { x: 0, y: 0, z: 5.2 });
});

// 6. Visited region tracking
test('Phase 10.1 (6): tracks visited regions accurately across travel', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  assert.equal(world.regions.isVisited('sanctum_courtyard'), true);
  assert.equal(world.regions.isVisited('ember_foundry'), false);

  world.transitionToRegion('ember_foundry');
  assert.equal(world.regions.isVisited('ember_foundry'), true);
  assert.equal(world.regions.getVisitedIds().length, 2);

  world.transitionToRegion('sanctum_courtyard');
  assert.equal(world.regions.getVisitedIds().length, 2);
});

// 7. Exploration point discovery
test('Phase 10.1 (7): discovers exploration points via proximity interaction', () => {
  const events: WorldEvent[] = [];
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  world.onEvent((e) => events.push(e));

  const obelisk = world
    .getActiveInteractables('sanctum_courtyard')
    .find((i) => i.id === 'sanctum_obelisk');
  assert.ok(obelisk);
  assert.equal(obelisk.discovered, false);

  const res = world.interactNearest(obelisk.position, 0, -1);
  assert.ok(res);
  assert.equal(res.ok, true);
  assert.equal(res.discovery?.newlyDiscovered, true);
  assert.equal(world.exploration.isDiscovered('sanctum_obelisk'), true);
  assert.equal(events.filter((e) => e.type === 'point_discovered').length, 1);
});

// 8. Duplicate discovery prevention
test('Phase 10.1 (8): prevents duplicate discovery events for already-discovered points', () => {
  const events: WorldEvent[] = [];
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  world.onEvent((e) => events.push(e));

  const first = world.discoverPoint('sanctum_obelisk');
  const second = world.discoverPoint('sanctum_obelisk');
  assert.equal(first.newlyDiscovered, true);
  assert.equal(second.newlyDiscovered, false);
  assert.equal(world.exploration.getDiscoveredIds().length, 1);
  assert.equal(events.filter((e) => e.type === 'point_discovered').length, 1);
});

// 9. World state serialization
test('Phase 10.1 (9): serializes versioned world state cleanly', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  world.discoverPoint('sanctum_obelisk');
  world.completeObjective('intro_survey');
  world.setRegionFlag('sanctum_courtyard', 'braziers_lit', true);
  world.transitionToRegion('ember_foundry');

  const json = serializeWorldSave(world.toSaveData());
  const parsed = JSON.parse(json);
  assert.equal(parsed.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(parsed.currentRegionId, 'ember_foundry');
  assert.ok(parsed.visitedRegionIds.includes('ember_foundry'));
  assert.ok(parsed.discoveredPointIds.includes('sanctum_obelisk'));
  assert.ok(parsed.completedObjectiveIds.includes('intro_survey'));
  assert.equal(parsed.regionFlags.sanctum_courtyard.braziers_lit, true);
});

// 10. World state deserialization
test('Phase 10.1 (10): deserializes saved world state and restores region, discoveries, and flags', () => {
  const mem = new MemoryWorldStorage();
  const writer = new WorldManager({ storage: mem, persistDebounceMs: 0 });
  writer.discoverPoint('sanctum_obelisk');
  writer.discoverPoint('sanctum_east_archive');
  writer.transitionToRegion('frostspire_ridge');
  writer.discoverPoint('frost_monolith');
  writer.setRegionFlag('frostspire_ridge', 'spire_tuned', true);
  writer.saveNow();

  const reader = new WorldManager({ storage: mem, persistDebounceMs: 0 });
  assert.equal(reader.getCurrentRegionId(), 'frostspire_ridge');
  assert.equal(reader.regions.isUnlocked('frostspire_ridge'), true);
  assert.equal(reader.regions.isVisited('frostspire_ridge'), true);
  assert.equal(reader.exploration.isDiscovered('frost_monolith'), true);
  assert.equal(reader.exploration.getFlag('frostspire_ridge', 'spire_tuned'), true);
});

// 11. Malformed world save handling
test('Phase 10.1 (11): handles malformed JSON, bad field types, and duplicate entries gracefully', () => {
  const badJson = deserializeWorldSave('{not-valid-json');
  assert.equal(badJson.ok, false);
  assert.equal(badJson.data, null);

  const sanitized = sanitizeAndMigrateWorldSave({
    schemaVersion: 0,
    currentRegionId: 42,
    unlockedRegionIds: ['ember_foundry', 'ember_foundry', 123, ''],
    visitedRegionIds: ['sanctum_courtyard', 'sanctum_courtyard'],
    discoveredPointIds: ['sanctum_obelisk', 'sanctum_obelisk', null],
    regionFlags: { sanctum_courtyard: { valid: true, bad: 'nope' } },
    savedAtMs: -999,
  });
  assert.equal(sanitized.ok, true);
  assert.equal(sanitized.migrated, true);
  assert.equal(sanitized.data?.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(sanitized.data?.currentRegionId, 'sanctum_courtyard');
  assert.deepEqual(sanitized.data?.discoveredPointIds, ['sanctum_obelisk']);
  assert.deepEqual(sanitized.data?.regionFlags, { sanctum_courtyard: { valid: true } });
});

// 12. Existing progression save compatibility & future-schema preservation
test('Phase 10.1 (12): preserves existing progression saves and rejects future world schemas without overwriting', () => {
  const fake = createFakeStorage();

  // Seed existing Phase 9 progression save
  const progStorage = new LocalProgressionStorage(fake);
  const prog = new ProgressionManager({ storage: progStorage, persistDebounceMs: 0 });
  prog.experience.addXp(150);
  prog.saveNow();
  const savedProgBefore = fake.getItem(PROGRESSION_STORAGE_KEY);
  assert.ok(savedProgBefore);

  // Loading WorldManager when no world save exists must leave progression untouched
  const worldStorage = new LocalWorldStorage(WORLD_STORAGE_KEY, fake);
  const world = new WorldManager({ storage: worldStorage, persistDebounceMs: 0 });
  world.discoverPoint('sanctum_obelisk');
  world.transitionToRegion('ember_foundry');
  world.saveNow();
  assert.equal(fake.getItem(PROGRESSION_STORAGE_KEY), savedProgBefore);

  // Future world schema v99 must be rejected without overwriting original raw save
  const futureRaw = JSON.stringify({ schemaVersion: 99, currentRegionId: 'obsidian_citadel' });
  fake.setItem(WORLD_STORAGE_KEY, futureRaw);
  const futureWorld = new WorldManager({ storage: worldStorage, persistDebounceMs: 0 });
  assert.equal(futureWorld.isSaveBlockedByFutureVersion(), true);
  assert.equal(futureWorld.saveNow(), false);
  assert.equal(fake.getItem(WORLD_STORAGE_KEY), futureRaw);

  // Older untagged save creates a .backup entry before migration
  const legacyRaw = JSON.stringify({ currentRegionId: 'ember_foundry', discoveredPointIds: ['sanctum_obelisk'] });
  fake.setItem(WORLD_STORAGE_KEY, legacyRaw);
  const migratedWorld = new WorldManager({ storage: worldStorage, persistDebounceMs: 0 });
  assert.equal(migratedWorld.getCurrentRegionId(), 'ember_foundry');
  assert.equal(fake.getItem(`${WORLD_STORAGE_KEY}.backup`), legacyRaw);
});

// 13. Repeated transitions without duplicated state
test('Phase 10.1 (13): repeated transitions do not duplicate visited IDs, discoveries, or events', () => {
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });
  let regionChangedEvents = 0;
  let discoveryEvents = 0;
  world.onEvent((ev) => {
    if (ev.type === 'region_changed') regionChangedEvents += 1;
    if (ev.type === 'point_discovered') discoveryEvents += 1;
  });

  world.discoverPoint('sanctum_obelisk');
  for (let i = 0; i < 6; i++) {
    world.transitionToRegion('ember_foundry');
    world.transitionToRegion('sanctum_courtyard');
    world.discoverPoint('sanctum_obelisk');
  }

  // Same-region redundant transition should not emit region_changed
  const same = world.transitionToRegion('sanctum_courtyard');
  assert.equal(same.alreadyInRegion, true);

  assert.equal(regionChangedEvents, 12);
  assert.equal(discoveryEvents, 1);
  assert.equal(world.regions.getVisitedIds().length, 2);
  assert.equal(world.exploration.getDiscoveredIds().length, 1);
  assert.equal(world.getActiveInteractables('sanctum_courtyard').length, 7);
});

// 14. Cleanup of temporary region resources
test('Phase 10.1 (14): disposes all temporary region geometries and materials across repeated transitions', () => {
  const textures = createMockTextureBundle();
  const accentMap: Record<string, number> = Object.fromEntries(
    REGION_DEFINITIONS.map((r) => [r.id, r.palette.accentHex]),
  );
  const world = new WorldManager({ storage: new MemoryWorldStorage(), persistDebounceMs: 0 });

  for (const def of REGION_DEFINITIONS) {
    if (def.landmarkStyle !== 'sanctum') {
      const regionHandle = createRegionWorld(textures, def);
      const before = regionHandle.getResourceStats();
      assert.ok(before.geometriesCreated > 0);
      assert.ok(before.materialsCreated > 0);
      assert.equal(before.isDisposed, false);
      regionHandle.dispose();
      const after = regionHandle.getResourceStats();
      assert.equal(after.isDisposed, true);
      assert.equal(after.geometriesDisposed, after.geometriesCreated);
      assert.equal(after.materialsDisposed, after.materialsCreated);
    }

    const interactables = createRegionInteractables(
      def,
      world.getActiveInteractables(def.id),
      accentMap,
    );
    const iBefore = interactables.getResourceStats();
    assert.ok(iBefore.geometriesCreated > 0);
    assert.ok(iBefore.materialsCreated > 0);
    interactables.dispose();
    const iAfter = interactables.getResourceStats();
    assert.equal(iAfter.isDisposed, true);
    assert.equal(iAfter.geometriesDisposed, iAfter.geometriesCreated);
    assert.equal(iAfter.materialsDisposed, iAfter.materialsCreated);
    // Double-dispose is a safe no-op
    interactables.dispose();
    assert.equal(interactables.getResourceStats().geometriesDisposed, iAfter.geometriesCreated);
  }

  textures.dispose();
});
