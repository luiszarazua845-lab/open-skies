// Physically based sky: single-scattering Rayleigh + Mie atmosphere, sun disc and a procedural cloud deck,
// all evaluated per pixel on the sky dome. The same atmosphere model also runs on the CPU so that fog,
// sunlight colour and sky light come from the very sky the player sees, and distant terrain fades into it.
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { IS_MOBILE } from "./realism";

import { R_ATMOS, R_PLANET, skyColours, sunTransmittance, type SkyParams } from "./skyModel";
export { SKY_PRESETS, type SkyParams } from "./skyModel";

const ATMOSPHERE_GLSL = `
vec2 rsi(vec3 r0, vec3 rd, float sr) {
  float a = dot(rd, rd);
  float b = 2.0 * dot(rd, r0);
  float c = dot(r0, r0) - (sr * sr);
  float d = (b * b) - 4.0 * a * c;
  if (d < 0.0) return vec2(1e5, -1e5);
  return vec2((-b - sqrt(d)) / (2.0 * a), (-b + sqrt(d)) / (2.0 * a));
}

vec3 atmosphere(vec3 r, vec3 r0, vec3 pSun) {
  const float PI = 3.14159265;
  vec2 p = rsi(r0, r, R_ATMOS);
  if (p.x > p.y) return vec3(0.0);
  // Only ground in front of the eye ends the ray; the eye sits inside the atmosphere, so start at 0.
  vec2 g = rsi(r0, r, R_PLANET);
  if (g.x > 0.0) p.y = min(p.y, g.x);
  p.x = max(p.x, 0.0);
  float iStepSize = (p.y - p.x) / float(I_STEPS);
  float iTime = p.x;
  vec3 totalRlh = vec3(0.0);
  vec3 totalMie = vec3(0.0);
  float iOdRlh = 0.0;
  float iOdMie = 0.0;
  float mu = dot(r, pSun);
  float mumu = mu * mu;
  float gg = mieG * mieG;
  float pRlh = 3.0 / (16.0 * PI) * (1.0 + mumu);
  float pMie = 3.0 / (8.0 * PI) * ((1.0 - gg) * (mumu + 1.0)) / (pow(1.0 + gg - 2.0 * mu * mieG, 1.5) * (2.0 + gg));
  for (int i = 0; i < I_STEPS; i++) {
    vec3 iPos = r0 + r * (iTime + iStepSize * 0.5);
    float iHeight = length(iPos) - R_PLANET;
    float odStepRlh = exp(-iHeight / shRlh) * iStepSize;
    float odStepMie = exp(-iHeight / shMie) * iStepSize;
    iOdRlh += odStepRlh;
    iOdMie += odStepMie;
    float jStepSize = rsi(iPos, pSun, R_ATMOS).y / float(J_STEPS);
    float jTime = 0.0;
    float jOdRlh = 0.0;
    float jOdMie = 0.0;
    for (int j = 0; j < J_STEPS; j++) {
      vec3 jPos = iPos + pSun * (jTime + jStepSize * 0.5);
      float jHeight = length(jPos) - R_PLANET;
      jOdRlh += exp(-jHeight / shRlh) * jStepSize;
      jOdMie += exp(-jHeight / shMie) * jStepSize;
      jTime += jStepSize;
    }
    vec3 attn = exp(-(kRlh * (iOdRlh + jOdRlh) + kMieExt * (iOdMie + jOdMie)));
    totalRlh += odStepRlh * attn;
    totalMie += odStepMie * attn;
    iTime += iStepSize;
  }
  return iSun * (pRlh * kRlh * totalRlh + pMie * kMieScat * totalMie);
}
`;

Effect.ShadersStore.physSkyVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore.physSkyFragmentShader = `
precision highp float;
varying vec3 vDir;
uniform vec3 sunDir;
uniform vec3 kRlh;
uniform vec3 kMieScat;
uniform vec3 kMieExt;
uniform float shRlh;
uniform float shMie;
uniform float mieG;
uniform float iSun;
uniform float brightness;
uniform float coverage;
uniform float cloudHeight;
uniform float cloudDensity;
uniform vec3 cloudColor;
uniform vec3 sunColor;
uniform vec3 groundColor;
uniform float time;

#define R_PLANET ${R_PLANET.toFixed(1)}
#define R_ATMOS ${R_ATMOS.toFixed(1)}
#define I_STEPS ${IS_MOBILE ? 10 : 16}
#define J_STEPS ${IS_MOBILE ? 4 : 6}
${ATMOSPHERE_GLSL}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 eye = vec3(0.0, R_PLANET + 600.0, 0.0);
  vec3 dirUp = d;
  // Below the horizon: look into the ground haze instead of space.
  float below = clamp(-d.y * 8.0, 0.0, 1.0);
  dirUp.y = max(d.y, 0.0005);
  dirUp = normalize(dirUp);
  vec3 sky = atmosphere(dirUp, eye, sunDir) * brightness;

  // Sun disc with limb darkening, dimmed by the air it shines through.
  float cosA = dot(d, sunDir);
  float disc = smoothstep(0.99985, 0.99993, cosA);
  sky += sunColor * disc * 40.0;

  // Cloud deck: a flat layer at cloudHeight, projected onto the dome.
  if (d.y > 0.0 && coverage > 0.0) {
    float t = cloudHeight / d.y;
    vec2 p = d.xz * t / 2400.0 + vec2(time * 0.004, time * 0.0015);
    float n = fbm(p * 1.2) * 0.75 + fbm(p * 5.3 + 3.1) * 0.25;
    float c = smoothstep(1.0 - coverage, 1.0 - coverage + 0.28, n);
    // Thickness from a second sample shifted toward the sun: lit edges, dark bellies.
    float n2 = fbm((p + sunDir.xz * 0.035) * 1.2) * 0.75 + fbm((p + sunDir.xz * 0.035) * 5.3 + 3.1) * 0.25;
    float shade = clamp(1.0 - (n2 - n) * 6.0 * cloudDensity, 0.25, 1.15);
    float silver = pow(max(cosA, 0.0), 12.0) * 1.6;
    vec3 lit = cloudColor * (sunColor * (0.55 * shade + silver) + sky * 1.4 + 0.06);
    vec3 belly = cloudColor * (sky * 1.8 + sunColor * 0.08) * (0.55 + 0.25 * coverage);
    vec3 cloud = mix(belly, lit, clamp(shade - 0.25, 0.0, 1.0) * (1.0 - coverage * 0.45));
    // Distant clouds melt into the horizon haze.
    float fade = smoothstep(0.0, 0.18, d.y);
    sky = mix(sky, cloud, c * fade * 0.96);
  }

  vec3 haze = atmosphere(normalize(vec3(d.x, 0.002, d.z)), eye, sunDir) * brightness;
  vec3 col = mix(sky, mix(haze, groundColor * (0.4 + sunDir.y), 0.35), below);
  gl_FragColor = vec4(col, 1.0);
}`;

export type PhysicalSky = {
  mesh: Mesh;
  /** Average horizon colour (use for fog and clear colour so terrain fades into the sky). */
  horizon: Color3;
  /** Zenith colour (good for the hemispheric sky light). */
  zenith: Color3;
  /** Colour of sunlight at the ground, 0..1 per channel. */
  sunTint: Color3;
};

/**
 * Builds the sky dome. `lightDirection` is the direction light travels (from sun toward the ground),
 * matching the DirectionalLight convention used by the worlds.
 */
export function createPhysicalSky(scene: Scene, name: string, lightDirection: Vector3, params: SkyParams): PhysicalSky {
  const toSun = lightDirection.scale(-1).normalize();
  const mesh = MeshBuilder.CreateSphere(name, { diameter: 900, segments: 48, sideOrientation: Mesh.BACKSIDE }, scene);
  const mat = new ShaderMaterial(`${name}-mat`, scene, { vertex: "physSky", fragment: "physSky" }, {
    attributes: ["position"],
    uniforms: [
      "worldViewProjection", "sunDir", "kRlh", "kMieScat", "kMieExt", "shRlh", "shMie", "mieG", "iSun", "brightness",
      "coverage", "cloudHeight", "cloudDensity", "cloudColor", "sunColor", "groundColor", "time",
    ],
  });
  const sunTint = sunTransmittance(toSun, params);
  mat.setVector3("sunDir", toSun);
  mat.setVector3("kRlh", new Vector3(...params.rayleigh));
  mat.setVector3("kMieScat", new Vector3(...params.mieScatter));
  mat.setVector3("kMieExt", new Vector3(...params.mieExtinct));
  mat.setFloat("shRlh", params.rayleighHeight);
  mat.setFloat("shMie", params.mieHeight);
  mat.setFloat("mieG", params.mieG);
  mat.setFloat("iSun", params.sunIntensity);
  mat.setFloat("brightness", params.brightness);
  mat.setFloat("coverage", params.cloudCoverage);
  mat.setFloat("cloudHeight", params.cloudHeight);
  mat.setFloat("cloudDensity", params.cloudDensity);
  mat.setColor3("cloudColor", params.cloudColor);
  mat.setColor3("sunColor", sunTint.scale(1.6));
  mat.setColor3("groundColor", params.ground);
  mat.setFloat("time", 0);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.infiniteDistance = true;
  mesh.isPickable = false;
  mesh.renderingGroupId = 0;
  mesh.applyFog = false;
  let time = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    time += Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    mat.setFloat("time", time);
  });
  mesh.onDisposeObservable.add(() => scene.onBeforeRenderObservable.remove(observer));

  const { horizon, zenith } = skyColours(toSun, params);
  const mixed = horizon;
  return { mesh, horizon: mixed, zenith, sunTint };
}
