/**
 * FOX VALLEY 3D entrypoint: boots StylizedValleyKernel with worlds_fox_velocity_grid.json
 * and local fox_valley_3d/cartridge.json.
 */

import { bootStylizedValleyGame } from "../../engines/engine_fox_valley/valley_kernel.js";

const stageCanvas = document.getElementById("stage-canvas");
const glCanvas = document.getElementById("gl-canvas");
const overlayElement = document.getElementById("start-overlay");

bootStylizedValleyGame({
  gridUrl: "../../config/worlds_fox_velocity_grid.json",
  cartridgeUrl: "./cartridge.json",
  stageCanvas,
  glCanvas,
  overlayElement
}).catch((err) => {
  console.error("[FOX VALLEY 3D] Boot failed:", err);
});
