import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AudioEngine } from '../audio/AudioEngine';
import { CameraController } from '../camera/CameraController';
import {
  DEFAULT_ENGINE_CONFIG,
  QUALITY_PRESETS,
  resolveInitialQualityTier,
  type QualityTier,
} from '../core/config';
import { TypedEventBus } from '../core/events';
import { probeWebGLCapabilities } from '../core/gpu';
import {
  transitionState,
  type EngineSnapshot,
  type GameState,
} from '../core/state';
import {
  FORGE_PREVIEW_SPELL_ID,
  deepCloneSpell,
  finalizeCustomSpell,
  validateSpellForForge,
} from '../magic-editor/spellEditor';
import {
  deleteCustomSpell,
  loadSavedSpells,
  saveCustomSpell,
} from '../persistence/spellStorage';
import {
  createFirstPersonViewModel,
  type FirstPersonViewModelHandle,
} from '../player/FirstPersonViewModel';
import { DEFAULT_CAMERA_SENSITIVITY, normalizeDigitalMove } from '../player/input';
import { createPlayerAvatar, type PlayerAvatarHandle } from '../player/PlayerAvatar';
import {
  DEFAULT_PLAYER_MOVEMENT_CONFIG,
  createInitialPlayerState,
  resetPlayerState,
  stepPlayerSimulation,
  type PlayerInputFrame,
  type PlayerMovementConfig,
  type PlayerSimulationState,
  type SimulationStepEvents,
} from '../player/state';
import { MagicAudio } from '../magic/MagicAudio';
import { MagicCore } from '../magic/MagicCore';
import { applyStatusEffect, getTargetSpeedMultiplier } from '../magic/MagicEffects';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import { createMagicVFX, type MagicVFXHandle } from '../magic/MagicVFX';
import type { ElementId, SpellDefinition, TargetEntity, Vec3Mutable } from '../magic/types';
import {
  PlayerDamageSystem,
  type CombatDamageElement,
  type DamageCategory,
  type DefensePresetId,
} from '../combat';
import {
  DEFAULT_ENCOUNTER,
  ENEMY_QUALITY_LIMITS,
  EnemySpawnSystem,
  type EnemyArchetypeId,
  type EnemyTargetView,
} from '../enemies';
import { createEnemyVisuals, type EnemyVisualsHandle } from '../enemies/EnemyVisuals';
import { BOSS_CONFIGS } from '../bosses/BossConfig';
import { BossEncounterManager } from '../bosses/BossEncounterManager';
import type { BossId } from '../bosses/BossTypes';
import { createBossVisuals, type BossVisualsHandle } from '../bosses/BossVisuals';
import {
  ProgressionManager,
  UNLOCK_CATALOG,
  exportProgressionToJson,
  importProgressionFromJson,
  type AttributeId,
} from '../progression';
import { DEFENSE_PRESETS } from '../combat/PlayerDefenseSystem';
import { COMBAT_LIMITS } from '../combat/DamageTypes';
import type { CombatFeedbackDomRefs } from '../ui/CombatFeedbackOverlay';
import type { TestHitDirection } from '../ui/CombatTestPanel';
import type { EnemyOverlayDomRefs } from '../ui/EnemyOverlay';
import type { SpellHudDomRefs } from '../ui/SpellHud';
import { clampFrameDelta, computeEffectivePixelRatio } from '../utils/math';
import { createArcaneMotes, type ArcaneMotesHandle } from '../vfx/ArcaneMotes';
import { ARENA_COLLIDERS, ARENA_PLAYABLE_RADIUS, type ArenaCollider } from '../world/colliders';
import { createBossArenaWorld, type BossArenaWorldHandle } from '../world/BossArenas';
import { createSanctumWorld, type SanctumWorldHandle } from '../world/SanctumWorld';
import { createProceduralTextures, type ProceduralTextureBundle } from '../world/textures';
import {
  createInitialTrainingTargets,
  createPlayerCombatTarget,
  createTrainingTargetsVisuals,
  type TrainingTargetsHandle,
} from '../world/TrainingTargets';
import {
  createRegionInteractables,
  createRegionWorld,
  type RegionInteractablesHandle,
  type RegionWorldHandle,
} from '../world/RegionWorldRenderer';
import {
  REGION_DEFINITIONS,
  WorldManager,
  type RegionId,
} from '../world-exploration';
import {
  NarrativeManager,
  type DialogueChoiceId,
  type NarrativeContext,
  type QuestId,
} from '../narrative';
import { createRegionNpcs, type RegionNpcsHandle } from '../world/NpcRenderer';

interface EngineEventMap {
  snapshot: EngineSnapshot;
  [key: string]: unknown;
}

const FIXED_TIMESTEP_SECONDS = 1 / 60;
const MAX_SUBSTEPS_PER_FRAME = 5;

/**
 * Isolated Three.js engine managing renderer lifecycle, fixed-timestep player
 * simulation, eye-level first-person camera + depth-cleared view model,
 * multi-touch/pointer-lock/keyboard input synthesis, custom Spell Forge registry,
 * software-WebGL pacing, resize/orientation changes, and clean disposal.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly events = new TypedEventBus<EngineEventMap>();
  private readonly audio = new AudioEngine();
  private readonly magicAudio = new MagicAudio(() => this.audio.isMuted());
  public readonly magicCore = new MagicCore({ maxMana: 100, manaRegen: 11, poolSize: 48, colliders: ARENA_COLLIDERS });
  public readonly playerCombat = new PlayerDamageSystem({
    health: { maxHealth: 100, regenPerSecond: 2.5, regenDelaySeconds: 5.5, lowHealthThresholdFraction: 0.25 },
    initialDefensePreset: 'balanced',
  });
  public readonly enemySpawns = new EnemySpawnSystem({
    maxActiveEnemies: ENEMY_QUALITY_LIMITS.medium,
  });
  public readonly bossManager = new BossEncounterManager();
  public readonly progression = new ProgressionManager({ persistDebounceMs: 400 });
  public readonly worldManager = new WorldManager({ persistDebounceMs: 400 });
  public readonly narrative = new NarrativeManager({ persistDebounceMs: 400 });

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private cameraController: CameraController | null = null;
  private viewModel: FirstPersonViewModelHandle | null = null;
  private textures: ProceduralTextureBundle | null = null;
  private world: SanctumWorldHandle | null = null;
  private regionWorld: RegionWorldHandle | null = null;
  private regionInteractables: RegionInteractablesHandle | null = null;
  private regionNpcs: RegionNpcsHandle | null = null;
  private bossArenaWorld: BossArenaWorldHandle | null = null;
  private player: PlayerAvatarHandle | null = null;
  private motes: ArcaneMotesHandle | null = null;
  private trainingTargets: TrainingTargetsHandle | null = null;
  private enemyVisuals: EnemyVisualsHandle | null = null;
  private bossVisuals: BossVisualsHandle | null = null;
  private magicVfx: MagicVFXHandle | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private playerTarget: TargetEntity = createPlayerCombatTarget(100);
  private trainingDummyTargets: TargetEntity[] = [];
  private hudRefs: { current: SpellHudDomRefs } | null = null;
  private combatFeedbackRefs: { current: CombatFeedbackDomRefs } | null = null;
  private enemyOverlayRefs: { current: EnemyOverlayDomRefs } | null = null;
  private unsubMagicEvents: (() => void) | null = null;
  private unsubCombatEvents: (() => void) | null = null;
  private unsubEnemyEvents: (() => void) | null = null;
  private unsubBossEvents: (() => void) | null = null;
  private unsubProgressionEvents: (() => void) | null = null;
  private unsubWorldEvents: (() => void) | null = null;
  private unsubNarrativeEvents: (() => void) | null = null;
  private activeArena: 'sanctum' | BossId = 'sanctum';
  private activeColliders: readonly ArenaCollider[] = ARENA_COLLIDERS;
  private activeMovementConfig: PlayerMovementConfig = { ...DEFAULT_PLAYER_MOVEMENT_CONFIG };
  private worldToast: { text: string; kind: 'discovery' | 'transition' | 'locked' | 'unlock' } | null = null;
  private worldToastTimer = 0;
  private worldTransitionTimer = 0;
  private lastReportedRegionKey = '';
  private readonly regionAccentMap: Record<string, number> = Object.fromEntries(
    REGION_DEFINITIONS.map((r) => [r.id, r.palette.accentHex]),
  );
  private progressionMoveSpeedMult = 1;
  private baseDefensePreset: DefensePresetId = 'balanced';
  private encounterClearRunCounter = 0;
  private enemySnapshotTimer = 0;
  private bossSnapshotTimer = 0;
  private lastReportedEnemyCount = -1;
  private lastReportedEnemyScore = -1;
  private lastReportedEnemiesDefeated = -1;
  private lastReportedBossKey = '';
  private readonly enemyPlayerViewScratch: EnemyTargetView = {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    alive: true,
    radius: 0.45,
    height: 1.85,
  };
  private damageFlashAlpha = 0;
  private shieldFlashAlpha = 0;
  private healFlashAlpha = 0;
  private directionArcAlpha = 0;
  private directionArcAngleDeg = 0;
  private hitFeedbackLabelTimer = 0;
  private hitFeedbackLabelText = '';
  private lastStatusStripKey = '';
  private lastReportedPlayerHp = -1;
  private lastReportedPlayerShield = -1;
  private lastReportedPlayerDead = false;
  private lastReportedPlayerArmor = -1;
  private combatStatusIdCounter = 9000;
  private readonly projScratch = new THREE.Vector3();
  private readonly castOriginScratch: Vec3Mutable = { x: 0, y: 1.5, z: 0 };
  private readonly handOriginScratch: Vec3Mutable = { x: 0.24, y: 1.5, z: -0.58 };
  private readonly castDirScratch: Vec3Mutable = { x: 0, y: 0, z: -1 };
  private readonly castTargetPointScratch: Vec3Mutable = { x: 0, y: 0.05, z: -4 };
  private readonly playerBodyPosScratch: Vec3Mutable = { x: 0, y: 0, z: 0 };
  private castHorizForwardX = 0;
  private castHorizForwardZ = -1;
  private lastReportedMana = -1;
  private lastReportedSelectedSpell = '';
  private lastReportedDummyHp = -1;
  private lastReportedCamYaw = '';
  private lastReportedCamPitch = '';
  private lastReportedSpellsCount = -1;

  // Custom saved spells & Spell Forge preview state
  private savedCustomSpells: SpellDefinition[] = [];
  private spellsVersion = 0;
  private forgeTestingSpellName: string | null = null;
  private forgePrevSpellId: string | null = null;
  private forgePreviewElementOverride: ElementId | null = null;
  private forgeOpen = false;
  private pointerLocked = false;

  // Mutable simulation & input buffers (zero per-frame heap allocations or React updates)
  private readonly playerState: PlayerSimulationState = createInitialPlayerState();
  private readonly inputFrame: PlayerInputFrame = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    jumpHeld: false,
    jumpJustPressed: false,
  };
  private readonly stepEvents: SimulationStepEvents = {
    jumped: false,
    landed: false,
    landingSpeed: 0,
    footstep: false,
  };

  private readonly heldKeys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchJumpHeld = false;
  private pendingJumpEdge = false;
  private physicsAccumulator = 0;
  private lastReportedAnim = '';
  private lastReportedGrounded = true;

  private state: GameState = 'loading';
  private quality: QualityTier = 'medium';
  private cameraSensitivity = DEFAULT_CAMERA_SENSITIVITY;
  private isSoftwareGl = false;
  private effectiveDpr = 1;
  private viewportWidth = 1;
  private viewportHeight = 1;
  private errorMessage: string | null = null;
  private contextLost = false;

  private rafId = 0;
  private timeoutId = 0;
  private lastTimestampMs = 0;
  private elapsedSeconds = 0;
  private disposed = false;

  private resizeObserver: ResizeObserver | null = null;
  private readonly handleResizeBound: () => void;
  private readonly handleVisibilityBound: () => void;
  private readonly handlePageHideBound: () => void;
  private readonly handleBlurBound: () => void;
  private readonly handleKeyDownBound: (e: KeyboardEvent) => void;
  private readonly handleKeyUpBound: (e: KeyboardEvent) => void;
  private readonly handlePointerLockChangeBound: () => void;
  private readonly handlePointerLockMouseMoveBound: (e: MouseEvent) => void;
  private readonly handlePointerLockMouseDownBound: (e: MouseEvent) => void;
  private readonly handlePointerLockMouseUpBound: (e: MouseEvent) => void;
  private readonly handleContextLostBound: (e: Event) => void;
  private readonly handleContextRestoredBound: () => void;

  constructor(container: HTMLElement, options?: { autostart?: boolean }) {
    this.container = container;
    this.handleResizeBound = () => this.syncViewportSize();
    this.handleVisibilityBound = () => {
      this.clearAllInputs();
      this.progression.flushPendingPersistence();
      this.worldManager.flushPendingPersistence();
      this.narrative.flushPendingPersistence();
      this.lastTimestampMs = performance.now();
    };
    this.handlePageHideBound = () => {
      this.progression.flushPendingPersistence();
      this.worldManager.flushPendingPersistence();
      this.narrative.flushPendingPersistence();
    };
    this.handleBlurBound = () => {
      this.clearAllInputs();
    };
    this.handleKeyDownBound = (event: KeyboardEvent) => this.onKeyDown(event);
    this.handleKeyUpBound = (event: KeyboardEvent) => this.onKeyUp(event);
    this.handlePointerLockChangeBound = () => this.onPointerLockChange();
    this.handlePointerLockMouseMoveBound = (event: MouseEvent) => this.onPointerLockMouseMove(event);
    this.handlePointerLockMouseDownBound = (event: MouseEvent) => this.onPointerLockMouseDown(event);
    this.handlePointerLockMouseUpBound = (event: MouseEvent) => this.onPointerLockMouseUp(event);
    this.handleContextLostBound = (event: Event) => {
      event.preventDefault();
      this.contextLost = true;
      this.clearAllInputs();
      this.stopLoop();
      this.emitSnapshot();
    };
    this.handleContextRestoredBound = () => {
      this.contextLost = false;
      this.lastTimestampMs = performance.now();
      this.scheduleNextFrame();
      this.emitSnapshot();
    };

    // Hydrate persisted custom spells into MagicCore registry
    this.loadCustomSpellsIntoRegistry();
    this.registerUnlockedSpellsIntoRegistry();
    this.applyProgressionDerivedStats(true);
    this.syncWorldUnlockContext();
    this.init(Boolean(options?.autostart));
  }

  onSnapshot(listener: (snapshot: EngineSnapshot) => void): () => void {
    const unsub = this.events.on('snapshot', listener);
    listener(this.getSnapshot());
    return unsub;
  }

  getSnapshot(): EngineSnapshot {
    const combatSnap = this.playerCombat.getSnapshot();
    return {
      state: this.state,
      quality: this.quality,
      cameraSensitivity: this.cameraSensitivity,
      pointerLocked: this.pointerLocked,
      muted: this.audio.isMuted(),
      isSoftwareGl: this.isSoftwareGl,
      effectiveDpr: this.effectiveDpr,
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
      errorMessage: this.errorMessage,
      contextLost: this.contextLost,
      spellsVersion: this.spellsVersion,
      forgeTestingSpellName: this.forgeTestingSpellName,
      playerDead: combatSnap.isDead,
      deathCause: combatSnap.lastDeathCause,
      deathElement: combatSnap.lastDamageElement,
      deathCount: combatSnap.deathCount,
      playerArmor: combatSnap.armor,
      playerDamageReduction: combatSnap.damageReduction,
      defensePreset: combatSnap.defensePreset,
      playerResistances: combatSnap.resistances,
      enemyCount: this.enemySpawns.registry.count(),
      enemyAliveCount: this.enemySpawns.registry.aliveCount(),
      encounterActive: this.enemySpawns.isEncounterActive(),
      encounterName: this.enemySpawns.getEncounterName(),
      encounterScore: this.enemySpawns.loot.getTotalScore(),
      enemiesDefeated: this.enemySpawns.loot.getDefeatedCount(),
      enemySummaries: this.enemySpawns.getInspectionSnapshots(),
      activeArena: this.activeArena,
      bossHud: this.bossManager.getHudSnapshot(),
      progression: this.progression.getSnapshot(),
      world: this.worldManager.getSnapshot(),
      narrative: this.narrative.getSnapshot(this.getNarrativeContext()),
      worldToast: this.worldToast,
      worldTransitionActive: this.worldTransitionTimer > 0,
    };
  }

  private registerUnlockedSpellsIntoRegistry(): void {
    const unlockedIds = new Set(this.progression.unlocks.getUnlockedIds());
    let changed = false;
    for (let i = 0; i < UNLOCK_CATALOG.length; i++) {
      const entry = UNLOCK_CATALOG[i];
      if (entry.category === 'spell' && entry.spellTemplate && unlockedIds.has(entry.id)) {
        if (!this.magicCore.registry.has(entry.spellTemplate.id)) {
          this.magicCore.registry.register(deepCloneSpell(entry.spellTemplate));
          changed = true;
        }
      }
    }
    if (changed) {
      this.spellsVersion += 1;
    }
  }

  private applyProgressionDerivedStats(preserveFraction = true): void {
    const derived = this.progression.getDerivedStats();
    this.progressionMoveSpeedMult = derived.moveSpeedMult;
    this.magicCore.setProgressionModifiers(derived);
    this.magicCore.mana.setMaxMana(derived.maxMana, preserveFraction);
    this.magicCore.mana.setRegen(derived.manaRegenPerSec);
    this.playerCombat.health.setMaxHealth(derived.maxHealth, preserveFraction);
    this.playerCombat.health.setRegen(2.5 + derived.healthRegenPerSec, 5.5);

    const basePreset = DEFENSE_PRESETS[this.baseDefensePreset];
    this.playerCombat.applyDefensePreset(this.baseDefensePreset);
    this.playerCombat.setArmor(Math.min(COMBAT_LIMITS.MAX_ARMOR, basePreset.armor + derived.armorBonus));
    this.playerCombat.defense.setDamageReduction(
      Math.min(COMBAT_LIMITS.MAX_DAMAGE_REDUCTION, basePreset.damageReduction + derived.damageReductionBonus),
    );
    for (const [el, extra] of Object.entries(derived.extraResistance)) {
      if (typeof extra === 'number' && extra !== 0) {
        const key = el as CombatDamageElement;
        const baseRes = basePreset.resistances[key] ?? 0;
        this.playerCombat.defense.setResistance(
          key,
          Math.max(COMBAT_LIMITS.MIN_RESISTANCE, Math.min(COMBAT_LIMITS.MAX_RESISTANCE, baseRes + extra)),
        );
      }
    }
    this.playerCombat.syncToTargetEntity(this.playerTarget);
  }

  allocateAttribute(attribute: AttributeId, amount = 1): { ok: boolean; reason?: string } {
    const res = this.progression.allocateAttribute(attribute, amount);
    if (res.ok) {
      this.applyProgressionDerivedStats(true);
      this.audio.playUiTick(660);
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
    return res;
  }

  respecAttributes(): number {
    const refunded = this.progression.respecAttributes();
    if (refunded > 0) {
      this.applyProgressionDerivedStats(true);
      this.audio.playUiTick(480);
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
    return refunded;
  }

  unlockSkill(skillId: string): { ok: boolean; reason?: string } {
    const res = this.progression.unlockSkill(skillId);
    if (res.ok) {
      this.applyProgressionDerivedStats(true);
      this.audio.playStartChime();
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
    return res;
  }

  respecSkills(): number {
    const refunded = this.progression.respecSkills();
    if (refunded > 0) {
      this.applyProgressionDerivedStats(true);
      this.audio.playUiTick(480);
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
    return refunded;
  }

  claimUnlock(unlockId: string): { ok: boolean; reason?: string } {
    const res = this.progression.claimUnlock(unlockId);
    if (res.ok) {
      if (res.spellTemplate) {
        this.magicCore.registry.register(deepCloneSpell(res.spellTemplate));
        this.spellsVersion += 1;
      }
      this.audio.playStartChime();
      this.emitSnapshot();
    }
    return res;
  }

  evolveSpell(spellId: string): { ok: boolean; evolvedSpell?: SpellDefinition; errors: string[] } {
    const baseSpell = this.magicCore.registry.get(spellId);
    if (!baseSpell) return { ok: false, errors: ['Spell not found in registry.'] };
    const existingIds = this.magicCore.listSpells().map((s) => s.id);
    const prevSave = this.progression.toSaveData();
    const res = this.progression.evolveSpell(baseSpell, existingIds);
    if (!res.ok || !res.evolvedSpell) return { ok: false, errors: res.errors };
    // Persist evolved spell safely before mutating live registry; never overwrite the original spell
    const saved = saveCustomSpell(res.evolvedSpell);
    if (!saved.ok) {
      this.progression.hydrateFromSave(prevSave);
      this.progression.saveNow();
      return { ok: false, errors: saved.errors.length ? saved.errors : ['Failed to save evolved spell.'] };
    }
    this.savedCustomSpells = saved.spells;
    this.magicCore.registry.register(res.evolvedSpell);
    this.spellsVersion += 1;
    this.audio.playStartChime();
    this.emitSnapshot();
    return { ok: true, evolvedSpell: res.evolvedSpell, errors: [] };
  }

  resetProgression(): void {
    this.progression.resetProgression();
    this.applyProgressionDerivedStats(false);
    this.playerCombat.health.resetForRespawn();
    this.magicCore.mana.reset();
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  exportProgressionJson(): string {
    return exportProgressionToJson(this.progression.toSaveData());
  }

  importProgressionJson(rawJson: string): { ok: boolean; errors: string[]; warnings: string[] } {
    const res = importProgressionFromJson(rawJson);
    if (!res.ok || !res.data) {
      return { ok: false, errors: res.errors, warnings: res.warnings };
    }
    this.progression.hydrateFromSave(res.data);
    this.progression.saveNow();
    this.registerUnlockedSpellsIntoRegistry();
    this.applyProgressionDerivedStats(true);
    this.syncDebugAttributes();
    this.emitSnapshot();
    return { ok: true, errors: [], warnings: res.warnings };
  }

  /**
   * Read-only reference to live player state for zero-allocation DOM inspection.
   */
  getPlayerState(): Readonly<PlayerSimulationState> {
    return this.playerState;
  }

  getSpells(): readonly SpellDefinition[] {
    return this.magicCore.listSpells();
  }

  getTrainingTargetIds(): readonly { id: string; name: string }[] {
    return this.magicCore
      .getTargets()
      .filter((t) => t.kind === 'dummy')
      .map((t) => ({ id: t.id, name: t.name }));
  }

  bindSpellHudRefs(refs: { current: SpellHudDomRefs }): void {
    this.hudRefs = refs;
  }

  bindCombatFeedbackRefs(refs: { current: CombatFeedbackDomRefs }): void {
    this.combatFeedbackRefs = refs;
  }

  bindEnemyOverlayRefs(refs: { current: EnemyOverlayDomRefs }): void {
    this.enemyOverlayRefs = refs;
  }

  private loadCustomSpellsIntoRegistry(): void {
    const loaded = loadSavedSpells();
    this.savedCustomSpells = loaded.spells;
    for (const spell of loaded.spells) {
      this.magicCore.registry.register(spell);
    }
    this.spellsVersion++;
  }

  getCustomSpells(): readonly SpellDefinition[] {
    return this.savedCustomSpells;
  }

  saveForgeSpell(
    draft: SpellDefinition,
    editingId?: string | null,
  ): { ok: boolean; spell?: SpellDefinition; errors: string[] } {
    const check = validateSpellForForge(draft);
    if (!check.valid) {
      return { ok: false, errors: check.errors };
    }
    const existingIds = this.magicCore.listSpells().map((s) => s.id);
    const finalized = finalizeCustomSpell(draft, existingIds, editingId);
    const saved = saveCustomSpell(finalized);
    if (!saved.ok || !saved.spell) {
      return { ok: false, errors: saved.errors };
    }
    this.savedCustomSpells = saved.spells;
    this.magicCore.registry.register(saved.spell);
    if (this.forgeTestingSpellName) {
      this.magicCore.registry.unregister(FORGE_PREVIEW_SPELL_ID);
      this.forgeTestingSpellName = null;
      this.forgePrevSpellId = null;
    }
    this.magicCore.selectSpell(saved.spell.id);
    this.viewModel?.triggerSpellSwitch();
    this.spellsVersion++;
    this.syncDebugAttributes();
    this.emitSnapshot();
    this.audio.playUiTick(660);
    return { ok: true, spell: saved.spell, errors: [] };
  }

  deleteForgeSpell(spellId: string): void {
    this.savedCustomSpells = deleteCustomSpell(spellId);
    this.magicCore.registry.unregister(spellId);
    if (this.magicCore.getSelectedSpellId() === spellId) {
      this.magicCore.selectSpell(INITIAL_SPELLS[0].id);
    }
    this.spellsVersion++;
    this.syncDebugAttributes();
    this.emitSnapshot();
    this.audio.playUiTick(360);
  }

  startForgeTest(draft: SpellDefinition): { ok: boolean; errors: string[] } {
    const check = validateSpellForForge(draft);
    if (!check.valid) {
      return { ok: false, errors: check.errors };
    }
    const testSpell = deepCloneSpell(draft);
    testSpell.id = FORGE_PREVIEW_SPELL_ID;
    testSpell.shortLabel = 'Test';
    const reg = this.magicCore.registry.register(testSpell);
    if (!reg.ok) {
      return { ok: false, errors: reg.errors };
    }
    if (!this.forgePrevSpellId) {
      this.forgePrevSpellId = this.magicCore.getSelectedSpellId();
    }
    this.forgeTestingSpellName = testSpell.name;
    this.forgePreviewElementOverride = null;
    this.forgeOpen = false;
    this.magicCore.selectSpell(FORGE_PREVIEW_SPELL_ID);
    this.viewModel?.triggerSpellSwitch();
    this.spellsVersion++;
    this.clearAllInputs();
    this.syncDebugAttributes();
    this.emitSnapshot();
    this.audio.playUiTick(620);
    return { ok: true, errors: [] };
  }

  stopForgeTest(): void {
    if (!this.forgeTestingSpellName && !this.magicCore.registry.has(FORGE_PREVIEW_SPELL_ID)) {
      return;
    }
    this.magicCore.registry.unregister(FORGE_PREVIEW_SPELL_ID);
    const restore = this.forgePrevSpellId;
    this.forgePrevSpellId = null;
    this.forgeTestingSpellName = null;
    if (restore && this.magicCore.registry.has(restore)) {
      this.magicCore.selectSpell(restore);
    } else {
      this.magicCore.selectSpell(INITIAL_SPELLS[0].id);
    }
    this.spellsVersion++;
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  setForgeOpen(open: boolean): void {
    this.forgeOpen = open;
    if (open) {
      this.clearAllInputs();
      this.exitPointerLock();
    } else {
      this.forgePreviewElementOverride = null;
    }
  }

  previewViewModelElement(element: ElementId | null): void {
    this.forgePreviewElementOverride = element;
  }

  requestPointerLock(): void {
    if (this.state !== 'playing' || this.forgeOpen || this.isSoftwareGl) return;
    const canvas = this.renderer?.domElement;
    if (!canvas || typeof canvas.requestPointerLock !== 'function') return;
    try {
      const maybePromise = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Sandboxed iframes or automated browsers may refuse pointer lock; drag-look remains active.
        });
      }
    } catch {
      // Gracefully fall back to click-drag look.
    }
  }

  exitPointerLock(): void {
    try {
      if (typeof document !== 'undefined' && document.pointerLockElement) {
        document.exitPointerLock();
      }
    } catch {
      // Safe no-op if browser blocks exit call.
    }
  }

  private onPointerLockChange(): void {
    const locked =
      typeof document !== 'undefined' &&
      Boolean(this.renderer?.domElement && document.pointerLockElement === this.renderer.domElement);
    if (locked !== this.pointerLocked) {
      this.pointerLocked = locked;
      if (!locked) {
        this.magicCore.cancelCast();
      }
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
  }

  private onPointerLockMouseMove(event: MouseEvent): void {
    if (
      !this.pointerLocked ||
      this.state !== 'playing' ||
      this.forgeOpen ||
      this.narrative.dialogues.isOpen()
    ) {
      return;
    }
    this.cameraController?.applyLookDelta(event.movementX, event.movementY);
  }

  private onPointerLockMouseDown(event: MouseEvent): void {
    if (
      !this.pointerLocked ||
      this.state !== 'playing' ||
      this.forgeOpen ||
      this.narrative.dialogues.isOpen()
    ) {
      return;
    }
    if (event.button === 0) {
      this.setCastInput(true);
    }
  }

  private onPointerLockMouseUp(event: MouseEvent): void {
    if (!this.pointerLocked) return;
    if (event.button === 0) {
      this.setCastInput(false);
    }
  }

  selectSpell(spellId: string): void {
    if (this.magicCore.selectSpell(spellId)) {
      this.viewModel?.triggerSpellSwitch();
      this.audio.playUiTick(560);
      this.syncDebugAttributes();
      this.emitSnapshot();
    }
  }

  getSelectedSpellId(): string {
    return this.magicCore.getSelectedSpellId();
  }

  setCastInput(pressed: boolean): void {
    if (this.state !== 'playing' || this.forgeOpen || this.narrative.dialogues.isOpen()) return;
    this.audio.unlock();
    this.computeCastVectors();
    const selected = this.magicCore.getSelectedSpell();
    if (pressed && (this.playerCombat.death.isDead() || !this.playerCombat.health.isAlive())) {
      return;
    }
    const targetPt =
      selected?.delivery.type === 'targeted' ? this.castTargetPointScratch : undefined;
    if (pressed) {
      if (Math.hypot(this.castHorizForwardX, this.castHorizForwardZ) > 0.01) {
        this.playerState.rotationY = Math.atan2(this.castHorizForwardX, this.castHorizForwardZ);
      }
      const res = this.magicCore.beginCast(
        this.castOriginScratch,
        this.castDirScratch,
        undefined,
        targetPt,
        this.playerBodyPosScratch,
      );
      if (res.ok && selected?.casting.type === 'instant') {
        this.viewModel?.triggerCastImpulse(0.95);
        this.cameraController?.triggerCastRecoil(0.9);
      }
    } else {
      const wasCharging = this.magicCore.casting.isCharging();
      const res = this.magicCore.endCast(
        this.castOriginScratch,
        this.castDirScratch,
        targetPt,
        this.playerBodyPosScratch,
      );
      if (res.ok && wasCharging) {
        this.viewModel?.triggerCastImpulse(1.2);
        this.cameraController?.triggerCastRecoil(1.25);
      }
    }
  }

  resetTargets(): void {
    this.magicCore.resetTargets();
    this.audio.playUiTick(620);
  }

  // ---- Phase 6 Combat Test Arena & Respawn Controls (backed by production systems) ----

  triggerTestDamage(opts: {
    amount: number;
    element: CombatDamageElement;
    category: DamageCategory;
    direction: TestHitDirection;
    label?: string;
  }): void {
    if (this.state !== 'playing' || this.playerCombat.death.isDead()) return;
    const yaw = this.cameraController?.getYaw() ?? 0;
    // Forward in camera space is (-sin(yaw), -cos(yaw)); right is (cos(yaw), -sin(yaw))
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    let ox = 0;
    let oz = 0;
    if (opts.direction === 'front') {
      ox = fwdX * 5;
      oz = fwdZ * 5;
    } else if (opts.direction === 'rear') {
      ox = -fwdX * 5;
      oz = -fwdZ * 5;
    } else if (opts.direction === 'right') {
      ox = rightX * 5;
      oz = rightZ * 5;
    } else {
      ox = -rightX * 5;
      oz = -rightZ * 5;
    }

    this.playerCombat.applyDamage({
      rawAmount: opts.amount,
      element: opts.element,
      category: opts.category,
      sourceId: `arena_test_${opts.element}`,
      sourceLabel: opts.label ?? `Arena ${opts.element}`,
      origin: {
        x: this.playerState.position.x + ox,
        y: this.playerState.position.y + 1.4,
        z: this.playerState.position.z + oz,
      },
    });
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.syncDebugAttributes();
  }

  triggerTestStatus(status: 'burn' | 'slow' | 'freeze' | 'stun'): void {
    if (this.state !== 'playing' || this.playerCombat.death.isDead()) return;
    const elemMap: Record<'burn' | 'slow' | 'freeze' | 'stun', ElementId> = {
      burn: 'fire',
      slow: 'water',
      freeze: 'ice',
      stun: 'lightning',
    };
    const magMap: Record<'burn' | 'slow' | 'freeze' | 'stun', number> = {
      burn: 6,
      slow: 0.45,
      freeze: 1,
      stun: 1,
    };
    const durMap: Record<'burn' | 'slow' | 'freeze' | 'stun', number> = {
      burn: 4.5,
      slow: 4.0,
      freeze: 2.0,
      stun: 1.5,
    };
    const tickMap: Record<'burn' | 'slow' | 'freeze' | 'stun', number> = {
      burn: 0.9,
      slow: 0,
      freeze: 0,
      stun: 0,
    };

    const applied = applyStatusEffect(
      this.playerTarget,
      {
        type: status,
        magnitude: magMap[status],
        durationSeconds: durMap[status],
        tickIntervalSeconds: tickMap[status],
        stacking: 'refresh',
        targetFilter: 'any',
      },
      elemMap[status],
      'arena_status_test',
      this.combatStatusIdCounter++,
      1,
    );
    if (applied) {
      this.hitFeedbackLabelText = `${status.toUpperCase()} APPLIED`;
      this.hitFeedbackLabelTimer = 1.25;
      this.audio.playUiTick(status === 'burn' ? 320 : 460);
    }
  }

  triggerTestHeal(amount = 30): void {
    if (this.state !== 'playing' || this.playerCombat.death.isDead()) return;
    this.playerCombat.applyHeal(amount, 'arena_heal');
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.syncDebugAttributes();
  }

  triggerTestShield(amount = 40, durationSeconds = 12): void {
    if (this.state !== 'playing' || this.playerCombat.death.isDead()) return;
    this.playerCombat.grantShield({
      amount,
      durationSeconds,
      sourceId: 'arena_shield',
      label: 'Aether Ward',
      element: 'arcane',
    });
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.shieldFlashAlpha = Math.max(this.shieldFlashAlpha, 0.55);
    this.audio.playUiTick(690);
    this.syncDebugAttributes();
  }

  applyDefensePreset(preset: DefensePresetId): void {
    this.baseDefensePreset = preset;
    this.applyProgressionDerivedStats(true);
    this.audio.playUiTick(540);
    this.emitSnapshot();
  }

  setPlayerArmor(armor: number): void {
    this.playerCombat.setArmor(armor);
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  triggerTestDeath(): void {
    if (this.state !== 'playing' || this.playerCombat.death.isDead()) return;
    this.playerCombat.applyDamage({
      rawAmount: 9999,
      element: 'darkness',
      category: 'direct',
      sourceId: 'arena_lethal',
      sourceLabel: 'Void Strike',
      ignoreArmor: true,
      ignoreShield: true,
      ignoreImmunity: true,
    });
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.syncDebugAttributes();
  }

  respawnPlayer(force = false): void {
    const bossArena = this.activeArena !== 'sanctum' ? BOSS_CONFIGS[this.activeArena].arena : null;
    this.playerCombat.respawnPlayer(
      (spawn) => {
        const targetPos = bossArena ? bossArena.playerSpawn : spawn.position;
        const targetYaw = bossArena ? bossArena.playerYaw : spawn.yaw;
        this.clearAllInputs();
        resetPlayerState(this.playerState);
        this.playerState.position.x = targetPos.x;
        this.playerState.position.y = targetPos.y;
        this.playerState.position.z = targetPos.z;
        this.playerState.rotationY = targetYaw;
        this.playerTarget.statusEffects.length = 0;
        this.playerTarget.velocity.x = 0;
        this.playerTarget.velocity.y = 0;
        this.playerTarget.velocity.z = 0;
        this.magicCore.projectiles.clear();
        this.magicCore.runtime.clear();
        this.magicCore.cooldowns.clear();
        this.magicCore.mana.reset();
        this.damageFlashAlpha = 0;
        this.shieldFlashAlpha = 0;
        this.healFlashAlpha = 0.55;
        this.directionArcAlpha = 0;
        this.hitFeedbackLabelTimer = 0;
        this.lastStatusStripKey = '';
        this.cameraController?.setDeadState(false);
        this.cameraController?.snapToPlayer(this.playerState.position);
        this.playerCombat.syncToTargetEntity(this.playerTarget);
        if (this.activeArena !== 'sanctum') {
          this.bossManager.startEncounter(this.activeArena, this.magicCore, true);
        }
        this.audio.playStartChime();
      },
      undefined,
      { force },
    );
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  resetCombatTest(): void {
    this.playerCombat.applyDefensePreset('balanced');
    if (this.activeArena !== 'sanctum') {
      this.exitBossArena();
    }
    this.respawnPlayer(true);
    this.enemySpawns.reset(this.magicCore);
    this.magicCore.resetTargets();
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  // ---- Phase 7 Enemy & Encounter Controls ----

  spawnEnemy(archetypeId: EnemyArchetypeId): void {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    const spawned = this.enemySpawns.spawnEnemy(archetypeId, this.magicCore);
    if (spawned) {
      this.audio.playUiTick(520);
      this.syncDebugAttributes();
      this.emitSnapshot();
    } else {
      this.hitFeedbackLabelText = `ENEMY LIMIT (${this.enemySpawns.getMaxActiveEnemies()})`;
      this.hitFeedbackLabelTimer = 1.25;
      this.audio.playUiTick(260);
    }
  }

  startDefaultEncounter(): void {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.enemySpawns.startEncounter(DEFAULT_ENCOUNTER, this.magicCore);
    this.hitFeedbackLabelText = DEFAULT_ENCOUNTER.name.toUpperCase();
    this.hitFeedbackLabelTimer = 1.6;
    this.audio.playStartChime();
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  resetEnemies(): void {
    this.enemySpawns.reset(this.magicCore);
    this.audio.playUiTick(420);
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  // ---- Phase 10 Stage 1 World Exploration Controls ----

  private syncWorldUnlockContext(): void {
    const snap = this.progression.getSnapshot();
    const elementMasteryLevels: Partial<Record<ElementId, number>> = {};
    for (let i = 0; i < snap.elementMastery.length; i++) {
      const m = snap.elementMastery[i];
      elementMasteryLevels[m.element] = m.level;
    }
    this.worldManager.syncUnlockContext({
      playerLevel: snap.level,
      defeatedBossIds: new Set(snap.firstDefeatBossIds),
      elementMasteryLevels,
    });
  }

  private pushWorldToast(
    text: string,
    kind: 'discovery' | 'transition' | 'locked' | 'unlock',
    durationSeconds = 2.6,
  ): void {
    this.worldToast = { text, kind };
    this.worldToastTimer = durationSeconds;
    this.emitSnapshot();
  }

  private getNarrativeContext(): NarrativeContext {
    return {
      activeRegionId: this.worldManager.getCurrentRegionId(),
      playerLevel: this.progression.levels.getLevel(),
      discoveredPointIds: this.worldManager.exploration.getDiscoveredSet(),
      getRegionFlag: (regionId, key) => this.worldManager.exploration.getFlag(regionId, key),
      getQuestState: (questId) => this.narrative.quests.getState(questId),
    };
  }

  private rebuildRegionNpcs(): void {
    if (!this.scene) return;
    if (this.regionNpcs) {
      this.regionNpcs.dispose();
      this.regionNpcs = null;
    }
    if (this.activeArena !== 'sanctum') return;
    const ctx = this.getNarrativeContext();
    const npcSnaps = this.narrative.getSnapshot(ctx).activeRegionNpcs;
    this.regionNpcs = createRegionNpcs(
      ctx.activeRegionId,
      npcSnaps,
      this.textures?.contactShadow ?? null,
    );
    this.scene.add(this.regionNpcs.group);
  }

  private rebuildRegionInteractables(): void {
    if (!this.scene) return;
    if (this.regionInteractables) {
      this.regionInteractables.dispose();
      this.regionInteractables = null;
    }
    if (this.activeArena !== 'sanctum') {
      this.rebuildRegionNpcs();
      return;
    }
    const region = this.worldManager.getCurrentRegion();
    const items = this.worldManager.getActiveInteractables(region.id);
    this.regionInteractables = createRegionInteractables(region, items, this.regionAccentMap);
    this.scene.add(this.regionInteractables.group);
    this.rebuildRegionNpcs();
  }

  selectDialogueChoice(choiceId: DialogueChoiceId): void {
    const ctx = this.getNarrativeContext();
    const res = this.narrative.selectDialogueChoice(
      choiceId,
      ctx,
      (payload) => this.progression.grantReward(payload),
      (regionId, key, value) => this.worldManager.setRegionFlag(regionId, key, value),
    );
    if (res.ok) {
      this.audio.playUiTick(560);
    } else if (res.reason) {
      this.audio.playUiTick(240);
    }
    this.emitSnapshot();
  }

  closeDialogue(): void {
    this.narrative.closeDialogue();
    this.emitSnapshot();
  }

  acceptQuest(questId: QuestId): void {
    const ctx = this.getNarrativeContext();
    const res = this.narrative.acceptQuest(questId, ctx);
    if (res.ok) {
      this.audio.playStartChime();
    } else {
      this.audio.playUiTick(240);
    }
    this.emitSnapshot();
  }

  claimQuestReward(questId: QuestId): void {
    const res = this.narrative.claimQuestReward(
      questId,
      (payload) => this.progression.grantReward(payload),
      this.progression.levels.getLevel(),
    );
    if (res.ok) {
      this.audio.playStartChime();
    } else {
      this.audio.playUiTick(240);
      this.pushWorldToast(res.reason ?? 'Unable to claim reward.', 'locked', 2.4);
    }
    this.emitSnapshot();
  }

  private applyRegionEnvironment(
    regionId: RegionId,
    snapPlayer = false,
    spawnOverride?: { x: number; y: number; z: number },
    yawOverride?: number,
  ): void {
    if (!this.scene || !this.textures) return;
    const region = this.worldManager.regions.get(regionId);
    if (!region) return;

    // Cleanly dispose any previous foundational region geometry before creating new
    if (this.regionWorld) {
      this.regionWorld.dispose();
      this.regionWorld = null;
    }

    const isSanctum = region.landmarkStyle === 'sanctum';
    if (isSanctum) {
      if (this.world) this.world.group.visible = true;
      if (this.trainingTargets) this.trainingTargets.group.visible = true;
      for (const d of this.trainingDummyTargets) {
        if (!this.magicCore.getTarget(d.id)) {
          this.magicCore.registerTarget(d);
        }
      }
    } else {
      if (this.world) this.world.group.visible = false;
      if (this.trainingTargets) this.trainingTargets.group.visible = false;
      for (const d of this.trainingDummyTargets) {
        this.magicCore.unregisterTarget(d.id);
      }
      this.enemySpawns.clearAll(this.magicCore);
      this.regionWorld = createRegionWorld(this.textures, region);
      this.scene.add(this.regionWorld.group);
    }

    // Apply region sky fog & lighting palette
    const { lighting } = region;
    this.scene.background = new THREE.Color(lighting.fogHex);
    this.scene.fog = new THREE.FogExp2(lighting.fogHex, lighting.fogDensity);
    if (this.keyLight) {
      this.keyLight.color.setHex(lighting.keyLightHex);
      this.keyLight.intensity = lighting.keyLightIntensity;
    }
    if (this.hemiLight) {
      this.hemiLight.color.setHex(lighting.hemiSkyHex);
      this.hemiLight.groundColor.setHex(lighting.hemiGroundHex);
      this.hemiLight.intensity = lighting.hemiIntensity;
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(lighting.rimLightHex);
      this.rimLight.intensity = lighting.rimLightIntensity;
    }

    this.activeColliders = region.colliders;
    this.activeMovementConfig = {
      ...DEFAULT_PLAYER_MOVEMENT_CONFIG,
      arenaRadius: region.arenaRadius,
    };
    this.magicCore.setColliders(region.colliders);
    this.cameraController?.setColliders(region.colliders);
    this.magicCore.projectiles.clear();
    this.magicCore.runtime.clear();
    this.rebuildRegionInteractables();

    if (snapPlayer) {
      const sp = spawnOverride ?? region.defaultSpawn;
      const yaw = yawOverride ?? region.defaultYaw;
      this.playerState.position.x = sp.x;
      this.playerState.position.y = sp.y;
      this.playerState.position.z = sp.z;
      this.playerState.velocity.x = 0;
      this.playerState.velocity.y = 0;
      this.playerState.velocity.z = 0;
      this.playerState.rotationY = yaw;
      this.playerTarget.position.x = sp.x;
      this.playerTarget.position.y = sp.y;
      this.playerTarget.position.z = sp.z;
      this.cameraController?.setDeadState(this.playerCombat.death.isDead());
      this.cameraController?.snapToPlayer(this.playerState.position, yaw);
    }

    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  travelToRegion(regionId: RegionId, connectionId?: string): boolean {
    if (this.state !== 'playing' && this.state !== 'paused') return false;
    this.syncWorldUnlockContext();
    const res = this.worldManager.transitionToRegion(regionId, connectionId);
    if (!res.ok) {
      this.audio.playUiTick(240);
      this.pushWorldToast(res.reason ?? 'Region is locked.', 'locked', 2.8);
      return false;
    }
    if (this.activeArena !== 'sanctum') {
      this.bossManager.clearActive(this.magicCore);
      if (this.bossArenaWorld) {
        this.bossArenaWorld.dispose();
        this.bossArenaWorld = null;
      }
      this.activeArena = 'sanctum';
    }
    if (res.alreadyInRegion) {
      this.emitSnapshot();
      return true;
    }
    this.worldTransitionTimer = 0.45;
    this.applyRegionEnvironment(res.toRegionId, true, res.spawn, res.yaw);
    const dest = this.worldManager.regions.get(res.toRegionId);
    this.audio.playStartChime();
    this.pushWorldToast(`Entered ${dest?.displayName ?? res.toRegionId}`, 'transition', 2.3);
    return true;
  }

  interactWithNearby(): boolean {
    if (
      this.state !== 'playing' ||
      this.forgeOpen ||
      this.narrative.dialogues.isOpen() ||
      this.playerCombat.death.isDead() ||
      this.activeArena !== 'sanctum'
    ) {
      return false;
    }
    const yaw = this.cameraController ? this.cameraController.getYaw() : 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const result = this.worldManager.interactNearest(this.playerState.position, fx, fz);
    if (!result) return false;

    if (!result.ok) {
      this.audio.playUiTick(240);
      this.pushWorldToast(result.message, 'locked', 2.8);
      return false;
    }
    if (result.transition && !result.transition.alreadyInRegion) {
      this.worldTransitionTimer = 0.45;
      this.applyRegionEnvironment(
        result.transition.toRegionId,
        true,
        result.transition.spawn,
        result.transition.yaw,
      );
      this.audio.playStartChime();
      this.pushWorldToast(result.message, 'transition', 2.3);
      return true;
    }
    if (result.discovery) {
      this.rebuildRegionInteractables();
      if (result.discovery.newlyDiscovered) {
        this.audio.playStartChime();
        const extraUnlock = result.discovery.newlyUnlockedRegions.length > 0
          ? ` · Unlocked ${result.discovery.newlyUnlockedRegions
              .map((id) => this.worldManager.regions.get(id)?.displayName ?? id)
              .join(', ')}`
          : '';
        this.pushWorldToast(`${result.message}${extraUnlock}`, 'discovery', 3.0);
      } else {
        this.audio.playUiTick(520);
        this.pushWorldToast(result.message, 'discovery', 1.8);
      }
      return true;
    }
    if (result.kind === 'npc') {
      this.rebuildRegionNpcs();
      this.emitSnapshot();
      return true;
    }
    return true;
  }

  // ---- Phase 8 Boss Arena & Encounter Controls ----

  startBossEncounter(bossId: BossId): void {
    if ((this.state !== 'playing' && this.state !== 'paused') || !this.scene || !this.textures) return;
    const cfg = BOSS_CONFIGS[bossId];
    const arena = cfg.arena;

    // Clear courtyard enemies, training dummies, and temporary region meshes while inside boss arena
    this.enemySpawns.clearAll(this.magicCore);
    for (const d of this.trainingDummyTargets) {
      this.magicCore.unregisterTarget(d.id);
    }
    this.magicCore.projectiles.clear();
    this.magicCore.runtime.clear();
    this.magicCore.cooldowns.clear();
    this.magicCore.mana.reset();

    if (this.regionWorld) {
      this.regionWorld.dispose();
      this.regionWorld = null;
    }
    if (this.regionInteractables) {
      this.regionInteractables.dispose();
      this.regionInteractables = null;
    }
    if (this.regionNpcs) {
      this.regionNpcs.dispose();
      this.regionNpcs = null;
    }
    this.narrative.closeDialogue();
    this.worldManager.clearNearbyInteractable();

    // Swap arena world geometry & dispose previous boss arena cleanly
    if (this.bossArenaWorld) {
      this.bossArenaWorld.dispose();
      this.bossArenaWorld = null;
    }
    this.bossArenaWorld = createBossArenaWorld(this.textures, arena);
    this.scene.add(this.bossArenaWorld.group);
    if (this.world) this.world.group.visible = false;
    if (this.trainingTargets) this.trainingTargets.group.visible = false;

    this.scene.background = new THREE.Color(arena.fogHex);
    this.scene.fog = new THREE.FogExp2(arena.fogHex, arena.fogDensity);

    this.activeArena = bossId;
    this.activeColliders = arena.colliders;
    this.activeMovementConfig = {
      ...DEFAULT_PLAYER_MOVEMENT_CONFIG,
      arenaRadius: arena.radius,
    };
    this.magicCore.setColliders(arena.colliders);
    this.cameraController?.setColliders(arena.colliders);

    // Ensure living/healthy player at arena spawn facing boss (-Z)
    this.playerCombat.respawnPlayer(
      () => {},
      undefined,
      { force: true },
    );
    resetPlayerState(this.playerState);
    this.playerState.position.x = arena.playerSpawn.x;
    this.playerState.position.y = arena.playerSpawn.y;
    this.playerState.position.z = arena.playerSpawn.z;
    this.playerState.rotationY = arena.playerYaw;
    this.playerTarget.statusEffects.length = 0;
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.cameraController?.setDeadState(false);
    this.cameraController?.snapToPlayer(this.playerState.position);

    this.bossManager.startEncounter(bossId, this.magicCore, true);
    this.hitFeedbackLabelText = cfg.name.toUpperCase();
    this.hitFeedbackLabelTimer = 1.9;
    this.audio.playStartChime();
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  resetBossEncounter(): void {
    if (this.activeArena === 'sanctum') return;
    this.startBossEncounter(this.activeArena);
  }

  exitBossArena(): void {
    this.bossManager.clearActive(this.magicCore);
    if (this.bossArenaWorld) {
      this.bossArenaWorld.dispose();
      this.bossArenaWorld = null;
    }
    this.activeArena = 'sanctum';
    const currentRegionId = this.worldManager.getCurrentRegionId();
    this.syncWorldUnlockContext();
    this.applyRegionEnvironment(currentRegionId, true);
    this.magicCore.resetTargets();
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.cameraController?.setDeadState(false);
    this.audio.playUiTick(460);
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  private handlePlayerDeath(): void {
    this.clearAllInputs();
    this.narrative.closeDialogue();
    this.magicCore.runtime.stopPersistentBeams('player');
    this.exitPointerLock();
    // Clear active harmful status effects so dead player never receives lingering ticks
    this.playerTarget.statusEffects.length = 0;
    this.playerCombat.syncToTargetEntity(this.playerTarget);
    this.cameraController?.setDeadState(true);
    this.audio.playDeath();
    this.damageFlashAlpha = 0.92;
    this.syncDebugAttributes();
    this.emitSnapshot();
  }

  private computeCastVectors(): void {
    this.playerBodyPosScratch.x = this.playerState.position.x;
    this.playerBodyPosScratch.y = this.playerState.position.y;
    this.playerBodyPosScratch.z = this.playerState.position.z;

    if (this.cameraController) {
      const selected = this.magicCore.getSelectedSpell();
      const targetedRange =
        selected?.delivery.type === 'targeted' ? selected.delivery.range : 12;
      const handOrigin = this.viewModel
        ? this.viewModel.getCastOriginWorld(this.cameraController.camera, this.handOriginScratch)
        : undefined;
      const aim = this.cameraController.computeAim(
        this.playerBodyPosScratch,
        this.magicCore.getTargets(),
        this.castOriginScratch,
        this.castDirScratch,
        this.castTargetPointScratch,
        targetedRange,
        handOrigin,
      );
      this.castHorizForwardX = aim.horizForwardX;
      this.castHorizForwardZ = aim.horizForwardZ;
      return;
    }

    const fx = Math.sin(this.playerState.rotationY);
    const fz = Math.cos(this.playerState.rotationY);
    this.castHorizForwardX = fx;
    this.castHorizForwardZ = fz;
    this.castDirScratch.x = fx;
    this.castDirScratch.y = 0;
    this.castDirScratch.z = fz;
    this.castOriginScratch.x = this.playerState.position.x + fx * 0.56;
    this.castOriginScratch.y = this.playerState.position.y + 1.5;
    this.castOriginScratch.z = this.playerState.position.z + fz * 0.56;
    this.castTargetPointScratch.x = this.playerState.position.x + fx * 6;
    this.castTargetPointScratch.y = 0.05;
    this.castTargetPointScratch.z = this.playerState.position.z + fz * 6;
  }

  setTouchMove(x: number, y: number): void {
    if (this.playerCombat.death.isDead()) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      return;
    }
    this.touchMoveX = x;
    this.touchMoveY = y;
  }

  setTouchSprint(active: boolean): void {
    this.touchSprint = this.playerCombat.death.isDead() ? false : active;
  }

  setTouchJump(held: boolean, justPressed = false): void {
    if (this.playerCombat.death.isDead()) {
      this.touchJumpHeld = false;
      return;
    }
    if (justPressed) {
      this.pendingJumpEdge = true;
      this.audio.unlock();
    }
    this.touchJumpHeld = held;
  }

  applyCameraLookDelta(deltaX: number, deltaY: number): void {
    if (this.state !== 'playing' || this.forgeOpen || this.playerCombat.death.isDead()) return;
    this.cameraController?.applyLookDelta(deltaX, deltaY);
  }

  setCameraSensitivity(value: number): void {
    this.cameraSensitivity = value;
    this.cameraController?.setSensitivity(value);
    this.emitSnapshot();
  }

  startPlay(): void {
    if (this.state !== 'title' && this.state !== 'paused') return;
    this.audio.unlock();
    this.clearAllInputs();
    if (this.state === 'title') {
      this.audio.playStartChime();
      this.cameraController?.snapToPlayer(this.playerState.position);
    } else {
      this.audio.playUiTick(580);
    }
    this.setState(transitionState(this.state, 'playing'));
  }

  pausePlay(): void {
    if (this.state !== 'playing') return;
    this.clearAllInputs();
    this.exitPointerLock();
    this.progression.flushPendingPersistence();
    this.worldManager.flushPendingPersistence();
    this.narrative.flushPendingPersistence();
    this.audio.playUiTick(390);
    this.setState(transitionState(this.state, 'paused'));
  }

  togglePause(): void {
    if (this.state === 'playing') this.pausePlay();
    else if (this.state === 'paused') this.startPlay();
  }

  returnToTitle(): void {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.clearAllInputs();
    this.narrative.closeDialogue();
    this.exitPointerLock();
    this.stopForgeTest();
    if (this.activeArena !== 'sanctum') {
      this.exitBossArena();
    }
    this.magicCore.projectiles.clear();
    this.magicCore.runtime.clear();
    this.audio.playUiTick(420);
    this.setState(transitionState(this.state, 'title'));
  }

  restartView(): void {
    this.clearAllInputs();
    resetPlayerState(this.playerState);
    this.cameraController?.snapToPlayer(this.playerState.position);
    this.syncDebugAttributes();
    this.audio.playUiTick(520);
    if (this.state === 'paused') {
      this.setState(transitionState(this.state, 'playing'));
    } else {
      this.emitSnapshot();
    }
  }

  setQuality(tier: QualityTier): void {
    this.quality = tier;
    this.applyQualitySettings();
    this.audio.playUiTick(480);
    this.emitSnapshot();
  }

  toggleMute(): void {
    this.audio.toggleMute();
    if (!this.audio.isMuted()) {
      this.audio.playUiTick(600);
    }
    this.emitSnapshot();
  }

  retryInit(): void {
    if (this.state !== 'error') return;
    this.errorMessage = null;
    this.setState('loading');
    this.teardownScene();
    this.init(false);
  }

  private clearAllInputs(): void {
    this.heldKeys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchJumpHeld = false;
    this.pendingJumpEdge = false;
    this.magicCore.cancelCast();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (
      this.state !== 'playing' ||
      this.forgeOpen ||
      this.narrative.dialogues.isOpen() ||
      this.playerCombat.death.isDead()
    ) {
      return;
    }
    const code = event.code;
    if (code === 'Space' && !event.repeat) {
      event.preventDefault();
      this.pendingJumpEdge = true;
      this.audio.unlock();
    }
    if ((code === 'KeyE' || code === 'KeyF') && !event.repeat) {
      event.preventDefault();
      this.setCastInput(true);
    }
    if (code === 'KeyG' && !event.repeat) {
      event.preventDefault();
      this.interactWithNearby();
    }
    if (code.startsWith('Digit') && !event.repeat) {
      const idx = Number(code.replace('Digit', '')) - 1;
      const spells = this.magicCore.listSpells();
      if (idx >= 0 && idx < spells.length) {
        this.selectSpell(spells[idx].id);
      }
    }
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }
    this.heldKeys.add(code);
  }

  private onKeyUp(event: KeyboardEvent): void {
    const code = event.code;
    if (code === 'KeyE' || code === 'KeyF') {
      this.setCastInput(false);
    }
    this.heldKeys.delete(code);
  }

  private setState(next: GameState): void {
    this.state = next;
    if (typeof document !== 'undefined') {
      document.body.dataset.state = next;
    }
    this.emitSnapshot();
  }

  private emitSnapshot(): void {
    this.events.emit('snapshot', this.getSnapshot());
  }

  private syncDebugAttributes(): void {
    if (typeof document === 'undefined') return;
    const body = document.body;
    if (this.lastReportedAnim !== this.playerState.animationState) {
      this.lastReportedAnim = this.playerState.animationState;
      body.dataset.playerAnim = this.lastReportedAnim;
    }
    if (this.lastReportedGrounded !== this.playerState.grounded) {
      this.lastReportedGrounded = this.playerState.grounded;
      body.dataset.playerGrounded = String(this.lastReportedGrounded);
    }
    const manaInt = Math.round(this.magicCore.mana.getCurrent());
    if (this.lastReportedMana !== manaInt) {
      this.lastReportedMana = manaInt;
      body.dataset.mana = String(manaInt);
    }
    body.dataset.playerLevel = String(this.progression.levels.getLevel());
    body.dataset.playerXp = String(this.progression.experience.getXp());
    body.dataset.attributePoints = String(this.progression.attributes.getAvailablePoints());
    body.dataset.skillPoints = String(this.progression.skills.getAvailablePoints());
    const sel = this.magicCore.getSelectedSpellId();
    if (this.lastReportedSelectedSpell !== sel) {
      this.lastReportedSelectedSpell = sel;
      body.dataset.selectedSpell = sel;
    }
    const centerDummy = this.magicCore.getTarget('dummy_center');
    const dummyHp = centerDummy ? Math.round(centerDummy.health) : 0;
    if (this.lastReportedDummyHp !== dummyHp) {
      this.lastReportedDummyHp = dummyHp;
      body.dataset.dummyCenterHp = String(dummyHp);
    }
    const camYaw = this.cameraController ? this.cameraController.getYaw().toFixed(2) : '0.00';
    if (this.lastReportedCamYaw !== camYaw) {
      this.lastReportedCamYaw = camYaw;
      body.dataset.cameraYaw = camYaw;
    }
    const camPitch = this.cameraController ? this.cameraController.getPitch().toFixed(2) : '0.00';
    if (this.lastReportedCamPitch !== camPitch) {
      this.lastReportedCamPitch = camPitch;
      body.dataset.cameraPitch = camPitch;
    }
    const spellsCount = this.magicCore.listSpells().length;
    if (this.lastReportedSpellsCount !== spellsCount) {
      this.lastReportedSpellsCount = spellsCount;
      body.dataset.spellsCount = String(spellsCount);
    }
    const pHp = Math.round(this.playerCombat.health.getCurrent());
    if (this.lastReportedPlayerHp !== pHp) {
      this.lastReportedPlayerHp = pHp;
      body.dataset.playerHp = String(pHp);
    }
    const pShield = Math.round(this.playerCombat.shields.getTotal());
    if (this.lastReportedPlayerShield !== pShield) {
      this.lastReportedPlayerShield = pShield;
      body.dataset.playerShield = String(pShield);
    }
    const pDead = this.playerCombat.death.isDead();
    if (this.lastReportedPlayerDead !== pDead) {
      this.lastReportedPlayerDead = pDead;
      body.dataset.playerDead = String(pDead);
    }
    const pArmor = Math.round(this.playerCombat.defense.getArmor());
    if (this.lastReportedPlayerArmor !== pArmor) {
      this.lastReportedPlayerArmor = pArmor;
      body.dataset.playerArmor = String(pArmor);
    }
    const eCount = this.enemySpawns.registry.aliveCount();
    if (this.lastReportedEnemyCount !== eCount) {
      this.lastReportedEnemyCount = eCount;
      body.dataset.enemyCount = String(eCount);
    }
    const eScore = this.enemySpawns.loot.getTotalScore();
    if (this.lastReportedEnemyScore !== eScore) {
      this.lastReportedEnemyScore = eScore;
      body.dataset.enemyScore = String(eScore);
    }
    const eDefeated = this.enemySpawns.loot.getDefeatedCount();
    if (this.lastReportedEnemiesDefeated !== eDefeated) {
      this.lastReportedEnemiesDefeated = eDefeated;
      body.dataset.enemiesDefeated = String(eDefeated);
    }
    const bossSnap = this.bossManager.getHudSnapshot();
    const bossKey = `${this.activeArena}|${bossSnap.active}|${bossSnap.bossId ?? ''}|${bossSnap.phase}|${Math.round(bossSnap.health)}|${bossSnap.defeatedCount}|${bossSnap.totalBossScore}`;
    if (this.lastReportedBossKey !== bossKey) {
      this.lastReportedBossKey = bossKey;
      body.dataset.activeArena = this.activeArena;
      body.dataset.bossActive = String(bossSnap.active);
      body.dataset.bossId = bossSnap.bossId ?? '';
      body.dataset.bossPhase = String(bossSnap.phase);
      body.dataset.bossHp = String(Math.round(bossSnap.health));
      body.dataset.bossScore = String(bossSnap.totalBossScore);
      body.dataset.bossDefeated = String(bossSnap.defeatedCount);
    }
    const regionKey = `${this.worldManager.getCurrentRegionId()}|${this.worldManager.exploration.getDiscoveredIds().length}|${this.worldManager.regions.getVisitedIds().length}|${this.worldManager.regions.getUnlockedIds().length}`;
    if (this.lastReportedRegionKey !== regionKey) {
      this.lastReportedRegionKey = regionKey;
      body.dataset.currentRegion = this.worldManager.getCurrentRegionId();
      body.dataset.discoveredPoints = String(this.worldManager.exploration.getDiscoveredIds().length);
      body.dataset.visitedRegions = String(this.worldManager.regions.getVisitedIds().length);
    }
    body.dataset.pointerLocked = String(this.pointerLocked);
  }

  private composeInputFrame(): void {
    const kLeft = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const kRight = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const kForward = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
    const kBackward = this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown');
    const keyMove = normalizeDigitalMove(kLeft, kRight, kForward, kBackward);

    const hasTouchMove = Math.abs(this.touchMoveX) > 0.001 || Math.abs(this.touchMoveY) > 0.001;
    this.inputFrame.moveX = hasTouchMove ? this.touchMoveX : keyMove.x;
    this.inputFrame.moveY = hasTouchMove ? this.touchMoveY : keyMove.y;
    this.inputFrame.sprint =
      this.touchSprint || this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
    this.inputFrame.jumpHeld = this.touchJumpHeld || this.heldKeys.has('Space');
    this.inputFrame.jumpJustPressed = this.pendingJumpEdge;
    this.pendingJumpEdge = false;
  }

  private init(autostart: boolean): void {
    this.setState('loading');
    resetPlayerState(this.playerState);

    const capabilities = probeWebGLCapabilities();
    this.isSoftwareGl = capabilities.isSoftwareGl;
    this.quality = resolveInitialQualityTier(this.isSoftwareGl);

    if (!capabilities.supported) {
      this.errorMessage =
        'WebGL is unavailable in this browser. Enable hardware acceleration or try a modern mobile browser such as Chrome for Android.';
      this.setState('error');
      return;
    }

    try {
      const rect = this.container.getBoundingClientRect();
      this.viewportWidth = Math.max(1, Math.floor(rect.width || window.innerWidth));
      this.viewportHeight = Math.max(1, Math.floor(rect.height || window.innerHeight));

      const preset = QUALITY_PRESETS[this.quality];
      const renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl && preset.antialiasPreferred,
        powerPreference: 'high-performance',
        alpha: false,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.autoClear = false;

      renderer.domElement.setAttribute('data-testid', 'game-canvas');
      renderer.domElement.setAttribute('aria-label', 'Arcane Foundry 3D world canvas');
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound, false);
      renderer.domElement.addEventListener(
        'webglcontextrestored',
        this.handleContextRestoredBound,
        false,
      );

      this.container.innerHTML = '';
      this.container.appendChild(renderer.domElement);
      this.renderer = renderer;

      // Scene & horizon-matched fog
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(DEFAULT_ENGINE_CONFIG.fogColorHex);
      scene.fog = new THREE.FogExp2(
        DEFAULT_ENGINE_CONFIG.fogColorHex,
        DEFAULT_ENGINE_CONFIG.fogDensity,
      );
      this.scene = scene;

      // Procedural studio PBR reflections via RoomEnvironment
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      this.envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = this.envRenderTarget.texture;
      scene.environmentIntensity = 0.72;
      roomEnv.dispose();
      pmremGenerator.dispose();

      // Balanced warm/cool lighting rig (1 shadow caster max)
      const hemiLight = new THREE.HemisphereLight(0xaecff2, 0x5c5344, 0.62);
      hemiLight.position.set(0, 32, 0);
      scene.add(hemiLight);
      this.hemiLight = hemiLight;

      const keyLight = new THREE.DirectionalLight(0xffe6c2, 1.95);
      keyLight.position.set(-10, 18, 9);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 48;
      const d = 16;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);
      this.keyLight = keyLight;

      const rimLight = new THREE.DirectionalLight(0x88b8e0, 0.58);
      rimLight.position.set(9, 7, -14);
      scene.add(rimLight);
      this.rimLight = rimLight;

      // Procedural textures, Sanctum Courtyard world, Player mage avatar, and arcane motes
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      this.textures = createProceduralTextures(maxAniso);

      this.world = createSanctumWorld(this.textures);
      scene.add(this.world.group);

      this.player = createPlayerAvatar(this.textures.contactShadow);
      scene.add(this.player.root);

      this.motes = createArcaneMotes(96);
      scene.add(this.motes.mesh);

      // Initialize Magic Core targets (player self-target + 3 training construct dummies)
      this.playerTarget = createPlayerCombatTarget(100);
      this.playerCombat.syncToTargetEntity(this.playerTarget);
      this.magicCore.registerTarget(this.playerTarget);
      this.magicCore.setPlayerCombatAdapter({
        onDamage: (amount, element, sourceId, isPeriodic) => {
          const outcome = this.playerCombat.applyDamage({
            rawAmount: amount,
            element,
            category: isPeriodic ? 'dot' : 'direct',
            sourceId,
            sourceLabel: isPeriodic ? `${element} burn` : `${element} spell`,
          });
          return outcome.healthLost + outcome.shieldAbsorbed;
        },
        onHeal: (amount, _element, sourceId) => {
          return this.playerCombat.applyHeal(amount, sourceId);
        },
        onShield: (amount, element, durationSeconds, sourceId) => {
          this.playerCombat.grantShield({
            amount,
            durationSeconds,
            sourceId,
            element,
            label: `${element} ward`,
          });
        },
        syncTarget: (target) => {
          this.playerCombat.syncToTargetEntity(target);
        },
      });
      const dummies = createInitialTrainingTargets();
      this.trainingDummyTargets = dummies;
      for (const d of dummies) {
        this.magicCore.registerTarget(d);
      }

      // Route non-player spell hits & status applications to active BossEntity or EnemyEntity instances
      this.magicCore.setTargetDamageAdapter({
        onDamage: (targetId, amount, element, sourceId, isPeriodic, category, spellId, executionId) => {
          const boss = this.bossManager.registry.getByTargetId(targetId);
          if (boss) {
            const bRes = boss.applyDamage({
              rawAmount: amount,
              element,
              category,
              sourceId,
              spellId,
              executionId,
              isPeriodic,
            });
            if (bRes.brokeShield) {
              this.audio.playShieldBreak();
              this.hitFeedbackLabelText = 'BOSS SHIELD BROKEN';
              this.hitFeedbackLabelTimer = 1.45;
            } else if (bRes.triggeredStagger) {
              this.hitFeedbackLabelText = 'BOSS STAGGERED';
              this.hitFeedbackLabelTimer = 1.35;
              this.audio.playShieldBreak();
            }
            return { handled: true, finalAmount: bRes.finalAmount };
          }
          const enemy = this.enemySpawns.registry.get(targetId);
          if (!enemy) {
            return { handled: false, finalAmount: 0 };
          }
          const res = enemy.applyDamage(
            {
              rawAmount: amount,
              element,
              category,
              sourceId,
              spellId,
              executionId,
              isPeriodic,
            },
            this.playerState.position,
          );
          if (res.brokeShield) {
            this.audio.playShieldBreak();
          }
          return { handled: true, finalAmount: res.finalAmount };
        },
        onStatusApplied: (targetId, statusType, element) => {
          const boss = this.bossManager.registry.getByTargetId(targetId);
          if (boss) {
            boss.onStatusApplied(statusType, element);
            return;
          }
          const enemy = this.enemySpawns.registry.get(targetId);
          if (!enemy) return;
          enemy.onStatusApplied(statusType, element);
        },
      });

      this.trainingTargets = createTrainingTargetsVisuals(
        this.textures.contactShadow,
        dummies,
      );
      scene.add(this.trainingTargets.group);

      this.enemyVisuals = createEnemyVisuals(this.textures.contactShadow);
      scene.add(this.enemyVisuals.group);

      this.bossVisuals = createBossVisuals(this.textures.contactShadow);
      scene.add(this.bossVisuals.group);

      this.magicVfx = createMagicVFX();
      scene.add(this.magicVfx.group);

      this.unsubProgressionEvents?.();
      this.unsubProgressionEvents = this.progression.onEvent((ev) => {
        if (ev.type === 'unlock_granted') {
          this.registerUnlockedSpellsIntoRegistry();
        } else if (ev.type === 'level_up') {
          this.narrative.syncPlayerLevel(ev.newLevel);
          this.applyProgressionDerivedStats(true);
          this.syncWorldUnlockContext();
          this.rebuildRegionInteractables();
          this.hitFeedbackLabelText = `LEVEL ${ev.newLevel}!`;
          this.hitFeedbackLabelTimer = 2.0;
          this.audio.playStartChime();
        } else if (ev.type === 'elemental_mastery_up') {
          this.applyProgressionDerivedStats(true);
          this.syncWorldUnlockContext();
          this.rebuildRegionInteractables();
        }
      });

      const contentCheck = this.narrative.validateContent(this.worldManager.regions);
      if (!contentCheck.ok) {
        console.warn('[NarrativeManager] Content validation issues:', contentCheck.errors);
      }
      this.narrative.syncPlayerLevel(this.progression.levels.getLevel());
      this.worldManager.setExternalInteractablesProvider((regionId) =>
        this.narrative.getNpcInteractables(regionId, this.getNarrativeContext()),
      );
      this.worldManager.interactions.registerHandler('npc', (target) => {
        const res = this.narrative.interactWithNpc(target.id, this.getNarrativeContext());
        if (!res.ok) {
          return {
            ok: false,
            kind: 'npc',
            interactableId: target.id,
            message: res.reason ?? 'Unable to speak right now.',
            reason: res.reason,
          };
        }
        this.clearAllInputs();
        this.exitPointerLock();
        return {
          ok: true,
          kind: 'npc',
          interactableId: target.id,
          message: `Speaking with ${res.displayName ?? target.label}`,
        };
      });

      this.unsubNarrativeEvents?.();
      this.unsubNarrativeEvents = this.narrative.onEvent((ev) => {
        if (ev.type === 'dialogue_opened' || ev.type === 'dialogue_closed') {
          this.rebuildRegionNpcs();
          this.emitSnapshot();
        } else if (ev.type === 'quest_accepted') {
          this.rebuildRegionNpcs();
          this.pushWorldToast(`Quest Accepted: ${ev.title}`, 'transition', 2.4);
        } else if (ev.type === 'quest_objective_updated') {
          this.pushWorldToast(
            `${ev.label} (${ev.current}/${ev.required})`,
            'discovery',
            2.1,
          );
        } else if (ev.type === 'quest_completed') {
          this.rebuildRegionNpcs();
          this.audio.playStartChime();
          this.pushWorldToast(`Quest Complete: ${ev.title} — Claim Reward`, 'unlock', 3.4);
        } else if (ev.type === 'quest_reward_claimed') {
          this.applyProgressionDerivedStats(true);
          this.syncWorldUnlockContext();
          this.rebuildRegionInteractables();
          this.pushWorldToast(
            ev.duplicate ? `${ev.title} already claimed.` : `Reward Claimed: ${ev.rewardLabel}`,
            'unlock',
            3.2,
          );
        } else if (ev.type === 'quest_unlocked') {
          this.rebuildRegionNpcs();
          this.emitSnapshot();
        }
      });

      this.unsubWorldEvents?.();
      this.unsubWorldEvents = this.worldManager.onEvent((ev) => {
        if (ev.type === 'point_discovered') {
          this.narrative.handleDiscovery(ev.pointId);
        } else if (ev.type === 'world_interacted') {
          this.narrative.handleWorldInteraction(ev.interactableId);
        } else if (ev.type === 'region_changed') {
          this.narrative.handleRegionChanged();
        } else if (ev.type === 'region_unlocked') {
          this.rebuildRegionInteractables();
          this.pushWorldToast(`Region Unlocked: ${ev.name}`, 'unlock', 3.0);
        }
      });

      this.unsubEnemyEvents?.();
      this.unsubEnemyEvents = this.enemySpawns.onEvent((ev) => {
        if (ev.type === 'reward_granted' && ev.reward) {
          this.progression.processEnemyDefeat(ev.reward);
        } else if (ev.type === 'enemy_defeated') {
          if (ev.archetypeId) {
            this.narrative.handleEnemyDefeated(ev.archetypeId);
          }
          this.hitFeedbackLabelText = 'ENEMY DEFEATED';
          this.hitFeedbackLabelTimer = 1.15;
          this.audio.playUiTick(740);
          this.syncDebugAttributes();
          this.emitSnapshot();
        } else if (ev.type === 'encounter_cleared') {
          this.encounterClearRunCounter += 1;
          this.progression.processEncounterComplete(
            (ev.encounterName || 'sanctum_skirmish').toLowerCase().replace(/\s+/g, '_'),
            ev.encounterName || 'Sanctum Skirmish',
            this.encounterClearRunCounter,
          );
          this.hitFeedbackLabelText = 'ENCOUNTER CLEARED';
          this.hitFeedbackLabelTimer = 2.1;
          this.audio.playStartChime();
          this.syncDebugAttributes();
          this.emitSnapshot();
        } else if (ev.type === 'enemy_attack_started') {
          this.audio.playUiTick(290);
        }
      });

      this.unsubBossEvents?.();
      this.unsubBossEvents = this.bossManager.onEvent((ev) => {
        if (ev.type === 'reward_granted' && ev.reward) {
          this.progression.processBossDefeat(ev.reward);
          this.registerUnlockedSpellsIntoRegistry();
          this.syncWorldUnlockContext();
          this.rebuildRegionInteractables();
          this.emitSnapshot();
        } else if (ev.type === 'boss_phase_transition_started') {
          this.hitFeedbackLabelText = `PHASE ${ev.phase}: ${(ev.label ?? '').toUpperCase()}`;
          this.hitFeedbackLabelTimer = 1.8;
          this.audio.playShieldBreak();
          this.emitSnapshot();
        } else if (ev.type === 'boss_enraged') {
          this.hitFeedbackLabelText = 'BOSS ENRAGED!';
          this.hitFeedbackLabelTimer = 1.9;
          this.audio.playDamage(0.85, false);
          this.emitSnapshot();
        } else if (ev.type === 'boss_core_exposed') {
          this.hitFeedbackLabelText = 'CORE EXPOSED!';
          this.hitFeedbackLabelTimer = 1.5;
          this.audio.playUiTick(780);
          this.emitSnapshot();
        } else if (ev.type === 'boss_shield_activated') {
          this.audio.playUiTick(420);
          this.emitSnapshot();
        } else if (ev.type === 'boss_defeated' || ev.type === 'encounter_victory') {
          if (ev.type === 'boss_defeated' && ev.bossId) {
            this.narrative.handleBossDefeated(ev.bossId);
          }
          this.hitFeedbackLabelText = 'BOSS VANQUISHED!';
          this.hitFeedbackLabelTimer = 2.6;
          this.audio.playStartChime();
          this.syncDebugAttributes();
          this.emitSnapshot();
        } else if (ev.type === 'boss_attack_started') {
          this.audio.playUiTick(260);
        }
      });

      this.unsubCombatEvents?.();
      this.unsubCombatEvents = this.playerCombat.onEvent((ev) => {
        if (ev.type === 'damage_taken') {
          const intensity = Math.min(1, Math.max(0.22, ev.mitigatedAmount / 40));
          const hadOnlyShield = ev.shieldAbsorbed > 0 && ev.healthLost === 0;
          if (ev.healthLost > 0) {
            this.damageFlashAlpha = Math.max(this.damageFlashAlpha, 0.35 + intensity * 0.55);
          }
          if (ev.shieldAbsorbed > 0) {
            this.shieldFlashAlpha = Math.max(this.shieldFlashAlpha, hadOnlyShield ? 0.65 : 0.4);
          }
          let lateralSign = 1;
          if (ev.origin && this.cameraController) {
            const dx = ev.origin.x - this.playerState.position.x;
            const dz = ev.origin.z - this.playerState.position.z;
            if (Math.hypot(dx, dz) > 0.01) {
              const yaw = this.cameraController.getYaw();
              // Camera forward = (-sin(yaw), -cos(yaw)); right = (cos(yaw), -sin(yaw))
              const fwdDot = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
              const rightDot = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
              const relAngle = Math.atan2(rightDot, fwdDot); // 0 = front, +PI/2 = right, PI = rear
              this.directionArcAngleDeg = (relAngle * 180) / Math.PI;
              this.directionArcAlpha = 1;
              lateralSign = rightDot >= 0 ? 1 : -1;
            }
          }
          if (ev.wasResisted) {
            this.hitFeedbackLabelText = `RESISTED -${ev.mitigatedAmount}`;
            this.hitFeedbackLabelTimer = 1.05;
          } else if (ev.wasVulnerable) {
            this.hitFeedbackLabelText = `VULNERABLE -${ev.mitigatedAmount}`;
            this.hitFeedbackLabelTimer = 1.15;
          } else if (hadOnlyShield) {
            this.hitFeedbackLabelText = `ABSORBED ${ev.shieldAbsorbed}`;
            this.hitFeedbackLabelTimer = 0.95;
          }
          this.cameraController?.triggerDamageImpact(ev.healthLost > 0 ? intensity : intensity * 0.45, lateralSign);
          this.audio.playDamage(intensity, hadOnlyShield);
        } else if (ev.type === 'shield_absorbed') {
          if (ev.absorbedBreakdown && ev.absorbedBreakdown.length > 0) {
            for (let i = 0; i < ev.absorbedBreakdown.length; i++) {
              const part = ev.absorbedBreakdown[i];
              if (part.element !== 'physical' && part.amount > 0) {
                this.progression.recordShieldAbsorb(part.element, part.amount);
              }
            }
          }
        } else if (ev.type === 'shield_broken') {
          this.shieldFlashAlpha = 0.95;
          this.hitFeedbackLabelText = 'SHIELD BROKEN';
          this.hitFeedbackLabelTimer = 1.2;
          this.audio.playShieldBreak();
        } else if (ev.type === 'healed' && ev.sourceId !== 'regen') {
          this.healFlashAlpha = Math.max(this.healFlashAlpha, 0.55);
          this.hitFeedbackLabelText = `+${ev.healedAmount} HP`;
          this.hitFeedbackLabelTimer = 0.95;
          this.audio.playHeal();
        } else if (ev.type === 'player_died') {
          this.handlePlayerDeath();
        } else if (ev.type === 'defense_updated') {
          this.emitSnapshot();
        }
      });

      this.unsubMagicEvents?.();
      this.unsubMagicEvents = this.magicCore.onEvent((ev) => {
        if (ev.kind === 'cast') {
          this.magicAudio.playCast(ev.spell.element, ev.powerMultiplier);
          this.magicVfx?.spawnBurst(ev.spell.element, ev.origin, 8, 2.8);
          this.progression.recordSpellCast(ev.spell);
        } else if (ev.kind === 'damage') {
          const spell = ev.data.spellId ? this.magicCore.registry.get(ev.data.spellId) : undefined;
          const target = this.magicCore.getTarget(ev.data.targetId);
          if (spell && ev.data.finalAmount > 0) {
            if (ev.data.isHealing) {
              this.progression.recordEffectiveHeal(spell, ev.data.finalAmount);
            } else if (ev.data.targetId !== 'player' && target?.kind !== 'dummy') {
              this.progression.recordSpellHit(spell, ev.data.finalAmount);
            }
          }
        } else if (ev.kind === 'status_applied') {
          const spell = ev.spellId ? this.magicCore.registry.get(ev.spellId) : undefined;
          const target = this.magicCore.getTarget(ev.targetId);
          if (ev.type === 'shield' && spell && ev.amount) {
            this.progression.recordShieldGrant(spell, ev.amount);
          } else if (ev.targetId !== 'player' && target?.kind !== 'dummy') {
            this.progression.recordStatusApplied(spell, ev.element);
          }
        } else if (ev.kind === 'impact') {
          this.magicAudio.playImpact(ev.element, ev.isExplosion);
          this.magicVfx?.spawnBurst(ev.element, ev.position, ev.isExplosion ? 24 : 10, ev.isExplosion ? 6.2 : 3.4);
        } else if (ev.kind === 'cast_denied') {
          this.magicAudio.playDenied();
        }
      });

      // First-person eye-level camera & dedicated depth-cleared view model
      const aspect = this.viewportWidth / this.viewportHeight;
      this.cameraController = new CameraController(aspect);
      this.cameraController.setSensitivity(this.cameraSensitivity);
      this.viewModel = createFirstPersonViewModel(aspect);
      this.viewModel.resize(
        this.viewportWidth,
        this.viewportHeight,
        this.cameraController.camera.fov,
      );
      if (autostart) {
        this.cameraController.snapToPlayer(this.playerState.position);
      }

      this.applyQualitySettings();
      this.syncViewportSize();

      if (!this.isSoftwareGl) {
        renderer.compile(scene, this.cameraController.camera);
        renderer.compile(this.viewModel.scene, this.viewModel.camera);
      }

      // Listen for viewport resize, Android orientation changes, pointer lock, and keyboard inputs
      window.addEventListener('resize', this.handleResizeBound);
      window.addEventListener('orientationchange', this.handleResizeBound);
      window.addEventListener('pagehide', this.handlePageHideBound);
      window.addEventListener('beforeunload', this.handlePageHideBound);
      window.addEventListener('blur', this.handleBlurBound);
      window.addEventListener('keydown', this.handleKeyDownBound);
      window.addEventListener('keyup', this.handleKeyUpBound);
      document.addEventListener('visibilitychange', this.handleVisibilityBound);
      document.addEventListener('pointerlockchange', this.handlePointerLockChangeBound);
      document.addEventListener('mousemove', this.handlePointerLockMouseMoveBound);
      document.addEventListener('mousedown', this.handlePointerLockMouseDownBound);
      document.addEventListener('mouseup', this.handlePointerLockMouseUpBound);

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.syncViewportSize());
        this.resizeObserver.observe(this.container);
      }

      // Apply hydrated exploration region environment & interactables (preserves saved region on reload)
      this.applyRegionEnvironment(this.worldManager.getCurrentRegionId(), autostart);

      // Draw first frame immediately before revealing title/playing screen
      this.world.update(0);
      this.regionWorld?.update(0);
      this.regionInteractables?.update(0, null);
      this.player.root.visible = !autostart;
      this.player.update(0, this.playerState, FIXED_TIMESTEP_SECONDS);
      this.motes.update(0);
      this.syncDebugAttributes();
      renderer.clear();
      renderer.render(scene, this.cameraController.camera);
      if (autostart) {
        renderer.clearDepth();
        renderer.render(this.viewModel.scene, this.viewModel.camera);
      }

      this.lastTimestampMs = performance.now();
      this.physicsAccumulator = 0;
      this.setState(autostart ? 'playing' : 'title');
      this.scheduleNextFrame();
    } catch (err) {
      this.teardownScene();
      const message =
        err instanceof Error ? err.message : 'Unexpected error initializing the 3D scene.';
      this.errorMessage = message;
      this.setState('error');
    }
  }

  private applyQualitySettings(): void {
    const renderer = this.renderer;
    const keyLight = this.keyLight;
    if (!renderer || !keyLight) return;

    const preset = QUALITY_PRESETS[this.quality];
    this.effectiveDpr = computeEffectivePixelRatio(
      window.devicePixelRatio || 1,
      preset.maxPixelRatio,
      preset.resolutionScale,
      this.isSoftwareGl,
    );
    renderer.setPixelRatio(this.effectiveDpr);

    const shadowsActive = !this.isSoftwareGl && preset.shadowsEnabled;
    renderer.shadowMap.enabled = shadowsActive;
    keyLight.castShadow = shadowsActive;
    if (
      keyLight.shadow.mapSize.width !== preset.shadowMapSize ||
      keyLight.shadow.mapSize.height !== preset.shadowMapSize
    ) {
      keyLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
    }

    this.motes?.setActiveCount(preset.moteCount);
    this.enemySpawns.setMaxActiveEnemies(ENEMY_QUALITY_LIMITS[this.quality]);
    renderer.setSize(this.viewportWidth, this.viewportHeight, false);
  }

  private syncViewportSize(): void {
    if (!this.renderer || !this.cameraController) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || window.innerWidth));
    const height = Math.max(1, Math.floor(rect.height || window.innerHeight));

    if (width === this.viewportWidth && height === this.viewportHeight) {
      return;
    }
    this.viewportWidth = width;
    this.viewportHeight = height;

    const preset = QUALITY_PRESETS[this.quality];
    this.effectiveDpr = computeEffectivePixelRatio(
      window.devicePixelRatio || 1,
      preset.maxPixelRatio,
      preset.resolutionScale,
      this.isSoftwareGl,
    );
    this.renderer.setPixelRatio(this.effectiveDpr);
    this.renderer.setSize(width, height, false);
    this.cameraController.resize(width, height);
    this.viewModel?.resize(width, height, this.cameraController.camera.fov);
    this.emitSnapshot();
  }

  private readonly tick = (): void => {
    if (this.disposed || this.contextLost) return;
    const renderer = this.renderer;
    const scene = this.scene;
    const cameraController = this.cameraController;
    if (!renderer || !scene || !cameraController) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = now;
    const dt = clampFrameDelta(rawDt);

    if (this.state !== 'paused') {
      this.elapsedSeconds += dt;
      if (this.activeArena === 'sanctum') {
        if (this.regionWorld) {
          this.regionWorld.update(this.elapsedSeconds);
        } else {
          this.world?.update(this.elapsedSeconds);
        }
        this.regionInteractables?.update(
          this.elapsedSeconds,
          this.worldManager.getNearbyInteractable()?.id ?? null,
        );
        this.regionNpcs?.update(
          this.elapsedSeconds,
          this.worldManager.getNearbyInteractable()?.id ?? null,
        );
      } else {
        this.bossArenaWorld?.update(this.elapsedSeconds);
      }
      this.motes?.update(this.elapsedSeconds);

      if (this.state === 'playing') {
        this.physicsAccumulator += dt;
        let substeps = 0;
        while (
          this.physicsAccumulator >= FIXED_TIMESTEP_SECONDS &&
          substeps < MAX_SUBSTEPS_PER_FRAME
        ) {
          this.playerCombat.update(FIXED_TIMESTEP_SECONDS);
          this.playerCombat.syncToTargetEntity(this.playerTarget);

          if (!this.playerCombat.death.isDead()) {
            this.composeInputFrame();
            const speedMult = getTargetSpeedMultiplier(this.playerTarget) * this.progressionMoveSpeedMult;
            stepPlayerSimulation(
              this.playerState,
              this.inputFrame,
              cameraController.getYaw(),
              FIXED_TIMESTEP_SECONDS,
              this.activeColliders,
              this.activeMovementConfig,
              this.stepEvents,
              speedMult,
            );
            if (this.stepEvents.jumped) {
              this.audio.playJump();
            } else if (this.stepEvents.landed) {
              this.audio.playLand(this.stepEvents.landingSpeed);
              cameraController.triggerLandingImpact(this.stepEvents.landingSpeed);
            } else if (this.stepEvents.footstep) {
              this.audio.playFootstep(this.playerState.isSprinting);
            }

            // Synchronize multiplayer-ready player world yaw with first-person camera yaw
            this.playerState.rotationY = Math.atan2(
              -Math.sin(cameraController.getYaw()),
              -Math.cos(cameraController.getYaw()),
            );
          }

          // Synchronize player combat target and step Magic Core inside fixed timestep
          this.playerTarget.position.x = this.playerState.position.x;
          this.playerTarget.position.y = this.playerState.position.y;
          this.playerTarget.position.z = this.playerState.position.z;
          this.computeCastVectors();
          this.magicCore.update(
            FIXED_TIMESTEP_SECONDS,
            this.castOriginScratch,
            this.castDirScratch,
            this.playerBodyPosScratch,
          );
          this.playerCombat.syncToTargetEntity(this.playerTarget);

          // Step Phase 7 enemies (courtyard) or Phase 8 Boss AI (boss arena)
          this.enemyPlayerViewScratch.position.x = this.playerState.position.x;
          this.enemyPlayerViewScratch.position.y = this.playerState.position.y;
          this.enemyPlayerViewScratch.position.z = this.playerState.position.z;
          this.enemyPlayerViewScratch.velocity.x = this.playerState.velocity.x;
          this.enemyPlayerViewScratch.velocity.y = this.playerState.velocity.y;
          this.enemyPlayerViewScratch.velocity.z = this.playerState.velocity.z;
          this.enemyPlayerViewScratch.alive = !this.playerCombat.death.isDead() && this.playerCombat.health.isAlive();
          if (this.activeArena === 'sanctum') {
            this.enemySpawns.update(
              FIXED_TIMESTEP_SECONDS,
              this.enemyPlayerViewScratch,
              this.playerCombat,
              this.playerTarget,
              this.activeColliders,
              this.magicCore,
            );
          } else {
            this.bossManager.update(
              FIXED_TIMESTEP_SECONDS,
              this.enemyPlayerViewScratch,
              this.playerCombat,
              this.playerTarget,
              this.activeColliders,
            );
          }

          this.physicsAccumulator -= FIXED_TIMESTEP_SECONDS;
          substeps++;
        }
        // Decay transient combat feedback alphas cleanly
        this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 2.1);
        this.shieldFlashAlpha = Math.max(0, this.shieldFlashAlpha - dt * 2.4);
        this.healFlashAlpha = Math.max(0, this.healFlashAlpha - dt * 1.9);
        this.directionArcAlpha = Math.max(0, this.directionArcAlpha - dt * 1.35);
        this.hitFeedbackLabelTimer = Math.max(0, this.hitFeedbackLabelTimer - dt);

        // Update proximity interactables & brief toast/transition state without 60Hz React churn
        let worldUiDirty = false;
        if (
          this.activeArena === 'sanctum' &&
          !this.playerCombat.death.isDead() &&
          !this.narrative.dialogues.isOpen()
        ) {
          const yaw = cameraController.getYaw();
          if (this.worldManager.updateNearbyInteractable(this.playerState.position, -Math.sin(yaw), -Math.cos(yaw))) {
            worldUiDirty = true;
          }
        }
        if (this.worldToastTimer > 0) {
          this.worldToastTimer = Math.max(0, this.worldToastTimer - dt);
          if (this.worldToastTimer === 0) {
            this.worldToast = null;
            worldUiDirty = true;
          }
        }
        if (this.worldTransitionTimer > 0) {
          this.worldTransitionTimer = Math.max(0, this.worldTransitionTimer - dt);
          if (this.worldTransitionTimer === 0) {
            worldUiDirty = true;
          }
        }
        if (worldUiDirty) {
          this.emitSnapshot();
        }

        // Throttled ~4Hz inspector refresh while enemies exist (zero 60Hz React churn)
        if (this.enemySpawns.registry.count() > 0 || this.enemySpawns.isEncounterActive()) {
          this.enemySnapshotTimer += dt;
          if (this.enemySnapshotTimer >= 0.25) {
            this.enemySnapshotTimer = 0;
            this.emitSnapshot();
          }
        }
        // Throttled ~8Hz refresh for active Boss HUD
        if (this.bossManager.getActiveBoss()) {
          this.bossSnapshotTimer += dt;
          if (this.bossSnapshotTimer >= 0.125) {
            this.bossSnapshotTimer = 0;
            this.emitSnapshot();
          }
        }

        // Prevent runaway backlog after long stalls
        if (this.physicsAccumulator > FIXED_TIMESTEP_SECONDS * 2) {
          this.physicsAccumulator = 0;
        }
        this.syncDebugAttributes();
      }

      // Hide full-body avatar during first-person gameplay so it never occludes view
      if (this.player) {
        this.player.root.visible = this.state === 'title';
        this.player.update(this.elapsedSeconds, this.playerState, dt);
      }
      if (this.activeArena === 'sanctum') {
        this.trainingTargets?.update(this.elapsedSeconds, this.magicCore.getTargets());
      }
      this.enemyVisuals?.update(
        this.elapsedSeconds,
        this.enemySpawns.registry.list(),
        this.enemySpawns.getProjectiles(),
        this.enemySpawns.getTelegraphs(),
      );
      this.bossVisuals?.update(
        this.elapsedSeconds,
        this.bossManager.getActiveBoss(),
        this.bossManager.getProjectiles(),
        this.bossManager.telegraphs.getActive(),
      );
      this.computeCastVectors();
      this.magicVfx?.update(
        dt,
        this.elapsedSeconds,
        this.magicCore,
        this.castOriginScratch,
        this.castDirScratch,
        this.playerTarget.shield,
        this.playerBodyPosScratch,
      );
    }

    cameraController.update(dt, this.elapsedSeconds, this.state, this.playerState.position, {
      grounded: this.playerState.grounded,
      isSprinting: this.playerState.isSprinting,
      horizontalSpeed: this.playerState.speed,
      stridePhase: this.playerState.stridePhase,
    });

    if (this.viewModel && (this.state === 'playing' || this.state === 'paused')) {
      const castState = this.magicCore.casting.getState();
      const selectedElement =
        this.forgePreviewElementOverride ??
        this.magicCore.getSelectedSpell()?.element ??
        'fire';
      this.viewModel.update(
        this.state === 'paused' ? 0 : dt,
        this.elapsedSeconds,
        this.playerState,
        castState.phase,
        castState.chargeFraction,
        selectedElement,
      );
    }

    renderer.clear();
    renderer.render(scene, cameraController.camera);
    if (this.viewModel && (this.state === 'playing' || this.state === 'paused')) {
      renderer.clearDepth();
      renderer.render(this.viewModel.scene, this.viewModel.camera);
    }
    this.syncSpellHudDom();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const renderer = this.renderer;
    if (!renderer || this.disposed) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 100);
      return;
    }

    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.contextLost) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    this.stopLoop();
    if (this.disposed || this.contextLost) return;
    if (this.isSoftwareGl) {
      this.timeoutId = window.setTimeout(this.tick, 16);
    } else {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  }

  private stopLoop(): void {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.timeoutId) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = 0;
    }
  }

  private teardownScene(): void {
    this.stopLoop();
    this.exitPointerLock();
    this.progression.flushPendingPersistence();
    this.worldManager.flushPendingPersistence();
    this.narrative.flushPendingPersistence();
    this.narrative.closeDialogue();
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('orientationchange', this.handleResizeBound);
    window.removeEventListener('pagehide', this.handlePageHideBound);
    window.removeEventListener('beforeunload', this.handlePageHideBound);
    window.removeEventListener('blur', this.handleBlurBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChangeBound);
    document.removeEventListener('mousemove', this.handlePointerLockMouseMoveBound);
    document.removeEventListener('mousedown', this.handlePointerLockMouseDownBound);
    document.removeEventListener('mouseup', this.handlePointerLockMouseUpBound);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.unsubNarrativeEvents?.();
    this.unsubNarrativeEvents = null;
    this.worldManager.setExternalInteractablesProvider(null);
    this.unsubWorldEvents?.();
    this.unsubWorldEvents = null;
    this.unsubProgressionEvents?.();
    this.unsubProgressionEvents = null;
    this.unsubBossEvents?.();
    this.unsubBossEvents = null;
    this.unsubEnemyEvents?.();
    this.unsubEnemyEvents = null;
    this.unsubCombatEvents?.();
    this.unsubCombatEvents = null;
    this.unsubMagicEvents?.();
    this.unsubMagicEvents = null;
    this.bossManager.clearActive(this.magicCore);
    this.enemySpawns.clearAll(this.magicCore);
    this.magicCore.setTargetDamageAdapter(null);
    this.magicCore.setPlayerCombatAdapter(null);
    this.magicCore.resetAll();
    this.bossVisuals?.dispose();
    this.bossVisuals = null;
    this.bossArenaWorld?.dispose();
    this.bossArenaWorld = null;
    this.regionNpcs?.dispose();
    this.regionNpcs = null;
    this.regionInteractables?.dispose();
    this.regionInteractables = null;
    this.regionWorld?.dispose();
    this.regionWorld = null;
    this.worldManager.clearNearbyInteractable();
    this.worldToast = null;
    this.worldToastTimer = 0;
    this.worldTransitionTimer = 0;
    this.enemyVisuals?.dispose();
    this.enemyVisuals = null;
    this.magicVfx?.dispose();
    this.magicVfx = null;
    this.viewModel?.dispose();
    this.viewModel = null;
    this.trainingTargets?.dispose();
    this.trainingTargets = null;
    this.player?.dispose();
    this.player = null;
    this.world?.dispose();
    this.world = null;
    this.motes?.dispose();
    this.motes = null;
    this.textures?.dispose();
    this.textures = null;
    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
      this.renderer.domElement.removeEventListener(
        'webglcontextrestored',
        this.handleContextRestoredBound,
      );
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.scene = null;
    this.keyLight = null;
    this.hemiLight = null;
    this.rimLight = null;
    this.cameraController = null;
  }

  private syncSpellHudDom(): void {
    const refs = this.hudRefs?.current;
    const cam = this.cameraController?.camera;
    if (!refs || !cam || this.state !== 'playing') return;

    const snap = this.magicCore.getUiSnapshot();
    const manaPct = (snap.mana / snap.maxMana) * 100;
    if (refs.manaFill) {
      refs.manaFill.style.width = `${manaPct.toFixed(1)}%`;
    }
    if (refs.manaText) {
      refs.manaText.textContent = `${Math.round(snap.mana)}/${snap.maxMana}`;
    }

    const hpPct = (snap.playerHealth / snap.playerMaxHealth) * 100;
    const isLowHp = this.playerCombat.health.isLowHealth();
    if (refs.hpFill) {
      refs.hpFill.style.width = `${hpPct.toFixed(1)}%`;
      refs.hpFill.style.backgroundColor = isLowHp ? '#ff4040' : '#df6557';
    }
    if (refs.hpText) {
      refs.hpText.textContent = `${Math.round(snap.playerHealth)}/${snap.playerMaxHealth}`;
    }
    const shieldTotal = this.playerCombat.shields.getTotal();
    const shieldCap = Math.max(1, this.playerCombat.health.getMax());
    const shieldPct = Math.min(100, (shieldTotal / shieldCap) * 100);
    if (refs.shieldFill) {
      refs.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
    }
    if (refs.shieldBadge) {
      if (shieldTotal > 0) {
        refs.shieldBadge.classList.remove('hidden');
        refs.shieldBadge.classList.add('inline-flex');
        refs.shieldBadge.textContent = `+${Math.round(shieldTotal)}`;
      } else {
        refs.shieldBadge.classList.add('hidden');
        refs.shieldBadge.classList.remove('inline-flex');
      }
    }

    // Drive CombatFeedbackOverlay directly via DOM refs (zero React re-renders)
    const fb = this.combatFeedbackRefs?.current;
    if (fb) {
      if (fb.damageVignette) {
        fb.damageVignette.style.opacity = this.damageFlashAlpha.toFixed(3);
      }
      if (fb.shieldFlash) {
        fb.shieldFlash.style.opacity = this.shieldFlashAlpha.toFixed(3);
      }
      if (fb.healFlash) {
        fb.healFlash.style.opacity = this.healFlashAlpha.toFixed(3);
      }
      if (fb.lowHealthVignette) {
        const pulse = isLowHp ? 0.32 + 0.28 * (0.5 + 0.5 * Math.sin(this.elapsedSeconds * 5.2)) : 0;
        fb.lowHealthVignette.style.opacity = pulse.toFixed(3);
      }
      if (fb.directionArc) {
        fb.directionArc.style.opacity = this.directionArcAlpha.toFixed(3);
        fb.directionArc.style.transform = `rotate(${this.directionArcAngleDeg.toFixed(1)}deg)`;
      }
      if (fb.hitFeedbackLabel) {
        const alpha = Math.min(1, this.hitFeedbackLabelTimer * 2.2);
        fb.hitFeedbackLabel.style.opacity = alpha.toFixed(3);
        if (this.hitFeedbackLabelTimer > 0 && fb.hitFeedbackLabel.textContent !== this.hitFeedbackLabelText) {
          fb.hitFeedbackLabel.textContent = this.hitFeedbackLabelText;
        }
      }
      if (fb.playerStatusStrip) {
        const tags: string[] = [];
        if (shieldTotal > 0) tags.push('SHIELD');
        for (let i = 0; i < this.playerTarget.statusEffects.length; i++) {
          const fx = this.playerTarget.statusEffects[i];
          if (fx.remainingSeconds > 0 && fx.type !== 'shield') {
            const label = fx.type.toUpperCase();
            if (!tags.includes(label)) tags.push(label);
          }
        }
        const key = tags.join('|');
        if (key !== this.lastStatusStripKey) {
          this.lastStatusStripKey = key;
          fb.playerStatusStrip.innerHTML = '';
          for (let i = 0; i < tags.length; i++) {
            const span = document.createElement('span');
            span.textContent = tags[i];
            span.className =
              tags[i] === 'SHIELD'
                ? 'rounded border border-sky-300/45 bg-sky-950/85 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-sky-200'
                : tags[i] === 'BURN' || tags[i] === 'DOT'
                  ? 'rounded border border-orange-300/45 bg-orange-950/85 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-orange-200'
                  : 'rounded border border-cyan-300/45 bg-cyan-950/85 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-cyan-200';
            fb.playerStatusStrip.appendChild(span);
          }
        }
      }
    }

    if (refs.chargeContainer && refs.chargeFill && refs.chargeLabel) {
      if (snap.castPhase === 'idle') {
        refs.chargeContainer.classList.add('hidden');
      } else {
        refs.chargeContainer.classList.remove('hidden');
        refs.chargeFill.style.width = `${Math.round(snap.chargeFraction * 100)}%`;
        refs.chargeLabel.textContent =
          snap.castPhase === 'charging'
            ? `Charging ${Math.round(snap.chargeFraction * 100)}%`
            : 'Channeling…';
      }
    }

    const spells = this.magicCore.listSpells();
    for (let i = 0; i < spells.length; i++) {
      const s = spells[i];
      const cd = snap.cooldowns[s.id];
      const overlay = refs.spellCooldownOverlays[s.id];
      const text = refs.spellCooldownTexts[s.id];
      const btn = refs.spellButtons[s.id];
      if (overlay) {
        overlay.style.height = cd && cd.fraction > 0 ? `${Math.round(cd.fraction * 100)}%` : '0%';
      }
      if (text) {
        text.textContent = cd && cd.remaining > 0.05 ? cd.remaining.toFixed(1) : '';
      }
      if (btn) {
        const cantAfford = snap.mana + 1e-6 < s.manaCost;
        btn.style.opacity = cantAfford ? '0.52' : '1';
      }
    }

    // Project 3D target overlays onto screen space (strictly hidden outside Sanctum Courtyard)
    if (
      this.activeArena !== 'sanctum' ||
      this.worldManager.getCurrentRegionId() !== 'sanctum_courtyard'
    ) {
      for (const elSet of Object.values(refs.targetLabels)) {
        if (elSet?.root) elSet.root.style.opacity = '0';
      }
    } else {
      const targets = this.magicCore.getTargets();
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (t.kind !== 'dummy') continue;
        const elSet = refs.targetLabels[t.id];
        if (!elSet || !elSet.root) continue;

      this.projScratch.set(t.position.x, t.position.y + t.height + 0.34, t.position.z);
      this.projScratch.project(cam);
      const inFront = this.projScratch.z >= -1 && this.projScratch.z <= 1;
      const rawSx = (this.projScratch.x * 0.5 + 0.5) * this.viewportWidth;
      const sy = (-this.projScratch.y * 0.5 + 0.5) * this.viewportHeight;
      const onScreen =
        inFront &&
        rawSx >= 60 &&
        rawSx <= this.viewportWidth - 60 &&
        sy >= 104 &&
        sy <= this.viewportHeight - 48;
      const sx = Math.max(48, Math.min(this.viewportWidth - 48, rawSx));

      if (!onScreen) {
        elSet.root.style.opacity = '0';
        continue;
      }

      elSet.root.style.opacity = '1';
      elSet.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;

      const pct = t.alive ? Math.round((t.health / t.maxHealth) * 100) : 0;
      if (elSet.hpFill) {
        elSet.hpFill.style.width = `${pct}%`;
        elSet.hpFill.style.backgroundColor = !t.alive ? '#5b5b5b' : pct > 50 ? '#e05d4f' : '#d9483b';
      }
      if (elSet.hpText) {
        elSet.hpText.textContent = t.alive ? `${Math.round(t.health)}` : 'KO';
      }
      if (elSet.statusText) {
        if (t.statusEffects.length > 0 && t.alive) {
          elSet.statusText.classList.remove('hidden');
          const tags = Array.from(new Set(t.statusEffects.map((fx) => fx.type.toUpperCase()))).slice(0, 2);
          elSet.statusText.textContent = tags.join(' · ');
        } else {
          elSet.statusText.classList.add('hidden');
        }
      }
      if (elSet.damageText) {
        if (t.lastDamageTimer > 0 && t.lastDamageText) {
          elSet.damageText.textContent = t.lastDamageText;
          elSet.damageText.style.color = t.lastDamageIsHeal ? '#7cf0a4' : '#ffcf70';
          elSet.damageText.style.opacity = `${Math.min(1, t.lastDamageTimer * 1.4).toFixed(2)}`;
        } else {
          elSet.damageText.textContent = '';
          elSet.damageText.style.opacity = '0';
        }
      }
      }
    }

    // Project pooled screen-space overlays for live enemies
    const enemyRefs = this.enemyOverlayRefs?.current;
    if (enemyRefs) {
      const enemies = this.enemySpawns.registry.list();
      for (let i = 0; i < enemyRefs.slots.length; i++) {
        const slot = enemyRefs.slots[i];
        if (!slot.root) continue;
        const enemy = enemies[i];
        if (!enemy || !enemy.isAlive()) {
          slot.root.style.opacity = '0';
          continue;
        }
        this.projScratch.set(
          enemy.position.x,
          enemy.position.y + enemy.config.height + 0.34,
          enemy.position.z,
        );
        this.projScratch.project(cam);
        const inFront = this.projScratch.z >= -1 && this.projScratch.z <= 1;
        const rawSx = (this.projScratch.x * 0.5 + 0.5) * this.viewportWidth;
        const sy = (-this.projScratch.y * 0.5 + 0.5) * this.viewportHeight;
        const onScreen =
          inFront &&
          rawSx >= 40 &&
          rawSx <= this.viewportWidth - 40 &&
          sy >= 68 &&
          sy <= this.viewportHeight - 48;
        if (!onScreen) {
          slot.root.style.opacity = '0';
          continue;
        }
        const sx = Math.max(54, Math.min(this.viewportWidth - 54, rawSx));
        slot.root.style.opacity = '1';
        slot.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;

        if (slot.nameText) {
          slot.nameText.textContent = enemy.config.displayName;
        }
        if (slot.stateBadge) {
          slot.stateBadge.textContent =
            enemy.attacks.getPhase() === 'telegraph' ? '!' : enemy.fsm.getState().slice(0, 5);
        }
        const maxHp = Math.max(1, enemy.health.getMax());
        const hpPct = Math.round((enemy.health.getCurrent() / maxHp) * 100);
        if (slot.hpFill) {
          slot.hpFill.style.width = `${Math.max(0, Math.min(100, hpPct))}%`;
        }
        const shdVal = enemy.damage.shields.getTotal();
        if (slot.shieldFill) {
          const shdPct = shdVal > 0 ? Math.min(100, Math.round((shdVal / maxHp) * 100)) : 0;
          slot.shieldFill.style.width = `${shdPct}%`;
        }
        if (slot.hpText) {
          slot.hpText.textContent =
            shdVal > 0
              ? `${Math.round(enemy.health.getCurrent())}+${Math.round(shdVal)}`
              : `${Math.round(enemy.health.getCurrent())}/${Math.round(maxHp)}`;
        }
        if (slot.statusText) {
          const stTags: string[] = [];
          for (let s = 0; s < enemy.target.statusEffects.length; s++) {
            const fx = enemy.target.statusEffects[s];
            if (fx.remainingSeconds > 0 && !stTags.includes(fx.type)) {
              stTags.push(fx.type);
            }
          }
          if (stTags.length > 0) {
            slot.statusText.classList.remove('hidden');
            slot.statusText.textContent = stTags.slice(0, 2).join('·');
          } else {
            slot.statusText.classList.add('hidden');
          }
        }
        if (slot.damageText) {
          if (enemy.target.lastDamageTimer > 0 && enemy.target.lastDamageText) {
            slot.damageText.textContent = enemy.target.lastDamageText;
            slot.damageText.style.opacity = `${Math.min(1, enemy.target.lastDamageTimer * 1.4).toFixed(2)}`;
          } else {
            slot.damageText.textContent = '';
            slot.damageText.style.opacity = '0';
          }
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.teardownScene();
    this.magicAudio.dispose();
    this.audio.dispose();
    this.events.clear();
  }
}
