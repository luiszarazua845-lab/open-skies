// Side-effect import: enables scene.pick (tap a planet to fly, tap the ground to walk).
import "@babylonjs/core/Culling/ray";
import type { Engine } from "@babylonjs/core/Engines/engine";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Light } from "@babylonjs/core/Lights/light";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import {
  AMBER, CORAL, CYAN, animateExplorer, createAlien, createBeaconGhost, createBraceGhost, createBuiltBeacon, createBuiltBrace, createDriveCell, createExplorer,
  createPearlClam, createResonanceCore, material,
} from "./actors";
import { AudioManager } from "./AudioManager";
import { createFlag, createTrooper, type Flag, type Obstacle, type Person } from "./civ";
import { Conquest, TUNING, type SimEvent, type SimShip } from "./conquest";
import { createDust, disposeAllSystems, explode, createSparks, type Dust } from "./fx";
import { assets } from "./assets";
import { DESTINATIONS, DESTINATION_BY_ID, FACTIONS, WIN_WORLDS, type Destination, type DestinationId } from "./gameData";
import { IS_TOUCH, InputManager } from "./InputManager";
import { haptic } from "./haptics";
import { planetMaps } from "./planets";
import { planetHaloMaterial, planetSurfaceMaterial, type PlanetSurface } from "./planetShader";
import { atmosphereMaterial, createRenderRig, nebulaTexture, noShadow, pbr, unlit, type RenderRig } from "./realism";
import { createShip, getRig, type ShipRig } from "./ship";
import { buildSurfaceWorld, type LightPreset, type SurfaceWorld } from "./worlds";

export type GameHandle = {
  scene: Scene;
  dispose(): void;
};

type GameMode = "menu" | "space" | "descent" | "surface" | "takeoff" | "ended";

type UiRefs = {
  root: HTMLDivElement;
  menu: HTMLElement;
  hud: HTMLElement;
  missionTag: HTMLElement;
  missionTitle: HTMLElement;
  objective: HTMLElement;
  location: HTMLElement;
  status: HTMLElement;
  hullLabel: HTMLElement;
  hullFill: HTMLElement;
  hullValue: HTMLElement;
  prompt: HTMLElement;
  message: HTMLElement;
  actionPrimary: HTMLElement;
  act: HTMLElement;
  actionSecondary: HTMLElement;
  compass: HTMLElement;
  scoreYou: HTMLElement;
  scoreRival: HTMLElement;
  pips: HTMLElement;
  alert: HTMLElement;
  dialogue: HTMLElement;
  dialogueName: HTMLElement;
  dialogueText: HTMLElement;
  hurt: HTMLElement;
  cineCaption: HTMLElement;
  cineTelemetry: HTMLElement;
  fade: HTMLElement;
  heat: HTMLElement;
  completion: HTMLElement;
  endKicker: HTMLElement;
  endTitle: HTMLElement;
  endStamp: HTMLElement;
  endCopy: HTMLElement;
  sound: HTMLButtonElement;
};

type Hostile = {
  id: number;
  kind: "creature" | "trooper" | "turret" | "reactor";
  root: TransformNode;
  health: number;
  maxHealth: number;
  /** Hit-test sphere. */
  radius: number;
  centerY: number;
  phase: number;
  fireCooldown: number;
  speed: number;
  person?: Person;
  reactorIndex?: number;
  turretIndex?: number;
};

type Projectile = {
  mesh: Mesh;
  velocity: Vector3;
  life: number;
  friendly: boolean;
  damage: number;
};

type BuildSite = {
  marker: TransformNode;
  position: Vector3;
  built: boolean;
};

type Sequence = {
  kind: "descent" | "takeoff";
  t: number;
  dest: Destination;
  stage: "orbit" | "ground";
  captionIndex: number;
};

type SurfaceState = {
  dest: Destination;
  world: SurfaceWorld;
  ship: TransformNode;
  rig: ShipRig;
  dust: Dust;
  explorer: TransformNode;
  done: boolean;
  flag: Flag | null;
  /** Reinforcement timer for the Kyros assault. */
  reinforce: number;
  dialogueTimer: number;
};

type PlanetView = {
  body: Mesh;
  surface: PlanetSurface;
  cloudDrift: number;
  ring: Mesh;
  beads: Mesh[];
};

type RivalView = { node: TransformNode; rig: ShipRig; kind: SimShip["kind"]; flash: number };

const ORBIT_END = 8.4;
const GROUND_END = 13.2;
const TAKEOFF_END = 7.3;
const WALK_RADIUS = 22;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const smoother = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const norm = (a: number, b: number, t: number) => clamp((t - a) / (b - a), 0, 1);

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Piecewise key sampling with smooth easing: keys are [time, ...values]. */
function sampleKeys(t: number, keys: number[][]) {
  if (t <= keys[0][0]) return keys[0].slice(1);
  for (let i = 0; i < keys.length - 1; i += 1) {
    const [t0, ...a] = keys[i];
    const [t1, ...b] = keys[i + 1];
    if (t <= t1) {
      const k = smooth((t - t0) / (t1 - t0));
      return a.map((v, j) => lerp(v, b[j], k));
    }
  }
  return keys[keys.length - 1].slice(1);
}

function rotateAround(v: Vector3, axis: Vector3, angle: number) {
  return Vector3.TransformNormal(v, Matrix.RotationAxis(axis, angle));
}

function lookQuaternion(forward: Vector3, up: Vector3) {
  return Quaternion.FromLookDirectionLH(forward.normalizeToNew(), up.normalizeToNew());
}

function texturedSky(scene: Scene, name: string, brightness: number) {
  const mat = unlit(scene, name, Color3.Black());
  mat.emissiveTexture = nebulaTexture(scene, assets.nebula);
  mat.emissiveTexture.level = brightness;
  return mat;
}

function createHud(): UiRefs {
  const root = document.createElement("div");
  root.id = "game-ui";
  root.innerHTML = `
    <div class="cosmic-backdrop" style="background-image:url('${assets.nebula}')"></div>
    <section class="launch-screen" data-ui="menu">
      <div class="launch-grid"></div>
      <div class="launch-copy">
        <div class="brand-lockup"><img src="${assets.emblem}" alt="Open Skies ship emblem" /><span>WANDERLIGHT / CONQUEST PROGRAM</span></div>
        <p class="eyebrow">AN ORIGINAL SPACE-CONQUEST ADVENTURE</p>
        <h1>OPEN<br/><em>SKIES</em></h1>
        <p class="launch-deck">Claim the Wanderlight system world by world. Befriend the Lumen, break the Vorthak forge, and beat a rival fleet to the stars.</p>
        <button class="launch-button" type="button" data-start><span>BEGIN CONQUEST</span><b>01</b></button>
        <div class="mission-strip"><span>6 WORLDS</span><span>2 CIVILIZATIONS</span><span>RIVAL FLEET</span><span>TOUCH + KEYBOARD</span></div>
      </div>
      <aside class="flight-brief">
        <span class="brief-index">OS–27</span>
        <p>CONQUEST DIRECTIVE</p>
        <strong>CLAIM ${WIN_WORLDS}<br/>OF ${DESTINATIONS.length} WORLDS</strong>
        <small>The Vorthak hold Kyros and are building warships. Reach ${WIN_WORLDS} worlds first.</small>
      </aside>
    </section>
    <section class="game-hud is-hidden" data-ui="hud">
      <header class="top-telemetry">
        <div class="game-brand"><span class="brand-mark"></span><div><b>OPEN SKIES</b><small data-ui="location">WANDERLIGHT SYSTEM</small></div></div>
        <div class="hull-readout"><span data-ui="hull-label">HULL INTEGRITY</span><div class="meter"><i data-ui="hull-fill"></i></div><b data-ui="hull-value">100%</b></div>
      </header>
      <aside class="mission-card">
        <div class="mission-label"><span data-ui="mission-tag">CONQUEST</span><i></i></div>
        <h2 data-ui="mission-title">CLAIM THE SYSTEM</h2>
        <p data-ui="objective">Conquer four worlds.</p>
        <div class="mission-status" data-ui="status"></div>
      </aside>
      <div class="compass" data-ui="compass"><i></i><span>N</span><b>OBJECTIVE</b></div>
      <div class="conquest" data-ui="conquest">
        <div class="conquest-score"><span><b data-ui="score-you">0</b> YOU</span><i></i><span>FIRST TO ${WIN_WORLDS}</span><i></i><span><b data-ui="score-rival">1</b> VORTHAK</span></div>
        <div class="conquest-pips" data-ui="pips"></div>
        <div class="conquest-alert" data-ui="alert"></div>
      </div>
      <div class="proximity" data-ui="prompt"></div>
      <div class="mission-message" data-ui="message"></div>
      <div class="dialogue" data-ui="dialogue"><b data-ui="dialogue-name"></b><p data-ui="dialogue-text"></p></div>
      <div class="control-hint"><span>WASD / ARROWS</span><b>MOVE</b><span>E</span><b>INTERACT</b><span>SPACE</span><b>FIRE</b><span>P</span><b>BOOST</b></div>
      <div class="touch-controls" aria-label="Touch game controls">
        <div class="stick-zone" data-stick aria-label="Move: drag anywhere on the left side">
          <div class="stick-base"><i class="stick-knob"></i></div>
          <span class="stick-hint">DRAG TO MOVE · TAP TO GO THERE</span>
        </div>
        <div class="action-pad">
          <button type="button" class="aux-btn" data-tap="pulse" aria-label="Boost or scan"><b data-ui="action-secondary">BOOST</b></button>
          <button type="button" class="fire-btn" data-hold="fire" aria-label="Hold to fire"><span>✦</span><b>FIRE</b></button>
          <button type="button" class="act-btn" data-tap="interact" data-ui="act" aria-label="Action"><b data-ui="action-primary">LAND</b></button>
        </div>
      </div>
      <div class="hurt" data-ui="hurt"></div>
      <div class="cinema">
        <div class="cine-bar cine-top"></div>
        <div class="cine-bar cine-bottom"></div>
        <div class="cine-caption" data-ui="cine-caption"></div>
        <div class="cine-telemetry" data-ui="cine-telemetry"></div>
        <button class="cine-skip" type="button" data-tap="interact">SKIP ▸</button>
      </div>
      <div class="rotate-notice">ROTATE FOR WIDER FLIGHT VIEW</div>
    </section>
    <div class="screen-heat" data-ui="heat"></div>
    <div class="screen-fade" data-ui="fade"></div>
    <button class="sound-toggle" type="button" data-ui="sound" aria-label="Toggle game sound" title="Toggle music and sound effects">◖)) SOUND ON</button>
    <section class="completion-screen is-hidden" data-ui="completion">
      <div class="completion-orbit"></div>
      <p data-ui="end-kicker">CONQUEST COMPLETE</p>
      <h2 data-ui="end-title">DOMINION</h2>
      <div class="landing-stamp" data-ui="end-stamp"></div>
      <p class="completion-copy" data-ui="end-copy"></p>
      <button type="button" onclick="window.location.reload()">PLAY AGAIN</button>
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
    hullLabel: find("hull-label"),
    hullFill: find("hull-fill"),
    hullValue: find("hull-value"),
    prompt: find("prompt"),
    message: find("message"),
    actionPrimary: find("action-primary"),
    act: find("act"),
    actionSecondary: find("action-secondary"),
    compass: find("compass"),
    scoreYou: find("score-you"),
    scoreRival: find("score-rival"),
    pips: find("pips"),
    alert: find("alert"),
    dialogue: find("dialogue"),
    dialogueName: find("dialogue-name"),
    dialogueText: find("dialogue-text"),
    hurt: find("hurt"),
    cineCaption: find("cine-caption"),
    cineTelemetry: find("cine-telemetry"),
    fade: find("fade"),
    heat: find("heat"),
    completion: find("completion"),
    endKicker: find("end-kicker"),
    endTitle: find("end-title"),
    endStamp: find("end-stamp"),
    endCopy: find("end-copy"),
    sound: find("sound") as HTMLButtonElement,
  };
}

const ATMOSPHERE_TINT: Record<DestinationId, [number, number, number]> = {
  aurelia: [0, 0, 0],
  ax44: [0.2, 1.0, 0.95],
  tght5: [0.7, 0.4, 1.1],
  thalassa: [0.35, 0.6, 1.25],
  nereid: [0.6, 0.8, 1.1],
  kyros: [1.3, 0.42, 0.15],
  verdance: [0.35, 0.62, 1.25],
  pelagia: [0.3, 0.75, 1.25],
};

const CAPTIONS: Record<"orbit" | "orbit-airless" | "ground" | "takeoff", Array<[number, string]>> = {
  orbit: [[0.4, "ORBIT ESTABLISHED"], [1.9, "RETROGRADE · DEORBIT BURN"], [4.0, "BURN COMPLETE · ENTRY ATTITUDE"], [4.9, "ENTRY INTERFACE"], [6.0, "PEAK HEATING · COMMS BLACKOUT"], [7.5, "PLASMA FADING · CLOUD LAYER"]],
  "orbit-airless": [[0.4, "ORBIT ESTABLISHED"], [1.9, "RETROGRADE · DEORBIT BURN"], [4.0, "NO ATMOSPHERE · POWERED DESCENT"], [6.2, "SURFACE IN VIEW"]],
  ground: [[0.3, "SUBSONIC · APPROACH"], [3.0, "CLEARED TO LAND"], [5.0, "FLARE · RETRO THRUST"], [6.0, "LANDING GEAR DOWN"], [9.0, "CONTACT"], [10.2, "TOUCHDOWN · ENGINES SAFE"], [11.0, "CARGO RAMP DOWN"]],
  takeoff: [[0.2, "ENGINES SPOOLING"], [1.6, "LIFTOFF"], [2.6, "GEAR UP"], [4.0, "CLIMBING TO ORBIT"]],
};

class GameWorld {
  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: ArcRotateCamera;
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly ui: UiRefs;
  private readonly demo: boolean;
  private readonly params = new URLSearchParams(window.location.search);
  private readonly render: RenderRig;
  private readonly ambient: HemisphericLight;
  private root: TransformNode;
  private mode: GameMode = "menu";
  private conquest = new Conquest();
  private time = 0;
  private frozen = false;
  private hull = 100;
  private playerHealth = 100;
  private invulnerable = 0;
  private player: TransformNode | null = null;
  private heading = 0;
  private fireCooldown = 0;
  private boostTimer = 0;
  private messageTime = 0;
  private alertTime = 0;
  private lastLocation = "WANDERLIGHT SYSTEM";
  private uiRemovers: Array<() => void> = [];
  private skyMeshes: Mesh[] = [];
  private helmetLamp = false;
  private boltMats: { player?: ReturnType<typeof unlit>; enemy?: ReturnType<typeof unlit> } = {};
  private nextId = 1;
  private endTimer = 0;

  // space
  private planetViews = new Map<DestinationId, PlanetView>();
  private nearbyDestination: Destination | null = null;
  private rivalViews = new Map<number, RivalView>();
  private yard: { hull: TransformNode; rig: ShipRig; ring: Mesh; light: PointLight } | null = null;
  private ringMats: Record<string, ReturnType<typeof unlit>> = {};

  // surface
  private surface: SurfaceState | null = null;
  private collectibles: TransformNode[] = [];
  private buildSites: BuildSite[] = [];
  private hostiles: Hostile[] = [];
  private projectiles: Projectile[] = [];
  private salvage = 0;
  private bracesBuilt = 0;
  private survivalTimer = 0;
  private obstacles: Obstacle[] = [];

  // cinematics
  private seq: Sequence | null = null;
  private orbit: { planet: Mesh; clouds: Mesh | null; atmosphere: Mesh | null; ship: TransformNode; rig: ShipRig; radius: number; dest: Destination } | null = null;
  private lastShipPos: Vector3 | null = null;
  private orbitSurface: PlanetSurface | null = null;
  private orbitCloudDrift = 0;
  private walkPhase = 0;
  private autopilot: DestinationId | null = null;
  private walkTarget: Vector3 | null = null;
  private walkMarker: Mesh | null = null;
  private guide: Mesh | null = null;
  private walkBlend = 0;

  constructor(scene: Scene, canvas: HTMLCanvasElement, camera: ArcRotateCamera, render: RenderRig, ambient: HemisphericLight) {
    this.scene = scene;
    this.render = render;
    this.ambient = ambient;
    this.canvas = canvas;
    this.camera = camera;
    this.root = new TransformNode("world-root", scene);
    this.input = new InputManager();
    this.audio = new AudioManager();
    this.ui = createHud();
    this.input.bindControls(this.ui.root);
    this.input.bindWorldTaps(canvas);
    this.demo = this.params.has("demo");
    this.buildPips();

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
    if (this.demo) this.runDemo();
  }

  // -------------------------------------------------------------------------
  // Demo and test hooks (?demo=space|descent|ground|surface|takeoff&world=thalassa&t=6)
  // -------------------------------------------------------------------------

  private runDemo() {
    const kind = this.params.get("demo");
    const worldId = (this.params.get("world") ?? "thalassa") as DestinationId;
    const dest = DESTINATION_BY_ID[worldId] ?? DESTINATION_BY_ID.thalassa;
    const t = Number(this.params.get("t") ?? 0);
    this.ui.menu.classList.add("is-hidden");
    this.ui.root.querySelector<HTMLElement>(".cosmic-backdrop")?.classList.add("is-hidden");
    this.ui.hud.classList.remove("is-hidden");
    // ?ff=60 lets the Vorthak play 60 seconds ahead so screenshots can show their fleet under way.
    const ff = Number(this.params.get("ff") ?? 0);
    for (let i = 0; i < ff * 10; i += 1) this.conquest.update(0.1, null);
    this.conquest.drainEvents();
    switch (kind) {
      case "descent":
        this.beginDescent(dest);
        this.debugSeek(t);
        break;
      case "ground":
        this.beginDescent(dest);
        this.debugSeek(ORBIT_END + 0.5);
        this.debugSeek(t, "ground");
        break;
      case "takeoff":
        this.enterSurface(dest, false);
        this.beginTakeoff();
        this.debugSeek(t);
        break;
      case "surface":
        this.enterSurface(dest, false);
        this.params.has("done") && this.debugComplete();
        break;
      default:
        this.enterSpace(this.params.has("near") ? (this.params.get("near") as DestinationId) : undefined);
        break;
    }
    if (this.params.has("freeze")) this.frozen = true;
  }

  /** Jump a cinematic to time `t` (seconds) for screenshots; stays frozen afterwards. */
  debugSeek(t: number, stage?: "ground") {
    if (!this.seq) return;
    this.frozen = true;
    if (stage === "ground" && this.seq.stage !== "ground") this.seq.t = ORBIT_END + 0.01;
    this.seq.t = stage === "ground" ? ORBIT_END + 0.01 : t;
    let guard = 0;
    // Step the sequence in small slices so its state machine runs through every phase.
    const target = t;
    if (this.seq.stage === "orbit" && stage !== "ground") {
      this.seq.t = 0;
      while (this.seq.t < target && guard++ < 2000) this.stepSequence(0.05);
    } else {
      if (stage === "ground") {
        this.seq.t = ORBIT_END + 0.01;
        this.stepSequence(0.0);
        this.seq.t = 0;
        while (this.seq.t < target && guard++ < 2000) this.stepSequence(0.05);
      }
    }
    if (this.seq && this.seq.kind === "takeoff") {
      this.seq.t = 0;
      while (this.seq.t < target && guard++ < 2000) this.stepSequence(0.05);
    }
    this.stepSequence(0);
  }

  debugComplete() {
    if (this.surface) this.completeMission();
  }

  debugState() {
    return {
      mode: this.mode,
      owners: { ...this.conquest.owner },
      ships: this.conquest.ships.map((s) => ({ kind: s.kind, state: s.state, x: s.x, z: s.z, health: s.health })),
      hull: this.hull,
      seq: this.seq ? { kind: this.seq.kind, t: this.seq.t, stage: this.seq.stage } : null,
      hostiles: this.hostiles.length,
    };
  }

  // -------------------------------------------------------------------------
  // World plumbing
  // -------------------------------------------------------------------------

  private resetRoot() {
    disposeAllSystems();
    this.root.dispose(false, true);
    this.root = new TransformNode("world-root", this.scene);
    this.player = null;
    this.surface = null;
    this.orbit = null;
    this.planetViews.clear();
    this.rivalViews.clear();
    this.yard = null;
    this.ringMats = {};
    this.nearbyDestination = null;
    this.collectibles = [];
    this.buildSites = [];
    this.hostiles = [];
    this.projectiles = [];
    this.obstacles = [];
    this.fireCooldown = 0;
    this.skyMeshes = [];
    this.helmetLamp = false;
    this.boltMats = {};
    this.lastShipPos = null;
    this.ui.prompt.classList.remove("is-visible");
    this.ui.dialogue.classList.remove("is-visible");
    this.ui.hud.classList.remove("is-cinema");
    this.ui.heat.style.opacity = "0";
    this.scene.clearColor = new Color4(0, 0, 0, 1);
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.audio.setRumble(0);
    this.render.setFocus(null);
    this.walkTarget = null;
    this.walkMarker = null;
    this.guide = null;
    this.input.clearWorldTaps();
  }

  private setLighting(preset: LightPreset) {
    const { sun } = this.render;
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
    this.render.registerShadows(this.root.getChildMeshes(false) as Mesh[]);
    this.render.captureEnvironment(this.skyMeshes, this.scene.environmentIntensity);
  }

  private setCameraLimits(cinematic: boolean) {
    this.camera.lowerRadiusLimit = cinematic ? null : 10;
    this.camera.upperRadiusLimit = cinematic ? null : 40;
    this.camera.fov = cinematic ? 1.2 : 1.1;
  }

  private aimCamera(position: Vector3, target: Vector3) {
    const d = position.subtract(target);
    const r = Math.max(0.01, d.length());
    this.camera.setTarget(target.clone());
    this.camera.alpha = Math.atan2(d.z, d.x);
    this.camera.beta = Math.acos(clamp(d.y / r, -1, 1));
    this.camera.radius = r;
  }

  private gameplayCamera(alpha: number, beta: number, radius: number) {
    this.camera.alpha = alpha;
    this.camera.beta = beta;
    this.camera.radius = radius;
  }

  // -------------------------------------------------------------------------
  // HUD helpers
  // -------------------------------------------------------------------------

  private buildPips() {
    this.ui.pips.innerHTML = DESTINATIONS.map(
      (d) => `<button type="button" class="pip" data-world="${d.id}" data-owner="none" style="--p:0" aria-label="Fly to ${d.name}"><i></i><b>${d.name}</b></button>`,
    ).join("");
    this.ui.pips.querySelectorAll<HTMLElement>(".pip").forEach((pip) => {
      const go = (event: Event) => {
        event.preventDefault();
        this.engageAutopilot(pip.dataset.world as DestinationId);
      };
      pip.addEventListener("pointerdown", go);
      this.uiRemovers.push(() => pip.removeEventListener("pointerdown", go));
    });
  }

  private refreshScoreboard() {
    this.ui.scoreYou.textContent = String(this.conquest.count("player"));
    this.ui.scoreRival.textContent = String(this.conquest.count("rival"));
    this.ui.pips.querySelectorAll<HTMLElement>(".pip").forEach((pip) => {
      const id = pip.dataset.world as DestinationId;
      const owner = this.conquest.owner[id];
      if (pip.dataset.owner !== owner) pip.dataset.owner = owner;
      const progress = owner === "none" ? this.conquest.claim[id] : owner === "rival" ? this.conquest.liberation[id] : 0;
      pip.style.setProperty("--p", String(Math.round(progress * 100)));
      pip.classList.toggle("is-claiming", owner === "none" && progress > 0.02);
      pip.classList.toggle("is-freeing", owner === "rival" && progress > 0.02);
      pip.classList.toggle("is-here", this.surface?.dest.id === id);
    });
  }

  private flash(text: string, duration = 1.7) {
    this.ui.message.textContent = text;
    this.ui.message.classList.add("is-visible");
    this.messageTime = duration;
  }

  private alert(text: string, tone: "warn" | "good" | "info" = "info", seconds = 5) {
    this.ui.alert.textContent = text;
    this.ui.alert.dataset.tone = tone;
    this.ui.alert.classList.add("is-visible");
    this.alertTime = seconds;
  }

  private say(name: string, text: string, seconds = 5) {
    this.ui.dialogueName.textContent = name;
    this.ui.dialogueText.textContent = text;
    this.ui.dialogue.classList.add("is-visible");
    if (this.surface) this.surface.dialogueTimer = seconds;
  }

  /**
   * Prompts are written as "E / VERB THING" (keyboard). On touch screens the big action button takes
   * over: it shows the verb and pulses, and the prompt just says what will happen.
   */
  private setPrompt(text: string | null) {
    const action = text?.startsWith("E / ") ? text.slice(4) : null;
    const defaultLabel = this.mode === "space" ? "LAND" : "ACT";
    const verb = action ? action.split(/[ ·]/)[0] : defaultLabel;
    if (this.ui.actionPrimary.textContent !== verb) this.ui.actionPrimary.textContent = verb;
    this.ui.act.classList.toggle("is-ready", !!action);
    if (!text) {
      this.ui.prompt.classList.remove("is-visible");
      return;
    }
    let shown = text;
    if (IS_TOUCH) shown = action ? `TAP ${verb} · ${action.slice(verb.length).replace(/^[ ·]+/, "") || verb}` : text.replace("SPACE / FIRE", "HOLD FIRE");
    if (this.ui.prompt.textContent !== shown) this.ui.prompt.textContent = shown;
    this.ui.prompt.classList.add("is-visible");
  }

  private hurtFlash(amount = 0.55) {
    this.ui.hurt.style.opacity = String(amount);
  }

  private updateHud() {
    const spaceLike = this.mode === "space";
    const dest = this.surface?.dest;
    this.ui.location.textContent = this.lastLocation;
    this.ui.hullLabel.textContent = spaceLike ? "HULL INTEGRITY" : "SUIT INTEGRITY";
    const value = spaceLike ? this.hull : this.playerHealth;
    this.ui.hullFill.style.width = `${clamp(value, 0, 100)}%`;
    this.ui.hullValue.textContent = `${Math.round(value)}%`;
    if (this.mode === "space") {
      this.ui.missionTag.textContent = "CONQUEST";
      this.ui.missionTitle.textContent = "CLAIM THE SYSTEM";
      this.ui.objective.textContent = `Land on a world to conquer it. Hold orbit beside a world to block a Vorthak claim. First to ${WIN_WORLDS} of ${DESTINATIONS.length} wins.`;
    } else if (dest) {
      this.ui.missionTag.textContent = dest.missionTag;
      this.ui.missionTitle.textContent = dest.missionTitle;
      this.ui.objective.textContent = this.surface?.done ? `${dest.name} is yours. Return to the Kestrel to lift off.` : dest.missionBrief;
    }
    this.refreshScoreboard();
  }

  // -------------------------------------------------------------------------
  // Menu
  // -------------------------------------------------------------------------

  private start() {
    this.ui.menu.classList.add("is-hidden");
    this.ui.root.querySelector<HTMLElement>(".cosmic-backdrop")?.classList.add("is-hidden");
    this.ui.hud.classList.remove("is-hidden");
    this.canvas.focus();
    this.enterSpace();
    this.flash("FLIGHT SYSTEMS ONLINE", 2.4);
    this.alert(`VORTHAK FLEET ARMING AT KYROS · CLAIM ${WIN_WORLDS} WORLDS FIRST`, "warn", 7);
  }

  private buildMenuScene() {
    this.setLighting({ sun: 3.4, ambient: 0.12, ambientColor: "#8fb4d8", env: 0.9, sunColor: "#ffe9d2", sunDirection: new Vector3(-0.7, -0.35, 0.6) });
    const sky = MeshBuilder.CreateSphere("menu-sky", { diameter: 500, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
    sky.material = texturedSky(this.scene, "menu-sky-mat", 0.55);
    sky.infiniteDistance = true;
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);
    const ship = createShip(this.scene, this.root, { style: "kestrel" });
    ship.position.set(4.6, 0, 0);
    ship.rotation.set(0.18, -0.65, -0.12);
    ship.scaling.setAll(1.15);
    getRig(ship)?.setThrottle(0.35);
    this.player = ship;
    const foe = createShip(this.scene, this.root, { style: "vorthak" });
    foe.position.set(12, 3.5, 14);
    foe.rotation.set(0.1, 2.6, 0.25);
    foe.scaling.setAll(0.9);
    getRig(foe)?.setThrottle(0.3);
    this.camera.alpha = -0.55;
    this.camera.beta = 1.18;
    this.camera.radius = 17;
    this.camera.setTarget(new Vector3(6, 0, 3));
    this.finishWorld();
  }

  // -------------------------------------------------------------------------
  // SPACE
  // -------------------------------------------------------------------------

  private enterSpace(near?: DestinationId) {
    this.mode = "space";
    this.seq = null;
    this.audio.setEngineActive(true);
    this.resetRoot();
    this.setCameraLimits(false);
    this.buildSpace(near);
    this.finishWorld();
    this.ui.hud.classList.remove("is-cinema");
    this.ui.actionPrimary.textContent = "LAND";
    this.ui.actionSecondary.textContent = "BOOST";
    this.setFade(0);
  }

  private ringMaterial(key: "none" | "player" | "rival") {
    if (!this.ringMats[key]) {
      const color = key === "player" ? new Color3(0.2, 2.2, 2.4) : key === "rival" ? new Color3(2.6, 0.45, 0.35) : new Color3(0.28, 0.4, 0.45);
      this.ringMats[key] = unlit(this.scene, `ring-${key}`, color);
    }
    return this.ringMats[key];
  }

  private beadMaterial(key: "off" | "rival" | "player") {
    const id = `bead-${key}`;
    if (!this.ringMats[id]) {
      const color = key === "player" ? new Color3(0.3, 2.6, 2.8) : key === "rival" ? new Color3(3, 0.5, 0.3) : new Color3(0.06, 0.09, 0.11);
      this.ringMats[id] = unlit(this.scene, id, color);
    }
    return this.ringMats[id];
  }

  private buildSpace(near?: DestinationId) {
    this.lastLocation = "WANDERLIGHT SYSTEM";
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 0.94;
    this.camera.radius = 38;
    this.setLighting({ sun: 0, ambient: 0.32, ambientColor: "#9fb7d6", env: 0.8 });

    const sky = MeshBuilder.CreateSphere("milky-way", { diameter: 600, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
    sky.material = texturedSky(this.scene, "milky-way-mat", 0.22);
    sky.infiniteDistance = true;
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);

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
    // The worlds are spread far apart now; a gentle falloff keeps distant ships readable.
    starLight.intensity = 3.2;
    starLight.range = 600;
    starLight.falloffType = Light.FALLOFF_STANDARD;
    starLight.parent = this.root;

    const dustMat = unlit(this.scene, "star-dust-mat", new Color3(1.6, 1.7, 1.9));
    for (let i = 0; i < 220; i += 1) {
      const angle = i * 2.39996;
      const radius = 16 + ((i * 37) % 100);
      const dust = MeshBuilder.CreateSphere(`star-dust-${i}`, { diameter: i % 7 === 0 ? 0.08 : 0.04, segments: 3 }, this.scene);
      dust.position.set(Math.cos(angle) * radius, ((i * 13) % 9) - 4, Math.sin(angle) * radius);
      dust.parent = this.root;
      dust.material = dustMat;
      noShadow(dust);
    }

    DESTINATIONS.forEach((dest, index) => {
      const maps = planetMaps(this.scene, dest.id, "low");
      const body = MeshBuilder.CreateSphere(`body-${dest.id}`, { diameter: dest.radius * 2, segments: 64 }, this.scene);
      body.position = dest.position.clone();
      body.parent = this.root;
      const tint = ATMOSPHERE_TINT[dest.id];
      const atmoColor = new Color3(tint[0], tint[1], tint[2]);
      const starLight = { kind: "point" as const, position: Vector3.Zero() };
      const surface = planetSurfaceMaterial(this.scene, body, `planet-${dest.id}`, {
        albedo: maps.albedo,
        emissive: maps.emissive,
        clouds: maps.clouds,
        emissiveNightOnly: dest.id === "thalassa",
        emissiveStrength: dest.id === "kyros" ? 1.8 : dest.id === "thalassa" ? 1.6 : 1.0,
        water: dest.water,
        atmosphere: atmoColor,
        atmosphereStrength: dest.atmosphere ? (dest.type === "MOON" ? 0.35 : 0.6) : 0,
        sunColor: new Color3(1.75, 1.55, 1.3),
        light: starLight,
      });
      if (dest.atmosphere) {
        const air = MeshBuilder.CreateSphere(`atmosphere-${dest.id}`, { diameter: dest.radius * 2.14, segments: 48 }, this.scene);
        air.position = dest.position.clone();
        air.parent = this.root;
        planetHaloMaterial(this.scene, air, `atmo-${dest.id}`, atmoColor, dest.type === "MOON" ? 0.5 : 0.9, starLight);
        noShadow(air);
      }
      const orbit = MeshBuilder.CreateTorus(`orbit-${dest.id}`, { diameter: dest.position.length() * 2, thickness: 0.025, tessellation: 96 }, this.scene);
      orbit.rotation.x = Math.PI / 2;
      orbit.parent = this.root;
      orbit.material = pbr(this.scene, `orbit-mat-${index}`, Color3.Black(), { emissive: CYAN.scale(0.2), alpha: 0.32 });
      noShadow(orbit);

      // Ownership ring with claim beads
      const ring = MeshBuilder.CreateTorus(`own-ring-${dest.id}`, { diameter: (dest.radius + 1.15) * 2, thickness: 0.07, tessellation: 64 }, this.scene);
      ring.position = dest.position.clone();
      ring.parent = this.root;
      ring.material = this.ringMaterial("none");
      noShadow(ring);
      const beads: Mesh[] = [];
      for (let b = 0; b < 24; b += 1) {
        const a = (b / 24) * Math.PI * 2;
        const bead = MeshBuilder.CreateSphere("claim-bead", { diameter: 0.2, segments: 6 }, this.scene);
        bead.position.set(dest.position.x + Math.cos(a) * (dest.radius + 1.6), 0, dest.position.z + Math.sin(a) * (dest.radius + 1.6));
        bead.parent = this.root;
        bead.material = this.beadMaterial("off");
        noShadow(bead);
        beads.push(bead);
      }
      this.planetViews.set(dest.id, { body, surface, cloudDrift: 0, ring, beads });
    });

    // The player's ship
    const ship = createShip(this.scene, this.root, { style: "kestrel" });
    ship.scaling.setAll(0.62);
    const start = near
      ? DESTINATION_BY_ID[near].position.clone().scale(1).add(DESTINATION_BY_ID[near].position.normalizeToNew().scale(-(DESTINATION_BY_ID[near].radius + 3.6)))
      : new Vector3(0, 0.7, -13);
    start.y = 0.7;
    ship.position = start;
    this.heading = Math.PI;
    ship.rotation.y = this.heading;
    this.player = ship;

    // Vorthak shipyard orbiting Kyros
    this.buildYard();
    this.syncRivalMeshes(0);
  }

  private buildYard() {
    const kyros = DESTINATION_BY_ID.kyros.position;
    const node = new TransformNode("yard", this.scene);
    node.parent = this.root;
    node.position.set(kyros.x + 6.5, 0.4, kyros.z + 4.8);
    const iron = pbr(this.scene, "yard-iron", new Color3(0.18, 0.18, 0.2), { metallic: 0.7, roughness: 0.45 });
    const glow = pbr(this.scene, "yard-glow", new Color3(0.2, 0.02, 0.01), { emissive: new Color3(3, 0.35, 0.2) });
    const ring = MeshBuilder.CreateTorus("yard-ring", { diameter: 4.6, thickness: 0.2, tessellation: 40 }, this.scene);
    ring.parent = node;
    ring.rotation.x = Math.PI / 2;
    ring.material = iron;
    const inner = MeshBuilder.CreateTorus("yard-ring-glow", { diameter: 4.0, thickness: 0.06, tessellation: 40 }, this.scene);
    inner.parent = node;
    inner.rotation.x = Math.PI / 2;
    inner.material = glow;
    noShadow(inner);
    for (let i = 0; i < 4; i += 1) {
      const arm = MeshBuilder.CreateBox("yard-arm", { width: 2.6, height: 0.14, depth: 0.14 }, this.scene);
      arm.parent = node;
      arm.rotation.y = (i / 4) * Math.PI;
      arm.material = iron;
    }
    const hull = createShip(this.scene, node, { style: "vorthak" });
    hull.scaling.setAll(0.2);
    const rig = getRig(hull)!;
    rig.setThrottle(0);
    const light = new PointLight("yard-light", new Vector3(0, 1, 0), this.scene);
    light.diffuse = new Color3(1, 0.3, 0.2);
    light.intensity = 12;
    light.range = 8;
    light.parent = node;
    const sparks = new TransformNode("yard-sparks", this.scene);
    sparks.parent = node;
    sparks.position.set(0, 0.5, 0);
    createSparks(this.scene, sparks);
    this.yard = { hull, rig, ring, light };
  }

  private updateYard() {
    if (!this.yard) return;
    const active = this.conquest.shipyardActive;
    const building = this.conquest.raiders.length < TUNING.maxRaiders;
    const p = building ? this.conquest.buildProgress : 1;
    this.yard.hull.setEnabled(active);
    this.yard.hull.scaling.setAll(0.1 + 0.34 * p);
    this.yard.hull.rotation.y += 0.004;
    this.yard.light.intensity = active ? 12 : 0;
    this.yard.ring.material = active ? this.ringMaterial("rival") : this.ringMaterial("player");
  }

  private spaceBolt(from: Vector3, direction: Vector3, friendly: boolean) {
    const key = friendly ? "player" : "enemy";
    if (!this.boltMats[key]) this.boltMats[key] = unlit(this.scene, `bolt-${key}`, friendly ? new Color3(0.3, 2.4, 2.8) : new Color3(3, 0.5, 0.3));
    const bolt = MeshBuilder.CreateCapsule("space-bolt", { height: 1.0, radius: 0.06, tessellation: 8 }, this.scene);
    bolt.parent = this.root;
    bolt.position = from.clone();
    bolt.rotation.set(Math.PI / 2, Math.atan2(direction.x, direction.z), 0);
    bolt.material = this.boltMats[key]!;
    noShadow(bolt);
    this.projectiles.push({ mesh: bolt, velocity: direction.scale(friendly ? 24 : 12), life: friendly ? 1.3 : 2.4, friendly, damage: friendly ? 1 : 7 });
  }

  private fireSpace() {
    if (!this.player || this.fireCooldown > 0) return;
    this.fireCooldown = 0.22;
    this.audio.play("shot");
    haptic("light");
    let aim = new Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    let best = 24;
    for (const ship of this.conquest.ships) {
      const d = Math.hypot(ship.x - this.player.position.x, ship.z - this.player.position.z);
      if (d < best) {
        best = d;
        aim = new Vector3(ship.x - this.player.position.x, 0, ship.z - this.player.position.z).normalize();
      }
    }
    this.heading = Math.atan2(aim.x, aim.z);
    this.spaceBolt(this.player.position.add(aim.scale(1.5)), aim, true);
  }

  private updateSpaceProjectiles(delta: number) {
    if (!this.player) return;
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= delta;
      p.mesh.position.addInPlace(p.velocity.scale(delta));
      let alive = p.life > 0;
      if (alive && p.friendly) {
        for (const ship of this.conquest.ships) {
          if (Math.hypot(ship.x - p.mesh.position.x, ship.z - p.mesh.position.z) < (ship.kind === "flagship" ? 1.9 : 1.4)) {
            const pos = new Vector3(ship.x, 0.7, ship.z);
            const killed = this.conquest.damageShip(ship.id, p.damage);
            const view = this.rivalViews.get(ship.id);
            if (view) view.flash = 0.25;
            explode(this.scene, pos, killed ? 1.5 : 0.35, new Color3(1, 0.5, 0.2));
            this.audio.play("impact");
            if (killed) this.flash(ship.kind === "flagship" ? "VORTHAK FLAGSHIP DESTROYED" : "RAIDER DESTROYED", 1.6);
            alive = false;
            break;
          }
        }
      } else if (alive && !p.friendly && this.invulnerable <= 0) {
        if (Math.hypot(this.player!.position.x - p.mesh.position.x, this.player!.position.z - p.mesh.position.z) < 1.5) {
          this.hull = Math.max(0, this.hull - p.damage);
          haptic("heavy");
          this.hurtFlash(0.35);
          explode(this.scene, this.player!.position.add(new Vector3(0, 0.6, 0)), 0.3, new Color3(1, 0.4, 0.2));
          this.audio.play("impact");
          alive = false;
        }
      }
      if (!alive) p.mesh.dispose(false, true);
      return alive;
    });
    if (this.hull <= 0) {
      this.hull = 50;
      this.invulnerable = 5;
      this.player.position.set(0, 0.7, -13);
      this.projectiles.forEach((p) => p.mesh.dispose(false, true));
      this.projectiles = [];
      this.flash("HULL BREACH · EMERGENCY JUMP TO SAFE ORBIT", 2.6);
    }
  }

  private syncRivalMeshes(delta: number) {
    const seen = new Set<number>();
    for (const ship of this.conquest.ships) {
      seen.add(ship.id);
      let view = this.rivalViews.get(ship.id);
      if (!view) {
        const node = createShip(this.scene, this.root, { style: "vorthak" });
        node.scaling.setAll(ship.kind === "flagship" ? 0.7 : 0.46);
        view = { node, rig: getRig(node)!, kind: ship.kind, flash: 0 };
        this.rivalViews.set(ship.id, view);
      }
      view.node.position.set(ship.x, 0.7 + Math.sin(this.time * 1.4 + ship.id) * 0.06, ship.z);
      // Bank into turns
      const turn = wrapAngle(ship.heading - view.node.rotation.y);
      view.node.rotation.y = ship.heading;
      view.node.rotation.z = lerp(view.node.rotation.z, clamp(-turn * 6, -0.5, 0.5), clamp(delta * 4, 0, 1));
      view.rig.setThrottle(ship.state === "docked" ? 0 : ship.thrust);
      view.rig.update(this.time);
      view.flash = Math.max(0, view.flash - delta);
      view.node.scaling.x = (ship.kind === "flagship" ? 0.7 : 0.46) * (1 + view.flash * 0.25);
    }
    this.rivalViews.forEach((view, id) => {
      if (!seen.has(id)) {
        view.node.dispose(false, true);
        this.rivalViews.delete(id);
      }
    });
  }

  private refreshOwnership() {
    for (const dest of DESTINATIONS) {
      const view = this.planetViews.get(dest.id);
      if (!view) continue;
      const owner = this.conquest.owner[dest.id];
      view.ring.material = this.ringMaterial(owner);
      const claim = this.conquest.claim[dest.id];
      const free = this.conquest.liberation[dest.id];
      const lit = owner === "none" ? Math.round(claim * 24) : owner === "rival" ? Math.round(free * 24) : 0;
      const litMat = owner === "none" ? this.beadMaterial("rival") : this.beadMaterial("player");
      view.beads.forEach((bead, i) => {
        bead.material = i < lit ? litMat : this.beadMaterial("off");
      });
    }
  }

  private updateSpace(delta: number) {
    if (!this.player) return;
    const rig = getRig(this.player);
    this.fireCooldown = Math.max(0, this.fireCooldown - delta);
    this.invulnerable = Math.max(0, this.invulnerable - delta);
    const axis = this.input.axis();
    const boosting = this.input.isHeld("boost") || this.boostTimer > 0;
    const speed = boosting ? 34 : 18;
    const desired = new Vector3(axis.x, 0, axis.y);
    let throttle = Math.min(1, desired.length());
    if (throttle > 0.02) this.autopilot = null;
    // Autopilot (tap a world): fly to a parking orbit beside it and hold there.
    if (throttle <= 0.02 && this.autopilot) {
      const dest = DESTINATION_BY_ID[this.autopilot];
      const from = this.player.position.subtract(dest.position);
      from.y = 0;
      if (from.lengthSquared() < 0.01) from.z = -1;
      const park = dest.position.add(from.normalize().scale(dest.radius + 3));
      const to = park.subtract(this.player.position);
      to.y = 0;
      const dist = to.length();
      if (dist > 0.4) {
        desired.copyFrom(to.normalize());
        throttle = clamp(dist / 14, 0.15, 1);
      } else {
        this.autopilot = null;
        haptic("medium");
      }
    }
    let turn = 0;
    if (throttle > 0.02) {
      desired.normalize();
      this.player.position.addInPlace(desired.scale(speed * throttle * delta));
      const target = Math.atan2(desired.x, desired.z);
      turn = wrapAngle(target - this.heading);
      this.heading = wrapAngle(this.heading + turn * clamp(delta * 8, 0, 1));
    }
    this.player.rotation.y = this.heading;
    this.player.rotation.z = lerp(this.player.rotation.z, clamp(-turn * 0.45, -0.5, 0.5), clamp(delta * 6, 0, 1));
    this.player.position.x = clamp(this.player.position.x, -105, 105);
    this.player.position.z = clamp(this.player.position.z, -100, 100);
    rig?.setThrottle(throttle > 0.02 ? (boosting ? 1 : 0.35 + 0.4 * throttle) : 0.12);
    rig?.update(this.time);

    if (this.input.consume("pulse")) {
      this.boostTimer = 2.1;
      this.flash("VECTOR PULSE ENGAGED", 1.2);
    }
    this.boostTimer = Math.max(0, this.boostTimer - delta);
    if (this.input.consume("fire") || this.input.isHeld("fire") || (this.demo && this.params.get("demo") === "space" && this.params.has("shoot") && this.time % 0.4 < delta)) this.fireSpace();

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

    this.updateSpaceProjectiles(delta);
    this.syncRivalMeshes(delta);
    this.updateYard();
    this.refreshOwnership();

    let nearby: Destination | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const dest of DESTINATIONS) {
      const distance = Vector3.Distance(this.player.position, dest.position);
      if (distance < dest.radius + 4 && distance < nearestDistance) {
        nearestDistance = distance;
        nearby = dest;
      }
      const view = this.planetViews.get(dest.id);
      if (view) {
        view.body.rotation.y += delta * (0.08 + dest.radius * 0.01);
        // Clouds drift a little faster than the ground turns.
        view.cloudDrift += delta * 0.004;
        view.surface.setCloudOffset(view.cloudDrift);
      }
    }
    this.nearbyDestination = nearby;

    // Compass: toward the world the Vorthak are claiming, else the nearest free world.
    const claim = this.conquest.activeClaim;
    let target: Destination | null = claim ? DESTINATION_BY_ID[claim.world] : null;
    if (!target) {
      let best = Number.POSITIVE_INFINITY;
      for (const dest of DESTINATIONS) {
        if (this.conquest.owner[dest.id] === "player") continue;
        const d = Vector3.Distance(this.player.position, dest.position);
        if (d < best) {
          best = d;
          target = dest;
        }
      }
    }
    if (target) {
      this.ui.compass.style.transform = `translateX(-50%) rotate(${Math.atan2(target.position.x - this.player.position.x, target.position.z - this.player.position.z)}rad)`;
      const au = Math.round(Vector3.Distance(this.player.position, target.position) * 10);
      this.ui.status.textContent = claim ? `VORTHAK CLAIMING ${target.name} · ${Math.round(claim.progress * 100)}% · ${au} AU` : `NEAREST FREE WORLD ${target.name} · ${au} AU`;
    } else {
      this.ui.status.textContent = "ALL WORLDS SECURED";
    }

    if (nearby) {
      const owned = this.conquest.owner[nearby.id] === "player";
      this.setPrompt(owned ? `${nearby.name.toUpperCase()} IS ALREADY OURS` : `E / LAND ON ${nearby.name.toUpperCase()} · ${nearby.missionTitle}`);
      if (this.input.consume("interact") && !owned) this.beginDescent(nearby);
    } else {
      this.setPrompt(null);
      this.input.consume("interact");
    }
  }

  // -------------------------------------------------------------------------
  // CINEMATICS: descent
  // -------------------------------------------------------------------------

  private setFade(alpha: number, color = "#000") {
    this.ui.fade.style.background = color;
    this.ui.fade.style.opacity = String(clamp(alpha, 0, 1));
  }

  private beginDescent(dest: Destination) {
    this.mode = "descent";
    this.audio.setEngineActive(true);
    this.resetRoot();
    this.setCameraLimits(true);
    this.seq = { kind: "descent", t: 0, dest, stage: "orbit", captionIndex: -1 };
    this.buildOrbitWorld(dest);
    this.ui.hud.classList.add("is-cinema");
    this.lastLocation = `${dest.name} / ORBITAL DESCENT`;
    this.setFade(1);
    this.stepSequence(0);
  }

  private buildOrbitWorld(dest: Destination) {
    // Airless moons get a more frontal sun so their cratered surface reads during the burn.
    const sunDirection = dest.atmosphere ? new Vector3(0.4, -0.75, -0.5).normalize() : new Vector3(0.35, -0.7, -0.62).normalize();
    this.setLighting({ sun: 4.4, ambient: 0.05, ambientColor: "#8fa8d0", env: 0.2, sunColor: "#fff1dc", sunDirection });
    const sky = MeshBuilder.CreateSphere("orbit-sky", { diameter: 900, segments: 32, sideOrientation: Mesh.BACKSIDE }, this.scene);
    sky.material = texturedSky(this.scene, "orbit-sky-mat", 0.3);
    sky.infiniteDistance = true;
    sky.parent = this.root;
    noShadow(sky);
    this.skyMeshes.push(sky);

    const R = 260;
    const maps = planetMaps(this.scene, dest.id, "high");
    const planet = MeshBuilder.CreateSphere("descent-planet", { diameter: R * 2, segments: 128 }, this.scene);
    planet.parent = this.root;
    // Tilt the planet so the orbit passes over its equator (oceans, cities) instead of the polar cap.
    planet.rotation.set(Math.PI / 2 - 0.3, 0.6, 0);
    const tint = ATMOSPHERE_TINT[dest.id];
    const atmoColor = new Color3(tint[0], tint[1], tint[2]);
    const sunLight = { kind: "directional" as const, direction: sunDirection };
    const surface = planetSurfaceMaterial(this.scene, planet, "descent-planet-mat", {
      albedo: maps.albedo,
      emissive: maps.emissive,
      clouds: maps.clouds,
      emissiveNightOnly: dest.id === "thalassa",
      emissiveStrength: dest.id === "kyros" ? 1.6 : dest.id === "thalassa" ? 1.5 : 1.0,
      water: dest.water,
      atmosphere: atmoColor,
      atmosphereStrength: dest.atmosphere ? 0.7 : 0,
      sunColor: new Color3(1.7, 1.6, 1.48),
      light: sunLight,
    });
    const clouds: Mesh | null = null;
    let atmosphere: Mesh | null = null;
    if (dest.atmosphere) {
      atmosphere = MeshBuilder.CreateSphere("descent-atmosphere", { diameter: R * 2 * 1.035, segments: 96 }, this.scene);
      atmosphere.parent = this.root;
      planetHaloMaterial(this.scene, atmosphere, "descent-atmo", atmoColor, 1.1, sunLight);
      noShadow(atmosphere);
    }
    this.orbitSurface = surface;
    const ship = createShip(this.scene, this.root, { style: "kestrel" });
    const rig = getRig(ship)!;
    this.player = ship;
    this.orbit = { planet, clouds, atmosphere, ship, rig, radius: R, dest };
    this.finishWorld();
  }

  private orbitPose(t: number) {
    const orbit = this.orbit!;
    const R = orbit.radius;
    const theta = (tt: number) => -0.1 + 0.034 * tt;
    const height = (tt: number) => (tt < 3 ? 38 - 4 * (tt / 3) : 34 * (1 - Math.pow(Math.min(1, (tt - 3) / 5.2), 1.6)));
    const at = (tt: number) => {
      const r = R + height(tt);
      const a = theta(tt);
      return new Vector3(Math.sin(a) * r, Math.cos(a) * r, 0);
    };
    const P = at(t);
    const dir = at(t + 0.05).subtract(P).normalize();
    const U = P.normalizeToNew();
    const T = new Vector3(Math.cos(theta(t)), -Math.sin(theta(t)), 0);
    const N = new Vector3(0, 0, 1);

    // Attitude: prograde, flip to retrograde for the burn, then flip back and pitch up for entry.
    const airless = !orbit.dest.atmosphere;
    let yaw = 0;
    if (t > 1.0) yaw = Math.PI * smoother(norm(1.0, 2.0, t));
    if (t > 3.6) yaw = Math.PI + Math.PI * smoother(norm(3.6, 4.8, t));
    let forward = rotateAround(dir, U, yaw);
    const pitch = (airless ? 0.12 : 0.52) * smoother(norm(4.2, 5.4, t));
    if (pitch > 0) {
      const right = Vector3.Cross(U, forward).normalize();
      let candidate = rotateAround(forward, right, pitch);
      if (Vector3.Dot(candidate, U) < Vector3.Dot(forward, U)) candidate = rotateAround(forward, right, -pitch);
      forward = candidate;
    }
    const burn = t > 2.0 && t < 3.7 ? smooth(norm(2.0, 2.4, t)) * (1 - smooth(norm(3.4, 3.7, t))) : 0;
    const heat = airless ? 0 : smooth(norm(4.7, 6.0, t)) * (1 - smooth(norm(7.4, 8.4, t)));
    return { P, dir, U, T, N, forward, burn, heat, altitude: height(t) };
  }

  private stepDescentOrbit(delta: number) {
    const seq = this.seq!;
    const orbit = this.orbit!;
    seq.t += delta;
    const t = seq.t;
    const pose = this.orbitPose(t);
    const airless = !orbit.dest.atmosphere;
    const ship = orbit.ship;
    ship.position.copyFrom(pose.P);
    ship.rotationQuaternion = lookQuaternion(pose.forward, pose.U);
    orbit.rig.setThrottle(Math.max(pose.burn, airless && t > 4 ? smooth(norm(4, 4.6, t)) * 0.8 : 0));
    orbit.rig.setPlasma(pose.heat);
    orbit.rig.update(this.time);
    this.orbitCloudDrift += delta * 0.002;
    this.orbitSurface?.setCloudOffset(this.orbitCloudDrift);

    // Camera drifts from a side view to a trailing shot as heating builds.
    const keys = [
      [0, 4, 2.5, 13, 3],
      [3, -3, 3.5, 12, 1],
      [4.5, -9, 4.5, 11, 0],
      [6, -14, 5, 8, 0],
      [8.4, -18, 4, 4, 0],
    ];
    const [cx, cy, cz, lx] = sampleKeys(t, keys);
    const shake = pose.heat * 0.16 + pose.burn * 0.05;
    const jitter = new Vector3((Math.sin(this.time * 47) + Math.sin(this.time * 31)) * shake, Math.sin(this.time * 53) * shake, Math.cos(this.time * 41) * shake);
    const camPos = pose.P.add(pose.T.scale(cx)).add(pose.U.scale(cy)).add(pose.N.scale(cz)).add(jitter);
    this.aimCamera(camPos, pose.P.add(pose.T.scale(lx)));

    // Overlays
    this.ui.heat.style.opacity = String(pose.heat * 0.75);
    this.audio.setRumble(clamp(pose.heat * 0.9 + pose.burn * 0.6 + 0.12, 0, 1));
    const cutStart = airless ? 7.4 : 7.5;
    const fadeIn = 1 - smooth(norm(0, 0.9, t));
    const fadeOut = smooth(norm(cutStart, ORBIT_END - 0.1, t));
    const flashColor = airless ? "#000" : orbit.dest.id === "kyros" ? "#ffd0a0" : "#eef6ff";
    this.setFade(Math.max(fadeIn, fadeOut), fadeIn > fadeOut ? "#000" : flashColor);

    const altKm = pose.altitude * 3.2;
    const speed = 7.8 * (0.25 + 0.75 * Math.pow(pose.altitude / 38, 1.15));
    this.ui.cineTelemetry.innerHTML = `<span>${orbit.dest.name.toUpperCase()}</span><b>ALT ${altKm.toFixed(0).padStart(3, "0")} KM</b><b>VEL ${speed.toFixed(1)} KM/S</b>${pose.heat > 0.1 ? `<b class="hot">HULL TEMP ${(1200 + pose.heat * 1500).toFixed(0)} °C</b>` : ""}`;
    this.setCaption(airless ? "orbit-airless" : "orbit", t);

    if (t >= ORBIT_END) this.cutToGround();
  }

  private setCaption(set: keyof typeof CAPTIONS, t: number) {
    const list = CAPTIONS[set];
    let index = -1;
    for (let i = 0; i < list.length; i += 1) if (t >= list[i][0]) index = i;
    if (this.seq && index !== this.seq.captionIndex) {
      this.seq.captionIndex = index;
      this.ui.cineCaption.textContent = index >= 0 ? list[index][1] : "";
      this.ui.cineCaption.classList.remove("is-pop");
      void this.ui.cineCaption.offsetWidth;
      this.ui.cineCaption.classList.add("is-pop");
    }
  }

  /** The cut from orbital view to the ground happens under a flash of cloud or a fade to black. */
  private cutToGround() {
    const seq = this.seq!;
    const dest = seq.dest;
    this.resetRoot();
    this.setCameraLimits(true);
    this.mode = "descent";
    seq.stage = "ground";
    seq.t = 0;
    seq.captionIndex = -1;
    this.buildSurface(dest, true);
    this.ui.hud.classList.add("is-cinema");
  }

  private stepDescentGround(delta: number) {
    const seq = this.seq!;
    const s = this.surface!;
    seq.t += delta;
    const t = seq.t;
    const { ship, rig, world, dust } = s;
    const P = world.padCenter;
    const clearance = rig.groundClearance;

    // Glide in from the sky, flare, hover, settle.
    const B1 = 5.6;
    const A = P.add(new Vector3(-60, 72, -150));
    const H = P.add(new Vector3(0, 15, 0));
    const c1 = A.add(new Vector3(50, -6, 70));
    const c2 = H.add(new Vector3(-6, 16, -46));
    const bez = (u: number) => {
      const k = 1 - u;
      return A.scale(k * k * k).add(c1.scale(3 * k * k * u)).add(c2.scale(3 * k * u * u)).add(H.scale(u * u * u));
    };
    const ease = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 1.8);
    const u = ease(t / B1);
    let pos: Vector3;
    let forward: Vector3;
    if (t < B1) {
      pos = bez(u);
      forward = bez(Math.min(1, ease((t + 0.05) / B1))).subtract(pos);
      if (forward.lengthSquared() < 1e-6) forward = new Vector3(0, 0, 1);
      forward.normalize();
      const flare = 0.5 * smooth(norm(3.6, B1, t));
      const right = Vector3.Cross(Vector3.Up(), forward).normalize();
      let rotated = rotateAround(forward, right, flare);
      if (rotated.y < forward.y) rotated = rotateAround(forward, right, -flare);
      forward = rotated;
    } else {
      pos = H.clone();
      forward = new Vector3(0, 0, 1);
    }
    const yaw = world.shipYaw;
    const level = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const glideQuat = lookQuaternion(forward, Vector3.Up());
    const hoverQuat = lookQuaternion(level, Vector3.Up());
    const blend = smoother(norm(B1 - 0.4, B1 + 1.4, t));
    ship.rotationQuaternion = Quaternion.Slerp(glideQuat, hoverQuat, blend);

    // Vertical settle
    const D0 = 6.0;
    const D1 = 9.4;
    const settle = smoother(norm(D0, D1, t));
    const height = lerp(H.y, P.y + clearance, settle);
    if (t >= B1) pos = new Vector3(P.x + Math.sin(t * 1.7) * 0.3 * (1 - settle), height, P.z + Math.cos(t * 1.3) * 0.25 * (1 - settle));
    else if (t >= D0) pos.y = height;
    // Touchdown bounce
    const bounce = t > D1 ? Math.exp(-(t - D1) * 5) * Math.sin((t - D1) * 14) * 0.07 : 0;
    ship.position.copyFrom(pos);
    ship.position.y += bounce;

    // Systems
    const throttle = t < 4.5 ? 0.3 : t < D1 - 0.8 ? 0.9 : t < D1 ? 0.5 : Math.max(0, 0.5 * (1 - (t - D1) / 1.0));
    rig.setThrottle(throttle);
    rig.setGear(norm(5.4, 7.0, t));
    rig.setHatch(smooth(norm(10.4, 11.6, t)));
    rig.update(this.time);
    const above = ship.position.y - (P.y + clearance);
    const dustRate = 260 * Math.pow(smooth(1 - above / 13), 1.4) * Math.min(1, throttle * 1.4);
    dust.setRate(Math.max(0, dustRate));
    dust.emitter.position.set(ship.position.x, P.y + 0.1, ship.position.z);

    // Explorer walks out of the ramp
    const hatchLocal = new Vector3(-2.6, 0, -0.4);
    const hatchWorld = Vector3.TransformCoordinates(hatchLocal, Matrix.RotationY(yaw)).add(new Vector3(P.x, P.y, P.z));
    const walk = smooth(norm(11.1, 12.6, t));
    s.explorer.setEnabled(t > 11.0);
    s.explorer.position = Vector3.Lerp(hatchWorld, world.spawn, walk);
    s.explorer.rotation.y = Math.atan2(world.spawn.x - hatchWorld.x, world.spawn.z - hatchWorld.z);
    this.walkPhase += delta * (world.airless ? 6.5 : 9.5);
    animateExplorer(s.explorer, this.walkPhase, walk > 0.01 && walk < 0.99 ? 1 : 0, world.airless ? 0.4 : 1);

    // Camera
    const G1 = P.add(new Vector3(22, 2.6, -34));
    const G2 = P.add(new Vector3(-15, 3.4, -11));
    const G3 = P.add(new Vector3(-13, 5.6, -17));
    const lookAt = ship.position.add(new Vector3(0, 0.4, 0));
    let camPos: Vector3;
    if (t < 3) camPos = G1;
    else if (t < 6.4) camPos = Vector3.Lerp(G1, G2, smooth(norm(3, 6.4, t)));
    else camPos = Vector3.Lerp(G2, G3, smooth(norm(6.4, 9.6, t)));
    const gameTarget = world.spawn.add(new Vector3(0, 0.7, 0));
    const gamePos = gameTarget.add(new Vector3(0, 32 * Math.cos(world.cameraBeta), -32 * Math.sin(world.cameraBeta)));
    const toGame = smooth(norm(11.6, 13.0, t));
    const camFinal = Vector3.Lerp(camPos, gamePos, toGame);
    const targetFinal = Vector3.Lerp(lookAt, gameTarget, toGame);
    const rumble = clamp((throttle * 0.9) * (1 - toGame), 0, 1) * 0.05 * (above < 14 ? 1 : 0.2);
    this.aimCamera(camFinal.add(new Vector3(Math.sin(this.time * 51) * rumble, Math.cos(this.time * 43) * rumble, 0)), targetFinal);

    // Focus on the ship while it lands, then on the explorer walking down the ramp.
    const focusTarget = t > 11 ? s.explorer.position : ship.position;
    this.render.setFocus(toGame > 0.5 ? null : Vector3.Distance(camFinal, focusTarget));

    // Overlays
    this.ui.heat.style.opacity = "0";
    this.audio.setRumble(clamp(throttle * 0.8, 0, 1) * (1 - toGame * 0.8));
    const fadeIn = 1 - smooth(norm(0, 0.9, t));
    this.setFade(fadeIn, world.flashColor);
    const velocity = this.lastShipPos ? ship.position.subtract(this.lastShipPos).length() / Math.max(delta, 0.016) : 0;
    this.lastShipPos = ship.position.clone();
    this.ui.cineTelemetry.innerHTML = `<span>${seq.dest.name.toUpperCase()}</span><b>ALT ${Math.max(0, above * 7).toFixed(0).padStart(3, "0")} M</b><b>VEL ${(velocity * 7).toFixed(0)} M/S</b>`;
    this.setCaption("ground", t);

    if (t >= GROUND_END) this.finishLanding();
  }

  private finishLanding() {
    const s = this.surface!;
    this.seq = null;
    this.mode = "surface";
    this.render.setFocus(null);
    s.ship.rotationQuaternion = null;
    s.ship.rotation.set(0, s.world.shipYaw, 0);
    s.ship.position.set(s.world.padCenter.x, s.world.padCenter.y + s.rig.groundClearance, s.world.padCenter.z);
    s.rig.setThrottle(0);
    s.rig.setGear(1);
    s.rig.setHatch(1);
    s.dust.setRate(0);
    haptic("heavy");
    s.explorer.setEnabled(true);
    s.explorer.position.copyFrom(s.world.spawn);
    this.setCameraLimits(false);
    this.gameplayCamera(-Math.PI / 2, s.world.cameraBeta, 32);
    this.camera.setTarget(s.world.spawn.add(new Vector3(0, 0.7, 0)));
    this.ui.hud.classList.remove("is-cinema");
    this.setFade(0);
    this.audio.setRumble(0);
    this.audio.setEngineActive(false);
    this.lastLocation = `${s.dest.name} / ${s.dest.missionTitle}`;
    this.flash(`SURFACE CONFIRMED: ${s.dest.name.toUpperCase()}`, 2.4);
    this.say("MISSION", s.dest.missionBrief, 6);
  }

  // -------------------------------------------------------------------------
  // TAKEOFF
  // -------------------------------------------------------------------------

  private beginTakeoff() {
    const s = this.surface;
    if (!s) return;
    this.mode = "takeoff";
    this.seq = { kind: "takeoff", t: 0, dest: s.dest, stage: "ground", captionIndex: -1 };
    this.setCameraLimits(true);
    this.ui.hud.classList.add("is-cinema");
    this.setPrompt(null);
    this.audio.setEngineActive(true);
    this.lastShipPos = null;
  }

  private stepTakeoff(delta: number) {
    const seq = this.seq!;
    const s = this.surface!;
    seq.t += delta;
    const t = seq.t;
    const { ship, rig, world, dust } = s;
    const P = world.padCenter;
    const clearance = rig.groundClearance;
    const yaw = world.shipYaw;
    const level = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));

    s.explorer.setEnabled(t < 0.5);
    rig.setHatch(1 - smooth(norm(0.1, 0.9, t)));
    const lift = Math.max(0, t - 1.5);
    const y = P.y + clearance + 0.5 * 2.6 * lift * lift;
    const forwardRun = Math.max(0, t - 3.6);
    const run = 0.5 * 12 * forwardRun * forwardRun;
    ship.position.set(P.x + level.x * run, y + run * 0.35, P.z + level.z * run);
    const pitch = 0.95 * smoother(norm(3.4, 5.6, t));
    const right = Vector3.Cross(Vector3.Up(), level).normalize();
    let nose = rotateAround(level, right, pitch);
    if (nose.y < level.y) nose = rotateAround(level, right, -pitch);
    ship.rotationQuaternion = lookQuaternion(nose, Vector3.Up());
    rig.setThrottle(smooth(norm(0.5, 1.4, t)));
    rig.setGear(1 - norm(2.2, 3.4, t));
    rig.update(this.time);
    const above = ship.position.y - (P.y + clearance);
    dust.setRate(300 * Math.pow(smooth(1 - above / 14), 1.3) * smooth(norm(0.7, 1.4, t)));
    dust.emitter.position.set(P.x, P.y + 0.1, P.z);

    const G2 = P.add(new Vector3(-15, 3.4, -11));
    const camTarget = ship.position.add(new Vector3(0, 0.5, 0));
    const camPos = t < 3.5 ? G2 : Vector3.Lerp(G2, G2.add(new Vector3(-6, 2, -8)), smooth(norm(3.5, 6, t)));
    this.render.setFocus(Vector3.Distance(camPos, camTarget));
    const rumble = smooth(norm(0.6, 1.6, t)) * (1 - smooth(norm(4, 6.5, t))) * 0.06;
    this.aimCamera(camPos.add(new Vector3(Math.sin(this.time * 51) * rumble, Math.cos(this.time * 43) * rumble, 0)), camTarget);

    this.audio.setRumble(clamp(smooth(norm(0.5, 1.6, t)) * (1 - smooth(norm(5, 7, t)) * 0.6), 0, 1));
    const atmospheric = s.dest.atmosphere;
    this.setFade(smooth(norm(5.8, 6.9, t)), atmospheric ? world.flashColor : "#000");
    const velocity = this.lastShipPos ? ship.position.subtract(this.lastShipPos).length() / Math.max(delta, 0.016) : 0;
    this.lastShipPos = ship.position.clone();
    this.ui.cineTelemetry.innerHTML = `<span>${s.dest.name.toUpperCase()}</span><b>ALT ${Math.max(0, above * 7).toFixed(0).padStart(3, "0")} M</b><b>VEL ${(velocity * 7).toFixed(0)} M/S</b>`;
    this.setCaption("takeoff", t);
    if (t >= TAKEOFF_END) this.enterSpace(s.dest.id);
  }

  private stepSequence(delta: number) {
    if (!this.seq) return;
    if (this.seq.kind === "descent") {
      if (this.seq.stage === "orbit") this.stepDescentOrbit(delta);
      else this.stepDescentGround(delta);
    } else {
      this.stepTakeoff(delta);
    }
  }

  private skipSequence() {
    const seq = this.seq;
    if (!seq || seq.t < 0.8) return;
    if (seq.kind === "descent") {
      if (seq.stage === "orbit") seq.t = Math.max(seq.t, ORBIT_END - 1.4);
      else seq.t = Math.max(seq.t, GROUND_END - 0.01);
    } else {
      seq.t = Math.max(seq.t, TAKEOFF_END - 1.2);
    }
  }

  // -------------------------------------------------------------------------
  // SURFACE
  // -------------------------------------------------------------------------

  private enterSurface(dest: Destination, cinematic: boolean) {
    this.mode = cinematic ? "descent" : "surface";
    this.resetRoot();
    this.setCameraLimits(cinematic);
    this.buildSurface(dest, cinematic);
    if (!cinematic) this.finishLanding();
  }

  private buildSurface(dest: Destination, cinematic: boolean) {
    const world = buildSurfaceWorld(
      { scene: this.scene, root: this.root, rig: this.render, setLighting: (p) => this.setLighting(p) },
      dest,
    );
    this.skyMeshes = world.skyMeshes;
    this.obstacles = [...world.obstacles, { x: world.padCenter.x, z: world.padCenter.z, r: 3.6 }];
    this.helmetLamp = false;

    const explorer = createExplorer(this.scene, this.root);
    explorer.position.copyFrom(world.spawn);
    this.player = explorer;

    const ship = createShip(this.scene, this.root, { style: "kestrel" });
    const rig = getRig(ship)!;
    ship.position.set(world.padCenter.x, world.padCenter.y + rig.groundClearance, world.padCenter.z);
    ship.rotation.y = world.shipYaw;
    rig.setGear(1);
    const dustNode = new TransformNode("dust-emitter", this.scene);
    dustNode.parent = this.root;
    dustNode.position.set(world.padCenter.x, world.padCenter.y + 0.1, world.padCenter.z);
    const dust = createDust(this.scene, dustNode, world.dustColor, world.airless);

    this.surface = { dest, world, ship, rig, dust, explorer, done: false, flag: null, reinforce: 0, dialogueTimer: 0 };
    this.setupMission(dest, world);
    this.playerHealth = 100;
    this.audio.setEngineActive(false);
    this.ui.actionPrimary.textContent = dest.mission === "assault" || dest.mission === "swarm" ? "BOARD" : "ACT";
    this.ui.actionSecondary.textContent = "SCAN";
    this.finishWorld();
    this.lastShipPos = null;
    if (cinematic) {
      explorer.setEnabled(false);
      ship.setEnabled(true);
    }
  }

  private spawnHostile(kind: Hostile["kind"], position: Vector3, index: number) {
    let root: TransformNode;
    let person: Person | undefined;
    let health = 2;
    let radius = 1.25;
    let centerY = 0.8;
    let speed = 1.2;
    if (kind === "trooper") {
      person = createTrooper(this.scene, this.root, index);
      root = person.root;
      health = 3;
      radius = 0.95;
      centerY = 1.3;
      speed = 2.1;
    } else {
      root = createAlien(this.scene, this.root, index);
    }
    root.position.copyFrom(position);
    const hostile: Hostile = { id: this.nextId++, kind, root, health, maxHealth: health, radius, centerY, phase: index * 0.9, fireCooldown: 1.5 + (index % 3) * 0.6, speed, person };
    this.hostiles.push(hostile);
    return hostile;
  }

  private setupMission(dest: Destination, world: SurfaceWorld) {
    this.salvage = 0;
    this.bracesBuilt = 0;
    this.survivalTimer = 0;
    const spots = world.missionSpots;
    switch (dest.mission) {
      case "salvage":
        spots.forEach((spot, i) => this.collectibles.push(createDriveCell(this.scene, this.root, spot, i)));
        break;
      case "tribute":
        spots.forEach((spot, i) => this.collectibles.push(createResonanceCore(this.scene, this.root, spot, i)));
        break;
      case "pearls":
        spots.forEach((spot, i) => this.collectibles.push(createPearlClam(this.scene, this.root, spot, i)));
        break;
      case "survey":
        this.surveyed = new Set();
        break;
      case "braces":
        this.helmetLamp = true;
        spots.forEach((spot, i) => {
          const marker = new TransformNode(`brace-site-${i}`, this.scene);
          marker.position = spot.clone();
          marker.parent = this.root;
          createBraceGhost(this.scene, marker, i, CYAN);
          this.buildSites.push({ marker, position: spot.clone(), built: false });
        });
        break;
      case "beacons":
        spots.forEach((spot, i) => {
          const marker = new TransformNode(`beacon-site-${i}`, this.scene);
          marker.position = spot.clone();
          marker.parent = this.root;
          createBeaconGhost(this.scene, marker, i, CYAN);
          this.buildSites.push({ marker, position: spot.clone(), built: false });
        });
        break;
      case "swarm":
        for (let i = 0; i < 6; i += 1) {
          const angle = (i / 6) * Math.PI * 2 + 0.3;
          this.spawnHostile("creature", new Vector3(Math.cos(angle) * (8 + (i % 2) * 2), 0, Math.sin(angle) * (8 + (i % 2) * 1.5) + 2), i);
        }
        break;
      case "assault": {
        const fort = world.fortress!;
        fort.reactors.forEach((reactor, i) => {
          const h: Hostile = { id: this.nextId++, kind: "reactor", root: reactor.root, health: reactor.health, maxHealth: reactor.maxHealth, radius: 2.4, centerY: 5.2, phase: 0, fireCooldown: 0, speed: 0, reactorIndex: i };
          this.hostiles.push(h);
        });
        fort.turrets.forEach((turret, i) => {
          const h: Hostile = { id: this.nextId++, kind: "turret", root: turret.root, health: turret.health, maxHealth: turret.health, radius: 1.3, centerY: 1.4, phase: 0, fireCooldown: turret.cooldown, speed: 0, turretIndex: i };
          this.hostiles.push(h);
        });
        for (let i = 0; i < 3; i += 1) this.spawnHostile("trooper", fort.gates[i % fort.gates.length].add(new Vector3((i - 1) * 2, 0, 0)), i);
        break;
      }
    }
  }

  private raiseFlag() {
    const s = this.surface;
    if (!s || s.flag) return;
    s.flag = createFlag(this.scene, this.root, s.world.flagPoint, "player", 1.1);
    this.render.registerShadows(s.flag.node.getChildMeshes(false) as Mesh[]);
  }

  private completeMission() {
    const s = this.surface;
    if (!s || s.done) return;
    s.done = true;
    haptic("success");
    this.conquest.conquerByPlayer(s.dest.id);
    this.raiseFlag();
    this.hull = 100;
    this.audio.play("complete");
    this.flash(`${s.dest.name.toUpperCase()} CONQUERED`, 2.8);
    s.world.city?.celebrate();
  }

  private bolt(friendly: boolean, from: Vector3, direction: Vector3, speed: number, damage: number) {
    const key = friendly ? "player" : "enemy";
    if (!this.boltMats[key]) this.boltMats[key] = unlit(this.scene, `sbolt-${key}`, friendly ? new Color3(0.3, 2.4, 2.8) : new Color3(3, 0.45, 0.3));
    const mesh = MeshBuilder.CreateSphere("pulse-bolt", { diameter: friendly ? 0.26 : 0.34, segments: 8 }, this.scene);
    mesh.parent = this.root;
    mesh.position = from.clone();
    mesh.material = this.boltMats[key]!;
    noShadow(mesh);
    this.projectiles.push({ mesh, velocity: direction.scale(speed), life: friendly ? 1.5 : 3.2, friendly, damage });
  }

  private handleFire(delta: number) {
    this.fireCooldown = Math.max(0, this.fireCooldown - delta);
    const wants = this.input.consume("fire") || this.input.isHeld("fire") || (this.demo && this.params.has("shoot") && this.time % 0.62 < delta);
    if (!wants || this.fireCooldown > 0 || !this.player) return;
    const targets = this.hostiles.filter((h) => this.hostileAlive(h));
    if (targets.length === 0) return;
    this.fireCooldown = 0.28;
    this.audio.play("shot");
    haptic("light");
    // Auto-aim picks the closest threat, but reactors in range take priority so the forge can always be attacked.
    const score = (h: Hostile) => Vector3.Distance(h.root.position, this.player!.position) - (h.kind === "reactor" ? 9 : 0);
    const nearest = [...targets].sort((a, b) => score(a) - score(b))[0];
    const aim = nearest.root.position.add(new Vector3(0, nearest.centerY, 0)).subtract(this.player.position.add(new Vector3(0, 1.15, 0)));
    const flat = new Vector3(aim.x, 0, aim.z);
    this.player.rotation.y = Math.atan2(flat.x, flat.z);
    aim.normalize();
    this.bolt(true, this.player.position.add(new Vector3(0, 1.15, 0)).add(aim.scale(0.8)), aim, 20, 1);
  }

  private hostileAlive(h: Hostile) {
    if (h.health <= 0) return false;
    if (h.kind === "reactor") return !this.surface?.world.fortress?.reactors[h.reactorIndex!].destroyed;
    if (h.kind === "turret") return !this.surface?.world.fortress?.turrets[h.turretIndex!].destroyed;
    return true;
  }

  private killHostile(h: Hostile) {
    h.health = 0;
    const fort = this.surface?.world.fortress;
    if (h.kind === "reactor" && fort) {
      fort.destroyReactor(fort.reactors[h.reactorIndex!]);
      this.audio.play("impact");
      const left = fort.reactors.filter((r) => !r.destroyed).length;
      this.flash(left > 0 ? `REACTOR DOWN · ${left} REMAINING` : "ALL REACTORS DESTROYED", 1.8);
      if (left > 0) {
        for (let i = 0; i < 2; i += 1) this.spawnHostile("trooper", fort.gates[(i + left) % fort.gates.length].clone(), this.nextId + i);
      }
    } else if (h.kind === "turret" && fort) {
      fort.destroyTurret(fort.turrets[h.turretIndex!]);
    } else if (h.kind === "trooper") {
      explode(this.scene, h.root.position.add(new Vector3(0, 1.2, 0)), 0.8, new Color3(1, 0.4, 0.2));
      h.root.dispose(false, true);
      this.hostiles = this.hostiles.filter((x) => x !== h);
    } else {
      explode(this.scene, h.root.position.add(new Vector3(0, 0.8, 0)), 0.6, new Color3(0.2, 0.9, 1));
      h.root.dispose(false, true);
      this.hostiles = this.hostiles.filter((x) => x !== h);
      this.flash("HOSTILE SIGNAL COLLAPSED", 0.9);
    }
  }

  private updateProjectiles(delta: number) {
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= delta;
      p.mesh.position.addInPlace(p.velocity.scale(delta));
      let alive = p.life > 0;
      if (alive && p.friendly) {
        const hit = this.hostiles.find((h) => this.hostileAlive(h) && Vector3.Distance(h.root.position.add(new Vector3(0, h.centerY, 0)), p.mesh.position) < h.radius);
        if (hit) {
          hit.health -= p.damage;
          hit.fireCooldown = Math.max(hit.fireCooldown, 0.4);
          this.audio.play("impact");
          if (hit.kind === "reactor") {
            const reactor = this.surface?.world.fortress?.reactors[hit.reactorIndex!];
            if (reactor) reactor.health = hit.health;
            explode(this.scene, p.mesh.position, 0.3, new Color3(1, 0.6, 0.2));
          } else {
            hit.root.scaling.setAll(hit.health > 0 && hit.kind === "creature" ? 0.82 : hit.root.scaling.x);
          }
          if (hit.health <= 0) this.killHostile(hit);
          alive = false;
        }
      } else if (alive && !p.friendly && this.player && this.invulnerable <= 0) {
        const c = this.player.position.add(new Vector3(0, 1.0, 0));
        if (Vector3.Distance(c, p.mesh.position) < 0.95) {
          this.damagePlayer(p.damage);
          alive = false;
        }
      }
      if (!alive) p.mesh.dispose(false, true);
      return alive;
    });
  }

  private damagePlayer(amount: number) {
    if (this.invulnerable > 0) return;
    this.playerHealth = Math.max(0, this.playerHealth - amount);
    if (amount > 2) haptic("heavy");
    this.hurtFlash(clamp(0.25 + amount / 30, 0.25, 0.7));
    this.audio.play("impact");
    if (this.playerHealth <= 0 && this.player && this.surface) {
      this.playerHealth = 100;
      this.invulnerable = 2.5;
      this.player.position.copyFrom(this.surface.world.spawn);
      this.projectiles.filter((p) => !p.friendly).forEach((p) => p.mesh.dispose(false, true));
      this.projectiles = this.projectiles.filter((p) => p.friendly);
      this.flash("SUIT REBOOTED — HOLD THE LINE", 2.0);
    }
  }

  private updateHostiles(delta: number, t: number) {
    if (!this.player) return;
    const target = this.player.position;
    for (const h of this.hostiles) {
      if (!this.hostileAlive(h)) continue;
      if (h.kind === "creature") {
        h.phase += delta;
        h.root.position.y = Math.sin(h.phase * 3) * 0.08;
        const dir = target.subtract(h.root.position);
        dir.y = 0;
        const d = dir.length();
        if (d > 1.6) {
          dir.normalize();
          h.root.position.addInPlace(dir.scale(delta * (1.15 + (h.phase % 0.4))));
          h.root.rotation.y = Math.atan2(dir.x, dir.z);
        } else {
          this.damagePlayer(delta * 9);
        }
      } else if (h.kind === "trooper") {
        h.phase += delta;
        const dir = target.subtract(h.root.position);
        dir.y = 0;
        const d = dir.length();
        const facing = d > 0.01 ? dir.clone().normalize() : new Vector3(0, 0, 1);
        let move = new Vector3(0, 0, 0);
        if (d > 11) move = facing.scale(h.speed);
        else if (d < 6) move = facing.scale(-h.speed * 0.8);
        else move = new Vector3(facing.z, 0, -facing.x).scale(h.speed * 0.5 * (Math.sin(h.phase * 0.5) > 0 ? 1 : -1));
        h.root.position.addInPlace(move.scale(delta));
        h.root.rotation.y = Math.atan2(facing.x, facing.z);
        h.person?.animate(t, Math.min(1, move.length() / h.speed));
        h.fireCooldown -= delta;
        if (h.fireCooldown <= 0 && d < 17) {
          h.fireCooldown = 2.5 + Math.random();
          const from = h.root.position.add(new Vector3(0, 1.2, 0)).add(facing.scale(1.1));
          const aim = target.add(new Vector3(0, 1.0, 0)).subtract(from).normalize();
          aim.x += (Math.random() - 0.5) * 0.12;
          aim.z += (Math.random() - 0.5) * 0.12;
          this.bolt(false, from, aim.normalize(), 9, 7);
        }
      } else if (h.kind === "turret") {
        h.fireCooldown -= delta;
        const d = Vector3.Distance(h.root.position, target);
        if (h.fireCooldown <= 0 && d < 22) {
          h.fireCooldown = 2.7;
          const from = h.root.position.add(new Vector3(0, 1.6, 0));
          const aim = target.add(new Vector3(0, 1.0, 0)).subtract(from).normalize();
          this.bolt(false, from.add(aim.scale(1.4)), aim, 10, 8);
        }
      }
      // Keep ground units out of buildings.
      if (h.kind === "trooper" || h.kind === "creature") this.pushOut(h.root.position, 0.6);
    }
  }

  private pushOut(position: Vector3, margin: number) {
    for (const o of this.obstacles) {
      const dx = position.x - o.x;
      const dz = position.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = o.r + margin;
      if (d < min && d > 0.001) {
        position.x = o.x + (dx / d) * min;
        position.z = o.z + (dz / d) * min;
      }
    }
  }

  private moveExplorer(delta: number) {
    if (!this.player || !this.surface) return;
    const axis = this.input.axis();
    const direction = new Vector3(axis.x, 0, axis.y);
    let pace = Math.min(1, direction.length());
    if (pace > 0.05) this.walkTarget = null;
    // Tap-to-walk: head for the tapped spot and stop there.
    if (pace <= 0.05 && this.walkTarget) {
      const to = this.walkTarget.subtract(this.player.position);
      to.y = 0;
      if (to.length() < 0.5) {
        this.walkTarget = null;
      } else {
        direction.copyFrom(to);
        pace = 1;
      }
    }
    if (this.walkMarker) this.walkMarker.setEnabled(!!this.walkTarget);
    const moving = pace > 0.05;
    // Low gravity on airless moons: a slower, loping stride.
    const lowG = this.surface.world.airless;
    if (moving) {
      direction.normalize();
      this.player.position.addInPlace(direction.scale(5.4 * pace * delta));
      // Turn smoothly instead of snapping to the new heading.
      const target = Math.atan2(direction.x, direction.z);
      this.player.rotation.y += wrapAngle(target - this.player.rotation.y) * clamp(delta * 12, 0, 1);
    }
    this.walkBlend = lerp(this.walkBlend, moving ? pace : 0, clamp(delta * 8, 0, 1));
    this.walkPhase += delta * (lowG ? 6.5 : 9.5) * this.walkBlend;
    animateExplorer(this.player, this.walkPhase, this.walkBlend, lowG ? 0.4 : 1);
    const radius = Math.hypot(this.player.position.x, this.player.position.z);
    if (radius > WALK_RADIUS) {
      this.player.position.x *= WALK_RADIUS / radius;
      this.player.position.z *= WALK_RADIUS / radius;
    }
    this.pushOut(this.player.position, 0.5);
  }

  /** Tap a planet to fly to it; tap the ground to walk there. */
  private handleWorldTaps() {
    let tap = this.input.consumeWorldTap();
    while (tap) {
      const rect = this.canvas.getBoundingClientRect();
      const x = tap.x - rect.left;
      const y = tap.y - rect.top;
      if (this.mode === "space") {
        const hit = this.scene.pick(x, y, (m) => m.name.startsWith("body-") || m.name.startsWith("atmosphere-"));
        const id = hit?.pickedMesh?.name.replace(/^(body|atmosphere)-/, "") as DestinationId | undefined;
        if (id && DESTINATION_BY_ID[id]) this.engageAutopilot(id);
      } else if (this.mode === "surface" && this.player) {
        const hit = this.scene.pick(x, y, (m) => m.name === "textured-surface");
        if (hit?.pickedPoint) {
          const p = hit.pickedPoint;
          const r = Math.hypot(p.x, p.z);
          const target = r > WALK_RADIUS ? new Vector3(p.x * (WALK_RADIUS / r), 0, p.z * (WALK_RADIUS / r)) : new Vector3(p.x, 0, p.z);
          this.walkTarget = target;
          this.ensureWalkMarker();
          this.walkMarker!.position.set(target.x, (hit.pickedPoint.y ?? 0) + 0.06, target.z);
          haptic("light");
        }
      }
      tap = this.input.consumeWorldTap();
    }
  }

  private engageAutopilot(id: DestinationId) {
    if (this.mode !== "space" || !this.player) return;
    this.autopilot = id;
    haptic("light");
    this.flash(`AUTOPILOT · COURSE FOR ${DESTINATION_BY_ID[id].name.toUpperCase()}`, 1.6);
  }

  private ensureWalkMarker() {
    if (this.walkMarker && !this.walkMarker.isDisposed()) return;
    const ring = MeshBuilder.CreateTorus("walk-marker", { diameter: 1.1, thickness: 0.06, tessellation: 32 }, this.scene);
    ring.material = unlit(this.scene, "walk-marker-mat", new Color3(0.4, 2.2, 2.4));
    ring.parent = this.root;
    ring.isPickable = false;
    noShadow(ring);
    this.walkMarker = ring;
  }

  /** Where the player should head next, for the guide arrow. */
  private objectivePoint(): Vector3 | null {
    if (!this.player) return null;
    if (this.mode === "space") {
      if (this.autopilot) return DESTINATION_BY_ID[this.autopilot].position;
      const claim = this.conquest.activeClaim;
      if (claim) return DESTINATION_BY_ID[claim.world].position;
      let best: Vector3 | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const d of DESTINATIONS) {
        if (this.conquest.owner[d.id] === "player") continue;
        const dist = Vector3.Distance(this.player.position, d.position);
        if (dist < bestD) {
          bestD = dist;
          best = d.position;
        }
      }
      return best;
    }
    const s = this.surface;
    if (!s) return null;
    if (s.done) return s.ship.position;
    const p = this.player.position;
    const nearestOf = (list: Vector3[]) => list.sort((a, b) => Vector3.DistanceSquared(a, p) - Vector3.DistanceSquared(b, p))[0] ?? null;
    switch (s.dest.mission) {
      case "salvage":
        return this.collectibles.length ? nearestOf(this.collectibles.map((c) => c.position)) : s.ship.position;
      case "pearls":
        return nearestOf(this.collectibles.map((c) => c.position));
      case "tribute":
        return this.collectibles.length ? nearestOf(this.collectibles.map((c) => c.position)) : s.world.city?.envoy.root.position ?? null;
      case "braces":
      case "beacons":
        return this.survivalTimer > 0 ? null : nearestOf(this.buildSites.filter((b) => !b.built).map((b) => b.position));
      case "survey":
        return nearestOf((s.world.survey ?? []).filter((t) => !this.surveyed.has(t.name)).map((t) => t.position()));
      default:
        return nearestOf(this.hostiles.filter((h) => this.hostileAlive(h)).map((h) => h.root.position));
    }
  }

  /** A glowing chevron at the player's feet that points to the next objective. */
  private updateGuide(dt: number) {
    if (!this.player || (this.mode !== "space" && this.mode !== "surface")) {
      this.guide?.setEnabled(false);
      return;
    }
    if (!this.guide || this.guide.isDisposed()) {
      const arrow = MeshBuilder.CreateDisc("guide-arrow", { radius: 0.5, tessellation: 3 }, this.scene);
      arrow.material = unlit(this.scene, "guide-mat", new Color3(2.2, 1.2, 0.4));
      (arrow.material as ReturnType<typeof unlit>).alpha = 0.85;
      arrow.parent = this.root;
      arrow.isPickable = false;
      noShadow(arrow);
      this.guide = arrow;
    }
    const target = this.objectivePoint();
    const p = this.player.position;
    const flat = target ? new Vector3(target.x - p.x, 0, target.z - p.z) : null;
    const show = !!flat && flat.length() > (this.mode === "space" ? 9 : 3.5);
    this.guide.setEnabled(show);
    if (!show || !flat) return;
    const dir = flat.normalize();
    const ring = this.mode === "space" ? 3.4 : 1.7;
    const pulse = 1 + Math.sin(this.time * 5) * 0.08;
    this.guide.position.set(p.x + dir.x * ring, (this.mode === "space" ? p.y : 0.08), p.z + dir.z * ring);
    // Disc faces +Z; lay it flat and point its tip (local +X) along the direction.
    this.guide.rotation.set(Math.PI / 2, -Math.atan2(dir.z, dir.x), 0);
    this.guide.scaling.set(pulse * (this.mode === "space" ? 1.6 : 1), 0.7 * (this.mode === "space" ? 1.6 : 1), 1);
    void dt;
  }

  private nearShip(range = 6) {
    return !!this.player && !!this.surface && Vector3.Distance(this.player.position, this.surface.ship.position.multiplyByFloats(1, 0, 1)) < range;
  }

  private nearest<T extends { position: Vector3 }>(list: T[]) {
    let best: T | null = null;
    let distance = Number.POSITIVE_INFINITY;
    for (const item of list) {
      const d = Vector3.Distance(this.player!.position, item.position);
      if (d < distance) {
        distance = d;
        best = item;
      }
    }
    return { best, distance };
  }

  private updateSurface(delta: number) {
    const s = this.surface;
    if (!s || !this.player) return;
    this.invulnerable = Math.max(0, this.invulnerable - delta);
    this.moveExplorer(delta);
    s.world.update(delta, this.time, this.player.position);
    s.rig.update(this.time);
    s.flag?.update(this.time);
    if (s.dialogueTimer > 0) {
      s.dialogueTimer -= delta;
      if (s.dialogueTimer <= 0) this.ui.dialogue.classList.remove("is-visible");
    }
    this.collectibles.forEach((c) => {
      c.rotation.y += delta * 1.4;
    });

    let prompt: string | null = null;
    const interact = this.input.consume("interact");
    const scan = this.input.consume("pulse");
    switch (s.dest.mission) {
      case "salvage":
        prompt = this.flowCollect("DRIVE CELLS", "E / RECOVER DRIVE CELL", interact);
        break;
      case "tribute":
        prompt = this.flowTribute(interact);
        break;
      case "pearls":
        prompt = this.flowPearls(interact);
        break;
      case "survey":
        prompt = this.flowSurvey(interact);
        break;
      case "braces":
        prompt = this.flowSites("UNDERCAVE BRACES", "E / DEPLOY UNDERCAVE BRACE", interact, delta, "brace");
        break;
      case "beacons":
        prompt = this.flowSites("RELAY BEACONS", "E / PLANT RELAY BEACON", interact, delta, "beacon");
        break;
      case "swarm":
        this.ui.status.textContent = s.done ? "BASIN SECURED" : `HOSTILES REMAINING ${this.hostiles.length} / 6`;
        if (!s.done && this.hostiles.length === 0) this.completeMission();
        prompt = s.done ? null : "SPACE / FIRE · KEEP MOVING";
        break;
      case "assault":
        prompt = this.flowAssault(delta);
        break;
    }

    // Combat runs once per frame for every mission that has hostiles or shots in the air.
    if (this.hostiles.length > 0 || this.projectiles.length > 0) {
      this.handleFire(delta);
      this.updateHostiles(delta, this.time);
      this.updateProjectiles(delta);
    }

    if (scan) {
      if (this.survivalTimer > 0) {
        this.hostiles.forEach((h) => {
          if (h.kind !== "creature" && h.kind !== "trooper") return;
          const away = h.root.position.subtract(this.player!.position);
          away.y = 0;
          h.root.position.addInPlace(away.normalize().scale(3.5));
        });
        this.flash("SHIELD PULSE");
      } else {
        this.flash(s.done ? "SCANNER: ROUTE SECURE" : `SCANNER: ${s.dest.note.toUpperCase()}`);
      }
    }

    // Ship: lift off when the world is ours, or abort any time.
    if (this.nearShip()) {
      if (s.done) {
        prompt = "E / BOARD KESTREL · LIFT OFF";
        if (interact) {
          this.beginTakeoff();
          return;
        }
      } else if (!prompt || prompt.startsWith("SPACE")) {
        prompt = "E / ABORT MISSION · RETURN TO ORBIT";
        if (interact) {
          this.beginTakeoff();
          return;
        }
      }
    }
    this.setPrompt(prompt);
  }

  private flowCollect(label: string, pickPrompt: string, interact: boolean) {
    const s = this.surface!;
    const wrap = this.collectibles.map((node) => ({ node, position: node.position }));
    const { best, distance } = this.nearest(wrap);
    this.ui.status.textContent = `${label} ${this.salvage} / 3`;
    if (best && distance < 2.1) {
      if (interact) {
        this.collectibles = this.collectibles.filter((c) => c !== best.node);
        best.node.dispose(false, true);
        this.salvage += 1;
        this.audio.play("salvage");
        this.flash(`DRIVE CELL ${this.salvage} SECURED`);
      }
      return pickPrompt;
    }
    if (this.salvage === 3 && !s.done && this.nearShip(6)) {
      if (interact) {
        this.completeMission();
        this.flash("DRIVE RESTORED · AURELIA CLAIMED", 2.6);
      }
      return "E / INSTALL CELLS · RAISE THE STANDARD";
    }
    return null;
  }

  private flowPearls(interact: boolean) {
    const s = this.surface!;
    const wrap = this.collectibles.map((node) => ({ node, position: node.position }));
    const { best, distance } = this.nearest(wrap);
    this.ui.status.textContent = s.done ? "ATOLL CLAIMED" : `PEARLS ${this.salvage} / 3`;
    if (best && distance < 2.4 && !s.done) {
      if (interact) {
        this.collectibles = this.collectibles.filter((c) => c !== best.node);
        best.node.dispose(false, true);
        this.salvage += 1;
        this.audio.play("salvage");
        this.flash(`PEARL ${this.salvage} RECOVERED`);
        if (this.salvage === 3) {
          this.completeMission();
          this.flash("PEARLS OF THE ATOLL · PELAGIA CLAIMED", 2.8);
        }
      }
      return "E / LIFT THE PEARL FROM THE CLAM";
    }
    return null;
  }

  private surveyed = new Set<string>();

  private flowSurvey(interact: boolean) {
    const s = this.surface!;
    const targets = s.world.survey ?? [];
    this.ui.status.textContent = s.done ? "SURVEY COMPLETE" : `SPECIES SCANNED ${this.surveyed.size} / ${targets.length}`;
    if (s.done || !this.player) return null;
    const p = this.player.position;
    for (const target of targets) {
      if (this.surveyed.has(target.name)) continue;
      const pos = target.position();
      // Horizontal distance: flocks overhead count when the explorer stands beneath them.
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < 9) {
        if (interact) {
          this.surveyed.add(target.name);
          this.audio.play("salvage");
          this.flash(`SPECIES LOGGED: ${target.name}`, 2);
          if (this.surveyed.size === targets.length) {
            this.completeMission();
            this.flash("SURVEY COMPLETE · VERDANCE CLAIMED", 2.8);
          }
        }
        return `E / SCAN ${target.name}`;
      }
    }
    return null;
  }

  private flowTribute(interact: boolean) {
    const s = this.surface!;
    const city = s.world.city!;
    const wrap = this.collectibles.map((node) => ({ node, position: node.position }));
    const { best, distance } = this.nearest(wrap);
    this.ui.status.textContent = `RESONANCE CORES ${this.salvage} / 3`;
    if (best && distance < 2.3) {
      if (interact) {
        this.collectibles = this.collectibles.filter((c) => c !== best.node);
        best.node.dispose(false, true);
        this.salvage += 1;
        this.audio.play("salvage");
        this.flash(`RESONANCE CORE ${this.salvage} SECURED`);
        if (this.salvage === 1) this.say("LUMEN ENVOY", "The cores sing when they are close to home. Gather all three, traveller, and bring them to me.", 6);
      }
      return "E / RECOVER RESONANCE CORE";
    }
    const envoyPos = city.envoy.root.position;
    const dEnvoy = Vector3.Distance(this.player!.position, envoyPos);
    if (dEnvoy < 4 && !s.done) {
      if (this.salvage === 3) {
        if (interact) {
          this.say("LUMEN ENVOY", "The Lumen have waited long for visitors who bring song and not fire. Thalassa will stand with Open Skies.", 7);
          this.completeMission();
          this.flash("THE LUMEN ACCORD · THALASSA ALLIED", 3);
        }
        return "E / OFFER THE RESONANCE CORES";
      }
      if (interact) this.say("LUMEN ENVOY", `Three resonance cores lie along our shores. You carry ${this.salvage}. Bring the rest and we will talk.`, 5);
      return "E / SPEAK WITH THE LUMEN ENVOY";
    }
    return null;
  }

  private flowSites(label: string, pickPrompt: string, interact: boolean, delta: number, kind: "brace" | "beacon") {
    const s = this.surface!;
    this.ui.status.textContent = this.survivalTimer > 0 ? `HOLD THE LINE ${Math.ceil(this.survivalTimer)}s` : `${label} ${this.bracesBuilt} / 3`;
    if (this.survivalTimer <= 0 && !s.done) {
      const open = this.buildSites.filter((site) => !site.built);
      const { best, distance } = this.nearest(open);
      if (best && distance < 2.4) {
        if (interact) {
          this.buildSite(best, kind);
          this.bracesBuilt += 1;
          this.flash(`${kind === "brace" ? "SHIELD BRACE" : "RELAY BEACON"} ${this.bracesBuilt} ONLINE`);
          if (this.bracesBuilt === 3) this.startHold(kind);
        }
        return pickPrompt;
      }
      return null;
    }
    if (this.survivalTimer > 0) {
      this.survivalTimer -= delta;
      if (this.survivalTimer <= 0) this.completeMission();
      return "SPACE / FIRE · HOLD THE LINE";
    }
    return null;
  }

  private buildSite(site: BuildSite, kind: "brace" | "beacon") {
    site.built = true;
    this.audio.play("build");
    site.marker.getChildMeshes().forEach((mesh) => mesh.dispose());
    if (kind === "brace") createBuiltBrace(this.scene, site.marker, CYAN);
    else createBuiltBeacon(this.scene, site.marker, CYAN);
    this.render.registerShadows(site.marker.getChildMeshes(false) as Mesh[]);
  }

  private startHold(kind: "brace" | "beacon") {
    const s = this.surface!;
    if (kind === "brace") {
      this.survivalTimer = 14;
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        const h = this.spawnHostile("creature", new Vector3(Math.cos(a) * 18, 0, Math.sin(a) * 18), i + 20);
        h.health = 1;
      }
      this.flash("UNDERCAVE SEALED — HOLD THE SHIELD", 2.4);
    } else {
      this.survivalTimer = 18;
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + 0.5;
        this.spawnHostile("trooper", new Vector3(Math.cos(a) * 19, 0, Math.sin(a) * 19), i + 30);
      }
      this.flash("VORTHAK RAIDING PARTY LANDING — HOLD THE BEACONS", 2.8);
      this.alert("VORTHAK DROP PODS ON NEREID", "warn", 6);
    }
    void s;
  }

  private flowAssault(delta: number) {
    const s = this.surface!;
    const fort = s.world.fortress!;
    const reactorsLeft = fort.reactors.filter((r) => !r.destroyed).length;
    this.ui.status.textContent = s.done ? "FORGE DESTROYED" : `REACTORS ${3 - reactorsLeft} / 3 DESTROYED`;
    if (!s.done && reactorsLeft === 0) {
      this.completeMission();
      this.flash("THE FORGE IS BROKEN · KYROS CONQUERED", 3);
    }
    // Endless trickle of reinforcements until the forge falls
    if (!s.done) {
      s.reinforce -= delta;
      const troopers = this.hostiles.filter((h) => h.kind === "trooper").length;
      if (s.reinforce <= 0 && troopers < 4) {
        s.reinforce = 12;
        this.spawnHostile("trooper", fort.gates[Math.floor(Math.random() * fort.gates.length)].clone(), this.nextId);
      }
    }
    return s.done ? null : "SPACE / FIRE · DESTROY THE REACTORS";
  }

  // -------------------------------------------------------------------------
  // Conquest events and end screens
  // -------------------------------------------------------------------------

  private handleConquestEvents(inSpace: boolean) {
    for (const event of this.conquest.drainEvents() as SimEvent[]) {
      switch (event.type) {
        case "claimed":
          haptic("warning");
          this.alert(`VORTHAK CLAIMED ${DESTINATION_BY_ID[event.world].name.toUpperCase()}`, "warn", 7);
          this.audio.play("impact");
          break;
        case "claim-started":
          this.alert(`VORTHAK SHIPS CLAIMING ${DESTINATION_BY_ID[event.world].name.toUpperCase()}`, "warn", 5);
          break;
        case "contested":
          this.alert(`CLAIM ON ${DESTINATION_BY_ID[event.world].name.toUpperCase()} CONTESTED`, "good", 4);
          break;
        case "liberated":
          this.alert(`${DESTINATION_BY_ID[event.world].name.toUpperCase()} FREED FROM THE VORTHAK`, "good", 6);
          break;
        case "conquered":
          this.alert(`${DESTINATION_BY_ID[event.world].name.toUpperCase()} CONQUERED · ${this.conquest.count("player")} OF ${WIN_WORLDS}`, "good", 7);
          break;
        case "raider-launched":
          this.alert("SHIPYARD LAUNCHED A RAIDER", "warn", 5);
          break;
        case "flagship-launched":
          this.alert("VORTHAK FLAGSHIP UNDER WAY", "warn", 5);
          break;
        case "ship-destroyed":
          if (inSpace) explode(this.scene, new Vector3(event.x, 0.7, event.z), 1.6, new Color3(1, 0.5, 0.2));
          this.alert(event.kind === "flagship" ? "VORTHAK FLAGSHIP DESTROYED" : "VORTHAK RAIDER DESTROYED", "good", 5);
          break;
        case "fire":
          if (inSpace && this.player) this.spaceBolt(new Vector3(event.fromX + event.dirX * 1.2, 0.7, event.fromZ + event.dirZ * 1.2), new Vector3(event.dirX, 0, event.dirZ), false);
          break;
        case "victory":
          this.endTimer = event.winner === "player" ? 3.2 : 1.5;
          break;
      }
    }
  }

  private showEnd() {
    const won = this.conquest.winner === "player";
    this.mode = "ended";
    this.seq = null;
    this.audio.setRumble(0);
    this.audio.setEngineActive(false);
    this.ui.hud.classList.add("is-hidden");
    this.ui.completion.classList.remove("is-hidden");
    this.ui.completion.dataset.result = won ? "win" : "loss";
    this.ui.endKicker.textContent = won ? "CONQUEST COMPLETE" : "SYSTEM LOST";
    this.ui.endTitle.innerHTML = won ? "DOMINION<br/><em>ESTABLISHED</em>" : "VORTHAK<br/><em>SUPREMACY</em>";
    const mine = DESTINATIONS.filter((d) => this.conquest.owner[d.id] === "player").map((d) => d.name);
    const theirs = DESTINATIONS.filter((d) => this.conquest.owner[d.id] === "rival").map((d) => d.name);
    this.ui.endStamp.innerHTML = `<b>${won ? mine.join(" · ") : theirs.join(" · ")}</b><span>${won ? "OPEN SKIES" : "VORTHAK"} · ${won ? mine.length : theirs.length} OF ${DESTINATIONS.length} WORLDS</span>`;
    this.ui.endCopy.textContent = won
      ? "Four worlds fly the Open Skies standard. The Lumen sing your name and the Vorthak forge has gone cold. The Wanderlight system is yours."
      : "The Vorthak fleet now holds four worlds and the lanes between them. Open Skies is driven from the system. Raise another fleet and try again.";
  }

  // -------------------------------------------------------------------------
  // Frame update
  // -------------------------------------------------------------------------

  update(delta: number) {
    const dt = this.frozen ? 0 : delta;
    this.time += dt;
    if (this.messageTime > 0) {
      this.messageTime -= dt;
      if (this.messageTime <= 0) this.ui.message.classList.remove("is-visible");
    }
    if (this.alertTime > 0) {
      this.alertTime -= dt;
      if (this.alertTime <= 0) this.ui.alert.classList.remove("is-visible");
    }
    const hurt = parseFloat(this.ui.hurt.style.opacity || "0");
    if (hurt > 0) this.ui.hurt.style.opacity = String(Math.max(0, hurt - dt * 1.6));

    if (this.mode === "menu") {
      if (this.player) {
        this.player.rotation.y += dt * 0.16;
        getRig(this.player)?.update(this.time);
      }
      return;
    }
    if (this.mode === "ended") return;

    // The Vorthak keep scheming whatever the player is doing.
    const inSpace = this.mode === "space";
    this.conquest.update(dt, inSpace && this.player ? { x: this.player.position.x, z: this.player.position.z } : null);
    this.handleConquestEvents(inSpace);
    if (this.conquest.winner) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) {
        this.showEnd();
        return;
      }
    }

    if (this.seq) {
      if (this.input.consume("interact") || this.input.consume("fire")) this.skipSequence();
      this.input.consume("pulse");
      this.stepSequence(dt);
      return;
    }
    this.handleWorldTaps();
    if (this.mode === "space") this.updateSpace(dt);
    if (this.mode === "surface") this.updateSurface(dt);
    this.updateGuide(dt);
    this.updateHud();

    if (this.player && this.mode === "space") {
      const target = this.player.position.add(new Vector3(0, 0, 0));
      this.camera.target = Vector3.Lerp(this.camera.target, target, clamp(dt * 3.8, 0, 1));
    } else if (this.player && this.mode === "surface") {
      const target = this.player.position.add(new Vector3(0, 0.7, 0));
      this.camera.target = Vector3.Lerp(this.camera.target, target, clamp(dt * 3.8, 0, 1));
    }
    if (this.helmetLamp && this.player && this.surface && !this.scene.getLightByName("helmet-lamp")) {
      const lamp = new PointLight("helmet-lamp", new Vector3(0, 2.4, 0.4), this.scene);
      lamp.diffuse = Color3.FromHexString("#fff3df");
      lamp.intensity = 70;
      lamp.range = 22;
      lamp.parent = this.player;
    }
  }

  dispose() {
    this.input.dispose();
    this.audio.dispose();
    this.uiRemovers.splice(0).forEach((remove) => remove());
    this.ui.root.remove();
    disposeAllSystems();
    this.root.dispose(false, true);
  }
}

export async function createGameScene(engine: Engine, canvas: HTMLCanvasElement): Promise<GameHandle> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0, 0, 0, 1);
  scene.ambientColor = new Color3(0, 0, 0);

  const camera = new ArcRotateCamera("flight-camera", -Math.PI / 2, 1.05, 28, Vector3.Zero(), scene);
  camera.minZ = 0.1;
  camera.maxZ = 2400;
  // Fix the horizontal field of view: wide phones see more to the sides instead of a narrow letterbox.
  camera.fovMode = ArcRotateCamera.FOVMODE_HORIZONTAL_FIXED;
  camera.fov = 1.1;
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
  (window as unknown as { __openSkies?: unknown }).__openSkies = { world };

  return {
    scene,
    dispose() {
      world.dispose();
      scene.dispose();
    },
  };
}

void AMBER;
void CORAL;
void FACTIONS;
void material;
