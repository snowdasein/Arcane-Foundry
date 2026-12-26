import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCombatDamage,
  PlayerDamageSystem,
  PlayerDefenseSystem,
  PlayerHealthSystem,
  ShieldSystem,
  DeathSystem,
  RespawnSystem,
  COMBAT_LIMITS,
} from '../combat';
import { MagicCore } from '../magic/MagicCore';
import { applyStatusEffect, getTargetSpeedMultiplier, tickStatusEffects } from '../magic/MagicEffects';
import { SpellFusionEngine } from '../spell-fusion/SpellFusionEngine';
import {
  createInitialPlayerState,
  stepPlayerSimulation,
  type PlayerInputFrame,
} from '../player/state';
import { createPlayerCombatTarget } from '../world/TrainingTargets';

test('PlayerHealthSystem initializes, heals safely, clamps bounds, and rejects invalid inputs', () => {
  const hp = new PlayerHealthSystem({ maxHealth: 100, regenPerSecond: 5, regenDelaySeconds: 2 });
  assert.equal(hp.getCurrent(), 100);
  assert.equal(hp.getMax(), 100);
  assert.equal(hp.isAlive(), true);
  assert.equal(hp.isLowHealth(), false);

  // Invalid / negative losses do nothing
  assert.equal(hp.applyLoss(-20).healthLost, 0);
  assert.equal(hp.applyLoss(Number.NaN).healthLost, 0);
  assert.equal(hp.getCurrent(), 100);

  // Partial loss + clamp heal at maxHealth
  const loss = hp.applyLoss(35);
  assert.equal(loss.healthLost, 35);
  assert.equal(loss.reachedZero, false);
  assert.equal(hp.getCurrent(), 65);

  const healed = hp.applyHealing(80);
  assert.equal(healed, 35);
  assert.equal(hp.getCurrent(), 100);

  // Delayed regeneration starts only after regenDelaySeconds
  hp.applyLoss(40);
  assert.equal(hp.getCurrent(), 60);
  hp.update(1.0);
  assert.equal(Math.round(hp.getCurrent()), 60);
  hp.update(1.5);
  assert.equal(Math.round(hp.getCurrent()), 63); // 0.5s * 5hp/s = 2.5

  // Low health detection
  hp.applyLoss(50);
  assert.equal(hp.isLowHealth(), true);

  // Lethal loss blocks healing and regen until respawn reset
  const fatal = hp.applyLoss(999);
  assert.equal(fatal.reachedZero, true);
  assert.equal(hp.getCurrent(), 0);
  assert.equal(hp.isAlive(), false);
  assert.equal(hp.applyHealing(50), 0);
  assert.equal(hp.update(10), 0);
  assert.equal(hp.getCurrent(), 0);

  hp.resetForRespawn();
  assert.equal(hp.isAlive(), true);
  assert.equal(hp.getCurrent(), 100);
});

test('DamageCalculator handles armor, elemental resistance, vulnerability, DR cap, and immunity', () => {
  const defense = new PlayerDefenseSystem('balanced');
  defense.setArmor(100); // 100 / (100+100) = 50% vs physical
  defense.setDamageReduction(0);
  defense.setResistance('fire', 0.5);
  defense.setResistance('ice', -0.5); // vulnerable (+50%)

  const phys = calculateCombatDamage(
    { rawAmount: 40, element: 'physical', category: 'direct', sourceId: 's1' },
    defense.getProfile(),
    { isDead: false },
  );
  assert.equal(phys.finalAmount, 20);
  assert.equal(phys.wasResisted, false);

  const fire = calculateCombatDamage(
    { rawAmount: 40, element: 'fire', category: 'direct', sourceId: 's2' },
    defense.getProfile(),
    { isDead: false },
  );
  assert.ok(fire.wasResisted);
  assert.ok(fire.finalAmount < 20, `Expected resisted fire (${fire.finalAmount}) < 20`);

  const ice = calculateCombatDamage(
    { rawAmount: 40, element: 'ice', category: 'direct', sourceId: 's3' },
    defense.getProfile(),
    { isDead: false },
  );
  assert.ok(ice.wasVulnerable);
  assert.ok(ice.finalAmount > fire.finalAmount);

  // Extreme modifier stacking cannot create accidental permanent 100% immunity
  defense.setDamageReduction(0.99);
  defense.setResistance('arcane', 0.99);
  defense.setFlatReduction(999);
  const clamped = calculateCombatDamage(
    { rawAmount: 100, element: 'arcane', category: 'direct', sourceId: 's4' },
    defense.getProfile(),
    { isDead: false },
  );
  assert.equal(clamped.damageReductionFraction, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION);
  assert.equal(clamped.resistanceApplied, COMBAT_LIMITS.MAX_RESISTANCE);
  assert.ok(clamped.finalAmount >= 1, 'Extreme reduction must still deal at least 1 damage unless immune');

  // Temporary immunity blocks hit cleanly
  defense.grantImmunity(2.0);
  const immuneHit = calculateCombatDamage(
    { rawAmount: 100, element: 'arcane', category: 'direct', sourceId: 's5' },
    defense.getProfile(),
    { isDead: false },
  );
  assert.equal(immuneHit.blockedByImmunity, true);
  assert.equal(immuneHit.finalAmount, 0);
});

test('ShieldSystem orders absorption deterministically, caps capacity, regenerates, and expires shields', () => {
  const shields = new ShieldSystem(80);
  const longLow = shields.grant({ amount: 50, durationSeconds: 10, priority: 0, label: 'Long' });
  const shortLow = shields.grant({ amount: 50, durationSeconds: 2, priority: 0, label: 'Short' }); // capped to 30 headroom!
  assert.ok(longLow && shortLow);
  assert.equal(shields.getTotal(), 80); // 50 + 30 capacity cap

  // Shortest remaining duration absorbs first
  const abs1 = shields.absorb(25);
  assert.equal(abs1.absorbed, 25);
  assert.equal(abs1.unabsorbed, 0);
  assert.equal(shields.getTotal(), 55);
  const remaining = shields.getActiveShields();
  const shortAfter = remaining.find((s) => s.label === 'Short');
  assert.equal(shortAfter?.remaining, 5);

  // High priority overrides duration order
  const shields2 = new ShieldSystem(200);
  shields2.grant({ amount: 20, durationSeconds: 1, priority: 0, label: 'LowPrio' });
  shields2.grant({ amount: 20, durationSeconds: 10, priority: 5, label: 'HighPrio' });
  const prioAbs = shields2.absorb(20);
  assert.equal(prioAbs.brokenShields[0]?.label, 'HighPrio');

  // Expired shields NEVER absorb damage
  const expiredList = shields2.update(2.0);
  assert.equal(expiredList.length, 1);
  assert.equal(expiredList[0].label, 'LowPrio');
  const afterExp = shields2.absorb(15);
  assert.equal(afterExp.absorbed, 0);
  assert.equal(afterExp.unabsorbed, 15);
});

test('DeathSystem prevents duplicate deaths and RespawnSystem guards concurrent respawns', () => {
  const death = new DeathSystem();
  const r1 = death.triggerDeath('Burn', 'fire', 'dot_1');
  const r2 = death.triggerDeath('Lightning', 'lightning', 'bolt_1');
  assert.ok(r1 !== null);
  assert.equal(r2, null);
  assert.equal(death.isDead(), true);
  assert.equal(death.getDeathCount(), 1);

  death.clearOnRespawn();
  assert.equal(death.isDead(), false);
  const r3 = death.triggerDeath('Ice', 'ice', 'shard_1');
  assert.ok(r3 !== null);
  assert.equal(death.getDeathCount(), 2);

  const respawn = new RespawnSystem({ position: { x: 1, y: 0, z: 2 }, yaw: 0.5 });
  let restored = 0;
  assert.equal(respawn.execute(() => { restored++; }), true);
  assert.equal(restored, 1);
  assert.equal(respawn.getSpawn().position.x, 1);
});

test('PlayerDamageSystem orchestrates shields, death, duplicate-death prevention, post-death guards, and repeated respawns', () => {
  const combat = new PlayerDamageSystem({
    health: { maxHealth: 100, regenPerSecond: 0 },
    initialDefensePreset: 'balanced',
  });
  combat.setArmor(0);

  const events: string[] = [];
  combat.onEvent((ev) => events.push(ev.type));

  // Grant shield and verify partial absorption + shield break
  combat.grantShield({ amount: 30, durationSeconds: 8, element: 'arcane', sourceId: 'ward' });
  const hit1 = combat.applyDamage({
    rawAmount: 45,
    element: 'fire',
    category: 'direct',
    sourceId: 'imp_1',
    origin: { x: 0, y: 1, z: -5 },
  });
  assert.equal(hit1.shieldAbsorbed, 30);
  assert.equal(hit1.shieldsBroken, 1);
  assert.equal(hit1.healthLost, 15);
  assert.equal(combat.health.getCurrent(), 85);
  assert.equal(combat.shields.getTotal(), 0);
  assert.ok(events.includes('shield_broken'));

  // Lethal hit triggers death exactly once
  const fatal = combat.applyDamage({
    rawAmount: 200,
    element: 'darkness',
    category: 'direct',
    sourceId: 'void_hit',
  });
  assert.equal(fatal.triggeredDeath, true);
  assert.equal(combat.death.isDead(), true);
  assert.equal(combat.health.getCurrent(), 0);
  assert.equal(events.filter((e) => e === 'player_died').length, 1);

  // Damage, heal, and shield after death are all safely ignored
  const ghostHit = combat.applyDamage({
    rawAmount: 50,
    element: 'fire',
    category: 'dot',
    sourceId: 'lingering_burn',
  });
  assert.equal(ghostHit.applied, false);
  assert.equal(ghostHit.breakdown.blockedByDeath, true);
  assert.equal(combat.applyHeal(50), 0);
  assert.equal(combat.grantShield({ amount: 25, durationSeconds: 5 }), null);

  // Repeated death & respawn cycles stay clean
  for (let cycle = 0; cycle < 3; cycle++) {
    assert.equal(combat.respawnPlayer(), true);
    assert.equal(combat.death.isDead(), false);
    assert.equal(combat.health.getCurrent(), 100);
    assert.equal(combat.shields.getTotal(), 0);
    combat.applyDamage({ rawAmount: 150, element: 'earth', category: 'area', sourceId: `c_${cycle}` });
    assert.equal(combat.death.isDead(), true);
  }
  assert.equal(combat.death.getDeathCount(), 4);
});

test('Status effects slow/freeze player movement and stop DoT ticks immediately upon death', () => {
  const playerTarget = createPlayerCombatTarget(100);
  const input: PlayerInputFrame = {
    moveX: 0,
    moveY: 1,
    sprint: false,
    jumpHeld: false,
    jumpJustPressed: false,
  };

  // Baseline vs slowed vs frozen simulation speed
  const normal = createInitialPlayerState();
  const slowed = createInitialPlayerState();
  const frozen = createInitialPlayerState();
  for (let i = 0; i < 30; i++) {
    stepPlayerSimulation(normal, input, 0, 1 / 60, [], undefined, undefined, 1);
    stepPlayerSimulation(slowed, input, 0, 1 / 60, [], undefined, undefined, 0.5);
    stepPlayerSimulation(frozen, input, 0, 1 / 60, [], undefined, undefined, 0);
  }
  assert.ok(slowed.speed < normal.speed * 0.65);
  assert.equal(frozen.speed, 0);

  // Apply burn DoT and verify getTargetSpeedMultiplier with freeze
  applyStatusEffect(
    playerTarget,
    { type: 'freeze', magnitude: 1, durationSeconds: 1.5, tickIntervalSeconds: 0, stacking: 'refresh', targetFilter: 'any' },
    'ice',
    'test',
    1,
  );
  assert.equal(getTargetSpeedMultiplier(playerTarget), 0);

  applyStatusEffect(
    playerTarget,
    { type: 'burn', magnitude: 60, durationSeconds: 5, tickIntervalSeconds: 0.5, stacking: 'refresh', targetFilter: 'any' },
    'fire',
    'test',
    2,
  );

  let ticks = 0;
  tickStatusEffects(playerTarget, 3.0, (_t, _fx, _amt) => {
    ticks += 1;
    // Simulate lethal second tick
    if (ticks === 2) {
      playerTarget.health = 0;
      playerTarget.alive = false;
    }
  });
  assert.equal(ticks, 2, 'DoT loop must stop immediately once player dies mid-frame');
});

test('MagicCore integrates with PlayerDamageSystem for Healing Pulse, custom shields, and fused spells', () => {
  const core = new MagicCore({ maxMana: 100, manaRegen: 20, poolSize: 16 });
  const combat = new PlayerDamageSystem({ health: { maxHealth: 100, regenPerSecond: 0 } });
  const playerTarget = createPlayerCombatTarget(100);
  core.registerTarget(playerTarget);
  core.setPlayerCombatAdapter({
    onDamage: (amount, element, sourceId, isPeriodic) => {
      const out = combat.applyDamage({
        rawAmount: amount,
        element,
        category: isPeriodic ? 'dot' : 'direct',
        sourceId,
      });
      return out.healthLost + out.shieldAbsorbed;
    },
    onHeal: (amount, _element, sourceId) => combat.applyHeal(amount, sourceId),
    onShield: (amount, element, durationSeconds, sourceId) => {
      combat.grantShield({ amount, durationSeconds, element, sourceId });
    },
    syncTarget: (target) => combat.syncToTargetEntity(target),
  });

  // Hurt player and cast existing Healing Pulse spell
  combat.applyDamage({ rawAmount: 50, element: 'physical', category: 'direct', sourceId: 'init_hit' });
  combat.syncToTargetEntity(playerTarget);
  const hpBeforeHeal = combat.health.getCurrent();
  assert.ok(hpBeforeHeal < 100);

  const healSpell = core.listSpells().find((s) => s.effects.some((e) => e.type === 'healing'));
  assert.ok(healSpell, 'Initial spell roster must contain a healing spell');
  core.selectSpell(healSpell.id);
  const castHeal = core.beginCast({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.equal(castHeal.ok, true);
  core.update(0.25, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
  assert.ok(combat.health.getCurrent() > hpBeforeHeal, 'Healing Pulse must restore player HP via PlayerDamageSystem');

  // Verify fused spell registration & survival state preservation across respawn
  const allSpells = core.listSpells();
  const baseSpell = allSpells.find((s) => s.id === 'fireball') ?? allSpells[0];
  const catalystSpell = allSpells.find((s) => s.id === 'ice_shard') ?? allSpells[1];
  const fusionEngine = new SpellFusionEngine();
  const fused = fusionEngine.fuse(baseSpell, catalystSpell);
  assert.equal(fused.ok, true);
  assert.ok(fused.spell);
  const reg = core.registry.register(fused.spell);
  assert.equal(reg.ok, true);

  // Kill and respawn player; fused spell remains registered and castable
  combat.applyDamage({ rawAmount: 999, element: 'darkness', category: 'direct', sourceId: 'lethal', ignoreArmor: true });
  assert.equal(combat.death.isDead(), true);
  combat.respawnPlayer();
  combat.syncToTargetEntity(playerTarget);
  assert.equal(core.registry.has(fused.spell.id), true);
  assert.equal(combat.health.getCurrent(), 100);
});
