import type { BossRewardEvent } from '../bosses/BossTypes';
import type { EnemyRewardEvent } from '../enemies/EnemyTypes';
import type { ElementId } from '../magic/types';
import { BOSS_REWARDS, ENCOUNTER_REWARDS, ENEMY_REWARDS } from './ProgressionConfig';
import type { RewardSourcePayload } from './ProgressionTypes';

/**
 * Translates Phase 7 enemy defeats, encounter completions, and Phase 8 boss defeats
 * into structured, stable-ID RewardSourcePayloads with zero duplication risk.
 */
export class RewardProcessor {
  fromEnemyDefeat(
    event: EnemyRewardEvent,
    sessionRunNonce: string,
    activeElement: ElementId,
  ): RewardSourcePayload {
    const cfg = ENEMY_REWARDS[event.archetypeId] ?? { xp: 40, masteryXp: 16, skillPoints: 0 };
    return {
      rewardId: `enemy:${sessionRunNonce}:${event.enemyId}`,
      sourceType: cfg.isElite ? 'elite' : 'enemy',
      label: event.enemyName,
      xp: cfg.xp,
      masteryXp: cfg.masteryXp,
      element: activeElement,
      skillPoints: cfg.skillPoints,
      enemyArchetypeId: event.archetypeId,
      timestampMs: event.timestampMs,
    };
  }

  fromEncounterComplete(
    encounterId: string,
    encounterName: string,
    sessionRunNonce: string,
    activeElement: ElementId,
  ): RewardSourcePayload {
    return {
      rewardId: `encounter:${sessionRunNonce}:${encounterId}`,
      sourceType: 'encounter',
      label: `${encounterName} Cleared`,
      xp: ENCOUNTER_REWARDS.sanctum_skirmish.xp,
      masteryXp: ENCOUNTER_REWARDS.sanctum_skirmish.masteryXp,
      element: activeElement,
      firstDefeatBonusKey: `encounter_first:${encounterId}`,
      firstDefeatBonusXp: ENCOUNTER_REWARDS.sanctum_skirmish.firstClearBonusXp,
      firstDefeatUnlockTokens: ENCOUNTER_REWARDS.sanctum_skirmish.firstClearTokens,
      encounterId,
      timestampMs: Date.now(),
    };
  }

  fromBossDefeat(event: BossRewardEvent, sessionRunNonce: string): RewardSourcePayload {
    const cfg = BOSS_REWARDS[event.bossId];
    return {
      rewardId: `boss:${sessionRunNonce}:${event.rewardId}`,
      sourceType: 'boss',
      label: `${event.bossName} Defeated`,
      xp: cfg.xp,
      masteryXp: cfg.masteryXp,
      element: cfg.element,
      firstDefeatBonusKey: `boss_first:${event.bossId}`,
      firstDefeatBonusXp: cfg.firstDefeatBonusXp,
      firstDefeatSkillPoints: cfg.firstDefeatSkillPoints,
      firstDefeatUnlockTokens: cfg.firstDefeatUnlockTokens,
      unlockIds: cfg.unlockIds,
      bossId: event.bossId,
      timestampMs: event.timestampMs,
    };
  }
}
