import {
  BASE_ATTRIBUTE_VALUE,
  DEFAULT_ATTRIBUTES,
  MAX_ATTRIBUTE_VALUE,
} from './ProgressionConfig';
import { ALL_ATTRIBUTES, type AttributeId, type PlayerAttributes } from './ProgressionTypes';

/**
 * Manages player attribute point allocation, hard limits, validation, and safe respec.
 */
export class AttributeSystem {
  private readonly attributes: PlayerAttributes = { ...DEFAULT_ATTRIBUTES };
  private availablePoints = 0;

  getAttributes(): PlayerAttributes {
    return { ...this.attributes };
  }

  get(attribute: AttributeId): number {
    return this.attributes[attribute];
  }

  getAvailablePoints(): number {
    return this.availablePoints;
  }

  addPoints(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.availablePoints += Math.floor(amount);
  }

  canAllocate(attribute: AttributeId, amount = 1): { ok: boolean; reason?: string } {
    if (!ALL_ATTRIBUTES.includes(attribute)) {
      return { ok: false, reason: 'Unknown attribute.' };
    }
    const pts = Math.floor(Number.isFinite(amount) ? amount : 0);
    if (pts <= 0) {
      return { ok: false, reason: 'Allocation amount must be positive.' };
    }
    if (this.availablePoints < pts) {
      return { ok: false, reason: 'Not enough attribute points.' };
    }
    if (this.attributes[attribute] + pts > MAX_ATTRIBUTE_VALUE) {
      return { ok: false, reason: `${attribute} is capped at ${MAX_ATTRIBUTE_VALUE}.` };
    }
    return { ok: true };
  }

  allocate(attribute: AttributeId, amount = 1): { ok: boolean; newValue: number; reason?: string } {
    const check = this.canAllocate(attribute, amount);
    if (!check.ok) {
      return { ok: false, newValue: this.attributes[attribute] ?? BASE_ATTRIBUTE_VALUE, reason: check.reason };
    }
    const pts = Math.floor(amount);
    this.attributes[attribute] += pts;
    this.availablePoints -= pts;
    return { ok: true, newValue: this.attributes[attribute] };
  }

  /**
   * Refunds all allocated attribute points above BASE_ATTRIBUTE_VALUE.
   * Never creates or loses total earned points.
   */
  respec(): number {
    let refunded = 0;
    for (let i = 0; i < ALL_ATTRIBUTES.length; i++) {
      const id = ALL_ATTRIBUTES[i];
      const delta = Math.max(0, this.attributes[id] - BASE_ATTRIBUTE_VALUE);
      this.attributes[id] = BASE_ATTRIBUTE_VALUE;
      refunded += delta;
    }
    this.availablePoints += refunded;
    return refunded;
  }

  hydrate(attributes: Partial<PlayerAttributes> | undefined, availablePoints: number): void {
    for (let i = 0; i < ALL_ATTRIBUTES.length; i++) {
      const id = ALL_ATTRIBUTES[i];
      const raw = attributes?.[id];
      this.attributes[id] =
        typeof raw === 'number' && Number.isFinite(raw)
          ? Math.max(BASE_ATTRIBUTE_VALUE, Math.min(MAX_ATTRIBUTE_VALUE, Math.floor(raw)))
          : BASE_ATTRIBUTE_VALUE;
    }
    this.availablePoints =
      typeof availablePoints === 'number' && Number.isFinite(availablePoints) && availablePoints >= 0
        ? Math.floor(availablePoints)
        : 0;
  }

  reset(): void {
    for (let i = 0; i < ALL_ATTRIBUTES.length; i++) {
      this.attributes[ALL_ATTRIBUTES[i]] = BASE_ATTRIBUTE_VALUE;
    }
    this.availablePoints = 0;
  }
}
