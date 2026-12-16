/** 姿态输入（2026-12-15）：默认关闭，传感器只提供受限观察偏移。 */
export type SensorState = "off" | "unsupported" | "denied" | "granted" | "active";

export interface SensorTarget {
  yaw: number;
  pitch: number;
}

export interface SensorControllerOptions {
  onTarget: (target: SensorTarget) => void;
  maxYaw?: number;
  maxPitch?: number;
  smoothing?: number;
}

type OrientationPermission = "granted" | "denied";
type OrientationConstructor = {
  requestPermission?: () => Promise<OrientationPermission>;
};

const RAD = Math.PI / 180;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function angleDelta(value: number, origin: number): number {
  return ((value - origin + 540) % 360) - 180;
}

export class SensorController {
  private readonly win: Window;
  private readonly options: Required<
    Pick<SensorControllerOptions, "maxYaw" | "maxPitch" | "smoothing">
  > &
    Pick<SensorControllerOptions, "onTarget">;
  private stateValue: SensorState = "off";
  private baseline: { alpha: number; beta: number; gamma: number } | null = null;
  private target: SensorTarget = { yaw: 0, pitch: 0 };
  private listening = false;
  private enabled = false;
  private destroyed = false;
  private permissionGeneration = 0;

  constructor(win: Window, options: SensorControllerOptions) {
    this.win = win;
    this.options = {
      onTarget: options.onTarget,
      maxYaw: options.maxYaw ?? 0.42,
      maxPitch: options.maxPitch ?? 0.3,
      smoothing: clamp(options.smoothing ?? 0.18, 0.02, 1),
    };
  }

  get state(): SensorState {
    return this.stateValue;
  }

  async requestPermission(): Promise<SensorState> {
    if (this.destroyed) return "off";
    const generation = ++this.permissionGeneration;
    if (this.stateValue === "active" || this.stateValue === "granted") return this.start();
    const Orientation = (this.win as Window & { DeviceOrientationEvent?: OrientationConstructor })
      .DeviceOrientationEvent;
    if (!Orientation) {
      this.stateValue = "unsupported";
      return this.stateValue;
    }
    try {
      const result = await Orientation.requestPermission?.();
      if (this.destroyed || generation !== this.permissionGeneration) return this.stateValue;
      if (result === "denied") {
        this.stateValue = "denied";
        return this.stateValue;
      }
    } catch {
      if (this.destroyed || generation !== this.permissionGeneration) return this.stateValue;
      this.stateValue = "denied";
      return this.stateValue;
    }
    this.stateValue = "granted";
    return this.start();
  }

  calibrate(): void {
    this.baseline = null;
    this.target = { yaw: 0, pitch: 0 };
    this.options.onTarget(this.target);
  }

  stop(): void {
    this.permissionGeneration += 1;
    this.enabled = false;
    this.win.document?.removeEventListener("visibilitychange", this.handleVisibility);
    this.win.screen?.orientation?.removeEventListener("change", this.handleRotation);
    this.detach();
    this.calibrate();
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    this.stateValue = "off";
  }

  private start(): SensorState {
    if (this.destroyed) return "off";
    this.enabled = true;
    this.win.document?.addEventListener("visibilitychange", this.handleVisibility);
    this.win.screen?.orientation?.addEventListener("change", this.handleRotation);
    this.handleVisibility();
    return this.stateValue;
  }

  private detach(): void {
    if (this.listening) this.win.removeEventListener("deviceorientation", this.handleOrientation);
    this.listening = false;
    if (this.stateValue === "active") this.stateValue = "granted";
  }

  private readonly handleVisibility = (): void => {
    if (!this.enabled || this.destroyed) return;
    if (this.win.document?.hidden) {
      this.detach();
      this.calibrate();
    } else if (!this.listening) {
      this.calibrate();
      this.win.addEventListener("deviceorientation", this.handleOrientation);
      this.listening = true;
      this.stateValue = "active";
    }
  };

  private readonly handleRotation = (): void => this.calibrate();

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    if (event.alpha === null || event.beta === null || event.gamma === null) return;
    if (!this.baseline) {
      this.baseline = { alpha: event.alpha, beta: event.beta, gamma: event.gamma };
      return;
    }
    const alpha = angleDelta(event.alpha, this.baseline.alpha);
    const beta = angleDelta(event.beta, this.baseline.beta);
    const gamma = angleDelta(event.gamma, this.baseline.gamma);
    const angle = (((this.win.screen?.orientation?.angle ?? 0) % 360) + 360) % 360;
    const screenTilt = angle === 90 ? gamma : angle === 180 ? -beta : angle === 270 ? -gamma : beta;
    const yaw = clamp(
      Math.abs(alpha) < 0.5 ? 0 : alpha * RAD,
      -this.options.maxYaw,
      this.options.maxYaw,
    );
    const pitch = clamp(
      Math.abs(screenTilt) < 0.5 ? 0 : screenTilt * RAD,
      -this.options.maxPitch,
      this.options.maxPitch,
    );
    const blend = this.options.smoothing;
    this.target = {
      yaw: this.target.yaw + (yaw - this.target.yaw) * blend,
      pitch: this.target.pitch + (pitch - this.target.pitch) * blend,
    };
    this.options.onTarget(this.target);
  };
}
