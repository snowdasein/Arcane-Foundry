import { ARENA_PLAYABLE_RADIUS, resolveCircleVsCollider, type ArenaCollider } from '../world/colliders';
import { calculateScaledAmount } from './DamageSystem';
import type {
  EffectConfiguration,
  ElementId,
  StatusEffectInstance,
  StatusEffectType,
  TargetEntity,
} from './types';

export function recomputeTargetShield(target: TargetEntity): void {
  let total = 0;
  for (let i = target.statusEffects.length - 1; i >= 0; i--) {
    const fx = target.statusEffects[i];
    if (fx.type === 'shield') {
      if (fx.remainingSeconds <= 0 || fx.magnitude <= 0) {
        target.statusEffects.splice(i, 1);
      } else {
        total += fx.magnitude;
      }
    }
  }
  target.shield = Math.max(0, Math.round(total));
}

/**
 * Deterministically drains active shield status instances shortest-remaining-duration first,
 * purging any expired shield instances before absorbing damage.
 */
export function drainTargetShields(target: TargetEntity, requestedAbsorb: number): number {
  let hasAnyShieldStatus = false;
  let removedExpired = false;
  for (let i = target.statusEffects.length - 1; i >= 0; i--) {
    const fx = target.statusEffects[i];
    if (fx.type === 'shield') {
      hasAnyShieldStatus = true;
      if (fx.remainingSeconds <= 0 || fx.magnitude <= 0) {
        target.statusEffects.splice(i, 1);
        removedExpired = true;
      }
    }
  }

  if (hasAnyShieldStatus && removedExpired) {
    recomputeTargetShield(target);
  }

  if (target.shield <= 0 || requestedAbsorb <= 0) return 0;

  const activeIndices: number[] = [];
  for (let i = 0; i < target.statusEffects.length; i++) {
    const fx = target.statusEffects[i];
    if (fx.type === 'shield' && fx.remainingSeconds > 0 && fx.magnitude > 0) {
      activeIndices.push(i);
    }
  }

  const remainingRequested = Math.max(0, Math.round(requestedAbsorb));

  // If no status-backed shields exist, honor direct target.shield pool (Phase 3 contract)
  if (activeIndices.length === 0) {
    if (hasAnyShieldStatus) {
      target.shield = 0;
      return 0;
    }
    const directAbsorb = Math.min(target.shield, remainingRequested);
    target.shield = Math.max(0, target.shield - directAbsorb);
    return directAbsorb;
  }

  // Shortest remaining duration absorbs first to preserve longer-lasting wards
  activeIndices.sort((a, b) => {
    const fa = target.statusEffects[a];
    const fb = target.statusEffects[b];
    if (fa.remainingSeconds !== fb.remainingSeconds) {
      return fa.remainingSeconds - fb.remainingSeconds;
    }
    return fa.id - fb.id;
  });

  let remaining = remainingRequested;
  let totalDrained = 0;
  const toRemove = new Set<number>();

  for (let k = 0; k < activeIndices.length && remaining > 0; k++) {
    const idx = activeIndices[k];
    const fx = target.statusEffects[idx];
    const take = Math.min(fx.magnitude, remaining);
    fx.magnitude -= take;
    remaining -= take;
    totalDrained += take;
    if (fx.magnitude <= 0) {
      toRemove.add(idx);
    }
  }

  if (toRemove.size > 0) {
    for (let i = target.statusEffects.length - 1; i >= 0; i--) {
      if (toRemove.has(i)) {
        target.statusEffects.splice(i, 1);
      }
    }
  }

  recomputeTargetShield(target);
  return totalDrained;
}

export function isStatusEffectType(type: EffectConfiguration['type']): type is StatusEffectType {
  return (
    type === 'burn' ||
    type === 'freeze' ||
    type === 'slow' ||
    type === 'stun' ||
    type === 'dot' ||
    type === 'shield'
  );
}

/**
 * Checks whether a target passes an effect's targetFilter relative to the caster.
 */
export function matchesTargetFilter(
  filter: EffectConfiguration['targetFilter'],
  target: TargetEntity,
  ownerId: string,
): boolean {
  const isSelf = target.id === ownerId;
  if (filter === 'any') return true;
  if (filter === 'self') return isSelf;
  if (filter === 'ally') return isSelf || target.kind === 'player';
  return !isSelf && target.kind !== 'player';
}

/**
 * Applies a status effect using its declared stacking policy.
 */
export function applyStatusEffect(
  target: TargetEntity,
  effect: EffectConfiguration,
  element: ElementId,
  sourceId: string,
  instanceId: number,
  powerMultiplier = 1,
  spellId?: string,
  executionId?: number,
): StatusEffectInstance | null {
  if (!isStatusEffectType(effect.type)) return null;
  if (!target.alive) return null;

  const duration = Math.max(0.05, effect.durationSeconds);
  const scaledMagnitude =
    effect.type === 'burn' || effect.type === 'dot' || effect.type === 'shield'
      ? calculateScaledAmount(effect.magnitude, element, powerMultiplier)
      : effect.magnitude;

  const existing = target.statusEffects.find((fx) => fx.type === effect.type && fx.element === element);

  if (existing) {
    switch (effect.stacking) {
      case 'ignore':
        return existing;
      case 'refresh':
        existing.remainingSeconds = duration;
        existing.durationSeconds = duration;
        if (scaledMagnitude >= existing.magnitude) {
          existing.magnitude = scaledMagnitude;
          existing.sourceId = sourceId;
          if (spellId !== undefined) existing.spellId = spellId;
          if (executionId !== undefined) existing.executionId = executionId;
        }
        recomputeTargetShield(target);
        return existing;
      case 'replace_stronger':
        if (scaledMagnitude >= existing.magnitude) {
          existing.magnitude = scaledMagnitude;
          existing.remainingSeconds = duration;
          existing.durationSeconds = duration;
          existing.sourceId = sourceId;
          if (spellId !== undefined) existing.spellId = spellId;
          if (executionId !== undefined) existing.executionId = executionId;
        }
        recomputeTargetShield(target);
        return existing;
      case 'stack':
        existing.stacks = Math.min(5, existing.stacks + 1);
        existing.magnitude += scaledMagnitude;
        existing.remainingSeconds = duration;
        existing.durationSeconds = duration;
        existing.sourceId = sourceId;
        if (spellId !== undefined) existing.spellId = spellId;
        if (executionId !== undefined) existing.executionId = executionId;
        recomputeTargetShield(target);
        return existing;
    }
  }

  const instance: StatusEffectInstance = {
    id: instanceId,
    type: effect.type,
    element,
    sourceId,
    spellId,
    executionId,
    remainingSeconds: duration,
    durationSeconds: duration,
    magnitude: scaledMagnitude,
    tickIntervalSeconds: Math.max(0, effect.tickIntervalSeconds),
    tickAccumulator: 0,
    stacks: 1,
  };
  target.statusEffects.push(instance);
  if (effect.type === 'shield') {
    recomputeTargetShield(target);
  }
  return instance;
}

/**
 * Returns the movement speed multiplier for a target based on active CC statuses.
 */
export function getTargetSpeedMultiplier(target: TargetEntity): number {
  let maxSlow = 0;
  for (let i = 0; i < target.statusEffects.length; i++) {
    const fx = target.statusEffects[i];
    if (fx.remainingSeconds <= 0) continue;
    if (fx.type === 'freeze' || fx.type === 'stun') {
      return 0;
    }
    if (fx.type === 'slow') {
      maxSlow = Math.max(maxSlow, Math.min(0.85, fx.magnitude));
    }
  }
  return Math.max(0.15, 1 - maxSlow);
}

/**
 * Applies horizontal knockback impulse to a target away from a blast origin or along a direction.
 */
export function applyKnockbackImpulse(
  target: TargetEntity,
  dirX: number,
  dirZ: number,
  strength: number,
): void {
  if (!Number.isFinite(strength) || strength <= 0) return;
  const lenSq = dirX * dirX + dirZ * dirZ;
  if (lenSq < 1e-6) {
    target.velocity.z -= strength;
    return;
  }
  const inv = 1 / Math.sqrt(lenSq);
  target.velocity.x += dirX * inv * strength;
  target.velocity.z += dirZ * inv * strength;
}

/**
 * Advances status timers, triggers periodic burn/DoT damage ticks, and clears expired effects.
 */
export function tickStatusEffects(
  target: TargetEntity,
  dt: number,
  onPeriodicDamage: (target: TargetEntity, fx: StatusEffectInstance, amount: number) => void,
): void {
  if (!Number.isFinite(dt) || dt <= 0) return;

  if (target.hitFlashTimer > 0) {
    target.hitFlashTimer = Math.max(0, target.hitFlashTimer - dt);
  }
  if (target.lastDamageTimer > 0) {
    target.lastDamageTimer = Math.max(0, target.lastDamageTimer - dt);
  }

  let shieldDirty = false;
  for (let i = target.statusEffects.length - 1; i >= 0; i--) {
    const fx = target.statusEffects[i];
    fx.remainingSeconds -= dt;

    if ((fx.type === 'burn' || fx.type === 'dot') && fx.tickIntervalSeconds > 0 && target.alive) {
      fx.tickAccumulator += dt;
      while (fx.tickAccumulator >= fx.tickIntervalSeconds && target.alive) {
        fx.tickAccumulator -= fx.tickIntervalSeconds;
        onPeriodicDamage(target, fx, Math.max(1, Math.round(fx.magnitude)));
      }
    }

    if (fx.remainingSeconds <= 0) {
      if (fx.type === 'shield') shieldDirty = true;
      target.statusEffects.splice(i, 1);
    }
  }

  if (shieldDirty) {
    recomputeTargetShield(target);
  }
}

/**
 * Integrates horizontal knockback velocity for non-player targets with friction
 * damping and arena obstacle collision so knocked dummies stay inside the courtyard.
 */
export function tickTargetPhysics(
  target: TargetEntity,
  dt: number,
  colliders: readonly ArenaCollider[],
  arenaRadius = ARENA_PLAYABLE_RADIUS,
): void {
  if (target.kind === 'player' || !Number.isFinite(dt) || dt <= 0) return;

  const speedSq = target.velocity.x * target.velocity.x + target.velocity.z * target.velocity.z;
  if (speedSq < 1e-4) {
    target.velocity.x = 0;
    target.velocity.z = 0;
    return;
  }

  target.position.x += target.velocity.x * dt;
  target.position.z += target.velocity.z * dt;

  // Exponential ground friction
  const damping = Math.exp(-6.5 * dt);
  target.velocity.x *= damping;
  target.velocity.z *= damping;

  // Keep inside courtyard rim
  const maxR = arenaRadius - target.radius;
  const distSq = target.position.x * target.position.x + target.position.z * target.position.z;
  if (distSq > maxR * maxR) {
    const dist = Math.sqrt(distSq);
    target.position.x = (target.position.x / dist) * maxR;
    target.position.z = (target.position.z / dist) * maxR;
    target.velocity.x *= -0.35;
    target.velocity.z *= -0.35;
  }

  // Prevent pushing dummies inside pillars/plinths
  for (let i = 0; i < colliders.length; i++) {
    resolveCircleVsCollider(target.position, target.radius, 0, colliders[i]);
  }
}
