// Small models used by the surface missions: the explorer, swarm creatures, collectibles and structures.
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Scene } from "@babylonjs/core/scene";
import { noShadow, pbr, type SurfaceOptions } from "./realism";

export const CYAN = Color3.FromHexString("#31dce8");
export const TEAL = Color3.FromHexString("#12bfc4");
export const AMBER = Color3.FromHexString("#ff9b4a");
export const CORAL = Color3.FromHexString("#ff655d");

export function material(scene: Scene, name: string, diffuse: Color3, emissive?: Color3, alpha = 1, options: SurfaceOptions = {}) {
  return pbr(scene, name, diffuse, { roughness: 0.55, ...options, emissive: emissive ?? Color3.Black(), alpha });
}

export function createExplorer(scene: Scene, parent: TransformNode) {
  const explorer = new TransformNode("explorer", scene);
  explorer.parent = parent;
  const suit = material(scene, "explorer-suit", Color3.FromHexString("#d9d6cf"), undefined, 1, { roughness: 0.82 });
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
  const pack = MeshBuilder.CreateBox("explorer-pack", { width: 0.55, height: 0.78, depth: 0.3 }, scene);
  pack.position.set(0, 1.12, -0.31);
  pack.parent = explorer;
  pack.material = trim;
  const chest = MeshBuilder.CreateBox("suit-pressure-harness", { width: 0.52, height: 0.11, depth: 0.1 }, scene);
  chest.position.set(0, 1.27, 0.35);
  chest.parent = explorer;
  chest.material = joint;
  for (const side of [-1, 1]) {
    const limb = MeshBuilder.CreateCylinder(`explorer-leg-${side}`, { height: 0.72, diameter: 0.23, tessellation: 16 }, scene);
    limb.position.set(side * 0.18, 0.38, 0);
    limb.parent = explorer;
    limb.material = suit;
    const shoulder = MeshBuilder.CreateSphere(`shoulder-plating-${side}`, { diameter: 0.29, segments: 14 }, scene);
    shoulder.position.set(side * 0.4, 1.35, 0);
    shoulder.parent = explorer;
    shoulder.material = suit;
    const boot = MeshBuilder.CreateBox(`magnetic-boot-${side}`, { width: 0.26, height: 0.18, depth: 0.34 }, scene);
    boot.position.set(side * 0.19, 0.1, 0.09);
    boot.parent = explorer;
    boot.material = joint;
  }
  const shadow = MeshBuilder.CreateDisc("explorer-contact-shadow", { radius: 0.65, tessellation: 20 }, scene);
  shadow.rotation.x = Math.PI / 2;
  shadow.position.y = 0.015;
  shadow.parent = explorer;
  shadow.material = material(scene, "explorer-shadow", Color3.Black(), Color3.Black(), 0.22);
  noShadow(shadow);
  return explorer;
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
