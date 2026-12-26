# Arcane Foundry

Real-time 3D fantasy action game centered on a customizable, player-created magic system. Built for modern web browsers with Android touchscreen devices as the primary target.

## Current State (Phases 1–9 + Phase 10 Stages 0, 1, 1.1, 1.2 & 2 Complete)

- **Phase 1 — Foundation**: React 19 + TypeScript + Vite + Three.js engine isolated outside React reconciliation, Sanctum Courtyard procedural 3D environment, WebGL capability probing & context-lost recovery, quality presets (`Performance`, `Balanced`, `High`), Web Audio synthesizer, and pooled `InstancedMesh` ambient motes.
- **Phase 2 — Player Controller & Mobile Movement**: Fixed-timestep camera-relative locomotion (WASD, analog virtual joystick, sprint, jump, coyote time, jump buffering, collision resolution) and simultaneous multi-touch pointer-capture controls.
- **Phase 3 & 3.1 — Data-Driven Magic Core**: Nine elements (`ElementSystem`), validated `SpellDefinition` schema, dynamic `SpellRegistry`, `ManaSystem`, `CooldownSystem`, `SpellCastingController`, pooled `ProjectileSystem`, `SpellRuntime` beams/areas, `MagicEffects`, `DamageSystem`, `MagicVFX`, `MagicAudio`, 8 initial spells, and 3 Sanctum Courtyard training targets.
- **Phase 4 — First-Person Conversion & Spell Forge**: Eye-level first-person gameplay camera (`rotation.order = 'YXZ'`), depth-cleared first-person view model (hands & curved arcane staff), desktop Pointer Lock + drag fallback, mobile multi-touch look, and full visual Spell Forge editor with `localStorage` persistence and JSON import/export.
- **Phase 5 — Advanced Spell Fusion System**: Deterministic, order-sensitive 9-element fusion engine (`src/spell-fusion/`) producing real `SpellDefinition`s executed inside `MagicCore` with composite damage, secondary triggers, and dual-element VFX.
- **Phase 6 — Combat System, Player Survival & Damage Architecture**: Modular `src/combat/` subsystem with armor, elemental resistance/vulnerability curves, deterministic multi-shield absorption, status effects (`burn`, `slow`, `freeze`, `stun`), death/respawn guards, damage feedback overlays, and `CombatTestPanel`.
- **Phase 7 — Enemy AI, Behavior Architecture & Combat Encounters**: Pure-simulation `src/enemies/` engine with 3 articulated 3D enemy archetypes (`Arcane Stalker`, `Elemental Arcanist`, `Void Warden`), LOS perception, 13-state FSM, pooled projectiles/telegraphs, and world health bars.
- **Phase 8 — Boss System, Multi-Phase AI & Epic Encounters**: Modular `src/bosses/` engine with 3 distinct multi-phase bosses (**The Ember Tyrant**, **The Abyssal Archon**, **The Void Colossus**), dedicated themed 14.5m arenas (`Ember Crucible`, `Astral Observatory`, `Void Bastion`), 5-phase telegraphed attacks (melee, volley, homing orbs, aimed beam, area danger zones/hazards, jumpable expanding shockwaves), signature counterplay mechanics (`Quench Armor`, `Astral Barrier`, `Void Core Exposure`), top-center `BossHud`, and single-entry reward events.
- **Phase 9 — Progression, Rewards, Elemental Mastery & Spell Evolution**: Pure-simulation `src/progression/` engine with XP/levels, 5 capped attributes with respec, 15-node branching skill tree across 5 disciplines, independent 9-element mastery from meaningful combat actions, non-destructive archetype Spell Evolution (creating new `SpellDefinition`s without overwriting base spells), duplicate-safe `RewardRegistry` consuming enemy/encounter/boss defeat events, passive & token unlocks, versioned `localStorage` persistence (`arcane_foundry.progression.v1`) with JSON export/import, and the responsive 6-tab `ProgressionMenu`.
- **Phase 10 Stage 0 — Phase 9 Audit & Hardening**: Damage/mastery attribution tracking (`DamageAttribution.ts`), atomic reward rollback, debounced persistence flush, collision-free evolved spell IDs, and schema migration backup/future-version protection.
- **Phase 10 Stage 1 — World Exploration Foundation**: Modular `src/world-exploration/` system with 5 distinct regions (**Sanctum Courtyard** explorable hub + foundational **Ember Foundry**, **Frostspire Ridge**, **Sunken Observatory**, **Obsidian Citadel**), seamless interactive region transitions, unique discovery tracking, reusable `InteractionFramework`, isolated `arcane_foundry.world.v1` persistence, tracked 3D resource disposal (`RegionWorldRenderer.ts`), and minimal `ExplorationOverlay`. (NPCs, quests, puzzles, and full region content passes remain planned for Stage 2+.)
- **Phase 10 Stage 1.1 — World Exploration Audit & Hardening**: Enforced active-region discovery validation in `WorldManager.discoverPoint()`, region registration/spawn bounds validation in `RegionManager`, interaction re-entrancy & non-finite guards in `InteractionFramework`, registered-ID save validation + no-op write deduplication + dirty-state retention on storage failure (`WorldStorage`/`WorldManager`), point-light/reference cleanup in `RegionWorldRenderer`, and stale interactable clearing on boss arena entry/teardown.
- **Phase 10 Stage 1.2 — Transition Integrity, Spawn Validation & Regression Closure**: Enforced active-source connection ownership and `targetRegionId` matching in `WorldManager.transitionToRegion()`, unified inclusive radial spawn-bounds validation (`hypot(x, z) <= arenaRadius`) across `RegionManager.register()`, `validateConnections()`, and runtime transitions (no silent clamping or fallback bypass), and introduced authoritative `WorldManager.interactWith(target)` validation routed from `interactNearest()`.
- **Phase 10 Stage 2 — NPCs, Dialogue & Quest System Foundation**: Pure-simulation `src/narrative/` subsystem (`NpcManager`, `DialogueManager`, `QuestManager`, `NarrativeStorage`, `NarrativeManager`, `NpcContent`) integrated directly with `WorldManager`/`InteractionFramework` (via `setExternalInteractablesProvider` and `'npc'` handler) and `ProgressionManager.grantReward()` (duplicate-safe `quest_reward:<questId>`). Delivers **Archivist Lyra** (`npc_archivist_lyra`) and a playable 2-quest chain in **Sanctum Courtyard** (*Survey the Sanctum* → *Seal the Survey Ledger*, completable without entering locked regions), isolated `arcane_foundry.narrative.v1` persistence, procedural 3D `NpcRenderer.ts` with tracked disposal, compact `DialogueOverlay.tsx`, and `QuestPanel.tsx` tracker + drawer.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Append `?autostart=1` to skip directly past the title screen during testing.

## Controls

- **Desktop**: `WASD` / Arrows move · Click canvas for Pointer Lock mouse look (or click-drag) · Left-click / `E` / `F` cast · `G` interact (NPCs, region gates & landmarks) · `1`–`9` select spell · `B` toggle Spell Forge · `J` toggle Quest Ledger · `K` toggle Progression · `N` toggle World Regions · `Shift` sprint · `Space` jump · `Esc` close dialogue / open panels / pause · `M` mute · `R` reset position & view.
- **Mobile Touch**: Left analog joystick move · Drag open playfield to look · Tap/hold **Cast** · **Run** · **Jump** · Tap proximity prompt to speak or discover · Scroll spell bar · **Forge** button to craft custom spells · **World** button to inspect/travel regions · **Quests** button to open Quest Ledger · **Lv** button to open Progression.

## Scripts

- `npm run dev` — Start the Vite development server on port `3000` (`0.0.0.0`).
- `npm run build` — Build production static assets into `dist/`.
- `npm run lint` — TypeScript type-check only (`tsc --noEmit`; no ESLint configured).
- `npm test` — Run all unit and integration tests (`foundation`, `movement`, `magic`, `phase4`, `phase5`, `phase6`, `phase7`, `phase8`, `phase9`, `phase10_stage0`, `phase10_stage1`, `phase10_stage1_1`, `phase10_stage1_2`, `phase10_stage2`).

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Module boundaries and rendering lifecycle.
- [ROADMAP.md](./ROADMAP.md) — Completed phases (1–9) and upcoming single-player content roadmap.
- [DEVELOPMENT.md](./DEVELOPMENT.md) — Browser-based and Android-first workflow.
- [PERFORMANCE.md](./PERFORMANCE.md) — Mobile GPU, DPR, shadow, and software-WebGL budgets.
