# Teleion Destructible Worlds 3D

**Six custom zero-dependency WebGL2 3D engines and seven playable open-source 3D worlds** spanning multi-kilometer destructible hex-fracture towns, dynamic storm wildlands, articulated quadruped locomotion, multi-biome momentum parkour, chunked AO voxel frontiers, synthwave anti-gravity racing, and celestial boss arenas.

- **Live Playable Cloud Demo:** [https://teleion-game-forge.ta-amps.workers.dev/](https://teleion-game-forge.ta-amps.workers.dev/)
- **Teleion Labs Org-Brain:** [https://start.teleionlabs.com/?utm_source=partner&utm_campaign=org_brain](https://start.teleionlabs.com/?utm_source=partner&utm_campaign=org_brain)
- **License:** MIT (`LICENSE`)

---

## Visual Preview Gallery

| HEX-SHARD WORLD 3D (`60.03 FPS`) | VOLUME 02: WILDLANDS 3D (`58.94 FPS`) | FOX VALLEY 3D (`60.03 FPS`) |
| :---: | :---: | :---: |
| ![HEX-SHARD WORLD 3D](previews/hex_shard_world_3d.png) | ![VOLUME 02: WILDLANDS 3D](previews/volume02_wildlands_3d.png) | ![FOX VALLEY 3D](previews/fox_valley_3d.png) |

| VELOCITY WORLDS 3D (`59.98 FPS`) | VOXEL FRONTIER 3D (`37.93 FPS`) | NEON APEX 3D (`59.97 FPS`) |
| :---: | :---: | :---: |
| ![VELOCITY WORLDS 3D](previews/velocity_worlds_3d.png) | ![VOXEL FRONTIER 3D](previews/voxel_frontier_3d.png) | ![NEON APEX 3D](previews/neon_apex_3d.png) |

| AETHER CITADEL 3D (`60.03 FPS`) |
| :---: |
| ![AETHER CITADEL 3D](previews/aether_citadel_3d.png) |

---

## Verified RTX 3060 Benchmarks (`[MEASURED VERIFIED]`)

All metrics below were captured directly on an Ubuntu Linux workstation (`Intel Core i7-11700`, `NVIDIA GeForce RTX 3060 12 GiB`, Chromium ANGLE OpenGL ES 3.2 at `1280x720`, `22.0s` live hardware-GPU playtest runs with deterministic AI autopilot `seed=42`).

| Playable World | Engine Module | Measured FPS | Captured Frames | Peak Entities | Max Draw Calls | Audio Events | Autopilot Score | Grid Config |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `hex_shard_world_3d` | `engine_hex_world` | **60.029** | 1,321 | 1,181 | 8 | 232 | 473,535 | `config/world_engines_grid.json` |
| `volume02_wildlands_3d` | `engine_wildlands_3d` | **58.939** | 1,297 | 509 | 6 | 76 | 33,925 | `config/world_engines_grid.json` |
| `fox_valley_3d` | `engine_fox_valley` | **60.033** | 1,321 | 499 | 26 | 124 | 57,572 | `config/worlds_fox_velocity_grid.json` |
| `velocity_worlds_3d` | `engine_velocity_worlds` | **59.983** | 1,320 | 246 | 31 | 62 | 97,329 | `config/worlds_fox_velocity_grid.json` |
| `voxel_frontier_3d` | `engine_voxel_3d` | **37.930** | 836 | 305 | 65 | 247 | 530,220 | `config/engine_expansion_grid.json` |
| `neon_apex_3d` | `engine_3d` | **59.969** | 1,320 | 469 | 36 | 72 | 52,116 | `config/engine_3d_grid.json` |
| `aether_citadel_3d` | `engine_3d` | **60.034** | 1,321 | 141 | 32 | 226 | 25,880 | `config/engine_3d_grid.json` |

---

## Architecture

Every world runs directly in a modern browser over static HTTP with zero build tooling, zero npm runtime dependencies, and zero external CDN calls. Tunable simulation, fracture, LOD, and rendering parameters live in verified Configuration Settings Grids (`config/*.json`), while per-world content lives in `games/<world_id>/cartridge.json`.

```mermaid
flowchart LR
  Grid["config/*.json (Configuration Settings Grids)"] --> Kernel["3D Engine Kernels (ES Modules)"]
  Cartridge["games/*/cartridge.json"] --> Kernel
  Textures["textures/* (512px Seamless PBR PNGs)"] --> Renderer["WebGL2 Instanced & PBR Renderers"]
  Kernel --> Physics["Fracture / Spatial Hash / Voxel Mesher / Quadruped Rig"]
  Kernel --> Renderer
  Kernel --> Audio["Procedural WebAudio Synth Bus"]
  Kernel --> Harness["window.__FORGE_GAME__ Telemetry & AI Autopilot API"]
```

```text
teleion-destructible-worlds-3d/
├── index.html                           # Local 7-world launcher portal
├── config/                              # Externalized Configuration Settings Grids
│   ├── world_engines_grid.json
│   ├── worlds_fox_velocity_grid.json
│   ├── engine_3d_grid.json
│   └── engine_expansion_grid.json
├── engines/
│   ├── engine_hex_world/                # Multi-km LOD + ceramic-metal PBR + hex-to-triangle fracture
│   ├── engine_wildlands_3d/             # 3.6 km terrain + storm weather + wildlife + destructibles
│   ├── engine_fox_valley/               # Articulated quadruped rig + stylized valley & god-rays
│   ├── engine_velocity_worlds/          # Multi-biome momentum parkour + aero glide renderer
│   ├── engine_voxel_3d/                 # Chunked voxel volume + greedy/culled mesher + baked AO
│   └── engine_3d/                       # Core ECS + 3D spatial hash + WebGL2 PBR + bloom
├── games/                               # 7 standalone playable worlds
│   ├── hex_shard_world_3d/
│   ├── volume02_wildlands_3d/
│   ├── fox_valley_3d/
│   ├── velocity_worlds_3d/
│   ├── voxel_frontier_3d/
│   ├── neon_apex_3d/
│   └── aether_citadel_3d/
├── textures/                            # Lightweight 512x512 seamless PBR textures used at runtime
├── previews/                            # Lightweight preview PNGs (<= 500 KB each)
└── tests/verify_repo.py                 # Local & CI syntax, JSON, path, and hygiene verifier
```

---

## Quick Start

Serve the repository root with any static HTTP server (required for ES Modules and `fetch()` of `config/*.json` grids):

```bash
git clone https://github.com/Amarel-Taylor-Scott/teleion-destructible-worlds-3d.git
cd teleion-destructible-worlds-3d

# Verify JavaScript syntax, JSON grids, and asset paths
python3 tests/verify_repo.py

# Launch local static server
python3 -m http.server 8080
```

Open [http://127.0.0.1:8080/](http://127.0.0.1:8080/) to browse all 7 worlds, or jump directly to any world in AI Autopilot mode:

- `http://127.0.0.1:8080/games/hex_shard_world_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/volume02_wildlands_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/fox_valley_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/velocity_worlds_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/voxel_frontier_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/neon_apex_3d/index.html?autopilot=1&seed=42`
- `http://127.0.0.1:8080/games/aether_citadel_3d/index.html?autopilot=1&seed=42`

---

## Controls & AI Autopilot API (`window.__FORGE_GAME__`)

### Manual Controls

| Input | Action |
| --- | --- |
| `W` / `A` / `S` / `D` or Arrow Keys | Move, steer, or bank |
| `Space` | Jump, boost, glide, or shockwave pulse |
| `Shift` / `Left Click` | Sprint, fracture strike, mine block, or fire weapon |
| `Mouse Move` | Camera orbit / aim (where supported) |
| `P` | Toggle deterministic AI Autopilot on/off |
| `R` | Reset world with current deterministic seed |

### Programmatic Harness API

Every world exposes a uniform `window.__FORGE_GAME__` interface designed for Playwright automated playtesting, RL evaluation, and video capture:

```js
// Toggle deterministic AI autopilot at runtime
window.__FORGE_GAME__.setAutopilot(true);

// Deterministically reset the world state with a numeric seed
window.__FORGE_GAME__.reset(42);

// Retrieve the active WebGL2 canvas element for MediaRecorder or screenshot capture
const canvas = window.__FORGE_GAME__.getCaptureCanvas();

// Read live frame metrics (fps, frame, elapsedSec, entities, drawCalls, score, health, combo)
const snapshot = window.__FORGE_GAME__.getTelemetry();

// Drain timestamped procedural audio events for offline stereo sound mixing
const events = window.__FORGE_GAME__.getAudioEvents();
```

URL query parameters `?autopilot=1&seed=42` automatically boot any world into seeded AI Autopilot mode on frame 0.

---

## Roadmap

- WebGPU compute backend drop-in for `engine_hex_world` (`10,000+` live rigid shards via shared WGSL compute kernels)
- Multi-threaded Web Worker chunk meshing for `engine_voxel_3d` to lift live capture from `37.93 FPS` to locked `60 FPS`
- GLTF/GLB procedural asset importer integrating hero assets from `teleion-pbr-texture-and-blender-forge`
- Networked WebRTC snapshot interpolation demo cartridge for `hex_shard_world_3d`

---

## Related Teleion Game Forge MIT Repositories

- `teleion-2d-lighting-and-destruction-kit`: 5 custom 2D/2.5D engines + 8 playable games (raycast visibility shadows, BFS skyscraper collapse, bullet-time noir, 500+ boid RTS, isometric BSP roguelike)
- `teleion-native-sdf-and-rust-fracture`: Native C++17 SDF raymarcher, zero-crate Rust `1.55M` shards/sec 3D fracture solver, RTX 3060 WebGPU compute lab, and Godot 4.3+ MCP starter
- `teleion-pbr-texture-and-blender-forge`: Procedural seamless PBR texture forge, Blender 4.3 GLB studio pipeline, stereo audio mixer, and automated GPU playtest harness

## License

MIT License. Copyright (c) 2026 Taylor Scott Amarel / Teleion Labs. See [LICENSE](LICENSE).
