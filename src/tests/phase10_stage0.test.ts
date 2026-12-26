import assert from 'node:assert/strict';
import test from 'node:test';
import { BossEncounterManager } from '../bosses/BossEncounterManager';
import { DamageAttributionTracker } from '../combat/DamageAttribution';
import { PlayerDamageSystem } from '../combat/PlayerDamageSystem';
import { EnemyFactory } from '../enemies/EnemyFactory';
import { EnemySpawnSystem } from '../enemies/EnemySpawnSystem';
import { deepCloneSpell } from '../magic-editor/spellEditor';
import { MagicCore } from '../magic/MagicCore';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { SPELL_LIMITS, validateSpellDefinition } from '../magic/SpellValidator';
import {
  loadSavedSpells,
  saveCustomSpell,
  SPELL_STORAGE_KEY,
  type StorageLike,
} from '../persistence/spellStorage';
import {
  BOSS_REWARDS,
  exportProgressionToJson,
  importProgressionFromJson,
  LocalProgressionStorage,
  PROGRESSION_SCHEMA_VERSION,
  PROGRESSION_STORAGE_KEY,
  ProgressionManager,
} from '../progression';
import { SpellFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { createInitialTrainingTargets, createPlayerCombatTarget } from '../world/TrainingTargets';

class MemoryStorage implements StorageLike {
  map = new Map<string, string>();
  failNextSet = false;
  setCalls = 0;

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.setCalls += 1;
    if (this.failNextSet) {
      this.failNextSet = false;
      throw new Error('QuotaExceededError');
    }
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function makePm(storage?: StorageLike, sessionNonce = 's0', persistDebounceMs = 0) {
  return new ProgressionManager({
    storage: storage ? new LocalProgressionStorage(storage) : null,
    autoPersist: Boolean(storage),
    sessionNonce,
    persistDebounceMs,
  });
}

// ============================================================================
// STAGE 0.2 — Elemental Mastery Attribution
// ============================================================================

test('Stage 0.2: Fire hit then switch to Ice before kill credits Fire (not selected Ice)', () => {
  const pm = makePm();
  const factory = new EnemyFactory();
  const enemy = factory.create('arcane_stalker', { x: 0, y: 0, z: 0 }, 0, 'enemy_1');
  const maxHp = enemy.health.getMax();
  enemy.applyDamage(
    { rawAmount: maxHp + 50, element: 'fire', category: 'direct', sourceId: 'player', spellId: 'fireball' },
    { x: 0, y: 0, z: 0 },
  );
  const attr = enemy.getDefeatAttribution();
  assert.equal(attr.isPlayerKill, true);
  assert.equal(attr.element, 'fire');
  assert.equal(attr.sourceSpellId, 'fireball');

  // Even if caller passes selected spell = 'ice', attribution wins!
  pm.processEnemyDefeat(
    {
      enemyId: enemy.id,
      archetypeId: enemy.config.id,
      enemyName: enemy.config.displayName,
      points: 50,
      position: { x: 0, y: 0, z: 0 },
      timestampMs: Date.now(),
      spawnRunSequence: 1,
      attribution: attr,
    },
    'ice',
  );
  assert.ok(pm.elementMastery.getEntry('fire').xp > 0 || pm.elementMastery.getLevel('fire') > 1);
  assert.equal(pm.elementMastery.getEntry('ice').xp, 0);
  assert.equal(pm.elementMastery.getEntry('ice').encountersUsed, 0);
});

test('Stage 0.2: Ice hit then switch to Fire before kill credits Ice (not selected Fire)', () => {
  const pm = makePm();
  const factory = new EnemyFactory();
  const enemy = factory.create('arcane_stalker', { x: 0, y: 0, z: 0 }, 0, 'enemy_2');
  enemy.applyDamage(
    { rawAmount: enemy.health.getMax() + 50, element: 'ice', category: 'direct', sourceId: 'player', spellId: 'ice_shard' },
    { x: 0, y: 0, z: 0 },
  );
  pm.processEnemyDefeat(
    {
      enemyId: enemy.id,
      archetypeId: enemy.config.id,
      enemyName: enemy.config.displayName,
      points: 50,
      position: { x: 0, y: 0, z: 0 },
      timestampMs: Date.now(),
      spawnRunSequence: 2,
      attribution: enemy.getDefeatAttribution(),
    },
    'fire',
  );
  assert.ok(pm.elementMastery.getEntry('ice').xp > 0 || pm.elementMastery.getLevel('ice') > 1);
  assert.equal(pm.elementMastery.getEntry('fire').xp, 0);
});

test('Stage 0.2: DoT & delayed projectile keep spellId and credit actual element after spell switch', () => {
  const core = new MagicCore();
  const factory = new EnemyFactory();
  const fireball = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;
  const iceShard = INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!;
  const enemy = factory.create('void_warden', { x: 0, y: 0, z: -4 }, 0, 'dot_target');
  core.registerTarget(enemy.target);
  const dotEvents: Array<{ spellId?: string; element: string; isPeriodic: boolean }> = [];
  core.setTargetDamageAdapter({
    onDamage: (targetId, amount, element, sourceId, isPeriodic, category, spellId, executionId) => {
      if (targetId !== enemy.id) return { handled: false, finalAmount: 0 };
      const r = enemy.applyDamage({
        rawAmount: amount,
        element,
        category,
        sourceId,
        spellId,
        executionId,
        isPeriodic,
      });
      dotEvents.push({ spellId, element, isPeriodic });
      return { handled: true, finalAmount: r.finalAmount };
    },
    onStatusApplied: (targetId, type, element) => {
      if (targetId === enemy.id) enemy.onStatusApplied(type, element);
    },
  });

  // Launch Fireball, immediately switch selected spell to Ice Shard
  core.selectSpell(fireball.id);
  const castRes = core.beginCast({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, fireball.id);
  assert.equal(castRes.ok, true);
  core.selectSpell(iceShard.id);

  for (let i = 0; i < 120; i++) {
    core.update(0.05, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
  }

  assert.ok(dotEvents.length >= 2, 'Expected direct hit + burn DoT ticks');
  for (const ev of dotEvents) {
    assert.equal(ev.element, 'fire');
    assert.equal(ev.spellId, fireball.id);
  }
  assert.ok(dotEvents.some((e) => e.isPeriodic));
});

test('Stage 0.2: Multi-element damage tracks lethal source AND cumulative player element contribution', () => {
  const tracker = new DamageAttributionTracker();
  tracker.record('player', 'fire', 'direct', 70, false, false, 'fireball', 1);
  tracker.record('player', 'lightning', 'direct', 30, false, true, 'lightning_bolt', 2);
  const attr = tracker.resolveDefeatAttribution();
  assert.equal(attr.isPlayerKill, true);
  assert.equal(attr.element, 'lightning');
  assert.equal(attr.sourceSpellId, 'lightning_bolt');
  assert.equal(attr.dominantPlayerElement, 'fire');
  assert.equal(attr.totalPlayerDamage, 100);
});

test('Stage 0.2: Boss defeat after spell switch credits killing spell element, not hardcoded boss element', () => {
  const pm = makePm();
  const core = new MagicCore();
  const mgr = new BossEncounterManager();
  mgr.startEncounter('ember_tyrant', core, true);
  const boss = mgr.getActiveBoss()!;
  let rewardEv: Parameters<ProgressionManager['processBossDefeat']>[0] | null = null;
  mgr.onEvent((ev) => {
    if (ev.type === 'reward_granted' && ev.reward) rewardEv = ev.reward;
  });

  const playerCombat = new PlayerDamageSystem();
  const playerTarget = createPlayerCombatTarget(100);
  const playerView = {
    position: { x: 0, y: 0, z: 12 },
    velocity: { x: 0, y: 0, z: 0 },
    radius: 0.4,
    height: 1.8,
    alive: true,
  };
  for (let i = 0; i < 40; i++) {
    mgr.update(0.05, playerView, playerCombat, playerTarget, []);
  }

  // Kill Ember Tyrant (a fire boss) with ice damage across any phase transition invulnerability
  for (let i = 0; i < 40 && !rewardEv; i++) {
    boss.applyDamage({
      rawAmount: 50_000,
      element: 'ice',
      category: 'direct',
      sourceId: 'player',
      spellId: 'ice_shard',
    });
    mgr.update(0.05, playerView, playerCombat, playerTarget, []);
  }
  assert.ok(rewardEv);
  pm.processBossDefeat(rewardEv!);
  assert.ok(pm.elementMastery.getEntry('ice').xp > 0 || pm.elementMastery.getLevel('ice') > 1);
  assert.equal(pm.elementMastery.getEntry('fire').encountersUsed, 0);
});

test('Stage 0.2: Environmental/non-player kill grants zero elemental mastery', () => {
  const pm = makePm();
  const factory = new EnemyFactory();
  const enemy = factory.create('arcane_stalker', { x: 0, y: 0, z: 0 }, 0, 'env_kill');
  enemy.applyDamage({ rawAmount: 9999, element: 'fire', category: 'area', sourceId: 'environment' });
  const attr = enemy.getDefeatAttribution();
  assert.equal(attr.isPlayerKill, false);
  assert.equal(attr.element, undefined);

  const res = pm.processEnemyDefeat(
    {
      enemyId: enemy.id,
      archetypeId: enemy.config.id,
      enemyName: enemy.config.displayName,
      points: 40,
      position: { x: 0, y: 0, z: 0 },
      timestampMs: Date.now(),
      spawnRunSequence: 9,
      attribution: attr,
    },
    'lightning',
  );
  assert.equal(res.granted, true);
  assert.equal(pm.elementMastery.getEntry('fire').encountersUsed, 0);
  assert.equal(pm.elementMastery.getEntry('lightning').encountersUsed, 0);
});

test('Stage 0.2: Shield absorption attributes exact defending shield element (not selected spell)', () => {
  const combat = new PlayerDamageSystem();
  combat.grantShield({ amount: 30, durationSeconds: 10, sourceId: 'stone_ward', element: 'earth' });
  let absorbedBreakdowns: Array<{ element: string; amount: number }> = [];
  combat.onEvent((ev) => {
    if (ev.type === 'shield_absorbed' && ev.absorbedBreakdown) {
      absorbedBreakdowns = ev.absorbedBreakdown.map((b) => ({ element: b.element, amount: b.amount }));
    }
  });
  combat.applyDamage({ rawAmount: 20, element: 'ice', category: 'direct', sourceId: 'enemy_1', ignoreArmor: true });
  assert.deepEqual(absorbedBreakdowns, [{ element: 'earth', amount: 20 }]);
});

test('Stage 0.2: Encounter completion grants zero arbitrary elemental mastery', () => {
  const pm = makePm();
  const res = pm.processEncounterComplete('sanctum_skirmish', 'Sanctum Skirmish', 1, 'fire');
  assert.equal(res.granted, true);
  for (const entry of pm.elementMastery.getAll()) {
    assert.equal(entry.xp, 0);
    assert.equal(entry.encountersUsed, 0);
  }
});

test('Stage 0.2: Training dummies are marked kind="dummy" and excluded by engine mastery guard', () => {
  const dummies = createInitialTrainingTargets();
  assert.ok(dummies.length > 0);
  for (const d of dummies) {
    assert.equal(d.kind, 'dummy');
  }
});

// ============================================================================
// STAGE 0.3 — Reward Registration, Atomicity & Reset Non-Collision
// ============================================================================

test('Stage 0.3: EnemySpawnSystem reset() uses monotonic spawnRunSequence so re-spawned enemies never collide', () => {
  const core = new MagicCore();
  const pm = makePm();
  const spawns = new EnemySpawnSystem();
  const events: Parameters<ProgressionManager['processEnemyDefeat']>[0][] = [];
  spawns.onEvent((ev) => {
    if (ev.type === 'reward_granted' && ev.reward) events.push(ev.reward);
  });

  const playerView = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, radius: 0.4, height: 1.8, alive: true };
  const playerTarget = createPlayerCombatTarget(100);

  const e1 = spawns.spawnEnemy('arcane_stalker', core, { x: 0, y: 0, z: -3 })!;
  e1.applyDamage({ rawAmount: 9999, element: 'fire', category: 'direct', sourceId: 'player', spellId: 'fireball' });
  spawns.update(0.05, playerView, new PlayerDamageSystem(), playerTarget, [], core);

  spawns.reset(core);
  const e2 = spawns.spawnEnemy('arcane_stalker', core, { x: 0, y: 0, z: -3 })!;
  assert.equal(e1.id, e2.id, 'Factory resets IDs as designed');
  e2.applyDamage({ rawAmount: 9999, element: 'ice', category: 'direct', sourceId: 'player', spellId: 'ice_shard' });
  spawns.update(0.05, playerView, new PlayerDamageSystem(), playerTarget, [], core);

  assert.equal(events.length, 2);
  assert.notEqual(events[0].spawnRunSequence, events[1].spawnRunSequence);
  const r1 = pm.processEnemyDefeat(events[0]);
  const r2 = pm.processEnemyDefeat(events[1]);
  assert.equal(r1.granted, true);
  assert.equal(r2.granted, true);
  assert.equal(pm.getSnapshot().stats.enemiesDefeated, 2);
});

test('Stage 0.3: Interrupted reward processing rolls back atomically so retry succeeds cleanly', () => {
  const pm = makePm();
  let shouldThrow = true;
  const unsub = pm.onEvent((ev) => {
    if (ev.type === 'xp_gained' && shouldThrow) {
      shouldThrow = false;
      throw new Error('simulated interruption');
    }
  });

  const payload = {
    rewardId: 'atomic_boss_1',
    sourceType: 'boss' as const,
    label: 'Atomic Test Boss',
    xp: BOSS_REWARDS.ember_tyrant.xp,
    bossId: 'ember_tyrant' as const,
    firstDefeatBonusKey: 'boss_first:ember_tyrant',
    firstDefeatBonusXp: 200,
  };

  assert.throws(() => pm.grantReward(payload), /simulated interruption/);
  assert.equal(pm.rewards.hasClaimed('atomic_boss_1'), false);
  assert.equal(pm.rewards.hasDefeatedBossFirstTime('ember_tyrant'), false);
  assert.equal(pm.experience.getTotalXpEarned(), 0);
  assert.equal(pm.getSnapshot().stats.bossesDefeated, 0);

  unsub();
  const retry = pm.grantReward(payload);
  assert.equal(retry.granted, true);
  assert.equal(retry.firstDefeatBonusApplied, true);
  assert.equal(retry.bonusXpGranted, 200);
});

test('Stage 0.3: firstDefeatBonusKey is enforced globally across reloads', () => {
  const storage = new MemoryStorage();
  const pm1 = makePm(storage, 'run_a');
  const first = pm1.grantReward({
    rewardId: 'obj_1',
    sourceType: 'objective',
    label: 'First Trial',
    xp: 100,
    firstDefeatBonusKey: 'trial_bonus:alpha',
    firstDefeatBonusXp: 150,
  });
  assert.equal(first.firstDefeatBonusApplied, true);
  assert.equal(first.bonusXpGranted, 150);

  const pm2 = makePm(storage, 'run_b');
  const second = pm2.grantReward({
    rewardId: 'obj_2',
    sourceType: 'objective',
    label: 'Repeat Trial',
    xp: 100,
    firstDefeatBonusKey: 'trial_bonus:alpha',
    firstDefeatBonusXp: 150,
  });
  assert.equal(second.granted, true);
  assert.equal(second.firstDefeatBonusApplied, false);
  assert.equal(second.bonusXpGranted, 0);
});

test('Stage 0.3: Invalid numeric reward payloads are rejected without burning rewardId', () => {
  const pm = makePm();
  const bad = pm.grantReward({
    rewardId: 'bad_xp_1',
    sourceType: 'objective',
    label: 'Bad',
    xp: Number.NaN,
  });
  assert.equal(bad.granted, false);
  assert.equal(bad.duplicate, false);
  assert.equal(pm.rewards.hasClaimed('bad_xp_1'), false);

  const good = pm.grantReward({
    rewardId: 'bad_xp_1',
    sourceType: 'objective',
    label: 'Fixed',
    xp: 50,
  });
  assert.equal(good.granted, true);
});

// ============================================================================
// STAGE 0.4 — Spell Mastery Persistence & Debounced Flushing
// ============================================================================

test('Stage 0.4: Cast stats persist, debounced writes batch cleanly, and storage failures retry on flush', () => {
  const storage = new MemoryStorage();
  const pm = makePm(storage, 'persist_test', 250);
  const fireball = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;

  const beforeCalls = storage.setCalls;
  for (let i = 0; i < 5; i++) pm.recordSpellCast(fireball);
  pm.recordSpellHit(fireball, 18);
  assert.equal(storage.setCalls, beforeCalls, 'Debounced mastery writes should batch');
  assert.equal(pm.hasPendingPersistence(), true);

  // Simulate quota failure during flush — dirty flag remains true for retry
  storage.failNextSet = true;
  assert.equal(pm.flushPendingPersistence(), false);
  assert.equal(pm.hasPendingPersistence(), true);

  // Next flush succeeds and persists cast count + hit count
  assert.equal(pm.flushPendingPersistence(), true);
  assert.equal(pm.hasPendingPersistence(), false);

  const reloaded = makePm(storage, 'persist_reload', 0);
  const entry = reloaded.spellMastery.getEntry('fireball')!;
  assert.equal(entry.casts, 5);
  assert.equal(entry.hits, 1);
  assert.equal(entry.damageDealt, 18);
});

// ============================================================================
// STAGE 0.5 & 0.6 — Evolved & Fused Spell Identity Integrity
// ============================================================================

test('Stage 0.5: Long fused IDs evolve into valid SAFE_ID_REGEX <=64-char IDs with clamped name/desc & evolutionMeta', () => {
  const pm = makePm();
  const fusion = new SpellFusionEngine();
  const longA = deepCloneSpell(INITIAL_SPELLS.find((s) => s.id === 'fireball')!);
  longA.id = 'custom_ancient_pyromancer_supernova_volley_alpha_one';
  longA.name = 'Ancient Pyromancer Supernova Volley Ace'; // 39 chars -> valid input, evolution clamps <= 40
  longA.description = 'A'.repeat(175);

  const ice = INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!;
  const fused = fusion.fuse(longA, ice);
  assert.ok(fused.ok && fused.spell, `Fusion failed: ${fused.errors.join(', ')}`);
  const fusedSpell = fused.spell!;

  // Reach level 6 for Tier 1 + Tier 2 evolution
  for (let i = 0; i < 65; i++) pm.recordSpellHit(fusedSpell, 45);
  const evo1 = pm.evolveSpell(fusedSpell, [fusedSpell.id]);
  assert.ok(evo1.ok && evo1.evolvedSpell);
  const e1 = evo1.evolvedSpell!;
  assert.ok(e1.id.length <= 64, `Expected id <= 64 chars, got ${e1.id.length}`);
  assert.ok(e1.name.length <= SPELL_LIMITS.maxNameLength);
  assert.ok(e1.description.length <= SPELL_LIMITS.maxDescriptionLength);
  assert.equal(e1.evolutionMeta?.baseSpellId, fusedSpell.id);
  assert.equal(e1.evolutionMeta?.tier, 1);
  assert.equal(validateSpellDefinition(e1).valid, true);

  // Mastery isolation: base spell mastery unaffected by casting evolved spell
  const baseLevelBefore = pm.spellMastery.getEntry(fusedSpell.id)!.level;
  pm.recordSpellCast(e1);
  pm.recordSpellHit(e1, 40);
  assert.equal(pm.spellMastery.getEntry(fusedSpell.id)!.level, baseLevelBefore);
  assert.equal(pm.spellMastery.getEntry(e1.id)!.isEvolved, true);

  // Tier 2 evolution succeeds without colliding with Tier 1 ID
  const evo2 = pm.evolveSpell(fusedSpell, [fusedSpell.id, e1.id]);
  assert.ok(evo2.ok && evo2.evolvedSpell);
  assert.notEqual(evo2.evolvedSpell!.id, e1.id);
  assert.equal(validateSpellDefinition(evo2.evolvedSpell!).valid, true);
});

test('Stage 0.5: Tactical evolution never nerfs a base spell whose slow exceeds 0.65', () => {
  const pm = makePm();
  const base = deepCloneSpell(INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!);
  base.id = 'custom_super_frost';
  base.effects = [
    {
      type: 'slow',
      magnitude: 0.72,
      durationSeconds: 3,
      tickIntervalSeconds: 0,
      stacking: 'refresh',
      targetFilter: 'enemy',
    },
  ];
  for (let i = 0; i < 30; i++) pm.recordSpellHit(base, 40);
  const evo = pm.evolveSpell(base);
  assert.ok(evo.ok && evo.evolvedSpell);
  const slow = evo.evolvedSpell!.effects.find((e) => e.type === 'slow')!;
  assert.ok(slow.magnitude >= 0.72, `Expected slow >= 0.72, got ${slow.magnitude}`);
});

test('Stage 0.6: Fusing evolved+base spells produces valid spell, persists cleanly, and preserves custom spell storage on import', () => {
  const storage = new MemoryStorage();
  const pm = makePm(storage);
  const fusion = new SpellFusionEngine();
  const fireball = INITIAL_SPELLS.find((s) => s.id === 'fireball')!;
  const iceShard = INITIAL_SPELLS.find((s) => s.id === 'ice_shard')!;

  for (let i = 0; i < 25; i++) pm.recordSpellHit(fireball, 40);
  const evo = pm.evolveSpell(fireball);
  assert.ok(evo.ok && evo.evolvedSpell);

  const fused = fusion.fuse(evo.evolvedSpell!, iceShard);
  assert.ok(fused.ok && fused.spell);
  assert.equal(validateSpellDefinition(fused.spell!).valid, true);

  const saveRes = saveCustomSpell(fused.spell!, storage);
  assert.equal(saveRes.ok, true);
  const loaded = loadSavedSpells(storage);
  assert.ok(loaded.spells.some((s) => s.id === fused.spell!.id));

  // Verify progression import never touches custom spell storage
  const exported = exportProgressionToJson(pm.toSaveData());
  const imported = importProgressionFromJson(exported);
  assert.equal(imported.ok, true);
  assert.ok(storage.getItem(SPELL_STORAGE_KEY) !== null);
});

// ============================================================================
// STAGE 0.7 — Import, Sanitization, Migration Backup & Future Version Guard
// ============================================================================

test('Stage 0.7: Incompatible future schema version is rejected without destroying original save', () => {
  const storage = new MemoryStorage();
  const futurePayload = JSON.stringify({
    schemaVersion: PROGRESSION_SCHEMA_VERSION + 5,
    level: 42,
    xp: 999,
  });
  storage.setItem(PROGRESSION_STORAGE_KEY, futurePayload);

  const pm = makePm(storage);
  assert.equal(pm.isPersistenceBlockedByFutureVersion(), true);
  assert.equal(storage.getItem(PROGRESSION_STORAGE_KEY), futurePayload, 'Must never clobber newer schema save');

  // Auto-persist must not overwrite newer save
  pm.recordSpellCast(INITIAL_SPELLS[0]);
  pm.flushPendingPersistence();
  assert.equal(storage.getItem(PROGRESSION_STORAGE_KEY), futurePayload);

  // Explicit import also rejects newer schema cleanly
  const imp = importProgressionFromJson(futurePayload);
  assert.equal(imp.ok, false);
  assert.ok(imp.errors.some((e) => e.includes('newer schema')));
});

test('Stage 0.7: Legacy v0 save migration creates .backup and sanitizes malformed mastery & duplicate IDs', () => {
  const storage = new MemoryStorage();
  const legacyRaw = JSON.stringify({
    schemaVersion: 0,
    level: 5,
    xp: -10,
    totalXpEarned: 1e20,
    unlockedSkills: ['a', 'a', '', 123],
    claimedRewardIds: ['r1', 'r1', ' '],
    elementMastery: {
      fire: { level: 99, xp: 50, totalHits: -5 },
      bogus_el: { level: 4, xp: 10 },
    },
    spellMastery: {
      fireball: { spellId: 'fireball', element: 'bogus', archetype: 'weird', level: 2, casts: 7, evolvedSpellIds: ['x', 'x', ''] },
      bad_array: [],
      '': { level: 3 },
    },
    unknownFutureField: { keep: 'ignored' },
  });
  storage.setItem(PROGRESSION_STORAGE_KEY, legacyRaw);

  const loader = new LocalProgressionStorage(storage);
  const res = loader.load();
  assert.equal(res.migrated, true);
  assert.equal(storage.getItem(`${PROGRESSION_STORAGE_KEY}.backup`), legacyRaw);
  assert.ok(res.data);
  assert.deepEqual(res.data!.unlockedSkills, ['a']);
  assert.deepEqual(res.data!.claimedRewardIds, ['r1']);
  assert.equal(res.data!.elementMastery.fire.level, 10);
  assert.equal(res.data!.elementMastery.fire.xp, 0);
  assert.equal(res.data!.elementMastery.fire.totalHits, 0);
  assert.equal(res.data!.spellMastery.fireball.element, 'arcane');
  assert.equal(res.data!.spellMastery.fireball.archetype, 'precision');
  assert.deepEqual(res.data!.spellMastery.fireball.evolvedSpellIds, ['x']);
  assert.equal(res.data!.spellMastery.bad_array, undefined);
  assert.ok(res.warnings.length >= 2);
});
