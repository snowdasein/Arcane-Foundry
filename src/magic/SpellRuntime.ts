import type { ArenaCollider } from '../world/colliders';
import { findTargetsInSphere, raycastSpellBeam } from './CollisionDetection';
import type {
  ActiveAreaState,
  ActiveBeamState,
  ElementId,
  SpellDefinition,
  TargetEntity,
  Vec3Mutable,
} from './types';

interface BeamSlot {
  state: ActiveBeamState;
  spell: SpellDefinition;
  persistent: boolean;
}

interface AreaSlot {
  state: ActiveAreaState;
  spell: SpellDefinition;
}

/**
 * Runtime manager for non-projectile active spells: instant/channeled beams,
 * self-centered AoE shockwaves, targeted ground eruptions, and self-cast pulses.
 */
export class SpellRuntime {
  private readonly beams: BeamSlot[] = [];
  private readonly areas: AreaSlot[] = [];
  private nextId = 1;

  forEachBeam(cb: (state: ActiveBeamState, spell: SpellDefinition) => void): void {
    for (let i = 0; i < this.beams.length; i++) {
      cb(this.beams[i].state, this.beams[i].spell);
    }
  }

  forEachArea(cb: (state: ActiveAreaState, spell: SpellDefinition) => void): void {
    for (let i = 0; i < this.areas.length; i++) {
      cb(this.areas[i].state, this.areas[i].spell);
    }
  }

  getActiveBeams(): readonly ActiveBeamState[] {
    return this.beams.map((b) => b.state);
  }

  getActiveAreas(): readonly ActiveAreaState[] {
    return this.areas.map((a) => a.state);
  }

  spawnBeam(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    origin: Vec3Mutable,
    direction: Vec3Mutable,
    powerMultiplier: number,
    persistent: boolean,
    targets: readonly TargetEntity[],
    colliders: readonly ArenaCollider[],
    onTickHits: (
      spell: SpellDefinition,
      executionId: number,
      hitTargets: readonly TargetEntity[],
      endPoint: Vec3Mutable,
      powerMultiplier: number,
    ) => void,
  ): ActiveBeamState {
    const ray = raycastSpellBeam(
      origin,
      direction,
      spell.delivery.range,
      spell.delivery.width,
      targets,
      colliders,
      ownerId,
      spell.behavior.maxPierces,
    );

    const state: ActiveBeamState = {
      id: this.nextId++,
      executionId,
      spellId: spell.id,
      element: spell.element,
      secondaryElement: spell.fusionMeta?.secondaryElement,
      ownerId,
      origin: { x: origin.x, y: origin.y, z: origin.z },
      endPoint: ray.endPoint,
      range: spell.delivery.range,
      width: spell.delivery.width,
      ageSeconds: 0,
      durationSeconds: Math.max(0.15, spell.delivery.durationSeconds),
      tickAccumulator: 0,
      tickIntervalSeconds: Math.max(0.08, spell.delivery.tickIntervalSeconds || 0.25),
      powerMultiplier,
      isDetached: false,
    };

    // Immediate first pulse hit
    onTickHits(spell, executionId, ray.hitTargets, ray.endPoint, powerMultiplier);
    this.beams.push({ state, spell, persistent });
    return state;
  }

  /**
   * Spawns a fixed world-space beam arc (e.g. chain lightning jump or impact beam)
   * that does not snap to the player's hand on subsequent frames.
   */
  spawnDetachedBeam(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    element: ElementId,
    secondaryElement: ElementId | undefined,
    start: Vec3Mutable,
    end: Vec3Mutable,
    width = 0.24,
    durationSeconds = 0.26,
  ): ActiveBeamState {
    const dist = Math.max(
      0.2,
      Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z),
    );
    const state: ActiveBeamState = {
      id: this.nextId++,
      executionId,
      spellId: spell.id,
      element,
      secondaryElement,
      ownerId,
      origin: { x: start.x, y: start.y, z: start.z },
      endPoint: { x: end.x, y: end.y, z: end.z },
      range: dist,
      width,
      ageSeconds: 0,
      durationSeconds: Math.max(0.16, durationSeconds),
      tickAccumulator: 0,
      tickIntervalSeconds: 0,
      powerMultiplier: 1,
      isDetached: true,
    };
    this.beams.push({ state, spell, persistent: false });
    return state;
  }

  stopPersistentBeams(ownerId: string): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      if (this.beams[i].persistent && this.beams[i].state.ownerId === ownerId) {
        this.beams.splice(i, 1);
      }
    }
  }

  spawnArea(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    center: Vec3Mutable,
    powerMultiplier: number,
    isHeal: boolean,
    isTargetedSpike: boolean,
    targets: readonly TargetEntity[],
    onTriggerHits: (
      spell: SpellDefinition,
      executionId: number,
      hitTargets: readonly TargetEntity[],
      center: Vec3Mutable,
      powerMultiplier: number,
    ) => void,
  ): ActiveAreaState {
    const state: ActiveAreaState = {
      id: this.nextId++,
      executionId,
      spellId: spell.id,
      element: spell.element,
      secondaryElement: spell.fusionMeta?.secondaryElement,
      ownerId,
      center: { x: center.x, y: center.y, z: center.z },
      radius: Math.max(0.5, spell.delivery.radius),
      ageSeconds: 0,
      durationSeconds: Math.max(0.28, spell.delivery.durationSeconds),
      triggered: true,
      tickAccumulator: 0,
      tickIntervalSeconds: Math.max(0, spell.delivery.tickIntervalSeconds),
      powerMultiplier,
      isHeal,
      isTargetedSpike,
      isSecondaryZone: false,
    };

    const hits = findTargetsInSphere(
      state.center,
      state.radius,
      targets,
      ownerId,
      spell.delivery.type === 'self' || isHeal,
    );
    onTriggerHits(spell, executionId, hits, state.center, powerMultiplier);
    this.areas.push({ state, spell });
    return state;
  }

  /**
   * Spawns a secondary elemental zone generated by fused spell interactions
   * (e.g. Steam cloud, Molten lava pool, Frost zone, Sandstorm).
   */
  spawnSecondaryZone(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    element: ElementId,
    secondaryElement: ElementId | undefined,
    center: Vec3Mutable,
    radius: number,
    durationSeconds: number,
    tickIntervalSeconds: number,
    powerMultiplier: number,
    targets: readonly TargetEntity[],
    onTickHits: (
      spell: SpellDefinition,
      executionId: number,
      hitTargets: readonly TargetEntity[],
      center: Vec3Mutable,
      powerMultiplier: number,
      areaState: ActiveAreaState,
    ) => void,
  ): ActiveAreaState {
    const state: ActiveAreaState = {
      id: this.nextId++,
      executionId,
      spellId: spell.id,
      element,
      secondaryElement,
      ownerId,
      center: { x: center.x, y: Math.max(0.08, center.y), z: center.z },
      radius: Math.max(1.0, radius),
      ageSeconds: 0,
      durationSeconds: Math.max(0.4, durationSeconds),
      triggered: true,
      tickAccumulator: 0,
      tickIntervalSeconds: Math.max(0, tickIntervalSeconds),
      powerMultiplier,
      isHeal: false,
      isTargetedSpike: false,
      isSecondaryZone: true,
    };
    const hits = findTargetsInSphere(state.center, state.radius, targets, ownerId, false);
    if (hits.length > 0) {
      onTickHits(spell, executionId, hits, state.center, powerMultiplier, state);
    }
    this.areas.push({ state, spell });
    return state;
  }

  /**
   * Adds a purely visual explosion ring effect (damage already applied by ProjectileSystem).
   */
  spawnVisualBurst(
    spell: SpellDefinition,
    executionId: number,
    ownerId: string,
    center: Vec3Mutable,
    radius: number,
    durationSeconds = 0.45,
  ): void {
    this.areas.push({
      state: {
        id: this.nextId++,
        executionId,
        spellId: spell.id,
        element: spell.element,
        secondaryElement: spell.fusionMeta?.secondaryElement,
        ownerId,
        center: { x: center.x, y: center.y, z: center.z },
        radius: Math.max(0.6, radius),
        ageSeconds: 0,
        durationSeconds,
        triggered: true,
        tickAccumulator: 0,
        tickIntervalSeconds: 0,
        powerMultiplier: 1,
        isHeal: false,
        isTargetedSpike: false,
        isSecondaryZone: false,
      },
      spell,
    });
  }

  update(
    dt: number,
    ownerOrigin: Vec3Mutable,
    ownerDirection: Vec3Mutable,
    targets: readonly TargetEntity[],
    colliders: readonly ArenaCollider[],
    onBeamTick: (
      spell: SpellDefinition,
      executionId: number,
      hitTargets: readonly TargetEntity[],
      endPoint: Vec3Mutable,
      powerMultiplier: number,
    ) => void,
    onZoneTick?: (
      spell: SpellDefinition,
      executionId: number,
      hitTargets: readonly TargetEntity[],
      center: Vec3Mutable,
      powerMultiplier: number,
      areaState: ActiveAreaState,
    ) => void,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const slot = this.beams[i];
      const st = slot.state;
      st.ageSeconds += dt;

      if (slot.persistent && !st.isDetached) {
        st.origin.x = ownerOrigin.x;
        st.origin.y = ownerOrigin.y;
        st.origin.z = ownerOrigin.z;
        const ray = raycastSpellBeam(
          st.origin,
          ownerDirection,
          st.range,
          st.width,
          targets,
          colliders,
          st.ownerId,
          slot.spell.behavior.maxPierces,
        );
        st.endPoint = ray.endPoint;
        st.tickAccumulator += dt;
        while (st.tickAccumulator >= st.tickIntervalSeconds) {
          st.tickAccumulator -= st.tickIntervalSeconds;
          onBeamTick(slot.spell, st.executionId, ray.hitTargets, st.endPoint, st.powerMultiplier);
        }
      }

      if (st.ageSeconds >= st.durationSeconds) {
        this.beams.splice(i, 1);
      }
    }

    for (let i = this.areas.length - 1; i >= 0; i--) {
      const slot = this.areas[i];
      const st = slot.state;
      st.ageSeconds += dt;

      if (onZoneTick && st.isSecondaryZone && st.tickIntervalSeconds > 0) {
        st.tickAccumulator += dt;
        while (st.tickAccumulator >= st.tickIntervalSeconds) {
          st.tickAccumulator -= st.tickIntervalSeconds;
          const hits = findTargetsInSphere(st.center, st.radius, targets, st.ownerId, false);
          if (hits.length > 0) {
            onZoneTick(slot.spell, st.executionId, hits, st.center, st.powerMultiplier, st);
          }
        }
      }

      if (st.ageSeconds >= st.durationSeconds) {
        this.areas.splice(i, 1);
      }
    }
  }

  clear(): void {
    this.beams.length = 0;
    this.areas.length = 0;
  }
}
