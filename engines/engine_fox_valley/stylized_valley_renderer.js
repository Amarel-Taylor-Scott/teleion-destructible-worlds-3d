/**
 * StylizedValleyRenderer: Self-contained WebGL2 (#version 300 es) stylized 3D valley renderer
 * with local PBR texture loading + procedural fallback, animated shimmering river water,
 * wind-swaying stylized foliage, HDR multi-pass bloom, and screen-space volumetric sunset god-rays.
 * Uses Lygia-compatible ACES Filmic tonemapping and Schlick Fresnel equations.
 */

import { Mat4, Vec3, DEG_TO_RAD, TWO_PI, clamp } from "./math_primitives.js";
import { PolyMeshBuilder } from "./quadruped_rig.js";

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
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform float uTime;
out vec4 fragColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float mountainNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), f);
}

float mountainRidge(float ang) {
  float n = mountainNoise(ang * 3.5) * 0.55
          + mountainNoise(ang * 7.8 + 11.4) * 0.28
          + mountainNoise(ang * 16.5 + 3.1) * 0.12;
  return n;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 dir = normalize(
    uCamForward
    + uCamRight * (ndc.x * uAspect * uTanHalfFov)
    + uCamUp * (ndc.y * uTanHalfFov)
  );

  // Convert sRGB palette colors into linear light space for rich cinematic sunset contrast
  vec3 skyZen = pow(max(uSkyZenith, vec3(0.0)), vec3(2.2));
  vec3 skyMid = pow(max(uSkyMid, vec3(0.0)), vec3(2.2));
  vec3 skyHor = pow(max(uSkyHorizon, vec3(0.0)), vec3(2.2));
  vec3 gndBnc = pow(max(uGroundBounce, vec3(0.0)), vec3(2.2));

  float h = dir.y;
  vec3 sky;
  if (h >= 0.0) {
    float t1 = smoothstep(0.0, 0.22, h);
    float t2 = smoothstep(0.16, 0.72, h);
    sky = mix(skyHor, skyMid, t1);
    sky = mix(sky, skyZen, t2);
  } else {
    sky = mix(skyHor * 0.75, gndBnc, smoothstep(0.0, -0.35, h));
  }

  // Soft stylized sunset cloud wisps
  if (h > 0.03) {
    vec2 cloudUv = dir.xz / (h + 0.18);
    float c1 = sin(cloudUv.x * 0.85 + uTime * 0.035) * cos(cloudUv.y * 0.65 - uTime * 0.02);
    float c2 = sin(cloudUv.x * 1.9 - cloudUv.y * 1.3 + uTime * 0.05) * 0.5;
    float cloudMask = smoothstep(0.28, 0.88, (c1 + c2) * 0.5 + 0.35) * smoothstep(0.03, 0.22, h) * (1.0 - smoothstep(0.45, 0.88, h));
    vec3 cloudCol = mix(skyMid * 1.25, uSunColor * 0.85, pow(max(dot(dir, uSunDir), 0.0), 2.0));
    sky = mix(sky, cloudCol, cloudMask * 0.45);
  }

  // Sun disk + Mie forward scattering golden glow
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float mieWide = pow(sunDot, 5.0) * 0.35;
  float mieCore = pow(sunDot, 42.0) * 1.15;
  float sunDisk = smoothstep(0.9965, 0.9990, sunDot) * 3.4;
  sky += uSunColor * (mieWide + mieCore + sunDisk);

  // Layered distant misty mountain silhouettes (Firewatch atmospheric depth)
  float az = atan(dir.x, dir.z);
  float ridgeFar = 0.035 + mountainRidge(az + 1.2) * 0.145;
  float ridgeNear = -0.01 + mountainRidge(az * 1.45 + 5.7) * 0.105;
  if (h < ridgeFar) {
    float blend = smoothstep(ridgeFar, ridgeFar - 0.008, h);
    vec3 farCol = mix(skyMid * 0.52, skyHor * 0.54, 0.45 + 0.35 * pow(sunDot, 2.0));
    sky = mix(sky, farCol, blend * 0.90);
  }
  if (h < ridgeNear) {
    float blend = smoothstep(ridgeNear, ridgeNear - 0.006, h);
    vec3 nearCol = mix(vec3(0.08, 0.07, 0.14), skyHor * 0.32, 0.38 + 0.28 * pow(sunDot, 2.0));
    sky = mix(sky, nearCol, blend * 0.94);
  }

  fragColor = vec4(sky, 1.0);
}`;

const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;

uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;

void main() {
  vWorldPos = aPos;
  vNormal = normalize(aNormal);
  vUv = aUv;
  vColor = aColor;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform float uFillIntensity;
uniform vec3 uSkyZenith;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uFogHeightBase;
uniform sampler2D uDetailAlbedo;
uniform sampler2D uDetailNormal;
uniform float uDetailMix;
uniform float uTime;

out vec4 fragColor;

// Lygia-compatible Schlick Fresnel
float fresnelSchlick(float f0, float NoV) {
  float m = clamp(1.0 - NoV, 0.0, 1.0);
  float m2 = m * m;
  return f0 + (1.0 - f0) * (m2 * m2 * m);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Micro detail from local PBR texture (normal perturbation + subtle tonal variance)
  vec3 texAlb = texture(uDetailAlbedo, vUv).rgb;
  vec3 texN = texture(uDetailNormal, vUv).xyz * 2.0 - 1.0;
  vec3 detailPerturb = normalize(N + vec3(texN.x, 0.0, texN.y) * 0.22);

  // Subtle stylized meadow wind-shimmer ripple across grass (linear-space albedo!)
  float windRipple = sin(vWorldPos.x * 0.22 + vWorldPos.z * 0.17 + uTime * 1.65) * 0.5 + 0.5;
  vec3 srgbAlbedo = vColor.rgb * mix(vec3(1.0), texAlb * 1.15, uDetailMix);
  vec3 albedo = pow(max(srgbAlbedo, vec3(0.0)), vec3(2.2)) * (0.90 + 0.16 * windRipple);

  // Stylized warm-cool diffuse ramp (painterly Zelda/Firewatch readability)
  float NoL = dot(detailPerturb, L);
  float wrapDiff = clamp((NoL + 0.24) / 1.24, 0.0, 1.0);
  float stylizedDiff = mix(wrapDiff, smoothstep(0.08, 0.72, wrapDiff), 0.35);

  float fillDiff = max(dot(detailPerturb, normalize(uFillDir)), 0.0);
  float hemi = detailPerturb.y * 0.5 + 0.5;
  vec3 skyAmb = pow(max(uSkyZenith, vec3(0.0)), vec3(2.2));
  vec3 gndAmb = pow(max(uGroundBounce, vec3(0.0)), vec3(2.2));
  vec3 ambient = mix(gndAmb, skyAmb * 0.95 + uSunColor * 0.16, hemi) * 0.55;

  // Golden hour rim grazing light
  float NoV = max(dot(detailPerturb, V), 0.0);
  float rim = fresnelSchlick(0.04, NoV) * pow(max(dot(-V, L), 0.0) * 0.5 + 0.5, 1.5);
  vec3 sunContrib = uSunColor * (uSunIntensity * stylizedDiff);
  vec3 fillContrib = uFillColor * (uFillIntensity * fillDiff * 0.65);

  vec3 col = albedo * (ambient + sunContrib + fillContrib);
  col += uSunColor * albedo * rim * 0.45;

  // Height-layered warm valley atmospheric mist (linear fog color)
  vec3 linFog = pow(max(uFogColor, vec3(0.0)), vec3(2.2));
  float dist = length(uEyePos - vWorldPos);
  float heightFactor = exp(-max(vWorldPos.y - uFogHeightBase, 0.0) * uFogHeightFalloff);
  float fogAmt = 1.0 - exp(-dist * uFogDensity * (0.48 + 0.65 * heightFactor));
  float sunScatter = pow(max(dot(normalize(vWorldPos - uEyePos), L), 0.0), 4.0);
  vec3 fogTint = mix(linFog, uSunColor * 0.72, sunScatter * 0.48);
  col = mix(col, fogTint, clamp(fogAmt, 0.0, 0.84));

  fragColor = vec4(col, 1.0);
}`;

const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in float aBankFactor;

uniform mat4 uViewProj;
uniform float uTime;
uniform float uWaveSpeed;
uniform float uWaveAmp;

out vec3 vWorldPos;
out vec2 vUv;
out float vBankFactor;

void main() {
  vec3 p = aPos;
  float w1 = sin(p.z * 0.42 - uTime * uWaveSpeed + p.x * 0.28) * uWaveAmp;
  float w2 = cos(p.x * 0.68 + p.z * 0.31 - uTime * (uWaveSpeed * 1.35)) * (uWaveAmp * 0.55);
  p.y += (w1 + w2) * (1.0 - aBankFactor * 0.65);
  vWorldPos = p;
  vUv = aUv;
  vBankFactor = aBankFactor;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec2 vUv;
in float vBankFactor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uWaterDeep;
uniform vec3 uWaterShallow;
uniform vec3 uWaterFoam;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uWaveSpeed;

out vec4 fragColor;

float fresnelSchlick(float f0, float NoV) {
  float m = clamp(1.0 - NoV, 0.0, 1.0);
  return f0 + (1.0 - f0) * m * m * m * m * m;
}

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Animated multi-frequency Gerstner-inspired ripple normals
  float t = uTime * uWaveSpeed;
  float nx = cos(vWorldPos.x * 1.15 + vWorldPos.z * 0.55 - t * 1.2) * 0.09
           + sin(vWorldPos.x * 2.4 - vWorldPos.z * 1.65 - t * 1.85) * 0.045;
  float nz = sin(vWorldPos.z * 0.95 - t * 1.35 + vWorldPos.x * 0.4) * 0.10
           + cos(vWorldPos.z * 2.1 + vWorldPos.x * 1.2 - t * 1.6) * 0.045;
  vec3 N = normalize(vec3(nx, 1.0, nz));

  float NoV = max(dot(N, V), 0.0);
  float fres = fresnelSchlick(0.06, NoV);

  // Depth & sky reflection blend (linear space!)
  vec3 baseWater = pow(max(mix(uWaterDeep, uWaterShallow, clamp(vBankFactor * 1.15 + 0.22, 0.0, 1.0)), vec3(0.0)), vec3(2.2));
  vec3 skyRefl = pow(max(mix(uSkyHorizon, uSkyZenith, clamp(N.y * 0.38 + 0.18, 0.0, 1.0)), vec3(0.0)), vec3(2.2));
  vec3 col = mix(baseWater, skyRefl * 0.95, clamp(fres * 0.88 + 0.10, 0.0, 0.88));

  // Shimmering golden sunset specular sparkle track
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.0);
  float specBroad = pow(NoH, 28.0) * 0.45;
  float specSharp = pow(NoH, 160.0) * 2.65;
  col += uSunColor * (specBroad + specSharp);

  // Shoreline animated foam
  float foamWave = sin(vWorldPos.z * 1.8 - t * 2.2 + vWorldPos.x * 0.9) * 0.5 + 0.5;
  float foamMask = smoothstep(0.68, 0.96, vBankFactor + foamWave * 0.16);
  col = mix(col, pow(max(uWaterFoam, vec3(0.0)), vec3(2.2)), foamMask * 0.65);

  // Atmospheric distance fog
  vec3 linFog = pow(max(uFogColor, vec3(0.0)), vec3(2.2));
  float dist = length(uEyePos - vWorldPos);
  float fogAmt = 1.0 - exp(-dist * uFogDensity * 0.85);
  col = mix(col, linFog, clamp(fogAmt, 0.0, 0.82));

  fragColor = vec4(col, 0.88);
}`;

const MESH_INSTANCED_VS = `#version 300 es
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

uniform mat4 uViewProj;
uniform float uTime;
uniform float uWindSpeed;
uniform float uWindStrength;
uniform float uWindWeight;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vTint;
out float vEmissive;

void main() {
  mat4 model = mat4(iCol0, iCol1, iCol2, iCol3);
  vec3 localPos = aPos;

  // Smooth procedural wind sway for pines, golden birches, and meadow grass
  if (uWindWeight > 0.001) {
    float swayHeight = max(0.0, localPos.y - 0.55);
    float phase = iCol3.x * 0.17 + iCol3.z * 0.19 + uTime * uWindSpeed;
    float gust = sin(phase) * 0.72 + sin(phase * 2.15 + 1.3) * 0.28;
    float sway = gust * uWindStrength * uWindWeight * swayHeight * 0.14;
    localPos.x += sway;
    localPos.z += sway * 0.52;
  }

  vec4 worldPos = model * vec4(localPos, 1.0);
  mat3 normalMat = mat3(model);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(normalMat * aNormal);
  vUv = aUv;
  vTint = aTint.rgb * iTintEmissive.rgb;
  vEmissive = aTint.a + iTintEmissive.a;
  gl_Position = uViewProj * worldPos;
}`;

const MESH_INSTANCED_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vTint;
in float vEmissive;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform float uFillIntensity;
uniform vec3 uSkyZenith;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uFogHeightBase;
uniform sampler2D uAlbedoTex;
uniform sampler2D uRoughnessTex;
uniform float uTexMix;

out vec4 fragColor;

float fresnelSchlick(float f0, float NoV) {
  float m = clamp(1.0 - NoV, 0.0, 1.0);
  return f0 + (1.0 - f0) * m * m * m * m * m;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 L = normalize(uSunDir);

  vec3 texAlb = texture(uAlbedoTex, vUv).rgb;
  float rough = mix(0.68, texture(uRoughnessTex, vUv).r, uTexMix);
  vec3 srgbAlbedo = vTint * mix(vec3(1.0), texAlb * 1.18, uTexMix);
  vec3 albedo = pow(max(srgbAlbedo, vec3(0.0)), vec3(2.2));

  // Stylized warm-shadow lighting + crisp rim (linear-space PBR!)
  float NoL = dot(N, L);
  float wrapDiff = clamp((NoL + 0.25) / 1.25, 0.0, 1.0);
  float diff = mix(wrapDiff, smoothstep(0.06, 0.70, wrapDiff), 0.32);
  float fill = max(dot(N, normalize(uFillDir)), 0.0);
  float hemi = N.y * 0.5 + 0.5;
  vec3 skyAmb = pow(max(uSkyZenith, vec3(0.0)), vec3(2.2));
  vec3 gndAmb = pow(max(uGroundBounce, vec3(0.0)), vec3(2.2));
  vec3 ambient = mix(gndAmb, skyAmb * 0.95 + uSunColor * 0.16, hemi) * 0.58;

  // Crisp sunset specular highlight
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.0);
  float shininess = mix(48.0, 8.0, rough);
  float spec = pow(NoH, shininess) * (1.0 - rough) * 0.36;

  // Golden backlight rim (makes fox fur, pine needles, and birch leaves glow against sunset!)
  float NoV = max(dot(N, V), 0.0);
  float rim = fresnelSchlick(0.05, NoV) * (0.45 + 0.55 * max(dot(-V, L), 0.0));

  vec3 lit = albedo * (ambient + uSunColor * (uSunIntensity * diff) + uFillColor * (uFillIntensity * fill * 0.65));
  lit += uSunColor * (spec + rim * 0.42 * (0.40 + 0.60 * albedo));

  // Emissive glow (warm cottage windows, floating spirit lanterns, fireflies, fox spirit dash)
  vec3 emissiveCol = pow(max(vTint, vec3(0.0)), vec3(1.6)) * max(vEmissive, 0.0) * 1.55;
  vec3 col = lit + emissiveCol;

  // Atmospheric golden mist
  vec3 linFog = pow(max(uFogColor, vec3(0.0)), vec3(2.2));
  float dist = length(uEyePos - vWorldPos);
  float heightFactor = exp(-max(vWorldPos.y - uFogHeightBase, 0.0) * uFogHeightFalloff);
  float fogAmt = 1.0 - exp(-dist * uFogDensity * (0.46 + 0.62 * heightFactor));
  float sunScatter = pow(max(dot(normalize(vWorldPos - uEyePos), L), 0.0), 4.0);
  vec3 fogTint = mix(linFog, uSunColor * 0.74, sunScatter * 0.45);
  col = mix(col, fogTint, clamp(fogAmt * (1.0 - clamp(vEmissive * 0.38, 0.0, 0.78)), 0.0, 0.84));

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

const COMPOSITE_GODRAYS_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform vec2 uSunScreenPos;
uniform float uSunVisible;
uniform float uGodRayIntensity;
uniform float uGodRayDecay;
uniform float uGodRayDensity;
uniform float uGodRayWeight;
uniform int uGodRaySamples;
uniform float uBloomIntensity;
uniform float uExposure;
uniform float uVignetteIntensity;
uniform float uVignetteRadius;
uniform float uVignetteSoftness;
uniform float uDashPulse;
uniform float uGamma;
uniform vec3 uSunColor;
out vec4 fragColor;

// Lygia color/tonemap/aces.glsl (Narkowicz 2015)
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

  // Subtle golden chromatic fringe only during Spirit-Dash
  vec3 scene;
  if (uDashPulse > 0.01) {
    vec2 shift = centered * (0.0045 * uDashPulse);
    scene.r = texture(uSceneTex, vUv + shift).r;
    scene.g = texture(uSceneTex, vUv).g;
    scene.b = texture(uSceneTex, vUv - shift).b;
  } else {
    scene = texture(uSceneTex, vUv).rgb;
  }

  vec3 bloom = texture(uBloomTex, vUv).rgb * uBloomIntensity;

  // Screen-space volumetric sunset god-rays radiating from sun position
  vec3 godRays = vec3(0.0);
  if (uSunVisible > 0.01 && uGodRayIntensity > 0.001) {
    vec2 delta = (vUv - uSunScreenPos) * (uGodRayDensity / float(max(uGodRaySamples, 1)));
    vec2 sampleUv = vUv;
    float illumDecay = 1.0;
    for (int i = 0; i < 48; i++) {
      if (i >= uGodRaySamples) break;
      sampleUv -= delta;
      vec2 clampedUv = clamp(sampleUv, vec2(0.002), vec2(0.998));
      vec3 s = texture(uBloomTex, clampedUv).rgb;
      godRays += s * (illumDecay * uGodRayWeight);
      illumDecay *= uGodRayDecay;
    }
    float sunProximity = exp(-length(vUv - uSunScreenPos) * 1.15);
    godRays *= uSunColor * (uGodRayIntensity * uSunVisible * (0.55 + 0.65 * sunProximity));
  }

  vec3 hdr = (scene + bloom + godRays) * uExposure;
  vec3 mapped = tonemapACES(hdr);

  // Warm sunlit painterly vignette
  float vig = smoothstep(uVignetteRadius, uVignetteRadius - uVignetteSoftness, radial);
  mapped = mix(mapped * (1.0 - uVignetteIntensity), mapped, vig);
  mapped = pow(max(mapped, vec3(0.0)), vec3(1.0 / max(uGamma, 0.1)));

  fragColor = vec4(mapped, 1.0);
}`;

/**
 * Procedural stylized prop meshes for the valley biome.
 */
export function buildValleyPropMeshes() {
  // 1. Stylized Pine Tree (tiered sunlit spruce cones + warm bark trunk)
  const pine = new PolyMeshBuilder();
  const trunkCol = [0.34, 0.21, 0.13, 0.0];
  const pineDark = [0.11, 0.34, 0.22, 0.0];
  const pineMid = [0.16, 0.45, 0.26, 0.0];
  const pineTop = [0.24, 0.56, 0.28, 0.03];
  pine.addTaperedPrismY(0, 0.0, 2.2, 0, 0.34, 0.34, 0.18, 0.18, 6, trunkCol, true, true);
  pine.addTaperedPrismY(0, 1.5, 4.1, 0, 1.85, 1.85, 0.55, 0.55, 7, pineDark, true, true);
  pine.addTaperedPrismY(0, 3.2, 5.7, 0, 1.48, 1.48, 0.38, 0.38, 7, pineMid, true, true);
  pine.addTaperedPrismY(0, 4.8, 7.2, 0, 1.05, 1.05, 0.06, 0.06, 7, pineTop, true, true);

  // 2. Stylized Golden-Birch Tree (slender ivory bark + luminous autumn-gold canopy puffs)
  const birch = new PolyMeshBuilder();
  const birchBark = [0.88, 0.85, 0.80, 0.0];
  const birchBand = [0.26, 0.24, 0.23, 0.0];
  const leafGold = [0.96, 0.68, 0.16, 0.08];
  const leafAmber = [0.92, 0.46, 0.14, 0.06];
  const leafSun = [1.0, 0.82, 0.28, 0.10];
  birch.addTaperedPrismY(0, 0.0, 4.4, 0, 0.22, 0.22, 0.11, 0.11, 6, birchBark, true, true);
  birch.addTaperedPrismY(0, 1.0, 1.24, 0, 0.21, 0.21, 0.20, 0.20, 6, birchBand, false, false);
  birch.addTaperedPrismY(0, 2.2, 2.42, 0, 0.18, 0.18, 0.17, 0.17, 6, birchBand, false, false);
  birch.addIcoSphere(0.0, 4.8, 0.0, 1.48, 1.35, 1.45, leafGold, 5, 8);
  birch.addIcoSphere(0.75, 4.3, 0.45, 1.05, 0.96, 1.02, leafAmber, 4, 7);
  birch.addIcoSphere(-0.68, 4.45, -0.35, 1.12, 1.02, 1.05, leafSun, 4, 7);
  birch.addIcoSphere(0.12, 5.75, -0.18, 0.92, 0.82, 0.92, leafSun, 4, 7);

  // 3. Faceted Mossy Boulder
  const boulder = new PolyMeshBuilder();
  boulder.addIcoSphere(0, 0.55, 0, 1.18, 0.82, 1.05, [0.76, 0.78, 0.74, 0.0], 4, 7);
  boulder.addIcoSphere(0.55, 0.35, 0.42, 0.72, 0.54, 0.68, [0.64, 0.72, 0.62, 0.0], 3, 6);

  // 4. Cozy Riverside Timber Cottage with Glowing Warm Windows & Chimney
  const cottage = new PolyMeshBuilder();
  const stoneBase = [0.54, 0.52, 0.50, 0.0];
  const plaster = [0.92, 0.86, 0.76, 0.0];
  const timber = [0.32, 0.20, 0.12, 0.0];
  const roofCol = [0.64, 0.26, 0.18, 0.0];
  const roofTrim = [0.46, 0.18, 0.12, 0.0];
  const winGlow = [1.0, 0.78, 0.34, 1.65];

  // Foundation + main walls
  cottage.addBox(0, 0.45, 0, 5.6, 0.9, 4.4, stoneBase);
  cottage.addBox(0, 2.35, 0, 5.2, 2.9, 4.0, plaster);
  // Corner timber beams
  for (const sx of [-2.55, 2.55]) {
    for (const sz of [-1.95, 1.95]) {
      cottage.addBox(sx, 2.35, sz, 0.26, 3.0, 0.26, timber);
    }
  }
  cottage.addBox(0, 3.75, 0, 5.38, 0.22, 4.18, timber);
  // Pitched gabled roof (triangular prism extruded along X)
  const rX0 = -3.15, rX1 = 3.15;
  const rY0 = 3.72, rY1 = 5.95;
  const rZ = 2.55;
  // Front & back roof slopes
  cottage.addQuad([rX0, rY0, rZ], [rX1, rY0, rZ], [rX1, rY1, 0], [rX0, rY1, 0], roofCol);
  cottage.addQuad([rX1, rY0, -rZ], [rX0, rY0, -rZ], [rX0, rY1, 0], [rX1, rY1, 0], roofCol);
  // Roof ridge beam
  cottage.addBox(0, rY1 + 0.08, 0, 6.45, 0.24, 0.28, roofTrim);
  // Gable wall triangles
  cottage.addTri([2.6, rY0, -2.0], [2.6, rY0, 2.0], [2.6, rY1, 0], plaster);
  cottage.addTri([-2.6, rY0, 2.0], [-2.6, rY0, -2.0], [-2.6, rY1, 0], plaster);
  // Stone chimney
  cottage.addBox(1.55, 5.45, -1.1, 0.85, 2.4, 0.85, stoneBase);
  cottage.addBox(1.55, 6.68, -1.1, 1.02, 0.22, 1.02, timber);
  // Wooden front door + warm porch canopy
  cottage.addBox(0, 1.82, 2.04, 1.05, 1.85, 0.14, timber);
  cottage.addBox(0, 2.86, 2.42, 1.55, 0.16, 0.92, roofTrim);
  // Glowing warm cottage windows (front, back, sides)
  cottage.addBox(-1.55, 2.35, 2.04, 0.95, 0.95, 0.12, winGlow);
  cottage.addBox(1.55, 2.35, 2.04, 0.95, 0.95, 0.12, winGlow);
  cottage.addBox(-1.45, 2.35, -2.04, 1.0, 0.95, 0.12, winGlow);
  cottage.addBox(1.45, 2.35, -2.04, 1.0, 0.95, 0.12, winGlow);
  cottage.addBox(2.64, 2.45, 0.0, 0.12, 1.0, 1.05, winGlow);
  cottage.addBox(-2.64, 2.45, 0.0, 0.12, 1.0, 1.05, winGlow);
  cottage.addBox(2.64, 4.45, 0.0, 0.12, 0.62, 0.62, winGlow);
  cottage.addBox(-2.64, 4.45, 0.0, 0.12, 0.62, 0.62, winGlow);

  // 5. Wooden Arch Bridge (spanning along local X from -9 to +9, width 4.6 along Z)
  const bridge = new PolyMeshBuilder();
  const deckWood = [0.56, 0.36, 0.20, 0.0];
  const darkWood = [0.35, 0.22, 0.12, 0.0];
  const bridgeLantern = [1.0, 0.82, 0.36, 1.9];
  const segs = 12;
  const spanHalf = 9.4;
  const archH = 2.45;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = -spanHalf + t0 * spanHalf * 2;
    const x1 = -spanHalf + t1 * spanHalf * 2;
    const y0 = Math.sin(t0 * Math.PI) * archH;
    const y1 = Math.sin(t1 * Math.PI) * archH;
    const xc = (x0 + x1) * 0.5;
    const yc = (y0 + y1) * 0.5;
    // Deck plank
    bridge.addBox(xc, yc, 0, (x1 - x0) * 1.04, 0.32, 4.6, deckWood);
    // Arch side rails
    bridge.addBox(xc, yc + 1.05, 2.15, (x1 - x0) * 1.05, 0.18, 0.18, darkWood);
    bridge.addBox(xc, yc + 1.05, -2.15, (x1 - x0) * 1.05, 0.18, 0.18, darkWood);
    if (i % 2 === 0) {
      bridge.addBox(x0, y0 + 0.55, 2.15, 0.22, 1.18, 0.22, darkWood);
      bridge.addBox(x0, y0 + 0.55, -2.15, 0.22, 1.18, 0.22, darkWood);
    }
  }
  // Stone bank piers + glowing bridge entrance lantern posts
  for (const sx of [-spanHalf, spanHalf]) {
    bridge.addBox(sx, -0.75, 0, 1.6, 2.2, 5.2, stoneBase);
    for (const sz of [-2.15, 2.15]) {
      bridge.addBox(sx, 1.25, sz, 0.26, 2.4, 0.26, darkWood);
      bridge.addIcoSphere(sx, 2.55, sz, 0.26, 0.30, 0.26, bridgeLantern, 4, 6);
    }
  }

  // 6. Floating Golden Spirit Lantern
  const lantern = new PolyMeshBuilder();
  const bronze = [0.34, 0.24, 0.14, 0.05];
  const spiritCore = [1.0, 0.85, 0.38, 2.2];
  const spiritHalo = [1.0, 0.65, 0.22, 1.5];
  lantern.addTaperedPrismY(0, 0.58, 0.92, 0, 0.56, 0.56, 0.08, 0.08, 6, bronze, true, true);
  lantern.addTaperedPrismY(0, -0.68, -0.42, 0, 0.18, 0.18, 0.44, 0.44, 6, bronze, true, true);
  lantern.addTaperedPrismY(0, -0.44, 0.58, 0, 0.36, 0.36, 0.42, 0.42, 6, spiritCore, true, true);
  // Decorative outer floating ring facets
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI;
    lantern.addBox(Math.cos(a) * 0.72, 0.08, Math.sin(a) * 0.72, 0.12, 0.12, 0.12, spiritHalo);
  }

  // 7. Meadow Grass & Wildflower Tuft
  const grass = new PolyMeshBuilder();
  const gBase = [0.22, 0.54, 0.20, 0.0];
  const gTip = [0.68, 0.72, 0.24, 0.04];
  const flower = [1.0, 0.76, 0.26, 0.22];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    const ca = Math.cos(a) * 0.42;
    const sa = Math.sin(a) * 0.42;
    grass.addTri([-ca, 0, -sa], [ca, 0, sa], [0.06, 0.95, 0.04], gBase);
    grass.addTri([ca, 0, sa], [-ca, 0, -sa], [-0.05, 0.82, -0.04], gTip);
  }
  grass.addIcoSphere(0.06, 0.98, 0.04, 0.11, 0.11, 0.11, flower, 3, 5);

  // 8. Glowing Orb / Firefly / Particle
  const orb = new PolyMeshBuilder();
  orb.addIcoSphere(0, 0, 0, 0.5, 0.5, 0.5, [1, 1, 1, 1.85], 4, 6);

  return {
    pineTree: pine.build(),
    birchTree: birch.build(),
    boulder: boulder.build(),
    cottage: cottage.build(),
    bridge: bridge.build(),
    lantern: lantern.build(),
    grassTuft: grass.build(),
    orb: orb.build()
  };
}

export class StylizedValleyRenderer {
  constructor(glCanvas, atmosCfg) {
    this.canvas = glCanvas;
    this.atmos = atmosCfg;
    this.webglErrorCount = 0;
    this.lastDrawCalls = 0;

    const gl = glCanvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    if (!gl) {
      throw new Error("WebGL2 context unavailable for StylizedValleyRenderer");
    }
    this.gl = gl;
    this.hasFloatFbo = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));

    this.width = glCanvas.width;
    this.height = glCanvas.height;

    this._initPrograms();
    this._initPostTargets();
    this._initProceduralFallbackTextures();
    this._loadLocalPbrTextures();

    this.meshes = new Map();
    this.terrainVao = null;
    this.terrainIndexCount = 0;
    this.terrainIndexType = gl.UNSIGNED_INT;
    this.waterVao = null;
    this.waterIndexCount = 0;
    this.waterIndexType = gl.UNSIGNED_INT;
    this.emptyVao = gl.createVertexArray();

    // Dynamic instance scratch buffer (max 2048 instances per batch, 20 floats/instance)
    this.maxInstances = 2048;
    this.instanceData = new Float32Array(this.maxInstances * 20);
    this.instanceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.batches = new Map();
    this._viewMat = Mat4.create();
    this._projMat = Mat4.create();
    this._vpMat = Mat4.create();
  }

  _checkGlError(tag) {
    const err = this.gl.getError();
    if (err !== this.gl.NO_ERROR) {
      this.webglErrorCount++;
      console.error(`[StylizedValleyRenderer] GL error 0x${err.toString(16)} at ${tag}`);
    }
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      this.webglErrorCount++;
      throw new Error(`Shader compile error: ${log}`);
    }
    return sh;
  }

  _linkProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      this.webglErrorCount++;
      throw new Error(`Program link error: ${log}`);
    }
    return prog;
  }

  _initPrograms() {
    this.progSky = this._linkProgram(SKY_VS, SKY_FS);
    this.progTerrain = this._linkProgram(TERRAIN_VS, TERRAIN_FS);
    this.progWater = this._linkProgram(WATER_VS, WATER_FS);
    this.progMesh = this._linkProgram(MESH_INSTANCED_VS, MESH_INSTANCED_FS);
    this.progBloomExtract = this._linkProgram(FULLSCREEN_VS, BLOOM_EXTRACT_FS);
    this.progBlur = this._linkProgram(FULLSCREEN_VS, BLUR_FS);
    this.progComposite = this._linkProgram(FULLSCREEN_VS, COMPOSITE_GODRAYS_FS);
    this._checkGlError("initPrograms");
  }

  _createColorTarget(w, h, withDepth) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFmt = this.hasFloatFbo ? gl.RGBA16F : gl.RGBA8;
    const type = this.hasFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, gl.RGBA, type, null);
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
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      // Fallback to RGBA8 if half-float FBO failed unexpectedly
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depthRb, w, h };
  }

  _initPostTargets() {
    const bw = Math.max(64, Math.floor(this.width * this.atmos.bloomScale));
    const bh = Math.max(64, Math.floor(this.height * this.atmos.bloomScale));
    this.sceneTarget = this._createColorTarget(this.width, this.height, true);
    this.bloomA = this._createColorTarget(bw, bh, false);
    this.bloomB = this._createColorTarget(bw, bh, false);
    this._checkGlError("initPostTargets");
  }

  _createProceduralTex(size, fillFn) {
    const gl = this.gl;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const [r, g, b, a] = fillFn(x, y, size);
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

  _initProceduralFallbackTextures() {
    this.texTerrainAlbedo = this._createProceduralTex(64, (x, y, s) => {
      const n = Math.sin(x * 0.45) * Math.cos(y * 0.45) * 0.08 + 0.92;
      return [n, n, n * 0.96, 1];
    });
    this.texTerrainNormal = this._createProceduralTex(64, (x, y, s) => {
      const nx = 0.5 + Math.sin(x * 0.6 + y * 0.3) * 0.14;
      const ny = 0.5 + Math.cos(y * 0.6 - x * 0.25) * 0.14;
      return [nx, ny, 1.0, 1.0];
    });
    this.texStoneAlbedo = this._createProceduralTex(64, (x, y, s) => {
      const v = 0.72 + Math.sin(x * 0.5) * Math.cos(y * 0.5) * 0.14;
      return [v * 0.94, v * 0.98, v * 0.90, 1];
    });
    this.texStoneRough = this._createProceduralTex(64, () => [0.74, 0.74, 0.74, 1]);
  }

  _loadTextureInto(tex, url) {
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
    img.onerror = () => {
      // Procedural fallback remains active cleanly
    };
    img.src = url;
  }

  _loadLocalPbrTextures() {
    this._loadTextureInto(this.texTerrainAlbedo, "../../textures/stylized_desert_dunes/albedo.png");
    this._loadTextureInto(this.texTerrainNormal, "../../textures/stylized_desert_dunes/normal.png");
    this._loadTextureInto(this.texStoneAlbedo, "../../textures/mossy_ancient_stone/albedo.png");
    this._loadTextureInto(this.texStoneRough, "../../textures/mossy_ancient_stone/roughness.png");
  }

  uploadTerrainMesh(data) {
    const gl = this.gl;
    if (this.terrainVao) gl.deleteVertexArray(this.terrainVao);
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
    bindAttr(3, data.colors, 4);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    this.terrainVao = vao;
    this.terrainIndexCount = data.indices.length;
    this.terrainIndexType = data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    this._checkGlError("uploadTerrainMesh");
  }

  uploadWaterMesh(data) {
    const gl = this.gl;
    if (this.waterVao) gl.deleteVertexArray(this.waterVao);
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
    bindAttr(1, data.uvs, 2);
    bindAttr(2, data.bankFactors, 1);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    this.waterVao = vao;
    this.waterIndexCount = data.indices.length;
    this.waterIndexType = data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    this._checkGlError("uploadWaterMesh");
  }

  registerMesh(name, data, options = {}) {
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

    // Per-instance mat4 + tintEmissive (stride 80 bytes = 20 floats)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    const stride = 20 * 4;
    for (let c = 0; c < 4; c++) {
      gl.enableVertexAttribArray(4 + c);
      gl.vertexAttribPointer(4 + c, 4, gl.FLOAT, false, stride, c * 16);
      gl.vertexAttribDivisor(4 + c, 1);
    }
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 4, gl.FLOAT, false, stride, 64);
    gl.vertexAttribDivisor(8, 1);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    this.meshes.set(name, {
      vao,
      indexCount: data.indices.length,
      indexType: data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      windWeight: options.windWeight ?? 0.0,
      texMix: options.texMix ?? 0.0
    });
  }

  beginFrame() {
    for (const list of this.batches.values()) {
      list.length = 0;
    }
    this.lastDrawCalls = 0;
  }

  submitInstance(meshName, matrix, tintR = 1, tintG = 1, tintB = 1, emissiveBoost = 0) {
    let list = this.batches.get(meshName);
    if (!list) {
      list = [];
      this.batches.set(meshName, list);
    }
    list.push({ matrix, tintR, tintG, tintB, emissiveBoost });
  }

  _setLightingUniforms(prog, eyePos) {
    const gl = this.gl;
    const a = this.atmos;
    gl.uniform3fv(gl.getUniformLocation(prog, "uEyePos"), eyePos);
    gl.uniform3fv(gl.getUniformLocation(prog, "uSunDir"), a.sunDirection);
    gl.uniform3fv(gl.getUniformLocation(prog, "uSunColor"), a.sunColor);
    gl.uniform1f(gl.getUniformLocation(prog, "uSunIntensity"), a.sunIntensity);
    gl.uniform3fv(gl.getUniformLocation(prog, "uFillDir"), a.fillDirection);
    gl.uniform3fv(gl.getUniformLocation(prog, "uFillColor"), a.fillColor);
    gl.uniform1f(gl.getUniformLocation(prog, "uFillIntensity"), a.fillIntensity);
    gl.uniform3fv(gl.getUniformLocation(prog, "uSkyZenith"), a.skyZenithColor);
    gl.uniform3fv(gl.getUniformLocation(prog, "uGroundBounce"), a.groundBounceColor);
    gl.uniform3fv(gl.getUniformLocation(prog, "uFogColor"), a.fogColor);
    gl.uniform1f(gl.getUniformLocation(prog, "uFogDensity"), a.fogDensity);
    gl.uniform1f(gl.getUniformLocation(prog, "uFogHeightFalloff"), a.fogHeightFalloff);
    gl.uniform1f(gl.getUniformLocation(prog, "uFogHeightBase"), a.fogHeightBase);
  }

  endFrame(camera, timeSec, dashPulse = 0) {
    const gl = this.gl;
    const a = this.atmos;
    const aspect = this.width / this.height;

    Mat4.lookAt(this._viewMat, camera.eye, camera.target, camera.up);
    Mat4.perspective(this._projMat, camera.fovDeg * DEG_TO_RAD, aspect, camera.near, camera.far);
    Mat4.multiply(this._vpMat, this._projMat, this._viewMat);

    // Camera basis for sky dome
    const fwd = Vec3.normalize(Vec3.create(), Vec3.sub(Vec3.create(), camera.target, camera.eye));
    const right = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), fwd, camera.up));
    const up = Vec3.cross(Vec3.create(), right, fwd);

    // 1. Render HDR Scene Pass into sceneTarget (MUST enable depthMask BEFORE clearing depth!)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.depthMask(true);
    gl.clearColor(a.skyHorizonColor[0], a.skyHorizonColor[1], a.skyHorizonColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1a. Sunset Sky Dome + Distant Mountain Ridges
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.progSky);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamForward"), fwd);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamRight"), right);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uCamUp"), up);
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uTanHalfFov"), Math.tan(camera.fovDeg * DEG_TO_RAD * 0.5));
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uAspect"), aspect);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSunDir"), a.sunDirection);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSunColor"), a.sunColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyZenith"), a.skyZenithColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyMid"), a.skyMidColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uSkyHorizon"), a.skyHorizonColor);
    gl.uniform3fv(gl.getUniformLocation(this.progSky, "uGroundBounce"), a.groundBounceColor);
    gl.uniform1f(gl.getUniformLocation(this.progSky, "uTime"), timeSec);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;

    // 1b. Stylized Valley Terrain
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    if (this.terrainVao && this.terrainIndexCount > 0) {
      gl.useProgram(this.progTerrain);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progTerrain, "uViewProj"), false, this._vpMat);
      this._setLightingUniforms(this.progTerrain, camera.eye);
      gl.uniform1f(gl.getUniformLocation(this.progTerrain, "uDetailMix"), 0.24);
      gl.uniform1f(gl.getUniformLocation(this.progTerrain, "uTime"), timeSec);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texTerrainAlbedo);
      gl.uniform1i(gl.getUniformLocation(this.progTerrain, "uDetailAlbedo"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texTerrainNormal);
      gl.uniform1i(gl.getUniformLocation(this.progTerrain, "uDetailNormal"), 1);

      gl.bindVertexArray(this.terrainVao);
      gl.drawElements(gl.TRIANGLES, this.terrainIndexCount, this.terrainIndexType, 0);
      this.lastDrawCalls++;
    }

    // 1c. Instanced Meshes (Fox Rig, Pine/Birch Trees, Cottages, Bridges, Boulders, Lanterns, Grass, Particles)
    gl.useProgram(this.progMesh);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progMesh, "uViewProj"), false, this._vpMat);
    this._setLightingUniforms(this.progMesh, camera.eye);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uTime"), timeSec);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uWindSpeed"), a.windSpeed);
    gl.uniform1f(gl.getUniformLocation(this.progMesh, "uWindStrength"), a.windStrength);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texStoneAlbedo);
    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uAlbedoTex"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texStoneRough);
    gl.uniform1i(gl.getUniformLocation(this.progMesh, "uRoughnessTex"), 1);

    const locWindW = gl.getUniformLocation(this.progMesh, "uWindWeight");
    const locTexMix = gl.getUniformLocation(this.progMesh, "uTexMix");

    for (const [name, list] of this.batches.entries()) {
      if (list.length === 0) continue;
      const mesh = this.meshes.get(name);
      if (!mesh) continue;

      gl.uniform1f(locWindW, mesh.windWeight);
      gl.uniform1f(locTexMix, mesh.texMix);

      // Disable backface culling for grass tufts
      if (name === "grassTuft") {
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
          const base = i * 20;
          this.instanceData.set(item.matrix, base);
          this.instanceData[base + 16] = item.tintR;
          this.instanceData[base + 17] = item.tintG;
          this.instanceData[base + 18] = item.tintB;
          this.instanceData[base + 19] = item.emissiveBoost;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instanceData.subarray(0, count * 20));
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0, count);
        this.lastDrawCalls++;
        offset += count;
      }
    }

    // 1d. Shimmering River Water Pass (alpha blended)
    if (this.waterVao && this.waterIndexCount > 0) {
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progWater);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progWater, "uViewProj"), false, this._vpMat);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uEyePos"), camera.eye);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uSunDir"), a.sunDirection);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uSunColor"), a.sunColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uSkyHorizon"), a.skyHorizonColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uSkyZenith"), a.skyZenithColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uWaterDeep"), a.waterDeepColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uWaterShallow"), a.waterShallowColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uWaterFoam"), a.waterFoamColor);
      gl.uniform3fv(gl.getUniformLocation(this.progWater, "uFogColor"), a.fogColor);
      gl.uniform1f(gl.getUniformLocation(this.progWater, "uFogDensity"), a.fogDensity);
      gl.uniform1f(gl.getUniformLocation(this.progWater, "uTime"), timeSec);
      gl.uniform1f(gl.getUniformLocation(this.progWater, "uWaveSpeed"), a.waterWaveSpeed);
      gl.uniform1f(gl.getUniformLocation(this.progWater, "uWaveAmp"), a.waterWaveAmp);
      gl.bindVertexArray(this.waterVao);
      gl.drawElements(gl.TRIANGLES, this.waterIndexCount, this.waterIndexType, 0);
      this.lastDrawCalls++;
      gl.disable(gl.BLEND);
    }

    // 2. Bloom Extraction -> Half-Res FBO
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
    gl.useProgram(this.progBloomExtract);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progBloomExtract, "uSceneTex"), 0);
    gl.uniform1f(gl.getUniformLocation(this.progBloomExtract, "uThreshold"), a.bloomThreshold);
    gl.uniform1f(gl.getUniformLocation(this.progBloomExtract, "uKnee"), a.bloomKnee);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;

    // 3. Separable Gaussian Blur Ping-Pong
    gl.useProgram(this.progBlur);
    const locBlurDir = gl.getUniformLocation(this.progBlur, "uDir");
    gl.uniform1i(gl.getUniformLocation(this.progBlur, "uTex"), 0);
    const passes = Math.max(1, Math.round(a.bloomBlurPasses));
    for (let p = 0; p < passes; p++) {
      const step = a.bloomBlurStep * (1.0 + p * 0.45);
      // Horizontal: bloomA -> bloomB
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
      gl.uniform2f(locBlurDir, step / this.bloomA.w, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // Vertical: bloomB -> bloomA
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
      gl.uniform2f(locBlurDir, 0.0, step / this.bloomA.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.lastDrawCalls += 2;
    }

    // 4. Final Composite + Screen-Space Volumetric Sunset God-Rays + ACES Tonemap
    const sunDirN = Vec3.normalize(Vec3.create(), a.sunDirection);
    const sunWorldX = camera.eye[0] + sunDirN[0] * 320.0;
    const sunWorldY = camera.eye[1] + sunDirN[1] * 320.0;
    const sunWorldZ = camera.eye[2] + sunDirN[2] * 320.0;
    const sunProj = Mat4.projectPoint(this._vpMat, sunWorldX, sunWorldY, sunWorldZ);
    const sunFacing = clamp(Vec3.dot(fwd, sunDirN) * 1.4 + 0.15, 0.0, 1.0);
    const sunVis = sunProj.visible ? sunFacing : 0.0;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.progComposite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uSceneTex"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uBloomTex"), 1);

    gl.uniform2f(gl.getUniformLocation(this.progComposite, "uSunScreenPos"), sunProj.x, sunProj.y);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uSunVisible"), sunVis);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGodRayIntensity"), a.godRayIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGodRayDecay"), a.godRayDecay);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGodRayDensity"), a.godRayDensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGodRayWeight"), a.godRayWeight);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uGodRaySamples"), Math.round(a.godRaySamples));
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uBloomIntensity"), a.bloomIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uExposure"), a.exposure);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteIntensity"), a.vignetteIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteRadius"), a.vignetteRadius);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uVignetteSoftness"), a.vignetteSoftness);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uDashPulse"), dashPulse);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uGamma"), a.gamma);
    gl.uniform3fv(gl.getUniformLocation(this.progComposite, "uSunColor"), a.sunColor);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastDrawCalls++;
    gl.bindVertexArray(null);
    this._checkGlError("endFrame");
  }
}
