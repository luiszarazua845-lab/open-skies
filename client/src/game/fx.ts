// Particle effects: engine plumes, re-entry streaks, landing dust, explosions, embers.
import "@babylonjs/core/Particles/particleSystemComponent";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { ConeParticleEmitter } from "@babylonjs/core/Particles/EmitterTypes/coneParticleEmitter";
import { CylinderParticleEmitter } from "@babylonjs/core/Particles/EmitterTypes/cylinderParticleEmitter";
import { SphereParticleEmitter } from "@babylonjs/core/Particles/EmitterTypes/sphereParticleEmitter";
import type { Scene } from "@babylonjs/core/scene";
import { IS_MOBILE } from "./realism";

const textures = new WeakMap<Scene, { glow: Texture; puff: Texture; spark: Texture }>();
const live = new Set<ParticleSystem>();

function radial(scene: Scene, name: string, stops: Array<[number, string]>, size = 128) {
  const tex = new DynamicTexture(name, size, scene, true);
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.hasAlpha = true;
  tex.update(true);
  return tex;
}

export function fxTextures(scene: Scene) {
  let set = textures.get(scene);
  if (!set) {
    // Soft cloud puffs: a few overlapping gradients so edges are not perfectly round.
    const puff = new DynamicTexture("fx-puff", 128, scene, true);
    const pctx = puff.getContext();
    for (let i = 0; i < 9; i += 1) {
      const ang = i * 2.4;
      const cx = 64 + Math.cos(ang) * 17;
      const cy = 64 + Math.sin(ang) * 17;
      const g = pctx.createRadialGradient(cx, cy, 0, cx, cy, 38);
      g.addColorStop(0, "rgba(255,255,255,0.34)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      pctx.fillStyle = g;
      pctx.fillRect(0, 0, 128, 128);
    }
    puff.hasAlpha = true;
    puff.update(true);
    set = {
      glow: radial(scene, "fx-glow", [[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,0.75)"], [0.6, "rgba(255,255,255,0.18)"], [1, "rgba(255,255,255,0)"]]),
      puff,
      spark: radial(scene, "fx-spark", [[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,0.9)"], [1, "rgba(255,255,255,0)"]], 32),
    };
    textures.set(scene, set);
  }
  return set;
}

export function trackSystem(system: ParticleSystem) {
  live.add(system);
  system.onDisposeObservable.add(() => live.delete(system));
  return system;
}

/** Called whenever a world is torn down so no emitter keeps running without its mesh. */
export function disposeAllSystems() {
  for (const system of Array.from(live)) system.dispose(false);
  live.clear();
}

export type Plume = {
  system: ParticleSystem;
  setRate(rate: number): void;
};

/** Engine exhaust that streams away from a nozzle node (its local -Z is "backwards"). */
export function createExhaust(scene: Scene, nozzle: import("@babylonjs/core/Meshes/transformNode").TransformNode, colors: { hot: Color4; mid: Color4; cool: Color4 }, scale = 1): Plume {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("exhaust", IS_MOBILE ? 70 : 160, scene));
  system.particleTexture = tex.glow;
  system.emitter = nozzle as never;
  system.minEmitBox = new Vector3(-0.04, -0.04, 0);
  system.maxEmitBox = new Vector3(0.04, 0.04, 0);
  system.direction1 = new Vector3(-0.07, -0.07, -1);
  system.direction2 = new Vector3(0.07, 0.07, -1);
  system.minLifeTime = 0.1;
  system.maxLifeTime = 0.34;
  system.minEmitPower = 5 * scale;
  system.maxEmitPower = 9 * scale;
  system.minSize = 0.14 * scale;
  system.maxSize = 0.34 * scale;
  system.addColorGradient(0, colors.hot);
  system.addColorGradient(0.35, colors.mid);
  system.addColorGradient(1, colors.cool);
  system.addSizeGradient(0, 1);
  system.addSizeGradient(1, 2.2);
  system.blendMode = ParticleSystem.BLENDMODE_ADD;
  system.emitRate = 0;
  system.updateSpeed = 0.016;
  system.start();
  return {
    system,
    setRate(rate: number) {
      system.emitRate = rate;
    },
  };
}

/** Streak of hot gas left behind a ship in the atmosphere. */
export function createEntryTrail(scene: Scene, emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode) {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("entry-trail", IS_MOBILE ? 180 : 420, scene));
  system.particleTexture = tex.glow;
  system.emitter = emitter as never;
  system.minEmitBox = new Vector3(-1.4, -0.3, -0.4);
  system.maxEmitBox = new Vector3(1.4, 0.3, 0.4);
  system.direction1 = new Vector3(-0.15, -0.1, -1);
  system.direction2 = new Vector3(0.15, 0.1, -1);
  system.minLifeTime = 0.8;
  system.maxLifeTime = 2.2;
  system.minEmitPower = 6;
  system.maxEmitPower = 15;
  system.minSize = 0.7;
  system.maxSize = 2.2;
  system.addColorGradient(0, new Color4(1, 0.95, 0.8, 0.9));
  system.addColorGradient(0.25, new Color4(1, 0.55, 0.18, 0.7));
  system.addColorGradient(0.7, new Color4(0.55, 0.12, 0.03, 0.25));
  system.addColorGradient(1, new Color4(0.1, 0.02, 0.01, 0));
  system.addSizeGradient(0, 0.6);
  system.addSizeGradient(1, 3.2);
  system.blendMode = ParticleSystem.BLENDMODE_ADD;
  system.emitRate = 0;
  system.start();
  return system;
}

export type Dust = {
  system: ParticleSystem;
  emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode;
  setRate(rate: number): void;
};

/** Ground-hugging dust thrown outward by rocket blast. `emitter` should sit on the ground. */
export function createDust(scene: Scene, emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode, color: Color3, airless: boolean): Dust {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("landing-dust", IS_MOBILE ? 140 : 360, scene));
  system.particleTexture = tex.puff;
  system.emitter = emitter as never;
  system.particleEmitterType = new CylinderParticleEmitter(1.2, 0.05, 0, 0.1);
  system.minLifeTime = airless ? 1.8 : 1.4;
  system.maxLifeTime = airless ? 3.4 : 3;
  system.minEmitPower = airless ? 6 : 3.5;
  system.maxEmitPower = airless ? 12 : 8;
  system.minSize = 1.2;
  system.maxSize = 3.2;
  system.addSizeGradient(0, 0.5);
  system.addSizeGradient(1, airless ? 2.2 : 3.6);
  const c = new Color4(color.r, color.g, color.b, 0.62);
  system.addColorGradient(0, new Color4(c.r, c.g, c.b, 0));
  system.addColorGradient(0.12, c);
  system.addColorGradient(1, new Color4(c.r, c.g, c.b, 0));
  system.gravity = new Vector3(0, airless ? -2.2 : 0.35, 0);
  system.minAngularSpeed = -0.6;
  system.maxAngularSpeed = 0.6;
  system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  system.emitRate = 0;
  system.start();
  return {
    system,
    emitter,
    setRate(rate: number) {
      system.emitRate = rate;
    },
  };
}

/** Schedule a callback on scene time so it respects pauses. */
export function after(scene: Scene, seconds: number, fn: () => void) {
  let left = seconds;
  const observer = scene.onBeforeRenderObservable.add(() => {
    left -= Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    if (left <= 0) {
      scene.onBeforeRenderObservable.remove(observer);
      fn();
    }
  });
}

/** One-shot fireball with sparks, smoke and a short light flash. */
export function explode(scene: Scene, position: Vector3, size = 1, color = new Color3(1, 0.55, 0.2)) {
  const tex = fxTextures(scene);
  const fire = trackSystem(new ParticleSystem("boom-fire", 90, scene));
  fire.particleTexture = tex.glow;
  fire.emitter = position.clone();
  fire.particleEmitterType = new SphereParticleEmitter(0.25 * size, 1);
  fire.minLifeTime = 0.3;
  fire.maxLifeTime = 0.9;
  fire.minEmitPower = 2 * size;
  fire.maxEmitPower = 7 * size;
  fire.minSize = 0.7 * size;
  fire.maxSize = 1.9 * size;
  fire.addColorGradient(0, new Color4(1, 0.95, 0.75, 1));
  fire.addColorGradient(0.3, new Color4(color.r, color.g, color.b, 0.85));
  fire.addColorGradient(1, new Color4(0.12, 0.03, 0.02, 0));
  fire.blendMode = ParticleSystem.BLENDMODE_ADD;
  fire.manualEmitCount = 70;
  fire.targetStopDuration = 0.2;
  fire.disposeOnStop = true;
  fire.start();

  const smoke = trackSystem(new ParticleSystem("boom-smoke", 50, scene));
  smoke.particleTexture = tex.puff;
  smoke.emitter = position.clone();
  smoke.particleEmitterType = new SphereParticleEmitter(0.3 * size, 1);
  smoke.minLifeTime = 1;
  smoke.maxLifeTime = 2.4;
  smoke.minEmitPower = 0.6 * size;
  smoke.maxEmitPower = 2.4 * size;
  smoke.minSize = 1 * size;
  smoke.maxSize = 2.6 * size;
  smoke.addColorGradient(0, new Color4(0.22, 0.2, 0.2, 0.5));
  smoke.addColorGradient(1, new Color4(0.08, 0.08, 0.09, 0));
  smoke.addSizeGradient(0, 0.4);
  smoke.addSizeGradient(1, 2.2);
  smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  smoke.manualEmitCount = 28;
  smoke.targetStopDuration = 0.2;
  smoke.disposeOnStop = true;
  smoke.start();

  const sparks = trackSystem(new ParticleSystem("boom-sparks", 60, scene));
  sparks.particleTexture = tex.spark;
  sparks.emitter = position.clone();
  sparks.particleEmitterType = new SphereParticleEmitter(0.1, 1);
  sparks.minLifeTime = 0.4;
  sparks.maxLifeTime = 1.2;
  sparks.minEmitPower = 5 * size;
  sparks.maxEmitPower = 14 * size;
  sparks.minSize = 0.06;
  sparks.maxSize = 0.14;
  sparks.addColorGradient(0, new Color4(1, 0.9, 0.6, 1));
  sparks.addColorGradient(1, new Color4(1, 0.3, 0.05, 0));
  sparks.gravity = new Vector3(0, -3, 0);
  sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
  sparks.manualEmitCount = 46;
  sparks.targetStopDuration = 0.2;
  sparks.disposeOnStop = true;
  sparks.start();

  const light = new PointLight("boom-light", position.clone(), scene);
  light.diffuse = color;
  light.intensity = 900 * size;
  light.range = 28 * size;
  let life = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    life += Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    light.intensity = 900 * size * Math.max(0, 1 - life / 0.45);
    if (life > 0.45) {
      scene.onBeforeRenderObservable.remove(observer);
      light.dispose();
    }
  });
}

/** Drifting embers and ash for volcanic skies. */
export function createEmbers(scene: Scene, emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode) {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("embers", IS_MOBILE ? 60 : 160, scene));
  system.particleTexture = tex.spark;
  system.emitter = emitter as never;
  system.minEmitBox = new Vector3(-45, 0, -45);
  system.maxEmitBox = new Vector3(45, 1, 45);
  system.direction1 = new Vector3(-0.4, 1, -0.2);
  system.direction2 = new Vector3(0.4, 1.8, 0.6);
  system.minLifeTime = 4;
  system.maxLifeTime = 9;
  system.minEmitPower = 0.8;
  system.maxEmitPower = 2;
  system.minSize = 0.05;
  system.maxSize = 0.16;
  system.addColorGradient(0, new Color4(1, 0.5, 0.1, 0));
  system.addColorGradient(0.2, new Color4(1, 0.55, 0.15, 0.95));
  system.addColorGradient(1, new Color4(0.5, 0.1, 0.02, 0));
  system.blendMode = ParticleSystem.BLENDMODE_ADD;
  system.emitRate = 26;
  system.start();
  return system;
}

/** Slow chimney smoke. */
export function createSmoke(scene: Scene, emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode, tint = new Color3(0.16, 0.14, 0.14), rate = 10) {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("smoke", IS_MOBILE ? 50 : 110, scene));
  system.particleTexture = tex.puff;
  system.emitter = emitter as never;
  system.particleEmitterType = new ConeParticleEmitter(0.4, Math.PI / 9);
  system.minLifeTime = 3.5;
  system.maxLifeTime = 7;
  system.minEmitPower = 1.2;
  system.maxEmitPower = 2.6;
  system.minSize = 1.6;
  system.maxSize = 3.2;
  system.addColorGradient(0, new Color4(tint.r, tint.g, tint.b, 0));
  system.addColorGradient(0.2, new Color4(tint.r, tint.g, tint.b, 0.45));
  system.addColorGradient(1, new Color4(tint.r, tint.g, tint.b, 0));
  system.addSizeGradient(0, 0.4);
  system.addSizeGradient(1, 3);
  system.gravity = new Vector3(0.5, 0.15, 0);
  system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  system.emitRate = rate;
  system.start();
  return system;
}

/** Welding sparks for the shipyard. */
export function createSparks(scene: Scene, emitter: import("@babylonjs/core/Meshes/transformNode").TransformNode) {
  const tex = fxTextures(scene);
  const system = trackSystem(new ParticleSystem("weld-sparks", 70, scene));
  system.particleTexture = tex.spark;
  system.emitter = emitter as never;
  system.particleEmitterType = new SphereParticleEmitter(0.15, 1);
  system.minLifeTime = 0.3;
  system.maxLifeTime = 0.9;
  system.minEmitPower = 2;
  system.maxEmitPower = 6;
  system.minSize = 0.05;
  system.maxSize = 0.12;
  system.addColorGradient(0, new Color4(1, 0.95, 0.7, 1));
  system.addColorGradient(1, new Color4(1, 0.35, 0.05, 0));
  system.gravity = new Vector3(0, -6, 0);
  system.blendMode = ParticleSystem.BLENDMODE_ADD;
  system.emitRate = 28;
  system.start();
  return system;
}


/** Water splash: a crown of droplets and a puff of spray. */
export function splash(scene: Scene, position: Vector3, size = 1) {
  const tex = fxTextures(scene);
  const drops = trackSystem(new ParticleSystem("splash-drops", 120, scene));
  drops.particleTexture = tex.spark;
  drops.emitter = position.clone();
  drops.particleEmitterType = new CylinderParticleEmitter(0.6 * size, 0.1, 0, 0.25);
  drops.minLifeTime = 0.6;
  drops.maxLifeTime = 1.4;
  drops.minEmitPower = 3 * size;
  drops.maxEmitPower = 7 * size;
  drops.minSize = 0.1 * size;
  drops.maxSize = 0.28 * size;
  drops.addColorGradient(0, new Color4(0.95, 0.98, 1, 0.95));
  drops.addColorGradient(1, new Color4(0.85, 0.92, 0.95, 0));
  drops.gravity = new Vector3(0, -9, 0);
  drops.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  drops.manualEmitCount = 110;
  drops.targetStopDuration = 0.25;
  drops.disposeOnStop = true;
  drops.start();
  const mist = trackSystem(new ParticleSystem("splash-mist", 40, scene));
  mist.particleTexture = tex.puff;
  mist.emitter = position.clone();
  mist.particleEmitterType = new SphereParticleEmitter(0.8 * size, 1);
  mist.minLifeTime = 1.2;
  mist.maxLifeTime = 2.4;
  mist.minEmitPower = 0.5;
  mist.maxEmitPower = 1.6 * size;
  mist.minSize = 1.5 * size;
  mist.maxSize = 3.5 * size;
  mist.addColorGradient(0, new Color4(1, 1, 1, 0.5));
  mist.addColorGradient(1, new Color4(1, 1, 1, 0));
  mist.addSizeGradient(0, 0.5);
  mist.addSizeGradient(1, 1.8);
  mist.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  mist.manualEmitCount = 30;
  mist.targetStopDuration = 0.25;
  mist.disposeOnStop = true;
  mist.start();
}
