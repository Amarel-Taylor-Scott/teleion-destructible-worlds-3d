/**
 * VELOCITY WORLDS 3D entrypoint: boots MomentumParkourKernel with worlds_fox_velocity_grid.json
 * and local velocity_worlds_3d/cartridge.json.
 */

import { bootVelocityWorldsGame } from "../../engines/engine_velocity_worlds/momentum_parkour_kernel.js";

const stageCanvas = document.getElementById("stage-canvas");
const glCanvas = document.getElementById("gl-canvas");
const overlayElement = document.getElementById("start-overlay");

bootVelocityWorldsGame({
  gridUrl: "../../config/worlds_fox_velocity_grid.json",
  cartridgeUrl: "./cartridge.json",
  stageCanvas,
  glCanvas,
  overlayElement
}).catch((err) => {
  console.error("[VELOCITY WORLDS 3D] Boot failed:", err);
});
