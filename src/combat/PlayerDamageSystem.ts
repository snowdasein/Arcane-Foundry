import type { TargetEntity } from '../magic/types';
import { CombatEventBus, type CombatEventListener } from './CombatEvents';
import { calculateCombatDamage } from './DamageCalculator';
import {
  COMBAT_LIMITS,
  type CombatDamageElement,
  type DamageOutcome,
  type DamageRequest,
  type DefensePresetId,
  type PlayerCombatSnapshot,
  type ShieldGrantOptions,
  type ShieldInstance,
} from './DamageTypes';
import { DeathSystem } from './DeathSystem';
import { PlayerDefenseSystem } from './PlayerDefenseSystem';
import { PlayerHealthSystem, type PlayerHealthConfig } from './PlayerHealthSystem';
import { RespawnSystem, type SpawnConfig } from './RespawnSystem';
import { ShieldSystem } from './ShieldSystem';

export interface PlayerDamageSystemOptions {
  health?: PlayerHealthConfig;
  initialDefensePreset?: DefensePresetId;
  maxShieldCapacity?: number;
  spawn?: Partial<SpawnConfig>;
}

/**
 * Centralized player survival & damage pipeline coordinator.
 * Pure TypeScript (zero React / Three.js deps) so it runs identically in browser,
 * Node unit tests, and future server-authoritative combat.
 */
export class PlayerDamageSystem {
  public readonly health: PlayerHealthSystem;
  public readonly defense: PlayerDefenseSystem;
  public readonly shields: ShieldSystem;
  public readonly death: DeathSystem;
  public readonly respawn: RespawnSystem;
  public readonly events: CombatEventBus;

  private lastDamageElement: CombatDamageElement = 'physical';

  constructor(options?: PlayerDamageSystemOptions) {
    this.health = new PlayerHealthSystem(options?.health);
    this.defense = new PlayerDefenseSystem(options?.initialDefensePreset ?? 'balanced');
    this.shields = new ShieldSystem(options?.maxShieldCapacity ?? COMBAT_LIMITS.MAX_SHIELD_CAPACITY);
    this.death = new DeathSystem();
    this.respawn = new RespawnSystem(options?.spawn);
    this.events = new CombatEventBus();
  }

  onEvent(listener: CombatEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /**
   * Central incoming damage pipeline:
   * validate -> dead/immunity guard -> DamageCalculator -> ShieldSystem ->
   * PlayerHealthSystem -> DeathSystem -> CombatEventBus.
   */
  applyDamage(request: DamageRequest): DamageOutcome {
    const ts = request.timestampMs ?? Date.now();
    const breakdown = calculateCombatDamage(request, this.defense.getProfile(), {
      isDead: this.death.isDead() || !this.health.isAlive(),
    });

    if (
      breakdown.invalidInput ||
      breakdown.blockedByDeath ||
      breakdown.blockedByImmunity ||
      breakdown.finalAmount <= 0
    ) {
      return {
        applied: false,
        breakdown,
        shieldAbsorbed: 0,
        shieldsBroken: 0,
        healthLost: 0,
        remainingHealth: this.health.getCurrent(),
        remainingShield: this.shields.getTotal(),
        triggeredDeath: false,
        origin: request.origin,
        sourceId: request.sourceId,
        sourceLabel: request.sourceLabel,
      };
    }

    this.lastDamageElement = request.element;

    let remainingDamage = breakdown.finalAmount;
    let shieldAbsorbed = 0;
    let shieldsBroken = 0;

    if (!request.ignoreShield) {
      const shieldResult = this.shields.absorb(remainingDamage);
      shieldAbsorbed = shieldResult.absorbed;
      remainingDamage = shieldResult.unabsorbed;
      shieldsBroken = shieldResult.brokenShields.length;

      if (shieldAbsorbed > 0) {
        this.events.emit({
          type: 'shield_absorbed',
          absorbed: shieldAbsorbed,
          remainingShield: this.shields.getTotal(),
          element: request.element,
          absorbedBreakdown: shieldResult.breakdown,
          timestampMs: ts,
        });
      }

      for (let i = 0; i < shieldResult.brokenShields.length; i++) {
        const broken = shieldResult.brokenShields[i];
        this.events.emit({
          type: 'shield_broken',
          shieldId: broken.id,
          sourceId: broken.sourceId,
          element: broken.element,
          remainingShield: this.shields.getTotal(),
          timestampMs: ts,
        });
      }
    }

    const lossResult = remainingDamage > 0
      ? this.health.applyLoss(remainingDamage)
      : { healthLost: 0, reachedZero: false };

    let triggeredDeath = false;
    if (lossResult.reachedZero) {
      const causeLabel = request.sourceLabel
        ? `${request.sourceLabel} (${request.element})`
        : `${request.element.charAt(0).toUpperCase()}${request.element.slice(1)} damage`;
      const record = this.death.triggerDeath(causeLabel, request.element, request.sourceId, ts);
      if (record) {
        triggeredDeath = true;
        // Clear shields cleanly on death
        this.shields.clear();
        this.defense.clearImmunity();
        this.events.emit({
          type: 'player_died',
          sourceId: record.sourceId,
          cause: record.cause,
          element: record.element,
          deathCount: record.deathCount,
          timestampMs: record.timestampMs,
        });
      }
    }

    this.events.emit({
      type: 'damage_taken',
      sourceId: request.sourceId,
      sourceLabel: request.sourceLabel,
      element: request.element,
      category: request.category,
      rawAmount: breakdown.rawAmount,
      mitigatedAmount: breakdown.finalAmount,
      shieldAbsorbed,
      healthLost: lossResult.healthLost,
      remainingHealth: this.health.getCurrent(),
      remainingShield: this.shields.getTotal(),
      wasResisted: breakdown.wasResisted,
      wasVulnerable: breakdown.wasVulnerable,
      origin: request.origin,
      timestampMs: ts,
    });

    return {
      applied: true,
      breakdown,
      shieldAbsorbed,
      shieldsBroken,
      healthLost: lossResult.healthLost,
      remainingHealth: this.health.getCurrent(),
      remainingShield: this.shields.getTotal(),
      triggeredDeath,
      origin: request.origin,
      sourceId: request.sourceId,
      sourceLabel: request.sourceLabel,
    };
  }

  /**
   * Heals living player through centralized health clamping and emits event.
   */
  applyHeal(amount: number, sourceId = 'healing', timestampMs: number = Date.now()): number {
    if (this.death.isDead() || !this.health.isAlive()) return 0;
    const healed = this.health.applyHealing(amount);
    if (healed > 0) {
      this.events.emit({
        type: 'healed',
        sourceId,
        requestedAmount: Math.max(0, Math.round(amount)),
        healedAmount: healed,
        remainingHealth: this.health.getCurrent(),
        timestampMs,
      });
    }
    return healed;
  }

  /**
   * Grants a timed defensive shield if the player is alive.
   */
  grantShield(options: ShieldGrantOptions, timestampMs: number = Date.now()): ShieldInstance | null {
    if (this.death.isDead() || !this.health.isAlive()) return null;
    const granted = this.shields.grant(options);
    if (granted) {
      this.events.emit({
        type: 'shield_gained',
        shield: granted,
        totalShield: this.shields.getTotal(),
        timestampMs,
      });
    }
    return granted;
  }

  applyDefensePreset(preset: DefensePresetId, timestampMs: number = Date.now()): void {
    this.defense.applyPreset(preset);
    this.events.emit({
      type: 'defense_updated',
      preset: this.defense.getPreset(),
      armor: this.defense.getArmor(),
      damageReduction: this.defense.getDamageReduction(),
      timestampMs,
    });
  }

  setArmor(armor: number, timestampMs: number = Date.now()): void {
    this.defense.setArmor(armor);
    this.events.emit({
      type: 'defense_updated',
      preset: this.defense.getPreset(),
      armor: this.defense.getArmor(),
      damageReduction: this.defense.getDamageReduction(),
      timestampMs,
    });
  }

  /**
   * Advances immunity timers, shield expirations/regen, and delayed health regen.
   */
  update(dt: number, timestampMs: number = Date.now()): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.defense.update(dt);

    const expiredShields = this.shields.update(dt);
    for (let i = 0; i < expiredShields.length; i++) {
      const s = expiredShields[i];
      this.events.emit({
        type: 'shield_expired',
        shieldId: s.id,
        sourceId: s.sourceId,
        remainingShield: this.shields.getTotal(),
        timestampMs,
      });
    }

    if (!this.death.isDead() && this.health.isAlive()) {
      const regened = this.health.update(dt);
      if (regened > 0) {
        this.events.emit({
          type: 'healed',
          sourceId: 'regen',
          requestedAmount: regened,
          healedAmount: regened,
          remainingHealth: this.health.getCurrent(),
          timestampMs,
        });
      }
    }
  }

  /**
   * Executes safe respawn, restoring health, clearing shields & death flag,
   * and invoking the caller's world/input/camera restoration callback.
   * By default refuses to respawn a living player unless `force: true` is passed
   * (e.g. explicit arena reset).
   */
  respawnPlayer(
    onRestore?: (spawn: SpawnConfig) => void,
    timestampMs: number = Date.now(),
    options?: { force?: boolean },
  ): boolean {
    const isAlive = !this.death.isDead() && this.health.isAlive();
    if (isAlive && !options?.force) {
      return false;
    }
    return this.respawn.execute((spawn) => {
      this.health.resetForRespawn();
      this.shields.clear();
      this.defense.clearImmunity();
      this.death.clearOnRespawn();
      onRestore?.(spawn);
      this.events.emit({
        type: 'player_respawned',
        spawnPosition: spawn.position,
        health: this.health.getCurrent(),
        maxHealth: this.health.getMax(),
        timestampMs,
      });
    });
  }

  /**
   * Keeps MagicCore's player TargetEntity strictly synchronized with the single
   * source of truth inside PlayerDamageSystem.
   */
  syncToTargetEntity(target: TargetEntity): void {
    target.maxHealth = this.health.getMax();
    target.health = this.health.getCurrent();
    target.shield = this.shields.getTotal();
    target.alive = this.health.isAlive() && !this.death.isDead();
  }

  getSnapshot(): PlayerCombatSnapshot {
    const profile = this.defense.getProfile();
    return {
      health: this.health.getCurrent(),
      maxHealth: this.health.getMax(),
      shield: this.shields.getTotal(),
      maxShieldCapacity: this.shields.getMaxCapacity(),
      shieldCount: this.shields.getCount(),
      alive: this.health.isAlive() && !this.death.isDead(),
      isDead: this.death.isDead(),
      deathCount: this.death.getDeathCount(),
      lastDeathCause: this.death.getLastCause(),
      lastDamageElement: this.lastDamageElement,
      armor: profile.armor,
      damageReduction: profile.damageReduction,
      immunitySeconds: profile.immunitySeconds,
      resistances: profile.resistances,
      defensePreset: this.defense.getPreset(),
      lowHealth: this.health.isLowHealth(),
    };
  }
}
