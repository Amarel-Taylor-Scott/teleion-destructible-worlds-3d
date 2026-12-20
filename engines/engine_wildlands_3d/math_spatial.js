/**
 * Domain-agnostic spatial math, seeded PRNG, 3D matrix utilities,
 * and continuous multi-kilometer terrain heightfield solver.
 */

export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function lerp3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];
}

export function damp(a, b, lambda, dt) {
  return lerp(a, b, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hexToRgb(hex) {
  const clean = String(hex || "#ffffff").replace("#", "");
  const num = parseInt(clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean, 16);
  return [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255
  ];
}

export class SeededRng {
  constructor(seed) {
    this.setSeed(seed);
  }

  setSeed(seed) {
    this.state = (Number(seed) >>> 0) || 1;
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

  pick(arr) {
    if (!arr || arr.length === 0) return null;
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export class ValueNoiseField {
  constructor(seed) {
    this.seed = (Number(seed) >>> 0) || 1;
  }

  hash2(ix, iz) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(this.seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  noise2(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = this.hash2(ix, iz);
    const b = this.hash2(ix + 1, iz);
    const c = this.hash2(ix, iz + 1);
    const d = this.hash2(ix + 1, iz + 1);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
  }

  fbm2(x, z, octaves, lacunarity, gain) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.noise2(x * freq, z * freq) * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  }

  ridged2(x, z, octaves, lacunarity, gain) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise2(x * freq, z * freq) * 2 - 1);
      sum += (n * n) * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  }
}

export const Vec3 = {
  create(x = 0, y = 0, z = 0) {
    return new Float32Array([x, y, z]);
  },
  set(out, x, y, z) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
  }
};

export const Mat4 = {
  create() {
    const m = new Float32Array(16);
    m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
    return m;
  },
  perspective(out, fovyRad, aspect, near, far) {
    const f = 1 / Math.tan(fovyRad * 0.5);
    const nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = (2 * far * near) * nf;
    return out;
  },
  lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0];
    let zy = eye[1] - center[1];
    let zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < 1e-6) {
      xx = 1; xy = 0; xz = 0;
    } else {
      xx /= len; xy /= len; xz /= len;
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
  multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4];
      const b1 = b[i * 4 + 1];
      const b2 = b[i * 4 + 2];
      const b3 = b[i * 4 + 3];
      out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
  }
};

export class TerrainHeightfield {
  constructor(worldCfg) {
    this.cfg = worldCfg;
    this.spanMeters = worldCfg.spanMeters;
    this.halfSpan = worldCfg.halfSpanMeters;
    this.gridRes = worldCfg.terrainGridRes;
    this.waterLevel = worldCfg.waterLevelMeters;
    this.maxElevation = worldCfg.maxElevationMeters;
    this.noise = new ValueNoiseField(1);
    this.heights = new Float32Array((this.gridRes + 1) * (this.gridRes + 1));
  }

  riverCenterX(wz) {
    return Math.sin(wz * 0.0022 + 0.35) * 145.0 + Math.cos(wz * 0.00095 - 0.5) * 72.0 + 36.0;
  }

  build(seed) {
    this.noise = new ValueNoiseField(seed);
    const stride = this.gridRes + 1;
    const step = this.spanMeters / this.gridRes;

    for (let gz = 0; gz <= this.gridRes; gz++) {
      const wz = -this.halfSpan + gz * step;
      for (let gx = 0; gx <= this.gridRes; gx++) {
        const wx = -this.halfSpan + gx * step;
        this.heights[gz * stride + gx] = this._evalHeight(wx, wz);
      }
    }
  }

  _evalHeight(wx, wz) {
    const radial = Math.hypot(wx, wz);
    const valleyR = this.cfg.valleyRadiusMeters;
    const mountainRing = smoothstep(valleyR * 0.55, this.halfSpan * 0.88, radial);

    const hills = this.noise.fbm2(wx * 0.0014 + 3.1, wz * 0.0014 - 5.4, 5, 2.06, 0.5);
    const peaks = this.noise.ridged2(wx * 0.0012 - 7.3, wz * 0.0012 + 4.8, 4, 2.1, 0.5);
    const detail = this.noise.fbm2(wx * 0.0068 + 11.2, wz * 0.0068 - 2.9, 3, 2.0, 0.48);

    // Gentle rolling central valley surrounded by dramatic alpine peaks on the horizon
    let h = 11.5 + (hills - 0.32) * 34.0 + (detail - 0.5) * 5.2;
    h += mountainRing * (peaks * this.maxElevation * 0.96 + 24.0);

    // Scenic twin lookout ridges framing the central valley
    const northPeak = Math.exp(-Math.pow(Math.hypot(wx + 240, wz + 580) / 320, 2)) * 125.0;
    const eastPeak = Math.exp(-Math.pow(Math.hypot(wx - 540, wz + 310) / 360, 2)) * 145.0;
    h += northPeak + eastPeak;

    // Carve winding glacial river through the valley
    const rcx = this.riverCenterX(wz);
    const distR = Math.abs(wx - rcx);
    const rHalf = this.cfg.riverHalfWidthMeters;
    const carve = 1.0 - smoothstep(rHalf * 0.55, rHalf * 2.6, distR);
    h = lerp(h, this.waterLevel - 5.2, carve * (1.0 - mountainRing * 0.55));

    return h;
  }

  sampleHeight(wx, wz) {
    const gxF = ((wx + this.halfSpan) / this.spanMeters) * this.gridRes;
    const gzF = ((wz + this.halfSpan) / this.spanMeters) * this.gridRes;
    const ix = clamp(Math.floor(gxF), 0, this.gridRes - 1);
    const iz = clamp(Math.floor(gzF), 0, this.gridRes - 1);
    const fx = clamp(gxF - ix, 0, 1);
    const fz = clamp(gzF - iz, 0, 1);
    const stride = this.gridRes + 1;
    const h00 = this.heights[iz * stride + ix];
    const h10 = this.heights[iz * stride + ix + 1];
    const h01 = this.heights[(iz + 1) * stride + ix];
    const h11 = this.heights[(iz + 1) * stride + ix + 1];
    return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
  }

  sampleSlope(wx, wz) {
    const eps = 3.0;
    const hL = this.sampleHeight(wx - eps, wz);
    const hR = this.sampleHeight(wx + eps, wz);
    const hD = this.sampleHeight(wx, wz - eps);
    const hU = this.sampleHeight(wx, wz + eps);
    const gx = (hR - hL) / (2 * eps);
    const gz = (hU - hD) / (2 * eps);
    const ny = 1 / Math.hypot(gx, 1, gz);
    return 1 - ny;
  }

  buildGeometry(tileScale) {
    const res = this.gridRes;
    const stride = res + 1;
    const step = this.spanMeters / res;
    const vertCount = stride * stride;
    // pos(3), normal(3), uv(2), riverDistNorm(1)
    const vertexData = new Float32Array(vertCount * 9);
    const indices = new Uint32Array(res * res * 6);

    for (let gz = 0; gz <= res; gz++) {
      const wz = -this.halfSpan + gz * step;
      const rcx = this.riverCenterX(wz);
      for (let gx = 0; gx <= res; gx++) {
        const wx = -this.halfSpan + gx * step;
        const h = this.heights[gz * stride + gx];
        const hL = this.heights[gz * stride + Math.max(0, gx - 1)];
        const hR = this.heights[gz * stride + Math.min(res, gx + 1)];
        const hD = this.heights[Math.max(0, gz - 1) * stride + gx];
        const hU = this.heights[Math.min(res, gz + 1) * stride + gx];

        let nx = (hL - hR) / (2 * step);
        let ny = 1.0;
        let nz = (hD - hU) / (2 * step);
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        const bankProx = 1.0 - smoothstep(this.cfg.riverHalfWidthMeters * 0.8, this.cfg.riverHalfWidthMeters * 3.0, Math.abs(wx - rcx));
        const base = (gz * stride + gx) * 9;
        vertexData[base] = wx;
        vertexData[base + 1] = h;
        vertexData[base + 2] = wz;
        vertexData[base + 3] = nx;
        vertexData[base + 4] = ny;
        vertexData[base + 5] = nz;
        vertexData[base + 6] = wx * tileScale;
        vertexData[base + 7] = wz * tileScale;
        vertexData[base + 8] = bankProx;
      }
    }

    let ptr = 0;
    for (let gz = 0; gz < res; gz++) {
      for (let gx = 0; gx < res; gx++) {
        const i0 = gz * stride + gx;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        indices[ptr++] = i0;
        indices[ptr++] = i2;
        indices[ptr++] = i1;
        indices[ptr++] = i1;
        indices[ptr++] = i2;
        indices[ptr++] = i3;
      }
    }

    return { vertexData, indices };
  }
}
