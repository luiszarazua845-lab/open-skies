import { assets } from "./assets";

export type SoundEffect = "shot" | "impact" | "salvage" | "build" | "complete";

const EFFECT_GAIN: Record<SoundEffect, number> = {
  shot: 0.58,
  impact: 0.75,
  salvage: 0.85,
  build: 0.8,
  complete: 0.92,
};

export class AudioManager {
  private music: HTMLAudioElement;
  private engine: HTMLAudioElement;
  private active = new Set<HTMLAudioElement>();
  private unlocked = false;
  private enabled = true;
  private engineActive = false;
  private disposed = false;
  private hidden = typeof document !== "undefined" && document.hidden;
  private onVisibility = () => {
    // Native apps must go quiet when backgrounded (App Store / Play review expectation).
    this.hidden = document.hidden;
    this.sync();
  };

  constructor() {
    try {
      this.enabled = localStorage.getItem("open-skies-audio") !== "off";
    } catch {
      // Private browsing can disable storage; sound still works for this session.
    }
    this.music = new Audio(assets.audio.music);
    this.music.loop = true;
    this.music.preload = "none";
    this.music.volume = 0.23;
    this.engine = new Audio(assets.audio.engine);
    this.engine.loop = true;
    this.engine.preload = "none";
    this.engine.volume = 0.045;
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  get isEnabled() {
    return this.enabled;
  }

  // Called only from an actual click/touch gesture, never by the demo autopilot.
  unlock() {
    if (this.disposed) return;
    this.unlocked = true;
    this.sync();
  }

  toggle() {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem("open-skies-audio", this.enabled ? "on" : "off");
    } catch {
      // Persistence is optional when storage is unavailable.
    }
    this.unlock();
    return this.enabled;
  }

  setEngineActive(active: boolean) {
    if (this.engineActive === active) return;
    this.engineActive = active;
    this.sync();
  }

  private tryPlay(audio: HTMLAudioElement) {
    if (!audio.paused) return;
    void audio.play().catch(() => {
      // Browser autoplay restrictions mean a future user gesture is needed.
    });
  }

  private sync() {
    if (!this.enabled || !this.unlocked || this.disposed || this.hidden) {
      this.music.pause();
      this.engine.pause();
      return;
    }
    this.tryPlay(this.music);
    if (this.engineActive) this.tryPlay(this.engine);
    else this.engine.pause();
  }

  play(effect: SoundEffect) {
    if (!this.enabled || !this.unlocked || this.disposed || this.hidden) return;
    const audio = new Audio(assets.audio[effect]);
    audio.volume = EFFECT_GAIN[effect];
    audio.preload = "auto";
    this.active.add(audio);
    const release = () => {
      audio.removeEventListener("ended", release);
      audio.removeEventListener("error", release);
      this.active.delete(audio);
    };
    audio.addEventListener("ended", release);
    audio.addEventListener("error", release);
    void audio.play().catch(release);
  }

  dispose() {
    this.disposed = true;
    document.removeEventListener("visibilitychange", this.onVisibility);
    for (const audio of [this.music, this.engine, ...Array.from(this.active)]) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    this.active.clear();
  }
}
