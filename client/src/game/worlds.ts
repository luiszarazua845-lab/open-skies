// Surface environments for each world: terrain, sky, lighting, liquids, civilizations and ambient effects.
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { assets } from "./assets";
import { buildLumenCity, buildVorthakFortress, type LumenCity, type Obstacle, type VorthakFortress } from "./civ";
import { createEmbers, createSmoke } from "./fx";
import type { Destination } from "./gameData";
import { planetMaps } from "./planets";
import { planetSurfaceMaterial } from "./planetShader";
import {
  IS_MOBILE, createRock, createSkyDome, createTerrain, fbm, keepTexture, naturalSurface, nebulaTexture, noShadow, normalMapFromCanvas, pbr, ridged, smoothstep, unlit,
  type RenderRig,
} from "./realism";
import { getRig, createShip } from "./ship";
import { createLava, createOcean } from "./water";
import { createFlock, createHerd, createSeaLife, plantForest, scatterGrass } from "./life";
import { SKY_PRESETS, createPhysicalSky, type PhysicalSky, type SkyParams } from "./sky";

export type LightPreset = {
  sun: number;
  ambient: number;
  ambientColor: string;
  env: number;
  sunColor?: string;
  sunDirection?: Vector3;
};

export type WorldCtx = {
  scene: Scene;
  root: TransformNode;
  rig: RenderRig;
  setLighting(preset: LightPreset): void;
};

export type SurfaceWorld = {
  padCenter: Vector3;
  /** Heading of a landed ship (radians about Y). */
  shipYaw: number;
  spawn: Vector3;
  /** Three places for the mission to put collectibles, braces or beacons. */
  missionSpots: Vector3[];
  obstacles: Obstacle[];
  skyMeshes: Mesh[];
  dustColor: Color3;
  airless: boolean;
  /** Colour of the flash that hides the cut from orbit to ground. */
  flashColor: string;
  sunDirection: Vector3;
  /** Where the claim flag is planted. */
  flagPoint: Vector3;
  city?: LumenCity;
  fortress?: VorthakFortress;
  /** Gameplay camera tilt from vertical (higher = flatter, shows more skyline). */
  cameraBeta: number;
  /** Living things the explorer can scan (survey missions). */
  survey?: Array<{ name: string; position(): Vector3 }>;
  /** Strobing lightning etc. */
  update(dt: number, t: number, player: Vector3 | null): void;
};

const WHITE = new Color3(0.91, 0.96, 0.96);

/** Gradient-free star sky built from the bundled nebula art. */
function starSky(ctx: WorldCtx, brightness: number, tint = Color3.White()) {
  const sky = MeshBuilder.CreateSphere("star-sky", { diameter: 520, segments: 32, sideOrientation: Mesh.BACKSIDE }, ctx.scene);
  const mat = unlit(ctx.scene, "star-sky-mat", Color3.Black());
  mat.emissiveTexture = nebulaTexture(ctx.scene, assets.nebula);
  mat.emissiveTexture.level = brightness;
  mat.emissiveColor = tint.scale(0.0);
  sky.material = mat;
  sky.infiniteDistance = true;
  sky.parent = ctx.root;
  noShadow(sky);
  return sky;
}

const cloudTextureCache = new WeakMap<Scene, DynamicTexture>();
function cloudTexture(scene: Scene) {
  let tex = cloudTextureCache.get(scene);
  if (!tex) {
    tex = new DynamicTexture("cloud-sprite", 256, scene, true);
    const ctx = tex.getContext();
    for (let i = 0; i < 22; i += 1) {
      const a = i * 2.7;
      const cx = 128 + Math.cos(a) * (28 + (i % 5) * 9);
      const cy = 128 + Math.sin(a * 1.3) * 22;
      const r = 36 + (i % 4) * 8;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, "rgba(255,255,255,0.5)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    tex.hasAlpha = true;
    tex.update(true);
    keepTexture(tex);
    cloudTextureCache.set(scene, tex);
  }
  return tex;
}

/** Flat cloud sprites hanging in the sky, tinted per world (unlit so the tint is the real colour). */
function addClouds(ctx: WorldCtx, count: number, tint: Color3, altitude: number, spread: number) {
  const mat = pbr(ctx.scene, "cloud-mat", tint, { roughness: 1 });
  mat.unlit = true;
  mat.albedoTexture = cloudTexture(ctx.scene);
  mat.useAlphaFromAlbedoTexture = true;
  mat.transparencyMode = 2;
  mat.alpha = 0.75;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.399 + 1;
    const r = 60 + ((i * 37) % spread);
    const plane = MeshBuilder.CreatePlane("cloud", { width: 60 + (i % 4) * 20, height: 26 + (i % 3) * 10 }, ctx.scene);
    plane.parent = ctx.root;
    plane.position.set(Math.cos(a) * r, altitude + (i % 5) * 6, Math.sin(a) * r + 20);
    plane.rotation.x = Math.PI / 2 - 0.12;
    plane.material = mat;
    noShadow(plane);
  }
}

function sunDisc(ctx: WorldCtx, direction: Vector3, color: Color3, radius: number) {
  const disc = MeshBuilder.CreateDisc("sun-disc", { radius, tessellation: 32 }, ctx.scene);
  disc.position = direction.normalizeToNew().scale(-200);
  disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  disc.infiniteDistance = true;
  disc.material = unlit(ctx.scene, "sun-disc-mat", color);
  disc.parent = ctx.root;
  noShadow(disc);
  return disc;
}

/** A neighbouring planet hanging in the sky of an airless moon. */
function skyPlanet(ctx: WorldCtx, id: Destination["id"], direction: Vector3, diameter: number, sunDirection: Vector3) {
  const maps = planetMaps(ctx.scene, id, "low");
  const planet = MeshBuilder.CreateSphere("sky-planet", { diameter, segments: 64 }, ctx.scene);
  planet.parent = ctx.root;
  planet.position = direction.normalizeToNew().scale(260);
  planet.infiniteDistance = true;
  planet.rotation.y = 1.4;
  // Lit by the same sun as the moon's surface, so it shows a real crescent/gibbous phase.
  planetSurfaceMaterial(ctx.scene, planet, "sky-planet-mat", {
    albedo: maps.albedo,
    emissive: maps.emissive,
    clouds: maps.clouds,
    emissiveNightOnly: true,
    emissiveStrength: 1.4,
    water: true,
    atmosphere: new Color3(0.35, 0.6, 1.25),
    atmosphereStrength: 0.8,
    sunColor: new Color3(2.2, 2.1, 1.95),
    light: { kind: "directional", direction: sunDirection },
  });
  noShadow(planet);
  return planet;
}

function hexOf(c: Color3) {
  const m = Math.max(c.r, c.g, c.b, 1e-6);
  return new Color3(c.r / m, c.g / m, c.b / m).toHexString();
}

/**
 * Physically based sky for worlds with air. Fog, clear colour, sunlight colour and sky light are all
 * taken from the simulated atmosphere so that distant terrain dissolves into the real horizon colour.
 */
function physicalSky(
  ctx: WorldCtx,
  name: string,
  sunDirection: Vector3,
  preset: SkyParams,
  light: { sun: number; ambient: number; env: number; fogDensity: number },
): PhysicalSky {
  const sky = createPhysicalSky(ctx.scene, name, sunDirection, preset);
  sky.mesh.parent = ctx.root;
  noShadow(sky.mesh);
  fog(ctx, sky.horizon, light.fogDensity);
  const transmitted = Math.max(sky.sunTint.r, sky.sunTint.g, sky.sunTint.b);
  ctx.setLighting({
    sun: light.sun * (0.45 + 0.55 * transmitted) * (1 - preset.cloudCoverage * 0.35),
    ambient: light.ambient,
    ambientColor: hexOf(Color3.Lerp(sky.zenith, sky.horizon, 0.35)),
    env: light.env,
    sunColor: hexOf(sky.sunTint),
    sunDirection,
  });
  return sky;
}

function fog(ctx: WorldCtx, color: Color3, density: number) {
  ctx.scene.fogMode = Scene.FOGMODE_EXP2;
  ctx.scene.fogDensity = density;
  ctx.scene.fogColor = color;
  ctx.scene.clearColor = Color4.FromColor3(color, 1);
}

function craterField(seed: number, count: number, minR: number, maxR: number, minDist: number) {
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const list: Array<[number, number, number]> = [];
  for (let i = 0; i < count; i += 1) {
    const a = rand() * Math.PI * 2;
    const r = minDist + rand() * 52;
    list.push([Math.cos(a) * r, Math.sin(a) * r, minR + rand() * rand() * (maxR - minR)]);
  }
  return (x: number, z: number) => {
    let h = 0;
    for (const [cx, cz, cr] of list) {
      const d = Math.hypot(x - cx, z - cz) / cr;
      if (d < 1.4) {
        h -= (1 - Math.min(1, d * d)) * cr * 0.28 * (d < 1 ? 1 : 0);
        h += Math.exp(-((d - 1) ** 2) / 0.018) * cr * 0.09;
      }
    }
    return h;
  };
}

function scatterRocks(ctx: WorldCtx, material: import("@babylonjs/core/Materials/material").Material, seed: number, count: number, minR: number, maxR: number, scale = 1, avoid?: (x: number, z: number) => boolean) {
  for (let i = 0; i < count; i += 1) {
    const angle = i * 2.39996;
    const radius = minR + ((i * 7) % (maxR - minR));
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (avoid?.(x, z)) continue;
    const size = (0.25 + (i % 6) * 0.2 + (i % 11 === 0 ? 0.9 : 0)) * scale;
    const rock = createRock(ctx.scene, `rock-${i}`, size, i + seed);
    rock.position.set(x, size * 0.18, z);
    rock.rotation.set((i * 0.17) % 0.4, i * 0.31, (i * 0.12) % 0.3);
    rock.parent = ctx.root;
    rock.material = material;
  }
  for (let i = 0; i < 70; i += 1) {
    const angle = i * 1.618 * Math.PI;
    const radius = 2 + ((i * 13) % 24);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (avoid?.(x, z)) continue;
    const pebble = createRock(ctx.scene, `pebble-${i}`, (0.06 + (i % 4) * 0.03) * scale, i * 3 + seed);
    pebble.position.set(x, 0.02, z);
    pebble.parent = ctx.root;
    pebble.material = material;
    noShadow(pebble);
  }
}

function crystals(ctx: WorldCtx, accent: Color3, count: number, avoid?: (x: number, z: number) => boolean) {
  for (let i = 0; i < count; i += 1) {
    const angle = i * 1.93;
    const radius = 9 + (i % 6) * 2.2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (avoid?.(x, z)) continue;
    const scale = 0.6 + (i % 3) * 0.28;
    const crystal = MeshBuilder.CreateCylinder("crystal", { height: 2.3 * scale, diameterTop: 0.08, diameterBottom: 0.62 * scale, tessellation: 6 }, ctx.scene);
    crystal.position.set(x, 1.1 * scale, z);
    crystal.rotation.z = 0.16 * Math.sin(x);
    crystal.parent = ctx.root;
    crystal.material = pbr(ctx.scene, "crystal-mat", accent.scale(0.5), { emissive: accent.scale(0.55), alpha: 0.88, roughness: 0.08, clearCoat: 1 });
  }
}

const grassCache = new WeakMap<Scene, { albedo: DynamicTexture; normal: DynamicTexture }>();

/** Painted meadow grass with a blade-height normal map. */
function grassMaterial(scene: Scene, repetitions: number) {
  let maps = grassCache.get(scene);
  if (!maps) {
    const size = IS_MOBILE ? 512 : 1024;
    const color = document.createElement("canvas");
    color.width = size;
    color.height = size;
    const height = document.createElement("canvas");
    height.width = size;
    height.height = size;
    const c = color.getContext("2d")!;
    const h = height.getContext("2d")!;
    c.fillStyle = "#5a8c3c";
    c.fillRect(0, 0, size, size);
    h.fillStyle = "#707070";
    h.fillRect(0, 0, size, size);
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 70; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = (30 + rand() * 120) * (size / 1024);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const dark = rand() > 0.5;
      g.addColorStop(0, dark ? "rgba(40,78,36,0.4)" : "rgba(150,185,80,0.32)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 26000 * (size / 1024) ** 2; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const len = (5 + rand() * 11) * (size / 1024);
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.4;
      const l = 35 + rand() * 40;
      c.strokeStyle = `hsla(${88 + rand() * 30}, ${40 + rand() * 25}%, ${l}%, 0.6)`;
      c.lineWidth = 1.1 * (size / 1024);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
      h.strokeStyle = `rgba(${150 + rand() * 90},${150 + rand() * 90},${150 + rand() * 90},0.5)`;
      h.lineWidth = 1.4 * (size / 1024);
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      h.stroke();
    }
    const albedo = new DynamicTexture("grass-albedo", { width: size, height: size }, scene, true);
    (albedo.getContext() as unknown as CanvasRenderingContext2D).drawImage(color, 0, 0);
    albedo.update(true);
    albedo.anisotropicFilteringLevel = 8;
    maps = { albedo: keepTexture(albedo), normal: keepTexture(normalMapFromCanvas(scene, "grass-normal", height, 1.6)) };
    grassCache.set(scene, maps);
  }
  const mat = pbr(scene, "grass", Color3.White(), { roughness: 0.92 });
  maps.albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  maps.albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  (maps.albedo as DynamicTexture).uScale = repetitions;
  (maps.albedo as DynamicTexture).vScale = repetitions;
  (maps.normal as DynamicTexture).uScale = repetitions;
  (maps.normal as DynamicTexture).vScale = repetitions;
  maps.normal.wrapU = Texture.WRAP_ADDRESSMODE;
  maps.normal.wrapV = Texture.WRAP_ADDRESSMODE;
  mat.albedoTexture = maps.albedo;
  mat.bumpTexture = maps.normal;
  mat.invertNormalMapY = true;
  mat.specularIntensity = 0.3;
  return mat;
}

const crackCache = new WeakMap<Scene, DynamicTexture>();

/**
 * Seamless glowing fissure map (periodic Worley noise): thin bright seams where cooling crust plates meet,
 * wider molten pools where three plates meet.
 */
function lavaCrackTexture(scene: Scene) {
  let tex = crackCache.get(scene);
  if (tex) return tex;
  const size = IS_MOBILE ? 256 : 512;
  const cells = 12;
  let seed = 11;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pts: Array<[number, number, number, number]> = [];
  // Each crust plate gets its own heat: some edges glow bright, many have crusted over.
  for (let j = 0; j < cells; j += 1) for (let i = 0; i < cells; i += 1) pts.push([(i + rand()) / cells, (j + rand()) / cells, rand(), 0.6 + rand() * 0.9]);
  tex = new DynamicTexture("lava-cracks", size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      let f1 = 9;
      let f2 = 9;
      let h1 = 0;
      let h2 = 0;
      let w1 = 1;
      for (const [px, py, heat, width] of pts) {
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const d = Math.hypot(u - px - ox, v - py - oy);
            if (d < f1) {
              f2 = f1;
              h2 = h1;
              f1 = d;
              h1 = heat;
              w1 = width;
            } else if (d < f2) {
              f2 = d;
              h2 = heat;
            }
          }
        }
      }
      const edge = f2 - f1;
      // A seam glows only where both neighbouring plates are still hot.
      const edgeHeat = Math.max(0, Math.min(h1, h2) - 0.45) / 0.55;
      const seam = Math.max(0, 1 - edge / (0.008 * w1));
      const heat = Math.pow(seam, 1.8) * edgeHeat;
      const o = (y * size + x) * 4;
      img.data[o] = 255 * Math.min(1, heat * 1.1);
      img.data[o + 1] = 255 * Math.min(1, heat * heat * 0.55);
      img.data[o + 2] = 255 * heat * heat * heat * 0.12;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(false);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  keepTexture(tex);
  crackCache.set(scene, tex);
  return tex;
}

type Builder = (ctx: WorldCtx, dest: Destination) => SurfaceWorld;

// ---------------------------------------------------------------------------
// Aurelia: airless moon with a derelict wreck and a big blue neighbour in the sky
// ---------------------------------------------------------------------------

const aurelia: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(-0.72, -0.34, 0.55).normalize();
  fog(ctx, Color3.Black(), 0);
  ctx.scene.fogMode = Scene.FOGMODE_NONE;
  ctx.setLighting({ sun: 5, ambient: 0.07, ambientColor: "#9db8e0", env: 0.12, sunColor: "#fff3e0", sunDirection });
  const skyMeshes = [starSky(ctx, 0.5)];
  skyMeshes.push(skyPlanet(ctx, "thalassa", new Vector3(0.35, 0.34, 0.87), 62, sunDirection));
  sunDisc(ctx, sunDirection, new Color3(10, 9, 7.5), 5);

  const craters = craterField(31, 16, 5, 16, 36);
  const ground = createTerrain(ctx.scene, "textured-surface", 170, 170, 190, (x, z) => {
    const r = Math.hypot(x, z);
    const rim = smoothstep(26, 62, r);
    return rim * (ridged(x * 0.026, z * 0.026, 5, 41) * 20 + fbm(x * 0.05, z * 0.05, 4, 7) * 4) + craters(x, z) * smoothstep(28, 40, r);
  });
  ground.parent = ctx.root;
  ground.material = naturalSurface(ctx.scene, "ground", assets.terrain.regolith, new Color3(0.82, 0.82, 0.84), 14);
  noShadow(ground);
  const rubble = naturalSurface(ctx.scene, "rubble", assets.terrain.regolith, new Color3(0.64, 0.64, 0.66), 1);
  scatterRocks(ctx, rubble, 3, 46, 7, 30, 1.1, (x, z) => Math.hypot(x - 0, z - 9) < 7 || Math.hypot(x + 14, z - 12) < 6);

  // The wreck of an earlier expedition ship, half buried and scorched.
  const wreck = createShip(ctx.scene, ctx.root, { style: "kestrel", damaged: true });
  wreck.position.set(-14, 0.5, 12);
  wreck.rotation.set(-0.05, 0.9, 0.14);
  getRig(wreck)?.setGear(1);
  const scar = MeshBuilder.CreateGround("crash-scar", { width: 6, height: 26 }, ctx.scene);
  scar.parent = ctx.root;
  scar.position.set(-8, 0.03, 5);
  scar.rotation.y = -0.55;
  const scarTex = new DynamicTexture("scar", { width: 64, height: 256 }, ctx.scene, true);
  const sctx = scarTex.getContext();
  const g = sctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "rgba(10,8,8,0)");
  g.addColorStop(0.5, "rgba(10,8,8,0.7)");
  g.addColorStop(1, "rgba(10,8,8,0.85)");
  sctx.fillStyle = g;
  sctx.fillRect(0, 0, 64, 256);
  scarTex.hasAlpha = true;
  scarTex.update(false);
  const scarMat = unlit(ctx.scene, "scar-mat", Color3.Black());
  scarMat.opacityTexture = scarTex;
  scarMat.alpha = 0.9;
  scar.material = scarMat;
  noShadow(scar);
  for (let i = 0; i < 9; i += 1) {
    const panel = MeshBuilder.CreateBox("debris", { width: 0.8 + (i % 3) * 0.5, height: 0.06, depth: 0.5 + (i % 2) * 0.6 }, ctx.scene);
    panel.parent = ctx.root;
    panel.position.set(-9 + i * 0.8, 0.1 + (i % 3) * 0.04, 6 + ((i * 7) % 9) * 0.5);
    panel.rotation.set(0.2 * i, i, 0.1 * i);
    panel.material = pbr(ctx.scene, "debris-mat", new Color3(0.55, 0.52, 0.5), { metallic: 0.4, roughness: 0.6 });
  }

  const pad = new Vector3(5, 0, 6);
  return {
    padCenter: pad,
    shipYaw: 0.4,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [new Vector3(-8, 0, -3), new Vector3(9, 0, -7), new Vector3(15, 0, 8)],
    obstacles: [{ x: -14, z: 12, r: 3.2 }],
    skyMeshes,
    dustColor: new Color3(0.55, 0.54, 0.52),
    airless: true,
    flashColor: "#000",
    sunDirection,
    flagPoint: new Vector3(pad.x + 6, 0, pad.z - 5),
    cameraBeta: 1.1,
    update() {},
  };
};

// ---------------------------------------------------------------------------
// 55AX44-B: storm planet, crystal canyon
// ---------------------------------------------------------------------------

const ax44: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(0.1, -1, 0.25).normalize();
  const sky = physicalSky(ctx, "storm-sky", sunDirection, SKY_PRESETS.ax44, { sun: 2.6, ambient: 1.25, env: 0.4, fogDensity: 0.019 }).mesh;
  const ground = createTerrain(ctx.scene, "textured-surface", 170, 170, 190, (x, z) => {
    const r = Math.hypot(x, z);
    const wall = smoothstep(25, 37, r);
    return wall * (26 + ridged(x * 0.045, z * 0.045, 5, 51) * 24) + fbm(x * 0.2, z * 0.2, 3, 9) * 0.1 * smoothstep(10, 24, r);
  });
  ground.parent = ctx.root;
  ground.material = naturalSurface(ctx.scene, "ground", assets.terrain.cave, new Color3(1.3, 1.45, 1.5), 14);
  noShadow(ground);
  const rubble = naturalSurface(ctx.scene, "rubble", assets.terrain.cave, new Color3(0.6, 0.68, 0.7), 1);
  scatterRocks(ctx, rubble, 5, 40, 6, 24, 1, (x, z) => Math.hypot(x, z - 10) < 6.5);
  crystals(ctx, dest.accent, 16, (x, z) => Math.hypot(x, z - 10) < 6);
  const glow = new PointLight("crystal-glow", new Vector3(0, 4, 2), ctx.scene);
  glow.diffuse = dest.accent;
  glow.intensity = 260;
  glow.parent = ctx.root;
  // Lightning in the storm overhead.
  let flashCooldown = 3;
  let flash = 0;
  const bolt = new PointLight("lightning", new Vector3(5, 38, 10), ctx.scene);
  bolt.diffuse = new Color3(0.7, 0.95, 1);
  bolt.intensity = 0;
  bolt.range = 160;
  bolt.parent = ctx.root;
  const pad = new Vector3(0, 0, 10);
  return {
    padCenter: pad,
    shipYaw: 0,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [new Vector3(-7, 0, 2), new Vector3(0, 0, 5), new Vector3(7, 0, 2)],
    obstacles: [],
    skyMeshes: [sky],
    dustColor: new Color3(0.28, 0.4, 0.42),
    airless: false,
    flashColor: "#bfeeee",
    sunDirection,
    flagPoint: new Vector3(8, 0, -2),
    cameraBeta: 1.12,
    update(dt) {
      flashCooldown -= dt;
      if (flashCooldown <= 0) {
        flash = 0.5;
        flashCooldown = 5 + Math.random() * 9;
      }
      flash = Math.max(0, flash - dt);
      bolt.intensity = flash > 0 ? 9000 * (Math.sin(flash * 40) > -0.3 ? flash : 0) : 0;
    },
  };
};

// ---------------------------------------------------------------------------
// 55TGHT5-B: dusky purple basin
// ---------------------------------------------------------------------------

const tght5: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(-0.55, -0.32, 0.6).normalize();
  const sky = physicalSky(ctx, "dusk-sky", sunDirection, SKY_PRESETS.tght5, { sun: 4.4, ambient: 1.1, env: 0.75, fogDensity: 0.0095 }).mesh;
  const ground = createTerrain(ctx.scene, "textured-surface", 170, 170, 190, (x, z) => {
    const r = Math.hypot(x, z);
    return smoothstep(27, 70, r) * (ridged(x * 0.03, z * 0.03, 5, 61) * 18 + fbm(x * 0.05, z * 0.05, 4, 3) * 5);
  });
  ground.parent = ctx.root;
  ground.material = naturalSurface(ctx.scene, "ground", assets.terrain.basalt, new Color3(1.5, 1.38, 1.7), 14);
  noShadow(ground);
  const rubble = naturalSurface(ctx.scene, "rubble", assets.terrain.basalt, new Color3(0.62, 0.58, 0.72), 1);
  scatterRocks(ctx, rubble, 7, 50, 8, 30, 1.2, (x, z) => Math.hypot(x, z - 9) < 7);
  crystals(ctx, dest.accent, 12, (x, z) => Math.hypot(x, z - 9) < 6);
  const pad = new Vector3(0, 0, 9);
  return {
    padCenter: pad,
    shipYaw: 0,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [new Vector3(-8, 0, -2), new Vector3(8, 0, -3), new Vector3(0, 0, -9)],
    obstacles: [],
    skyMeshes: [sky],
    dustColor: new Color3(0.42, 0.34, 0.5),
    airless: false,
    flashColor: "#e6d4f2",
    sunDirection,
    flagPoint: new Vector3(-9, 0, 6),
    cameraBeta: 1.12,
    update() {},
  };
};

// ---------------------------------------------------------------------------
// Thalassa: ocean world, Lumen city on a long island
// ---------------------------------------------------------------------------

const thalassa: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(-0.6, -0.42, 0.62).normalize();
  const atmo = physicalSky(ctx, "thalassa-sky", sunDirection, SKY_PRESETS.thalassa, { sun: 4.2, ambient: 0.6, env: 0.9, fogDensity: 0.0055 });
  const sky = atmo.mesh;
  const horizon = atmo.horizon;
  const zenith = atmo.zenith;
  const sunColor = atmo.sunTint;

  const waterLevel = -1.1;
  const island = (x: number, z: number) => Math.hypot(x / 44, (z - 14) / 50);
  const sand = new Color3(0.9, 0.84, 0.66);
  const seabed = new Color3(0.42, 0.72, 0.78);
  const ground = createTerrain(
    ctx.scene,
    "textured-surface",
    420,
    420,
    240,
    (x, z) => {
      const d = island(x, z);
      const shore = smoothstep(0.78, 1.02, d);
      let h = -4.2 * shore + (fbm(x * 0.18, z * 0.18, 3, 5) - 0.5) * 0.18 * smoothstep(16, 28, Math.hypot(x, z)) * (1 - shore);
      // Distant islets
      const far = fbm(x * 0.012 + 9, z * 0.012 + 4, 4, 17);
      if (d > 1.5 && far > 0.6) h = Math.max(h, (far - 0.6) * 90 - 3.2);
      return h;
    },
    (_x, _z, h) => {
      if (h > 0.05) return Color3.White();
      if (h > -0.6) return Color3.Lerp(sand, Color3.White(), smoothstep(-0.2, 0.15, h));
      return Color3.Lerp(seabed, sand, smoothstep(-2.8, -0.6, h));
    },
  );
  ground.parent = ctx.root;
  ground.material = grassMaterial(ctx.scene, 60);
  noShadow(ground);
  const ocean = createOcean(ctx.scene, {
    size: 1800,
    level: waterLevel,
    deep: new Color3(0.01, 0.1, 0.22),
    shallow: new Color3(0.06, 0.4, 0.5),
    skyHorizon: horizon,
    skyZenith: zenith,
    sunDirection: sunDirection.scale(-1),
    sunColor,
    fogColor: horizon,
    fogDensity: 0.0068,
    opacity: 0.86,
    choppy: 1,
  });
  ocean.parent = ctx.root;

  const city = buildLumenCity(ctx.scene, ctx.root);
  const pad = city.padCenter.clone();

  // Life on the island: palm groves and broadleaf trees on the shore, grass, seabirds, whales offshore.
  const thalassaHeight = (x: number, z: number) => {
    const d = island(x, z);
    return -4.2 * smoothstep(0.78, 1.02, d);
  };
  const clearOfCity = (x: number, z: number) =>
    city.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + 2.5) && Math.hypot(x - pad.x, z - pad.z) > 8 && Math.hypot(x - city.plaza.x, z - city.plaza.z) > 9;
  const treeObstacles = plantForest(ctx.scene, ctx.root, {
    count: 110, seed: 5, kinds: ["palm", "broadleaf"], minR: 12, maxR: 70, center: new Vector3(0, 0, 14),
    heightAt: thalassaHeight, where: (x, z) => island(x, z) < 0.9 && clearOfCity(x, z) && Math.hypot(x, z) > 20,
  });
  scatterGrass(ctx.scene, ctx.root, { count: 700, radius: 30, seed: 3, heightAt: () => 0, where: (x, z) => clearOfCity(x, z) && island(x, z) < 0.85, flowers: true });
  const seabirds = createFlock(ctx.scene, ctx.root, { name: "SEABIRDS", count: 12, center: new Vector3(-10, 0, 0), radius: 22, height: 13, color: "#f2f2ee", wing: "#d8dcdc" });
  const sea = createSeaLife(ctx.scene, ctx.root, { waterLevel, isDeep: (x, z) => island(x, z) > 1.25, center: new Vector3(0, 0, 14), minR: 70, maxR: 140, whales: 2, fish: 8 });
  return {
    padCenter: pad,
    shipYaw: -0.5,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [new Vector3(-19, 0, 3), new Vector3(4, 0, -15), new Vector3(18, 0, -2)],
    obstacles: [...city.obstacles, ...treeObstacles],
    skyMeshes: [sky],
    dustColor: new Color3(0.78, 0.74, 0.62),
    airless: false,
    flashColor: "#f4fbff",
    sunDirection,
    flagPoint: new Vector3(city.plaza.x - 4.5, 0, city.plaza.z - 4.5),
    city,
    cameraBeta: 1.24,
    update(dt, t) {
      city.update(dt, t);
      seabirds.update(dt, t);
      sea.update(dt);
    },
  };
};

// ---------------------------------------------------------------------------
// Nereid: ice moon, frozen sea with open leads
// ---------------------------------------------------------------------------

const nereid: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(-0.5, -0.28, 0.65).normalize();
  const atmo = physicalSky(ctx, "ice-sky", sunDirection, SKY_PRESETS.nereid, { sun: 3.8, ambient: 0.8, env: 0.95, fogDensity: 0.0075 });
  const sky = atmo.mesh;
  const horizon = atmo.horizon;
  const zenith = atmo.zenith;
  const sunColor = atmo.sunTint;
  const waterLevel = -1.3;
  const ground = createTerrain(
    ctx.scene,
    "textured-surface",
    420,
    420,
    240,
    (x, z) => {
      const r = Math.hypot(x, z);
      // Open leads: where the ridged noise peaks, the ice cracks and drops to the sea.
      const lead = ridged(x * 0.022 + 3, z * 0.022 - 5, 4, 29);
      const crack = smoothstep(0.82, 0.9, lead) * smoothstep(23, 34, r);
      const hills = smoothstep(40, 130, r) * (ridged(x * 0.012, z * 0.012, 4, 13) * 24);
      return hills - crack * 4 + (fbm(x * 0.2, z * 0.2, 3, 5) - 0.5) * 0.1 * smoothstep(12, 26, r);
    },
    (_x, _z, h) => (h < -0.6 ? new Color3(0.55, 0.78, 0.9) : new Color3(0.97, 0.99, 1)),
  );
  ground.parent = ctx.root;
  const iceMat = naturalSurface(ctx.scene, "ice", assets.terrain.regolith, new Color3(2.05, 2.2, 2.35), 22, 0.5);
  iceMat.clearCoat.isEnabled = true;
  iceMat.clearCoat.intensity = 0.5;
  iceMat.clearCoat.roughness = 0.15;
  ground.material = iceMat;
  noShadow(ground);
  const ocean = createOcean(ctx.scene, {
    size: 1800,
    level: waterLevel,
    deep: new Color3(0.0, 0.03, 0.09),
    shallow: new Color3(0.03, 0.2, 0.3),
    skyHorizon: horizon,
    skyZenith: zenith,
    sunDirection: sunDirection.scale(-1),
    sunColor,
    fogColor: horizon,
    fogDensity: 0.0085,
    opacity: 0.95,
    choppy: 0.35,
  });
  ocean.parent = ctx.root;
  // Ice spires
  const spire = pbr(ctx.scene, "ice-spire", new Color3(0.8, 0.92, 1), { roughness: 0.1, clearCoat: 1, alpha: 0.82, emissive: new Color3(0.05, 0.12, 0.18) });
  for (let i = 0; i < 22; i += 1) {
    const a = i * 2.17;
    const r = 25 + ((i * 11) % 40);
    const h = 4 + (i % 5) * 2.6;
    const s = MeshBuilder.CreateCylinder("ice-spire", { height: h, diameterTop: 0.05, diameterBottom: 1.4 + (i % 3) * 0.6, tessellation: 6 }, ctx.scene);
    s.parent = ctx.root;
    s.position.set(Math.cos(a) * r, h / 2 - 0.4, Math.sin(a) * r);
    s.rotation.z = Math.sin(i) * 0.12;
    s.material = spire;
  }
  const rubble = naturalSurface(ctx.scene, "snow-rock", assets.terrain.regolith, new Color3(1.1, 1.2, 1.3), 1, 0.7);
  scatterRocks(ctx, rubble, 11, 36, 7, 27, 1.1, (x, z) => Math.hypot(x, z - 9) < 7);
  const pad = new Vector3(0, 0, 9);
  return {
    padCenter: pad,
    shipYaw: 0.2,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [new Vector3(-12, 0, -4), new Vector3(11, 0, -7), new Vector3(3, 0, 15)],
    obstacles: [],
    skyMeshes: [sky],
    dustColor: new Color3(0.9, 0.95, 1),
    airless: false,
    flashColor: "#f4fbff",
    sunDirection,
    flagPoint: new Vector3(8, 0, 4),
    cameraBeta: 1.18,
    update() {},
  };
};

// ---------------------------------------------------------------------------
// Kyros: volcanic homeworld of the Vorthak
// ---------------------------------------------------------------------------

const kyros: Builder = (ctx, dest) => {
  const sunDirection = new Vector3(-0.25, -0.75, 0.6).normalize();
  const atmo = physicalSky(ctx, "ash-sky", sunDirection, SKY_PRESETS.kyros, { sun: 5.2, ambient: 1.6, env: 0.7, fogDensity: 0.0075 });
  const sky = atmo.mesh;
  const haze = atmo.horizon;
  const lavaLevel = -2.4;
  const ground = createTerrain(
    ctx.scene,
    "textured-surface",
    420,
    420,
    240,
    (x, z) => {
      const r = Math.hypot(x, z - 8);
      // Island platform (it must cover the whole walkable disc), lava moat, then volcanic highlands.
      const moat = smoothstep(34, 38, r) * (1 - smoothstep(52, 60, r));
      const high = smoothstep(58, 125, r) * (ridged(x * 0.02, z * 0.02, 5, 71) * 40 + 8);
      return -moat * 5.5 + high + (fbm(x * 0.25, z * 0.25, 3, 5) - 0.5) * 0.12 * smoothstep(14, 26, r);
    },
    (_x, _z, h) => (h < -1 ? new Color3(0.6, 0.28, 0.12) : Color3.White()),
  );
  ground.parent = ctx.root;
  const groundMat = naturalSurface(ctx.scene, "ground", assets.terrain.basalt, new Color3(1.15, 0.95, 0.88), 22);
  // Fissures of molten rock glow through the cooling crust.
  const cracks = lavaCrackTexture(ctx.scene);
  cracks.uScale = 17;
  cracks.vScale = 17;
  groundMat.emissiveTexture = cracks;
  groundMat.emissiveColor = new Color3(2.4, 0.9, 0.3);
  ground.material = groundMat;
  noShadow(ground);
  const lava = createLava(ctx.scene, 1800, lavaLevel, haze, 0.0075);
  lava.parent = ctx.root;
  const lavaLight = new PointLight("lava-glow", new Vector3(0, -1, 8), ctx.scene);
  lavaLight.diffuse = new Color3(1, 0.4, 0.12);
  lavaLight.intensity = 2200;
  lavaLight.range = 120;
  lavaLight.parent = ctx.root;
  const rubble = naturalSurface(ctx.scene, "volcanic-rock", assets.terrain.basalt, new Color3(0.28, 0.24, 0.23), 1);
  scatterRocks(ctx, rubble, 13, 34, 6, 25, 1, (x, z) => Math.hypot(x, z + 9) < 7 || z > 12);
  // A distant volcano with a glowing crater.
  const cone = MeshBuilder.CreateCylinder("volcano", { height: 70, diameterTop: 16, diameterBottom: 150, tessellation: 28 }, ctx.scene);
  cone.parent = ctx.root;
  cone.position.set(-95, 30, 95);
  cone.material = naturalSurface(ctx.scene, "volcano", assets.terrain.basalt, new Color3(0.2, 0.17, 0.17), 4);
  noShadow(cone);
  const crater = MeshBuilder.CreateDisc("crater-glow", { radius: 7.2, tessellation: 24 }, ctx.scene);
  crater.parent = ctx.root;
  crater.rotation.x = Math.PI / 2;
  crater.position.set(-95, 65.2, 95);
  crater.material = unlit(ctx.scene, "crater-mat", new Color3(3.2, 1.2, 0.3));
  noShadow(crater);
  const plume = new TransformNode("volcano-plume", ctx.scene);
  plume.parent = ctx.root;
  plume.position.set(-95, 66, 95);
  createSmoke(ctx.scene, plume, new Color3(0.2, 0.1, 0.08), IS_MOBILE ? 8 : 18);
  const embers = new TransformNode("embers", ctx.scene);
  embers.parent = ctx.root;
  embers.position.set(0, 0, 10);
  createEmbers(ctx.scene, embers);

  const fortress = buildVorthakFortress(ctx.scene, ctx.root);
  const pad = fortress.padCenter.clone();
  return {
    padCenter: pad,
    shipYaw: 0,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: fortress.reactors.map((r) => r.position.clone()),
    obstacles: fortress.obstacles,
    skyMeshes: [sky],
    dustColor: new Color3(0.28, 0.2, 0.18),
    airless: false,
    flashColor: "#ffb48a",
    sunDirection,
    flagPoint: new Vector3(0, 0, 3),
    fortress,
    cameraBeta: 1.3,
    update(dt, t, player) {
      fortress.update(dt, t, player);
    },
  };
};

// ---------------------------------------------------------------------------
// Verdance: a living world of meadows, forests and coast, with herds and whales
// ---------------------------------------------------------------------------

const verdance: Builder = (ctx) => {
  const sunDirection = new Vector3(-0.45, -0.62, 0.64).normalize();
  const atmo = physicalSky(ctx, "verdance-sky", sunDirection, SKY_PRESETS.verdance, { sun: 4.4, ambient: 0.6, env: 0.9, fogDensity: 0.0042 });
  const waterLevel = -1.2;
  // Coast runs ahead of the camera (north), forested hills rise behind and to the sides.
  const coast = (x: number, z: number) => Math.hypot(x / 110, (z + 40) / 88) + (fbm(x * 0.02 + 3, z * 0.02, 3, 9) - 0.5) * 0.3;
  const heightAt = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const shore = smoothstep(0.86, 1.04, coast(x, z));
    const hillMask = smoothstep(22, 62, r) * (0.35 + 0.65 * smoothstep(15, -35, z));
    const hills = hillMask * (fbm(x * 0.03, z * 0.03, 5, 19) * 16 + ridged(x * 0.014, z * 0.014, 4, 7) * 18);
    const meadow = (fbm(x * 0.08, z * 0.08, 3, 5) - 0.5) * 0.3 * smoothstep(10, 22, r);
    return (hills + meadow) * (1 - shore) - shore * 5.5;
  };
  const sand = new Color3(0.95, 0.88, 0.7);
  const seabed = new Color3(0.4, 0.62, 0.6);
  const ground = createTerrain(ctx.scene, "textured-surface", 480, 480, 260, heightAt, (_x, _z, h) => {
    if (h > 0.2) return Color3.White();
    if (h > -0.6) return Color3.Lerp(sand, Color3.White(), smoothstep(-0.3, 0.2, h));
    return Color3.Lerp(seabed, sand, smoothstep(-3, -0.6, h));
  });
  ground.parent = ctx.root;
  ground.material = grassMaterial(ctx.scene, 70);
  noShadow(ground);
  const ocean = createOcean(ctx.scene, {
    size: 2000, level: waterLevel, deep: new Color3(0.01, 0.09, 0.18), shallow: new Color3(0.05, 0.38, 0.42),
    skyHorizon: atmo.horizon, skyZenith: atmo.zenith, sunDirection: sunDirection.scale(-1), sunColor: atmo.sunTint,
    fogColor: atmo.horizon, fogDensity: 0.0042, opacity: 0.88, choppy: 1,
  });
  ocean.parent = ctx.root;

  const pad = new Vector3(0, 0, -6);
  const nearPad = (x: number, z: number) => Math.hypot(x - pad.x, z - pad.z) < 8;
  // Forested hills, plus a few lone trees in the meadow for shade and scale.
  plantForest(ctx.scene, ctx.root, {
    count: 340, seed: 11, kinds: ["broadleaf", "conifer"], minR: 26, maxR: 130, heightAt,
    where: (x, z, h) => h > 0.4 && coast(x, z) < 0.9,
  });
  const meadowTrees = plantForest(ctx.scene, ctx.root, {
    count: 9, seed: 4, kinds: ["broadleaf"], minR: 12, maxR: 24, heightAt,
    where: (x, z) => !nearPad(x, z) && Math.abs(x) > 4,
    scale: 1.3,
  });
  scatterGrass(ctx.scene, ctx.root, { count: 1600, radius: 34, seed: 9, heightAt, where: (x, z, h) => h > -0.1 && !nearPad(x, z), flowers: true });

  const walkable = (x: number, z: number) => Math.hypot(x, z) < 26 && heightAt(x, z) > -0.3 && !nearPad(x, z);
  const browsers = createHerd(ctx.scene, ctx.root, { name: "TALL BROWSERS", species: "browser", count: 5, center: new Vector3(12, 0, 10), radius: 8, heightAt, walkable });
  const runners = createHerd(ctx.scene, ctx.root, { name: "STRIPED RUNNERS", species: "runner", count: 7, center: new Vector3(-13, 0, 6), radius: 9, heightAt, walkable });
  const gliders = createFlock(ctx.scene, ctx.root, { name: "SKY GLIDERS", count: 14, center: new Vector3(2, 0, 16), radius: 16, height: 12, color: "#e9e3d6", wing: "#6b5a46" });
  const sea = createSeaLife(ctx.scene, ctx.root, {
    waterLevel, isDeep: (x, z) => heightAt(x, z) < -4, center: new Vector3(0, 0, 40), minR: 60, maxR: 150, whales: 3, fish: 10,
  });
  return {
    padCenter: pad,
    shipYaw: 0.3,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: [],
    obstacles: meadowTrees,
    skyMeshes: [atmo.mesh],
    dustColor: new Color3(0.55, 0.52, 0.4),
    airless: false,
    flashColor: "#f4fbff",
    sunDirection,
    flagPoint: new Vector3(pad.x + 7, 0, pad.z + 2),
    cameraBeta: 1.22,
    survey: [
      { name: "TALL BROWSERS", position: () => browsers.center() },
      { name: "STRIPED RUNNERS", position: () => runners.center() },
      { name: "SKY GLIDERS", position: () => gliders.center() },
    ],
    update(dt, t, player) {
      browsers.update(dt, t, player);
      runners.update(dt, t, player);
      gliders.update(dt, t);
      sea.update(dt);
    },
  };
};

// ---------------------------------------------------------------------------
// Pelagia: a tropical atoll in a turquoise lagoon, sea turtles and reef life
// ---------------------------------------------------------------------------

const pelagia: Builder = (ctx) => {
  const sunDirection = new Vector3(-0.35, -0.8, 0.48).normalize();
  const atmo = physicalSky(ctx, "pelagia-sky", sunDirection, SKY_PRESETS.pelagia, { sun: 5.0, ambient: 0.65, env: 1.0, fogDensity: 0.004 });
  const waterLevel = -0.9;
  const heightAt = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const wobble = (fbm(x * 0.05 + 4, z * 0.05 - 2, 3, 3) - 0.5) * 8;
    const island = 1 - smoothstep(25, 34, r + wobble);
    const dunes = fbm(x * 0.06, z * 0.06, 3, 15) * 1.4 * smoothstep(20, 6, r);
    // Reef shelf: shallow lagoon out to ~65 m, then the drop-off.
    const shelf = -0.7 - smoothstep(34, 62, r) * 1.6 - smoothstep(62, 78, r) * 9;
    let h = island > 0 ? Math.max(shelf, island * (0.45 + dunes) - (1 - island) * 1.2) : shelf;
    // A ring of small islets on the reef.
    const islet = fbm(x * 0.04 + 9, z * 0.04 + 1, 4, 77);
    if (r > 44 && r < 66 && islet > 0.66) h = Math.max(h, (islet - 0.66) * 30 - 0.4);
    return h;
  };
  const sand = new Color3(1.25, 1.15, 0.9);
  const green = new Color3(0.62, 0.95, 0.48);
  const ground = createTerrain(ctx.scene, "textured-surface", 480, 480, 260, heightAt, (x, z, h) => {
    if (h > 0.25) return Color3.Lerp(sand, green, smoothstep(14, 6, Math.hypot(x, z)) * smoothstep(0.4, 0.9, h));
    if (h > -0.5) return sand;
    // Coral patches on the reef shelf, seen through the clear water.
    const coral = fbm(x * 0.12, z * 0.12, 3, 41);
    const tint = coral > 0.62 ? new Color3(1.1, 0.55, 0.6) : coral < 0.38 ? new Color3(0.5, 0.95, 0.9) : new Color3(1.05, 1.0, 0.82);
    return Color3.Lerp(new Color3(0.25, 0.45, 0.55), tint, smoothstep(-6, -0.8, h));
  });
  ground.parent = ctx.root;
  ground.material = naturalSurface(ctx.scene, "ground", assets.terrain.california, new Color3(1, 1, 1), 30, 0.9);
  noShadow(ground);
  const ocean = createOcean(ctx.scene, {
    size: 2000, level: waterLevel, deep: new Color3(0.0, 0.12, 0.26), shallow: new Color3(0.08, 0.62, 0.62),
    skyHorizon: atmo.horizon, skyZenith: atmo.zenith, sunDirection: sunDirection.scale(-1), sunColor: atmo.sunTint,
    fogColor: atmo.horizon, fogDensity: 0.004, opacity: 0.72, choppy: 0.6,
  });
  ocean.parent = ctx.root;

  const pad = new Vector3(0, 0, -4);
  const nearPad = (x: number, z: number) => Math.hypot(x - pad.x, z - pad.z) < 8;
  const pools = [new Vector3(-17, 0, -8), new Vector3(18, 0, 4), new Vector3(5, 0, 19)];
  const nearPool = (x: number, z: number) => pools.some((p) => Math.hypot(x - p.x, z - p.z) < 4);
  const palms = plantForest(ctx.scene, ctx.root, {
    count: 120, seed: 21, kinds: ["palm"], minR: 6, maxR: 70, heightAt,
    where: (x, z, h) => h > 0.3 && !nearPad(x, z) && !nearPool(x, z),
    scale: 1.15,
  });
  scatterGrass(ctx.scene, ctx.root, { count: 500, radius: 16, seed: 7, heightAt, where: (x, z, h) => h > 0.5 && !nearPad(x, z), tint: "#a7c25a" });
  // Tide pools hold the pearls: clear water over pale sand.
  const poolMat = pbr(ctx.scene, "tide-pool", new Color3(0.2, 0.55, 0.6), { roughness: 0.05, alpha: 0.75, clearCoat: 1 });
  for (const p of pools) {
    const pool = MeshBuilder.CreateDisc("tide-pool", { radius: 2.4, tessellation: 28 }, ctx.scene);
    pool.rotation.x = Math.PI / 2;
    pool.position.set(p.x, heightAt(p.x, p.z) + 0.04, p.z);
    pool.parent = ctx.root;
    pool.material = poolMat;
    noShadow(pool);
  }
  const walkable = (x: number, z: number) => Math.hypot(x, z) < 27 && heightAt(x, z) > -0.4 && !nearPad(x, z);
  const turtles = createHerd(ctx.scene, ctx.root, { name: "SEA TURTLES", species: "turtle", count: 6, center: new Vector3(4, 0, -18), radius: 8, heightAt, walkable });
  const birds = createFlock(ctx.scene, ctx.root, { name: "FRIGATEBIRDS", count: 16, center: new Vector3(0, 0, 10), radius: 24, height: 12, color: "#2a2a2e", wing: "#1c1c20" });
  const sea = createSeaLife(ctx.scene, ctx.root, {
    waterLevel, isDeep: (x, z) => heightAt(x, z) < -1.5, center: Vector3.Zero(), minR: 40, maxR: 140, whales: 2, fish: 14,
  });
  return {
    padCenter: pad,
    shipYaw: -0.4,
    spawn: new Vector3(pad.x - 3.4, 0, pad.z - 5.6),
    missionSpots: pools.map((p) => new Vector3(p.x, heightAt(p.x, p.z), p.z)),
    obstacles: palms,
    skyMeshes: [atmo.mesh],
    dustColor: new Color3(0.9, 0.84, 0.66),
    airless: false,
    flashColor: "#f4fbff",
    sunDirection,
    flagPoint: new Vector3(pad.x + 7, 0, pad.z + 3),
    cameraBeta: 1.2,
    update(dt, t, player) {
      turtles.update(dt, t, player);
      birds.update(dt, t);
      sea.update(dt);
    },
  };
};

const BUILDERS: Record<Destination["id"], Builder> = { aurelia, ax44, tght5, thalassa, nereid, kyros, verdance, pelagia };

export function buildSurfaceWorld(ctx: WorldCtx, dest: Destination): SurfaceWorld {
  void WHITE;
  return BUILDERS[dest.id](ctx, dest);
}
