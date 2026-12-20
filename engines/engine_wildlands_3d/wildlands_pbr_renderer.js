/**
 * WebGL2 (#version 300 es) Open-World Survival PBR Renderer.
 * Loads local PBR textures (mossy_ancient_stone, alien_crystal_basalt,
 * stylized_desert_dunes, frozen_glacier_ice, brushed_titanium_hull) with
 * synchronous procedural fallback textures so frame 0 is never black.
 * Renders dynamic weather sky/clouds, elevation+slope PBR terrain, dynamic
 * campfire point lights, global lightning flash illumination, glacial river,
 * articulated 3D wildlife, destructible pine trees & crystal outcrops,
 * shattering 3D shards, and 3D slanted rain streaks + lightning bolts!
 */

import { Mat4, clamp } from "./math_spatial.js";
import { PROP_MAT_CRYSTAL, PROP_MAT_METAL, PROP_MAT_STONE, PROP_MAT_WOOD } from "./destructible_prop_solver.js";

const FLOATS_PER_INSTANCE = 20;
const MAX_BOX_INSTANCES = 5400;
const MAX_CONE_INSTANCES = 4200;
const MAX_FX_INSTANCES = 3600;

function writeInstance(buf, offset, x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, matMode) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);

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

function createUnitBoxMesh() {
  const faces = [
    { n: [0, 1, 0], p: [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], p: [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]] },
    { n: [0, 0, 1], p: [[-0.5, 0.5, 0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], p: [[0.5, 0.5, -0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [1, 0, 0], p: [[0.5, 0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5]] },
    { n: [-1, 0, 0], p: [[-0.5, 0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5]] }
  ];
  const uvs = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const out = [];
  for (const f of faces) {
    const idx = [0, 1, 2, 0, 2, 3];
    for (const k of idx) {
      const p = f.p[k];
      out.push(p[0], p[1], p[2], f.n[0], f.n[1], f.n[2], uvs[k][0], uvs[k][1]);
    }
  }
  return new Float32Array(out);
}

// Faceted 6-sided tapered prism/cone (y in [0, 1], base radius 0.65) for alpine pine foliage & crystal spires!
function createFacetedConeMesh() {
  const out = [];
  const sides = 6;
  const r = 0.68;
  for (let i = 0; i < sides; i++) {
    const a0 = (i * Math.PI * 2) / sides;
    const a1 = ((i + 1) * Math.PI * 2) / sides;
    const x0 = Math.cos(a0) * r, z0 = Math.sin(a0) * r;
    const x1 = Math.cos(a1) * r, z1 = Math.sin(a1) * r;
    const midA = (a0 + a1) * 0.5;
    const nx = Math.cos(midA) * 0.84;
    const ny = 0.54;
    const nz = Math.sin(midA) * 0.84;
    // Side facet triangle
    out.push(
      0, 1, 0, nx, ny, nz, 0.5, 0,
      x1, 0, z1, nx, ny, nz, 1, 1,
      x0, 0, z0, nx, ny, nz, 0, 1
    );
    // Base cap
    out.push(
      0, 0, 0, 0, -1, 0, 0.5, 0.5,
      x0, 0, z0, 0, -1, 0, 0, 1,
      x1, 0, z1, 0, -1, 0, 1, 1
    );
  }
  return new Float32Array(out);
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
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uCloudColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uCloudCover;
uniform float uLightningFlash;
uniform float uTime;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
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

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += noise(p) * a;
    p = p * 2.15 + vec2(13.7, -9.2);
    a *= 0.48;
  }
  return v;
}

void main() {
  vec3 dir = normalize(
    uCamForward +
    uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCamUp * (vNdc.y * uTanHalfFov)
  );
  float elev = clamp(dir.y, -0.2, 1.0);
  vec3 L = normalize(uSunDir);
  float sunAlign = max(0.0, dot(dir, L));

  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(max(0.0, elev), 0.65));

  // Sun or Moon glow attenuated when storm clouds roll over
  float clearAmt = 1.0 - uCloudCover * 0.78;
  float halo = (pow(sunAlign, 18.0) * 0.45 + pow(sunAlign, 180.0) * 1.45) * clearAmt;
  float disk = smoothstep(0.9988, 0.9996, sunAlign) * 2.4 * clearAmt;
  sky += uSunColor * (halo + disk);

  // Rolling volumetric storm cloud deck
  if (dir.y > 0.01) {
    vec2 cuv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.022, -uTime * 0.011);
    float c = fbm(cuv);
    float thresh = mix(0.62, 0.24, uCloudCover);
    float mask = smoothstep(thresh, thresh + 0.34, c) * smoothstep(0.01, 0.20, dir.y);
    float ridgeGlow = pow(sunAlign, 2.5) * (1.0 - uCloudCover * 0.6);
    vec3 cCol = uCloudColor * (0.65 + 0.45 * (1.0 - c)) + uSunColor * ridgeGlow * 0.35;
    // Lightning cloud under-glow
    cCol += vec3(0.75, 0.85, 1.2) * uLightningFlash * (0.45 + c * 0.95);
    sky = mix(sky, cCol, mask * (0.45 + uCloudCover * 0.52));
  }

  // Global lightning sky flash
  sky += vec3(0.55, 0.68, 0.98) * uLightningFlash * 0.85;

  if (dir.y < 0.0) {
    sky = mix(uSkyHorizon * 0.82, uSkyZenith * 0.35, clamp(-dir.y * 5.0, 0.0, 1.0));
  }

  vec3 mapped = (sky * (2.51 * sky + 0.03)) / (sky * (2.43 * sky + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aBankProx;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vBankProx;
void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vBankProx = aBankProx;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vBankProx;

uniform sampler2D uMossTex;
uniform sampler2D uBasaltTex;
uniform sampler2D uSandTex;
uniform sampler2D uSnowTex;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uWetness;
uniform float uLightningFlash;
uniform float uLightningBoost;
uniform float uSnowElev;
uniform float uSandElev;
uniform float uCliffSlope;
uniform vec4 uPointLights[6];
uniform int uPointLightCount;
uniform float uCampfireRadius;

out vec4 outColor;

float hash21t(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float tNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21t(i), hash21t(i + vec2(1.0, 0.0)), f.x),
    mix(hash21t(i + vec2(0.0, 1.0)), hash21t(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  vec3 mossCol = texture(uMossTex, vUv * 2.6).rgb;
  vec3 basaltCol = texture(uBasaltTex, vUv * 1.45).rgb;
  vec3 sandCol = texture(uSandTex, vUv * 1.8).rgb;
  vec3 snowCol = texture(uSnowTex, vUv * 0.95).rgb;

  // Natural multi-scale alpine meadow grass & pine-needle forest floor blended with mossy stone outcrops
  float m1 = tNoise(vWorldPos.xz * 0.032);
  float m2 = tNoise(vWorldPos.xz * 0.14 + 7.3);
  float m3 = tNoise(vWorldPos.xz * 0.55 - 3.1);
  vec3 lushGrass = mix(vec3(0.11, 0.27, 0.13), vec3(0.24, 0.38, 0.17), m1 * 0.65 + m2 * 0.35);
  vec3 pineFloor = mix(vec3(0.18, 0.24, 0.14), vec3(0.28, 0.24, 0.16), m2 * 0.6 + m3 * 0.4);
  vec3 meadow = mix(lushGrass, pineFloor, smoothstep(0.42, 0.78, m1));
  meadow = mix(meadow, mossCol * vec3(0.62, 0.84, 0.58), 0.08 + smoothstep(0.06, 0.24, 1.0 - N.y) * 0.62);

  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float sandBlend = clamp(vBankProx * 0.88 + (1.0 - smoothstep(uSandElev - 4.0, uSandElev + 4.5, vWorldPos.y)), 0.0, 1.0);
  float cliffBlend = smoothstep(uCliffSlope * 0.28, uCliffSlope * 0.88, slope);
  float snowBlend = smoothstep(uSnowElev - 34.0, uSnowElev + 18.0, vWorldPos.y) * (1.0 - smoothstep(0.26, 0.58, slope));

  vec3 albedo = mix(meadow, sandCol * vec3(0.86, 0.78, 0.62), sandBlend * 0.82);
  albedo = mix(albedo, basaltCol * vec3(0.74, 0.78, 0.88), cliffBlend);
  albedo = mix(albedo, mix(snowCol, vec3(0.92, 0.96, 1.0), 0.52), snowBlend);

  // Darken & gloss terrain when drenched by storm rain!
  albedo *= (1.0 - uWetness * 0.22);

  float NdotL = max(0.0, dot(N, L));
  vec3 H = normalize(L + V);
  float specPow = mix(16.0, 92.0, uWetness);
  float specStrength = mix(0.08, 0.62, uWetness);
  float sunSpec = pow(max(0.0, dot(N, H)), specPow) * specStrength * NdotL;

  vec3 hemi = mix(uAmbientColor * 0.40, uAmbientColor * 1.12, N.y * 0.5 + 0.5);
  vec3 lit = albedo * (hemi + uSunColor * NdotL) + uSunColor * sunSpec;

  // Dynamic Lightning Flash Terrain Illumination!
  if (uLightningFlash > 0.005) {
    vec3 Lbolt = normalize(vec3(-0.22, 0.92, 0.32));
    float bDiff = max(0.25, dot(N, Lbolt));
    float bSpec = pow(max(0.0, dot(N, normalize(Lbolt + V))), mix(18.0, 72.0, uWetness));
    vec3 flashCol = vec3(0.76, 0.86, 1.25) * uLightningFlash * uLightningBoost;
    lit += albedo * flashCol * bDiff * 0.48 + flashCol * bSpec * (0.28 + uWetness * 0.55);
  }

  // Dynamic Warm Flickering Campfire Point Lights illuminating surrounding terrain!
  for (int i = 0; i < 6; i++) {
    if (i >= uPointLightCount) break;
    vec3 lp = uPointLights[i].xyz;
    float lint = uPointLights[i].w;
    vec3 toL = lp - vWorldPos;
    float d = length(toL);
    if (d < uCampfireRadius) {
      float att = pow(1.0 - d / uCampfireRadius, 1.85) * lint;
      vec3 ld = toL / max(0.001, d);
      float diff = max(0.24, dot(N, ld));
      vec3 fireCol = vec3(3.15, 1.32, 0.34) * att;
      lit += albedo * fireCol * diff * 1.65;
    }
  }

  float dist = length(uCamPos - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.25));
  vec3 fogC = uFogColor + vec3(0.45, 0.55, 0.85) * uLightningFlash * 0.65;
  vec3 finalCol = mix(lit, fogC, clamp(fogAmt, 0.0, 0.95));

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
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uRainIntensity;
uniform float uLightningFlash;
out vec4 outColor;

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float w1 = sin(vWorldPos.x * 0.18 + uTime * 2.2) * cos(vWorldPos.z * 0.14 - uTime * 1.9);
  float rainRip = sin(vWorldPos.x * 0.95 + uTime * 14.0) * sin(vWorldPos.z * 0.95 - uTime * 12.0) * uRainIntensity;
  vec3 N = normalize(vec3((w1 + rainRip) * 0.11, 1.0, (w1 - rainRip) * 0.11));

  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.6);
  vec3 baseWater = vec3(0.04, 0.24, 0.34);
  vec3 refl = uSkyHorizon + vec3(0.65, 0.78, 1.1) * uLightningFlash * 0.95;
  vec3 col = mix(baseWater, refl, clamp(0.22 + fresnel * 0.78, 0.0, 0.95));

  vec3 H = normalize(L + V);
  float spec = pow(max(0.0, dot(N, H)), 76.0) * 1.8;
  col += uSunColor * spec + vec3(0.85, 0.92, 1.3) * uLightningFlash * 0.45;

  float dist = length(uCamPos - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.25));
  col = mix(col, uFogColor + vec3(0.45, 0.55, 0.85) * uLightningFlash * 0.65, clamp(fogAmt, 0.0, 0.94));

  vec3 mapped = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 0.86);
}
`;

const INSTANCED_PBR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aModel0;
layout(location = 4) in vec4 aModel1;
layout(location = 5) in vec4 aModel2;
layout(location = 6) in vec4 aModel3;
layout(location = 7) in vec4 aColorMat;

uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
out float vMatMode;

void main() {
  mat4 m = mat4(aModel0, aModel1, aModel2, aModel3);
  vec4 wp = m * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(m) * aNormal);
  vUv = aUv;
  vColor = aColorMat.rgb;
  vMatMode = aColorMat.a;
  gl_Position = uViewProj * wp;
}
`;

const INSTANCED_PBR_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
in float vMatMode;

uniform sampler2D uMossTex;
uniform sampler2D uCrystalEmissiveTex;
uniform sampler2D uMetalTex;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uWetness;
uniform float uLightningFlash;
uniform float uLightningBoost;
uniform vec4 uPointLights[6];
uniform int uPointLightCount;
uniform float uCampfireRadius;
uniform float uTime;

out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  vec3 albedo = vColor;
  vec3 emissive = vec3(0.0);
  float specPow = mix(22.0, 88.0, uWetness);
  float specGain = mix(0.12, 0.48, uWetness);

  if (vMatMode > 0.5 && vMatMode < 1.5) {
    // Weathered mossy stone ruins
    vec3 st = texture(uMossTex, vUv * 1.4).rgb;
    albedo *= mix(vec3(0.85), st * 1.25, 0.58);
  } else if (vMatMode >= 1.5 && vMatMode < 2.5) {
    // Glowing mineral crystals & amber wolf eyes!
    vec3 cGlow = texture(uCrystalEmissiveTex, vUv * 1.5).rgb;
    float pulse = 0.82 + 0.18 * sin(uTime * 3.6 + vWorldPos.x * 0.25);
    float fres = pow(1.0 - max(0.0, dot(N, V)), 2.6);
    emissive = (vColor * 0.92 + cGlow * 0.45) * (0.72 + fres * 0.95) * pulse;
    specPow = 96.0;
    specGain = 0.85;
  } else if (vMatMode >= 2.5) {
    // Brushed titanium explorer equipment / metal lantern
    vec3 mt = texture(uMetalTex, vUv * 1.5).rgb;
    albedo *= mix(vec3(0.85), mt * 1.25, 0.6);
    specPow = 84.0;
    specGain = 0.72;
  }

  float NdotL = max(0.0, dot(N, L));
  vec3 hemi = mix(uAmbientColor * 0.45, uAmbientColor * 1.15, N.y * 0.5 + 0.5);
  float spec = pow(max(0.0, dot(N, H)), specPow) * specGain * max(0.15, NdotL);
  vec3 lit = albedo * (hemi + uSunColor * NdotL) + uSunColor * spec + emissive;

  // Lightning flash boost on trees, wildlife, and shards
  if (uLightningFlash > 0.005) {
    float bDiff = max(0.3, N.y * 0.5 + 0.5);
    lit += albedo * vec3(0.76, 0.86, 1.25) * uLightningFlash * uLightningBoost * bDiff * 0.42;
  }

  // Dynamic warm campfire point-light illumination
  for (int i = 0; i < 6; i++) {
    if (i >= uPointLightCount) break;
    vec3 lp = uPointLights[i].xyz;
    float lint = uPointLights[i].w;
    vec3 toL = lp - vWorldPos;
    float d = length(toL);
    if (d < uCampfireRadius) {
      float att = pow(1.0 - d / uCampfireRadius, 1.8) * lint;
      vec3 ld = toL / max(0.001, d);
      float diff = max(0.24, dot(N, ld));
      lit += albedo * vec3(2.4, 1.08, 0.34) * att * diff * 1.55;
    }
  }

  float dist = length(uCamPos - vWorldPos);
  float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 1.25));
  vec3 fogC = uFogColor + vec3(0.45, 0.55, 0.85) * uLightningFlash * 0.65;
  vec3 finalCol = mix(lit, fogC, clamp(fogAmt, 0.0, 0.94));

  vec3 mapped = (finalCol * (2.51 * finalCol + 0.03)) / (finalCol * (2.43 * finalCol + 0.59) + 0.14);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const FX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 aModel0;
layout(location = 4) in vec4 aModel1;
layout(location = 5) in vec4 aModel2;
layout(location = 6) in vec4 aModel3;
layout(location = 7) in vec4 aColorAlpha;
uniform mat4 uViewProj;
out vec4 vColorAlpha;
void main() {
  mat4 m = mat4(aModel0, aModel1, aModel2, aModel3);
  vColorAlpha = aColorAlpha;
  gl_Position = uViewProj * (m * vec4(aPos, 1.0));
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

export class WildlandsPbrRenderer {
  constructor(glCanvas, worldCfg, texCfg, destrCfg, weatherCfg) {
    this.glCanvas = glCanvas;
    this.worldCfg = worldCfg;
    this.texCfg = texCfg;
    this.destrCfg = destrCfg;
    this.weatherCfg = weatherCfg;
    this.lastDrawCalls = 0;
    this.webglErrorCount = 0;

    const gl = glCanvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true
    });
    if (!gl) throw new Error("WebGL2 context unavailable");
    this.gl = gl;

    this.projMat = Mat4.create();
    this.viewMat = Mat4.create();
    this.vpMat = Mat4.create();

    this.skyProg = this._createProgram(SKY_VS, SKY_FS);
    this.terrainProg = this._createProgram(TERRAIN_VS, TERRAIN_FS);
    this.waterProg = this._createProgram(WATER_VS, WATER_FS);
    this.pbrProg = this._createProgram(INSTANCED_PBR_VS, INSTANCED_PBR_FS);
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
      throw new Error(`Shader compile failure: ${gl.getShaderInfoLog(sh)}`);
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

  _createFallbackTex(r, g, b, variation) {
    const gl = this.gl;
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const n = (((x * 37 ^ y * 91) + x * 13) & 31) - 16;
        data[i] = clamp(r + n * variation, 0, 255);
        data[i + 1] = clamp(g + n * variation, 0, 255);
        data[i + 2] = clamp(b + n * variation, 0, 255);
        data[i + 3] = 255;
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

  _loadTexAsync(tex, url) {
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
    this.texMoss = this._createFallbackTex(78, 114, 72, 1.4);
    this.texBasalt = this._createFallbackTex(58, 66, 82, 1.5);
    this.texSand = this._createFallbackTex(192, 174, 136, 1.1);
    this.texSnow = this._createFallbackTex(228, 238, 248, 0.7);
    this.texCrystalGlow = this._createFallbackTex(72, 232, 255, 1.5);
    this.texMetal = this._createFallbackTex(188, 198, 210, 1.0);

    this._loadTexAsync(this.texMoss, "../../textures/mossy_ancient_stone/albedo.png");
    this._loadTexAsync(this.texBasalt, "../../textures/alien_crystal_basalt/albedo.png");
    this._loadTexAsync(this.texCrystalGlow, "../../textures/alien_crystal_basalt/emissive.png");
    this._loadTexAsync(this.texSand, "../../textures/stylized_desert_dunes/albedo.png");
    this._loadTexAsync(this.texSnow, "../../textures/frozen_glacier_ice/albedo.png");
    this._loadTexAsync(this.texMetal, "../../textures/brushed_titanium_hull/albedo.png");
  }

  uploadTerrain(geom) {
    const gl = this.gl;
    if (this.terrainVao) gl.deleteVertexArray(this.terrainVao);
    this.terrainVao = gl.createVertexArray();
    gl.bindVertexArray(this.terrainVao);

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, geom.vertexData, gl.STATIC_DRAW);

    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 8 * 4);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.STATIC_DRAW);
    this.terrainIndexCount = geom.indices.length;
    gl.bindVertexArray(null);
  }

  _initWaterMesh() {
    const gl = this.gl;
    const h = this.worldCfg.halfSpanMeters * 1.1;
    const verts = new Float32Array([-h, -h, -h, h, h, h, -h, -h, h, h, h, -h]);
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  _createBatch(meshVerts, maxInstances) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const meshVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, meshVbo);
    gl.bufferData(gl.ARRAY_BUFFER, meshVerts, gl.STATIC_DRAW);
    const stride = 8 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);

    const instData = new Float32Array(maxInstances * FLOATS_PER_INSTANCE);
    const instVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
    const instStride = FLOATS_PER_INSTANCE * 4;
    for (let i = 0; i < 5; i++) {
      const loc = 3 + i;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, instStride, i * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    return { vao, instVbo, instData, maxInstances, vertexCount: meshVerts.length / 8, count: 0 };
  }

  _initInstancedMeshes() {
    this.boxBatch = this._createBatch(createUnitBoxMesh(), MAX_BOX_INSTANCES);
    this.coneBatch = this._createBatch(createFacetedConeMesh(), MAX_CONE_INSTANCES);
    this.fxBatch = this._createBatch(createUnitBoxMesh(), MAX_FX_INSTANCES);
  }

  renderFrame(camera, terrain, weather, fauna, props, playerState, elapsedSec) {
    const gl = this.gl;
    this.lastDrawCalls = 0;

    const w = this.glCanvas.width;
    const h = this.glCanvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.04, 0.08, 0.14, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = w / h;
    const fovRad = (camera.fovDeg * Math.PI) / 180;
    Mat4.perspective(this.projMat, fovRad, aspect, camera.nearPlane, camera.farPlane);
    Mat4.lookAt(this.viewMat, camera.eye, camera.target, camera.up);
    Mat4.multiply(this.vpMat, this.projMat, this.viewMat);

    // Camera basis for sky dome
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

    // Gather up to 6 nearest active campfire point lights
    const activeLights = props.getActiveCampfireLights(playerState.pos, this.destrCfg.maxActivePointLights);
    const pointLightFlat = new Float32Array(24);
    for (let i = 0; i < activeLights.length; i++) {
      pointLightFlat[i * 4] = activeLights[i][0];
      pointLightFlat[i * 4 + 1] = activeLights[i][1];
      pointLightFlat[i * 4 + 2] = activeLights[i][2];
      pointLightFlat[i * 4 + 3] = activeLights[i][3];
    }

    // 1. Dynamic Weather Sky Dome + Storm Cloud Deck + Lightning Sky Flash
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProg);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamRight"), rx, ry, rz);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamUp"), ux, uy, uz);
    gl.uniform3f(gl.getUniformLocation(this.skyProg, "uCamForward"), fx, fy, fz);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uTanHalfFov"), Math.tan(fovRad * 0.5));
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uAspect"), aspect);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uSkyZenith"), weather.skyZenith);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uSkyHorizon"), weather.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uCloudColor"), weather.cloudColor);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uSunDir"), weather.sunDir);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, "uSunColor"), weather.sunColor);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uCloudCover"), weather.cloudCover);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uLightningFlash"), weather.lightningFlash);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, "uTime"), elapsedSec);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls += 1;
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);

    // 2. Multi-Kilometer Elevation & Slope PBR Terrain pass
    if (this.terrainVao && this.terrainIndexCount > 0) {
      gl.useProgram(this.terrainProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.terrainProg, "uViewProj"), false, this.vpMat);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uCamPos"), camera.eye);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uSunDir"), weather.sunDir);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uSunColor"), weather.sunColor);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uAmbientColor"), weather.ambientColor);
      gl.uniform3fv(gl.getUniformLocation(this.terrainProg, "uFogColor"), weather.fogColor);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uFogDensity"), weather.fogDensity);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uWetness"), weather.wetness);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uLightningFlash"), weather.lightningFlash);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uLightningBoost"), this.weatherCfg.lightningPeakBoost);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uSnowElev"), this.texCfg.snowElevationMeters);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uSandElev"), this.texCfg.sandElevationMeters);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uCliffSlope"), this.texCfg.cliffSlopeThreshold);
      gl.uniform4fv(gl.getUniformLocation(this.terrainProg, "uPointLights"), pointLightFlat);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uPointLightCount"), activeLights.length);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, "uCampfireRadius"), this.destrCfg.campfireLightRadius);

      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texMoss);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uMossTex"), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBasalt);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uBasaltTex"), 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texSand);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uSandTex"), 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texSnow);
      gl.uniform1i(gl.getUniformLocation(this.terrainProg, "uSnowTex"), 3);

      gl.bindVertexArray(this.terrainVao);
      gl.drawElements(gl.TRIANGLES, this.terrainIndexCount, gl.UNSIGNED_INT, 0);
      this.lastDrawCalls += 1;
    }

    // 3. Pack Instanced Props, Articulated Wildlife, Explorer Avatar, Shards & Weather VFX
    this._packInstances(camera, weather, fauna, props, playerState, elapsedSec);

    // 4. Render Instanced PBR Meshes (Boxes & Cones)
    gl.useProgram(this.pbrProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.pbrProg, "uViewProj"), false, this.vpMat);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uCamPos"), camera.eye);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uSunDir"), weather.sunDir);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uSunColor"), weather.sunColor);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uAmbientColor"), weather.ambientColor);
    gl.uniform3fv(gl.getUniformLocation(this.pbrProg, "uFogColor"), weather.fogColor);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uFogDensity"), weather.fogDensity);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uWetness"), weather.wetness);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uLightningFlash"), weather.lightningFlash);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uLightningBoost"), this.weatherCfg.lightningPeakBoost);
    gl.uniform4fv(gl.getUniformLocation(this.pbrProg, "uPointLights"), pointLightFlat);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uPointLightCount"), activeLights.length);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uCampfireRadius"), this.destrCfg.campfireLightRadius);
    gl.uniform1f(gl.getUniformLocation(this.pbrProg, "uTime"), elapsedSec);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texMoss);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uMossTex"), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texCrystalGlow);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uCrystalEmissiveTex"), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texMetal);
    gl.uniform1i(gl.getUniformLocation(this.pbrProg, "uMetalTex"), 2);

    this._drawBatch(this.boxBatch);
    gl.disable(gl.CULL_FACE);
    this._drawBatch(this.coneBatch);
    gl.enable(gl.CULL_FACE);

    // 5. Shimmering Glacial River Water pass
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.waterProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.waterProg, "uViewProj"), false, this.vpMat);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uWaterLevel"), terrain.waterLevel);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uCamPos"), camera.eye);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uSunDir"), weather.sunDir);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uSunColor"), weather.sunColor);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uSkyHorizon"), weather.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, "uFogColor"), weather.fogColor);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uFogDensity"), weather.fogDensity);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uTime"), elapsedSec);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uRainIntensity"), weather.rainIntensity);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, "uLightningFlash"), weather.lightningFlash);
    gl.bindVertexArray(this.waterVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.lastDrawCalls += 1;

    // 6. Additive 3D Weather & VFX pass (Rain Streaks, Lightning Bolts, Campfire Flames, Embers, Harvest Beams)
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(this.fxProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.fxProg, "uViewProj"), false, this.vpMat);
    this._drawBatch(this.fxBatch);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);

    const err = gl.getError();
    if (err !== gl.NO_ERROR) this.webglErrorCount += 1;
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

  _packInstances(camera, weather, fauna, props, playerState, elapsedSec) {
    const boxB = this.boxBatch;
    const coneB = this.coneBatch;
    const fxB = this.fxBatch;
    boxB.count = 0;
    coneB.count = 0;
    fxB.count = 0;

    const pushBox = (x, y, z, rx, ry, rz, sx, sy, sz, col, mat) => {
      if (boxB.count >= boxB.maxInstances) return;
      writeInstance(boxB.instData, boxB.count * FLOATS_PER_INSTANCE, x, y, z, rx, ry, rz, sx, sy, sz, col[0], col[1], col[2], mat);
      boxB.count += 1;
    };
    const pushCone = (x, y, z, rx, ry, rz, sx, sy, sz, col, mat) => {
      if (coneB.count >= coneB.maxInstances) return;
      writeInstance(coneB.instData, coneB.count * FLOATS_PER_INSTANCE, x, y, z, rx, ry, rz, sx, sy, sz, col[0], col[1], col[2], mat);
      coneB.count += 1;
    };
    const pushFx = (x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, a) => {
      if (fxB.count >= fxB.maxInstances) return;
      writeInstance(fxB.instData, fxB.count * FLOATS_PER_INSTANCE, x, y, z, rx, ry, rz, sx, sy, sz, r, g, b, a);
      fxB.count += 1;
    };

    const camX = camera.eye[0];
    const camZ = camera.eye[2];

    // A. Destructible Alpine Pine Trees (wind-swaying layered evergreen cones + rugged trunks)
    const barkCol = [0.30, 0.19, 0.11];
    const pineDark = [0.06, 0.21, 0.12];
    const pineMid = [0.09, 0.30, 0.17];
    const pineSnow = [0.76, 0.86, 0.94];
    for (let i = 0; i < props.trees.length; i++) {
      const t = props.trees[i];
      if (!t.alive) continue;
      if (Math.hypot(t.x - camX, t.z - camZ) > 920.0) continue;
      const s = t.scale;
      const sway = Math.sin(elapsedSec * 2.1 + t.swayPhase) * 0.055 * weather.windStrength;
      pushBox(t.x, t.y + 3.0 * s, t.z, 0, t.yaw, sway * 0.4, 0.92 * s, 6.2 * s, 0.92 * s, barkCol, PROP_MAT_WOOD);
      pushCone(t.x, t.y + 3.8 * s, t.z, sway, t.yaw, sway * 0.6, 5.2 * s, 6.6 * s, 5.2 * s, pineDark, PROP_MAT_WOOD);
      pushCone(t.x, t.y + 7.2 * s, t.z, sway * 1.2, t.yaw + 0.5, sway * 0.8, 4.1 * s, 6.0 * s, 4.1 * s, pineMid, PROP_MAT_WOOD);
      pushCone(t.x, t.y + 10.4 * s, t.z, sway * 1.5, t.yaw + 1.0, sway, 2.8 * s, 5.2 * s, 2.8 * s, t.snowCap ? pineSnow : pineMid, PROP_MAT_WOOD);
    }

    // B. Destructible Glowing Mineral Crystal Outcrops (clustered angled crystal spires)
    for (let i = 0; i < props.crystals.length; i++) {
      const c = props.crystals[i];
      if (!c.alive) continue;
      if (Math.hypot(c.x - camX, c.z - camZ) > 680.0) continue;
      const s = c.scale;
      pushCone(c.x, c.y - 0.3, c.z, 0.08, c.yaw, 0.05, 1.85 * s, 5.8 * s, 1.85 * s, c.color, PROP_MAT_CRYSTAL);
      pushCone(c.x + 1.2 * s, c.y - 0.2, c.z + 0.6 * s, 0.32, c.yaw + 1.1, -0.28, 1.35 * s, 4.2 * s, 1.35 * s, c.color, PROP_MAT_CRYSTAL);
      pushCone(c.x - 1.1 * s, c.y - 0.2, c.z - 0.8 * s, -0.28, c.yaw + 2.3, 0.34, 1.25 * s, 3.6 * s, 1.25 * s, c.color, PROP_MAT_CRYSTAL);
    }

    // C. Ancient Mossy Stone Ruins
    const ruinCol = [0.64, 0.68, 0.66];
    for (let i = 0; i < props.ruins.length; i++) {
      const r = props.ruins[i];
      if (Math.hypot(r.x - camX, r.z - camZ) > 960.0) continue;
      pushBox(r.x, r.y + r.height * 0.5, r.z, 0, r.yaw, 0, r.width, r.height, r.width, ruinCol, PROP_MAT_STONE);
      if (r.hasArch) {
        const dx = Math.cos(r.yaw) * 6.5;
        const dz = -Math.sin(r.yaw) * 6.5;
        pushBox(r.x + dx, r.y + r.height * 0.48, r.z + dz, 0, r.yaw, 0, r.width, r.height * 0.96, r.width, ruinCol, PROP_MAT_STONE);
        pushBox(r.x + dx * 0.5, r.y + r.height + 0.7, r.z + dz * 0.5, 0, r.yaw, 0, 9.8, 1.9, r.width * 1.1, ruinCol, PROP_MAT_STONE);
      }
    }

    // D. Survival Campfires (stone hearth ring + crossed logs + flickering multi-tongue flames!)
    for (let i = 0; i < props.campfires.length; i++) {
      const cf = props.campfires[i];
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        pushBox(cf.x + Math.cos(a) * 1.75, cf.y + 0.35, cf.z + Math.sin(a) * 1.75, 0, a, 0, 0.85, 0.65, 0.75, ruinCol, PROP_MAT_STONE);
      }
      pushBox(cf.x, cf.y + 0.52, cf.z, 0.18, 0.4, 0.15, 0.42, 0.42, 2.6, barkCol, PROP_MAT_WOOD);
      pushBox(cf.x, cf.y + 0.52, cf.z, -0.15, 1.9, -0.18, 0.42, 0.42, 2.6, barkCol, PROP_MAT_WOOD);

      // Flickering volumetric 3D campfire flames
      const flk = cf.intensity;
      const sway = Math.sin(elapsedSec * 14.0 + cf.phase) * 0.18;
      pushFx(cf.x, cf.y + 1.65 * flk, cf.z, sway, elapsedSec * 2.5, -sway, 1.35, 2.65 * flk, 1.35, 1.0, 0.44, 0.08, 0.85);
      pushFx(cf.x, cf.y + 1.35 * flk, cf.z, -sway, elapsedSec * -3.1, sway, 0.82, 1.95 * flk, 0.82, 1.0, 0.86, 0.32, 0.94);
    }

    // E. Tumbling 3D Wood Logs & Faceted Crystal Shards!
    for (let i = 0; i < props.shards.length; i++) {
      const sh = props.shards[i];
      const fade = clamp(sh.life / 1.0, 0, 1);
      if (sh.isCone) {
        pushCone(sh.x, sh.y, sh.z, sh.rx, sh.ry, sh.rz, sh.sx * fade, sh.sy * fade, sh.sz * fade, sh.color, sh.matMode);
      } else {
        pushBox(sh.x, sh.y, sh.z, sh.rx, sh.ry, sh.rz, sh.sx * fade, sh.sy * fade, sh.sz * fade, sh.color, sh.matMode);
      }
    }

    // F. Articulated 3D Wildlife (Grazing/Fleeing Stag Herds + Shadow Wolf Packs with Amber Eyes!)
    fauna.packInstances(pushBox, camera.eye);

    // G. Third-Person Explorer / Survivor Avatar (cloak, striding legs, titanium pack, glowing lantern!)
    if (playerState) {
      const px = playerState.pos[0], py = playerState.pos[1], pz = playerState.pos[2];
      const yaw = playerState.yaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const stride = Math.sin(playerState.stridePhase) * clamp(playerState.speed * 0.06, 0, 0.65);
      const bob = Math.abs(Math.sin(playerState.stridePhase)) * clamp(playerState.speed * 0.02, 0, 0.22);
      const toW = (lx, ly, lz) => [px + cy * lx + sy * lz, py + bob + ly, pz - sy * lx + cy * lz];

      const cloakCol = [0.22, 0.42, 0.56];
      const hoodCol = [0.82, 0.68, 0.46];
      const packCol = [0.76, 0.82, 0.88];
      const bootCol = [0.22, 0.17, 0.14];

      // Legs
      const legL = toW(-0.28, 0.78, 0);
      const legR = toW(0.28, 0.78, 0);
      pushBox(legL[0], legL[1], legL[2], stride, yaw, 0, 0.34, 1.52, 0.36, bootCol, PROP_MAT_WOOD);
      pushBox(legR[0], legR[1], legR[2], -stride, yaw, 0, 0.34, 1.52, 0.36, bootCol, PROP_MAT_WOOD);
      // Torso Cloak
      const torso = toW(0, 2.05, 0);
      pushBox(torso[0], torso[1], torso[2], 0, yaw, 0, 0.98, 1.48, 0.62, cloakCol, PROP_MAT_WOOD);
      // Head / Hood
      const head = toW(0, 3.08, 0.04);
      pushBox(head[0], head[1], head[2], 0, yaw, 0, 0.62, 0.66, 0.64, hoodCol, PROP_MAT_WOOD);
      // Brushed-Titanium Explorer Backpack + Glowing Lantern Cell
      const pack = toW(0, 2.22, -0.52);
      pushBox(pack[0], pack[1], pack[2], 0, yaw, 0, 0.74, 1.08, 0.44, packCol, PROP_MAT_METAL);
      const lantern = toW(0.58, 1.98, 0.45);
      pushBox(lantern[0], lantern[1], lantern[2], 0, yaw, 0, 0.28, 0.38, 0.28, [1.4, 0.95, 0.38], PROP_MAT_CRYSTAL);
    }

    // H. Rising Campfire Embers
    for (let i = 0; i < props.embers.length; i++) {
      const em = props.embers[i];
      const a = clamp(em.life / em.maxLife, 0, 1);
      pushFx(em.x, em.y, em.z, 0, 0, 0, em.size, em.size * 1.4, em.size, 1.0, 0.65, 0.18, a * 0.92);
    }

    // I. Harvest Energy Beams
    for (let i = 0; i < props.harvestBeams.length; i++) {
      const b = props.harvestBeams[i];
      const a = clamp(b.life / b.maxLife, 0, 1);
      const mx = (b.x0 + b.x1) * 0.5;
      const my = (b.y0 + b.y1) * 0.5;
      const mz = (b.z0 + b.z1) * 0.5;
      const dx = b.x1 - b.x0, dy = b.y1 - b.y0, dz = b.z1 - b.z0;
      const len = Math.hypot(dx, dy, dz) || 1;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.asin(clamp(dy / len, -1, 1));
      pushFx(mx, my, mz, pitch, yaw, 0, 0.24 * a, 0.24 * a, len, b.color[0], b.color[1], b.color[2], a * 0.95);
    }

    // J. 3D Slanted Rain Streaks rushing past camera!
    if (weather.rainIntensity > 0.04) {
      const activeRain = Math.floor(weather.rainParticles.length * clamp(weather.rainIntensity, 0, 1));
      const slantPitch = 0.22 * weather.windStrength;
      const rainLen = this.weatherCfg.rainStreakLength;
      const rainAlpha = clamp(weather.rainIntensity * 0.42 + weather.lightningFlash * 0.35, 0.1, 0.78);
      for (let i = 0; i < activeRain; i++) {
        const rp = weather.rainParticles[i];
        pushFx(
          camera.eye[0] + rp.ox,
          camera.eye[1] + rp.oy - 18.0,
          camera.eye[2] + rp.oz,
          slantPitch, 0, -slantPitch * 0.65,
          0.065, rainLen, 0.065,
          0.74 + weather.lightningFlash * 0.26,
          0.86 + weather.lightningFlash * 0.14,
          1.0,
          rainAlpha
        );
      }
    }

    // K. Jagged 3D Sky-to-Terrain Lightning Bolts!
    for (let i = 0; i < weather.lightningBolts.length; i++) {
      const bolt = weather.lightningBolts[i];
      const alpha = clamp(bolt.life / bolt.maxLife, 0, 1);
      for (let s = 0; s < bolt.segments.length; s++) {
        const seg = bolt.segments[s];
        const mx = (seg.x0 + seg.x1) * 0.5;
        const my = (seg.y0 + seg.y1) * 0.5;
        const mz = (seg.z0 + seg.z1) * 0.5;
        const dx = seg.x1 - seg.x0, dy = seg.y1 - seg.y0, dz = seg.z1 - seg.z0;
        const len = Math.hypot(dx, dy, dz) || 1;
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.asin(clamp(dy / len, -1, 1));
        pushFx(mx, my, mz, pitch, yaw, 0, seg.thick, seg.thick, len * 1.06, 0.88, 0.94, 1.0, alpha);
        pushFx(mx, my, mz, pitch, yaw, 0, seg.thick * 2.8, seg.thick * 2.8, len * 1.06, 0.46, 0.66, 1.0, alpha * 0.42);
      }
    }
  }
}
