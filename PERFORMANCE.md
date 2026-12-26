# Performance Guide (Android & WebGL)

Arcane Foundry targets steady frame pacing on mid-range Android smartphones using mobile Chromium WebGL.

## Quality Presets (`src/core/config.ts`)

| Preset | Max DPR | Resolution Scale | Shadow Map | Arcane Motes | Antialias Preference |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Performance (`low`)** | `1.0x` | `0.85x` | Disabled | `36` | Off |
| **Balanced (`medium`, default)** | `1.5x` | `1.0x` | `1024×1024` | `64` | On (GPU only) |
| **High (`high`)** | `2.0x` | `1.0x` | `1024×1024` | `96` | On (GPU only) |

Effective pixel ratio is computed via `computeEffectivePixelRatio()` so ultra-high-density Android screens (3x–4x physical DPR) never burn excessive fill-rate.

## Rendering Safeguards

- **Single Shadow Caster**: Only the warm directional key light casts shadows, fitted tightly to a `±16m` orthographic frustum covering the playable arena dais.
- **No Expensive Post-Processing**: Zero multi-pass bloom composers, DOF, or SSAO in Phase 1. Material contrast comes from `ACESFilmicToneMapping`, `RoomEnvironment` IBL reflections, and carefully separated PBR roughness/metalness values.
- **No Transmission Render Passes**: Crystal materials use `MeshPhysicalMaterial` with `clearcoat: 1.0`, low roughness, and calibrated emissive accents instead of `transmission > 0`, which would force a costly extra scene render pass per frame on mobile GPUs.
- **Instancing & Shared Assets**: Perimeter boulders (`28`), highland cypress trees (`32` trunk/canopy pairs), and ambient arcane motes (`96` max pool) use `THREE.InstancedMesh` with shared geometries and materials.
- **Zero Per-Frame Allocations**: `ArcaneMotes` and `CameraController` reuse pre-allocated `Vector3`, `Quaternion`, `Euler`, and `Matrix4` helpers inside the tick loop.
- **Zero CSS `backdrop-filter` Over WebGL**: HUD panels use solid/translucent `rgba(...)` surfaces to prevent compositor stalls on mobile GPUs and software rasterizers.
- **Clamped Delta Time**: Frame steps are clamped to `<= 0.05s`, and `visibilitychange` resets the delta clock after Android background tab switching.
- **Software WebGL Detection**: If `UNMASKED_RENDERER_WEBGL` reports a software rasterizer (e.g., SwiftShader, llvmpipe, WARP), the engine automatically selects `low` quality (`1.0x` DPR, shadows off) and uses a WebGL fence-synced `afterDraw()` loop so CPU rendering does not starve UI responsiveness.
- **Full GPU Disposal**: Exiting or unmounting disposes all geometries, materials, textures, environment render targets, and the `WebGLRenderer`.
