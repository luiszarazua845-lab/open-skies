// Development-only model viewer: /dev/viewer.html?ship=kestrel&gear=1&throttle=0.6&cam=0.9,1.2,16,0,0,0
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Scene } from "@babylonjs/core/scene";
import { assets } from "../game/assets";
import { createRenderRig, naturalSurface, noShadow, unlit } from "../game/realism";
import { createShip, getRig, type ShipStyle } from "../game/ship";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, adaptToDeviceRatio: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0, 0, 0, 1);
const cam = (q.get("cam") ?? "0.9,1.15,17,0,0,0").split(",").map(Number);
const camera = new ArcRotateCamera("cam", cam[0], cam[1], cam[2], new Vector3(cam[3], cam[4], cam[5]), scene);
camera.minZ = 0.1;
camera.maxZ = 1200;
camera.fov = 0.7;

const ambient = new HemisphericLight("amb", new Vector3(0.2, 1, -0.2), scene);
ambient.intensity = 0.3;
const rig = createRenderRig(scene, camera);
rig.sun.intensity = 3.4;
rig.sun.direction = new Vector3(-0.5, -0.45, 0.6).normalize();
rig.sun.position = rig.sun.direction.scale(-70);
scene.environmentIntensity = 0.7;

const sky = MeshBuilder.CreateSphere("sky", { diameter: 600, segments: 24, sideOrientation: 1 }, scene);
const skyMat = unlit(scene, "skymat", Color3.Black());
skyMat.emissiveTexture = new Texture(assets.nebula, scene, false, false);
skyMat.emissiveTexture.level = 0.45;
sky.material = skyMat;
sky.infiniteDistance = true;
noShadow(sky);

if (q.get("floor")) {
  const floor = MeshBuilder.CreateGround("floor", { width: 60, height: 60 }, scene);
  floor.material = naturalSurface(scene, "floor", assets.terrain.regolith, new Color3(0.8, 0.8, 0.82), 8);
  floor.receiveShadows = true;
}

const root = new TransformNode("root", scene);
const styles = (q.get("ship") ?? "all").split(",");
const throttle = Number(q.get("throttle") ?? 0.5);
const gear = Number(q.get("gear") ?? 0);
const plasma = Number(q.get("plasma") ?? 0);
const hatch = Number(q.get("hatch") ?? 0);
const damaged = q.get("damaged") === "1";
const placements: Array<{ style: ShipStyle; x: number; z: number; scale: number; gear: number }> = [];
if (styles.includes("all")) {
  placements.push({ style: "kestrel", x: -7, z: 0, scale: 1, gear: 1 }, { style: "kestrel", x: 7, z: 0, scale: 1, gear: 0 }, { style: "vorthak", x: 0, z: 9, scale: 1, gear: 0 }, { style: "vorthak", x: 7, z: 9, scale: 0.6, gear: 0 }, { style: "lumen", x: 0, z: -8, scale: 1, gear: 0 });
} else {
  for (const s of styles) placements.push({ style: s as ShipStyle, x: 0, z: 0, scale: 1, gear });
}
const ships = placements.map((p) => {
  const ship = createShip(scene, root, { style: p.style, damaged });
  ship.position.set(p.x, p.gear ? 1.42 : 0, p.z);
  ship.scaling.setAll(p.scale);
  const r = getRig(ship)!;
  r.setThrottle(p.style === "lumen" ? 0 : throttle);
  r.setGear(p.gear);
  r.setPlasma(plasma);
  r.setHatch(hatch);
  return r;
});
const hide = (q.get("hide") ?? "").split(",");
for (const mesh of root.getChildMeshes(false)) {
  if (hide.includes("outer") && mesh.name === "flame-outer") mesh.setEnabled(false);
  if (hide.includes("core") && mesh.name === "flame-core") mesh.setEnabled(false);
  if (hide.includes("throat") && mesh.name === "bell-throat") mesh.setEnabled(false);
  if (hide.includes("shell") && mesh.name === "bell-shell") mesh.setEnabled(false);
}
if (hide.includes("plume")) for (const ps of scene.particleSystems) ps.stop();
rig.registerShadows(root.getChildMeshes(false) as never);
rig.captureEnvironment([sky], 0.7);

const t0 = performance.now();
scene.onBeforeRenderObservable.add(() => {
  const t = (performance.now() - t0) / 1000;
  for (const r of ships) r.update(t);
  if (q.get("spin")) camera.alpha += 0.004;
});
engine.runRenderLoop(() => scene.render());
addEventListener("resize", () => engine.resize());
(window as unknown as { __ready: boolean }).__ready = true;
