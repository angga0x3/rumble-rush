import { clamp, sanitizeControlInput, type ControlInput } from "@rumble-rush/game-logic";

export interface InputActionHandlers {
  onRespawnCheckpoint?: () => void;
  onRestartRace?: () => void;
  onCycleCamera?: () => void;
  onToggleDebug?: () => void;
  onToggleMenu?: () => void;
  onUseWeapon?: () => void;
}

type TouchChannel =
  | "throttleUp"
  | "throttleDown"
  | "steerLeft"
  | "steerRight"
  | "drift"
  | "boost"
  | "lookBack";

const PREVENT_DEFAULT_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

/**
 * Captures keyboard, digital touch, analog virtual joystick, and gyroscope inputs
 * into a mutable buffer outside React. Polled directly at 60+ FPS with zero re-renders.
 */
export class InputManager {
  private readonly pressedCodes = new Set<string>();
  private readonly touchState: Record<TouchChannel, boolean> = {
    throttleUp: false,
    throttleDown: false,
    steerLeft: false,
    steerRight: false,
    drift: false,
    boost: false,
    lookBack: false,
  };
  private analogSteering = 0;
  private analogSteeringActive = false;
  private gyroSteering = 0;
  private gyroEnabled = false;
  private autoAccelerate = false;

  private readonly buffer: Required<ControlInput> = {
    throttle: 0,
    steering: 0,
    drift: false,
    boost: false,
    lookBack: false,
  };
  private handlers: InputActionHandlers = {};
  private enabled = false;
  private attached = false;

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (!next) {
      this.clearAll();
    }
  }

  public setHandlers(handlers: InputActionHandlers): void {
    this.handlers = handlers;
  }

  public setAnalogSteering(value: number, active: boolean): void {
    this.analogSteeringActive = active;
    this.analogSteering = active && Number.isFinite(value) ? clamp(value, -1, 1) : 0;
  }

  public setGyroSteering(value: number): void {
    this.gyroSteering = Number.isFinite(value) ? clamp(value, -1, 1) : 0;
  }

  public setGyroEnabled(enabled: boolean): void {
    this.gyroEnabled = enabled;
    if (!enabled) {
      this.gyroSteering = 0;
    }
  }

  public setAutoAccelerate(enabled: boolean): void {
    this.autoAccelerate = enabled;
  }

  public attach(target: Window = window): () => void {
    if (this.attached) {
      return () => this.detach(target);
    }
    this.attached = true;
    target.addEventListener("keydown", this.handleKeyDown, { passive: false });
    target.addEventListener("keyup", this.handleKeyUp);
    target.addEventListener("blur", this.handleBlur);
    return () => this.detach(target);
  }

  public detach(target: Window = window): void {
    if (!this.attached) return;
    this.attached = false;
    target.removeEventListener("keydown", this.handleKeyDown);
    target.removeEventListener("keyup", this.handleKeyUp);
    target.removeEventListener("blur", this.handleBlur);
    this.clearAll();
  }

  public setTouch(channel: TouchChannel, active: boolean): void {
    this.touchState[channel] = active;
  }

  public clearAll(): void {
    this.pressedCodes.clear();
    (Object.keys(this.touchState) as TouchChannel[]).forEach((key) => {
      this.touchState[key] = false;
    });
    this.analogSteering = 0;
    this.analogSteeringActive = false;
    this.gyroSteering = 0;
    this.buffer.throttle = 0;
    this.buffer.steering = 0;
    this.buffer.drift = false;
    this.buffer.boost = false;
    this.buffer.lookBack = false;
  }

  public sample(): Required<ControlInput> {
    if (!this.enabled) {
      this.buffer.throttle = 0;
      this.buffer.steering = 0;
      this.buffer.drift = false;
      this.buffer.boost = false;
      this.buffer.lookBack = false;
      return this.buffer;
    }

    const forward =
      this.pressedCodes.has("KeyW") ||
      this.pressedCodes.has("ArrowUp") ||
      this.touchState.throttleUp;
    const backward =
      this.pressedCodes.has("KeyS") ||
      this.pressedCodes.has("ArrowDown") ||
      this.touchState.throttleDown;

    // Brake/reverse always overrides auto-accelerate so corners and stops stay responsive
    const throttle = backward ? -1 : forward || this.autoAccelerate ? 1 : 0;

    const keyLeft = this.pressedCodes.has("KeyA") || this.pressedCodes.has("ArrowLeft");
    const keyRight = this.pressedCodes.has("KeyD") || this.pressedCodes.has("ArrowRight");
    const keySteer = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
    const touchSteer = (this.touchState.steerRight ? 1 : 0) - (this.touchState.steerLeft ? 1 : 0);

    let steering = 0;
    if (keySteer !== 0) {
      steering = keySteer;
    } else if (touchSteer !== 0) {
      steering = touchSteer;
    } else if (this.analogSteeringActive) {
      steering = this.analogSteering;
    } else if (this.gyroEnabled) {
      steering = this.gyroSteering;
    }

    const clean = sanitizeControlInput({
      throttle,
      steering,
      drift: this.pressedCodes.has("Space") || this.touchState.drift,
      boost:
        this.pressedCodes.has("ShiftLeft") ||
        this.pressedCodes.has("ShiftRight") ||
        this.touchState.boost,
      lookBack:
        this.pressedCodes.has("KeyB") ||
        this.pressedCodes.has("KeyQ") ||
        this.touchState.lookBack,
    });

    this.buffer.throttle = clean.throttle;
    this.buffer.steering = clean.steering;
    this.buffer.drift = clean.drift;
    this.buffer.boost = clean.boost;
    this.buffer.lookBack = clean.lookBack;
    return this.buffer;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    if (this.enabled && PREVENT_DEFAULT_CODES.has(event.code)) {
      event.preventDefault();
    }

    if (!event.repeat) {
      if (event.code === "Escape") {
        this.handlers.onToggleMenu?.();
      } else if (this.enabled) {
        if (event.code === "KeyR") {
          if (event.shiftKey) {
            this.handlers.onRestartRace?.();
          } else {
            this.handlers.onRespawnCheckpoint?.();
          }
        }
        if (event.code === "KeyC") this.handlers.onCycleCamera?.();
        if (event.code === "KeyP") this.handlers.onToggleDebug?.();
        if (event.code === "KeyE" || event.code === "KeyF" || event.code === "Enter") {
          this.handlers.onUseWeapon?.();
        }
      }
    }

    this.pressedCodes.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedCodes.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.clearAll();
  };
}

export const inputManager = new InputManager();
