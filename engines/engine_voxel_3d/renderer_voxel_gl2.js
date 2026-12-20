/**
 * Domain-agnostic WebGL2 renderer for chunked volumetric scenes:
 * procedural atmospheric sky dome + sun + clouds, directional sunlit AO voxels,
 * animated translucent fluid surface, and batched 3D dynamic box/beam primitives.
 */

import { Mat4, clamp, lerp } from "./math_voxel.js";
import { VOXEL_VERTEX_STRIDE } from "./chunk_mesher.js";

const SKY_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vNdc = pos[gl_VertexID];
  gl_Position = vec4(vNdc, 0.9999, 1.0);
}
`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunColor;
uniform float uTime;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 farWorld = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 rayDir = normalize(farWorld.xyz / farWorld.w - uCamPos);

  float h = rayDir.y;
  vec3 sky = mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.55));
  sky = mix(uGroundColor, sky, smoothstep(-0.22, 0.04, h));

  float sunDot = max(dot(rayDir, normalize(uSunDir)), 0.0);
  float sunHalo = pow(sunDot, 10.0) * 0.45 + pow(sunDot, 64.0) * 0.65;
  float sunDisc = smoothstep(0.9965, 0.9988, sunDot) * 1.8;
  sky += uSunColor * (sunHalo + sunDisc);

  if (h > 0.025) {
    vec2 cloudUv = rayDir.xz / (h + 0.14) * 1.65 + vec2(uTime * 0.022, uTime * 0.009);
    float c1 = fbm(cloudUv);
    float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.015, 0.0));
    float cloudMask = smoothstep(0.49, 0.78, c1 * 0.72 + c2 * 0.28) * smoothstep(0.025, 0.24, h);
    vec3 cloudLit = mix(uHorizonColor * 1.12, uSunColor * 1.25 + vec3(0.28), 0.35 + 0.65 * pow(sunDot, 3.0));
    sky = mix(sky, cloudLit, cloudMask * 0.55);
  }

  // Filmic tone mapping
  sky = sky / (sky + vec3(1.0));
  sky = pow(sky, vec3(1.0 / 2.2));
  fragColor = vec4(sky, 1.0);
}
`;

const VOXEL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aAo;
layout(location = 4) in float aEmissive;
layout(location = 5) in vec2 aUv;

uniform mat4 uViewProj;
uniform vec3 uCamPos;

out vec3 vWorldPos;
out vec3 vNorm;
out vec3 vColor;
out float vAo;
out float vEmissive;
out vec2 vUv;
out float vDist;

void main() {
  vWorldPos = aPos;
  vNorm = aNorm;
  vColor = aColor;
  vAo = aAo;
  vEmissive = aEmissive;
  vUv = aUv;
  vDist = length(aPos - uCamPos);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const VOXEL_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNorm;
in vec3 vColor;
in float vAo;
in float vEmissive;
in vec2 vUv;
in float vDist;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uHorizonColor;
uniform float uTime;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uBevelStrength;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vNorm);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorldPos);

  // Subtle voxel face edge bevel and inner texture variation
  vec2 edgeDist = min(vUv, 1.0 - vUv);
  float border = min(edgeDist.x, edgeDist.y);
  float bevel = mix(1.0 - uBevelStrength, 1.0 + uBevelStrength * 0.35, smoothstep(0.0, 0.085, border));

  // Crisp diffuse directional lighting + warm wrap
  float ndotl = max(dot(N, L), 0.0);
  float wrapLight = max(dot(N, L) * 0.55 + 0.45, 0.0);
  float hemiMix = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemiMix) * vAo;

  // Rim highlight on silhouettes for extra depth clarity
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.22 * (0.4 + 0.6 * hemiMix);

  vec3 lit = vColor * bevel * (ambient * 0.95 + uSunColor * (ndotl * 1.05 + wrapLight * 0.16) * mix(0.65, 1.0, vAo));
  lit += uSunColor * rim * vColor;

  if (vEmissive > 0.01) {
    float pulse = 0.88 + 0.18 * sin(uTime * 3.4 + vWorldPos.x * 0.35 + vWorldPos.y * 0.55 + vWorldPos.z * 0.35);
    lit += vColor * vEmissive * pulse * 1.45;
  }

  // Distance fog with subtle sun forward-scattering
  float fogT = clamp((vDist - uFogStart) / max(1.0, uFogEnd - uFogStart), 0.0, 1.0);
  fogT = fogT * fogT * (3.0 - 2.0 * fogT) * 0.86;
  vec3 viewDir = normalize(vWorldPos - uCamPos);
  float sunScatter = pow(max(dot(viewDir, L), 0.0), 6.0) * 0.35;
  vec3 fogCol = uHorizonColor + uSunColor * sunScatter;
  vec3 col = mix(lit, fogCol, fogT);

  // Filmic tone mapping + gamma
  col = col / (col + vec3(0.85));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`;

const FLUID_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aAo;
layout(location = 4) in float aEmissive;
layout(location = 5) in vec2 aUv;

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uWaveSpeed;
uniform float uWaveAmp;

out vec3 vWorldPos;
out vec3 vNorm;
out vec3 vColor;
out float vDist;
out float vWaveVal;

void main() {
  float wave = sin(aPos.x * 0.55 + uTime * uWaveSpeed) * cos(aPos.z * 0.48 - uTime * uWaveSpeed * 0.85);
  float wave2 = sin((aPos.x + aPos.z) * 0.32 + uTime * uWaveSpeed * 1.35) * 0.5;
  float dy = (wave + wave2) * uWaveAmp;
  vec3 pos = aPos + vec3(0.0, dy * step(0.5, aNorm.y), 0.0);

  vec3 norm = normalize(aNorm + vec3(
    -cos(aPos.x * 0.55 + uTime * uWaveSpeed) * 0.14,
    0.0,
    sin(aPos.z * 0.48 - uTime * uWaveSpeed * 0.85) * 0.14
  ));

  vWorldPos = pos;
  vNorm = norm;
  vColor = aColor;
  vDist = length(pos - uCamPos);
  vWaveVal = wave + wave2;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

const FLUID_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNorm;
in vec3 vColor;
in float vDist;
in float vWaveVal;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uHorizonColor;
uniform float uTime;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uWaterAlpha;
uniform float uSpecPow;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vNorm);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 H = normalize(L + V);

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float spec = pow(max(dot(N, H), 0.0), uSpecPow);

  float caustic = sin(vWorldPos.x * 1.9 + uTime * 2.6) * sin(vWorldPos.z * 2.1 - uTime * 2.1);
  float shimmer = smoothstep(0.45, 0.98, caustic) * 0.34;

  vec3 baseCol = mix(vColor * 0.72, uSkyAmbient * 1.15, clamp(fresnel * 0.65, 0.0, 0.65));
  baseCol += vec3(0.18, 0.68, 0.75) * (shimmer + max(vWaveVal, 0.0) * 0.16);
  baseCol += uSunColor * spec * 1.65;

  float fogT = clamp((vDist - uFogStart) / max(1.0, uFogEnd - uFogStart), 0.0, 1.0);
  fogT = fogT * fogT * 0.82;
  vec3 col = mix(baseCol, uHorizonColor, fogT);

  col = col / (col + vec3(0.85));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, clamp(uWaterAlpha + fresnel * 0.18 + spec * 0.2, 0.45, 0.94));
}
`;

const DYN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec4 aColor;
layout(location = 3) in float aEmissive;

uniform mat4 uViewProj;
out vec3 vNorm;
out vec4 vColor;
out float vEmissive;

void main() {
  vNorm = aNorm;
  vColor = aColor;
  vEmissive = aEmissive;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const DYN_FS = `#version 300 es
precision highp float;
in vec3 vNorm;
in vec4 vColor;
in float vEmissive;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vNorm);
  float ndotl = max(dot(N, normalize(uSunDir)), 0.0);
  vec3 lit = vColor.rgb * (uSkyAmbient * 0.65 + uSunColor * (0.4 + 0.85 * ndotl));
  vec3 col = mix(lit, vColor.rgb * (1.0 + vEmissive), clamp(vEmissive, 0.0, 1.0));
  col = col / (col + vec3(0.8));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, vColor.a);
}
`;

const CUBE_FACES = [
  { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
  { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
  { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] }
];

export class VoxelWebGL2Renderer {
  constructor(canvas, lightingCfg) {
    this.canvas = canvas;
    this.lightingCfg = lightingCfg;
    this.gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true
    });
    if (!this.gl) {
      throw new Error("WebGL2 context unavailable for VoxelWebGL2Renderer");
    }

    this.webglErrorCount = 0;
    this.lastDrawCalls = 0;
    this.chunkBuffers = new Map();
    this.dynVerts = [];
    this.dynAlphaVerts = [];

    this._viewMat = Mat4.create();
    this._projMat = Mat4.create();
    this._viewProj = Mat4.create();
    this._invViewProj = Mat4.create();

    this._initPrograms();
    this._initDynamicBuffers();
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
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
      gl.deleteProgram(prog);
      throw new Error(`Program link error: ${log}`);
    }
    return prog;
  }

  _initPrograms() {
    const gl = this.gl;
    this.skyProg = this._linkProgram(SKY_VS, SKY_FS);
    this.voxelProg = this._linkProgram(VOXEL_VS, VOXEL_FS);
    this.fluidProg = this._linkProgram(FLUID_VS, FLUID_FS);
    this.dynProg = this._linkProgram(DYN_VS, DYN_FS);

    this.skyVao = gl.createVertexArray();

    this.uSky = {
      invViewProj: gl.getUniformLocation(this.skyProg, "uInvViewProj"),
      camPos: gl.getUniformLocation(this.skyProg, "uCamPos"),
      sunDir: gl.getUniformLocation(this.skyProg, "uSunDir"),
      zenith: gl.getUniformLocation(this.skyProg, "uZenithColor"),
      horizon: gl.getUniformLocation(this.skyProg, "uHorizonColor"),
      ground: gl.getUniformLocation(this.skyProg, "uGroundColor"),
      sunColor: gl.getUniformLocation(this.skyProg, "uSunColor"),
      time: gl.getUniformLocation(this.skyProg, "uTime")
    };

    this.uVoxel = {
      viewProj: gl.getUniformLocation(this.voxelProg, "uViewProj"),
      camPos: gl.getUniformLocation(this.voxelProg, "uCamPos"),
      sunDir: gl.getUniformLocation(this.voxelProg, "uSunDir"),
      sunColor: gl.getUniformLocation(this.voxelProg, "uSunColor"),
      skyAmbient: gl.getUniformLocation(this.voxelProg, "uSkyAmbient"),
      groundAmbient: gl.getUniformLocation(this.voxelProg, "uGroundAmbient"),
      horizon: gl.getUniformLocation(this.voxelProg, "uHorizonColor"),
      time: gl.getUniformLocation(this.voxelProg, "uTime"),
      fogStart: gl.getUniformLocation(this.voxelProg, "uFogStart"),
      fogEnd: gl.getUniformLocation(this.voxelProg, "uFogEnd"),
      bevelStrength: gl.getUniformLocation(this.voxelProg, "uBevelStrength")
    };

    this.uFluid = {
      viewProj: gl.getUniformLocation(this.fluidProg, "uViewProj"),
      camPos: gl.getUniformLocation(this.fluidProg, "uCamPos"),
      sunDir: gl.getUniformLocation(this.fluidProg, "uSunDir"),
      sunColor: gl.getUniformLocation(this.fluidProg, "uSunColor"),
      skyAmbient: gl.getUniformLocation(this.fluidProg, "uSkyAmbient"),
      horizon: gl.getUniformLocation(this.fluidProg, "uHorizonColor"),
      time: gl.getUniformLocation(this.fluidProg, "uTime"),
      waveSpeed: gl.getUniformLocation(this.fluidProg, "uWaveSpeed"),
      waveAmp: gl.getUniformLocation(this.fluidProg, "uWaveAmp"),
      fogStart: gl.getUniformLocation(this.fluidProg, "uFogStart"),
      fogEnd: gl.getUniformLocation(this.fluidProg, "uFogEnd"),
      waterAlpha: gl.getUniformLocation(this.fluidProg, "uWaterAlpha"),
      specPow: gl.getUniformLocation(this.fluidProg, "uSpecPow")
    };

    this.uDyn = {
      viewProj: gl.getUniformLocation(this.dynProg, "uViewProj"),
      sunDir: gl.getUniformLocation(this.dynProg, "uSunDir"),
      sunColor: gl.getUniformLocation(this.dynProg, "uSunColor"),
      skyAmbient: gl.getUniformLocation(this.dynProg, "uSkyAmbient")
    };
  }

  _initDynamicBuffers() {
    const gl = this.gl;
    this.dynVao = gl.createVertexArray();
    this.dynVbo = gl.createBuffer();
    gl.bindVertexArray(this.dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
    const stride = 11 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 40);
    gl.bindVertexArray(null);
  }

  _createChunkVao(vbo) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = VOXEL_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 40);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 2, gl.FLOAT, false, stride, 44);
    gl.bindVertexArray(null);
    return vao;
  }

  uploadChunkMesh(key, mesh) {
    const gl = this.gl;
    let rec = this.chunkBuffers.get(key);
    if (!rec) {
      const opaqueVbo = gl.createBuffer();
      const fluidVbo = gl.createBuffer();
      rec = {
        opaqueVbo,
        opaqueVao: this._createChunkVao(opaqueVbo),
        opaqueCount: 0,
        fluidVbo,
        fluidVao: this._createChunkVao(fluidVbo),
        fluidCount: 0
      };
      this.chunkBuffers.set(key, rec);
    }

    rec.opaqueCount = mesh.opaqueCount;
    if (mesh.opaqueCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, rec.opaqueVbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.opaqueData, gl.STATIC_DRAW);
    }

    rec.fluidCount = mesh.fluidCount;
    if (mesh.fluidCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, rec.fluidVbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.fluidData, gl.STATIC_DRAW);
    }
  }

  clearDynamicPrimitives() {
    this.dynVerts.length = 0;
    this.dynAlphaVerts.length = 0;
  }

  pushBox(cx, cy, cz, sx, sy, sz, rotY, rotX, rgb, alpha = 1.0, emissive = 0.0) {
    const target = alpha < 0.99 ? this.dynAlphaVerts : this.dynVerts;
    const cyr = Math.cos(rotY);
    const syr = Math.sin(rotY);
    const cxr = Math.cos(rotX);
    const sxr = Math.sin(rotX);

    const transformPt = (vx, vy, vz) => {
      const x0 = vx * sx;
      const y0 = vy * sy;
      const z0 = vz * sz;
      const y1 = y0 * cxr - z0 * sxr;
      const z1 = y0 * sxr + z0 * cxr;
      const x2 = x0 * cyr + z1 * syr;
      const z2 = -x0 * syr + z1 * cyr;
      return [cx + x2, cy + y1, cz + z2];
    };

    const transformNorm = (nx, ny, nz) => {
      const y1 = ny * cxr - nz * sxr;
      const z1 = ny * sxr + nz * cxr;
      const x2 = nx * cyr + z1 * syr;
      const z2 = -nx * syr + z1 * cyr;
      return [x2, y1, z2];
    };

    const idx = [0, 1, 2, 0, 2, 3];
    for (let f = 0; f < 6; f++) {
      const face = CUBE_FACES[f];
      const n = transformNorm(face.n[0], face.n[1], face.n[2]);
      const pts = face.v.map((p) => transformPt(p[0], p[1], p[2]));
      for (let k = 0; k < 6; k++) {
        const p = pts[idx[k]];
        target.push(p[0], p[1], p[2], n[0], n[1], n[2], rgb[0], rgb[1], rgb[2], alpha, emissive);
      }
    }
  }

  pushBeam(x0, y0, z0, x1, y1, z1, radius, rgb, alpha = 0.85, emissive = 1.0) {
    const target = alpha < 0.99 ? this.dynAlphaVerts : this.dynVerts;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.001) return;

    const fx = dx / len, fy = dy / len, fz = dz / len;
    const upx = Math.abs(fy) < 0.9 ? 0 : 1;
    const upy = Math.abs(fy) < 0.9 ? 1 : 0;
    const upz = 0;
    let rx = upy * fz - upz * fy;
    let ry = upz * fx - upx * fz;
    let rz = upx * fy - upy * fx;
    const rlen = Math.hypot(rx, ry, rz) || 1;
    rx /= rlen; ry /= rlen; rz /= rlen;

    const ux = fy * rz - fz * ry;
    const uy = fz * rx - fx * rz;
    const uz = fx * ry - fy * rx;

    const dirs = [
      [rx * radius, ry * radius, rz * radius],
      [ux * radius, uy * radius, uz * radius],
      [-rx * radius, -ry * radius, -rz * radius],
      [-ux * radius, -uy * radius, -uz * radius]
    ];

    for (let i = 0; i < 4; i++) {
      const a = dirs[i];
      const b = dirs[(i + 1) & 3];
      const p0 = [x0 + a[0], y0 + a[1], z0 + a[2]];
      const p1 = [x0 + b[0], y0 + b[1], z0 + b[2]];
      const p2 = [x1 + b[0], y1 + b[1], z1 + b[2]];
      const p3 = [x1 + a[0], y1 + a[1], z1 + a[2]];
      const nx = (a[0] + b[0]) * 0.5;
      const ny = (a[1] + b[1]) * 0.5;
      const nz = (a[2] + b[2]) * 0.5;
      const verts = [p0, p1, p2, p0, p2, p3];
      for (const p of verts) {
        target.push(p[0], p[1], p[2], nx, ny, nz, rgb[0], rgb[1], rgb[2], alpha, emissive);
      }
    }
  }

  pushSelectionCage(bx, by, bz, rgb, thickness = 0.045) {
    const x0 = bx - 0.02, y0 = by - 0.02, z0 = bz - 0.02;
    const x1 = bx + 1.02, y1 = by + 1.02, z1 = bz + 1.02;
    const edges = [
      [x0, y0, z0, x1, y0, z0], [x1, y0, z0, x1, y0, z1], [x1, y0, z1, x0, y0, z1], [x0, y0, z1, x0, y0, z0],
      [x0, y1, z0, x1, y1, z0], [x1, y1, z0, x1, y1, z1], [x1, y1, z1, x0, y1, z1], [x0, y1, z1, x0, y1, z0],
      [x0, y0, z0, x0, y1, z0], [x1, y0, z0, x1, y1, z0], [x1, y0, z1, x1, y1, z1], [x0, y0, z1, x0, y1, z1]
    ];
    for (const e of edges) {
      this.pushBeam(e[0], e[1], e[2], e[3], e[4], e[5], thickness, rgb, 0.95, 1.0);
    }
  }

  render(camera, atmosphere, timeSec) {
    const gl = this.gl;
    let drawCalls = 0;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.02, 0.03, 0.07, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = this.canvas.width / this.canvas.height;
    Mat4.perspective(this._projMat, (camera.fovDeg * Math.PI) / 180, aspect, camera.nearPlane, camera.farPlane);
    Mat4.lookAt(this._viewMat, camera.eye, camera.target, camera.up);
    Mat4.multiply(this._viewProj, this._projMat, this._viewMat);
    Mat4.invert(this._invViewProj, this._viewProj);

    // 1. Procedural atmospheric sky dome
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.useProgram(this.skyProg);
    gl.bindVertexArray(this.skyVao);
    gl.uniformMatrix4fv(this.uSky.invViewProj, false, this._invViewProj);
    gl.uniform3fv(this.uSky.camPos, camera.eye);
    gl.uniform3fv(this.uSky.sunDir, atmosphere.sunDir);
    gl.uniform3fv(this.uSky.zenith, atmosphere.zenithColor);
    gl.uniform3fv(this.uSky.horizon, atmosphere.horizonColor);
    gl.uniform3fv(this.uSky.ground, atmosphere.groundColor);
    gl.uniform3fv(this.uSky.sunColor, atmosphere.sunColor);
    gl.uniform1f(this.uSky.time, timeSec);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls++;
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);

    // 2. Opaque chunks
    gl.useProgram(this.voxelProg);
    gl.uniformMatrix4fv(this.uVoxel.viewProj, false, this._viewProj);
    gl.uniform3fv(this.uVoxel.camPos, camera.eye);
    gl.uniform3fv(this.uVoxel.sunDir, atmosphere.sunDir);
    gl.uniform3fv(this.uVoxel.sunColor, atmosphere.sunColor);
    gl.uniform3fv(this.uVoxel.skyAmbient, atmosphere.skyAmbient);
    gl.uniform3fv(this.uVoxel.groundAmbient, atmosphere.groundAmbient);
    gl.uniform3fv(this.uVoxel.horizon, atmosphere.horizonColor);
    gl.uniform1f(this.uVoxel.time, timeSec);
    gl.uniform1f(this.uVoxel.fogStart, this.lightingCfg.fogStartDist);
    gl.uniform1f(this.uVoxel.fogEnd, this.lightingCfg.fogEndDist);
    gl.uniform1f(this.uVoxel.bevelStrength, this.lightingCfg.bevelStrength);

    for (const rec of this.chunkBuffers.values()) {
      if (rec.opaqueCount === 0) continue;
      gl.bindVertexArray(rec.opaqueVao);
      gl.drawArrays(gl.TRIANGLES, 0, rec.opaqueCount);
      drawCalls++;
    }

    // 3. Opaque dynamic 3D primitives (debris cubes, floating orbs)
    if (this.dynVerts.length > 0) {
      gl.useProgram(this.dynProg);
      gl.uniformMatrix4fv(this.uDyn.viewProj, false, this._viewProj);
      gl.uniform3fv(this.uDyn.sunDir, atmosphere.sunDir);
      gl.uniform3fv(this.uDyn.sunColor, atmosphere.sunColor);
      gl.uniform3fv(this.uDyn.skyAmbient, atmosphere.skyAmbient);
      gl.bindVertexArray(this.dynVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.dynVerts), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, this.dynVerts.length / 11);
      drawCalls++;
    }

    // 4. Translucent animated fluid chunks
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    gl.useProgram(this.fluidProg);
    gl.uniformMatrix4fv(this.uFluid.viewProj, false, this._viewProj);
    gl.uniform3fv(this.uFluid.camPos, camera.eye);
    gl.uniform3fv(this.uFluid.sunDir, atmosphere.sunDir);
    gl.uniform3fv(this.uFluid.sunColor, atmosphere.sunColor);
    gl.uniform3fv(this.uFluid.skyAmbient, atmosphere.skyAmbient);
    gl.uniform3fv(this.uFluid.horizon, atmosphere.horizonColor);
    gl.uniform1f(this.uFluid.time, timeSec);
    gl.uniform1f(this.uFluid.waveSpeed, this.lightingCfg.waterWaveSpeed);
    gl.uniform1f(this.uFluid.waveAmp, this.lightingCfg.waterWaveAmp);
    gl.uniform1f(this.uFluid.fogStart, this.lightingCfg.fogStartDist);
    gl.uniform1f(this.uFluid.fogEnd, this.lightingCfg.fogEndDist);
    gl.uniform1f(this.uFluid.waterAlpha, this.lightingCfg.waterAlpha);
    gl.uniform1f(this.uFluid.specPow, this.lightingCfg.waterSpecularPow);

    for (const rec of this.chunkBuffers.values()) {
      if (rec.fluidCount === 0) continue;
      gl.bindVertexArray(rec.fluidVao);
      gl.drawArrays(gl.TRIANGLES, 0, rec.fluidCount);
      drawCalls++;
    }

    // 5. Translucent dynamic beams & selection highlights
    if (this.dynAlphaVerts.length > 0) {
      gl.useProgram(this.dynProg);
      gl.uniformMatrix4fv(this.uDyn.viewProj, false, this._viewProj);
      gl.uniform3fv(this.uDyn.sunDir, atmosphere.sunDir);
      gl.uniform3fv(this.uDyn.sunColor, atmosphere.sunColor);
      gl.uniform3fv(this.uDyn.skyAmbient, atmosphere.skyAmbient);
      gl.bindVertexArray(this.dynVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.dynAlphaVerts), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, this.dynAlphaVerts.length / 11);
      drawCalls++;
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);

    const err = gl.getError();
    if (err !== gl.NO_ERROR) {
      this.webglErrorCount++;
    }
    this.lastDrawCalls = drawCalls;
  }
}

export function computeAtmosphere(dayPhase, paletteCfg) {
  const phase = ((dayPhase % 1) + 1) % 1;
  // Keep sun elevated from bright morning (0.0) through golden afternoon (0.45) to vivid sunset (0.78)
  const angle = phase * Math.PI * 2.0;
  const sunElev = lerp(0.32, 0.86, Math.sin(phase * Math.PI) * 0.65 + 0.35);
  const azim = angle * 0.75 + 0.55;
  const horiz = Math.sqrt(Math.max(0.05, 1.0 - sunElev * sunElev));
  const sunDir = new Float32Array([Math.cos(azim) * horiz, sunElev, Math.sin(azim) * horiz]);

  // Blend smoothly between azure daylight and golden-crimson sunset
  const sunsetFactor = clamp(Math.sin(phase * Math.PI * 2.0 - 0.8) * 0.5 + 0.5, 0, 1);

  const mixRgb = (a, b, t) => new Float32Array([
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t)
  ]);

  return {
    sunDir,
    sunsetFactor,
    zenithColor: mixRgb(paletteCfg.dayZenith, paletteCfg.sunsetZenith, sunsetFactor),
    horizonColor: mixRgb(paletteCfg.dayHorizon, paletteCfg.sunsetHorizon, sunsetFactor),
    groundColor: mixRgb(paletteCfg.dayGround, paletteCfg.sunsetGround, sunsetFactor),
    sunColor: mixRgb(paletteCfg.daySun, paletteCfg.sunsetSun, sunsetFactor),
    skyAmbient: mixRgb(paletteCfg.dayAmbient, paletteCfg.sunsetAmbient, sunsetFactor),
    groundAmbient: mixRgb(paletteCfg.dayBounce, paletteCfg.sunsetBounce, sunsetFactor)
  };
}
