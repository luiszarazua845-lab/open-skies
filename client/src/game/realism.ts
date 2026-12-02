// Rendering helpers that push Open Skies toward a photographic look:
// physically based materials, real-time sun shadows, height-mapped terrain,
// natural rock shapes, procedural normal maps, a real Earth and filmic post-processing.
// Everything is generated at runtime from the bundled textures, so the app stays fully offline.
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Rendering/depthRendererSceneComponent";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe";
import "@babylonjs/core/Rendering/geometryBufferRendererSceneComponent";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import { DepthOfFieldEffectBlurLevel } from "@babylonjs/core/PostProcesses/depthOfFieldEffect";
import type { Scene } from "@babylonjs/core/scene";

/** Phones get lighter shadow maps and effects so frame rate stays smooth. */
export const IS_MOBILE =
  typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

function hash(x: number, y: number, seed: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

export function valueNoise(x: number, y: number, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

/** Fractal noise in roughly 0..1. */
export function fbm(x: number, y: number, octaves = 5, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ridged noise gives sharp, eroded-looking mountain crests. */
export function ridged(x: number, y: number, octaves = 5, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq, seed + i * 31) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

export type SurfaceOptions = {
  metallic?: number;
  roughness?: number;
  alpha?: number;
  emissive?: Color3;
  clearCoat?: number;
};

export function pbr(scene: Scene, name: string, albedo: Color3, options: SurfaceOptions = {}) {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = albedo;
  mat.metallic = options.metallic ?? 0;
  mat.roughness = options.roughness ?? 0.6;
  mat.emissiveColor = options.emissive ?? Color3.Black();
  mat.alpha = options.alpha ?? 1;
  // Engines, lamps and the sun can all light a scene at once.
  mat.maxSimultaneousLights = 8;
  if (options.clearCoat) {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = options.clearCoat;
    mat.clearCoat.roughness = 0.08;
  }
  return mat;
}

const normalMapCache = new Map<string, Promise<HTMLCanvasElement>>();

/** Derives a tangent-space normal map from a colour texture's luminance (Sobel filter). */
function buildNormalCanvas(url: string, strength: number) {
  const key = `${url}|${strength}`;
  const cached = normalMapCache.get(key);
  if (cached) return cached;
  const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const size = IS_MOBILE ? 512 : 1024;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0, size, size);
      const src = ctx.getImageData(0, 0, size, size).data;
      const height = new Float32Array(size * size);
      for (let i = 0; i < size * size; i += 1) {
        height[i] = (src[i * 4] * 0.299 + src[i * 4 + 1] * 0.587 + src[i * 4 + 2] * 0.114) / 255;
      }
      const out = ctx.createImageData(size, size);
      const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx =
            at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
          const dy =
            at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
          let nx = -dx * strength;
          let ny = -dy * strength;
          let nz = 1;
          const len = Math.hypot(nx, ny, nz);
          nx /= len;
          ny /= len;
          nz /= len;
          const o = (y * size + x) * 4;
          out.data[o] = (nx * 0.5 + 0.5) * 255;
          out.data[o + 1] = (ny * 0.5 + 0.5) * 255;
          out.data[o + 2] = (nz * 0.5 + 0.5) * 255;
          out.data[o + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
      resolve(canvas);
    };
    image.onerror = reject;
    image.src = url;
  });
  normalMapCache.set(key, promise);
  return promise;
}

function normalTexture(scene: Scene, url: string, strength: number, uScale: number, vScale: number) {
  const size = IS_MOBILE ? 512 : 1024;
  const texture = new DynamicTexture(`${url}-normal`, size, scene, true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = uScale;
  texture.vScale = vScale;
  void buildNormalCanvas(url, strength)
    .then((canvas) => {
      try {
        texture.getContext().drawImage(canvas, 0, 0, size, size);
        texture.update(false);
      } catch {
        // The world was torn down before the map finished; nothing to update.
      }
    })
    .catch(() => {
      // A missing normal map only loses fine surface relief.
    });
  return texture;
}

const nebulaCache = new WeakMap<Scene, DynamicTexture>();

/** The bundled nebula art, mirrored left-to-right so it wraps a sky dome without a visible seam. */
export function nebulaTexture(scene: Scene, url: string) {
  let tex = nebulaCache.get(scene);
  if (!tex) {
    tex = new DynamicTexture("nebula-seamless", { width: 2048, height: 512 }, scene, true);
    const image = new Image();
    image.onload = () => {
      try {
        const ctx = tex!.getContext() as unknown as CanvasRenderingContext2D;
        ctx.drawImage(image, 0, 0, 1024, 512);
        ctx.save();
        ctx.translate(2048, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(image, 0, 0, 1024, 512);
        ctx.restore();
        tex!.update(true);
      } catch {
        // Scene was disposed before the art loaded.
      }
    };
    image.src = url;
    keepTexture(tex);
    nebulaCache.set(scene, tex);
  }
  return tex;
}

/** Generated textures that must survive world rebuilds (materials are disposed with their textures). */
export function keepTexture<T extends { dispose(): void }>(texture: T): T {
  texture.dispose = () => undefined;
  return texture;
}

/**
 * Turns a greyscale height canvas (white = high) into a tangent-space normal map texture.
 * Used for hull panel lines, tile grids and similar hand-painted relief.
 */
export function normalMapFromCanvas(scene: Scene, name: string, source: HTMLCanvasElement, strength = 2) {
  const size = source.width;
  const sizeY = source.height;
  const ctx = source.getContext("2d", { willReadFrequently: true })!;
  const src = ctx.getImageData(0, 0, size, sizeY).data;
  const height = new Float32Array(size * sizeY);
  for (let i = 0; i < size * sizeY; i += 1) height[i] = src[i * 4] / 255;
  const at = (x: number, y: number) => height[((y + sizeY) % sizeY) * size + ((x + size) % size)];
  const texture = new DynamicTexture(name, { width: size, height: sizeY }, scene, true);
  const tctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const out = tctx.createImageData(size, sizeY);
  for (let y = 0; y < sizeY; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const dy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const nx = -dx * strength;
      const ny = -dy * strength;
      const len = Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      out.data[o] = (nx / len * 0.5 + 0.5) * 255;
      out.data[o + 1] = (ny / len * 0.5 + 0.5) * 255;
      out.data[o + 2] = (1 / len * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  tctx.putImageData(out, 0, 0);
  texture.update(false);
  return texture;
}

/** Rough, bumpy natural surface (soil, rock, regolith) with derived normal map. */
export function naturalSurface(scene: Scene, name: string, url: string, tint: Color3, repetitions: number, roughness = 0.92) {
  const mat = pbr(scene, name, tint, { roughness });
  const albedo = new Texture(url, scene, false, false);
  albedo.uScale = repetitions;
  albedo.vScale = repetitions;
  mat.albedoTexture = albedo;
  mat.bumpTexture = normalTexture(scene, url, 2.4, repetitions, repetitions);
  mat.bumpTexture.level = 1.1;
  // Babylon's ground UVs need the green channel flipped for correct lighting direction.
  mat.invertNormalMapY = true;
  mat.specularIntensity = 0.4;
  return mat;
}

/** Unlit material used for skies, sun discs and other light emitters. */
export function unlit(scene: Scene, name: string, color: Color3) {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.emissiveColor = color;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.fogEnabled = false;
  return mat;
}

/** Soft atmospheric rim, brightest at grazing angles like real limb scattering. */
export function atmosphereMaterial(scene: Scene, name: string, color: Color3, strength = 1) {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.Black();
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.alpha = 0.999;
  const fresnel = new FresnelParameters();
  fresnel.bias = 0.1;
  fresnel.power = 2.4;
  fresnel.leftColor = color.scale(strength);
  fresnel.rightColor = Color3.Black();
  mat.emissiveFresnelParameters = fresnel;
  return mat;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/**
 * Height-mapped ground. `heightAt` returns metres above zero; the playable area should
 * stay near zero because characters walk on the y=0 plane.
 */
export function createTerrain(
  scene: Scene,
  name: string,
  width: number,
  depth: number,
  subdivisions: number,
  heightAt: (x: number, z: number) => number,
  colorAt?: (x: number, z: number, height: number) => Color3,
) {
  const ground = MeshBuilder.CreateGround(name, { width, height: depth, subdivisions, updatable: true }, scene);
  const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] = heightAt(positions[i], positions[i + 2]);
  }
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, ground.getIndices()!, normals);
  ground.updateVerticesData(VertexBuffer.NormalKind, normals);

  // Vertex colour breaks up texture tiling the way real ground varies: broad patches of lighter and darker
  // soil, darker bare rock on steep faces, and cavities (local hollows) that collect shadow and dust.
  const colors: number[] = [];
  for (let i = 0, v = 0; i < positions.length; i += 3, v += 4) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const base = colorAt ? colorAt(x, z, y) : Color3.White();
    const patch = 0.78 + fbm(x * 0.022 + 31, z * 0.022 - 7, 4, 77) * 0.42;
    const fine = 0.92 + fbm(x * 0.16, z * 0.16, 3, 21) * 0.16;
    const ny = normals[i + 1];
    const steep = smoothstep(0.9, 0.55, ny);
    const rock = 1 - steep * 0.38;
    const hollow = Math.max(0, heightAt(x + 1.5, z) + heightAt(x - 1.5, z) + heightAt(x, z + 1.5) + heightAt(x, z - 1.5) - 4 * y);
    const cavity = 1 - Math.min(0.3, hollow * 0.12);
    const k = patch * fine * rock * cavity;
    // Steep rock is slightly cooler in tone than the soil around it.
    colors[v] = base.r * k * (1 - steep * 0.06);
    colors[v + 1] = base.g * k;
    colors[v + 2] = base.b * k * (1 + steep * 0.04);
    colors[v + 3] = 1;
  }
  ground.setVerticesData(VertexBuffer.ColorKind, colors);
  ground.refreshBoundingInfo();
  ground.receiveShadows = true;
  return ground;
}

/** Irregular weathered boulder instead of a perfect polyhedron. */
export function createRock(scene: Scene, name: string, size: number, seed: number) {
  const rock = MeshBuilder.CreateIcoSphere(name, { radius: size, subdivisions: IS_MOBILE ? 2 : 3, updatable: true }, scene);
  const positions = rock.getVerticesData(VertexBuffer.PositionKind)!;
  const stretch = new Vector3(1 + hash(seed, 1, 3) * 0.6, 0.55 + hash(seed, 2, 3) * 0.35, 1 + hash(seed, 3, 3) * 0.5);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const n = fbm(x / size * 1.3 + seed, z / size * 1.3 + y / size * 0.7, 4, seed);
    // Flat-ish facets from a quantised term make it read as fractured stone.
    const facet = Math.round(n * 5) / 5;
    const scale = 0.72 + n * 0.45 + facet * 0.12;
    positions[i] = x * scale * stretch.x;
    positions[i + 1] = y * scale * stretch.y;
    positions[i + 2] = z * scale * stretch.z;
  }
  rock.updateVerticesData(VertexBuffer.PositionKind, positions);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, rock.getIndices()!, normals);
  rock.updateVerticesData(VertexBuffer.NormalKind, normals);
  rock.refreshBoundingInfo();
  return rock;
}

Effect.ShadersStore.skyDomeVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.skyDomeFragmentShader = `
precision highp float;
varying vec3 vDir;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 ground;
void main() {
  float h = normalize(vDir).y;
  vec3 c = h >= 0.0 ? mix(horizon, zenith, pow(h, 0.45)) : mix(horizon, ground, min(1.0, -h * 6.0));
  gl_FragColor = vec4(c, 1.0);
}`;

/** Gradient sky dome with horizon haze (custom shader: plain colours, unaffected by lights or fog). */
export function createSkyDome(scene: Scene, name: string, zenith: Color3, horizon: Color3, ground: Color3, diameter = 400) {
  const sky = MeshBuilder.CreateSphere(name, { diameter, segments: 32, sideOrientation: 1 }, scene);
  const mat = new ShaderMaterial(`${name}-mat`, scene, { vertex: "skyDome", fragment: "skyDome" }, {
    attributes: ["position"],
    uniforms: ["worldViewProjection", "zenith", "horizon", "ground"],
  });
  mat.setColor3("zenith", zenith);
  mat.setColor3("horizon", horizon);
  mat.setColor3("ground", ground);
  mat.backFaceCulling = false;
  sky.material = mat;
  sky.infiniteDistance = true;
  sky.isPickable = false;
  return sky;
}

/** Procedural photographic-style Earth: oceans, continents, deserts, ice caps. */
export function earthTextures(scene: Scene) {
  const w = IS_MOBILE ? 512 : 1024;
  const h = w / 2;
  const surface = new DynamicTexture("earth-surface", { width: w, height: h }, scene, true);
  const clouds = new DynamicTexture("earth-clouds", { width: w, height: h }, scene, true);
  const sctx = surface.getContext() as unknown as CanvasRenderingContext2D;
  const cctx = clouds.getContext() as unknown as CanvasRenderingContext2D;
  const sImg = sctx.createImageData(w, h);
  const cImg = cctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    const lat = (y / h - 0.5) * Math.PI;
    for (let x = 0; x < w; x += 1) {
      const lon = (x / w) * Math.PI * 2;
      // Sample noise on the sphere to avoid a seam.
      const px = Math.cos(lat) * Math.cos(lon);
      const py = Math.sin(lat);
      const pz = Math.cos(lat) * Math.sin(lon);
      const continent = fbm(px * 1.6 + 7, pz * 1.6 + py * 1.2 + 3, 6, 11);
      const detail = fbm(px * 6 + 2, pz * 6 + py * 5, 4, 5);
      const land = continent + (detail - 0.5) * 0.12 > 0.52;
      const latAbs = Math.abs(py);
      const o = (y * w + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      if (latAbs > 0.9 - detail * 0.08) {
        r = 235; g = 240; b = 245;
      } else if (land) {
        const dry = smoothstep(0.1, 0.4, 1 - Math.abs(latAbs - 0.42) * 3) * fbm(px * 3, pz * 3 + 9, 3, 2);
        const green = [52 + detail * 40, 86 + detail * 40, 38 + detail * 20];
        const desert = [176 + detail * 40, 148 + detail * 30, 102 + detail * 20];
        const t = Math.min(1, dry * 1.8);
        r = green[0] * (1 - t) + desert[0] * t;
        g = green[1] * (1 - t) + desert[1] * t;
        b = green[2] * (1 - t) + desert[2] * t;
      } else {
        const depth = smoothstep(0.52, 0.3, continent);
        r = 8 + (1 - depth) * 20;
        g = 34 + (1 - depth) * 50;
        b = 82 + (1 - depth) * 60;
      }
      sImg.data[o] = r;
      sImg.data[o + 1] = g;
      sImg.data[o + 2] = b;
      sImg.data[o + 3] = 255;
      const cloud = smoothstep(0.5, 0.75, fbm(px * 3 + 40, pz * 3 + py * 4, 6, 23));
      cImg.data[o] = 255;
      cImg.data[o + 1] = 255;
      cImg.data[o + 2] = 255;
      cImg.data[o + 3] = cloud * 235;
    }
  }
  sctx.putImageData(sImg, 0, 0);
  cctx.putImageData(cImg, 0, 0);
  surface.update(false);
  clouds.update(false);
  clouds.hasAlpha = true;
  return { surface, clouds };
}

// ---------------------------------------------------------------------------
// Lighting + post-processing
// ---------------------------------------------------------------------------

export type RenderRig = {
  sun: DirectionalLight;
  shadows: ShadowGenerator;
  pipeline: DefaultRenderingPipeline;
  probe: ReflectionProbe;
  /** Re-capture environment reflections from the given sky meshes. */
  captureEnvironment(meshes: Mesh[], intensity: number): void;
  /** Register every mesh under a node as a shadow caster/receiver. */
  registerShadows(meshes: Mesh[]): void;
  /** Shallow depth of field focused at `distance` scene units, or null to switch it off. */
  setFocus(distance: number | null): void;
};

export function createRenderRig(scene: Scene, camera: Camera): RenderRig {
  const sun = new DirectionalLight("sun", new Vector3(-0.45, -0.75, 0.5), scene);
  sun.position = new Vector3(25, 45, -30);
  sun.intensity = 3;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 140;
  sun.autoUpdateExtends = false;
  sun.shadowFrustumSize = 60;

  const shadows = new ShadowGenerator(IS_MOBILE ? 1024 : 2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = IS_MOBILE ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_HIGH;
  shadows.bias = 0.0008;
  shadows.normalBias = 0.02;
  shadows.darkness = 0.15;

  const probe = new ReflectionProbe("sky-probe", IS_MOBILE ? 128 : 256, scene, true, true);
  // Re-capture periodically: the sky textures stream in after a world is built.
  probe.refreshRate = 90;
  probe.position = new Vector3(0, 2, 0);
  scene.environmentTexture = probe.cubeTexture;

  // Ambient occlusion darkens creases and contact points (feet, landing pads, rocks on soil) like real
  // bounce light does. Desktop only: it costs a second geometry pass. Add ?ao=0 to the URL to compare.
  const wantAO = !IS_MOBILE && new URLSearchParams(window.location.search).get("ao") !== "0";
  if (wantAO) {
    try {
      const ssao = new SSAO2RenderingPipeline("ao", scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera], true);
      ssao.radius = 1.6;
      ssao.totalStrength = 1.1;
      ssao.base = 0.1;
      ssao.samples = 16;
      ssao.maxZ = 120;
      ssao.minZAspect = 0.4;
      ssao.expensiveBlur = true;
    } catch {
      // Without WebGL2 support for the geometry buffer the scene simply renders without AO.
    }
  }

  const pipeline = new DefaultRenderingPipeline("filmic", true, scene, [camera]);
  pipeline.samples = IS_MOBILE ? 1 : 4;
  pipeline.fxaaEnabled = true;
  pipeline.imageProcessingEnabled = true;
  pipeline.imageProcessing.toneMappingEnabled = true;
  pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  pipeline.imageProcessing.exposure = 1.3;
  pipeline.imageProcessing.contrast = 1.12;
  pipeline.imageProcessing.vignetteEnabled = true;
  pipeline.imageProcessing.vignetteWeight = 1.6;
  pipeline.imageProcessing.vignetteColor = new Color4(0, 0, 0, 0);
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = 0.85;
  pipeline.bloomWeight = 0.38;
  pipeline.bloomKernel = IS_MOBILE ? 32 : 64;
  pipeline.bloomScale = 0.5;
  pipeline.grainEnabled = !IS_MOBILE;
  pipeline.grain.intensity = 6;
  pipeline.grain.animated = true;
  pipeline.chromaticAberrationEnabled = !IS_MOBILE;
  pipeline.chromaticAberration.aberrationAmount = 5;
  pipeline.chromaticAberration.radialIntensity = 0.6;
  pipeline.sharpenEnabled = true;
  pipeline.sharpen.edgeAmount = 0.25;
  pipeline.depthOfFieldBlurLevel = DepthOfFieldEffectBlurLevel.Low;
  pipeline.depthOfFieldEnabled = false;

  return {
    sun,
    shadows,
    pipeline,
    probe,
    captureEnvironment(meshes, intensity) {
      const list = probe.renderList!;
      list.length = 0;
      list.push(...meshes);
      probe.cubeTexture.resetRefreshCounter();
      scene.executeWhenReady(() => probe.cubeTexture.resetRefreshCounter());
      scene.environmentIntensity = intensity;
    },
    setFocus(distance) {
      if (IS_MOBILE) return;
      if (distance === null) {
        if (pipeline.depthOfFieldEnabled) pipeline.depthOfFieldEnabled = false;
        return;
      }
      if (!pipeline.depthOfFieldEnabled) pipeline.depthOfFieldEnabled = true;
      // Babylon's lens model works in millimetres; a 85 mm lens at f/4 gives a cinematic background blur.
      pipeline.depthOfField.focalLength = 85;
      pipeline.depthOfField.fStop = 4;
      pipeline.depthOfField.focusDistance = distance * 1000;
    },
    registerShadows(meshes) {
      const map = shadows.getShadowMap()!;
      map.renderList = (map.renderList ?? []).filter((mesh) => !mesh.isDisposed());
      for (const mesh of meshes) {
        mesh.receiveShadows = true;
        const meta = mesh.metadata as { noShadow?: boolean } | null;
        if (!meta?.noShadow) shadows.addShadowCaster(mesh, false);
      }
    },
  };
}

/** Mark a mesh as not casting shadows (skies, glows, decals, huge ground planes). */
export function noShadow<T extends Mesh>(mesh: T) {
  mesh.metadata = { ...(mesh.metadata ?? {}), noShadow: true };
  return mesh;
}
