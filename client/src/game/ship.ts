// Procedural spacecraft: the player's Kestrel, the Vorthak flagship/raiders and Lumen craft.
// Hulls are lofted from cross-sections with painted panel textures, glass canopies,
// retractable landing gear, a cargo ramp, engine bells with particle exhaust and a re-entry plasma shell.
import type { Material } from "@babylonjs/core/Materials/material";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { createEntryTrail, createExhaust, type Plume } from "./fx";
import { IS_MOBILE, atmosphereMaterial, keepTexture, noShadow, normalMapFromCanvas, pbr, unlit } from "./realism";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";

export type ShipStyle = "kestrel" | "vorthak" | "lumen";

export type ShipRig = {
  node: TransformNode;
  style: ShipStyle;
  /** Distance from the ship's origin to the ground when the gear is down. */
  groundClearance: number;
  setThrottle(throttle: number): void;
  /** 0 = stowed, 1 = locked down. */
  setGear(deploy: number): void;
  /** 0 = closed, 1 = ramp on the ground. */
  setHatch(open: number): void;
  /** 0..1 re-entry heating. */
  setPlasma(heat: number): void;
  update(time: number): void;
};

export type ShipOptions = { style?: ShipStyle; damaged?: boolean; /** Engine glow light; leave off for decorative ships (Babylon honours 8 lights per material). */ lights?: boolean };

export function getRig(node: TransformNode | null | undefined) {
  return (node?.metadata as { rig?: ShipRig } | null | undefined)?.rig ?? null;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

type Station = { z: number; w: number; top: number; bottom: number; cy?: number; e?: number };

const sgnPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

/** Catmull-Rom smoothing between hull cross-sections so the loft has no visible facets. */
function smoothStations(keys: Station[], sub: number) {
  const out: Station[] = [];
  const get = (i: number) => keys[Math.max(0, Math.min(keys.length - 1, i))];
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < keys.length - 1; i += 1) {
    for (let s = 0; s < sub; s += 1) {
      const t = s / sub;
      const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
      const f = (k: "z" | "w" | "top" | "bottom") => cr(p0[k], p1[k], p2[k], p3[k], t);
      out.push({
        z: f("z"),
        w: Math.max(0.001, f("w")),
        top: Math.max(0.001, f("top")),
        bottom: Math.max(0.001, f("bottom")),
        cy: cr(p0.cy ?? 0, p1.cy ?? 0, p2.cy ?? 0, p3.cy ?? 0, t),
        e: cr(p0.e ?? 2.4, p1.e ?? 2.4, p2.e ?? 2.4, p3.e ?? 2.4, t),
      });
    }
  }
  out.push({ ...keys[keys.length - 1], w: Math.max(0.001, keys[keys.length - 1].w) });
  return out;
}

function ring(st: Station, from: number, to: number, count: number) {
  const pts: Vector3[] = [];
  for (let i = 0; i <= count; i += 1) {
    const phi = from + ((to - from) * i) / count;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    const p = 2 / (st.e ?? 2.4);
    const x = st.w * sgnPow(c, p);
    const y = (s >= 0 ? st.top : st.bottom) * sgnPow(s, p) + (st.cy ?? 0);
    pts.push(new Vector3(x, y, st.z));
  }
  return pts;
}

/** Makes sure ribbon normals face away from the mesh centre, flipping the faces if they do not. */
function faceOutward(mesh: Mesh) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const nor = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos || !nor) return mesh;
  mesh.refreshBoundingInfo();
  const c = mesh.getBoundingInfo().boundingBox.center;
  let sum = 0;
  for (let i = 0; i < pos.length; i += 3) {
    sum += nor[i] * (pos[i] - c.x) + nor[i + 1] * (pos[i + 1] - c.y) + nor[i + 2] * (pos[i + 2] - c.z);
  }
  if (sum < 0) mesh.flipFaces(true);
  return mesh;
}

function ribbon(scene: Scene, name: string, paths: Vector3[][], closePath: boolean) {
  const mesh = MeshBuilder.CreateRibbon(name, { pathArray: paths, closePath, sideOrientation: Mesh.DEFAULTSIDE }, scene);
  return faceOutward(mesh);
}

/** Lofted fuselage as separate upper and lower skins so each can take its own material. */
function fuselage(scene: Scene, name: string, keys: Station[], parent: TransformNode, upper: Material, lower: Material) {
  const stations = smoothStations(keys, 4);
  const count = IS_MOBILE ? 14 : 20;
  const top = ribbon(scene, `${name}-upper`, stations.map((st) => ring(st, 0, Math.PI, count)), false);
  const bottom = ribbon(scene, `${name}-lower`, stations.map((st) => ring(st, Math.PI, Math.PI * 2, count)), false);
  top.parent = parent;
  bottom.parent = parent;
  top.material = upper;
  bottom.material = lower;
  return { top, bottom };
}

type WingSpec = {
  rootLE: Vector3;
  rootChord: number;
  tipChord: number;
  span: number;
  /** Aft shift of the tip leading edge, in units. */
  sweep: number;
  /** Vertical rise of the tip relative to the root. */
  rise: number;
  rootThickness: number;
  tipThickness: number;
};

/** Tapered, swept wing built from airfoil sections. Span runs along +X, or -X when mirrored. */
function wing(scene: Scene, name: string, spec: WingSpec, parent: TransformNode, material: Material, mirror = false) {
  const sections = 6;
  const around = 18;
  const paths: Vector3[][] = [];
  for (let k = 0; k <= sections + 1; k += 1) {
    const closing = k === sections + 1;
    const t = Math.min(1, k / sections);
    const chord = (spec.rootChord + (spec.tipChord - spec.rootChord) * t) * (closing ? 0.03 : 1);
    const thick = (spec.rootThickness + (spec.tipThickness - spec.rootThickness) * t) * (closing ? 0.1 : 1);
    const sx = mirror ? -1 : 1;
    const le = new Vector3(sx * (spec.rootLE.x + spec.span * t + (closing ? 0.02 : 0)), spec.rootLE.y + spec.rise * t, spec.rootLE.z - spec.sweep * t);
    const path: Vector3[] = [];
    for (let i = 0; i < around; i += 1) {
      const theta = (i / around) * Math.PI * 2;
      const u = 0.5 * (1 - Math.cos(theta));
      const yt = 5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
      const y = Math.sign(Math.sin(theta)) * yt * chord;
      path.push(new Vector3(le.x, le.y + y, le.z - u * chord));
    }
    paths.push(path);
  }
  const mesh = ribbon(scene, name, paths, true);
  mesh.parent = parent;
  mesh.material = material;
  return mesh;
}

// ---------------------------------------------------------------------------
// Textures (generated once per scene and kept across world rebuilds)
// ---------------------------------------------------------------------------

type SkinSet = { hull: PBRMaterialInputs; belly: PBRMaterialInputs; metal: PBRMaterialInputs; dark: PBRMaterialInputs; vorthak: PBRMaterialInputs & { emissive: Texture } };
type PBRMaterialInputs = { albedo: Texture; normal: Texture };

const skinCache = new WeakMap<Scene, SkinSet>();

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(scene: Scene, name: string, source: HTMLCanvasElement) {
  const tex = new DynamicTexture(name, { width: source.width, height: source.height }, scene, true);
  (tex.getContext() as unknown as CanvasRenderingContext2D).drawImage(source, 0, 0);
  tex.update(true);
  tex.anisotropicFilteringLevel = 8;
  return keepTexture(tex);
}

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function skins(scene: Scene): SkinSet {
  const cached = skinCache.get(scene);
  if (cached) return cached;
  const size = IS_MOBILE ? 512 : 1024;
  const k = size / 1024;

  // --- Painted hull: panel lines, rivets, livery, weathering ---
  const hullC = canvas(size, size);
  const hullH = canvas(size, size);
  {
    const ctx = hullC.getContext("2d")!;
    const hctx = hullH.getContext("2d")!;
    const rand = rng(7);
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, "#e6e9eb");
    grad.addColorStop(1, "#cfd4d8");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, size, size);
    // panels of uneven size
    const xs = [0];
    while (xs[xs.length - 1] < size) xs.push(xs[xs.length - 1] + (70 + rand() * 120) * k);
    const ys = [0];
    while (ys[ys.length - 1] < size) ys.push(ys[ys.length - 1] + (90 + rand() * 150) * k);
    for (let yi = 0; yi < ys.length - 1; yi += 1) {
      for (let xi = 0; xi < xs.length - 1; xi += 1) {
        // slight tone shifts between plates
        ctx.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "40,50,60"},${(0.015 + rand() * 0.045).toFixed(3)})`;
        ctx.fillRect(xs[xi], ys[yi], xs[xi + 1] - xs[xi], ys[yi + 1] - ys[yi]);
      }
    }
    ctx.strokeStyle = "rgba(60,70,78,0.85)";
    ctx.lineWidth = 1.6 * k;
    hctx.strokeStyle = "#2a2a2a";
    hctx.lineWidth = 3.2 * k;
    for (const x of xs) {
      for (const g of [ctx, hctx]) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, size);
        g.stroke();
      }
    }
    for (const y of ys) {
      for (const g of [ctx, hctx]) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(size, y);
        g.stroke();
      }
    }
    // rivets along panel edges
    for (const x of xs) {
      for (let y = 8 * k; y < size; y += 26 * k) {
        ctx.fillStyle = "rgba(70,78,86,0.75)";
        ctx.beginPath();
        ctx.arc(x + 5 * k, y, 1.1 * k, 0, 7);
        ctx.fill();
        hctx.fillStyle = "#b0b0b0";
        hctx.beginPath();
        hctx.arc(x + 5 * k, y, 1.4 * k, 0, 7);
        hctx.fill();
      }
    }
    // livery bands
    ctx.fillStyle = "#cf5a28";
    ctx.fillRect(0, size * 0.58, size, 58 * k);
    ctx.fillStyle = "#1a2830";
    ctx.fillRect(0, size * 0.58 + 64 * k, size, 7 * k);
    ctx.fillStyle = "#27c8d4";
    ctx.fillRect(0, size * 0.58 - 12 * k, size, 5 * k);
    // hazard chevrons
    for (let i = 0; i < 14; i += 1) {
      ctx.fillStyle = i % 2 ? "#14181c" : "#e8b030";
      ctx.beginPath();
      ctx.moveTo(i * 36 * k, size * 0.86);
      ctx.lineTo(i * 36 * k + 24 * k, size * 0.86);
      ctx.lineTo(i * 36 * k + 38 * k, size * 0.86 + 34 * k);
      ctx.lineTo(i * 36 * k + 14 * k, size * 0.86 + 34 * k);
      ctx.fill();
    }
    // weathering: soot streaks, dirt blotches, edge wear
    for (let i = 0; i < 70; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const g = ctx.createRadialGradient(x, y, 0, x, y, (14 + rand() * 46) * k);
      g.addColorStop(0, `rgba(48,40,34,${(0.05 + rand() * 0.09).toFixed(3)})`);
      g.addColorStop(1, "rgba(48,40,34,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 70 * k, y - 70 * k, 140 * k, 140 * k);
    }
    for (let i = 0; i < 46; i += 1) {
      const x = rand() * size;
      const y = rand() * size * 0.9;
      const len = (50 + rand() * 160) * k;
      const g = ctx.createLinearGradient(x, y, x, y + len);
      g.addColorStop(0, "rgba(40,34,30,0.16)");
      g.addColorStop(1, "rgba(40,34,30,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, (2 + rand() * 5) * k, len);
    }
    for (let i = 0; i < 260; i += 1) {
      ctx.fillStyle = `rgba(120,126,130,${(0.2 + rand() * 0.4).toFixed(2)})`;
      ctx.fillRect(rand() * size, rand() * size, (1 + rand() * 3) * k, (1 + rand() * 2) * k);
    }
  }

  // --- Heat-tile belly ---
  const bellyC = canvas(size, size);
  const bellyH = canvas(size, size);
  {
    const ctx = bellyC.getContext("2d")!;
    const hctx = bellyH.getContext("2d")!;
    const rand = rng(21);
    ctx.fillStyle = "#17191d";
    ctx.fillRect(0, 0, size, size);
    hctx.fillStyle = "#909090";
    hctx.fillRect(0, 0, size, size);
    const tile = 34 * k;
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const shade = 20 + rand() * 20;
        ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
        ctx.fillRect(x + 1.5 * k, y + 1.5 * k, tile - 3 * k, tile - 3 * k);
        if (rand() > 0.9) {
          ctx.fillStyle = "rgba(120,90,60,0.22)";
          ctx.fillRect(x + 1.5 * k, y + 1.5 * k, tile - 3 * k, tile - 3 * k);
        }
        hctx.fillStyle = "#222";
        hctx.fillRect(x, y, tile, 2.2 * k);
        hctx.fillRect(x, y, 2.2 * k, tile);
      }
    }
    for (let i = 0; i < 40; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 60 * k);
      g.addColorStop(0, "rgba(10,8,8,0.35)");
      g.addColorStop(1, "rgba(10,8,8,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 60 * k, y - 60 * k, 120 * k, 120 * k);
    }
  }

  // --- Engine metal: titanium shading to heat-blued bronze along the bell ---
  const metalC = canvas(64, size);
  const metalH = canvas(64, size);
  {
    const ctx = metalC.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, "#585d63");
    g.addColorStop(0.5, "#3f4348");
    g.addColorStop(0.78, "#5b5446");
    g.addColorStop(0.9, "#35456a");
    g.addColorStop(1, "#7a5c3a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, size);
    const hctx = metalH.getContext("2d")!;
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, 64, size);
    hctx.fillStyle = "#555";
    for (let y = 20; y < size; y += 70 * k) hctx.fillRect(0, y, 64, 4 * k);
  }

  // --- Dark structural plating (struts, mounts) ---
  const darkC = canvas(256, 256);
  const darkH = canvas(256, 256);
  {
    const ctx = darkC.getContext("2d")!;
    ctx.fillStyle = "#2a2d32";
    ctx.fillRect(0, 0, 256, 256);
    const hctx = darkH.getContext("2d")!;
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, 256, 256);
    const rand = rng(3);
    for (let i = 0; i < 90; i += 1) {
      ctx.fillStyle = `rgba(160,165,170,${(0.04 + rand() * 0.1).toFixed(2)})`;
      ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 18, 1);
    }
    hctx.strokeStyle = "#333";
    hctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      hctx.beginPath();
      hctx.moveTo(i, 0);
      hctx.lineTo(i, 256);
      hctx.moveTo(0, i);
      hctx.lineTo(256, i);
      hctx.stroke();
    }
  }

  // --- Vorthak plating with glowing red seams ---
  const vC = canvas(size, size);
  const vE = canvas(size, size);
  const vH = canvas(size, size);
  {
    const ctx = vC.getContext("2d")!;
    const ectx = vE.getContext("2d")!;
    const hctx = vH.getContext("2d")!;
    const rand = rng(99);
    ctx.fillStyle = "#2b2f36";
    ctx.fillRect(0, 0, size, size);
    ectx.fillStyle = "#000";
    ectx.fillRect(0, 0, size, size);
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 36; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const w = (40 + rand() * 180) * k;
      const h = (30 + rand() * 120) * k;
      ctx.fillStyle = `rgba(${55 + rand() * 50},${58 + rand() * 40},${66 + rand() * 40},0.55)`;
      ctx.fillRect(x, y, w, h);
      hctx.strokeStyle = "#2e2e2e";
      hctx.lineWidth = 3 * k;
      hctx.strokeRect(x, y, w, h);
    }
    ectx.strokeStyle = "#ff3a28";
    ectx.lineWidth = 3 * k;
    ectx.shadowColor = "#ff2a10";
    ectx.shadowBlur = 10 * k;
    for (let i = 0; i < 22; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      ectx.beginPath();
      ectx.moveTo(x, y);
      ectx.lineTo(x + (rand() - 0.5) * 240 * k, y);
      ectx.lineTo(x + (rand() - 0.5) * 240 * k, y + (rand() - 0.5) * 160 * k);
      ectx.stroke();
    }
    ctx.drawImage(vE, 0, 0);
  }

  const set: SkinSet = {
    hull: { albedo: toTexture(scene, "hull-albedo", hullC), normal: keepTexture(normalMapFromCanvas(scene, "hull-normal", hullH, 2.2)) },
    belly: { albedo: toTexture(scene, "belly-albedo", bellyC), normal: keepTexture(normalMapFromCanvas(scene, "belly-normal", bellyH, 2)) },
    metal: { albedo: toTexture(scene, "metal-albedo", metalC), normal: keepTexture(normalMapFromCanvas(scene, "metal-normal", metalH, 2)) },
    dark: { albedo: toTexture(scene, "dark-albedo", darkC), normal: keepTexture(normalMapFromCanvas(scene, "dark-normal", darkH, 1.6)) },
    vorthak: { albedo: toTexture(scene, "vorthak-albedo", vC), normal: keepTexture(normalMapFromCanvas(scene, "vorthak-normal", vH, 2.4)), emissive: toTexture(scene, "vorthak-emissive", vE) },
  };
  skinCache.set(scene, set);
  return set;
}

/** Decal with text or a shield emblem, drawn on a transparent canvas. */
function decalTexture(scene: Scene, label: string, emblem: boolean, color = "#1e2a32") {
  const c = canvas(256, 128);
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = color;
  ctx.font = "700 62px 'IBM Plex Mono', monospace";
  ctx.textBaseline = "middle";
  if (emblem) {
    ctx.strokeStyle = "#27c8d4";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 10);
    ctx.lineTo(112, 36);
    ctx.lineTo(102, 94);
    ctx.lineTo(64, 118);
    ctx.lineTo(26, 94);
    ctx.lineTo(16, 36);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = "#cf5a28";
    ctx.beginPath();
    ctx.moveTo(64, 34);
    ctx.lineTo(82, 78);
    ctx.lineTo(64, 70);
    ctx.lineTo(46, 78);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = color;
    ctx.font = "700 38px 'IBM Plex Mono', monospace";
    ctx.fillText(label, 128, 64);
  } else {
    ctx.fillText(label, 14, 64);
  }
  const tex = new DynamicTexture("decal", { width: 256, height: 128 }, scene, true);
  (tex.getContext() as unknown as CanvasRenderingContext2D).drawImage(c, 0, 0);
  tex.hasAlpha = true;
  tex.update(true);
  return tex;
}

function addDecal(scene: Scene, parent: TransformNode, tex: Texture, size: [number, number], position: Vector3, rotation: Vector3, cull = false) {
  const plane = MeshBuilder.CreatePlane("decal", { width: size[0], height: size[1] }, scene);
  const mat = pbr(scene, "decal-mat", Color3.White(), { roughness: 0.7 });
  mat.albedoTexture = tex;
  mat.useAlphaFromAlbedoTexture = true;
  mat.transparencyMode = 2;
  mat.zOffset = -1;
  mat.backFaceCulling = cull;
  plane.material = mat;
  plane.parent = parent;
  plane.position = position;
  plane.rotation = rotation;
  noShadow(plane);
  return plane;
}

function skinMaterial(scene: Scene, name: string, inputs: PBRMaterialInputs, options: { metallic: number; roughness: number; clearCoat?: number; tint?: Color3; emissiveTexture?: Texture; bump?: number }) {
  const mat = pbr(scene, name, options.tint ?? Color3.White(), { metallic: options.metallic, roughness: options.roughness, clearCoat: options.clearCoat });
  mat.albedoTexture = inputs.albedo;
  mat.bumpTexture = inputs.normal;
  mat.bumpTexture.level = options.bump ?? 1;
  mat.invertNormalMapY = true;
  if (options.emissiveTexture) {
    mat.emissiveTexture = options.emissiveTexture;
    mat.emissiveColor = new Color3(1.3, 1.3, 1.3);
  }
  return mat;
}

// ---------------------------------------------------------------------------
// Shared parts
// ---------------------------------------------------------------------------

function engineBell(scene: Scene, parent: TransformNode, position: Vector3, radius: number, length: number, metal: Material, glow: PBRMaterial) {
  const bell = new TransformNode("engine-bell", scene);
  bell.parent = parent;
  bell.position = position;
  // Profile from the chamber (top) to the exit lip (bottom); lathe turns it around Y.
  const profile = [
    new Vector3(0.001, 0, 0),
    new Vector3(radius * 0.7, 0, 0),
    new Vector3(radius * 0.72, -length * 0.1, 0),
    new Vector3(radius * 0.46, -length * 0.3, 0),
    new Vector3(radius * 0.4, -length * 0.4, 0),
    new Vector3(radius * 0.52, -length * 0.62, 0),
    new Vector3(radius * 0.82, -length * 0.88, 0),
    new Vector3(radius, -length, 0),
    new Vector3(radius * 0.93, -length, 0),
    new Vector3(radius * 0.76, -length * 0.86, 0),
    new Vector3(radius * 0.46, -length * 0.58, 0),
    new Vector3(radius * 0.34, -length * 0.4, 0),
  ];
  const shell = MeshBuilder.CreateLathe("bell-shell", { shape: profile, tessellation: IS_MOBILE ? 18 : 30, sideOrientation: Mesh.DOUBLESIDE }, scene);
  shell.rotation.x = Math.PI / 2; // chamber toward +z, exit toward -z
  shell.parent = bell;
  shell.material = metal;
  const throat = MeshBuilder.CreateDisc("bell-throat", { radius: radius * 0.4, tessellation: 20 }, scene);
  throat.rotation.y = Math.PI;
  throat.position.z = -length * 0.5;
  throat.parent = bell;
  throat.material = glow;
  noShadow(throat);
  const exit = new TransformNode("nozzle", scene);
  exit.parent = bell;
  exit.position.z = -length * 0.98;
  return { bell, exit };
}

function glowMaterial(scene: Scene, name: string, color: Color3, alpha = 1) {
  const mat = unlit(scene, name, color);
  mat.alpha = alpha;
  mat.disableDepthWrite = true;
  mat.alphaMode = 1;
  return mat;
}

type EngineHandle = { exit: TransformNode; plume: Plume; flameCore: Mesh; flameOuter: Mesh; baseRate: number; length: number };

function addFlame(scene: Scene, exit: TransformNode, radius: number, palette: { core: Color3; outer: Color3; hot: Color4; mid: Color4; cool: Color4 }, rate: number): EngineHandle {
  const length = 2.4;
  const outer = MeshBuilder.CreateCylinder("flame-outer", { height: length, diameterTop: radius * 1.65, diameterBottom: 0.02, tessellation: 18 }, scene);
  outer.rotation.x = Math.PI / 2;
  outer.parent = exit;
  outer.position.z = -length / 2;
  outer.material = glowMaterial(scene, "flame-outer-mat", palette.outer, 0.34);
  noShadow(outer);
  const core = MeshBuilder.CreateCylinder("flame-core", { height: length * 0.55, diameterTop: radius * 0.85, diameterBottom: 0.01, tessellation: 14 }, scene);
  core.rotation.x = Math.PI / 2;
  core.parent = exit;
  core.position.z = -length * 0.275;
  core.material = glowMaterial(scene, "flame-core-mat", palette.core, 0.8);
  noShadow(core);
  const plume = createExhaust(scene, exit, { hot: palette.hot, mid: palette.mid, cool: palette.cool }, 1);
  return { exit, plume, flameCore: core, flameOuter: outer, baseRate: rate, length };
}

type GearLeg = { hinge: TransformNode; stowed: number; meshes: Mesh[] };

function landingLeg(scene: Scene, parent: TransformNode, hingePos: Vector3, length: number, stowed: number, metal: Material, pad: Material) {
  const hinge = new TransformNode("gear-hinge", scene);
  hinge.parent = parent;
  hinge.position = hingePos;
  const meshes: Mesh[] = [];
  const strut = MeshBuilder.CreateCylinder("gear-strut", { height: length, diameter: 0.16, tessellation: 10 }, scene);
  strut.position.y = -length / 2;
  const piston = MeshBuilder.CreateCylinder("gear-piston", { height: length * 0.62, diameter: 0.1, tessellation: 10 }, scene);
  piston.position.y = -length * 0.78;
  const brace = MeshBuilder.CreateCylinder("gear-brace", { height: length * 0.78, diameter: 0.07, tessellation: 8 }, scene);
  brace.position.set(0.22, -length * 0.45, 0);
  brace.rotation.z = -0.3;
  const foot = MeshBuilder.CreateCylinder("gear-pad", { height: 0.09, diameterTop: 0.5, diameterBottom: 0.62, tessellation: 20 }, scene);
  foot.position.y = -length - 0.0;
  const ankle = MeshBuilder.CreateSphere("gear-ankle", { diameter: 0.2, segments: 8 }, scene);
  ankle.position.y = -length + 0.05;
  for (const m of [strut, piston, brace, ankle]) {
    m.material = metal;
    m.parent = hinge;
    meshes.push(m);
  }
  foot.material = pad;
  foot.parent = hinge;
  meshes.push(foot);
  return { hinge, stowed, meshes } satisfies GearLeg;
}

// ---------------------------------------------------------------------------
// Ship builders
// ---------------------------------------------------------------------------

const KESTREL_STATIONS: Station[] = [
  { z: -3.3, w: 1.0, top: 0.38, bottom: 0.36, e: 2.6 },
  { z: -2.6, w: 1.12, top: 0.44, bottom: 0.42, e: 2.6 },
  { z: -1.4, w: 1.22, top: 0.5, bottom: 0.44, e: 2.8 },
  { z: -0.2, w: 1.2, top: 0.52, bottom: 0.4, e: 2.6 },
  { z: 0.8, w: 1.05, top: 0.62, bottom: 0.34, cy: 0.04, e: 2.4 },
  { z: 1.6, w: 0.82, top: 0.64, bottom: 0.28, cy: 0.02, e: 2.2 },
  { z: 2.4, w: 0.58, top: 0.4, bottom: 0.2, e: 2.1 },
  { z: 3.1, w: 0.34, top: 0.22, bottom: 0.12, e: 2 },
  { z: 3.6, w: 0.15, top: 0.1, bottom: 0.07, e: 2 },
  { z: 3.95, w: 0.02, top: 0.02, bottom: 0.02, e: 2 },
];

const VORTHAK_STATIONS: Station[] = [
  { z: -3.6, w: 0.62, top: 0.36, bottom: 0.3, e: 2 },
  { z: -2.4, w: 0.78, top: 0.46, bottom: 0.34, e: 1.8 },
  { z: -0.8, w: 0.82, top: 0.5, bottom: 0.3, e: 1.6 },
  { z: 0.8, w: 0.62, top: 0.42, bottom: 0.24, e: 1.5 },
  { z: 2.8, w: 0.32, top: 0.22, bottom: 0.12, e: 1.5 },
  { z: 4.6, w: 0.02, top: 0.02, bottom: 0.02, e: 1.5 },
];

const LUMEN_STATIONS: Station[] = [
  { z: -2.6, w: 0.06, top: 0.06, bottom: 0.06, e: 2 },
  { z: -2.0, w: 0.4, top: 0.36, bottom: 0.3, e: 2 },
  { z: -0.8, w: 0.86, top: 0.62, bottom: 0.46, e: 2 },
  { z: 0.5, w: 0.94, top: 0.7, bottom: 0.48, e: 2 },
  { z: 1.8, w: 0.6, top: 0.46, bottom: 0.3, e: 2 },
  { z: 2.8, w: 0.2, top: 0.16, bottom: 0.1, e: 2 },
  { z: 3.2, w: 0.02, top: 0.02, bottom: 0.02, e: 2 },
];

function newRig(node: TransformNode, style: ShipStyle, groundClearance: number): ShipRig & { engines: EngineHandle[]; legs: GearLeg[]; hatch: TransformNode | null; plasma: Mesh | null; plasmaTrail: ParticleSystem | null; light: PointLight | null; bellyMat: PBRMaterial | null; navLights: Array<{ mat: PBRMaterial; phase: number; color: Color3 }> } {
  const rig = {
    node,
    style,
    groundClearance,
    engines: [] as EngineHandle[],
    legs: [] as GearLeg[],
    hatch: null as TransformNode | null,
    plasma: null as Mesh | null,
    plasmaTrail: null as ParticleSystem | null,
    light: null as PointLight | null,
    bellyMat: null as PBRMaterial | null,
    navLights: [] as Array<{ mat: PBRMaterial; phase: number; color: Color3 }>,
    throttle: 0,
    plasmaHeat: 0,
    setThrottle(throttle: number) {
      const t = Math.max(0, Math.min(1, throttle));
      this.throttle = t;
      for (const engine of this.engines) {
        engine.plume.setRate(engine.baseRate * t);
        engine.flameCore.setEnabled(t > 0.02);
        engine.flameOuter.setEnabled(t > 0.02);
        const len = 0.25 + t * 0.95;
        engine.flameCore.scaling.set(1, len, 1);
        engine.flameOuter.scaling.set(1, len, 1);
        engine.flameCore.position.z = (-engine.length * 0.275) * len;
        engine.flameOuter.position.z = (-engine.length / 2) * len;
      }
      if (this.light) this.light.intensity = t > 0.05 ? 14 + 70 * t : 0;
    },
    setGear(deploy: number) {
      const d = Math.max(0, Math.min(1, deploy));
      const eased = d * d * (3 - 2 * d);
      for (const leg of this.legs) {
        leg.hinge.rotation.x = leg.stowed * (1 - eased);
        for (const mesh of leg.meshes) mesh.setEnabled(d > 0.01);
      }
    },
    setHatch(open: number) {
      if (!this.hatch) return;
      const o = Math.max(0, Math.min(1, open));
      this.hatch.rotation.z = o * 2.25;
      // The door lengthens into a ramp that reaches the ground as it opens.
      const door = this.hatch.getChildMeshes()[0];
      if (door) {
        door.scaling.y = 0.36 + o * 0.64;
        door.position.y = door.scaling.y * 0.8;
      }
    },
    setPlasma(heat: number) {
      const h = Math.max(0, Math.min(1, heat));
      this.plasmaHeat = h;
      if (this.plasma) {
        this.plasma.setEnabled(h > 0.02);
        const mat = this.plasma.material as import("@babylonjs/core/Materials/standardMaterial").StandardMaterial;
        if (mat.emissiveFresnelParameters) mat.emissiveFresnelParameters.leftColor = new Color3(2.6, 1.0, 0.28).scale(h * 1.2);
        this.plasma.scaling.set(7.8 + h * 1.2, 2.6 + h * 0.8, 9.6 + h * 2.4);
      }
      if (this.plasmaTrail) this.plasmaTrail.emitRate = h > 0.05 ? 90 + 300 * h : 0;
      if (this.bellyMat) this.bellyMat.emissiveColor = new Color3(1.5, 0.42, 0.1).scale(h * 0.9);
    },
    update(time: number) {
      for (const nav of this.navLights) {
        const on = nav.phase === 0 ? 1 : Math.sin(time * 6 + nav.phase) > 0.85 ? 1 : 0.08;
        nav.mat.emissiveColor = nav.color.scale(on * 2.4);
      }
      if (this.throttle > 0.02) {
        const flicker = 0.92 + Math.sin(time * 61) * 0.05 + Math.sin(time * 37.3) * 0.04;
        for (const engine of this.engines) {
          const len = (0.25 + this.throttle * 0.95) * flicker;
          engine.flameCore.scaling.y = len;
          engine.flameOuter.scaling.y = len * 1.04;
        }
      }
      if (this.plasma && this.plasmaHeat > 0.02) this.plasma.rotation.z = Math.sin(time * 40) * 0.02;
    },
  };
  return rig;
}

function navLight(scene: Scene, parent: TransformNode, position: Vector3, color: Color3, phase: number, rig: ReturnType<typeof newRig>) {
  const bulb = MeshBuilder.CreateSphere("nav-light", { diameter: 0.14, segments: 8 }, scene);
  bulb.position = position;
  bulb.parent = parent;
  const mat = pbr(scene, "nav-light-mat", color.scale(0.3), { emissive: color.scale(2.4), roughness: 0.3 });
  bulb.material = mat;
  noShadow(bulb);
  rig.navLights.push({ mat, phase, color });
}

function addPlasma(scene: Scene, ship: TransformNode, rig: ReturnType<typeof newRig>) {
  const shell = MeshBuilder.CreateSphere("plasma-shell", { diameter: 1, segments: 24 }, scene);
  shell.parent = ship;
  shell.position.set(0, -0.35, 0.3);
  shell.material = atmosphereMaterial(scene, "plasma-mat", new Color3(2.6, 1, 0.28), 1.2);
  shell.setEnabled(false);
  noShadow(shell);
  rig.plasma = shell;
  const trailAnchor = new TransformNode("plasma-trail-anchor", scene);
  trailAnchor.parent = ship;
  trailAnchor.position.set(0, -0.3, -2.5);
  rig.plasmaTrail = createEntryTrail(scene, trailAnchor);
}

function buildKestrel(scene: Scene, root: TransformNode, damaged: boolean, lights: boolean) {
  const rig = newRig(root, "kestrel", 1.42);
  const set = skins(scene);
  const tint = damaged ? new Color3(0.58, 0.54, 0.5) : Color3.White();
  const hullMat = skinMaterial(scene, "kestrel-hull", set.hull, { metallic: 0.3, roughness: damaged ? 0.62 : 0.4, clearCoat: damaged ? 0 : 0.5, tint, bump: 1.2 });
  const bellyMat = skinMaterial(scene, "kestrel-belly", set.belly, { metallic: 0.15, roughness: 0.7, bump: 1.3 });
  const metalMat = skinMaterial(scene, "kestrel-metal", set.metal, { metallic: 0.85, roughness: 0.34, bump: 1 });
  const darkMat = skinMaterial(scene, "kestrel-dark", set.dark, { metallic: 0.75, roughness: 0.46, bump: 1 });
  const glassMat = pbr(scene, "kestrel-glass", new Color3(0.02, 0.05, 0.08), { metallic: 0.2, roughness: 0.04, clearCoat: 1 });
  glassMat.indexOfRefraction = 1.6;
  const throatGlow = pbr(scene, "throat-glow", Color3.Black(), { emissive: new Color3(1.5, 0.75, 0.3) });
  rig.bellyMat = bellyMat;

  const body = new TransformNode("kestrel-body", scene);
  body.parent = root;
  fuselage(scene, "kestrel", KESTREL_STATIONS, body, hullMat, bellyMat);

  // Wings, fins and canards
  for (const side of [-1, 1]) {
    wing(
      scene,
      "wing",
      { rootLE: new Vector3(0.9, -0.2, 1.2), rootChord: 3.9, tipChord: 0.95, span: 2.75, sweep: 2.3, rise: -0.08, rootThickness: 0.1, tipThickness: 0.05 },
      body,
      hullMat,
      side < 0,
    );

    // Twin canted tail fins: built as wings along +X, then stood upright.
    const fin = new TransformNode(`fin-${side}`, scene);
    fin.parent = body;
    fin.position.set(side * 0.78, 0.42, 0);
    fin.rotation.z = side > 0 ? Math.PI / 2 - 0.32 : Math.PI / 2 + 0.32;
    wing(
      scene,
      "tail-fin",
      { rootLE: new Vector3(0, 0, -1.3), rootChord: 1.85, tipChord: 0.7, span: 1.35, sweep: 0.8, rise: 0, rootThickness: 0.1, tipThickness: 0.06 },
      fin,
      hullMat,
    );
    // Orange tip caps
    const cap = MeshBuilder.CreateBox("fin-cap", { width: 0.1, height: 0.06, depth: 0.62 }, scene);
    cap.parent = fin;
    cap.position.set(1.36, 0, -2.44);
    cap.material = skinMaterial(scene, "fin-cap", set.hull, { metallic: 0.2, roughness: 0.5, tint: new Color3(1, 0.5, 0.25) });

    // Intake scoops where the wing meets the body
    const intake = MeshBuilder.CreateBox("intake", { width: 0.42, height: 0.26, depth: 0.7 }, scene);
    intake.parent = body;
    intake.position.set(side * 1.02, -0.12, 0.2);
    intake.material = darkMat;
    const lip = MeshBuilder.CreateTorus("intake-lip", { diameter: 0.34, thickness: 0.05, tessellation: 20 }, scene);
    lip.parent = body;
    lip.position.set(side * 1.02, -0.12, 0.56);
    lip.material = metalMat;

    // Wing-root RCS block and tip light
    const rcs = MeshBuilder.CreateBox("rcs-block", { width: 0.2, height: 0.12, depth: 0.3 }, scene);
    rcs.parent = body;
    rcs.position.set(side * 3.5, 0.0, -0.55);
    rcs.material = darkMat;
    navLight(scene, body, new Vector3(side * 3.66, -0.17, -1.35), side > 0 ? new Color3(0.1, 1, 0.3) : new Color3(1, 0.1, 0.1), 0, rig);
  }

  // Canopy: glass ellipsoid with a frame
  const canopy = MeshBuilder.CreateSphere("canopy", { diameter: 1, segments: 28 }, scene);
  canopy.parent = body;
  canopy.scaling.set(0.84, 0.46, 1.9);
  canopy.position.set(0, 0.58, 1.42);
  canopy.material = glassMat;
  noShadow(canopy);
  const frameZ = [0.75, 1.35, 1.95];
  for (const z of frameZ) {
    const bow = MeshBuilder.CreateTorus("canopy-bow", { diameter: 0.78 * (1 - Math.abs(z - 1.4) * 0.28), thickness: 0.035, tessellation: 24 }, scene);
    bow.parent = body;
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 2;
    bow.scaling.set(1, 1, 0.58);
    bow.position.set(0, 0.56, z);
    bow.material = darkMat;
  }
  const sensor = MeshBuilder.CreateSphere("sensor-dome", { diameter: 0.17, segments: 10 }, scene);
  sensor.parent = body;
  sensor.position.set(0, 0.12, 3.35);
  sensor.material = glassMat;

  // Dorsal spine, vents, antenna
  const spine = MeshBuilder.CreateBox("dorsal-spine", { width: 0.26, height: 0.1, depth: 2.2 }, scene);
  spine.parent = body;
  spine.position.set(0, 0.55, -1.55);
  spine.material = metalMat;
  for (let i = 0; i < 5; i += 1) {
    const vent = MeshBuilder.CreateBox("heat-vent", { width: 0.5, height: 0.03, depth: 0.09 }, scene);
    vent.parent = body;
    vent.position.set(0, 0.53, -0.3 - i * 0.28);
    vent.material = darkMat;
  }
  const mast = MeshBuilder.CreateCylinder("antenna", { height: 0.7, diameter: 0.025, tessellation: 6 }, scene);
  mast.parent = body;
  mast.position.set(0.28, 0.9, -2.0);
  mast.rotation.z = -0.18;
  mast.material = metalMat;
  const dish = MeshBuilder.CreateSphere("dish", { diameter: 0.32, segments: 12, slice: 0.45 }, scene);
  dish.parent = body;
  dish.position.set(-0.3, 0.62, -0.95);
  dish.rotation.x = -0.9;
  dish.material = metalMat;
  navLight(scene, body, new Vector3(0, 1.22, -2.0), new Color3(1, 1, 1), 1.3, rig);

  // Engine mount plate, bells and exhaust
  const plate = MeshBuilder.CreateBox("engine-plate", { width: 2.1, height: 0.8, depth: 0.14 }, scene);
  plate.parent = body;
  plate.position.set(0, 0, -3.3);
  plate.material = darkMat;
  const palette = {
    core: new Color3(1.1, 1.2, 1.8),
    outer: new Color3(1.1, 0.55, 0.2),
    hot: new Color4(1, 0.72, 0.42, 0.32),
    mid: new Color4(1, 0.45, 0.16, 0.28),
    cool: new Color4(0.3, 0.12, 0.05, 0),
  };
  const mounts: Array<[number, number, number, number]> = [
    [-0.58, 0, 0.36, 1.05],
    [0.58, 0, 0.36, 1.05],
    [0, 0.0, 0.2, 0.7],
  ];
  mounts.forEach(([x, y, radius, length], index) => {
    const { exit } = engineBell(scene, body, new Vector3(x, y, -3.28), radius, length, metalMat, throatGlow);
    if (damaged) return;
    rig.engines.push(addFlame(scene, exit, radius, palette, index === 2 ? 26 : 44));
  });
  for (const x of [-0.95, 0.95]) {
    const vernier = MeshBuilder.CreateCylinder("vernier", { height: 0.3, diameter: 0.14, tessellation: 12 }, scene);
    vernier.parent = body;
    vernier.rotation.x = Math.PI / 2;
    vernier.position.set(x, 0.3, -3.4);
    vernier.material = metalMat;
  }

  // Landing gear
  const nose = landingLeg(scene, body, new Vector3(0, -0.26, 2.3), 1.12, Math.PI / 2, metalMat, darkMat);
  const left = landingLeg(scene, body, new Vector3(-1.5, -0.3, -1.2), 1.16, Math.PI / 2, metalMat, darkMat);
  const right = landingLeg(scene, body, new Vector3(1.5, -0.3, -1.2), 1.16, Math.PI / 2, metalMat, darkMat);
  rig.legs.push(nose, left, right);
  if (damaged) {
    // Wreck: one leg buckled, the other half-stowed.
    left.hinge.rotation.x = 0.7;
    right.hinge.rotation.x = 0.1;
  }

  // Cargo ramp on the port side
  const hatch = new TransformNode("hatch", scene);
  hatch.parent = body;
  hatch.position.set(-1.16, -0.32, -0.4);
  const door = MeshBuilder.CreateBox("hatch-door", { width: 0.05, height: 1.6, depth: 1.0 }, scene);
  door.parent = hatch;
  door.position.set(0, 0.8, 0);
  door.material = darkMat;
  rig.hatch = hatch;
  const hatchFrame = MeshBuilder.CreateBox("hatch-opening", { width: 0.03, height: 0.58, depth: 1.04 }, scene);
  hatchFrame.parent = body;
  hatchFrame.position.set(-1.2, 0.0, -0.4);
  hatchFrame.material = darkMat;
  door.setEnabled(true);
  // The door lies flush against the hull while closed, so use a low profile.
  hatch.rotation.z = 0;
  door.scaling.set(1, 0.36, 1);
  door.position.y = 0.29;
  hatchFrame.setEnabled(false);

  // Decals
  const regTex = decalTexture(scene, "OS-01", false);
  addDecal(scene, body, regTex, [1.5, 0.75], new Vector3(-2.2, -0.14, -0.3), new Vector3(Math.PI / 2, Math.PI, 0));
  const emblem = decalTexture(scene, "", true);
  addDecal(scene, body, emblem, [0.7, 0.7], new Vector3(2.2, -0.14, -0.3), new Vector3(Math.PI / 2, 0, 0));
  const nameTex = decalTexture(scene, "KESTREL", false, "#2b3640");
  addDecal(scene, body, nameTex, [1.6, 0.42], new Vector3(-1.236, 0.1, -1.0), new Vector3(0, Math.PI / 2, 0), true);

  // Shared engine glow on the ground and the ship
  if (lights) {
    const light = new PointLight("engine-light", new Vector3(0, -0.7, -7.5), scene);
    light.diffuse = new Color3(1, 0.62, 0.3);
    light.intensity = 0;
    light.range = 26;
    light.parent = body;
    rig.light = light;
  }

  // The engine light is for the ground and other ships; it would only blow out the ship's own bells.
  if (rig.light) rig.light.excludedMeshes.push(...(body.getChildMeshes(false) as Mesh[]));

  addPlasma(scene, body, rig);
  rig.setGear(0);
  rig.setThrottle(0);
  if (damaged) {
    rig.setGear(1);
    rig.legs[1].hinge.rotation.x = 0.7;
    // Broken starboard wing and scorch glow
    body.getChildMeshes().filter((m) => m.name === "wing").forEach((m, i) => {
      if (i === 1) m.scaling.x = 0.42;
    });
  }
  return rig;
}

function buildVorthak(scene: Scene, root: TransformNode, lights: boolean) {
  const rig = newRig(root, "vorthak", 1.1);
  const set = skins(scene);
  const hull = skinMaterial(scene, "vorthak-hull", set.vorthak, { metallic: 0.18, roughness: 0.46, emissiveTexture: set.vorthak.emissive, bump: 1.2, tint: new Color3(1.5, 1.5, 1.55) });
  const dark = skinMaterial(scene, "vorthak-dark", set.dark, { metallic: 0.3, roughness: 0.5, tint: new Color3(1.3, 1.3, 1.35) });
  const metal = skinMaterial(scene, "vorthak-metal", set.metal, { metallic: 0.85, roughness: 0.36 });
  const redGlow = pbr(scene, "vorthak-glow", new Color3(0.2, 0.02, 0.01), { emissive: new Color3(3.4, 0.36, 0.2) });
  const body = new TransformNode("vorthak-body", scene);
  body.parent = root;
  fuselage(scene, "vorthak", VORTHAK_STATIONS, body, hull, hull);

  for (const side of [-1, 1]) {
    wing(scene, "blade-wing", { rootLE: new Vector3(0.6, -0.08, 0.6), rootChord: 3.4, tipChord: 0.5, span: 3.5, sweep: 3.9, rise: -0.5, rootThickness: 0.09, tipThickness: 0.04 }, body, hull, side < 0);
    wing(scene, "canard", { rootLE: new Vector3(0.5, 0.0, 3.0), rootChord: 1.0, tipChord: 0.25, span: 1.2, sweep: 0.9, rise: 0.1, rootThickness: 0.08, tipThickness: 0.04 }, body, hull, side < 0);

    for (const up of [1, -1]) {
      const fin = new TransformNode("vfin", scene);
      fin.parent = body;
      fin.position.set(side * 0.58, up * 0.3, 0);
      const cant = 0.5;
      fin.rotation.z = up > 0 ? (side > 0 ? Math.PI / 2 - cant : Math.PI / 2 + cant) : side > 0 ? -Math.PI / 2 + cant : -Math.PI / 2 - cant;
      wing(scene, "vfin-blade", { rootLE: new Vector3(0, 0, -1.6), rootChord: 1.9, tipChord: 0.4, span: 1.25, sweep: 1.5, rise: 0, rootThickness: 0.08, tipThickness: 0.04 }, fin, dark);
    }

    // Nose spikes
    const spike = MeshBuilder.CreateCylinder("nose-spike", { height: 1.5, diameterTop: 0.01, diameterBottom: 0.13, tessellation: 6 }, scene);
    spike.parent = body;
    spike.rotation.x = Math.PI / 2;
    spike.position.set(side * 0.36, -0.02, 3.5);
    spike.material = dark;
  }
  const core = MeshBuilder.CreateSphere("reactor-eye", { diameter: 0.55, segments: 14 }, scene);
  core.parent = body;
  core.scaling.set(1, 0.32, 1.4);
  core.position.set(0, 0.47, -0.6);
  core.material = redGlow;
  noShadow(core);
  const slit = MeshBuilder.CreateBox("cockpit-slit", { width: 0.24, height: 0.05, depth: 0.55 }, scene);
  slit.parent = body;
  slit.position.set(0, 0.37, 1.45);
  slit.rotation.x = 0.1;
  slit.material = redGlow;
  noShadow(slit);

  const palette = {
    core: new Color3(1.5, 0.9, 1.2),
    outer: new Color3(1.1, 0.16, 0.2),
    hot: new Color4(1, 0.5, 0.55, 0.32),
    mid: new Color4(1, 0.2, 0.18, 0.28),
    cool: new Color4(0.35, 0.03, 0.18, 0),
  };
  const mounts: Array<[number, number, number]> = [
    [-0.42, 0, 0.3],
    [0.42, 0, 0.3],
    [0, 0.22, 0.24],
  ];
  mounts.forEach(([x, y, radius], index) => {
    const { exit } = engineBell(scene, body, new Vector3(x, y, -3.5), radius, 0.9, metal, redGlow);
    rig.engines.push(addFlame(scene, exit, radius, palette, index === 2 ? 26 : 40));
  });
  navLight(scene, body, new Vector3(0, 0.68, 0.2), new Color3(1, 0.1, 0.1), 2.1, rig);
  if (lights) {
    const light = new PointLight("vorthak-light", new Vector3(0, 0, -7), scene);
    light.diffuse = new Color3(1, 0.25, 0.25);
    light.intensity = 0;
    light.range = 18;
    light.parent = body;
    rig.light = light;
  }
  rig.setThrottle(0);
  return rig;
}

function buildLumen(scene: Scene, root: TransformNode) {
  const rig = newRig(root, "lumen", 0.7);
  const pearl = pbr(scene, "lumen-hull", new Color3(0.93, 0.96, 0.96), { metallic: 0.15, roughness: 0.2, clearCoat: 1 });
  const teal = pbr(scene, "lumen-glow", new Color3(0.05, 0.3, 0.3), { emissive: new Color3(0.3, 2.4, 2.4) });
  const glass = pbr(scene, "lumen-glass", new Color3(0.2, 0.5, 0.6), { metallic: 0, roughness: 0.03, alpha: 0.55, clearCoat: 1 });
  const body = new TransformNode("lumen-body", scene);
  body.parent = root;
  fuselage(scene, "lumen", LUMEN_STATIONS, body, pearl, pearl);
  for (const side of [-1, 1]) {
    wing(scene, "lumen-fin", { rootLE: new Vector3(0.7, -0.05, 0.4), rootChord: 1.8, tipChord: 0.4, span: 1.5, sweep: 1.3, rise: 0.5, rootThickness: 0.08, tipThickness: 0.05 }, body, pearl, side < 0);
    const tip = MeshBuilder.CreateSphere("lumen-tip", { diameter: 0.14, segments: 8 }, scene);
    tip.parent = body;
    tip.position.set(side * 2.2, 0.45, -0.9);
    tip.material = teal;
    noShadow(tip);
  }
  const dome = MeshBuilder.CreateSphere("lumen-dome", { diameter: 1, segments: 20 }, scene);
  dome.parent = body;
  dome.scaling.set(0.9, 0.5, 1.5);
  dome.position.set(0, 0.5, 0.7);
  dome.material = glass;
  noShadow(dome);
  const halo = MeshBuilder.CreateTorus("lumen-halo", { diameter: 1.7, thickness: 0.08, tessellation: 36 }, scene);
  halo.parent = body;
  halo.position.set(0, -0.58, -0.2);
  halo.material = teal;
  noShadow(halo);
  return rig;
}

export function createShip(scene: Scene, parent: TransformNode, options: ShipOptions = {}) {
  const style = options.style ?? "kestrel";
  const root = new TransformNode(`${style}-ship`, scene);
  root.parent = parent;
  const lights = options.lights ?? style === "kestrel";
  const rig = style === "vorthak" ? buildVorthak(scene, root, lights) : style === "lumen" ? buildLumen(scene, root) : buildKestrel(scene, root, options.damaged ?? false, lights);
  root.metadata = { rig };
  return root;
}
