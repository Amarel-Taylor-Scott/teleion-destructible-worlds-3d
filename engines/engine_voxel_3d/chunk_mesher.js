/**
 * Domain-agnostic chunk mesher performing 6-face neighbor culling,
 * per-vertex baked volumetric ambient occlusion (AO) with quad diagonal flip,
 * and separate opaque + translucent fluid geometry generation.
 */

import { lerp } from "./math_voxel.js";

// Interleaved vertex stride: pos(3) + norm(3) + rgb(3) + ao(1) + emissive(1) + uv(2) = 13 floats
export const VOXEL_VERTEX_STRIDE = 13;

// Six cardinal faces with outward normal, CCW corners, tangent axes, and corner AO sample signs
const FACES = [
  {
    // +Y (top)
    dir: [0, 1, 0],
    toneKey: "topRgb",
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    corners: [
      { p: [0, 1, 1], uv: [0, 1], su: -1, sv: 1 },
      { p: [1, 1, 1], uv: [1, 1], su: 1, sv: 1 },
      { p: [1, 1, 0], uv: [1, 0], su: 1, sv: -1 },
      { p: [0, 1, 0], uv: [0, 0], su: -1, sv: -1 }
    ]
  },
  {
    // -Y (bottom)
    dir: [0, -1, 0],
    toneKey: "bottomRgb",
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    corners: [
      { p: [0, 0, 0], uv: [0, 0], su: -1, sv: -1 },
      { p: [1, 0, 0], uv: [1, 0], su: 1, sv: -1 },
      { p: [1, 0, 1], uv: [1, 1], su: 1, sv: 1 },
      { p: [0, 0, 1], uv: [0, 1], su: -1, sv: 1 }
    ]
  },
  {
    // +X (east)
    dir: [1, 0, 0],
    toneKey: "sideRgb",
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    corners: [
      { p: [1, 0, 1], uv: [0, 0], su: 1, sv: -1 },
      { p: [1, 0, 0], uv: [1, 0], su: -1, sv: -1 },
      { p: [1, 1, 0], uv: [1, 1], su: -1, sv: 1 },
      { p: [1, 1, 1], uv: [0, 1], su: 1, sv: 1 }
    ]
  },
  {
    // -X (west)
    dir: [-1, 0, 0],
    toneKey: "sideRgb",
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    corners: [
      { p: [0, 0, 0], uv: [0, 0], su: -1, sv: -1 },
      { p: [0, 0, 1], uv: [1, 0], su: 1, sv: -1 },
      { p: [0, 1, 1], uv: [1, 1], su: 1, sv: 1 },
      { p: [0, 1, 0], uv: [0, 1], su: -1, sv: 1 }
    ]
  },
  {
    // +Z (south)
    dir: [0, 0, 1],
    toneKey: "sideRgb",
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    corners: [
      { p: [0, 0, 1], uv: [0, 0], su: -1, sv: -1 },
      { p: [1, 0, 1], uv: [1, 0], su: 1, sv: -1 },
      { p: [1, 1, 1], uv: [1, 1], su: 1, sv: 1 },
      { p: [0, 1, 1], uv: [0, 1], su: -1, sv: 1 }
    ]
  },
  {
    // -Z (north)
    dir: [0, 0, -1],
    toneKey: "sideRgb",
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    corners: [
      { p: [1, 0, 0], uv: [0, 0], su: 1, sv: -1 },
      { p: [0, 0, 0], uv: [1, 0], su: -1, sv: -1 },
      { p: [0, 1, 0], uv: [1, 1], su: -1, sv: 1 },
      { p: [1, 1, 0], uv: [0, 1], su: 1, sv: 1 }
    ]
  }
];

function cellVariationHash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export class ChunkMesher {
  constructor(lightingCfg) {
    this.aoCurveStrength = lightingCfg.aoCurveStrength;
    this.aoFloorFactor = lightingCfg.aoFloorFactor;
    this.grainStrength = lightingCfg.grainStrength;
  }

  _vertexAo(volume, fx, fy, fz, uAxis, vAxis, su, sv) {
    const s1 = volume.isOpaque(
      fx + uAxis[0] * su,
      fy + uAxis[1] * su,
      fz + uAxis[2] * su
    ) ? 1 : 0;
    const s2 = volume.isOpaque(
      fx + vAxis[0] * sv,
      fy + vAxis[1] * sv,
      fz + vAxis[2] * sv
    ) ? 1 : 0;
    const c = (s1 && s2)
      ? 1
      : (volume.isOpaque(
          fx + uAxis[0] * su + vAxis[0] * sv,
          fy + uAxis[1] * su + vAxis[1] * sv,
          fz + uAxis[2] * su + vAxis[2] * sv
        ) ? 1 : 0);

    const occ = (s1 && s2) ? 3 : (s1 + s2 + c);
    const normalized = 1 - (occ / 3) * this.aoCurveStrength;
    return lerp(this.aoFloorFactor, 1.0, normalized);
  }

  buildChunkMesh(volume, chunk) {
    const opaqueVerts = [];
    const fluidVerts = [];

    const sx = volume.chunkSizeX;
    const sy = volume.chunkSizeY;
    const sz = volume.chunkSizeZ;
    const baseX = chunk.cx * sx;
    const baseZ = chunk.cz * sz;

    const aoValues = [1, 1, 1, 1];

    for (let y = 0; y < sy; y++) {
      for (let lz = 0; lz < sz; lz++) {
        const wz = baseZ + lz;
        for (let lx = 0; lx < sx; lx++) {
          const matId = chunk.cells[(y * sz + lz) * sx + lx];
          if (matId === 0) continue;

          const mat = volume.getMaterial(matId);
          const wx = baseX + lx;
          const jitter = (cellVariationHash(wx, y, wz) - 0.5) * 2.0 * this.grainStrength;

          if (mat.opaque) {
            for (let f = 0; f < 6; f++) {
              const face = FACES[f];
              const nx = wx + face.dir[0];
              const ny = y + face.dir[1];
              const nz = wz + face.dir[2];

              if (volume.isOpaque(nx, ny, nz)) continue;

              const rgb = mat[face.toneKey];
              const r = Math.min(1, Math.max(0, rgb[0] + jitter));
              const g = Math.min(1, Math.max(0, rgb[1] + jitter));
              const b = Math.min(1, Math.max(0, rgb[2] + jitter));

              for (let c = 0; c < 4; c++) {
                const corner = face.corners[c];
                aoValues[c] = mat.emissive > 0.5
                  ? 1.0
                  : this._vertexAo(volume, nx, ny, nz, face.uAxis, face.vAxis, corner.su, corner.sv);
              }

              // Flip quad diagonal when opposing AO sum breaks symmetry
              const triOrder = (aoValues[0] + aoValues[2] > aoValues[1] + aoValues[3])
                ? [0, 1, 2, 0, 2, 3]
                : [1, 2, 3, 1, 3, 0];

              for (let k = 0; k < 6; k++) {
                const ci = triOrder[k];
                const corner = face.corners[ci];
                opaqueVerts.push(
                  wx + corner.p[0],
                  y + corner.p[1],
                  wz + corner.p[2],
                  face.dir[0],
                  face.dir[1],
                  face.dir[2],
                  r,
                  g,
                  b,
                  aoValues[ci],
                  mat.emissive,
                  corner.uv[0],
                  corner.uv[1]
                );
              }
            }
          } else if (mat.translucent) {
            // Emit top and exposed side faces for translucent fluid blocks
            for (let f = 0; f < 6; f++) {
              if (f === 1) continue; // skip bottom of fluid
              const face = FACES[f];
              const nx = wx + face.dir[0];
              const ny = y + face.dir[1];
              const nz = wz + face.dir[2];

              const neighborId = volume.getCell(nx, ny, nz);
              if (neighborId === matId || volume.isOpaque(nx, ny, nz)) continue;

              const rgb = mat[face.toneKey];
              const yInset = f === 0 ? -0.14 : 0.0;
              const triOrder = [0, 1, 2, 0, 2, 3];

              for (let k = 0; k < 6; k++) {
                const corner = face.corners[triOrder[k]];
                const py = corner.p[1] > 0.5 ? (y + 1 + yInset) : y;
                fluidVerts.push(
                  wx + corner.p[0],
                  py,
                  wz + corner.p[2],
                  face.dir[0],
                  face.dir[1],
                  face.dir[2],
                  rgb[0],
                  rgb[1],
                  rgb[2],
                  1.0,
                  mat.emissive,
                  corner.uv[0],
                  corner.uv[1]
                );
              }
            }
          }
        }
      }
    }

    return {
      opaqueData: new Float32Array(opaqueVerts),
      opaqueCount: opaqueVerts.length / VOXEL_VERTEX_STRIDE,
      fluidData: new Float32Array(fluidVerts),
      fluidCount: fluidVerts.length / VOXEL_VERTEX_STRIDE
    };
  }
}
