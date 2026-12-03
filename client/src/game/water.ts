// Animated liquid surfaces: reflective ocean with sun glints, and glowing lava.
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { noShadow } from "./realism";

const COMMON_VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vPos;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vPos = w.xyz;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore.oceanVertexShader = COMMON_VERTEX;
Effect.ShadersStore.oceanFragmentShader = `
precision highp float;
varying vec3 vPos;
uniform vec3 cameraPosition;
uniform float time;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 fogColor;
uniform float fogDensity;
uniform float opacity;
uniform float choppy;

vec2 wave(vec2 p, vec2 dir, float k, float speed, float amp, float t) {
  float ph = dot(dir, p) * k + t * speed;
  return dir * (amp * k * cos(ph));
}

void main() {
  vec3 toCam = cameraPosition - vPos;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  // Fade fine detail with distance so the horizon does not shimmer.
  float lod = 1.0 / (1.0 + dist * 0.035);
  vec2 p = vPos.xz;
  vec2 d = vec2(0.0);
  // Far away, waves smaller than a pixel would alias into stripes; the sea there reads as a calm sheen.
  float far = 1.0 / (1.0 + dist * 0.012);
  d += wave(p, normalize(vec2(1.0, 0.35)), 0.22, 0.8, 0.32 * choppy * far, time);
  d += wave(p, normalize(vec2(-0.6, 1.0)), 0.37, 1.1, 0.2 * choppy * far, time);
  d += wave(p, normalize(vec2(0.4, -0.9)), 0.61, 1.5, 0.12 * choppy * far, time);
  d += wave(p, normalize(vec2(-1.0, -0.2)), 0.93, 1.9, 0.07 * choppy * lod, time);
  d += wave(p, normalize(vec2(0.8, 0.7)), 1.7, 2.6, 0.045 * choppy * lod, time);
  d += wave(p, normalize(vec2(-0.3, 0.95)), 2.9, 3.3, 0.03 * choppy * lod, time);
  vec3 N = normalize(vec3(-d.x, 1.0, -d.y));

  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  float up = clamp(R.y, 0.0, 1.0);
  vec3 sky = mix(skyHorizon, skyZenith, pow(up, 0.55));
  float sunDot = max(dot(R, sunDir), 0.0);
  vec3 glint = sunColor * (pow(sunDot, 900.0) * 28.0 + pow(sunDot, 70.0) * 0.55);
  vec3 body = mix(deepColor, shallowColor, 0.12 + 0.5 * pow(1.0 - ndv, 2.0));
  // Wave crests catch a little light from within the water.
  body += shallowColor * 0.25 * smoothstep(0.35, 0.8, length(d));
  vec3 col = mix(body, sky, clamp(fres, 0.0, 1.0)) + glint;
  float f = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
  col = mix(col, fogColor, f);
  gl_FragColor = vec4(col, opacity);
}`;

Effect.ShadersStore.lavaVertexShader = COMMON_VERTEX;
Effect.ShadersStore.lavaFragmentShader = `
precision highp float;
varying vec3 vPos;
uniform vec3 cameraPosition;
uniform float time;
uniform vec3 fogColor;
uniform float fogDensity;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; }
  return s;
}

void main() {
  vec2 p = vPos.xz * 0.11;
  float t = time * 0.035;
  vec2 warp = vec2(fbm(p + vec2(t, 0.0)), fbm(p + vec2(5.2, 1.3 - t)));
  float n = fbm(p * 1.4 + warp * 2.2 + vec2(t * 0.6, -t * 0.4));
  float crust = smoothstep(0.46, 0.62, n);
  float hot = smoothstep(0.28, 0.0, abs(n - 0.42));
  vec3 lava = mix(vec3(1.7, 0.28, 0.04), vec3(3.0, 1.35, 0.3), hot + 0.25 * fbm(p * 4.0 - t));
  vec3 rock = vec3(0.025, 0.018, 0.016) + vec3(0.04, 0.012, 0.0) * fbm(p * 3.0);
  vec3 col = mix(lava, rock, crust);
  float dist = length(cameraPosition - vPos);
  float f = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
  col = mix(col, fogColor, f);
  gl_FragColor = vec4(col, 1.0);
}`;

export type OceanOptions = {
  size: number;
  level: number;
  deep: Color3;
  shallow: Color3;
  skyHorizon: Color3;
  skyZenith: Color3;
  sunDirection: Vector3;
  sunColor: Color3;
  fogColor: Color3;
  fogDensity: number;
  opacity?: number;
  choppy?: number;
};

function bindUpdates(scene: Scene, mesh: Mesh, mat: ShaderMaterial) {
  let time = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    time += Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    mat.setFloat("time", time);
    const cam = scene.activeCamera;
    if (cam) mat.setVector3("cameraPosition", cam.globalPosition);
  });
  mesh.onDisposeObservable.add(() => scene.onBeforeRenderObservable.remove(observer));
}

export function createOcean(scene: Scene, options: OceanOptions) {
  const mesh = MeshBuilder.CreateGround("ocean", { width: options.size, height: options.size, subdivisions: 1 }, scene);
  mesh.position.y = options.level;
  const mat = new ShaderMaterial("ocean-mat", scene, { vertex: "ocean", fragment: "ocean" }, {
    attributes: ["position"],
    uniforms: [
      "world", "worldViewProjection", "cameraPosition", "time", "sunDir", "sunColor", "deepColor", "shallowColor",
      "skyHorizon", "skyZenith", "fogColor", "fogDensity", "opacity", "choppy",
    ],
    needAlphaBlending: true,
  });
  mat.setVector3("sunDir", options.sunDirection.normalizeToNew());
  mat.setColor3("sunColor", options.sunColor);
  mat.setColor3("deepColor", options.deep);
  mat.setColor3("shallowColor", options.shallow);
  mat.setColor3("skyHorizon", options.skyHorizon);
  mat.setColor3("skyZenith", options.skyZenith);
  mat.setColor3("fogColor", options.fogColor);
  mat.setFloat("fogDensity", options.fogDensity);
  mat.setFloat("opacity", options.opacity ?? 0.9);
  mat.setFloat("choppy", options.choppy ?? 1);
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.isPickable = false;
  noShadow(mesh);
  bindUpdates(scene, mesh, mat);
  return mesh;
}

export function createLava(scene: Scene, size: number, level: number, fogColor: Color3, fogDensity: number) {
  const mesh = MeshBuilder.CreateGround("lava", { width: size, height: size, subdivisions: 1 }, scene);
  mesh.position.y = level;
  const mat = new ShaderMaterial("lava-mat", scene, { vertex: "lava", fragment: "lava" }, {
    attributes: ["position"],
    uniforms: ["world", "worldViewProjection", "cameraPosition", "time", "fogColor", "fogDensity"],
  });
  mat.setColor3("fogColor", fogColor);
  mat.setFloat("fogDensity", fogDensity);
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.isPickable = false;
  noShadow(mesh);
  bindUpdates(scene, mesh, mat);
  return mesh;
}
