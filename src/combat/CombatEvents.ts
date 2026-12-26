import type { ElementId, StatusEffectType } from '../magic/types';
import type {
  CombatDamageElement,
  DamageCategory,
  DefensePresetId,
  ShieldInstance,
  WorldPoint,
} from './DamageTypes';

export type CombatEvent =
  | {
      type: 'damage_taken';
      sourceId: string;
      sourceLabel?: string;
      element: CombatDamageElement;
      category: DamageCategory;
      rawAmount: number;
      mitigatedAmount: number;
      shieldAbsorbed: number;
      healthLost: number;
      remainingHealth: number;
      remainingShield: number;
      wasResisted: boolean;
      wasVulnerable: boolean;
      origin?: WorldPoint;
      timestampMs: number;
    }
  | {
      type: 'healed';
      sourceId: string;
      requestedAmount: number;
      healedAmount: number;
      remainingHealth: number;
      timestampMs: number;
    }
  | {
      type: 'shield_gained';
      shield: ShieldInstance;
      totalShield: number;
      timestampMs: number;
    }
  | {
      type: 'shield_absorbed';
      absorbed: number;
      remainingShield: number;
      element: CombatDamageElement;
      absorbedBreakdown?: readonly { element: CombatDamageElement; amount: number; sourceId: string }[];
      timestampMs: number;
    }
  | {
      type: 'shield_broken';
      shieldId: number;
      sourceId: string;
      element: CombatDamageElement;
      remainingShield: number;
      timestampMs: number;
    }
  | {
      type: 'shield_expired';
      shieldId: number;
      sourceId: string;
      remainingShield: number;
      timestampMs: number;
    }
  | {
      type: 'status_changed';
      status: StatusEffectType;
      element: ElementId;
      active: boolean;
      remainingSeconds: number;
      timestampMs: number;
    }
  | {
      type: 'player_died';
      sourceId: string;
      cause: string;
      element: CombatDamageElement;
      deathCount: number;
      timestampMs: number;
    }
  | {
      type: 'player_respawned';
      spawnPosition: WorldPoint;
      health: number;
      maxHealth: number;
      timestampMs: number;
    }
  | {
      type: 'defense_updated';
      preset: DefensePresetId | 'custom';
      armor: number;
      damageReduction: number;
      timestampMs: number;
    };

export type CombatEventListener = (event: CombatEvent) => void;

/**
 * Lightweight typed event bus for decoupling combat simulation from VFX, audio,
 * HUD feedback, and future multiplayer replication.
 */
export class CombatEventBus {
  private readonly listeners = new Set<CombatEventListener>();

  subscribe(listener: CombatEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: CombatEvent): void {
    this.listeners.forEach((fn) => fn(event));
  }

  clear(): void {
    this.listeners.clear();
  }
}
