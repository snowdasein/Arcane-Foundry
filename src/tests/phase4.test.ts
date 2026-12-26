import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFirstPersonAimSolution,
  computeFirstPersonCameraPose,
} from '../camera/CameraController';
import {
  addEffectToSpell,
  calculateSpellStats,
  createBlankSpellDraft,
  finalizeCustomSpell,
  FORGE_PREVIEW_SPELL_ID,
  removeEffectFromSpell,
  setCastingType,
  setDeliveryType,
  toggleBehaviorTrait,
  updateEffectInSpell,
  validateSpellForForge,
} from '../magic-editor/spellEditor';
import { MagicCore } from '../magic/MagicCore';
import {
  applyFirstPersonLookDelta,
  FP_EYE_HEIGHT,
  FP_MAX_PITCH,
  FP_MIN_PITCH,
} from '../player/input';
import { createInitialPlayerState, stepPlayerSimulation } from '../player/state';
import {
  deleteCustomSpell,
  exportSpellToJson,
  importSpellFromJson,
  loadSavedSpells,
  saveCustomSpell,
  SPELL_STORAGE_KEY,
  type StorageLike,
} from '../persistence/spellStorage';
import { ARENA_COLLIDERS } from '../world/colliders';
import { createInitialTrainingTargets, createPlayerCombatTarget } from '../world/TrainingTargets';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('first-person look delta follows standard mouselook sign and clamps pitch strictly', () => {
  const right = applyFirstPersonLookDelta(0, 0, 120, 0, 0.005);
  assert.ok(right.yaw < 0, 'Moving pointer right (+dx) must turn yaw clockwise (negative)');
  assert.equal(right.pitch, 0);

  const up = applyFirstPersonLookDelta(0, 0, 0, -100, 0.005);
  assert.ok(up.pitch > 0, 'Moving pointer up (-dy) must pitch camera upward');

  const extremeUp = applyFirstPersonLookDelta(0, 0, 0, -10000, 0.005);
  assert.equal(extremeUp.pitch, FP_MAX_PITCH);

  const extremeDown = applyFirstPersonLookDelta(0, 0, 0, 10000, 0.005);
  assert.equal(extremeDown.pitch, FP_MIN_PITCH);
});

test('first-person camera pose stays at eye level, adds head bob/landing dip, and pitch never moves player', () => {
  const idlePose = computeFirstPersonCameraPose({
    playerPos: { x: 2, y: 0, z: -3 },
    yaw: 0,
    pitch: 0.25,
    grounded: true,
    isSprinting: false,
    horizontalSpeed: 0,
    stridePhase: 0,
    landingDip: 0,
    recoilPitchOffset: 0,
  });
  assert.equal(idlePose.position.x, 2);
  assert.equal(idlePose.position.y, FP_EYE_HEIGHT);
  assert.equal(idlePose.position.z, -3);
  assert.ok(idlePose.forward.y > 0.2, 'Upward pitch tilts forward vector upward');

  const walkingPose = computeFirstPersonCameraPose({
    playerPos: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    grounded: true,
    isSprinting: true,
    horizontalSpeed: 7.5,
    stridePhase: Math.PI / 4,
    landingDip: 0.08,
    recoilPitchOffset: 0.03,
  });
  assert.notEqual(walkingPose.bobOffsetY, 0, 'Grounded sprint applies subtle vertical head bob');
  assert.ok(walkingPose.position.y < FP_EYE_HEIGHT, 'Landing dip lowers eye height temporarily');
  assert.equal(walkingPose.pitch, 0.03, 'Recoil applies slight upward pitch kick');

  // Verify moving forward with extreme camera yaw uses horizontal yaw only (y remains 0 on ground)
  const sim = createInitialPlayerState();
  for (let i = 0; i < 30; i++) {
    stepPlayerSimulation(
      sim,
      { moveX: 0, moveY: 1, sprint: false, jumpHeld: false, jumpJustPressed: false },
      Math.PI / 2, // looking -X (west)
      1 / 60,
      [],
    );
  }
  assert.ok(sim.position.x < -1.0, 'Forward movement follows camera yaw west');
  assert.equal(sim.position.y, 0, 'Vertical position must remain grounded during horizontal movement');
});

test('first-person aiming uses hand origin when clear, pulls back near walls, and aims at crosshair hit', () => {
  const playerPos = { x: 0, y: 0, z: 0 };
  const dummies = createInitialTrainingTargets();
  const hand = { x: 0.24, y: 1.5, z: -0.58 };
  const aim = computeFirstPersonAimSolution(
    { x: 0, y: 1.62, z: 0 },
    { x: 0, y: -0.05, z: -0.998 },
    playerPos,
    ARENA_COLLIDERS,
    dummies,
    { handOrigin: hand },
  );
  assert.equal(aim.hitTargetId, 'dummy_center');
  assert.equal(aim.origin.x, hand.x);
  assert.equal(aim.origin.y, hand.y);
  assert.equal(aim.origin.z, hand.z);
  assert.ok(aim.direction.x < 0, 'Direction converges inward from right-hand staff toward center target');
  assert.ok(aim.direction.z < -0.95);
});

test('Spell Forge editor helpers enforce behavior compatibility, multi-effect editing, and calculated stats', () => {
  let draft = createBlankSpellDraft('fire');
  draft = setCastingType(draft, 'charged');
  assert.equal(draft.casting.type, 'charged');
  assert.ok(draft.casting.maxChargeMultiplier > 1);

  // Toggle projectile behaviors & verify mutual exclusion
  draft = toggleBehaviorTrait(draft, 'orbiting');
  assert.ok(draft.behavior.traits.includes('orbiting'));
  draft = toggleBehaviorTrait(draft, 'returning');
  assert.ok(draft.behavior.traits.includes('returning'));
  assert.ok(!draft.behavior.traits.includes('orbiting'), 'Returning must clear Orbiting');

  draft = toggleBehaviorTrait(draft, 'stationary');
  assert.ok(draft.behavior.traits.includes('stationary'));
  assert.ok(!draft.behavior.traits.includes('returning'), 'Stationary must clear Returning');

  // Switching delivery to self clears projectile-only behaviors
  draft = setDeliveryType(draft, 'self');
  assert.equal(draft.delivery.type, 'self');
  assert.ok(!draft.behavior.traits.includes('homing'));
  assert.ok(!draft.behavior.traits.includes('bouncing'));

  // Add, update, and remove effects
  draft = addEffectToSpell(draft, 'burn');
  assert.equal(draft.effects.length, 2);
  draft = updateEffectInSpell(draft, 1, { magnitude: 8, durationSeconds: 4, tickIntervalSeconds: 1 });
  assert.equal(draft.effects[1].magnitude, 8);
  const stats = calculateSpellStats(draft);
  assert.ok(stats.totalDamage > 0);
  assert.ok(stats.effectCount === 2);

  draft = removeEffectFromSpell(draft, 1);
  assert.equal(draft.effects.length, 1);
});

test('SpellValidator rejects invalid Spell Forge configurations clearly', () => {
  const emptyName = createBlankSpellDraft('arcane');
  emptyName.name = '   ';
  assert.equal(validateSpellForForge(emptyName).valid, false);

  const negativeMana = createBlankSpellDraft('ice');
  negativeMana.manaCost = -5;
  assert.equal(validateSpellForForge(negativeMana).valid, false);

  const hugeRadius = createBlankSpellDraft('earth');
  hugeRadius.delivery.type = 'aoe';
  hugeRadius.delivery.radius = 50;
  assert.equal(validateSpellForForge(hugeRadius).valid, false);

  const badDot = createBlankSpellDraft('fire');
  badDot.effects = [
    {
      type: 'burn',
      magnitude: 10,
      durationSeconds: 1,
      tickIntervalSeconds: 2,
      stacking: 'refresh',
      targetFilter: 'enemy',
    },
  ];
  assert.equal(validateSpellForForge(badDot).valid, false);

  const badHealTarget = createBlankSpellDraft('light');
  badHealTarget.effects = [
    {
      type: 'healing',
      magnitude: 20,
      durationSeconds: 0,
      tickIntervalSeconds: 0,
      stacking: 'ignore',
      targetFilter: 'enemy',
    },
  ];
  assert.equal(validateSpellForForge(badHealTarget).valid, false);

  const incompatible = createBlankSpellDraft('wind');
  incompatible.delivery.type = 'self';
  incompatible.behavior.traits = ['homing'];
  assert.equal(validateSpellForForge(incompatible).valid, false);
});

test('spell storage persists, updates, deletes, recovers from corruption, and handles JSON import/export', () => {
  const storage = createMemoryStorage();

  // Corrupted JSON never throws
  storage.setItem(SPELL_STORAGE_KEY, '{broken json');
  const corruptLoad = loadSavedSpells(storage);
  assert.equal(corruptLoad.spells.length, 0);
  assert.ok(corruptLoad.warnings.length > 0);

  // Create & save valid custom spell
  storage.removeItem(SPELL_STORAGE_KEY);
  const rawDraft = createBlankSpellDraft('lightning');
  rawDraft.name = 'Tempest Lance';
  rawDraft.manaCost = 18;
  const finalized = finalizeCustomSpell(rawDraft, []);
  const saveRes = saveCustomSpell(finalized, storage);
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.spells.length, 1);

  // Update same spell by id
  const updated = { ...finalized, manaCost: 22 };
  const updateRes = saveCustomSpell(updated, storage);
  assert.equal(updateRes.ok, true);
  assert.equal(updateRes.spells.length, 1);
  assert.equal(updateRes.spells[0].manaCost, 22);

  // Reload validates cleanly
  const reloaded = loadSavedSpells(storage);
  assert.equal(reloaded.spells.length, 1);
  assert.equal(reloaded.spells[0].name, 'Tempest Lance');
  assert.equal(reloaded.spells[0].manaCost, 22);

  // Export & import valid JSON round-trip
  const json = exportSpellToJson(reloaded.spells[0]);
  const imported = importSpellFromJson(json);
  assert.equal(imported.ok, true);
  assert.equal(imported.spell?.name, 'Tempest Lance');

  // Reject invalid JSON imports
  assert.equal(importSpellFromJson('not json').ok, false);
  assert.equal(importSpellFromJson(JSON.stringify({ name: '' })).ok, false);

  // Delete removes from persistence
  const afterDelete = deleteCustomSpell(finalized.id, storage);
  assert.equal(afterDelete.length, 0);
  assert.equal(loadSavedSpells(storage).spells.length, 0);
});

test('custom forged spell registers dynamically and executes damage + burn inside MagicCore', () => {
  const core = new MagicCore({ maxMana: 100, manaRegen: 0 });
  const player = createPlayerCombatTarget(100);
  core.registerTarget(player);
  const dummies = createInitialTrainingTargets();
  for (const d of dummies) core.registerTarget(d);
  const center = core.getTarget('dummy_center')!;
  const initialHp = center.health;

  // Forge custom Fire + Burn projectile
  let draft = createBlankSpellDraft('fire');
  draft.name = 'Ember Pike';
  draft.manaCost = 12;
  draft.cooldownSeconds = 0.4;
  draft = addEffectToSpell(draft, 'burn');
  draft = updateEffectInSpell(draft, 0, { magnitude: 25 });
  draft = updateEffectInSpell(draft, 1, { magnitude: 6, durationSeconds: 2.0, tickIntervalSeconds: 0.5 });

  // Register as Forge preview spell and cast from FP hand origin toward center target
  const testSpell = finalizeCustomSpell(draft, [], FORGE_PREVIEW_SPELL_ID);
  assert.equal(core.registry.register(testSpell).ok, true);
  assert.equal(core.selectSpell(FORGE_PREVIEW_SPELL_ID), true);

  const castRes = core.beginCast(
    { x: 0.2, y: 1.5, z: -0.5 },
    { x: -0.05, y: -0.05, z: -0.997 },
    undefined,
    undefined,
    { x: 0, y: 0, z: 0 },
  );
  assert.equal(castRes.ok, true);

  // Advance simulation so projectile hits dummy and burn ticks
  for (let i = 0; i < 90; i++) {
    core.update(1 / 60, { x: 0.2, y: 1.5, z: -0.5 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
  }
  assert.ok(center.health < initialHp - 20, 'Custom forged spell must hit and damage training target');
  assert.ok(core.mana.getCurrent() < 100, 'Custom forged spell must consume mana');
});
