import type { WorldPoint } from '../combat/DamageTypes';
import type { EnemyTargetView } from './EnemyTypes';

/**
 * Provides targeting geometry, angle checks, and capped ballistic lead prediction
 * for ranged enemy spells so attacks feel intelligent yet dodgeable.
 */
export class EnemyTargetingSystem {
  computeDistanceXZ(a: WorldPoint, b: WorldPoint): number {
    return Math.hypot(b.x - a.x, b.z - a.z);
  }

  computeYawToward(from: WorldPoint, to: WorldPoint): number {
    return Math.atan2(to.x - from.x, to.z - from.z);
  }

  /**
   * Computes a normalized direction vector toward a target's center mass,
   * optionally leading horizontal velocity within a safe capped time window.
   */
  computePredictedAimPoint(
    origin: WorldPoint,
    target: EnemyTargetView,
    projectileSpeed: number,
    out: WorldPoint,
    maxLeadSeconds = 0.45,
  ): WorldPoint {
    const baseY = target.position.y + Math.max(1.0, target.height * 0.68);
    if (!Number.isFinite(projectileSpeed) || projectileSpeed <= 1) {
      out.x = target.position.x;
      out.y = baseY;
      out.z = target.position.z;
      return out;
    }

    const dx = target.position.x - origin.x;
    const dz = target.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    const leadT = Math.min(maxLeadSeconds, Math.max(0, (dist / projectileSpeed) * 0.65));

    out.x = target.position.x + (Number.isFinite(target.velocity.x) ? target.velocity.x * leadT : 0);
    out.y = baseY;
    out.z = target.position.z + (Number.isFinite(target.velocity.z) ? target.velocity.z * leadT : 0);
    return out;
  }

  isWithinMeleeCone(
    attackerPos: WorldPoint,
    attackerYaw: number,
    targetPos: WorldPoint,
    range: number,
    coneHalfAngleRad: number,
  ): boolean {
    const dx = targetPos.x - attackerPos.x;
    const dz = targetPos.z - attackerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range) return false;
    if (dist < 0.35) return true;
    const fwdX = Math.sin(attackerYaw);
    const fwdZ = Math.cos(attackerYaw);
    const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
    return dot >= Math.cos(coneHalfAngleRad);
  }
}
