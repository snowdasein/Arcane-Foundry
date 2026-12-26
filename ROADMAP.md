# Roadmap

## Phase 1 — Project Foundation (Completed)

- Modular TypeScript + React + Vite + Three.js architecture.
- Sanctum Courtyard 3D test environment with procedural PBR textures and natural horizon fog.
- Composite 3D player mage avatar grounded on the circular dais.
- Responsive mobile-first Game Shell (loading, error/context-lost recovery, title screen, pause modal).
- Configurable quality presets (`Performance`, `Balanced`, `High`) and software-WebGL pacing.

## Phase 2 — 3D Player Controller & Mobile Movement (Completed)

- Engine-independent fixed-timestep player physics (`WASD`, sprint, jump, coyote time, jump buffer, air control, arena collisions).
- Simultaneous multi-touch virtual joystick, camera drag region, and action buttons with independent `pointerId` capture.

## Phase 3 & 3.1 — Data-Driven Magic Core, Aiming & Validation (Completed)

- Nine elements (`ElementSystem`) with distinct palette, sound, and combat scaling metadata.
- Complete modular Magic Core (`SpellRegistry`, `SpellValidator`, `ManaSystem`, `CooldownSystem`, `SpellCastingController`, `ProjectileSystem`, `SpellRuntime`, `MagicEffects`, `DamageSystem`, `MagicVFX`, `MagicAudio`).
- Eight initial playable spells and three Sanctum Courtyard training targets.
- Camera-based aiming correction, mobile gesture hardening, spell-switch/mana-depletion safety, and automated test coverage.

## Phase 4 — First-Person Conversion & Spell Forge (Completed)

- Proper eye-level first-person gameplay camera replacing third-person follow camera (Title screen retains scenic orbit).
- Depth-cleared first-person view model (hands, forearms, curved arcane staff, dynamic elemental crystal & casting VFX) while hiding the full-body avatar during play.
- Desktop Pointer Lock with drag-look fallback, mobile multi-touch look, subtle head bob/landing dip/recoil, and center crosshair.
- Full visual **Spell Forge** editor sharing `SpellDefinition` & `SpellValidator`: 9 elements, casting types, delivery methods, compatible behaviors, multi-effect stacking (10 types), calculated stats, live Canvas 2D preview, Arena Test mode (`forge_preview_active`), versioned `localStorage` persistence, and JSON import/export.
- Dynamic `SpellHud` displaying and executing saved custom spells alongside initial spells.

## Phase 5 — Advanced Spell Fusion System (Completed)

- Deterministic, data-driven `src/spell-fusion/` engine (`SpellFusionEngine`, `FusionRegistry`, `FusionRules`, `FusionValidator`, `ElementalSynergySystem`, `FusionBalanceCalculator`, `FusionResultBuilder`, `FusionPreview`).
- Order-sensitive elemental interaction matrix across all 9 elements (`Steam Tempest` vs `Scalding Surge`, `Thermal Shock`, `Firestorm`, `Conductive Storm`, `Glacial Surge`, `Molten Eruption`, `Sandstorm Vortex`, `Plasma Surge`, `Blizzard Gale`, `Superconduct`, `Twilight Equilibrium`, `Arcane` harmonic amplification).
- Component & delivery fusion (`Projectile+Beam` secondary impact beam, `Projectile+AoE` lingering zone, `Self+AoE` radiating wave, behavior pruning, effect deduplication/cap) with centralized balancing limits and delta reports.
- Real runtime execution inside existing `MagicCore` and dual-element rendering in `MagicVFX` (composite damage scaling, periodic secondary elemental zones, detached chain lightning arcs and impact beams).
- Integrated **Fusion** mode inside `SpellForgeModal` with live Canvas 2D preview, source config inspection, compatibility/balance tables, editable identity, Arena Test, and independent versioned `localStorage`/JSON persistence.

## Phase 6 — Combat System, Player Survival & Damage Architecture (Completed)

- Modular engine-independent `src/combat/` subsystem (`DamageTypes`, `DamageCalculator`, `CombatEvents`, `PlayerDefenseSystem`, `ShieldSystem`, `PlayerHealthSystem`, `DeathSystem`, `RespawnSystem`, `PlayerDamageSystem`) preserving Phase 1 contracts.
- Physical + 9 elemental damage classification across `direct`, `area`, `dot`, and `secondary_fusion` categories with clamped armor curve, elemental resistance/vulnerability bounds (`-75%` to `+75%`), percentage DR cap (`<= 75%`), and temporary immunity support.
- Deterministic multi-shield absorption ordering (priority -> shortest remaining duration -> FIFO), capacity clamping, optional regen, and strict expiration cleanup integrated with `MagicCore` (`Healing Pulse` & custom shields share one health/shield pool).
- Subtle capped damage/directional/shield-break/heal/death feedback (DOM-ref overlays, Web Audio cues, and camera hit flinch) plus responsive `DeathOverlay` and collapsible `CombatTestPanel`.
- Status effect player integration (`slow`, `freeze`, `stun` movement/jump gating and centralized `burn`/`dot` ticks that halt immediately on death).
- Automated `src/tests/phase6.test.ts` suite and standard `npm test` script.

## Phase 7 — Enemy AI, Behavior Architecture & Combat Encounters (Completed)

- Modular pure-simulation `src/enemies/` subsystem (`EnemyTypes`, `EnemyConfig`, `EnemyHealthSystem`, `EnemyDefenseSystem`, `EnemyDamageSystem`, `EnemyStateMachine`, `EnemyPerceptionSystem`, `EnemyTargetingSystem`, `EnemyMovementSystem`, `EnemyAttackSystem`, `EnemyAbilitySystem`, `EnemyLootSystem`, `EnemyEntity`, `EnemyFactory`, `EnemyRegistry`, `EnemySpawnSystem`) reusing Phase 6 `calculateCombatDamage` and `ShieldSystem`.
- Three distinct articulated procedural 3D archetypes in `EnemyVisuals.ts` (`Arcane Stalker`, `Elemental Arcanist`, `Void Warden`) with contact shadows, attack preparation/telegraph/active/recovery choreography, status/CC visual states, Void Warden translucent shield shell, pooled projectile meshes, and ground area telegraph rings.
- Interval-throttled allocation-free perception (range, FOV cone, wall LOS across `ARENA_COLLIDERS`, memory decay), 13-state deterministic FSM, steering/obstacle-sliding navigation, 5-phase attacks, elemental resistances/vulnerabilities across all 9 elements, single-entry defeat/reward tracking, quality-tier spawn limits (`low: 4, medium: 6, high: 8`), and corpse cleanup.
- Stage 0 hardening: living-player normal `respawnPlayer()` guard (`{ force: true }` for explicit resets), `NaN`/`Infinity` config sanitization across health/shield/respawn systems, and `MagicCore` `TargetDamageAdapter` routing initial and Phase 5 fused spells directly to live enemies.
- Tabbed `Player | Enemies` **Combat Test Arena** drawer for spawning archetypes, starting/resetting `Sanctum Skirmish`, and inspecting live enemy state, attack phase, HP, shield, distance, LOS, and statuses, paired with pooled DOM-ref-driven `EnemyOverlay` world health bars.
- Automated `src/tests/phase7.test.ts` test suite integrated into `npm test`.

## Phase 8 — Boss System, Multi-Phase AI & Epic Encounters (Completed)

- Modular pure-simulation `src/bosses/` subsystem (`BossTypes`, `BossConfig`, `BossHealthSystem`, `BossDefenseSystem`, `BossStateMachine`, `BossPhaseController`, `BossTransitionSystem`, `BossTargetingSystem`, `BossPerceptionSystem`, `BossTelegraphSystem`, `BossAttackSystem`, `BossAbilitySystem`, `BossRewardSystem`, `BossEntity`, `BossFactory`, `BossRegistry`, `BossEncounterManager`) reusing Phase 6 combat math and Phase 7 targeting/LOS helpers.
- Three distinct multi-phase bosses with unique articulated procedural 3D rigs in `BossVisuals.ts` and dedicated 14.5m circular arenas in `BossArenas.ts`:
  - **The Ember Tyrant** (`Ember Crucible`, 760 HP): Fire-resistant aggressive melee/volley/magma boss with `Quench Armor` (Water/Ice counterplay stagger & vulnerability window), P2 `Cinder Tempest`, and P3 `Inferno Enrage`.
  - **The Abyssal Archon** (`Astral Observatory`, 690 HP): Darkness/Arcane-resistant ranged caster with homing orbs, `Abyssal Ray` beam, `Elemental Rift` zones, rotating `Astral Barrier` shield shell in P2+, and P3 `Eclipse Singularity`.
  - **The Void Colossus** (`Void Bastion`, 860 HP): Heavily armored titan with Bastion Ward shield, `Seismic Ring` / `Cataclysm Slam`, and articulated chest armor doors exposing the pulsing core after heavy slams or shield breaks.
- Full 5-phase telegraphed attacks (`preparation -> telegraph -> active -> recovery -> cooldown`), pooled boss projectiles (36) and ground zones/hazards/shockwaves/beams (16), jump-over shockwave counterplay, temporary phase-transition invulnerability, and single-entry defeat/reward events.
- Dedicated top-center `BossHud.tsx` showing name, title, HP bar/percent, phase pips (`P1`–`P3`), shield overlay, enrage/transition/stagger/core-open badges, and counterplay meter without obstructing aiming.
- Extended `CombatTestPanel.tsx` with a **Bosses** tab (`Player | Foes | Bosses`) for launching any boss arena, resetting encounters, returning to Sanctum Courtyard, and inspecting live boss state.
- Automated `src/tests/phase8.test.ts` suite integrated into `npm test` (75/75 passing).

## Phase 9 — Progression, Rewards, Elemental Mastery & Spell Evolution (Completed)

- Pure-simulation `src/progression/` subsystem (`ProgressionTypes`, `ProgressionConfig`, `ProgressionEvents`, `ExperienceSystem`, `LevelSystem`, `AttributeSystem`, `AttributeCalculator`, `ElementalMasterySystem`, `SpellMasterySystem`, `SkillTreeSystem`, `UnlockSystem`, `RewardRegistry`, `RewardProcessor`, `PlayerProgression`, `ProgressionStorage`, `ProgressionManager`) with zero React or Three.js dependencies.
- Non-skipping sequential XP/level-up curve, 5 capped core attributes (`Vitality`, `Arcane Power`, `Focus`, `Resilience`, `Agility`) with diminishing-return derived stats and exact respec refunds, and a 15-node branching skill tree across 5 disciplines with explicit trade-offs.
- Independent mastery progression across all 9 elements driven strictly by meaningful combat actions (empty-space casts earn 0 XP) plus non-destructive archetype **Spell Evolution** (`precision`, `sustained`, `defensive`, `tactical`) generating new validated `SpellDefinition`s (`${id}_evo_${tier}`) without overwriting original, custom, or fused spells.
- Duplicate-safe `RewardRegistry` and `RewardProcessor` consuming Phase 7 enemy/encounter events and Phase 8 boss defeat events with persistent first-defeat boss bonuses and clear-ID deduplication across reloads.
- Passive milestone & Unlock Token catalog (`Tidal Ward`, `Cinder Nova`, `Astral Lance`, `Void Rift`, `Pyroclasm Catalyst`, `Bastion Echo`, `Prism Focus Core`, `Tempest Vane`), isolated versioned `localStorage` persistence (`arcane_foundry.progression.v1`, v0 -> v1 migration, corruption recovery) behind a `ProgressionStorageAdapter` seam, and JSON export/import.
- Responsive 6-tab `ProgressionMenu.tsx` (`Overview`, `Attributes`, `Skill Tree`, `Elements`, `Spells`, `Unlocks`) accessible via `K` on desktop or the **Lv** HUD button on mobile, plus dirty-flag derived-stat caching and allocation cleanup inside `BossEncounterManager.update()`.
- Automated `src/tests/phase9.test.ts` suite integrated into `npm test` (84/84 passing at Phase 9 baseline).

## Phase 10 / Stage 0 — Phase 9 Audit & Regression Hardening (Completed)

- Shared allocation-free `DamageAttributionTracker` (`src/combat/DamageAttribution.ts`) recording actual lethal source, spell ID, execution ID, periodic/DoT flag, and cumulative player damage per element across `EnemyEntity` and `BossEntity`; eliminated selected-spell mastery inference on enemy kills, encounter clears, and shield absorption.
- `ShieldSystem.absorb()` reports per-shield element breakdown; `MagicCore` stamps `spellId`/`executionId` on secondary fusion zones, chains, impact beams, and DoT ticks; training dummies (`kind === 'dummy'`) are excluded from mastery gains.
- Atomic `ProgressionManager.grantReward()` snapshot/rollback, `firstDefeatBonusKey` persistence (`claimedFirstBonusKeys`), numeric validation before claiming IDs, and monotonic `spawnRunSequence` in `EnemySpawnSystem` across encounter resets.
- Debounced mastery persistence (`400ms` in `GameEngine`, immediate flush on pause/`visibilitychange`/`pagehide`/`beforeunload`/teardown and discrete progression events) including cast counts, with dirty-flag retry on storage failure.
- Collision-free `SAFE_ID_REGEX`-compliant evolved spell IDs (`<= 64` chars), clamped names (`<= 40`) & descriptions (`<= 180`), `evolutionMeta` provenance, slow-magnitude non-nerf guard, and atomic `saveCustomSpell` rollback in `GameEngine.evolveSpell()`.
- Deep mastery sanitization, deduplicated ID arrays, `.backup` raw save preservation before migration, and non-destructive rejection of incompatible future schema versions.
- Automated `src/tests/phase10_stage0.test.ts` regression suite integrated into `npm test` (103/103 passing).

## Phase 10 / Stage 1 — World Exploration Foundation (Completed)

- Modular pure-simulation `src/world-exploration/` subsystem (`WorldTypes`, `RegionDefinitions`, `RegionManager`, `ExplorationTracker`, `InteractionFramework`, `WorldStorage`, `WorldManager`) with zero React or Three.js dependencies.
- Five distinct registered regions with unique IDs, palettes, lighting, fog, colliders, connections, unlock requirements, and exploration points:
  - **Sanctum Courtyard** (`explorable` hub, unlocked by default).
  - **Ember Foundry** (`foundational` environment, unlocked by default for immediate bidirectional travel).
  - **Frostspire Ridge**, **Sunken Observatory**, **Obsidian Citadel** (`foundational` environments, unlocked via discoveries, player level, and boss defeat).
- Seamless interactive region transitions inside `GameEngine` preserving first-person camera/controls, active progression, spell mastery, and custom spells; camera aim colliders and boss-arena exit restore the active exploration region.
- Clean Three.js resource lifecycle (`RegionWorldRenderer.ts`) with tracked geometry/material disposal on every region transition and interactable rebuild.
- Reusable proximity interaction framework (`KeyG` on desktop + tappable `>= 44px` prompt button on touchscreens) implementing `region_entrance` and `exploration_point` while exposing extension slots for future `npc`, `object`, `mechanism`, `quest_object`, and `puzzle_component` handlers.
- Isolated versioned persistence (`arcane_foundry.world.v1`, `.backup` before migration, non-destructive future-schema rejection, zero changes to `arcane_foundry.progression.v1` or custom spell saves).
- Minimal non-obstructive `ExplorationOverlay.tsx` (current region indicator, proximity interact prompt, brief transition fade & toast, collapsible **World** regions drawer toggled with `N` or HUD button).
- Automated `src/tests/phase10_stage1.test.ts` covering all 14 required world exploration tests (117/117 total passing at Stage 1 baseline).

## Phase 10 / Stage 1.1 — World Exploration Audit & Hardening (Completed)

- Enforced strict active-region ownership checks in `WorldManager.discoverPoint()` so cross-region, locked-region, empty, and unknown point IDs are rejected without mutating state, emitting events, or scheduling saves.
- Hardened `RegionManager.register()` and `WorldManager.transitionToRegion()` with finite coordinate, positive `arenaRadius`, spawn-bound, unique ID, and exploration-point ownership validation.
- Hardened `WorldStorage` and `WorldManager.hydrateFromSave()` with optional registered region/point ID validation, duplicate stripping, backup-write failure warnings, canonical save-signature deduplication (no redundant writes), and `pendingPersist` retention on failed writes.
- Added re-entrancy locking and non-finite input guards to `InteractionFramework`, stale cross-region target checks in `WorldManager.interactNearest()`, and stale interactable/toast clearing on boss arena entry and scene teardown in `GameEngine`.
- Updated `RegionWorldRenderer` disposal to call `accentLight.dispose?.()` and release animation reference arrays while preserving shared `ProceduralTextureBundle` ownership.
- Added `src/tests/phase10_stage1_1.test.ts` (13 regression tests; 130/130 total passing). `npm run lint` runs TypeScript validation (`tsc --noEmit`) only.

## Phase 10 / Stage 1.2 — Transition Integrity, Spawn Validation & Regression Closure (Completed)

- **Transition validation rules (`WorldManager.transitionToRegion()`)**: When `connectionId` is provided, it must be non-empty, exist on the **active source region**, and satisfy `connection.targetRegionId === requestedRegionId`. Invalid, cross-source, or mismatched connections fail before lock checks, state mutation, event emission (including `region_locked_denied`), or persistence. Direct transitions without `connectionId` remain supported.
- **Spawn bounds convention (`RegionManager.isWithinArenaBounds()`)**: Inclusive radial circle centered at `(0, 0)` where `x, y, z` are finite, `arenaRadius` is positive and finite, and `Math.hypot(x, z) <= arenaRadius` (matching `src/player/state.ts` radial clamping). `RegionManager.register()` validates `defaultSpawn`, `defaultYaw`, optional `interactRadius`, self-connections, and connections to already-registered targets against the **target** region's bounds without partial registration or unlock. `RegionManager.validateConnections()` checks forward-referenced connections across all registered regions. `transitionToRegion()` rejects non-finite or out-of-bounds spawns directly with no silent clamping or fallback bypass.
- **Interaction validation rules (`WorldManager.interactWith()` / `interactNearest()`)**: `interactWith(target)` authoritatively verifies the active region is unlocked, `target.regionId === currentRegionId`, and a matching live interactable `(id, kind, regionId)` is registered in the active region, then dispatches that authoritative definition through `InteractionFramework.interact()` (preserving re-entrancy locking). `interactNearest()` delegates to `interactWith()` and clears stale `nearbyInteractable` references on rejection.
- **Files modified**: `src/world-exploration/RegionManager.ts`, `src/world-exploration/WorldManager.ts`, `src/tests/phase10_stage1_2.test.ts`, `package.json`, `README.md`, `ROADMAP.md`.
- **Tests**: Added `src/tests/phase10_stage1_2.test.ts` (14 tests covering T1–T6 transitions, S1–S8 spawn bounds/registration/authored-content checks, and I1–I7 direct stale/cross-region/locked/unknown/forged/re-entrant interactions). Total suite: `npm test` **144/144 passed** (exit 0), `npm run lint` (`tsc --noEmit` only, no ESLint) **0 errors** (exit 0), `npm run build` (`vite build`) **succeeded** (exit 0).
- **Limitations**: No `.git` metadata inside the workspace container; physical Android browser and live desktop browser interactive walkthroughs were not executed in this environment.

## Phase 10 / Stage 2 — NPCs, Dialogue & Quest System Foundation (Completed)

- **Pure-simulation `src/narrative/` subsystem** (zero DOM, zero Three.js):
  - `NarrativeTypes.ts` — typed schemas for NPCs, dialogue trees/choices/actions, quests/objectives/rewards, contexts, events, snapshots, and versioned storage.
  - `NpcManager.ts` — unique ID, finite position/yaw/radius, and `RegionManager.isWithinArenaBounds()` validation, availability gating, active-region filtering, and `InteractableInstance` projection (`kind: 'npc'`).
  - `DialogueManager.ts` — tree/node/choice validation, `hasCycles()` detection, read-only `entryRoutes` opening (speaking never auto-accepts quests or grants rewards), condition-gated choices, `processingChoice` re-entrancy lock, and `MAX_NODES_PER_SESSION = 64` cycle guard.
  - `QuestManager.ts` — explicit state machine (`locked` → `available` → `active` → `completed` → `claimed`), prerequisite unlock evaluation (prerequisite must be `claimed`), objective types (`discover_point`, `interact_npc`, `interact_world`, `defeat_enemy`, `defeat_boss`), acceptance reconciliation of already-discovered landmarks, re-entrancy locking, and idempotent reward claiming delegating to `ProgressionManager.grantReward({ rewardId: 'quest_reward:' + questId, sourceType: 'objective', repeatable: false, ... })` (stays `completed` on reward failure so players can retry).
  - `NarrativeStorage.ts` — isolated versioned `localStorage` persistence (`arcane_foundry.narrative.v1`, `NARRATIVE_SCHEMA_VERSION = 1`), `.backup` before migration, non-destructive future-version rejection, JSON/ID/count sanitization, plus `MemoryNarrativeStorage`. Dialogue UI open state is never persisted.
  - `NarrativeManager.ts` — coordinator owning NPCs, dialogues, quests, and storage; enforces active-region NPC checks, routes fresh quest state into dialogue entry after `interact_npc`, closes active dialogue cleanly on region change, deduplicates unchanged saves, and retains dirty state on write failure.
- **Initial playable slice (`NpcContent.ts`) — Sanctum Courtyard only**:
  - **Archivist Lyra** (`npc_archivist_lyra`, *Keeper of the Hearth Ledger*, position `{ x: 2.4, y: 0, z: 1.1 }`, `interactRadius: 2.8`, dialogue `dlg_archivist_lyra`).
  - **Quest 1 — *Survey the Sanctum*** (`quest_courtyard_survey`, explicit accept): discover `sanctum_obelisk` and `sanctum_west_brazier` (`65 XP · +1 Skill Pt · +15 Arcane Mastery`).
  - **Quest 2 — *Seal the Survey Ledger*** (`quest_sanctum_attunement`, requires Q1 `claimed`, explicit accept): discover `sanctum_east_archive` and report back to `npc_archivist_lyra` (`95 XP · +1 Unlock Token · +25 Arcane Mastery`).
- **World, Engine, Renderer & UI integration**:
  - Added `WorldManager.setExternalInteractablesProvider()` so NPCs route through the existing `InteractionFramework`, `interactWith()`, and `interactNearest()`.
  - Procedural `src/world/NpcRenderer.ts` with quest-status beacon diamond, ground halo, and idempotent disposal that never touches shared `ProceduralTextureBundle` textures.
  - Compact `src/ui/DialogueOverlay.tsx` (solid `rgba`, zero `backdrop-filter`, `>= 44px` tap targets, rapid-click busy guard) and `src/ui/QuestPanel.tsx` (non-obstructive tracked-quest strip + collapsible drawer), plus HUD **Quests** button with subtle dot badge and `J`/`Esc` keyboard bindings in `GamePage.tsx`.
  - `GameEngine.ts` pauses movement/look/cast and hides `MobileControls` while dialogue is open, flushes narrative persistence on pause/`visibilitychange`/`pagehide`/`teardown`, and cleanly closes dialogue on region change, boss arena entry, death, and return to title.
- **Adding future NPCs, dialogues & quests**: Add entries to `NpcContent.ts` (or register via `NarrativeManager.registerNpc()`); `NarrativeManager.validateContent(worldManager.regions)` verifies region bounds, dialogue references, prerequisite IDs, and exploration point targets.
- **Tests & validation**: Added `src/tests/phase10_stage2.test.ts` (14 tests). Total suite: `npm test` **158/158 passed** (exit 0), `npm run lint` (`tsc --noEmit` only, no ESLint) **0 errors** (exit 0), `npm run build` (`vite build`) **succeeded** (exit 0).
- **Limitations**: No `.git` metadata inside the workspace container; live desktop browser and physical Android touchscreen walkthroughs were not executed in this environment.

## Phase 10 / Stage 2.1 — World Interaction Objective Integration & Narrative Regression Hardening (Completed)

- **Root cause**: `NarrativeManager.handleWorldInteraction()` and the `interact_world` objective type existed, but `WorldManager.interactWith()` did not emit a generic world-interaction event and `GameEngine` never forwarded generic world interactions to `NarrativeManager`.
- **Authoritative event path**: `WorldManager.interactNearest()` / `interactWith(target)` → validates active unlocked region + exact match on `(id, kind, regionId)` against `getActiveInteractables(currentRegionId)` → snapshots authoritative `{ id, kind, regionId, locked, lockReason }` before handler execution → rejects locked generic interactables before calling handlers → runs `InteractionFramework.interact(authoritative)` → if `result.ok === true`, emits exactly one synchronous `world_interacted` `WorldEvent` (`{ type: 'world_interacted', interactableId, kind, regionId }`) → `GameEngine` subscribes to `worldManager.onEvent` and forwards `ev.interactableId` to `NarrativeManager.handleWorldInteraction()`.
- **Supported generic interactable kinds** (`GENERIC_WORLD_INTERACTABLE_KINDS` in `src/world-exploration/WorldTypes.ts`): `'object'`, `'mechanism'`, `'quest_object'`, `'puzzle_component'`.
- **Excluded kinds** (never emit `world_interacted` or advance `interact_world`): `'region_entrance'` (transitions), `'exploration_point'` (`point_discovered`), and `'npc'` (`interact_npc`).
- **Safety invariants verified**: Failed, stale, cross-region, unknown, forged-kind, locked (even with forged `locked: false`), out-of-range, and re-entrant interactions never emit `world_interacted`; handler mutation of `target` fields cannot alter the emitted payload; completed/claimed quests and repeated snapshot reads never advance progress.
- **Files modified**: `src/world-exploration/WorldTypes.ts`, `src/world-exploration/WorldManager.ts`, `src/game/GameEngine.ts`, `src/tests/phase10_stage2_1.test.ts`, `package.json`, `ROADMAP.md`, `ARCHITECTURE.md`.
- **Tests & validation**: Added `src/tests/phase10_stage2_1.test.ts` (8 regression tests covering T1–T8 through the public `WorldManager` interaction route). Total suite: `npm test` **166/166 passed** (exit 0), `npm run lint` (`tsc --noEmit` only, no ESLint) **0 errors** (exit 0), `npm run build` (`vite build`) **succeeded** (exit 0).
- **Limitations**: No `.git` metadata inside the workspace container; live desktop browser and physical Android touchscreen walkthroughs were not executed in this environment.

## Phase 10 / Stage 3+ — World Content Expansion (Planned)

- Full region detail passes for Ember Foundry, Frostspire Ridge, Sunken Observatory, and Obsidian Citadel (currently foundational environments).
- Expanded NPC casts, puzzles, mechanisms, dungeons, and encounter chains built on top of `InteractionFramework`, `ExplorationTracker`, and `src/narrative/`.
- Victory summary screen, repeatable mastery challenges, and unlockable arena modifiers.
- Multiplayer and cloud account synchronization remain explicitly deferred until the single-player game loop is complete.
