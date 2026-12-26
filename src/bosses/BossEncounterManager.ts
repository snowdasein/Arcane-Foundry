import type { PlayerDamageSystem } from '../combat/PlayerDamageSystem';
import type { WorldPoint } from '../combat/DamageTypes';
import type { EnemyTargetView } from '../enemies/EnemyTypes';
import { applyStatusEffect } from '../magic/MagicEffects';
import type { MagicCore } from '../magic/MagicCore';
import type { TargetEntity } from '../magic/types';
import { resolveCircleVsCollider, type ArenaCollider } from '../world/colliders';
import { BossFactory } from './BossFactory';
import { BossRegistry } from './BossRegistry';
import { BossRewardSystem } from './BossRewardSystem';
import { BossTelegraphSystem } from './BossTelegraphSystem';
import type {
  BossAttackDefinition,
  BossEvent,
  BossHudSnapshot,
  BossId,
  BossProjectileState,
  BossStatusPayload,
  EncounterStage,
} from './BossTypes';

export const BOSS_PROJECTILE_POOL_SIZE = 36;

/**
 * Orchestrates the complete single-boss encounter lifecycle:
 * idle -> intro -> active -> victory -> clean reset.
 * Manages pooled projectiles, telegraphs/hazards, rewards, and PlayerDamageSystem integration.
 */
export class BossEncounterManager {
  public readonly registry = new BossRegistry();
  public readonly factory = new BossFactory();
  public readonly rewards = new BossRewardSystem();
  public readonly telegraphs = new BossTelegraphSystem();

  private readonly projectiles: BossProjectileState[] = [];
  private readonly listeners = new Set<(event: BossEvent) => void>();
  private stage: EncounterStage = 'idle';
  private encounterRunId = 0;
  private nextProjectileId = 1;
  private nextPlayerStatusId = 25000;

  // Reusable per-frame scratch & bound callbacks to avoid GC allocations in update()
  private readonly scratchXZ = { x: 0, z: 0 };
  private readonly scratchOrigin: WorldPoint = { x: 0, y: 0, z: 0 };
  private tickPlayerView: EnemyTargetView | null = null;
  private tickPlayerCombat: PlayerDamageSystem | null = null;
  private tickPlayerTarget: TargetEntity | null = null;
  private tickBoss: ReturnType<BossRegistry['getActive']> = null;
  private tickPlayerRadius = 0.35;

  private readonly bossCallbacks = {
    onActivated: (b: NonNullable<ReturnType<BossRegistry['getActive']>>) => {
      this.stage = 'active';
      this.emit({ type: 'boss_activated', bossId: b.config.id, label: b.config.name });
    },
    onAttackStarted: (b: NonNullable<ReturnType<BossRegistry['getActive']>>, atk: BossAttackDefinition) => {
      this.emit({ type: 'boss_attack_started', bossId: b.config.id, element: atk.element, label: atk.label });
    },
    onMeleeHit: (b: NonNullable<ReturnType<BossRegistry['getActive']>>, atk: BossAttackDefinition, dmg: number) => {
      if (!this.tickPlayerCombat || !this.tickPlayerTarget) return;
      this.scratchOrigin.x = b.position.x;
      this.scratchOrigin.y = b.position.y + 1.8;
      this.scratchOrigin.z = b.position.z;
      this.applyBossHitToPlayer(
        this.tickPlayerCombat,
        this.tickPlayerTarget,
        b.config.id,
        `${b.config.name}: ${atk.label}`,
        atk.element,
        atk.category,
        dmg,
        this.scratchOrigin,
        atk.statusEffect,
      );
    },
    onSpawnProjectile: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      atk: BossAttackDefinition,
      aimPoint: WorldPoint,
      angleOffsetRad: number,
      dmg: number,
    ) => {
      this.scratchOrigin.x = b.position.x;
      this.scratchOrigin.y = b.position.y + b.config.height * 0.56;
      this.scratchOrigin.z = b.position.z;
      this.spawnPooledProjectile(b.config.id, this.scratchOrigin, aimPoint, atk, angleOffsetRad, dmg);
    },
    onSpawnBeam: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      atk: BossAttackDefinition,
      origin: WorldPoint,
      dir: WorldPoint,
      dmg: number,
    ) => {
      this.telegraphs.spawnBeam(b.config.id, atk, origin, dir, dmg / Math.max(1, atk.damage));
    },
    onSpawnAreaZones: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      atk: BossAttackDefinition,
      playerPos: WorldPoint,
      mult: number,
    ) => {
      const count = Math.max(1, atk.zoneCount);
      const maxR = b.config.arena.radius - 2.2;
      for (let z = 0; z < count; z++) {
        const offsetAngle = z === 0 ? 0 : (z * Math.PI * 2) / Math.max(1, count - 1);
        const dist = z === 0 ? 0 : 4.2;
        const cx = playerPos.x + Math.cos(offsetAngle) * dist;
        const cz = playerPos.z + Math.sin(offsetAngle) * dist;
        const r = Math.hypot(cx, cz);
        this.scratchOrigin.x = r > maxR ? (cx / r) * maxR : cx;
        this.scratchOrigin.y = 0.05;
        this.scratchOrigin.z = r > maxR ? (cz / r) * maxR : cz;
        this.telegraphs.spawnZone(b.config.id, atk, this.scratchOrigin, mult);
      }
    },
    onSpawnWave: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      atk: BossAttackDefinition,
      center: WorldPoint,
      mult: number,
      ovTelegraph?: number,
      ovDmg?: number,
      ovRadius?: number,
    ) => {
      this.telegraphs.spawnWave(b.config.id, atk, center, mult, ovTelegraph, ovDmg, ovRadius);
    },
    onPhaseTransitionStarted: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      nextPhase: { phase: number; label: string },
    ) => {
      this.clearEffectsOnly();
      this.emit({
        type: 'boss_phase_transition_started',
        bossId: b.config.id,
        phase: nextPhase.phase,
        label: nextPhase.label,
      });
    },
    onPhaseChanged: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      newPhase: { phase: number; label: string },
    ) => {
      this.emit({
        type: 'boss_phase_changed',
        bossId: b.config.id,
        phase: newPhase.phase,
        label: newPhase.label,
      });
    },
    onEnraged: (
      b: NonNullable<ReturnType<BossRegistry['getActive']>>,
      phase: { phase: number; label: string },
    ) => {
      this.emit({
        type: 'boss_enraged',
        bossId: b.config.id,
        phase: phase.phase,
        label: phase.label,
      });
    },
    onShieldActivated: (b: NonNullable<ReturnType<BossRegistry['getActive']>>) => {
      this.emit({ type: 'boss_shield_activated', bossId: b.config.id, label: b.config.mechanic.label });
    },
    onCoreExposed: (b: NonNullable<ReturnType<BossRegistry['getActive']>>) => {
      this.emit({ type: 'boss_core_exposed', bossId: b.config.id, label: 'Core Exposed' });
    },
    onDefeated: (b: NonNullable<ReturnType<BossRegistry['getActive']>>) => {
      this.clearEffectsOnly();
      this.stage = 'victory';
      const reward = this.rewards.registerDefeat(
        b.config,
        this.encounterRunId,
        b.getDefeatAttribution(),
      );
      this.emit({ type: 'boss_defeated', bossId: b.config.id, label: b.config.name });
      if (reward) {
        this.emit({ type: 'reward_granted', bossId: b.config.id, reward });
      }
      this.emit({ type: 'encounter_victory', bossId: b.config.id, label: b.config.name });
    },
  };

  private readonly onTelegraphZone = (tg: Parameters<Parameters<BossTelegraphSystem['update']>[1]>[0]) => {
    const pv = this.tickPlayerView;
    const boss = this.tickBoss;
    if (!pv || !pv.alive || !boss || !this.tickPlayerCombat || !this.tickPlayerTarget) return;
    const d = Math.hypot(pv.position.x - tg.origin.x, pv.position.z - tg.origin.z);
    if (d <= tg.maxRadius + this.tickPlayerRadius * 0.4) {
      this.applyBossHitToPlayer(
        this.tickPlayerCombat,
        this.tickPlayerTarget,
        tg.bossId,
        `${boss.config.name} Blast`,
        tg.element,
        'area',
        tg.damage,
        tg.origin,
        tg.statusEffect,
      );
    }
  };

  private readonly onTelegraphHazard = (tg: Parameters<Parameters<BossTelegraphSystem['update']>[2]>[0]) => {
    const pv = this.tickPlayerView;
    const boss = this.tickBoss;
    if (!pv || !pv.alive || !boss || !this.tickPlayerCombat || !this.tickPlayerTarget) return;
    const d = Math.hypot(pv.position.x - tg.origin.x, pv.position.z - tg.origin.z);
    if (d <= tg.maxRadius + this.tickPlayerRadius * 0.2) {
      this.applyBossHitToPlayer(
        this.tickPlayerCombat,
        this.tickPlayerTarget,
        tg.bossId,
        `${boss.config.name} Hazard`,
        tg.element,
        'dot',
        Math.max(4, Math.round(tg.damage * 0.36)),
        tg.origin,
      );
    }
  };

  private readonly onTelegraphWave = (tg: Parameters<Parameters<BossTelegraphSystem['update']>[3]>[0]) => {
    const pv = this.tickPlayerView;
    const boss = this.tickBoss;
    if (!pv || !pv.alive || tg.hitPlayerWave || !boss || !this.tickPlayerCombat || !this.tickPlayerTarget) return;
    if (pv.position.y > 0.9) return;
    const d = Math.hypot(pv.position.x - tg.origin.x, pv.position.z - tg.origin.z);
    if (Math.abs(d - tg.currentRadius) <= tg.waveThickness * 0.55 + this.tickPlayerRadius * 0.4) {
      tg.hitPlayerWave = true;
      this.applyBossHitToPlayer(
        this.tickPlayerCombat,
        this.tickPlayerTarget,
        tg.bossId,
        `${boss.config.name} Wave`,
        tg.element,
        'area',
        tg.damage,
        tg.origin,
        tg.statusEffect,
      );
    }
  };

  private readonly onTelegraphBeam = (tg: Parameters<Parameters<BossTelegraphSystem['update']>[4]>[0]) => {
    const pv = this.tickPlayerView;
    const boss = this.tickBoss;
    if (!pv || !pv.alive || !boss || !this.tickPlayerCombat || !this.tickPlayerTarget) return;
    if (
      boss.targeting.isPointInsideBeamXZ(
        tg.origin,
        tg.direction,
        tg.beamLength,
        tg.beamHalfWidth,
        pv.position,
        this.tickPlayerRadius,
      )
    ) {
      this.applyBossHitToPlayer(
        this.tickPlayerCombat,
        this.tickPlayerTarget,
        tg.bossId,
        `${boss.config.name} Beam`,
        tg.element,
        'direct',
        tg.damage,
        tg.origin,
        tg.statusEffect,
      );
    }
  };

  constructor(poolSize = BOSS_PROJECTILE_POOL_SIZE) {
    const capped = Math.max(12, Math.min(48, Math.round(poolSize)));
    for (let i = 0; i < capped; i++) {
      this.projectiles.push({
        active: false,
        id: i + 1,
        bossId: 'ember_tyrant',
        attackId: '',
        element: 'fire',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        speed: 10,
        radius: 0.4,
        damage: 0,
        homingTurnRate: 0,
        ageSeconds: 0,
        maxLifetimeSeconds: 4.5,
      });
    }
  }

  onEvent(listener: (event: BossEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: BossEvent): void {
    this.listeners.forEach((fn) => fn(event));
  }

  getStage(): EncounterStage {
    return this.stage;
  }

  getActiveBoss() {
    return this.registry.getActive();
  }

  getProjectiles(): readonly BossProjectileState[] {
    return this.projectiles;
  }

  /**
   * Starts a boss encounter if none is currently active (or when forceReplace=true).
   */
  startEncounter(bossId: BossId, magicCore?: MagicCore, forceReplace = false): boolean {
    const existing = this.registry.getActive();
    if (existing && existing.isAlive() && !forceReplace) {
      return false;
    }

    this.clearActive(magicCore);
    this.encounterRunId += 1;

    const boss = this.factory.create(bossId);
    if (!this.registry.register(boss)) {
      return false;
    }
    this.stage = 'intro';
    boss.startIntro();
    magicCore?.registerTarget(boss.target);
    this.emit({ type: 'encounter_started', bossId, label: boss.config.name });
    return true;
  }

  private spawnPooledProjectile(
    bossId: BossId,
    origin: WorldPoint,
    aimPoint: WorldPoint,
    attack: BossAttackDefinition,
    angleOffsetRad: number,
    damage: number,
  ): void {
    let slot: BossProjectileState | undefined;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (!this.projectiles[i].active) {
        slot = this.projectiles[i];
        break;
      }
    }
    if (!slot) return;

    const dx = aimPoint.x - origin.x;
    const dy = aimPoint.y - origin.y;
    const dz = aimPoint.z - origin.z;
    const baseYaw = Math.atan2(dx, dz) + angleOffsetRad;
    const horizLen = Math.max(0.01, Math.hypot(dx, dz));
    const speed = Math.max(3, attack.projectileSpeed);
    const pitch = Math.atan2(dy, horizLen);
    const cosP = Math.cos(pitch);

    slot.active = true;
    slot.id = this.nextProjectileId++;
    slot.bossId = bossId;
    slot.attackId = attack.id;
    slot.element = attack.element;
    slot.position.x = origin.x + Math.sin(baseYaw) * 1.1;
    slot.position.y = origin.y;
    slot.position.z = origin.z + Math.cos(baseYaw) * 1.1;
    slot.velocity.x = Math.sin(baseYaw) * cosP * speed;
    slot.velocity.y = Math.sin(pitch) * speed;
    slot.velocity.z = Math.cos(baseYaw) * cosP * speed;
    slot.speed = speed;
    slot.radius = Math.max(0.28, attack.radius);
    slot.damage = Math.max(1, damage);
    slot.homingTurnRate = attack.homingTurnRate;
    slot.ageSeconds = 0;
    slot.maxLifetimeSeconds = Math.max(2.0, attack.range / speed + 1.0);
    slot.statusEffect = attack.statusEffect;
  }

  private applyBossHitToPlayer(
    playerCombat: PlayerDamageSystem,
    playerTarget: TargetEntity,
    bossId: BossId,
    label: string,
    element: BossAttackDefinition['element'],
    category: BossAttackDefinition['category'],
    damage: number,
    origin: WorldPoint,
    statusEffect?: BossStatusPayload,
  ): void {
    if (playerCombat.death.isDead() || !playerCombat.health.isAlive()) return;
    const outcome = playerCombat.applyDamage({
      rawAmount: damage,
      element,
      category,
      sourceId: `boss_${bossId}`,
      sourceLabel: label,
      origin,
    });
    playerCombat.syncToTargetEntity(playerTarget);
    if (outcome.applied) {
      this.emit({
        type: 'boss_attack_hit',
        bossId,
        element,
        amount: outcome.healthLost + outcome.shieldAbsorbed,
        label,
      });
      if (statusEffect && !playerCombat.death.isDead()) {
        applyStatusEffect(
          playerTarget,
          {
            type: statusEffect.type,
            magnitude: statusEffect.magnitude,
            durationSeconds: statusEffect.durationSeconds,
            tickIntervalSeconds: statusEffect.tickIntervalSeconds,
            stacking: 'refresh',
            targetFilter: 'any',
          },
          statusEffect.element,
          `boss_${bossId}`,
          this.nextPlayerStatusId++,
          1,
        );
      }
    }
  }

  update(
    dt: number,
    playerView: EnemyTargetView,
    playerCombat: PlayerDamageSystem,
    playerTarget: TargetEntity,
    colliders: readonly ArenaCollider[],
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const boss = this.registry.getActive();
    if (!boss) return;

    this.tickBoss = boss;
    this.tickPlayerView = playerView;
    this.tickPlayerCombat = playerCombat;
    this.tickPlayerTarget = playerTarget;
    this.tickPlayerRadius = Math.max(0.35, playerView.radius);

    boss.update(dt, playerView, colliders, this.bossCallbacks);

    // If boss is dead/defeated, skip projectile/telegraph updates
    if (!boss.isAlive()) {
      this.tickBoss = null;
      this.tickPlayerView = null;
      this.tickPlayerCombat = null;
      this.tickPlayerTarget = null;
      return;
    }

    const pRadius = this.tickPlayerRadius;

    // 1) Update pooled boss projectiles (supports gentle dodgeable homing)
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.ageSeconds += dt;

      if (p.homingTurnRate > 0 && playerView.alive) {
        const curYaw = Math.atan2(p.velocity.x, p.velocity.z);
        const wantYaw = Math.atan2(
          playerView.position.x - p.position.x,
          playerView.position.z - p.position.z,
        );
        let diff = wantYaw - curYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = p.homingTurnRate * dt;
        const nextYaw = curYaw + Math.max(-maxTurn, Math.min(maxTurn, diff));
        const horiz = Math.hypot(p.velocity.x, p.velocity.z) || p.speed;
        p.velocity.x = Math.sin(nextYaw) * horiz;
        p.velocity.z = Math.cos(nextYaw) * horiz;
      }

      p.position.x += p.velocity.x * dt;
      p.position.y += p.velocity.y * dt;
      p.position.z += p.velocity.z * dt;

      if (
        p.ageSeconds >= p.maxLifetimeSeconds ||
        p.position.y < 0.05 ||
        Math.hypot(p.position.x, p.position.z) > boss.config.arena.radius + 1.0
      ) {
        p.active = false;
        continue;
      }

      // Check solid arena pillars for cover counterplay!
      let hitPillar = false;
      this.scratchXZ.x = p.position.x;
      this.scratchXZ.z = p.position.z;
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        if (p.position.y > col.maxY) continue;
        if (resolveCircleVsCollider(this.scratchXZ, p.radius * 0.5, p.position.y, col)) {
          hitPillar = true;
          break;
        }
      }
      if (hitPillar) {
        p.active = false;
        continue;
      }

      if (playerView.alive) {
        const dXZ = Math.hypot(
          p.position.x - playerView.position.x,
          p.position.z - playerView.position.z,
        );
        const insideY =
          p.position.y >= playerView.position.y - 0.1 &&
          p.position.y <= playerView.position.y + playerView.height + 0.35;
        if (dXZ <= p.radius + pRadius && insideY) {
          p.active = false;
          this.scratchOrigin.x = p.position.x;
          this.scratchOrigin.y = p.position.y;
          this.scratchOrigin.z = p.position.z;
          this.applyBossHitToPlayer(
            playerCombat,
            playerTarget,
            p.bossId,
            `${boss.config.name} Bolt`,
            p.element,
            'direct',
            p.damage,
            this.scratchOrigin,
            p.statusEffect,
          );
        }
      }
    }

    // 2) Update readable ground zones, lingering hazards, waves & beams
    this.telegraphs.update(
      dt,
      this.onTelegraphZone,
      this.onTelegraphHazard,
      this.onTelegraphWave,
      this.onTelegraphBeam,
    );

    this.tickBoss = null;
    this.tickPlayerView = null;
    this.tickPlayerCombat = null;
    this.tickPlayerTarget = null;
  }

  getHudSnapshot(): BossHudSnapshot {
    const boss = this.registry.getActive();
    if (!boss) {
      return {
        active: false,
        encounterStage: this.stage,
        bossId: null,
        name: '',
        title: '',
        arenaName: '',
        state: 'inactive',
        phase: 0,
        totalPhases: 3,
        phaseLabel: '',
        health: 0,
        maxHealth: 1,
        healthFraction: 0,
        shield: 0,
        maxShield: 0,
        armor: 0,
        isEnraged: false,
        isInvulnerable: false,
        isTransitioning: false,
        isStaggered: false,
        coreExposed: false,
        activeAttackLabel: '',
        attackPhase: 'none',
        mechanicLabel: '',
        mechanicProgress: 0,
        mechanicStatusText: '',
        distanceToPlayer: 0,
        hasLineOfSight: false,
        defeatedCount: this.rewards.getDefeatedCount(),
        totalBossScore: this.rewards.getTotalScore(),
      };
    }

    const phaseDef = boss.phases.getCurrentPhase();
    return {
      active: true,
      encounterStage: this.stage,
      bossId: boss.config.id,
      name: boss.config.name,
      title: boss.config.title,
      arenaName: boss.config.arena.name,
      state: boss.fsm.getState(),
      phase: phaseDef.phase,
      totalPhases: boss.phases.getTotalPhases(),
      phaseLabel: phaseDef.label,
      health: boss.health.getCurrent(),
      maxHealth: boss.health.getMax(),
      healthFraction: boss.health.getFraction(),
      shield: boss.shields.getTotal(),
      maxShield: Math.max(boss.config.maxShieldCapacity, boss.config.mechanic.shieldAmount),
      armor: Math.round(boss.defense.getEffectiveArmor()),
      isEnraged: boss.phases.isEnraged(),
      isInvulnerable: boss.defense.isInvulnerable(),
      isTransitioning: boss.transition.isActive(),
      isStaggered: boss.fsm.getState() === 'staggered',
      coreExposed: boss.abilities.isCoreExposed(),
      activeAttackLabel: boss.attacks.getActiveAttack()?.label ?? '',
      attackPhase: boss.attacks.getPhase(),
      mechanicLabel: boss.config.mechanic.label,
      mechanicProgress: boss.abilities.getCounterProgress(),
      mechanicStatusText: boss.abilities.getStatusText(boss.shields.getTotal()),
      distanceToPlayer: Number(boss.perception.getDistance().toFixed(1)),
      hasLineOfSight: boss.perception.hasLineOfSight(),
      defeatedCount: this.rewards.getDefeatedCount(),
      totalBossScore: this.rewards.getTotalScore(),
    };
  }

  private clearEffectsOnly(): void {
    this.telegraphs.clear();
    for (let i = 0; i < this.projectiles.length; i++) {
      this.projectiles[i].active = false;
    }
  }

  clearActive(magicCore?: MagicCore): void {
    const prev = this.registry.clear();
    if (prev) {
      magicCore?.unregisterTarget(prev.target.id);
    }
    this.clearEffectsOnly();
    this.stage = 'idle';
  }

  resetEncounter(magicCore?: MagicCore): void {
    this.clearActive(magicCore);
    this.rewards.resetEncounterRewards();
    this.emit({ type: 'encounter_reset' });
  }
}
