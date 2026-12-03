// Procedural planet surfaces seen from orbit: oceans, continents, craters, ice, lava, clouds, city lights.
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { DestinationId } from "./gameData";
import { IS_MOBILE, fbm, keepTexture, ridged, smoothstep } from "./realism";

export type PlanetMaps = {
  albedo: Texture;
  /** Self-lit features: lava cracks, city lights, crystal veins. */
  emissive: Texture | null;
  /** White cloud layer whose alpha carries coverage. */
  clouds: Texture | null;
};

const cache = new Map<string, PlanetMaps>();

type Px = { r: number; g: number; b: number; er: number; eg: number; eb: number; cloud: number };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Colour of one surface point. (px,py,pz) is a unit vector on the sphere, `lat` is |y|. */
function surface(id: DestinationId, x: number, y: number, z: number, out: Px) {
  const lat = Math.abs(y);
  out.er = 0;
  out.eg = 0;
  out.eb = 0;
  out.cloud = 0;
  switch (id) {
    case "thalassa": {
      const continent = fbm(x * 1.7 + 7, z * 1.7 + y * 1.3 + 3, 6, 11);
      const detail = fbm(x * 6 + 2, z * 6 + y * 5, 4, 5);
      const land = continent + (detail - 0.5) * 0.1 > 0.55;
      if (land) {
        const dry = smoothstep(0.1, 0.4, 1 - Math.abs(lat - 0.4) * 3) * fbm(x * 3, z * 3 + 9, 3, 2);
        const t = Math.min(1, dry * 1.8);
        out.r = mix(52 + detail * 40, 176 + detail * 40, t);
        out.g = mix(88 + detail * 38, 148 + detail * 30, t);
        out.b = mix(40 + detail * 20, 102 + detail * 20, t);
        // Lumen cities glow along the coasts.
        const coast = smoothstep(0.55, 0.6, continent) * (1 - smoothstep(0.6, 0.66, continent));
        const city = fbm(x * 22 + 5, z * 22 + y * 20, 3, 77);
        if (coast > 0.2 && city > 0.62) {
          const k = (city - 0.62) * 9;
          out.er = 255 * k; out.eg = 220 * k; out.eb = 150 * k;
        }
      } else {
        const depth = smoothstep(0.55, 0.3, continent);
        out.r = 8 + (1 - depth) * 26;
        out.g = 36 + (1 - depth) * 58;
        out.b = 86 + (1 - depth) * 70;
      }
      // Small polar cap that thins into broken sea ice instead of ending at a hard line.
      const ice = smoothstep(0.955, 0.99, lat + (detail - 0.5) * 0.05) * (0.75 + detail * 0.25);
      out.r = mix(out.r, 232, ice);
      out.g = mix(out.g, 238, ice);
      out.b = mix(out.b, 244, ice);
      out.cloud = smoothstep(0.52, 0.76, fbm(x * 3 + 40, z * 3 + y * 4, 6, 23)) * 0.95;
      return;
    }
    case "verdance": {
      // A living world: half ocean, continents of forest, savanna and mountains, white cloud bands.
      const continent = fbm(x * 1.5 + 21, z * 1.5 + y * 1.4 - 5, 6, 41);
      const detail = fbm(x * 7 + 3, z * 7 + y * 6, 4, 8);
      const land = continent + (detail - 0.5) * 0.1 > 0.5;
      if (land) {
        const height = (continent - 0.5) * 4 + detail * 0.3;
        const forest = smoothstep(0.35, 0.65, fbm(x * 3.5 + 7, z * 3.5 - y * 2, 4, 13)) * (1 - smoothstep(0.75, 0.92, lat));
        const savanna = smoothstep(0.15, 0.45, 1 - Math.abs(lat - 0.3) * 3.2) * (1 - forest);
        out.r = mix(mix(70, 32, forest), 150, savanna * 0.7) + detail * 18;
        out.g = mix(mix(112, 74, forest), 138, savanna * 0.7) + detail * 18;
        out.b = mix(mix(52, 34, forest), 78, savanna * 0.7) + detail * 10;
        const peak = smoothstep(0.6, 0.85, height);
        out.r = mix(out.r, 120, peak);
        out.g = mix(out.g, 112, peak);
        out.b = mix(out.b, 104, peak);
        const snow = smoothstep(0.82, 0.95, height + lat * 0.4);
        out.r = mix(out.r, 236, snow);
        out.g = mix(out.g, 240, snow);
        out.b = mix(out.b, 244, snow);
      } else {
        const depth = smoothstep(0.5, 0.25, continent);
        out.r = 6 + (1 - depth) * 30;
        out.g = 40 + (1 - depth) * 70;
        out.b = 80 + (1 - depth) * 70;
      }
      const ice = smoothstep(0.95, 0.99, lat + (detail - 0.5) * 0.05);
      out.r = mix(out.r, 232, ice);
      out.g = mix(out.g, 238, ice);
      out.b = mix(out.b, 244, ice);
      out.cloud = smoothstep(0.5, 0.78, fbm(x * 3.1 + 60, z * 3.1 + y * 4.5, 6, 37)) * 0.95;
      return;
    }
    case "pelagia": {
      // Nearly all ocean: turquoise shallow banks, coral atolls, a few green islands.
      const bank = fbm(x * 2.2 + 11, z * 2.2 + y * 2 - 4, 6, 57);
      const detail = fbm(x * 9 + 1, z * 9 + y * 8, 3, 3);
      const island = bank + (detail - 0.5) * 0.08 > 0.7;
      if (island) {
        const green = smoothstep(0.72, 0.78, bank);
        out.r = mix(222, 74, green);
        out.g = mix(206, 128, green);
        out.b = mix(160, 64, green);
      } else {
        const shallow = smoothstep(0.5, 0.7, bank);
        out.r = mix(8, 40, shallow) + detail * 6;
        out.g = mix(52, 190, shallow) + detail * 10;
        out.b = mix(96, 196, shallow) + detail * 10;
      }
      out.cloud = smoothstep(0.55, 0.8, fbm(x * 4 + 13, z * 4 + y * 3, 6, 71)) * 0.9;
      return;
    }
    case "kyros": {
      const crack = ridged(x * 3.2 + 4, z * 3.2 + y * 3, 5, 31);
      const fine = ridged(x * 9, z * 9 + y * 8, 4, 8);
      const crust = fbm(x * 5, z * 5 + y * 4, 5, 19);
      const lava = smoothstep(0.72, 0.9, crack) + smoothstep(0.84, 0.95, fine) * 0.5;
      out.r = 30 + crust * 40;
      out.g = 20 + crust * 24;
      out.b = 18 + crust * 20;
      const k = Math.min(1.4, lava);
      out.er = 255 * k; out.eg = (110 + 80 * k) * k; out.eb = 25 * k;
      out.cloud = smoothstep(0.55, 0.85, fbm(x * 2.6 + 12, z * 2.6 + y * 3, 5, 41)) * 0.8;
      return;
    }
    case "nereid": {
      const cracks = ridged(x * 4 + 1, z * 4 + y * 3, 5, 14);
      const sea = fbm(x * 2 + 3, z * 2 + y * 2, 5, 9);
      const base = 214 + fbm(x * 8, z * 8 + y * 7, 3, 5) * 30;
      const lead = smoothstep(0.78, 0.92, cracks);
      out.r = base - lead * 90;
      out.g = base + 4 - lead * 60;
      out.b = base + 18 - lead * 20;
      if (sea > 0.64) {
        const t = smoothstep(0.64, 0.7, sea);
        out.r = mix(out.r, 24, t);
        out.g = mix(out.g, 62, t);
        out.b = mix(out.b, 110, t);
      }
      out.cloud = smoothstep(0.62, 0.9, fbm(x * 2.4 + 20, z * 2.4 + y * 3, 5, 3)) * 0.55;
      return;
    }
    case "tght5": {
      const n = fbm(x * 3 + 8, z * 3 + y * 3, 6, 61);
      const band = Math.sin(y * 7 + fbm(x * 2, z * 2, 3, 5) * 3) * 0.5 + 0.5;
      out.r = 52 + n * 56 + band * 22;
      out.g = 40 + n * 38 + band * 10;
      out.b = 76 + n * 70 + band * 28;
      out.cloud = smoothstep(0.5, 0.82, fbm(x * 2.2 + 30, z * 2.2 + y * 4, 6, 29)) * 0.82;
      return;
    }
    case "ax44": {
      const n = fbm(x * 3.4 + 5, z * 3.4 + y * 3, 6, 51);
      const veins = smoothstep(0.82, 0.94, ridged(x * 6, z * 6 + y * 5, 4, 71));
      out.r = 20 + n * 40;
      out.g = 66 + n * 80;
      out.b = 74 + n * 86;
      out.er = 40 * veins; out.eg = 230 * veins; out.eb = 220 * veins;
      out.cloud = smoothstep(0.42, 0.74, fbm(x * 2.8 + 14, z * 2.8 + y * 5, 6, 17)) * 0.9;
      return;
    }
    default: {
      // Aurelia: airless regolith with dark maria.
      const n = fbm(x * 4 + 2, z * 4 + y * 3, 6, 91);
      const maria = smoothstep(0.52, 0.62, fbm(x * 1.3 + 6, z * 1.3 + y, 4, 2));
      const v = 118 + n * 70 - maria * 48;
      out.r = v + 8;
      out.g = v + 2;
      out.b = v - 8;
    }
  }
}

function craters(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, seedShift: number) {
  let s = 1234 + seedShift;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < count; i += 1) {
    const x = rand() * w;
    const y = (0.08 + rand() * 0.84) * h;
    const r = (3 + rand() * rand() * 38) * (w / 1024);
    // Equirectangular stretching near the poles.
    const sx = 1 / Math.max(0.35, Math.cos((y / h - 0.5) * Math.PI));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, 1);
    const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    g.addColorStop(0, "rgba(30,28,28,0.5)");
    g.addColorStop(0.7, "rgba(40,38,38,0.28)");
    g.addColorStop(0.86, "rgba(235,230,222,0.45)");
    g.addColorStop(1, "rgba(235,230,222,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function planetMaps(scene: Scene, id: DestinationId, detail: "low" | "high" = "low"): PlanetMaps {
  const key = `${id}-${detail}`;
  const hit = cache.get(key);
  if (hit && hit.albedo.getScene() === scene) return hit;
  const w = detail === "high" ? (IS_MOBILE ? 512 : 1024) : IS_MOBILE ? 256 : 512;
  const h = w / 2;
  // Mipmaps are off on purpose: at a UV sphere's poles the texture derivatives explode, the GPU would
  // pick the smallest mip, and a flat grey cap with no clouds would appear.
  const albedo = new DynamicTexture(`planet-${key}`, { width: w, height: h }, scene, false);
  const actx = albedo.getContext() as unknown as CanvasRenderingContext2D;
  const aImg = actx.createImageData(w, h);
  let emissive: DynamicTexture | null = null;
  let eImg: ImageData | null = null;
  const hasGlow = id === "thalassa" || id === "kyros" || id === "ax44";
  if (hasGlow) {
    emissive = new DynamicTexture(`planet-glow-${key}`, { width: w, height: h }, scene, false);
    eImg = (emissive.getContext() as unknown as CanvasRenderingContext2D).createImageData(w, h);
  }
  const hasClouds = id !== "aurelia";
  let clouds: DynamicTexture | null = null;
  let cImg: ImageData | null = null;
  if (hasClouds) {
    clouds = new DynamicTexture(`planet-clouds-${key}`, { width: w, height: h }, scene, false);
    cImg = (clouds.getContext() as unknown as CanvasRenderingContext2D).createImageData(w, h);
  }
  const px: Px = { r: 0, g: 0, b: 0, er: 0, eg: 0, eb: 0, cloud: 0 };
  for (let j = 0; j < h; j += 1) {
    const lat = (j / h - 0.5) * Math.PI;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let i = 0; i < w; i += 1) {
      const lon = (i / w) * Math.PI * 2;
      surface(id, cl * Math.cos(lon), sl, cl * Math.sin(lon), px);
      const o = (j * w + i) * 4;
      aImg.data[o] = px.r;
      aImg.data[o + 1] = px.g;
      aImg.data[o + 2] = px.b;
      aImg.data[o + 3] = 255;
      if (eImg) {
        eImg.data[o] = Math.min(255, px.er);
        eImg.data[o + 1] = Math.min(255, px.eg);
        eImg.data[o + 2] = Math.min(255, px.eb);
        eImg.data[o + 3] = 255;
      }
      if (cImg) {
        cImg.data[o] = 255;
        cImg.data[o + 1] = 255;
        cImg.data[o + 2] = 255;
        cImg.data[o + 3] = px.cloud * 255;
      }
    }
  }
  actx.putImageData(aImg, 0, 0);
  if (id === "aurelia") craters(actx, w, h, detail === "high" ? 420 : 160, 0);
  if (id === "nereid") craters(actx, w, h, 50, 9);
  albedo.update(false);
  if (emissive && eImg) {
    (emissive.getContext() as unknown as CanvasRenderingContext2D).putImageData(eImg, 0, 0);
    emissive.update(false);
  }
  if (clouds && cImg) {
    (clouds.getContext() as unknown as CanvasRenderingContext2D).putImageData(cImg, 0, 0);
    clouds.hasAlpha = true;
    clouds.update(false);
  }
  const maps: PlanetMaps = {
    albedo: keepTexture(albedo),
    emissive: emissive ? keepTexture(emissive) : null,
    clouds: clouds ? keepTexture(clouds) : null,
  };
  cache.set(key, maps);
  return maps;
}
