// Small models used by the surface missions: the explorer, swarm creatures, collectibles and structures.
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Scene } from "@babylonjs/core/scene";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { keepTexture, noShadow, normalMapFromCanvas, pbr, type SurfaceOptions } from "./realism";

export const CYAN = Color3.FromHexString("#31dce8");
export const TEAL = Color3.FromHexString("#12bfc4");
export const AMBER = Color3.FromHexString("#ff9b4a");
export const CORAL = Color3.FromHexString("#ff655d");

export function material(scene: Scene, name: string, diffuse: Color3, emissive?: Color3, alpha = 1, options: SurfaceOptions = {}) {
  return pbr(scene, name, diffuse, { roughness: 0.55, ...options, emissive: emissive ?? Color3.Black(), alpha });
}

const fabricCache = new WeakMap<Scene, { albedo: Texture; normal: Texture }>();

/** Spacesuit fabric: woven outer layer, quilted seams with stitching, scuffs and dust. */
function suitFabric(scene: Scene) {
  let maps = fabricCache.get(scene);
  if (maps) return maps;
  const size = 512;
  const colour = document.createElement("canvas");
  colour.width = size;
  colour.height = size;
  const height = document.createElement("canvas");
  height.width = size;
  height.height = size;
  const c = colour.getContext("2d")!;
  const h = height.getContext("2d")!;
  c.fillStyle = "#dcd8cf";
  c.fillRect(0, 0, size, size);
  h.fillStyle = "#808080";
  h.fillRect(0, 0, size, size);
  let seed = 5;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Weave: alternating warp and weft threads.
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const over = ((x >> 1) + (y >> 1)) % 2 === 0;
      h.fillStyle = over ? "#8c8c8c" : "#747474";
      h.fillRect(x, y, 2, 2);
      if (rand() > 0.6) {
        c.fillStyle = `rgba(${rand() > 0.5 ? "255,255,250" : "150,145,135"},0.12)`;
        c.fillRect(x, y, 2, 2);
      }
    }
  }
  // Quilted panels: seams every 64 px with a row of stitches beside each seam.
  for (let y = 32; y < size; y += 64) {
    h.fillStyle = "#3a3a3a";
    h.fillRect(0, y - 2, size, 4);
    c.fillStyle = "rgba(120,115,105,0.55)";
    c.fillRect(0, y - 1, size, 2);
    for (let x = 0; x < size; x += 8) {
      h.fillStyle = "#b8b8b8";
      h.fillRect(x, y + 5, 4, 2);
      c.fillStyle = "rgba(170,165,150,0.7)";
      c.fillRect(x, y + 5, 4, 1);
    }
    // Puffed padding between seams.
    const g = h.createLinearGradient(0, y + 2, 0, y + 62);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.18)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    h.fillStyle = g;
    h.fillRect(0, y + 2, size, 60);
  }
  // Dust and scuffs.
  for (let i = 0; i < 60; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 40;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(110,95,75,${(0.05 + rand() * 0.12).toFixed(3)})`);
    g.addColorStop(1, "rgba(110,95,75,0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const albedo = new DynamicTexture("suit-fabric", size, scene, true);
  (albedo.getContext() as unknown as CanvasRenderingContext2D).drawImage(colour, 0, 0);
  albedo.update(true);
  maps = { albedo: keepTexture(albedo), normal: keepTexture(normalMapFromCanvas(scene, "suit-fabric-normal", height, 1.4)) };
  fabricCache.set(scene, maps);
  return maps;
}

export function createExplorer(scene: Scene, parent: TransformNode) {
  const explorer = new TransformNode("explorer", scene);
  explorer.parent = parent;
  const suit = material(scene, "explorer-suit", Color3.White(), undefined, 1, { roughness: 0.88 });
  const fabric = suitFabric(scene);
  suit.albedoTexture = fabric.albedo;
  suit.bumpTexture = fabric.normal;
  suit.invertNormalMapY = true;
  suit.specularIntensity = 0.35;
  const trim = material(scene, "explorer-trim", Color3.FromHexString("#a6481f"), undefined, 1, { roughness: 0.75 });
  const visor = material(scene, "explorer-visor", Color3.FromHexString("#c9cdd0"), undefined, 1, { roughness: 0.5, metallic: 0.2 });
  const joint = material(scene, "explorer-joints", Color3.FromHexString("#34444c"), undefined, 1, { roughness: 0.6, metallic: 0.4 });

  const torso = MeshBuilder.CreateCapsule("explorer-torso", { height: 1.25, radius: 0.35, tessellation: 20 }, scene);
  torso.position.y = 1.05;
  torso.parent = explorer;
  torso.material = suit;
  const helmet = MeshBuilder.CreateSphere("explorer-helmet", { diameter: 0.62, segments: 20 }, scene);
  helmet.position.set(0, 1.83, 0);
  helmet.parent = explorer;
  helmet.material = visor;
  const helmetRim = MeshBuilder.CreateTorus("helmet-seal", { diameter: 0.63, thickness: 0.09, tessellation: 32 }, scene);
  helmetRim.position.set(0, 1.62, 0);
  helmetRim.parent = explorer;
  helmetRim.material = suit;
  const faceShield = MeshBuilder.CreateSphere("amber-face-shield", { diameter: 0.49, segments: 20 }, scene);
  faceShield.scaling.set(0.85, 0.72, 0.23);
  faceShield.position.set(0, 1.84, 0.28);
  faceShield.parent = explorer;
  faceShield.material = material(scene, "face-shield", Color3.FromHexString("#b07a2a"), undefined, 1, { metallic: 1, roughness: 0.05, clearCoat: 1 });
  // Life-support pack: a hard composite shell with two oxygen bottles, a vent grille and a status light.
  const shell = material(scene, "pack-shell", Color3.FromHexString("#e4e2dc"), undefined, 1, { roughness: 0.45, clearCoat: 0.3 });
  const metal = material(scene, "pack-metal", Color3.FromHexString("#9aa3a9"), undefined, 1, { roughness: 0.3, metallic: 0.9 });
  const pack = MeshBuilder.CreateCapsule("explorer-pack", { height: 0.82, radius: 0.16, tessellation: 18 }, scene);
  pack.scaling.set(1.75, 1, 0.95);
  pack.position.set(0, 1.12, -0.32);
  pack.parent = explorer;
  pack.material = shell;
  for (const side of [-1, 1]) {
    const tank = MeshBuilder.CreateCapsule("oxygen-bottle", { height: 0.62, radius: 0.075, tessellation: 14 }, scene);
    tank.parent = pack;
    tank.scaling.set(1 / 1.75, 1, 1 / 0.95);
    tank.position.set(side * 0.085, 0.02, -0.13);
    tank.material = metal;
    const valve = MeshBuilder.CreateCylinder("bottle-valve", { height: 0.06, diameter: 0.05, tessellation: 10 }, scene);
    valve.parent = pack;
    valve.scaling.set(1 / 1.75, 1, 1 / 0.95);
    valve.position.set(side * 0.085, 0.35, -0.13);
    valve.material = joint;
  }
  for (let i = 0; i < 4; i += 1) {
    const slat = MeshBuilder.CreateBox("pack-vent", { width: 0.16, height: 0.018, depth: 0.02 }, scene);
    slat.parent = pack;
    slat.scaling.set(1 / 1.75, 1, 1 / 0.95);
    slat.position.set(0, -0.22 - i * 0.04, -0.15);
    slat.material = joint;
  }
  const status = MeshBuilder.CreateSphere("pack-status", { diameter: 0.035, segments: 8 }, scene);
  status.parent = pack;
  status.position.set(0.07, 0.3, -0.15);
  status.material = material(scene, "pack-status-mat", Color3.Black(), new Color3(0.2, 2.6, 1.2));
  noShadow(status);

  const chest = MeshBuilder.CreateBox("suit-pressure-harness", { width: 0.52, height: 0.11, depth: 0.1 }, scene);
  chest.position.set(0, 1.27, 0.35);
  chest.parent = explorer;
  chest.material = joint;
  // Jointed limbs so the explorer actually walks: hips and shoulders are pivots driven by animateExplorer.
  const hips: TransformNode[] = [];
  const knees: TransformNode[] = [];
  const shoulders: TransformNode[] = [];
  for (const side of [-1, 1]) {
    const hip = new TransformNode(`explorer-hip-${side}`, scene);
    hip.parent = explorer;
    hip.position.set(side * 0.18, 0.78, 0);
    const thigh = MeshBuilder.CreateCylinder(`explorer-thigh-${side}`, { height: 0.42, diameterTop: 0.25, diameterBottom: 0.21, tessellation: 16 }, scene);
    thigh.parent = hip;
    thigh.position.y = -0.2;
    thigh.material = suit;
    const knee = new TransformNode(`explorer-knee-${side}`, scene);
    knee.parent = hip;
    knee.position.y = -0.4;
    const kneePad = MeshBuilder.CreateSphere(`explorer-kneepad-${side}`, { diameter: 0.21, segments: 10 }, scene);
    kneePad.parent = knee;
    kneePad.position.z = 0.03;
    kneePad.material = joint;
    const shin = MeshBuilder.CreateCylinder(`explorer-shin-${side}`, { height: 0.34, diameterTop: 0.2, diameterBottom: 0.18, tessellation: 16 }, scene);
    shin.parent = knee;
    shin.position.y = -0.18;
    shin.material = suit;
    const boot = MeshBuilder.CreateBox(`magnetic-boot-${side}`, { width: 0.26, height: 0.18, depth: 0.36 }, scene);
    boot.parent = knee;
    boot.position.set(0, -0.31, 0.06);
    boot.material = joint;
    hips.push(hip);
    knees.push(knee);

    const shoulder = MeshBuilder.CreateSphere(`shoulder-plating-${side}`, { diameter: 0.29, segments: 14 }, scene);
    shoulder.position.set(side * 0.4, 1.35, 0);
    shoulder.parent = explorer;
    shoulder.material = suit;
    const pivot = new TransformNode(`explorer-shoulder-${side}`, scene);
    pivot.parent = explorer;
    pivot.position.set(side * 0.44, 1.33, 0);
    pivot.rotation.z = side * 0.12;
    const arm = MeshBuilder.CreateCylinder(`explorer-arm-${side}`, { height: 0.56, diameterTop: 0.17, diameterBottom: 0.14, tessellation: 12 }, scene);
    arm.parent = pivot;
    arm.position.y = -0.3;
    arm.material = suit;
    // Orange mission band on each upper arm, matching the ship's livery.
    const band = MeshBuilder.CreateCylinder(`explorer-arm-band-${side}`, { height: 0.06, diameter: 0.18, tessellation: 14 }, scene);
    band.parent = pivot;
    band.position.y = -0.12;
    band.material = trim;
    const glove = MeshBuilder.CreateSphere(`explorer-glove-${side}`, { diameter: 0.15, segments: 10 }, scene);
    glove.parent = pivot;
    glove.position.y = -0.62;
    glove.material = joint;
    shoulders.push(pivot);
  }
  explorer.metadata = { walk: { hips, knees, shoulders, torso, helmet, pack } };
  const shadow = MeshBuilder.CreateDisc("explorer-contact-shadow", { radius: 0.65, tessellation: 20 }, scene);
  shadow.rotation.x = Math.PI / 2;
  shadow.position.y = 0.015;
  shadow.parent = explorer;
  shadow.material = material(scene, "explorer-shadow", Color3.Black(), Color3.Black(), 0.22);
  noShadow(shadow);
  return explorer;
}

type WalkRig = { hips: TransformNode[]; knees: TransformNode[]; shoulders: TransformNode[]; torso: Mesh; helmet: Mesh; pack: Mesh };

/**
 * Walk cycle: legs swing from the hip with the knee bending on the forward swing, arms counter-swing,
 * and the body rises and falls twice per stride. `speed` is 0 (standing) to 1 (full walk);
 * `gravity` < 1 gives the longer, bouncier gait of low-gravity moons.
 */
export function animateExplorer(explorer: TransformNode, phase: number, speed: number, gravity = 1) {
  const rig = (explorer.metadata as { walk?: WalkRig } | null)?.walk;
  if (!rig) return;
  const swing = 0.62 * speed;
  for (let i = 0; i < 2; i += 1) {
    const p = phase + (i === 0 ? 0 : Math.PI);
    rig.hips[i].rotation.x = Math.sin(p) * swing;
    rig.knees[i].rotation.x = Math.max(0, -Math.cos(p)) * 0.9 * speed;
    rig.shoulders[i].rotation.x = -Math.sin(p) * swing * 0.7;
  }
  const bob = Math.abs(Math.sin(phase)) * 0.06 * speed * (gravity < 1 ? 2.2 : 1);
  const breathe = Math.sin(phase * 0.25) * 0.008 * (1 - speed);
  rig.torso.position.y = 1.05 + bob + breathe;
  rig.helmet.position.y = 1.83 + bob + breathe;
  rig.pack.position.y = 1.12 + bob + breathe;
  // Lean slightly into the walk.
  explorer.rotation.x = 0.06 * speed;
}

export function createAlien(scene: Scene, parent: TransformNode, index: number) {
  const alien = new TransformNode(`alien-${index}`, scene);
  alien.parent = parent;
  const shellMat = material(scene, `alien-shell-${index}`, Color3.FromHexString("#1b2024"), TEAL.scale(0.02), 1, { roughness: 0.28, clearCoat: 0.8 });
  const glowMat = material(scene, `alien-glow-${index}`, Color3.FromHexString("#096b70"), new Color3(0.4, 2.2, 2.3));
  const body = MeshBuilder.CreateSphere(`alien-body-${index}`, { diameter: 1.45, segments: 20 }, scene);
  body.scaling.set(1.1, 0.55, 0.82);
  body.position.y = 0.78;
  body.parent = alien;
  body.material = shellMat;
  const crest = MeshBuilder.CreatePolyhedron(`alien-crest-${index}`, { type: 1, size: 0.4 }, scene);
  crest.position.set(0, 1.29, 0.2);
  crest.scaling.set(0.65, 1.15, 0.48);
  crest.parent = alien;
  crest.material = glowMat;
  const head = MeshBuilder.CreateSphere(`alien-head-${index}`, { diameter: 0.68, segments: 18 }, scene);
  head.scaling.set(0.9, 0.63, 1.12);
  head.position.set(0, 0.89, 0.73);
  head.parent = alien;
  head.material = shellMat;
  for (let plateIndex = 0; plateIndex < 3; plateIndex += 1) {
    const plate = MeshBuilder.CreateSphere(`chitin-plate-${index}-${plateIndex}`, { diameter: 0.55, segments: 14 }, scene);
    plate.scaling.set(1.65 - plateIndex * 0.2, 0.18, 0.42);
    plate.position.set(0, 1.19, -0.44 + plateIndex * 0.36);
    plate.parent = alien;
    plate.material = shellMat;
  }
  for (const side of [-1, 1]) {
    const eye = MeshBuilder.CreateSphere(`alien-eye-${index}-${side}`, { diameter: 0.15, segments: 8 }, scene);
    eye.position.set(side * 0.22, 0.98, 1.09);
    eye.parent = alien;
    eye.material = glowMat;
    const jaw = MeshBuilder.CreateCylinder(`alien-mandible-${index}-${side}`, { height: 0.44, diameterTop: 0.03, diameterBottom: 0.12, tessellation: 5 }, scene);
    jaw.rotation.x = Math.PI / 3;
    jaw.rotation.z = side * 0.18;
    jaw.position.set(side * 0.29, 0.58, 1.14);
    jaw.parent = alien;
    jaw.material = shellMat;
    for (let legIndex = 0; legIndex < 3; legIndex += 1) {
      const leg = MeshBuilder.CreateCylinder(`alien-leg-${index}-${side}-${legIndex}`, { height: 1.2, diameterTop: 0.05, diameterBottom: 0.13, tessellation: 10 }, scene);
      leg.rotation.z = side * (0.75 + legIndex * 0.11);
      leg.rotation.x = (legIndex - 1) * 0.48;
      leg.position.set(side * 0.72, 0.42, (legIndex - 1) * 0.42);
      leg.parent = alien;
      leg.material = shellMat;
    }
  }
  const shadow = MeshBuilder.CreateDisc(`alien-shadow-${index}`, { radius: 0.88, tessellation: 20 }, scene);
  shadow.rotation.x = Math.PI / 2;
  shadow.position.y = 0.02;
  shadow.parent = alien;
  shadow.material = material(scene, `alien-shadow-mat-${index}`, Color3.Black(), Color3.Black(), 0.2);
  noShadow(shadow);
  return alien;
}

export function createRing(scene: Scene, parent: TransformNode, position: Vector3, radius: number, color: Color3) {
  const ring = MeshBuilder.CreateTorus("objective-ring", { diameter: radius * 2, thickness: 0.08, tessellation: 48 }, scene);
  ring.rotation.x = Math.PI / 2;
  ring.position = position.clone();
  ring.position.y += 0.06;
  ring.parent = parent;
  ring.material = material(scene, "objective-ring-mat", color.scale(0.5), color.scale(1.6));
  noShadow(ring);
  return ring;
}

/** Amber drive cell with a cyan pickup ring. */
export function createDriveCell(scene: Scene, parent: TransformNode, position: Vector3, index: number) {
  const cell = new TransformNode(`drive-cell-${index}`, scene);
  cell.position = position.clone();
  cell.parent = parent;
  const core = MeshBuilder.CreateCylinder(`cell-core-${index}`, { height: 0.9, diameter: 0.34, tessellation: 18 }, scene);
  core.position.y = 0.7;
  core.parent = cell;
  core.material = material(scene, `cell-mat-${index}`, Color3.FromHexString("#8f431e"), AMBER.scale(1.6), 1, { metallic: 0.6, roughness: 0.3 });
  for (const y of [0.3, 1.1]) {
    const cap = MeshBuilder.CreateCylinder("cell-cap", { height: 0.1, diameter: 0.46, tessellation: 18 }, scene);
    cap.position.y = y;
    cap.parent = cell;
    cap.material = material(scene, "cell-cap-mat", Color3.FromHexString("#2d3338"), undefined, 1, { metallic: 0.9, roughness: 0.35 });
  }
  createRing(scene, cell, Vector3.Zero(), 0.72, CYAN);
  return cell;
}

/** Floating resonance core: a gold-cyan crystal inside two spinning rings. */
export function createResonanceCore(scene: Scene, parent: TransformNode, position: Vector3, index: number) {
  const core = new TransformNode(`resonance-core-${index}`, scene);
  core.position = position.clone();
  core.parent = parent;
  const crystal = MeshBuilder.CreatePolyhedron("core-crystal", { type: 1, size: 0.42 }, scene);
  crystal.parent = core;
  crystal.position.y = 1.5;
  crystal.scaling.y = 1.5;
  crystal.material = material(scene, "core-crystal-mat", new Color3(0.3, 0.6, 0.65), new Color3(0.6, 2.2, 2.2), 0.9, { roughness: 0.08, clearCoat: 1 });
  noShadow(crystal);
  for (let i = 0; i < 2; i += 1) {
    const ring = MeshBuilder.CreateTorus("core-ring", { diameter: 1.15 + i * 0.4, thickness: 0.035, tessellation: 32 }, scene);
    ring.parent = core;
    ring.position.y = 1.5;
    ring.rotation.x = i ? 1.2 : 0.4;
    ring.material = material(scene, "core-ring-mat", new Color3(0.4, 0.3, 0.1), new Color3(2.6, 1.8, 0.5));
    noShadow(ring);
  }
  const light = new PointLight("core-light", new Vector3(0, 1.5, 0), scene);
  light.diffuse = new Color3(0.5, 1, 1);
  light.intensity = 18;
  light.range = 7;
  light.parent = core;
  const pedestal = MeshBuilder.CreateCylinder("core-pedestal", { height: 0.24, diameterTop: 0.5, diameterBottom: 0.9, tessellation: 18 }, scene);
  pedestal.parent = core;
  pedestal.position.y = 0.12;
  pedestal.material = material(scene, "core-pedestal-mat", new Color3(0.7, 0.75, 0.78), undefined, 1, { metallic: 0.7, roughness: 0.3 });
  return core;
}

/** A relay beacon or shield brace marker. */
export function createBraceGhost(scene: Scene, marker: TransformNode, index: number, color: Color3) {
  for (const side of [-1, 1]) {
    const ghost = MeshBuilder.CreateBox(`brace-ghost-${index}-${side}`, { width: 0.22, height: 2.2, depth: 0.22 }, scene);
    ghost.position.set(side * 0.9, 1.1, 0);
    ghost.parent = marker;
    ghost.material = material(scene, `brace-ghost-mat-${index}-${side}`, color.scale(0.35), color.scale(0.9), 0.4);
  }
}

export function createBuiltBrace(scene: Scene, marker: TransformNode, color: Color3) {
  const braceMat = material(scene, "built-brace", Color3.FromHexString("#335d60"), color.scale(0.4), 1, { metallic: 0.7, roughness: 0.35 });
  for (const side of [-1, 1]) {
    const pillar = MeshBuilder.CreateBox("built-pillar", { width: 0.36, height: 2.7, depth: 0.44 }, scene);
    pillar.position.set(side * 0.95, 1.35, 0);
    pillar.rotation.z = side * -0.12;
    pillar.parent = marker;
    pillar.material = braceMat;
  }
  const crossbar = MeshBuilder.CreateBox("built-crossbar", { width: 2.2, height: 0.3, depth: 0.5 }, scene);
  crossbar.position.y = 2.58;
  crossbar.parent = marker;
  crossbar.material = braceMat;
  const shield = MeshBuilder.CreateCylinder("shield-field", { height: 0.04, diameter: 4.4, tessellation: 32 }, scene);
  shield.position.y = 0.1;
  shield.parent = marker;
  shield.material = material(scene, "shield-field-mat", color.scale(0.4), color.scale(0.8), 0.24);
  noShadow(shield);
}

/** Tall relay beacon planted on the ice. */
export function createBuiltBeacon(scene: Scene, marker: TransformNode, color: Color3) {
  const metal = material(scene, "beacon-metal", Color3.FromHexString("#8a9ba6"), undefined, 1, { metallic: 0.85, roughness: 0.3 });
  const mast = MeshBuilder.CreateCylinder("beacon-mast", { height: 3.6, diameterTop: 0.12, diameterBottom: 0.3, tessellation: 14 }, scene);
  mast.position.y = 1.8;
  mast.parent = marker;
  mast.material = metal;
  const base = MeshBuilder.CreateCylinder("beacon-base", { height: 0.3, diameter: 1.2, tessellation: 20 }, scene);
  base.position.y = 0.15;
  base.parent = marker;
  base.material = metal;
  const head = MeshBuilder.CreateSphere("beacon-head", { diameter: 0.5, segments: 14 }, scene);
  head.position.y = 3.7;
  head.parent = marker;
  head.material = material(scene, "beacon-head-mat", color.scale(0.4), color.scale(2.4));
  noShadow(head);
  const shield = MeshBuilder.CreateCylinder("shield-field", { height: 0.04, diameter: 4.6, tessellation: 32 }, scene);
  shield.position.y = 0.1;
  shield.parent = marker;
  shield.material = material(scene, "shield-field-mat", color.scale(0.4), color.scale(0.8), 0.24);
  noShadow(shield);
}

export function createBeaconGhost(scene: Scene, marker: TransformNode, index: number, color: Color3) {
  const post = MeshBuilder.CreateCylinder(`beacon-ghost-${index}`, { height: 3.4, diameterTop: 0.1, diameterBottom: 0.26, tessellation: 12 }, scene);
  post.position.y = 1.7;
  post.parent = marker;
  post.material = material(scene, `beacon-ghost-mat-${index}`, color.scale(0.35), color.scale(0.9), 0.4);
}

/** Giant clam in a tide pool, holding a luminous pearl. */
export function createPearlClam(scene: Scene, parent: TransformNode, position: Vector3, index: number) {
  const node = new TransformNode(`pearl-clam-${index}`, scene);
  node.position = position.clone();
  node.parent = parent;
  const shell = material(scene, "clam-shell", Color3.FromHexString("#d9cfc0"), undefined, 1, { roughness: 0.4, clearCoat: 0.6 });
  const lip = material(scene, "clam-lip", Color3.FromHexString("#5fb7b0"), new Color3(0.05, 0.25, 0.25), 1, { roughness: 0.3 });
  for (const side of [-1, 1]) {
    const half = MeshBuilder.CreateSphere("clam-half", { diameter: 1.1, segments: 16, slice: 0.5 }, scene);
    half.scaling.set(1, 0.45, 0.8);
    half.rotation.x = side > 0 ? -0.45 : Math.PI;
    half.position.set(0, 0.22, side * 0.05);
    half.parent = node;
    half.material = side > 0 ? shell : lip;
  }
  const pearl = MeshBuilder.CreateSphere("pearl", { diameter: 0.3, segments: 16 }, scene);
  pearl.position.set(0, 0.32, 0.05);
  pearl.parent = node;
  pearl.material = material(scene, "pearl-mat", new Color3(0.95, 0.92, 1), new Color3(0.9, 1.4, 1.6), 1, { metallic: 0.2, roughness: 0.08, clearCoat: 1 });
  noShadow(pearl);
  const glow = new PointLight("pearl-light", new Vector3(0, 0.6, 0), scene);
  glow.diffuse = new Color3(0.6, 1, 1);
  glow.intensity = 6;
  glow.range = 5;
  glow.parent = node;
  return node;
}
