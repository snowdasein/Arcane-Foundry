import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOSS_CONFIGS,
  BOSS_ORDER,
  BossAttackSystem,
  BossEncounterManager,
  BossFactory,
  BossStateMachine,
} from '../bosses';
import { PlayerDamageSystem } from '../combat';
import { EnemySpawnSystem, type EnemyTargetView } from '../enemies';
import { MagicCore } from '../magic/MagicCore';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { SpellFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { createPlayerCombatTarget } from '../world/TrainingTargets';

function makePlayerView(x = 0, y = 0, z = 8, alive = true): EnemyTargetView {
  return {
    position: { x, y, z },
    velocity: { x: 0, y: 0, z: 0 },
    alive,
    radius: 0.45,
    height: 1.85,
  };
}

function advanceEncounter(
  manager: BossEncounterManager,
  seconds: number,
  playerView: EnemyTargetView,
  playerCombat: PlayerDamageSystem,
  playerTarget: ReturnType<typeof createPlayerCombatTarget>,
  colliders: readonly import('../world/colliders').ArenaCollider[],
  step = 1 / 60,
): void {
  const steps = Math.ceil(seconds / step);
  for (let i = 0; i < steps; i++) {
    manager.update(step, playerView, playerCombat, playerTarget, colliders);
  }
}

test('Phase 8: All three distinct bosses initialize cleanly with themed arenas', () => {
  const factory = new BossFactory();
  assert.equal(BOSS_ORDER.length, 3);
  for (const id of BOSS_ORDER) {
    const boss = factory.create(id);
    assert.equal(boss.config.id, id);
    assert.equal(boss.isAlive(), true);
    assert.equal(boss.target.kind, 'monster');
    assert.equal(boss.target.id, `boss_${id}`);
    assert.equal(boss.health.getCurrent(), BOSS_CONFIGS[id].maxHealth);
    assert.equal(boss.phases.getCurrentPhaseNumber(), 1);
    assert.equal(boss.config.phases.length, 3);
    assert.equal(boss.config.arena.colliders.length, 4);
    assert.equal(boss.config.arena.radius, 14.5);
  }
});

test('Phase 8: BossStateMachine enforces valid transitions and terminal dead guard', () => {
  const fsm = new BossStateMachine('inactive');
  assert.equal(fsm.transition('intro'), true);
  assert.equal(fsm.transition('chase'), true);
  assert.equal(fsm.transition('transitioning'), true);
  assert.equal(fsm.canStartAttackOrCast(), false);
  assert.equal(fsm.transition('attack'), false);
  assert.equal(fsm.transition('enraged'), true);
  assert.equal(fsm.transition('defeated'), true);
  assert.equal(fsm.transition('chase'), false);
  assert.equal(fsm.transition('dead'), true);
  assert.equal(fsm.transition('idle'), false);
  assert.equal(fsm.isDeadOrDefeated(), true);
});

test('Phase 8: BossAttackSystem executes strict 5-phase lifecycle (prep -> telegraph -> active -> recovery -> cooldown)', () => {
  const atk = BOSS_CONFIGS.ember_tyrant.attacks[0];
  const sys = new BossAttackSystem([atk]);
  const picked = sys.pickNextAttack(3.5, 1);
  assert.equal(picked?.id, atk.id);
  assert.equal(sys.beginAttack(atk), true);
  assert.equal(sys.getPhase(), 'preparation');

  let seenTelegraph = false;
  let seenActive = false;
  let seenRecovery = false;
  let seenFinished = false;

  for (let i = 0; i < 400; i++) {
    const step = sys.update(1 / 60);
    const p = sys.getPhase();
    if (p === 'telegraph') seenTelegraph = true;
    if (step.enteredActive) seenActive = true;
    if (p === 'recovery') seenRecovery = true;
    if (step.finished) {
      seenFinished = true;
      break;
    }
  }

  assert.equal(seenTelegraph, true);
  assert.equal(seenActive, true);
  assert.equal(seenRecovery, true);
  assert.equal(seenFinished, true);
  assert.equal(sys.pickNextAttack(3.5, 1), null, 'Attack should be on cooldown immediately after finishing');
});

test('Phase 8: Sequential phase transitions fire once with temporary invulnerability', () => {
  const manager = new BossEncounterManager();
  const playerCombat = new PlayerDamageSystem();
  const playerTarget = createPlayerCombatTarget(100);
  const playerView = makePlayerView(0, 0, 10);
  const events: string[] = [];
  manager.onEvent((e) => events.push(`${e.type}:${e.phase ?? ''}`));

  assert.equal(manager.startEncounter('ember_tyrant', undefined, true), true);
  const boss = manager.getActiveBoss()!;
  const colliders = boss.config.arena.colliders;

  // Finish intro
  advanceEncounter(manager, 1.8, playerView, playerCombat, playerTarget, colliders);
  assert.equal(manager.getStage(), 'active');
  assert.equal(boss.phases.getCurrentPhaseNumber(), 1);

  // Drop HP cleanly between Phase 2 (65%) and Phase 3 (30%) thresholds
  const dropToP2 = boss.applyDamage({
    rawAmount: 240,
    element: 'water',
    category: 'direct',
    sourceId: 'test',
    ignoreArmor: true,
  });
  assert.equal(dropToP2.applied, true);
  assert.ok(boss.health.getFraction() < 0.65);
  assert.ok(boss.health.getFraction() > 0.30);

  advanceEncounter(manager, 0.1, playerView, playerCombat, playerTarget, colliders);
  assert.equal(boss.transition.isActive(), true);
  assert.equal(boss.defense.isInvulnerable(), true);

  // Hits during transition invulnerability must be blocked
  const blocked = boss.applyDamage({
    rawAmount: 50,
    element: 'water',
    category: 'direct',
    sourceId: 'test',
  });
  assert.equal(blocked.blockedByInvulnerability, true);
  assert.equal(blocked.applied, false);

  // Complete Phase 2 transition
  advanceEncounter(manager, 1.5, playerView, playerCombat, playerTarget, colliders);
  assert.equal(boss.phases.getCurrentPhaseNumber(), 2);
  assert.equal(boss.defense.isInvulnerable(), false);

  // No duplicate Phase 2 transition
  const p2Count = events.filter((e) => e === 'boss_phase_transition_started:2').length;
  assert.equal(p2Count, 1);
  assert.equal(events.includes('boss_phase_changed:2'), true);

  // Drop HP below Phase 3 threshold (30%) without killing -> Enrage!
  boss.applyDamage({
    rawAmount: 185,
    element: 'physical',
    category: 'direct',
    sourceId: 'test',
    ignoreArmor: true,
  });
  assert.ok(boss.isAlive(), 'Boss should still be alive to enter Phase 3');
  assert.ok(boss.health.getFraction() < 0.3);
  advanceEncounter(manager, 1.8, playerView, playerCombat, playerTarget, colliders);
  assert.equal(boss.phases.getCurrentPhaseNumber(), 3);
  assert.equal(boss.phases.isEnraged(), true);
  assert.equal(events.includes('boss_enraged:3'), true);
});

test('Phase 8: Elemental resistances & vulnerabilities use shared Combat damage calculation', () => {
  const factory = new BossFactory();
  const tyrant = factory.create('ember_tyrant');
  tyrant.startIntro();
  tyrant.fsm.transition('chase');

  // Fire is resisted (+55%), Water is vulnerable (-40%)
  const fireHit = tyrant.applyDamage({
    rawAmount: 100,
    element: 'fire',
    category: 'direct',
    sourceId: 'test_fire',
  });
  const waterHit = tyrant.applyDamage({
    rawAmount: 100,
    element: 'water',
    category: 'direct',
    sourceId: 'test_water',
  });

  assert.equal(fireHit.wasResisted, true);
  assert.equal(waterHit.wasVulnerable, true);
  assert.ok(waterHit.healthLost > fireHit.healthLost * 2, `Expected water (${waterHit.healthLost}) >> fire (${fireHit.healthLost})`);
});

test('Phase 8: Ember Tyrant Quench Armor triggers stagger and vulnerability multiplier', () => {
  const factory = new BossFactory();
  const tyrant = factory.create('ember_tyrant');
  tyrant.startIntro();
  tyrant.fsm.transition('chase');

  const hit1 = tyrant.applyDamage({
    rawAmount: 60,
    element: 'water',
    category: 'direct',
    sourceId: 'water_test',
  });
  assert.equal(hit1.triggeredStagger, true);
  assert.equal(tyrant.fsm.getState(), 'staggered');
  assert.equal(tyrant.abilities.isCoreExposed(), true);
  assert.ok(tyrant.abilities.getVulnerabilityMultiplier() > 1.3);

  const bonusHit = tyrant.applyDamage({
    rawAmount: 50,
    element: 'physical',
    category: 'direct',
    sourceId: 'follow_up',
  });
  assert.equal(bonusHit.wasVulnerable, true);
});

test('Phase 8: Abyssal Archon Astral Barrier breaks and staggers boss', () => {
  const factory = new BossFactory();
  const archon = factory.create('abyssal_archon');
  archon.startIntro();
  archon.fsm.transition('chase');
  archon.shields.grant({
    amount: 120,
    durationSeconds: 10,
    sourceId: 'astral_barrier',
    label: 'Astral Barrier',
    element: 'arcane',
  });

  const absorbed = archon.applyDamage({
    rawAmount: 50,
    element: 'light',
    category: 'direct',
    sourceId: 'light_bolt',
  });
  assert.ok(absorbed.shieldAbsorbed > 0);
  assert.equal(absorbed.brokeShield, false);

  const shatter = archon.applyDamage({
    rawAmount: 200,
    element: 'light',
    category: 'direct',
    sourceId: 'light_burst',
  });
  assert.equal(shatter.brokeShield, true);
  assert.equal(shatter.triggeredStagger, true);
  assert.equal(archon.fsm.getState(), 'staggered');
  assert.equal(archon.shields.getTotal(), 0);
});

test('Phase 8: Void Colossus core exposure reduces effective armor and opens vulnerability', () => {
  const factory = new BossFactory();
  const colossus = factory.create('void_colossus');
  colossus.startIntro();
  colossus.fsm.transition('chase');

  const closedArmor = colossus.defense.getEffectiveArmor();
  colossus.abilities.triggerCoreExposure();
  colossus.defense.setCoreExposed(true);
  const openArmor = colossus.defense.getEffectiveArmor();

  assert.ok(openArmor < closedArmor * 0.5);
  assert.ok(colossus.abilities.getVulnerabilityMultiplier() >= 1.6);
});

test('Phase 8: Boss death grants single-entry reward & reset avoids duplicates', () => {
  const manager = new BossEncounterManager();
  const playerCombat = new PlayerDamageSystem();
  const playerTarget = createPlayerCombatTarget(100);
  const playerView = makePlayerView();
  let rewardEvents = 0;
  let victoryEvents = 0;
  manager.onEvent((e) => {
    if (e.type === 'reward_granted') rewardEvents += 1;
    if (e.type === 'encounter_victory') victoryEvents += 1;
  });

  manager.startEncounter('abyssal_archon', undefined, true);
  const boss = manager.getActiveBoss()!;
  advanceEncounter(manager, 1.8, playerView, playerCombat, playerTarget, boss.config.arena.colliders);

  // Lethal blow
  const kill = boss.applyDamage({
    rawAmount: 9999,
    element: 'light',
    category: 'direct',
    sourceId: 'finisher',
    ignoreArmor: true,
    ignoreShield: true,
  });
  assert.equal(kill.triggeredDeath, true);
  assert.equal(boss.isAlive(), false);

  advanceEncounter(manager, 2.2, playerView, playerCombat, playerTarget, boss.config.arena.colliders);
  assert.equal(boss.fsm.getState(), 'dead');
  assert.equal(manager.getStage(), 'victory');
  assert.equal(rewardEvents, 1);
  assert.equal(victoryEvents, 1);
  assert.equal(manager.rewards.getDefeatedCount(), 1);
  assert.equal(manager.rewards.getTotalScore(), BOSS_CONFIGS.abyssal_archon.reward.points);

  // Attempting to damage dead boss fails cleanly
  const afterDeath = boss.applyDamage({
    rawAmount: 100,
    element: 'fire',
    category: 'direct',
    sourceId: 'late',
  });
  assert.equal(afterDeath.applied, false);

  // Repeated encounter in same run resets effects and creates a single fresh boss
  manager.startEncounter('abyssal_archon', undefined, true);
  assert.equal(manager.getStage(), 'intro');
  assert.equal(manager.getActiveBoss()?.isAlive(), true);
  assert.equal(manager.telegraphs.getActive().length, 0);
  assert.equal(manager.getProjectiles().filter((p) => p.active).length, 0);
});

test('Phase 8: MagicCore initial spell & Phase 5 fused spell damage BossEntity via TargetDamageAdapter', () => {
  const core = new MagicCore({ maxMana: 200, manaRegen: 20 });
  const manager = new BossEncounterManager();
  manager.startEncounter('void_colossus', core, true);
  const boss = manager.getActiveBoss()!;
  boss.startIntro();
  boss.fsm.transition('chase');
  boss.position.x = 0;
  boss.position.y = 0;
  boss.position.z = -5;
  boss.syncToTargetEntity();

  core.setTargetDamageAdapter({
    onDamage: (targetId, amount, element, sourceId, _isPeriodic, category) => {
      const b = manager.registry.getByTargetId(targetId);
      if (!b) return { handled: false, finalAmount: 0 };
      const r = b.applyDamage({ rawAmount: amount, element, category, sourceId });
      return { handled: true, finalAmount: r.finalAmount };
    },
    onStatusApplied: (targetId, statusType, element) => {
      manager.registry.getByTargetId(targetId)?.onStatusApplied(statusType, element);
    },
  });

  // 1) Initial projectile spell hits boss
  const startHp = boss.health.getCurrent();
  core.selectSpell(INITIAL_SPELLS[0].id);
  const res1 = core.beginCast(
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0, z: -1 },
    undefined,
    undefined,
    { x: 0, y: 0, z: 0 },
  );
  assert.equal(res1.ok, true);
  for (let i = 0; i < 60; i++) {
    core.update(1 / 60, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
  }
  const afterInitialHp = boss.health.getCurrent();
  assert.ok(afterInitialHp < startHp, `Expected initial spell to damage boss (${afterInitialHp} < ${startHp})`);

  // 2) Phase 5 fused spell hits boss through the exact same MagicCore pipeline
  const fusionEngine = new SpellFusionEngine();
  const fused = fusionEngine.fuse(INITIAL_SPELLS[0], INITIAL_SPELLS[1]);
  assert.equal(fused.ok, true);
  assert.ok(fused.spell);
  const regRes = core.registry.register(fused.spell);
  assert.equal(regRes.ok, true);
  core.selectSpell(fused.spell.id);
  core.mana.reset();
  core.cooldowns.clear();

  const res2 = core.beginCast(
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0, z: -1 },
    undefined,
    { x: 0, y: 1.2, z: -5 },
    { x: 0, y: 0, z: 0 },
  );
  assert.equal(res2.ok, true);
  for (let i = 0; i < 90; i++) {
    core.update(1 / 60, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
  }
  assert.ok(boss.health.getCurrent() < afterInitialHp, 'Expected Phase 5 fused spell to damage boss');
});

test('Phase 8: Existing Phase 7 enemy archetypes remain intact and compatible', () => {
  const core = new MagicCore({ maxMana: 100, manaRegen: 10 });
  const spawns = new EnemySpawnSystem({ maxActiveEnemies: 6 });
  assert.ok(spawns.spawnEnemy('arcane_stalker', core));
  assert.ok(spawns.spawnEnemy('elemental_arcanist', core));
  assert.ok(spawns.spawnEnemy('void_warden', core));
  assert.equal(spawns.registry.aliveCount(), 3);
  spawns.clearAll(core);
  assert.equal(spawns.registry.aliveCount(), 0);
});
