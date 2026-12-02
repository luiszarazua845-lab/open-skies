// Planets seen from space: a real day side and night side with a soft terminator, city lights that only
// show in darkness, sun glint on open water, cloud shadows, and an atmosphere that glows on the sunlit limb.
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

const VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUV;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vPos = w.xyz;
  vNormal = normalize(mat3(world) * normal);
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore.planetSurfaceVertexShader = VERTEX;
Effect.ShadersStore.planetSurfaceFragmentShader = `
precision highp float;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUV;
uniform sampler2D albedoSampler;
uniform sampler2D emissiveSampler;
uniform sampler2D cloudSampler;
uniform vec3 cameraPosition;
uniform vec3 lightPos;
uniform vec3 lightDir;
uniform float lightIsPoint;
uniform vec3 sunColor;
uniform float hasEmissive;
/** 1 = emission is city lights (night only), 0 = lava/crystals (always, stronger at night). */
uniform float emissiveNightOnly;
uniform float emissiveStrength;
uniform float hasClouds;
uniform vec2 cloudOffset;
uniform float hasWater;
uniform vec3 atmoColor;
uniform float atmoStrength;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = lightIsPoint > 0.5 ? normalize(lightPos - vPos) : normalize(-lightDir);
  vec3 V = normalize(cameraPosition - vPos);
  float ndl = dot(N, L);
  vec3 albedo = texture2D(albedoSampler, vUV).rgb;

  // Soft terminator: a thin twilight band where the air still scatters a little light.
  float day = smoothstep(-0.08, 0.22, ndl);
  float diffuse = max(ndl, 0.0);
  vec3 col = albedo * sunColor * (diffuse * 1.15 + 0.012) + albedo * atmoColor * 0.06 * smoothstep(-0.25, 0.05, ndl) * atmoStrength;

  // Sun glint on open water (water pixels are the blue-dominant ones).
  if (hasWater > 0.5) {
    float water = smoothstep(0.05, 0.18, albedo.b - max(albedo.r, albedo.g) * 0.9);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 160.0) * 3.2 + pow(max(dot(N, H), 0.0), 18.0) * 0.08;
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    col += sunColor * water * spec * day * (0.6 + fres);
  }

  // Clouds, with their shadows cast onto the ground below.
  float cloud = 0.0;
  if (hasClouds > 0.5) {
    cloud = texture2D(cloudSampler, vUV + cloudOffset).a;
    float shadow = texture2D(cloudSampler, vUV + cloudOffset + vec2(0.004, 0.002)).a;
    col *= 1.0 - shadow * 0.45 * day;
    vec3 cloudLit = sunColor * (diffuse * 1.05 + 0.015) + atmoColor * 0.05 * day;
    col = mix(col, cloudLit, cloud);
  }

  if (hasEmissive > 0.5) {
    vec3 glow = texture2D(emissiveSampler, vUV).rgb * emissiveStrength;
    float night = 1.0 - smoothstep(-0.18, 0.06, ndl);
    float visible = emissiveNightOnly > 0.5 ? night : (0.35 + 0.65 * night);
    col += glow * visible * (1.0 - cloud * 0.75);
  }

  // Thin blue (or tinted) scattering at the sunlit limb.
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += atmoColor * rim * atmoStrength * smoothstep(-0.15, 0.4, ndl) * 1.4;
  gl_FragColor = vec4(col, 1.0);
}`;

Effect.ShadersStore.planetHaloVertexShader = VERTEX;
Effect.ShadersStore.planetHaloFragmentShader = `
precision highp float;
varying vec3 vPos;
varying vec3 vNormal;
uniform vec3 cameraPosition;
uniform vec3 lightPos;
uniform vec3 lightDir;
uniform float lightIsPoint;
uniform vec3 atmoColor;
uniform float atmoStrength;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = lightIsPoint > 0.5 ? normalize(lightPos - vPos) : normalize(-lightDir);
  vec3 V = normalize(cameraPosition - vPos);
  float ndl = dot(N, L);
  float facing = max(dot(N, V), 0.0);
  // The halo shell is seen edge-on: thickest just outside the surface, fading to space.
  float limb = pow(1.0 - facing, 2.2) * smoothstep(0.0, 0.35, facing);
  float lit = smoothstep(-0.35, 0.35, ndl);
  // Forward scattering: the air lights up brightly when the sun is behind the planet.
  float forward = pow(max(dot(-V, L), 0.0), 6.0) * 2.0;
  vec3 col = atmoColor * limb * atmoStrength * (lit + forward * smoothstep(-0.6, 0.0, ndl));
  gl_FragColor = vec4(col, 1.0);
}`;

export type PlanetLight = { kind: "point"; position: Vector3 } | { kind: "directional"; direction: Vector3 };

function bindCommon(scene: Scene, mesh: Mesh, mat: ShaderMaterial, light: PlanetLight) {
  if (light.kind === "point") {
    mat.setFloat("lightIsPoint", 1);
    mat.setVector3("lightPos", light.position);
    mat.setVector3("lightDir", new Vector3(0, -1, 0));
  } else {
    mat.setFloat("lightIsPoint", 0);
    mat.setVector3("lightPos", Vector3.Zero());
    mat.setVector3("lightDir", light.direction.normalizeToNew());
  }
  const observer = scene.onBeforeRenderObservable.add(() => {
    const cam = scene.activeCamera;
    if (cam) mat.setVector3("cameraPosition", cam.globalPosition);
  });
  mesh.onDisposeObservable.add(() => scene.onBeforeRenderObservable.remove(observer));
}

export type PlanetSurfaceOptions = {
  albedo: Texture;
  emissive: Texture | null;
  clouds: Texture | null;
  emissiveNightOnly: boolean;
  emissiveStrength: number;
  water: boolean;
  atmosphere: Color3;
  atmosphereStrength: number;
  sunColor?: Color3;
  light: PlanetLight;
};

export type PlanetSurface = { material: ShaderMaterial; setCloudOffset(u: number): void };

export function planetSurfaceMaterial(scene: Scene, mesh: Mesh, name: string, o: PlanetSurfaceOptions): PlanetSurface {
  const mat = new ShaderMaterial(name, scene, { vertex: "planetSurface", fragment: "planetSurface" }, {
    attributes: ["position", "normal", "uv"],
    uniforms: [
      "world", "worldViewProjection", "cameraPosition", "lightPos", "lightDir", "lightIsPoint", "sunColor", "hasEmissive",
      "emissiveNightOnly", "emissiveStrength", "hasClouds", "cloudOffset", "hasWater", "atmoColor", "atmoStrength",
    ],
    samplers: ["albedoSampler", "emissiveSampler", "cloudSampler"],
  });
  mat.setTexture("albedoSampler", o.albedo);
  // Unused samplers still need a bound texture; the albedo is always available.
  mat.setTexture("emissiveSampler", o.emissive ?? o.albedo);
  if (o.clouds) {
    // Clouds drift by offsetting U, so the texture must wrap around the planet instead of clamping.
    o.clouds.wrapU = 1;
  }
  mat.setTexture("cloudSampler", o.clouds ?? o.albedo);
  mat.setFloat("hasEmissive", o.emissive ? 1 : 0);
  mat.setFloat("emissiveNightOnly", o.emissiveNightOnly ? 1 : 0);
  mat.setFloat("emissiveStrength", o.emissiveStrength);
  mat.setFloat("hasClouds", o.clouds ? 1 : 0);
  mat.setVector2("cloudOffset", Vector2.Zero());
  mat.setFloat("hasWater", o.water ? 1 : 0);
  mat.setColor3("atmoColor", o.atmosphere);
  mat.setFloat("atmoStrength", o.atmosphereStrength);
  mat.setColor3("sunColor", o.sunColor ?? new Color3(1.6, 1.55, 1.45));
  bindCommon(scene, mesh, mat, o.light);
  mesh.material = mat;
  return {
    material: mat,
    setCloudOffset(u: number) {
      mat.setVector2("cloudOffset", new Vector2(u, 0));
    },
  };
}

/** Additive atmosphere shell, a few percent larger than the planet. */
export function planetHaloMaterial(scene: Scene, mesh: Mesh, name: string, color: Color3, strength: number, light: PlanetLight) {
  const mat = new ShaderMaterial(name, scene, { vertex: "planetHalo", fragment: "planetHalo" }, {
    attributes: ["position", "normal", "uv"],
    uniforms: ["world", "worldViewProjection", "cameraPosition", "lightPos", "lightDir", "lightIsPoint", "atmoColor", "atmoStrength"],
    needAlphaBlending: true,
  });
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = true;
  mat.setColor3("atmoColor", color);
  mat.setFloat("atmoStrength", strength);
  bindCommon(scene, mesh, mat, light);
  mesh.material = mat;
  return mat;
}
