/**
 * Domain-agnostic 3D math, deterministic PRNG, procedural terrain noise, and grid config resolver.
 * Zero external dependencies.
 */

export const TWO_PI = Math.PI * 2;
export const HALF_PI = Math.PI * 0.5;
export const DEG_TO_RAD = Math.PI / 180;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(a, b, lambda, dt) {
  return lerp(a, b, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= TWO_PI;
  while (r < -Math.PI) r += TWO_PI;
  return r;
}

export function dampAngle(current, target, lambda, dt) {
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class SeededPRNG {
  constructor(seed = 42) {
    this.setSeed(seed);
  }

  setSeed(seed) {
    let s = (Number(seed) | 0) ^ 0x6d2b79f5;
    if (s === 0) s = 0x1337beef;
    this.state = s >>> 0;
  }

  next() {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(lo, hi) {
    return lo + (hi - lo) * this.next();
  }

  int(lo, hi) {
    return Math.floor(this.range(lo, hi + 1));
  }
}

export const Vec3 = {
  create(x = 0, y = 0, z = 0) {
    return new Float32Array([x, y, z]);
  },
  set(out, x, y, z) {
    out[0] = x; out[1] = y; out[2] = z;
    return out;
  },
  copy(out, a) {
    out[0] = a[0]; out[1] = a[1]; out[2] = a[2];
    return out;
  },
  add(out, a, b) {
    out[0] = a[0] + b[0]; out[1] = a[1] + b[1]; out[2] = a[2] + b[2];
    return out;
  },
  sub(out, a, b) {
    out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; out[2] = a[2] - b[2];
    return out;
  },
  scale(out, a, s) {
    out[0] = a[0] * s; out[1] = a[1] * s; out[2] = a[2] * s;
    return out;
  },
  dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  },
  cross(out, a, b) {
    const ax = a[0], ay = a[1], az = a[2];
    const bx = b[0], by = b[1], bz = b[2];
    out[0] = ay * bz - az * by;
    out[1] = az * bx - ax * bz;
    out[2] = ax * by - ay * bx;
    return out;
  },
  len(a) {
    return Math.hypot(a[0], a[1], a[2]);
  },
  normalize(out, a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    out[0] = a[0] / l; out[1] = a[1] / l; out[2] = a[2] / l;
    return out;
  }
};

export const Mat4 = {
  create() {
    const m = new Float32Array(16);
    m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
    return m;
  },

  identity(out) {
    out.fill(0);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },

  copy(out, a) {
    out.set(a);
    return out;
  },

  multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
    out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
    out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
    out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

    b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
    out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    return out;
  },

  perspective(out, fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  },

  lookAt(out, eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    let xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  },

  fromTranslationRotationScale(out, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
    // YXZ rotation order (yaw ry, pitch rx, roll rz)
    const cy = Math.cos(ry), syR = Math.sin(ry);
    const cx = Math.cos(rx), sxR = Math.sin(rx);
    const cz = Math.cos(rz), szR = Math.sin(rz);

    const r00 = cy * cz + syR * sxR * szR;
    const r01 = cz * syR * sxR - cy * szR;
    const r02 = cx * syR;

    const r10 = cx * szR;
    const r11 = cx * cz;
    const r12 = -sxR;

    const r20 = cy * sxR * szR - syR * cz;
    const r21 = syR * szR + cy * cz * sxR;
    const r22 = cy * cx;

    out[0] = r00 * sx; out[1] = r10 * sx; out[2] = r20 * sx; out[3] = 0;
    out[4] = r01 * sy; out[5] = r11 * sy; out[6] = r21 * sy; out[7] = 0;
    out[8] = r02 * sz; out[9] = r12 * sz; out[10] = r22 * sz; out[11] = 0;
    out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
    return out;
  },

  projectPoint(vpMat, x, y, z) {
    const cx = vpMat[0] * x + vpMat[4] * y + vpMat[8] * z + vpMat[12];
    const cy = vpMat[1] * x + vpMat[5] * y + vpMat[9] * z + vpMat[13];
    const cz = vpMat[2] * x + vpMat[6] * y + vpMat[10] * z + vpMat[14];
    const cw = vpMat[3] * x + vpMat[7] * y + vpMat[11] * z + vpMat[15];
    if (cw <= 1e-4) {
      return { x: 0.5, y: 0.5, visible: false, depth: 1.0 };
    }
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      x: ndcX * 0.5 + 0.5,
      y: ndcY * 0.5 + 0.5,
      visible: cw > 0 && ndcX > -1.4 && ndcX < 1.4 && ndcY > -1.4 && ndcY < 1.4,
      depth: cz / cw
    };
  }
};

/**
 * Deterministic 2D Value Noise & FBM for stylized rolling valley heightfields.
 */
export class ProceduralNoise2D {
  constructor(seed = 42) {
    this.seed = seed | 0;
  }

  _hash(ix, iz) {
    let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(this.seed, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  value(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = this._hash(ix, iz);
    const b = this._hash(ix + 1, iz);
    const c = this._hash(ix, iz + 1);
    const d = this._hash(ix + 1, iz + 1);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
  }

  fbm(x, z, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1.0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.value(x * freq, z * freq);
      norm += amp;
      freq *= 2.03;
      amp *= 0.5;
    }
    return sum / (norm || 1);
  }

  ridged(x, z, octaves = 3) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1.0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const v = 1.0 - Math.abs(this.value(x * freq, z * freq) * 2.0 - 1.0);
      sum += amp * (v * v);
      norm += amp;
      freq *= 2.07;
      amp *= 0.48;
    }
    return sum / (norm || 1);
  }
}

/**
 * Deep merge and ParameterBounds clamping resolver for NodeGrid JSON specifications.
 */
export class GridConfigResolver {
  static deepMerge(base, patch) {
    if (!patch || typeof patch !== "object") return structuredClone(base);
    const out = Array.isArray(base) ? base.slice() : { ...base };
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k])) {
        out[k] = GridConfigResolver.deepMerge(out[k], v);
      } else {
        out[k] = Array.isArray(v) ? v.slice() : v;
      }
    }
    return out;
  }

  static _getByPath(obj, dotPath) {
    const parts = dotPath.split(".");
    let cur = obj;
    for (const p of parts) {
      if (cur == null || typeof cur !== "object") return undefined;
      cur = cur[p];
    }
    return cur;
  }

  static _setByPath(obj, dotPath, value) {
    const parts = dotPath.split(".");
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== "object") return;
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  static resolveCell(gridJson, cellName, cartridgeOverrides = null) {
    const targetName = cellName || gridJson.active_cell;
    const cells = gridJson.cells || {};
    const rawCell = cells[targetName];
    if (!rawCell) {
      throw new Error(`Configuration Settings Grid cell not found: ${targetName}`);
    }
    let resolved = rawCell.extends
      ? GridConfigResolver.deepMerge(GridConfigResolver.resolveCell(gridJson, rawCell.extends, null), rawCell)
      : structuredClone(rawCell);

    if (cartridgeOverrides) {
      resolved = GridConfigResolver.deepMerge(resolved, cartridgeOverrides);
    }

    // Clamp against ParameterBounds
    const bounds = gridJson.parameterBounds || {};
    for (const [pathKey, spec] of Object.entries(bounds)) {
      const current = GridConfigResolver._getByPath(resolved, pathKey);
      if (typeof current === "number" && Number.isFinite(current)) {
        const clamped = clamp(current, spec.min, spec.max);
        GridConfigResolver._setByPath(resolved, pathKey, clamped);
      }
    }
    return resolved;
  }
}
