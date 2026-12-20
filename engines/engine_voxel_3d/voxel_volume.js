/**
 * Domain-agnostic chunked 3D volumetric cell storage with material table,
 * dirty-chunk tracking, and raycast intersection queries.
 */

import { hexToRgb01 } from "./math_voxel.js";

export class VoxelVolume {
  constructor(volumeCfg, materialList) {
    this.chunkSizeX = volumeCfg.chunkSizeX;
    this.chunkSizeY = volumeCfg.chunkSizeY;
    this.chunkSizeZ = volumeCfg.chunkSizeZ;
    this.gridChunksX = volumeCfg.gridChunksX;
    this.gridChunksZ = volumeCfg.gridChunksZ;
    this.worldSizeX = this.chunkSizeX * this.gridChunksX;
    this.worldSizeY = this.chunkSizeY;
    this.worldSizeZ = this.chunkSizeZ * this.gridChunksZ;

    this.materials = new Map();
    this.registerMaterials(materialList || []);

    this.chunks = new Map();
    this.dirtyChunks = new Set();
    this._initChunks();
  }

  registerMaterials(materialList) {
    this.materials.clear();
    this.materials.set(0, {
      id: 0,
      name: "empty",
      opaque: false,
      translucent: false,
      emissive: 0,
      breakable: false,
      topRgb: [0, 0, 0],
      sideRgb: [0, 0, 0],
      bottomRgb: [0, 0, 0]
    });
    for (const m of materialList) {
      this.materials.set(m.id, {
        id: m.id,
        name: m.name,
        opaque: Boolean(m.opaque),
        translucent: Boolean(m.translucent),
        emissive: Number(m.emissive || 0),
        breakable: m.breakable !== false,
        harvestValue: Number(m.harvestValue || 0),
        topRgb: hexToRgb01(m.topHex || m.hex || "#ffffff"),
        sideRgb: hexToRgb01(m.sideHex || m.hex || "#dddddd"),
        bottomRgb: hexToRgb01(m.bottomHex || m.sideHex || m.hex || "#bbbbbb")
      });
    }
  }

  _initChunks() {
    this.chunks.clear();
    this.dirtyChunks.clear();
    const cellCount = this.chunkSizeX * this.chunkSizeY * this.chunkSizeZ;
    for (let cz = 0; cz < this.gridChunksZ; cz++) {
      for (let cx = 0; cx < this.gridChunksX; cx++) {
        const key = `${cx},${cz}`;
        this.chunks.set(key, {
          key,
          cx,
          cz,
          cells: new Uint8Array(cellCount)
        });
        this.dirtyChunks.add(key);
      }
    }
  }

  clearAll() {
    for (const chunk of this.chunks.values()) {
      chunk.cells.fill(0);
      this.dirtyChunks.add(chunk.key);
    }
  }

  inBounds(x, y, z) {
    return (
      x >= 0 && x < this.worldSizeX &&
      y >= 0 && y < this.worldSizeY &&
      z >= 0 && z < this.worldSizeZ
    );
  }

  _chunkCoords(x, z) {
    const cx = Math.floor(x / this.chunkSizeX);
    const cz = Math.floor(z / this.chunkSizeZ);
    return [cx, cz];
  }

  _cellIndex(lx, y, lz) {
    return (y * this.chunkSizeZ + lz) * this.chunkSizeX + lx;
  }

  getCell(x, y, z) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return 0;
    const cx = Math.floor(ix / this.chunkSizeX);
    const cz = Math.floor(iz / this.chunkSizeZ);
    const chunk = this.chunks.get(`${cx},${cz}`);
    if (!chunk) return 0;
    const lx = ix - cx * this.chunkSizeX;
    const lz = iz - cz * this.chunkSizeZ;
    return chunk.cells[this._cellIndex(lx, iy, lz)];
  }

  setCell(x, y, z, materialId, markDirty = true) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return false;
    const cx = Math.floor(ix / this.chunkSizeX);
    const cz = Math.floor(iz / this.chunkSizeZ);
    const key = `${cx},${cz}`;
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    const lx = ix - cx * this.chunkSizeX;
    const lz = iz - cz * this.chunkSizeZ;
    const idx = this._cellIndex(lx, iy, lz);
    if (chunk.cells[idx] === materialId) return false;
    chunk.cells[idx] = materialId;

    if (markDirty) {
      this.dirtyChunks.add(key);
      if (lx === 0 && cx > 0) this.dirtyChunks.add(`${cx - 1},${cz}`);
      if (lx === this.chunkSizeX - 1 && cx + 1 < this.gridChunksX) this.dirtyChunks.add(`${cx + 1},${cz}`);
      if (lz === 0 && cz > 0) this.dirtyChunks.add(`${cx},${cz - 1}`);
      if (lz === this.chunkSizeZ - 1 && cz + 1 < this.gridChunksZ) this.dirtyChunks.add(`${cx},${cz + 1}`);
    }
    return true;
  }

  markAllDirty() {
    for (const key of this.chunks.keys()) {
      this.dirtyChunks.add(key);
    }
  }

  getMaterial(matId) {
    return this.materials.get(matId) || this.materials.get(0);
  }

  isOpaque(x, y, z) {
    const id = this.getCell(x, y, z);
    if (id === 0) return false;
    const mat = this.materials.get(id);
    return mat ? mat.opaque : false;
  }

  isTranslucent(x, y, z) {
    const id = this.getCell(x, y, z);
    if (id === 0) return false;
    const mat = this.materials.get(id);
    return mat ? mat.translucent : false;
  }

  getSurfaceY(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    for (let y = this.worldSizeY - 1; y >= 0; y--) {
      if (this.isOpaque(ix, y, iz)) return y;
    }
    return 0;
  }

  raycast(origin, dir, maxDist, stepSize) {
    let prevX = Math.floor(origin[0]);
    let prevY = Math.floor(origin[1]);
    let prevZ = Math.floor(origin[2]);

    for (let t = stepSize; t <= maxDist; t += stepSize) {
      const px = origin[0] + dir[0] * t;
      const py = origin[1] + dir[1] * t;
      const pz = origin[2] + dir[2] * t;
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const iz = Math.floor(pz);

      if (ix !== prevX || iy !== prevY || iz !== prevZ) {
        const matId = this.getCell(ix, iy, iz);
        const mat = this.materials.get(matId);
        if (mat && mat.opaque) {
          return {
            hit: true,
            x: ix,
            y: iy,
            z: iz,
            prevX,
            prevY,
            prevZ,
            nx: prevX - ix,
            ny: prevY - iy,
            nz: prevZ - iz,
            materialId: matId,
            dist: t
          };
        }
        prevX = ix;
        prevY = iy;
        prevZ = iz;
      }
    }
    return { hit: false };
  }
}
