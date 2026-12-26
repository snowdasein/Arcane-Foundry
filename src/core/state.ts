import type { BossHudSnapshot, BossId } from '../bosses/BossTypes';
import type { CombatDamageElement, DefensePresetId } from '../combat/DamageTypes';
import type { EnemyInspectionSnapshot } from '../enemies/EnemyTypes';
import type { NarrativeSnapshot } from '../narrative/NarrativeTypes';
import type { ProgressionSnapshot } from '../progression/ProgressionTypes';
import type { WorldSnapshot } from '../world-exploration/WorldTypes';

export type GameState = 'loading' | 'title' | 'playing' | 'paused' | 'error';

const VALID_TRANSITIONS: Record<GameState, readonly GameState[]> = {
  loading: ['title', 'playing', 'error'],
  title: ['playing', 'error'],
  playing: ['paused', 'title', 'error'],
  paused: ['playing', 'title', 'error'],
  error: ['loading'],
};

export function canTransitionState(from: GameState, to: GameState): boolean {
  if (from === to) return false;
  return VALID_TRANSITIONS[from].includes(to);
}

export function transitionState(from: GameState, to: GameState): GameState {
  return canTransitionState(from, to) ? to : from;
}

export interface EngineSnapshot {
  state: GameState;
  quality: 'low' | 'medium' | 'high';
  cameraSensitivity: number;
  pointerLocked: boolean;
  muted: boolean;
  isSoftwareGl: boolean;
  effectiveDpr: number;
  viewportWidth: number;
  viewportHeight: number;
  errorMessage: string | null;
  contextLost: boolean;
  spellsVersion: number;
  forgeTestingSpellName: string | null;
  playerDead: boolean;
  deathCause: string;
  deathElement: CombatDamageElement;
  deathCount: number;
  playerArmor: number;
  playerDamageReduction: number;
  defensePreset: DefensePresetId | 'custom';
  playerResistances: Partial<Record<CombatDamageElement, number>>;
  enemyCount: number;
  enemyAliveCount: number;
  encounterActive: boolean;
  encounterName: string;
  encounterScore: number;
  enemiesDefeated: number;
  enemySummaries: readonly EnemyInspectionSnapshot[];
  activeArena: 'sanctum' | BossId;
  bossHud: BossHudSnapshot;
  progression: ProgressionSnapshot;
  world: WorldSnapshot;
  narrative: NarrativeSnapshot;
  worldToast: { text: string; kind: 'discovery' | 'transition' | 'locked' | 'unlock' } | null;
  worldTransitionActive: boolean;
}
