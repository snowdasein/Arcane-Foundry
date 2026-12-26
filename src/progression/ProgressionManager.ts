import type { BossRewardEvent } from '../bosses/BossTypes';
import type { EnemyRewardEvent } from '../enemies/EnemyTypes';
import type { ElementId, SpellDefinition } from '../magic/types';
import { calculateDerivedStats } from './AttributeCalculator';
import { AttributeSystem } from './AttributeSystem';
import { ElementalMasterySystem } from './ElementalMasterySystem';
import { ExperienceSystem } from './ExperienceSystem';
import { LevelSystem } from './LevelSystem';
import {
  DEFAULT_BALANCE_CURVE,
  MAX_PLAYER_LEVEL,
  PROGRESSION_SCHEMA_VERSION,
  type BalanceCurveConfig,
} from './ProgressionConfig';
import { ProgressionEvents, type ProgressionEventListener } from './ProgressionEvents';
import { LocalProgressionStorage } from './ProgressionStorage';
import type {
  AttributeId,
  DerivedPlayerStats,
  ProgressionSaveData,
  ProgressionSnapshot,
  ProgressionStorageAdapter,
  RewardBannerItem,
  RewardGrantResult,
  RewardSourcePayload,
} from './ProgressionTypes';
import { RewardProcessor } from './RewardProcessor';
import { RewardRegistry } from './RewardRegistry';
import { SkillTreeSystem } from './SkillTreeSystem';
import { SpellMasterySystem } from './SpellMasterySystem';
import { UnlockSystem } from './UnlockSystem';

const MAX_RECENT_REWARDS = 5;

/**
 * Event-driven progression coordinator.
 * Uses dirty-flag caching so derived stats are only recomputed when attributes,
 * skills, or elemental mastery actually change (never continuously per frame).
 */
export class ProgressionManager {
  public readonly experience: ExperienceSystem;
  public readonly levels: LevelSystem;
  public readonly attributes = new AttributeSystem();
  public readonly elementMastery = new ElementalMasterySystem();
  public readonly spellMastery = new SpellMasterySystem();
  public readonly skills = new SkillTreeSystem();
  public readonly unlocks = new UnlockSystem();
  public readonly rewards = new RewardRegistry();
  public readonly processor = new RewardProcessor();
  public readonly events = new ProgressionEvents();

  private readonly storage: ProgressionStorageAdapter | null;
  private readonly autoPersist: boolean;
  private readonly persistDebounceMs: number;
  private readonly sessionRunNonce: string;

  private cachedDerivedStats: DerivedPlayerStats | null = null;
  private statsDirty = true;
  private persistenceDirty = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private storageBlockedByFutureVersion = false;
  private respecCount = 0;
  private recentRewards: RewardBannerItem[] = [];
  private nextBannerId = 1;
  private lastWarnings: string[] = [];

  private stats: ProgressionSaveData['stats'] = {
    enemiesDefeated: 0,
    bossesDefeated: 0,
    encountersCompleted: 0,
    totalDamageDealt: 0,
    totalHealingDone: 0,
    totalShieldAbsorbed: 0,
  };

  constructor(options?: {
    storage?: ProgressionStorageAdapter | null;
    autoPersist?: boolean;
    persistDebounceMs?: number;
    curve?: BalanceCurveConfig;
    sessionNonce?: string;
  }) {
    const curve = options?.curve ?? DEFAULT_BALANCE_CURVE;
    this.experience = new ExperienceSystem(curve);
    this.levels = new LevelSystem(curve);
    this.storage = options?.storage === undefined ? new LocalProgressionStorage() : options.storage;
    this.autoPersist = options?.autoPersist ?? true;
    this.persistDebounceMs =
      typeof options?.persistDebounceMs === 'number' && Number.isFinite(options.persistDebounceMs)
        ? Math.max(0, options.persistDebounceMs)
        : 0;
    this.sessionRunNonce =
      options?.sessionNonce ?? `s${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    if (this.storage) {
      this.loadFromStorage();
    }
  }

  onEvent(listener: ProgressionEventListener): () => void {
    return this.events.subscribe(listener);
  }

  getLoadWarnings(): readonly string[] {
    return this.lastWarnings;
  }

  isPersistenceBlockedByFutureVersion(): boolean {
    return this.storageBlockedByFutureVersion;
  }

  hasPendingPersistence(): boolean {
    return this.persistenceDirty;
  }

  getSessionNonce(): string {
    return this.sessionRunNonce;
  }

  private markDirty(): void {
    this.statsDirty = true;
  }

  private pushBanner(label: string, detail: string, accent: RewardBannerItem['accent']): void {
    this.recentRewards = [
      { id: `rb_${this.nextBannerId++}`, label, detail, accent, timestampMs: Date.now() },
      ...this.recentRewards,
    ].slice(0, MAX_RECENT_REWARDS);
  }

  getDerivedStats(): DerivedPlayerStats {
    if (this.statsDirty || !this.cachedDerivedStats) {
      this.cachedDerivedStats = calculateDerivedStats(
        this.attributes.getAttributes(),
        this.skills.getUnlockedIds(),
        this.elementMastery.getMap(),
      );
      this.statsDirty = false;
    }
    return this.cachedDerivedStats;
  }

  private evaluateUnlocks(): string[] {
    const granted = this.unlocks.evaluatePassiveUnlocks(
      this.levels.getLevel(),
      this.elementMastery,
      this.rewards.getFirstDefeatBossSet(),
      this.rewards.getClearedEncounterSet(),
    );
    const ids: string[] = [];
    for (let i = 0; i < granted.length; i++) {
      const entry = granted[i];
      ids.push(entry.id);
      this.events.emit({
        type: 'unlock_granted',
        unlockId: entry.id,
        name: entry.name,
        category: entry.category,
      });
      this.pushBanner('Unlocked', entry.name, 'unlock');
    }
    return ids;
  }

  grantReward(payload: RewardSourcePayload): RewardGrantResult {
    const emptyReject: RewardGrantResult = {
      granted: false,
      duplicate: false,
      rewardId: typeof payload?.rewardId === 'string' ? payload.rewardId : '',
      label: typeof payload?.label === 'string' ? payload.label : '',
      xpGranted: 0,
      bonusXpGranted: 0,
      levelsGained: 0,
      skillPointsGranted: 0,
      attributePointsGranted: 0,
      unlockTokensGranted: 0,
      newUnlocks: [],
      firstDefeatBonusApplied: false,
    };

    if (!payload || typeof payload.rewardId !== 'string' || !payload.rewardId.trim()) {
      return emptyReject;
    }
    if (
      !Number.isFinite(payload.xp) ||
      payload.xp < 0 ||
      (payload.masteryXp !== undefined && (!Number.isFinite(payload.masteryXp) || payload.masteryXp < 0)) ||
      (payload.skillPoints !== undefined && (!Number.isFinite(payload.skillPoints) || payload.skillPoints < 0)) ||
      (payload.unlockTokens !== undefined && (!Number.isFinite(payload.unlockTokens) || payload.unlockTokens < 0)) ||
      (payload.firstDefeatBonusXp !== undefined && (!Number.isFinite(payload.firstDefeatBonusXp) || payload.firstDefeatBonusXp < 0)) ||
      (payload.firstDefeatSkillPoints !== undefined && (!Number.isFinite(payload.firstDefeatSkillPoints) || payload.firstDefeatSkillPoints < 0)) ||
      (payload.firstDefeatUnlockTokens !== undefined && (!Number.isFinite(payload.firstDefeatUnlockTokens) || payload.firstDefeatUnlockTokens < 0))
    ) {
      return emptyReject;
    }

    if (this.rewards.hasClaimed(payload.rewardId)) {
      return { ...emptyReject, duplicate: true };
    }

    // Snapshot full progression state so any thrown error rolls back atomically without burning rewardId
    const prevSave = this.toSaveData();
    const prevRewards = this.rewards.snapshot();
    const prevBanners = this.recentRewards;

    try {
      this.rewards.claim(payload.rewardId);

      let firstDefeatBonusApplied = false;
      let bonusXp = 0;
      let skillPts = Math.max(0, Math.floor(payload.skillPoints ?? 0));
      let tokens = Math.max(0, Math.floor(payload.unlockTokens ?? 0));

      const bonusKey =
        typeof payload.firstDefeatBonusKey === 'string' && payload.firstDefeatBonusKey.trim()
          ? payload.firstDefeatBonusKey.trim()
          : undefined;
      const bonusKeyAlreadyClaimed = bonusKey ? this.rewards.hasClaimedFirstBonus(bonusKey) : false;

      if (payload.bossId) {
        this.stats.bossesDefeated += 1;
        const bossFirst = this.rewards.markBossDefeated(payload.bossId);
        if (bossFirst && !bonusKeyAlreadyClaimed) {
          firstDefeatBonusApplied = true;
        }
      } else if (payload.encounterId) {
        this.stats.encountersCompleted += 1;
        const encFirst = this.rewards.markEncounterCleared(payload.encounterId);
        if (encFirst && !bonusKeyAlreadyClaimed) {
          firstDefeatBonusApplied = true;
        }
      } else {
        if (bonusKey && !bonusKeyAlreadyClaimed) {
          firstDefeatBonusApplied = true;
        }
        if (payload.sourceType === 'enemy' || payload.sourceType === 'elite') {
          this.stats.enemiesDefeated += 1;
        }
      }

      if (firstDefeatBonusApplied) {
        if (bonusKey) this.rewards.claimFirstBonus(bonusKey);
        bonusXp += Math.max(0, Math.floor(payload.firstDefeatBonusXp ?? 0));
        skillPts += Math.max(0, Math.floor(payload.firstDefeatSkillPoints ?? 0));
        tokens += Math.max(0, Math.floor(payload.firstDefeatUnlockTokens ?? 0));
      }

      const baseXp = this.experience.addXp(payload.xp);
      const addedBonusXp = bonusXp > 0 ? this.experience.addXp(bonusXp) : 0;
      const totalXpGain = baseXp + addedBonusXp;

      if (totalXpGain > 0) {
        this.events.emit({
          type: 'xp_gained',
          amount: totalXpGain,
          totalXp: this.experience.getTotalXpEarned(),
          sourceLabel: payload.label,
        });
      }

      const levelSteps = this.levels.processPendingLevelUps(this.experience);
      let attrPtsFromLevels = 0;
      let skillPtsFromLevels = 0;
      for (let i = 0; i < levelSteps.length; i++) {
        const step = levelSteps[i];
        this.attributes.addPoints(step.attributePointsGained);
        this.skills.addPoints(step.skillPointsGained);
        attrPtsFromLevels += step.attributePointsGained;
        skillPtsFromLevels += step.skillPointsGained;
        this.events.emit({
          type: 'level_up',
          previousLevel: step.previousLevel,
          newLevel: step.newLevel,
          attributePointsGained: step.attributePointsGained,
          skillPointsGained: step.skillPointsGained,
        });
        this.pushBanner(
          `Level ${step.newLevel}`,
          `+${step.attributePointsGained} Attr · +${step.skillPointsGained} Skill`,
          'level',
        );
      }

      if (skillPts > 0) this.skills.addPoints(skillPts);
      if (tokens > 0) this.unlocks.addTokens(tokens);

      if (payload.element && payload.masteryXp && payload.masteryXp > 0) {
        const source =
          payload.sourceType === 'boss'
            ? 'boss_defeat'
            : payload.sourceType === 'encounter'
              ? 'encounter_complete'
              : 'enemy_defeat';
        const mRes = this.elementMastery.recordMeaningfulUse(payload.element, source, 1, payload.masteryXp);
        if (mRes.levelsGained.length > 0) {
          this.markDirty();
          for (let i = 0; i < mRes.levelsGained.length; i++) {
            this.events.emit({
              type: 'elemental_mastery_up',
              element: payload.element,
              newLevel: mRes.levelsGained[i],
            });
            this.pushBanner(
              `${payload.element[0].toUpperCase()}${payload.element.slice(1)} Mastery ${mRes.levelsGained[i]}`,
              'Element perk upgraded',
              'mastery',
            );
          }
        }
      }

      const newUnlocks: string[] = [];
      if (payload.unlockIds) {
        for (let i = 0; i < payload.unlockIds.length; i++) {
          const direct = this.unlocks.grantDirect(payload.unlockIds[i]);
          if (direct) {
            newUnlocks.push(direct.id);
            this.events.emit({
              type: 'unlock_granted',
              unlockId: direct.id,
              name: direct.name,
              category: direct.category,
            });
            this.pushBanner('Unlocked', direct.name, 'unlock');
          }
        }
      }
      const passiveUnlocks = this.evaluateUnlocks();
      for (let i = 0; i < passiveUnlocks.length; i++) {
        if (!newUnlocks.includes(passiveUnlocks[i])) {
          newUnlocks.push(passiveUnlocks[i]);
        }
      }

      if (payload.sourceType === 'boss') {
        this.pushBanner(
          payload.label,
          `+${totalXpGain} XP${firstDefeatBonusApplied ? ' (First Victory Bonus)' : ''}`,
          'boss',
        );
      } else if (totalXpGain > 0 && levelSteps.length === 0) {
        this.pushBanner(payload.label, `+${totalXpGain} XP`, 'xp');
      }

      const result: RewardGrantResult = {
        granted: true,
        duplicate: false,
        rewardId: payload.rewardId,
        label: payload.label,
        xpGranted: baseXp,
        bonusXpGranted: addedBonusXp,
        levelsGained: levelSteps.length,
        skillPointsGranted: skillPts + skillPtsFromLevels,
        attributePointsGranted: attrPtsFromLevels,
        unlockTokensGranted: tokens,
        newUnlocks,
        firstDefeatBonusApplied,
      };

      this.events.emit({ type: 'reward_claimed', result });
      this.persistIfEnabled();
      return result;
    } catch (err) {
      this.hydrateFromSave(prevSave);
      this.rewards.restore(prevRewards);
      this.recentRewards = prevBanners;
      throw err;
    }
  }

  processEnemyDefeat(event: EnemyRewardEvent, activeElement?: ElementId): RewardGrantResult {
    return this.grantReward(this.processor.fromEnemyDefeat(event, this.sessionRunNonce, activeElement));
  }

  processEncounterComplete(
    encounterId: string,
    encounterName: string,
    runCounter: number,
    activeElement?: ElementId,
  ): RewardGrantResult {
    return this.grantReward(
      this.processor.fromEncounterComplete(
        encounterId,
        encounterName,
        `${this.sessionRunNonce}_e${runCounter}`,
        activeElement,
      ),
    );
  }

  processBossDefeat(event: BossRewardEvent): RewardGrantResult {
    return this.grantReward(this.processor.fromBossDefeat(event, this.sessionRunNonce));
  }

  allocateAttribute(attribute: AttributeId, amount = 1): { ok: boolean; reason?: string } {
    const res = this.attributes.allocate(attribute, amount);
    if (!res.ok) return { ok: false, reason: res.reason };
    this.markDirty();
    this.events.emit({
      type: 'attribute_changed',
      attribute,
      value: res.newValue,
      remainingPoints: this.attributes.getAvailablePoints(),
    });
    this.persistIfEnabled();
    return { ok: true };
  }

  respecAttributes(): number {
    const refunded = this.attributes.respec();
    if (refunded > 0) {
      this.respecCount += 1;
      this.markDirty();
      this.events.emit({ type: 'respec', scope: 'attributes', refundedPoints: refunded });
      this.persistIfEnabled();
    }
    return refunded;
  }

  unlockSkill(skillId: string): { ok: boolean; reason?: string } {
    const res = this.skills.unlock(skillId, this.levels.getLevel(), this.elementMastery);
    if (!res.ok || !res.node) return { ok: false, reason: res.reason };
    this.markDirty();
    this.events.emit({
      type: 'skill_unlocked',
      skillId: res.node.id,
      branch: res.node.branch,
      name: res.node.name,
    });
    this.pushBanner('Skill Learned', res.node.name, 'mastery');
    this.persistIfEnabled();
    return { ok: true };
  }

  respecSkills(): number {
    const refunded = this.skills.respec();
    if (refunded > 0) {
      this.respecCount += 1;
      this.markDirty();
      this.events.emit({ type: 'respec', scope: 'skills', refundedPoints: refunded });
      this.persistIfEnabled();
    }
    return refunded;
  }

  claimUnlock(unlockId: string): { ok: boolean; spellTemplate?: SpellDefinition; reason?: string } {
    const res = this.unlocks.claimWithToken(
      unlockId,
      this.levels.getLevel(),
      this.elementMastery,
      this.rewards.getFirstDefeatBossSet(),
      this.rewards.getClearedEncounterSet(),
    );
    if (!res.ok || !res.entry) return { ok: false, reason: res.reason };
    this.events.emit({
      type: 'unlock_granted',
      unlockId: res.entry.id,
      name: res.entry.name,
      category: res.entry.category,
    });
    this.pushBanner('Unlocked', res.entry.name, 'unlock');
    this.persistIfEnabled();
    return { ok: true, spellTemplate: res.entry.spellTemplate };
  }

  recordSpellCast(spell: SpellDefinition): void {
    this.spellMastery.recordCast(spell);
    this.schedulePersist();
  }

  recordSpellHit(spell: SpellDefinition, damageAmount: number): void {
    if (!Number.isFinite(damageAmount) || damageAmount <= 0) return;
    this.stats.totalDamageDealt += Math.round(damageAmount);

    let leveledUp = false;
    const elRes = this.elementMastery.recordMeaningfulUse(spell.element, 'spell_hit', damageAmount);
    if (elRes.levelsGained.length > 0) {
      leveledUp = true;
      this.markDirty();
      this.evaluateUnlocks();
      for (let i = 0; i < elRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'elemental_mastery_up',
          element: spell.element,
          newLevel: elRes.levelsGained[i],
        });
      }
    }

    const spRes = this.spellMastery.recordHit(spell, damageAmount);
    if (spRes.levelsGained.length > 0) leveledUp = true;
    for (let i = 0; i < spRes.levelsGained.length; i++) {
      this.events.emit({
        type: 'spell_mastery_up',
        spellId: spell.id,
        spellName: spell.name,
        newLevel: spRes.levelsGained[i],
      });
    }
    if (leveledUp) this.persistIfEnabled();
    else this.schedulePersist();
  }

  recordEffectiveHeal(spell: SpellDefinition, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.stats.totalHealingDone += Math.round(amount);

    let leveledUp = false;
    const elRes = this.elementMastery.recordMeaningfulUse(spell.element, 'effective_heal', amount);
    if (elRes.levelsGained.length > 0) {
      leveledUp = true;
      this.markDirty();
      this.evaluateUnlocks();
      for (let i = 0; i < elRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'elemental_mastery_up',
          element: spell.element,
          newLevel: elRes.levelsGained[i],
        });
      }
    }

    const spRes = this.spellMastery.recordHealing(spell, amount);
    if (spRes.levelsGained.length > 0) leveledUp = true;
    for (let i = 0; i < spRes.levelsGained.length; i++) {
      this.events.emit({
        type: 'spell_mastery_up',
        spellId: spell.id,
        spellName: spell.name,
        newLevel: spRes.levelsGained[i],
      });
    }
    if (leveledUp) this.persistIfEnabled();
    else this.schedulePersist();
  }

  recordShieldAbsorb(element: ElementId, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.stats.totalShieldAbsorbed += Math.round(amount);
    const elRes = this.elementMastery.recordMeaningfulUse(element, 'shield_absorb', amount);
    if (elRes.levelsGained.length > 0) {
      this.markDirty();
      this.evaluateUnlocks();
      for (let i = 0; i < elRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'elemental_mastery_up',
          element,
          newLevel: elRes.levelsGained[i],
        });
      }
      this.persistIfEnabled();
    } else {
      this.schedulePersist();
    }
  }

  recordShieldGrant(spell: SpellDefinition, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const spRes = this.spellMastery.recordShield(spell, amount);
    if (spRes.levelsGained.length > 0) {
      for (let i = 0; i < spRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'spell_mastery_up',
          spellId: spell.id,
          spellName: spell.name,
          newLevel: spRes.levelsGained[i],
        });
      }
      this.persistIfEnabled();
    } else {
      this.schedulePersist();
    }
  }

  recordStatusApplied(spell: SpellDefinition | undefined, element: ElementId): void {
    let leveledUp = false;
    const elRes = this.elementMastery.recordMeaningfulUse(element, 'status_applied', 1);
    if (elRes.levelsGained.length > 0) {
      leveledUp = true;
      this.markDirty();
      this.evaluateUnlocks();
      for (let i = 0; i < elRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'elemental_mastery_up',
          element,
          newLevel: elRes.levelsGained[i],
        });
      }
    }
    if (spell) {
      const spRes = this.spellMastery.recordStatusApplied(spell);
      if (spRes.levelsGained.length > 0) leveledUp = true;
      for (let i = 0; i < spRes.levelsGained.length; i++) {
        this.events.emit({
          type: 'spell_mastery_up',
          spellId: spell.id,
          spellName: spell.name,
          newLevel: spRes.levelsGained[i],
        });
      }
    }
    if (leveledUp) this.persistIfEnabled();
    else this.schedulePersist();
  }

  evolveSpell(
    baseSpell: SpellDefinition,
    existingIds?: Iterable<string>,
  ): { ok: boolean; evolvedSpell?: SpellDefinition; tier?: number; errors: string[] } {
    const res = this.spellMastery.evolveSpell(baseSpell, existingIds);
    if (!res.ok || !res.evolvedSpell || !res.tier) return res;
    this.events.emit({
      type: 'spell_evolved',
      baseSpellId: baseSpell.id,
      evolvedSpell: res.evolvedSpell,
      tier: res.tier,
    });
    this.pushBanner('Spell Evolved', res.evolvedSpell.name, 'unlock');
    this.persistIfEnabled();
    return res;
  }

  toSaveData(): ProgressionSaveData {
    return {
      schemaVersion: PROGRESSION_SCHEMA_VERSION,
      updatedAtIso: new Date().toISOString(),
      level: this.levels.getLevel(),
      xp: this.experience.getXp(),
      totalXpEarned: this.experience.getTotalXpEarned(),
      attributePoints: this.attributes.getAvailablePoints(),
      skillPoints: this.skills.getAvailablePoints(),
      unlockTokens: this.unlocks.getTokens(),
      respecCount: this.respecCount,
      attributes: this.attributes.getAttributes(),
      unlockedSkills: this.skills.getUnlockedIds(),
      elementMastery: this.elementMastery.getMap(),
      spellMastery: this.spellMastery.getMap(),
      unlockedIds: this.unlocks.getUnlockedIds(),
      claimedRewardIds: this.rewards.getClaimedIds(),
      firstDefeatBossIds: this.rewards.getFirstDefeatBossIds(),
      clearedEncounterIds: this.rewards.getClearedEncounterIds(),
      claimedFirstBonusKeys: this.rewards.getClaimedFirstBonusKeys(),
      stats: { ...this.stats },
    };
  }

  hydrateFromSave(data: ProgressionSaveData): void {
    this.levels.hydrate(data.level);
    this.experience.hydrate(data.xp, data.totalXpEarned);
    this.attributes.hydrate(data.attributes, data.attributePoints);
    this.skills.hydrate(data.unlockedSkills, data.skillPoints);
    this.elementMastery.hydrate(data.elementMastery);
    this.spellMastery.hydrate(data.spellMastery);
    this.unlocks.hydrate(data.unlockedIds, data.unlockTokens);
    this.rewards.hydrate(
      data.claimedRewardIds,
      data.firstDefeatBossIds,
      data.clearedEncounterIds,
      data.claimedFirstBonusKeys,
    );
    this.respecCount = Math.max(0, Math.floor(data.respecCount || 0));
    this.stats = { ...data.stats };
    this.storageBlockedByFutureVersion = false;
    this.markDirty();
  }

  loadFromStorage(): void {
    if (!this.storage) return;
    const loaded = this.storage.load();
    this.lastWarnings = loaded.warnings;
    if (loaded.incompatibleVersion) {
      this.storageBlockedByFutureVersion = true;
      return;
    }
    this.storageBlockedByFutureVersion = false;
    if (loaded.data) {
      this.hydrateFromSave(loaded.data);
      this.events.emit({ type: 'state_loaded', level: this.levels.getLevel(), migrated: loaded.migrated });
    }
  }

  saveNow(): boolean {
    if (!this.storage) return false;
    this.cancelPersistTimer();
    const ok = this.storage.save(this.toSaveData());
    this.persistenceDirty = !ok;
    return ok;
  }

  flushPendingPersistence(): boolean {
    this.cancelPersistTimer();
    if (!this.autoPersist || !this.storage || !this.persistenceDirty || this.storageBlockedByFutureVersion) {
      return false;
    }
    const ok = this.storage.save(this.toSaveData());
    this.persistenceDirty = !ok;
    return ok;
  }

  private cancelPersistTimer(): void {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
  }

  private schedulePersist(): void {
    if (!this.autoPersist || !this.storage || this.storageBlockedByFutureVersion) return;
    this.persistenceDirty = true;
    if (this.persistDebounceMs <= 0) {
      this.persistIfEnabled();
      return;
    }
    if (this.persistTimer === null) {
      this.persistTimer = setTimeout(() => {
        this.persistTimer = null;
        this.flushPendingPersistence();
      }, this.persistDebounceMs);
    }
  }

  private persistIfEnabled(): void {
    if (!this.autoPersist || !this.storage || this.storageBlockedByFutureVersion) return;
    this.cancelPersistTimer();
    const ok = this.storage.save(this.toSaveData());
    this.persistenceDirty = !ok;
  }

  resetProgression(): void {
    this.cancelPersistTimer();
    this.persistenceDirty = false;
    this.storageBlockedByFutureVersion = false;
    this.experience.reset();
    this.levels.reset();
    this.attributes.reset();
    this.elementMastery.reset();
    this.spellMastery.reset();
    this.skills.reset();
    this.unlocks.reset();
    this.rewards.reset();
    this.respecCount = 0;
    this.recentRewards = [];
    this.stats = {
      enemiesDefeated: 0,
      bossesDefeated: 0,
      encountersCompleted: 0,
      totalDamageDealt: 0,
      totalHealingDone: 0,
      totalShieldAbsorbed: 0,
    };
    this.markDirty();
    this.storage?.clear();
    this.events.emit({ type: 'progression_reset' });
  }

  getSnapshot(): ProgressionSnapshot {
    const level = this.levels.getLevel();
    return {
      level,
      maxLevel: MAX_PLAYER_LEVEL,
      xp: this.experience.getXp(),
      xpForNextLevel: this.experience.getRequiredForLevel(level),
      xpProgressFraction: this.experience.getProgressFraction(level),
      totalXpEarned: this.experience.getTotalXpEarned(),
      attributePoints: this.attributes.getAvailablePoints(),
      skillPoints: this.skills.getAvailablePoints(),
      unlockTokens: this.unlocks.getTokens(),
      respecCount: this.respecCount,
      attributes: this.attributes.getAttributes(),
      derivedStats: this.getDerivedStats(),
      unlockedSkills: this.skills.getUnlockedIds(),
      elementMastery: this.elementMastery.getAll(),
      spellMastery: this.spellMastery.getAll(),
      unlockedIds: this.unlocks.getUnlockedIds(),
      firstDefeatBossIds: this.rewards.getFirstDefeatBossIds(),
      clearedEncounterIds: this.rewards.getClearedEncounterIds(),
      claimedRewardCount: this.rewards.getClaimedCount(),
      recentRewards: [...this.recentRewards],
      stats: { ...this.stats },
    };
  }
}
