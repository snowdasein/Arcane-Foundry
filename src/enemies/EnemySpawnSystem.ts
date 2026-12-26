import type { PlayerDamageSystem } from '../combat/PlayerDamageSystem';
import type { WorldPoint } from '../combat/DamageTypes';
import { applyStatusEffect } from '../magic/MagicEffects';
import type { MagicCore } from '../magic/MagicCore';
import type { TargetEntity } from '../magic/types';
import { ARENA_PLAYABLE_RADIUS, resolveCircleVsCollider, type ArenaCollider } from '../world/colliders';
import { MAX_ACTIVE_ENEMIES_HARD_CAP } from './EnemyConfig';
import type { EnemyEntity } from './EnemyEntity';
import { EnemyFactory } from './EnemyFactory';
import { EnemyLootSystem } from './EnemyLootSystem';
import { EnemyRegistry } from './EnemyRegistry';
import type {
  EnemyArchetypeId,
  EnemyAreaTelegraph,
  EnemyAttackDefinition,
  EnemyInspectionSnapshot,
  EnemyManagerEvent,
  EnemyProjectileState,
  EnemyRewardEvent,
  EnemyTargetView,
} from './EnemyTypes';

export interface EncounterSpawnSlot {
  archetypeId: EnemyArchetypeId;
  position: WorldPoint;
  yaw?: number;
  delaySeconds?: number;
}

export interface EncounterDefinition {
  name: string;
  slots: readonly EncounterSpawnSlot[];
}

export const DEFAULT_ARENA_SPAWN_POINTS: readonly WorldPoint[] = [
  { x: -3.8, y: 0, z: -4.2 },
  { x: 3.8, y: 0, z: -4.2 },
  { x: 0, y: 0, z: -5.4 },
  { x: -5.4, y: 0, z: -1.6 },
  { x: 5.4, y: 0, z: -1.6 },
  { x: -2.6, y: 0, z: -5.8 },
  { x: 2.6, y: 0, z: -5.8 },
  { x: 0, y: 0, z: -3.4 },
];

export const DEFAULT_ENCOUNTER: EncounterDefinition = {
  name: 'Sanctum Skirmish',
  slots: [
    { archetypeId: 'arcane_stalker', position: { x: -3.8, y: 0, z: -4.0 }, yaw: 0, delaySeconds: 0 },
    { archetypeId: 'elemental_arcanist', position: { x: 3.8, y: 0, z: -4.8 }, yaw: 0, delaySeconds: 0.4 },
    { archetypeId: 'void_warden', position: { x: 0, y: 0, z: -5.5 }, yaw: 0, delaySeconds: 1.1 },
  ],
};

interface PendingSpawn {
  archetypeId: EnemyArchetypeId;
  position: WorldPoint;
  yaw: number;
  remainingSeconds: number;
}

/**
 * Orchestrates enemy encounters, pooled projectiles, area telegraphs, spawn limits,
 * clean corpse removal, reward tracking, and MagicCore + PlayerDamageSystem integration.
 * Pure TypeScript (zero React / Three.js deps).
 */
export class EnemySpawnSystem {
  public readonly registry = new EnemyRegistry();
  public readonly factory = new EnemyFactory();
  public readonly loot = new EnemyLootSystem();

  private readonly maxActiveEnemies: number;
  private readonly projectiles: EnemyProjectileState[] = [];
  private readonly telegraphs: EnemyAreaTelegraph[] = [];
  private readonly pendingSpawns: PendingSpawn[] = [];
  private readonly listeners = new Set<(event: EnemyManagerEvent) => void>();

  private maxLimit = MAX_ACTIVE_ENEMIES_HARD_CAP;
  private nextProjectileId = 1;
  private nextTelegraphId = 1;
  private nextPlayerStatusId = 12000;
  private encounterActive = false;
  private encounterName = '';
  private spawnPointCursor = 0;
  private nextSpawnRunSeq = 1;
  private readonly spawnSeqByEnemyId = new Map<string, number>();

  constructor(options?: { maxActiveEnemies?: number; projectilePoolSize?: number }) {
    const requested = options?.maxActiveEnemies ?? MAX_ACTIVE_ENEMIES_HARD_CAP;
    this.maxActiveEnemies = Math.min(
      MAX_ACTIVE_ENEMIES_HARD_CAP,
      Math.max(1, Number.isFinite(requested) ? Math.round(requested) : MAX_ACTIVE_ENEMIES_HARD_CAP),
    );
    this.maxLimit = this.maxActiveEnemies;

    const poolSize = Math.max(8, Math.min(48, options?.projectilePoolSize ?? 24));
    for (let i = 0; i < poolSize; i++) {
      this.projectiles.push({
        active: false,
        id: i + 1,
        ownerEnemyId: '',
        attackId: '',
        element: 'fire',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        radius: 0.35,
        damage: 0,
        ageSeconds: 0,
        maxLifetimeSeconds: 4,
      });
    }
  }

  onEvent(listener: (event: EnemyManagerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(ev: EnemyManagerEvent): void {
    this.listeners.forEach((fn) => fn(ev));
  }

  setMaxActiveEnemies(limit: number): void {
    if (!Number.isFinite(limit)) return;
    this.maxLimit = Math.max(1, Math.min(MAX_ACTIVE_ENEMIES_HARD_CAP, Math.round(limit)));
  }

  getMaxActiveEnemies(): number {
    return this.maxLimit;
  }

  isEncounterActive(): boolean {
    return this.encounterActive;
  }

  getEncounterName(): string {
    return this.encounterName;
  }

  getProjectiles(): readonly EnemyProjectileState[] {
    return this.projectiles;
  }

  getTelegraphs(): readonly EnemyAreaTelegraph[] {
    return this.telegraphs;
  }

  spawnEnemy(
    archetypeId: EnemyArchetypeId,
    magicCore?: MagicCore,
    customPos?: WorldPoint,
    initialYaw = 0,
  ): EnemyEntity | null {
    if (this.registry.aliveCount() >= this.maxLimit) {
      return null;
    }
    const basePos =
      customPos ?? DEFAULT_ARENA_SPAWN_POINTS[this.spawnPointCursor++ % DEFAULT_ARENA_SPAWN_POINTS.length];
    const enemy = this.factory.create(archetypeId, basePos, initialYaw);
    if (!this.registry.register(enemy)) {
      return null;
    }
    this.spawnSeqByEnemyId.set(enemy.id, this.nextSpawnRunSeq++);
    magicCore?.registerTarget(enemy.target);
    this.emit({
      type: 'enemy_spawned',
      enemyId: enemy.id,
      archetypeId: enemy.config.id,
      position: { ...enemy.position },
    });
    return enemy;
  }

  startEncounter(encounter: EncounterDefinition = DEFAULT_ENCOUNTER, magicCore?: MagicCore): void {
    this.clearAll(magicCore);
    this.encounterActive = true;
    this.encounterName = encounter.name;
    this.emit({ type: 'encounter_started', encounterName: encounter.name });

    for (let i = 0; i < encounter.slots.length; i++) {
      const slot = encounter.slots[i];
      const delay = Math.max(0, Number.isFinite(slot.delaySeconds) ? (slot.delaySeconds as number) : 0);
      if (delay <= 0) {
        this.spawnEnemy(slot.archetypeId, magicCore, slot.position, slot.yaw ?? 0);
      } else {
        this.pendingSpawns.push({
          archetypeId: slot.archetypeId,
          position: { ...slot.position },
          yaw: slot.yaw ?? 0,
          remainingSeconds: delay,
        });
      }
    }
  }

  private spawnPooledProjectile(
    enemy: EnemyEntity,
    attack: EnemyAttackDefinition,
    aimPoint: WorldPoint,
  ): void {
    let slot: EnemyProjectileState | undefined;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (!this.projectiles[i].active) {
        slot = this.projectiles[i];
        break;
      }
    }
    if (!slot) return;

    const ox = enemy.position.x;
    const oy = enemy.position.y + enemy.config.perception.eyeHeight;
    const oz = enemy.position.z;
    const dx = aimPoint.x - ox;
    const dy = aimPoint.y - oy;
    const dz = aimPoint.z - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    const spd = Math.max(2, attack.projectileSpeed);

    slot.active = true;
    slot.id = this.nextProjectileId++;
    slot.ownerEnemyId = enemy.id;
    slot.attackId = attack.id;
    slot.element = attack.element;
    slot.position.x = ox + (dx / len) * (enemy.config.radius + 0.35);
    slot.position.y = oy + (dy / len) * 0.35;
    slot.position.z = oz + (dz / len) * (enemy.config.radius + 0.35);
    slot.velocity.x = (dx / len) * spd;
    slot.velocity.y = (dy / len) * spd;
    slot.velocity.z = (dz / len) * spd;
    slot.radius = Math.max(0.22, attack.radius);
    slot.damage = attack.damage;
    slot.ageSeconds = 0;
    slot.maxLifetimeSeconds = Math.max(1.5, attack.range / spd + 0.8);
    slot.statusEffect = attack.statusEffect;
  }

  private spawnTelegraph(
    enemy: EnemyEntity,
    attack: EnemyAttackDefinition,
    center: WorldPoint,
  ): void {
    this.telegraphs.push({
      id: this.nextTelegraphId++,
      ownerEnemyId: enemy.id,
      attackId: attack.id,
      element: attack.element,
      center: { x: center.x, y: center.y, z: center.z },
      radius: Math.max(1.2, attack.radius),
      elapsedSeconds: 0,
      telegraphSeconds: 0.12, // Enemy already finished main preparation/telegraph; brief flash before strike
      activeSeconds: Math.max(0.22, attack.activeSeconds),
      damage: attack.damage,
      hitPlayer: false,
      statusEffect: attack.statusEffect,
    });
  }

  private applyHitToPlayer(
    playerCombat: PlayerDamageSystem,
    playerTarget: TargetEntity,
    enemyId: string,
    label: string,
    element: EnemyAttackDefinition['element'],
    category: EnemyAttackDefinition['category'],
    damage: number,
    origin: WorldPoint,
    statusEffect?: EnemyAttackDefinition['statusEffect'],
  ): void {
    // Dead player cannot take damage or status effects
    if (playerCombat.death.isDead() || !playerCombat.health.isAlive()) return;

    const outcome = playerCombat.applyDamage({
      rawAmount: damage,
      element,
      category,
      sourceId: enemyId,
      sourceLabel: label,
      origin,
    });
    playerCombat.syncToTargetEntity(playerTarget);

    if (outcome.applied) {
      this.emit({
        type: 'enemy_attack_hit',
        enemyId,
        element,
        amount: outcome.healthLost + outcome.shieldAbsorbed,
        position: origin,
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
          enemyId,
          this.nextPlayerStatusId++,
          1,
        );
      }
    }
  }

  update(
    dt: number,
    playerTargetView: EnemyTargetView,
    playerCombat: PlayerDamageSystem,
    playerTargetEntity: TargetEntity,
    colliders: readonly ArenaCollider[],
    magicCore?: MagicCore,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    // 1) Process delayed encounter spawns
    for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
      const p = this.pendingSpawns[i];
      p.remainingSeconds -= dt;
      if (p.remainingSeconds <= 0) {
        this.pendingSpawns.splice(i, 1);
        this.spawnEnemy(p.archetypeId, magicCore, p.position, p.yaw);
      }
    }

    // 2) Update enemies with lightweight peer separation steering
    const enemies = this.registry.list();
    const toRemove: string[] = [];

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      let sepX = 0;
      let sepZ = 0;
      if (enemy.isAlive()) {
        for (let j = 0; j < enemies.length; j++) {
          if (i === j) continue;
          const other = enemies[j];
          if (!other.isAlive()) continue;
          const dx = enemy.position.x - other.position.x;
          const dz = enemy.position.z - other.position.z;
          const minSep = enemy.config.radius + other.config.radius + 0.35;
          const dSq = dx * dx + dz * dz;
          if (dSq > 1e-4 && dSq < minSep * minSep) {
            const d = Math.sqrt(dSq);
            const push = ((minSep - d) / minSep) * 2.2;
            sepX += (dx / d) * push;
            sepZ += (dz / d) * push;
          }
        }
      }

      enemy.update(dt, playerTargetView, colliders, sepX, sepZ, {
        onMeleeHit: (en, atk) => {
          this.applyHitToPlayer(
            playerCombat,
            playerTargetEntity,
            en.id,
            `${en.config.displayName} ${atk.label}`,
            atk.element,
            atk.category,
            atk.damage,
            { x: en.position.x, y: en.position.y + 1.2, z: en.position.z },
            atk.statusEffect,
          );
        },
        onSpawnProjectile: (en, atk, aimPoint) => {
          this.spawnPooledProjectile(en, atk, aimPoint);
        },
        onSpawnAreaTelegraph: (en, atk, center) => {
          this.spawnTelegraph(en, atk, center);
        },
        onAttackStarted: (en, atk) => {
          this.emit({ type: 'enemy_attack_started', enemyId: en.id, element: atk.element });
        },
        onAttackInterrupted: (en, atk) => {
          this.emit({ type: 'enemy_attack_interrupted', enemyId: en.id, element: atk.element });
        },
        onDefeated: (en) => {
          const reward: EnemyRewardEvent = {
            enemyId: en.id,
            archetypeId: en.config.id,
            enemyName: en.config.displayName,
            points: en.config.rewardPoints,
            position: { ...en.position },
            timestampMs: Date.now(),
            spawnRunSequence: this.spawnSeqByEnemyId.get(en.id),
            attribution: en.getDefeatAttribution(),
          };
          if (this.loot.registerDefeat(reward)) {
            this.emit({ type: 'enemy_defeated', enemyId: en.id, archetypeId: en.config.id, position: { ...en.position } });
            this.emit({ type: 'reward_granted', enemyId: en.id, reward });
          }
        },
      });

      // Remove defeated corpses cleanly after death animation window
      if (!enemy.isAlive() && enemy.deathElapsedSeconds >= 1.45) {
        toRemove.push(enemy.id);
      }
    }

    for (let i = 0; i < toRemove.length; i++) {
      const id = toRemove[i];
      this.registry.unregister(id);
      magicCore?.unregisterTarget(id);
    }

    // 3) Advance pooled enemy projectiles
    const playerRadius = Math.max(0.35, playerTargetView.radius);
    const scratchPos = { x: 0, z: 0 };
    for (let i = 0; i < this.projectiles.length; i++) {
      const proj = this.projectiles[i];
      if (!proj.active) continue;

      proj.ageSeconds += dt;
      proj.position.x += proj.velocity.x * dt;
      proj.position.y += proj.velocity.y * dt;
      proj.position.z += proj.velocity.z * dt;

      if (proj.ageSeconds >= proj.maxLifetimeSeconds || proj.position.y < 0.05) {
        proj.active = false;
        continue;
      }

      // Arena rim check
      if (Math.hypot(proj.position.x, proj.position.z) > ARENA_PLAYABLE_RADIUS + 0.6) {
        proj.active = false;
        continue;
      }

      // Solid obstacle check
      let hitWall = false;
      scratchPos.x = proj.position.x;
      scratchPos.z = proj.position.z;
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        if (proj.position.y > col.maxY) continue;
        if (resolveCircleVsCollider(scratchPos, proj.radius * 0.5, proj.position.y, col)) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        proj.active = false;
        continue;
      }

      // Player hit check
      if (playerTargetView.alive) {
        const dx = proj.position.x - playerTargetView.position.x;
        const dz = proj.position.z - playerTargetView.position.z;
        const horizDist = Math.hypot(dx, dz);
        const insideY =
          proj.position.y >= playerTargetView.position.y - 0.1 &&
          proj.position.y <= playerTargetView.position.y + playerTargetView.height + 0.2;
        if (horizDist <= proj.radius + playerRadius && insideY) {
          proj.active = false;
          this.applyHitToPlayer(
            playerCombat,
            playerTargetEntity,
            proj.ownerEnemyId,
            `Arcane Bolt`,
            proj.element,
            'direct',
            proj.damage,
            { x: proj.position.x, y: proj.position.y, z: proj.position.z },
            proj.statusEffect,
          );
        }
      }
    }

    // 4) Advance enemy area telegraphs (e.g., Void Warden Void Nova)
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const tg = this.telegraphs[i];
      tg.elapsedSeconds += dt;
      if (!tg.hitPlayer && tg.elapsedSeconds >= tg.telegraphSeconds) {
        tg.hitPlayer = true;
        if (playerTargetView.alive) {
          const dist = Math.hypot(
            playerTargetView.position.x - tg.center.x,
            playerTargetView.position.z - tg.center.z,
          );
          if (dist <= tg.radius + playerRadius * 0.5) {
            this.applyHitToPlayer(
              playerCombat,
              playerTargetEntity,
              tg.ownerEnemyId,
              'Void Nova',
              tg.element,
              'area',
              tg.damage,
              { x: tg.center.x, y: tg.center.y + 0.6, z: tg.center.z },
              tg.statusEffect,
            );
          }
        }
      }
      if (tg.elapsedSeconds >= tg.telegraphSeconds + tg.activeSeconds) {
        this.telegraphs.splice(i, 1);
      }
    }

    // 5) Check encounter completion
    if (
      this.encounterActive &&
      this.pendingSpawns.length === 0 &&
      this.registry.aliveCount() === 0
    ) {
      this.encounterActive = false;
      this.emit({ type: 'encounter_cleared', encounterName: this.encounterName });
    }
  }

  getInspectionSnapshots(): EnemyInspectionSnapshot[] {
    return this.registry.list().map((e) => e.getSnapshot());
  }

  clearAll(magicCore?: MagicCore): void {
    const removed = this.registry.clear();
    for (let i = 0; i < removed.length; i++) {
      magicCore?.unregisterTarget(removed[i].id);
    }
    this.pendingSpawns.length = 0;
    this.telegraphs.length = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      this.projectiles[i].active = false;
    }
    this.encounterActive = false;
    this.encounterName = '';
    this.spawnPointCursor = 0;
    this.spawnSeqByEnemyId.clear();
  }

  reset(magicCore?: MagicCore): void {
    this.clearAll(magicCore);
    this.loot.reset();
    this.factory.resetIds();
  }
}
