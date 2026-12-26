export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityPreset {
  id: QualityTier;
  label: string;
  description: string;
  maxPixelRatio: number;
  resolutionScale: number;
  shadowsEnabled: boolean;
  shadowMapSize: 512 | 1024;
  moteCount: number;
  antialiasPreferred: boolean;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  low: {
    id: 'low',
    label: 'Performance',
    description: 'Best battery & smooth FPS on older Android devices',
    maxPixelRatio: 1.0,
    resolutionScale: 0.85,
    shadowsEnabled: false,
    shadowMapSize: 512,
    moteCount: 36,
    antialiasPreferred: false,
  },
  medium: {
    id: 'medium',
    label: 'Balanced',
    description: 'Sharp 3D scene tuned for modern mobile browsers',
    maxPixelRatio: 1.5,
    resolutionScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    moteCount: 64,
    antialiasPreferred: true,
  },
  high: {
    id: 'high',
    label: 'High',
    description: 'Full native DPR up to 2x with dense arcane atmosphere',
    maxPixelRatio: 2.0,
    resolutionScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    moteCount: 96,
    antialiasPreferred: true,
  },
};

export const QUALITY_ORDER: readonly QualityTier[] = ['low', 'medium', 'high'];

export interface EngineConfig {
  arenaPlayableRadius: number;
  baseFov: number;
  nearPlane: number;
  farPlane: number;
  initialQuality: QualityTier;
  fogColorHex: number;
  fogDensity: number;
  skyZenithHex: number;
  skyHorizonHex: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  arenaPlayableRadius: 9.8,
  baseFov: 50,
  nearPlane: 0.2,
  farPlane: 140,
  initialQuality: 'medium',
  fogColorHex: 0xc2d0dc,
  fogDensity: 0.0155,
  skyZenithHex: 0x4b6e94,
  skyHorizonHex: 0xd9cdb8,
};

/**
 * Selects a sensible default quality tier without relying on fragile UA strings.
 * Defaults to 'medium' (Balanced) for mobile-first consistency.
 */
export function resolveInitialQualityTier(isSoftwareGl: boolean): QualityTier {
  if (isSoftwareGl) {
    return 'low';
  }
  return DEFAULT_ENGINE_CONFIG.initialQuality;
}
