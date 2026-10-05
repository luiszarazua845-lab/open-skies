import type { Engine } from "@babylonjs/core/Engines/engine";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { Light } from "@babylonjs/core/Lights/light";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { assets } from "./assets";
import { AudioManager } from "./AudioManager";
import { DESTINATIONS, MISSION_COPY, MISSION_TARGETS, type Destination, type DestinationId } from "./gameData";
import { InputManager } from "./InputManager";
import {
  atmosphereMaterial,
  createRenderRig,
  createRock,
  createSkyDome,
  createTerrain,
  earthTextures,
  fbm,
  naturalSurface,
  noShadow,
  pbr,
  ridged,
  smoothstep,
  unlit,
  type RenderRig,
  type SurfaceOptions,
} from "./realism";

export type GameHandle = {
  scene: Scene;
  dispose(): void;
};

type GameMode = "menu" | "space" | "repair" | "explore" | "cave" | "battle" | "earth" | "complete";
type UiRefs = {
  root: HTMLDivElement;
  menu: HTMLElement;
  hud: HTMLElement;
  missionTag: HTMLElement;
  missionTitle: HTMLElement;
  objective: HTMLElement;
  location: HTMLElement;
  status: HTMLElement;
  hullFill: HTMLElement;
  hullValue: HTMLElement;
  prompt: HTMLElement;
  message: HTMLElement;
  actionPrimary: HTMLElement;
  actionSecondary: HTMLElement;
  compass: HTMLElement;
  completion: HTMLElement;
  sound: HTMLButtonElement;
};

type Enemy = {
  root: TransformNode;
  body: Mesh;
  health: number;
  phase: number;
};

type Projectile = {
  mesh: Mesh;
  velocity: Vector3;
  life: number;
};

type BuildSite = {
  marker: TransformNode;
  position: Vector3;
  built: boolean;
};

const CYAN = Color3.FromHexString("#31dce8");
const TEAL = Color3.FromHexString("#12bfc4");
const AMBER = Color3.FromHexString("#ff9b4a");
const CORAL = Color3.FromHexString("#ff655d");
const NAVY = Color3.FromHexString("#07111d");
const WHITE = Color3.FromHexString("#e9f4f4");
const DARK = Color3.FromHexString("#111a24");

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function material(scene: Scene, name: string, diffuse: Color3, emissive?: Color3, alpha = 1, options: SurfaceOptions = {}) {
  return pbr(scene, name, diffuse, { roughness: 0.55, ...options, emissive: emissive ?? Color3.Black(), alpha });
}

function terrainMaterial(scene: Scene, name: string, url: string, tint: Color3, repetitions = 5) {
  return naturalSurface(scene, name, url, tint, repetitions);
}

function texturedSky(scene: Scene, name: string, brightness: number) {
  // Emissive textures add to emissiveColor, so brightness is controlled by the texture level.
  const mat = unlit(scene, name, Color3.Black());
  mat.emissiveTexture = new Texture(assets.nebula, scene, false, false);
  mat.emissiveTexture.level = brightness;
  return mat;
}

function setMaterial(node: TransformNode, mat: PBRMaterial) {
  node.getChildMeshes(false).forEach((mesh) => {
    mesh.material = mat;
  });
}

function createShip(scene: Scene, parent: TransformNode, damaged = false) {
  const ship = new TransformNode("kestrel-ship", scene);
  ship.parent = parent;

  const hullMat = material(scene, "ship-hull", damaged ? Color3.FromHexString("#7a736c") : Color3.FromHexString("#d7dadc"), undefined, 1, {
    metallic: 0.12,
    roughness: damaged ? 0.62 : 0.38,
    clearCoat: damaged ? 0 : 0.6,
  });
  const darkMat = material(scene, "ship-trim", Color3.FromHexString("#23272b"), undefined, 1, { metallic: 0.9, roughness: 0.42 });
  const glassMat = material(scene, "ship-glass", Color3.FromHexString("#0a1a24"), CYAN.scale(0.05), 1, { metallic: 0.1, roughness: 0.04, clearCoat: 1 });
  const engineMat = material(scene, "ship-engine", Color3.FromHexString("#1a0c05"), new Color3(4.2, 1.9, 0.7), 0.92, { roughness: 1 });
  const accentMat = material(scene, "ship-ceramic-accent", Color3.FromHexString("#9c4a2a"), undefined, 1, { roughness: 0.7 });

  const hull = MeshBuilder.CreateBox("ship-hull", { width: 2.2, height: 0.55, depth: 4.4 }, scene);
  hull.scaling.z = 0.88;
  hull.parent = ship;
  hull.material = hullMat;

  const nose = MeshBuilder.CreateCylinder("ship-nose", { height: 1.8, diameterTop: 0.05, diameterBottom: 1.7, tessellation: 4 }, scene);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.z = Math.PI / 4;
  nose.position.z = 2.7;
  nose.parent = ship;
  nose.material = hullMat;

  const cockpit = MeshBuilder.CreateSphere("cockpit", { diameter: 1.25, segments: 24 }, scene);
  cockpit.scaling.set(0.75, 0.42, 1.2);
  cockpit.position.set(0, 0.52, 0.75);
  cockpit.parent = ship;
  cockpit.material = glassMat;

  const spine = MeshBuilder.CreateBox("dorsal-spine", { width: 0.18, height: 0.1, depth: 1.35 }, scene);
  spine.position.set(0, 0.35, -1.17);
  spine.parent = ship;
  spine.material = accentMat;

  for (let index = 0; index < 4; index += 1) {
    const vent = MeshBuilder.CreateBox(`heat-vent-${index}`, { width: 0.47, height: 0.025, depth: 0.08 }, scene);
    vent.position.set(0, 0.33, -0.9 - index * 0.27);
    vent.parent = ship;
    vent.material = darkMat;
  }

  for (const side of [-1, 1]) {
    const wing = MeshBuilder.CreateBox(`wing-${side}`, { width: 2.5, height: 0.16, depth: 2.6 }, scene);
    wing.position.set(side * 1.7, -0.08, -0.1);
    wing.rotation.y = side * 0.2;
    wing.parent = ship;
    wing.material = hullMat;

    const wingAccent = MeshBuilder.CreateBox(`wing-warning-stripe-${side}`, { width: 1.25, height: 0.025, depth: 0.13 }, scene);
    wingAccent.position.set(side * 2.05, 0.015, 0.55);
    wingAccent.rotation.y = side * 0.2;
    wingAccent.parent = ship;
    wingAccent.material = accentMat;

    const tip = MeshBuilder.CreateBox(`wing-tip-${side}`, { width: 0.3, height: 0.28, depth: 1.8 }, scene);
    tip.position.set(side * 2.85, 0.02, -0.25);
    tip.parent = ship;
    tip.material = darkMat;

    const engine = MeshBuilder.CreateCylinder(`engine-${side}`, { height: 1.35, diameter: 0.55, tessellation: 32 }, scene);
    engine.rotation.x = Math.PI / 2;
    engine.position.set(side * 0.75, -0.08, -2.2);
    engine.parent = ship;
    engine.material = darkMat;

    const flame = MeshBuilder.CreateCylinder(`flame-${side}`, { height: 0.75, diameterTop: 0.34, diameterBottom: 0.04, tessellation: 24 }, scene);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(side * 0.75, -0.08, -3.08);
    flame.parent = ship;
    flame.material = engineMat;
    noShadow(flame);
  }

  if (damaged) {
    ship.rotation.z = -0.09;
    const smoke = MeshBuilder.CreateSphere("damage-core", { diameter: 0.6, segments: 8 }, scene);
    smoke.scaling.y = 1.8;
    smoke.position.set(-0.75, 0.9, -1.5);
    smoke.parent = ship;
    smoke.material = material(scene, "damage-glow", CORAL.scale(0.28), new Color3(2.4, 0.6, 0.25), 0.7);
    noShadow(smoke);
  }
  return ship;
}

function createExplorer(scene: Scene, parent: TransformNode) {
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

function createAlien(scene: Scene, parent: TransformNode, index: number) {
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
  return { root: alien, body, health: 2, phase: index * 0.9 } satisfies Enemy;
}

function createCrystal(scene: Scene, parent: TransformNode, position: Vector3, scale: number, color = CYAN) {
  const crystal = MeshBuilder.CreateCylinder("crystal", { height: 2.3 * scale, diameterTop: 0.08, diameterBottom: 0.62 * scale, tessellation: 5 }, scene);
  crystal.position = position.clone();
  crystal.position.y = 1.1 * scale;
  crystal.rotation.z = 0.16 * Math.sin(position.x);
  crystal.parent = parent;
  crystal.material = material(scene, "crystal-mat", color.scale(0.5), color.scale(0.55), 0.88, { roughness: 0.08, clearCoat: 1 });
  return crystal;
}

function createRing(scene: Scene, parent: TransformNode, position: Vector3, radius: number, color: Color3) {
  const ring = MeshBuilder.CreateTorus("objective-ring", { diameter: radius * 2, thickness: 0.08, tessellation: 48 }, scene);
  ring.rotation.x = Math.PI / 2;
  ring.position = position.clone();
  ring.position.y += 0.06;
  ring.parent = parent;
  ring.material = material(scene, "objective-ring-mat", color.scale(0.5), color.scale(1.6));
  noShadow(ring);
  return ring;
}

function createLandingShadow(_scene: Scene, _parent: TransformNode, _position: Vector3) {
  // Real-time sun shadows now ground the ship; the old painted disc is no longer needed.
}

function createHud(): UiRefs {
  const root = document.createElement("div");
  root.id = "game-ui";
  root.innerHTML = `
    <div class="cosmic-backdrop" style="background-image:url('${assets.nebula}')"></div>
    <section class="launch-screen" data-ui="menu">
      <div class="launch-grid"></div>
      <div class="launch-copy">
        <div class="brand-lockup"><img src="${assets.emblem}" alt="Open Skies ship emblem" /><span>WANDERLIGHT / FLIGHT PROGRAM</span></div>
        <p class="eyebrow">AN ORIGINAL SPACE-SURVIVAL ADVENTURE</p>
        <h1>OPEN<br/><em>SKIES</em></h1>
        <p class="launch-deck">Cross an uncharted system. Repair what breaks. Build below the storm. Clear the path home.</p>
        <button class="launch-button" type="button" data-start><span>BEGIN EXPEDITION</span><b>01</b></button>
        <div class="mission-strip"><span>4 STORY MISSIONS</span><span>6 WORLDS</span><span>TOUCH + KEYBOARD</span></div>
      </div>
      <aside class="flight-brief">
        <span class="brief-index">OS–27</span>
        <p>FLIGHT DIRECTIVE</p>
        <strong>FRESNO<br/>RETURN VECTOR</strong>
        <small>Departure clearance granted. Stellar entry prohibited.</small>
      </aside>
    </section>
    <section class="game-hud is-hidden" data-ui="hud">
      <header class="top-telemetry">
        <div class="game-brand"><span class="brand-mark"></span><div><b>OPEN SKIES</b><small data-ui="location">WANDERLIGHT SYSTEM</small></div></div>
        <div class="hull-readout"><span>HULL INTEGRITY</span><div class="meter"><i data-ui="hull-fill"></i></div><b data-ui="hull-value">100%</b></div>
      </header>
      <aside class="mission-card">
        <div class="mission-label"><span data-ui="mission-tag">MISSION 01</span><i></i></div>
        <h2 data-ui="mission-title">FALLEN ORBIT</h2>
        <p data-ui="objective">Reach Aurelia.</p>
        <div class="mission-status" data-ui="status">DRIVE CELLS 0 / 3</div>
      </aside>
      <div class="compass" data-ui="compass"><i></i><span>N</span><b>OBJECTIVE</b></div>
      <div class="proximity" data-ui="prompt"></div>
      <div class="mission-message" data-ui="message"></div>
      <div class="control-hint"><span>WASD / ARROWS</span><b>MOVE</b><span>E</span><b>INTERACT</b><span>SPACE</span><b>ACTION</b></div>
      <div class="touch-controls" aria-label="Touch game controls">
        <div class="dpad">
          <button type="button" data-hold="up" aria-label="Move up">▲</button>
          <button type="button" data-hold="left" aria-label="Move left">◀</button>
          <button type="button" data-hold="right" aria-label="Move right">▶</button>
          <button type="button" data-hold="down" aria-label="Move down">▼</button>
        </div>
        <div class="action-pad">
          <button type="button" class="secondary-action" data-tap="pulse" aria-label="Pulse action"><span>△</span><b data-ui="action-secondary">PULSE</b></button>
          <button type="button" class="primary-action" data-tap="interact" aria-label="Primary action"><span>○</span><b data-ui="action-primary">LAND</b></button>
          <button type="button" class="fire-action" data-tap="fire" aria-label="Fire action"><span>✦</span><b>FIRE</b></button>
        </div>
      </div>
      <div class="rotate-notice">ROTATE FOR WIDER FLIGHT VIEW</div>
    </section>
    <button class="sound-toggle" type="button" data-ui="sound" aria-label="Toggle game sound" title="Toggle music and sound effects">◖)) SOUND ON</button>
    <section class="completion-screen is-hidden" data-ui="completion">
      <div class="completion-orbit"></div>
      <p>EXPEDITION COMPLETE</p>
      <h2>WELCOME<br/><em>HOME</em></h2>
      <div class="landing-stamp"><b>FRESNO SPACEPORT</b><span>CALIFORNIA · EARTH</span></div>
      <p class="completion-copy">The colony route is secure. The undercaves are holding. Wanderlight Control confirms your landing.</p>
      <button type="button" onclick="window.location.reload()">FLY AGAIN</button>
    </section>
  `;
  document.body.appendChild(root);

  const find = (name: string) => root.querySelector<HTMLElement>(`[data-ui="${name}"]`)!;
  return {
    root,
    menu: find("menu"),
    hud: find("hud"),
    missionTag: find("mission-tag"),
    missionTitle: find("mission-title"),
    objective: find("objective"),
    location: find("location"),
    status: find("status"),
    hullFill: find("hull-fill"),
    hullValue: find("hull-value"),
    prompt: find("prompt"),
    message: find("message"),
    actionPrimary: find("action-primary"),
    actionSecondary: find("action-secondary"),
    compass: find("compass"),
    completion: find("completion"),
    sound: find("sound") as HTMLButtonElement,
  };
}

class GameWorld {
  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: ArcRotateCamera;
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly ui: UiRefs;
  private readonly demo: boolean;
  private root: TransformNode;
  private mode: GameMode = "menu";
  private missionIndex = 0;
  private hull = 68;
  private playerHealth = 100;
  private player: TransformNode | null = null;
  private damagedShip: TransformNode | null = null;
  private nearbyDestination: Destination | null = null;
  private destinationMeshes = new Map<DestinationId, Mesh>();
  private collectibles: TransformNode[] = [];
  private buildSites: BuildSite[] = [];
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private salvage = 0;
  private bracesBuilt = 0;
  private survivalTimer = 0;
  private fireCooldown = 0;
  private boostTimer = 0;
  private modeTime = 0;
  private messageTime = 0;
  private lastLocation = "WANDERLIGHT SYSTEM";
  private landedOn: Destination | null = null;
  private uiRemovers: Array<() => void> = [];
  private rig: RenderRig;
  private ambient: HemisphericLight;
  private skyMeshes: Mesh[] = [];
  private helmetLamp = false;

  constructor(scene: Scene, canvas: HTMLCanvasElement, camera: ArcRotateCamera, rig: RenderRig, ambient: HemisphericLight) {
    this.scene = scene;
    this.rig = rig;
    this.ambient = ambient;
    this.canvas = canvas;
    this.camera = camera;
    this.root = new TransformNode("world-root", scene);
    this.input = new InputManager();
    this.audio = new AudioManager();
    this.ui = createHud();
    this.input.bindControls(this.ui.root);
    this.demo = new URLSearchParams(window.location.search).has("demo");

    const syncSoundUi = () => {
      this.ui.sound.textContent = this.audio.isEnabled ? "◖)) SOUND ON" : "◖)) SOUND OFF";
      this.ui.sound.setAttribute("aria-pressed", String(this.audio.isEnabled));
    };
    syncSoundUi();
    const toggleSound = () => {
      this.audio.toggle();
      syncSoundUi();
    };
    this.ui.sound.addEventListener("click", toggleSound);
    this.uiRemovers.push(() => this.ui.sound.removeEventListener("click", toggleSound));

    const startButton = this.ui.root.querySelector<HTMLElement>("[data-start]")!;
    const start = () => {
      this.audio.unlock();
      this.start();
    };
    startButton.addEventListener("click", start);
    this.uiRemovers.push(() => startButton.removeEventListener("click", start));

    this.buildMenuScene();
    if (this.demo) {
      const requestedMode = new URLSearchParams(window.location.search).get("demo");
      const demoMode = requestedMode === "repair" || requestedMode === "cave" || requestedMode === "earth" ? requestedMode : "battle";
      this.missionIndex = demoMode === "earth" ? 3 : demoMode === "cave" ? 1 : demoMode === "battle" ? 2 : 0;
      this.start();
      this.enterMode(demoMode);
    }
  }

  private resetRoot() {
    this.root.dispose(false, true);
    this.root = new TransformNode("world-root", this.scene);
    this.player = null;
    this.damagedShip = null;
    this.nearbyDestination = null;
    this.destinationMeshes.clear();
    this.collectibles = [];
    this.buildSites = [];
    this.enemies = [];
    this.projectiles = [];
    this.modeTime = 0;
    this.fireCooldown = 0;
    this.skyMeshes = [];
    this.helmetLamp = false;
  }

  private setLighting(preset: {
    sun: number;
    ambient: number;
    ambientColor: string;
    env: number;
    sunColor?: string;
    sunDirection?: Vector3;
  }) {
    const { sun } = this.rig;
    sun.intensity = preset.sun;
    sun.setEnabled(preset.sun > 0);
    sun.diffuse = Color3.FromHexString(preset.sunColor ?? "#fff4e6");
    sun.direction = (preset.sunDirection ?? new Vector3(-0.45, -0.75, 0.5)).normalize();
    sun.position = sun.direction.scale(-70);
    this.ambient.intensity = preset.ambient;
    this.ambient.diffuse = Color3.FromHexString(preset.ambientColor);
    this.ambient.groundColor = Color3.FromHexString(preset.ambientColor).scale(0.25);
    this.scene.environmentIntensity = preset.env;
  }

  /** After a world is built: real shadows for everything solid, reflections from its sky. */
  private finishWorld() {
    this.rig.registerShadows(this.root.getChildMeshes(false) as Mesh[]);
    this.rig.captureEnvironment(this.skyMeshes, this.scene.environmentIntensity);
  }

  private start() {
    this.ui.menu.classList.add("is-hidden");
    this.ui.root.querySelector<HTMLElement>(".cosmic-backdrop")?.classList.add("is-hidden");
    this.ui.hud.classList.remove("is-hidden");
    this.canvas.focus();
    this.enterMode("space");
    this.flash("FLIGHT SYSTEMS ONLINE", 2.4);
  }

  private buildMenuScene() {
    this.setLighting({ sun: 3.4, ambient: 0.12, ambientColor: "#8fb4d8", env: 0.9, sunColor: "#ffe9d2", sunDirection: new Vector3(-0.7, -0.35, 0.6) });
    const sky = MeshBuilder.CreateSphere("menu-sky", { diameter: 500, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
    const skyMat = texturedSky(this.scene, "menu-sky-mat", 0.55);
    sky.material = skyMat;
    sky.infiniteDistance = true;
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);
    const ship = createShip(this.scene, this.root);
    ship.position.set(5, 0, 0);
    ship.rotation.set(0.2, -0.55, -0.08);
    ship.scaling.setAll(1.65);
    this.player = ship;
    this.camera.alpha = -0.55;
    this.camera.beta = 1.15;
    this.camera.radius = 13;
    this.camera.setTarget(new Vector3(4, 0, 0));
    this.finishWorld();
  }

  private enterMode(mode: GameMode, destination?: Destination) {
    this.mode = mode;
    this.audio.setEngineActive(mode === "space" || mode === "earth");
    this.landedOn = destination ?? this.landedOn;
    this.resetRoot();
    switch (mode) {
      case "space":
        this.buildSpace();
        break;
      case "repair":
        this.buildRepairWorld();
        break;
      case "explore":
        this.buildExploreWorld(destination!);
        break;
      case "cave":
        this.buildCaveWorld();
        break;
      case "battle":
        this.buildBattleWorld();
        break;
      case "earth":
        this.buildEarthWorld();
        break;
      case "complete":
        this.completeGame();
        break;
      default:
        break;
    }
    if (this.player) {
      this.camera.setTarget(this.player.position.add(new Vector3(0, mode === "space" ? 0 : 0.7, 0)));
    }
    if (this.helmetLamp && this.player) {
      const lamp = new SpotLight("helmet-lamp", new Vector3(0, 1.9, 0.3), new Vector3(0, -0.45, 1), Math.PI / 2.6, 6, this.scene);
      lamp.diffuse = Color3.FromHexString("#fff3df");
      lamp.intensity = 220;
      lamp.parent = this.player;
      const fill = new PointLight("helmet-fill", new Vector3(0, 2.6, -1.2), this.scene);
      fill.diffuse = Color3.FromHexString("#cfe8ff");
      fill.intensity = 14;
      fill.parent = this.player;
    }
    if (mode !== "complete") this.finishWorld();
    this.updateMissionUi();
  }

  private buildSpace() {
    this.lastLocation = "WANDERLIGHT SYSTEM";
    this.scene.clearColor = new Color4(0, 0, 0, 1);
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 0.94;
    this.camera.radius = 31;

    // In vacuum the only real light is the star: no sky fill, hard terminators on every world.
    this.setLighting({ sun: 0, ambient: 0.16, ambientColor: "#9fb7d6", env: 0.7 });

    const sky = MeshBuilder.CreateSphere("milky-way", { diameter: 600, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
    const skyMat = texturedSky(this.scene, "milky-way-mat", 0.22);
    sky.material = skyMat;
    sky.infiniteDistance = true;
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);

    // HDR emissive values above 1.0 feed the bloom pass so the star actually dazzles.
    const star = MeshBuilder.CreateSphere("forbidden-star", { diameter: 9, segments: 48 }, this.scene);
    star.parent = this.root;
    const starMat = unlit(this.scene, "star", new Color3(1.5, 0.55, 0.1));
    starMat.emissiveTexture = new Texture(assets.terrain.regolith, this.scene, false, false);
    starMat.emissiveTexture.level = 0.3;
    star.material = starMat;
    noShadow(star);
    this.skyMeshes.push(star);
    const corona = MeshBuilder.CreateSphere("stellar-corona", { diameter: 12.5, segments: 32 }, this.scene);
    corona.parent = this.root;
    corona.material = atmosphereMaterial(this.scene, "stellar-corona-material", new Color3(1.6, 0.6, 0.15), 1);
    noShadow(corona);
    const starLight = new PointLight("star-light", Vector3.Zero(), this.scene);
    starLight.diffuse = Color3.FromHexString("#ffe2bf");
    starLight.intensity = 2600;
    starLight.falloffType = Light.FALLOFF_PHYSICAL;
    starLight.parent = this.root;

    const dustMat = unlit(this.scene, "star-dust-mat", new Color3(1.6, 1.7, 1.9));
    for (let i = 0; i < 90; i += 1) {
      const angle = i * 2.39996;
      const radius = 16 + ((i * 17) % 34);
      const dust = MeshBuilder.CreateSphere(`star-dust-${i}`, { diameter: i % 7 === 0 ? 0.08 : 0.04, segments: 3 }, this.scene);
      dust.position.set(Math.cos(angle) * radius, ((i * 13) % 9) - 4, Math.sin(angle) * radius);
      dust.parent = this.root;
      dust.material = dustMat;
      noShadow(dust);
    }

    const missionTarget = MISSION_TARGETS[this.missionIndex];
    DESTINATIONS.forEach((destination, index) => {
      const body = MeshBuilder.CreateSphere(`body-${destination.id}`, { diameter: destination.radius * 2, segments: 64 }, this.scene);
      body.position = destination.position.clone();
      body.parent = this.root;
      if (destination.id !== "earth") {
        const terrain = destination.type === "MOON" ? assets.terrain.regolith : assets.terrain.basalt;
        const planetMat = terrainMaterial(this.scene, `planet-${destination.id}`, terrain, destination.color.scale(2.4), 2);
        planetMat.roughness = 0.95;
        body.material = planetMat;
      } else {
        const { surface, clouds: cloudTexture } = earthTextures(this.scene);
        const earthMat = material(this.scene, "earth-surface", Color3.White(), undefined, 1, { roughness: 0.55 });
        earthMat.albedoTexture = surface;
        body.material = earthMat;
        const clouds = MeshBuilder.CreateSphere("earth-clouds", { diameter: destination.radius * 2.03, segments: 64 }, this.scene);
        clouds.parent = body;
        const cloudMat = material(this.scene, "earth-atmosphere-clouds", Color3.White(), undefined, 1, { roughness: 1 });
        cloudMat.albedoTexture = cloudTexture;
        cloudMat.useAlphaFromAlbedoTexture = true;
        cloudMat.transparencyMode = 2;
        clouds.material = cloudMat;
        noShadow(clouds);
      }
      this.destinationMeshes.set(destination.id, body);

      const atmosphere = MeshBuilder.CreateSphere(`atmosphere-${destination.id}`, { diameter: destination.radius * 2.12, segments: 48 }, this.scene);
      atmosphere.position = destination.position.clone();
      atmosphere.parent = this.root;
      const airless = destination.type === "MOON";
      const limb = destination.id === "earth" ? new Color3(0.35, 0.6, 1.2) : destination.accent;
      atmosphere.material = atmosphereMaterial(this.scene, `atmosphere-mat-${destination.id}`, limb, airless ? 0.12 : 0.55);
      noShadow(atmosphere);

      const orbit = MeshBuilder.CreateTorus(`orbit-${destination.id}`, { diameter: destination.position.length() * 2, thickness: 0.025, tessellation: 96 }, this.scene);
      orbit.rotation.x = Math.PI / 2;
      orbit.parent = this.root;
      orbit.material = material(this.scene, `orbit-mat-${index}`, Color3.Black(), CYAN.scale(0.22), 0.35);
      noShadow(orbit);

      if (destination.id === missionTarget) {
        const ring = createRing(this.scene, this.root, destination.position, destination.radius + 1.2, AMBER);
        ring.position.y = 0;
      }

      if (destination.id === "nereid") {
        const moon = MeshBuilder.CreateSphere("nereid-moonlet", { diameter: 0.65, segments: 24 }, this.scene);
        moon.parent = body;
        moon.position.set(2.7, 0.4, 0);
        moon.material = terrainMaterial(this.scene, "nereid-moonlet-mat", assets.terrain.regolith, WHITE.scale(0.7), 1);
      }
    });

    const ship = createShip(this.scene, this.root);
    const departure = this.missionIndex === 0 ? new Vector3(0, 0.7, -13) : DESTINATIONS[Math.max(0, this.missionIndex - 1)].position.scale(0.78);
    ship.position = departure;
    ship.rotation.y = Math.PI;
    this.player = ship;
    this.hull = this.missionIndex === 0 ? 68 : 100;
    this.ui.actionPrimary.textContent = "LAND";
    this.ui.actionSecondary.textContent = "PULSE";
  }

  private createSurfaceBase(color: Color3, accent: Color3, textureUrl: string, cavern = false) {
    const haze = cavern ? Color3.FromHexString("#050c0e") : Color3.Lerp(color.scale(0.9), Color3.FromHexString("#8a929a"), 0.35);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = cavern ? 0.03 : 0.0095;
    this.scene.fogColor = haze;
    this.scene.clearColor = Color4.FromColor3(haze, 1);

    // Low, warm sun raking across the ground gives long shadows and readable relief.
    this.setLighting(
      cavern
        ? { sun: 1.6, ambient: 0.85, ambientColor: "#6fb3b4", env: 0.3, sunColor: "#9fd8d8", sunDirection: new Vector3(0.1, -1, 0.25) }
        : { sun: 3.4, ambient: 0.55, ambientColor: Color3.Lerp(color, WHITE, 0.4).toHexString(), env: 0.55, sunColor: "#ffe7cf", sunDirection: new Vector3(-0.55, -0.55, 0.62) },
    );

    const seed = textureUrl.length + Math.round(color.r * 100);
    const groundMat = terrainMaterial(this.scene, "ground-surface", textureUrl, Color3.FromHexString("#c9cdd0"), 14);
    const ground = createTerrain(this.scene, "textured-surface", 160, 160, 180, (x, z) => {
      const r = Math.hypot(x, z);
      // Keep the walkable basin flat, then rise into ridged, eroded highlands.
      const rim = smoothstep(cavern ? 21 : 26, cavern ? 30 : 60, r);
      const mountains = ridged(x * 0.028, z * 0.028, 5, seed) * (cavern ? 26 : 30);
      const rolling = fbm(x * 0.05, z * 0.05, 4, seed + 3) * 4;
      const ripple = (fbm(x * 0.35, z * 0.35, 2, seed + 9) - 0.5) * 0.12 * smoothstep(8, 22, r);
      return rim * (mountains + rolling) + ripple;
    });
    ground.parent = this.root;
    ground.material = groundMat;
    noShadow(ground);

    const rubbleMat = terrainMaterial(this.scene, "terrain-rubble", textureUrl, Color3.FromHexString("#a1a6a8"), 1);

    if (!cavern) {
      const sky = MeshBuilder.CreateSphere("distant-nebula-sky", { diameter: 420, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
      sky.parent = this.root;
      const skyMat = texturedSky(this.scene, "sky-panorama", 0.45);
      sky.material = skyMat;
      sky.infiniteDistance = true;
      noShadow(sky);
      this.skyMeshes.push(sky);
    } else {
      // A rock ceiling: the cave is now actually enclosed.
      // Heights hang downward once flipped: stalactite-like drapes over the basin.
      const roof = createTerrain(this.scene, "cave-ceiling", 120, 120, 90, (x, z) => ridged(x * 0.09, z * 0.09, 4, seed + 5) * 6);
      roof.rotation.x = Math.PI;
      roof.position.y = 24;
      roof.parent = this.root;
      roof.material = rubbleMat;
      noShadow(roof);
    }

    // Scattered weathered boulders, half-buried like real talus.
    for (let i = 0; i < 52; i += 1) {
      const angle = i * 2.39996;
      const radius = 6 + ((i * 7) % 26);
      const size = 0.25 + (i % 6) * 0.2 + (i % 11 === 0 ? 0.9 : 0);
      const rock = createRock(this.scene, `rock-${i}`, size, i + seed);
      rock.position.set(Math.cos(angle) * radius, size * 0.18, Math.sin(angle) * radius);
      rock.rotation.set((i * 0.17) % 0.4, i * 0.31, (i * 0.12) % 0.3);
      rock.parent = this.root;
      rock.material = rubbleMat;
    }
    // Fine gravel close to the player sells the scale.
    for (let i = 0; i < 70; i += 1) {
      const angle = i * 1.618 * Math.PI;
      const radius = 2 + ((i * 13) % 24);
      const pebble = createRock(this.scene, `pebble-${i}`, 0.06 + (i % 4) * 0.03, i * 3 + seed);
      pebble.position.set(Math.cos(angle) * radius, 0.02, Math.sin(angle) * radius);
      pebble.parent = this.root;
      pebble.material = rubbleMat;
      noShadow(pebble);
    }

    for (let i = 0; i < 13; i += 1) {
      const angle = i * 1.93;
      const radius = 9 + (i % 6) * 2.2;
      createCrystal(this.scene, this.root, new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius), 0.6 + (i % 3) * 0.28, accent);
    }

    if (cavern) {
      for (let i = 0; i < 14; i += 1) {
        const angle = (i / 14) * Math.PI * 2;
        const column = createRock(this.scene, `cave-wall-${i}`, 2.6, i * 7 + seed);
        column.scaling.set(1, 3.4, 1);
        column.position.set(Math.cos(angle) * 22, 3.4, Math.sin(angle) * 22);
        column.parent = this.root;
        column.material = rubbleMat;
      }
      // Cyan crystal glow is the only light underground.
      const caveGlow = new PointLight("crystal-glow", new Vector3(0, 4, 2), this.scene);
      caveGlow.diffuse = accent;
      caveGlow.intensity = 260;
      caveGlow.parent = this.root;
      this.helmetLamp = true;
    }
  }

  private buildRepairWorld() {
    this.lastLocation = "AURELIA / CRASH SITE";
    this.scene.clearColor = new Color4(0.04, 0.055, 0.075, 1);
    this.createSurfaceBase(Color3.FromHexString("#3d4853"), AMBER, assets.terrain.regolith);
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 1.05;
    this.camera.radius = 24;

    const ship = createShip(this.scene, this.root, true);
    ship.position.set(0, 0.62, 8);
    ship.rotation.y = 0.25;
    createLandingShadow(this.scene, this.root, ship.position);
    this.damagedShip = ship;

    const explorer = createExplorer(this.scene, this.root);
    explorer.position.set(0, 0, -2);
    this.player = explorer;

    [new Vector3(-8, 0, -4), new Vector3(7, 0, -5), new Vector3(6, 0, 6)].forEach((position, index) => {
      const cell = new TransformNode(`drive-cell-${index}`, this.scene);
      cell.position = position;
      cell.parent = this.root;
      const core = MeshBuilder.CreateCylinder(`cell-core-${index}`, { height: 0.9, diameter: 0.34, tessellation: 10 }, this.scene);
      core.position.y = 0.55;
      core.parent = cell;
      core.material = material(this.scene, `cell-mat-${index}`, Color3.FromHexString("#8f431e"), AMBER);
      createRing(this.scene, cell, Vector3.Zero(), 0.72, CYAN);
      this.collectibles.push(cell);
    });
    this.salvage = 0;
    this.ui.actionPrimary.textContent = "SALVAGE";
    this.ui.actionSecondary.textContent = "SCAN";
  }

  private buildExploreWorld(destination: Destination) {
    this.lastLocation = `${destination.name} / SURVEY ZONE`;
    this.createSurfaceBase(destination.color.scale(0.7), destination.accent, destination.type === "MOON" ? assets.terrain.regolith : assets.terrain.basalt);
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 1.03;
    this.camera.radius = 25;
    const ship = createShip(this.scene, this.root);
    ship.position.set(0, 0.6, 7);
    createLandingShadow(this.scene, this.root, ship.position);
    const explorer = createExplorer(this.scene, this.root);
    explorer.position.set(0, 0, -2);
    this.player = explorer;
    this.ui.actionPrimary.textContent = "BOARD";
    this.ui.actionSecondary.textContent = "SCAN";
    this.flash(`UNCHARTED WORLD: ${destination.name}`, 2.5);
  }

  private buildCaveWorld() {
    this.lastLocation = "55AX44-B / UNDERCAVES";
    this.createSurfaceBase(Color3.FromHexString("#132527"), CYAN, assets.terrain.cave, true);
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 1.0;
    this.camera.radius = 23;
    const explorer = createExplorer(this.scene, this.root);
    explorer.position.set(0, 0, -5);
    this.player = explorer;
    const ship = createShip(this.scene, this.root);
    ship.position.set(0, 0.6, 9);
    ship.scaling.setAll(0.86);
    createLandingShadow(this.scene, this.root, ship.position);

    [new Vector3(-7, 0, 2), new Vector3(0, 0, 5), new Vector3(7, 0, 2)].forEach((position, index) => {
      const marker = new TransformNode(`brace-site-${index}`, this.scene);
      marker.position = position;
      marker.parent = this.root;
      createRing(this.scene, marker, Vector3.Zero(), 1.5, CYAN);
      for (const side of [-1, 1]) {
        const ghost = MeshBuilder.CreateBox(`brace-ghost-${index}-${side}`, { width: 0.22, height: 2.2, depth: 0.22 }, this.scene);
        ghost.position.set(side * 0.9, 1.1, 0);
        ghost.parent = marker;
        ghost.material = material(this.scene, `brace-ghost-mat-${index}-${side}`, CYAN.scale(0.35), CYAN.scale(0.5), 0.36);
      }
      this.buildSites.push({ marker, position, built: false });
    });
    this.bracesBuilt = 0;
    this.survivalTimer = 0;
    this.ui.actionPrimary.textContent = "BUILD";
    this.ui.actionSecondary.textContent = "SHIELD";
  }

  private buildBattleWorld() {
    this.lastLocation = "55TGHT5-B / SWARM BASIN";
    this.createSurfaceBase(Color3.FromHexString("#2a3542"), CYAN, assets.terrain.basalt);
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 0.94;
    this.camera.radius = 21;
    const explorer = createExplorer(this.scene, this.root);
    explorer.position.set(0, 0, -6);
    this.player = explorer;
    const ship = createShip(this.scene, this.root);
    ship.position.set(0, 0.65, 9);
    ship.scaling.setAll(0.9);
    createLandingShadow(this.scene, this.root, ship.position);
    this.damagedShip = ship;

    for (let i = 0; i < 6; i += 1) {
      const alien = createAlien(this.scene, this.root, i);
      const angle = (i / 6) * Math.PI * 2 + 0.3;
      alien.root.position.set(Math.cos(angle) * (7.5 + (i % 2) * 2), 0, Math.sin(angle) * (7.5 + (i % 2) * 1.5));
      this.enemies.push(alien);
    }
    this.playerHealth = 100;
    this.ui.actionPrimary.textContent = "BOARD";
    this.ui.actionSecondary.textContent = "PULSE";
    this.flash("HOSTILE CONTACT — DEFEND THE ROUTE", 2.8);
  }

  private buildEarthWorld() {
    this.lastLocation = "EARTH / FRESNO SPACEPORT";
    const haze = Color3.FromHexString("#c9cfcf");
    this.scene.clearColor = Color4.FromColor3(haze, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.0075;
    this.scene.fogColor = haze;
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 1.1;
    this.camera.radius = 29;

    // Late-afternoon Central Valley light.
    this.setLighting({ sun: 3.6, ambient: 0.45, ambientColor: "#a9c6e8", env: 0.8, sunColor: "#fff1dc", sunDirection: new Vector3(-0.6, -0.5, 0.55) });
    const sky = createSkyDome(this.scene, "california-sky", Color3.FromHexString("#2f6db5"), haze, Color3.FromHexString("#6d6a5c"));
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);
    const sunDisc = MeshBuilder.CreateDisc("sun-disc", { radius: 7, tessellation: 32 }, this.scene);
    sunDisc.position = new Vector3(0.6, 0.5, -0.55).normalize().scale(180);
    sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    sunDisc.infiniteDistance = true;
    sunDisc.material = unlit(this.scene, "sun-disc-mat", new Color3(8, 7, 5.5));
    sunDisc.parent = this.root;
    noShadow(sunDisc);

    // Flat valley floor around the spaceport, Sierra Nevada foothills behind it.
    const ground = createTerrain(this.scene, "california-ground", 220, 220, 180, (x, z) => {
      const valley = Math.max(Math.abs(x) - 22, 0) * 0.6 + Math.max(z - 22, 0);
      const rise = smoothstep(0, 40, valley);
      return rise * (ridged(x * 0.02, z * 0.02, 5, 4) * 34 + fbm(x * 0.04, z * 0.04, 3, 8) * 6);
    });
    ground.parent = this.root;
    ground.material = terrainMaterial(this.scene, "california-ground-mat", assets.terrain.california, Color3.FromHexString("#e2dccd"), 22);
    noShadow(ground);

    const runway = MeshBuilder.CreateGround("fresno-runway", { width: 9, height: 38, subdivisions: 1 }, this.scene);
    runway.position.y = 0.04;
    runway.parent = this.root;
    runway.material = terrainMaterial(this.scene, "runway-mat", assets.terrain.regolith, Color3.FromHexString("#3a3d40"), 4);
    noShadow(runway);
    createRing(this.scene, this.root, new Vector3(0, 0.08, 0), 4.2, CYAN);

    const markingMat = material(this.scene, "runway-marking", Color3.FromHexString("#e1dac5"), undefined, 1, { roughness: 0.8 });
    for (let i = -8; i <= 8; i += 1) {
      if (Math.abs(i) < 3) continue;
      const dash = MeshBuilder.CreateGround(`centerline-${i}`, { width: 0.26, height: 1.25 }, this.scene);
      dash.position.set(0, 0.052, i * 2.1);
      dash.parent = this.root;
      dash.material = markingMat;
      noShadow(dash);
    }

    for (let i = -8; i <= 8; i += 1) {
      for (const side of [-1, 1]) {
        const light = MeshBuilder.CreateSphere(`runway-light-${i}-${side}`, { diameter: 0.22, segments: 6 }, this.scene);
        light.position.set(side * 4.1, 0.16, i * 2.1);
        light.parent = this.root;
        light.material = material(this.scene, `runway-light-mat-${i}-${side}`, CYAN.scale(0.5), (i % 2 === 0 ? CYAN : AMBER).scale(3));
        noShadow(light);
      }
    }

    const ship = createShip(this.scene, this.root);
    ship.position.set(0, 13, 15);
    ship.rotation.y = Math.PI;
    this.player = ship;
    this.ui.actionPrimary.textContent = "GEAR";
    this.ui.actionSecondary.textContent = "BRAKE";
    this.flash("FRESNO CONTROL: CLEARED FOR FINAL APPROACH", 3.2);
  }

  private completeGame() {
    this.ui.hud.classList.add("is-hidden");
    this.ui.completion.classList.remove("is-hidden");
    this.lastLocation = "FRESNO SPACEPORT / LANDED";
    this.audio.play("complete");
  }

  private flash(text: string, duration = 1.7) {
    this.ui.message.textContent = text;
    this.ui.message.classList.add("is-visible");
    this.messageTime = duration;
  }

  private updateMissionUi() {
    const mission = MISSION_COPY[Math.min(this.missionIndex, MISSION_COPY.length - 1)];
    this.ui.missionTag.textContent = mission.tag;
    this.ui.missionTitle.textContent = mission.title;
    this.ui.objective.textContent = mission.objective;
    this.ui.location.textContent = this.lastLocation;
    this.ui.hullFill.style.width = `${clamp(this.mode === "battle" || this.mode === "cave" ? this.playerHealth : this.hull, 0, 100)}%`;
    this.ui.hullValue.textContent = `${Math.round(this.mode === "battle" || this.mode === "cave" ? this.playerHealth : this.hull)}%`;
  }

  private updateSpace(delta: number) {
    if (!this.player) return;
    const axis = this.input.axis();
    const speed = this.input.isHeld("boost") || this.boostTimer > 0 ? 14 : 8;
    const desired = new Vector3(axis.x, 0, axis.y);
    if (desired.lengthSquared() > 0) {
      desired.normalize();
      this.player.position.addInPlace(desired.scale(speed * delta));
      this.player.rotation.y = Math.atan2(desired.x, desired.z);
    }
    this.player.position.x = clamp(this.player.position.x, -37, 37);
    this.player.position.z = clamp(this.player.position.z, -34, 34);

    if (this.input.consume("pulse")) {
      this.boostTimer = 2.1;
      this.flash("VECTOR PULSE ENGAGED", 1.2);
    }
    this.boostTimer = Math.max(0, this.boostTimer - delta);

    const starDistance = Math.hypot(this.player.position.x, this.player.position.z);
    if (starDistance < 7.2) {
      const push = this.player.position.clone();
      push.y = 0;
      if (push.lengthSquared() < 0.01) push.z = 1;
      push.normalize().scaleInPlace(7.35);
      this.player.position.x = push.x;
      this.player.position.z = push.z;
      this.hull = Math.max(8, this.hull - delta * 11);
      this.flash("STELLAR EXCLUSION ZONE — COURSE REJECTED", 1.1);
    }

    let nearbyDestination: Destination | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const destination of DESTINATIONS) {
      const distance = Vector3.Distance(this.player!.position, destination.position);
      if (distance < destination.radius + 4 && distance < nearestDistance) {
        nearestDistance = distance;
        nearbyDestination = destination;
      }
      const mesh = this.destinationMeshes.get(destination.id);
      if (mesh) mesh.rotation.y += delta * (0.08 + destination.radius * 0.01);
    }
    this.nearbyDestination = nearbyDestination;

    const target = DESTINATIONS.find((destination) => destination.id === MISSION_TARGETS[this.missionIndex])!;
    const targetDistance = Math.round(Vector3.Distance(this.player.position, target.position) * 10);
    this.ui.status.textContent = `TARGET ${target.name} · ${targetDistance} AU`;
    this.ui.compass.style.transform = `translateX(-50%) rotate(${Math.atan2(target.position.x - this.player.position.x, target.position.z - this.player.position.z)}rad)`;

    if (this.nearbyDestination) {
      const lockedEarth = this.nearbyDestination.id === "earth" && this.missionIndex < 3;
      this.ui.prompt.textContent = lockedEarth ? "EARTH VECTOR LOCKED — COMPLETE ACTIVE MISSIONS" : `E / LAND ON ${this.nearbyDestination.name}`;
      this.ui.prompt.classList.add("is-visible");
      if (this.input.consume("interact") && !lockedEarth) this.land(this.nearbyDestination);
    } else {
      this.ui.prompt.classList.remove("is-visible");
      this.input.consume("interact");
    }
  }

  private land(destination: Destination) {
    const target = MISSION_TARGETS[this.missionIndex];
    if (destination.id === target) {
      if (destination.id === "aurelia") this.enterMode("repair", destination);
      if (destination.id === "ax44") this.enterMode("cave", destination);
      if (destination.id === "tght5") this.enterMode("battle", destination);
      if (destination.id === "earth") this.enterMode("earth", destination);
    } else {
      this.enterMode("explore", destination);
    }
  }

  private moveExplorer(delta: number) {
    if (!this.player) return;
    let axis = this.input.axis();
    if (this.demo && this.mode === "battle") {
      axis = { x: Math.sin(this.modeTime * 0.7) * 0.7, y: Math.cos(this.modeTime * 0.55) * 0.55 };
    }
    const direction = new Vector3(axis.x, 0, axis.y);
    if (direction.lengthSquared() > 0.02) {
      direction.normalize();
      this.player.position.addInPlace(direction.scale(5.4 * delta));
      this.player.rotation.y = Math.atan2(direction.x, direction.z);
    }
    const radius = Math.hypot(this.player.position.x, this.player.position.z);
    if (radius > 22) {
      this.player.position.x *= 22 / radius;
      this.player.position.z *= 22 / radius;
    }
  }

  private updateRepair(delta: number) {
    this.moveExplorer(delta);
    if (!this.player) return;
    let nearest: TransformNode | null = null;
    let distance = Number.POSITIVE_INFINITY;
    this.collectibles.forEach((cell) => {
      cell.rotation.y += delta * 1.4;
      const d = Vector3.Distance(this.player!.position, cell.position);
      if (d < distance) {
        distance = d;
        nearest = cell;
      }
    });
    const shipDistance = this.damagedShip ? Vector3.Distance(this.player.position, this.damagedShip.position) : 99;
    this.ui.status.textContent = `DRIVE CELLS ${this.salvage} / 3`;

    if (nearest && distance < 2.1) {
      this.ui.prompt.textContent = "E / RECOVER DRIVE CELL";
      this.ui.prompt.classList.add("is-visible");
      if (this.input.consume("interact")) {
        const picked = nearest as TransformNode;
        this.collectibles = this.collectibles.filter((cell) => cell !== picked);
        picked.dispose(false, true);
        this.salvage += 1;
        this.audio.play("salvage");
        this.flash(`DRIVE CELL ${this.salvage} SECURED`);
      }
    } else if (this.salvage === 3 && shipDistance < 3.8) {
      this.ui.prompt.textContent = "E / REPAIR KESTREL DRIVE";
      this.ui.prompt.classList.add("is-visible");
      if (this.input.consume("interact")) {
        this.hull = 100;
        this.missionIndex = 1;
        this.audio.play("complete");
        this.flash("DRIVE RESTORED — NEXT VECTOR UPLOADED", 2.2);
        this.enterMode("space");
      }
    } else {
      this.ui.prompt.classList.remove("is-visible");
      this.input.consume("interact");
    }
    if (this.input.consume("pulse")) this.flash(this.salvage < 3 ? "SCANNER: AMBER CELLS MARKED" : "SCANNER: RETURN TO SHIP");
  }

  private buildBrace(site: BuildSite) {
    site.built = true;
    this.audio.play("build");
    site.marker.getChildMeshes().forEach((mesh) => mesh.dispose());
    const braceMat = material(this.scene, "built-brace", Color3.FromHexString("#335d60"), CYAN.scale(0.28));
    for (const side of [-1, 1]) {
      const pillar = MeshBuilder.CreateBox("built-pillar", { width: 0.36, height: 2.7, depth: 0.44 }, this.scene);
      pillar.position.set(side * 0.95, 1.35, 0);
      pillar.rotation.z = side * -0.12;
      pillar.parent = site.marker;
      pillar.material = braceMat;
    }
    const crossbar = MeshBuilder.CreateBox("built-crossbar", { width: 2.2, height: 0.3, depth: 0.5 }, this.scene);
    crossbar.position.y = 2.58;
    crossbar.parent = site.marker;
    crossbar.material = braceMat;
    const shield = MeshBuilder.CreateCylinder("shield-field", { height: 0.04, diameter: 4.4, tessellation: 32 }, this.scene);
    shield.position.y = 0.1;
    shield.parent = site.marker;
    shield.material = material(this.scene, "shield-field-mat", CYAN.scale(0.4), CYAN.scale(0.5), 0.22);
  }

  private updateCave(delta: number) {
    this.moveExplorer(delta);
    if (!this.player) return;
    this.ui.status.textContent = this.survivalTimer > 0 ? `SHIELD HOLD ${Math.ceil(this.survivalTimer)}s` : `UNDERCAVE BRACES ${this.bracesBuilt} / 3`;

    if (this.survivalTimer <= 0) {
      let nearest: BuildSite | null = null;
      let distance = Number.POSITIVE_INFINITY;
      this.buildSites.filter((site) => !site.built).forEach((site) => {
        const d = Vector3.Distance(this.player!.position, site.position);
        if (d < distance) {
          distance = d;
          nearest = site;
        }
      });
      if (nearest && distance < 2.3) {
        this.ui.prompt.textContent = "E / DEPLOY UNDERCAVE BRACE";
        this.ui.prompt.classList.add("is-visible");
        if (this.input.consume("interact")) {
          this.buildBrace(nearest);
          this.bracesBuilt += 1;
          this.flash(`SHIELD BRACE ${this.bracesBuilt} ONLINE`);
          if (this.bracesBuilt === 3) {
            this.survivalTimer = 14;
            for (let i = 0; i < 4; i += 1) {
              const alien = createAlien(this.scene, this.root, i + 20);
              const angle = (i / 4) * Math.PI * 2;
              alien.root.position.set(Math.cos(angle) * 18, 0, Math.sin(angle) * 18);
              alien.health = 1;
              this.enemies.push(alien);
            }
            this.flash("UNDERCAVE SEALED — HOLD THE SHIELD", 2.4);
          }
        }
      } else {
        this.ui.prompt.classList.remove("is-visible");
        this.input.consume("interact");
      }
    } else {
      this.ui.prompt.textContent = "SHIELD ACTIVE — SURVIVE THE ASSAULT";
      this.ui.prompt.classList.add("is-visible");
      this.survivalTimer -= delta;
      this.updateEnemies(delta, false);
      this.handleFire(delta);
      if (this.input.consume("pulse")) {
        this.enemies.forEach((enemy) => {
          const away = enemy.root.position.subtract(this.player!.position).normalize();
          enemy.root.position.addInPlace(away.scale(3.5));
        });
        this.flash("UNDERCAVE SHIELD PULSE");
      }
      if (this.survivalTimer <= 0) {
        this.missionIndex = 2;
        this.audio.play("complete");
        this.flash("SHELTER STABLE — ROUTE TO 55TGHT5-B", 2.4);
        this.enterMode("space");
      }
    }
  }

  private updateExplore(delta: number) {
    this.moveExplorer(delta);
    if (!this.player) return;
    this.ui.status.textContent = "OPTIONAL SURVEY WORLD";
    const shipDistance = Vector3.Distance(this.player.position, new Vector3(0, 0, 7));
    if (shipDistance < 3.5) {
      this.ui.prompt.textContent = "E / RETURN TO ORBIT";
      this.ui.prompt.classList.add("is-visible");
      if (this.input.consume("interact")) this.enterMode("space");
    } else {
      this.ui.prompt.classList.remove("is-visible");
      this.input.consume("interact");
    }
    if (this.input.consume("pulse")) this.flash(`SURVEY LOGGED: ${this.landedOn?.note ?? "UNKNOWN SIGNAL"}`);
  }

  private handleFire(delta: number) {
    this.fireCooldown = Math.max(0, this.fireCooldown - delta);
    const wantsFire = this.input.consume("fire") || (this.demo && this.modeTime % 0.62 < delta);
    if (!wantsFire || this.fireCooldown > 0 || !this.player || this.enemies.length === 0) return;
    this.fireCooldown = 0.28;
    this.audio.play("shot");
    const nearest = [...this.enemies].sort((a, b) => Vector3.DistanceSquared(a.root.position, this.player!.position) - Vector3.DistanceSquared(b.root.position, this.player!.position))[0];
    const direction = nearest.root.position.subtract(this.player.position);
    direction.y = 0;
    direction.normalize();
    this.player.rotation.y = Math.atan2(direction.x, direction.z);
    const bolt = MeshBuilder.CreateSphere("pulse-bolt", { diameter: 0.24, segments: 6 }, this.scene);
    bolt.position = this.player.position.add(new Vector3(0, 1.15, 0)).add(direction.scale(0.8));
    bolt.parent = this.root;
    bolt.material = material(this.scene, "pulse-bolt-mat", CYAN, CYAN);
    this.projectiles.push({ mesh: bolt, velocity: direction.scale(18), life: 1.5 });
  }

  private updateProjectiles(delta: number) {
    this.projectiles = this.projectiles.filter((projectile) => {
      projectile.life -= delta;
      projectile.mesh.position.addInPlace(projectile.velocity.scale(delta));
      const hit = this.enemies.find((enemy) =>
        Vector3.Distance(enemy.root.position.add(new Vector3(0, 0.8, 0)), projectile.mesh.position) < 1.25,
      );
      if (hit) {
        hit.health -= 1;
        this.audio.play("impact");
        projectile.life = 0;
        hit.root.scaling.setAll(hit.health > 0 ? 0.82 : 0.1);
        if (hit.health <= 0) {
          hit.root.dispose(false, true);
          this.enemies = this.enemies.filter((enemy) => enemy !== hit);
          this.flash("HOSTILE SIGNAL COLLAPSED", 0.9);
        }
      }
      if (projectile.life <= 0) projectile.mesh.dispose();
      return projectile.life > 0;
    });
  }

  private updateEnemies(delta: number, damagePlayer: boolean) {
    if (!this.player) return;
    this.enemies.forEach((enemy) => {
      enemy.phase += delta;
      enemy.root.position.y = Math.sin(enemy.phase * 3) * 0.08;
      const direction = this.player!.position.subtract(enemy.root.position);
      direction.y = 0;
      const distance = direction.length();
      if (distance > 1.6) {
        direction.normalize();
        enemy.root.position.addInPlace(direction.scale(delta * (1.15 + enemy.phase % 0.4)));
        enemy.root.rotation.y = Math.atan2(direction.x, direction.z);
      } else if (damagePlayer) {
        this.playerHealth = Math.max(0, this.playerHealth - delta * 9);
        if (this.playerHealth <= 0) {
          this.playerHealth = 100;
          this.player!.position.set(0, 0, -6);
          this.flash("SUIT REBOOTED — HOLD THE LINE", 2.0);
        }
      }
    });
  }

  private updateBattle(delta: number) {
    this.moveExplorer(delta);
    this.updateEnemies(delta, true);
    this.handleFire(delta);
    this.updateProjectiles(delta);
    this.ui.status.textContent = `HOSTILES REMAINING ${this.enemies.length} / 6`;
    this.ui.prompt.textContent = this.enemies.length > 0 ? "SPACE / FIRE · KEEP MOVING" : "E / BOARD SHIP FOR EARTH";
    this.ui.prompt.classList.add("is-visible");

    if (this.enemies.length === 0 && this.player && this.damagedShip && Vector3.Distance(this.player.position, this.damagedShip.position) < 4.1) {
      if (this.input.consume("interact")) {
        this.missionIndex = 3;
        this.audio.play("complete");
        this.flash("ROUTE SECURE — EARTH VECTOR RESTORED", 2.5);
        this.enterMode("space");
      }
    } else {
      this.input.consume("interact");
    }
    if (this.input.consume("pulse")) {
      this.enemies.forEach((enemy) => {
        const away = enemy.root.position.subtract(this.player!.position).normalize();
        enemy.root.position.addInPlace(away.scale(2.8));
      });
      this.flash("KINETIC PULSE RELEASED");
    }
  }

  private updateEarth(delta: number) {
    if (!this.player) return;
    const axis = this.input.axis();
    this.player.position.x += axis.x * delta * 6.5;
    this.player.position.z += axis.y * delta * 5.5;
    this.player.position.x = clamp(this.player.position.x, -18, 18);
    this.player.position.z = clamp(this.player.position.z, -19, 20);
    const braking = this.input.consume("pulse") || this.input.isHeld("boost");
    this.player.position.y -= delta * (braking ? 0.75 : 1.35);
    this.player.rotation.z = -axis.x * 0.14;
    this.player.rotation.x = axis.y * 0.08;
    const altitude = Math.max(0, this.player.position.y - 0.55);
    const aligned = Math.abs(this.player.position.x) < 3.6 && Math.abs(this.player.position.z) < 15;
    this.ui.status.textContent = `ALT ${altitude.toFixed(1)} km · ${aligned ? "PAD ALIGNED" : "CORRECT VECTOR"}`;
    this.ui.prompt.textContent = aligned ? "DESCEND ON CYAN LANDING RING" : "ALIGN WITH RUNWAY LIGHTS";
    this.ui.prompt.classList.add("is-visible");
    if (this.input.consume("interact")) {
      this.player.position.y = Math.max(0.6, this.player.position.y - 1.2);
    }
    if (this.player.position.y <= 0.72) {
      if (aligned) {
        this.player.position.y = 0.62;
        this.enterMode("complete");
      } else {
        this.player.position.set(0, 10, 16);
        this.hull = Math.max(35, this.hull - 18);
        this.flash("MISSED APPROACH — AUTOPILOT RECOVERY", 2.4);
      }
    }
  }

  update(delta: number) {
    this.modeTime += delta;
    if (this.messageTime > 0) {
      this.messageTime -= delta;
      if (this.messageTime <= 0) this.ui.message.classList.remove("is-visible");
    }
    if (this.mode === "menu") {
      if (this.player) this.player.rotation.y += delta * 0.16;
      return;
    }
    if (this.mode === "space") this.updateSpace(delta);
    if (this.mode === "repair") this.updateRepair(delta);
    if (this.mode === "explore") this.updateExplore(delta);
    if (this.mode === "cave") this.updateCave(delta);
    if (this.mode === "battle") this.updateBattle(delta);
    if (this.mode === "earth") this.updateEarth(delta);

    if (this.player && this.mode !== "earth") {
      const target = this.player.position.add(new Vector3(0, this.mode === "space" ? 0 : 0.7, 0));
      this.camera.target = Vector3.Lerp(this.camera.target, target, clamp(delta * 3.8, 0, 1));
    } else if (this.player && this.mode === "earth") {
      this.camera.target = Vector3.Lerp(this.camera.target, new Vector3(this.player.position.x * 0.35, 0, this.player.position.z * 0.45), clamp(delta * 2, 0, 1));
    }
    this.updateMissionUi();
  }

  dispose() {
    this.input.dispose();
    this.audio.dispose();
    this.uiRemovers.splice(0).forEach((remove) => remove());
    this.ui.root.remove();
    this.root.dispose(false, true);
  }
}

export async function createGameScene(engine: Engine, canvas: HTMLCanvasElement): Promise<GameHandle> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0, 0, 0, 1);
  scene.ambientColor = new Color3(0, 0, 0);

  const camera = new ArcRotateCamera("flight-camera", -Math.PI / 2, 1.05, 28, Vector3.Zero(), scene);
  camera.minZ = 0.1;
  camera.maxZ = 1200;
  camera.fov = 0.7;
  camera.lowerRadiusLimit = 10;
  camera.upperRadiusLimit = 40;
  camera.inputs.clear();

  // Sky fill light; the key light is the shadow-casting sun inside the render rig.
  const ambient = new HemisphericLight("ambient-light", new Vector3(0.2, 1, -0.2), scene);
  ambient.diffuse = Color3.FromHexString("#bde9ff");
  ambient.groundColor = Color3.FromHexString("#1a1612");
  ambient.intensity = 0.3;

  const rig = createRenderRig(scene, camera);

  // Subtle glow for signal lights, crystals and engines on top of the physical bloom.
  const glow = new GlowLayer("signal-glow", scene, { blurKernelSize: 32, mainTextureRatio: 0.5 });
  glow.intensity = 0.32;

  const world = new GameWorld(scene, canvas, camera, rig, ambient);
  scene.onBeforeRenderObservable.add(() => {
    const delta = Math.min(0.05, engine.getDeltaTime() / 1000);
    world.update(delta);
  });

  return {
    scene,
    dispose() {
      world.dispose();
      scene.dispose();
    },
  };
}
