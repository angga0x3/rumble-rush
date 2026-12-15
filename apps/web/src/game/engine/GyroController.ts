import {
  DEFAULT_MOBILE_CONTROLS,
  type GyroPermissionState,
  type MobileControlSettings,
} from "@rumble-rush/shared";
import { computeGyroSteering, extractRawTiltDeg } from "@rumble-rush/game-logic";
import { inputManager } from "./InputManager";

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

function getScreenOrientationAngle(): number {
  if (typeof window === "undefined") return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === "number") {
    return window.screen.orientation.angle;
  }
  const legacy = (window as Window & { orientation?: number }).orientation;
  return typeof legacy === "number" ? legacy : 0;
}

/**
 * Manages DeviceOrientationEvent tilt steering completely outside React.
 * Handles iOS Safari permission prompts, portrait/landscape axis mapping,
 * neutral calibration, orientation-change reset, and low-pass smoothing.
 */
export class GyroController {
  private settings: MobileControlSettings = { ...DEFAULT_MOBILE_CONTROLS };
  private neutralDeg = 0;
  private lastRawDeg = 0;
  private smoothedSteering = 0;
  private hasReading = false;
  private pendingAutoCalibrate = false;
  private attached = false;
  private permission: GyroPermissionState = "idle";

  public isSupported(): boolean {
    if (typeof window === "undefined") return false;
    return "DeviceOrientationEvent" in window;
  }

  public isSecureContext(): boolean {
    if (typeof window === "undefined") return true;
    return Boolean(window.isSecureContext);
  }

  public requiresExplicitPermission(): boolean {
    if (!this.isSupported()) return false;
    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    return typeof ctor?.requestPermission === "function";
  }

  public getPermissionState(): GyroPermissionState {
    return this.permission;
  }

  public getCurrentSteering(): number {
    return this.smoothedSteering;
  }

  public getHasReading(): boolean {
    return this.hasReading;
  }

  public updateSettings(next: MobileControlSettings): void {
    this.settings = { ...next };
    if (next.steeringMode !== "gyro") {
      this.detach();
      inputManager.setGyroEnabled(false);
    } else if (this.permission === "granted" && !this.attached) {
      this.attach();
      inputManager.setGyroEnabled(true);
    }
  }

  /**
   * Requests motion/orientation access on browsers that require a user gesture (iOS Safari)
   * and attaches the tilt listener immediately on Android Chrome / desktop browsers.
   */
  public async requestAndEnable(): Promise<GyroPermissionState> {
    if (!this.isSupported() || !this.isSecureContext()) {
      this.permission = "unsupported";
      inputManager.setGyroEnabled(false);
      return this.permission;
    }

    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor?.requestPermission === "function") {
      try {
        const result = await ctor.requestPermission();
        this.permission = result === "granted" ? "granted" : "denied";
      } catch {
        this.permission = "denied";
      }
    } else {
      this.permission = "granted";
    }

    if (this.permission === "granted") {
      this.pendingAutoCalibrate = true;
      this.attach();
      inputManager.setGyroEnabled(this.settings.steeringMode === "gyro");
    } else {
      this.detach();
      inputManager.setGyroEnabled(false);
    }

    return this.permission;
  }

  public calibrate(): void {
    if (this.hasReading) {
      this.neutralDeg = this.lastRawDeg;
    } else {
      this.neutralDeg = 0;
      this.pendingAutoCalibrate = true;
    }
    this.smoothedSteering = 0;
    inputManager.setGyroSteering(0);
  }

  public attach(): void {
    if (typeof window === "undefined" || this.attached || !this.isSupported()) return;
    this.attached = true;
    window.addEventListener("deviceorientation", this.handleOrientation);
    window.addEventListener("orientationchange", this.handleOrientationChange);
  }

  public detach(): void {
    if (typeof window === "undefined" || !this.attached) return;
    this.attached = false;
    window.removeEventListener("deviceorientation", this.handleOrientation);
    window.removeEventListener("orientationchange", this.handleOrientationChange);
    this.smoothedSteering = 0;
    this.hasReading = false;
    inputManager.setGyroSteering(0);
  }

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    if (event.beta === null && event.gamma === null) return;
    const angle = getScreenOrientationAngle();
    const raw = extractRawTiltDeg(event.beta, event.gamma, angle);
    this.lastRawDeg = raw;
    this.hasReading = true;

    if (this.pendingAutoCalibrate) {
      this.pendingAutoCalibrate = false;
      // Only auto-zero small tilt offsets; large tilts (> 35 deg) default to 0 to stay predictable
      this.neutralDeg = Math.abs(raw) <= 35 ? raw : 0;
    }

    const target = computeGyroSteering({
      beta: event.beta,
      gamma: event.gamma,
      screenAngle: angle,
      neutralDeg: this.neutralDeg,
      sensitivity: this.settings.gyroSensitivity,
      deadzoneDeg: this.settings.gyroDeadzoneDeg,
      invert: this.settings.gyroInvert,
    });

    // Smooth low-pass filter removes hand micro-tremor while keeping steering crisp
    this.smoothedSteering += (target - this.smoothedSteering) * 0.38;
    if (Math.abs(this.smoothedSteering) < 0.005) this.smoothedSteering = 0;
    inputManager.setGyroSteering(this.smoothedSteering);
  };

  private readonly handleOrientationChange = (): void => {
    // Re-zero smoothly when switching portrait <-> landscape so the car doesn't jerk
    this.pendingAutoCalibrate = true;
    this.smoothedSteering = 0;
    inputManager.setGyroSteering(0);
  };
}

export const gyroController = new GyroController();
