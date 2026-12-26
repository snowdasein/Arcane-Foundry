import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCompositeElementMultiplier } from '../magic/DamageSystem';
import { MagicCore } from '../magic/MagicCore';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { validateSpellDefinition } from '../magic/SpellValidator';
import type { SpellDefinition, TargetEntity } from '../magic/types';
import { createBlankSpellDraft, finalizeCustomSpell } from '../magic-editor/spellEditor';
import {
  deleteCustomSpell,
  exportSpellToJson,
  importSpellFromJson,
  loadSavedSpells,
  saveCustomSpell,
  SPELL_STORAGE_KEY,
  type StorageLike,
} from '../persistence/spellStorage';
import { FUSION_BALANCE_CONFIG } from '../spell-fusion/FusionBalanceCalculator';
import { defaultFusionEngine } from '../spell-fusion/SpellFusionEngine';
import { MAX_FUSION_GENERATION } from '../spell-fusion/types';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeTarget(id: string, x: number, y: number, z: number, hp = 120): TargetEntity {
  return {
    id,
    name: id,
    kind: 'dummy',
    position: { x, y, z },
    homePosition: { x, y, z },
    velocity: { x: 0, y: 0, z: 0 },
    radius: 0.7,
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

function getSpell(id: string): SpellDefinition {
  const sp = INITIAL_SPELLS.find((s) => s.id === id);
  assert.ok(sp, `Expected initial spell "${id}"`);
  return sp;
}

test('Fusion engine is strictly deterministic and never mutates source spells', () => {
  const fireball = getSpell('fireball');
  const iceShard = getSpell('ice_shard');
  const beforeFire = JSON.stringify(fireball);
  const beforeIce = JSON.stringify(iceShard);

  const opts = { existingIds: INITIAL_SPELLS.map((s) => s.id), timestampIso: '2026-12-22' };
  const r1 = defaultFusionEngine.fuse(fireball, iceShard, opts);
  const r2 = defaultFusionEngine.fuse(fireball, iceShard, opts);

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.deepEqual(r1.spell, r2.spell);
  assert.deepEqual(r1.balanceReport, r2.balanceReport);
  assert.deepEqual(r1.mergeSummary, r2.mergeSummary);
  assert.equal(JSON.stringify(fireball), beforeFire);
  assert.equal(JSON.stringify(iceShard), beforeIce);
});

test('Fusion validator rejects self-fusion, invalid spells, and enforces max generation', () => {
  const fireball = getSpell('fireball');
  const selfRes = defaultFusionEngine.fuse(fireball, fireball);
  assert.equal(selfRes.ok, false);
  assert.ok(selfRes.errors.some((e) => e.toLowerCase().includes('itself')));

  const badSpell: SpellDefinition = { ...fireball, manaCost: -5 };
  const invalidRes = defaultFusionEngine.fuse(badSpell, getSpell('ice_shard'));
  assert.equal(invalidRes.ok, false);

  // Chain fusions up to MAX_FUSION_GENERATION and confirm generation+1 is blocked
  let current = fireball;
  for (let gen = 1; gen <= MAX_FUSION_GENERATION; gen++) {
    const partner = gen % 2 === 1 ? getSpell('ice_shard') : getSpell('wind_blast');
    const step = defaultFusionEngine.fuse(current, partner, { timestampIso: '2026-12-22' });
    assert.equal(step.ok, true, `Expected generation ${gen} fusion to succeed`);
    assert.equal(step.spell?.fusionMeta?.generation, gen);
    current = step.spell!;
  }
  const tooDeep = defaultFusionEngine.fuse(current, getSpell('arcane_orb'));
  assert.equal(tooDeep.ok, false);
  assert.ok(tooDeep.errors.some((e) => e.toLowerCase().includes('depth limit')));
});

test('Elemental matrix respects order sensitivity and key 9-element synergies', () => {
  const waterSpell = createBlankSpellDraft('water');
  const fireSpell = getSpell('fireball');
  const iceSpell = getSpell('ice_shard');
  const windSpell = getSpell('wind_blast');
  const lightSpell = getSpell('healing_pulse');
  const darkSpell = createBlankSpellDraft('darkness');
  const earthSpell = getSpell('earth_spike');
  const lightningSpell = getSpell('lightning_bolt');
  const arcaneSpell = getSpell('arcane_orb');

  const fw = defaultFusionEngine.fuse(fireSpell, waterSpell);
  const wf = defaultFusionEngine.fuse(waterSpell, fireSpell);
  assert.equal(fw.ok, true);
  assert.equal(wf.ok, true);
  assert.notEqual(fw.rule?.id, wf.rule?.id);
  assert.equal(fw.rule?.name, 'Steam Tempest');
  assert.equal(wf.rule?.name, 'Scalding Surge');
  assert.equal(fw.spell?.secondaryBehavior?.kind, 'impact_area');

  const thermal = defaultFusionEngine.fuse(fireSpell, iceSpell);
  assert.equal(thermal.rule?.name, 'Thermal Shock');

  const firestorm = defaultFusionEngine.fuse(fireSpell, windSpell);
  assert.equal(firestorm.rule?.name, 'Firestorm');
  assert.equal(firestorm.spell?.secondaryBehavior?.kind, 'impact_area');

  const conductive = defaultFusionEngine.fuse(waterSpell, lightningSpell);
  assert.equal(conductive.rule?.name, 'Conductive Storm');
  assert.equal(conductive.spell?.secondaryBehavior?.kind, 'chain_lightning');

  const molten = defaultFusionEngine.fuse(earthSpell, fireSpell);
  assert.equal(molten.rule?.name, 'Molten Eruption');
  assert.equal(molten.spell?.secondaryBehavior?.kind, 'impact_area');

  const twilight = defaultFusionEngine.fuse(lightSpell, darkSpell);
  assert.equal(twilight.rule?.name, 'Twilight Equilibrium');
  assert.ok((twilight.spell?.manaCost ?? 0) > (twilight.balanceReport?.deltas[0].baseValue ?? 0));

  const harmonic = defaultFusionEngine.fuse(fireSpell, arcaneSpell);
  assert.equal(harmonic.rule?.name, 'Harmonic Fire');
});

test('Component fusion merges deliveries, generates secondary triggers, and removes incompatible traits', () => {
  const fireball = getSpell('fireball'); // projectile + explosive
  const magicBeam = getSpell('magic_beam'); // beam + channeling
  const earthSpike = getSpell('earth_spike'); // targeted + stationary
  const heal = getSpell('healing_pulse'); // self
  const wind = getSpell('wind_blast'); // aoe

  // Projectile + Beam -> Projectile with secondary impact_beam (when no elemental zone overrides)
  const projBeam = defaultFusionEngine.fuse(getSpell('ice_shard'), magicBeam);
  assert.equal(projBeam.ok, true);
  assert.equal(projBeam.spell?.delivery.type, 'projectile');
  assert.equal(projBeam.spell?.secondaryBehavior?.kind, 'impact_beam');

  // Projectile + Targeted -> removes stationary conflict cleanly
  const projTargeted = defaultFusionEngine.fuse(fireball, earthSpike);
  assert.equal(projTargeted.ok, true);
  assert.ok(projTargeted.mergeSummary?.removedIncompatible.some((m) => m.includes('stationary')));

  // Self + AoE -> expands to AoE
  const selfAoe = defaultFusionEngine.fuse(heal, wind);
  assert.equal(selfAoe.ok, true);
  assert.equal(selfAoe.spell?.delivery.type, 'aoe');
});

test('Balance calculator applies upper limits and produces structured deltas', () => {
  const heavyA: SpellDefinition = {
    ...getSpell('fireball'),
    id: 'custom_heavy_a',
    manaCost: 140,
    cooldownSeconds: 24,
    effects: [{ type: 'direct_damage', magnitude: 150, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'enemy' }],
  };
  const heavyB: SpellDefinition = {
    ...getSpell('lightning_bolt'),
    id: 'custom_heavy_b',
    manaCost: 130,
    cooldownSeconds: 22,
    effects: [{ type: 'direct_damage', magnitude: 140, durationSeconds: 0, tickIntervalSeconds: 0, stacking: 'ignore', targetFilter: 'enemy' }],
  };

  const res = defaultFusionEngine.fuse(heavyA, heavyB);
  assert.equal(res.ok, true);
  assert.ok(res.spell!.manaCost <= FUSION_BALANCE_CONFIG.maxFusedManaCost);
  assert.ok(res.spell!.cooldownSeconds <= FUSION_BALANCE_CONFIG.maxFusedCooldownSeconds);
  const direct = res.spell!.effects.find((e) => e.type === 'direct_damage');
  assert.ok(direct && direct.magnitude <= FUSION_BALANCE_CONFIG.maxFusedDamagePerEffect);
  assert.ok((res.balanceReport?.limitsApplied.length ?? 0) > 0);
  assert.ok((res.balanceReport?.deltas.length ?? 0) >= 4);
});

test('Fused spells persist independently, survive source deletion, and reject corrupted metadata', () => {
  const storage = createMemoryStorage();
  const baseCustom = finalizeCustomSpell(
    { ...createBlankSpellDraft('water'), name: 'Tide Bolt' },
    INITIAL_SPELLS.map((s) => s.id),
  );
  const saveBase = saveCustomSpell(baseCustom, storage);
  assert.equal(saveBase.ok, true);

  const fusionRes = defaultFusionEngine.fuse(baseCustom, getSpell('lightning_bolt'), {
    existingIds: [...INITIAL_SPELLS.map((s) => s.id), baseCustom.id],
    customName: 'Storm Tide',
    timestampIso: '2026-12-22',
  });
  assert.equal(fusionRes.ok, true);
  const fused = finalizeCustomSpell(fusionRes.spell!, [
    ...INITIAL_SPELLS.map((s) => s.id),
    baseCustom.id,
  ]);
  assert.ok(fused.id.startsWith('fused_'));
  assert.equal(saveCustomSpell(fused, storage).ok, true);

  // Delete source custom spell — fused spell must remain valid & intact
  deleteCustomSpell(baseCustom.id, storage);
  const loaded = loadSavedSpells(storage);
  assert.equal(loaded.spells.length, 1);
  assert.equal(loaded.spells[0].id, fused.id);
  assert.equal(loaded.spells[0].fusionMeta?.sourceSpellNames[0], 'Tide Bolt');
  assert.equal(loaded.spells[0].secondaryBehavior?.kind, 'chain_lightning');

  // JSON round-trip preserves composition, secondaryBehavior, and fusionMeta
  const json = exportSpellToJson(fused);
  const reimported = importSpellFromJson(json);
  assert.equal(reimported.ok, true);
  assert.deepEqual(reimported.spell?.elementalComposition, fused.elementalComposition);
  assert.deepEqual(reimported.spell?.secondaryBehavior, fused.secondaryBehavior);
  assert.deepEqual(reimported.spell?.fusionMeta, fused.fusionMeta);

  // Backward compatibility: v1 spell without fusionMeta validates cleanly
  assert.equal(validateSpellDefinition(getSpell('fireball')).valid, true);

  // Corrupted fusion metadata is cleanly rejected by validator & storage loader
  const corrupted = {
    ...fused,
    fusionMeta: { sourceSpellIds: ['only_one'], fusionRuleId: '', fusionVersion: 0, generation: 99 },
  };
  assert.equal(validateSpellDefinition(corrupted as unknown as SpellDefinition).valid, false);
  storage.setItem(SPELL_STORAGE_KEY, JSON.stringify({ schemaVersion: 2, spells: [corrupted] }));
  const badLoad = loadSavedSpells(storage);
  assert.equal(badLoad.spells.length, 0);
  assert.equal(badLoad.warnings.length, 1);
});

test('MagicCore executes fused spells: composite scaling, impact zone, chain lightning & impact beam', () => {
  // 1. Composite element multiplier sanity
  const compMult = calculateCompositeElementMultiplier(
    [
      { element: 'lightning', weight: 0.5, role: 'primary' },
      { element: 'water', weight: 0.5, role: 'secondary' },
    ],
    'lightning',
  );
  assert.ok(compMult > 0.9 && compMult < 1.3);

  // 2. Conductive Storm (Water + Lightning) chains to nearby second target
  const core = new MagicCore({ colliders: [] });
  const waterSpell = createBlankSpellDraft('water');
  const conductive = defaultFusionEngine.fuse(waterSpell, getSpell('lightning_bolt')).spell!;
  assert.equal(core.registry.register(conductive).ok, true);

  const primary = makeTarget('t_primary', 0, 0, -6, 120);
  const nearby = makeTarget('t_nearby', 3.2, 0, -6, 120);
  const far = makeTarget('t_far', 25, 0, -6, 120);
  core.registerTarget(primary);
  core.registerTarget(nearby);
  core.registerTarget(far);

  const manaBefore = core.mana.getCurrent();
  const cast = core.beginCast({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 }, conductive.id);
  assert.equal(cast.ok, true);
  assert.ok(core.mana.getCurrent() < manaBefore);
  assert.ok(core.cooldowns.getRemaining(conductive.id) > 0);

  for (let i = 0; i < 40; i++) {
    core.update(0.03, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  }
  assert.ok(primary.health < 120, 'Primary target should take conductive impact damage');
  assert.ok(nearby.health < 120, 'Nearby target should take chain lightning arc damage');
  assert.equal(far.health, 120, 'Out-of-range target should stay untouched');

  // 3. Fire + Water (Steam Tempest) leaves real persistent impact_area zone
  const core2 = new MagicCore({ colliders: [] });
  const steam = defaultFusionEngine.fuse(getSpell('fireball'), waterSpell).spell!;
  assert.equal(core2.registry.register(steam).ok, true);
  const targetZone = makeTarget('t_zone', 0, 0, -6, 160);
  core2.registerTarget(targetZone);

  core2.beginCast({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 }, steam.id);
  let sawSecondaryZone = false;
  for (let i = 0; i < 50; i++) {
    core2.update(0.03, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
    if (core2.runtime.getActiveAreas().some((a) => a.isSecondaryZone)) {
      sawSecondaryZone = true;
    }
  }
  assert.equal(sawSecondaryZone, true, 'Steam Tempest should spawn a real secondary area zone');
  assert.ok(targetZone.health < 160);
});
