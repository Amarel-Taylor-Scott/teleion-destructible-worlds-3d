/**
 * Teleion WebGL2 PBR-Inspired Renderer, Multi-Pass Bloom Pipeline, and Procedural 3D Mesh Factory.
 * Strictly domain-agnostic rendering primitives (#version 300 es, GPU instancing, HDR FBO bloom, ACES Filmic).
 */

import { Vec3, Mat4, TWO_PI, clamp } from "./math3d.js";

class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.tints = [];
    this.indices = [];
  }

  _pushVertex(px, py, pz, nx, ny, nz, u, v, tint) {
    const idx = this.positions.length / 3;
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.tints.push(tint[0], tint[1], tint[2], tint[3]);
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
    const i0 = this._pushVertex(p0[0], p0[1], p0[2], nx, ny, nz, uv0[0], uv0[1], tint);
    const i1 = this._pushVertex(p1[0], p1[1], p1[2], nx, ny, nz, uv1[0], uv1[1], tint);
    const i2 = this._pushVertex(p2[0], p2[1], p2[2], nx, ny, nz, uv2[0], uv2[1], tint);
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
    const i0 = this._pushVertex(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, tint);
    const i1 = this._pushVertex(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, tint);
    const i2 = this._pushVertex(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, tint);
    const i3 = this._pushVertex(p3[0], p3[1], p3[2], nx, ny, nz, u0, v1, tint);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  addBox(cx, cy, cz, sx, sy, sz, tint = [1, 1, 1, 0]) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // +Z front
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], tint);
    // -Z back
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], tint);
    // +X right
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], tint);
    // -X left
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], tint);
    // +Y top
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], tint);
    // -Y bottom
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], tint);
  }

  addTaperedPrism(cx, y0, y1, cz, r0x, r0z, r1x, r1z, sides = 8, tint = [1, 1, 1, 0], capBottom = true, capTop = true, angleOffset = 0) {
    const bot = [];
    const top = [];
    for (let i = 0; i < sides; i++) {
      const a = angleOffset + (i / sides) * TWO_PI;
      const ca = Math.cos(a), sa = Math.sin(a);
      bot.push([cx + ca * r0x, y0, cz + sa * r0z]);
      top.push([cx + ca * r1x, y1, cz + sa * r1z]);
    }
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      const u0 = i / sides;
      const u1 = (i + 1) / sides;
      this.addQuad(bot[i], top[i], top[ni], bot[ni], tint, u0, 0, u1, 1);
    }
    if (capTop && (r1x > 1e-4 || r1z > 1e-4)) {
      const centerTop = [cx, y1, cz];
      for (let i = 0; i < sides; i++) {
        const ni = (i + 1) % sides;
        this.addTri(centerTop, top[ni], top[i], tint);
      }
    }
    if (capBottom && (r0x > 1e-4 || r0z > 1e-4)) {
      const centerBot = [cx, y0, cz];
      for (let i = 0; i < sides; i++) {
        const ni = (i + 1) % sides;
        this.addTri(centerBot, bot[i], bot[ni], tint);
      }
    }
  }

  addTorusRing(cx, cy, cz, majorR, minorR, majorSegs, minorSegs, tint, tiltX = 0, tiltZ = 0) {
    const cosX = Math.cos(tiltX), sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ), sinZ = Math.sin(tiltZ);
    const ringPoint = (u, v) => {
      const cu = Math.cos(u), su = Math.sin(u);
      const cv = Math.cos(v), sv = Math.sin(v);
      let x = (majorR + minorR * cv) * cu;
      let y = minorR * sv;
      let z = (majorR + minorR * cv) * su;
      // tilt X then Z
      const y1 = y * cosX - z * sinX;
      const z1 = y * sinX + z * cosX;
      const x2 = x * cosZ - y1 * sinZ;
      const y2 = x * sinZ + y1 * cosZ;
      return [cx + x2, cy + y2, cz + z1];
    };
    for (let i = 0; i < majorSegs; i++) {
      const u0 = (i / majorSegs) * TWO_PI;
      const u1 = ((i + 1) / majorSegs) * TWO_PI;
      for (let j = 0; j < minorSegs; j++) {
        const v0 = (j / minorSegs) * TWO_PI;
        const v1 = ((j + 1) / minorSegs) * TWO_PI;
        const p0 = ringPoint(u0, v0);
        const p1 = ringPoint(u1, v0);
        const p2 = ringPoint(u1, v1);
        const p3 = ringPoint(u0, v1);
        this.addQuad(p0, p3, p2, p1, tint, i / majorSegs, j / minorSegs, (i + 1) / majorSegs, (j + 1) / minorSegs);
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
 * Domain-agnostic procedural 3D geometry builders with multi-material vertex tint + emissive encoding.
 */
export const ProceduralMeshFactory = {
  /**
   * Sleek beveled delta hull with swept wings, recessed canopy, dorsal glow spine, and twin rear thrusters.
   * Local +Z is forward, +Y is up.
   */
  buildSweptHull() {
    const mb = new MeshBuilder();
    const hullDark = [0.16, 0.20, 0.28, 0.01];
    const hullLight = [0.46, 0.52, 0.64, 0.02];
    const canopy = [0.06, 0.22, 0.38, 0.28];
    const neonTrim = [0.85, 0.95, 1.0, 1.45];
    const thrusterCore = [0.95, 1.0, 1.0, 2.2];

    // Forward nose cone pyramid pointing +Z
    const nose = [0, 0.06, 2.55];
    const fTL = [-0.42, 0.34, 0.65], fTR = [0.42, 0.34, 0.65];
    const fBL = [-0.55, -0.18, 0.55], fBR = [0.55, -0.18, 0.55];
    mb.addTri(nose, fTR, fTL, hullLight);
    mb.addTri(nose, fBR, fTR, hullDark);
    mb.addTri(nose, fTL, fBL, hullDark);
    mb.addTri(nose, fBL, fBR, hullDark);

    // Mid fuselage body
    const rTL = [-0.56, 0.42, -1.35], rTR = [0.56, 0.42, -1.35];
    const rBL = [-0.72, -0.22, -1.45], rBR = [0.72, -0.22, -1.45];
    mb.addQuad(fTL, fTR, rTR, rTL, hullLight);
    mb.addQuad(fTR, fBR, rBR, rTR, hullDark);
    mb.addQuad(fBL, fTL, rTL, rBL, hullDark);
    mb.addQuad(fBR, fBL, rBL, rBR, hullDark);
    mb.addQuad(rTL, rTR, rBR, rBL, hullDark);

    // Sculpted cockpit canopy ridge
    const cFront = [0, 0.42, 1.12];
    const cMidL = [-0.30, 0.56, 0.25], cMidR = [0.30, 0.56, 0.25];
    const cBackL = [-0.36, 0.46, -0.78], cBackR = [0.36, 0.46, -0.78];
    mb.addTri(cFront, cMidR, cMidL, canopy);
    mb.addQuad(cMidL, cMidR, cBackR, cBackL, canopy);
    mb.addTri(cFront, fTR, cMidR, canopy);
    mb.addTri(cFront, cMidL, fTL, canopy);

    // Glowing dorsal energy spine
    mb.addBox(0, 0.50, -0.35, 0.10, 0.14, 1.85, neonTrim);

    // Swept left & right delta wings + glowing wingtip strips
    for (const s of [-1, 1]) {
      const rootF = [s * 0.44, 0.08, 0.85];
      const rootB = [s * 0.68, 0.08, -1.35];
      const tipF = [s * 1.78, -0.06, -0.65];
      const tipB = [s * 1.92, -0.08, -1.48];
      const rootFB = [s * 0.44, -0.14, 0.85];
      const rootBB = [s * 0.68, -0.14, -1.35];
      const tipFB = [s * 1.78, -0.18, -0.65];
      const tipBB = [s * 1.92, -0.20, -1.48];
      if (s > 0) {
        mb.addQuad(rootF, tipF, tipB, rootB, hullLight);
        mb.addQuad(rootBB, tipBB, tipFB, rootFB, hullDark);
        mb.addQuad(rootF, rootFB, tipFB, tipF, neonTrim);
        mb.addQuad(tipF, tipFB, tipBB, tipB, neonTrim);
        mb.addQuad(tipB, tipBB, rootBB, rootB, hullDark);
      } else {
        mb.addQuad(rootB, tipB, tipF, rootF, hullLight);
        mb.addQuad(rootFB, tipFB, tipBB, rootBB, hullDark);
        mb.addQuad(tipF, tipFB, rootFB, rootF, neonTrim);
        mb.addQuad(tipB, tipBB, tipFB, tipF, neonTrim);
        mb.addQuad(rootB, rootBB, tipBB, tipB, hullDark);
      }

      // Vertical angled twin tail fins
      mb.addBox(s * 0.86, 0.44, -1.16, 0.10, 0.68, 0.82, hullDark);
      mb.addBox(s * 0.86, 0.78, -1.24, 0.12, 0.08, 0.78, neonTrim);

      // Twin sculpted rear thruster housings + blazing cores
      mb.addBox(s * 0.42, 0.06, -1.56, 0.42, 0.34, 0.44, hullDark);
      mb.addBox(s * 0.42, 0.06, -1.78, 0.30, 0.22, 0.16, thrusterCore);
    }

    // Center intake underglow
    mb.addBox(0, -0.22, 0.1, 0.56, 0.06, 1.3, neonTrim);
    return mb.build();
  },

  /**
   * Articulated hover-exo tactical unit with armored torso, shoulder pauldrons,
   * twin forward plasma barrels, helm visor, and stabilizer energy wings.
   */
  buildArticulatedFrame() {
    const mb = new MeshBuilder();
    const armorDark = [0.16, 0.21, 0.30, 0.01];
    const armorLight = [0.54, 0.62, 0.74, 0.02];
    const accentGlow = [0.92, 0.98, 1.0, 1.55];
    const coreGlow = [1.0, 1.0, 1.0, 2.1];

    // Lower hover thruster skirt
    mb.addTaperedPrism(0, 0.18, 0.82, 0, 0.52, 0.46, 0.38, 0.34, 8, armorDark, true, true);
    mb.addTaperedPrism(0, 0.08, 0.20, 0, 0.44, 0.44, 0.30, 0.30, 8, coreGlow, true, false);

    // Sculpted upper torso + chest reactor
    mb.addTaperedPrism(0, 0.82, 1.72, 0, 0.44, 0.36, 0.68, 0.48, 6, armorLight, true, true, Math.PI / 6);
    mb.addBox(0, 1.32, 0.42, 0.36, 0.26, 0.16, coreGlow);

    // Armored helm + bright horizontal visor
    mb.addTaperedPrism(0, 1.74, 2.22, 0.05, 0.32, 0.34, 0.22, 0.26, 6, armorLight, true, true);
    mb.addBox(0, 1.98, 0.32, 0.42, 0.11, 0.14, coreGlow);

    // Shoulder pauldrons + twin forward emitter cannons + back stabilizer fins
    for (const s of [-1, 1]) {
      mb.addBox(s * 0.82, 1.56, 0.0, 0.48, 0.44, 0.62, armorDark);
      mb.addBox(s * 0.86, 1.76, 0.02, 0.44, 0.09, 0.56, accentGlow);

      // Twin forward mounted cannons
      mb.addBox(s * 0.88, 1.18, 0.55, 0.24, 0.24, 1.18, armorDark);
      mb.addBox(s * 0.88, 1.18, 1.16, 0.18, 0.18, 0.22, coreGlow);

      // Swept dorsal energy fins
      mb.addBox(s * 0.52, 1.52, -0.58, 0.12, 0.88, 0.52, armorDark);
      mb.addBox(s * 0.56, 1.62, -0.78, 0.08, 0.78, 0.18, accentGlow);
    }

    return mb.build();
  },

  /**
   * Razor-winged high-speed predator drone with swept-forward blades and central core.
   */
  buildSleekDart() {
    const mb = new MeshBuilder();
    const dark = [0.20, 0.16, 0.24, 0.05];
    const plate = [0.46, 0.38, 0.52, 0.08];
    const glow = [1.0, 1.0, 1.0, 3.2];

    mb.addTaperedPrism(0, 0.35, 1.05, 0, 0.52, 0.78, 0.22, 0.36, 6, plate, true, true);
    mb.addBox(0, 0.72, 0.66, 0.34, 0.22, 0.36, glow);

    for (const s of [-1, 1]) {
      // Swept-forward crescent razor wing
      const r0 = [s * 0.36, 0.72, -0.25];
      const r1 = [s * 0.36, 0.72, 0.48];
      const tip = [s * 1.48, 0.54, 1.25];
      const back = [s * 1.18, 0.54, -0.55];
      if (s > 0) {
        mb.addQuad(r0, back, tip, r1, dark);
        mb.addQuad(r1, tip, [tip[0], tip[1] - 0.14, tip[2]], [r1[0], r1[1] - 0.14, r1[2]], glow);
      } else {
        mb.addQuad(r1, tip, back, r0, dark);
        mb.addQuad([r1[0], r1[1] - 0.14, r1[2]], [tip[0], tip[1] - 0.14, tip[2]], tip, r1, glow);
      }
      mb.addBox(s * 0.92, 0.64, 0.25, 0.72, 0.12, 0.24, glow);
    }
    mb.addBox(0, 0.62, -0.72, 0.32, 0.26, 0.34, glow);
    return mb.build();
  },

  /**
   * Broad heavy armored hexagonal chassis with twin shoulder pylons and blazing furnace core.
   */
  buildHeavyChassis() {
    const mb = new MeshBuilder();
    const darkArmor = [0.22, 0.18, 0.28, 0.04];
    const midArmor = [0.46, 0.40, 0.54, 0.06];
    const furnace = [1.0, 1.0, 1.0, 3.6];

    // Heavy armored lower hull
    mb.addTaperedPrism(0, 0.15, 1.05, 0, 1.12, 1.02, 0.94, 0.88, 6, darkArmor, true, true);
    // Broad upper citadel carapace
    mb.addTaperedPrism(0, 1.05, 2.35, 0, 1.05, 0.94, 1.28, 1.02, 6, midArmor, true, true);
    // Blazing chest furnace slats
    mb.addBox(0, 1.55, 0.96, 0.86, 0.22, 0.24, furnace);
    mb.addBox(0, 1.92, 0.96, 0.68, 0.16, 0.24, furnace);
    // Armored brow crown
    mb.addTaperedPrism(0, 2.35, 2.86, 0.1, 0.62, 0.58, 0.38, 0.42, 6, darkArmor, true, true);
    mb.addBox(0, 2.58, 0.52, 0.54, 0.14, 0.2, furnace);

    for (const s of [-1, 1]) {
      // Towering shoulder armor pylons
      mb.addBox(s * 1.38, 1.86, 0.0, 0.64, 1.22, 1.04, darkArmor);
      mb.addBox(s * 1.42, 2.48, 0.0, 0.56, 0.16, 0.92, furnace);
      // Forward hammer arms
      mb.addBox(s * 1.42, 1.02, 0.68, 0.46, 0.54, 1.18, midArmor);
      mb.addBox(s * 1.42, 1.02, 1.30, 0.36, 0.36, 0.22, furnace);
    }
    return mb.build();
  },

  /**
   * Multi-ring articulated orbiter unit with faceted octahedron core and tilted glowing gyro rings.
   */
  buildArticulatedOrbiter() {
    const mb = new MeshBuilder();
    const metal = [0.28, 0.32, 0.42, 0.05];
    const glow = [1.0, 1.0, 1.0, 3.2];

    // Central faceted gem core
    mb.addTaperedPrism(0, 0.95, 1.75, 0, 0.62, 0.62, 0.01, 0.01, 6, glow, false, false);
    mb.addTaperedPrism(0, 0.15, 0.95, 0, 0.01, 0.01, 0.62, 0.62, 6, glow, false, false);

    // Two opposing tilted gyroscope rings
    mb.addTorusRing(0, 0.95, 0, 1.16, 0.11, 24, 6, glow, 0.48, 0.25);
    mb.addTorusRing(0, 0.95, 0, 1.42, 0.13, 24, 6, metal, -0.52, -0.32);

    // 4 cardinal floating armored shield petals
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TWO_PI;
      const px = Math.cos(a) * 1.34;
      const pz = Math.sin(a) * 1.34;
      mb.addBox(px, 0.95, pz, 0.32, 0.72, 0.32, metal);
      mb.addBox(px, 0.95, pz, 0.36, 0.16, 0.36, glow);
    }
    return mb.build();
  },

  /**
   * Faceted crystalline monolith spire with dark carved base, glowing conduit bands, and sharp crown.
   */
  buildFacetedCrystal() {
    const mb = new MeshBuilder();
    const stone = [0.16, 0.20, 0.28, 0.01];
    const highlight = [0.34, 0.42, 0.54, 0.03];
    const band = [0.95, 0.98, 1.0, 1.55];
    const crown = [0.42, 0.62, 0.74, 0.65];

    // Stepped base plinth
    mb.addTaperedPrism(0, 0.0, 0.65, 0, 1.32, 1.32, 1.08, 1.08, 6, stone, true, true);
    // Glowing lower conduit band
    mb.addTaperedPrism(0, 0.65, 0.86, 0, 1.10, 1.10, 1.08, 1.08, 6, band, false, false);
    // Main faceted monolith shaft
    mb.addTaperedPrism(0, 0.86, 3.65, 0, 1.04, 1.04, 0.72, 0.72, 6, highlight, false, false);
    // Glowing upper conduit band
    mb.addTaperedPrism(0, 3.65, 3.92, 0, 0.78, 0.78, 0.75, 0.75, 6, band, false, false);
    // Sharp crystalline spire crown
    mb.addTaperedPrism(0, 3.92, 5.45, 0, 0.72, 0.72, 0.02, 0.02, 6, crown, false, false);
    return mb.build();
  },

  /**
   * Architectural stepped megastructure tower designed for GPU instancing (pairs with detailMode 2 facade windows).
   * Unit height normalized roughly from y=0 to y=1 so scale.y sets building height cleanly.
   */
  buildSteppedTower() {
    const mb = new MeshBuilder();
    const body = [0.68, 0.74, 0.86, 0.02];
    const trim = [0.95, 0.98, 1.0, 1.15];

    // Lower wide base block (0..0.48)
    mb.addBox(0, 0.24, 0, 1.0, 0.48, 1.0, body);
    // Mid setback tier (0.48..0.82)
    mb.addBox(0, 0.65, 0, 0.78, 0.34, 0.78, body);
    // Upper crown tier (0.82..0.96)
    mb.addBox(0, 0.89, 0, 0.52, 0.14, 0.52, body);
    // Glowing crown collar
    mb.addBox(0, 0.825, 0, 0.82, 0.024, 0.82, trim);
    mb.addBox(0, 0.962, 0, 0.56, 0.022, 0.56, trim);
    // Rooftop antenna beacon spire
    mb.addBox(0, 1.02, 0, 0.07, 0.12, 0.07, trim);
    return mb.build();
  },

  /**
   * Grand chamfered arch portal with dual pylons, overhead bridge, and glowing inner halo ribbon.
   */
  buildPortalArch(spanHalfWidth = 10.5, height = 9.5) {
    const mb = new MeshBuilder();
    const frame = [0.24, 0.28, 0.38, 0.05];
    const glow = [1.0, 1.0, 1.0, 3.2];

    const w = spanHalfWidth;
    const h = height;
    const pillarW = 1.25;
    const depth = 1.45;

    for (const s of [-1, 1]) {
      // Base foot plinth
      mb.addBox(s * (w + 0.5), 0.7, 0, pillarW * 1.45, 1.4, depth * 1.4, frame);
      // Vertical pillar column
      mb.addBox(s * (w + 0.35), h * 0.46, 0, pillarW, h * 0.78, depth, frame);
      // Inner vertical glowing strip
      mb.addBox(s * (w - 0.32), h * 0.48, 0, 0.34, h * 0.82, 0.52, glow);
      // Angled corner shoulder
      mb.addBox(s * (w - 1.2), h * 0.92, 0, 2.8, 1.15, depth * 0.95, frame);
    }

    // Overhead cross-span arch bridge + glowing energy rib
    mb.addBox(0, h, 0, (w - 1.2) * 2, 1.1, depth * 0.9, frame);
    mb.addBox(0, h - 0.62, 0, (w - 0.4) * 2, 0.38, 0.56, glow);
    // Top center crest
    mb.addBox(0, h + 0.85, 0, 3.4, 0.42, 0.72, glow);
    return mb.build();
  },

  /**
   * Illuminated floor chevron pad (3 glowing raised arrows over a dark metallic plate).
   */
  buildChevronPad(width = 4.2, length = 7.6) {
    const mb = new MeshBuilder();
    const base = [0.14, 0.20, 0.30, 0.08];
    const glow = [1.0, 1.0, 1.0, 3.4];

    mb.addBox(0, 0.06, 0, width, 0.12, length, base);
    // Side framing strips
    mb.addBox(-width * 0.46, 0.14, 0, 0.22, 0.10, length * 0.96, glow);
    mb.addBox(width * 0.46, 0.14, 0, 0.22, 0.10, length * 0.96, glow);

    // 3 bold forward-pointing chevron arrows (+Z)
    for (let i = -1; i <= 1; i++) {
      const zOff = i * (length * 0.26);
      const yTop = 0.20;
      const tip = [0, yTop, zOff + 1.05];
      const leftOut = [-width * 0.36, yTop, zOff - 0.42];
      const rightOut = [width * 0.36, yTop, zOff - 0.42];
      const midIn = [0, yTop, zOff + 0.38];
      const leftIn = [-width * 0.36, yTop, zOff - 1.02];
      const rightIn = [width * 0.36, yTop, zOff - 1.02];
      mb.addQuad(leftIn, leftOut, tip, midIn, glow);
      mb.addQuad(midIn, tip, rightOut, rightIn, glow);
    }
    return mb.build();
  },

  /**
   * Faceted octahedron energy core with tilted thin luminous ring.
   */
  buildEnergyCore() {
    const mb = new MeshBuilder();
    const core = [1.0, 1.0, 1.0, 3.6];
    const ring = [1.0, 1.0, 1.0, 2.4];
    mb.addTaperedPrism(0, 0.0, 0.72, 0, 0.56, 0.56, 0.01, 0.01, 6, core, false, false);
    mb.addTaperedPrism(0, -0.72, 0.0, 0, 0.01, 0.01, 0.56, 0.56, 6, core, false, false);
    mb.addTorusRing(0, 0, 0, 0.88, 0.07, 20, 6, ring, 0.42, 0.2);
    return mb.build();
  },

  /**
   * Geodesic open hemisphere / blast wave dome for shockwave pulses and shields.
   */
  buildShockwaveDome(rings = 8, segs = 24) {
    const mb = new MeshBuilder();
    const glow = [1.0, 1.0, 1.0, 2.8];
    const ringPts = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * (Math.PI * 0.5);
      const y = Math.sin(phi);
      const rad = Math.cos(phi);
      const row = [];
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * TWO_PI;
        row.push([Math.cos(theta) * rad, y, Math.sin(theta) * rad]);
      }
      ringPts.push(row);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const ns = (s + 1) % segs;
        const p0 = ringPts[r][s];
        const p1 = ringPts[r][ns];
        const p2 = ringPts[r + 1][ns];
        const p3 = ringPts[r + 1][s];
        mb.addQuad(p0, p3, p2, p1, glow, s / segs, r / rings, (s + 1) / segs, (r + 1) / rings);
        mb.addQuad(p0, p1, p2, p3, glow, s / segs, r / rings, (s + 1) / segs, (r + 1) / rings);
      }
    }
    mb.addTorusRing(0, 0.06, 0, 1.0, 0.07, segs, 6, [1.0, 1.0, 1.0, 4.0], 0, 0);
    return mb.build();
  },

  /**
   * Multi-tiered faceted polygonal platform deck with glowing perimeter conduit ring and underside ribs.
   */
  buildHexArenaDeck(radius = 44.0, thickness = 3.2, sides = 12) {
    const mb = new MeshBuilder();
    const deckTop = [0.78, 0.84, 0.94, 0.01];
    const rimDark = [0.16, 0.22, 0.32, 0.02];
    const glowRing = [0.92, 0.98, 1.0, 1.45];

    // Main top deck disc (with world-like UVs for Mode 3 hex-obsidian tiling)
    const center = [0, 0, 0];
    const outerPts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TWO_PI;
      outerPts.push([Math.cos(a) * radius, 0, Math.sin(a) * radius]);
    }
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      const p1 = outerPts[i];
      const p2 = outerPts[ni];
      mb.addTri(
        center, p2, p1, deckTop,
        [0, 0],
        [p2[0] * 0.08, p2[2] * 0.08],
        [p1[0] * 0.08, p1[2] * 0.08]
      );
    }

    // Stepped beveled skirt underside
    mb.addTaperedPrism(0, -thickness, 0, 0, radius * 0.94, radius * 0.94, radius * 1.02, radius * 1.02, sides, rimDark, true, false);
    mb.addTaperedPrism(0, -thickness * 2.4, -thickness, 0, radius * 0.62, radius * 0.62, radius * 0.90, radius * 0.90, sides, rimDark, true, false);

    // Outer luminous perimeter collar ring
    mb.addTorusRing(0, 0.24, 0, radius * 1.005, 0.34, sides * 3, 6, glowRing, 0, 0);
    // Inner architectural conduit ring
    mb.addTorusRing(0, 0.06, 0, radius * 0.42, 0.16, sides * 3, 6, glowRing, 0, 0);

    // Raised corner boundary bollards around perimeter
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TWO_PI;
      const bx = Math.cos(a) * (radius * 1.01);
      const bz = Math.sin(a) * (radius * 1.01);
      mb.addBox(bx, 0.9, bz, 1.35, 1.8, 1.35, rimDark);
      mb.addBox(bx, 1.9, bz, 0.95, 0.32, 0.95, glowRing);
    }

    return mb.build();
  },

  /**
   * Tapered glowing energy bolt / light-streak prism (ideal for projectiles, traffic streaks, sparks).
   */
  buildGlowingStreak() {
    const mb = new MeshBuilder();
    const core = [1.0, 1.0, 1.0, 3.8];
    // Diamond tapered along Z (-1..+1)
    const tipF = [0, 0, 1.0];
    const tipB = [0, 0, -1.0];
    const mT = [0, 0.22, 0.15];
    const mB = [0, -0.22, 0.15];
    const mL = [-0.22, 0, 0.15];
    const mR = [0.22, 0, 0.15];

    mb.addTri(tipF, mR, mT, core);
    mb.addTri(tipF, mT, mL, core);
    mb.addTri(tipF, mL, mB, core);
    mb.addTri(tipF, mB, mR, core);

    mb.addTri(tipB, mT, mR, core);
    mb.addTri(tipB, mL, mT, core);
    mb.addTri(tipB, mB, mL, core);
    mb.addTri(tipB, mR, mB, core);
    return mb.build();
  },

  /**
   * Moving holographic barrier wall with dual emitter posts and energy field curtain.
   */
  buildHazardWall(width = 6.2, height = 3.2) {
    const mb = new MeshBuilder();
    const post = [0.22, 0.24, 0.32, 0.05];
    const field = [1.0, 1.0, 1.0, 2.8];
    const hw = width * 0.5;
    mb.addBox(-hw, height * 0.5, 0, 0.55, height, 0.72, post);
    mb.addBox(hw, height * 0.5, 0, 0.55, height, 0.72, post);
    mb.addBox(-hw, height + 0.16, 0, 0.62, 0.28, 0.62, field);
    mb.addBox(hw, height + 0.16, 0, 0.62, 0.28, 0.62, field);
    // Energy curtain panel
    mb.addBox(0, height * 0.54, 0, width - 0.5, height * 0.82, 0.26, field);
    return mb.build();
  },

  /**
   * Continuous smooth banked 3D elevated spline track with curbs, glowing twin edge rails,
   * and an engineered underside structural spine.
   */
  buildSplineTrackMesh(spline, halfWidth = 10.5, segments = 320, railHeight = 0.95) {
    const mb = new MeshBuilder();
    const deckTint = [0.78, 0.84, 0.94, 0.01];
    const curbTint = [0.16, 0.20, 0.30, 0.03];
    const leftRailGlow = [0.06, 0.78, 1.0, 1.48];
    const rightRailGlow = [1.0, 0.14, 0.72, 1.48];
    const spineTint = [0.12, 0.16, 0.24, 0.01];

    const frames = [];
    for (let i = 0; i <= segments; i++) {
      const dist = (i / segments) * spline.totalLength;
      const frame = spline.sampleFrameAtDistance(dist);
      frame.dist = dist;
      frames.push(frame);
    }

    const pt = (f, lat, upOff) => [
      f.pos[0] + f.right[0] * lat + f.up[0] * upOff,
      f.pos[1] + f.right[1] * lat + f.up[1] * upOff,
      f.pos[2] + f.right[2] * lat + f.up[2] * upOff
    ];

    const w = halfWidth;
    const curbOut = w + 1.15;
    const underDrop = -1.65;
    const uvLenScale = 0.055;

    for (let i = 0; i < segments; i++) {
      const f0 = frames[i];
      const f1 = frames[i + 1];
      const v0 = f0.dist * uvLenScale;
      const v1 = f1.dist * uvLenScale;

      // Top main road surface (CCW normal = +up, UV.x across width, UV.y along distance)
      mb.addQuad(
        pt(f0, w, 0), pt(f0, -w, 0), pt(f1, -w, 0), pt(f1, w, 0),
        deckTint, 0, v0, 1, v1
      );

      // Raised metallic curb bevels (normals pointing upward and inward)
      mb.addQuad(pt(f0, -w, 0), pt(f0, -curbOut, 0.34), pt(f1, -curbOut, 0.34), pt(f1, -w, 0), curbTint);
      mb.addQuad(pt(f0, curbOut, 0.34), pt(f0, w, 0), pt(f1, w, 0), pt(f1, curbOut, 0.34), curbTint);

      // -X side glowing cyan edge rail (top + inner + outer faces)
      const rIn = w + 0.34, rOut = w + 0.92, rBot = 0.34, rTop = railHeight;
      mb.addQuad(pt(f0, -rIn, rTop), pt(f0, -rOut, rTop), pt(f1, -rOut, rTop), pt(f1, -rIn, rTop), leftRailGlow);
      mb.addQuad(pt(f0, -rIn, rBot), pt(f0, -rIn, rTop), pt(f1, -rIn, rTop), pt(f1, -rIn, rBot), leftRailGlow);
      mb.addQuad(pt(f0, -rOut, rTop), pt(f0, -rOut, rBot), pt(f1, -rOut, rBot), pt(f1, -rOut, rTop), leftRailGlow);

      // +X side glowing magenta edge rail (top + inner + outer faces)
      mb.addQuad(pt(f0, rOut, rTop), pt(f0, rIn, rTop), pt(f1, rIn, rTop), pt(f1, rOut, rTop), rightRailGlow);
      mb.addQuad(pt(f0, rIn, rTop), pt(f0, rIn, rBot), pt(f1, rIn, rBot), pt(f1, rIn, rTop), rightRailGlow);
      mb.addQuad(pt(f0, rOut, rBot), pt(f0, rOut, rTop), pt(f1, rOut, rTop), pt(f1, rOut, rBot), rightRailGlow);

      // Underside sculpted structural hull
      mb.addQuad(pt(f0, -curbOut, 0.34), pt(f0, -w * 0.55, underDrop), pt(f1, -w * 0.55, underDrop), pt(f1, -curbOut, 0.34), spineTint);
      mb.addQuad(pt(f0, w * 0.55, underDrop), pt(f0, curbOut, 0.34), pt(f1, curbOut, 0.34), pt(f1, w * 0.55, underDrop), spineTint);
      mb.addQuad(pt(f0, -w * 0.55, underDrop), pt(f0, w * 0.55, underDrop), pt(f1, w * 0.55, underDrop), pt(f1, -w * 0.55, underDrop), spineTint);
    }

    return mb.build();
  },

  /**
   * Faceted beveled prism block (unit size 1x1x1) for debris shards, energy sparks, and props.
   */
  buildFacetedShard() {
    const mb = new MeshBuilder();
    const tint = [1.0, 1.0, 1.0, 2.2];
    mb.addTaperedPrism(0, 0.0, 0.65, 0, 0.42, 0.34, 0.02, 0.02, 5, tint, false, false);
    mb.addTaperedPrism(0, -0.52, 0.0, 0, 0.02, 0.02, 0.42, 0.34, 5, tint, false, false);
    return mb.build();
  }
};

// ======================== GLSL ES 3.00 SHADERS ========================

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uTime;

uniform vec3 uSkyTopColor;
uniform vec3 uSkyMidColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uAbyssColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uStarDensity;
uniform float uStarBrightness;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dir = normalize(
    uCamForward +
    uCamRight * (ndc.x * uAspect * uTanHalfFov) +
    uCamUp * (ndc.y * uTanHalfFov)
  );

  float h = dir.y;
  vec3 col;
  if (h >= 0.0) {
    float t1 = smoothstep(0.0, 0.24, h);
    float t2 = smoothstep(0.18, 0.85, h);
    col = mix(uSkyHorizonColor, uSkyMidColor, t1);
    col = mix(col, uSkyTopColor, t2);
  } else {
    float tb = smoothstep(0.0, -0.32, h);
    col = mix(uSkyHorizonColor * 0.72, uAbyssColor, tb);
  }

  // Atmospheric aurora / nebula veil waves in upper sky
  float az = atan(dir.z, dir.x);
  float wave = sin(az * 3.0 + uTime * 0.18 + dir.y * 5.0) * 0.5 + 0.5;
  float wave2 = sin(az * 7.0 - uTime * 0.12 - dir.y * 8.0) * 0.5 + 0.5;
  float veil = smoothstep(0.04, 0.42, h) * smoothstep(0.85, 0.22, h);
  col += (uSkyHorizonColor * 0.42 + uSunColor * 0.12) * wave * wave2 * veil;

  // Horizon atmospheric glow band
  float horizonBand = exp(-abs(h) * 14.0);
  col += uSkyHorizonColor * horizonBand * 0.55;

  // Distant celestial sun/moon halo
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunGlow = pow(sunDot, 12.0) * 0.38 + pow(sunDot, 180.0) * 1.45;
  col += uSunColor * sunGlow;

  // Crisp procedural starfield
  if (h > 0.04) {
    vec2 starUv = vec2(az / 6.2831853 + 0.5, h) * vec2(260.0, 120.0);
    vec2 cell = floor(starUv);
    vec2 frac = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > uStarDensity) {
      float dist = length(frac);
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + rnd * 120.0);
      float star = smoothstep(0.28, 0.02, dist) * twinkle * smoothstep(0.04, 0.22, h);
      vec3 starTint = mix(vec3(0.65, 0.85, 1.0), vec3(1.0, 0.85, 0.72), fract(rnd * 37.0));
      col += starTint * star * uStarBrightness;
    }
  }

  fragColor = vec4(col, 1.0);
}
`;

const PBR_STANDARD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aTint;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uAlbedo;
uniform float uRoughness;
uniform vec3 uEmissiveColor;
uniform float uEmissiveIntensity;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out vec4 vTint;
out vec3 vAlbedo;
out float vRoughness;
out vec3 vEmissive;

void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  mat3 nMat = transpose(inverse(mat3(uModel)));
  vWorldNormal = normalize(nMat * aNormal);
  vUv = aUv;
  vTint = aTint;
  vAlbedo = uAlbedo;
  vRoughness = uRoughness;
  vEmissive = uEmissiveColor * uEmissiveIntensity;
  gl_Position = uViewProj * wp;
}
`;

const PBR_INSTANCED_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aTint;

layout(location = 4) in vec4 iModel0;
layout(location = 5) in vec4 iModel1;
layout(location = 6) in vec4 iModel2;
layout(location = 7) in vec4 iModel3;
layout(location = 8) in vec4 iAlbedoRough;
layout(location = 9) in vec4 iEmissiveInt;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out vec4 vTint;
out vec3 vAlbedo;
out float vRoughness;
out vec3 vEmissive;

void main() {
  mat4 model = mat4(iModel0, iModel1, iModel2, iModel3);
  vec4 wp = model * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  mat3 nMat = transpose(inverse(mat3(model)));
  vWorldNormal = normalize(nMat * aNormal);
  vUv = aUv;
  vTint = aTint;
  vAlbedo = iAlbedoRough.rgb;
  vRoughness = iAlbedoRough.a;
  vEmissive = iEmissiveInt.rgb * iEmissiveInt.a;
  gl_Position = uViewProj * wp;
}
`;

const PBR_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in vec4 vTint;
in vec3 vAlbedo;
in float vRoughness;
in vec3 vEmissive;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uMetallic;
uniform float uOpacity;
uniform int uDetailMode;
uniform vec3 uFresnelColor;
uniform float uFresnelStrength;
uniform float uFresnelPower;
uniform float uFresnelBias;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform float uFillIntensity;
uniform vec3 uSkyTopColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uGroundBounceColor;
uniform float uHemisphereIntensity;

uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uFogHeightBase;

uniform int uPointLightCount;
uniform vec4 uPointLightPosRad[8];
uniform vec4 uPointLightColInt[8];
uniform float uPointFalloffLin;
uniform float uPointFalloffQuad;

uniform float uDetailGridScale;
uniform float uDetailCircuitScale;
uniform float uDetailBumpStrength;

const float PI = 3.14159265359;

float D_GGX(float NoH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float d = (NoH * NoH) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-4);
}

float V_SmithGGX(float NoV, float NoL, float rough) {
  float r = rough + 1.0;
  float k = (r * r) * 0.125;
  float gv = NoV / max(NoV * (1.0 - k) + k, 1e-4);
  float gl = NoL / max(NoL * (1.0 - k) + k, 1e-4);
  return gv * gl / max(4.0 * NoV * NoL, 1e-4);
}

vec3 F_Schlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, vec3 F0, float rough, float metallic) {
  float NoL = max(dot(N, L), 0.0);
  if (NoL <= 0.0001) return vec3(0.0);
  vec3 H = normalize(V + L);
  float NoV = max(dot(N, V), 0.001);
  float NoH = max(dot(N, H), 0.0);
  float HoV = max(dot(H, V), 0.0);

  float D = D_GGX(NoH, rough);
  float Vterm = V_SmithGGX(NoV, NoL, rough);
  vec3 F = F_Schlick(HoV, F0);
  vec3 spec = D * Vterm * F;
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  return (kD * albedo / PI + spec) * radiance * NoL;
}

float gridLine(vec2 coord, float thickness) {
  vec2 fw = max(fwidth(coord), vec2(0.0005));
  vec2 g = abs(fract(coord - 0.5) - 0.5) / fw;
  float line = min(g.x, g.y);
  return 1.0 - clamp(line / max(thickness, 0.5), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);

  vec3 baseAlbedo = vAlbedo * vTint.rgb;
  float rough = clamp(vRoughness, 0.06, 0.96);
  float metallic = clamp(uMetallic, 0.0, 1.0);
  vec3 emissive = vEmissive * vTint.a;

  // Procedural surface detail & normal-like specular micro-bevels
  if (uDetailMode == 1) {
    // Spline deck metallic tech grid + glowing racing lanes
    vec2 panelUv = vec2(vUv.x * 6.0, vUv.y * 2.2);
    float panelEdge = gridLine(panelUv, 1.25);
    float subGrid = gridLine(panelUv * 3.0, 0.9) * 0.35;
    baseAlbedo *= mix(0.88, 1.18, panelEdge);
    rough = clamp(rough - panelEdge * 0.14 + subGrid * 0.08, 0.08, 0.92);

    // Subtle analytic normal perturbation across deck seams
    vec2 seamSlope = sin(panelUv * 6.2831853) * uDetailBumpStrength * 0.35;
    N = normalize(N + vec3(seamSlope.x, 0.0, seamSlope.y));

    // Glowing dashed centerline + subtle lane guide lines
    float centerDist = abs(vUv.x - 0.5);
    float dash = step(0.42, fract(vUv.y * 0.85));
    float centerLine = smoothstep(0.018, 0.004, centerDist) * dash;
    float sideGuides = smoothstep(0.014, 0.003, abs(abs(vUv.x - 0.5) - 0.36));
    float pulse = 0.78 + 0.22 * sin(vUv.y * 3.5 - uTime * 4.5);
    emissive += vec3(0.18, 0.85, 1.0) * (centerLine * 1.45 + sideGuides * 0.72 * pulse + panelEdge * 0.09);
  } else if (uDetailMode == 2) {
    // Architectural skyline tower glowing window bands + vertical ribs
    float isSide = 1.0 - abs(N.y);
    float floorCoord = vWorldPos.y * uDetailGridScale;
    float colCoord = (vWorldPos.x + vWorldPos.z) * uDetailGridScale * 0.72;
    float floorBand = step(0.38, fract(floorCoord)) * step(fract(floorCoord), 0.76);
    float colBand = step(0.24, fract(colCoord)) * step(fract(colCoord), 0.78);
    float bandHash = fract(sin(floor(floorCoord) * 19.17 + floor(colCoord * 0.25) * 47.3) * 43758.5453);
    float litWindow = floorBand * colBand * step(0.42, bandHash) * isSide;
    float brightAccent = step(0.86, bandHash) * litWindow;
    emissive += vEmissive * (litWindow * 0.65 + brightAccent * 0.95);
    rough = mix(rough, 0.16, litWindow);
    baseAlbedo *= mix(0.75, 1.1, isSide);
  } else if (uDetailMode == 3) {
    // Ancient-futuristic obsidian stone slabs + luminous runic circuit veins
    vec2 tileUv = vWorldPos.xz * uDetailGridScale * 0.38;
    float tileSeam = gridLine(tileUv, 1.35);
    float fineGrid = gridLine(tileUv * 4.0, 0.85);
    float radialDist = length(vWorldPos.xz);
    float radialRing = smoothstep(0.22, 0.03, abs(fract(radialDist * 0.065) - 0.5));
    float energyWave = 0.55 + 0.45 * sin(radialDist * 0.22 - uTime * 2.2);
    vec2 micro = sin(tileUv * 6.2831853) * uDetailBumpStrength * 0.3;
    N = normalize(N + vec3(micro.x, 0.0, micro.y));
    baseAlbedo *= mix(0.92, 1.15, tileSeam);
    rough = clamp(rough - tileSeam * 0.16 + fineGrid * 0.06, 0.10, 0.90);
    emissive += uFresnelColor * (tileSeam * 0.18 * energyWave + radialRing * 0.42 * energyWave);
  } else if (uDetailMode == 4) {
    // Animated holographic hazard / energy shield stripes
    float diag = fract((vUv.x * 4.0 + vUv.y * 4.0) - uTime * 1.45);
    float stripe = smoothstep(0.15, 0.35, diag) * smoothstep(0.85, 0.65, diag);
    float scan = 0.72 + 0.28 * sin(vWorldPos.y * 16.0 - uTime * 10.0);
    emissive *= (0.55 + 0.95 * stripe) * scan;
  }

  vec3 F0 = mix(vec3(0.04), baseAlbedo, metallic);

  // Key directional Sun + Fill directional light
  vec3 direct = evalLight(N, V, normalize(uSunDir), uSunColor * uSunIntensity, baseAlbedo, F0, rough, metallic);
  direct += evalLight(N, V, normalize(uFillDir), uFillColor * uFillIntensity, baseAlbedo, F0, rough, metallic);

  // Dynamic point lights (up to 8)
  for (int i = 0; i < 8; i++) {
    if (i >= uPointLightCount) break;
    vec3 lPos = uPointLightPosRad[i].xyz;
    float radius = max(uPointLightPosRad[i].w, 0.1);
    vec3 toL = lPos - vWorldPos;
    float dist = length(toL);
    if (dist < radius) {
      vec3 L = toL / max(dist, 0.0001);
      float ratio = clamp(1.0 - dist / radius, 0.0, 1.0);
      float atten = (ratio * ratio) / (1.0 + uPointFalloffLin * dist + uPointFalloffQuad * dist * dist);
      vec3 rad = uPointLightColInt[i].rgb * uPointLightColInt[i].w * atten;
      direct += evalLight(N, V, L, rad, baseAlbedo, F0, rough, metallic);
    }
  }

  // Hemisphere diffuse + analytic sky specular reflection approximation
  float hemiT = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 hemiColor = mix(uGroundBounceColor, mix(uSkyHorizonColor, uSkyTopColor, hemiT), hemiT);
  vec3 ambientDiff = baseAlbedo * hemiColor * uHemisphereIntensity * (1.0 - metallic * 0.65);

  vec3 R = reflect(-V, N);
  float rH = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 envSpecColor = mix(uGroundBounceColor, mix(uSkyHorizonColor * 1.15, uSkyTopColor * 1.2, rH), rH);
  float NoV = max(dot(N, V), 0.001);
  vec3 fresEnv = F_Schlick(NoV, F0);
  vec3 ambientSpec = envSpecColor * fresEnv * (1.0 - rough * 0.78) * 0.85;

  // Rim Fresnel glow for crisp silhouette separation
  float fresnelRim = clamp(uFresnelBias + pow(1.0 - NoV, uFresnelPower), 0.0, 1.0);
  vec3 rimGlow = uFresnelColor * fresnelRim * uFresnelStrength;

  vec3 color = ambientDiff + ambientSpec + direct + emissive + rimGlow;

  // Exponential distance + vertical height atmospheric fog
  float camDist = length(uCamPos - vWorldPos);
  float heightFactor = exp(-max(0.0, vWorldPos.y - uFogHeightBase) * uFogHeightFalloff);
  float fogAmount = 1.0 - exp(-camDist * uFogDensity * (0.65 + 0.55 * heightFactor));
  fogAmount = clamp(fogAmount, 0.0, 0.96);
  vec3 viewDir = normalize(vWorldPos - uCamPos);
  vec3 fogTarget = mix(uFogColor, uSkyHorizonColor * 0.78, smoothstep(-0.2, 0.25, viewDir.y));
  color = mix(color, fogTarget, fogAmount);

  fragColor = vec4(color, uOpacity);
}
`;

const BLOOM_BRIGHT_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform float uThreshold;
uniform float uKnee;

void main() {
  vec3 col = texture(uSceneTex, vUv).rgb;
  float luma = max(max(col.r, col.g), col.b);
  float soft = clamp(luma - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = (soft * soft) / max(4.0 * uKnee, 0.0001);
  float contrib = max(luma - uThreshold, soft) / max(luma, 0.0001);
  fragColor = vec4(col * max(contrib, 0.0), 1.0);
}
`;

const BLOOM_BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uTexelStep;

void main() {
  vec3 sum = texture(uInputTex, vUv).rgb * 0.227027027;
  sum += texture(uInputTex, vUv + uTexelStep * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uInputTex, vUv - uTexelStep * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uInputTex, vUv + uTexelStep * 3.2307692308).rgb * 0.0702702703;
  sum += texture(uInputTex, vUv - uTexelStep * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(sum, 1.0);
}
`;

const POST_COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform float uBloomIntensity;
uniform float uExposure;
uniform float uChromaticAmount;
uniform float uVignetteIntensity;
uniform float uVignetteRadius;
uniform float uVignetteSoftness;
uniform float uScanlineOpacity;
uniform float uScanlineDensity;
uniform float uAcesA;
uniform float uAcesB;
uniform float uAcesC;
uniform float uAcesD;
uniform float uAcesE;
uniform float uGamma;

vec3 tonemapACES(vec3 v) {
  return clamp((v * (uAcesA * v + uAcesB)) / (v * (uAcesC * v + uAcesD) + uAcesE), 0.0, 1.0);
}

void main() {
  vec2 centered = vUv - 0.5;
  float dist = length(centered);
  vec2 offset = centered * dist * uChromaticAmount;

  float r = texture(uSceneTex, clamp(vUv + offset, 0.001, 0.999)).r;
  float g = texture(uSceneTex, vUv).g;
  float b = texture(uSceneTex, clamp(vUv - offset, 0.001, 0.999)).b;
  vec3 sceneCol = vec3(r, g, b);

  vec3 bloomCol = texture(uBloomTex, vUv).rgb;
  vec3 hdr = (sceneCol + bloomCol * uBloomIntensity) * uExposure;
  vec3 mapped = tonemapACES(hdr);

  // Subtle radial vignette
  float vig = smoothstep(uVignetteRadius, uVignetteRadius - uVignetteSoftness, dist);
  mapped *= mix(1.0 - uVignetteIntensity, 1.0, vig);

  // Crisp subtle scanline sheen
  float scan = 1.0 - uScanlineOpacity * (0.5 + 0.5 * sin(vUv.y * uScanlineDensity * 3.14159265));
  mapped *= scan;

  vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / max(uGamma, 0.1)));
  fragColor = vec4(srgb, 1.0);
}
`;

// ======================== POST-PROCESS BLOOM PASS ========================

export class PostProcessBloomPass {
  constructor(gl, width, height, rendererCfg, postCfg) {
    this.gl = gl;
    this.width = width;
    this.height = height;
    this.rendererCfg = rendererCfg;
    this.postCfg = postCfg;

    this.colorFloatExt = rendererCfg.preferHalfFloatFbo
      ? gl.getExtension("EXT_color_buffer_float")
      : null;

    this.emptyVao = gl.createVertexArray();
    this.brightProg = WebGL2PBRRenderer.compileProgram(gl, FULLSCREEN_VERT, BLOOM_BRIGHT_FRAG);
    this.blurProg = WebGL2PBRRenderer.compileProgram(gl, FULLSCREEN_VERT, BLOOM_BLUR_FRAG);
    this.compProg = WebGL2PBRRenderer.compileProgram(gl, FULLSCREEN_VERT, POST_COMPOSITE_FRAG);

    this.sceneFbo = null;
    this.bloomFboA = null;
    this.bloomFboB = null;
    this._createTargets(width, height);
  }

  _createColorTarget(w, h, withDepth) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const useHalfFloat = Boolean(this.colorFloatExt);
    const internalFormat = useHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depthRb = null;
    if (withDepth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    }

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && useHalfFloat) {
      // Fallback cleanly to RGBA8
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depthRb, width: w, height: h };
  }

  _destroyTarget(target) {
    if (!target) return;
    const gl = this.gl;
    if (target.tex) gl.deleteTexture(target.tex);
    if (target.depthRb) gl.deleteRenderbuffer(target.depthRb);
    if (target.fbo) gl.deleteFramebuffer(target.fbo);
  }

  _createTargets(width, height) {
    this._destroyTarget(this.sceneFbo);
    this._destroyTarget(this.bloomFboA);
    this._destroyTarget(this.bloomFboB);

    const scale = clamp(this.postCfg.bloomScale ?? 0.5, 0.25, 1.0);
    const bw = Math.max(64, Math.floor(width * scale));
    const bh = Math.max(36, Math.floor(height * scale));
    this.width = width;
    this.height = height;
    this.sceneFbo = this._createColorTarget(width, height, true);
    this.bloomFboA = this._createColorTarget(bw, bh, false);
    this.bloomFboB = this._createColorTarget(bw, bh, false);
  }

  bindSceneBuffer() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo.fbo);
    gl.viewport(0, 0, this.sceneFbo.width, this.sceneFbo.height);
  }

  execute(overrides = {}) {
    const gl = this.gl;
    const cfg = this.postCfg;
    const bloomEnabled = cfg.bloomEnabled !== false;
    const passes = bloomEnabled ? Math.max(1, Math.round(cfg.bloomBlurPasses ?? 3)) : 0;
    const blurStep = cfg.bloomBlurStep ?? 1.35;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);

    let drawCalls = 0;

    if (bloomEnabled) {
      // Pass 1: Bright threshold extraction
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboA.fbo);
      gl.viewport(0, 0, this.bloomFboA.width, this.bloomFboA.height);
      gl.useProgram(this.brightProg.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.tex);
      gl.uniform1i(this.brightProg.u.uSceneTex, 0);
      gl.uniform1f(this.brightProg.u.uThreshold, overrides.bloomThreshold ?? cfg.bloomThreshold ?? 0.72);
      gl.uniform1f(this.brightProg.u.uKnee, cfg.bloomKnee ?? 0.38);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawCalls++;

      // Pass 2..N: Separable H/V Gaussian blur ping-pong
      gl.useProgram(this.blurProg.program);
      gl.uniform1i(this.blurProg.u.uInputTex, 0);
      const invW = blurStep / this.bloomFboA.width;
      const invH = blurStep / this.bloomFboA.height;

      for (let i = 0; i < passes; i++) {
        // Horizontal A -> B
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboB.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomFboA.tex);
        gl.uniform2f(this.blurProg.u.uTexelStep, invW, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        drawCalls++;

        // Vertical B -> A
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomFboB.tex);
        gl.uniform2f(this.blurProg.u.uTexelStep, 0.0, invH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        drawCalls++;
      }
    }

    // Final Composite to default framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compProg.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.tex);
    gl.uniform1i(this.compProg.u.uSceneTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomFboA.tex);
    gl.uniform1i(this.compProg.u.uBloomTex, 1);

    const bloomInt = bloomEnabled ? (overrides.bloomIntensity ?? cfg.bloomIntensity ?? 0.95) : 0.0;
    const chroma = (cfg.chromaticBase ?? 0.0006) + (overrides.chromaticBoost ?? 0.0) * (cfg.chromaticBoostScale ?? 0.0055);
    gl.uniform1f(this.compProg.u.uBloomIntensity, bloomInt);
    gl.uniform1f(this.compProg.u.uExposure, overrides.exposure ?? cfg.exposure ?? 1.18);
    gl.uniform1f(this.compProg.u.uChromaticAmount, chroma);
    gl.uniform1f(this.compProg.u.uVignetteIntensity, cfg.vignetteIntensity ?? 0.3);
    gl.uniform1f(this.compProg.u.uVignetteRadius, cfg.vignetteRadius ?? 0.72);
    gl.uniform1f(this.compProg.u.uVignetteSoftness, cfg.vignetteSoftness ?? 0.52);
    gl.uniform1f(this.compProg.u.uScanlineOpacity, cfg.scanlineOpacity ?? 0.025);
    gl.uniform1f(this.compProg.u.uScanlineDensity, cfg.scanlineDensity ?? 360.0);
    gl.uniform1f(this.compProg.u.uAcesA, cfg.acesA ?? 2.51);
    gl.uniform1f(this.compProg.u.uAcesB, cfg.acesB ?? 0.03);
    gl.uniform1f(this.compProg.u.uAcesC, cfg.acesC ?? 2.43);
    gl.uniform1f(this.compProg.u.uAcesD, cfg.acesD ?? 0.59);
    gl.uniform1f(this.compProg.u.uAcesE, cfg.acesE ?? 0.14);
    gl.uniform1f(this.compProg.u.uGamma, cfg.gamma ?? 2.2);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls++;

    gl.bindVertexArray(null);
    return drawCalls;
  }
}

// ======================== WEBGL2 PBR RENDERER ========================

export class WebGL2PBRRenderer {
  constructor(canvas, engineConfig) {
    this.canvas = canvas;
    this.config = engineConfig;
    this.rendererCfg = engineConfig.renderer;
    this.postCfg = engineConfig.postprocess;
    this.width = canvas.width;
    this.height = canvas.height;

    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: Boolean(this.rendererCfg.preserveDrawingBuffer)
    });
    if (!gl) {
      throw new Error("WebGL2PBRRenderer: WebGL2 context unavailable");
    }
    this.gl = gl;
    this.webglErrorCount = 0;
    this.lastDrawCalls = 0;

    this.skyProg = WebGL2PBRRenderer.compileProgram(gl, FULLSCREEN_VERT, SKY_FRAG);
    this.stdProg = WebGL2PBRRenderer.compileProgram(gl, PBR_STANDARD_VERT, PBR_FRAG);
    this.instProg = WebGL2PBRRenderer.compileProgram(gl, PBR_INSTANCED_VERT, PBR_FRAG);

    this.postPass = new PostProcessBloomPass(gl, this.width, this.height, this.rendererCfg, this.postCfg);
    this.meshes = new Map();

    // Dynamic per-frame queues
    this._pointLights = [];
    this._opaqueDraws = [];
    this._translucentDraws = [];
    this._instanceBatches = new Map();
    this._lightPosRadBuf = new Float32Array(8 * 4);
    this._lightColIntBuf = new Float32Array(8 * 4);

    // Scratch camera matrices
    this._viewMat = Mat4.create();
    this._projMat = Mat4.create();
    this._viewProjMat = Mat4.create();

    this._registerBuiltinMeshes();
  }

  static compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${log}`);
    }
    return shader;
  }

  static compileProgram(gl, vertSrc, fragSrc) {
    const vs = WebGL2PBRRenderer.compileShader(gl, gl.VERTEX_SHADER, vertSrc);
    const fs = WebGL2PBRRenderer.compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program link error: ${log}`);
    }
    const u = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const cleanName = info.name.replace(/\[0\]$/, "");
      u[cleanName] = gl.getUniformLocation(program, info.name);
    }
    return { program, u };
  }

  _registerBuiltinMeshes() {
    this.registerMesh("swept_hull", ProceduralMeshFactory.buildSweptHull());
    this.registerMesh("articulated_frame", ProceduralMeshFactory.buildArticulatedFrame());
    this.registerMesh("sleek_dart", ProceduralMeshFactory.buildSleekDart());
    this.registerMesh("heavy_chassis", ProceduralMeshFactory.buildHeavyChassis());
    this.registerMesh("articulated_orbiter", ProceduralMeshFactory.buildArticulatedOrbiter());
    this.registerMesh("faceted_crystal", ProceduralMeshFactory.buildFacetedCrystal());
    this.registerMesh("stepped_tower", ProceduralMeshFactory.buildSteppedTower());
    this.registerMesh("portal_arch", ProceduralMeshFactory.buildPortalArch());
    this.registerMesh("chevron_pad", ProceduralMeshFactory.buildChevronPad());
    this.registerMesh("energy_core", ProceduralMeshFactory.buildEnergyCore());
    this.registerMesh("shockwave_dome", ProceduralMeshFactory.buildShockwaveDome());
    this.registerMesh("glowing_streak", ProceduralMeshFactory.buildGlowingStreak());
    this.registerMesh("hazard_wall", ProceduralMeshFactory.buildHazardWall());
    this.registerMesh("faceted_shard", ProceduralMeshFactory.buildFacetedShard());
  }

  registerMesh(id, geom) {
    const gl = this.gl;
    if (this.meshes.has(id)) {
      const old = this.meshes.get(id);
      gl.deleteVertexArray(old.vao);
      gl.deleteVertexArray(old.instVao);
      gl.deleteBuffer(old.vboPos);
      gl.deleteBuffer(old.vboNorm);
      gl.deleteBuffer(old.vboUv);
      gl.deleteBuffer(old.vboTint);
      gl.deleteBuffer(old.ibo);
      gl.deleteBuffer(old.instModelBuf);
      gl.deleteBuffer(old.instAlbedoBuf);
      gl.deleteBuffer(old.instEmissiveBuf);
    }

    const maxInst = this.rendererCfg.maxInstancesPerBatch ?? 1024;
    const vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, geom.positions, gl.STATIC_DRAW);

    const vboNorm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboNorm);
    gl.bufferData(gl.ARRAY_BUFFER, geom.normals, gl.STATIC_DRAW);

    const vboUv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboUv);
    gl.bufferData(gl.ARRAY_BUFFER, geom.uvs, gl.STATIC_DRAW);

    const vboTint = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboTint);
    gl.bufferData(gl.ARRAY_BUFFER, geom.tints, gl.STATIC_DRAW);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.STATIC_DRAW);

    const bindBaseAttribs = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, vboPos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, vboNorm);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, vboUv);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, vboTint);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    };

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    bindBaseAttribs();

    // Instanced VAO
    const instVao = gl.createVertexArray();
    gl.bindVertexArray(instVao);
    bindBaseAttribs();

    const instModelBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instModelBuf);
    gl.bufferData(gl.ARRAY_BUFFER, maxInst * 16 * 4, gl.DYNAMIC_DRAW);
    for (let col = 0; col < 4; col++) {
      const loc = 4 + col;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, col * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    const instAlbedoBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instAlbedoBuf);
    gl.bufferData(gl.ARRAY_BUFFER, maxInst * 4 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(8, 1);

    const instEmissiveBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instEmissiveBuf);
    gl.bufferData(gl.ARRAY_BUFFER, maxInst * 4 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(9);
    gl.vertexAttribPointer(9, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(9, 1);

    gl.bindVertexArray(null);

    const indexType = (geom.indices instanceof Uint32Array) ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    this.meshes.set(id, {
      vao,
      instVao,
      vboPos,
      vboNorm,
      vboUv,
      vboTint,
      ibo,
      instModelBuf,
      instAlbedoBuf,
      instEmissiveBuf,
      maxInst,
      indexCount: geom.indices.length,
      indexType
    });
  }

  beginFrame() {
    this._pointLights.length = 0;
    this._opaqueDraws.length = 0;
    this._translucentDraws.length = 0;
    for (const batch of this._instanceBatches.values()) {
      batch.count = 0;
    }
  }

  addPointLight(x, y, z, radius, r, g, b, intensity = 2.0) {
    const maxL = this.rendererCfg.maxPointLights ?? 8;
    if (this._pointLights.length >= maxL) return;
    this._pointLights.push({ x, y, z, radius, r, g, b, intensity });
  }

  submitMesh(meshId, modelMat, material = {}) {
    const draw = {
      meshId,
      modelMat: new Float32Array(modelMat),
      albedo: material.albedo || [0.7, 0.75, 0.85],
      roughness: material.roughness ?? 0.35,
      metallic: material.metallic ?? 0.65,
      emissiveColor: material.emissiveColor || [0.2, 0.85, 1.0],
      emissiveIntensity: material.emissiveIntensity ?? 1.0,
      fresnelColor: material.fresnelColor || [0.25, 0.85, 1.0],
      fresnelStrength: material.fresnelStrength ?? 0.45,
      detailMode: material.detailMode ?? 0,
      opacity: material.opacity ?? 1.0,
      additive: Boolean(material.additive),
      doubleSided: Boolean(material.doubleSided)
    };
    if (draw.additive || draw.opacity < 0.99) {
      this._translucentDraws.push(draw);
    } else {
      this._opaqueDraws.push(draw);
    }
  }

  submitInstance(meshId, modelMat, albedo, roughness, emissiveColor, emissiveIntensity, batchOpts = {}) {
    const detailMode = batchOpts.detailMode ?? 0;
    const metallic = batchOpts.metallic ?? 0.6;
    const fresnelStrength = batchOpts.fresnelStrength ?? 0.32;
    const fresnelColor = batchOpts.fresnelColor || [0.25, 0.82, 1.0];
    const additive = Boolean(batchOpts.additive);
    const key = `${meshId}|${detailMode}|${additive ? 1 : 0}`;

    let batch = this._instanceBatches.get(key);
    const mesh = this.meshes.get(meshId);
    if (!mesh) return;
    if (!batch) {
      const cap = mesh.maxInst;
      batch = {
        meshId,
        detailMode,
        metallic,
        fresnelStrength,
        fresnelColor,
        additive,
        count: 0,
        capacity: cap,
        models: new Float32Array(cap * 16),
        albedos: new Float32Array(cap * 4),
        emissives: new Float32Array(cap * 4)
      };
      this._instanceBatches.set(key, batch);
    }
    if (batch.count >= batch.capacity) return;

    const i = batch.count++;
    batch.models.set(modelMat, i * 16);
    const i4 = i * 4;
    batch.albedos[i4] = albedo[0];
    batch.albedos[i4 + 1] = albedo[1];
    batch.albedos[i4 + 2] = albedo[2];
    batch.albedos[i4 + 3] = roughness;

    batch.emissives[i4] = emissiveColor[0];
    batch.emissives[i4 + 1] = emissiveColor[1];
    batch.emissives[i4 + 2] = emissiveColor[2];
    batch.emissives[i4 + 3] = emissiveIntensity;
  }

  _bindSharedLightingUniforms(prog, camPos, elapsedSec) {
    const gl = this.gl;
    const u = prog.u;
    const rc = this.rendererCfg;

    gl.uniformMatrix4fv(u.uViewProj, false, this._viewProjMat);
    gl.uniform3fv(u.uCamPos, camPos);
    gl.uniform1f(u.uTime, elapsedSec);

    gl.uniform3fv(u.uSunDir, rc.sunDirection);
    gl.uniform3fv(u.uSunColor, rc.sunColor);
    gl.uniform1f(u.uSunIntensity, rc.sunIntensity);

    gl.uniform3fv(u.uFillDir, rc.fillDirection);
    gl.uniform3fv(u.uFillColor, rc.fillColor);
    gl.uniform1f(u.uFillIntensity, rc.fillIntensity);

    gl.uniform3fv(u.uSkyTopColor, rc.skyTopColor);
    gl.uniform3fv(u.uSkyHorizonColor, rc.skyHorizonColor);
    gl.uniform3fv(u.uGroundBounceColor, rc.groundBounceColor);
    gl.uniform1f(u.uHemisphereIntensity, rc.hemisphereIntensity);

    gl.uniform3fv(u.uFogColor, rc.fogColor);
    gl.uniform1f(u.uFogDensity, rc.fogDensity);
    gl.uniform1f(u.uFogHeightFalloff, rc.fogHeightFalloff);
    gl.uniform1f(u.uFogHeightBase, rc.fogHeightBase);

    gl.uniform1f(u.uFresnelPower, rc.fresnelPower);
    gl.uniform1f(u.uFresnelBias, rc.fresnelBias);
    gl.uniform1f(u.uDetailGridScale, rc.detailGridScale);
    gl.uniform1f(u.uDetailCircuitScale, rc.detailCircuitScale);
    gl.uniform1f(u.uDetailBumpStrength, rc.detailBumpStrength);

    gl.uniform1f(u.uPointFalloffLin, rc.pointLightFalloffLinear);
    gl.uniform1f(u.uPointFalloffQuad, rc.pointLightFalloffQuadratic);

    const nLights = this._pointLights.length;
    gl.uniform1i(u.uPointLightCount, nLights);
    for (let i = 0; i < nLights; i++) {
      const l = this._pointLights[i];
      const o = i * 4;
      this._lightPosRadBuf[o] = l.x;
      this._lightPosRadBuf[o + 1] = l.y;
      this._lightPosRadBuf[o + 2] = l.z;
      this._lightPosRadBuf[o + 3] = l.radius;
      this._lightColIntBuf[o] = l.r;
      this._lightColIntBuf[o + 1] = l.g;
      this._lightColIntBuf[o + 2] = l.b;
      this._lightColIntBuf[o + 3] = l.intensity;
    }
    if (nLights > 0) {
      gl.uniform4fv(u.uPointLightPosRad, this._lightPosRadBuf);
      gl.uniform4fv(u.uPointLightColInt, this._lightColIntBuf);
    }
  }

  _drawSingleList(list, camPos, elapsedSec, isTranslucent) {
    if (list.length === 0) return 0;
    const gl = this.gl;
    const prog = this.stdProg;
    const u = prog.u;
    gl.useProgram(prog.program);
    this._bindSharedLightingUniforms(prog, camPos, elapsedSec);

    let calls = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      const mesh = this.meshes.get(d.meshId);
      if (!mesh) continue;

      if (isTranslucent) {
        gl.enable(gl.BLEND);
        if (d.additive) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        } else {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        }
      }
      if (d.doubleSided) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);

      gl.bindVertexArray(mesh.vao);
      gl.uniformMatrix4fv(u.uModel, false, d.modelMat);
      gl.uniform3fv(u.uAlbedo, d.albedo);
      gl.uniform1f(u.uRoughness, d.roughness);
      gl.uniform1f(u.uMetallic, d.metallic);
      gl.uniform3fv(u.uEmissiveColor, d.emissiveColor);
      gl.uniform1f(u.uEmissiveIntensity, d.emissiveIntensity);
      gl.uniform3fv(u.uFresnelColor, d.fresnelColor);
      gl.uniform1f(u.uFresnelStrength, d.fresnelStrength);
      gl.uniform1i(u.uDetailMode, d.detailMode);
      gl.uniform1f(u.uOpacity, d.opacity);

      gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
      calls++;
    }
    gl.bindVertexArray(null);
    return calls;
  }

  _drawInstancedBatches(camPos, elapsedSec, additiveOnly) {
    const gl = this.gl;
    const prog = this.instProg;
    const u = prog.u;
    let bound = false;
    let calls = 0;

    for (const batch of this._instanceBatches.values()) {
      if (batch.count === 0) continue;
      if (batch.additive !== additiveOnly) continue;
      const mesh = this.meshes.get(batch.meshId);
      if (!mesh) continue;

      if (!bound) {
        gl.useProgram(prog.program);
        this._bindSharedLightingUniforms(prog, camPos, elapsedSec);
        bound = true;
      }

      if (additiveOnly) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.disable(gl.CULL_FACE);
      } else {
        gl.disable(gl.BLEND);
        gl.enable(gl.CULL_FACE);
      }

      gl.bindVertexArray(mesh.instVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instModelBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.models.subarray(0, batch.count * 16));

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instAlbedoBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.albedos.subarray(0, batch.count * 4));

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instEmissiveBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.emissives.subarray(0, batch.count * 4));

      gl.uniform1f(u.uMetallic, batch.metallic);
      gl.uniform3fv(u.uFresnelColor, batch.fresnelColor);
      gl.uniform1f(u.uFresnelStrength, batch.fresnelStrength);
      gl.uniform1i(u.uDetailMode, batch.detailMode);
      gl.uniform1f(u.uOpacity, 1.0);

      gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0, batch.count);
      calls++;
    }
    if (bound) gl.bindVertexArray(null);
    return calls;
  }

  endFrame(camera, elapsedSec, postOverrides = {}) {
    const gl = this.gl;
    const rc = this.rendererCfg;
    const aspect = this.width / this.height;
    const fovRad = (camera.fovDeg * Math.PI) / 180;

    Mat4.lookAt(this._viewMat, camera.eye, camera.target, camera.up);
    Mat4.perspective(this._projMat, fovRad, aspect, camera.near, camera.far);
    Mat4.multiply(this._viewProjMat, this._projMat, this._viewMat);

    // Extract camera orthonormal basis for procedural sky dome
    const camFwd = Vec3.normalize(Vec3.create(), Vec3.sub(Vec3.create(), camera.target, camera.eye));
    const camRight = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), camFwd, camera.up));
    const camUp = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), camRight, camFwd));

    let drawCalls = 0;

    // 1. Bind HDR Scene FBO
    this.postPass.bindSceneBuffer();
    gl.depthMask(true);
    gl.clearColor(rc.clearColor[0], rc.clearColor[1], rc.clearColor[2], rc.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 2. Render procedural atmospheric sky dome
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skyProg.program);
    gl.bindVertexArray(this.postPass.emptyVao);
    gl.uniform3fv(this.skyProg.u.uCamForward, camFwd);
    gl.uniform3fv(this.skyProg.u.uCamRight, camRight);
    gl.uniform3fv(this.skyProg.u.uCamUp, camUp);
    gl.uniform1f(this.skyProg.u.uTanHalfFov, Math.tan(fovRad * 0.5));
    gl.uniform1f(this.skyProg.u.uAspect, aspect);
    gl.uniform1f(this.skyProg.u.uTime, elapsedSec);
    gl.uniform3fv(this.skyProg.u.uSkyTopColor, rc.skyTopColor);
    gl.uniform3fv(this.skyProg.u.uSkyMidColor, rc.skyMidColor);
    gl.uniform3fv(this.skyProg.u.uSkyHorizonColor, rc.skyHorizonColor);
    gl.uniform3fv(this.skyProg.u.uAbyssColor, rc.abyssColor);
    gl.uniform3fv(this.skyProg.u.uSunDir, rc.sunDirection);
    gl.uniform3fv(this.skyProg.u.uSunColor, rc.sunColor);
    gl.uniform1f(this.skyProg.u.uStarDensity, rc.starDensity);
    gl.uniform1f(this.skyProg.u.uStarBrightness, rc.starBrightness);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls++;

    // 3. Opaque geometry pass
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    drawCalls += this._drawSingleList(this._opaqueDraws, camera.eye, elapsedSec, false);
    drawCalls += this._drawInstancedBatches(camera.eye, elapsedSec, false);

    // 4. Translucent & Additive VFX pass
    gl.depthMask(false);
    drawCalls += this._drawInstancedBatches(camera.eye, elapsedSec, true);
    drawCalls += this._drawSingleList(this._translucentDraws, camera.eye, elapsedSec, true);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 5. Multi-Pass Bloom + ACES Filmic Composite
    drawCalls += this.postPass.execute(postOverrides);

    gl.flush();
    this.lastDrawCalls = drawCalls;

    const err = gl.getError();
    if (err !== gl.NO_ERROR) {
      this.webglErrorCount++;
    }
  }
}
