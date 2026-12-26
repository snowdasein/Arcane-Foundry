import { ALL_COMBAT_ELEMENTS, type CombatDamageElement } from '../combat/DamageTypes';
import type { ElementId } from '../magic/types';
import { clamp } from '../utils/math';
import {
  BASE_ATTRIBUTE_VALUE,
  BASE_PLAYER_MANA_REGEN,
  BASE_PLAYER_MAX_HEALTH,
  BASE_PLAYER_MAX_MANA,
  PROGRESSION_CAPS,
  SKILL_TREE_NODES,
} from './ProgressionConfig';
import {
  ALL_ELEMENTS,
  type DerivedPlayerStats,
  type ElementMasteryEntry,
  type ElementRuntimeModifier,
  type PlayerAttributes,
} from './ProgressionTypes';

function createBaseElementModifier(): ElementRuntimeModifier {
  return {
    damageMult: 1,
    healMult: 1,
    shieldMult: 1,
    statusDurationMult: 1,
    statusMagnitudeMult: 1,
    knockbackMult: 1,
    manaCostMult: 1,
    extraChainTargets: 0,
    extraAreaRadius: 0,
    interruptBonus: 0,
  };
}

/**
 * Computes deterministic, hard-capped derived stats from:
 * base values + player attributes + unlocked skill tree nodes + elemental mastery levels.
 * Called only on progression mutation (dirty flag), never per frame.
 */
export function calculateDerivedStats(
  attributes: PlayerAttributes,
  unlockedSkillIds: readonly string[],
  elementMastery: Record<ElementId, ElementMasteryEntry>,
): DerivedPlayerStats {
  const vit = Math.max(0, attributes.vitality - BASE_ATTRIBUTE_VALUE);
  const arc = Math.max(0, attributes.arcanePower - BASE_ATTRIBUTE_VALUE);
  const foc = Math.max(0, attributes.focus - BASE_ATTRIBUTE_VALUE);
  const res = Math.max(0, attributes.resilience - BASE_ATTRIBUTE_VALUE);
  const agi = Math.max(0, attributes.agility - BASE_ATTRIBUTE_VALUE);

  let maxHealthBonus = vit * 6;
  let healthRegenPerSec = vit * 0.18;
  let maxManaBonus = foc * 4;
  let manaRegenBonus = foc * 0.42;

  // Soft diminishing returns for Arcane Power (+1.6% early, gently tapers at high investment)
  let spellDamageDelta = arc * 0.016 - Math.max(0, arc - 15) * 0.005;
  let spellHealDelta = arc * 0.012;
  let shieldPowerDelta = res * 0.008;
  let manaCostDelta = 0;
  let cooldownDelta = -agi * 0.007;
  let armorBonus = res * 1.2;
  let damageReductionBonus = res * 0.0035;
  let moveSpeedDelta = agi * 0.006;
  let castRecoveryDelta = agi * 0.01;
  let chargeSpeedDelta = agi * 0.005;
  let statusMagnitudeGlobalDelta = 0;
  let extraChainTargets = 0;
  let fusionPowerBonus = 0;
  let resistAll = 0;

  const skillSet = new Set(unlockedSkillIds);
  for (let i = 0; i < SKILL_TREE_NODES.length; i++) {
    const node = SKILL_TREE_NODES[i];
    if (!skillSet.has(node.id)) continue;
    const fx = node.effects;
    if (fx.spellDamageMult) spellDamageDelta += fx.spellDamageMult;
    if (fx.spellHealMult) spellHealDelta += fx.spellHealMult;
    if (fx.shieldPowerMult) shieldPowerDelta += fx.shieldPowerMult;
    if (fx.manaCostMult) manaCostDelta += fx.manaCostMult;
    if (fx.cooldownMult) cooldownDelta += fx.cooldownMult;
    if (fx.maxHealthBonus) maxHealthBonus += fx.maxHealthBonus;
    if (fx.maxManaBonus) maxManaBonus += fx.maxManaBonus;
    if (fx.armorBonus) armorBonus += fx.armorBonus;
    if (fx.moveSpeedMult) moveSpeedDelta += fx.moveSpeedMult;
    if (fx.chargeSpeedMult) chargeSpeedDelta += fx.chargeSpeedMult;
    if (fx.statusMagnitudeMult) statusMagnitudeGlobalDelta += fx.statusMagnitudeMult;
    if (fx.extraChainTargets) extraChainTargets += fx.extraChainTargets;
    if (fx.fusionPowerBonus) fusionPowerBonus += fx.fusionPowerBonus;
    if (fx.elementResistAll) resistAll += fx.elementResistAll;
  }

  const extraResistance: Partial<Record<CombatDamageElement, number>> = {};
  if (resistAll !== 0) {
    const clampedResist = clamp(resistAll, 0, PROGRESSION_CAPS.maxExtraResistance);
    for (let i = 0; i < ALL_COMBAT_ELEMENTS.length; i++) {
      extraResistance[ALL_COMBAT_ELEMENTS[i]] = Number(clampedResist.toFixed(4));
    }
  }

  // Independent per-element mastery runtime modifiers
  const elementModifiers = {} as Record<ElementId, ElementRuntimeModifier>;
  for (let i = 0; i < ALL_ELEMENTS.length; i++) {
    const el = ALL_ELEMENTS[i];
    const masteryLevel = Math.max(1, elementMastery[el]?.level ?? 1);
    const ranks = masteryLevel - 1;
    const mod = createBaseElementModifier();
    mod.statusMagnitudeMult = 1 + statusMagnitudeGlobalDelta;

    switch (el) {
      case 'fire':
        mod.damageMult = 1 + ranks * 0.015;
        mod.statusMagnitudeMult += ranks * 0.035;
        mod.statusDurationMult = 1 + ranks * 0.03;
        mod.extraAreaRadius = Math.min(0.8, ranks * 0.09);
        break;
      case 'water':
        mod.healMult = 1 + ranks * 0.03;
        mod.shieldMult = 1 + ranks * 0.025;
        mod.manaCostMult = Math.max(0.85, 1 - ranks * 0.015);
        break;
      case 'ice':
        mod.statusDurationMult = 1 + Math.min(0.32, ranks * 0.035);
        mod.statusMagnitudeMult += Math.min(0.22, ranks * 0.025);
        break;
      case 'lightning':
        mod.damageMult = 1 + ranks * 0.012;
        mod.interruptBonus = Math.min(0.35, ranks * 0.04);
        mod.extraChainTargets = masteryLevel >= 6 ? 2 : masteryLevel >= 3 ? 1 : 0;
        break;
      case 'earth':
        mod.damageMult = 1 + ranks * 0.012;
        mod.shieldMult = 1 + ranks * 0.028;
        mod.knockbackMult = 1 + ranks * 0.04;
        break;
      case 'wind':
        mod.knockbackMult = 1 + ranks * 0.05;
        mod.manaCostMult = Math.max(0.84, 1 - ranks * 0.018);
        break;
      case 'arcane':
        mod.manaCostMult = Math.max(0.82, 1 - ranks * 0.02);
        mod.damageMult = 1 + ranks * 0.01;
        break;
      case 'light':
        mod.healMult = 1 + ranks * 0.035;
        mod.shieldMult = 1 + ranks * 0.03;
        break;
      case 'darkness':
        mod.damageMult = 1 + ranks * 0.014;
        mod.statusMagnitudeMult += ranks * 0.038;
        mod.statusDurationMult = 1 + ranks * 0.025;
        break;
    }

    mod.damageMult = clamp(Number(mod.damageMult.toFixed(4)), 0.8, 1.3);
    mod.healMult = clamp(Number(mod.healMult.toFixed(4)), 0.8, 1.4);
    mod.shieldMult = clamp(Number(mod.shieldMult.toFixed(4)), 0.8, 1.4);
    mod.statusDurationMult = clamp(Number(mod.statusDurationMult.toFixed(4)), 0.8, 1.4);
    mod.statusMagnitudeMult = clamp(Number(mod.statusMagnitudeMult.toFixed(4)), 0.8, 1.5);
    mod.knockbackMult = clamp(Number(mod.knockbackMult.toFixed(4)), 0.8, 1.5);
    mod.manaCostMult = clamp(Number(mod.manaCostMult.toFixed(4)), 0.8, 1.15);
    elementModifiers[el] = mod;
  }

  return {
    maxHealth: Math.max(
      60,
      Math.round(BASE_PLAYER_MAX_HEALTH + clamp(maxHealthBonus, -30, PROGRESSION_CAPS.maxHealthBonus)),
    ),
    healthRegenPerSec: Number(clamp(healthRegenPerSec, 0, 6).toFixed(2)),
    maxMana: Math.max(
      60,
      Math.round(BASE_PLAYER_MAX_MANA + clamp(maxManaBonus, -20, PROGRESSION_CAPS.maxManaBonus)),
    ),
    manaRegenPerSec: Number(clamp(BASE_PLAYER_MANA_REGEN + manaRegenBonus, 6, 30).toFixed(2)),
    spellDamageMult: Number(
      clamp(1 + spellDamageDelta, PROGRESSION_CAPS.minDamageMult, PROGRESSION_CAPS.maxDamageMult).toFixed(4),
    ),
    spellHealMult: Number(clamp(1 + spellHealDelta, 0.75, PROGRESSION_CAPS.maxHealMult).toFixed(4)),
    shieldPowerMult: Number(clamp(1 + shieldPowerDelta, 0.75, PROGRESSION_CAPS.maxShieldMult).toFixed(4)),
    manaCostMult: Number(clamp(1 + manaCostDelta, PROGRESSION_CAPS.minManaCostMult, 1.25).toFixed(4)),
    cooldownMult: Number(clamp(1 + cooldownDelta, PROGRESSION_CAPS.minCooldownMult, 1.25).toFixed(4)),
    armorBonus: Number(clamp(armorBonus, 0, PROGRESSION_CAPS.maxArmorBonus).toFixed(1)),
    damageReductionBonus: Number(
      clamp(damageReductionBonus, 0, PROGRESSION_CAPS.maxDamageReductionBonus).toFixed(4),
    ),
    moveSpeedMult: Number(clamp(1 + moveSpeedDelta, 0.9, PROGRESSION_CAPS.maxMoveSpeedMult).toFixed(4)),
    castRecoveryMult: Number(clamp(1 + castRecoveryDelta, 0.9, 1.35).toFixed(4)),
    chargeSpeedMult: Number(clamp(1 + chargeSpeedDelta, 0.9, PROGRESSION_CAPS.maxChargeSpeedMult).toFixed(4)),
    extraResistance,
    extraChainTargets: clamp(extraChainTargets, 0, PROGRESSION_CAPS.maxChainTargetsBonus),
    fusionPowerBonus: Number(clamp(fusionPowerBonus, 0, PROGRESSION_CAPS.maxFusionPowerBonus).toFixed(4)),
    elementModifiers,
  };
}
