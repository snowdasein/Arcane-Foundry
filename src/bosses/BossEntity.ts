import { DamageAttributionTracker, type DefeatAttribution } from '../combat/DamageAttribution';
import { calculateCombatDamage } from '../combat/DamageCalculator';
import type { WorldPoint } from '../combat/DamageTypes';
import { ShieldSystem } from '../combat/ShieldSystem';
import type { EnemyTargetView } from '../enemies/EnemyTypes';
import type { ElementId, StatusEffectType, TargetEntity } from '../magic/types';
import { getTargetSpeedMultiplier } from '../magic/MagicEffects';
import { shortestAngleDelta } from '../player/state';
import { resolveCircleVsCollider, type ArenaCollider } from '../world/colliders';
import { BossAbilitySystem } from './BossAbilitySystem';
import { BossAttackSystem } from './BossAttackSystem';
import { BossDefenseSystem } from './BossDefenseSystem';
import { BossHealthSystem } from './BossHealthSystem';
import { BossPerceptionSystem } from './BossPerceptionSystem';
import { BossPhaseController } from './BossPhaseController';
import { BossStateMachine } from './BossStateMachine';
import { BossTargetingSystem } from './BossTargetingSystem';
import { BossTransitionSystem } from './BossTransitionSystem';
import type {
  BossAttackDefinition,
  BossConfig,
  BossDamageInput,
  BossDamageResult,
  BossPhaseDefinition,
} from './BossTypes';

export interface BossUpdateCallbacks {
  onActivated: (boss: BossEntity) => void;
  onAttackStarted: (boss: BossEntity, attack: BossAttackDefinition) => void;
  onMeleeHit: (boss: BossEntity, attack: BossAttackDefinition, damage: number) => void;
  onSpawnProjectile: (boss: BossEntity, attack: BossAttackDefinition, aimPoint: WorldPoint, angleOffsetRad: number, damage: number) => void;
  onSpawnBeam: (boss: BossEntity, attack: BossAttackDefinition, origin: WorldPoint, dir: WorldPoint, damage: number) => void;
  onSpawnAreaZones: (boss: BossEntity, attack: BossAttackDefinition, playerPos: WorldPoint, damageMultiplier: number) => void;
  onSpawnWave: (boss: BossEntity, attack: BossAttackDefinition, center: WorldPoint, damageMultiplier: number, overrideTelegraph?: number, overrideDamage?: number, overrideRadius?: number) => void;
  onPhaseTransitionStarted: (boss: BossEntity, nextPhase: BossPhaseDefinition) => void;
  onPhaseChanged: (boss: BossEntity, newPhase: BossPhaseDefinition) => void;
  onEnraged: (boss: BossEntity, phase: BossPhaseDefinition) => void;
  onShieldActivated: (boss: BossEntity) => void;
  onCoreExposed: (boss: BossEntity) => void;
  onDefeated: (boss: BossEntity) => void;
}

/**
 * Self-contained multi-phase boss simulation entity.
 * Reuses Phase 6 DamageCalculator & ShieldSystem, Phase 7 targeting/LOS helpers,
 * and exposes a synchronized MagicCore TargetEntity (`kind: 'monster'`).
 */
export class BossEntity {
  public readonly config: BossConfig;
  public readonly health: BossHealthSystem;
  public readonly defense: BossDefenseSystem;
  public readonly shields: ShieldSystem;
  public readonly fsm: BossStateMachine;
  public readonly phases: BossPhaseController;
  public readonly transition: BossTransitionSystem;
  public readonly attacks: BossAttackSystem;
  public readonly abilities: BossAbilitySystem;
  public readonly perception: BossPerceptionSystem;
  public readonly targeting: BossTargetingSystem;
  public readonly target: TargetEntity;

  public readonly position: WorldPoint;
  public readonly velocity: WorldPoint = { x: 0, y: 0, z: 0 };
  public yaw = 0;
  public speed = 0;
  public animPhase = 0;
  public staggerTimer = 0;
  public deathElapsedSeconds = 0;
  public introRemainingSeconds = 0;

  private defeatDispatched = false;
  private readonly attribution = new DamageAttributionTracker();
  private strafeSign = 1;
  private strafeTimer = 3.2;
  private readonly aimScratch: WorldPoint = { x: 0, y: 0, z: 0 };
  private readonly originScratch: WorldPoint = { x: 0, y: 2.5, z: 0 };
  private readonly beamDirScratch: WorldPoint = { x: 0, y: 0, z: 1 };

  constructor(config: BossConfig) {
    this.config = config;
    this.position = { ...config.arena.bossSpawn };
    this.yaw = config.arena.bossYaw;

    this.health = new BossHealthSystem(config.maxHealth);
    this.defense = new BossDefenseSystem({
      armor: config.baseArmor,
      damageReduction: config.baseDamageReduction,
      resistances: config.resistances,
      exposedArmorMultiplier: config.mechanic.exposedArmorMultiplier,
    });
    this.shields = new ShieldSystem(config.maxShieldCapacity);
    this.fsm = new BossStateMachine('inactive');
    this.phases = new BossPhaseController(config.phases);
    this.transition = new BossTransitionSystem();
    this.attacks = new BossAttackSystem(config.attacks);
    this.abilities = new BossAbilitySystem(config);
    this.perception = new BossPerceptionSystem(config.height * 0.65, 0.12);
    this.targeting = new BossTargetingSystem();

    this.target = {
      id: `boss_${config.id}`,
      name: config.name,
      kind: 'monster',
      position: { ...this.position },
      homePosition: { ...config.arena.bossSpawn },
      velocity: { x: 0, y: 0, z: 0 },
      radius: config.radius,
      height: config.height,
      maxHealth: this.health.getMax(),
      health: this.health.getCurrent(),
      shield: 0,
      alive: true,
      statusEffects: [],
      hitFlashTimer: 0,
      lastDamageText: '',
      lastDamageIsHeal: false,
      lastDamageTimer: 0,
    };
  }

  startIntro(): void {
    this.fsm.transition('intro');
    this.introRemainingSeconds = Math.max(0.2, this.config.introDurationSeconds);
    this.syncToTargetEntity();
  }

  isAlive(): boolean {
    return this.health.isAlive() && !this.fsm.isDeadOrDefeated();
  }

  syncToTargetEntity(): void {
    this.target.position.x = this.position.x;
    this.target.position.y = this.position.y;
    this.target.position.z = this.position.z;
    this.target.maxHealth = this.health.getMax();
    this.target.health = this.health.getCurrent();
    this.target.shield = this.shields.getTotal();
    this.target.alive = this.isAlive();
  }

  getDefeatAttribution(): DefeatAttribution {
    return this.attribution.resolveDefeatAttribution();
  }

  applyDamage(input: BossDamageInput): BossDamageResult {
    // Update invulnerability & core exposure state before calculating damage
    this.defense.setInvulnerable(this.transition.isInvulnerable() || this.fsm.getState() === 'intro');
    this.defense.setCoreExposed(this.abilities.isCoreExposed());

    const breakdown = calculateCombatDamage(
      {
        rawAmount: input.rawAmount,
        element: input.element,
        category: input.category,
        sourceId: input.sourceId,
        ignoreArmor: input.ignoreArmor,
        ignoreShield: input.ignoreShield,
        timestampMs: input.timestampMs,
      },
      this.defense.getProfile(),
      { isDead: !this.isAlive() },
    );

    if (breakdown.blockedByImmunity) {
      this.target.lastDamageText = 'IMMUNE';
      this.target.lastDamageIsHeal = false;
      this.target.lastDamageTimer = 0.85;
      return {
        applied: false,
        blockedByInvulnerability: true,
        finalAmount: 0,
        shieldAbsorbed: 0,
        healthLost: 0,
        wasResisted: false,
        wasVulnerable: false,
        brokeShield: false,
        triggeredStagger: false,
        triggeredDeath: false,
        remainingHealth: this.health.getCurrent(),
        remainingShield: this.shields.getTotal(),
      };
    }

    if (breakdown.invalidInput || breakdown.blockedByDeath || breakdown.finalAmount <= 0) {
      return {
        applied: false,
        blockedByInvulnerability: false,
        finalAmount: 0,
        shieldAbsorbed: 0,
        healthLost: 0,
        wasResisted: breakdown.wasResisted,
        wasVulnerable: breakdown.wasVulnerable,
        brokeShield: false,
        triggeredStagger: false,
        triggeredDeath: false,
        remainingHealth: this.health.getCurrent(),
        remainingShield: this.shields.getTotal(),
      };
    }

    // Apply vulnerability multiplier during stagger / core exposure / quench
    const vulnMult = this.abilities.getVulnerabilityMultiplier();
    let adjusted = Math.max(1, Math.round(breakdown.finalAmount * vulnMult));
    let shieldAbsorbed = 0;
    let brokeShield = false;

    if (!input.ignoreShield && this.shields.getTotal() > 0) {
      const abs = this.shields.absorb(adjusted);
      shieldAbsorbed = abs.absorbed;
      adjusted = abs.unabsorbed;
      brokeShield = abs.brokenShields.length > 0;
    }

    const loss = adjusted > 0 ? this.health.applyLoss(adjusted) : { lost: 0, died: false };
    let triggeredStagger = false;

    if (brokeShield && this.abilities.onShieldBroken()) {
      triggeredStagger = this.triggerStagger(this.config.mechanic.windowDurationSeconds * 0.72);
    }
    if (!loss.died && this.abilities.onIncomingElementHit(input.element, breakdown.finalAmount)) {
      triggeredStagger = this.triggerStagger(this.config.mechanic.windowDurationSeconds) || triggeredStagger;
    }

    this.target.hitFlashTimer = input.category === 'dot' ? 0.1 : 0.2;
    this.target.lastDamageText =
      shieldAbsorbed > 0 && loss.lost === 0
        ? `SHD -${shieldAbsorbed}`
        : vulnMult > 1.05 || breakdown.wasVulnerable
          ? `-${adjusted}!`
          : `-${adjusted}`;
    this.target.lastDamageIsHeal = false;
    this.target.lastDamageTimer = 1.0;

    const totalAppliedDamage = loss.lost + shieldAbsorbed;
    this.attribution.record(
      input.sourceId,
      input.element,
      input.category,
      totalAppliedDamage,
      Boolean(input.isPeriodic || input.category === 'dot'),
      loss.died,
      input.spellId,
      input.executionId,
    );

    if (loss.died) {
      this.handleDeath();
    }

    this.syncToTargetEntity();
    return {
      applied: true,
      blockedByInvulnerability: false,
      finalAmount: loss.lost + shieldAbsorbed,
      shieldAbsorbed,
      healthLost: loss.lost,
      wasResisted: breakdown.wasResisted,
      wasVulnerable: breakdown.wasVulnerable || vulnMult > 1.05,
      brokeShield,
      triggeredStagger,
      triggeredDeath: loss.died,
      remainingHealth: this.health.getCurrent(),
      remainingShield: this.shields.getTotal(),
    };
  }

  onStatusApplied(statusType: StatusEffectType, element: ElementId): void {
    if (!this.isAlive() || this.transition.isActive()) return;
    // Bosses resist permanent CC lock but reward elemental counterplay & freeze/stun bursts
    if (statusType === 'stun' || statusType === 'freeze') {
      if (this.attacks.interrupt(false)) {
        this.triggerStagger(1.0);
      }
    }
    if (element === 'water' || element === 'ice') {
      if (this.abilities.onIncomingElementHit(element, 14)) {
        this.triggerStagger(this.config.mechanic.windowDurationSeconds);
      }
    }
  }

  triggerStagger(durationSeconds: number): boolean {
    if (!this.isAlive() || this.transition.isActive()) return false;
    this.attacks.interrupt(true);
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.staggerTimer = Math.max(this.staggerTimer, Math.min(4.0, Math.max(0.5, durationSeconds)));
    this.fsm.transition('staggered');
    return true;
  }

  private handleDeath(): void {
    this.attacks.interrupt(true);
    this.transition.reset();
    this.shields.clear();
    this.defense.setInvulnerable(false);
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.target.statusEffects.length = 0;
    this.target.alive = false;
    this.fsm.transition('defeated');
    this.deathElapsedSeconds = 0;
  }

  update(
    dt: number,
    playerTarget: EnemyTargetView,
    colliders: readonly ArenaCollider[],
    callbacks: BossUpdateCallbacks,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.health.update(dt);
    this.shields.update(dt);
    this.fsm.update(dt);
    this.perception.update(dt, this.position, playerTarget, colliders);

    // Death lifecycle
    if (this.fsm.isDeadOrDefeated()) {
      this.deathElapsedSeconds += dt;
      if (!this.defeatDispatched) {
        this.defeatDispatched = true;
        callbacks.onDefeated(this);
      }
      if (this.fsm.getState() === 'defeated' && this.deathElapsedSeconds >= 1.8) {
        this.fsm.transition('dead');
      }
      this.syncToTargetEntity();
      return;
    }

    // Intro sequence
    if (this.fsm.getState() === 'intro') {
      this.introRemainingSeconds -= dt;
      this.yaw = this.targeting.computeYawToward(this.position, playerTarget.position);
      if (this.introRemainingSeconds <= 0) {
        this.fsm.transition('chase');
        this.defense.setInvulnerable(false);
        callbacks.onActivated(this);
      }
      this.syncToTargetEntity();
      return;
    }

    this.phases.update(dt);

    // Active phase transition window (deterministic, invulnerable if configured)
    if (this.transition.isActive()) {
      const done = this.transition.update(dt);
      this.defense.setInvulnerable(this.transition.isInvulnerable());
      if (done.completed && done.phase) {
        this.phases.commitTransition(done.phase.phase);
        this.defense.setArmor(done.phase.armor);
        this.defense.setInvulnerable(false);
        this.attacks.setCooldownMultiplier(done.phase.cooldownMultiplier);

        // Emit radial burst wave on phase shift completion (clearly telegraphed & dodgeable)
        if (done.phase.transitionBurstDamage > 0 && done.phase.transitionBurstRadius > 0) {
          callbacks.onSpawnWave(
            this,
            {
              ...this.config.attacks[0],
              id: `phase_burst_${done.phase.phase}`,
              label: `${done.phase.label} Pulse`,
              kind: 'expanding_wave',
              element: done.phase.transitionBurstElement,
              waveSpeed: 7.2,
              waveThickness: 1.4,
              activeSeconds: 1.5,
            },
            { x: this.position.x, y: 0.08, z: this.position.z },
            1.0,
            0.25,
            done.phase.transitionBurstDamage,
            done.phase.transitionBurstRadius,
          );
        }

        if (done.phase.isEnraged) {
          this.fsm.transition('enraged');
          callbacks.onEnraged(this, done.phase);
        } else {
          this.fsm.transition('chase');
        }
        callbacks.onPhaseChanged(this, done.phase);
      }
      this.syncToTargetEntity();
      return;
    }

    // Check deterministic threshold / time-based next phase transition
    const pendingPhase = this.phases.checkPendingTransition(
      this.health.getFraction(),
      this.transition.isActive(),
    );
    if (pendingPhase) {
      this.attacks.interrupt(true);
      this.velocity.x = 0;
      this.velocity.z = 0;
      this.staggerTimer = 0;
      this.transition.begin(pendingPhase);
      this.defense.setInvulnerable(pendingPhase.transitionInvulnerable);
      this.fsm.transition('transitioning');
      callbacks.onPhaseTransitionStarted(this, pendingPhase);
      this.syncToTargetEntity();
      return;
    }

    // Update signature mechanic & shield rotations
    const abUpdate = this.abilities.update(
      dt,
      playerTarget.alive,
      this.shields,
      this.phases.getCurrentPhaseNumber(),
      this.transition.isActive(),
    );
    this.defense.setCoreExposed(this.abilities.isCoreExposed());
    if (abUpdate.shieldActivated) {
      callbacks.onShieldActivated(this);
    }

    // Stagger pause
    if (this.fsm.getState() === 'staggered') {
      this.staggerTimer = Math.max(0, this.staggerTimer - dt);
      if (this.staggerTimer <= 0) {
        this.fsm.transition('chase');
      }
      this.syncToTargetEntity();
      return;
    }

    const currentPhaseDef = this.phases.getCurrentPhase();
    const dmgMult = currentPhaseDef.damageMultiplier;
    const moveMult = currentPhaseDef.moveSpeedMultiplier * getTargetSpeedMultiplier(this.target);
    const dist = this.perception.getDistance();

    // Advance active attack phases
    const atkStep = this.attacks.update(dt);
    if (atkStep.enteredActive && atkStep.attack) {
      const atk = atkStep.attack;
      if (atk.grantsShieldAmount && atk.grantsShieldAmount > 0 && this.shields.getTotal() <= 0) {
        this.shields.grant({
          amount: atk.grantsShieldAmount,
          durationSeconds: this.config.mechanic.shieldDurationSeconds,
          sourceId: `${this.config.id}_atk_shield`,
          label: this.config.mechanic.label,
          element: atk.element,
        });
        callbacks.onShieldActivated(this);
      }
      if (atk.kind === 'melee') {
        if (
          playerTarget.alive &&
          this.targeting.isWithinMeleeCone(
            this.position,
            this.yaw,
            playerTarget.position,
            atk.range,
            atk.coneHalfAngleRad,
          )
        ) {
          callbacks.onMeleeHit(this, atk, Math.round(atk.damage * dmgMult));
        }
      } else if (atk.kind === 'projectile_volley' || atk.kind === 'homing_projectile') {
        this.originScratch.x = this.position.x;
        this.originScratch.y = this.position.y + this.config.height * 0.58;
        this.originScratch.z = this.position.z;
        this.targeting.computePredictedAimPoint(
          this.originScratch,
          playerTarget,
          atk.projectileSpeed,
          this.aimScratch,
          0.45,
        );
        const count = Math.max(1, atk.projectileCount);
        for (let p = 0; p < count; p++) {
          const frac = count === 1 ? 0 : p / (count - 1) - 0.5;
          callbacks.onSpawnProjectile(
            this,
            atk,
            this.aimScratch,
            frac * atk.spreadAngleRad,
            Math.round(atk.damage * dmgMult),
          );
        }
      } else if (atk.kind === 'beam') {
        this.originScratch.x = this.position.x;
        this.originScratch.y = this.position.y + this.config.height * 0.56;
        this.originScratch.z = this.position.z;
        this.beamDirScratch.x = Math.sin(this.yaw);
        this.beamDirScratch.y = 0;
        this.beamDirScratch.z = Math.cos(this.yaw);
        callbacks.onSpawnBeam(
          this,
          atk,
          this.originScratch,
          this.beamDirScratch,
          Math.round(atk.damage * dmgMult),
        );
      } else if (atk.kind === 'area_zone') {
        callbacks.onSpawnAreaZones(this, atk, playerTarget.position, dmgMult);
      } else if (atk.kind === 'expanding_wave') {
        callbacks.onSpawnWave(
          this,
          atk,
          { x: this.position.x, y: 0.08, z: this.position.z },
          dmgMult,
        );
      }
    }

    if (atkStep.finished && this.isAlive()) {
      if (atkStep.attack?.exposesCoreAfter) {
        this.abilities.triggerCoreExposure();
        this.defense.setCoreExposed(true);
        callbacks.onCoreExposed(this);
      }
      this.fsm.transition('chase');
    }

    // Steering & attack selection
    let wishX = 0;
    let wishZ = 0;
    let targetSpeed = 0;
    const yawToPlayer = this.targeting.computeYawToward(this.position, playerTarget.position);

    if (this.attacks.isBusy()) {
      // Lock yaw slightly during beam telegraph so player can dodge sideways reliably
      const activeAtk = this.attacks.getActiveAttack();
      const shouldTurn =
        activeAtk?.kind !== 'beam' || this.attacks.getPhase() === 'preparation';
      if (shouldTurn) {
        const delta = shortestAngleDelta(this.yaw, yawToPlayer);
        this.yaw += delta * (1 - Math.exp(-this.config.turnSpeedRadPerSec * dt));
      }
    } else if (playerTarget.alive) {
      const delta = shortestAngleDelta(this.yaw, yawToPlayer);
      this.yaw += delta * (1 - Math.exp(-this.config.turnSpeedRadPerSec * dt));

      const chosen = this.attacks.pickNextAttack(dist, currentPhaseDef.phase);
      if (chosen && this.fsm.canStartAttackOrCast()) {
        const isCast =
          chosen.kind === 'projectile_volley' ||
          chosen.kind === 'homing_projectile' ||
          chosen.kind === 'beam';
        if (this.fsm.transition(isCast ? 'cast' : 'attack') && this.attacks.beginAttack(chosen)) {
          callbacks.onAttackStarted(this, chosen);
        }
      } else {
        if (dist < this.config.preferredMinRange) {
          this.fsm.transition('reposition');
          wishX = this.position.x - playerTarget.position.x;
          wishZ = this.position.z - playerTarget.position.z;
          targetSpeed = this.config.baseSpeed * 0.85 * moveMult;
        } else if (dist > this.config.preferredMaxRange) {
          this.fsm.transition('chase');
          wishX = playerTarget.position.x - this.position.x;
          wishZ = playerTarget.position.z - this.position.z;
          targetSpeed = this.config.baseSpeed * moveMult;
        } else {
          this.fsm.transition('chase');
          const dx = playerTarget.position.x - this.position.x;
          const dz = playerTarget.position.z - this.position.z;
          wishX = -dz * this.strafeSign;
          wishZ = dx * this.strafeSign;
          targetSpeed = this.config.baseSpeed * 0.65 * moveMult;
        }
      }
    }

    // Apply smooth movement + arena boundary + pillar sliding
    const wishLen = Math.hypot(wishX, wishZ);
    const nx = wishLen > 1e-4 ? wishX / wishLen : 0;
    const nz = wishLen > 1e-4 ? wishZ / wishLen : 0;
    const accel = wishLen > 0.05 ? 9.5 : 12.0;
    const vxT = nx * targetSpeed;
    const vzT = nz * targetSpeed;
    const dvx = vxT - this.velocity.x;
    const dvz = vzT - this.velocity.z;
    const dvLen = Math.hypot(dvx, dvz);
    if (dvLen <= accel * dt || dvLen < 1e-5) {
      this.velocity.x = vxT;
      this.velocity.z = vzT;
    } else {
      const s = (accel * dt) / dvLen;
      this.velocity.x += dvx * s;
      this.velocity.z += dvz * s;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y = 0;

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < colliders.length; i++) {
        resolveCircleVsCollider(this.position, this.config.radius, 0, colliders[i]);
      }
      const maxR = Math.max(2, this.config.arena.radius - this.config.radius * 0.7);
      const rDist = Math.hypot(this.position.x, this.position.z);
      if (rDist > maxR && rDist > 1e-5) {
        const sc = maxR / rDist;
        this.position.x *= sc;
        this.position.z *= sc;
      }
    }

    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.animPhase += dt * (this.speed > 0.35 ? this.speed * 1.4 : 1.5);
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeSign = -this.strafeSign;
      this.strafeTimer = 3.0 + Math.random() * 1.8;
    }
    this.syncToTargetEntity();
  }
}
