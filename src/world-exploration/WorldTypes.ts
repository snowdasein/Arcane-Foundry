import type { ElementId } from '../magic/types';
import type { ArenaCollider } from '../world/colliders';

export type RegionId =
  | 'sanctum_courtyard'
  | 'ember_foundry'
  | 'frostspire_ridge'
  | 'sunken_observatory'
  | 'obsidian_citadel'
  | (string & {});

export type RegionStatus = 'explorable' | 'foundational';

export type InteractableKind =
  | 'region_entrance'
  | 'exploration_point'
  | 'npc'
  | 'object'
  | 'mechanism'
  | 'quest_object'
  | 'puzzle_component';

/**
 * Generic world-interactable kinds eligible to emit `world_interacted` events
 * for `interact_world` quest objectives.
 * Excludes `region_entrance` (transitions), `exploration_point` (`point_discovered`),
 * and `npc` (`interact_npc`).
 */
export type GenericWorldInteractableKind =
  | 'object'
  | 'mechanism'
  | 'quest_object'
  | 'puzzle_component';

export const GENERIC_WORLD_INTERACTABLE_KINDS: ReadonlySet<InteractableKind> =
  new Set<InteractableKind>(['object', 'mechanism', 'quest_object', 'puzzle_component']);

export function isGenericWorldInteractableKind(
  kind: InteractableKind,
): kind is GenericWorldInteractableKind {
  return GENERIC_WORLD_INTERACTABLE_KINDS.has(kind);
}

export interface Vec3Position {
  x: number;
  y: number;
  z: number;
}

export interface RegionLightingConfig {
  skyTopHex: number;
  skyMidHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  keyLightHex: number;
  keyLightIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimLightHex: number;
  rimLightIntensity: number;
  accentPointHex: number;
  accentPointIntensity: number;
  moteTintHex: number;
}

export interface RegionPaletteConfig {
  floorHex: number;
  trimHex: number;
  pillarHex: number;
  accentHex: number;
  secondaryAccentHex: number;
  runeHex: number;
  badgeColorCss: string;
}

export interface RegionUnlockRequirement {
  /** Human-readable description shown in UI when region is locked. */
  label: string;
  minPlayerLevel?: number;
  requiredDiscoveries?: readonly string[];
  requiredVisitedRegions?: readonly string[];
  requiredBossDefeatedIds?: readonly string[];
  requiredElementMastery?: { element: ElementId; minLevel: number };
}

export interface RegionConnection {
  id: string;
  targetRegionId: RegionId;
  label: string;
  /** World-space position of the portal/entrance interactable in the source region. */
  entrancePosition: Vec3Position;
  /** Yaw (radians) orienting the entrance arch toward the player/center. */
  entranceYaw: number;
  /** Spawn position inside the target region upon arriving via this connection. */
  destinationSpawn: Vec3Position;
  /** Camera yaw (radians) in the target region upon arrival. */
  destinationYaw: number;
  /** Interact proximity radius in meters. */
  interactRadius?: number;
}

export interface ExplorationPointDef {
  id: string;
  regionId: RegionId;
  name: string;
  description: string;
  position: Vec3Position;
  interactRadius?: number;
  /** Optional category tag for future progression/quest hooks. */
  category: 'landmark' | 'sanctum' | 'relic' | 'archive' | 'vista';
}

export interface RegionDefinition {
  id: RegionId;
  displayName: string;
  subtitle: string;
  description: string;
  environmentIdentity: string;
  atmosphere: string;
  status: RegionStatus;
  unlockedByDefault: boolean;
  unlockRequirement?: RegionUnlockRequirement;
  arenaRadius: number;
  defaultSpawn: Vec3Position;
  defaultYaw: number;
  lighting: RegionLightingConfig;
  palette: RegionPaletteConfig;
  colliders: readonly ArenaCollider[];
  connections: readonly RegionConnection[];
  explorationPoints: readonly ExplorationPointDef[];
  /** Visual architecture preset for Regions 2–5 procedural builder. */
  landmarkStyle: 'sanctum' | 'foundry' | 'frostspire' | 'observatory' | 'citadel';
}

export interface WorldUnlockContext {
  playerLevel: number;
  defeatedBossIds: ReadonlySet<string>;
  elementMasteryLevels: Readonly<Partial<Record<ElementId, number>>>;
  discoveredPointIds: ReadonlySet<string>;
  visitedRegionIds: ReadonlySet<string>;
}

export interface InteractableInstance {
  id: string;
  kind: InteractableKind;
  regionId: RegionId;
  label: string;
  subtitle?: string;
  position: Vec3Position;
  radius: number;
  locked?: boolean;
  lockReason?: string;
  targetRegionId?: RegionId;
  connectionId?: string;
  explorationPointId?: string;
  discovered?: boolean;
}

export interface InteractionResult {
  ok: boolean;
  kind: InteractableKind;
  interactableId: string;
  message: string;
  reason?: string;
  transition?: TransitionResult;
  discovery?: DiscoveryResult;
}

export interface TransitionResult {
  ok: boolean;
  fromRegionId: RegionId;
  toRegionId: RegionId;
  spawn: Vec3Position;
  yaw: number;
  alreadyInRegion?: boolean;
  reason?: string;
}

export interface DiscoveryResult {
  ok: boolean;
  pointId: string;
  regionId: RegionId;
  name: string;
  newlyDiscovered: boolean;
  newlyUnlockedRegions: RegionId[];
  reason?: string;
}

export interface WorldRegionFlagMap {
  [regionId: string]: Record<string, boolean>;
}

export interface WorldSaveData {
  schemaVersion: number;
  currentRegionId: RegionId;
  unlockedRegionIds: RegionId[];
  visitedRegionIds: RegionId[];
  discoveredPointIds: string[];
  completedObjectiveIds: string[];
  regionFlags: WorldRegionFlagMap;
  savedAtMs: number;
}

export interface WorldStorageReadResult {
  ok: boolean;
  data: WorldSaveData | null;
  migrated: boolean;
  futureVersionRejected: boolean;
  warnings: string[];
  errors: string[];
}

export interface WorldStorageAdapter {
  load(): WorldStorageReadResult;
  save(data: WorldSaveData): boolean;
  clear(): boolean;
}

export interface WorldConnectionSnapshot {
  id: string;
  targetRegionId: RegionId;
  targetName: string;
  targetStatus: RegionStatus;
  label: string;
  unlocked: boolean;
  visited: boolean;
  lockReason: string | null;
  discoveredCount: number;
  totalPoints: number;
}

export interface WorldExplorationPointSnapshot {
  id: string;
  name: string;
  description: string;
  category: ExplorationPointDef['category'];
  discovered: boolean;
}

export interface WorldSnapshot {
  currentRegionId: RegionId;
  currentRegionName: string;
  currentRegionSubtitle: string;
  currentRegionDescription: string;
  currentRegionIdentity: string;
  currentRegionStatus: RegionStatus;
  currentRegionBadgeColor: string;
  unlockedRegionIds: readonly RegionId[];
  visitedRegionIds: readonly RegionId[];
  discoveredPointIds: readonly string[];
  totalDiscoverablePoints: number;
  currentRegionPoints: readonly WorldExplorationPointSnapshot[];
  connections: readonly WorldConnectionSnapshot[];
  allRegions: readonly {
    id: RegionId;
    name: string;
    status: RegionStatus;
    unlocked: boolean;
    visited: boolean;
    lockReason: string | null;
    discoveredCount: number;
    totalPoints: number;
  }[];
  nearbyInteractable: InteractableInstance | null;
  saveBlockedByFutureVersion: boolean;
}

export type WorldEvent =
  | { type: 'region_changed'; fromRegionId: RegionId; toRegionId: RegionId; toName: string; firstVisit: boolean }
  | { type: 'region_unlocked'; regionId: RegionId; name: string }
  | { type: 'region_locked_denied'; regionId: RegionId; name: string; reason: string }
  | { type: 'point_discovered'; pointId: string; regionId: RegionId; name: string }
  | {
      type: 'world_interacted';
      interactableId: string;
      kind: GenericWorldInteractableKind;
      regionId: RegionId;
    }
  | { type: 'objective_completed'; objectiveId: string }
  | { type: 'flag_set'; regionId: RegionId; key: string; value: boolean }
  | { type: 'world_reset' }
  | { type: 'storage_warning'; message: string };
