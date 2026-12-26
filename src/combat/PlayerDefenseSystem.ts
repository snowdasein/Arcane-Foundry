import { clamp } from '../utils/math';
import {
  ALL_COMBAT_ELEMENTS,
  COMBAT_LIMITS,
  type CombatDamageElement,
  type DefensePresetId,
  type DefenseProfile,
} from './DamageTypes';

export interface DefensePresetConfig {
  id: DefensePresetId;
  label: string;
  description: string;
  armor: number;
  damageReduction: number;
  flatReduction: number;
  resistances: Partial<Record<CombatDamageElement, number>>;
}

export const DEFENSE_PRESETS: Record<DefensePresetId, DefensePresetConfig> = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Neutral elemental profile with light apprentice armor.',
    armor: 15,
    damageReduction: 0,
    flatReduction: 0,
    resistances: {},
  },
  fire_ward: {
    id: 'fire_ward',
    label: 'Fire Ward',
    description: '60% Fire resist, 30% Ice vulnerable.',
    armor: 20,
    damageReduction: 0.05,
    flatReduction: 0,
    resistances: { fire: 0.6, ice: -0.3, water: 0.25 },
  },
  frost_vulnerable: {
    id: 'frost_vulnerable',
    label: 'Brittle',
    description: 'Low armor, vulnerable to Ice & Lightning.',
    armor: 5,
    damageReduction: 0,
    flatReduction: 0,
    resistances: { ice: -0.45, lightning: -0.35, earth: 0.15 },
  },
  arcane_bastion: {
    id: 'arcane_bastion',
    label: 'Bastion',
    description: 'Heavy armor, 25% DR, Arcane/Dark/Light wards.',
    armor: 65,
    damageReduction: 0.25,
    flatReduction: 2,
    resistances: { arcane: 0.5, darkness: 0.4, light: 0.4, physical: 0.2 },
  },
};

/**
 * Manages armor, elemental resistances/vulnerabilities, damage reduction,
 * and temporary immunity windows with strict safe clamping.
 */
export class PlayerDefenseSystem {
  private armor = 15;
  private damageReduction = 0;
  private flatReduction = 0;
  private immunitySeconds = 0;
  private preset: DefensePresetId | 'custom' = 'balanced';
  private readonly resistances: Partial<Record<CombatDamageElement, number>> = {};

  constructor(initialPreset: DefensePresetId = 'balanced') {
    this.applyPreset(initialPreset);
  }

  getPreset(): DefensePresetId | 'custom' {
    return this.preset;
  }

  getArmor(): number {
    return this.armor;
  }

  setArmor(value: number): void {
    if (!Number.isFinite(value)) return;
    this.armor = clamp(value, 0, COMBAT_LIMITS.MAX_ARMOR);
    this.preset = 'custom';
  }

  getDamageReduction(): number {
    return this.damageReduction;
  }

  setDamageReduction(fraction: number): void {
    if (!Number.isFinite(fraction)) return;
    this.damageReduction = clamp(fraction, 0, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION);
    this.preset = 'custom';
  }

  getFlatReduction(): number {
    return this.flatReduction;
  }

  setFlatReduction(value: number): void {
    if (!Number.isFinite(value)) return;
    this.flatReduction = clamp(value, 0, COMBAT_LIMITS.MAX_FLAT_REDUCTION);
    this.preset = 'custom';
  }

  getResistance(element: CombatDamageElement): number {
    return this.resistances[element] ?? 0;
  }

  setResistance(element: CombatDamageElement, fraction: number): void {
    if (!Number.isFinite(fraction)) return;
    const clamped = clamp(fraction, COMBAT_LIMITS.MIN_RESISTANCE, COMBAT_LIMITS.MAX_RESISTANCE);
    if (Math.abs(clamped) < 1e-4) {
      delete this.resistances[element];
    } else {
      this.resistances[element] = Number(clamped.toFixed(4));
    }
    this.preset = 'custom';
  }

  clearResistances(): void {
    for (let i = 0; i < ALL_COMBAT_ELEMENTS.length; i++) {
      delete this.resistances[ALL_COMBAT_ELEMENTS[i]];
    }
    this.preset = 'custom';
  }

  grantImmunity(durationSeconds: number): void {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
    this.immunitySeconds = Math.max(this.immunitySeconds, durationSeconds);
  }

  clearImmunity(): void {
    this.immunitySeconds = 0;
  }

  getImmunityRemaining(): number {
    return this.immunitySeconds;
  }

  applyPreset(presetId: DefensePresetId): void {
    const cfg = DEFENSE_PRESETS[presetId];
    this.armor = clamp(cfg.armor, 0, COMBAT_LIMITS.MAX_ARMOR);
    this.damageReduction = clamp(cfg.damageReduction, 0, COMBAT_LIMITS.MAX_DAMAGE_REDUCTION);
    this.flatReduction = clamp(cfg.flatReduction, 0, COMBAT_LIMITS.MAX_FLAT_REDUCTION);
    for (let i = 0; i < ALL_COMBAT_ELEMENTS.length; i++) {
      delete this.resistances[ALL_COMBAT_ELEMENTS[i]];
    }
    for (const key of Object.keys(cfg.resistances) as CombatDamageElement[]) {
      const val = cfg.resistances[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        this.resistances[key] = clamp(val, COMBAT_LIMITS.MIN_RESISTANCE, COMBAT_LIMITS.MAX_RESISTANCE);
      }
    }
    this.preset = presetId;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.immunitySeconds > 0) {
      this.immunitySeconds = Math.max(0, this.immunitySeconds - dt);
    }
  }

  getProfile(): DefenseProfile {
    return {
      armor: this.armor,
      damageReduction: this.damageReduction,
      flatReduction: this.flatReduction,
      resistances: { ...this.resistances },
      immunitySeconds: this.immunitySeconds,
    };
  }

  reset(presetId: DefensePresetId = 'balanced'): void {
    this.immunitySeconds = 0;
    this.applyPreset(presetId);
  }
}
