# Architecture

Arcane Foundry separates real-time simulation and Three.js rendering from React presentation layers so high-frequency updates never trigger unnecessary UI reconciliations on mobile CPUs.

## Directory Layout

```text
src/
├── audio/           # Procedural Web Audio synthesizer (gesture-unlocked, muteable)
├── bosses/          # Phase 8 multi-phase boss simulation, FSM, telegraphs, rewards & BossVisuals.ts
├── camera/          # Pure first-person eye-level CameraController & aiming solver
├── combat/          # Phase 6 player survival, defense, shields, damage calculator, death/respawn & event bus
├── core/            # Config tiers, GPU capability probe, event bus, state machine
├── enemies/         # Phase 7 pure enemy AI/FSM/perception/spawn systems + articulated EnemyVisuals.ts
├── game/            # GameEngine orchestrating dual-pass WebGL loop, input, combat, enemies, bosses & Forge
├── magic/           # Complete data-driven Magic Core (9 elements, registry, validator, runtime, VFX, audio)
├── magic-editor/    # Spell Forge pure crafting helpers, metadata catalogs, stats & finalizer
├── narrative/       # Phase 10 Stage 2 pure NPCs, dialogue engine, quests, isolated narrative storage & NarrativeManager
├── networking/      # Type contracts reserved for future deferred multiplayer
├── persistence/     # Versioned localStorage persistence & JSON import/export for custom spells
├── player/          # Pure kinematics/physics, input math, FP view model & world-space 3D avatar
├── progression/     # Phase 9 pure progression, XP/levels, attributes, skills, 9-element mastery, spell evolution & rewards
├── spell-fusion/    # Deterministic Phase 5 Spell Fusion Engine (synergies, rules, balance, builder, preview)
├── tests/           # Deterministic unit & integration tests run via node:test + tsx (`npm test`)
├── ui/              # Low-occlusion HUD, BossHud, SpellHud, ProgressionMenu, ExplorationOverlay, DialogueOverlay, QuestPanel, EnemyOverlay, CombatFeedbackOverlay, DeathOverlay, CombatTestPanel, MobileControls & SpellForgeModal
├── utils/           # Pure math, clamping, DPR scaling, terrain height helpers
├── vfx/             # Pooled InstancedMesh ambient arcane mote particles
├── world/           # Procedural CanvasTexture generators, colliders, Sanctum Courtyard, BossArenas, RegionWorldRenderer, NpcRenderer & training targets
└── world-exploration/ # Phase 10 Stage 1 pure world state, 5 region definitions, RegionManager, ExplorationTracker, InteractionFramework, WorldStorage & WorldManager
```

## Runtime Data Flow

1. `src/main.tsx` mounts `<App />`, which wraps `<GamePage />` in an `ErrorBoundary`.
2. `<GamePage />` renders an isolated empty `<div ref={canvasMountRef} />` and instantiates `GameEngine` once inside `useEffect(..., [])`.
3. `GameEngine` hydrates persisted custom spells via `src/persistence/spellStorage.ts`, registers them into `MagicCore.registry`, builds the main `WebGLRenderer` (`autoClear = false`), `SanctumWorld`, multiplayer-ready `PlayerAvatar` (hidden during gameplay, visible on `title`), `FirstPersonViewModel` (depth-cleared second render pass), `CameraController`, `TrainingTargets`, and `MagicVFX`.
4. Every fixed physics tick (`1/60s`):
   - `composeInputFrame()` merges keyboard and independent `pointerId` mobile touch inputs.
   - `stepPlayerSimulation()` updates position, velocity, sprint, jump, and arena collisions relative to horizontal camera yaw (vertical pitch never moves the player vertically).
   - `CameraController.computeAim()` casts a central eye ray against alive targets, colliders, and ground, computes the safe world origin from `FirstPersonViewModel.getCastOriginWorld()` with wall pullback and a forward-dot guard, and steps `MagicCore`.
5. Each render frame draws the main courtyard scene, clears depth (`renderer.clearDepth()`), and draws the `FirstPersonViewModel` scene so casting hands and staff never clip into stone geometry.
6. Discrete changes emit immutable `EngineSnapshot` updates over `TypedEventBus`. High-frequency HUD values (mana, cooldown curtains, charge bar, projected target health/damage) update via direct DOM refs inside `syncSpellHudDom()`.
7. Spell Forge edits a cloned `SpellDefinition` using the exact same schema and `SpellValidator`. **Test Spell in Arena** registers the draft temporarily under `forge_preview_active` without modifying saved spells.

## Design Principles

- **Single source of truth for magic**: Both gameplay casting and Spell Forge validate, calculate stats, and persist the exact same `SpellDefinition` schema.
- **Event-driven progression with cached derived stats**: `ProgressionManager` reacts strictly to validated gameplay events (`RewardRegistry` prevents duplicate payouts across resets/reloads), recomputes derived stats only when dirty, persists separately from custom spells via `ProgressionStorageAdapter` (`arcane_foundry.progression.v1`), and never recalculates stats inside the render loop.
- **Isolated, extensible world exploration**: `src/world-exploration/` is pure TypeScript with zero React/Three.js dependencies. `WorldManager` manages 5 distinct regions (Sanctum Courtyard explorable hub + 4 foundational environments), unique discovery IDs decoupled from Three.js scene objects, debounced versioned persistence under `arcane_foundry.world.v1` (with `.backup` migration and non-destructive rejection of future schema versions), and a reusable `InteractionFramework`. Successful, unlocked interactions on generic world-interactable kinds (`object`, `mechanism`, `quest_object`, `puzzle_component`) emit exactly one synchronous `world_interacted` event from `WorldManager.interactWith()` using snapshotted authoritative target fields, which `GameEngine` forwards to `NarrativeManager.handleWorldInteraction()`. Excluded kinds (`region_entrance`, `exploration_point`, `npc`) keep their dedicated paths (`transitionToRegion`, `point_discovered`, `interact_npc`) and never trigger `interact_world`. `RegionWorldRenderer.ts` and `NpcRenderer.ts` track and dispose all owned geometries and materials without touching shared texture bundles.
- **No unnecessary duplicate loops**: Spell Forge uses a lightweight Canvas 2D schematic preview rather than spinning up a second WebGL context.
- **Mobile resilience**: Viewport dimensions are tracked via `ResizeObserver` and `resize`/`orientationchange`, frame deltas are clamped to `0.05s`, no `backdrop-filter` is layered over WebGL, and all touch controls track independent `pointerId`s.
