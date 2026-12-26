import { ARENA_COLLIDERS, type ArenaCollider } from '../world/colliders';
import { findTargetsInSphere, raycastSpellBeam } from './CollisionDetection';
import { CooldownSystem } from './CooldownSystem';
import {
  applyDamageToTarget,
  applyHealingToTarget,
  calculateScaledAmount,
  DuplicateImpactTracker,
} from './DamageSystem';
import {
  applyKnockbackImpulse,
  applyStatusEffect,
  matchesTargetFilter,
  tickStatusEffects,
  tickTargetPhysics,
} from './MagicEffects';
import { ManaSystem } from './ManaSystem';
import { ProjectileSystem } from './ProjectileSystem';
import { SpellCastingController, type CastPhase } from './SpellCasting';
import { INITIAL_SPELLS } from './SpellDefinitions';
import { SpellRegistry } from './SpellRegistry';
import { SpellRuntime } from './SpellRuntime';
import { validateSpellDefinition } from './SpellValidator';
import type { DerivedPlayerStats } from '../progression/ProgressionTypes';
import type {
  ActiveAreaState,
  ElementId,
  MagicEventPayload,
  SpellDefinition,
  TargetEntity,
  Vec3Mutable,
} from './types';

export interface PlayerCombatAdapter {
  onDamage: (amount: number, element: ElementId, sourceId: string, isPeriodic: boolean) => number;
  onHeal: (amount: number, element: ElementId, sourceId: string) => number;
  onShield: (amount: number, element: ElementId, durationSeconds: number, sourceId: string) => void;
  syncTarget: (target: TargetEntity) => void;
}

export interface TargetDamageAdapter {
  onDamage: (
    targetId: string,
    amount: number,
    element: ElementId,
    sourceId: string,
    isPeriodic: boolean,
    category: 'direct' | 'area' | 'dot' | 'secondary_fusion',
    spellId?: string,
    executionId?: number,
  ) => { handled: boolean; finalAmount: number };
  onStatusApplied?: (
    targetId: string,
    statusType: import('./types').StatusEffectType,
    element: ElementId,
    durationSeconds: number,
    magnitude: number,
    spellId?: string,
    executionId?: number,
  ) => void;
}

export interface CastAttemptResult {
  ok: boolean;
  reason?: 'not_found' | 'invalid' | 'mana' | 'cooldown' | 'busy';
}

export interface MagicUiSnapshot {
  mana: number;
  maxMana: number;
  selectedSpellId: string;
  castPhase: CastPhase;
  chargeFraction: number;
  cooldowns: Record<string, { remaining: number; fraction: number }>;
  playerHealth: number;
  playerMaxHealth: number;
  playerShield: number;
}

/**
 * Facade coordinating the complete data-driven Phase 3 Magic Core:
 * Registry, Validator, Mana, Cooldowns, Casting, Projectiles, Runtime,
 * Effects, Damage, and TargetEntities. Completely free of Three.js/React imports.
 */
export class MagicCore {
  public readonly registry: SpellRegistry;
  public readonly mana: ManaSystem;
  public readonly cooldowns: CooldownSystem;
  public readonly projectiles: ProjectileSystem;
  public readonly runtime: SpellRuntime;
  public readonly casting: SpellCastingController;

  private readonly impacts = new DuplicateImpactTracker(512);
  private readonly targets = new Map<string, TargetEntity>();
  private readonly listeners = new Set<(event: MagicEventPayload) => void>();
  private colliders: readonly ArenaCollider[];

  private ownerId = 'player';
  private selectedSpellId = INITIAL_SPELLS[0].id;
  private nextExecutionId = 1;
  private nextStatusId = 1;
  private playerCombatAdapter: PlayerCombatAdapter | null = null;
  private targetDamageAdapter: TargetDamageAdapter | null = null;
  private progressionMods: DerivedPlayerStats | null = null;

  constructor(options?: {
    maxMana?: number;
    manaRegen?: number;
    poolSize?: number;
    colliders?: readonly ArenaCollider[];
  }) {
    this.registry = new SpellRegistry(INITIAL_SPELLS);
    this.mana = new ManaSystem(options?.maxMana ?? 100, options?.manaRegen ?? 11);
    this.cooldowns = new CooldownSystem();
    this.projectiles = new ProjectileSystem(options?.poolSize ?? 48);
    this.runtime = new SpellRuntime();
    this.casting = new SpellCastingController();
    this.colliders = options?.colliders ?? ARENA_COLLIDERS;
  }

  onEvent(listener: (event: MagicEventPayload) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: MagicEventPayload): void {
    this.listeners.forEach((fn) => fn(event));
  }

  setOwnerId(ownerId: string): void {
    this.ownerId = ownerId;
  }

  setColliders(colliders: readonly ArenaCollider[]): void {
    this.colliders = colliders;
  }

  setPlayerCombatAdapter(adapter: PlayerCombatAdapter | null): void {
    this.playerCombatAdapter = adapter;
  }

  setTargetDamageAdapter(adapter: TargetDamageAdapter | null): void {
    this.targetDamageAdapter = adapter;
  }

  setProgressionModifiers(stats: DerivedPlayerStats | null): void {
    this.progressionMods = stats;
  }

  private getEffectiveManaCost(spell: SpellDefinition): number {
    if (!this.progressionMods) return spell.manaCost;
    const elMod = this.progressionMods.elementModifiers[spell.element]?.manaCostMult ?? 1;
    const mult = Math.max(0.65, Math.min(1.3, this.progressionMods.manaCostMult * elMod));
    return Math.max(1, Math.round(spell.manaCost * mult * 10) / 10);
  }

  private getEffectiveCooldown(spell: SpellDefinition): number {
    if (!this.progressionMods) return spell.cooldownSeconds;
    return Math.max(0.15, Number((spell.cooldownSeconds * this.progressionMods.cooldownMult).toFixed(3)));
  }

  private getEffectiveDamageMult(spell: SpellDefinition): number {
    if (!this.progressionMods) return 1;
    const elMod = this.progressionMods.elementModifiers[spell.element]?.damageMult ?? 1;
    const fusionBonus = spell.fusionMeta ? this.progressionMods.fusionPowerBonus : 0;
    return Math.max(0.65, Math.min(2.0, this.progressionMods.spellDamageMult * elMod * (1 + fusionBonus)));
  }

  private getEffectiveHealMult(spell: SpellDefinition): number {
    if (!this.progressionMods) return 1;
    const elMod = this.progressionMods.elementModifiers[spell.element]?.healMult ?? 1;
    return Math.max(0.75, Math.min(1.9, this.progressionMods.spellHealMult * elMod));
  }

  private getEffectiveShieldMult(spell: SpellDefinition): number {
    if (!this.progressionMods) return 1;
    const elMod = this.progressionMods.elementModifiers[spell.element]?.shieldMult ?? 1;
    return Math.max(0.75, Math.min(1.9, this.progressionMods.shieldPowerMult * elMod));
  }

  registerTarget(target: TargetEntity): void {
    this.targets.set(target.id, target);
  }

  unregisterTarget(id: string): void {
    this.targets.delete(id);
  }

  getTarget(id: string): TargetEntity | undefined {
    return this.targets.get(id);
  }

  getTargets(): TargetEntity[] {
    return Array.from(this.targets.values());
  }

  selectSpell(spellId: string): boolean {
    if (!this.registry.has(spellId)) return false;
    if (this.casting.isBusy()) {
      this.cancelCast();
    }
    this.selectedSpellId = spellId;
    return true;
  }

  getSelectedSpellId(): string {
    return this.selectedSpellId;
  }

  getSelectedSpell(): SpellDefinition | undefined {
    return this.registry.get(this.selectedSpellId);
  }

  listSpells(): readonly SpellDefinition[] {
    return this.registry.list();
  }

  private canCastSpell(spell: SpellDefinition | undefined): CastAttemptResult & { spell?: SpellDefinition } {
    if (!spell) {
      return { ok: false, reason: 'not_found' };
    }
    const check = validateSpellDefinition(spell);
    if (!check.valid) {
      this.emit({ kind: 'cast_denied', spellId: spell.id, reason: 'invalid' });
      return { ok: false, reason: 'invalid' };
    }
    if (!this.cooldowns.isReady(spell.id)) {
      this.emit({ kind: 'cast_denied', spellId: spell.id, reason: 'cooldown' });
      return { ok: false, reason: 'cooldown' };
    }
    if (!this.mana.canAfford(this.getEffectiveManaCost(spell))) {
      this.emit({ kind: 'cast_denied', spellId: spell.id, reason: 'mana' });
      return { ok: false, reason: 'mana' };
    }
    return { ok: true, spell };
  }

  /**
   * Begins casting the selected (or specified) spell. Instant spells fire immediately;
   * charged spells begin charging until endCast(); channeling spells start immediately
   * and continue draining mana until released or depleted.
   */
  beginCast(
    origin: Vec3Mutable,
    direction: Vec3Mutable,
    spellId = this.selectedSpellId,
    targetPoint?: Vec3Mutable,
    ownerCenter?: Vec3Mutable,
  ): CastAttemptResult {
    if (this.casting.isBusy()) {
      return { ok: false, reason: 'busy' };
    }

    const spell = this.registry.get(spellId);
    const guard = this.canCastSpell(spell);
    if (!guard.ok || !guard.spell) {
      return { ok: false, reason: guard.reason };
    }

    if (guard.spell.casting.type === 'charged') {
      this.casting.startCharging(guard.spell);
      return { ok: true };
    }

    if (guard.spell.casting.type === 'channeling' || guard.spell.casting.type === 'continuous') {
      if (!this.mana.consume(this.getEffectiveManaCost(guard.spell))) {
        this.emit({ kind: 'cast_denied', spellId: guard.spell.id, reason: 'mana' });
        return { ok: false, reason: 'mana' };
      }
      this.casting.startChanneling(guard.spell);
      this.executeSpell(guard.spell, origin, direction, 1, targetPoint, true, ownerCenter);
      return { ok: true };
    }

    // Instant cast
    if (!this.mana.consume(this.getEffectiveManaCost(guard.spell))) {
      this.emit({ kind: 'cast_denied', spellId: guard.spell.id, reason: 'mana' });
      return { ok: false, reason: 'mana' };
    }
    this.cooldowns.start(guard.spell.id, this.getEffectiveCooldown(guard.spell));
    this.executeSpell(guard.spell, origin, direction, 1, targetPoint, false, ownerCenter);
    return { ok: true };
  }

  /**
   * Releases a held cast (fires charged spell with computed charge multiplier,
   * or ends an active channel and starts its cooldown).
   */
  endCast(
    origin: Vec3Mutable,
    direction: Vec3Mutable,
    targetPoint?: Vec3Mutable,
    ownerCenter?: Vec3Mutable,
  ): CastAttemptResult {
    if (this.casting.isCharging()) {
      const released = this.casting.releaseCharge();
      if (!released) return { ok: false, reason: 'busy' };
      const { spell, powerMultiplier } = released;
      if (!this.mana.consume(this.getEffectiveManaCost(spell))) {
        this.emit({ kind: 'cast_denied', spellId: spell.id, reason: 'mana' });
        return { ok: false, reason: 'mana' };
      }
      this.cooldowns.start(spell.id, this.getEffectiveCooldown(spell));
      this.executeSpell(spell, origin, direction, powerMultiplier, targetPoint, false, ownerCenter);
      return { ok: true };
    }

    if (this.casting.isChanneling()) {
      const active = this.casting.getState().spell;
      this.casting.reset();
      this.runtime.stopPersistentBeams(this.ownerId);
      if (active) {
        this.cooldowns.start(active.id, this.getEffectiveCooldown(active));
      }
      return { ok: true };
    }

    return { ok: false, reason: 'busy' };
  }

  cancelCast(): void {
    if (this.casting.isChanneling()) {
      const active = this.casting.getState().spell;
      this.runtime.stopPersistentBeams(this.ownerId);
      if (active) {
        this.cooldowns.start(active.id, this.getEffectiveCooldown(active) * 0.5);
      }
    }
    this.casting.reset();
  }

  private executeSpell(
    spell: SpellDefinition,
    origin: Vec3Mutable,
    direction: Vec3Mutable,
    powerMultiplier: number,
    targetPoint?: Vec3Mutable,
    isPersistentChannel = false,
    ownerCenter?: Vec3Mutable,
  ): void {
    const executionId = this.nextExecutionId++;
    const spawnOrigin: Vec3Mutable = {
      x: origin.x,
      y: Math.max(0.25, origin.y),
      z: origin.z,
    };
    const bodyCenter = ownerCenter ?? spawnOrigin;

    const dirLen = Math.hypot(direction.x, direction.y, direction.z) || 1;
    const normDir: Vec3Mutable = {
      x: direction.x / dirLen,
      y: direction.y / dirLen,
      z: direction.z / dirLen,
    };

    this.emit({ kind: 'cast', spell, origin: spawnOrigin, direction: normDir, powerMultiplier });

    const targets = this.getTargets();

    if (spell.delivery.type === 'projectile') {
      this.projectiles.spawn(spell, executionId, this.ownerId, spawnOrigin, normDir, powerMultiplier);
      return;
    }

    if (spell.delivery.type === 'beam') {
      this.runtime.spawnBeam(
        spell,
        executionId,
        this.ownerId,
        spawnOrigin,
        normDir,
        powerMultiplier,
        isPersistentChannel,
        targets,
        this.colliders,
        (s, exId, hits, endPoint, power) => {
          for (let i = 0; i < hits.length; i++) {
            this.applySpellEffects(s, exId, hits[i], spawnOrigin, power, 1, !isPersistentChannel, isPersistentChannel);
            if (!isPersistentChannel && s.secondaryBehavior?.kind === 'chain_lightning') {
              this.triggerSecondaryBehavior(s, exId, { x: hits[i].position.x, y: hits[i].position.y + hits[i].height * 0.55, z: hits[i].position.z }, normDir, hits[i], power, targets);
            }
          }
          if (!isPersistentChannel && s.secondaryBehavior && s.secondaryBehavior.kind !== 'chain_lightning') {
            this.triggerSecondaryBehavior(s, exId, endPoint, normDir, hits[0] ?? null, power, targets);
          }
          this.emit({
            kind: 'impact',
            element: s.element,
            position: endPoint,
            radius: 0.7,
            isExplosion: false,
          });
        },
      );
      return;
    }

    if (spell.delivery.type === 'aoe' || spell.delivery.type === 'self') {
      const center: Vec3Mutable = {
        x: bodyCenter.x,
        y: spell.delivery.offsetY,
        z: bodyCenter.z,
      };
      const isHeal = spell.effects.some((e) => e.type === 'healing' || e.type === 'shield');
      this.runtime.spawnArea(
        spell,
        executionId,
        this.ownerId,
        center,
        powerMultiplier,
        isHeal,
        false,
        targets,
        (s, exId, hits, areaCenter, power) => {
          for (let i = 0; i < hits.length; i++) {
            const t = hits[i];
            const dist = Math.hypot(t.position.x - areaCenter.x, t.position.z - areaCenter.z);
            const falloff =
              s.behavior.explosionFalloff > 0
                ? Math.max(1 - s.behavior.explosionFalloff, 1 - (dist / Math.max(0.5, s.delivery.radius)) * s.behavior.explosionFalloff)
                : 1;
            this.applySpellEffects(s, exId, t, areaCenter, power, falloff, true, false);
          }
          this.emit({ kind: 'impact', element: s.element, position: areaCenter, radius: s.delivery.radius, isExplosion: !isHeal });
        },
      );
      return;
    }

    if (spell.delivery.type === 'targeted') {
      const center = targetPoint
        ? { x: targetPoint.x, y: 0.05, z: targetPoint.z }
        : this.pickTargetedGroundPoint(spawnOrigin, normDir, spell.delivery.range, targets);
      this.runtime.spawnArea(
        spell,
        executionId,
        this.ownerId,
        center,
        powerMultiplier,
        false,
        true,
        targets,
        (s, exId, hits, areaCenter, power) => {
          for (let i = 0; i < hits.length; i++) {
            const t = hits[i];
            const dist = Math.hypot(t.position.x - areaCenter.x, t.position.z - areaCenter.z);
            const falloff =
              s.behavior.explosionFalloff > 0
                ? Math.max(1 - s.behavior.explosionFalloff, 1 - (dist / Math.max(0.5, s.delivery.radius)) * s.behavior.explosionFalloff)
                : 1;
            this.applySpellEffects(s, exId, t, areaCenter, power, falloff, true, false);
          }
          this.emit({ kind: 'impact', element: s.element, position: areaCenter, radius: s.delivery.radius, isExplosion: true });
        },
      );
    }
  }

  private pickTargetedGroundPoint(
    origin: Vec3Mutable,
    dir: Vec3Mutable,
    range: number,
    targets: readonly TargetEntity[],
  ): Vec3Mutable {
    const hLen = Math.hypot(dir.x, dir.z) || 1;
    const fx = dir.x / hLen;
    const fz = dir.z / hLen;

    // When aiming steeply downward without an explicit camera target point, honor the ground pitch directly
    if (dir.y < -0.35) {
      const groundDist = (origin.y / -dir.y) * Math.hypot(dir.x, dir.z);
      const dist = Math.max(1.4, Math.min(range, groundDist));
      return {
        x: origin.x + fx * dist,
        y: 0.05,
        z: origin.z + fz * dist,
      };
    }

    // Softly snap toward the closest alive target in the player's forward cone for mobile usability
    let bestTarget: TargetEntity | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t.alive || t.id === this.ownerId || t.kind === 'player') continue;
      const dx = t.position.x - origin.x;
      const dz = t.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range || dist < 0.25) continue;
      const dot = (dx / dist) * fx + (dz / dist) * fz;
      if (dot > 0.65) {
        const score = dist * (1.2 - dot);
        if (score < bestScore) {
          bestScore = score;
          bestTarget = t;
        }
      }
    }

    if (bestTarget) {
      return { x: bestTarget.position.x, y: 0.05, z: bestTarget.position.z };
    }
    // Use vertical camera pitch to intersect ground when aiming downward
    let dist = Math.min(range * 0.55, 6.2);
    if (dir.y < -0.08) {
      const groundDist = (origin.y / -dir.y) * Math.hypot(dir.x, dir.z);
      dist = Math.max(1.4, Math.min(range, groundDist));
    }
    return {
      x: origin.x + fx * dist,
      y: 0.05,
      z: origin.z + fz * dist,
    };
  }

  private applySpellEffects(
    spell: SpellDefinition,
    executionId: number,
    target: TargetEntity,
    impactOrigin: Vec3Mutable,
    powerMultiplier: number,
    falloffMultiplier: number,
    deduplicate: boolean,
    isPeriodic: boolean,
  ): void {
    if (deduplicate && !this.impacts.markHit(executionId, target.id)) {
      return;
    }

    for (let i = 0; i < spell.effects.length; i++) {
      const fx = spell.effects[i];
      if (!matchesTargetFilter(fx.targetFilter, target, this.ownerId)) continue;

      if (fx.type === 'direct_damage' || fx.type === 'area_damage') {
        const dmgMult = this.getEffectiveDamageMult(spell);
        const amount = calculateScaledAmount(
          fx.magnitude,
          spell.element,
          powerMultiplier * dmgMult,
          falloffMultiplier,
          spell.elementalComposition,
        );
        if (amount > 0) {
          const isPlayer = target.id === this.ownerId && this.playerCombatAdapter !== null;
          let finalAmt: number;
          if (isPlayer && this.playerCombatAdapter) {
            finalAmt = this.playerCombatAdapter.onDamage(amount, spell.element, this.ownerId, isPeriodic);
            this.playerCombatAdapter.syncTarget(target);
            this.emit({
              kind: 'damage',
              data: {
                executionId,
                spellId: spell.id,
                sourceId: this.ownerId,
                targetId: target.id,
                element: spell.element,
                rawAmount: amount,
                finalAmount: finalAmt,
                isHealing: false,
                isPeriodic,
              },
              position: { x: target.position.x, y: target.position.y + target.height * 0.85, z: target.position.z },
            });
          } else {
            const category: 'direct' | 'area' | 'dot' = isPeriodic ? 'dot' : fx.type === 'area_damage' ? 'area' : 'direct';
            const delegated = this.targetDamageAdapter?.onDamage(
              target.id,
              amount,
              spell.element,
              this.ownerId,
              isPeriodic,
              category,
              spell.id,
              executionId,
            );
            if (delegated?.handled) {
              this.emit({
                kind: 'damage',
                data: {
                  executionId,
                  spellId: spell.id,
                  sourceId: this.ownerId,
                  targetId: target.id,
                  element: spell.element,
                  rawAmount: amount,
                  finalAmount: delegated.finalAmount,
                  isHealing: false,
                  isPeriodic,
                },
                position: { x: target.position.x, y: target.position.y + target.height * 0.85, z: target.position.z },
              });
            } else {
              const data = applyDamageToTarget(target, amount, spell.element, executionId, this.ownerId, isPeriodic);
              data.spellId = spell.id;
              this.emit({
                kind: 'damage',
                data,
                position: { x: target.position.x, y: target.position.y + target.height * 0.85, z: target.position.z },
              });
            }
          }
        }
      } else if (fx.type === 'healing') {
        const healMult = this.getEffectiveHealMult(spell);
        const amount = calculateScaledAmount(
          fx.magnitude,
          spell.element,
          powerMultiplier * healMult,
          falloffMultiplier,
          spell.elementalComposition,
        );
        if (amount > 0) {
          const isPlayer = target.id === this.ownerId && this.playerCombatAdapter !== null;
          if (isPlayer && this.playerCombatAdapter) {
            const healed = this.playerCombatAdapter.onHeal(amount, spell.element, this.ownerId);
            this.playerCombatAdapter.syncTarget(target);
            this.emit({
              kind: 'damage',
              data: {
                executionId,
                spellId: spell.id,
                sourceId: this.ownerId,
                targetId: target.id,
                element: spell.element,
                rawAmount: amount,
                finalAmount: healed,
                isHealing: true,
                isPeriodic: false,
              },
              position: { x: target.position.x, y: target.position.y + target.height * 0.9, z: target.position.z },
            });
          } else {
            const data = applyHealingToTarget(target, amount, spell.element, executionId, this.ownerId);
            data.spellId = spell.id;
            this.emit({
              kind: 'damage',
              data,
              position: { x: target.position.x, y: target.position.y + target.height * 0.9, z: target.position.z },
            });
          }
        }
      } else if (fx.type === 'knockback') {
        const kbMult = this.progressionMods?.elementModifiers[spell.element]?.knockbackMult ?? 1;
        const dx = target.position.x - impactOrigin.x;
        const dz = target.position.z - impactOrigin.z;
        applyKnockbackImpulse(target, dx, dz, fx.magnitude * falloffMultiplier * kbMult);
      } else if (fx.type === 'shield' && target.id === this.ownerId && this.playerCombatAdapter) {
        const shieldMult = this.getEffectiveShieldMult(spell);
        const scaledShield = calculateScaledAmount(fx.magnitude, spell.element, powerMultiplier * shieldMult);
        if (scaledShield > 0 && target.alive) {
          this.playerCombatAdapter.onShield(scaledShield, spell.element, Math.max(0.5, fx.durationSeconds), this.ownerId);
          this.playerCombatAdapter.syncTarget(target);
          this.emit({ kind: 'status_applied', targetId: target.id, type: 'shield', element: spell.element, spellId: spell.id, amount: scaledShield });
        }
      } else {
        const elMod = this.progressionMods?.elementModifiers[spell.element];
        const statusFx = elMod
          ? {
              ...fx,
              durationSeconds: fx.durationSeconds > 0 ? Math.min(12, fx.durationSeconds * elMod.statusDurationMult) : 0,
              magnitude:
                fx.type === 'slow'
                  ? Math.min(0.65, fx.magnitude * elMod.statusMagnitudeMult)
                  : fx.magnitude * elMod.statusMagnitudeMult,
            }
          : fx;
        const applied = applyStatusEffect(
          target,
          statusFx,
          spell.element,
          this.ownerId,
          this.nextStatusId++,
          powerMultiplier,
          spell.id,
          executionId,
        );
        if (applied) {
          if (target.id !== this.ownerId) {
            this.targetDamageAdapter?.onStatusApplied?.(
              target.id,
              applied.type,
              spell.element,
              applied.durationSeconds,
              applied.magnitude,
              spell.id,
              executionId,
            );
          }
          this.emit({
            kind: 'status_applied',
            targetId: target.id,
            type: applied.type,
            element: spell.element,
            spellId: spell.id,
            executionId,
          });
        }
      }
    }
  }

  private getBasePrimaryMagnitude(spell: SpellDefinition): number {
    for (let i = 0; i < spell.effects.length; i++) {
      const fx = spell.effects[i];
      if (fx.type === 'direct_damage' || fx.type === 'area_damage') {
        return fx.magnitude;
      }
    }
    return 18;
  }

  private applySecondaryZoneTick(
    spell: SpellDefinition,
    executionId: number,
    hitTargets: readonly TargetEntity[],
    powerMultiplier: number,
    areaState: ActiveAreaState,
  ): void {
    const sb = spell.secondaryBehavior;
    if (!sb) return;
    const baseMag = this.getBasePrimaryMagnitude(spell) * sb.powerRatio * 0.5;
    const zoneAmount = calculateScaledAmount(
      Math.max(4, baseMag),
      sb.element,
      powerMultiplier,
      1,
    );

    for (let i = 0; i < hitTargets.length; i++) {
      const t = hitTargets[i];
      if (zoneAmount > 0) {
        const delegated = t.id !== this.ownerId
          ? this.targetDamageAdapter?.onDamage(
              t.id,
              zoneAmount,
              sb.element,
              this.ownerId,
              true,
              'secondary_fusion',
              spell.id,
              executionId,
            )
          : undefined;
        if (delegated?.handled) {
          this.emit({
            kind: 'damage',
            data: {
              executionId,
              spellId: spell.id,
              sourceId: this.ownerId,
              targetId: t.id,
              element: sb.element,
              rawAmount: zoneAmount,
              finalAmount: delegated.finalAmount,
              isHealing: false,
              isPeriodic: true,
            },
            position: { x: t.position.x, y: t.position.y + t.height * 0.82, z: t.position.z },
          });
        } else {
          const data = applyDamageToTarget(t, zoneAmount, sb.element, executionId, this.ownerId, true);
          data.spellId = spell.id;
          this.emit({
            kind: 'damage',
            data,
            position: { x: t.position.x, y: t.position.y + t.height * 0.82, z: t.position.z },
          });
        }
      }
      if (sb.statusType && sb.statusDuration && sb.statusDuration > 0) {
        const applied = applyStatusEffect(
          t,
          {
            type: sb.statusType,
            magnitude: sb.statusMagnitude ?? (sb.statusType === 'slow' ? 0.35 : 4),
            durationSeconds: sb.statusDuration,
            tickIntervalSeconds: sb.statusType === 'burn' || sb.statusType === 'dot' ? 0.75 : 0,
            stacking: 'refresh',
            targetFilter: 'enemy',
          },
          areaState.element,
          this.ownerId,
          this.nextStatusId++,
          powerMultiplier,
          spell.id,
          executionId,
        );
        if (applied) {
          this.emit({
            kind: 'status_applied',
            targetId: t.id,
            type: applied.type,
            element: areaState.element,
            spellId: spell.id,
            executionId,
          });
        }
      }
    }
  }

  private triggerSecondaryBehavior(
    spell: SpellDefinition,
    executionId: number,
    origin: Vec3Mutable,
    fallbackDirection: Vec3Mutable,
    primaryHit: TargetEntity | null,
    powerMultiplier: number,
    targets: readonly TargetEntity[],
  ): void {
    const sb = spell.secondaryBehavior;
    if (!sb) return;

    const baseMag = this.getBasePrimaryMagnitude(spell);

    if (sb.kind === 'impact_area') {
      const center: Vec3Mutable = { x: origin.x, y: 0.08, z: origin.z };
      this.runtime.spawnSecondaryZone(
        spell,
        executionId,
        this.ownerId,
        sb.element,
        spell.element,
        center,
        sb.radius,
        sb.durationSeconds,
        sb.tickIntervalSeconds,
        powerMultiplier,
        targets,
        (s, exId, hits, _c, power, areaState) => {
          this.applySecondaryZoneTick(s, exId, hits, power, areaState);
        },
      );
      this.emit({
        kind: 'impact',
        element: sb.element,
        position: center,
        radius: sb.radius,
        isExplosion: false,
      });
      return;
    }

    if (sb.kind === 'chain_lightning') {
      const chainBonus =
        (this.progressionMods?.extraChainTargets ?? 0) +
        (this.progressionMods?.elementModifiers[sb.element]?.extraChainTargets ?? 0);
      const maxTargets = Math.max(1, sb.maxTargets + chainBonus);
      const exclude = new Set<string>();
      if (primaryHit) exclude.add(primaryHit.id);
      let currentPos: Vec3Mutable = { x: origin.x, y: Math.max(0.9, origin.y), z: origin.z };
      const arcRange = Math.max(2, sb.range);
      const chainAmount = calculateScaledAmount(
        Math.max(6, baseMag * sb.powerRatio),
        sb.element,
        powerMultiplier,
        1,
      );

      for (let jump = 0; jump < maxTargets; jump++) {
        let nearest: TargetEntity | null = null;
        let bestDist = arcRange;
        for (let i = 0; i < targets.length; i++) {
          const cand = targets[i];
          if (!cand.alive || cand.id === this.ownerId || cand.kind === 'player' || exclude.has(cand.id)) continue;
          const dist = Math.hypot(
            cand.position.x - currentPos.x,
            cand.position.y + cand.height * 0.55 - currentPos.y,
            cand.position.z - currentPos.z,
          );
          if (dist <= bestDist) {
            bestDist = dist;
            nearest = cand;
          }
        }
        if (!nearest) break;

        exclude.add(nearest.id);
        const targetPos: Vec3Mutable = {
          x: nearest.position.x,
          y: nearest.position.y + nearest.height * 0.55,
          z: nearest.position.z,
        };
        this.runtime.spawnDetachedBeam(
          spell,
          executionId,
          this.ownerId,
          sb.element,
          spell.element,
          currentPos,
          targetPos,
          0.22,
          Math.max(0.22, sb.durationSeconds),
        );
        if (chainAmount > 0) {
          const delegated = nearest.id !== this.ownerId
            ? this.targetDamageAdapter?.onDamage(
                nearest.id,
                chainAmount,
                sb.element,
                this.ownerId,
                false,
                'secondary_fusion',
                spell.id,
                executionId,
              )
            : undefined;
          if (delegated?.handled) {
            this.emit({
              kind: 'damage',
              data: {
                executionId,
                spellId: spell.id,
                sourceId: this.ownerId,
                targetId: nearest.id,
                element: sb.element,
                rawAmount: chainAmount,
                finalAmount: delegated.finalAmount,
                isHealing: false,
                isPeriodic: false,
              },
              position: { x: nearest.position.x, y: nearest.position.y + nearest.height * 0.9, z: nearest.position.z },
            });
          } else {
            const data = applyDamageToTarget(nearest, chainAmount, sb.element, executionId, this.ownerId, false);
            data.spellId = spell.id;
            this.emit({
              kind: 'damage',
              data,
              position: { x: nearest.position.x, y: nearest.position.y + nearest.height * 0.9, z: nearest.position.z },
            });
          }
        }
        if (sb.statusType && sb.statusDuration && sb.statusDuration > 0) {
          const applied = applyStatusEffect(
            nearest,
            {
              type: sb.statusType,
              magnitude: sb.statusMagnitude ?? 1,
              durationSeconds: sb.statusDuration,
              tickIntervalSeconds: 0,
              stacking: 'refresh',
              targetFilter: 'enemy',
            },
            sb.element,
            this.ownerId,
            this.nextStatusId++,
            powerMultiplier,
            spell.id,
            executionId,
          );
          if (applied) {
            this.emit({
              kind: 'status_applied',
              targetId: nearest.id,
              type: applied.type,
              element: sb.element,
              spellId: spell.id,
              executionId,
            });
          }
        }
        currentPos = targetPos;
      }
      return;
    }

    if (sb.kind === 'impact_beam') {
      const len = Math.hypot(fallbackDirection.x, fallbackDirection.y, fallbackDirection.z) || 1;
      const dir: Vec3Mutable = {
        x: fallbackDirection.x / len,
        y: fallbackDirection.y / len,
        z: fallbackDirection.z / len,
      };
      const beamStart: Vec3Mutable = { x: origin.x, y: Math.max(0.9, origin.y), z: origin.z };
      const ray = raycastSpellBeam(
        beamStart,
        dir,
        Math.max(3, sb.range),
        0.48,
        targets,
        this.colliders,
        this.ownerId,
        3,
      );
      this.runtime.spawnDetachedBeam(
        spell,
        executionId,
        this.ownerId,
        sb.element,
        spell.element,
        beamStart,
        ray.endPoint,
        0.34,
        Math.max(0.26, sb.durationSeconds),
      );
      const beamAmount = calculateScaledAmount(
        Math.max(6, baseMag * sb.powerRatio),
        sb.element,
        powerMultiplier,
        1,
      );
      for (let i = 0; i < ray.hitTargets.length; i++) {
        const hit = ray.hitTargets[i];
        if (primaryHit && hit.id === primaryHit.id) continue;
        if (beamAmount > 0) {
          const delegated = hit.id !== this.ownerId
            ? this.targetDamageAdapter?.onDamage(
                hit.id,
                beamAmount,
                sb.element,
                this.ownerId,
                false,
                'secondary_fusion',
                spell.id,
                executionId,
              )
            : undefined;
          if (delegated?.handled) {
            this.emit({
              kind: 'damage',
              data: {
                executionId,
                spellId: spell.id,
                sourceId: this.ownerId,
                targetId: hit.id,
                element: sb.element,
                rawAmount: beamAmount,
                finalAmount: delegated.finalAmount,
                isHealing: false,
                isPeriodic: false,
              },
              position: { x: hit.position.x, y: hit.position.y + hit.height * 0.85, z: hit.position.z },
            });
          } else {
            const data = applyDamageToTarget(hit, beamAmount, sb.element, executionId, this.ownerId, false);
            data.spellId = spell.id;
            this.emit({
              kind: 'damage',
              data,
              position: { x: hit.position.x, y: hit.position.y + hit.height * 0.85, z: hit.position.z },
            });
          }
        }
      }
    }
  }

  update(
    dt: number,
    ownerOrigin: Vec3Mutable,
    ownerDirection: Vec3Mutable,
    ownerCenter?: Vec3Mutable,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.cooldowns.update(dt);

    // Channeling drains mana continuously; stops cleanly if empty or max duration reached
    if (this.casting.isChanneling()) {
      const castState = this.casting.getState();
      const activeSpell = castState.spell;
      const drain = (activeSpell?.casting.channelManaPerSecond ?? 0) * dt;
      if (drain > 0 && !this.mana.consume(drain)) {
        this.cancelCast();
      } else {
        const chargeMult = this.progressionMods?.chargeSpeedMult ?? 1;
        const { channelExpired } = this.casting.update(dt * (this.casting.isCharging() ? chargeMult : 1));
        if (channelExpired && activeSpell) {
          this.runtime.stopPersistentBeams(this.ownerId);
          this.cooldowns.start(activeSpell.id, this.getEffectiveCooldown(activeSpell));
        }
      }
    } else {
      const chargeMult = this.progressionMods?.chargeSpeedMult ?? 1;
      this.casting.update(dt * (this.casting.isCharging() ? chargeMult : 1));
      // Pause mana regen slightly during active drain; otherwise regenerate smoothly
      this.mana.update(dt);
    }

    const targets = this.getTargets();

    this.projectiles.update(dt, targets, this.colliders, ownerCenter ?? ownerOrigin, (ev) => {
      if (ev.isExplosion && ev.spell.behavior.explosionRadius > 0) {
        this.runtime.spawnVisualBurst(
          ev.spell,
          ev.projectile.executionId,
          ev.projectile.ownerId,
          ev.position,
          ev.spell.behavior.explosionRadius,
          0.46,
        );
        const splashTargets = findTargetsInSphere(
          ev.position,
          ev.spell.behavior.explosionRadius,
          targets,
          ev.projectile.ownerId,
          false,
        );
        for (let i = 0; i < splashTargets.length; i++) {
          const t = splashTargets[i];
          const dist = Math.hypot(t.position.x - ev.position.x, t.position.z - ev.position.z);
          const falloff = Math.max(
            1 - ev.spell.behavior.explosionFalloff,
            1 - (dist / Math.max(0.5, ev.spell.behavior.explosionRadius)) * ev.spell.behavior.explosionFalloff,
          );
          this.applySpellEffects(ev.spell, ev.projectile.executionId, t, ev.position, ev.projectile.powerMultiplier, falloff, true, false);
        }
        this.emit({
          kind: 'impact',
          element: ev.spell.element,
          position: ev.position,
          radius: ev.spell.behavior.explosionRadius,
          isExplosion: true,
        });
      } else if (ev.directTarget) {
        this.applySpellEffects(
          ev.spell,
          ev.projectile.executionId,
          ev.directTarget,
          ev.position,
          ev.projectile.powerMultiplier,
          1,
          true,
          false,
        );
        this.emit({
          kind: 'impact',
          element: ev.spell.element,
          position: ev.position,
          radius: 0.65,
          isExplosion: false,
        });
      } else {
        this.emit({
          kind: 'impact',
          element: ev.spell.element,
          position: ev.position,
          radius: 0.55,
          isExplosion: false,
        });
      }

      if (ev.spell.secondaryBehavior) {
        this.triggerSecondaryBehavior(
          ev.spell,
          ev.projectile.executionId,
          ev.position,
          ev.projectile.velocity,
          ev.directTarget,
          ev.projectile.powerMultiplier,
          targets,
        );
      }
    });

    this.runtime.update(
      dt,
      ownerOrigin,
      ownerDirection,
      targets,
      this.colliders,
      (s, exId, hits, endPoint, power) => {
        for (let i = 0; i < hits.length; i++) {
          this.applySpellEffects(s, exId, hits[i], ownerOrigin, power, 1, false, true);
        }
        this.emit({ kind: 'impact', element: s.element, position: endPoint, radius: 0.5, isExplosion: false });
      },
      (s, exId, hits, _center, power, areaState) => {
        this.applySecondaryZoneTick(s, exId, hits, power, areaState);
      },
    );

    // Tick statuses & knockback physics on all registered targets
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      tickStatusEffects(target, dt, (t, fx, amount) => {
        const tickExecutionId = fx.executionId ?? this.nextExecutionId++;
        if (t.id === this.ownerId && this.playerCombatAdapter) {
          const finalAmt = this.playerCombatAdapter.onDamage(amount, fx.element, fx.sourceId, true);
          this.playerCombatAdapter.syncTarget(t);
          this.emit({
            kind: 'damage',
            data: {
              executionId: tickExecutionId,
              spellId: fx.spellId,
              sourceId: fx.sourceId,
              targetId: t.id,
              element: fx.element,
              rawAmount: amount,
              finalAmount: finalAmt,
              isHealing: false,
              isPeriodic: true,
            },
            position: { x: t.position.x, y: t.position.y + t.height * 0.85, z: t.position.z },
          });
          return;
        }
        const delegated = t.id !== this.ownerId
          ? this.targetDamageAdapter?.onDamage(
              t.id,
              amount,
              fx.element,
              fx.sourceId,
              true,
              'dot',
              fx.spellId,
              tickExecutionId,
            )
          : undefined;
        if (delegated?.handled) {
          this.emit({
            kind: 'damage',
            data: {
              executionId: tickExecutionId,
              spellId: fx.spellId,
              sourceId: fx.sourceId,
              targetId: t.id,
              element: fx.element,
              rawAmount: amount,
              finalAmount: delegated.finalAmount,
              isHealing: false,
              isPeriodic: true,
            },
            position: { x: t.position.x, y: t.position.y + t.height * 0.85, z: t.position.z },
          });
          return;
        }
        const data = applyDamageToTarget(t, amount, fx.element, tickExecutionId, fx.sourceId, true);
        data.spellId = fx.spellId;
        this.emit({
          kind: 'damage',
          data,
          position: { x: t.position.x, y: t.position.y + t.height * 0.85, z: t.position.z },
        });
      });
      tickTargetPhysics(target, dt, this.colliders);
    }
  }

  /**
   * Restores all non-player targets to full health, home positions, and clean statuses.
   */
  resetTargets(): void {
    this.targets.forEach((t) => {
      if (t.kind === 'player' && this.playerCombatAdapter) {
        return;
      }
      t.health = t.maxHealth;
      t.shield = 0;
      t.alive = true;
      t.statusEffects.length = 0;
      t.hitFlashTimer = 0;
      t.lastDamageTimer = 0;
      t.lastDamageText = '';
      t.velocity.x = 0;
      t.velocity.y = 0;
      t.velocity.z = 0;
      if (t.kind !== 'player') {
        t.position.x = t.homePosition.x;
        t.position.y = t.homePosition.y;
        t.position.z = t.homePosition.z;
      }
    });
    this.emit({ kind: 'targets_reset' });
  }

  resetAll(): void {
    this.cancelCast();
    this.projectiles.clear();
    this.runtime.clear();
    this.cooldowns.clear();
    this.impacts.clear();
    this.mana.reset();
    this.resetTargets();
  }

  getUiSnapshot(): MagicUiSnapshot {
    const castState = this.casting.getState();
    const cooldownMap: Record<string, { remaining: number; fraction: number }> = {};
    const spells = this.registry.list();
    for (let i = 0; i < spells.length; i++) {
      const id = spells[i].id;
      cooldownMap[id] = {
        remaining: this.cooldowns.getRemaining(id),
        fraction: this.cooldowns.getFraction(id),
      };
    }
    const playerTarget = this.targets.get(this.ownerId);
    return {
      mana: this.mana.getCurrent(),
      maxMana: this.mana.maxMana,
      selectedSpellId: this.selectedSpellId,
      castPhase: castState.phase,
      chargeFraction: castState.chargeFraction,
      cooldowns: cooldownMap,
      playerHealth: playerTarget?.health ?? 100,
      playerMaxHealth: playerTarget?.maxHealth ?? 100,
      playerShield: playerTarget?.shield ?? 0,
    };
  }
}
