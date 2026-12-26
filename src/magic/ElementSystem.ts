import type { ElementDefinition, ElementId } from './types';

/**
 * Independent, data-driven definitions for all 9 initial elements.
 * Designed so future spell fusion can query supportedInteractions without restructuring.
 */
export const ELEMENT_DEFINITIONS: Record<ElementId, ElementDefinition> = {
  fire: {
    id: 'fire',
    displayName: 'Fire',
    baseDamageMultiplier: 1.15,
    particleBehavior: 'rising_embers',
    palette: {
      primaryHex: 0xff6b2b,
      secondaryHex: 0xffb347,
      coreHex: 0xfff1c4,
      uiAccent: '#ff7b3b',
    },
    sound: { castBaseHz: 240, castEndHz: 110, impactBaseHz: 95, waveform: 'sawtooth' },
    properties: { ignites: true, thermalRating: 1.2 },
    supportedInteractions: ['wind', 'ice', 'water', 'earth'],
  },
  water: {
    id: 'water',
    displayName: 'Water',
    baseDamageMultiplier: 0.95,
    particleBehavior: 'droplets',
    palette: {
      primaryHex: 0x2e8bc0,
      secondaryHex: 0x7ec8e3,
      coreHex: 0xe6f8ff,
      uiAccent: '#4ba3d9',
    },
    sound: { castBaseHz: 320, castEndHz: 210, impactBaseHz: 180, waveform: 'sine' },
    properties: { conductsElectricity: true, extinguishesFire: true },
    supportedInteractions: ['lightning', 'ice', 'fire', 'wind'],
  },
  ice: {
    id: 'ice',
    displayName: 'Ice',
    baseDamageMultiplier: 1.0,
    particleBehavior: 'crystal_shards',
    palette: {
      primaryHex: 0x62d2f0,
      secondaryHex: 0xc2f2ff,
      coreHex: 0xffffff,
      uiAccent: '#6fd8f5',
    },
    sound: { castBaseHz: 680, castEndHz: 420, impactBaseHz: 840, waveform: 'triangle' },
    properties: { brittle: true, chillsTargets: true },
    supportedInteractions: ['fire', 'water', 'wind', 'arcane'],
  },
  lightning: {
    id: 'lightning',
    displayName: 'Lightning',
    baseDamageMultiplier: 1.2,
    particleBehavior: 'electric_arcs',
    palette: {
      primaryHex: 0xffe066,
      secondaryHex: 0x7bdff2,
      coreHex: 0xffffff,
      uiAccent: '#ffd94a',
    },
    sound: { castBaseHz: 520, castEndHz: 980, impactBaseHz: 420, waveform: 'square' },
    properties: { highVelocity: true, conductive: true },
    supportedInteractions: ['water', 'wind', 'arcane', 'earth'],
  },
  earth: {
    id: 'earth',
    displayName: 'Earth',
    baseDamageMultiplier: 1.1,
    particleBehavior: 'rock_chunks',
    palette: {
      primaryHex: 0xa67c52,
      secondaryHex: 0x78624b,
      coreHex: 0xdcc3a1,
      uiAccent: '#b88b5a',
    },
    sound: { castBaseHz: 130, castEndHz: 68, impactBaseHz: 75, waveform: 'triangle' },
    properties: { heavyImpact: true, staggers: true },
    supportedInteractions: ['fire', 'water', 'wind', 'lightning'],
  },
  wind: {
    id: 'wind',
    displayName: 'Wind',
    baseDamageMultiplier: 0.85,
    particleBehavior: 'swirl',
    palette: {
      primaryHex: 0x74d3ae,
      secondaryHex: 0xc5f0e0,
      coreHex: 0xf4fffb,
      uiAccent: '#78d9b4',
    },
    sound: { castBaseHz: 380, castEndHz: 610, impactBaseHz: 260, waveform: 'sine' },
    properties: { highKnockback: true, deflectsLightProjectiles: true },
    supportedInteractions: ['fire', 'ice', 'lightning', 'earth'],
  },
  arcane: {
    id: 'arcane',
    displayName: 'Arcane',
    baseDamageMultiplier: 1.05,
    particleBehavior: 'arcane_glyphs',
    palette: {
      primaryHex: 0x45d3de,
      secondaryHex: 0x9b8bf4,
      coreHex: 0xf0fcff,
      uiAccent: '#48dce6',
    },
    sound: { castBaseHz: 420, castEndHz: 640, impactBaseHz: 510, waveform: 'sine' },
    properties: { homingFriendly: true, harmonic: true },
    supportedInteractions: ['light', 'darkness', 'ice', 'lightning'],
  },
  light: {
    id: 'light',
    displayName: 'Light',
    baseDamageMultiplier: 0.9,
    particleBehavior: 'radiant_motifs',
    palette: {
      primaryHex: 0xf4cf73,
      secondaryHex: 0xfff3c4,
      coreHex: 0xffffff,
      uiAccent: '#f5cf6e',
    },
    sound: { castBaseHz: 493.88, castEndHz: 740, impactBaseHz: 587.33, waveform: 'sine' },
    properties: { restorative: true, purifying: true },
    supportedInteractions: ['darkness', 'arcane', 'water'],
  },
  darkness: {
    id: 'darkness',
    displayName: 'Darkness',
    baseDamageMultiplier: 1.12,
    particleBehavior: 'void_wisps',
    palette: {
      primaryHex: 0x7b56b3,
      secondaryHex: 0x3b2a5e,
      coreHex: 0xd9c2ff,
      uiAccent: '#9b74d6',
    },
    sound: { castBaseHz: 190, castEndHz: 95, impactBaseHz: 120, waveform: 'sawtooth' },
    properties: { draining: true, weakening: true },
    supportedInteractions: ['light', 'arcane', 'fire'],
  },
};

export const ELEMENT_ORDER: readonly ElementId[] = [
  'fire',
  'water',
  'ice',
  'lightning',
  'earth',
  'wind',
  'arcane',
  'light',
  'darkness',
];

export function getElementDefinition(id: ElementId): ElementDefinition {
  return ELEMENT_DEFINITIONS[id];
}

export function isValidElementId(value: string): value is ElementId {
  return value in ELEMENT_DEFINITIONS;
}
