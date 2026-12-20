/**
 * Universal 3D linear algebra, deterministic PRNG, and parametric spline primitives.
 * Strictly domain-agnostic mathematical utilities for Teleion 3D Engine.
 */

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const TWO_PI = Math.PI * 2;
export const EPSILON = 1e-6;

export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapRange(value, period) {
  if (period <= 0) return 0;
  let r = value % period;
  if (r < 0) r += period;
  return r;
}

export function wrapSigned(value, period) {
  let r = wrapRange(value, period);
  if (r > period * 0.5) r -= period;
  return r;
}

export function angleDiff(fromRad, toRad) {
  let d = (toRad - fromRad) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return d;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible simulation runs.
 */
export class SeededPRNG {
  constructor(seed = 1) {
    this.setSeed(seed);
  }

  setSeed(seed) {
    const normalized = Number.isFinite(seed) ? (Math.floor(seed) >>> 0) : 1;
    this.initialSeed = normalized;
    this.state = normalized || 1;
  }

  next() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + (max - min) * this.next();
  }

  signed() {
    return this.next() * 2 - 1;
  }

  int(minInclusive, maxInclusive) {
    return Math.floor(this.range(minInclusive, maxInclusive + 1));
  }

  pick(list) {
    if (!list || list.length === 0) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }
}

/**
 * 3D vector helper routines operating on Float32Array(3) or numeric arrays.
 */
export const Vec3 = {
  create(x = 0, y = 0, z = 0) {
    const out = new Float32Array(3);
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
  },

  set(out, x, y, z) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
  },

  copy(out, a) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return out;
  },

  add(out, a, b) {
    out[0] = a[0] + b[0];
    out[1] = a[1] + b[1];
    out[2] = a[2] + b[2];
    return out;
  },

  sub(out, a, b) {
    out[0] = a[0] - b[0];
    out[1] = a[1] - b[1];
    out[2] = a[2] - b[2];
    return out;
  },

  scale(out, a, s) {
    out[0] = a[0] * s;
    out[1] = a[1] * s;
    out[2] = a[2] * s;
    return out;
  },

  scaleAdd(out, a, b, s) {
    out[0] = a[0] + b[0] * s;
    out[1] = a[1] + b[1] * s;
    out[2] = a[2] + b[2] * s;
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

  lengthSq(a) {
    return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
  },

  length(a) {
    return Math.hypot(a[0], a[1], a[2]);
  },

  distanceSq(a, b) {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const dz = a[2] - b[2];
    return dx * dx + dy * dy + dz * dz;
  },

  distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  },

  normalize(out, a) {
    const len = Math.hypot(a[0], a[1], a[2]);
    if (len > EPSILON) {
      const inv = 1 / len;
      out[0] = a[0] * inv;
      out[1] = a[1] * inv;
      out[2] = a[2] * inv;
    } else {
      out[0] = 0;
      out[1] = 1;
      out[2] = 0;
    }
    return out;
  },

  lerp(out, a, b, t) {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
    return out;
  }
};

/**
 * Column-major 4x4 matrix routines matching WebGL2 conventions.
 */
export const Mat4 = {
  create() {
    const m = new Float32Array(16);
    m[0] = 1;
    m[5] = 1;
    m[10] = 1;
    m[15] = 1;
    return m;
  },

  identity(out) {
    out.fill(0);
    out[0] = 1;
    out[5] = 1;
    out[10] = 1;
    out[15] = 1;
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

  perspective(out, fovYRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovYRad * 0.5);
    const nf = 1.0 / (near - far);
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
    let len = Math.hypot(zx, zy, zz);
    if (len < EPSILON) {
      zz = 1;
    } else {
      zx /= len;
      zy /= len;
      zz /= len;
    }

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < EPSILON) {
      xx = 1; xy = 0; xz = 0;
    } else {
      xx /= len;
      xy /= len;
      xz /= len;
    }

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

  /**
   * Composes column-major matrix from translation, Euler YXZ rotation (yaw, pitch, roll), and scale.
   */
  composeTRS(out, tx, ty, tz, yaw, pitch, roll, sx = 1, sy = 1, sz = 1) {
    const cy = Math.cos(yaw), syr = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);

    const m00 = cy * cr + syr * sp * sr;
    const m01 = cp * sr;
    const m02 = -syr * cr + cy * sp * sr;

    const m10 = -cy * sr + syr * sp * cr;
    const m11 = cp * cr;
    const m12 = syr * sr + cy * sp * cr;

    const m20 = syr * cp;
    const m21 = -sp;
    const m22 = cy * cp;

    out[0] = m00 * sx; out[1] = m01 * sx; out[2] = m02 * sx; out[3] = 0;
    out[4] = m10 * sy; out[5] = m11 * sy; out[6] = m12 * sy; out[7] = 0;
    out[8] = m20 * sz; out[9] = m21 * sz; out[10] = m22 * sz; out[11] = 0;
    out[12] = tx;      out[13] = ty;      out[14] = tz;      out[15] = 1;
    return out;
  },

  /**
   * Composes column-major matrix from orthonormal basis vectors (right, up, forward), scale, and position.
   */
  fromBasis(out, right, up, forward, pos, sx = 1, sy = 1, sz = 1) {
    out[0] = right[0] * sx;   out[1] = right[1] * sx;   out[2] = right[2] * sx;   out[3] = 0;
    out[4] = up[0] * sy;      out[5] = up[1] * sy;      out[6] = up[2] * sy;      out[7] = 0;
    out[8] = forward[0] * sz; out[9] = forward[1] * sz; out[10] = forward[2] * sz; out[11] = 0;
    out[12] = pos[0];         out[13] = pos[1];         out[14] = pos[2];         out[15] = 1;
    return out;
  },

  invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < EPSILON) return null;
    det = 1.0 / det;

    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }
};

/**
 * Closed or open smooth 3D Catmull-Rom parametric spline with arc-length lookup
 * and curvature-derived frame banking.
 */
export class CatmullRomSpline3D {
  constructor(controlPoints, options = {}) {
    this.closed = options.closed !== false;
    this.bankFactor = options.bankFactor ?? 0.55;
    this.maxBankRad = options.maxBankRad ?? 0.42;
    this.lutResolution = options.lutResolution ?? 512;
    this.points = controlPoints.map((p) => Vec3.create(p[0], p[1], p[2]));
    this.totalLength = 0;
    this.arcLengths = new Float32Array(this.lutResolution + 1);
    this._buildArcLengthTable();
  }

  _getControlPoint(index) {
    const n = this.points.length;
    if (this.closed) {
      let i = index % n;
      if (i < 0) i += n;
      return this.points[i];
    }
    return this.points[clamp(index, 0, n - 1)];
  }

  samplePointByParam(u, out = Vec3.create()) {
    const n = this.points.length;
    const segCount = this.closed ? n : n - 1;
    const wrapped = this.closed ? wrapRange(u, 1) : clamp(u, 0, 1);
    const scaled = wrapped * segCount;
    const idx = Math.floor(scaled);
    const t = scaled - idx;

    const p0 = this._getControlPoint(idx - 1);
    const p1 = this._getControlPoint(idx);
    const p2 = this._getControlPoint(idx + 1);
    const p3 = this._getControlPoint(idx + 2);

    const t2 = t * t;
    const t3 = t2 * t;

    for (let k = 0; k < 3; k++) {
      out[k] = 0.5 * (
        (2 * p1[k]) +
        (-p0[k] + p2[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3
      );
    }
    return out;
  }

  _buildArcLengthTable() {
    const steps = this.lutResolution;
    const prev = this.samplePointByParam(0, Vec3.create());
    const curr = Vec3.create();
    let accum = 0;
    this.arcLengths[0] = 0;
    for (let i = 1; i <= steps; i++) {
      this.samplePointByParam(i / steps, curr);
      accum += Vec3.distance(prev, curr);
      this.arcLengths[i] = accum;
      Vec3.copy(prev, curr);
    }
    this.totalLength = accum || 1;
  }

  distanceToParam(distance) {
    const s = this.closed ? wrapRange(distance, this.totalLength) : clamp(distance, 0, this.totalLength);
    let lo = 0;
    let hi = this.lutResolution;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.arcLengths[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    const idx = Math.max(1, lo);
    const s0 = this.arcLengths[idx - 1];
    const s1 = this.arcLengths[idx];
    const frac = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    return ((idx - 1) + frac) / this.lutResolution;
  }

  sampleFrameAtDistance(distance, outFrame = null) {
    const u = this.distanceToParam(distance);
    const du = 1 / this.lutResolution;
    const pos = outFrame ? outFrame.pos : Vec3.create();
    const pPrev = Vec3.create();
    const pNext = Vec3.create();
    const pAhead = Vec3.create();

    this.samplePointByParam(u, pos);
    this.samplePointByParam(u - du, pPrev);
    this.samplePointByParam(u + du, pNext);
    this.samplePointByParam(u + du * 4, pAhead);

    const forward = outFrame ? outFrame.forward : Vec3.create();
    Vec3.sub(forward, pNext, pPrev);
    Vec3.normalize(forward, forward);

    const worldUp = Vec3.create(0, 1, 0);
    // Right-handed basis: basisX = cross(worldUp, forward), basisY = cross(forward, basisX)
    // Guarantees det([basisX, up, forward]) == +1 so Mat4.fromBasis preserves CCW winding.
    const flatX = Vec3.create();
    Vec3.cross(flatX, worldUp, forward);
    Vec3.normalize(flatX, flatX);

    const flatUp = Vec3.create();
    Vec3.cross(flatUp, forward, flatX);
    Vec3.normalize(flatUp, flatUp);

    // Estimate signed lateral curvature for dynamic frame banking
    const dirAhead = Vec3.create();
    Vec3.sub(dirAhead, pAhead, pos);
    Vec3.normalize(dirAhead, dirAhead);
    const turnDot = Vec3.dot(dirAhead, flatX);
    const bankAngle = clamp(turnDot * this.bankFactor * 4.0, -this.maxBankRad, this.maxBankRad);

    const cosB = Math.cos(bankAngle);
    const sinB = Math.sin(bankAngle);
    const right = outFrame ? outFrame.right : Vec3.create();
    const up = outFrame ? outFrame.up : Vec3.create();

    for (let k = 0; k < 3; k++) {
      right[k] = flatX[k] * cosB + flatUp[k] * sinB;
      up[k] = flatUp[k] * cosB - flatX[k] * sinB;
    }
    Vec3.normalize(right, right);
    Vec3.normalize(up, up);

    return { pos, forward, right, up, bankAngle, param: u };
  }
}
