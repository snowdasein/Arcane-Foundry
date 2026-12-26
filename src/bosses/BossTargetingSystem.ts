import type { WorldPoint } from '../combat/DamageTypes';
import { EnemyTargetingSystem } from '../enemies/EnemyTargetingSystem';
import type { EnemyTargetView } from '../enemies/EnemyTypes';

/**
 * Boss targeting geometry reusing Phase 7's EnemyTargetingSystem helpers
 * so distance, yaw, melee cone, and capped lead prediction stay unified.
 */
export class BossTargetingSystem {
  private readonly inner = new EnemyTargetingSystem();

  computeDistanceXZ(a: WorldPoint, b: WorldPoint): number {
    return this.inner.computeDistanceXZ(a, b);
  }

  computeYawToward(from: WorldPoint, to: WorldPoint): number {
    return this.inner.computeYawToward(from, to);
  }

  computePredictedAimPoint(
    origin: WorldPoint,
    target: EnemyTargetView,
    projectileSpeed: number,
    out: WorldPoint,
    maxLeadSeconds = 0.55,
  ): WorldPoint {
    return this.inner.computePredictedAimPoint(origin, target, projectileSpeed, out, maxLeadSeconds);
  }

  isWithinMeleeCone(
    attackerPos: WorldPoint,
    attackerYaw: number,
    targetPos: WorldPoint,
    range: number,
    coneHalfAngleRad: number,
  ): boolean {
    return this.inner.isWithinMeleeCone(attackerPos, attackerYaw, targetPos, range, coneHalfAngleRad);
  }

  /**
   * Computes perpendicular distance from point P to horizontal segment [origin, origin + dir * length].
   * Used for readable boss beam hit detection.
   */
  isPointInsideBeamXZ(
    origin: WorldPoint,
    dir: WorldPoint,
    length: number,
    halfWidth: number,
    targetPos: WorldPoint,
    targetRadius: number,
  ): boolean {
    const dLen = Math.hypot(dir.x, dir.z);
    if (dLen < 1e-4) return false;
    const nx = dir.x / dLen;
    const nz = dir.z / dLen;
    const px = targetPos.x - origin.x;
    const pz = targetPos.z - origin.z;
    const along = px * nx + pz * nz;
    if (along < -targetRadius || along > length + targetRadius) return false;
    const perp = Math.abs(px * -nz + pz * nx);
    return perp <= halfWidth + targetRadius;
  }
}
