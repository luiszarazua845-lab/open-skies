// Living things for the surface worlds: forests, grass, flocks of birds, herds of grazing animals,
// turtles on the beach, whales breaching and fish jumping offshore. Everything is generated in code.
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { splash } from "./fx";
import { IS_MOBILE, createRock, keepTexture, noShadow, normalMapFromCanvas, pbr } from "./realism";

export type Obstacle = { x: number; z: number; r: number };
type HeightFn = (x: number, z: number) => number;

function rng(seed: number) {
  let s = Math.max(1, Math.floor(seed * 9973) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// ---------------------------------------------------------------------------
// Procedural textures (cached per scene)
// ---------------------------------------------------------------------------

const texCache = new WeakMap<Scene, Map<string, Texture>>();
function cachedTexture(scene: Scene, key: string, make: () => Texture) {
  let map = texCache.get(scene);
  if (!map) {
    map = new Map();
    texCache.set(scene, map);
  }
  let t = map.get(key);
  if (!t) {
    t = keepTexture(make());
    map.set(key, t);
  }
  return t;
}

function canvasTexture(scene: Scene, name: string, size: number, draw: (c: CanvasRenderingContext2D, size: number) => void, alpha = false) {
  const tex = new DynamicTexture(name, size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  if (alpha) ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  tex.hasAlpha = alpha;
  tex.update(true);
  return tex;
}

/** Dense foliage: hundreds of overlapping leaves in several greens. */
function leafTextures(scene: Scene, key: string, palette: string[]) {
  const size = 256;
  const albedo = cachedTexture(scene, `leaves-${key}`, () =>
    canvasTexture(scene, `leaves-${key}`, size, (c) => {
      c.fillStyle = palette[0];
      c.fillRect(0, 0, size, size);
      const rand = rng(key.length + 3);
      for (let i = 0; i < 900; i += 1) {
        c.save();
        c.translate(rand() * size, rand() * size);
        c.rotate(rand() * Math.PI * 2);
        c.fillStyle = palette[1 + Math.floor(rand() * (palette.length - 1))];
        c.globalAlpha = 0.75 + rand() * 0.25;
        c.beginPath();
        c.ellipse(0, 0, 3 + rand() * 4, 1.6 + rand() * 2, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }),
  );
  const normal = cachedTexture(scene, `leaves-n-${key}`, () => {
    const h = document.createElement("canvas");
    h.width = size;
    h.height = size;
    const c = h.getContext("2d")!;
    c.fillStyle = "#606060";
    c.fillRect(0, 0, size, size);
    const rand = rng(key.length + 9);
    for (let i = 0; i < 900; i += 1) {
      c.save();
      c.translate(rand() * size, rand() * size);
      c.rotate(rand() * Math.PI * 2);
      const v = 120 + Math.floor(rand() * 135);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.beginPath();
      c.ellipse(0, 0, 3 + rand() * 4, 1.6 + rand() * 2, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    return normalMapFromCanvas(scene, `leaves-n-${key}`, h, 2.2);
  });
  return { albedo, normal };
}

function barkTexture(scene: Scene, key: string, base: string) {
  return cachedTexture(scene, `bark-${key}`, () =>
    canvasTexture(scene, `bark-${key}`, 128, (c, size) => {
      c.fillStyle = base;
      c.fillRect(0, 0, size, size);
      const rand = rng(7);
      for (let i = 0; i < 70; i += 1) {
        c.fillStyle = `rgba(0,0,0,${(0.15 + rand() * 0.3).toFixed(2)})`;
        c.fillRect(rand() * size, 0, 1 + rand() * 2, size);
      }
      for (let i = 0; i < 50; i += 1) {
        c.fillStyle = `rgba(255,240,220,${(0.05 + rand() * 0.1).toFixed(2)})`;
        c.fillRect(rand() * size, rand() * size, 2 + rand() * 4, 6 + rand() * 20);
      }
    }),
  );
}

function hideTexture(scene: Scene, pattern: "spots" | "stripes" | "plain" | "shell", base: string, mark: string) {
  return cachedTexture(scene, `hide-${pattern}-${base}`, () =>
    canvasTexture(scene, `hide-${pattern}`, 256, (c, size) => {
      c.fillStyle = base;
      c.fillRect(0, 0, size, size);
      const rand = rng(pattern.length * 13);
      if (pattern === "spots") {
        for (let i = 0; i < 70; i += 1) {
          c.fillStyle = mark;
          c.beginPath();
          const x = rand() * size;
          const y = rand() * size;
          c.moveTo(x, y);
          for (let k = 0; k < 6; k += 1) {
            const a = (k / 6) * Math.PI * 2;
            const r = 8 + rand() * 9;
            c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          }
          c.fill();
        }
      } else if (pattern === "stripes") {
        for (let i = 0; i < 18; i += 1) {
          c.fillStyle = mark;
          const x = (i / 18) * size + rand() * 6;
          c.beginPath();
          c.moveTo(x, 0);
          c.bezierCurveTo(x + 10, size * 0.3, x - 8, size * 0.6, x + 4, size);
          c.lineTo(x + 7, size);
          c.bezierCurveTo(x - 2, size * 0.6, x + 15, size * 0.3, x + 6, 0);
          c.fill();
        }
      } else if (pattern === "shell") {
        for (let y = 0; y < size; y += 42) {
          for (let x = (y / 42) % 2 ? 21 : 0; x < size; x += 42) {
            c.strokeStyle = mark;
            c.lineWidth = 4;
            c.beginPath();
            for (let k = 0; k < 6; k += 1) {
              const a = (k / 6) * Math.PI * 2;
              c.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20);
            }
            c.closePath();
            c.stroke();
          }
        }
      }
      // Fur/skin grain
      for (let i = 0; i < 2500; i += 1) {
        c.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "0,0,0"},0.06)`;
        c.fillRect(rand() * size, rand() * size, 1, 2 + rand() * 3);
      }
    }),
  );
}

// ---------------------------------------------------------------------------
// Forests
// ---------------------------------------------------------------------------

export type TreeKind = "broadleaf" | "conifer" | "palm";

function treePrototype(scene: Scene, parent: TransformNode, kind: TreeKind, variant: number) {
  const parts: Mesh[] = [];
  const barkColor = kind === "palm" ? "#8a7356" : "#5b4634";
  const bark = pbr(scene, `bark-${kind}`, Color3.White(), { roughness: 0.95 });
  bark.albedoTexture = barkTexture(scene, kind, barkColor);
  const palettes: Record<TreeKind, string[][]> = {
    broadleaf: [["#2f5a22", "#3d6e2a", "#4c8232", "#5c9138", "#2a4c1e"], ["#3a6424", "#557f2c", "#6a9636", "#45702a", "#33561f"]],
    conifer: [["#1f3d24", "#29502e", "#335f36", "#1b3520", "#2f5a35"], ["#24432a", "#2e5634", "#3a6a3e", "#1f3a24", "#345f3a"]],
    palm: [["#3c6a2a", "#4e8132", "#62953c", "#2f5520", "#77a845"], ["#456f2c", "#5a8a36", "#6c9e40", "#36602a", "#7fae4c"]],
  };
  const maps = leafTextures(scene, `${kind}-${variant}`, palettes[kind][variant % 2]);
  const leaves = pbr(scene, `leaves-${kind}-${variant}`, Color3.White(), { roughness: 0.75 });
  leaves.albedoTexture = maps.albedo;
  leaves.bumpTexture = maps.normal;
  leaves.invertNormalMapY = true;
  leaves.specularIntensity = 0.3;

  if (kind === "broadleaf") {
    const trunk = MeshBuilder.CreateCylinder("trunk", { height: 3.2, diameterTop: 0.22, diameterBottom: 0.42, tessellation: 9 }, scene);
    trunk.position.y = 1.6;
    trunk.material = bark;
    parts.push(trunk);
    for (const [dx, dz, ang] of [[0.5, 0, -0.6], [-0.4, 0.3, 0.7], [0.1, -0.5, 0.3]]) {
      const branch = MeshBuilder.CreateCylinder("branch", { height: 1.4, diameterTop: 0.06, diameterBottom: 0.14, tessellation: 6 }, scene);
      branch.position.set(dx * 0.6, 2.9, dz * 0.6);
      branch.rotation.set(dz * 0.9, 0, ang);
      branch.material = bark;
      parts.push(branch);
    }
    const rand = rng(variant + 2);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + rand();
      const r = i === 0 ? 0 : 0.9 + rand() * 0.5;
      const blob = createRock(scene, "canopy", 1.05 + rand() * 0.45, variant * 10 + i);
      blob.scaling.y = 1.6;
      blob.position.set(Math.cos(a) * r, 4.0 + rand() * 1.0 + (i === 0 ? 0.6 : 0), Math.sin(a) * r);
      blob.material = leaves;
      parts.push(blob);
    }
  } else if (kind === "conifer") {
    const trunk = MeshBuilder.CreateCylinder("trunk", { height: 6.4, diameterTop: 0.08, diameterBottom: 0.36, tessellation: 8 }, scene);
    trunk.position.y = 3.2;
    trunk.material = bark;
    parts.push(trunk);
    for (let i = 0; i < 5; i += 1) {
      const tier = MeshBuilder.CreateCylinder("tier", { height: 1.9, diameterTop: 0.1, diameterBottom: 2.9 - i * 0.48, tessellation: 10 }, scene);
      tier.position.y = 1.8 + i * 1.05;
      tier.rotation.y = i * 0.7;
      tier.material = leaves;
      parts.push(tier);
    }
  } else {
    // Palm: a curved trunk of tilted segments, then drooping fronds.
    let x = 0;
    let y = 0;
    const lean = 0.08 + variant * 0.05;
    for (let i = 0; i < 6; i += 1) {
      const seg = MeshBuilder.CreateCylinder("palm-seg", { height: 1.05, diameterTop: 0.2, diameterBottom: 0.27, tessellation: 8 }, scene);
      const tilt = lean * i;
      seg.rotation.z = -tilt;
      seg.position.set(x + Math.sin(tilt) * 0.5, y + Math.cos(tilt) * 0.5, 0);
      x += Math.sin(tilt) * 1.0;
      y += Math.cos(tilt) * 1.0;
      seg.material = bark;
      parts.push(seg);
    }
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const frond = MeshBuilder.CreateSphere("frond", { diameter: 1, segments: 8 }, scene);
      frond.scaling.set(0.42, 0.06, 2.4);
      frond.position.set(x + Math.cos(a) * 1.05, y - 0.25, Math.sin(a) * 1.05);
      frond.rotation.set(0.55, Math.PI / 2 - a, 0);
      frond.material = leaves;
      parts.push(frond);
    }
    const coconut = MeshBuilder.CreateSphere("coconuts", { diameter: 0.45, segments: 6 }, scene);
    coconut.position.set(x, y - 0.3, 0);
    coconut.material = bark;
    parts.push(coconut);
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, true)!;
  merged.name = `tree-${kind}-${variant}`;
  merged.parent = parent;
  merged.isPickable = false;
  return merged;
}

export type ForestOptions = {
  count: number;
  seed: number;
  kinds: TreeKind[];
  /** Area to scatter over (centre-out radius range). */
  minR: number;
  maxR: number;
  center?: Vector3;
  heightAt: HeightFn;
  /** Return false to skip a spot (water, paths, buildings). */
  where: (x: number, z: number, h: number) => boolean;
  scale?: number;
};

/** Trees as thin instances: hundreds of trees for the cost of a handful of draw calls. */
export function plantForest(scene: Scene, parent: TransformNode, o: ForestOptions): Obstacle[] {
  const rand = rng(o.seed);
  const protos: Mesh[] = [];
  for (const kind of o.kinds) for (let v = 0; v < 2; v += 1) protos.push(treePrototype(scene, parent, kind, v));
  const buckets: Matrix[][] = protos.map(() => []);
  const obstacles: Obstacle[] = [];
  const c = o.center ?? Vector3.Zero();
  let tries = 0;
  let placed = 0;
  const count = Math.round(o.count * (IS_MOBILE ? 0.55 : 1));
  while (placed < count && tries < count * 12) {
    tries += 1;
    const a = rand() * Math.PI * 2;
    const r = o.minR + Math.sqrt(rand()) * (o.maxR - o.minR);
    const x = c.x + Math.cos(a) * r;
    const z = c.z + Math.sin(a) * r;
    const h = o.heightAt(x, z);
    if (!o.where(x, z, h)) continue;
    const k = Math.floor(rand() * protos.length);
    const s = (0.75 + rand() * 0.6) * (o.scale ?? 1);
    buckets[k].push(Matrix.Compose(new Vector3(s, s * (0.85 + rand() * 0.3), s), Quaternion.FromEulerAngles((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08), new Vector3(x, h - 0.1, z)));
    if (Math.hypot(x, z) < 30) obstacles.push({ x, z, r: 0.7 * s });
    placed += 1;
  }
  protos.forEach((proto, i) => {
    if (buckets[i].length === 0) {
      proto.dispose();
      return;
    }
    proto.thinInstanceAdd(buckets[i]);
    proto.thinInstanceRefreshBoundingInfo();
  });
  return obstacles;
}

// ---------------------------------------------------------------------------
// Grass
// ---------------------------------------------------------------------------

export function scatterGrass(scene: Scene, parent: TransformNode, o: { count: number; radius: number; seed: number; heightAt: HeightFn; where: (x: number, z: number, h: number) => boolean; tint?: string; flowers?: boolean }) {
  const tex = cachedTexture(scene, `grass-tuft-${o.tint ?? "g"}-${o.flowers ? 1 : 0}`, () =>
    canvasTexture(
      scene,
      "grass-tuft",
      256,
      (c, size) => {
        const rand = rng(31);
        for (let i = 0; i < 90; i += 1) {
          const x = size * (0.15 + rand() * 0.7);
          const lean = (rand() - 0.5) * 70;
          const hgt = size * (0.45 + rand() * 0.5);
          const g = c.createLinearGradient(0, size, 0, size - hgt);
          g.addColorStop(0, "#2c4a1a");
          g.addColorStop(1, o.tint ?? (rand() > 0.5 ? "#7fae46" : "#9cbf52"));
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(x - 3, size);
          c.quadraticCurveTo(x + lean * 0.3, size - hgt * 0.6, x + lean, size - hgt);
          c.quadraticCurveTo(x + lean * 0.3 + 2, size - hgt * 0.6, x + 3, size);
          c.fill();
        }
        if (o.flowers) {
          for (let i = 0; i < 9; i += 1) {
            c.fillStyle = ["#f2e65a", "#ffffff", "#e87fb0", "#a58cf0"][i % 4];
            c.beginPath();
            c.arc(size * (0.2 + rand() * 0.6), size * (0.25 + rand() * 0.35), 5, 0, Math.PI * 2);
            c.fill();
          }
        }
      },
      true,
    ),
  );
  const mat = new PBRMaterial("grass-tuft-mat", scene);
  mat.albedoTexture = tex;
  mat.useAlphaFromAlbedoTexture = true;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.45;
  mat.backFaceCulling = false;
  mat.metallic = 0;
  mat.roughness = 0.9;
  mat.specularIntensity = 0.2;
  const quadA = MeshBuilder.CreatePlane("tuft-a", { width: 1, height: 0.7 }, scene);
  quadA.position.y = 0.35;
  const quadB = quadA.clone("tuft-b");
  quadB.rotation.y = Math.PI / 2;
  const tuft = Mesh.MergeMeshes([quadA, quadB], true, true)!;
  tuft.name = "grass-tufts";
  tuft.material = mat;
  tuft.parent = parent;
  tuft.isPickable = false;
  noShadow(tuft);
  const rand = rng(o.seed);
  const mats: Matrix[] = [];
  const count = Math.round(o.count * (IS_MOBILE ? 0.5 : 1));
  for (let i = 0, tries = 0; i < count && tries < count * 6; tries += 1) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * o.radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = o.heightAt(x, z);
    if (!o.where(x, z, h)) continue;
    const s = 0.6 + rand() * 0.8;
    mats.push(Matrix.Compose(new Vector3(s, s * (0.7 + rand() * 0.6), s), Quaternion.FromEulerAngles(0, rand() * Math.PI, 0), new Vector3(x, h - 0.02, z)));
    i += 1;
  }
  tuft.thinInstanceAdd(mats);
  tuft.thinInstanceRefreshBoundingInfo();
  return tuft;
}

// ---------------------------------------------------------------------------
// Birds
// ---------------------------------------------------------------------------

export type Flock = { name: string; center(): Vector3; update(dt: number, t: number): void };

export function createFlock(scene: Scene, parent: TransformNode, o: { name: string; count: number; center: Vector3; radius: number; height: number; color: string; wing: string }): Flock {
  const body = pbr(scene, "bird-body", Color3.FromHexString(o.color), { roughness: 0.7 });
  const wingMat = pbr(scene, "bird-wing", Color3.FromHexString(o.wing), { roughness: 0.75 });
  wingMat.backFaceCulling = false;
  const birds: Array<{ node: TransformNode; wings: TransformNode[]; phase: number; r: number; h: number; speed: number; offset: number }> = [];
  const rand = rng(o.count + o.radius);
  for (let i = 0; i < o.count; i += 1) {
    const node = new TransformNode(`bird-${i}`, scene);
    node.parent = parent;
    const torso = MeshBuilder.CreateCapsule("bird-torso", { height: 0.55, radius: 0.08, tessellation: 8 }, scene);
    torso.rotation.x = Math.PI / 2;
    torso.parent = node;
    torso.material = body;
    const wings: TransformNode[] = [];
    for (const side of [-1, 1]) {
      const hinge = new TransformNode("wing-hinge", scene);
      hinge.parent = node;
      const wing = MeshBuilder.CreateRibbon(
        "wing",
        {
          pathArray: [
            [new Vector3(0, 0, 0.12), new Vector3(side * 0.35, 0.02, 0.06), new Vector3(side * 0.7, 0, -0.08)],
            [new Vector3(0, 0, -0.12), new Vector3(side * 0.35, 0.02, -0.16), new Vector3(side * 0.66, 0, -0.2)],
          ],
          sideOrientation: Mesh.DOUBLESIDE,
        },
        scene,
      );
      wing.parent = hinge;
      wing.material = wingMat;
      wings.push(hinge);
    }
    const s = 0.8 + rand() * 0.5;
    node.scaling.setAll(s);
    birds.push({ node, wings, phase: rand() * 10, r: o.radius * (0.4 + rand() * 0.7), h: o.height + (rand() - 0.5) * 6, speed: (0.25 + rand() * 0.12) * (rand() > 0.5 ? 1 : 1), offset: rand() * Math.PI * 2 });
  }
  let drift = 0;
  return {
    name: o.name,
    center: () => o.center.add(new Vector3(Math.cos(drift) * 6, 0, Math.sin(drift) * 6)),
    update(dt, t) {
      drift += dt * 0.05;
      for (const b of birds) {
        const a = t * b.speed + b.offset;
        const cx = o.center.x + Math.cos(drift) * 6;
        const cz = o.center.z + Math.sin(drift) * 6;
        const x = cx + Math.cos(a) * b.r + Math.sin(a * 2.3 + b.phase) * 2;
        const z = cz + Math.sin(a) * b.r;
        const y = b.h + Math.sin(a * 1.7 + b.phase) * 1.5;
        b.node.position.set(x, y, z);
        b.node.rotation.y = -a; // tangent of the circle
        b.node.rotation.z = 0.35; // banking into the turn
        // Flap, then glide for a while.
        const cycle = (t * 0.6 + b.phase) % 3;
        const flap = cycle < 1.2 ? Math.sin(t * 13 + b.phase) * 0.7 : 0.08;
        b.wings[0].rotation.z = -flap;
        b.wings[1].rotation.z = flap;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Animals that walk, graze and flee
// ---------------------------------------------------------------------------

export type Species = "browser" | "runner" | "turtle";

type Animal = {
  root: TransformNode;
  legs: TransformNode[];
  neck: TransformNode | null;
  heading: number;
  speed: number;
  target: Vector3;
  wait: number;
  phase: number;
};

export type Herd = { name: string; species: Species; center(): Vector3; update(dt: number, t: number, player: Vector3 | null): void };

function buildAnimal(scene: Scene, parent: TransformNode, species: Species, i: number): Animal {
  const root = new TransformNode(`${species}-${i}`, scene);
  root.parent = parent;
  const legs: TransformNode[] = [];
  let neck: TransformNode | null = null;
  if (species === "turtle") {
    const shellMat = pbr(scene, "turtle-shell", Color3.White(), { roughness: 0.5, clearCoat: 0.6 });
    shellMat.albedoTexture = hideTexture(scene, "shell", "#5d5a32", "#2e2b18");
    const skin = pbr(scene, "turtle-skin", Color3.FromHexString("#7d8a5a"), { roughness: 0.8 });
    const shell = MeshBuilder.CreateSphere("turtle-shell", { diameter: 1.6, segments: 16, slice: 0.5 }, scene);
    shell.scaling.set(1, 0.7, 1.25);
    shell.position.y = 0.25;
    shell.parent = root;
    shell.material = shellMat;
    const plastron = MeshBuilder.CreateCylinder("plastron", { height: 0.12, diameter: 1.55, tessellation: 18 }, scene);
    plastron.scaling.z = 1.25;
    plastron.position.y = 0.26;
    plastron.parent = root;
    plastron.material = skin;
    neck = new TransformNode("turtle-neck", scene);
    neck.parent = root;
    neck.position.set(0, 0.35, 0.95);
    const head = MeshBuilder.CreateSphere("turtle-head", { diameter: 0.34, segments: 10 }, scene);
    head.scaling.z = 1.4;
    head.position.z = 0.2;
    head.parent = neck;
    head.material = skin;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const hip = new TransformNode("turtle-hip", scene);
      hip.parent = root;
      hip.position.set(sx * 0.62, 0.22, sz * 0.62);
      const flipper = MeshBuilder.CreateSphere("flipper", { diameter: 0.5, segments: 8 }, scene);
      flipper.scaling.set(0.9, 0.25, 0.45);
      flipper.position.set(sx * 0.15, -0.08, 0);
      flipper.parent = hip;
      flipper.material = skin;
      legs.push(hip);
    }
  } else {
    const tall = species === "browser";
    const coat = pbr(scene, `${species}-coat`, Color3.White(), { roughness: 0.85 });
    coat.albedoTexture = tall ? hideTexture(scene, "spots", "#c9a56a", "#6e4a28") : hideTexture(scene, "stripes", "#b98a52", "#2d2218");
    const dark = pbr(scene, `${species}-hoof`, Color3.FromHexString("#2c241c"), { roughness: 0.7 });
    const bodyLen = tall ? 1.7 : 1.25;
    const legLen = tall ? 1.6 : 0.95;
    const body = MeshBuilder.CreateCapsule(`${species}-body`, { height: bodyLen, radius: tall ? 0.42 : 0.3, tessellation: 14 }, scene);
    body.rotation.x = Math.PI / 2;
    body.position.y = legLen + 0.25;
    body.parent = root;
    body.material = coat;
    neck = new TransformNode(`${species}-neck`, scene);
    neck.parent = root;
    neck.position.set(0, legLen + 0.4, bodyLen * 0.42);
    neck.rotation.x = tall ? -0.25 : -0.7;
    const neckMesh = MeshBuilder.CreateCylinder(`${species}-neckm`, { height: tall ? 2.0 : 0.75, diameterTop: tall ? 0.18 : 0.16, diameterBottom: tall ? 0.34 : 0.28, tessellation: 10 }, scene);
    neckMesh.position.y = tall ? 1.0 : 0.37;
    neckMesh.parent = neck;
    neckMesh.material = coat;
    const head = MeshBuilder.CreateCapsule(`${species}-head`, { height: tall ? 0.6 : 0.5, radius: tall ? 0.14 : 0.12, tessellation: 10 }, scene);
    head.rotation.x = Math.PI / 2 - 0.4;
    head.position.set(0, tall ? 2.05 : 0.78, 0.15);
    head.parent = neck;
    head.material = coat;
    for (const side of [-1, 1]) {
      const ear = MeshBuilder.CreateCylinder("ear", { height: tall ? 0.18 : 0.3, diameterTop: 0, diameterBottom: 0.08, tessellation: 5 }, scene);
      ear.position.set(side * 0.1, tall ? 2.22 : 0.98, -0.02);
      ear.rotation.z = side * -0.5;
      ear.parent = neck;
      ear.material = tall ? coat : dark;
    }
    if (!tall) {
      for (const side of [-1, 1]) {
        const horn = MeshBuilder.CreateCylinder("horn", { height: 0.55, diameterTop: 0.01, diameterBottom: 0.06, tessellation: 6 }, scene);
        horn.position.set(side * 0.07, 1.08, -0.08);
        horn.rotation.x = -0.5;
        horn.parent = neck;
        horn.material = dark;
      }
    }
    const tail = MeshBuilder.CreateCylinder("tail", { height: 0.6, diameterTop: 0.08, diameterBottom: 0.02, tessellation: 6 }, scene);
    tail.position.set(0, legLen + 0.15, -bodyLen * 0.55);
    tail.rotation.x = -0.4;
    tail.parent = root;
    tail.material = coat;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const hip = new TransformNode("hip", scene);
      hip.parent = root;
      hip.position.set(sx * (tall ? 0.24 : 0.17), legLen + 0.1, sz * bodyLen * 0.36);
      const leg = MeshBuilder.CreateCylinder("leg", { height: legLen, diameterTop: tall ? 0.16 : 0.12, diameterBottom: tall ? 0.09 : 0.06, tessellation: 8 }, scene);
      leg.position.y = -legLen / 2;
      leg.parent = hip;
      leg.material = coat;
      const hoof = MeshBuilder.CreateCylinder("hoof", { height: 0.1, diameter: tall ? 0.13 : 0.09, tessellation: 8 }, scene);
      hoof.position.y = -legLen + 0.03;
      hoof.parent = hip;
      hoof.material = dark;
      legs.push(hip);
    }
  }
  return { root, legs, neck, heading: 0, speed: 0, target: Vector3.Zero(), wait: 0, phase: i * 1.3 };
}

export function createHerd(
  scene: Scene,
  parent: TransformNode,
  o: { name: string; species: Species; count: number; center: Vector3; radius: number; heightAt: HeightFn; walkable: (x: number, z: number) => boolean },
): Herd {
  const rand = rng(o.count * 7 + o.radius);
  const cfg = {
    browser: { walk: 1.1, run: 4.2, flee: 7, stride: 2.4 },
    runner: { walk: 1.4, run: 7.5, flee: 10, stride: 5.5 },
    turtle: { walk: 0.35, run: 0.6, flee: 3, stride: 2.0 },
  }[o.species];
  const animals: Animal[] = [];
  const pick = (from: Vector3) => {
    for (let k = 0; k < 10; k += 1) {
      const a = rand() * Math.PI * 2;
      const r = rand() * o.radius;
      const x = from.x + Math.cos(a) * r;
      const z = from.z + Math.sin(a) * r;
      if (o.walkable(x, z)) return new Vector3(x, 0, z);
    }
    return from.clone();
  };
  for (let i = 0; i < o.count; i += 1) {
    const animal = buildAnimal(scene, parent, o.species, i);
    const p = pick(o.center);
    animal.root.position.copyFrom(p);
    animal.heading = rand() * Math.PI * 2;
    animal.target = pick(o.center);
    animal.wait = rand() * 4;
    animal.root.scaling.setAll(0.85 + rand() * 0.3);
    animals.push(animal);
  }
  const center = () => {
    const c = Vector3.Zero();
    for (const a of animals) c.addInPlace(a.root.position);
    return c.scaleInPlace(1 / animals.length);
  };
  return {
    name: o.name,
    species: o.species,
    center,
    update(dt, t, player) {
      for (const a of animals) {
        const p = a.root.position;
        let desired = 0;
        let dir: Vector3 | null = null;
        const threat = player ? Vector3.Distance(new Vector3(p.x, 0, p.z), new Vector3(player.x, 0, player.z)) : 99;
        if (player && threat < cfg.flee) {
          // Startled: run directly away from the explorer.
          dir = new Vector3(p.x - player.x, 0, p.z - player.z).normalize();
          desired = cfg.run;
          a.target = p.add(dir.scale(8));
          a.wait = 0;
        } else if (a.wait > 0) {
          a.wait -= dt;
        } else {
          const to = a.target.subtract(new Vector3(p.x, 0, p.z));
          if (to.length() < 0.8) {
            a.wait = 2 + rand() * 6;
            a.target = pick(center());
          } else {
            dir = to.normalize();
            desired = cfg.walk;
          }
        }
        a.speed += (desired - a.speed) * Math.min(1, dt * 3);
        if (dir) {
          const want = Math.atan2(dir.x, dir.z);
          let diff = want - a.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.heading += diff * Math.min(1, dt * 4);
        }
        const nx = p.x + Math.sin(a.heading) * a.speed * dt;
        const nz = p.z + Math.cos(a.heading) * a.speed * dt;
        if (o.walkable(nx, nz)) {
          p.x = nx;
          p.z = nz;
        } else {
          a.heading += Math.PI * 0.5;
        }
        p.y = o.heightAt(p.x, p.z);
        a.root.rotation.y = a.heading;
        // Gait: diagonal leg pairs swing together; faster gait = bigger, quicker swing.
        a.phase += dt * a.speed * cfg.stride;
        const swing = Math.min(0.7, a.speed * 0.18);
        a.legs.forEach((leg, k) => {
          const pair = k === 0 || k === 3 ? 0 : Math.PI;
          leg.rotation.x = Math.sin(a.phase + pair) * swing;
        });
        // Grazing: when standing still, the neck lowers toward the grass.
        if (a.neck && o.species !== "turtle") {
          const graze = a.speed < 0.2 && Math.sin(t * 0.4 + a.phase) > -0.2 ? 1 : 0;
          const base = o.species === "browser" ? -0.25 : -0.7;
          const target = base + graze * (o.species === "browser" ? 0.9 : 0.85);
          a.neck.rotation.x += (target - a.neck.rotation.x) * Math.min(1, dt * 2);
        } else if (a.neck) {
          a.neck.rotation.y = Math.sin(t * 0.7 + a.phase) * 0.3;
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Sea life: whales breaching, fish jumping
// ---------------------------------------------------------------------------

export function createSeaLife(scene: Scene, parent: TransformNode, o: { waterLevel: number; isDeep: (x: number, z: number) => boolean; center: Vector3; minR: number; maxR: number; whales: number; fish: number }) {
  const rand = rng(o.whales * 13 + o.fish);
  const skin = pbr(scene, "whale-skin", Color3.FromHexString("#3a4652"), { roughness: 0.35, clearCoat: 0.7 });
  const belly = pbr(scene, "whale-belly", Color3.FromHexString("#c8ccc8"), { roughness: 0.5 });
  const pickSpot = () => {
    for (let k = 0; k < 20; k += 1) {
      const a = rand() * Math.PI * 2;
      const r = o.minR + rand() * (o.maxR - o.minR);
      const x = o.center.x + Math.cos(a) * r;
      const z = o.center.z + Math.sin(a) * r;
      if (o.isDeep(x, z)) return new Vector3(x, o.waterLevel, z);
    }
    return new Vector3(o.center.x + o.maxR, o.waterLevel, o.center.z);
  };
  const whales = Array.from({ length: o.whales }, (_, i) => {
    const node = new TransformNode(`whale-${i}`, scene);
    node.parent = parent;
    const body = MeshBuilder.CreateCapsule("whale-body", { height: 9, radius: 1.3, tessellation: 16 }, scene);
    body.rotation.x = Math.PI / 2;
    body.scaling.set(1, 1, 0.85);
    body.parent = node;
    body.material = skin;
    const under = MeshBuilder.CreateCapsule("whale-belly", { height: 7, radius: 1.0, tessellation: 12 }, scene);
    under.rotation.x = Math.PI / 2;
    under.position.set(0, -0.45, 0.6);
    under.parent = node;
    under.material = belly;
    for (const side of [-1, 1]) {
      const fin = MeshBuilder.CreateSphere("pectoral", { diameter: 1, segments: 8 }, scene);
      fin.scaling.set(2.4, 0.12, 0.7);
      fin.position.set(side * 1.9, -0.5, 1.6);
      fin.rotation.z = side * 0.5;
      fin.parent = node;
      fin.material = skin;
    }
    const fluke = MeshBuilder.CreateSphere("fluke", { diameter: 1, segments: 10 }, scene);
    fluke.scaling.set(3.6, 0.12, 1.1);
    fluke.position.z = -4.9;
    fluke.parent = node;
    fluke.material = skin;
    node.setEnabled(false);
    return { node, t: -rand() * 14 - 3, spot: pickSpot(), yaw: rand() * Math.PI * 2, splashed: false, landed: false };
  });
  const fishMat = pbr(scene, "fish", Color3.FromHexString("#b8c8d0"), { metallic: 0.7, roughness: 0.25 });
  const fish = Array.from({ length: o.fish }, (_, i) => {
    const m = MeshBuilder.CreateCapsule(`fish-${i}`, { height: 0.5, radius: 0.08, tessellation: 6 }, scene);
    m.parent = parent;
    m.material = fishMat;
    m.setEnabled(false);
    noShadow(m);
    return { m, t: -rand() * 6, spot: pickSpot(), yaw: rand() * Math.PI * 2 };
  });
  return {
    update(dt: number) {
      const breach = 4.2;
      for (const w of whales) {
        w.t += dt;
        if (w.t < 0) continue;
        if (w.t > breach) {
          // Back under: wait, then surface somewhere else.
          w.node.setEnabled(false);
          w.t = -(8 + rand() * 12);
          w.spot = pickSpot();
          w.yaw = rand() * Math.PI * 2;
          w.splashed = false;
          w.landed = false;
          continue;
        }
        w.node.setEnabled(true);
        const u = w.t / breach;
        // Ballistic leap: rises steeply nose-first, rolls, falls back on its side.
        const height = Math.sin(u * Math.PI) * 7 - 3.5;
        const fwd = (u - 0.5) * 9;
        const pitch = -Math.cos(u * Math.PI) * 1.1;
        w.node.position.set(w.spot.x + Math.sin(w.yaw) * fwd, o.waterLevel + height, w.spot.z + Math.cos(w.yaw) * fwd);
        w.node.rotation.set(pitch, w.yaw, u * 1.4);
        if (!w.splashed && height > -1) {
          w.splashed = true;
          splash(scene, new Vector3(w.node.position.x, o.waterLevel, w.node.position.z), 2.2);
        }
        if (!w.landed && u > 0.72) {
          w.landed = true;
          splash(scene, new Vector3(w.node.position.x, o.waterLevel, w.node.position.z), 3.4);
        }
      }
      for (const f of fish) {
        f.t += dt;
        if (f.t < 0) continue;
        const dur = 0.9;
        if (f.t > dur) {
          f.m.setEnabled(false);
          f.t = -(1 + rand() * 5);
          f.spot = pickSpot();
          f.yaw = rand() * Math.PI * 2;
          continue;
        }
        f.m.setEnabled(true);
        const u = f.t / dur;
        const fwd = u * 2.4;
        f.m.position.set(f.spot.x + Math.sin(f.yaw) * fwd, o.waterLevel + Math.sin(u * Math.PI) * 1.3 - 0.1, f.spot.z + Math.cos(f.yaw) * fwd);
        f.m.rotation.set(Math.PI / 2 - Math.cos(u * Math.PI) * 0.9, f.yaw, 0);
      }
    },
  };
}
