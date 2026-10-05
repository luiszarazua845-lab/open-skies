export type HeldAction = "up" | "down" | "left" | "right" | "boost";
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

export class InputManager {
  private held = new Set<HeldAction>();
  private tapped = new Set<TapAction>();
  private removers: Array<() => void> = [];

  constructor() {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const heldAction = keyToHeld[key];
      const tapAction = keyToTap[key];
      if (heldAction || tapAction) event.preventDefault();
      if (heldAction) this.held.add(heldAction);
      if (tapAction && !event.repeat) this.tapped.add(tapAction);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const heldAction = keyToHeld[event.key.toLowerCase()];
      if (heldAction) this.held.delete(heldAction);
    };
    const onBlur = () => this.held.clear();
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
      };
      const stop = (event: PointerEvent) => {
        event.preventDefault();
        this.held.delete(action);
      };
      element.addEventListener("pointerdown", start);
      element.addEventListener("pointerup", stop);
      element.addEventListener("pointercancel", stop);
      element.addEventListener("pointerleave", stop);
      this.removers.push(
        () => element.removeEventListener("pointerdown", start),
        () => element.removeEventListener("pointerup", stop),
        () => element.removeEventListener("pointercancel", stop),
        () => element.removeEventListener("pointerleave", stop),
      );
    });

    root.querySelectorAll<HTMLElement>("[data-tap]").forEach((element) => {
      const action = element.dataset.tap as TapAction;
      const tap = (event: PointerEvent) => {
        event.preventDefault();
        this.tapped.add(action);
      };
      element.addEventListener("pointerdown", tap);
      this.removers.push(() => element.removeEventListener("pointerdown", tap));
    });
  }

  axis() {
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
