// The atmosphere model on the CPU: same physics as the sky shader, used for fog, sun and sky-light colours.
// Kept free of rendering imports so it can be tested in Node.
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type SkyParams = {
  /** Rayleigh scattering coefficients per metre (r, g, b). Earth: 5.5e-6, 13e-6, 22.4e-6. */
  rayleigh: [number, number, number];
  /** Mie (dust/haze) scattering per metre, per channel: lets dusty skies scatter warm light. */
  mieScatter: [number, number, number];
  /** Mie extinction per metre (scattering + absorption). */
  mieExtinct: [number, number, number];
  rayleighHeight: number;
  mieHeight: number;
  /** Mie anisotropy: larger = brighter glow around the sun. */
  mieG: number;
  sunIntensity: number;
  /** Multiplier from the model's radiance to scene units. */
  brightness: number;
  cloudCoverage: number;
  cloudColor: Color3;
  /** Cloud deck height (metres) and how thick the clouds look. */
  cloudHeight: number;
  cloudDensity: number;
  ground: Color3;
};

export const SKY_PRESETS = {
  thalassa: {
    rayleigh: [5.5e-6, 13.0e-6, 22.4e-6], mieScatter: [12e-6, 12e-6, 12e-6], mieExtinct: [13e-6, 13e-6, 13e-6],
    rayleighHeight: 8e3, mieHeight: 1.2e3, mieG: 0.76, sunIntensity: 22, brightness: 1.0,
    cloudCoverage: 0.46, cloudColor: new Color3(1, 1, 1), cloudHeight: 2200, cloudDensity: 1, ground: new Color3(0.2, 0.3, 0.36),
  },
  verdance: {
    rayleigh: [5.8e-6, 13.5e-6, 22.0e-6], mieScatter: [14e-6, 14e-6, 13e-6], mieExtinct: [15e-6, 15e-6, 15e-6],
    rayleighHeight: 8e3, mieHeight: 1.2e3, mieG: 0.76, sunIntensity: 22, brightness: 1.0,
    cloudCoverage: 0.42, cloudColor: new Color3(1, 1, 1), cloudHeight: 2000, cloudDensity: 1.1, ground: new Color3(0.2, 0.32, 0.2),
  },
  pelagia: {
    // Clean maritime air: deep blue overhead, bright cumulus over warm water.
    rayleigh: [5.2e-6, 13.0e-6, 24.0e-6], mieScatter: [10e-6, 11e-6, 12e-6], mieExtinct: [11e-6, 11e-6, 12e-6],
    rayleighHeight: 8.5e3, mieHeight: 1.0e3, mieG: 0.78, sunIntensity: 22, brightness: 1.05,
    cloudCoverage: 0.36, cloudColor: new Color3(1, 1, 1), cloudHeight: 1500, cloudDensity: 1.2, ground: new Color3(0.2, 0.45, 0.5),
  },
  nereid: {
    rayleigh: [4.2e-6, 10.5e-6, 19.0e-6], mieScatter: [42e-6, 44e-6, 48e-6], mieExtinct: [46e-6, 47e-6, 50e-6],
    rayleighHeight: 8e3, mieHeight: 1.6e3, mieG: 0.82, sunIntensity: 22, brightness: 1.1,
    cloudCoverage: 0.32, cloudColor: new Color3(0.96, 0.98, 1), cloudHeight: 2600, cloudDensity: 0.8, ground: new Color3(0.6, 0.66, 0.72),
  },
  tght5: {
    rayleigh: [9e-6, 6.5e-6, 19e-6], mieScatter: [30e-6, 16e-6, 28e-6], mieExtinct: [24e-6, 80e-6, 22e-6],
    rayleighHeight: 9e3, mieHeight: 1.6e3, mieG: 0.78, sunIntensity: 22, brightness: 1.0,
    cloudCoverage: 0.5, cloudColor: new Color3(0.95, 0.82, 0.95), cloudHeight: 2400, cloudDensity: 1, ground: new Color3(0.18, 0.12, 0.24),
  },
  kyros: {
    // Volcanic ash: dust scatters warm light and absorbs blue, so the sky is rust and the sun is orange.
    rayleigh: [2.2e-6, 2.6e-6, 3.2e-6], mieScatter: [55e-6, 26e-6, 11e-6], mieExtinct: [40e-6, 110e-6, 210e-6],
    rayleighHeight: 8e3, mieHeight: 2.6e3, mieG: 0.7, sunIntensity: 22, brightness: 1.6,
    cloudCoverage: 0.62, cloudColor: new Color3(0.55, 0.4, 0.35), cloudHeight: 1800, cloudDensity: 1.4, ground: new Color3(0.14, 0.06, 0.04),
  },
  ax44: {
    rayleigh: [3.0e-6, 11.0e-6, 12.0e-6], mieScatter: [26e-6, 34e-6, 34e-6], mieExtinct: [40e-6, 40e-6, 40e-6],
    rayleighHeight: 8e3, mieHeight: 2.0e3, mieG: 0.7, sunIntensity: 22, brightness: 0.7,
    cloudCoverage: 0.9, cloudColor: new Color3(0.5, 0.66, 0.68), cloudHeight: 1600, cloudDensity: 1.8, ground: new Color3(0.03, 0.08, 0.09),
  },
} satisfies Record<string, SkyParams>;

export const R_PLANET = 6371e3;
export const R_ATMOS = 6471e3;

function rsi(r0: Vector3, rd: Vector3, sr: number): [number, number] {
  const a = Vector3.Dot(rd, rd);
  const b = 2 * Vector3.Dot(rd, r0);
  const c = Vector3.Dot(r0, r0) - sr * sr;
  const d = b * b - 4 * a * c;
  if (d < 0) return [1e5, -1e5];
  return [(-b - Math.sqrt(d)) / (2 * a), (-b + Math.sqrt(d)) / (2 * a)];
}

export function atmosphereCPU(dir: Vector3, sun: Vector3, p: SkyParams, steps = 12, light = 4): Color3 {
  const eye = new Vector3(0, R_PLANET + 600, 0);
  const r = dir.normalizeToNew();
  const s = sun.normalizeToNew();
  const hit = rsi(eye, r, R_ATMOS);
  if (hit[0] > hit[1]) return Color3.Black();
  const ground = rsi(eye, r, R_PLANET)[0];
  const end = ground > 0 ? Math.min(hit[1], ground) : hit[1];
  const step = (end - Math.max(0, hit[0])) / steps;
  const mu = Vector3.Dot(r, s);
  const g = p.mieG;
  const pR = (3 / (16 * Math.PI)) * (1 + mu * mu);
  const pM = ((3 / (8 * Math.PI)) * ((1 - g * g) * (mu * mu + 1))) / (Math.pow(1 + g * g - 2 * mu * g, 1.5) * (2 + g * g));
  let odR = 0;
  let odM = 0;
  const tot = [0, 0, 0];
  const totM = [0, 0, 0];
  for (let i = 0; i < steps; i += 1) {
    const pos = eye.add(r.scale(step * (i + 0.5)));
    const h = pos.length() - R_PLANET;
    const sR = Math.exp(-h / p.rayleighHeight) * step;
    const sM = Math.exp(-h / p.mieHeight) * step;
    odR += sR;
    odM += sM;
    const jStep = rsi(pos, s, R_ATMOS)[1] / light;
    let jR = 0;
    let jM = 0;
    for (let j = 0; j < light; j += 1) {
      const jp = pos.add(s.scale(jStep * (j + 0.5)));
      const jh = jp.length() - R_PLANET;
      jR += Math.exp(-jh / p.rayleighHeight) * jStep;
      jM += Math.exp(-jh / p.mieHeight) * jStep;
    }
    for (let c = 0; c < 3; c += 1) {
      const attn = Math.exp(-(p.rayleigh[c] * (odR + jR) + p.mieExtinct[c] * (odM + jM)));
      tot[c] += sR * attn;
      totM[c] += sM * attn;
    }
  }
  const k = p.sunIntensity * p.brightness;
  return new Color3(
    k * (pR * p.rayleigh[0] * tot[0] + pM * p.mieScatter[0] * totM[0]),
    k * (pR * p.rayleigh[1] * tot[1] + pM * p.mieScatter[1] * totM[1]),
    k * (pR * p.rayleigh[2] * tot[2] + pM * p.mieScatter[2] * totM[2]),
  );
}

/** Colour of direct sunlight after passing through the air to the ground (reddens near the horizon). */
export function sunTransmittance(sun: Vector3, p: SkyParams): Color3 {
  const eye = new Vector3(0, R_PLANET + 600, 0);
  const s = sun.normalizeToNew();
  const len = rsi(eye, s, R_ATMOS)[1];
  const steps = 16;
  const step = len / steps;
  let odR = 0;
  let odM = 0;
  for (let i = 0; i < steps; i += 1) {
    const h = eye.add(s.scale(step * (i + 0.5))).length() - R_PLANET;
    odR += Math.exp(-h / p.rayleighHeight) * step;
    odM += Math.exp(-h / p.mieHeight) * step;
  }
  const c = [0, 1, 2].map((i) => Math.exp(-(p.rayleigh[i] * odR + p.mieExtinct[i] * odM)));
  return new Color3(c[0], c[1], c[2]);
}


/**
 * Fog/horizon colour and zenith colour. The horizon is sampled across the sky away from the sun:
 * the bright forward-scattering glow around a low sun covers a small part of the view and would
 * otherwise tint every distant hill.
 */
export function skyColours(toSun: Vector3, params: SkyParams) {
  const sunAz = Math.atan2(toSun.z, toSun.x);
  const horizon = new Color3(0, 0, 0);
  let weight = 0;
  for (let i = 0; i < 12; i += 1) {
    const a = sunAz + (i / 12) * Math.PI * 2;
    const facing = Math.cos(a - sunAz);
    const w = 1 - Math.max(0, facing) * 0.85;
    horizon.addInPlace(atmosphereCPU(new Vector3(Math.cos(a), 0.07, Math.sin(a)), toSun, params).scale(w));
    weight += w;
  }
  horizon.scaleInPlace(1 / weight);
  // Overcast skies are greyer at the horizon.
  const grey = (horizon.r + horizon.g + horizon.b) / 3;
  const mixed = Color3.Lerp(horizon, new Color3(grey, grey, grey).multiply(params.cloudColor), params.cloudCoverage * 0.5);
  const zenith = atmosphereCPU(new Vector3(0, 1, 0), toSun, params);
  // Distant haze picks up the overall sky tint (multiple scattering the single-scatter model leaves out).
  const zMax = Math.max(zenith.r, zenith.g, zenith.b, 1e-6);
  const lum = (mixed.r + mixed.g + mixed.b) / 3;
  const tinted = new Color3(0.6 + 0.4 * zenith.r / zMax, 0.6 + 0.4 * zenith.g / zMax, 0.6 + 0.4 * zenith.b / zMax).scale(lum);
  return { horizon: Color3.Lerp(mixed, tinted, 0.5), zenith };
}
