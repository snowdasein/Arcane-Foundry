import { DamageAttributionTracker, type DefeatAttribution } from '../combat/DamageAttribution';
import type { WorldPoint } from '../combat/DamageTypes';
import type { ElementId, StatusEffectType, TargetEntity } from '../magic/types';
import { getTargetSpeedMultiplier } from '../magic/MagicEffects';
import type { ArenaCollider } from '../world/colliders';
import { EnemyAbilitySystem } from './EnemyAbilitySystem';
import { EnemyAttackSystem } from './EnemyAttackSystem';
import { EnemyDamageSystem } from './EnemyDamageSystem';
import { EnemyDefenseSystem } from './EnemyDefenseSystem';
import { EnemyHealthSystem } from './EnemyHealthSystem';
import { EnemyMovementSystem } from './EnemyMovementSystem';
import { EnemyPerceptionSystem } from './EnemyPerceptionSystem';
import { EnemyStateMachine } from './EnemyStateMachine';
import { EnemyTargetingSystem } from './EnemyTargetingSystem';
import type {
  EnemyArchetypeConfig,
  EnemyAttackDefinition,
  EnemyDamageInput,
  EnemyDamageResult,
  EnemyInspectionSnapshot,
  EnemyTargetView,
} from './EnemyTypes';

export interface EnemyAttackCallbacks {
  onMeleeHit: (enemy: EnemyEntity, attack: EnemyAttackDefinition) => void;
  onSpawnProjectile: (enemy: EnemyEntity, attack: EnemyAttackDefinition, aimPoint: WorldPoint) => void;
  onSpawnAreaTelegraph: (enemy: EnemyEntity, attack: EnemyAttackDefinition, center: WorldPoint) => void;
  onDefeated: (enemy: EnemyEntity) => void;
  onAttackStarted?: (enemy: EnemyEntity, attack: EnemyAttackDefinition) => void;
  onAttackInterrupted?: (enemy: EnemyEntity, attack: EnemyAttackDefinition) => void;
  onShieldActivated?: (enemy: EnemyEntity) => void;
}

/**
 * Self-contained simulation entity coordinating perception, FSM, movement,
 * attacks, defensive abilities, shared combat math, and MagicCore TargetEntity sync.
 */
export class EnemyEntity {
  public readonly id: string;
  public readonly config: EnemyArchetypeConfig;
  public readonly spawnPosition: WorldPoint;
  public readonly health: EnemyHealthSystem;
  public readonly defense: EnemyDefenseSystem;
  public readonly damage: EnemyDamageSystem;
  public readonly fsm: EnemyStateMachine;
  public readonly perception: EnemyPerceptionSystem;
  public readonly targeting: EnemyTargetingSystem;
  public readonly movement: EnemyMovementSystem;
  public readonly attacks: EnemyAttackSystem;
  public readonly abilities: EnemyAbilitySystem;
  public readonly target: TargetEntity;

  public readonly position: WorldPoint;
  public readonly velocity: WorldPoint = { x: 0, y: 0, z: 0 };
  public readonly yawRef = { value: 0 };
  public deathElapsedSeconds = 0;
  public staggerTimer = 0;
  public speed = 0;
  public animPhase = 0;
  public lastDistanceToPlayer = 999;

  private defeatDispatched = false;
  private readonly attribution = new DamageAttributionTracker();
  private readonly patrolScratch: WorldPoint = { x: 0, y: 0, z: 0 };
  private readonly aimScratch: WorldPoint = { x: 0, y: 0, z: 0 };
  private readonly attackOriginScratch: WorldPoint = { x: 0, y: 1.4, z: 0 };
  private pendingAttackStart: EnemyAttackDefinition | null = null;

  constructor(id: string, config: EnemyArchetypeConfig, spawn: WorldPoint, initialYaw = 0) {
    this.id = id;
    this.config = config;
    this.spawnPosition = {
      x: Number.isFinite(spawn.x) ? spawn.x : 0,
      y: 0,
      z: Number.isFinite(spawn.z) ? spawn.z : -4,
    };
    this.position = { ...this.spawnPosition };
    this.yawRef.value = Number.isFinite(initialYaw) ? initialYaw : 0;

    this.health = new EnemyHealthSystem(config.maxHealth);
    this.defense = new EnemyDefenseSystem({
      armor: config.armor,
      damageReduction: config.damageReduction,
      resistances: config.resistances,
    });
    this.damage = new EnemyDamageSystem(this.health, this.defense, config.maxShieldCapacity);
    this.fsm = new EnemyStateMachine('patrol');
    this.perception = new EnemyPerceptionSystem(config.perception);
    this.targeting = new EnemyTargetingSystem();
    this.movement = new EnemyMovementSystem(config.movement, config.radius);
    this.attacks = new EnemyAttackSystem(config.attacks);
    this.abilities = new EnemyAbilitySystem(config);

    // Synchronized MagicCore TargetEntity so all player spells & fused spells hit cleanly
    this.target = {
      id,
      name: config.displayName,
      kind: 'monster',
      position: { ...this.position },
      homePosition: { ...this.spawnPosition },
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

  isAlive(): boolean {
    return this.health.isAlive() && !this.fsm.isDead();
  }

  getYaw(): number {
    return this.yawRef.value;
  }

  syncToTargetEntity(): void {
    this.target.position.x = this.position.x;
    this.target.position.y = this.position.y;
    this.target.position.z = this.position.z;
    this.target.maxHealth = this.health.getMax();
    this.target.health = this.health.getCurrent();
    this.target.shield = this.damage.shields.getTotal();
    this.target.alive = this.isAlive();
  }

  getDefeatAttribution(): DefeatAttribution {
    return this.attribution.resolveDefeatAttribution();
  }

  /**
   * Routes incoming damage through EnemyDamageSystem (shared Phase 6 calculator + ShieldSystem).
   */
  applyDamage(input: EnemyDamageInput, attackerPos?: WorldPoint): EnemyDamageResult {
    const res = this.damage.applyDamage(input);
    if (!res.applied) return res;

    this.attribution.record(
      input.sourceId,
      input.element,
      input.category,
      res.finalAmount,
      Boolean(input.isPeriodic || input.category === 'dot'),
      res.triggeredDeath,
      input.spellId,
      input.executionId,
    );

    this.target.hitFlashTimer = input.category === 'dot' ? 0.14 : 0.24;
    this.target.lastDamageText =
      res.shieldAbsorbed > 0 && res.healthLost === 0
        ? 'ABSORB'
        : res.wasVulnerable
          ? `-${res.finalAmount}!`
          : `-${res.finalAmount}`;
    this.target.lastDamageIsHeal = false;
    this.target.lastDamageTimer = 1.05;

    if (input.category !== 'dot' && res.healthLost > 0 && this.isAlive()) {
      this.staggerTimer = Math.max(this.staggerTimer, 0.16);
    }

    if (attackerPos && this.isAlive()) {
      this.perception.notifyThreat(attackerPos);
    }

    if (res.triggeredDeath) {
      this.handleDeath();
    }

    this.syncToTargetEntity();
    return res;
  }

  /**
   * Notifies the AI state machine when MagicCore applies stun/freeze/burn/slow/dot.
   */
  onStatusApplied(
    statusType: StatusEffectType,
    _element: ElementId,
    callbacks?: Pick<EnemyAttackCallbacks, 'onAttackInterrupted'>,
  ): void {
    if (!this.isAlive()) return;
    if (statusType === 'stun' || statusType === 'freeze') {
      const activeAtk = this.attacks.getActiveAttack();
      const interrupted = this.attacks.interrupt(statusType === 'freeze');
      if (interrupted && activeAtk) {
        callbacks?.onAttackInterrupted?.(this, activeAtk);
      }
      this.fsm.transition(statusType === 'freeze' ? 'frozen' : 'stunned');
      this.movement.stop(this.velocity);
      this.staggerTimer = Math.max(this.staggerTimer, 0.28);
    } else if (statusType === 'burn' && this.fsm.canAct() && !this.attacks.isBusy()) {
      this.fsm.transition('burning');
    }
  }

  private hasActiveStatus(type: StatusEffectType): boolean {
    for (let i = 0; i < this.target.statusEffects.length; i++) {
      const fx = this.target.statusEffects[i];
      if (fx.type === type && fx.remainingSeconds > 0) return true;
    }
    return false;
  }

  private handleDeath(): void {
    this.attacks.interrupt(true);
    this.movement.stop(this.velocity);
    this.target.statusEffects.length = 0;
    this.target.velocity.x = 0;
    this.target.velocity.y = 0;
    this.target.velocity.z = 0;
    this.target.alive = false;
    this.fsm.transition('dead');
    this.deathElapsedSeconds = 0;
  }

  update(
    dt: number,
    playerTarget: EnemyTargetView,
    colliders: readonly ArenaCollider[],
    separationX: number,
    separationZ: number,
    callbacks: EnemyAttackCallbacks,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.health.update(dt);
    this.damage.update(dt);
    this.fsm.update(dt);
    if (this.staggerTimer > 0) {
      this.staggerTimer = Math.max(0, this.staggerTimer - dt);
    }

    if (this.fsm.isDead()) {
      this.deathElapsedSeconds += dt;
      if (!this.defeatDispatched) {
        this.defeatDispatched = true;
        callbacks.onDefeated(this);
      }
      this.syncToTargetEntity();
      return;
    }

    // Absorb knockback velocity deposited onto TargetEntity by Wind Blast / explosives
    if (Math.abs(this.target.velocity.x) > 0.05 || Math.abs(this.target.velocity.z) > 0.05) {
      this.velocity.x += this.target.velocity.x * 0.65;
      this.velocity.z += this.target.velocity.z * 0.65;
      this.target.velocity.x = 0;
      this.target.velocity.z = 0;
    }

    // Sync CC states deterministically from MagicCore statusEffects
    const isFrozen = this.hasActiveStatus('freeze');
    const isStunned = this.hasActiveStatus('stun');
    const isBurning = this.hasActiveStatus('burn');

    if (isFrozen) {
      this.fsm.transition('frozen');
      this.attacks.interrupt(true);
      this.movement.stop(this.velocity);
      this.speed = 0;
      this.syncToTargetEntity();
      return;
    }
    if (isStunned) {
      this.fsm.transition('stunned');
      this.attacks.interrupt(true);
      this.movement.stop(this.velocity);
      this.speed = 0;
      this.syncToTargetEntity();
      return;
    }
    if (this.fsm.getState() === 'frozen' || this.fsm.getState() === 'stunned') {
      this.fsm.transition(this.perception.isTargetDetected() ? 'chase' : 'idle');
    }

    // Perception update (interval-throttled, respects walls and FOV)
    const perception = this.perception.update(
      dt,
      this.position,
      this.yawRef.value,
      playerTarget,
      colliders,
    );
    const dist = perception.distance;
    this.lastDistanceToPlayer = dist;

    // Trigger Void Warden defensive shield rotation when engaged
    if (
      this.perception.isTargetDetected() &&
      this.abilities.update(dt, true, this.damage, this.health.getFraction())
    ) {
      callbacks.onShieldActivated?.(this);
    }

    // Advance active attack phases
    const atkStep = this.attacks.update(dt);
    if (atkStep.enteredActive && atkStep.attack) {
      const atk = atkStep.attack;
      if (atk.kind === 'melee') {
        if (
          playerTarget.alive &&
          this.targeting.isWithinMeleeCone(
            this.position,
            this.yawRef.value,
            playerTarget.position,
            atk.range,
            atk.coneHalfAngleRad,
          )
        ) {
          callbacks.onMeleeHit(this, atk);
        }
      } else if (atk.kind === 'projectile') {
        this.attackOriginScratch.x = this.position.x;
        this.attackOriginScratch.y = this.position.y + this.config.perception.eyeHeight;
        this.attackOriginScratch.z = this.position.z;
        this.targeting.computePredictedAimPoint(
          this.attackOriginScratch,
          playerTarget,
          atk.projectileSpeed,
          this.aimScratch,
        );
        callbacks.onSpawnProjectile(this, atk, this.aimScratch);
      } else if (atk.kind === 'area') {
        callbacks.onSpawnAreaTelegraph(this, atk, {
          x: this.position.x,
          y: 0.06,
          z: this.position.z,
        });
      }
    }

    if (atkStep.finished && this.isAlive()) {
      this.fsm.transition(this.perception.isTargetDetected() ? 'chase' : 'returning');
    }

    const speedMult = getTargetSpeedMultiplier(this.target);
    const movCfg = this.config.movement;
    let wishX = 0;
    let wishZ = 0;
    let targetSpeed = 0;
    let faceYaw: number | null = null;

    if (this.attacks.isBusy()) {
      // Face player smoothly during preparation/telegraph; hold ground
      if (this.perception.isTargetDetected() && this.attacks.getPhase() !== 'recovery') {
        faceYaw = this.targeting.computeYawToward(this.position, playerTarget.position);
      }
    } else if (this.perception.isTargetDetected() && playerTarget.alive) {
      const yawToPlayer = this.targeting.computeYawToward(this.position, playerTarget.position);
      faceYaw = yawToPlayer;

      if (this.perception.hasLineOfSight()) {
        const curState = this.fsm.getState();
        if (curState === 'patrol' || curState === 'idle' || curState === 'investigate' || curState === 'returning') {
          this.fsm.transition('chase');
        }
        const dangerouslyClose =
          movCfg.preferredMinRange >= 4 && dist < movCfg.preferredMinRange * 0.65;
        // Attempt attack / cast if ready and in range (unless ranged enemy is cornered close)
        const chosen = dangerouslyClose ? null : this.attacks.pickReadyAttack(dist);
        if (chosen && this.fsm.canStartAttackOrCast()) {
          if (this.fsm.transition(chosen.kind === 'projectile' ? 'cast' : 'attack') && this.attacks.beginAttack(chosen)) {
            this.pendingAttackStart = chosen;
          }
        } else if (dist < movCfg.preferredMinRange) {
          // Too close (especially Elemental Arcanist) — retreat & strafe
          this.fsm.transition('evade');
          const dx = this.position.x - playerTarget.position.x;
          const dz = this.position.z - playerTarget.position.z;
          const sSign = this.movement.getStrafeSign();
          wishX = dx - dz * 0.45 * sSign;
          wishZ = dz + dx * 0.45 * sSign;
          targetSpeed = movCfg.retreatSpeed;
        } else if (dist > movCfg.preferredMaxRange) {
          // Close distance
          this.fsm.transition(isBurning ? 'burning' : 'chase');
          wishX = playerTarget.position.x - this.position.x;
          wishZ = playerTarget.position.z - this.position.z;
          targetSpeed = movCfg.chaseSpeed;
        } else {
          // Optimal combat band — strafe smoothly to stay dynamic
          this.fsm.transition('chase');
          const dx = playerTarget.position.x - this.position.x;
          const dz = playerTarget.position.z - this.position.z;
          const sSign = this.movement.getStrafeSign();
          wishX = -dz * sSign;
          wishZ = dx * sSign;
          targetSpeed = movCfg.strafeSpeed;
        }
      } else {
        // Lost LOS — investigate last known player position
        const lastKnown = this.perception.getLastKnownPosition();
        if (lastKnown) {
          this.fsm.transition('investigate');
          const dx = lastKnown.x - this.position.x;
          const dz = lastKnown.z - this.position.z;
          if (Math.hypot(dx, dz) > 0.85) {
            wishX = dx;
            wishZ = dz;
            targetSpeed = movCfg.chaseSpeed * 0.78;
          }
        }
      }
    } else {
      // No active target — return toward spawn or gently patrol around it
      const dxHome = this.spawnPosition.x - this.position.x;
      const dzHome = this.spawnPosition.z - this.position.z;
      const homeDist = Math.hypot(dxHome, dzHome);

      if (homeDist > movCfg.patrolRadius + 0.9) {
        this.fsm.transition('returning');
        wishX = dxHome;
        wishZ = dzHome;
        targetSpeed = movCfg.walkSpeed * 1.15;
      } else {
        if (this.fsm.getState() === 'returning' || this.fsm.getState() === 'investigate') {
          this.fsm.transition('patrol');
        }
        this.movement.pickPatrolTarget(this.spawnPosition, this.patrolScratch, dt);
        const px = this.patrolScratch.x - this.position.x;
        const pz = this.patrolScratch.z - this.position.z;
        if (Math.hypot(px, pz) > 0.35) {
          wishX = px;
          wishZ = pz;
          targetSpeed = movCfg.walkSpeed * 0.65;
        }
      }
    }

    if (this.pendingAttackStart) {
      callbacks.onAttackStarted?.(this, this.pendingAttackStart);
      this.pendingAttackStart = null;
    }

    this.speed = this.movement.step(
      dt,
      this.position,
      this.velocity,
      this.yawRef,
      wishX,
      wishZ,
      targetSpeed,
      faceYaw,
      speedMult,
      colliders,
      separationX,
      separationZ,
    );
    this.animPhase += dt * (this.speed > 0.35 ? this.speed * 1.9 : 1.6);
    this.syncToTargetEntity();
  }

  getSnapshot(): EnemyInspectionSnapshot {
    const activeStatuses: StatusEffectType[] = [];
    for (let i = 0; i < this.target.statusEffects.length; i++) {
      const fx = this.target.statusEffects[i];
      if (fx.remainingSeconds > 0 && !activeStatuses.includes(fx.type)) {
        activeStatuses.push(fx.type);
      }
    }
    return {
      id: this.id,
      archetypeId: this.config.id,
      name: this.config.displayName,
      state: this.fsm.getState(),
      attackPhase: this.attacks.getPhase(),
      activeAttackLabel: this.attacks.getActiveAttack()?.label ?? '',
      health: this.health.getCurrent(),
      maxHealth: this.health.getMax(),
      shield: this.damage.shields.getTotal(),
      armor: this.defense.getArmor(),
      hasLineOfSight: this.perception.hasLineOfSight(),
      distanceToPlayer: Number(this.lastDistanceToPlayer.toFixed(1)),
      activeStatuses,
      alive: this.isAlive(),
    };
  }
}
