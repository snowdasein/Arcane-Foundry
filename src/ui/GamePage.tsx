import { useEffect, useRef, useState } from 'react';
import { Flame, ArrowLeft } from 'lucide-react';
import type { QualityTier } from '../core/config';
import type { EngineSnapshot } from '../core/state';
import { GameEngine } from '../game/GameEngine';
import { getElementDefinition } from '../magic/ElementSystem';
import { INITIAL_SPELLS } from '../magic/SpellDefinitions';
import type { ElementId, SpellDefinition } from '../magic/types';
import { DEFAULT_CAMERA_SENSITIVITY } from '../player/input';
import { TRAINING_TARGET_DEFS } from '../world/TrainingTargets';
import { BossHud } from './BossHud';
import { CombatFeedbackOverlay, type CombatFeedbackDomRefs } from './CombatFeedbackOverlay';
import { CombatTestPanel } from './CombatTestPanel';
import { DeathOverlay } from './DeathOverlay';
import { EnemyOverlay, type EnemyOverlayDomRefs } from './EnemyOverlay';
import { ErrorOverlay } from './ErrorOverlay';
import { ExplorationOverlay } from './ExplorationOverlay';
import { GameHud } from './GameHud';
import { LoadingOverlay } from './LoadingOverlay';
import { MobileControls } from './MobileControls';
import { PauseModal } from './PauseModal';
import { ProgressionMenu } from './ProgressionMenu';
import { SpellForgeModal } from './SpellForgeModal';
import { SpellHud, type SpellHudDomRefs } from './SpellHud';
import { TitleOverlay } from './TitleOverlay';
import { DialogueOverlay } from './DialogueOverlay';
import { QuestPanel } from './QuestPanel';
import { DEFAULT_ATTRIBUTES, MAX_PLAYER_LEVEL, createDefaultElementMasteryMap } from '../progression/ProgressionConfig';
import { calculateDerivedStats } from '../progression/AttributeCalculator';
import { ALL_ELEMENTS } from '../progression/ProgressionTypes';
import { REGION_DEFINITIONS } from '../world-exploration/RegionDefinitions';
import { INITIAL_NPC_DEFINITIONS, INITIAL_QUEST_DEFINITIONS } from '../narrative/NpcContent';

const INITIAL_WORLD_REGION = REGION_DEFINITIONS[0];

const INITIAL_SNAPSHOT: EngineSnapshot = {
  state: 'loading',
  quality: 'medium',
  cameraSensitivity: DEFAULT_CAMERA_SENSITIVITY,
  pointerLocked: false,
  muted: false,
  isSoftwareGl: false,
  effectiveDpr: 1,
  viewportWidth: 1,
  viewportHeight: 1,
  errorMessage: null,
  contextLost: false,
  spellsVersion: 0,
  forgeTestingSpellName: null,
  playerDead: false,
  deathCause: '',
  deathElement: 'physical',
  deathCount: 0,
  playerArmor: 15,
  playerDamageReduction: 0,
  defensePreset: 'balanced',
  playerResistances: {},
  enemyCount: 0,
  enemyAliveCount: 0,
  encounterActive: false,
  encounterName: '',
  encounterScore: 0,
  enemiesDefeated: 0,
  enemySummaries: [],
  activeArena: 'sanctum',
  bossHud: {
    active: false,
    encounterStage: 'idle',
    bossId: null,
    name: '',
    title: '',
    arenaName: '',
    state: 'inactive',
    phase: 0,
    totalPhases: 3,
    phaseLabel: '',
    health: 0,
    maxHealth: 1,
    healthFraction: 0,
    shield: 0,
    maxShield: 0,
    armor: 0,
    isEnraged: false,
    isInvulnerable: false,
    isTransitioning: false,
    isStaggered: false,
    coreExposed: false,
    activeAttackLabel: '',
    attackPhase: 'none',
    mechanicLabel: '',
    mechanicProgress: 0,
    mechanicStatusText: '',
    distanceToPlayer: 0,
    hasLineOfSight: false,
    defeatedCount: 0,
    totalBossScore: 0,
  },
  progression: {
    level: 1,
    maxLevel: MAX_PLAYER_LEVEL,
    xp: 0,
    xpForNextLevel: 100,
    xpProgressFraction: 0,
    totalXpEarned: 0,
    attributePoints: 0,
    skillPoints: 0,
    unlockTokens: 0,
    respecCount: 0,
    attributes: { ...DEFAULT_ATTRIBUTES },
    derivedStats: calculateDerivedStats(DEFAULT_ATTRIBUTES, [], createDefaultElementMasteryMap()),
    unlockedSkills: [],
    elementMastery: ALL_ELEMENTS.map((element) => ({
      element,
      level: 1,
      xp: 0,
      totalHits: 0,
      totalDamage: 0,
      totalHealing: 0,
      totalShieldAbsorbed: 0,
      statusesApplied: 0,
      encountersUsed: 0,
    })),
    spellMastery: [],
    unlockedIds: [],
    firstDefeatBossIds: [],
    clearedEncounterIds: [],
    claimedRewardCount: 0,
    recentRewards: [],
    stats: {
      enemiesDefeated: 0,
      bossesDefeated: 0,
      encountersCompleted: 0,
      totalDamageDealt: 0,
      totalHealingDone: 0,
      totalShieldAbsorbed: 0,
    },
  },
  world: {
    currentRegionId: INITIAL_WORLD_REGION.id,
    currentRegionName: INITIAL_WORLD_REGION.displayName,
    currentRegionSubtitle: INITIAL_WORLD_REGION.subtitle,
    currentRegionDescription: INITIAL_WORLD_REGION.description,
    currentRegionIdentity: INITIAL_WORLD_REGION.environmentIdentity,
    currentRegionStatus: INITIAL_WORLD_REGION.status,
    currentRegionBadgeColor: INITIAL_WORLD_REGION.palette.badgeColorCss,
    unlockedRegionIds: REGION_DEFINITIONS.filter((r) => r.unlockedByDefault).map((r) => r.id),
    visitedRegionIds: [INITIAL_WORLD_REGION.id],
    discoveredPointIds: [],
    totalDiscoverablePoints: REGION_DEFINITIONS.reduce(
      (sum, r) => sum + r.explorationPoints.length,
      0,
    ),
    currentRegionPoints: INITIAL_WORLD_REGION.explorationPoints.map((pt) => ({
      id: pt.id,
      name: pt.name,
      description: pt.description,
      category: pt.category,
      discovered: false,
    })),
    connections: INITIAL_WORLD_REGION.connections.map((conn) => {
      const target = REGION_DEFINITIONS.find((r) => r.id === conn.targetRegionId);
      return {
        id: conn.id,
        targetRegionId: conn.targetRegionId,
        targetName: target?.displayName ?? conn.targetRegionId,
        targetStatus: target?.status ?? 'foundational',
        label: conn.label,
        unlocked: Boolean(target?.unlockedByDefault),
        visited: false,
        lockReason: target?.unlockedByDefault ? null : target?.unlockRequirement?.label ?? 'Locked',
        discoveredCount: 0,
        totalPoints: target?.explorationPoints.length ?? 0,
      };
    }),
    allRegions: REGION_DEFINITIONS.map((r) => ({
      id: r.id,
      name: r.displayName,
      status: r.status,
      unlocked: r.unlockedByDefault,
      visited: r.id === INITIAL_WORLD_REGION.id,
      lockReason: r.unlockedByDefault ? null : r.unlockRequirement?.label ?? 'Locked',
      discoveredCount: 0,
      totalPoints: r.explorationPoints.length,
    })),
    nearbyInteractable: null,
    saveBlockedByFutureVersion: false,
  },
  narrative: {
    activeRegionNpcs: INITIAL_NPC_DEFINITIONS.map((n) => ({
      id: n.id,
      regionId: n.regionId,
      displayName: n.displayName,
      title: n.title,
      position: n.position,
      yaw: n.yaw,
      indicator: 'available' as const,
      visual: n.visual,
    })),
    activeDialogue: null,
    quests: INITIAL_QUEST_DEFINITIONS.map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      giverNpcId: q.giverNpcId,
      turnInNpcId: q.turnInNpcId,
      regionId: q.regionId,
      state: q.prerequisiteQuestIds?.length ? 'locked' : 'available',
      objectives: q.objectives.map((o) => ({
        id: o.id,
        type: o.type,
        label: o.label,
        current: 0,
        required: o.requiredCount,
        done: false,
      })),
      reward: q.reward,
      canAccept: !q.prerequisiteQuestIds?.length,
      canClaim: false,
    })),
    activeQuestCount: 0,
    claimableQuestCount: 0,
    availableQuestCount: INITIAL_QUEST_DEFINITIONS.filter((q) => !q.prerequisiteQuestIds?.length).length,
    claimedQuestCount: 0,
    trackedQuest: null,
    saveBlockedByFutureVersion: false,
  },
  worldToast: null,
  worldTransitionActive: false,
};

const EMPTY_HUD_REFS: SpellHudDomRefs = {
  manaFill: null,
  manaText: null,
  hpFill: null,
  hpText: null,
  shieldFill: null,
  shieldBadge: null,
  chargeContainer: null,
  chargeFill: null,
  chargeLabel: null,
  spellCooldownOverlays: {},
  spellCooldownTexts: {},
  spellButtons: {},
  targetLabels: {},
};

const TARGET_LABEL_LIST = TRAINING_TARGET_DEFS.map((t) => ({ id: t.id, name: t.name }));

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Main game page hosting the isolated Three.js canvas mount container outside
 * React UI reconciliation so high-frequency simulation and touch dragging never
 * tear down the WebGL renderer or trigger 60Hz re-renders.
 */
export function GamePage() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const spellHudRefs = useRef<SpellHudDomRefs>({ ...EMPTY_HUD_REFS });
  const [snapshot, setSnapshot] = useState<EngineSnapshot>(INITIAL_SNAPSHOT);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [combatTestOpen, setCombatTestOpen] = useState(false);
  const [progressionOpen, setProgressionOpen] = useState(false);
  const [worldOpen, setWorldOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(false);
  const [forgeOpen, setForgeOpen] = useState(false);
  const [lastForgeDraft, setLastForgeDraft] = useState<SpellDefinition | null>(null);
  const [lastForgeEditingId, setLastForgeEditingId] = useState<string | null>(null);
  const [spells, setSpells] = useState<readonly SpellDefinition[]>(INITIAL_SPELLS);
  const [savedCustomSpells, setSavedCustomSpells] = useState<readonly SpellDefinition[]>([]);
  const [selectedSpellId, setSelectedSpellId] = useState<string>(INITIAL_SPELLS[0].id);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const engine = new GameEngine(mountEl, { autostart });
    engine.bindSpellHudRefs(spellHudRefs);
    engineRef.current = engine;

    const unsubscribe = engine.onSnapshot((next) => {
      setSnapshot(next);
      setSelectedSpellId(engine.getSelectedSpellId());
      setSpells(engine.getSpells());
      setSavedCustomSpells(engine.getCustomSpells());
    });

    return () => {
      unsubscribe();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const openForge = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setControlsOpen(false);
    setCombatTestOpen(false);
    setProgressionOpen(false);
    setWorldOpen(false);
    setQuestsOpen(false);
    engine.setForgeOpen(true);
    setForgeOpen(true);
  };

  const closeForge = () => {
    const engine = engineRef.current;
    engine?.setForgeOpen(false);
    setForgeOpen(false);
  };

  const handleBindCombatFeedback = (refs: { current: CombatFeedbackDomRefs }) => {
    engineRef.current?.bindCombatFeedbackRefs(refs);
  };

  const handleBindEnemyOverlay = (refs: { current: EnemyOverlayDomRefs }) => {
    engineRef.current?.bindEnemyOverlayRefs(refs);
  };

  const handleReturnToForgeFromTest = () => {
    const engine = engineRef.current;
    engine?.stopForgeTest();
    openForge();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      const current = engine.getSnapshot();
      const key = event.key;

      if (key === 'Escape') {
        if (current.narrative.activeDialogue) {
          event.preventDefault();
          engine.closeDialogue();
          return;
        }
        if (questsOpen) {
          event.preventDefault();
          setQuestsOpen(false);
          return;
        }
        if (worldOpen) {
          event.preventDefault();
          setWorldOpen(false);
          return;
        }
        if (progressionOpen) {
          event.preventDefault();
          setProgressionOpen(false);
          return;
        }
        if (forgeOpen) {
          event.preventDefault();
          closeForge();
          return;
        }
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          engine.togglePause();
        }
        return;
      }

      if (isTypingTarget(event.target)) return;

      if (current.state === 'title' && (key === 'Enter' || key === ' ')) {
        event.preventDefault();
        engine.startPlay();
        return;
      }

      if (key === 'b' || key === 'B') {
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          if (forgeOpen) closeForge();
          else openForge();
        }
        return;
      }

      if (key === 'k' || key === 'K') {
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          if (forgeOpen) closeForge();
          setControlsOpen(false);
          setCombatTestOpen(false);
          setWorldOpen(false);
          setQuestsOpen(false);
          setProgressionOpen((prev) => !prev);
        }
        return;
      }

      if (key === 'n' || key === 'N') {
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          if (forgeOpen) closeForge();
          setControlsOpen(false);
          setCombatTestOpen(false);
          setProgressionOpen(false);
          setQuestsOpen(false);
          setWorldOpen((prev) => !prev);
        }
        return;
      }

      if (key === 'j' || key === 'J') {
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          if (forgeOpen) closeForge();
          setControlsOpen(false);
          setCombatTestOpen(false);
          setProgressionOpen(false);
          setWorldOpen(false);
          setQuestsOpen((prev) => !prev);
        }
        return;
      }

      if (forgeOpen || progressionOpen || Boolean(current.narrative.activeDialogue)) return;

      if (key === 'p' || key === 'P') {
        if (current.state === 'playing' || current.state === 'paused') {
          event.preventDefault();
          engine.togglePause();
        }
        return;
      }

      if (key === 'm' || key === 'M') {
        engine.toggleMute();
        return;
      }

      if (current.playerDead && (key === 'r' || key === 'R' || key === 'Enter')) {
        event.preventDefault();
        engine.respawnPlayer();
        return;
      }

      if (key === 'r' || key === 'R') {
        if (current.state === 'playing' || current.state === 'paused') {
          engine.restartView();
        }
        return;
      }

      if (key === 'h' || key === 'H') {
        if (current.state === 'playing') {
          setControlsOpen((prev) => !prev);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [forgeOpen, progressionOpen, worldOpen, questsOpen]);

  const handleSelectSensitivity = (value: number) => {
    engineRef.current?.setCameraSensitivity(value);
  };

  const handleSelectQuality = (tier: QualityTier) => {
    engineRef.current?.setQuality(tier);
  };

  const selectedSpell = spells.find((s) => s.id === selectedSpellId) ?? spells[0];
  const crosshairColor = selectedSpell
    ? getElementDefinition(selectedSpell.element).palette.uiAccent
    : '#6ce5ec';

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden bg-[#16202e]">
      {/* Isolated WebGL canvas container — untouched by React child re-renders */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full"
        aria-label="3D Game Viewport"
      />

      {snapshot.state === 'loading' && <LoadingOverlay />}

      {snapshot.state === 'error' && (
        <ErrorOverlay
          message={snapshot.errorMessage || 'WebGL initialization failed.'}
          onRetry={() => engineRef.current?.retryInit()}
        />
      )}

      {snapshot.contextLost && snapshot.state !== 'error' && (
        <div
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#141d29]/85"
        >
          <div className="max-w-xs w-full rounded-lg bg-[#1c2a3d] border border-[#c49a52]/45 p-5 text-center">
            <h2 className="font-display text-lg text-[#f7f2e8] mb-1.5">Graphics Context Lost</h2>
            <p className="text-xs text-[#c8d1dc]">Waiting for your browser to restore WebGL…</p>
          </div>
        </div>
      )}

      {snapshot.state === 'title' && (
        <TitleOverlay onStart={() => engineRef.current?.startPlay()} />
      )}

      {snapshot.state === 'playing' &&
        !forgeOpen &&
        !progressionOpen &&
        !snapshot.playerDead &&
        snapshot.narrative.activeDialogue === null && (
        <MobileControls
          onMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
          onSprintChange={(sprinting) => engineRef.current?.setTouchSprint(sprinting)}
          onJumpChange={(held, justPressed) =>
            engineRef.current?.setTouchJump(held, justPressed)
          }
          onCastChange={(pressed) => engineRef.current?.setCastInput(pressed)}
          onCameraDrag={(dx, dy) => engineRef.current?.applyCameraLookDelta(dx, dy)}
          onRequestPointerLock={() => engineRef.current?.requestPointerLock()}
          crosshairColor={crosshairColor}
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <EnemyOverlay
          visible={!snapshot.playerDead}
          onBindRefs={handleBindEnemyOverlay}
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <CombatFeedbackOverlay
          visible={!snapshot.playerDead}
          onBindRefs={handleBindCombatFeedback}
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && !snapshot.playerDead && (
        <BossHud snapshot={snapshot.bossHud} />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <SpellHud
          spells={spells}
          targetIds={TARGET_LABEL_LIST}
          selectedSpellId={selectedSpellId}
          onSelectSpell={(spellId) => engineRef.current?.selectSpell(spellId)}
          onResetTargets={() => engineRef.current?.resetTargets()}
          showResetTargets={snapshot.activeArena === 'sanctum'}
          refs={spellHudRefs}
        />
      )}

      {(snapshot.state === 'playing' || snapshot.state === 'paused') && !forgeOpen && (
        <GameHud
          snapshot={snapshot}
          controlsOpen={controlsOpen}
          forgeOpen={forgeOpen}
          combatTestOpen={combatTestOpen}
          progressionOpen={progressionOpen}
          worldOpen={worldOpen}
          questsOpen={questsOpen}
          onToggleControls={() => {
            setCombatTestOpen(false);
            setProgressionOpen(false);
            setWorldOpen(false);
            setQuestsOpen(false);
            setControlsOpen((prev) => !prev);
          }}
          onToggleWorld={() => {
            setControlsOpen(false);
            setCombatTestOpen(false);
            setProgressionOpen(false);
            setQuestsOpen(false);
            setWorldOpen((prev) => !prev);
          }}
          onToggleQuests={() => {
            setControlsOpen(false);
            setCombatTestOpen(false);
            setProgressionOpen(false);
            setWorldOpen(false);
            setQuestsOpen((prev) => !prev);
          }}
          onToggleProgression={() => {
            setControlsOpen(false);
            setCombatTestOpen(false);
            setWorldOpen(false);
            setQuestsOpen(false);
            setProgressionOpen((prev) => !prev);
          }}
          onOpenForge={openForge}
          onToggleCombatTest={() => {
            setControlsOpen(false);
            setWorldOpen(false);
            setQuestsOpen(false);
            setCombatTestOpen((prev) => !prev);
          }}
          onSelectSensitivity={handleSelectSensitivity}
          onSelectQuality={handleSelectQuality}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onResetCamera={() => engineRef.current?.restartView()}
          onPause={() => engineRef.current?.pausePlay()}
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <ExplorationOverlay
          snapshot={snapshot}
          panelOpen={worldOpen}
          onClosePanel={() => setWorldOpen(false)}
          onInteract={() => engineRef.current?.interactWithNearby()}
          onTravelToRegion={(regionId, connectionId) =>
            engineRef.current?.travelToRegion(regionId, connectionId)
          }
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <QuestPanel
          narrative={snapshot.narrative}
          panelOpen={questsOpen}
          showTracker={
            !worldOpen &&
            !progressionOpen &&
            !combatTestOpen &&
            !controlsOpen &&
            !snapshot.playerDead &&
            snapshot.narrative.activeDialogue === null
          }
          onOpenPanel={() => {
            setControlsOpen(false);
            setCombatTestOpen(false);
            setProgressionOpen(false);
            setWorldOpen(false);
            setQuestsOpen(true);
          }}
          onClosePanel={() => setQuestsOpen(false)}
          onAcceptQuest={(questId) => engineRef.current?.acceptQuest(questId)}
          onClaimReward={(questId) => engineRef.current?.claimQuestReward(questId)}
        />
      )}

      {snapshot.state === 'playing' &&
        !forgeOpen &&
        !snapshot.playerDead &&
        snapshot.narrative.activeDialogue !== null && (
        <DialogueOverlay
          dialogue={snapshot.narrative.activeDialogue}
          onSelectChoice={(choiceId) => engineRef.current?.selectDialogueChoice(choiceId)}
          onClose={() => engineRef.current?.closeDialogue()}
        />
      )}

      {snapshot.state === 'playing' && !forgeOpen && (
        <CombatTestPanel
          open={combatTestOpen}
          snapshot={snapshot}
          onClose={() => setCombatTestOpen(false)}
          onTriggerDamage={(opts) => engineRef.current?.triggerTestDamage(opts)}
          onTriggerStatus={(status) => engineRef.current?.triggerTestStatus(status)}
          onHeal={(amount) => engineRef.current?.triggerTestHeal(amount)}
          onGrantShield={(amount, dur) => engineRef.current?.triggerTestShield(amount, dur)}
          onApplyPreset={(preset) => engineRef.current?.applyDefensePreset(preset)}
          onSetArmor={(armor) => engineRef.current?.setPlayerArmor(armor)}
          onTriggerDeath={() => engineRef.current?.triggerTestDeath()}
          onRespawn={() => engineRef.current?.respawnPlayer()}
          onResetArena={() => engineRef.current?.resetCombatTest()}
          onSpawnEnemy={(archetypeId) => engineRef.current?.spawnEnemy(archetypeId)}
          onStartEncounter={() => engineRef.current?.startDefaultEncounter()}
          onResetEnemies={() => engineRef.current?.resetEnemies()}
          onStartBoss={(bossId) => engineRef.current?.startBossEncounter(bossId)}
          onResetBoss={() => engineRef.current?.resetBossEncounter()}
          onExitBossArena={() => engineRef.current?.exitBossArena()}
        />
      )}

      <DeathOverlay
        visible={snapshot.state === 'playing' && !forgeOpen && snapshot.playerDead}
        cause={snapshot.deathCause}
        element={snapshot.deathElement}
        deathCount={snapshot.deathCount}
        onRespawn={() => engineRef.current?.respawnPlayer()}
      />

      {/* Slim top-center banner while testing a forged draft live in the arena */}
      {snapshot.state === 'playing' && !forgeOpen && snapshot.forgeTestingSpellName && (
        <div
          data-testid="forge-testing-banner"
          className="fixed left-1/2 -translate-x-1/2 top-[56px] sm:top-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#162d3d]/94 border border-[#6ce5ec]/70 text-xs text-[#eafcff] shadow-lg"
        >
          <Flame className="w-3.5 h-3.5 text-[#f5b041] shrink-0" />
          <span className="truncate max-w-[140px] sm:max-w-[220px] font-medium">
            Testing: {snapshot.forgeTestingSpellName}
          </span>
          <button
            type="button"
            data-testid="return-to-forge-button"
            onClick={handleReturnToForgeFromTest}
            className="min-h-[28px] px-2 rounded bg-[#c49a52] hover:bg-[#d4ac64] text-[#111924] font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3 h-3" />
            Forge
          </button>
        </div>
      )}

      {snapshot.state === 'paused' && !forgeOpen && (
        <PauseModal
          onResume={() => engineRef.current?.startPlay()}
          onOpenForge={() => {
            engineRef.current?.startPlay();
            openForge();
          }}
          onReset={() => engineRef.current?.restartView()}
          onTitle={() => {
            setControlsOpen(false);
            closeForge();
            engineRef.current?.returnToTitle();
          }}
        />
      )}

      {forgeOpen && (
        <SpellForgeModal
          allSpells={spells}
          savedSpells={savedCustomSpells}
          initialDraft={lastForgeDraft}
          initialEditingId={lastForgeEditingId}
          onSave={(draft, editingId) => {
            const res = engineRef.current?.saveForgeSpell(draft, editingId) ?? {
              ok: false,
              errors: ['Engine unavailable.'],
            };
            if (res.ok && res.spell) {
              setLastForgeDraft(res.spell);
              setLastForgeEditingId(res.spell.id);
            }
            return res;
          }}
          onDelete={(spellId) => {
            engineRef.current?.deleteForgeSpell(spellId);
            if (lastForgeEditingId === spellId) {
              setLastForgeEditingId(null);
            }
          }}
          onTestSpell={(draft) => {
            setLastForgeDraft(draft);
            const res = engineRef.current?.startForgeTest(draft) ?? {
              ok: false,
              errors: ['Engine unavailable.'],
            };
            if (res.ok) {
              setForgeOpen(false);
            }
            return res;
          }}
          onPreviewElement={(element: ElementId | null) =>
            engineRef.current?.previewViewModelElement(element)
          }
          onClose={closeForge}
        />
      )}
      {progressionOpen && (
        <ProgressionMenu
          snapshot={snapshot.progression}
          spells={spells}
          onAllocateAttribute={(attr) =>
            engineRef.current?.allocateAttribute(attr) ?? { ok: false, reason: 'Engine unavailable.' }
          }
          onRespecAttributes={() => engineRef.current?.respecAttributes() ?? 0}
          onUnlockSkill={(skillId) =>
            engineRef.current?.unlockSkill(skillId) ?? { ok: false, reason: 'Engine unavailable.' }
          }
          onRespecSkills={() => engineRef.current?.respecSkills() ?? 0}
          onClaimUnlock={(unlockId) =>
            engineRef.current?.claimUnlock(unlockId) ?? { ok: false, reason: 'Engine unavailable.' }
          }
          onEvolveSpell={(spellId) =>
            engineRef.current?.evolveSpell(spellId) ?? { ok: false, errors: ['Engine unavailable.'] }
          }
          onResetProgression={() => engineRef.current?.resetProgression()}
          onExportJson={() => engineRef.current?.exportProgressionJson() ?? '{}'}
          onImportJson={(raw) =>
            engineRef.current?.importProgressionJson(raw) ?? {
              ok: false,
              errors: ['Engine unavailable.'],
              warnings: [],
            }
          }
          onClose={() => setProgressionOpen(false)}
        />
      )}
    </main>
  );
}
