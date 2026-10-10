// Intelligent civilizations: the peaceful Lumen city on Thalassa and the Vorthak fortress-shipyard on Kyros.
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { createSmoke, createSparks, explode } from "./fx";
import { IS_MOBILE, keepTexture, noShadow, pbr } from "./realism";
import { createShip, getRig } from "./ship";

export type Obstacle = { x: number; z: number; r: number };

const textureCache = new WeakMap<Scene, Map<string, Texture>>();
function cached(scene: Scene, key: string, make: () => Texture) {
  let map = textureCache.get(scene);
  if (!map) {
    map = new Map();
    textureCache.set(scene, map);
  }
  let tex = map.get(key);
  if (!tex) {
    tex = keepTexture(make());
    map.set(key, tex);
  }
  return tex;
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function dyn(scene: Scene, name: string, c: HTMLCanvasElement) {
  const tex = new DynamicTexture(name, { width: c.width, height: c.height }, scene, true);
  (tex.getContext() as unknown as CanvasRenderingContext2D).drawImage(c, 0, 0);
  tex.update(true);
  return tex;
}

/** Lit window grid for emissive towers. */
function windowTexture(scene: Scene, key: string, lit: string, cols: number, rows: number, density: number, seed: number) {
  return cached(scene, `win-${key}`, () => {
    const w = 256;
    const h = 512;
    const c = canvas(w, h);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    let s = seed;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 1; r < rows - 1; r += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (rand() > density) continue;
        ctx.fillStyle = lit;
        ctx.globalAlpha = 0.55 + rand() * 0.45;
        ctx.fillRect(col * cw + cw * 0.22, r * ch + ch * 0.2, cw * 0.56, ch * 0.5);
      }
    }
    ctx.globalAlpha = 1;
    return dyn(scene, `win-${key}`, c);
  });
}

function bannerTexture(scene: Scene, key: string, base: string, emblem: string) {
  return cached(scene, `banner-${key}`, () => {
    const c = canvas(128, 192);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 128, 192);
    ctx.strokeStyle = emblem;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 36);
    ctx.lineTo(100, 58);
    ctx.lineTo(92, 112);
    ctx.lineTo(64, 134);
    ctx.lineTo(36, 112);
    ctx.lineTo(28, 58);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = emblem;
    ctx.beginPath();
    ctx.moveTo(64, 62);
    ctx.lineTo(80, 104);
    ctx.lineTo(64, 96);
    ctx.lineTo(48, 104);
    ctx.closePath();
    ctx.fill();
    return dyn(scene, `banner-${key}`, c);
  });
}

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

export type Flag = { node: TransformNode; update(t: number): void };

/** Banner on a pole; used when a world is claimed. */
export function createFlag(scene: Scene, parent: TransformNode, position: Vector3, faction: "player" | "rival", scale = 1): Flag {
  const node = new TransformNode("flag", scene);
  node.parent = parent;
  node.position = position;
  node.scaling.setAll(scale);
  const metal = pbr(scene, "flag-pole", new Color3(0.75, 0.78, 0.8), { metallic: 0.9, roughness: 0.3 });
  const pole = MeshBuilder.CreateCylinder("flag-pole", { height: 6, diameter: 0.12, tessellation: 10 }, scene);
  pole.parent = node;
  pole.position.y = 3;
  pole.material = metal;
  const finial = MeshBuilder.CreateSphere("flag-finial", { diameter: 0.24, segments: 8 }, scene);
  finial.parent = node;
  finial.position.y = 6.1;
  finial.material = metal;
  const hinge = new TransformNode("flag-hinge", scene);
  hinge.parent = node;
  hinge.position.set(0.06, 5.85, 0);
  const bar = MeshBuilder.CreateCylinder("flag-bar", { height: 1.7, diameter: 0.07, tessellation: 8 }, scene);
  bar.parent = hinge;
  bar.rotation.z = Math.PI / 2;
  bar.position.x = 0.85;
  bar.material = metal;
  const cloth = MeshBuilder.CreatePlane("flag-cloth", { width: 1.5, height: 2.3, sideOrientation: Mesh.DOUBLESIDE }, scene);
  cloth.parent = hinge;
  cloth.position.set(0.85, -1.2, 0);
  const color = faction === "player" ? "#0d5560" : "#5a0f0c";
  const mat = pbr(scene, "flag-cloth", Color3.White(), { roughness: 0.9, emissive: faction === "player" ? new Color3(0.0, 0.16, 0.18) : new Color3(0.2, 0.02, 0.02) });
  mat.albedoTexture = bannerTexture(scene, faction, color, faction === "player" ? "#35e7ef" : "#ff5a4a");
  mat.backFaceCulling = false;
  cloth.material = mat;
  return {
    node,
    update(t: number) {
      hinge.rotation.y = Math.sin(t * 2.1) * 0.22;
      cloth.scaling.x = 1 + Math.sin(t * 3.4) * 0.05;
      cloth.rotation.y = Math.sin(t * 2.6 + 1) * 0.12;
    },
  };
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export type Person = {
  root: TransformNode;
  phase: number;
  /** Updated by the owner each frame. */
  animate(t: number, walking: number): void;
};

export function createLumen(scene: Scene, parent: TransformNode, index: number, envoy = false): Person {
  const root = new TransformNode(envoy ? "lumen-envoy" : `lumen-${index}`, scene);
  root.parent = parent;
  const robeColor = envoy ? new Color3(0.95, 0.82, 0.45) : [new Color3(0.82, 0.92, 0.96), new Color3(0.72, 0.86, 0.95), new Color3(0.9, 0.9, 0.98)][index % 3];
  const robe = pbr(scene, "lumen-robe", robeColor, { roughness: 0.55, clearCoat: 0.3 });
  const skin = pbr(scene, "lumen-skin", new Color3(0.62, 0.78, 0.84), { roughness: 0.35, clearCoat: 0.6 });
  const glow = pbr(scene, "lumen-eye", Color3.Black(), { emissive: envoy ? new Color3(2.6, 1.9, 0.6) : new Color3(0.4, 2.4, 2.4) });
  const body = MeshBuilder.CreateCylinder("lumen-robe", { height: 1.45, diameterTop: 0.34, diameterBottom: 0.86, tessellation: 20 }, scene);
  body.parent = root;
  body.position.y = 0.75;
  body.material = robe;
  const chest = MeshBuilder.CreateCapsule("lumen-chest", { height: 0.9, radius: 0.19, tessellation: 14 }, scene);
  chest.parent = root;
  chest.position.y = 1.62;
  chest.material = robe;
  const neck = MeshBuilder.CreateCylinder("lumen-neck", { height: 0.3, diameter: 0.12, tessellation: 10 }, scene);
  neck.parent = root;
  neck.position.y = 2.1;
  neck.material = skin;
  const head = MeshBuilder.CreateSphere("lumen-head", { diameter: 0.36, segments: 16 }, scene);
  head.parent = root;
  head.scaling.set(0.8, 1.25, 0.95);
  head.position.y = 2.38;
  head.material = skin;
  for (const side of [-1, 1]) {
    const eye = MeshBuilder.CreateSphere("lumen-eye", { diameter: 0.07, segments: 8 }, scene);
    eye.parent = root;
    eye.position.set(side * 0.08, 2.4, 0.15);
    eye.scaling.set(1.2, 0.7, 0.6);
    eye.material = glow;
    noShadow(eye);
  }
  const halo = MeshBuilder.CreateTorus("lumen-halo", { diameter: envoy ? 0.62 : 0.48, thickness: envoy ? 0.035 : 0.022, tessellation: 28 }, scene);
  halo.parent = root;
  halo.position.set(0, 2.42, -0.2);
  halo.rotation.x = Math.PI / 2.4;
  halo.material = glow;
  noShadow(halo);
  const arms: Mesh[] = [];
  for (const side of [-1, 1]) {
    const hinge = new TransformNode("lumen-shoulder", scene);
    hinge.parent = root;
    hinge.position.set(side * 0.27, 1.95, 0);
    const arm = MeshBuilder.CreateCylinder("lumen-arm", { height: 1.0, diameterTop: 0.09, diameterBottom: 0.06, tessellation: 8 }, scene);
    arm.parent = hinge;
    arm.position.y = -0.5;
    arm.material = skin;
    arms.push(arm);
    (arm as unknown as { hinge: TransformNode }).hinge = hinge;
  }
  if (envoy) {
    const staff = MeshBuilder.CreateCylinder("envoy-staff", { height: 2.9, diameter: 0.05, tessellation: 8 }, scene);
    staff.parent = root;
    staff.position.set(0.55, 1.45, 0.1);
    staff.material = pbr(scene, "envoy-staff", new Color3(0.9, 0.75, 0.3), { metallic: 1, roughness: 0.25 });
    const orb = MeshBuilder.CreateSphere("envoy-orb", { diameter: 0.28, segments: 14 }, scene);
    orb.parent = root;
    orb.position.set(0.55, 3.0, 0.1);
    orb.material = glow;
    noShadow(orb);
    const light = new PointLight("envoy-light", new Vector3(0.55, 3.0, 0.1), scene);
    light.diffuse = new Color3(1, 0.85, 0.5);
    light.intensity = 14;
    light.range = 9;
    light.parent = root;
  }
  const phase = index * 1.7;
  return {
    root,
    phase,
    animate(t: number, walking: number) {
      const swing = Math.sin(t * 5 + phase) * 0.55 * walking;
      arms.forEach((arm, i) => {
        const hinge = (arm as unknown as { hinge: TransformNode }).hinge;
        hinge.rotation.x = (i === 0 ? swing : -swing) + Math.sin(t * 1.3 + phase) * 0.05;
        hinge.rotation.z = (i === 0 ? 0.06 : -0.06);
      });
      body.position.y = 0.75 + Math.abs(Math.sin(t * 5 + phase)) * 0.05 * walking;
      root.position.y = Math.sin(t * 1.5 + phase) * 0.02;
      halo.rotation.z = t * 0.8 + phase;
    },
  };
}

export function createTrooper(scene: Scene, parent: TransformNode, index: number): Person {
  const root = new TransformNode(`trooper-${index}`, scene);
  root.parent = parent;
  const armor = pbr(scene, "trooper-armor", new Color3(0.2, 0.19, 0.2), { metallic: 0.5, roughness: 0.45 });
  const trim = pbr(scene, "trooper-trim", new Color3(0.45, 0.06, 0.04), { metallic: 0.3, roughness: 0.5 });
  const visor = pbr(scene, "trooper-visor", Color3.Black(), { emissive: new Color3(3.2, 0.3, 0.2) });
  const dark = pbr(scene, "trooper-dark", new Color3(0.08, 0.08, 0.09), { metallic: 0.7, roughness: 0.5 });
  const torso = MeshBuilder.CreateBox("trooper-torso", { width: 0.82, height: 0.9, depth: 0.5 }, scene);
  torso.parent = root;
  torso.position.y = 1.4;
  torso.material = armor;
  const plate = MeshBuilder.CreateBox("trooper-plate", { width: 0.62, height: 0.5, depth: 0.12 }, scene);
  plate.parent = root;
  plate.position.set(0, 1.48, 0.3);
  plate.material = trim;
  const head = MeshBuilder.CreateBox("trooper-helmet", { width: 0.38, height: 0.4, depth: 0.42 }, scene);
  head.parent = root;
  head.position.y = 2.08;
  head.material = armor;
  const slit = MeshBuilder.CreateBox("trooper-visor", { width: 0.3, height: 0.07, depth: 0.05 }, scene);
  slit.parent = root;
  slit.position.set(0, 2.1, 0.23);
  slit.material = visor;
  noShadow(slit);
  for (const side of [-1, 1]) {
    const shoulder = MeshBuilder.CreateSphere("trooper-shoulder", { diameter: 0.4, segments: 10 }, scene);
    shoulder.parent = root;
    shoulder.position.set(side * 0.55, 1.78, 0);
    shoulder.scaling.y = 0.7;
    shoulder.material = trim;
  }
  const legs: TransformNode[] = [];
  for (const side of [-1, 1]) {
    const hip = new TransformNode("trooper-hip", scene);
    hip.parent = root;
    hip.position.set(side * 0.22, 0.98, 0);
    const leg = MeshBuilder.CreateCylinder("trooper-leg", { height: 0.98, diameterTop: 0.26, diameterBottom: 0.2, tessellation: 10 }, scene);
    leg.parent = hip;
    leg.position.y = -0.49;
    leg.material = dark;
    const boot = MeshBuilder.CreateBox("trooper-boot", { width: 0.28, height: 0.14, depth: 0.44 }, scene);
    boot.parent = hip;
    boot.position.set(0, -0.96, 0.08);
    boot.material = armor;
    legs.push(hip);
  }
  const arms: TransformNode[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new TransformNode("trooper-arm-hinge", scene);
    shoulder.parent = root;
    shoulder.position.set(side * 0.56, 1.76, 0);
    const arm = MeshBuilder.CreateCylinder("trooper-arm", { height: 0.9, diameter: 0.17, tessellation: 8 }, scene);
    arm.parent = shoulder;
    arm.position.y = -0.45;
    arm.material = dark;
    arms.push(shoulder);
  }
  const rifle = MeshBuilder.CreateBox("trooper-rifle", { width: 0.12, height: 0.16, depth: 1.1 }, scene);
  rifle.parent = root;
  rifle.position.set(0.5, 1.2, 0.5);
  rifle.material = dark;
  const muzzle = MeshBuilder.CreateSphere("trooper-muzzle", { diameter: 0.1, segments: 6 }, scene);
  muzzle.parent = root;
  muzzle.position.set(0.5, 1.2, 1.05);
  muzzle.material = visor;
  noShadow(muzzle);
  const phase = index * 1.3;
  return {
    root,
    phase,
    animate(t: number, walking: number) {
      const s = Math.sin(t * 6 + phase) * 0.6 * walking;
      legs[0].rotation.x = s;
      legs[1].rotation.x = -s;
      arms[0].rotation.x = -s * 0.5;
      arms[1].rotation.x = -1.1;
      torso.position.y = 1.4 + Math.abs(Math.sin(t * 6 + phase)) * 0.04 * walking;
    },
  };
}

// ---------------------------------------------------------------------------
// Lumen city
// ---------------------------------------------------------------------------

export type LumenCity = {
  envoy: Person;
  padCenter: Vector3;
  plaza: Vector3;
  obstacles: Obstacle[];
  /** Position of the citadel spire top, where the claim flag flies. */
  flagPoint: Vector3;
  update(dt: number, t: number): void;
  celebrate(): void;
};

function tower(scene: Scene, parent: TransformNode, x: number, z: number, height: number, radius: number, winKey: string, ceramic: Material, ring: PBRMaterial, seed: number) {
  const node = new TransformNode("lumen-tower", scene);
  node.parent = parent;
  node.position.set(x, 0, z);
  const mat = ceramic.clone("tower-mat")!;
  const pbrMat = mat as PBRMaterial;
  pbrMat.emissiveTexture = windowTexture(scene, winKey, "#bff8ff", 8, 24, 0.7, seed);
  pbrMat.emissiveColor = new Color3(1.1, 1.1, 1.1);
  const tex = pbrMat.emissiveTexture as Texture;
  tex.uScale = 2;
  tex.vScale = Math.max(1, height / 22);
  const shaft = MeshBuilder.CreateCylinder("tower-shaft", { height, diameterBottom: radius * 2, diameterTop: radius * 1.35, tessellation: 20 }, scene);
  shaft.parent = node;
  shaft.position.y = height / 2;
  shaft.material = mat;
  // Slender fins give the silhouette character.
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + seed;
    const fin = MeshBuilder.CreateBox("tower-fin", { width: 0.28, height: height * 0.72, depth: radius * 0.9 }, scene);
    fin.parent = node;
    fin.position.set(Math.cos(a) * radius * 0.95, height * 0.38, Math.sin(a) * radius * 0.95);
    fin.rotation.y = -a;
    fin.material = ceramic;
  }
  for (let k = 1; k <= 3; k += 1) {
    const band = MeshBuilder.CreateTorus("tower-band", { diameter: radius * 2 * (1 - 0.1 * (k / 3) * 1.2) + 0.2, thickness: 0.14, tessellation: 28 }, scene);
    band.parent = node;
    band.position.y = height * (k / 4.2);
    band.material = ring;
    noShadow(band);
  }
  const crown = MeshBuilder.CreateCylinder("tower-crown", { height: 0.8, diameterTop: radius * 2.1, diameterBottom: radius * 1.4, tessellation: 20 }, scene);
  crown.parent = node;
  crown.position.y = height + 0.2;
  crown.material = ceramic;
  const spire = MeshBuilder.CreateCylinder("tower-spire", { height: height * 0.22, diameterTop: 0.03, diameterBottom: 0.3, tessellation: 8 }, scene);
  spire.parent = node;
  spire.position.y = height + height * 0.11 + 0.5;
  spire.material = ceramic;
  const tip = MeshBuilder.CreateSphere("tower-tip", { diameter: 0.34, segments: 8 }, scene);
  tip.parent = node;
  tip.position.y = height + height * 0.22 + 0.55;
  tip.material = ring;
  noShadow(tip);
  return node;
}

export function buildLumenCity(scene: Scene, root: TransformNode): LumenCity {
  const city = new TransformNode("lumen-city", scene);
  city.parent = root;
  const ceramic = pbr(scene, "lumen-ceramic", new Color3(0.92, 0.95, 0.95), { roughness: 0.36, clearCoat: 0.6 });
  const trimMat = pbr(scene, "lumen-trim", new Color3(0.55, 0.66, 0.7), { metallic: 0.5, roughness: 0.3 });
  const teal = pbr(scene, "lumen-glow", new Color3(0.05, 0.3, 0.3), { emissive: new Color3(0.4, 2.2, 2.2) });
  const gold = pbr(scene, "lumen-gold", new Color3(0.4, 0.3, 0.1), { emissive: new Color3(2.4, 1.6, 0.5) });
  const glass = pbr(scene, "lumen-dome-glass", new Color3(0.4, 0.7, 0.8), { metallic: 0, roughness: 0.04, alpha: 0.32, clearCoat: 1 });
  const obstacles: Obstacle[] = [];

  // Skyline: slender towers on the far side of the bay.
  const towers: Array<[number, number, number, number]> = [
    [-20, 24, 26, 2.9], [-9, 30, 38, 3.3], [3, 35, 48, 3.8], [15, 30, 34, 3.2], [26, 22, 24, 2.8], [-31, 14, 20, 2.5], [33, 10, 17, 2.4],
    [-14, 40, 30, 2.8], [10, 44, 40, 3.2], [-26, 33, 22, 2.6], [24, 38, 28, 3],
  ];
  towers.forEach(([x, z, h, r], i) => {
    tower(scene, city, x, z, h, r, `t${i % 3}`, ceramic, teal, i + 1);
    obstacles.push({ x, z, r: r + 0.6 });
  });

  // Elevated skyways between towers.
  const skyway = (a: Vector3, b: Vector3, lift: number) => {
    const mid = Vector3.Lerp(a, b, 0.5);
    mid.y += lift;
    const path = [a, Vector3.Lerp(a, mid, 0.5), mid, Vector3.Lerp(mid, b, 0.5), b];
    const tube = MeshBuilder.CreateTube("skyway", { path, radius: 0.45, tessellation: 12 }, scene);
    tube.parent = city;
    tube.material = ceramic;
    const light = MeshBuilder.CreateTube("skyway-light", { path: path.map((p) => p.add(new Vector3(0, -0.5, 0))), radius: 0.07, tessellation: 6 }, scene);
    light.parent = city;
    light.material = teal;
    noShadow(light);
  };
  skyway(new Vector3(-9, 20, 30), new Vector3(3, 24, 35), 2);
  skyway(new Vector3(3, 18, 35), new Vector3(15, 17, 30), 2.5);
  skyway(new Vector3(-20, 14, 24), new Vector3(-9, 16, 30), 2);

  // Domes on the near shore.
  const domes: Array<[number, number, number]> = [[-16, 11, 4.6], [19, 11, 4.2], [-26, 2, 3.6]];
  domes.forEach(([x, z, r]) => {
    const dome = MeshBuilder.CreateSphere("lumen-dome", { diameter: r * 2, segments: 24, slice: 0.5 }, scene);
    dome.parent = city;
    dome.position.set(x, 0, z);
    dome.material = glass;
    noShadow(dome);
    const base = MeshBuilder.CreateCylinder("dome-base", { height: 0.6, diameter: r * 2.2, tessellation: 32 }, scene);
    base.parent = city;
    base.position.set(x, 0.3, z);
    base.material = ceramic;
    for (let i = 0; i < 8; i += 1) {
      const rib = MeshBuilder.CreateTorus("dome-rib", { diameter: r * 2, thickness: 0.06, tessellation: 32 }, scene);
      rib.parent = city;
      rib.position.set(x, 0.3, z);
      rib.rotation.y = (i / 8) * Math.PI;
      rib.rotation.x = Math.PI / 2;
      rib.scaling.y = 1;
      rib.material = trimMat;
      rib.setEnabled(i % 2 === 0);
    }
    const glowCore = MeshBuilder.CreateSphere("dome-core", { diameter: r * 0.6, segments: 14 }, scene);
    glowCore.parent = city;
    glowCore.position.set(x, r * 0.5, z);
    glowCore.material = teal;
    noShadow(glowCore);
    obstacles.push({ x, z, r: r + 0.4 });
  });

  // Our landing pad and a parked Lumen craft.
  const padCenter = new Vector3(-9, 0, -6);
  const padMat = pbr(scene, "pad-concrete", new Color3(0.72, 0.76, 0.78), { roughness: 0.55 });
  const pad = MeshBuilder.CreateCylinder("landing-pad", { height: 0.12, diameter: 12, tessellation: 48 }, scene);
  pad.parent = city;
  pad.position.set(padCenter.x, 0.04, padCenter.z);
  pad.material = padMat;
  pad.receiveShadows = true;
  const padRing = MeshBuilder.CreateTorus("pad-ring", { diameter: 10.6, thickness: 0.12, tessellation: 56 }, scene);
  padRing.parent = city;
  padRing.position.set(padCenter.x, 0.12, padCenter.z);
  padRing.material = teal;
  noShadow(padRing);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const lamp = MeshBuilder.CreateSphere("pad-lamp", { diameter: 0.26, segments: 8 }, scene);
    lamp.parent = city;
    lamp.position.set(padCenter.x + Math.cos(a) * 5.7, 0.2, padCenter.z + Math.sin(a) * 5.7);
    lamp.material = i % 2 ? teal : gold;
    noShadow(lamp);
  }

  // Close to the landing pad so the city and its people are in view from the first moment on the ground.
  const plaza = new Vector3(3, 0, 1);
  const plazaDisc = MeshBuilder.CreateCylinder("plaza", { height: 0.1, diameter: 15, tessellation: 56 }, scene);
  plazaDisc.parent = city;
  plazaDisc.position.set(plaza.x, 0.03, plaza.z);
  plazaDisc.material = pbr(scene, "plaza-stone", new Color3(0.82, 0.85, 0.86), { roughness: 0.42, clearCoat: 0.4 });
  plazaDisc.receiveShadows = true;
  for (const d of [11.5, 8.2, 4.9]) {
    const inlay = MeshBuilder.CreateTorus("plaza-inlay", { diameter: d, thickness: 0.07, tessellation: 56 }, scene);
    inlay.parent = city;
    inlay.position.set(plaza.x, 0.1, plaza.z);
    inlay.material = d === 8.2 ? gold : teal;
    noShadow(inlay);
  }
  // Resonance obelisk with orbiting rings at the heart of the plaza.
  const obelisk = MeshBuilder.CreateCylinder("obelisk", { height: 5.5, diameterTop: 0.0, diameterBottom: 1.1, tessellation: 6 }, scene);
  obelisk.parent = city;
  obelisk.position.set(plaza.x + 3.2, 2.75, plaza.z + 2.5);
  obelisk.material = pbr(scene, "obelisk", new Color3(0.3, 0.6, 0.65), { emissive: new Color3(0.2, 1.5, 1.6), roughness: 0.12, clearCoat: 1, alpha: 0.85 });
  noShadow(obelisk);
  const rings: Mesh[] = [];
  for (let i = 0; i < 3; i += 1) {
    const ringMesh = MeshBuilder.CreateTorus("obelisk-ring", { diameter: 1.9 + i * 0.7, thickness: 0.05, tessellation: 40 }, scene);
    ringMesh.parent = city;
    ringMesh.position.set(plaza.x + 3.2, 2.2 + i * 0.8, plaza.z + 2.5);
    ringMesh.material = i === 1 ? gold : teal;
    noShadow(ringMesh);
    rings.push(ringMesh);
  }
  obstacles.push({ x: plaza.x + 3.2, z: plaza.z + 2.5, r: 1.1 });
  const plazaLight = new PointLight("plaza-light", new Vector3(plaza.x + 3.2, 3.2, plaza.z + 2.5), scene);
  plazaLight.diffuse = new Color3(0.4, 1, 1);
  plazaLight.intensity = 90;
  plazaLight.range = 16;
  plazaLight.parent = city;

  // Bioluminescent trees around the plaza.
  const bark = pbr(scene, "tree-bark", new Color3(0.82, 0.86, 0.84), { roughness: 0.6 });
  const leaf = pbr(scene, "tree-leaf", new Color3(0.1, 0.4, 0.34), { emissive: new Color3(0.1, 0.9, 0.7), roughness: 0.6 });
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const radius = 9.4 + (i % 2) * 1.4;
    const x = plaza.x + Math.cos(a) * radius;
    const z = plaza.z + Math.sin(a) * radius;
    if (Math.hypot(x, z) > 21) continue;
    const trunk = MeshBuilder.CreateCylinder("tree-trunk", { height: 2.4 + (i % 3) * 0.5, diameterTop: 0.1, diameterBottom: 0.24, tessellation: 8 }, scene);
    trunk.parent = city;
    trunk.position.set(x, 1.3, z);
    trunk.material = bark;
    const canopy = MeshBuilder.CreateSphere("tree-canopy", { diameter: 1.7, segments: 10 }, scene);
    canopy.parent = city;
    canopy.position.set(x, 3.0 + (i % 3) * 0.4, z);
    canopy.scaling.y = 0.7;
    canopy.material = leaf;
    noShadow(canopy);
    obstacles.push({ x, z, r: 0.5 });
  }

  // Parked craft and hover traffic.
  const parked = createShip(scene, city, { style: "lumen" });
  parked.position.set(17, 0.75, -7);
  parked.rotation.y = -0.6;
  const traffic = [0, 1, 2].map((i) => {
    const craft = createShip(scene, city, { style: "lumen" });
    craft.scaling.setAll(0.95);
    return { craft, phase: i * 2.1, radius: 24 + i * 5, height: 11 + i * 3, speed: 0.13 + i * 0.03 };
  });

  // Inhabitants
  const people: Array<{ person: Person; centre: Vector3; radius: number; speed: number; phase: number; mode: "walk" | "stand" }> = [];
  for (let i = 0; i < 7; i += 1) {
    const person = createLumen(scene, city, i);
    people.push({ person, centre: plaza.clone(), radius: 3.5 + (i % 4) * 1.3, speed: 0.22 + (i % 3) * 0.07, phase: i * 0.9, mode: i < 5 ? "walk" : "stand" });
  }
  people[5].person.root.position.set(plaza.x - 2.3, 0, plaza.z - 4.5);
  people[5].person.root.rotation.y = 0.9;
  people[6].person.root.position.set(plaza.x - 1.1, 0, plaza.z - 3.6);
  people[6].person.root.rotation.y = -2.2;
  const envoy = createLumen(scene, city, 99, true);
  envoy.root.position.set(plaza.x - 0.5, 0, plaza.z - 1.2);
  envoy.root.rotation.y = Math.PI + 0.3;
  obstacles.push({ x: envoy.root.position.x, z: envoy.root.position.z, r: 0.7 });

  let celebrating = 0;
  const flagPoint = new Vector3(3, 48 + 48 * 0.22 + 1, 35);
  return {
    envoy,
    padCenter,
    plaza,
    obstacles,
    flagPoint,
    celebrate() {
      celebrating = 6;
    },
    update(dt: number, t: number) {
      rings.forEach((ringMesh, i) => {
        ringMesh.rotation.x = t * (0.6 + i * 0.25) + i;
        ringMesh.rotation.z = t * 0.4 * (i % 2 ? -1 : 1);
        ringMesh.position.y = 2.2 + i * 0.8 + Math.sin(t * 1.4 + i) * 0.08;
      });
      traffic.forEach((tr) => {
        const a = t * tr.speed + tr.phase;
        const prev = new Vector3(Math.cos(a - 0.01) * tr.radius, 0, Math.sin(a - 0.01) * tr.radius + 14);
        const x = Math.cos(a) * tr.radius;
        const z = Math.sin(a) * tr.radius + 14;
        tr.craft.position.set(x, tr.height + Math.sin(t * 0.9 + tr.phase) * 0.5, Math.max(z, 8));
        tr.craft.rotation.y = Math.atan2(x - prev.x, z - prev.z) + Math.PI;
        tr.craft.rotation.z = Math.sin(t * 0.7 + tr.phase) * 0.08;
      });
      people.forEach((p) => {
        if (p.mode === "walk") {
          const a = t * p.speed + p.phase;
          const x = p.centre.x + Math.cos(a) * p.radius;
          const z = p.centre.z + Math.sin(a) * p.radius;
          const nx = p.centre.x + Math.cos(a + 0.05) * p.radius;
          const nz = p.centre.z + Math.sin(a + 0.05) * p.radius;
          p.person.root.position.x = x;
          p.person.root.position.z = z;
          p.person.root.rotation.y = Math.atan2(nx - x, nz - z);
          p.person.animate(t, 1);
        } else {
          p.person.animate(t, 0);
        }
      });
      envoy.animate(t, 0);
      if (celebrating > 0) {
        celebrating -= dt;
        envoy.root.position.y = Math.abs(Math.sin(t * 5)) * 0.25;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Vorthak fortress and shipyard
// ---------------------------------------------------------------------------

export type Reactor = {
  root: TransformNode;
  core: Mesh;
  rings: Mesh[];
  health: number;
  maxHealth: number;
  destroyed: boolean;
  position: Vector3;
};

export type Turret = {
  root: TransformNode;
  head: TransformNode;
  health: number;
  cooldown: number;
  destroyed: boolean;
  position: Vector3;
};

export type VorthakFortress = {
  padCenter: Vector3;
  obstacles: Obstacle[];
  reactors: Reactor[];
  turrets: Turret[];
  /** Where reinforcements arrive from. */
  gates: Vector3[];
  update(dt: number, t: number, player: Vector3 | null): void;
  destroyReactor(reactor: Reactor): void;
  destroyTurret(turret: Turret): void;
};

export function buildVorthakFortress(scene: Scene, root: TransformNode): VorthakFortress {
  const fort = new TransformNode("vorthak-fortress", scene);
  fort.parent = root;
  const basalt = pbr(scene, "vorthak-basalt", new Color3(0.13, 0.12, 0.13), { metallic: 0.4, roughness: 0.55 });
  const iron = pbr(scene, "vorthak-iron", new Color3(0.2, 0.2, 0.22), { metallic: 0.85, roughness: 0.42 });
  const rust = pbr(scene, "vorthak-rust", new Color3(0.3, 0.14, 0.09), { metallic: 0.5, roughness: 0.65 });
  const redGlow = pbr(scene, "vorthak-red", new Color3(0.2, 0.02, 0.01), { emissive: new Color3(3.2, 0.34, 0.18) });
  const orangeGlow = pbr(scene, "vorthak-orange", new Color3(0.2, 0.06, 0.01), { emissive: new Color3(3.6, 1.3, 0.28) });
  const obstacles: Obstacle[] = [];
  const padCenter = new Vector3(0, 0, -3);

  const slitTexture = cached(scene, "vorthak-slits", () => {
    const c = canvas(256, 512);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 256, 512);
    let s = 17;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < 46; i += 1) {
      ctx.fillStyle = rand() > 0.3 ? "#ff4a2a" : "#ff9a40";
      ctx.fillRect(Math.floor(rand() * 8) * 32 + 8, Math.floor(rand() * 26) * 19 + 4, 16 + rand() * 6, 5);
    }
    return dyn(scene, "vorthak-slits", c);
  });

  const keep = (x: number, z: number, w: number, d: number, h: number, seed: number) => {
    const node = new TransformNode("keep", scene);
    node.parent = fort;
    node.position.set(x, 0, z);
    const mat = basalt.clone(`keep-mat-${seed}`) as PBRMaterial;
    mat.emissiveTexture = slitTexture;
    mat.emissiveColor = new Color3(1, 1, 1);
    (mat.emissiveTexture as Texture).uScale = Math.max(1, w / 4);
    (mat.emissiveTexture as Texture).vScale = Math.max(1, h / 8);
    const body = MeshBuilder.CreateBox("keep-body", { width: w, height: h, depth: d }, scene);
    body.parent = node;
    body.position.y = h / 2;
    body.material = mat;
    const cap = MeshBuilder.CreateBox("keep-cap", { width: w * 1.16, height: 0.7, depth: d * 1.16 }, scene);
    cap.parent = node;
    cap.position.y = h + 0.35;
    cap.material = iron;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const merlon = MeshBuilder.CreateBox("merlon", { width: 0.8, height: 0.9, depth: 0.8 }, scene);
        merlon.parent = node;
        merlon.position.set(sx * w * 0.5, h + 1.0, sz * d * 0.5);
        merlon.material = iron;
      }
    }
    const beacon = MeshBuilder.CreateSphere("beacon", { diameter: 0.5, segments: 8 }, scene);
    beacon.parent = node;
    beacon.position.y = h + 1.4;
    beacon.material = redGlow;
    noShadow(beacon);
    obstacles.push({ x, z, r: Math.max(w, d) * 0.62 });
    return node;
  };
  // Curtain wall of towers across the back, gate in the middle.
  const wallPieces: Array<[number, number, number, number, number]> = [
    [-24, 24, 7, 7, 17], [-15, 27, 6, 6, 13], [-7.5, 29, 5, 5, 9], [7.5, 29, 5, 5, 9], [15, 27, 6, 6, 13], [24, 24, 7, 7, 17],
    [-31, 14, 6, 6, 14], [31, 14, 6, 6, 14], [-33, 2, 7, 7, 19], [33, 2, 7, 7, 19],
  ];
  wallPieces.forEach(([x, z, w, d, h], i) => keep(x, z, w, d, h, i));
  // Gate arch
  const gateBeam = MeshBuilder.CreateBox("gate-beam", { width: 11, height: 2.4, depth: 3.4 }, scene);
  gateBeam.parent = fort;
  gateBeam.position.set(0, 9.6, 29);
  gateBeam.material = iron;
  const gateEye = MeshBuilder.CreateSphere("gate-eye", { diameter: 2.2, segments: 16 }, scene);
  gateEye.parent = fort;
  gateEye.position.set(0, 9.6, 27.1);
  gateEye.scaling.z = 0.4;
  gateEye.material = redGlow;
  noShadow(gateEye);

  // Smokestacks with smoke and glow bands
  [[-21, 31], [21, 31], [0, 42]].forEach(([x, z], i) => {
    const stack = MeshBuilder.CreateCylinder("smokestack", { height: 30 + i * 6, diameterTop: 2.6, diameterBottom: 4.4, tessellation: 18 }, scene);
    stack.parent = fort;
    stack.position.set(x, 15 + i * 3, z);
    stack.material = rust;
    const band = MeshBuilder.CreateTorus("stack-band", { diameter: 3.2, thickness: 0.22, tessellation: 24 }, scene);
    band.parent = fort;
    band.position.set(x, 28 + i * 6, z);
    band.material = orangeGlow;
    noShadow(band);
    const emitter = new TransformNode("stack-smoke", scene);
    emitter.parent = fort;
    emitter.position.set(x, 30.5 + i * 6, z);
    createSmoke(scene, emitter, new Color3(0.14, 0.1, 0.09), IS_MOBILE ? 4 : 7);
  });

  // The shipyard: twin gantries cradling a warship under construction.
  const yard = new TransformNode("shipyard", scene);
  yard.parent = fort;
  yard.position.set(0, 0, 52);
  for (const sx of [-1, 1]) {
    const mast = MeshBuilder.CreateBox("gantry-mast", { width: 3, height: 44, depth: 3 }, scene);
    mast.parent = yard;
    mast.position.set(sx * 17, 22, 0);
    mast.material = iron;
    for (let k = 0; k < 6; k += 1) {
      const brace = MeshBuilder.CreateBox("gantry-brace", { width: 0.4, height: 8.5, depth: 0.4 }, scene);
      brace.parent = yard;
      brace.position.set(sx * 17, 4 + k * 7.2, 1.9);
      brace.rotation.z = (k % 2 ? 1 : -1) * 0.7;
      brace.material = rust;
    }
  }
  const crossBeam = MeshBuilder.CreateBox("gantry-beam", { width: 38, height: 2.4, depth: 3 }, scene);
  crossBeam.parent = yard;
  crossBeam.position.set(0, 42, 0);
  crossBeam.material = iron;
  const crane = MeshBuilder.CreateBox("gantry-crane", { width: 2, height: 2, depth: 22 }, scene);
  crane.parent = yard;
  crane.position.set(-7, 39, -6);
  crane.material = rust;
  const hull = createShip(scene, yard, { style: "vorthak" });
  hull.scaling.setAll(4.4);
  hull.position.set(0, 20, 0);
  hull.rotation.y = Math.PI;
  hull.rotation.x = -0.12;
  getRig(hull)?.setThrottle(0);
  const sparkAnchors = [new Vector3(-6, 24, 5), new Vector3(7, 16, 4), new Vector3(1, 28, -8)].map((p, i) => {
    const anchor = new TransformNode(`weld-${i}`, scene);
    anchor.parent = yard;
    anchor.position = p;
    createSparks(scene, anchor);
    return anchor;
  });
  void sparkAnchors;
  const floods: PointLight[] = [];

  // Reactors
  const reactors: Reactor[] = [];
  const reactorSpots = [new Vector3(-11, 0, 14), new Vector3(0, 0, 19.5), new Vector3(11, 0, 14)];
  reactorSpots.forEach((spot, i) => {
    const node = new TransformNode(`reactor-${i}`, scene);
    node.parent = fort;
    node.position = spot;
    const base = MeshBuilder.CreateCylinder("reactor-base", { height: 0.7, diameter: 5.2, tessellation: 28 }, scene);
    base.parent = node;
    base.position.y = 0.35;
    base.material = iron;
    const housing = MeshBuilder.CreateCylinder("reactor-housing", { height: 5.4, diameterTop: 2.0, diameterBottom: 2.8, tessellation: 18 }, scene);
    housing.parent = node;
    housing.position.y = 3.4;
    const hm = iron.clone(`reactor-housing-${i}`) as PBRMaterial;
    hm.emissiveTexture = slitTexture;
    hm.emissiveColor = new Color3(1.2, 1.2, 1.2);
    (hm.emissiveTexture as Texture).uScale = 3;
    (hm.emissiveTexture as Texture).vScale = 1.4;
    housing.material = hm;
    const core = MeshBuilder.CreateSphere("reactor-core", { diameter: 2.1, segments: 20 }, scene);
    core.parent = node;
    core.position.y = 7.2;
    core.material = orangeGlow;
    noShadow(core);
    const rings: Mesh[] = [];
    for (let k = 0; k < 2; k += 1) {
      const ring = MeshBuilder.CreateTorus("reactor-ring", { diameter: 3.4 + k * 0.7, thickness: 0.14, tessellation: 36 }, scene);
      ring.parent = node;
      ring.position.y = 7.2;
      ring.material = redGlow;
      noShadow(ring);
      rings.push(ring);
    }
    const light = new PointLight(`reactor-light-${i}`, new Vector3(0, 7.2, 0), scene);
    light.diffuse = new Color3(1, 0.45, 0.2);
    light.intensity = 260;
    light.range = 22;
    light.parent = node;
    obstacles.push({ x: spot.x, z: spot.z, r: 1.9 });
    reactors.push({ root: node, core, rings, health: 9, maxHealth: 9, destroyed: false, position: spot.clone() });
  });

  // Turrets
  const turrets: Turret[] = [];
  const turretSpots = [new Vector3(-6, 0, 6), new Vector3(6, 0, 6), new Vector3(-17, 0, 20), new Vector3(17, 0, 20)];
  turretSpots.forEach((spot, i) => {
    const node = new TransformNode(`turret-${i}`, scene);
    node.parent = fort;
    node.position = spot;
    const base = MeshBuilder.CreateCylinder("turret-base", { height: 1.0, diameterTop: 1.6, diameterBottom: 2.2, tessellation: 14 }, scene);
    base.parent = node;
    base.position.y = 0.5;
    base.material = iron;
    const head = new TransformNode("turret-head", scene);
    head.parent = node;
    head.position.y = 1.4;
    const dome = MeshBuilder.CreateSphere("turret-dome", { diameter: 1.4, segments: 14 }, scene);
    dome.parent = head;
    dome.scaling.y = 0.7;
    dome.material = basalt;
    for (const side of [-1, 1]) {
      const barrel = MeshBuilder.CreateCylinder("turret-barrel", { height: 1.5, diameter: 0.18, tessellation: 8 }, scene);
      barrel.parent = head;
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 0.3, 0.1, 1.0);
      barrel.material = iron;
    }
    const eye = MeshBuilder.CreateSphere("turret-eye", { diameter: 0.3, segments: 8 }, scene);
    eye.parent = head;
    eye.position.set(0, 0.2, 0.62);
    eye.material = redGlow;
    noShadow(eye);
    obstacles.push({ x: spot.x, z: spot.z, r: 1.2 });
    turrets.push({ root: node, head, health: 5, cooldown: 1.5 + i * 0.4, destroyed: false, position: spot.clone() });
  });

  // Props: crates, pipes, floodlights
  for (let i = 0; i < 14; i += 1) {
    const a = i * 2.1;
    const radius = 8 + (i % 5) * 3;
    const x = Math.cos(a) * radius;
    const z = 4 + Math.abs(Math.sin(a)) * radius;
    if (Math.hypot(x, z) > 21 || reactorSpots.some((r) => Math.hypot(r.x - x, r.z - z) < 4)) continue;
    const crate = MeshBuilder.CreateBox("crate", { width: 1.2, height: 1.0 + (i % 3) * 0.4, depth: 1.2 }, scene);
    crate.parent = fort;
    crate.position.set(x, 0.55 + (i % 3) * 0.2, z);
    crate.rotation.y = i;
    crate.material = i % 2 ? rust : iron;
    obstacles.push({ x, z, r: 0.9 });
  }

  const gates = [new Vector3(0, 0, 25), new Vector3(-20, 0, 18), new Vector3(20, 0, 18)];
  const keepLights: PointLight[] = [];
  return {
    padCenter,
    obstacles,
    reactors,
    turrets,
    gates,
    destroyReactor(reactor: Reactor) {
      reactor.destroyed = true;
      explode(scene, reactor.root.getAbsolutePosition().add(new Vector3(0, 6, 0)), 2.4, new Color3(1, 0.5, 0.15));
      explode(scene, reactor.root.getAbsolutePosition().add(new Vector3(0.6, 2, 0.4)), 1.6, new Color3(1, 0.4, 0.1));
      reactor.core.setEnabled(false);
      reactor.rings.forEach((r) => r.setEnabled(false));
      reactor.root.getChildMeshes().forEach((m) => {
        if (m.name === "reactor-housing") {
          m.scaling.y = 0.4;
          m.position.y = 1.5;
          m.rotation.z = 0.2;
          (m.material as PBRMaterial).emissiveColor = new Color3(0.15, 0.03, 0.01);
        }
      });
      const rubble = new TransformNode("reactor-fire", scene);
      rubble.parent = reactor.root;
      rubble.position.y = 1.5;
      createSmoke(scene, rubble, new Color3(0.1, 0.09, 0.09), 10);
    },
    destroyTurret(turret: Turret) {
      turret.destroyed = true;
      explode(scene, turret.root.getAbsolutePosition().add(new Vector3(0, 1.4, 0)), 1.1, new Color3(1, 0.5, 0.2));
      turret.head.setEnabled(false);
    },
    update(dt: number, t: number, player: Vector3 | null) {
      reactors.forEach((reactor, i) => {
        if (reactor.destroyed) return;
        const pulse = 1 + Math.sin(t * (3 + (1 - reactor.health / reactor.maxHealth) * 9) + i) * 0.08;
        reactor.core.scaling.setAll(pulse);
        reactor.rings.forEach((ring, k) => {
          ring.rotation.x = t * (1.2 + k * 0.5) + i;
          ring.rotation.z = t * 0.7 * (k % 2 ? -1 : 1);
        });
      });
      turrets.forEach((turret) => {
        if (turret.destroyed || !player) return;
        const dx = player.x - turret.position.x;
        const dz = player.z - turret.position.z;
        const target = Math.atan2(dx, dz);
        let diff = target - turret.head.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        turret.head.rotation.y += diff * Math.min(1, dt * 4);
      });
      floods.forEach((light, i) => {
        light.intensity = 560 + Math.sin(t * 1.7 + i * 2) * 60;
      });
      keepLights.forEach((light, i) => {
        light.intensity = 150 + Math.sin(t * 6 + i) * 25 + Math.sin(t * 13.7 + i * 3) * 14;
      });
    },
  };
}
