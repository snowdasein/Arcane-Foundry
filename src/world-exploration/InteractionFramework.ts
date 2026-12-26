import type {
  InteractableInstance,
  InteractableKind,
  InteractionResult,
  Vec3Position,
} from './WorldTypes';

export type InteractableHandler = (target: InteractableInstance) => InteractionResult;

/**
 * Reusable, zero-DOM interaction framework supporting region entrances, exploration points,
 * NPCs, objects, mechanisms, quest objects, and puzzle components.
 * Stage 1 registers handlers for `region_entrance` and `exploration_point`.
 */
export class InteractionFramework {
  private readonly handlers = new Map<InteractableKind, InteractableHandler>();
  private interacting = false;

  registerHandler(kind: InteractableKind, handler: InteractableHandler): void {
    this.handlers.set(kind, handler);
  }

  hasHandler(kind: InteractableKind): boolean {
    return this.handlers.has(kind);
  }

  /**
   * Finds the best nearby interactable using generous proximity distance with a soft
   * forward-facing tie-breaker so desktop and Android touch never require pixel-hunting.
   */
  findNearestInteractable(
    interactables: readonly InteractableInstance[],
    playerPos: Vec3Position,
    lookDirX?: number,
    lookDirZ?: number,
  ): InteractableInstance | null {
    if (
      !playerPos ||
      !Number.isFinite(playerPos.x) ||
      !Number.isFinite(playerPos.y) ||
      !Number.isFinite(playerPos.z)
    ) {
      return null;
    }

    let best: InteractableInstance | null = null;
    let bestScore = Infinity;

    const hasLook =
      typeof lookDirX === 'number' &&
      typeof lookDirZ === 'number' &&
      Number.isFinite(lookDirX) &&
      Number.isFinite(lookDirZ);
    const lookLen = hasLook ? Math.hypot(lookDirX!, lookDirZ!) : 0;
    const fx = lookLen > 1e-4 ? lookDirX! / lookLen : 0;
    const fz = lookLen > 1e-4 ? lookDirZ! / lookLen : 0;

    for (let i = 0; i < interactables.length; i++) {
      const item = interactables[i];
      if (
        !item ||
        !Number.isFinite(item.position.x) ||
        !Number.isFinite(item.position.y) ||
        !Number.isFinite(item.position.z) ||
        !Number.isFinite(item.radius) ||
        item.radius <= 0
      ) {
        continue;
      }
      const dx = item.position.x - playerPos.x;
      const dz = item.position.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > item.radius) continue;

      let score = dist;
      if (lookLen > 1e-4 && dist > 0.05) {
        const dot = (dx / dist) * fx + (dz / dist) * fz;
        // Favor objects roughly in front of the player while keeping close behind-range usable
        score -= dot * 0.45;
      }
      // Slightly prefer undiscovered exploration points and entrances over already-discovered markers
      if (item.kind === 'exploration_point' && item.discovered) {
        score += 1.25;
      }
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }

    return best;
  }

  interact(target: InteractableInstance): InteractionResult {
    if (this.interacting) {
      return {
        ok: false,
        kind: target.kind,
        interactableId: target.id,
        message: 'Interaction already in progress.',
        reason: 'Re-entrant interaction rejected.',
      };
    }
    const handler = this.handlers.get(target.kind);
    if (!handler) {
      return {
        ok: false,
        kind: target.kind,
        interactableId: target.id,
        message: `${target.label} is not yet interactive.`,
        reason: `No handler registered for interactable kind "${target.kind}".`,
      };
    }
    this.interacting = true;
    try {
      return handler(target);
    } finally {
      this.interacting = false;
    }
  }
}
