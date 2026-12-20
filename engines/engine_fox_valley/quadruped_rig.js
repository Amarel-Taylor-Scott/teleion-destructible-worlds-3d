/**
 * ArticulatedQuadrupedRig: Procedural multi-part sculpted 3D quadruped character builder
 * and velocity-reactive hierarchical gait/leap/tail-sway animation solver.
 * Domain-agnostic bone hierarchy and stylized anatomical silhouettes.
 */

import { Mat4, TWO_PI, clamp, damp, lerp } from "./math_primitives.js";

/**
 * Reusable geometry builder producing flat/smooth vertex buffers with RGBA vertex tints
 * (RGB = base albedo multiplier, A = emissive boost).
 */
export class PolyMeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.tints = [];
    this.indices = [];
  }

  _push(px, py, pz, nx, ny, nz, u, v, tint) {
    const idx = this.positions.length / 3;
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.tints.push(tint[0], tint[1], tint[2], tint[3] ?? 0);
    return idx;
  }

  addTri(p0, p1, p2, tint = [1, 1, 1, 0], uv0 = [0, 0], uv1 = [1, 0], uv2 = [0.5, 1]) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const i0 = this._push(p0[0], p0[1], p0[2], nx, ny, nz, uv0[0], uv0[1], tint);
    const i1 = this._push(p1[0], p1[1], p1[2], nx, ny, nz, uv1[0], uv1[1], tint);
    const i2 = this._push(p2[0], p2[1], p2[2], nx, ny, nz, uv2[0], uv2[1], tint);
    this.indices.push(i0, i1, i2);
  }

  addQuad(p0, p1, p2, p3, tint = [1, 1, 1, 0], u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const i0 = this._push(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, tint);
    const i1 = this._push(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, tint);
    const i2 = this._push(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, tint);
    const i3 = this._push(p3[0], p3[1], p3[2], nx, ny, nz, u0, v1, tint);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  addBox(cx, cy, cz, sx, sy, sz, tint = [1, 1, 1, 0]) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], tint);
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], tint);
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], tint);
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], tint);
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], tint);
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], tint);
  }

  /**
   * Loft a multi-ring sculptural capsule/tube along the Z axis (ideal for organic torso, snout, tail).
   * rings: Array of { z, yOffset, rx, ry, tint }
   */
  addLoftedProfileZ(rings, sides = 8, capStart = true, capEnd = true) {
    const ringPts = [];
    for (let r = 0; r < rings.length; r++) {
      const cfg = rings[r];
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TWO_PI + Math.PI / sides;
        const x = Math.cos(a) * cfg.rx;
        const y = (cfg.yOffset || 0) + Math.sin(a) * cfg.ry;
        pts.push([x, y, cfg.z]);
      }
      ringPts.push({ pts, tint: cfg.tint, yOffset: cfg.yOffset || 0, z: cfg.z });
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const a = ringPts[r];
      const b = ringPts[r + 1];
      const tint = b.tint || a.tint;
      for (let i = 0; i < sides; i++) {
        const ni = (i + 1) % sides;
        this.addQuad(a.pts[i], a.pts[ni], b.pts[ni], b.pts[i], tint, i / sides, r / rings.length, (i + 1) / sides, (r + 1) / rings.length);
      }
    }
    if (capStart && rings.length > 0) {
      const first = ringPts[0];
      const center = [0, first.yOffset, first.z];
      for (let i = 0; i < sides; i++) {
        const ni = (i + 1) % sides;
        this.addTri(center, first.pts[ni], first.pts[i], first.tint);
      }
    }
    if (capEnd && rings.length > 0) {
      const last = ringPts[ringPts.length - 1];
      const center = [0, last.yOffset, last.z];
      for (let i = 0; i < sides; i++) {
        const ni = (i + 1) % sides;
        this.addTri(center, last.pts[i], last.pts[ni], last.tint);
      }
    }
  }

  /**
   * Loft a vertical tapered prism/cone along Y.
   */
  addTaperedPrismY(cx, y0, y1, cz, r0x, r0z, r1x, r1z, sides = 8, tint = [1, 1, 1, 0], capBottom = true, capTop = true) {
    const bot = [];
    const top = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TWO_PI;
      const ca = Math.cos(a), sa = Math.sin(a);
      bot.push([cx + ca * r0x, y0, cz + sa * r0z]);
      top.push([cx + ca * r1x, y1, cz + sa * r1z]);
    }
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      this.addQuad(bot[i], top[i], top[ni], bot[ni], tint, i / sides, 0, (i + 1) / sides, 1);
    }
    if (capTop && (r1x > 1e-4 || r1z > 1e-4)) {
      const c = [cx, y1, cz];
      for (let i = 0; i < sides; i++) {
        this.addTri(c, top[(i + 1) % sides], top[i], tint);
      }
    }
    if (capBottom && (r0x > 1e-4 || r0z > 1e-4)) {
      const c = [cx, y0, cz];
      for (let i = 0; i < sides; i++) {
        this.addTri(c, bot[i], bot[(i + 1) % sides], tint);
      }
    }
  }

  addIcoSphere(cx, cy, cz, rx, ry, rz, tint = [1, 1, 1, 0], latSegs = 6, lonSegs = 10) {
    for (let lat = 0; lat < latSegs; lat++) {
      const th0 = (lat / latSegs) * Math.PI;
      const th1 = ((lat + 1) / latSegs) * Math.PI;
      const y0 = Math.cos(th0), s0 = Math.sin(th0);
      const y1 = Math.cos(th1), s1 = Math.sin(th1);
      for (let lon = 0; lon < lonSegs; lon++) {
        const ph0 = (lon / lonSegs) * TWO_PI;
        const ph1 = ((lon + 1) / lonSegs) * TWO_PI;
        const p0 = [cx + Math.cos(ph0) * s0 * rx, cy + y0 * ry, cz + Math.sin(ph0) * s0 * rz];
        const p1 = [cx + Math.cos(ph1) * s0 * rx, cy + y0 * ry, cz + Math.sin(ph1) * s0 * rz];
        const p2 = [cx + Math.cos(ph1) * s1 * rx, cy + y1 * ry, cz + Math.sin(ph1) * s1 * rz];
        const p3 = [cx + Math.cos(ph0) * s1 * rx, cy + y1 * ry, cz + Math.sin(ph0) * s1 * rz];
        if (lat === 0) {
          this.addTri(p0, p3, p2, tint);
        } else if (lat === latSegs - 1) {
          this.addTri(p0, p2, p1, tint);
        } else {
          this.addQuad(p0, p3, p2, p1, tint);
        }
      }
    }
  }

  build() {
    const useUint32 = (this.positions.length / 3) > 65535;
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      tints: new Float32Array(this.tints),
      indices: useUint32 ? new Uint32Array(this.indices) : new Uint16Array(this.indices)
    };
  }
}

/**
 * Generates multi-part sculpted meshes for the stylized quadruped protagonist.
 * Local forward axis is +Z, up is +Y.
 */
export function buildQuadrupedPartMeshes(palette) {
  const furPrimary = [...palette.furPrimary, 0.04];
  const furHighlight = [...palette.furHighlight, 0.06];
  const furCream = [...palette.furCream, 0.08];
  const furDark = [...palette.furDark, 0.0];
  const eyeGlow = [...palette.eyeGlow, 0.65];

  // 1. Torso + plush cream chest ruff + tapered neck base
  const torso = new PolyMeshBuilder();
  torso.addLoftedProfileZ([
    { z: -0.92, yOffset: 0.02, rx: 0.14, ry: 0.14, tint: furPrimary },
    { z: -0.68, yOffset: 0.06, rx: 0.36, ry: 0.34, tint: furPrimary },
    { z: -0.25, yOffset: 0.02, rx: 0.33, ry: 0.31, tint: furHighlight },
    { z: 0.25, yOffset: 0.05, rx: 0.39, ry: 0.38, tint: furPrimary },
    { z: 0.66, yOffset: 0.12, rx: 0.42, ry: 0.42, tint: furPrimary },
    { z: 0.88, yOffset: 0.20, rx: 0.28, ry: 0.30, tint: furHighlight }
  ], 10, true, true);
  // Cream chest ruff & underbelly
  torso.addLoftedProfileZ([
    { z: -0.45, yOffset: -0.22, rx: 0.18, ry: 0.12, tint: furCream },
    { z: 0.15, yOffset: -0.22, rx: 0.24, ry: 0.16, tint: furCream },
    { z: 0.68, yOffset: -0.10, rx: 0.34, ry: 0.26, tint: furCream },
    { z: 0.96, yOffset: 0.06, rx: 0.22, ry: 0.22, tint: furCream },
    { z: 1.06, yOffset: 0.14, rx: 0.08, ry: 0.08, tint: furCream }
  ], 8, true, true);
  // Subtle cream neck-collar tuft
  torso.addTaperedPrismY(0, 0.24, 0.56, 0.72, 0.26, 0.26, 0.18, 0.20, 8, furPrimary, true, true);

  // 2. Sculpted Head (pivot at back of skull/neck joint)
  const head = new PolyMeshBuilder();
  // Cranium & cheeks
  head.addLoftedProfileZ([
    { z: -0.26, yOffset: 0.02, rx: 0.22, ry: 0.20, tint: furPrimary },
    { z: 0.0, yOffset: 0.04, rx: 0.36, ry: 0.28, tint: furPrimary },
    { z: 0.24, yOffset: 0.0, rx: 0.30, ry: 0.22, tint: furHighlight },
    { z: 0.56, yOffset: -0.05, rx: 0.15, ry: 0.12, tint: furPrimary },
    { z: 0.82, yOffset: -0.07, rx: 0.07, ry: 0.06, tint: furCream }
  ], 10, true, true);
  // Cream lower jaw & cheek fluff
  head.addLoftedProfileZ([
    { z: -0.08, yOffset: -0.10, rx: 0.34, ry: 0.14, tint: furCream },
    { z: 0.18, yOffset: -0.11, rx: 0.32, ry: 0.12, tint: furCream },
    { z: 0.52, yOffset: -0.12, rx: 0.14, ry: 0.08, tint: furCream },
    { z: 0.76, yOffset: -0.11, rx: 0.05, ry: 0.04, tint: furCream }
  ], 8, true, true);
  // Glossy dark nose tip
  head.addIcoSphere(0, -0.05, 0.84, 0.075, 0.065, 0.07, furDark, 4, 6);
  // Expressive eyes (amber-gold gleam on dark sockets)
  head.addIcoSphere(-0.21, 0.08, 0.26, 0.06, 0.06, 0.055, furDark, 4, 6);
  head.addIcoSphere(0.21, 0.08, 0.26, 0.06, 0.06, 0.055, furDark, 4, 6);
  head.addIcoSphere(-0.23, 0.095, 0.295, 0.025, 0.025, 0.025, eyeGlow, 3, 5);
  head.addIcoSphere(0.23, 0.095, 0.295, 0.025, 0.025, 0.025, eyeGlow, 3, 5);

  // 3. Articulated Pointed Ear (pivot at ear base, extends +Y)
  const ear = new PolyMeshBuilder();
  // Outer orange ear cone
  ear.addTaperedPrismY(0, 0.0, 0.30, 0.0, 0.14, 0.09, 0.06, 0.045, 6, furPrimary, true, false);
  // Dark charcoal pointed tip
  ear.addTaperedPrismY(0, 0.30, 0.46, 0.0, 0.06, 0.045, 0.008, 0.008, 6, furDark, false, true);
  // Warm cream inner facet
  ear.addTaperedPrismY(0, 0.04, 0.28, 0.045, 0.08, 0.03, 0.02, 0.015, 5, furCream, false, true);

  // 4. Upper Leg (pivot at hip/shoulder, extends -Y)
  const upperLeg = new PolyMeshBuilder();
  upperLeg.addTaperedPrismY(0, -0.44, 0.04, 0, 0.095, 0.11, 0.14, 0.16, 7, furPrimary, true, true);

  // 5. Lower Leg + Dark Sock & Paw (pivot at knee, extends -Y)
  const lowerLeg = new PolyMeshBuilder();
  lowerLeg.addTaperedPrismY(0, -0.42, 0.02, 0, 0.065, 0.075, 0.088, 0.095, 7, furDark, true, true);
  // Paw pad extending slightly forward (+Z)
  lowerLeg.addIcoSphere(0, -0.43, 0.055, 0.08, 0.055, 0.115, furDark, 4, 6);

  // 6. Tail Segment (pivot at z=0, extends along -Z; rings ordered increasing Z for outward normals)
  const tailOrange = new PolyMeshBuilder();
  tailOrange.addLoftedProfileZ([
    { z: -0.40, yOffset: 0, rx: 0.23, ry: 0.22, tint: furPrimary },
    { z: -0.18, yOffset: 0, rx: 0.27, ry: 0.26, tint: furHighlight },
    { z: 0.04, yOffset: 0, rx: 0.17, ry: 0.17, tint: furPrimary }
  ], 8, true, true);

  // 7. Fluffy White-Tipped Tail End Segment
  const tailTip = new PolyMeshBuilder();
  tailTip.addLoftedProfileZ([
    { z: -0.46, yOffset: 0, rx: 0.04, ry: 0.04, tint: furCream },
    { z: -0.20, yOffset: 0, rx: 0.19, ry: 0.18, tint: furCream },
    { z: 0.04, yOffset: 0, rx: 0.23, ry: 0.22, tint: furCream }
  ], 8, true, true);

  return {
    torso: torso.build(),
    head: head.build(),
    ear: ear.build(),
    upperLeg: upperLeg.build(),
    lowerLeg: lowerLeg.build(),
    tailOrange: tailOrange.build(),
    tailTip: tailTip.build()
  };
}

/**
 * Hierarchical animation state and matrix generator for the articulated quadruped.
 */
export class ArticulatedQuadrupedRig {
  constructor(rigCfg) {
    this.cfg = rigCfg;
    this.gaitPhase = 0;
    this.earTimer = 0;
    this.tailYawAngles = new Float32Array(rigCfg.tailSegments);
    this.tailPitchAngles = new Float32Array(rigCfg.tailSegments);
    this.prevYaw = 0;
    this.smoothTurnRate = 0;
    this.smoothGroundPitch = 0;
    this.dashGlow = 0;

    // Preallocated scratch matrices
    this._rootMat = Mat4.create();
    this._localMat = Mat4.create();
    this._headMat = Mat4.create();
    this._tmpMat = Mat4.create();
  }

  reset(yaw = 0) {
    this.gaitPhase = 0;
    this.earTimer = 0;
    this.tailYawAngles.fill(0);
    this.tailPitchAngles.fill(0);
    this.prevYaw = yaw;
    this.smoothTurnRate = 0;
    this.smoothGroundPitch = 0;
    this.dashGlow = 0;
  }

  update(dt, state) {
    const c = this.cfg;
    const speed = state.horizontalSpeed;
    const speedNorm = clamp(speed / Math.max(1e-3, c.gallopSpeed), 0, 1.5);
    const freq = lerp(c.trotGaitFreq, c.gallopGaitFreq, clamp(speedNorm, 0, 1));
    if (state.grounded) {
      this.gaitPhase += dt * (speed > 0.4 ? freq * (0.45 + 0.65 * speedNorm) : 2.1);
    } else {
      this.gaitPhase += dt * 4.2;
    }
    this.earTimer += dt;

    let dYaw = state.yaw - this.prevYaw;
    while (dYaw > Math.PI) dYaw -= TWO_PI;
    while (dYaw < -Math.PI) dYaw += TWO_PI;
    this.prevYaw = state.yaw;
    const instTurnRate = dYaw / Math.max(dt, 1e-4);
    this.smoothTurnRate = damp(this.smoothTurnRate, clamp(instTurnRate, -5.0, 5.0), 8.5, dt);
    this.smoothGroundPitch = damp(this.smoothGroundPitch, state.groundPitch || 0, c.slopeAlignRate, dt);
    this.dashGlow = damp(this.dashGlow, state.dashing ? 1.0 : 0.0, 9.0, dt);

    // Multi-segment tail wave propagation with velocity lag & jump lift
    const nSeg = c.tailSegments;
    const sway = Math.sin(this.earTimer * c.tailSwayFreq + this.gaitPhase * 0.5) * c.tailSwayAmp * (0.55 + 0.5 * speedNorm);
    const targetBaseYaw = clamp(-this.smoothTurnRate * c.tailTurnLag + sway, -0.75, 0.75);
    const airLift = state.grounded ? 0.14 + 0.10 * Math.sin(this.gaitPhase) * speedNorm : clamp(-state.vy * 0.04 + c.tailJumpLift, -0.35, 0.65);

    this.tailYawAngles[0] = damp(this.tailYawAngles[0], targetBaseYaw, 11.0, dt);
    this.tailPitchAngles[0] = damp(this.tailPitchAngles[0], airLift, 10.0, dt);
    for (let i = 1; i < nSeg; i++) {
      const followRate = 12.0 - i * 1.1;
      const segWave = Math.sin(this.earTimer * c.tailSwayFreq - i * 0.65) * c.tailSwayAmp * 0.45;
      this.tailYawAngles[i] = damp(this.tailYawAngles[i], this.tailYawAngles[i - 1] * 0.78 + segWave, followRate, dt);
      this.tailPitchAngles[i] = damp(this.tailPitchAngles[i], this.tailPitchAngles[i - 1] * 0.65 + (i * 0.04), followRate, dt);
    }
  }

  /**
   * Emits articulated part draw commands: Array of { part, matrix, emissiveBoost }
   */
  computePartTransforms(state) {
    const c = this.cfg;
    const speedNorm = clamp(state.horizontalSpeed / Math.max(1e-3, c.gallopSpeed), 0, 1.4);
    const isGallop = speedNorm > 0.55;
    const bounce = state.grounded
      ? Math.abs(Math.sin(this.gaitPhase)) * c.bodyBounceAmp * clamp(speedNorm, 0, 1.1)
      : 0.08;
    const spinePitch = state.grounded
      ? this.smoothGroundPitch + Math.sin(this.gaitPhase) * c.spinePitchAmp * clamp(speedNorm, 0, 1.15)
      : clamp(-state.vy * c.airPitchScale, -0.52, 0.46);
    const bankRoll = clamp(-this.smoothTurnRate * 0.095, -0.28, 0.28);

    // Root torso matrix (positioned at hip height ~0.94 above ground)
    const rootY = state.y + 0.92 + bounce;
    Mat4.fromTranslationRotationScale(
      this._rootMat,
      state.x, rootY, state.z,
      spinePitch, state.yaw, bankRoll,
      1.0, 1.0, 1.0
    );

    const out = [];
    const glow = this.dashGlow * 0.55;

    // 1. Torso
    out.push({ part: "torso", matrix: Mat4.copy(Mat4.create(), this._rootMat), emissiveBoost: glow });

    // 2. Head (counter-stabilized slightly against spine pitch, looking gently into turns)
    const headYaw = clamp(this.smoothTurnRate * 0.14, -0.45, 0.45);
    const headPitch = -spinePitch * 0.48 + Math.sin(this.gaitPhase * 0.5) * 0.05;
    Mat4.fromTranslationRotationScale(this._localMat, 0, 0.56, 0.78, headPitch, headYaw, 0, 1, 1, 1);
    Mat4.multiply(this._headMat, this._rootMat, this._localMat);
    out.push({ part: "head", matrix: Mat4.copy(Mat4.create(), this._headMat), emissiveBoost: glow * 0.7 });

    // 3. Left & Right Pointed Ears (independent subtle twitch!)
    const twitchL = Math.pow(Math.max(0, Math.sin(this.earTimer * c.earTwitchFreq)), 8) * c.earTwitchAmp;
    const twitchR = Math.pow(Math.max(0, Math.sin(this.earTimer * (c.earTwitchFreq * 1.37) + 1.9)), 8) * c.earTwitchAmp;
    const earSpecs = [
      { x: -0.20, rz: 0.26 + twitchL, rx: -0.10 + speedNorm * 0.18 },
      { x: 0.20, rz: -0.26 - twitchR, rx: -0.10 + speedNorm * 0.18 }
    ];
    for (const e of earSpecs) {
      const m = Mat4.create();
      Mat4.fromTranslationRotationScale(this._localMat, e.x, 0.22, -0.02, e.rx, 0, e.rz, 1, 1, 1);
      Mat4.multiply(m, this._headMat, this._localMat);
      out.push({ part: "ear", matrix: m, emissiveBoost: glow * 0.6 });
    }

    // 4. Four Articulated Two-Segment Legs (front-left, front-right, back-left, back-right)
    // Gallop pairs front vs hind with slight lead offset; trot alternates diagonals
    const legs = [
      { x: -0.26, y: -0.08, z: 0.56, isFront: true, phaseOffset: isGallop ? 0.0 : 0.0 },
      { x: 0.26, y: -0.08, z: 0.56, isFront: true, phaseOffset: isGallop ? 0.48 : Math.PI },
      { x: -0.24, y: -0.06, z: -0.56, isFront: false, phaseOffset: isGallop ? Math.PI : Math.PI },
      { x: 0.24, y: -0.06, z: -0.56, isFront: false, phaseOffset: isGallop ? Math.PI + 0.48 : 0.0 }
    ];

    for (const leg of legs) {
      let hipPitch = 0;
      let kneePitch = 0;
      if (state.grounded) {
        const ph = this.gaitPhase + leg.phaseOffset;
        const amp = c.legSwingAmp * clamp(speedNorm, 0.08, 1.15);
        hipPitch = Math.sin(ph) * amp;
        // Knee bends dynamically during recovery swing
        const bend = Math.max(0, -Math.cos(ph)) * c.kneeBendAmp * clamp(speedNorm, 0.05, 1.15);
        kneePitch = leg.isFront ? bend : -bend * 0.85;
      } else {
        // Expressive stretched mid-air leap silhouette
        hipPitch = leg.isFront ? -0.74 : 0.78;
        kneePitch = leg.isFront ? 0.42 : -0.36;
      }

      const upperMat = Mat4.create();
      Mat4.fromTranslationRotationScale(this._localMat, leg.x, leg.y, leg.z, hipPitch, 0, 0, 1, 1, 1);
      Mat4.multiply(upperMat, this._rootMat, this._localMat);
      out.push({ part: "upperLeg", matrix: upperMat, emissiveBoost: glow * 0.4 });

      const lowerMat = Mat4.create();
      Mat4.fromTranslationRotationScale(this._localMat, 0, -0.40, 0, kneePitch, 0, 0, 1, 1, 1);
      Mat4.multiply(lowerMat, upperMat, this._localMat);
      out.push({ part: "lowerLeg", matrix: lowerMat, emissiveBoost: glow * 0.3 });
    }

    // 5. Multi-Segment Articulated Fluffy White-Tipped Tail (chained parent -> child bones)
    let parentMat = Mat4.create();
    Mat4.fromTranslationRotationScale(this._localMat, 0, 0.14, -0.84, 0, 0, 0, 1, 1, 1);
    Mat4.multiply(parentMat, this._rootMat, this._localMat);

    const nSeg = c.tailSegments;
    const scaleProfile = [0.76, 1.02, 1.14, 1.04, 0.92];
    for (let i = 0; i < nSeg; i++) {
      const s = scaleProfile[i] ?? 0.9;
      const segMat = Mat4.create();
      Mat4.fromTranslationRotationScale(
        this._localMat,
        0, 0, i === 0 ? 0 : -0.34,
        this.tailPitchAngles[i], this.tailYawAngles[i], 0,
        s, s, 1.0
      );
      Mat4.multiply(segMat, parentMat, this._localMat);
      const isWhiteTip = i >= nSeg - 2;
      out.push({
        part: isWhiteTip ? "tailTip" : "tailOrange",
        matrix: segMat,
        emissiveBoost: isWhiteTip ? glow * 0.95 + 0.06 : glow * 0.65
      });
      // Unscaled joint frame for child segment
      const nextParent = Mat4.create();
      Mat4.fromTranslationRotationScale(
        this._localMat,
        0, 0, i === 0 ? 0 : -0.34,
        this.tailPitchAngles[i], this.tailYawAngles[i], 0,
        1, 1, 1
      );
      Mat4.multiply(nextParent, parentMat, this._localMat);
      parentMat = nextParent;
    }

    return out;
  }
}
