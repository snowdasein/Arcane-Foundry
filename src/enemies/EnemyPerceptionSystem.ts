import type { ArenaCollider } from '../world/colliders';
import type { WorldPoint } from '../combat/DamageTypes';
import type { EnemyPerceptionConfig, EnemyTargetView } from './EnemyTypes';

/**
 * Pure 2D+height segment intersection against tall arena colliders (boxes & cylinders).
 * Used for lightweight, allocation-free enemy Line-of-Sight checks without Three.js raycasting.
 */
export function hasClearLineOfSight(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
  colliders: readonly ArenaCollider[],
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dy = toY - fromY;
  const segLenSq = dx * dx + dz * dz;
  if (segLenSq < 1e-6) return true;

  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    // Low pedestals (like the 0.6m obelisk plinth) do not block eye-level sightlines
    if (col.maxY < 1.3) continue;

    if (col.kind === 'box') {
      const minX = col.centerX - col.halfWidth;
      const maxX = col.centerX + col.halfWidth;
      const minZ = col.centerZ - col.halfDepth;
      const maxZ = col.centerZ + col.halfDepth;

      let tMin = 0;
      let tMax = 1;

      if (Math.abs(dx) < 1e-6) {
        if (fromX < minX || fromX > maxX) continue;
      } else {
        const inv = 1 / dx;
        let t1 = (minX - fromX) * inv;
        let t2 = (maxX - fromX) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dz) < 1e-6) {
        if (fromZ < minZ || fromZ > maxZ) continue;
      } else {
        const inv = 1 / dz;
        let t1 = (minZ - fromZ) * inv;
        let t2 = (maxZ - fromZ) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (tMin > 0.01 && tMin < 0.99) {
        const hitY = fromY + dy * tMin;
        if (hitY <= col.maxY) {
          return false;
        }
      }
    } else {
      // Cylinder segment test in XZ plane
      const fx = fromX - col.centerX;
      const fz = fromZ - col.centerZ;
      const a = segLenSq;
      const b = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - col.radius * col.radius;
      let disc = b * b - 4 * a * c;
      if (disc >= 0) {
        disc = Math.sqrt(disc);
        const t1 = (-b - disc) / (2 * a);
        const t2 = (-b + disc) / (2 * a);
        const hitT = t1 > 0.01 && t1 < 0.99 ? t1 : t2 > 0.01 && t2 < 0.99 ? t2 : -1;
        if (hitT >= 0) {
          const hitY = fromY + dy * hitT;
          if (hitY <= col.maxY) {
            return false;
          }
        }
      }
    }
  }

  return true;
}

/**
 * Interval-throttled perception sensor evaluating detection radius, FOV cone,
 * obstacle line-of-sight, and target memory decay.
 */
export class EnemyPerceptionSystem {
  private readonly config: EnemyPerceptionConfig;
  private timer = 0;
  private hasTarget = false;
  private hasLos = false;
  private lastKnownPosition: WorldPoint | null = null;
  private timeSinceSeen = 999;
  private alertLevel = 0;

  constructor(config: EnemyPerceptionConfig) {
    this.config = config;
    // Slight deterministic jitter option avoided; first tick checks immediately
    this.timer = 0;
  }

  hasLineOfSight(): boolean {
    return this.hasLos;
  }

  isTargetDetected(): boolean {
    return this.hasTarget;
  }

  getTimeSinceSeen(): number {
    return this.timeSinceSeen;
  }

  getLastKnownPosition(): WorldPoint | null {
    return this.lastKnownPosition ? { ...this.lastKnownPosition } : null;
  }

  getAlertLevel(): number {
    return this.alertLevel;
  }

  /**
   * Forces immediate alert toward a threat position (e.g. when player hits the enemy).
   */
  notifyThreat(position: WorldPoint): void {
    this.hasTarget = true;
    this.lastKnownPosition = { x: position.x, y: position.y, z: position.z };
    this.timeSinceSeen = 0;
    this.alertLevel = 1;
    this.timer = 0;
  }

  update(
    dt: number,
    selfPos: WorldPoint,
    selfYaw: number,
    target: EnemyTargetView,
    colliders: readonly ArenaCollider[],
  ): { distance: number; acquired: boolean; lost: boolean } {
    const dx = target.position.x - selfPos.x;
    const dz = target.position.z - selfPos.z;
    const distance = Math.hypot(dx, dz);

    if (!Number.isFinite(dt) || dt <= 0) {
      return { distance, acquired: false, lost: false };
    }

    if (!target.alive) {
      const wasTracking = this.hasTarget;
      this.hasLos = false;
      this.hasTarget = false;
      this.timeSinceSeen = 999;
      this.alertLevel = 0;
      return { distance, acquired: false, lost: wasTracking };
    }

    this.timeSinceSeen += dt;
    this.timer -= dt;
    if (this.timer > 0) {
      return { distance, acquired: false, lost: false };
    }
    this.timer = Math.max(0.05, this.config.updateIntervalSeconds);

    const prevHasTarget = this.hasTarget;
    const checkRange = prevHasTarget ? this.config.loseTargetRadius : this.config.detectionRadius;

    let visible = false;
    if (distance <= checkRange) {
      // Forward vector from yaw matching player convention: (sin(yaw), cos(yaw))
      const fwdX = Math.sin(selfYaw);
      const fwdZ = Math.cos(selfYaw);
      const invDist = distance > 1e-4 ? 1 / distance : 0;
      const dot = distance > 1e-4 ? (dx * invDist) * fwdX + (dz * invDist) * fwdZ : 1;
      const cosHalfFov = Math.cos(Math.min(Math.PI, this.config.fieldOfViewRad) * 0.5);
      // Close-range proximity awareness (within 2.6m) or inside FOV cone
      const inFov = prevHasTarget || distance <= 2.6 || dot >= cosHalfFov;

      if (inFov) {
        visible = hasClearLineOfSight(
          selfPos.x,
          selfPos.y + this.config.eyeHeight,
          selfPos.z,
          target.position.x,
          target.position.y + Math.min(1.5, target.height * 0.8),
          target.position.z,
          colliders,
        );
      }
    }

    this.hasLos = visible;
    if (visible) {
      this.hasTarget = true;
      this.lastKnownPosition = {
        x: target.position.x,
        y: target.position.y,
        z: target.position.z,
      };
      this.timeSinceSeen = 0;
      this.alertLevel = 1;
    } else if (this.timeSinceSeen > this.config.memoryDurationSeconds || distance > this.config.loseTargetRadius * 1.15) {
      this.hasTarget = false;
      this.alertLevel = Math.max(0, this.alertLevel - 0.35);
    }

    return {
      distance,
      acquired: !prevHasTarget && this.hasTarget,
      lost: prevHasTarget && !this.hasTarget,
    };
  }

  reset(): void {
    this.timer = 0;
    this.hasTarget = false;
    this.hasLos = false;
    this.lastKnownPosition = null;
    this.timeSinceSeen = 999;
    this.alertLevel = 0;
  }
}
