/**
 * MultiBiomeTrackRenderer: Self-contained WebGL2 (#version 300 es) PBR + multi-pass HDR bloom +
 * chromatic speed pulse + radial velocity streak renderer supporting seamless transitions across
 * 3 distinct architectural material worlds (Glazed Ceramic, Brushed Titanium, Volcanic Glass Prism).
 */

import { Mat4, Vec3, DEG_TO_RAD, TWO_PI, clamp } from "./math_parkour.js";

export class TrackMeshBuilder {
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

  addBox(cx, cy, cz, sx, sy, sz, tint = [1, 1, 1, 0], uvScale = 1.0) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    const usX = Math.max(1, sx * uvScale);
    const usY = Math.max(1, sy * uvScale);
    const usZ = Math.max(1, sz * uvScale);
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], tint, 0, 0, usX, usY);
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], tint, 0, 0, usX, usY);
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], tint, 0, 0, usZ, usY);
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], tint, 0, 0, usZ, usY);
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], tint, 0, 0, usX, usZ);
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], tint, 0, 0, usX, usZ);
  }

  addTaperedPrismY(cx, y0, y1, cz, r0x, r0z, r1x, r1z, sides = 8, tint = [1, 1, 1, 0]) {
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
    const ct = [cx, y1, cz];
    const cb = [cx, y0, cz];
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      if (r1x > 1e-4) this.addTri(ct, top[ni], top[i], tint);
      if (r0x > 1e-4) this.addTri(cb, bot[i], bot[ni], tint);
    }
  }

  addTorusZ(cx, cy, cz, majorR, minorR, majorSegs, minorSegs, tint) {
    const pt = (u, v) => {
      const cu = Math.cos(u), su = Math.sin(u);
      const cv = Math.cos(v), sv = Math.sin(v);
      const r = majorR + minorR * cv;
      return [cx + r * cu, cy + r * su, cz + minorR * sv];
    };
    for (let i = 0; i < majorSegs; i++) {
      const u0 = (i / majorSegs) * TWO_PI;
      const u1 = ((i + 1) / majorSegs) * TWO_PI;
      for (let j = 0; j < minorSegs; j++) {
        const v0 = (j / minorSegs) * TWO_PI;
        const v1 = ((j + 1) / minorSegs) * TWO_PI;
        this.addQuad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), tint, i / majorSegs, j / minorSegs, (i + 1) / majorSegs, (j + 1) / minorSegs);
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

const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uAbyssColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAccentColor;
uniform float uTime;
uniform float uSpeedNorm;
out vec4 fragColor;

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dir = normalize(
    uCamForward
    + uCamRight * (ndc.x * uAspect * uTanHalfFov)
    + uCamUp * (ndc.y * uTanHalfFov)
  );
  vec3 sTop = pow(max(uSkyTop, vec3(0.0)), vec3(2.2));
  vec3 sMid = pow(max(uSkyMid, vec3(0.0)), vec3(2.2));
  vec3 sHor = pow(max(uSkyHorizon, vec3(0.0)), vec3(2.2));
  vec3 sAby = pow(max(uAbyssColor, vec3(0.0)), vec3(2.2));
  vec3 sAcc = pow(max(uAccentColor, vec3(0.0)), vec3(2.0));

  float h = dir.y;
  vec3 sky;
  if (h >= 0.0) {
    sky = mix(sHor, sMid, smoothstep(0.0, 0.24, h));
    sky = mix(sky, sTop, smoothstep(0.18, 0.76, h));
  } else {
    sky = mix(sHor * 0.65, sAby, smoothstep(0.0, -0.38, h));
  }

  // Architectural orbital horizon band / atmospheric light ribbon
  float band = exp(-abs(h - 0.04) * 18.0) * 0.28;
  sky += sAcc * band;

  // Radiant sun & atmospheric scattering bloom
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  sky += uSunColor * (pow(sunDot, 7.0) * 0.28 + pow(sunDot, 64.0) * 0.95 + smoothstep(0.996, 0.9988, sunDot) * 2.8);

  // Subtle high-altitude sky clouds / orbital dust strata
  if (h > 0.05) {
    vec2 uvC = dir.xz / (h + 0.25);
    float w = sin(uvC.x * 1.2 + uTime * 0.14) * cos(uvC.y * 0.9 - uTime * 0.22);
    float mask = smoothstep(0.35, 0.95, w * 0.5 + 0.5) * smoothstep(0.05, 0.24, h) * (1.0 - smoothstep(0.42, 0.86, h));
    sky += mix(sHor, uSunColor, 0.35) * mask * 0.18;
  }

  fragColor = vec4(sky, 1.0);
}`;

const PBR_MESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aTint;
layout(location = 4) in vec4 iCol0;
layout(location = 5) in vec4 iCol1;
layout(location = 6) in vec4 iCol2;
layout(location = 7) in vec4 iCol3;
layout(location = 8) in vec4 iTintEmissive;
layout(location = 9) in vec4 iMatParams; // x: metallic, y: roughness, z: texMix, w: emissivePulse

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vTint;
out float vEmissive;
out vec4 vMatParams;

void main() {
  mat4 model = mat4(iCol0, iCol1, iCol2, iCol3);
  vec4 wp = model * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(model) * aNormal);
  vUv = aUv;
  vTint = aTint.rgb * iTintEmissive.rgb;
  vEmissive = aTint.a + iTintEmissive.a;
  vMatParams = iMatParams;
  gl_Position = uViewProj * wp;
}`;

const PBR_MESH_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vTint;
in float vEmissive;
in vec4 vMatParams;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform float uFillIntensity;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uRoughTex;
uniform sampler2D uEmissiveTex;
uniform float uHasEmissiveMap;

out vec4 fragColor;

// Lygia-compatible GGX / Schlick Fresnel PBR reflection
float distGGX(float NoH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float d = (NoH * NoH) * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 0.0001);
}

vec3 fresnelSchlick(vec3 f0, float cosTheta) {
  float m = clamp(1.0 - cosTheta, 0.0, 1.0);
  return f0 + (1.0 - f0) * m * m * m * m * m;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float metallic = clamp(vMatParams.x, 0.0, 1.0);
  float baseRough = clamp(vMatParams.y, 0.06, 0.96);
  float texMix = clamp(vMatParams.z, 0.0, 1.0);

  // Sample local PBR texture set (albedo, normal perturbation, roughness, optional magma emissive)
  vec3 texAlb = texture(uAlbedoTex, vUv).rgb;
  vec3 texN = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;
  float texR = texture(uRoughTex, vUv).r;
  vec3 texEm = uHasEmissiveMap > 0.5 ? texture(uEmissiveTex, vUv).rgb : vec3(0.0);

  // Tangent-free world-space micro normal perturbation (linear-space PBR!)
  vec3 perturbedN = normalize(N + vec3(texN.x, texN.y * 0.35, texN.y) * (0.28 * texMix));
  float rough = clamp(mix(baseRough, baseRough * 0.55 + texR * 0.55, texMix), 0.06, 0.96);
  vec3 srgbAlbedo = vTint * mix(vec3(1.0), texAlb * 1.20, texMix);
  vec3 albedo = pow(max(srgbAlbedo, vec3(0.0)), vec3(2.2));
  vec3 linSkyTop = pow(max(uSkyTop, vec3(0.0)), vec3(2.2));
  vec3 linSkyHor = pow(max(uSkyHorizon, vec3(0.0)), vec3(2.2));
  vec3 linFog = pow(max(uFogColor, vec3(0.0)), vec3(2.2));

  // Anisotropic brushed sheen along Z track axis for metallic materials
  float NoL = max(dot(perturbedN, L), 0.0);
  float NoV = max(dot(perturbedN, V), 0.001);
  vec3 H = normalize(L + V);
  float NoH = max(dot(perturbedN, H), 0.0);
  float VoH = max(dot(V, H), 0.0);

  vec3 F0 = mix(vec3(0.045), albedo, metallic);
  vec3 F = fresnelSchlick(F0, VoH);
  float D = distGGX(NoH, rough);
  vec3 spec = (D * F) / max(4.0 * NoV * NoL + 0.25, 0.05);
  spec = min(spec, vec3(2.8));

  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic * 0.82);
  vec3 direct = (kD * albedo / 3.14159 + spec * 0.72) * uSunColor * (uSunIntensity * (0.16 + 0.84 * NoL));

  // Cool sky fill + glossy environment reflection bounce
  float fillNoL = max(dot(perturbedN, normalize(uFillDir)), 0.0);
  vec3 R = reflect(-V, perturbedN);
  vec3 envRefl = mix(linSkyHor, linSkyTop, clamp(R.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 envF = fresnelSchlick(F0, NoV);
  vec3 ambient = albedo * mix(linSkyHor * 0.28, linSkyTop * 0.65 + uSunColor * 0.14, perturbedN.y * 0.5 + 0.5) * (1.0 - metallic * 0.48);
  ambient += envRefl * envF * (1.0 - rough * 0.72) * (0.50 + metallic * 0.88);
  ambient += albedo * uFillColor * (uFillIntensity * fillNoL * 0.35);

  // Architectural precision panel grid sheen on top surfaces
  float tileLines = smoothstep(0.955, 0.995, abs(sin(vWorldPos.x * 1.5))) + smoothstep(0.96, 0.995, abs(sin(vWorldPos.z * 0.75)));
  vec3 gridAccent = uSunColor * (clamp(tileLines, 0.0, 1.0) * 0.06 * (1.0 - rough));

  // Emissive glow (rings, jump pads, magma veins, cyber-runner core & glider wings)
  float pulse = 1.0 + sin(uTime * 6.0 + vWorldPos.z * 0.15) * vMatParams.w;
  vec3 emissive = pow(max(vTint, vec3(0.0)), vec3(1.6)) * max(vEmissive, 0.0) * (1.55 * pulse) + pow(max(texEm, vec3(0.0)), vec3(1.8)) * (texMix * 2.4);

  vec3 col = direct + ambient + gridAccent + emissive;

  // Distance atmospheric haze (emissives punch crisply through haze)
  float dist = length(uEyePos - vWorldPos);
  float fogAmt = 1.0 - exp(-dist * uFogDensity);
  float emPunch = 1.0 - clamp(vEmissive * 0.35, 0.0, 0.80);
  col = mix(col, linFog, clamp(fogAmt * emPunch, 0.0, 0.84));

  fragColor = vec4(col, 1.0);
}`;

const FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const BLOOM_EXTRACT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform float uThreshold;
uniform float uKnee;
out vec4 fragColor;
void main() {
  vec3 c = texture(uSceneTex, vUv).rgb;
  float br = max(max(c.r, c.g), c.b);
  float soft = clamp((br - uThreshold + uKnee) / (2.0 * uKnee + 1e-4), 0.0, 1.0);
  float contrib = max(br - uThreshold, soft * soft * uKnee) / max(br, 1e-4);
  fragColor = vec4(c * max(contrib, 0.0), 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;
void main() {
  const float W[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec3 sum = texture(uTex, vUv).rgb * W[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = uDir * float(i);
    sum += texture(uTex, vUv + off).rgb * W[i];
    sum += texture(uTex, vUv - off).rgb * W[i];
  }
  fragColor = vec4(sum, 1.0);
}`;

const COMPOSITE_VELOCITY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform float uBloomIntensity;
uniform float uExposure;
uniform float uChromaticAmount;
uniform float uSpeedNorm;
uniform float uTime;
uniform float uVignetteIntensity;
uniform float uVignetteRadius;
uniform float uVignetteSoftness;
uniform float uGamma;
uniform vec3 uAccentColor;
out vec4 fragColor;

// Lygia color/tonemap/aces.glsl
vec3 tonemapACES(vec3 v) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((v * (a * v + b)) / (v * (c * v + d) + e), 0.0, 1.0);
}

void main() {
  vec2 centered = vUv - 0.5;
  float radial = length(centered);
  vec2 dir = centered / max(radial, 0.0001);

  // Chromatic speed pulse radiating outward from center
  vec2 chromaOff = dir * (radial * radial * uChromaticAmount);
  vec3 scene;
  scene.r = texture(uSceneTex, clamp(vUv + chromaOff, vec2(0.001), vec2(0.999))).r;
  scene.g = texture(uSceneTex, vUv).g;
  scene.b = texture(uSceneTex, clamp(vUv - chromaOff, vec2(0.001), vec2(0.999))).b;

  vec3 bloom = texture(uBloomTex, vUv).rgb * uBloomIntensity;

  // Radial velocity speed-lines around screen edges scaling with speedNorm
  float angle = atan(centered.y, centered.x);
  float streakWave = sin(angle * 48.0 + uTime * 2.5) * 0.5 + 0.5;
  float streakSharp = pow(streakWave, 10.0) * (0.55 + 0.45 * sin(angle * 19.0 - uTime * 11.0));
  float edgeMask = smoothstep(0.32, 0.72, radial);
  vec3 speedStreaks = mix(vec3(1.0), uAccentColor, 0.55) * (streakSharp * edgeMask * uSpeedNorm * 0.42);

  vec3 hdr = (scene + bloom + speedStreaks) * uExposure;
  vec3 mapped = tonemapACES(hdr);

  float vig = smoothstep(uVignetteRadius, uVignetteRadius - uVignetteSoftness, radial);
  mapped = mix(mapped * (1.0 - uVignetteIntensity), mapped, vig);
  mapped = pow(max(mapped, vec3(0.0)), vec3(1.0 / max(uGamma, 0.1)));

  fragColor = vec4(mapped, 1.0);
}`;

/**
 * Builds procedural architectural track meshes + articulated cyber-runner / glider rig parts.
 */
export function buildVelocityWorldMeshes() {
  // 1. Sleek Chamfered Deck Segment (width=1, thickness=1, length=1; scaled per segment)
  const deck = new TrackMeshBuilder();
  deck.addBox(0, -0.5, 0, 1.0, 1.0, 1.0, [1.0, 1.0, 1.0, 0.0], 0.35);
  // Crisp glowing edge trim strips on left/right edges
  deck.addBox(-0.485, 0.03, 0, 0.035, 0.08, 1.0, [1.0, 0.92, 0.70, 0.95], 1.0);
  deck.addBox(0.485, 0.03, 0, 0.035, 0.08, 1.0, [1.0, 0.92, 0.70, 0.95], 1.0);
  // Center speed chevron guide line
  deck.addBox(0, 0.015, 0, 0.04, 0.03, 0.85, [0.95, 0.98, 1.0, 0.65], 1.0);

  // 2. Tilted Wall-Run Panel with Illuminated Horizontal Flow Stripes
  const wallPanel = new TrackMeshBuilder();
  wallPanel.addBox(0, 0, 0, 1.0, 1.0, 1.0, [0.96, 0.98, 1.0, 0.0], 0.4);
  wallPanel.addBox(0, 0.32, 0, 1.08, 0.08, 0.98, [1.0, 1.0, 1.0, 1.65], 1.0);
  wallPanel.addBox(0, 0.0, 0, 1.08, 0.07, 0.98, [1.0, 1.0, 1.0, 1.45], 1.0);
  wallPanel.addBox(0, -0.32, 0, 1.08, 0.08, 0.98, [1.0, 1.0, 1.0, 1.65], 1.0);

  // 3. Glowing Momentum-Chain Ring (torus facing Z + inner floating chevron pips)
  const ring = new TrackMeshBuilder();
  ring.addTorusZ(0, 0, 0, 1.0, 0.11, 20, 8, [1.0, 1.0, 1.0, 2.0]);
  ring.addTorusZ(0, 0, 0, 1.18, 0.035, 16, 6, [1.0, 0.95, 0.85, 1.2]);

  // 4. Glowing Launch Jump Pad (sloped wedge deck + bright energy chevrons)
  const jumpPad = new TrackMeshBuilder();
  jumpPad.addBox(0, 0.12, 0, 1.0, 0.24, 1.0, [0.22, 0.26, 0.34, 0.0], 1.0);
  jumpPad.addBox(0, 0.28, -0.22, 0.86, 0.08, 0.22, [1.0, 1.0, 1.0, 2.1], 1.0);
  jumpPad.addBox(0, 0.28, 0.06, 0.86, 0.08, 0.22, [1.0, 1.0, 1.0, 2.2], 1.0);
  jumpPad.addBox(0, 0.28, 0.32, 0.86, 0.08, 0.22, [1.0, 1.0, 1.0, 2.3], 1.0);

  // 5. Biome 1 Architectural Arch (Glazed Ceramic Sky-Sanctuary floating arch + gold keystone)
  const ceramicArch = new TrackMeshBuilder();
  ceramicArch.addBox(-1.0, 0.5, 0, 0.16, 1.0, 0.18, [0.98, 0.95, 0.88, 0.0], 0.5);
  ceramicArch.addBox(1.0, 0.5, 0, 0.16, 1.0, 0.18, [0.98, 0.95, 0.88, 0.0], 0.5);
  ceramicArch.addBox(0, 1.0, 0, 2.18, 0.14, 0.22, [0.98, 0.95, 0.88, 0.0], 0.5);
  ceramicArch.addBox(0, 1.08, 0, 0.42, 0.16, 0.26, [1.0, 0.82, 0.36, 1.25], 1.0);
  ceramicArch.addBox(-0.92, 0.5, 0, 0.05, 0.92, 0.22, [1.0, 0.82, 0.36, 0.85], 1.0);
  ceramicArch.addBox(0.92, 0.5, 0, 0.05, 0.92, 0.22, [1.0, 0.82, 0.36, 0.85], 1.0);

  // 6. Biome 2 Orbital Canyon Gantry Truss (Brushed-Titanium angled portal)
  const titaniumGantry = new TrackMeshBuilder();
  titaniumGantry.addBox(-1.05, 0.48, 0, 0.22, 1.08, 0.26, [0.76, 0.82, 0.90, 0.0], 0.6);
  titaniumGantry.addBox(1.05, 0.48, 0, 0.22, 1.08, 0.26, [0.76, 0.82, 0.90, 0.0], 0.6);
  titaniumGantry.addBox(0, 1.02, 0, 2.34, 0.20, 0.30, [0.64, 0.72, 0.82, 0.0], 0.6);
  titaniumGantry.addBox(0, 0.91, 0, 1.92, 0.06, 0.18, [0.24, 0.92, 1.0, 1.95], 1.0);
  titaniumGantry.addBox(-0.95, 0.48, 0, 0.05, 0.96, 0.30, [1.0, 0.68, 0.18, 1.45], 1.0);
  titaniumGantry.addBox(0.95, 0.48, 0, 0.05, 0.96, 0.30, [1.0, 0.68, 0.18, 1.45], 1.0);

  // 7. Biome 3 Volcanic Glass Prism Spire (faceted obsidian crystal obelisk + magma veins)
  const prismSpire = new TrackMeshBuilder();
  prismSpire.addTaperedPrismY(0, 0.0, 0.68, 0, 0.55, 0.55, 0.34, 0.34, 6, [0.16, 0.14, 0.20, 0.0]);
  prismSpire.addTaperedPrismY(0, 0.68, 1.0, 0, 0.34, 0.34, 0.02, 0.02, 6, [0.22, 0.16, 0.24, 0.12]);
  prismSpire.addBox(0, 0.42, 0, 0.14, 0.72, 0.72, [1.0, 0.34, 0.08, 1.95], 1.0);

  // 8. Distant Architectural Monolith Pillar (used across all 3 biomes with biome tint/PBR)
  const monolith = new TrackMeshBuilder();
  monolith.addBox(0, 0.5, 0, 1.0, 1.0, 1.0, [0.92, 0.94, 0.98, 0.0], 0.2);
  monolith.addBox(0, 0.98, 0, 1.06, 0.05, 1.06, [1.0, 1.0, 1.0, 1.35], 1.0);

  // 9. Articulated Cyber-Runner / Glider Parts
  const runnerTorso = new TrackMeshBuilder();
  // Aerodynamic sculpted chassis + glowing dorsal momentum thruster spine
  runnerTorso.addBox(0, 0.15, 0, 0.54, 0.72, 0.34, [0.95, 0.97, 1.0, 0.04], 1.0);
  runnerTorso.addBox(0, 0.22, -0.20, 0.22, 0.56, 0.14, [0.18, 0.24, 0.34, 0.0], 1.0);
  runnerTorso.addBox(0, 0.22, -0.28, 0.10, 0.48, 0.08, [0.28, 0.95, 1.0, 2.25], 1.0);
  // Sculpted visor helmet
  runnerTorso.addBox(0, 0.72, 0.04, 0.34, 0.34, 0.42, [0.94, 0.96, 1.0, 0.05], 1.0);
  runnerTorso.addBox(0, 0.73, 0.22, 0.36, 0.11, 0.14, [0.28, 0.95, 1.0, 2.15], 1.0);

  const runnerLimb = new TrackMeshBuilder();
  runnerLimb.addBox(0, -0.24, 0, 0.16, 0.48, 0.18, [0.22, 0.26, 0.34, 0.0], 1.0);
  runnerLimb.addBox(0, -0.44, 0.05, 0.18, 0.12, 0.24, [0.28, 0.95, 1.0, 1.7], 1.0);

  // Sleek deployable luminous energy glider wing (pivot at shoulder backpack)
  const gliderWing = new TrackMeshBuilder();
  gliderWing.addQuad(
    [0.0, 0.04, 0.16], [1.0, 0.02, -0.26], [1.0, -0.02, -0.58], [0.0, -0.04, -0.34],
    [0.32, 0.96, 1.0, 1.95]
  );
  gliderWing.addQuad(
    [0.0, -0.04, -0.34], [1.0, -0.02, -0.58], [1.0, 0.02, -0.26], [0.0, 0.04, 0.16],
    [1.0, 0.84, 0.32, 1.85]
  );

  // Energy trail ribbon segment / spark shard
  const shard = new TrackMeshBuilder();
  shard.addTaperedPrismY(0, -0.5, 0.5, 0, 0.38, 0.38, 0.04, 0.04, 6, [1, 1, 1, 2.0]);

  return {
    deck: deck.build(),
    wallPanel: wallPanel.build(),
    ring: ring.build(),
    jumpPad: jumpPad.build(),
    ceramicArch: ceramicArch.build(),
    titaniumGantry: titaniumGantry.build(),
    prismSpire: prismSpire.build(),
    monolith: monolith.build(),
    runnerTorso: runnerTorso.build(),
    runnerLimb: runnerLimb.build(),
    gliderWing: gliderWing.build(),
    shard: shard.build()
  };
}

export class MultiBiomeTrackRenderer {
  constructor(glCanvas, postCfg) {
    this.canvas = glCanvas;
    this.post = postCfg;
    this.webglErrorCount = 0;
    this.lastDrawCalls = 0;

    const gl = glCanvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    if (!gl) throw new Error("WebGL2 context unavailable for MultiBiomeTrackRenderer");
    this.gl = gl;
    this.hasFloatFbo = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    this.width = glCanvas.width;
    this.height = glCanvas.height;

    this._initPrograms();
    this._initPostTargets();
    this._initBiomeMaterialTextures();

    this.meshes = new Map();
    this.emptyVao = gl.createVertexArray();
    this.maxInstances = 2048;
    // 24 floats per instance: mat4 (16) + tintEmissive (4) + matParams (4)
    this.instanceData = new Float32Array(this.maxInstances * 24);
    this.instanceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    // Batches keyed by `${biomeIdx}:${meshName}` so each biome binds its own PBR texture set
    this.batches = new Map();
    this._viewMat = Mat4.create();
    this._projMat = Mat4.create();
    this._vpMat = Mat4.create();
  }

  _checkGlError(tag) {
    const err = this.gl.getError();
    if (err !== this.gl.NO_ERROR) {
      this.webglErrorCount++;
      console.error(`[MultiBiomeTrackRenderer] GL error 0x${err.toString(16)} at ${tag}`);
    }
  }

  _compile(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      this.webglErrorCount++;
      throw new Error(`Shader compile error: ${gl.getShaderInfoLog(sh)}`);
    }
    return sh;
  }

  _link(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compile(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.webglErrorCount++;
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  _initPrograms() {
    this.progSky = this._link(SKY_VS, SKY_FS);
    this.progMesh = this._link(PBR_MESH_VS, PBR_MESH_FS);
    this.progExtract = this._link(FULLSCREEN_VS, BLOOM_EXTRACT_FS);
    this.progBlur = this._link(FULLSCREEN_VS, BLUR_FS);
    this.progComposite = this._link(FULLSCREEN_VS, COMPOSITE_VELOCITY_FS);
    this._checkGlError("initPrograms");
  }

  _createTarget(w, h, withDepth) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const fmt = this.hasFloatFbo ? gl.RGBA16F : gl.RGBA8;
    const tp = this.hasFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, gl.RGBA, tp, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    if (withDepth) {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }

    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  _initPostTargets() {
    const bw = Math.max(64, Math.floor(this.width * this.post.bloomScale));
    const bh = Math.max(64, Math.floor(this.height * this.post.bloomScale));
    this.sceneTarget = this._createTarget(this.width, this.height, true);
    this.bloomA = this._createTarget(bw, bh, false);
    this.bloomB = this._createTarget(bw, bh, false);
  }

  _makeProceduralTex(size, fn) {
    const gl = this.gl;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const [r, g, b, a] = fn(x, y, size);
        data[idx] = clamp(Math.round(r * 255), 0, 255);
        data[idx + 1] = clamp(Math.round(g * 255), 0, 255);
        data[idx + 2] = clamp(Math.round(b * 255), 0, 255);
        data[idx + 3] = clamp(Math.round(a * 255), 0, 255);
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  _loadTex(tex, url) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    };
    img.onerror = () => {};
    img.src = url;
  }

  _initBiomeMaterialTextures() {
    const blackTex = this._makeProceduralTex(4, () => [0, 0, 0, 1]);

    // Biome 0: Glazed Ceramic Sky-Sanctuary (ivory ceramic tiles + frozen_glacier_ice normal/roughness)
    const b0 = {
      albedo: this._makeProceduralTex(64, (x, y) => {
        const grout = (x % 32 < 2 || y % 32 < 2) ? 0.86 : 0.98;
        return [grout, grout * 0.98, grout * 0.93, 1];
      }),
      normal: this._makeProceduralTex(64, (x, y) => [0.5 + Math.sin(x * 0.2) * 0.08, 0.5 + Math.cos(y * 0.2) * 0.08, 1, 1]),
      rough: this._makeProceduralTex(64, () => [0.22, 0.22, 0.22, 1]),
      emissive: blackTex,
      hasEmissive: 0.0
    };
    this._loadTex(b0.normal, "../../textures/frozen_glacier_ice/normal.png");
    this._loadTex(b0.rough, "../../textures/frozen_glacier_ice/roughness.png");

    // Biome 1: Brushed-Titanium Orbital Canyon (brushed_titanium_hull real PBR maps)
    const b1 = {
      albedo: this._makeProceduralTex(64, (x, y) => {
        const brush = 0.72 + Math.sin(y * 1.4) * 0.08;
        return [brush * 0.90, brush * 0.95, brush, 1];
      }),
      normal: this._makeProceduralTex(64, (x, y) => [0.5, 0.5 + Math.sin(y * 1.1) * 0.14, 1, 1]),
      rough: this._makeProceduralTex(64, () => [0.34, 0.34, 0.34, 1]),
      emissive: blackTex,
      hasEmissive: 0.0
    };
    this._loadTex(b1.albedo, "../../textures/brushed_titanium_hull/albedo.png");
    this._loadTex(b1.normal, "../../textures/brushed_titanium_hull/normal.png");
    this._loadTex(b1.rough, "../../textures/brushed_titanium_hull/roughness.png");

    // Biome 2: Volcanic Glass Prism Spire (volcanic_magma_crust real PBR maps including emissive veins!)
    const b2 = {
      albedo: this._makeProceduralTex(64, (x, y) => {
        const v = 0.20 + Math.sin(x * 0.4 + y * 0.35) * 0.06;
        return [v, v * 0.88, v * 0.96, 1];
      }),
      normal: this._makeProceduralTex(64, (x, y) => [0.5 + Math.cos(x * 0.4) * 0.15, 0.5 + Math.sin(y * 0.4) * 0.15, 1, 1]),
      rough: this._makeProceduralTex(64, () => [0.28, 0.28, 0.28, 1]),
      emissive: this._makeProceduralTex(64, (x, y) => {
        const vein = Math.pow(Math.max(0, Math.sin(x * 0.35 + Math.sin(y * 0.25) * 2.0)), 14);
        return [vein * 1.0, vein * 0.35, vein * 0.05, 1];
      }),
      hasEmissive: 1.0
    };
    this._loadTex(b2.albedo, "../../textures/volcanic_magma_crust/albedo.png");
    this._loadTex(b2.normal, "../../textures/volcanic_magma_crust/normal.png");
    this._loadTex(b2.rough, "../../textures/volcanic_magma_crust/roughness.png");
    this._loadTex(b2.emissive, "../../textures/volcanic_magma_crust/emissive.png");

    this.biomeMats = [b0, b1, b2];
  }

  registerMesh(name, data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const bindAttr = (loc, arr, size) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bindAttr(0, data.positions, 3);
    bindAttr(1, data.normals, 3);
    bindAttr(2, data.uvs, 2);
    bindAttr(3, data.tints, 4);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    const stride = 24 * 4;
    for (let c = 0; c < 4; c++) {
      gl.enableVertexAttribArray(4 + c);
      gl.vertexAttribPointer(4 + c, 4, gl.FLOAT, false, stride, c * 16);
      gl.vertexAttribDivisor(4 + c, 1);
    }
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 4, gl.FLOAT, false, stride, 64);
    gl.vertexAttribDivisor(8, 1);
    gl.enableVertexAttribArray(9);
    gl.vertexAttribPointer(9, 4, gl.FLOAT, false, stride, 80);
    gl.vertexAttribDivisor(9, 1);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.meshes.set(name, {
      vao,
      indexCount: data.indices.length,
      indexType: data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
    });
  }

  beginFrame() {
    for (const list of this.batches.values()) list.length = 0;
    this.lastDrawCalls = 0;
  }

  submitInstance(biomeIdx, meshName, matrix, tint, emissiveBoost, metallic, roughness, texMix, pulseAmp = 0.0) {
    const key = `${biomeIdx}:${meshName}`;
    let list = this.batches.get(key);
    if (!list) {
      list = [];
      this.batches.set(key, list);
    }
    list.push({
      biomeIdx,
      meshName,
      matrix,
      tintR: tint[0], tintG: tint[1], tintB: tint[2],
      emissiveBoost,
      metallic,
      roughness,
      texMix,
      pulseAmp
    });
  }

  endFrame(camera, envState, timeSec, speedNorm, chromaticBoost) {
    const gl = this.gl;
    const p = this.post;
    const aspect = this.width / this.height;

    Mat4.lookAt(this._viewMat, camera.eye, camera.target, camera.up);
    Mat4.perspective(this._projMat, camera.fovDeg * DEG_TO_RAD, aspect, camera.near, camera.far);
    Mat4.multiply(this._vpMat, this._projMat, this._viewMat);

    const fwd = Vec3.normalize(Vec3.create(), Vec3.sub(Vec3.create(), camera.target, camera.eye));
    const right = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), fwd, camera.up));
    const up = Vec3.cross(Vec3.create(), right, fwd);

    // 1. HDR Scene Pass (MUST enable depthMask BEFORE clearing depth!)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.depthMask(true);
    gl.clearColor(envState.fogColor[0], envState.fogColor[1], envState.fogColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1a. Multi-Biome Blended Sky Dome
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.progSky);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamForward"), fwd);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamRight"), right);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamUp"), up);
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uTanHalfFov"), Math.tan(camera.fovDeg * DEG_TO_RAD * 0.5));
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uAspect"), aspect);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyTop"), envState.skyTop);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyMid"), envState.skyMid);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyHorizon"), envState.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uAbyssColor"), envState.abyssColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSunDir"), envState.sunDirection);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSunColor"), envState.sunColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uAccentColor"), envState.accentColor);
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uTime"), timeSec);
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uSpeedNorm"), speedNorm);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;

    // 1b. Instanced Multi-Biome PBR Geometry Pass
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.useProgram(this.progMesh);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progMesh, "uViewProj"), false, this._vpMat);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uEyePos"), camera.eye);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uSunDir"), envState.sunDirection);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uSunColor"), envState.sunColor);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uSunIntensity"), envState.sunIntensity);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uFillDir"), envState.fillDirection);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uFillColor"), envState.fillColor);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uFillIntensity"), envState.fillIntensity);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uSkyTop"), envState.skyTop);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uSkyHorizon"), envState.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.progMesh, "uFogColor"), envState.fogColor);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uFogDensity"), envState.fogDensity);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uTime"), timeSec);

    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uAlbedoTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uNormalTex"), 1);
    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uRoughTex"), 2);
    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uEmissiveTex"), 3);
    const locHasEm = gl.getUniformLocation(this.progMesh, "uHasEmissiveMap");

    let boundBiome = -1;
    for (const list of this.batches.values()) {
      if (list.length === 0) continue;
      const sample = list[0];
      const mesh = this.meshes.get(sample.meshName);
      if (!mesh) continue;

      if (sample.biomeIdx !== boundBiome) {
        boundBiome = sample.biomeIdx;
        const mat = this.biomeMats[boundBiome % this.biomeMats.length];
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, mat.albedo);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, mat.normal);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, mat.rough);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, mat.emissive);
        gl.uniform1f(locHasEm, mat.hasEmissive);
      }

      if (sample.meshName === "gliderWing") {
        gl.disable(gl.CULL_FACE);
      } else {
        gl.enable(gl.CULL_FACE);
      }

      gl.bindVertexArray(mesh.vao);
      let offset = 0;
      while (offset < list.length) {
        const count = Math.min(this.maxInstances, list.length - offset);
        for (let i = 0; i < count; i++) {
          const item = list[offset + i];
          const base = i * 24;
          this.instanceData.set(item.matrix, base);
          this.instanceData[base + 16] = item.tintR;
          this.instanceData[base + 17] = item.tintG;
          this.instanceData[base + 18] = item.tintB;
          this.instanceData[base + 19] = item.emissiveBoost;
          this.instanceData[base + 20] = item.metallic;
          this.instanceData[base + 21] = item.roughness;
          this.instanceData[base + 22] = item.texMix;
          this.instanceData[base + 23] = item.pulseAmp;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instanceData.subarray(0, count * 24));
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0, count);
        this.lastDrawCalls++;
        offset += count;
      }
    }

    // 2. Bloom Extract + Separable Blur
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
    gl.useProgram(this.progExtract);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progExtract, "uSceneTex"), 0);
    gl.uniform1f(gl.getUniformLocation(this.progExtract, "uThreshold"), p.bloomThreshold);
    gl.uniform1f(gl.getUniformLocation(this.progExtract, "uKnee"), p.bloomKnee);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;

    gl.useProgram(this.progBlur);
    const locDir = gl.getUniformLocation(this.progBlur, "uDir");
    gl.uniform1i(gl.getUniformLocation(this.progBlur, "uTex"), 0);
    const passes = Math.max(1, Math.round(p.bloomBlurPasses));
    for (let k = 0; k < passes; k++) {
      const step = p.bloomBlurStep * (1.0 + k * 0.45);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
      gl.uniform2f(locDir, step / this.bloomA.w, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
      gl.uniform2f(locDir, 0.0, step / this.bloomA.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.lastDrawCalls += 2;
    }

    // 3. Final Composite: HDR Bloom + Chromatic Speed Pulse + Radial Velocity Streaks + ACES Filmic
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.progComposite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uSceneTex"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uBloomTex"), 1);

    const chroma = p.chromaticBase + (speedNorm * p.chromaticSpeedScale) + chromaticBoost * 0.012;
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uBloomIntensity"), p.bloomIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uExposure"), p.exposure);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uChromaticAmount"), chroma);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uSpeedNorm"), clamp(speedNorm, 0, 1.35));
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uTime"), timeSec);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteIntensity"), p.vignetteIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteRadius"), p.vignetteRadius);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteSoftness"), p.vignetteSoftness);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGamma"), p.gamma);
    gl.uniform3fv(gl.getUniformLocation(this.progComposite, "uAccentColor"), envState.accentColor);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;
    gl.bindVertexArray(null);
    this._checkGlError("endFrame");
  }
}
