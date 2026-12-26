import type { ElementId } from '../magic/types';
import type { RewardGrantResult, RewardSourcePayload } from '../progression/ProgressionTypes';
import type { RegionId, Vec3Position } from '../world-exploration/WorldTypes';

export type NpcId = string;
export type DialogueTreeId = string;
export type DialogueNodeId = string;
export type DialogueChoiceId = string;
export type QuestId = string;
export type QuestObjectiveId = string;

export type NpcRole = 'archivist' | 'scholar' | 'warden' | 'artisan';
export type NpcQuestIndicator = 'none' | 'available' | 'active' | 'claimable';

export interface NpcVisualIdentity {
  robeHex: number;
  trimHex: number;
  accentHex: number;
  staffHex: number;
  hoodHex: number;
}

export interface NpcAvailabilityCondition {
  minPlayerLevel?: number;
  requiredDiscoveries?: readonly string[];
  requiredClaimedQuestIds?: readonly QuestId[];
  requiredRegionFlags?: ReadonlyArray<{ regionId: RegionId; key: string; value: boolean }>;
}

export interface NpcDefinition {
  id: NpcId;
  regionId: RegionId;
  displayName: string;
  title: string;
  description: string;
  role: NpcRole;
  position: Vec3Position;
  yaw: number;
  interactRadius: number;
  defaultDialogueId: DialogueTreeId;
  visual: NpcVisualIdentity;
  availability?: NpcAvailabilityCondition;
}

export interface NpcSnapshot {
  id: NpcId;
  regionId: RegionId;
  displayName: string;
  title: string;
  position: Vec3Position;
  yaw: number;
  indicator: NpcQuestIndicator;
  visual: NpcVisualIdentity;
}

export type QuestState = 'locked' | 'available' | 'active' | 'completed' | 'claimed';

export type QuestObjectiveType =
  | 'discover_point'
  | 'interact_npc'
  | 'interact_world'
  | 'defeat_enemy'
  | 'defeat_boss';

export interface QuestObjectiveDef {
  id: QuestObjectiveId;
  type: QuestObjectiveType;
  label: string;
  targetId: string;
  requiredCount: number;
}

export interface QuestRewardDef {
  label: string;
  xp: number;
  masteryXp?: number;
  element?: ElementId;
  skillPoints?: number;
  unlockTokens?: number;
}

export interface QuestDefinition {
  id: QuestId;
  title: string;
  description: string;
  giverNpcId?: NpcId;
  turnInNpcId?: NpcId;
  regionId?: RegionId;
  prerequisiteQuestIds?: readonly QuestId[];
  minPlayerLevel?: number;
  explicitAccept: boolean;
  objectives: readonly QuestObjectiveDef[];
  reward: QuestRewardDef;
}

export interface QuestPlayerState {
  state: QuestState;
  objectiveProgress: Record<QuestObjectiveId, number>;
  acceptedAtMs?: number;
  completedAtMs?: number;
  claimedAtMs?: number;
}

export interface QuestObjectiveSnapshot {
  id: QuestObjectiveId;
  type: QuestObjectiveType;
  label: string;
  current: number;
  required: number;
  done: boolean;
}

export interface QuestSnapshot {
  id: QuestId;
  title: string;
  description: string;
  giverNpcId?: NpcId;
  turnInNpcId?: NpcId;
  regionId?: RegionId;
  state: QuestState;
  objectives: readonly QuestObjectiveSnapshot[];
  reward: QuestRewardDef;
  canAccept: boolean;
  canClaim: boolean;
}

export interface DialogueCondition {
  questStateIn?: ReadonlyArray<{ questId: QuestId; states: readonly QuestState[] }>;
  discoveredPointId?: string;
  minPlayerLevel?: number;
  regionFlag?: { regionId: RegionId; key: string; value: boolean };
}

export type DialogueAction =
  | { type: 'accept_quest'; questId: QuestId }
  | { type: 'claim_quest_reward'; questId: QuestId }
  | { type: 'set_region_flag'; regionId: RegionId; key: string; value: boolean }
  | { type: 'record_npc_interaction'; npcId: NpcId }
  | { type: 'close' };

export interface DialogueChoiceDef {
  id: DialogueChoiceId;
  label: string;
  nextNodeId?: DialogueNodeId;
  conditions?: DialogueCondition;
  actions?: readonly DialogueAction[];
  style?: 'default' | 'primary' | 'reward' | 'dismiss';
}

export interface DialogueNodeDef {
  id: DialogueNodeId;
  speakerName: string;
  speakerTitle?: string;
  text: string;
  choices?: readonly DialogueChoiceDef[];
}

export interface DialogueEntryRoute {
  conditions: DialogueCondition;
  nodeId: DialogueNodeId;
}

export interface DialogueTreeDef {
  id: DialogueTreeId;
  npcId: NpcId;
  entryNodeId: DialogueNodeId;
  entryRoutes?: readonly DialogueEntryRoute[];
  nodes: Readonly<Record<DialogueNodeId, DialogueNodeDef>>;
}

export interface ActiveDialogueChoiceSnapshot {
  id: DialogueChoiceId;
  label: string;
  style: 'default' | 'primary' | 'reward' | 'dismiss';
}

export interface ActiveDialogueSnapshot {
  treeId: DialogueTreeId;
  npcId: NpcId;
  nodeId: DialogueNodeId;
  speakerName: string;
  speakerTitle?: string;
  text: string;
  choices: readonly ActiveDialogueChoiceSnapshot[];
}

export interface NarrativeContext {
  activeRegionId: RegionId;
  playerLevel: number;
  discoveredPointIds: ReadonlySet<string>;
  getRegionFlag: (regionId: RegionId, key: string) => boolean;
  getQuestState: (questId: QuestId) => QuestState | undefined;
}

export type RewardGrantFn = (payload: RewardSourcePayload) => RewardGrantResult;

export interface DialogueActionResult {
  ok: boolean;
  reason?: string;
}

export interface QuestActionResult {
  ok: boolean;
  questId: QuestId;
  reason?: string;
  reward?: RewardGrantResult;
}

export interface DialogueSelectResult {
  ok: boolean;
  closed: boolean;
  reason?: string;
  messages: string[];
}

export interface NarrativeSaveData {
  schemaVersion: number;
  quests: Record<QuestId, QuestPlayerState>;
  talkedNpcIds: NpcId[];
  savedAtMs: number;
}

export interface NarrativeStorageReadResult {
  ok: boolean;
  data: NarrativeSaveData | null;
  migrated: boolean;
  futureVersionRejected: boolean;
  warnings: string[];
  errors: string[];
}

export interface NarrativeStorageAdapter {
  load(): NarrativeStorageReadResult;
  save(data: NarrativeSaveData): boolean;
  clear(): boolean;
}

export interface NarrativeSnapshot {
  activeRegionNpcs: readonly NpcSnapshot[];
  activeDialogue: ActiveDialogueSnapshot | null;
  quests: readonly QuestSnapshot[];
  activeQuestCount: number;
  claimableQuestCount: number;
  availableQuestCount: number;
  claimedQuestCount: number;
  trackedQuest: QuestSnapshot | null;
  saveBlockedByFutureVersion: boolean;
}

export type NarrativeEvent =
  | { type: 'npc_interacted'; npcId: NpcId; regionId: RegionId; displayName: string }
  | { type: 'dialogue_opened'; npcId: NpcId; treeId: DialogueTreeId; nodeId: DialogueNodeId }
  | { type: 'dialogue_closed'; npcId: NpcId; treeId: DialogueTreeId }
  | { type: 'dialogue_action_rejected'; choiceId: DialogueChoiceId; reason: string }
  | { type: 'quest_unlocked'; questId: QuestId; title: string }
  | { type: 'quest_accepted'; questId: QuestId; title: string }
  | {
      type: 'quest_objective_updated';
      questId: QuestId;
      objectiveId: QuestObjectiveId;
      label: string;
      current: number;
      required: number;
    }
  | { type: 'quest_completed'; questId: QuestId; title: string }
  | { type: 'quest_reward_claimed'; questId: QuestId; title: string; rewardLabel: string; duplicate: boolean }
  | { type: 'quest_reward_failed'; questId: QuestId; reason: string }
  | { type: 'storage_warning'; message: string };
