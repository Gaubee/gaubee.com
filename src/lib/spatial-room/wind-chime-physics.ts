/**
 * 风铃物理（2026-12-16）：水平面内的单摆撞锤 + 环形金属管碰撞模拟。
 *
 * 撞锤受重力恢复、阻尼与确定性阵风驱动；与各金属管做圆-圆碰撞，冲量交换后
 * 给管体一个摆动速度并输出碰撞速度 > 阈值且过冷却的事件供音频合成。纯逻辑可复现。
 */

export interface WindChimeTubeSpec {
  /** Tube length in metres (longer = lower pitch). */
  length: number;
  /** Angular position on the ring (radians). */
  angle: number;
}

export interface WindChimeOptions {
  tubes?: readonly WindChimeTubeSpec[];
  /** Ring radius of tube centres in metres. Default 0.072. */
  ringRadius?: number;
  tubeRadius?: number;
  clapperRadius?: number;
  /** Pendulum length of the clapper in metres. */
  pendulumLength?: number;
  damping?: number;
  windBase?: number;
  windGust?: number;
  hitThreshold?: number;
  cooldown?: number;
}

export interface WindChimeEvent {
  tubeIndex: number;
  /** Normal impact speed in m/s (> 0). */
  velocity: number;
  time: number;
}

export interface WindChimeSimState {
  time: number;
  clapper: { x: number; z: number; vx: number; vz: number };
  tubes: Array<{
    angle: number;
    length: number;
    /** Small radial swing displacement (metres) after a hit. */
    sway: number;
    swayVelocity: number;
    lastHit: number;
  }>;
}

const EPSILON = 1e-6;

const DEFAULT_TUBES: WindChimeTubeSpec[] = [
  { length: 0.46, angle: 0.0 },
  { length: 0.41, angle: 0.9 },
  { length: 0.36, angle: 1.8 },
  { length: 0.32, angle: 2.7 },
  { length: 0.28, angle: 3.6 },
  { length: 0.25, angle: 4.5 },
  { length: 0.22, angle: 5.4 },
];

export class WindChimeSim {
  readonly ringRadius: number;
  readonly tubeRadius: number;
  readonly clapperRadius: number;
  readonly pendulumLength: number;
  readonly damping: number;
  readonly windBase: number;
  readonly windGust: number;
  readonly hitThreshold: number;
  readonly cooldown: number;
  private optionsTubes: readonly WindChimeTubeSpec[];
  state: WindChimeSimState;

  constructor(options: WindChimeOptions = {}) {
    this.ringRadius = options.ringRadius ?? 0.072;
    this.tubeRadius = options.tubeRadius ?? 0.011;
    this.clapperRadius = options.clapperRadius ?? 0.014;
    this.pendulumLength = options.pendulumLength ?? 0.4;
    this.damping = options.damping ?? 0.65;
    this.windBase = options.windBase ?? 0.45;
    this.windGust = options.windGust ?? 1.35;
    this.hitThreshold = options.hitThreshold ?? 0.06;
    this.cooldown = options.cooldown ?? 0.09;
    this.optionsTubes = options.tubes ?? DEFAULT_TUBES;
    this.state = this.freshState();
  }

  private freshState(): WindChimeSimState {
    return {
      time: 0,
      clapper: { x: 0, z: 0, vx: 0, vz: 0 },
      tubes: this.optionsTubes.map((tube) => ({
        angle: tube.angle,
        length: tube.length,
        sway: 0,
        swayVelocity: 0,
        lastHit: -10,
      })),
    };
  }

  reset(): void {
    this.state = this.freshState();
  }

  /** Adds an actual impulse to the clapper (HUD “轻摇风铃” or clicking the chime). */
  nudge(vx = 0.85, vz = 0.25): void {
    this.state.clapper.vx += vx;
    this.state.clapper.vz += vz;
  }

  /** Deterministic wind force: slow direction change with a periodic gust pulse. */
  private windAcceleration(time: number): { x: number; z: number } {
    const direction = 0.6 + 0.4 * Math.sin(time * 0.13);
    const gust =
      this.windBase * Math.sin(time * 0.9 + 0.4) +
      this.windGust * Math.pow(Math.max(0, Math.sin(time * 0.37 + 1.2)), 3) * Math.sin(time * 1.7);
    const cross = 0.25 * Math.sin(time * 0.71 + 2.1);
    return {
      x: gust * Math.cos(direction) - cross * Math.sin(direction),
      z: gust * Math.sin(direction) + cross * Math.cos(direction),
    };
  }

  /** Advances physics by `deltaSeconds` using fixed 2ms substeps; returns collision events. */
  step(deltaSeconds: number): WindChimeEvent[] {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return [];
    const clamped = Math.min(deltaSeconds, 0.1);
    const substeps = Math.max(1, Math.min(50, Math.ceil(clamped / 0.002)));
    const dt = clamped / substeps;
    const events: WindChimeEvent[] = [];
    const omegaSquared = 9.81 / Math.max(0.05, this.pendulumLength);
    for (let stepIndex = 0; stepIndex < substeps; stepIndex += 1) {
      const state = this.state;
      state.time += dt;
      const wind = this.windAcceleration(state.time);
      const clapper = state.clapper;
      const ax = -omegaSquared * clapper.x - this.damping * clapper.vx + wind.x;
      const az = -omegaSquared * clapper.z - this.damping * clapper.vz + wind.z;
      clapper.vx += ax * dt;
      clapper.vz += az * dt;
      clapper.x += clapper.vx * dt;
      clapper.z += clapper.vz * dt;
      // Soft travel limit keeps the pendulum within the chime frame.
      const reach = Math.hypot(clapper.x, clapper.z);
      const maxReach = this.ringRadius + this.clapperRadius + 0.06;
      if (reach > maxReach) {
        const scale = maxReach / reach;
        clapper.x *= scale;
        clapper.z *= scale;
        const nx = clapper.x / maxReach;
        const nz = clapper.z / maxReach;
        const radialVelocity = clapper.vx * nx + clapper.vz * nz;
        if (radialVelocity > 0) {
          clapper.vx -= radialVelocity * nx;
          clapper.vz -= radialVelocity * nz;
        }
      }
      for (let index = 0; index < state.tubes.length; index += 1) {
        const tube = state.tubes[index]!;
        // Tube sway is a lightly damped spring around its top pivot.
        const spring = 55;
        const damp = 1.6;
        tube.swayVelocity += (-spring * tube.sway - damp * tube.swayVelocity) * dt;
        tube.sway += tube.swayVelocity * dt;
        tube.sway = Math.max(-0.021, Math.min(0.021, tube.sway));
        const tubeX = Math.cos(tube.angle) * this.ringRadius;
        const tubeZ = Math.sin(tube.angle) * this.ringRadius;
        let dx = clapper.x - tubeX;
        let dz = clapper.z - tubeZ;
        let distance = Math.hypot(dx, dz);
        const minDistance = this.clapperRadius + this.tubeRadius;
        if (distance >= minDistance || distance < EPSILON) continue;
        dx /= distance;
        dz /= distance;
        // Push the clapper out and reflect the approaching radial velocity.
        clapper.x = tubeX + dx * minDistance;
        clapper.z = tubeZ + dz * minDistance;
        const normalVelocity = clapper.vx * dx + clapper.vz * dz;
        if (normalVelocity < 0) {
          const impact = -normalVelocity;
          // Inelastic-ish exchange: clapper loses most of its normal speed, tube takes a kick.
          clapper.vx += dx * impact * 0.92;
          clapper.vz += dz * impact * 0.92;
          tube.swayVelocity -= Math.min(0.6, impact * 0.32);
          if (impact >= this.hitThreshold && state.time - tube.lastHit >= this.cooldown) {
            tube.lastHit = state.time;
            events.push({
              tubeIndex: index,
              velocity: impact,
              time: state.time,
            });
          }
        }
        distance = minDistance;
      }
    }
    return events;
  }
}
