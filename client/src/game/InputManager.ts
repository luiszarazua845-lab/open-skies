export type HeldAction = "up" | "down" | "left" | "right" | "boost" | "fire";
export type TapAction = "interact" | "fire" | "pulse" | "menu";

const keyToHeld: Record<string, HeldAction> = {
  w: "up",
  arrowup: "up",
  s: "down",
  arrowdown: "down",
  a: "left",
  arrowleft: "left",
  d: "right",
  arrowright: "right",
  shift: "boost",
};

const keyToTap: Record<string, TapAction> = {
  e: "interact",
  enter: "interact",
  " ": "fire",
  f: "fire",
  p: "pulse",
  escape: "menu",
};

/** True on phones and tablets: the game is designed touch-first, keyboard is for desktop testing. */
export const IS_TOUCH = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window);

export class InputManager {
  private held = new Set<HeldAction>();
  private tapped = new Set<TapAction>();
  private removers: Array<() => void> = [];
  /** Analog thumbstick, -1..1 on each axis (y up = forward). */
  private stick = { x: 0, y: 0 };
  /** Taps on the game world (not on a button): screen coordinates, handled by the game. */
  private worldTaps: Array<{ x: number; y: number }> = [];

  constructor() {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const heldAction = keyToHeld[key];
      const tapAction = keyToTap[key];
      if (heldAction || tapAction) event.preventDefault();
      if (heldAction) this.held.add(heldAction);
      if (tapAction && !event.repeat) this.tapped.add(tapAction);
      if (key === " ") this.held.add("fire");
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const heldAction = keyToHeld[key];
      if (heldAction) this.held.delete(heldAction);
      if (key === " ") this.held.delete("fire");
    };
    const onBlur = () => {
      this.held.clear();
      this.stick.x = 0;
      this.stick.y = 0;
    };
    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    this.removers.push(
      () => window.removeEventListener("keydown", onKeyDown),
      () => window.removeEventListener("keyup", onKeyUp),
      () => window.removeEventListener("blur", onBlur),
    );
  }

  bindControls(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>("[data-hold]").forEach((element) => {
      const action = element.dataset.hold as HeldAction;
      const start = (event: PointerEvent) => {
        event.preventDefault();
        element.setPointerCapture?.(event.pointerId);
        this.held.add(action);
        // A press on the fire button also fires once, so a quick tap is never lost.
        if (action === "fire") this.tapped.add("fire");
        element.classList.add("is-pressed");
      };
      const stop = (event: PointerEvent) => {
        event.preventDefault();
        this.held.delete(action);
        element.classList.remove("is-pressed");
      };
      element.addEventListener("pointerdown", start);
      element.addEventListener("pointerup", stop);
      element.addEventListener("pointercancel", stop);
      element.addEventListener("lostpointercapture", stop);
      this.removers.push(
        () => element.removeEventListener("pointerdown", start),
        () => element.removeEventListener("pointerup", stop),
        () => element.removeEventListener("pointercancel", stop),
        () => element.removeEventListener("lostpointercapture", stop),
      );
    });

    root.querySelectorAll<HTMLElement>("[data-tap]").forEach((element) => {
      const action = element.dataset.tap as TapAction;
      const tap = (event: PointerEvent) => {
        event.preventDefault();
        this.tapped.add(action);
        element.classList.add("is-pressed");
        window.setTimeout(() => element.classList.remove("is-pressed"), 140);
      };
      element.addEventListener("pointerdown", tap);
      this.removers.push(() => element.removeEventListener("pointerdown", tap));
    });

    const zone = root.querySelector<HTMLElement>("[data-stick]");
    if (zone) this.bindStick(zone);
  }

  /**
   * Floating thumbstick: put a thumb down anywhere in the zone and the stick appears under it.
   * Drag to steer; the further you drag the faster you go. A quick tap without dragging counts as a
   * world tap (tap-to-walk / tap-to-fly).
   */
  private bindStick(zone: HTMLElement) {
    const base = zone.querySelector<HTMLElement>(".stick-base")!;
    const knob = zone.querySelector<HTMLElement>(".stick-knob")!;
    const radius = () => base.offsetWidth * 0.42 || 48;
    let active: number | null = null;
    let ox = 0;
    let oy = 0;
    let moved = false;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== active) return;
      const r = radius();
      let dx = event.clientX - ox;
      let dy = event.clientY - oy;
      const len = Math.hypot(dx, dy);
      if (len > 8) moved = true;
      if (len > r) {
        dx *= r / len;
        dy *= r / len;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // Small dead zone, then a gentle curve so small thumb movements give fine control.
      const mag = Math.max(0, Math.min(1, (Math.hypot(dx, dy) / r - 0.12) / 0.88));
      const curved = mag * mag * (3 - 2 * mag) * 0.35 + mag * 0.65;
      const ang = Math.atan2(dy, dx);
      this.stick.x = Math.cos(ang) * curved;
      this.stick.y = -Math.sin(ang) * curved;
    };
    const start = (event: PointerEvent) => {
      if (active !== null) return;
      event.preventDefault();
      active = event.pointerId;
      zone.setPointerCapture?.(event.pointerId);
      ox = event.clientX;
      oy = event.clientY;
      moved = false;
      const rect = zone.getBoundingClientRect();
      base.style.left = `${ox - rect.left}px`;
      base.style.top = `${oy - rect.top}px`;
      base.classList.add("is-active");
      knob.style.transform = "translate(0px, 0px)";
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== active) return;
      active = null;
      if (!moved) this.worldTaps.push({ x: event.clientX, y: event.clientY });
      this.stick.x = 0;
      this.stick.y = 0;
      base.classList.remove("is-active");
      knob.style.transform = "translate(0px, 0px)";
    };
    zone.addEventListener("pointerdown", start);
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerup", end);
    zone.addEventListener("pointercancel", end);
    this.removers.push(
      () => zone.removeEventListener("pointerdown", start),
      () => zone.removeEventListener("pointermove", move),
      () => zone.removeEventListener("pointerup", end),
      () => zone.removeEventListener("pointercancel", end),
    );
  }

  /** Taps directly on the 3D view (mouse clicks on desktop). */
  bindWorldTaps(canvas: HTMLElement) {
    let down: { x: number; y: number } | null = null;
    const start = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const end = (event: PointerEvent) => {
      // A tap is a touch that didn't drag; how long the finger stayed down doesn't matter.
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 12) {
        this.worldTaps.push({ x: event.clientX, y: event.clientY });
      }
      down = null;
    };
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointerup", end);
    this.removers.push(
      () => canvas.removeEventListener("pointerdown", start),
      () => canvas.removeEventListener("pointerup", end),
    );
  }

  consumeWorldTap() {
    return this.worldTaps.shift() ?? null;
  }

  clearWorldTaps() {
    this.worldTaps.length = 0;
  }

  /** Movement: the analog stick when in use, otherwise keyboard. */
  axis() {
    if (Math.hypot(this.stick.x, this.stick.y) > 0.01) return { x: this.stick.x, y: this.stick.y };
    return {
      x: (this.held.has("right") ? 1 : 0) - (this.held.has("left") ? 1 : 0),
      y: (this.held.has("up") ? 1 : 0) - (this.held.has("down") ? 1 : 0),
    };
  }

  isHeld(action: HeldAction) {
    return this.held.has(action);
  }

  consume(action: TapAction) {
    const value = this.tapped.has(action);
    this.tapped.delete(action);
    return value;
  }

  tap(action: TapAction) {
    this.tapped.add(action);
  }

  dispose() {
    this.held.clear();
    this.tapped.clear();
    this.removers.splice(0).forEach((remove) => remove());
  }
}
