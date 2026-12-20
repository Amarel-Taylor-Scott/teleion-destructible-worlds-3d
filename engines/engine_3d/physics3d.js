/**
 * Universal 3D spatial partitioning, geometric intersection tests, and kinematic integration.
 * Strictly domain-agnostic physics primitives.
 */

import { EPSILON, clamp } from "./math3d.js";

/**
 * Uniform 3D spatial hash for fast broad-phase proximity queries.
 */
export class SpatialHash3D {
  constructor(cellSize = 12.0) {
    this.cellSize = Math.max(EPSILON, cellSize);
    this.invCellSize = 1.0 / this.cellSize;
    this._buckets = new Map();
    this._entries = new Map();
  }

  clear() {
    this._buckets.clear();
    this._entries.clear();
  }

  _key(ix, iy, iz) {
    return `${ix},${iy},${iz}`;
  }

  insert(id, x, y, z, radius = 0) {
    const inv = this.invCellSize;
    const minX = Math.floor((x - radius) * inv);
    const maxX = Math.floor((x + radius) * inv);
    const minY = Math.floor((y - radius) * inv);
    const maxY = Math.floor((y + radius) * inv);
    const minZ = Math.floor((z - radius) * inv);
    const maxZ = Math.floor((z + radius) * inv);

    this._entries.set(id, { id, x, y, z, radius });
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const k = this._key(ix, iy, iz);
          let list = this._buckets.get(k);
          if (!list) {
            list = [];
            this._buckets.set(k, list);
          }
          list.push(id);
        }
      }
    }
  }

  queryRadius(x, y, z, radius, maxResults = 64) {
    const inv = this.invCellSize;
    const minX = Math.floor((x - radius) * inv);
    const maxX = Math.floor((x + radius) * inv);
    const minY = Math.floor((y - radius) * inv);
    const maxY = Math.floor((y + radius) * inv);
    const minZ = Math.floor((z - radius) * inv);
    const maxZ = Math.floor((z + radius) * inv);

    const seen = new Set();
    const out = [];
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const bucket = this._buckets.get(this._key(ix, iy, iz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const id = bucket[i];
            if (seen.has(id)) continue;
            seen.add(id);
            const entry = this._entries.get(id);
            if (!entry) continue;
            const dx = entry.x - x;
            const dy = entry.y - y;
            const dz = entry.z - z;
            const rSum = radius + entry.radius;
            if (dx * dx + dy * dy + dz * dz <= rSum * rSum) {
              out.push(id);
              if (out.length >= maxResults) return out;
            }
          }
        }
      }
    }
    return out;
  }
}

export const CollisionPrimitives3D = {
  sphereVsSphere(ax, ay, az, ar, bx, by, bz, br) {
    const dx = ax - bx;
    const dy = ay - by;
    const dz = az - bz;
    const distSq = dx * dx + dy * dy + dz * dz;
    const rSum = ar + br;
    if (distSq >= rSum * rSum) {
      return { hit: false, nx: 0, ny: 0, nz: 0, penetration: 0 };
    }
    const dist = Math.sqrt(distSq);
    if (dist < EPSILON) {
      return { hit: true, nx: 1, ny: 0, nz: 0, penetration: rSum };
    }
    const inv = 1 / dist;
    return {
      hit: true,
      nx: dx * inv,
      ny: dy * inv,
      nz: dz * inv,
      penetration: rSum - dist
    };
  },

  sphereVsAabbXZ(sx, sz, sr, cx, cz, halfW, halfD) {
    const minX = cx - halfW;
    const maxX = cx + halfW;
    const minZ = cz - halfD;
    const maxZ = cz + halfD;
    const closestX = clamp(sx, minX, maxX);
    const closestZ = clamp(sz, minZ, maxZ);
    const dx = sx - closestX;
    const dz = sz - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq >= sr * sr) {
      return { hit: false, nx: 0, nz: 0, penetration: 0 };
    }
    const dist = Math.sqrt(distSq);
    if (dist < EPSILON) {
      const penX = halfW - Math.abs(sx - cx) + sr;
      const penZ = halfD - Math.abs(sz - cz) + sr;
      if (penX < penZ) {
        return { hit: true, nx: sx >= cx ? 1 : -1, nz: 0, penetration: penX };
      }
      return { hit: true, nx: 0, nz: sz >= cz ? 1 : -1, penetration: penZ };
    }
    return {
      hit: true,
      nx: dx / dist,
      nz: dz / dist,
      penetration: sr - dist
    };
  },

  sphereVsCylinderXZ(sx, sz, sr, cx, cz, cr) {
    const dx = sx - cx;
    const dz = sz - cz;
    const distSq = dx * dx + dz * dz;
    const rSum = sr + cr;
    if (distSq >= rSum * rSum) {
      return { hit: false, nx: 0, nz: 0, penetration: 0 };
    }
    const dist = Math.sqrt(distSq);
    if (dist < EPSILON) {
      return { hit: true, nx: 1, nz: 0, penetration: rSum };
    }
    return {
      hit: true,
      nx: dx / dist,
      nz: dz / dist,
      penetration: rSum - dist
    };
  },

  rayVsPlaneY(ox, oy, oz, dx, dy, dz, planeY = 0) {
    if (Math.abs(dy) < EPSILON) {
      return { hit: false, x: 0, y: planeY, z: 0, t: -1 };
    }
    const t = (planeY - oy) / dy;
    if (t < 0) {
      return { hit: false, x: 0, y: planeY, z: 0, t };
    }
    return {
      hit: true,
      x: ox + dx * t,
      y: planeY,
      z: oz + dz * t,
      t
    };
  }
};

export function integrateKinematicBody(body, dt, drag = 0, maxSpeed = 0) {
  if (drag > 0) {
    const factor = Math.exp(-drag * dt);
    body.vx *= factor;
    body.vy *= factor;
    body.vz *= factor;
  }
  if (maxSpeed > 0) {
    const speedSq = body.vx * body.vx + body.vy * body.vy + body.vz * body.vz;
    if (speedSq > maxSpeed * maxSpeed) {
      const scale = maxSpeed / Math.sqrt(speedSq);
      body.vx *= scale;
      body.vy *= scale;
      body.vz *= scale;
    }
  }
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.z += body.vz * dt;
}
