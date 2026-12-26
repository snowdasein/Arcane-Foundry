/**
 * Single source of truth for Sanctum Courtyard obstacle geometry and collision shapes.
 * Shared by both visual world construction (SanctumWorld.ts) and pure physics/camera
 * collision solvers so visuals and hitboxes can never drift apart.
 */

export interface BoxCollider {
  kind: 'box';
  id: string;
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  maxY: number;
}

export interface CylinderCollider {
  kind: 'cylinder';
  id: string;
  centerX: number;
  centerZ: number;
  radius: number;
  maxY: number;
}

export type ArenaCollider = BoxCollider | CylinderCollider;

export const ARENA_PLAYABLE_RADIUS = 9.75;
export const SUN_GATE_Z = -8.2;

export const PILLAR_ANGLES: readonly number[] = [0.68, 1.38, 2.08, -0.68, -1.38, -2.08];
export const PILLAR_BROKEN_HEIGHTS: readonly number[] = [1.0, 0.72, 1.0, 0.85, 1.0, 0.64];
export const PILLAR_RING_RADIUS = 9.95;

export const BRAZIER_POSITIONS: ReadonlyArray<readonly [number, number]> = [
  [-4.8, -5.6],
  [4.8, -5.6],
  [-6.2, 1.4],
  [6.2, 1.4],
];

/**
 * Generates the exact solid obstacles placed on the Sanctum Courtyard dais.
 */
export function buildArenaColliders(): ArenaCollider[] {
  const colliders: ArenaCollider[] = [
    // Sun-Gate Archway left and right stone plinths
    {
      kind: 'box',
      id: 'arch_plinth_left',
      centerX: -3.1,
      centerZ: SUN_GATE_Z,
      halfWidth: 1.05,
      halfDepth: 0.9,
      maxY: 6.2,
    },
    {
      kind: 'box',
      id: 'arch_plinth_right',
      centerX: 3.1,
      centerZ: SUN_GATE_Z,
      halfWidth: 1.05,
      halfDepth: 0.9,
      maxY: 6.2,
    },
    // Central Arcane Obelisk stone pedestal
    {
      kind: 'cylinder',
      id: 'obelisk_pedestal',
      centerX: 0,
      centerZ: SUN_GATE_Z,
      radius: 1.2,
      maxY: 0.6,
    },
  ];

  // Perimeter colonnade pillars
  PILLAR_ANGLES.forEach((angle, idx) => {
    const heightScale = PILLAR_BROKEN_HEIGHTS[idx];
    colliders.push({
      kind: 'box',
      id: `colonnade_pillar_${idx}`,
      centerX: Math.sin(angle) * PILLAR_RING_RADIUS,
      centerZ: Math.cos(angle) * PILLAR_RING_RADIUS,
      halfWidth: 0.56,
      halfDepth: 0.56,
      maxY: 0.35 + 3.1 * heightScale + (heightScale > 0.9 ? 0.28 : 0),
    });
  });

  // Standing tripod braziers
  BRAZIER_POSITIONS.forEach(([bx, bz], idx) => {
    colliders.push({
      kind: 'cylinder',
      id: `brazier_${idx}`,
      centerX: bx,
      centerZ: bz,
      radius: 0.52,
      maxY: 1.45,
    });
  });

  return colliders;
}

export const ARENA_COLLIDERS: readonly ArenaCollider[] = buildArenaColliders();

/**
 * Resolves horizontal player circle collision against a solid arena obstacle,
 * pushing the player cleanly outward along the shortest separation axis so they
 * can slide smoothly around walls and pillars.
 */
export function resolveCircleVsCollider(
  pos: { x: number; z: number },
  playerRadius: number,
  playerBottomY: number,
  collider: ArenaCollider,
): boolean {
  // Allow jumping cleanly above low obstacles such as the obelisk pedestal
  if (playerBottomY >= collider.maxY - 0.05) {
    return false;
  }

  if (collider.kind === 'cylinder') {
    const dx = pos.x - collider.centerX;
    const dz = pos.z - collider.centerZ;
    const minDist = playerRadius + collider.radius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) {
      return false;
    }
    if (distSq < 1e-8) {
      pos.z = collider.centerZ + minDist;
      return true;
    }
    const dist = Math.sqrt(distSq);
    const push = (minDist - dist) / dist;
    pos.x += dx * push;
    pos.z += dz * push;
    return true;
  }

  // Circle vs Axis-Aligned Box (with smooth corner slide)
  const closestX = Math.max(
    collider.centerX - collider.halfWidth,
    Math.min(pos.x, collider.centerX + collider.halfWidth),
  );
  const closestZ = Math.max(
    collider.centerZ - collider.halfDepth,
    Math.min(pos.z, collider.centerZ + collider.halfDepth),
  );
  const dx = pos.x - closestX;
  const dz = pos.z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= playerRadius * playerRadius) {
    return false;
  }

  if (distSq < 1e-8) {
    // Center is inside the box; push out along the shallowest axis
    const overlapLeft = pos.x - (collider.centerX - collider.halfWidth);
    const overlapRight = collider.centerX + collider.halfWidth - pos.x;
    const overlapBack = pos.z - (collider.centerZ - collider.halfDepth);
    const overlapFront = collider.centerZ + collider.halfDepth - pos.z;
    const minOverlap = Math.min(overlapLeft, overlapRight, overlapBack, overlapFront);
    if (minOverlap === overlapLeft) {
      pos.x = collider.centerX - collider.halfWidth - playerRadius;
    } else if (minOverlap === overlapRight) {
      pos.x = collider.centerX + collider.halfWidth + playerRadius;
    } else if (minOverlap === overlapBack) {
      pos.z = collider.centerZ - collider.halfDepth - playerRadius;
    } else {
      pos.z = collider.centerZ + collider.halfDepth + playerRadius;
    }
    return true;
  }

  const dist = Math.sqrt(distSq);
  const push = (playerRadius - dist) / dist;
  pos.x += dx * push;
  pos.z += dz * push;
  return true;
}

/**
 * Computes the maximum safe fraction [0..1] along a ray segment from camera anchor
 * to desired camera position before hitting a solid tall arena obstacle.
 */
export function computeCameraObstructionFraction(
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  colliders: readonly ArenaCollider[],
  padding = 0.35,
): number {
  const dirX = endX - startX;
  const dirZ = endZ - startZ;
  const dirY = endY - startY;
  let bestT = 1.0;

  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    if (col.maxY < 1.8) continue; // Ignore low pedestals

    if (col.kind === 'box') {
      const minX = col.centerX - col.halfWidth - padding;
      const maxX = col.centerX + col.halfWidth + padding;
      const minZ = col.centerZ - col.halfDepth - padding;
      const maxZ = col.centerZ + col.halfDepth + padding;

      let tMin = 0;
      let tMax = bestT;

      if (Math.abs(dirX) < 1e-6) {
        if (startX < minX || startX > maxX) continue;
      } else {
        const inv = 1 / dirX;
        let t1 = (minX - startX) * inv;
        let t2 = (maxX - startX) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dirZ) < 1e-6) {
        if (startZ < minZ || startZ > maxZ) continue;
      } else {
        const inv = 1 / dirZ;
        let t1 = (minZ - startZ) * inv;
        let t2 = (maxZ - startZ) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (tMin > 0 && tMin < bestT) {
        const hitY = startY + dirY * tMin;
        if (hitY <= col.maxY + padding) {
          bestT = tMin;
        }
      }
    }
  }

  return Math.max(0.28, bestT);
}
