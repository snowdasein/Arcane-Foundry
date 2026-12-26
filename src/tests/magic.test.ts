import assert from 'node:assert/strict';
import test from 'node:test';
import { CooldownSystem } from '../magic/CooldownSystem';
import {
  applyDamageToTarget,
  applyHealingToTarget,
  DuplicateImpactTracker,
} from '../magic/DamageSystem';
import { ELEMENT_ORDER, getElementDefinition } from '../magic/ElementSystem';
import { MagicCore } from '../magic/MagicCore';
import {
  applyStatusEffect,
  getTargetSpeedMultiplier,
  tickStatusEffects,
} from '../magic/MagicEffects';
import { ManaSystem } from '../magic/ManaSystem';
import { ProjectileSystem } from '../magic/ProjectileSystem';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { SpellRegistry } from '../magic/SpellRegistry';
import { validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition, TargetEntity } from '../magic/types';
import { computeFirstPersonAimSolution } from '../camera/CameraController';
import { ARENA_COLLIDERS } from '../world/colliders';
import { createInitialTrainingTargets, createPlayerCombatTarget } from '../world/TrainingTargets';

function makeDummy(id: string, x: number, z: number, hp = 150): TargetEntity {
  return {
    id,
    name: id,
    kind: 'dummy',
    position: { x, y: 0, z },
    homePosition: { x, y: 0, z },
    velocity: { x: 0, y: 0, z: 0 },
    radius: 0.55,
    height: 2.0,
    maxHealth: hp,
    health: hp,
    shield: 0,
    alive: true,
    statusEffects: [],
    hitFlashTimer: 0,
    lastDamageText: '',
    lastDamageIsHeal: false,
    lastDamageTimer: 0,
  };
}

test('all 9 elements define complete visual, audio, and interaction metadata', () => {
  assert.equal(ELEMENT_ORDER.length, 9);
  for (const id of ELEMENT_ORDER) {
    const def = getElementDefinition(id);
    assert.equal(def.id, id);
    assert.ok(def.displayName.length > 0);
    assert.ok(def.baseDamageMultiplier > 0);
    assert.ok(def.supportedInteractions.length > 0);
    assert.ok(def.sound.castBaseHz > 0);
    assert.ok(def.palette.uiAccent.startsWith('#'));
  }
});

test('all 8 initial spells validate and register cleanly', () => {
  const registry = new SpellRegistry(INITIAL_SPELLS);
  assert.equal(registry.list().length, 8);
  for (const spell of INITIAL_SPELLS) {
    const result = validateSpellDefinition(spell);
    assert.equal(result.valid, true, `${spell.id} failed validation: ${result.errors.join(', ')}`);
    assert.equal(registry.has(spell.id), true);
  }
});

test('SpellValidator rejects malformed spell definitions', () => {
  const badSpell = {
    ...INITIAL_SPELLS[0],
    id: '',
    manaCost: -5,
    delivery: { ...INITIAL_SPELLS[0].delivery, speed: 0 },
    effects: [],
  } as unknown as SpellDefinition;

  const res = validateSpellDefinition(badSpell);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 4);
});

test('ManaSystem handles consumption, insufficient guard, regen, and clamping', () => {
  const mana = new ManaSystem(100, 10);
  assert.equal(mana.getCurrent(), 100);
  assert.equal(mana.consume(35), true);
  assert.equal(mana.getCurrent(), 65);
  assert.equal(mana.consume(80), false);
  assert.equal(mana.getCurrent(), 65);

  mana.update(2.0);
  assert.equal(mana.getCurrent(), 85);
  mana.restore(50);
  assert.equal(mana.getCurrent(), 100);

  mana.consume(40);
  mana.reset();
  assert.equal(mana.getCurrent(), 100);
});

test('CooldownSystem blocks recasting until expired', () => {
  const cds = new CooldownSystem();
  assert.equal(cds.isReady('fireball'), true);
  cds.start('fireball', 1.2);
  assert.equal(cds.isReady('fireball'), false);
  assert.ok(cds.getFraction('fireball') > 0.99);

  cds.update(0.6);
  assert.equal(cds.isReady('fireball'), false);
  assert.ok(Math.abs(cds.getRemaining('fireball') - 0.6) < 1e-4);

  cds.update(0.7);
  assert.equal(cds.isReady('fireball'), true);
  assert.equal(cds.getRemaining('fireball'), 0);
});

test('DamageSystem honors shield absorption, healing clamp, and duplicate-impact guard', () => {
  const target = makeDummy('t1', 0, -4, 100);
  target.shield = 20;
  const dmg = applyDamageToTarget(target, 35, 'fire', 1, 'player');
  assert.equal(target.shield, 0);
  assert.equal(target.health, 85);
  assert.equal(dmg.finalAmount, 15);

  const heal = applyHealingToTarget(target, 50, 'light', 2, 'player');
  assert.equal(target.health, 100);
  assert.equal(heal.finalAmount, 15);

  const tracker = new DuplicateImpactTracker(10);
  assert.equal(tracker.markHit(7, 't1'), true);
  assert.equal(tracker.markHit(7, 't1'), false);
  assert.equal(tracker.markHit(8, 't1'), true);
});

test('MagicEffects applies burn ticks, freeze/slow multipliers, and expiration', () => {
  const dummy = makeDummy('d1', 0, -4, 100);
  applyStatusEffect(
    dummy,
    { type: 'burn', magnitude: 5, durationSeconds: 2.0, tickIntervalSeconds: 0.5, stacking: 'refresh', targetFilter: 'enemy' },
    'fire',
    'player',
    1,
    1,
  );
  let ticks = 0;
  tickStatusEffects(dummy, 0.55, () => {
    ticks++;
  });
  assert.equal(ticks, 1);

  applyStatusEffect(
    dummy,
    { type: 'slow', magnitude: 0.4, durationSeconds: 1.5, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' },
    'earth',
    'player',
    2,
    1,
  );
  assert.ok(Math.abs(getTargetSpeedMultiplier(dummy) - 0.6) < 1e-4);

  applyStatusEffect(
    dummy,
    { type: 'freeze', magnitude: 1, durationSeconds: 1.0, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'enemy' },
    'ice',
    'player',
    3,
    1,
  );
  assert.equal(getTargetSpeedMultiplier(dummy), 0);

  tickStatusEffects(dummy, 2.5, () => {});
  assert.equal(dummy.statusEffects.length, 0);
  assert.equal(getTargetSpeedMultiplier(dummy), 1);
});

test('ProjectileSystem supports homing, piercing, bouncing, and lifetime expiry', () => {
  const sys = new ProjectileSystem(16);
  const d1 = makeDummy('a', 0.4, -3.0);
  const d2 = makeDummy('b', 0.4, -5.5);

  const arcane = INITIAL_SPELLS.find((s) => s.id === 'arcane_orb')!;
  sys.spawn(arcane, 10, 'player', { x: 0, y: 1.35, z: 0 }, { x: 0, y: 0, z: -1 }, 1);

  const hits: string[] = [];
  for (let i = 0; i < 65; i++) {
    sys.update(1 / 60, [d1, d2], [], { x: 0, y: 1.35, z: 0 }, (ev) => {
      if (ev.directTarget) hits.push(ev.directTarget.id);
    });
  }
  assert.ok(hits.includes('a'), 'Expected piercing arcane orb to hit first dummy');
  assert.ok(hits.includes('b'), 'Expected piercing arcane orb to pierce and hit second dummy');
  assert.equal(hits.filter((h) => h === 'a').length, 1, 'Duplicate impact must be prevented');

  // Test bouncing spell
  const bounceSpell: SpellDefinition = {
    ...INITIAL_SPELLS[1],
    id: 'bounce_test',
    delivery: { ...INITIAL_SPELLS[1].delivery, speed: 6, lifetimeSeconds: 1.0 },
    behavior: { ...INITIAL_SPELLS[1].behavior, traits: ['bouncing'], useGravity: true, gravityScale: 1, maxBounces: 2, bounceDamping: 0.8 },
  };
  sys.clear();
  sys.spawn(bounceSpell, 11, 'player', { x: 0, y: 0.4, z: 0 }, { x: 0, y: -1, z: 0 }, 1);
  let bounced = false;
  for (let i = 0; i < 30; i++) {
    sys.update(1 / 60, [], [], { x: 0, y: 1.35, z: 0 }, () => {});
    const active = sys.getActiveProjectiles();
    if (active.length > 0 && active[0].bouncesRemaining < 2) {
      bounced = true;
      break;
    }
  }
  assert.equal(bounced, true, 'Expected bouncing projectile to bounce off ground plane');

  // Expire cleanly
  for (let i = 0; i < 120; i++) {
    sys.update(1 / 60, [], [], { x: 0, y: 1.35, z: 0 }, () => {});
  }
  assert.equal(sys.getActiveProjectiles().length, 0);
});

test('MagicCore executes full lifecycle for all 8 initial spells and resets cleanly', () => {
  const core = new MagicCore({ maxMana: 100, manaRegen: 20 });
  const player = createPlayerCombatTarget(100);
  player.health = 60;
  core.registerTarget(player);
  const dummies = createInitialTrainingTargets();
  dummies.forEach((d) => core.registerTarget(d));

  const origin = { x: 0, y: 1.38, z: 1.8 };
  const forward = { x: 0, y: 0, z: -1 };
  const centerDummy = core.getTarget('dummy_center')!;

  const stepFor = (sec: number) => {
    const frames = Math.ceil(sec * 60);
    for (let i = 0; i < frames; i++) {
      core.update(1 / 60, origin, forward);
    }
  };

  // 1. Fireball (explosive + burn + knockback)
  assert.equal(core.selectSpell('fireball'), true);
  assert.equal(core.beginCast(origin, forward).ok, true);
  assert.equal(core.beginCast(origin, forward).reason, 'cooldown');
  stepFor(0.8);
  assert.ok(centerDummy.health < centerDummy.maxHealth, 'Fireball should damage Construct A');
  assert.ok(centerDummy.position.z < centerDummy.homePosition.z, 'Fireball should knock Construct A back');

  // 2. Ice Shard (freeze)
  core.resetAll();
  core.selectSpell('ice_shard');
  assert.equal(core.beginCast(origin, forward).ok, true);
  stepFor(0.5);
  assert.ok(centerDummy.statusEffects.some((f) => f.type === 'freeze'));

  // 3. Lightning Bolt (instant beam + stun)
  core.resetAll();
  core.selectSpell('lightning_bolt');
  assert.equal(core.beginCast(origin, forward).ok, true);
  assert.ok(centerDummy.health < centerDummy.maxHealth);
  assert.ok(centerDummy.statusEffects.some((f) => f.type === 'stun'));

  // 4. Earth Spike (targeted AoE + slow)
  core.resetAll();
  core.selectSpell('earth_spike');
  assert.equal(core.beginCast(origin, forward).ok, true);
  assert.ok(centerDummy.health < centerDummy.maxHealth);
  assert.ok(centerDummy.statusEffects.some((f) => f.type === 'slow'));

  // 5. Wind Blast (self-centered AoE knockback)
  core.resetAll();
  centerDummy.position.z = -1.2; // Bring inside 4.8m Wind Blast radius
  core.selectSpell('wind_blast');
  assert.equal(core.beginCast(origin, forward).ok, true);
  stepFor(0.35);
  assert.ok(centerDummy.position.z < -1.2, 'Wind Blast should push dummy backward');

  // 6. Arcane Orb (charged release + homing + DoT)
  core.resetAll();
  core.selectSpell('arcane_orb');
  assert.equal(core.beginCast(origin, forward).ok, true);
  stepFor(0.85);
  assert.equal(core.endCast(origin, forward).ok, true);
  stepFor(1.1);
  assert.ok(centerDummy.health < centerDummy.maxHealth);
  assert.ok(centerDummy.statusEffects.some((f) => f.type === 'dot'));

  // 7. Healing Pulse (self heal + shield)
  core.resetAll();
  player.health = 55;
  core.selectSpell('healing_pulse');
  assert.equal(core.beginCast(origin, forward).ok, true);
  assert.ok(player.health > 55, 'Healing Pulse should restore player HP');
  assert.ok(player.shield > 0, 'Healing Pulse should grant shield');

  // 8. Magic Beam (channeling continuous damage + mana drain)
  core.resetAll();
  core.selectSpell('magic_beam');
  const manaBefore = core.mana.getCurrent();
  assert.equal(core.beginCast(origin, forward).ok, true);
  stepFor(0.65);
  assert.ok(core.mana.getCurrent() < manaBefore - 12, 'Channeling beam should drain mana continuously');
  assert.ok(centerDummy.health < centerDummy.maxHealth);
  assert.equal(core.endCast(origin, forward).ok, true);

  // Reset targets restores everything
  core.resetTargets();
  assert.equal(centerDummy.health, centerDummy.maxHealth);
  assert.equal(centerDummy.statusEffects.length, 0);
  assert.equal(centerDummy.position.z, centerDummy.homePosition.z);
});

test('computeFirstPersonAimSolution tracks yaw, vertical pitch, targets, walls, and never fires backward', () => {
  const playerPos = { x: 0, y: 0, z: 0 };
  const dummies = createInitialTrainingTargets();

  // Straight ahead along -Z from eye height hits Construct A (0, 0, -4.4)
  const forwardAim = computeFirstPersonAimSolution(
    { x: 0, y: 1.62, z: 0 },
    { x: 0, y: -0.1, z: -0.995 },
    playerPos,
    ARENA_COLLIDERS,
    dummies,
  );
  assert.equal(forwardAim.hitTargetId, 'dummy_center');
  assert.ok(forwardAim.direction.z < -0.9, 'Forward aim should travel along -Z');
  assert.ok(Math.abs(forwardAim.groundTargetPoint.z - -4.4) < 0.8);

  // Rotating camera yaw left toward Construct B (-3.7, 0, -2.4) aims west toward B
  const dirToB = { x: -3.7, y: -0.12, z: -2.4 };
  const westAim = computeFirstPersonAimSolution(
    { x: 0, y: 1.62, z: 0 },
    dirToB,
    playerPos,
    ARENA_COLLIDERS,
    dummies,
  );
  assert.ok(westAim.direction.x < -0.5, 'West yaw should direct spell left toward Construct B');
  assert.ok(westAim.origin.x < 0, 'Cast origin should lead in front of eye along camera yaw');

  // Higher camera pitch (looking near horizon) aims higher & projects groundTarget further than steep pitch
  const shallowPitch = computeFirstPersonAimSolution(
    { x: 0, y: 1.62, z: 0 },
    { x: 0, y: -0.1, z: -0.995 },
    playerPos,
    [],
    [],
    { targetedRange: 12 },
  );
  const steepPitch = computeFirstPersonAimSolution(
    { x: 0, y: 1.62, z: 0 },
    { x: 0, y: -0.68, z: -0.73 },
    playerPos,
    [],
    [],
    { targetedRange: 12 },
  );
  assert.ok(
    shallowPitch.direction.y > steepPitch.direction.y,
    'Vertical camera pitch must tilt projectile/beam direction vertically',
  );
  assert.ok(
    Math.abs(shallowPitch.groundTargetPoint.z) > Math.abs(steepPitch.groundTargetPoint.z),
    'Steeper downward pitch must pull targeted ground point closer',
  );

  // Forward dot guard ensures direction never fires backward behind the camera
  assert.ok(
    forwardAim.direction.x * 0 + forwardAim.direction.y * -0.1 + forwardAim.direction.z * -0.995 > 0.35,
  );

  // Wall-hugging safe origin pullback avoids spawning inside a tall pillar/plinth collider
  const plinth = ARENA_COLLIDERS.find((c) => c.kind === 'box' && c.maxY > 2.5)!;
  if (plinth.kind !== 'box') throw new Error('Expected box collider');
  const frontZ = plinth.centerZ + plinth.halfDepth;
  const huggingPlayer = { x: plinth.centerX, y: 0, z: frontZ + 0.35 };
  const wallAim = computeFirstPersonAimSolution(
    { x: plinth.centerX, y: 1.62, z: frontZ + 0.35 },
    { x: 0, y: 0, z: -1 },
    huggingPlayer,
    ARENA_COLLIDERS,
    [],
    {
      handOrigin: { x: plinth.centerX, y: 1.5, z: frontZ - 0.15 },
    },
  );
  assert.ok(
    wallAim.origin.z > frontZ,
    'Cast origin must pull back safely when hand clips inside a tall stone plinth',
  );
});

test('MagicCore enforces body-centered self/AoE, safe spell switching, mana depletion, and clean resetAll', () => {
  const core = new MagicCore({ maxMana: 100, manaRegen: 0 });
  const player = createPlayerCombatTarget(100);
  player.health = 50;
  core.registerTarget(player);
  const dummy = makeDummy('dummy_center', 0, -4.4, 200);
  core.registerTarget(dummy);

  const castOrigin = { x: 0.62, y: 1.38, z: -0.62 };
  const bodyCenter = { x: 0, y: 0, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };

  // Healing Pulse centers on bodyCenter, not forward-offset castOrigin
  core.selectSpell('healing_pulse');
  assert.equal(core.beginCast(castOrigin, dir, undefined, undefined, bodyCenter).ok, true);
  const activeAreas = core.runtime.getActiveAreas();
  assert.equal(activeAreas.length, 1);
  assert.equal(activeAreas[0].center.x, 0);
  assert.equal(activeAreas[0].center.z, 0);

  // Pitch fallback for Earth Spike when no explicit targetPoint is passed
  core.resetAll();
  core.selectSpell('earth_spike');
  const steepDir = { x: 0, y: -0.5, z: -0.866 };
  assert.equal(core.beginCast({ x: 0, y: 1.38, z: 0 }, steepDir, undefined, undefined, bodyCenter).ok, true);
  const spikeArea = core.runtime.getActiveAreas()[0];
  assert.ok(spikeArea.center.z > -3.5 && spikeArea.center.z < -1.2, 'Downward pitch should target nearer ground');

  // Switching away mid-charge cancels cleanly with no projectile spawned and no cooldown/mana spent
  core.resetAll();
  core.selectSpell('arcane_orb');
  const manaPreCharge = core.mana.getCurrent();
  assert.equal(core.beginCast(castOrigin, dir, undefined, undefined, bodyCenter).ok, true);
  core.update(0.4, castOrigin, dir, bodyCenter);
  assert.equal(core.casting.isCharging(), true);
  assert.equal(core.selectSpell('fireball'), true);
  assert.equal(core.casting.isBusy(), false);
  assert.equal(core.projectiles.getActiveProjectiles().length, 0);
  assert.equal(core.mana.getCurrent(), manaPreCharge);

  // Switching away mid-channel removes persistent beam and applies partial cooldown
  core.resetAll();
  core.selectSpell('magic_beam');
  assert.equal(core.beginCast({ x: 0, y: 1.38, z: 0 }, dir, undefined, undefined, bodyCenter).ok, true);
  assert.equal(core.runtime.getActiveBeams().length, 1);
  assert.equal(core.selectSpell('ice_shard'), true);
  assert.equal(core.runtime.getActiveBeams().length, 0, 'Orphaned beam must be removed on spell switch');
  assert.ok(core.cooldowns.getRemaining('magic_beam') > 0, 'Partial cooldown must prevent bypass');

  // Mana depletion stops channeled Magic Beam immediately and never drops mana below zero
  core.resetAll();
  core.mana.consume(86); // Leave 14 mana (10 upfront + 4 for channeling)
  core.selectSpell('magic_beam');
  assert.equal(core.beginCast({ x: 0, y: 1.38, z: 0 }, dir, undefined, undefined, bodyCenter).ok, true);
  for (let i = 0; i < 60; i++) {
    core.update(1 / 60, { x: 0, y: 1.38, z: 0 }, dir, bodyCenter);
  }
  assert.ok(core.mana.getCurrent() >= 0, 'Mana must never become negative');
  assert.equal(core.casting.isChanneling(), false, 'Channeling must stop when mana is depleted');
  assert.equal(core.runtime.getActiveBeams().length, 0, 'Depleted channel must leave no active beam');
  const hpAfterDepletion = dummy.health;
  for (let i = 0; i < 30; i++) {
    core.update(1 / 60, { x: 0, y: 1.38, z: 0 }, dir, bodyCenter);
  }
  assert.equal(dummy.health, hpAfterDepletion, 'No extra damage ticks may fire after mana depletion');

  // Fireball explosion does not double-hit the same target
  core.resetAll();
  let fireballDamageEvents = 0;
  const unsub = core.onEvent((ev) => {
    if (ev.kind === 'damage' && !ev.data.isPeriodic && ev.data.targetId === 'dummy_center') {
      fireballDamageEvents++;
    }
  });
  core.selectSpell('fireball');
  assert.equal(core.beginCast({ x: 0, y: 1.38, z: 0 }, dir, undefined, undefined, bodyCenter).ok, true);
  for (let i = 0; i < 45; i++) {
    core.update(1 / 60, { x: 0, y: 1.38, z: 0 }, dir, bodyCenter);
  }
  unsub();
  assert.equal(fireballDamageEvents, 1, 'Fireball must deal direct/splash damage once per target');

  // resetAll clears everything cleanly
  core.resetAll();
  assert.equal(core.projectiles.getActiveProjectiles().length, 0);
  assert.equal(core.runtime.getActiveBeams().length, 0);
  assert.equal(core.runtime.getActiveAreas().length, 0);
  assert.equal(core.mana.getCurrent(), 100);
  assert.equal(core.cooldowns.isReady('fireball'), true);
});

