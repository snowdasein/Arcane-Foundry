import type { WorldPoint } from '../combat/DamageTypes';
import { hasClearLineOfSight } from '../enemies/EnemyPerceptionSystem';
import type { EnemyTargetView } from '../enemies/EnemyTypes';
import type { ArenaCollider } from '../world/colliders';

/**
 * Throttled, allocation-free boss arena perception reusing Phase 7's LOS check.
 */
export class BossPerceptionSystem {
  private timer = 0;
  private hasLos = true;
  private distance = 12;
  private lastKnown: WorldPoint | null = null;
  private readonly eyeHeight: number;
  private readonly updateInterval: number;

  constructor(eyeHeight = 2.6, updateIntervalSeconds = 0.12) {
    this.eyeHeight = eyeHeight;
    this.updateInterval = Math.max(0.05, updateIntervalSeconds);
  }

  hasLineOfSight(): boolean {
    return this.hasLos;
  }

  getDistance(): number {
    return this.distance;
  }

  getLastKnown(): WorldPoint | null {
    return this.lastKnown;
  }

  update(
    dt: number,
    bossPos: WorldPoint,
    playerTarget: EnemyTargetView,
    colliders: readonly ArenaCollider[],
  ): void {
    this.distance = Math.hypot(
      playerTarget.position.x - bossPos.x,
      playerTarget.position.z - bossPos.z,
    );
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = this.updateInterval;

    this.hasLos = hasClearLineOfSight(
      bossPos.x,
      bossPos.y + this.eyeHeight,
      bossPos.z,
      playerTarget.position.x,
      playerTarget.position.y + Math.min(1.5, playerTarget.height * 0.8),
      playerTarget.position.z,
      colliders,
    );
    if (this.hasLos && playerTarget.alive) {
      this.lastKnown = {
        x: playerTarget.position.x,
        y: playerTarget.position.y,
        z: playerTarget.position.z,
      };
    }
  }

  reset(): void {
    this.timer = 0;
    this.hasLos = true;
    this.distance = 12;
    this.lastKnown = null;
  }
}
