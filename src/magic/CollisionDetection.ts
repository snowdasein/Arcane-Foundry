import { ARENA_PLAYABLE_RADIUS, type ArenaCollider } from '../world/colliders';
import type { TargetEntity, Vec3Mutable } from './types';

export interface WorldCollisionResult {
  hit: boolean;
  normalX: number;
  normalY: number;
  normalZ: number;
  colliderId?: string;
}

export interface BeamRaycastResult {
  endPoint: Vec3Mutable;
  hitTargets: TargetEntity[];
  hitObstacle: boolean;
}

/**
 * Checks sphere collision against the courtyard floor, outer boundary rim,
 * and shared ARENA_COLLIDERS obstacles. Returns a bounce normal when hit.
 */
export function checkSphereVsWorld(
  pos: Vec3Mutable,
  radius: number,
  colliders: readonly ArenaCollider[],
  arenaRadius = ARENA_PLAYABLE_RADIUS + 2.2,
): WorldCollisionResult {
  // Ground plane
  if (pos.y - radius <= 0) {
    return { hit: true, normalX: 0, normalY: 1, normalZ: 0, colliderId: 'ground' };
  }

  // Courtyard perimeter guard so projectiles don't fly infinitely far inside closed spaces
  const rSq = pos.x * pos.x + pos.z * pos.z;
  const limit = arenaRadius;
  if (rSq >= limit * limit && pos.y < 3.6) {
    const dist = Math.sqrt(rSq) || 1;
    return {
      hit: true,
      normalX: -pos.x / dist,
      normalY: 0,
      normalZ: -pos.z / dist,
      colliderId: 'arena_rim',
    };
  }

  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    if (pos.y - radius >= col.maxY) continue;

    if (col.kind === 'cylinder') {
      const dx = pos.x - col.centerX;
      const dz = pos.z - col.centerZ;
      const minDist = col.radius + radius;
      const distSq = dx * dx + dz * dz;
      if (distSq <= minDist * minDist) {
        const dist = Math.sqrt(distSq) || 1;
        return {
          hit: true,
          normalX: dx / dist,
          normalY: 0,
          normalZ: dz / dist,
          colliderId: col.id,
        };
      }
    } else {
      const closestX = Math.max(col.centerX - col.halfWidth, Math.min(pos.x, col.centerX + col.halfWidth));
      const closestZ = Math.max(col.centerZ - col.halfDepth, Math.min(pos.z, col.centerZ + col.halfDepth));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq <= radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          return {
            hit: true,
            normalX: dx / dist,
            normalY: 0,
            normalZ: dz / dist,
            colliderId: col.id,
          };
        }
        return { hit: true, normalX: 0, normalY: 0, normalZ: 1, colliderId: col.id };
      }
    }
  }

  return { hit: false, normalX: 0, normalY: 1, normalZ: 0 };
}

/**
 * Finds all alive targets intersecting a sphere (optionally skipping owner or already-hit IDs).
 */
export function findTargetsInSphere(
  center: Vec3Mutable,
  radius: number,
  targets: readonly TargetEntity[],
  ownerId: string,
  includeSelf = false,
  skipIds?: Set<string>,
): TargetEntity[] {
  const hits: TargetEntity[] = [];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive) continue;
    if (!includeSelf && t.id === ownerId) continue;
    if (skipIds?.has(t.id)) continue;

    // Closest vertical point along target cylinder/capsule
    const clampedY = Math.max(t.position.y, Math.min(center.y, t.position.y + t.height));
    const dx = center.x - t.position.x;
    const dy = center.y - clampedY;
    const dz = center.z - t.position.z;
    const maxDist = radius + t.radius;
    if (dx * dx + dy * dy + dz * dz <= maxDist * maxDist) {
      hits.push(t);
    }
  }
  return hits;
}

/**
 * Returns horizontal ray-cylinder/box distance t in [0..maxRange], or null if no hit.
 */
export function intersectRayCollider(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxRange: number,
  col: ArenaCollider,
  padding: number,
): number | null {
  if (col.kind === 'cylinder') {
    const fx = ox - col.centerX;
    const fz = oz - col.centerZ;
    const r = col.radius + padding;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t >= 0 && t <= maxRange) {
      const hitY = oy + dy * t;
      if (hitY >= 0 && hitY <= col.maxY) return t;
    }
    return null;
  }

  const minX = col.centerX - col.halfWidth - padding;
  const maxX = col.centerX + col.halfWidth + padding;
  const minZ = col.centerZ - col.halfDepth - padding;
  const maxZ = col.centerZ + col.halfDepth + padding;

  let tMin = 0;
  let tMax = maxRange;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin >= 0 && tMin <= maxRange) {
    const hitY = oy + dy * tMin;
    if (hitY >= 0 && hitY <= col.maxY) return tMin;
  }
  return null;
}

/**
 * Casts a spell beam against arena obstacles and target entities with optional piercing.
 */
export function raycastSpellBeam(
  origin: Vec3Mutable,
  direction: Vec3Mutable,
  range: number,
  width: number,
  targets: readonly TargetEntity[],
  colliders: readonly ArenaCollider[],
  ownerId: string,
  maxPierces = 0,
): BeamRaycastResult {
  const dirLen = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const dx = direction.x / dirLen;
  const dy = direction.y / dirLen;
  const dz = direction.z / dirLen;

  let obstacleDist = range;
  let hitObstacle = false;
  for (let i = 0; i < colliders.length; i++) {
    const t = intersectRayCollider(
      origin.x,
      origin.y,
      origin.z,
      dx,
      dy,
      dz,
      obstacleDist,
      colliders[i],
      Math.max(0.08, width * 0.25),
    );
    if (t !== null && t < obstacleDist) {
      obstacleDist = t;
      hitObstacle = true;
    }
  }

  // Test ground intersection if aiming downward
  if (dy < -1e-4) {
    const groundT = -origin.y / dy;
    if (groundT > 0 && groundT < obstacleDist) {
      obstacleDist = groundT;
      hitObstacle = true;
    }
  }

  const candidates: Array<{ target: TargetEntity; dist: number }> = [];
  const beamRadius = Math.max(0.18, width * 0.5);

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target.alive || target.id === ownerId) continue;

    // Closest point along ray to target center
    const centerY = target.position.y + target.height * 0.5;
    const toX = target.position.x - origin.x;
    const toY = centerY - origin.y;
    const toZ = target.position.z - origin.z;
    const proj = toX * dx + toY * dy + toZ * dz;
    if (proj < 0 || proj > obstacleDist) continue;

    const closestX = origin.x + dx * proj;
    const closestY = origin.y + dy * proj;
    const closestZ = origin.z + dz * proj;

    const clampedY = Math.max(target.position.y, Math.min(closestY, target.position.y + target.height));
    const distSq =
      (closestX - target.position.x) * (closestX - target.position.x) +
      (closestY - clampedY) * (closestY - clampedY) +
      (closestZ - target.position.z) * (closestZ - target.position.z);
    const hitR = target.radius + beamRadius;

    if (distSq <= hitR * hitR) {
      candidates.push({ target, dist: proj });
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  const maxHits = Math.max(1, 1 + maxPierces);
  const hitTargets: TargetEntity[] = [];
  let endDist = obstacleDist;

  for (let i = 0; i < candidates.length && hitTargets.length < maxHits; i++) {
    hitTargets.push(candidates[i].target);
    if (maxPierces === 0) {
      endDist = candidates[i].dist;
      break;
    }
  }

  return {
    endPoint: {
      x: origin.x + dx * endDist,
      y: origin.y + dy * endDist,
      z: origin.z + dz * endDist,
    },
    hitTargets,
    hitObstacle,
  };
}
