# Contributing to Teleion Destructible Worlds 3D

Thank you for contributing to **Teleion Destructible Worlds 3D**. Every engine and playable world in this repository is built as zero-dependency ES Modules + WebGL2 + externalized Configuration Settings Grids (`config/*.json`).

## Engineering Principles

1. **Externalized Configuration Settings Grids (`config/*.json`)**:
   - Declare tunable physics, LOD distances, fracture thresholds, camera damping, and rendering capacities inside `config/*.json` grids rather than scattering magic literals across engine loops.
   - Preserve grid schema metadata (`schema_id`, `grid_id`, `ledger`) and parameter bounds clamping.
2. **Domain-Agnostic Computational Primitives**:
   - Name reusable engine modules, classes, and schemas after universal computational primitives (`world_lod_kernel`, `hex_fracture_solver`, `chunk_mesher`, `spatial_hash`, `weather_field_system`).
   - Keep game-specific tuning isolated inside `games/<world_id>/cartridge.json`.
3. **Zero CDN / Zero Bundler Friction**:
   - Every world must run directly from any static HTTP server (`python3 -m http.server`) with zero npm build step and zero external CDN script fetches.
4. **Deterministic AI Autopilot & Telemetry Contract**:
   - Preserve `window.__FORGE_GAME__` (`setAutopilot`, `reset`, `getCaptureCanvas`, `getTelemetry`, `getAudioEvents`) and `?autopilot=1&seed=<int>` support for automated QA.
5. **Repository Hygiene**:
   - Do not commit large binary media (`*.mp4`, `*.glb`, `*.wav`) or files larger than `2 MB`. Keep preview screenshots at `<= 500 KB`.

## Pull Request Workflow

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Make focused, self-contained edits and update relevant `config/*.json` grids or `cartridge.json` descriptors.
3. Run the local verification suite before opening a PR:
   ```bash
   python3 tests/verify_repo.py
   ```
4. Launch the local HTTP server (`python3 -m http.server 8080`) and visually inspect affected worlds in both manual mode and `?autopilot=1&seed=42`.
5. Submit a Pull Request describing the change, verified FPS/draw-call impact, and test output.

## Licensing

By submitting a contribution, you agree that your work will be licensed under the repository's [MIT License](LICENSE).
