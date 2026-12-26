import assert from 'node:assert/strict';
import test from 'node:test';
import { PlayerDamageSystem } from '../combat';
import { ALL_COMBAT_ELEMENTS } from '../combat/DamageTypes';
import { PlayerHealthSystem } from '../combat/PlayerHealthSystem';
import { RespawnSystem } from '../combat/RespawnSystem';
import { ShieldSystem } from '../combat/ShieldSystem';
import {
  DEFAULT_ENCOUNTER,
  ENEMY_ARCHETYPES,
  ENEMY_ARCHETYPE_ORDER,
  EnemyEntity,
  EnemyLootSystem,
  EnemySpawnSystem,
  EnemyStateMachine,
  hasClearLineOfSight,
} from '../enemies';
import { MagicCore } from '../magic/MagicCore';
import { applyStatusEffect } from '../magic/MagicEffects';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { SpellFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { ARENA_COLLIDERS, type ArenaCollider } from '../world/colliders';
import { createPlayerCombatTarget } from '../world/TrainingTargets';

function makePlayerView(x = 0, z = 0, alive = true, vx = 0, vz = 0) {
  return {
    position: { x, y: 0, z },
    velocity: { x: vx, y: 0, z: vz },
    alive,
    radius: 0.45,
    height: 1.85,
  };
}

function stepSim(
  spawns: EnemySpawnSystem,
  seconds: number,
  playerCombat: PlayerDamageSystem,
  playerTarget: ReturnType<typeof createPlayerCombatTarget>,
  playerView: ReturnType<typeof makePlayerView>,
  colliders: readonly ArenaCollider[] = [],
  magicCore?: MagicCore,
): void {
  const dt = 1 / 60;
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) {
    playerCombat.update(dt);
    spawns.update(dt, playerView, playerCombat, playerTarget, colliders, magicCore);
  }
}

test('Stage 0: living player normal respawn is blocked unless force=true', () => {
  const combat = new PlayerDamageSystem();
  combat.applyDamage({ rawAmount: 30, element: 'physical', category: 'direct', sourceId: 'e1' });
  const hpBefore = combat.health.getCurrent();
  assert.ok(hpBefore < combat.health.getMax());

  let restored = false;
  const normal = combat.respawnPlayer(() => {
    restored = true;
  });
  assert.equal(normal, false);
  assert.equal(restored, false);
  assert.equal(combat.health.getCurrent(), hpBefore);

  const forced = combat.respawnPlayer(
    () => {
      restored = true;
    },
    undefined,
    { force: true },
  );
  assert.equal(forced, true);
  assert.equal(restored, true);
  assert.equal(combat.health.getCurrent(), combat.health.getMax());
});

test('Stage 0: numeric configs sanitize NaN and Infinity safely', () => {
  const hp = new PlayerHealthSystem({
    maxHealth: Number.NaN,
    regenPerSecond: Number.POSITIVE_INFINITY,
    regenDelaySeconds: Number.NaN,
    lowHealthThresholdFraction: Number.POSITIVE_INFINITY,
  });
  assert.ok(Number.isFinite(hp.getMax()) && hp.getMax() > 0);
  assert.ok(Number.isFinite(hp.getCurrent()) && hp.getCurrent() === hp.getMax());

  const shield = new ShieldSystem(Number.NaN);
  assert.ok(Number.isFinite(shield.getTotal()));
  shield.grant({ amount: 25, durationSeconds: 5, sourceId: 't' });
  assert.equal(shield.getTotal(), 25);

  const respawn = new RespawnSystem({
    position: { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: Number.NEGATIVE_INFINITY },
    yaw: Number.NaN,
  });
  const pt = respawn.getSpawn();
  assert.ok(Number.isFinite(pt.position.x));
  assert.ok(Number.isFinite(pt.position.y));
  assert.ok(Number.isFinite(pt.position.z));
  assert.ok(Number.isFinite(pt.yaw));
});

test('Stage 0: periodic burn DoT through MagicCore routes into PlayerDamageSystem and respects resistance', () => {
  const combat = new PlayerDamageSystem({
    health: { maxHealth: 100, regenPerSecond: 0, regenDelaySeconds: 10, lowHealthThresholdFraction: 0.25 },
    initialDefensePreset: 'fire_ward',
  });
  const core = new MagicCore({ maxMana: 100, manaRegen: 0, colliders: [] });
  const playerTarget = createPlayerCombatTarget(100);
  core.registerTarget(playerTarget);
  core.setPlayerCombatAdapter({
    onDamage: (amount, element, sourceId, isPeriodic) => {
      const outcome = combat.applyDamage({
        rawAmount: amount,
        element,
        category: isPeriodic ? 'dot' : 'direct',
        sourceId,
      });
      return outcome.healthLost + outcome.shieldAbsorbed;
    },
    onHeal: (amount, _el, src) => combat.applyHeal(amount, src),
    onShield: (amount, element, dur, src) =>
      combat.grantShield({ amount, durationSeconds: dur, sourceId: src, element }),
    syncTarget: (target) => combat.syncToTargetEntity(target),
  });

  // Apply periodic burn effect
  applyStatusEffect(
    playerTarget,
    {
      type: 'burn',
      magnitude: 10,
      durationSeconds: 2.2,
      tickIntervalSeconds: 0.5,
      stacking: 'refresh',
      targetFilter: 'any',
    },
    'fire',
    'enemy_arcanist',
    1,
    1,
  );

  for (let i = 0; i < 90; i++) {
    combat.update(1 / 60);
    core.update(1 / 60, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 });
  }

  const lost = 100 - combat.health.getCurrent();
  assert.ok(lost > 0, 'Periodic burn must damage player via PlayerDamageSystem');
  assert.ok(lost < 20, `Fire ward resistance should mitigate periodic burn (lost=${lost})`);
});

test('Enemy initialization: all three archetypes instantiate with valid synchronized TargetEntity', () => {
  for (const id of ENEMY_ARCHETYPE_ORDER) {
    const cfg = ENEMY_ARCHETYPES[id];
    const enemy = new EnemyEntity(`test_${id}`, cfg, { x: 1, y: 0, z: -4 }, 0);
    assert.equal(enemy.isAlive(), true);
    assert.equal(enemy.target.kind, 'monster');
    assert.equal(enemy.target.maxHealth, cfg.maxHealth);
    assert.equal(enemy.target.health, cfg.maxHealth);
    assert.ok(cfg.attacks.length >= 1);
  }
});

test('Enemy FSM enforces deterministic valid and blocked transitions', () => {
  const fsm = new EnemyStateMachine('patrol');
  assert.equal(fsm.canMove(), true);
  assert.equal(fsm.transition('chase'), true);
  assert.equal(fsm.transition('attack'), true);

  // Crowd control blocks attack/cast/move
  assert.equal(fsm.transition('stunned'), true);
  assert.equal(fsm.canMove(), false);
  assert.equal(fsm.canStartAttackOrCast(), false);
  assert.equal(fsm.transition('cast'), false);
  assert.equal(fsm.transition('attack'), false);

  assert.equal(fsm.transition('frozen'), true);
  assert.equal(fsm.canMove(), false);
  assert.equal(fsm.transition('chase'), true);
  assert.equal(fsm.transition('returning'), true);
  assert.equal(fsm.transition('chase'), true, 'returning enemy can re-engage chase');

  // Dead is strictly terminal
  assert.equal(fsm.transition('dead'), true);
  assert.equal(fsm.isDead(), true);
  assert.equal(fsm.canMove(), false);
  assert.equal(fsm.transition('chase'), false);
  assert.equal(fsm.transition('idle'), false);
  assert.equal(fsm.transition('attack'), false);
});

test('Enemy perception respects range, FOV cone, wall LOS, and memory decay', () => {
  const tallWall: ArenaCollider[] = [
    {
      id: 'wall_test',
      kind: 'box',
      centerX: 0,
      centerZ: -3,
      halfWidth: 2,
      halfDepth: 0.4,
      maxY: 3.0,
    },
  ];
  assert.equal(hasClearLineOfSight(0, 1.5, -6, 0, 1.5, 0, tallWall), false);
  assert.equal(hasClearLineOfSight(4, 1.5, -6, 4, 1.5, 0, tallWall), true);

  // Low pedestal (<1.3m) must not block sightlines
  const lowPlinth: ArenaCollider[] = [
    {
      id: 'plinth_test',
      kind: 'box',
      centerX: 0,
      centerZ: -3,
      halfWidth: 1,
      halfDepth: 1,
      maxY: 0.8,
    },
  ];
  assert.equal(hasClearLineOfSight(0, 1.5, -6, 0, 1.5, 0, lowPlinth), true);

  // Enemy facing away (-Z) cannot see player behind it at medium distance
  const stalker = new EnemyEntity('s1', ENEMY_ARCHETYPES.arcane_stalker, { x: 0, y: 0, z: -6 }, Math.PI);
  stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 0), []);
  assert.equal(stalker.perception.isTargetDetected(), false);

  // Rotate to face player (+Z yaw = 0) -> detects target
  stalker.yawRef.value = 0;
  stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 0), []);
  assert.equal(stalker.perception.isTargetDetected(), true);
  assert.equal(stalker.perception.hasLineOfSight(), true);

  // Hide behind tall wall inside range -> retains briefly via memory, then forgets
  stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 0), tallWall);
  assert.equal(stalker.perception.hasLineOfSight(), false);
  assert.equal(stalker.perception.isTargetDetected(), true, 'Memory keeps occluded target briefly');
  for (let i = 0; i < 30; i++) {
    stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 0), tallWall);
  }
  assert.equal(stalker.perception.isTargetDetected(), false, 'Memory expires after memoryDurationSeconds');

  // Re-acquire then move far past loseTargetRadius * 1.15 -> drops immediately
  stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 0), []);
  assert.equal(stalker.perception.isTargetDetected(), true);
  stalker.perception.update(0.2, stalker.position, stalker.getYaw(), makePlayerView(0, 40), []);
  assert.equal(stalker.perception.isTargetDetected(), false);
});

test('Enemy movement: Stalker chases, Arcanist retreats when too close, collides cleanly with arena walls', () => {
  const spawns = new EnemySpawnSystem();
  const combat = new PlayerDamageSystem();
  const pTarget = createPlayerCombatTarget(100);

  const stalker = spawns.spawnEnemy('arcane_stalker', undefined, { x: 0, y: 0, z: -8 }, 0)!;
  const startZ = stalker.position.z;
  stepSim(spawns, 0.9, combat, pTarget, makePlayerView(0, 0), ARENA_COLLIDERS);
  assert.ok(stalker.position.z > startZ + 1.0, 'Stalker should close distance toward player');

  spawns.reset();
  const arcanist = spawns.spawnEnemy('elemental_arcanist', undefined, { x: 0, y: 0, z: -2.2 }, 0)!;
  arcanist.perception.notifyThreat({ x: 0, y: 0, z: 0 });
  const aStartZ = arcanist.position.z;
  stepSim(spawns, 0.7, combat, pTarget, makePlayerView(0, 0), []);
  assert.ok(arcanist.position.z < aStartZ - 0.3, 'Arcanist should evade/retreat when player is too close');
});

test('Enemy attacks: Stalker melee 5-phase lifecycle damages player; stun interrupts active attack', () => {
  const spawns = new EnemySpawnSystem();
  const combat = new PlayerDamageSystem({
    health: { maxHealth: 100, regenPerSecond: 0, regenDelaySeconds: 10, lowHealthThresholdFraction: 0.25 },
    initialDefensePreset: 'balanced',
  });
  const pTarget = createPlayerCombatTarget(100);
  const stalker = spawns.spawnEnemy('arcane_stalker', undefined, { x: 0, y: 0, z: -1.8 }, 0)!;
  stalker.perception.notifyThreat({ x: 0, y: 0, z: 0 });

  let sawPrep = false;
  let sawTelegraph = false;
  let sawActive = false;
  let sawRecovery = false;
  const playerView = makePlayerView(0, 0);

  for (let i = 0; i < 150; i++) {
    spawns.update(1 / 60, playerView, combat, pTarget, [], undefined);
    const phase = stalker.attacks.getPhase();
    if (phase === 'preparation') sawPrep = true;
    if (phase === 'telegraph') sawTelegraph = true;
    if (phase === 'active') sawActive = true;
    if (phase === 'recovery') sawRecovery = true;
  }

  assert.equal(sawPrep, true);
  assert.equal(sawTelegraph, true);
  assert.equal(sawActive, true);
  assert.equal(sawRecovery, true);
  assert.ok(combat.health.getCurrent() < 100, 'Stalker melee slash must damage player');

  // Interrupt an active attack with stun
  spawns.reset();
  const s2 = spawns.spawnEnemy('arcane_stalker', undefined, { x: 0, y: 0, z: -1.8 }, 0)!;
  s2.perception.notifyThreat({ x: 0, y: 0, z: 0 });
  stepSim(spawns, 0.35, combat, pTarget, playerView, []);
  assert.ok(s2.attacks.isBusy());
  s2.onStatusApplied('stun', 'lightning');
  assert.equal(s2.fsm.getState(), 'stunned');
  assert.equal(s2.attacks.isBusy(), false, 'Stun must interrupt active attack');
});

test('Enemy attacks: Elemental Arcanist fires ranged projectile that reaches PlayerDamageSystem', () => {
  const spawns = new EnemySpawnSystem();
  const combat = new PlayerDamageSystem({
    health: { maxHealth: 100, regenPerSecond: 0, regenDelaySeconds: 10, lowHealthThresholdFraction: 0.25 },
    initialDefensePreset: 'balanced',
  });
  const pTarget = createPlayerCombatTarget(100);
  const arcanist = spawns.spawnEnemy('elemental_arcanist', undefined, { x: 0, y: 0, z: -7.5 }, 0)!;
  arcanist.perception.notifyThreat({ x: 0, y: 0, z: 0 });

  let sawProjectile = false;
  const playerView = makePlayerView(0, 0);
  for (let i = 0; i < 180; i++) {
    spawns.update(1 / 60, playerView, combat, pTarget, [], undefined);
    if (spawns.getProjectiles().some((p) => p.active)) {
      sawProjectile = true;
    }
  }
  assert.equal(sawProjectile, true, 'Arcanist should spawn a pooled projectile');
  assert.ok(combat.health.getCurrent() < 100, 'Arcanist projectile must hit and damage player');
});

test('Elemental resistances/vulnerabilities work across all 9 elements via shared DamageCalculator', () => {
  const stalker = new EnemyEntity('s_res', ENEMY_ARCHETYPES.arcane_stalker, { x: 0, y: 0, z: -4 });
  const warden = new EnemyEntity('w_res', ENEMY_ARCHETYPES.void_warden, { x: 2, y: 0, z: -4 });

  // Every combat element produces finite non-negative damage
  for (const el of ALL_COMBAT_ELEMENTS) {
    const tmp = new EnemyEntity(`tmp_${el}`, ENEMY_ARCHETYPES.arcane_stalker, { x: 0, y: 0, z: -4 });
    const res = tmp.applyDamage({ rawAmount: 20, element: el, category: 'direct', sourceId: 'p' });
    assert.ok(res.applied && Number.isFinite(res.finalAmount) && res.finalAmount > 0);
  }

  const darkHit = stalker.applyDamage({ rawAmount: 30, element: 'darkness', category: 'direct', sourceId: 'p' });
  const lightHit = stalker.applyDamage({ rawAmount: 30, element: 'light', category: 'direct', sourceId: 'p' });
  assert.equal(darkHit.wasResisted, true);
  assert.equal(lightHit.wasVulnerable, true);
  assert.ok(lightHit.finalAmount > darkHit.finalAmount);

  // Void Warden resists darkness strongly and is vulnerable to light
  const wDark = warden.applyDamage({ rawAmount: 30, element: 'darkness', category: 'direct', sourceId: 'p' });
  const wLight = warden.applyDamage({ rawAmount: 30, element: 'light', category: 'direct', sourceId: 'p' });
  assert.ok(wLight.finalAmount > wDark.finalAmount);
});

test('Void Warden activates shield ability in combat and absorbs incoming damage', () => {
  const spawns = new EnemySpawnSystem();
  const combat = new PlayerDamageSystem();
  const pTarget = createPlayerCombatTarget(100);
  const warden = spawns.spawnEnemy('void_warden', undefined, { x: 0, y: 0, z: -3.2 }, 0)!;

  // Lower HP slightly below 92% threshold to trigger Void Ward on engagement
  warden.applyDamage({ rawAmount: 30, element: 'light', category: 'direct', sourceId: 'p' }, { x: 0, y: 0, z: 0 });
  stepSim(spawns, 0.3, combat, pTarget, makePlayerView(0, 0), []);
  assert.ok(warden.damage.shields.getTotal() > 0, 'Void Warden must activate its Void Ward shield');

  const hpBefore = warden.health.getCurrent();
  const shdBefore = warden.damage.shields.getTotal();
  const hit = warden.applyDamage({ rawAmount: 20, element: 'physical', category: 'direct', sourceId: 'p' });
  assert.ok(hit.shieldAbsorbed > 0);
  assert.ok(warden.damage.shields.getTotal() < shdBefore);
  assert.equal(warden.health.getCurrent(), hpBefore, 'Shield must absorb hit before health loss');
});

test('Death, single-entry rewards, corpse cleanup, spawn limits, and encounter reset work cleanly', () => {
  const loot = new EnemyLootSystem();
  const reward = {
    enemyId: 'e1',
    archetypeId: 'arcane_stalker' as const,
    enemyName: 'Arcane Stalker',
    points: 120,
    position: { x: 0, y: 0, z: 0 },
    timestampMs: 1,
  };
  assert.equal(loot.registerDefeat(reward), true);
  assert.equal(loot.registerDefeat(reward), false, 'Duplicate defeat must not double-grant rewards');
  assert.equal(loot.getTotalScore(), 120);

  const spawns = new EnemySpawnSystem({ maxActiveEnemies: 2 });
  const combat = new PlayerDamageSystem();
  const pTarget = createPlayerCombatTarget(100);
  const core = new MagicCore({ maxMana: 100, manaRegen: 0, colliders: [] });

  assert.ok(spawns.spawnEnemy('arcane_stalker', core));
  assert.ok(spawns.spawnEnemy('elemental_arcanist', core));
  assert.equal(spawns.spawnEnemy('void_warden', core), null, 'Quality spawn cap must block excess enemies');

  // Encounter lifecycle with reset -> zero duplicate enemies
  spawns.setMaxActiveEnemies(6);
  let clearedCount = 0;
  spawns.onEvent((ev) => {
    if (ev.type === 'encounter_cleared') clearedCount++;
  });
  spawns.startEncounter(DEFAULT_ENCOUNTER, core);
  stepSim(spawns, 1.5, combat, pTarget, makePlayerView(0, 0), [], core);
  assert.equal(spawns.registry.aliveCount(), 3);

  // Defeat all enemies & verify corpse cleanup + single encounter_cleared event
  for (const en of spawns.registry.list()) {
    en.applyDamage({ rawAmount: 9999, element: 'light', category: 'direct', sourceId: 'p', ignoreShield: true });
  }
  stepSim(spawns, 2.0, combat, pTarget, makePlayerView(0, 0), [], core);
  assert.equal(spawns.registry.count(), 0, 'Defeated corpses should be removed after death window');
  assert.equal(spawns.loot.getDefeatedCount(), 3);
  assert.equal(clearedCount, 1);

  spawns.reset(core);
  assert.equal(spawns.registry.count(), 0);
  assert.equal(spawns.loot.getDefeatedCount(), 0);
});

test('MagicCore + Phase 5 Spell Fusion hit live EnemyEntity through TargetDamageAdapter', () => {
  const core = new MagicCore({ maxMana: 200, manaRegen: 0, colliders: [] });
  const spawns = new EnemySpawnSystem();
  const enemy = spawns.spawnEnemy('arcane_stalker', core, { x: 0, y: 0, z: -4.5 }, 0)!;

  core.setTargetDamageAdapter({
    onDamage: (targetId, amount, element, sourceId, _isPeriodic, category) => {
      const en = spawns.registry.get(targetId);
      if (!en) return { handled: false, finalAmount: 0 };
      const res = en.applyDamage({ rawAmount: amount, element, category, sourceId }, { x: 0, y: 0, z: 0 });
      return { handled: true, finalAmount: res.finalAmount };
    },
    onStatusApplied: (targetId, statusType, element) => {
      spawns.registry.get(targetId)?.onStatusApplied(statusType, element);
    },
  });

  // 1) Cast initial Fireball directly toward enemy
  const hp0 = enemy.health.getCurrent();
  core.selectSpell(INITIAL_SPELLS[0].id);
  const cast1 = core.beginCast({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.equal(cast1.ok, true);
  for (let i = 0; i < 60; i++) {
    core.update(1 / 60, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  }
  const hp1 = enemy.health.getCurrent();
  assert.ok(hp1 < hp0, 'Initial spell must damage enemy via TargetDamageAdapter');

  // 2) Fuse two spells using Phase 5 SpellFusionEngine and cast the fused spell at the enemy
  const fusion = new SpellFusionEngine();
  const fusedRes = fusion.fuse(INITIAL_SPELLS[0], INITIAL_SPELLS[1]);
  assert.equal(fusedRes.ok, true);
  assert.ok(fusedRes.spell);
  core.registry.register(fusedRes.spell!);
  core.cooldowns.clear();
  core.selectSpell(fusedRes.spell!.id);
  const cast2 = core.beginCast({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.equal(cast2.ok, true);
  for (let i = 0; i < 80; i++) {
    core.update(1 / 60, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  }
  assert.ok(enemy.health.getCurrent() < hp1, 'Phase 5 fused spell must damage live enemy via MagicCore');
});
