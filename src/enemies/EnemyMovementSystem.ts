import { shortestAngleDelta } from '../player/state';
import {
  ARENA_PLAYABLE_RADIUS,
  resolveCircleVsCollider,
  type ArenaCollider,
} from '../world/colliders';
import type { WorldPoint } from '../combat/DamageTypes';
import type { EnemyMovementConfig } from './EnemyTypes';

/**
 * Lightweight frame-rate-independent ground navigation for Sanctum Courtyard:
 * supports chasing, retreating, strafing, patrolling, returning to spawn,
 * smooth turning, arena boundary clamping, solid obstacle sliding, and soft enemy separation.
 */
export class EnemyMovementSystem {
  private readonly config: EnemyMovementConfig;
  private readonly radius: number;
  private strafeSign = 1;
  private strafeSwapTimer = 2.6;
  private patrolAngle = 0;

  constructor(config: EnemyMovementConfig, radius: number) {
    this.config = config;
    this.radius = Math.max(0.25, radius);
  }

  pickPatrolTarget(spawn: WorldPoint, out: WorldPoint, dt: number): WorldPoint {
    this.patrolAngle += dt * 0.45;
    out.x = spawn.x + Math.cos(this.patrolAngle) * this.config.patrolRadius;
    out.y = spawn.y;
    out.z = spawn.z + Math.sin(this.patrolAngle) * this.config.patrolRadius;
    return out;
  }

  /**
   * Steers position & velocity toward a desired horizontal direction and speed,
   * applying obstacle sliding, arena boundary clamping, and soft peer separation.
   */
  step(
    dt: number,
    position: WorldPoint,
    velocity: WorldPoint,
    yawRef: { value: number },
    wishDirX: number,
    wishDirZ: number,
    targetSpeed: number,
    faceYaw: number | null,
    speedMultiplier: number,
    colliders: readonly ArenaCollider[],
    separationX = 0,
    separationZ = 0,
    arenaRadius = ARENA_PLAYABLE_RADIUS,
  ): number {
    if (!Number.isFinite(dt) || dt <= 0) return Math.hypot(velocity.x, velocity.z);

    const effSpeed = Math.max(0, targetSpeed * Math.max(0, speedMultiplier));
    const wishLen = Math.hypot(wishDirX, wishDirZ);
    const nx = wishLen > 1e-4 ? wishDirX / wishLen : 0;
    const nz = wishLen > 1e-4 ? wishDirZ / wishLen : 0;

    // Combine soft separation steering away from overlapping allies
    let combinedX = nx * effSpeed + separationX;
    let combinedZ = nz * effSpeed + separationZ;
    const combinedLen = Math.hypot(combinedX, combinedZ);
    const maxAllowed = Math.max(effSpeed, 2.2);
    if (combinedLen > maxAllowed && combinedLen > 1e-4) {
      combinedX = (combinedX / combinedLen) * maxAllowed;
      combinedZ = (combinedZ / combinedLen) * maxAllowed;
    }

    const accel = wishLen > 0.05 ? this.config.acceleration : this.config.deceleration;
    const dvx = combinedX - velocity.x;
    const dvz = combinedZ - velocity.z;
    const dvLen = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;

    if (dvLen <= maxDv || dvLen < 1e-5) {
      velocity.x = combinedX;
      velocity.z = combinedZ;
    } else {
      const s = maxDv / dvLen;
      velocity.x += dvx * s;
      velocity.z += dvz * s;
    }

    // Apply exponential knockback decay if velocity exceeds normal chase speed
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    position.y = 0;

    // Solid obstacle resolution (two passes prevent corner clipping)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < colliders.length; i++) {
        resolveCircleVsCollider(position, this.radius, 0, colliders[i]);
      }
      const maxR = Math.max(1, arenaRadius - this.radius * 0.6);
      const rDist = Math.hypot(position.x, position.z);
      if (rDist > maxR && rDist > 1e-5) {
        const scale = maxR / rDist;
        position.x *= scale;
        position.z *= scale;
      }
    }

    // Smooth orientation turning
    const desiredYaw =
      faceYaw !== null
        ? faceYaw
        : wishLen > 0.1
          ? Math.atan2(nx, nz)
          : yawRef.value;
    const delta = shortestAngleDelta(yawRef.value, desiredYaw);
    yawRef.value += delta * (1 - Math.exp(-this.config.turnSpeedRadPerSec * dt));

    this.strafeSwapTimer -= dt;
    if (this.strafeSwapTimer <= 0) {
      this.strafeSign = -this.strafeSign;
      this.strafeSwapTimer = 2.4 + Math.random() * 1.6;
    }

    return Math.hypot(velocity.x, velocity.z);
  }

  getStrafeSign(): number {
    return this.strafeSign;
  }

  stop(velocity: WorldPoint): void {
    velocity.x = 0;
    velocity.y = 0;
    velocity.z = 0;
  }
}
