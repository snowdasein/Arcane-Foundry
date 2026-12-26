# Development Workflow

Arcane Foundry is structured to be developed, inspected, and tested entirely from browser-based cloud workspaces and Android smartphones without requiring desktop-only engines or native SDK toolchains.

## Environment

- **Runtime**: Node.js + Vite (`vite --port=3000 --host=0.0.0.0`).
- **Languages**: TypeScript (strict module boundaries, `tsc --noEmit`).
- **Core Runtime Packages**: `react`, `react-dom`, `three`, `lucide-react`.
- **No external runtime asset dependencies**: All textures, environment maps, sky gradients, geometry, and UI sounds are synthesized in code.

## Daily Workflow (Browser & Android)

1. Install dependencies once:
   ```bash
   npm install
   ```
2. Run all pure-logic unit & integration tests (Phases 1–9):
   ```bash
   npm test
   ```
3. Type-check and compile production assets:
   ```bash
   npm run lint
   npm run build
   ```
4. Launch the dev server:
   ```bash
   npm run dev
   ```
5. Open the preview URL on Chrome for Android:
   - Verify loading overlay clears cleanly into the live 3D Title screen.
   - Tap **Enter Arena** to verify the first-person hands/staff view model, center crosshair, joystick, and spell bar.
   - Open **Forge** (`B` on desktop) to create, preview, validate, test, save, export, and import custom spells.
   - Open **Progression** (`K` on desktop or the **Lv** HUD button on mobile) to inspect XP, attributes, skill tree, 9-element mastery, spell evolution, unlocks, and local save export/import.
   - Rotate the phone between portrait and landscape to confirm the view model, HUD, Progression menu, and Spell Forge tabs adapt cleanly with zero horizontal overflow.
   - Test `?autostart=1` for rapid iteration directly inside the first-person arena.

## Adding New Modules

- Keep pure math, collision, rules, spell editor helpers, storage wrappers, and state transitions decoupled from Three.js and React so they remain testable via `npx --yes tsx --test`.
- Add new GPU resources inside dedicated factories returning a `{ dispose() }` handle and invoke disposal during `GameEngine.teardownScene()`.
- Do not add `backdrop-filter` / `backdrop-blur` CSS over the WebGL canvas.
- Never replace the authoritative `SpellDefinition` schema or `SpellValidator` with duplicate spell logic.
