/**
 * WebGL2 (#version 300 es) Glazed Ceramic Clearcoat + Anisotropic Brushed Metal
 * Multi-Kilometer World PBR Renderer.
 * Loads local PBR texture vault maps asynchronously with instant procedural fallbacks
 * so frame 0 renders cleanly with zero black flashes.
 */

import { Mat4, clamp } from "./math_kernel.js";
import { MAT_BRUSHED_METAL, MAT_CERAMIC, MAT_EMISSIVE_CORE } from "./hex_fracture_solver.js";

const FLOATS_PER_INSTANCE = 20;
const MAX_HEX_INSTANCES = 4600;
const MAX_WEDGE_INSTANCES = 3600;
const MAX_BOX_INSTANCES = 2400;
const MAX_FX_INSTANCES = 3200;

function writeTransform(buf, offset, x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, matMode) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);

  // Rotation Z * X * Y scaled by (sx, sy, sz)
  const r00 = cy * cz + syr * sxr * szr;
  const r01 = cz * syr * sxr - cy * szr;
  const r02 = cx * syr;

  const r10 = cx * szr;
  const r11 = cx * cz;
  const r12 = -sxr;

  const r20 = cy * sxr * szr - cz * syr;
  const r21 = cy * cz * sxr + syr * szr;
  const r22 = cx * cy;

  buf[offset] = r00 * sx;
  buf[offset + 1] = r10 * sx;
  buf[offset + 2] = r20 * sx;
  buf[offset + 3] = 0;

  buf[offset + 4] = r01 * sy;
  buf[offset + 5] = r11 * sy;
  buf[offset + 6] = r21 * sy;
  buf[offset + 7] = 0;

  buf[offset + 8] = r02 * sz;
  buf[offset + 9] = r12 * sz;
  buf[offset + 10] = r22 * sz;
  buf[offset + 11] = 0;

  buf[offset + 12] = x;
  buf[offset + 13] = y;
  buf[offset + 14] = z;
  buf[offset + 15] = 1;

  buf[offset + 16] = r;
  buf[offset + 17] = g;
  buf[offset + 18] = b;
  buf[offset + 19] = matMode;
}

function writeYawTransform(buf, offset, x, y, z, yaw, sx, sy, sz, r, g, b, matMode) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);

  buf[offset] = c * sx;
  buf[offset + 1] = 0;
  buf[offset + 2] = -s * sx;
  buf[offset + 3] = 0;

  buf[offset + 4] = 0;
  buf[offset + 5] = sy;
  buf[offset + 6] = 0;
  buf[offset + 7] = 0;

  buf[offset + 8] = s * sz;
  buf[offset + 9] = 0;
  buf[offset + 10] = c * sz;
  buf[offset + 11] = 0;

  buf[offset + 12] = x;
  buf[offset + 13] = y;
  buf[offset + 14] = z;
  buf[offset + 15] = 1;

  buf[offset + 16] = r;
  buf[offset + 17] = g;
  buf[offset + 18] = b;
  buf[offset + 19] = matMode;
}

// Build a unit beveled hexagonal prism (radius = 1, y in [0, 1]) with 6-wedge top UVs & side tangents
function createBeveledHexGeometry() {
  const verts = [];
  const pushTri = (p0, p1, p2, n, uv0, uv1, uv2, t) => {
    verts.push(
      p0[0], p0[1], p0[2], n[0], n[1], n[2], uv0[0], uv0[1], t[0], t[1], t[2],
      p1[0], p1[1], p1[2], n[0], n[1], n[2], uv1[0], uv1[1], t[0], t[1], t[2],
      p2[0], p2[1], p2[2], n[0], n[1], n[2], uv2[0], uv2[1], t[0], t[1], t[2]
    );
  };

  const bevelR = 0.91;
  const bevelY = 0.92;
  const ring = [];
  const inner = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ring.push([Math.cos(a), Math.sin(a)]);
    inner.push([Math.cos(a) * bevelR, Math.sin(a) * bevelR]);
  }

  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const p0 = ring[i];
    const p1 = ring[j];
    const q0 = inner[i];
    const q1 = inner[j];

    // 1. Top equilateral triangular wedge (centered at [0, 1, 0])
    const midA = ((i + 0.5) * Math.PI) / 3;
    const topT = [-Math.sin(midA), 0, Math.cos(midA)];
    pushTri(
      [0, 1, 0], [q1[0], 1, q1[1]], [q0[0], 1, q0[1]],
      [0, 1, 0],
      [0.5, 0.0], [1.0, 1.0], [0.0, 1.0],
      topT
    );

    // 2. Chamfered bevel lip catching glossy ceramic & metallic rim highlights
    const bdx = p1[0] - p0[0];
    const bdz = p1[1] - p0[1];
    const bLen = Math.hypot(bdx, bdz) || 1;
    const tan = [bdx / bLen, 0, bdz / bLen];
    const outX = (p0[0] + p1[0]) * 0.5;
    const outZ = (p0[1] + p1[1]) * 0.5;
    const outL = Math.hypot(outX, outZ) || 1;
    const bn = [outX / outL * 0.65, 0.76, outZ / outL * 0.65];

    pushTri([q0[0], 1, q0[1]], [q1[0], 1, q1[1]], [p1[0], bevelY, p1[1]], bn, [0, 0.1], [1, 0.1], [1, 0.25], tan);
    pushTri([q0[0], 1, q0[1]], [p1[0], bevelY, p1[1]], [p0[0], bevelY, p0[1]], bn, [0, 0.1], [1, 0.25], [0, 0.25], tan);

    // 3. Vertical side facade
    const sn = [outX / outL, 0, outZ / outL];
    pushTri([p0[0], bevelY, p0[1]], [p1[0], bevelY, p1[1]], [p1[0], 0, p1[1]], sn, [0, 0], [1, 0], [1, 1], tan);
    pushTri([p0[0], bevelY, p0[1]], [p1[0], 0, p1[1]], [p0[0], 0, p0[1]], sn, [0, 0], [1, 1], [0, 1], tan);
  }

  return new Float32Array(verts);
}

// Build a unit 3D equilateral triangular wedge prism centered around its centroid!
function createTriangleWedgeGeometry() {
  const verts = [];
  const pushTri = (p0, p1, p2, n, uv0, uv1, uv2, t) => {
    verts.push(
      p0[0], p0[1], p0[2], n[0], n[1], n[2], uv0[0], uv0[1], t[0], t[1], t[2],
      p1[0], p1[1], p1[2], n[0], n[1], n[2], uv1[0], uv1[1], t[0], t[1], t[2],
      p2[0], p2[1], p2[2], n[0], n[1], n[2], uv2[0], uv2[1], t[0], t[1], t[2]
    );
  };

  // Equilateral wedge vertices for angle [0 .. PI/3], shifted by centroid so shard spins cleanly
  const a0 = [0, 0];
  const a1 = [1.0, 0.0];
  const a2 = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
  const cx = (a0[0] + a1[0] + a2[0]) / 3;
  const cz = (a0[1] + a1[1] + a2[1]) / 3;

  const pts = [
    [a0[0] - cx, a0[1] - cz],
    [a1[0] - cx, a1[1] - cz],
    [a2[0] - cx, a2[1] - cz]
  ];
  const yTop = 0.5;
  const yBot = -0.5;
  const topT = [1, 0, 0];

  // Top triangle
  pushTri(
    [pts[0][0], yTop, pts[0][1]],
    [pts[2][0], yTop, pts[2][1]],
    [pts[1][0], yTop, pts[1][1]],
    [0, 1, 0],
    [0.5, 0.0], [1.0, 1.0], [0.0, 1.0],
    topT
  );
  // Bottom triangle
  pushTri(
    [pts[0][0], yBot, pts[0][1]],
    [pts[1][0], yBot, pts[1][1]],
    [pts[2][0], yBot, pts[2][1]],
    [0, -1, 0],
    [0.5, 0.0], [0.0, 1.0], [1.0, 1.0],
    topT
  );

  // 3 fractured side faces
  const edges = [[0, 1], [1, 2], [2, 0]];
  for (let e = 0; e < 3; e++) {
    const p0 = pts[edges[e][0]];
    const p1 = pts[edges[e][1]];
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const l = Math.hypot(dx, dz) || 1;
    const tan = [dx / l, 0, dz / l];
    const n = [dz / l, 0, -dx / l];
    pushTri([p0[0], yTop, p0[1]], [p1[0], yTop, p1[1]], [p1[0], yBot, p1[1]], n, [0, 0], [1, 0], [1, 1], tan);
    pushTri([p0[0], yTop, p0[1]], [p1[0], yBot, p1[1]], [p0[0], yBot, p0[1]], n, [0, 0], [1, 1], [0, 1], tan);
  }

  return new Float32Array(verts);
}

// Build a unit cube ([-0.5..0.5]^3) with tangents for bridges, spires, antennas, and FX
function createUnitBoxGeometry() {
  const faces = [
    { n: [0, 1, 0], t: [1, 0, 0], p: [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], t: [1, 0, 0], p: [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]] },
    { n: [0, 0, 1], t: [1, 0, 0], p: [[-0.5, 0.5, 0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], t: [-1, 0, 0], p: [[0.5, 0.5, -0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [1, 0, 0], t: [0, 0, -1], p: [[0.5, 0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5]] },
    { n: [-1, 0, 0], t: [0, 0, 1], p: [[-0.5, 0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5]] }
  ];
  const uvs = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const verts = [];
  for (const f of faces) {
    const idx = [0, 1, 2, 0, 2, 3];
    for (const k of idx) {
      const p = f.p[k];
      const uv = uvs[k];
      verts.push(p[0], p[1], p[2], f.n[0], f.n[1], f.n[2], uv[0], uv[1], f.t[0], f.t[1], f.t[2]);
    }
  }
  return new Float32Array(verts);
}

const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vNdc = POS[gl_VertexID];
  gl_Position = vec4(vNdc, 0.9999, 1.0);
}
`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec3 uSunDir;
uniform float uTime;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 dir = normalize(
    uCamForward +
    uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCamUp * (vNdc.y * uTanHalfFov)
  );
  float elev = clamp(dir.y, -0.25, 1.0);
  vec3 zenith = vec3(0.04, 0.17, 0.44);
  vec3 midSky = vec3(0.18, 0.43, 0.76);
  vec3 horizon = vec3(0.72, 0.80, 0.90);
  vec3 warmHorizon = vec3(0.98, 0.72, 0.48);

  float sunAlign = max(0.0, dot(dir, normalize(uSunDir)));
  vec3 sky = mix(horizon, midSky, pow(max(0.0, elev), 0.45));
  sky = mix(sky, zenith, pow(max(0.0, elev), 1.35));
  sky = mix(sky, warmHorizon, pow(sunAlign, 3.0) * (1.0 - smoothstep(0.0, 0.55, max(0.0, elev))) * 0.72);

  // Sun halo and crisp disk
  float sunHalo = pow(sunAlign, 24.0) * 0.48 + pow(sunAlign, 220.0) * 1.4;
  float sunDisk = smoothstep(0.9991, 0.9997, sunAlign) * 2.8;
  sky += vec3(1.0, 0.91, 0.72) * (sunHalo + sunDisk);

  // Subtle sunlit cirrus cloud wisps
  if (dir.y > 0.03) {
    vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.008, -uTime * 0.004);
    float c = noise(cloudUv) * 0.55 + noise(cloudUv * 2.4 + 3.1) * 0.30 + noise(cloudUv * 5.2 - 1.7) * 0.15;
    float cloudMask = smoothstep(0.56, 0.84, c) * smoothstep(0.03, 0.22, dir.y) * (1.0 - smoothstep(0.55, 0.95, dir.y));
    vec3 cloudCol = mix(vec3(0.94, 0.96, 1.0), vec3(1.0, 0.89, 0.74), pow(sunAlign, 2.0));
    sky = mix(sky, cloudCol, cloudMask * 0.52);
  }

  // Below horizon subtle reflection haze
  if (dir.y < 0.0) {
    sky = mix(horizon * 0.85, vec3(0.08, 0.19, 0.31), clamp(-dir.y * 4.5, 0.0, 1.0));
  }

  // ACES tone map
  vec3 mapped = (sky * (2.51 * sky + 0.03)) / (sky * (2.43 * sky + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aMask;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vMask;
void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vMask = aMask;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vMask;

uniform sampler2D uStoneTex;
uniform sampler2D uMetalTex;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uWaterLevel;
uniform float uFogDensity;
uniform float uAerialPower;
uniform float uAmbientMix;
out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  vec3 stoneSample = texture(uStoneTex, vUv * 1.4).rgb;
  vec3 metalSample = texture(uMetalTex, vUv * 2.2).rgb;

  float plazaMask = vMask.x;
  float roadMask = vMask.y;
  float slope = vMask.z;
  float elevNorm = vMask.w;

  // Multi-biome sunlit Mediterranean-Alpine palette
  vec3 beachCol = vec3(0.76, 0.69, 0.55);
  vec3 meadowCol = mix(vec3(0.24, 0.44, 0.28), vec3(0.36, 0.50, 0.30), stoneSample.g);
  vec3 cliffCol = mix(vec3(0.32, 0.36, 0.42), vec3(0.48, 0.46, 0.44), stoneSample.r);
  vec3 snowCol = vec3(0.88, 0.92, 0.97);
  vec3 plazaCol = mix(vec3(0.74, 0.78, 0.82), metalSample * 1.1, 0.38);
  vec3 roadCol = vec3(0.14, 0.18, 0.24);

  vec3 albedo = meadowCol;
  float beachBlend = 1.0 - smoothstep(uWaterLevel - 2.0, uWaterLevel + 10.0, vWorldPos.y);
  albedo = mix(albedo, beachCol, beachBlend * 0.85);
  albedo = mix(albedo, cliffCol, smoothstep(0.18, 0.46, slope));
  albedo = mix(albedo, snowCol, smoothstep(0.56, 0.82, elevNorm) * (1.0 - smoothstep(0.28, 0.52, slope)));
  albedo = mix(albedo, plazaCol, plazaMask * 0.92);
  albedo = mix(albedo, roadCol, roadMask * 0.86);

  // Crisp subtle hex-grid architectural paving lines inside town plazas
  if (plazaMask > 0.05) {
    vec2 pGrid = abs(fract(vWorldPos.xz * 0.045) - 0.5);
    float gridLine = 1.0 - smoothstep(0.45, 0.495, max(pGrid.x, pGrid.y));
    albedo = mix(albedo, vec3(0.30, 0.78, 0.92), (1.0 - gridLine) * plazaMask * 0.26);
  }

  float NdotL = max(0.0, dot(N, L));
  vec3 sunCol = vec3(1.42, 1.24, 0.98);
  vec3 skyAmb = vec3(0.34, 0.54, 0.84);
  vec3 gndAmb = vec3(0.18, 0.22, 0.24);
  vec3 hemi = mix(gndAmb, skyAmb, N.y * 0.5 + 0.5) * uAmbientMix;

  vec3 H = normalize(L + V);
  float specPow = mix(18.0, 56.0, plazaMask + roadMask * 0.5);
  float spec = pow(max(0.0, dot(N, H)), specPow) * mix(0.06, 0.28, plazaMask);

  vec3 lit = albedo * (hemi + sunCol * NdotL) + sunCol * spec;

  // Highway illuminated edge strip glow
  if (roadMask > 0.45) {
    float stripe = smoothstep(0.46, 0.56, roadMask) * (1.0 - smoothstep(0.60, 0.72, roadMask));
    lit += vec3(0.24, 0.85, 1.0) * stripe * 0.45;
  }

  // Multi-kilometer aerial perspective fog matching sky horizon
  float dist = length(uCamPos - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, uAerialPower));
  vec3 fogCol = mix(vec3(0.56, 0.70, 0.86), vec3(0.90, 0.76, 0.62), pow(max(0.0, dot(-V, L)), 3.0) * 0.52);
  vec3 finalCol = mix(lit, fogCol, clamp(fogAmt, 0.0, 0.86));

  vec3 mapped = (finalCol * (2.51 * finalCol + 0.03)) / (finalCol * (2.43 * finalCol + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
uniform float uWaterLevel;
out vec3 vWorldPos;
void main() {
  vWorldPos = vec3(aPos.x, uWaterLevel, aPos.y);
  gl_Position = uViewProj * vec4(vWorldPos, 1.0);
}
`;

const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uWaveSpeed;
uniform float uSpecPow;
uniform float uFogDensity;
uniform float uAerialPower;
out vec4 outColor;

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float w1 = sin(vWorldPos.x * 0.055 + uTime * uWaveSpeed) * cos(vWorldPos.z * 0.048 - uTime * uWaveSpeed * 0.8);
  float w2 = sin((vWorldPos.x - vWorldPos.z) * 0.12 - uTime * uWaveSpeed * 1.4);
  vec3 N = normalize(vec3((w1 + w2 * 0.5) * 0.09, 1.0, (w1 * 0.7 - w2) * 0.09));

  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 4.0);
  vec3 deepWater = vec3(0.04, 0.24, 0.38);
  vec3 shallowWater = vec3(0.08, 0.44, 0.56);
  vec3 skyRefl = mix(vec3(0.55, 0.76, 0.94), vec3(0.98, 0.86, 0.68), pow(max(0.0, dot(reflect(-V, N), L)), 4.0));

  vec3 col = mix(mix(deepWater, shallowWater, 0.42 + w1 * 0.18), skyRefl, clamp(0.18 + fresnel * 0.82, 0.0, 0.95));

  vec3 H = normalize(L + V);
  float sunSpec = pow(max(0.0, dot(N, H)), uSpecPow) * 2.4;
  col += vec3(1.0, 0.92, 0.74) * sunSpec;

  float dist = length(uCamPos - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, uAerialPower));
  vec3 fogCol = vec3(0.72, 0.83, 0.94);
  col = mix(col, fogCol, clamp(fogAmt, 0.0, 0.90));

  vec3 mapped = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 0.88);
}
`;

// Crown-jewel Shader: Dual-lobe Glazed Ceramic Clearcoat + Anisotropic Brushed Metal PBR!
const PBR_INSTANCED_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aTangent;

layout(location = 4) in vec4 aModel0;
layout(location = 5) in vec4 aModel1;
layout(location = 6) in vec4 aModel2;
layout(location = 7) in vec4 aModel3;
layout(location = 8) in vec4 aColorMat;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vTangent;
out vec2 vUv;
out vec3 vBaseColor;
out float vMatMode;

void main() {
  mat4 model = mat4(aModel0, aModel1, aModel2, aModel3);
  vec4 wp = model * vec4(aPos, 1.0);
  mat3 rotMat = mat3(model);
  vWorldPos = wp.xyz;
  vNormal = normalize(rotMat * aNormal);
  vTangent = normalize(rotMat * aTangent);
  vUv = aUv;
  vBaseColor = aColorMat.rgb;
  vMatMode = aColorMat.a;
  gl_Position = uViewProj * wp;
}
`;

const PBR_INSTANCED_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vTangent;
in vec2 vUv;
in vec3 vBaseColor;
in float vMatMode;

uniform sampler2D uMetalAlbedo;
uniform sampler2D uMetalNormal;
uniform sampler2D uHexEmissive;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;

// Ceramic clearcoat uniforms from world_engines_grid.json
uniform float uCeramicClearcoat;
uniform float uCeramicClearcoatRough;
uniform float uCeramicBaseRough;
uniform float uCeramicF0;
uniform float uCeramicCrazingScale;
uniform float uCeramicCrazingStrength;
uniform float uCeramicSubsurface;

// Brushed metal anisotropy uniforms from world_engines_grid.json
uniform float uMetalAniso;
uniform float uMetalBrushFreqU;
uniform float uMetalBrushFreqV;
uniform float uMetalBrushNormalAmp;
uniform float uMetalRoughU;
uniform float uMetalRoughV;
uniform float uMetalMetallic;
uniform float uMetalSpecBoost;

uniform float uAmbientMix;
uniform float uFogDensity;
uniform float uAerialPower;

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Procedural ceramic micro-glaze crazing (fine kiln crackle visible up close at LOD 2)
float ceramicCrazing(vec2 uv) {
  vec2 g = floor(uv);
  vec2 f = fract(uv);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 r = o + vec2(hash12(g + o), hash12(g + o + 19.7)) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return 1.0 - smoothstep(0.015, 0.085, edge);
}

vec3 sampleEnvSky(vec3 R, vec3 L) {
  float h = clamp(R.y, -0.2, 1.0);
  vec3 sky = mix(vec3(0.76, 0.84, 0.94), vec3(0.11, 0.30, 0.64), pow(max(0.0, h), 0.65));
  sky = mix(vec3(0.20, 0.25, 0.28), sky, smoothstep(-0.18, 0.06, h));
  float sunRefl = pow(max(0.0, dot(R, L)), 38.0) * 1.9;
  return sky + vec3(1.0, 0.90, 0.72) * sunRefl;
}

float ggxD(float NdotH, float alpha) {
  float a2 = alpha * alpha;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / (3.14159265 * denom * denom + 1e-5);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent - N * dot(vTangent, N));
  vec3 B = normalize(cross(N, T));
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  float dist = length(uCamPos - vWorldPos);
  float lodClose = 1.0 - smoothstep(120.0, 420.0, dist);
  vec3 sunCol = vec3(1.48, 1.32, 1.08);
  vec3 hemiAmb = mix(vec3(0.18, 0.22, 0.28), vec3(0.42, 0.62, 0.90), N.y * 0.5 + 0.5) * uAmbientMix;

  vec3 lit = vec3(0.0);

  if (vMatMode < 0.5) {
    // =========================================================================
    // GLAZED CERAMIC DUAL-LOBE CLEARCOAT PBR SHADER
    // =========================================================================
    float crazing = ceramicCrazing(vUv * uCeramicCrazingScale) * lodClose;
    // Subtle 6-wedge architectural seam bevel groove on hex top faces
    float seam = (1.0 - smoothstep(0.02, 0.075, vUv.x)) + (1.0 - smoothstep(0.925, 0.98, vUv.x));
    seam *= smoothstep(0.65, 0.95, abs(N.y));

    vec3 Ncoat = normalize(N + (T * (crazing - 0.5) + B * (seam - 0.3)) * uCeramicCrazingStrength * 0.42);
    float NdotL = max(0.0, dot(N, L));
    float NdotV = max(0.001, dot(Ncoat, V));
    float NdotH = max(0.0, dot(Ncoat, H));

    // Porcelain base albedo with kiln glaze depth & subsurface wrap scatter
    vec3 glazeAlbedo = vBaseColor * (1.0 - seam * 0.18) * (1.0 - crazing * 0.09);
    float wrapDiff = clamp((dot(N, L) + uCeramicSubsurface) / (1.0 + uCeramicSubsurface), 0.0, 1.0);
    vec3 baseDiffuse = glazeAlbedo * (hemiAmb + sunCol * wrapDiff * 0.92);

    // Base satin ceramic specular lobe
    float baseD = ggxD(NdotH, uCeramicBaseRough * uCeramicBaseRough + 0.04);
    vec3 baseSpec = sunCol * baseD * 0.14 * NdotL;

    // Glossy Transparent Clearcoat Lobe + Schlick Fresnel Sky Reflection
    float F = uCeramicF0 + (1.0 - uCeramicF0) * pow(1.0 - NdotV, 5.0);
    float coatD = ggxD(NdotH, max(0.015, uCeramicClearcoatRough));
    vec3 coatSpec = sunCol * coatD * F * uCeramicClearcoat * 0.42 * max(0.15, NdotL);
    vec3 envRefl = sampleEnvSky(reflect(-V, Ncoat), L);
    vec3 clearcoatEnv = envRefl * (0.14 + F * 0.88) * uCeramicClearcoat * 0.62;

    lit = baseDiffuse + baseSpec + coatSpec + clearcoatEnv;

  } else if (vMatMode < 1.5) {
    // =========================================================================
    // ANISOTROPIC BRUSHED METAL PBR SHADER
    // =========================================================================
    vec3 texAlb = texture(uMetalAlbedo, vUv * 1.5).rgb;
    vec3 texNorm = texture(uMetalNormal, vUv * 1.5).rgb * 2.0 - 1.0;

    // Fine directional machined brushed-metal grooves along tangent U
    float brushFine = sin(vUv.x * uMetalBrushFreqU + hash12(floor(vUv * vec2(uMetalBrushFreqU, uMetalBrushFreqV))) * 6.2831);
    float brushStreak = hash12(vec2(floor(vUv.y * uMetalBrushFreqU * 1.4), floor(vUv.x * uMetalBrushFreqV)));
    float grainVal = mix(brushFine * 0.5 + 0.5, brushStreak, 0.55);

    vec3 Nbrush = normalize(
      N +
      T * (texNorm.x * 0.28 + (grainVal - 0.5) * uMetalBrushNormalAmp * 0.45) +
      B * (texNorm.y * 0.35 + (brushFine * uMetalBrushNormalAmp))
    );

    float NdotL = max(0.0, dot(Nbrush, L));
    float NdotV = max(0.001, dot(Nbrush, V));
    float NdotH = max(0.001, dot(Nbrush, H));
    float TdotH = dot(T, H);
    float BdotH = dot(B, H);

    // Anisotropic GGX / Ward microfacet distribution stretched perpendicular to brush strokes
    float ax = max(0.04, uMetalRoughU);
    float ay = max(0.08, mix(uMetalRoughU, uMetalRoughV, uMetalAniso));
    float anisoTerm = (TdotH * TdotH) / (ax * ax) + (BdotH * BdotH) / (ay * ay) + NdotH * NdotH;
    float D_aniso = 1.0 / (3.14159265 * ax * ay * anisoTerm * anisoTerm + 1e-4);

    vec3 metalTint = vBaseColor * mix(vec3(0.86), texAlb * 1.24, 0.52) * (0.90 + grainVal * 0.18);
    vec3 F0 = mix(vec3(0.04), metalTint, uMetalMetallic);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);

    vec3 diffuse = metalTint * (1.0 - uMetalMetallic) * (hemiAmb + sunCol * NdotL);
    vec3 specSun = F * D_aniso * sunCol * uMetalSpecBoost * 0.24 * max(0.08, NdotL);

    // Anisotropic environment reflection stretched along brushed grain
    vec3 R1 = reflect(-V, normalize(Nbrush + B * 0.14));
    vec3 R2 = reflect(-V, normalize(Nbrush - B * 0.14));
    vec3 envRefl = (sampleEnvSky(R1, L) + sampleEnvSky(R2, L)) * 0.5;
    vec3 specEnv = envRefl * F * (0.68 + 0.34 * uMetalAniso);

    lit = diffuse + specSun + specEnv;

  } else {
    // =========================================================================
    // CYBER-HEX EMISSIVE CORE / ARCHITECTURAL BEACON
    // =========================================================================
    vec3 hexGlow = texture(uHexEmissive, vUv * 2.0).rgb;
    float pulse = 0.78 + 0.22 * sin(uTime * 3.8 + vWorldPos.y * 0.09);
    float NdotL = max(0.0, dot(N, L));
    lit = vBaseColor * (0.55 + NdotL * 0.55) + (vBaseColor * 0.85 + hexGlow * 0.65) * pulse * 1.15;
  }

  // Multi-kilometer aerial perspective fog
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, uAerialPower));
  vec3 fogCol = mix(vec3(0.56, 0.70, 0.86), vec3(0.90, 0.76, 0.62), pow(max(0.0, dot(-V, L)), 3.0) * 0.52);
  vec3 finalCol = mix(lit, fogCol, clamp(fogAmt, 0.0, 0.86));

  vec3 mapped = (finalCol * (2.51 * finalCol + 0.03)) / (finalCol * (2.43 * finalCol + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const FX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 4) in vec4 aModel0;
layout(location = 5) in vec4 aModel1;
layout(location = 6) in vec4 aModel2;
layout(location = 7) in vec4 aModel3;
layout(location = 8) in vec4 aColorAlpha;
uniform mat4 uViewProj;
out vec4 vColorAlpha;
void main() {
  mat4 model = mat4(aModel0, aModel1, aModel2, aModel3);
  vColorAlpha = aColorAlpha;
  gl_Position = uViewProj * (model * vec4(aPos, 1.0));
}
`;

const FX_FS = `#version 300 es
precision highp float;
in vec4 vColorAlpha;
out vec4 outColor;
void main() {
  outColor = vColorAlpha;
}
`;

export class CeramicMetalPbrRenderer {
  constructor(glCanvas, matCfg, worldCfg, lodCfg) {
    this.glCanvas = glCanvas;
    this.matCfg = matCfg;
    this.worldCfg = worldCfg;
    this.lodCfg = lodCfg;
    this.lastDrawCalls = 0;
    this.webglErrorCount = 0;

    const gl = glCanvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true
    });
    if (!gl) {
      throw new Error("WebGL2 context unavailable");
    }
    this.gl = gl;

    this.projMat = Mat4.create();
    this.viewMat = Mat4.create();
    this.vpMat = Mat4.create();

    this.skyProg = this._createProgram(SKY_VS, SKY_FS);
    this.terrainProg = this._createProgram(TERRAIN_VS, TERRAIN_FS);
    this.waterProg = this._createProgram(WATER_VS, WATER_FS);
    this.pbrProg = this._createProgram(PBR_INSTANCED_VS, PBR_INSTANCED_FS);
    this.fxProg = this._createProgram(FX_VS, FX_FS);

    this.skyVao = gl.createVertexArray();
    this.terrainVao = null;
    this.terrainIndexCount = 0;

    this._initWaterMesh();
    this._initInstancedMeshes();
    this._initTextures();

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      throw new Error(`Shader compile failure: ${log}`);
    }
    return sh;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link failure: ${gl.getProgramInfoLog(prog)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  _createProceduralFallbackTexture(kind) {
    const gl = this.gl;
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (kind === "metal_albedo") {
          const streak = Math.sin(y * 1.15) * 14 + ((x * 13 + y * 97) % 19);
          const v = clamp(185 + streak, 130, 235);
          data[i] = v; data[i + 1] = v + 4; data[i + 2] = Math.min(255, v + 10); data[i + 3] = 255;
        } else if (kind === "metal_normal") {
          const dy = Math.sin(y * 1.8) * 18;
          data[i] = 128; data[i + 1] = clamp(128 + dy, 96, 160); data[i + 2] = 255; data[i + 3] = 255;
        } else if (kind === "stone") {
          const n = ((x * 37 ^ y * 91) & 63);
          data[i] = 115 + n; data[i + 1] = 126 + n; data[i + 2] = 105 + n; data[i + 3] = 255;
        } else {
          const grid = (x % 16 < 2 || y % 16 < 2) ? 210 : 40;
          data[i] = grid * 0.4; data[i + 1] = grid; data[i + 2] = 255; data[i + 3] = 255;
        }
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  _loadTextureAsync(tex, url) {
    const gl = this.gl;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
    };
    img.onerror = () => {};
    img.src = url;
  }

  _initTextures() {
    this.texMetalAlbedo = this._createProceduralFallbackTexture("metal_albedo");
    this.texMetalNormal = this._createProceduralFallbackTexture("metal_normal");
    this.texStone = this._createProceduralFallbackTexture("stone");
    this.texHexEmissive = this._createProceduralFallbackTexture("hex_emissive");

    this._loadTextureAsync(this.texMetalAlbedo, "../../textures/brushed_titanium_hull/albedo.png");
    this._loadTextureAsync(this.texMetalNormal, "../../textures/brushed_titanium_hull/normal.png");
    this._loadTextureAsync(this.texStone, "../../textures/mossy_ancient_stone/albedo.png");
    this._loadTextureAsync(this.texHexEmissive, "../../textures/cyber_hex_armor/emissive.png");
  }

  uploadTerrain(terrainGeom) {
    const gl = this.gl;
    if (this.terrainVao) gl.deleteVertexArray(this.terrainVao);
    this.terrainVao = gl.createVertexArray();
    gl.bindVertexArray(this.terrainVao);

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, terrainGeom.vertexData, gl.STATIC_DRAW);

    const stride = 12 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 8 * 4);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, terrainGeom.indices, gl.STATIC_DRAW);
    this.terrainIndexCount = terrainGeom.indices.length;

    gl.bindVertexArray(null);
  }

  _initWaterMesh() {
    const gl = this.gl;
    const h = this.worldCfg.halfSpanMeters * 1.15;
    const verts = new Float32Array([
      -h, -h,  -h, h,   h, h,
      -h, -h,   h, h,   h, -h
    ]);
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  _createInstancedBatch(meshVerts, maxInstances) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const meshVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, meshVbo);
    gl.bufferData(gl.ARRAY_BUFFER, meshVerts, gl.STATIC_DRAW);
    const stride = 11 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 8 * 4);

    const instData = new Float32Array(maxInstances * FLOATS_PER_INSTANCE);
    const instVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);

    const instStride = FLOATS_PER_INSTANCE * 4;
    for (let i = 0; i < 5; i++) {
      const loc = 4 + i;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, instStride, i * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    return {
      vao,
      instVbo,
      instData,
      maxInstances,
      vertexCount: meshVerts.length / 11,
      count: 0
    };
  }

  _initInstancedMeshes() {
    this.hexBatch = this._createInstancedBatch(createBeveledHexGeometry(), MAX_HEX_INSTANCES);
    this.wedgeBatch = this._createInstancedBatch(createTriangleWedgeGeometry(), MAX_WEDGE_INSTANCES);
    this.boxBatch = this._createInstancedBatch(createUnitBoxGeometry(), MAX_BOX_INSTANCES);
    this.dustBatch = this._createInstancedBatch(createUnitBoxGeometry(), 600);
    this.fxBatch = this._createInstancedBatch(createUnitBoxGeometry(), MAX_FX_INSTANCES);
  }

  _getSunDirection() {
    const az = (this.matCfg.sunAzimuthDeg * Math.PI) / 180;
    const el = (this.matCfg.sunElevationDeg * Math.PI) / 180;
    return [
      Math.cos(el) * Math.sin(az),
      Math.sin(el),
      Math.cos(el) * Math.cos(az)
    ];
  }

  renderFrame(camera, worldKernel, fractureSolver, bridgeDecks, elapsedSec) {
    const gl = this.gl;
    this.lastDrawCalls = 0;

    const w = this.glCanvas.width;
    const h = this.glCanvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.05, 0.11, 0.21, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = w / h;
    const fovRad = (camera.fovDeg * Math.PI) / 180;
    Mat4.perspective(this.projMat, fovRad, aspect, camera.nearPlane, camera.farPlane);
    Mat4.lookAt(this.viewMat, camera.eye, camera.target, camera.up);
    Mat4.multiply(this.vpMat, this.projMat, this.viewMat);

    const sunDir = this._getSunDirection();

    // Compute camera basis vectors for sky dome
    let fx = camera.target[0] - camera.eye[0];
    let fy = camera.target[1] - camera.eye[1];
    let fz = camera.target[2] - camera.eye[2];
    let fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    let rx = fy * camera.up[2] - fz * camera.up[1];
    let ry = fz * camera.up[0] - fx * camera.up[2];
    let rz = fx * camera.up[1] - fy * camera.up[0];
    let rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    // 1. Sky Dome pass
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProg);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamRight"), rx, ry, rz);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamUp"), ux, uy, uz);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamForward"), fx, fy, fz);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uTanHalfFov"), Math.tan(fovRad * 0.5));
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uAspect"), aspect);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uSunDir"), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uTime"), elapsedSec);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls += 1;
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);

    // 2. Multi-Kilometer Terrain pass
    if (this.terrainVao && this.terrainIndexCount > 0) {
      gl.useProgram(this.terrainProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.terrainProg, "uViewProj"), false, this.vpMat);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uCamPos"), camera.eye);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uSunDir"), sunDir);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uWaterLevel"), worldKernel.waterLevel);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uFogDensity"), this.matCfg.fogDensity);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uAerialPower"), this.matCfg.aerialPerspectivePower);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uAmbientMix"), this.matCfg.ambientHemisphereMix);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texStone);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uStoneTex"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texMetalAlbedo);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uMetalTex"), 1);

      gl.bindVertexArray(this.terrainVao);
      gl.drawElements(gl.TRIANGLES, this.terrainIndexCount, gl.UNSIGNED_INT, 0);
      this.lastDrawCalls += 1;
    }

    // 3. Populate dynamic LOD-aware PBR batches
    this._packSceneBatches(camera, worldKernel, fractureSolver, bridgeDecks, elapsedSec);

    // 4. Render Glazed Ceramic & Brushed Metal PBR instanced meshes
    gl.useProgram(this.pbrProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.pbrProg, "uViewProj"), false, this.vpMat);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uCamPos"), camera.eye);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uSunDir"), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uTime"), elapsedSec);

    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicClearcoat"), this.matCfg.ceramicClearcoatStrength);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicClearcoatRough"), this.matCfg.ceramicClearcoatRoughness);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicBaseRough"), this.matCfg.ceramicBaseRoughness);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicF0"), this.matCfg.ceramicFresnelF0);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicCrazingScale"), this.matCfg.ceramicCrazingScale);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicCrazingStrength"), this.matCfg.ceramicCrazingStrength);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCeramicSubsurface"), this.matCfg.ceramicSubsurfaceLift);

    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalAniso"), this.matCfg.metalAnisotropy);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalBrushFreqU"), this.matCfg.metalBrushFreqU);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalBrushFreqV"), this.matCfg.metalBrushFreqV);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalBrushNormalAmp"), this.matCfg.metalBrushNormalAmp);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalRoughU"), this.matCfg.metalRoughnessU);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalRoughV"), this.matCfg.metalRoughnessV);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalMetallic"), this.matCfg.metalMetallic);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uMetalSpecBoost"), this.matCfg.metalSpecularBoost);

    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uAmbientMix"), this.matCfg.ambientHemisphereMix);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uFogDensity"), this.matCfg.fogDensity);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uAerialPower"), this.matCfg.aerialPerspectivePower);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texMetalAlbedo);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uMetalAlbedo"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texMetalNormal);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uMetalNormal"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texHexEmissive);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uHexEmissive"), 2);

    this._drawBatch(this.hexBatch);
    // Disable backface culling for fractured spinning triangles so both sides always look crisp
    gl.disable(gl.CULL_FACE);
    this._drawBatch(this.wedgeBatch);
    gl.enable(gl.CULL_FACE);
    this._drawBatch(this.boxBatch);

    // 5. Shimmering Coastal & River Water pass
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.waterProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.waterProg, "uViewProj"), false, this.vpMat);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uWaterLevel"), worldKernel.waterLevel);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uCamPos"), camera.eye);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uSunDir"), sunDir);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uTime"), elapsedSec);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uWaveSpeed"), this.matCfg.waterWaveSpeed);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uSpecPow"), this.matCfg.waterSpecularPow);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uFogDensity"), this.matCfg.fogDensity);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uAerialPower"), this.matCfg.aerialPerspectivePower);
    gl.bindVertexArray(this.waterVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.lastDrawCalls += 1;

    // 6. Soft Alpha-Blended Dust Puffs pass (never blows out to pure white!)
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.fxProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.fxProg, "uViewProj"), false, this.vpMat);
    this._drawBatch(this.dustBatch);

    // 7. Additive FX pass (Kinetic Lance Beams, Shockwave Rings, Sparks, Traffic Light Streaks)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    this._drawBatch(this.fxBatch);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);

    const err = gl.getError();
    if (err !== gl.NO_ERROR) {
      this.webglErrorCount += 1;
    }
  }

  _drawBatch(batch) {
    if (batch.count <= 0) return;
    const gl = this.gl;
    gl.bindVertexArray(batch.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.instVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.instData.subarray(0, batch.count * FLOATS_PER_INSTANCE));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, batch.vertexCount, batch.count);
    this.lastDrawCalls += 1;
  }

  _packSceneBatches(camera, worldKernel, fractureSolver, bridgeDecks, elapsedSec) {
    const hexB = this.hexBatch;
    const wedgeB = this.wedgeBatch;
    const boxB = this.boxBatch;
    const dustB = this.dustBatch;
    const fxB = this.fxBatch;
    hexB.count = 0;
    wedgeB.count = 0;
    boxB.count = 0;
    dustB.count = 0;
    fxB.count = 0;

    const pushHex = (x, y, z, yaw, sx, sy, sz, col, mat) => {
      if (hexB.count >= hexB.maxInstances) return;
      writeYawTransform(hexB.instData, hexB.count * FLOATS_PER_INSTANCE, x, y, z, yaw, sx, sy, sz, col[0], col[1], col[2], mat);
      hexB.count += 1;
    };
    const pushWedge = (x, y, z, rx, ry, rz, sx, sy, sz, col, mat) => {
      if (wedgeB.count >= wedgeB.maxInstances) return;
      writeTransform(wedgeB.instData, wedgeB.count * FLOATS_PER_INSTANCE, x, y, z, rx, ry, rz, sx, sy, sz, col[0], col[1], col[2], mat);
      wedgeB.count += 1;
    };
    const pushBox = (x, y, z, yaw, sx, sy, sz, col, mat) => {
      if (boxB.count >= boxB.maxInstances) return;
      writeYawTransform(boxB.instData, boxB.count * FLOATS_PER_INSTANCE, x, y, z, yaw, sx, sy, sz, col[0], col[1], col[2], mat);
      boxB.count += 1;
    };
    const pushFx = (x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, a) => {
      if (fxB.count >= fxB.maxInstances) return;
      writeTransform(fxB.instData, fxB.count * FLOATS_PER_INSTANCE, x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, a);
      fxB.count += 1;
    };

    const camX = camera.eye[0];
    const camY = camera.eye[1];
    const camZ = camera.eye[2];
    const bevelDist = this.lodCfg.bevelDetailDistance;
    const microDist = this.lodCfg.microPropsDistance;

    // A. Pack intact hexagonal buildings with dynamic Zoom LOD progression!
    for (let i = 0; i < fractureSolver.hexCells.length; i++) {
      const c = fractureSolver.hexCells[i];
      if (c.layers <= 0) continue;

      const totalH = c.layers * c.layerHeight;
      const dist = Math.hypot(c.x - camX, (c.baseY + totalH) - camY, c.z - camZ);
      const flash = c.damageFlash;
      const col = flash > 0.01
        ? [clamp(c.color[0] + flash * 0.7, 0, 1.4), clamp(c.color[1] + flash * 0.5, 0, 1.4), clamp(c.color[2] + flash * 0.3, 0, 1.4)]
        : c.color;

      // Base structural hex column
      pushHex(c.x, c.baseY, c.z, c.yaw, c.radius, totalH, c.radius, col, c.matMode);

      // LOD 1+: Contrasting glazed-ceramic / brushed-metal roof terrace cap + luminous architectural collar
      if (dist < this.lodCfg.tier1DistrictRadius) {
        const capMat = c.matMode === MAT_CERAMIC ? MAT_BRUSHED_METAL : MAT_CERAMIC;
        pushHex(c.x, c.baseY + totalH, c.z, c.yaw, c.radius * 0.92, Math.min(3.4, c.layerHeight * 0.32), c.radius * 0.92, c.roofColor, capMat);

        if (c.isSpire) {
          // Tall brushed-metal beacon needle + glowing emissive crown visible from kilometers away
          pushHex(c.x, c.baseY + totalH + 3.0, c.z, c.yaw, c.radius * 0.42, 24.0, c.radius * 0.42, c.coreColor, MAT_EMISSIVE_CORE);
          pushBox(c.x, c.baseY + totalH + 42.0, c.z, elapsedSec * 0.6, 2.6, 36.0, 2.6, [0.92, 0.95, 0.98], MAT_BRUSHED_METAL);
        } else if (!c.isPlaza && c.layers >= 2) {
          // Glowing mid-tower window band
          pushHex(c.x, c.baseY + totalH * 0.52, c.z, c.yaw, c.radius * 1.03, 1.4, c.radius * 1.03, c.coreColor, MAT_EMISSIVE_CORE);
        }
      } else if (c.isSpire) {
        // LOD 0 distant spire beacon silhouette
        pushHex(c.x, c.baseY + totalH, c.z, c.yaw, c.radius * 0.46, 34.0, c.radius * 0.46, c.coreColor, MAT_EMISSIVE_CORE);
      }

      // LOD 2 (Close-up Micro Bevel & 6-Wedge Fracture Detail):
      // Render explicit inlaid 6-wedge brushed-metal roof ribs & ceramic terrace crowns!
      if (dist < bevelDist && !c.isPlaza) {
        const topY = c.baseY + totalH + Math.min(3.4, c.layerHeight * 0.32) + 0.35;
        for (let k = 0; k < 3; k++) {
          const ribYaw = c.yaw + (k * Math.PI) / 3;
          pushBox(c.x, topY, c.z, ribYaw, c.radius * 1.84, 0.65, 0.72, [0.84, 0.88, 0.92], MAT_BRUSHED_METAL);
        }
      }
      if (dist < microDist && c.layers >= 2 && !c.isSpire) {
        const topY = c.baseY + totalH + 3.4;
        pushHex(c.x, topY, c.z, c.yaw + Math.PI / 6, c.radius * 0.46, 2.2, c.radius * 0.46, c.color, c.matMode);
      }
    }

    // B. Pack brushed-metal river bridges & highway viaduct pillars
    for (let i = 0; i < bridgeDecks.length; i++) {
      const b = bridgeDecks[i];
      pushBox(b.x, b.y, b.z, b.yaw, 16.0, 2.6, b.len, [0.78, 0.83, 0.89], MAT_BRUSHED_METAL);
      pushBox(b.x, b.y + 1.5, b.z, b.yaw, 16.8, 0.65, b.len * 0.96, [0.24, 0.88, 1.0], MAT_EMISSIVE_CORE);
      if (i % 2 === 0) {
        pushBox(b.x, b.y - 16.0, b.z, b.yaw, 4.6, 30.0, 4.6, [0.64, 0.69, 0.76], MAT_BRUSHED_METAL);
      }
    }

    // C. Pack ALL active spinning 3D equilateral triangular wedge shards!
    for (let i = 0; i < fractureSolver.shards.length; i++) {
      const s = fractureSolver.shards[i];
      const fadeScale = clamp(s.life / 1.1, 0.0, 1.0);
      pushWedge(
        s.x, s.y, s.z,
        s.rx, s.ry, s.rz,
        s.scaleX * fadeScale, s.scaleY * fadeScale, s.scaleZ * fadeScale,
        s.color, s.matMode
      );
    }

    // D. Pack Volumetric Dust Puffs into alpha-blended warm stone-mist batch
    for (let i = 0; i < fractureSolver.dustPuffs.length; i++) {
      if (dustB.count >= dustB.maxInstances) break;
      const dp = fractureSolver.dustPuffs[i];
      const alpha = clamp(dp.life / dp.maxLife, 0, 1) * 0.22;
      writeTransform(
        dustB.instData, dustB.count * FLOATS_PER_INSTANCE,
        dp.x, dp.y, dp.z, 0.4, i * 0.7, 0.3,
        dp.size * 0.72, dp.size * 0.48, dp.size * 0.72,
        0.74, 0.70, 0.65, alpha
      );
      dustB.count += 1;
    }

    // E. Pack Orbital Kinetic Lance Beams
    for (let i = 0; i < fractureSolver.beams.length; i++) {
      const b = fractureSolver.beams[i];
      const alpha = clamp(b.life / b.maxLife, 0, 1);
      const mx = (b.x0 + b.x1) * 0.5;
      const my = (b.y0 + b.y1) * 0.5;
      const mz = (b.z0 + b.z1) * 0.5;
      const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
      const r = b.radius * (0.4 + alpha * 1.25);
      pushFx(mx, my, mz, 0, 0, 0, r, len, r, 0.45, 0.96, 1.0, alpha * 0.95);
      pushFx(mx, my, mz, 0, 0, 0, r * 2.4, len, r * 2.4, 0.16, 0.62, 1.0, alpha * 0.38);
    }

    // F. Pack Expanding Hexagonal Shockwave Rings (6 luminous ring segments per shockwave!)
    for (let i = 0; i < fractureSolver.shockwaves.length; i++) {
      const sw = fractureSolver.shockwaves[i];
      const alpha = clamp(sw.life / sw.maxLife, 0, 1);
      const segLen = sw.radius * 1.04;
      for (let k = 0; k < 6; k++) {
        const ang = (k * Math.PI) / 3;
        const sx = sw.x + Math.cos(ang) * sw.radius;
        const sz = sw.z + Math.sin(ang) * sw.radius;
        pushFx(sx, sw.y, sz, 0, -ang, 0, 2.4, 2.2, segLen, 0.38, 0.94, 1.0, alpha * 0.82);
      }
    }

    // G. Pack Glowing Impact Sparks
    for (let i = 0; i < fractureSolver.sparks.length; i++) {
      const sp = fractureSolver.sparks[i];
      const alpha = clamp(sp.life / sp.maxLife, 0, 1);
      pushFx(sp.x, sp.y, sp.z, 0, 0, 0, sp.size, sp.size * 1.6, sp.size, sp.color[0], sp.color[1], sp.color[2], alpha);
    }

    // H. Pack Moving Micro-Traffic Light Streaks along inter-town highways & bridges!
    const tLen = worldKernel.trafficCfg.streakLength;
    const tWid = worldKernel.trafficCfg.streakWidth;
    for (let i = 0; i < worldKernel.trafficAgents.length; i++) {
      const ag = worldKernel.trafficAgents[i];
      const tr = worldKernel.sampleRouteTransform(ag.routeIdx, ag.t, ag.laneOffset);
      if (ag.warm) {
        pushFx(tr.x, tr.y, tr.z, 0, tr.yaw, 0, tWid, 1.5, tLen, 1.0, 0.82, 0.42, 0.92);
      } else {
        pushFx(tr.x, tr.y, tr.z, 0, tr.yaw, 0, tWid, 1.5, tLen, 0.36, 0.92, 1.0, 0.92);
      }
    }
  }
}
