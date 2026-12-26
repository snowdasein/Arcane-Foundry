import type { ArenaCollider } from '../world/colliders';
import { checkSphereVsWorld, findTargetsInSphere } from './CollisionDetection';
import type { ProjectileState, SpellDefinition, TargetEntity, Vec3Mutable } from './types';

export interface ProjectileImpactEvent {
  projectile: ProjectileState;
  spell: SpellDefinition;
  position: Vec3Mutable;
  directTarget: TargetEntity | null;
  isExplosion: boolean;
}

interface PoolSlot {
  state: ProjectileState;
  spell: SpellDefinition | null;
}

const GRAVITY = 9.81;

/**
 * Fixed-size pooled projectile simulation engine supporting straight, gravity,
 * homing, piercing, bouncing, orbiting, returning, explosive, and persistent spells.
 */
export class ProjectileSystem {
  public readonly maxPool: number;
  private readonly slots: PoolSlot[];
  private nextId = 1;

  constructor(maxPool = 48) {
    this.maxPool = Math.max(8, maxPool);
    this.slots = [];
    for (let i = 0; i < this.maxPool; i++) {
      this.slots.push({
        state: {
          active: false,
          id: 0,
          executionId: 0,
          spellId: '',
          element: 'arcane',
          ownerId: '',
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 },
          origin: { x: 0, y: 0, z: 0 },
          radius: 0.25,
          speed: 0,
          ageSeconds: 0,
          lifetimeSeconds: 1,
          maxDistance: 20,
          traveledDistance: 0,
          piercesRemaining: 0,
          bouncesRemaining: 0,
          returning: false,
          orbitAngle: 0,
          powerMultiplier: 1,
          hitTargetIds: new Set<string>(),
        },
        spell: null,
      });
    }
  }

  getActiveProjectiles(): readonly ProjectileState[] {
    const out: ProjectileState[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].state.active) {
        out.push(this.slots[i].state);
      }
    }
    return out;
  }

  /**
   * Zero-allocation iteration over active projectiles (used by MagicVFX every frame).
   */
  forEachActive(cb: (state: ProjectileState, spell: SpellDefinition) => void): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.state.active && slot.spell) {
        cb(slot.state, slot.spell);
      }
    }
  }

  spawn(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    origin: Vec3Mutable,
    direction: Vec3Mutable,
    powerMultiplier = 1,
  ): ProjectileState | null {
    // Reuse inactive slot, or recycle oldest slot if saturated
    let chosen: PoolSlot | null = null;
    let oldestAge = -1;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.state.active) {
        chosen = s;
        break;
      }
      if (s.state.ageSeconds > oldestAge) {
        oldestAge = s.state.ageSeconds;
        chosen = s;
      }
    }
    if (!chosen) return null;

    const len = Math.hypot(direction.x, direction.y, direction.z) || 1;
    const dx = direction.x / len;
    const dy = direction.y / len;
    const dz = direction.z / len;
    const speed = spell.behavior.traits.includes('stationary') ? 0 : spell.delivery.speed;

    const st = chosen.state;
    st.active = true;
    st.id = this.nextId++;
    st.executionId = executionId;
    st.spellId = spell.id;
    st.element = spell.element;
    st.secondaryElement = spell.fusionMeta?.secondaryElement;
    st.ownerId = ownerId;
    st.position.x = origin.x;
    st.position.y = origin.y;
    st.position.z = origin.z;
    st.origin.x = origin.x;
    st.origin.y = origin.y;
    st.origin.z = origin.z;
    st.velocity.x = dx * speed;
    st.velocity.y = dy * speed;
    st.velocity.z = dz * speed;
    st.radius = spell.delivery.radius;
    st.speed = speed;
    st.ageSeconds = 0;
    st.lifetimeSeconds = Math.max(0.1, spell.delivery.lifetimeSeconds);
    st.maxDistance = Math.max(1, spell.delivery.range);
    st.traveledDistance = 0;
    st.piercesRemaining = spell.behavior.traits.includes('piercing') ? Math.max(0, spell.behavior.maxPierces) : 0;
    st.bouncesRemaining = spell.behavior.traits.includes('bouncing') ? Math.max(0, spell.behavior.maxBounces) : 0;
    st.returning = false;
    st.orbitAngle = Math.atan2(dz, dx);
    st.powerMultiplier = powerMultiplier;
    st.hitTargetIds.clear();

    chosen.spell = spell;
    return st;
  }

  update(
    dt: number,
    targets: readonly TargetEntity[],
    colliders: readonly ArenaCollider[],
    ownerPosition: Vec3Mutable,
    onImpact: (event: ProjectileImpactEvent) => void,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const st = slot.state;
      const spell = slot.spell;
      if (!st.active || !spell) continue;

      st.ageSeconds += dt;
      const traits = spell.behavior.traits;
      const isOrbiting = traits.includes('orbiting');
      const isHoming = traits.includes('homing');
      const isReturning = traits.includes('returning');
      const isExplosive = traits.includes('explosive') && spell.behavior.explosionRadius > 0;
      const isPersistent = traits.includes('persistent');

      // Lifetime expiration
      if (st.ageSeconds >= st.lifetimeSeconds) {
        if (isExplosive) {
          onImpact({
            projectile: st,
            spell,
            position: { x: st.position.x, y: st.position.y, z: st.position.z },
            directTarget: null,
            isExplosion: true,
          });
        }
        st.active = false;
        slot.spell = null;
        continue;
      }

      if (isOrbiting) {
        st.orbitAngle += spell.behavior.orbitAngularSpeed * dt;
        const r = Math.max(1.0, spell.behavior.orbitRadius);
        st.position.x = ownerPosition.x + Math.cos(st.orbitAngle) * r;
        st.position.z = ownerPosition.z + Math.sin(st.orbitAngle) * r;
        st.position.y = ownerPosition.y + spell.delivery.offsetY;
      } else {
        // Optional returning turn-back
        if (isReturning && !st.returning && (st.traveledDistance >= st.maxDistance * 0.5 || st.ageSeconds >= st.lifetimeSeconds * 0.5)) {
          st.returning = true;
          st.hitTargetIds.clear();
        }

        if (st.returning) {
          const toX = ownerPosition.x - st.position.x;
          const toY = ownerPosition.y + spell.delivery.offsetY - st.position.y;
          const toZ = ownerPosition.z - st.position.z;
          const dist = Math.hypot(toX, toY, toZ);
          if (dist < 0.75) {
            st.active = false;
            slot.spell = null;
            continue;
          }
          st.velocity.x = (toX / dist) * st.speed;
          st.velocity.y = (toY / dist) * st.speed;
          st.velocity.z = (toZ / dist) * st.speed;
        } else if (isHoming && st.speed > 0.1) {
          // Prefer alive enemies aligned with the projectile's flight cone before flank targets
          const vLenCur = Math.hypot(st.velocity.x, st.velocity.y, st.velocity.z) || st.speed;
          const curDirX = st.velocity.x / vLenCur;
          const curDirY = st.velocity.y / vLenCur;
          const curDirZ = st.velocity.z / vLenCur;
          let bestTarget: TargetEntity | null = null;
          let bestScore = Infinity;
          const maxRangeSq = spell.behavior.homingRange * spell.behavior.homingRange;
          for (let j = 0; j < targets.length; j++) {
            const t = targets[j];
            if (!t.alive || t.id === st.ownerId || t.kind === 'player' || st.hitTargetIds.has(t.id)) continue;
            const tx = t.position.x - st.position.x;
            const ty = t.position.y + t.height * 0.55 - st.position.y;
            const tz = t.position.z - st.position.z;
            const dSq = tx * tx + ty * ty + tz * tz;
            if (dSq > maxRangeSq || dSq < 1e-4) continue;
            const dist = Math.sqrt(dSq);
            const dot = (tx * curDirX + ty * curDirY + tz * curDirZ) / dist;
            // Strongly favor forward targets while still allowing wide tracking if nothing ahead
            const penalty = dot >= 0 ? 1.0 - dot * 0.65 : 1.8 - dot * 0.5;
            const score = dist * penalty;
            if (score < bestScore) {
              bestScore = score;
              bestTarget = t;
            }
          }
          if (bestTarget) {
            const tx = bestTarget.position.x - st.position.x;
            const ty = bestTarget.position.y + bestTarget.height * 0.55 - st.position.y;
            const tz = bestTarget.position.z - st.position.z;
            const tLen = Math.hypot(tx, ty, tz) || 1;
            const desX = tx / tLen;
            const desY = ty / tLen;
            const desZ = tz / tLen;
            const vLen = Math.hypot(st.velocity.x, st.velocity.y, st.velocity.z) || st.speed;
            const curX = st.velocity.x / vLen;
            const curY = st.velocity.y / vLen;
            const curZ = st.velocity.z / vLen;
            const blend = Math.min(1, spell.behavior.homingTurnRateRadPerSec * dt);
            const nx = curX + (desX - curX) * blend;
            const ny = curY + (desY - curY) * blend;
            const nz = curZ + (desZ - curZ) * blend;
            const nLen = Math.hypot(nx, ny, nz) || 1;
            st.velocity.x = (nx / nLen) * st.speed;
            st.velocity.y = (ny / nLen) * st.speed;
            st.velocity.z = (nz / nLen) * st.speed;
          }
        }

        if (spell.behavior.useGravity) {
          st.velocity.y -= GRAVITY * spell.behavior.gravityScale * dt;
        }

        const stepX = st.velocity.x * dt;
        const stepY = st.velocity.y * dt;
        const stepZ = st.velocity.z * dt;
        st.position.x += stepX;
        st.position.y += stepY;
        st.position.z += stepZ;
        st.traveledDistance += Math.hypot(stepX, stepY, stepZ);

        if (!isReturning && st.traveledDistance >= st.maxDistance) {
          if (isExplosive) {
            onImpact({
              projectile: st,
              spell,
              position: { x: st.position.x, y: st.position.y, z: st.position.z },
              directTarget: null,
              isExplosion: true,
            });
          }
          st.active = false;
          slot.spell = null;
          continue;
        }
      }

      // Check target collisions
      const hits = findTargetsInSphere(st.position, st.radius, targets, st.ownerId, false, st.hitTargetIds);
      let destroyed = false;
      for (let h = 0; h < hits.length; h++) {
        const hitTarget = hits[h];
        st.hitTargetIds.add(hitTarget.id);

        onImpact({
          projectile: st,
          spell,
          position: { x: st.position.x, y: Math.max(0.25, st.position.y), z: st.position.z },
          directTarget: hitTarget,
          isExplosion: isExplosive,
        });

        if (isExplosive || (!isPersistent && st.piercesRemaining <= 0)) {
          destroyed = true;
          break;
        }
        if (st.piercesRemaining > 0) {
          st.piercesRemaining--;
        }
      }

      if (destroyed) {
        st.active = false;
        slot.spell = null;
        continue;
      }

      // Check arena/ground obstacle collision
      const worldHit = checkSphereVsWorld(st.position, st.radius, colliders);
      if (worldHit.hit) {
        if (st.bouncesRemaining > 0) {
          st.bouncesRemaining--;
          const dot =
            st.velocity.x * worldHit.normalX +
            st.velocity.y * worldHit.normalY +
            st.velocity.z * worldHit.normalZ;
          const damp = Math.max(0.2, Math.min(1, spell.behavior.bounceDamping || 0.7));
          st.velocity.x = (st.velocity.x - 2 * dot * worldHit.normalX) * damp;
          st.velocity.y = (st.velocity.y - 2 * dot * worldHit.normalY) * damp;
          st.velocity.z = (st.velocity.z - 2 * dot * worldHit.normalZ) * damp;
          st.position.x += worldHit.normalX * (st.radius * 0.65);
          st.position.y = Math.max(st.radius + 0.02, st.position.y + worldHit.normalY * (st.radius * 0.65));
          st.position.z += worldHit.normalZ * (st.radius * 0.65);
        } else {
          onImpact({
            projectile: st,
            spell,
            position: { x: st.position.x, y: Math.max(0.08, st.position.y), z: st.position.z },
            directTarget: null,
            isExplosion: isExplosive,
          });
          st.active = false;
          slot.spell = null;
        }
      }
    }
  }

  clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].state.active = false;
      this.slots[i].spell = null;
      this.slots[i].state.hitTargetIds.clear();
    }
  }
}
