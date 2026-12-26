import assert from 'node:assert/strict';
import test from 'node:test';
import { BossEncounterManager } from '../bosses/BossEncounterManager';
import { PlayerDamageSystem } from '../combat/PlayerDamageSystem';
import { EnemySpawnSystem } from '../enemies/EnemySpawnSystem';
import { MagicCore } from '../magic/MagicCore';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { validateSpellDefinition } from '../magic/SpellValidator';
import { loadSavedSpells, saveCustomSpell, type StorageLike } from '../persistence/spellStorage';
import {
  ALL_ELEMENTS,
  BASE_ATTRIBUTE_VALUE,
  BOSS_REWARDS,
  calculateDerivedStats,
  createDefaultElementMasteryMap,
  DEFAULT_BALANCE_CURVE,
  exportProgressionToJson,
  importProgressionFromJson,
  LocalProgressionStorage,
  MAX_ATTRIBUTE_VALUE,
  MAX_PLAYER_LEVEL,
  PROGRESSION_CAPS,
  PROGRESSION_STORAGE_KEY,
  ProgressionManager,
  xpRequiredForLevel,
} from '../progression';
import { SpellFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { createInitialTrainingTargets, createPlayerCombatTarget } from '../world/TrainingTargets';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function makeManager(storage?: StorageLike, sessionNonce = 'test_run') {
  return new ProgressionManager({
    storage: storage ? new LocalProgressionStorage(storage) : null,
    autoPersist: Boolean(storage),
    sessionNonce,
  });
}

test('Phase 9: XP curve validation, invalid input rejection & sequential non-skipping level-ups', () => {
  const pm = makeManager();
  const levelEvents: number[] = [];
  pm.onEvent((ev) => {
    if (ev.type === 'level_up') levelEvents.push(ev.newLevel);
  });

  // Invalid XP rejected
  assert.equal(pm.experience.addXp(-50), 0);
  assert.equal(pm.experience.addXp(Number.NaN), 0);
  assert.equal(pm.experience.addXp(Number.POSITIVE_INFINITY), 0);

  // Curve is strictly increasing until max level
  let prev = 0;
  for (let lv = 1; lv < 20; lv++) {
    const req = xpRequiredForLevel(lv, DEFAULT_BALANCE_CURVE);
    assert.ok(req > prev, `Expected level ${lv} req (${req}) > ${prev}`);
    prev = req;
  }
  assert.equal(xpRequiredForLevel(MAX_PLAYER_LEVEL), 0);

  // Large reward steps through every single level sequentially without skipping
  const burst = xpRequiredForLevel(1) + xpRequiredForLevel(2) + xpRequiredForLevel(3) + 10;
  pm.grantReward({
    rewardId: 'seq_test',
    sourceType: 'objective',
    label: 'Sequential Test',
    xp: burst,
  });
  assert.equal(pm.levels.getLevel(), 4);
  assert.deepEqual(levelEvents, [2, 3, 4]);
  assert.equal(pm.attributes.getAvailablePoints(), 6);
  assert.equal(pm.skills.getAvailablePoints(), 3);
  assert.equal(pm.experience.getXp(), 10);
});

test('Phase 9: Duplicate reward prevention across repeats, resets & browser reload', () => {
  const storage = new MemoryStorage();
  const pm1 = makeManager(storage, 'session_a');

  const first = pm1.grantReward({
    rewardId: 'boss:session_a:reward_ember_tyrant_1',
    sourceType: 'boss',
    label: 'Ember Tyrant',
    xp: BOSS_REWARDS.ember_tyrant.xp,
    masteryXp: BOSS_REWARDS.ember_tyrant.masteryXp,
    element: 'fire',
    firstDefeatBonusXp: BOSS_REWARDS.ember_tyrant.firstDefeatBonusXp,
    firstDefeatSkillPoints: BOSS_REWARDS.ember_tyrant.firstDefeatSkillPoints,
    firstDefeatUnlockTokens: BOSS_REWARDS.ember_tyrant.firstDefeatUnlockTokens,
    unlockIds: BOSS_REWARDS.ember_tyrant.unlockIds,
    bossId: 'ember_tyrant',
  });
  assert.equal(first.granted, true);
  assert.equal(first.firstDefeatBonusApplied, true);

  // Exact duplicate blocked immediately
  const dup = pm1.grantReward({
    rewardId: 'boss:session_a:reward_ember_tyrant_1',
    sourceType: 'boss',
    label: 'Ember Tyrant',
    xp: 260,
    bossId: 'ember_tyrant',
  });
  assert.equal(dup.granted, false);
  assert.equal(dup.duplicate, true);

  // Reload from storage: exact ID still blocked, and second legitimate run does NOT re-grant first-defeat bonus
  const pm2 = makeManager(storage, 'session_b');
  const dupAfterReload = pm2.grantReward({
    rewardId: 'boss:session_a:reward_ember_tyrant_1',
    sourceType: 'boss',
    label: 'Ember Tyrant',
    xp: 260,
    bossId: 'ember_tyrant',
  });
  assert.equal(dupAfterReload.duplicate, true);

  const rematch = pm2.grantReward({
    rewardId: 'boss:session_b:reward_ember_tyrant_2',
    sourceType: 'boss',
    label: 'Ember Tyrant Rematch',
    xp: BOSS_REWARDS.ember_tyrant.xp,
    firstDefeatBonusXp: BOSS_REWARDS.ember_tyrant.firstDefeatBonusXp,
    firstDefeatSkillPoints: BOSS_REWARDS.ember_tyrant.firstDefeatSkillPoints,
    firstDefeatUnlockTokens: BOSS_REWARDS.ember_tyrant.firstDefeatUnlockTokens,
    bossId: 'ember_tyrant',
  });
  assert.equal(rematch.granted, true);
  assert.equal(rematch.firstDefeatBonusApplied, false);
  assert.equal(rematch.bonusXpGranted, 0);
});

test('Phase 9: Attribute allocation, caps, respec integrity & balance extreme clamping', () => {
  const pm = makeManager();
  assert.equal(pm.allocateAttribute('vitality').ok, false); // no points yet

  pm.attributes.addPoints(100);
  for (let i = 0; i < MAX_ATTRIBUTE_VALUE; i++) {
    pm.allocateAttribute('vitality');
  }
  assert.equal(pm.attributes.get('vitality'), MAX_ATTRIBUTE_VALUE);
  assert.equal(pm.allocateAttribute('vitality').ok, false); // capped

  const derived = pm.getDerivedStats();
  assert.ok(derived.maxHealth > 100 && derived.maxHealth <= 100 + PROGRESSION_CAPS.maxHealthBonus);

  // Respec refunds exact spent points
  const beforeSpent = MAX_ATTRIBUTE_VALUE - BASE_ATTRIBUTE_VALUE;
  const refunded = pm.respecAttributes();
  assert.equal(refunded, beforeSpent);
  assert.equal(pm.attributes.get('vitality'), BASE_ATTRIBUTE_VALUE);
  assert.equal(pm.attributes.getAvailablePoints(), 100);

  // Extreme attribute + all skills + max mastery stays strictly within hard safety caps
  const mastery = createDefaultElementMasteryMap();
  for (const el of ALL_ELEMENTS) mastery[el].level = 10;
  const extreme = calculateDerivedStats(
    { vitality: 999, arcanePower: 999, focus: 999, resilience: 999, agility: 999 },
    ['off_kindled_focus', 'off_overcharge', 'off_cataclysm', 'mob_windstep', 'mob_quick_cadence', 'arc_deep_well', 'arc_efficient_weave'],
    mastery,
  );
  assert.ok(extreme.spellDamageMult <= PROGRESSION_CAPS.maxDamageMult);
  assert.ok(extreme.moveSpeedMult <= PROGRESSION_CAPS.maxMoveSpeedMult);
  assert.ok(extreme.manaCostMult >= PROGRESSION_CAPS.minManaCostMult);
  assert.ok(extreme.cooldownMult >= PROGRESSION_CAPS.minCooldownMult);
  assert.ok(extreme.armorBonus <= PROGRESSION_CAPS.maxArmorBonus);
});

test('Phase 9: All 9 elements have independent mastery; empty-space casts earn zero mastery XP', () => {
  const pm = makeManager();
  const fireball = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;
  const iceShard = INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!;

  // Casting into empty space increments casts count only — zero XP!
  for (let i = 0; i < 10; i++) {
    pm.recordSpellCast(fireball);
  }
  assert.equal(pm.elementMastery.getEntry('fire').xp, 0);
  assert.equal(pm.spellMastery.getEntry('fireball')!.casts, 10);
  assert.equal(pm.spellMastery.getEntry('fireball')!.xp, 0);

  // Meaningful fire hits advance Fire only, leaving all other 8 elements untouched
  for (let i = 0; i < 8; i++) {
    pm.recordSpellHit(fireball, 40);
  }
  assert.ok(pm.elementMastery.getLevel('fire') >= 2);
  assert.equal(pm.elementMastery.getLevel('ice'), 1);
  assert.equal(pm.elementMastery.getEntry('ice').xp, 0);
  assert.equal(pm.elementMastery.getAll().length, 9);

  // Ice hit advances Ice independently
  pm.recordSpellHit(iceShard, 25);
  assert.ok(pm.elementMastery.getEntry('ice').xp > 0);
});

test('Phase 9: Spell Evolution produces new validated SpellDefinition without overwriting original or fused spells', () => {
  const pm = makeManager();
  const core = new MagicCore();
  const fusion = new SpellFusionEngine();
  const fireball = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;
  const iceShard = INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!;

  const fused = fusion.fuse(fireball, iceShard);
  assert.ok(fused.ok && fused.spell);
  core.registry.register(fused.spell!);

  // Cannot evolve before Mastery 3
  assert.equal(pm.evolveSpell(fireball).ok, false);

  // Earn mastery through meaningful hits on both base and fused spell
  for (let i = 0; i < 22; i++) {
    pm.recordSpellHit(fireball, 35);
    pm.recordSpellHit(fused.spell!, 40);
  }
  assert.ok(pm.spellMastery.getEntry(fireball.id)!.level >= 3);

  const evo = pm.evolveSpell(fireball);
  assert.ok(evo.ok && evo.evolvedSpell);
  assert.notEqual(evo.evolvedSpell!.id, fireball.id);
  assert.equal(validateSpellDefinition(evo.evolvedSpell!).valid, true);
  assert.equal(core.registry.register(evo.evolvedSpell!).ok, true);
  // Original spell untouched
  assert.ok(core.registry.has(fireball.id));
  assert.ok(core.registry.has(fused.spell!.id));

  // Fused spell can also evolve independently
  const fusedEvo = pm.evolveSpell(fused.spell!);
  assert.ok(fusedEvo.ok && fusedEvo.evolvedSpell);
  assert.equal(validateSpellDefinition(fusedEvo.evolvedSpell!).valid, true);
});

test('Phase 9: Skill tree prerequisites, level/mastery gates, trade-offs & respec', () => {
  const pm = makeManager();
  // Cannot unlock without skill points or prerequisites
  assert.equal(pm.unlockSkill('off_overcharge').ok, false);

  pm.skills.addPoints(5);
  pm.levels.hydrate(8);
  assert.equal(pm.unlockSkill('off_overcharge').ok, false); // missing prerequisite off_kindled_focus
  assert.equal(pm.unlockSkill('ele_storm_link').ok, false); // missing prerequisite + lightning mastery

  assert.equal(pm.unlockSkill('off_kindled_focus').ok, true);
  const stats = pm.getDerivedStats();
  assert.ok(stats.spellDamageMult > 1.0);
  assert.ok(stats.manaCostMult > 1.0); // explicit trade-off applied!

  assert.equal(pm.unlockSkill('off_overcharge').ok, true);
  const refunded = pm.respecSkills();
  assert.equal(refunded, 2);
  assert.equal(pm.skills.getAvailablePoints(), 5);
  assert.equal(pm.getDerivedStats().spellDamageMult, 1.0);
});

test('Phase 9: MagicCore applies progression modifiers to mana cost, cooldown & damage in real combat', () => {
  const pm = makeManager();
  pm.attributes.addPoints(15);
  for (let i = 0; i < 10; i++) pm.allocateAttribute('arcanePower');
  for (let i = 0; i < 5; i++) pm.allocateAttribute('agility');

  const core = new MagicCore({ maxMana: 100, manaRegen: 11 });
  const target = createInitialTrainingTargets()[0];
  core.registerTarget(target);
  const spell = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;

  const baseDamage: number[] = [];
  core.onEvent((ev) => {
    if (ev.kind === 'damage' && ev.data.targetId === target.id) {
      baseDamage.push(ev.data.finalAmount);
    }
  });

  // Baseline hit
  core.beginCast({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, spell.id);
  for (let i = 0; i < 40; i++) core.update(1 / 60, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 });
  core.resetTargets();
  core.cooldowns.clear();

  // Apply progression modifiers
  core.setProgressionModifiers(pm.getDerivedStats());
  core.beginCast({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, spell.id);
  for (let i = 0; i < 40; i++) core.update(1 / 60, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 });

  assert.ok(baseDamage.length >= 2);
  assert.ok(
    baseDamage[1] > baseDamage[0],
    `Expected boosted damage (${baseDamage[1]}) > baseline (${baseDamage[0]})`,
  );
});

test('Phase 9: Enemy spawn grants zero XP; enemy & boss defeats integrate cleanly', () => {
  const pm = makeManager();
  const core = new MagicCore();
  const combat = new PlayerDamageSystem();
  const pTarget = createPlayerCombatTarget(100);
  const enemies = new EnemySpawnSystem();
  const bosses = new BossEncounterManager();

  enemies.onEvent((ev) => {
    if (ev.type === 'reward_granted' && ev.reward) {
      pm.processEnemyDefeat(ev.reward, 'fire');
    }
  });
  bosses.onEvent((ev) => {
    if (ev.type === 'reward_granted' && ev.reward) {
      pm.processBossDefeat(ev.reward);
    }
  });

  // Spawning an enemy must grant zero XP
  const stalker = enemies.spawnEnemy('arcane_stalker', core, { x: 0, y: 0, z: -4 });
  assert.ok(stalker);
  assert.equal(pm.experience.getTotalXpEarned(), 0);

  // Defeating enemy awards XP once
  stalker!.applyDamage({ rawAmount: 500, element: 'fire', category: 'direct', sourceId: 'player' });
  enemies.update(
    1 / 60,
    { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, alive: true, radius: 0.45, height: 1.85 },
    combat,
    pTarget,
    [],
    core,
  );
  const xpAfterEnemy = pm.experience.getTotalXpEarned();
  assert.ok(xpAfterEnemy > 0);

  // Defeating boss sequentially across its phase transitions awards XP, first-defeat bonus, tokens & unlocks
  assert.equal(bosses.startEncounter('ember_tyrant', core, true), true);
  const boss = bosses.getActiveBoss()!;
  const pView = { position: { x: 0, y: 0, z: 8 }, velocity: { x: 0, y: 0, z: 0 }, alive: true, radius: 0.45, height: 1.85 };
  for (let step = 0; step < 30 && boss.isAlive(); step++) {
    bosses.update(0.25, pView, combat, pTarget, []);
    boss.applyDamage({ rawAmount: 260, element: 'water', category: 'direct', sourceId: 'player' });
    bosses.update(0.25, pView, combat, pTarget, []);
  }
  assert.ok(!boss.isAlive());
  assert.ok(pm.experience.getTotalXpEarned() > xpAfterEnemy);
  assert.ok(pm.unlocks.isUnlocked('spell_cinder_nova'));
  assert.ok(pm.unlocks.getTokens() >= 1);
  assert.ok(pm.rewards.hasDefeatedBossFirstTime('ember_tyrant'));

  // Resetting boss encounter does not duplicate rewards
  const xpAfterBoss = pm.experience.getTotalXpEarned();
  bosses.resetEncounter(core);
  assert.equal(pm.experience.getTotalXpEarned(), xpAfterBoss);
});

test('Phase 9: Persistence round-trip, v0 migration, malformed recovery & custom spell isolation', () => {
  const storage = new MemoryStorage();

  // Save a custom spell alongside progression
  const customSpell = {
    ...INITIAL_SPELLS[0],
    id: 'custom_phase9_check',
    name: 'Sanctum Spark',
    shortLabel: 'Spark',
  };
  assert.equal(saveCustomSpell(customSpell, storage).ok, true);

  // Corrupted progression JSON recovers cleanly without touching custom spells
  storage.setItem(PROGRESSION_STORAGE_KEY, '{not valid json!!!');
  const recovered = makeManager(storage);
  assert.equal(recovered.levels.getLevel(), 1);
  assert.ok(recovered.getLoadWarnings().length > 0);
  assert.equal(loadSavedSpells(storage).spells.length, 1);

  // v0 legacy save migrates safely to v1
  storage.setItem(
    PROGRESSION_STORAGE_KEY,
    JSON.stringify({ level: 5, xp: 40, totalXpEarned: 999, attributes: { vitality: 999 } }),
  );
  const migrated = makeManager(storage);
  assert.equal(migrated.levels.getLevel(), 5);
  assert.equal(migrated.attributes.get('vitality'), MAX_ATTRIBUTE_VALUE);
  assert.equal(migrated.attributes.get('focus'), BASE_ATTRIBUTE_VALUE);

  // Export/import round-trip preserves full progression
  const exported = exportProgressionToJson(migrated.toSaveData());
  const imp = importProgressionFromJson(exported);
  assert.equal(imp.ok, true);
  assert.equal(imp.data?.level, 5);
  assert.equal(importProgressionFromJson('not json').ok, false);
});
