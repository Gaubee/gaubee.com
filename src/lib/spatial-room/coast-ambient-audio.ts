/**
 * 海岸环境音景（2026-12-21）：纯 Web Audio 程序化合成，无外部音频文件。
 *
 * 五层 24 kHz 无缝循环：近岸海浪、海风、林间鸟鸣/虫鸣、海鸥、礁石瀑布。
 * 浏览器自动播放策略要求首次用户手势后才创建 AudioContext；此前状态为 locked，
 * 开关按钮可切换 enabled（off 时不创建/淡出），首次 pointerdown/keydown 调 unlock()。
 */
export type AmbientAudioState = "off" | "locked" | "on";

type LayerName = "surf" | "wind" | "grove" | "gull" | "falls";

interface Layer {
  gain: GainNode;
  source: AudioBufferSourceNode;
  base: number;
}

const SAMPLE_RATE = 24000;
const MASTER_LEVEL = 0.72;

function buildLoop(
  seconds: number,
  generate: (l: Float32Array, r: Float32Array, t: number) => void,
  fade = 0.35,
): [Float32Array, Float32Array] {
  const total = Math.round(seconds * SAMPLE_RATE);
  const tail = Math.round(fade * SAMPLE_RATE);
  const l = new Float32Array(total + tail);
  const r = new Float32Array(total + tail);
  generate(l, r, 0);
  // 全程互相关交叉淡化：把尾巴按等功率折回头部，避免循环接缝。
  for (let i = 0; i < tail; i += 1) {
    const w = i / tail;
    const a = Math.sqrt(w);
    const b = Math.sqrt(1 - w);
    l[i] = l[i]! * a + l[total + i]! * b;
    r[i] = r[i]! * a + r[total + i]! * b;
  }
  return [l.subarray(0, total), r.subarray(0, total)];
}

class Noise {
  private state = 0x1234567;
  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }
  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 2147483648 - 1;
  }
}

function onePole(input: Float32Array, cutoff: number, mode: "low" | "high" = "low"): Float32Array {
  const a = Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE);
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i += 1) {
    y = a * y + (1 - a) * input[i]!;
    out[i] = mode === "low" ? y : input[i]! - y;
  }
  return out;
}

interface CallEvent {
  at: number;
  dur: number;
  f0: number;
  f1: number;
  pan: number;
  amp: number;
  rasp: number;
}

function addCall(l: Float32Array, r: Float32Array, event: CallEvent, kind: "bird" | "gull"): void {
  const start = Math.round(event.at * SAMPLE_RATE);
  const len = Math.round(event.dur * SAMPLE_RATE);
  const gl = Math.sqrt((1 - event.pan) * 0.5);
  const gr = Math.sqrt((1 + event.pan) * 0.5);
  let phase = 0;
  let noise = new Noise(Math.floor(event.at * 1000) + 17);
  for (let i = 0; i < len; i += 1) {
    const t = i / len;
    const env =
      kind === "gull"
        ? Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7 *
          (1 - t * 0.55) *
          (1 - smooth(0.9, 1, t))
        : Math.exp(-t * 5.2) * (1 - smooth(0.85, 1, t)) * smooth(0, 0.04, t);
    const bend = t * t * (3 - 2 * t);
    let freq = event.f0 + (event.f1 - event.f0) * bend;
    if (kind === "gull") {
      // 海鸥叫的颤动音与粗糙噪声。
      freq += Math.sin(t * event.dur * 2 * Math.PI * 26 + event.at) * 55;
    } else {
      freq += Math.sin(t * event.dur * 2 * Math.PI * 11) * 120 * (0.3 + t * 2);
    }
    phase += (2 * Math.PI * Math.max(80, freq)) / SAMPLE_RATE;
    let sample = Math.sin(phase) * 0.62 + Math.sin(phase * 2) * 0.2 + Math.sin(phase * 3.01) * 0.08;
    if (kind === "gull") sample += noise.next() * event.rasp * (0.5 + 0.5 * Math.sin(phase * 0.5));
    else sample += noise.next() * event.rasp * 0.35;
    const idx = start + i;
    if (idx >= l.length) break;
    const value = sample * env * event.amp;
    l[idx] = l[idx]! + value * gl;
    r[idx] = r[idx]! + value * gr;
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function buildSurf(): [Float32Array, Float32Array] {
  const seconds = 7.4;
  const total = Math.round(seconds * SAMPLE_RATE);
  const [l, r] = buildLoop(
    seconds,
    (left, right) => {
      const nl = new Noise(0x51a7);
      const nr = new Noise(0x9e11);
      let lpL = 0;
      let lpR = 0;
      let lp2L = 0;
      let lp2R = 0;
      let hpL = 0;
      let hpR = 0;
      const aLow = Math.exp((-2 * Math.PI * 520) / SAMPLE_RATE);
      const aMid = Math.exp((-2 * Math.PI * 1700) / SAMPLE_RATE);
      for (let i = 0; i < left.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const swell =
          0.34 +
          0.36 * (0.5 + 0.5 * Math.sin(t * 0.92 + 0.3)) +
          0.26 * (0.5 + 0.5 * Math.sin(t * 1.94 + 1.7)) ** 2;
        const wash = swell * swell;
        const xl = nl.next();
        const xr = nr.next();
        lpL = aLow * lpL + (1 - aLow) * xl;
        lpR = aLow * lpR + (1 - aLow) * xr;
        lp2L = aMid * lp2L + (1 - aMid) * xl;
        lp2R = aMid * lp2R + (1 - aMid) * xr;
        // 泡沫嘶声：仅在大浪顶段出现。
        const foam = Math.max(0, wash - 0.38) * 1.5;
        hpL = 0.92 * (hpL + xl - (lp2L + lpL) * 0.5);
        hpR = 0.92 * (hpR + xr - (lp2R + lpR) * 0.5);
        const bodyL = lpL * 2.6 + lp2L * 0.7;
        const bodyR = lpR * 2.6 + lp2R * 0.7;
        left[i] = (bodyL * (0.32 + wash * 0.92) + hpL * foam * 0.18) * 0.5;
        right[i] = (bodyR * (0.32 + wash * 0.92) + hpR * foam * 0.18) * 0.5;
      }
    },
    0.5,
  );
  return [l, r];
}

function buildWind(): [Float32Array, Float32Array] {
  const seconds = 6.4;
  const total = Math.round(seconds * SAMPLE_RATE);
  const [l, r] = buildLoop(
    seconds,
    (left, right) => {
      const nl = new Noise(0x2f31);
      const nr = new Noise(0x7712);
      let lpL = 0;
      let lpR = 0;
      let lp2L = 0;
      let lp2R = 0;
      const a1 = Math.exp((-2 * Math.PI * 240) / SAMPLE_RATE);
      const a2 = Math.exp((-2 * Math.PI * 880) / SAMPLE_RATE);
      for (let i = 0; i < left.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const gust = 0.42 + 0.3 * Math.sin(t * 0.84 + 0.6) + 0.2 * Math.sin(t * 1.71 + 2.2);
        const xl = nl.next();
        const xr = nr.next();
        lpL = a1 * lpL + (1 - a1) * xl;
        lpR = a1 * lpR + (1 - a1) * xr;
        lp2L = a2 * lp2L + (1 - a2) * xl;
        lp2R = a2 * lp2R + (1 - a2) * xr;
        const leaves = (lp2L - lpL) * 0.6;
        const leavesR = (lp2R - lpR) * 0.6;
        left[i] = (lpL * 3.4 + leaves * (0.3 + gust)) * gust * 0.2;
        right[i] = (lpR * 3.4 + leavesR * (0.3 + gust)) * gust * 0.2;
      }
    },
    0.45,
  );
  return [l, r];
}

function buildGrove(): [Float32Array, Float32Array] {
  const seconds = 8.2;
  const total = Math.round(seconds * SAMPLE_RATE);
  const [l, r] = buildLoop(
    seconds,
    (left, right) => {
      // 林叶底噪
      const nl = new Noise(0x1357);
      const nr = new Noise(0x2468);
      let lpL = 0;
      let lpR = 0;
      const a = Math.exp((-2 * Math.PI * 620) / SAMPLE_RATE);
      for (let i = 0; i < left.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const breeze = 0.55 + 0.25 * Math.sin(t * 1.3 + 1.1) + 0.2 * Math.sin(t * 0.6);
        lpL = a * lpL + (1 - a) * nl.next();
        lpR = a * lpR + (1 - a) * nr.next();
        left[i] = lpL * breeze * 0.26;
        right[i] = lpR * breeze * 0.26;
      }
      // 鸟鸣：成组短语 + 单鸟；频率与时间表固定可复现。
      const rng = new Noise(0x3777);
      const rand = () => (rng.next() + 1) * 0.5;
      const phrases = 8;
      for (let p = 0; p < phrases; p += 1) {
        const baseAt = (p / phrases) * seconds + rand() * 0.35;
        const pan = rand() * 1.4 - 0.7;
        const f0 = 2300 + rand() * 1800;
        const notes = 2 + Math.floor(rand() * 3);
        const spacing = 0.085 + rand() * 0.06;
        for (let n = 0; n < notes; n += 1) {
          addCall(
            left,
            right,
            {
              at: baseAt + n * spacing,
              dur: 0.065 + rand() * 0.055,
              f0: f0 * (0.9 + rand() * 0.3),
              f1: f0 * (0.68 + rand() * 0.28),
              pan,
              amp: 0.11 + rand() * 0.08,
              rasp: 0.05 + rand() * 0.05,
            },
            "bird",
          );
        }
      }
      // 远处单声：更高更细的鸣叫与间歇性虫鸣。
      for (let n = 0; n < 7; n += 1) {
        const at = rand() * seconds;
        addCall(
          left,
          right,
          {
            at,
            dur: 0.12 + rand() * 0.1,
            f0: 4200 + rand() * 1500,
            f1: 3000 + rand() * 1200,
            pan: rand() * 1.6 - 0.8,
            amp: 0.055 + rand() * 0.03,
            rasp: 0.02,
          },
          "bird",
        );
      }
      const insect = 4680;
      for (let i = 0; i < left.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const pulse = Math.sin(t * 2 * Math.PI * 35.0) > 0.55 ? 1 : 0;
        if (!pulse) continue;
        const env = 0.5 + 0.5 * Math.sin(t * 0.8 + 0.4);
        const v = Math.sin(2 * Math.PI * insect * t) * env * 0.018;
        left[i] = left[i]! + v * 0.8;
        right[i] = right[i]! + v * 0.5;
      }
    },
    0.4,
  );
  return [l, r];
}

function buildGull(): [Float32Array, Float32Array] {
  const seconds = 9.6;
  const fade = 0.3;
  const total = Math.round(seconds * SAMPLE_RATE);
  const tail = Math.round(fade * SAMPLE_RATE);
  const l = new Float32Array(total + tail);
  const r = new Float32Array(total + tail);
  const calls: Array<[number, number, number]> = [
    [0.9, 1950, -0.55],
    [3.7, 1750, 0.35],
    [6.4, 2080, -0.2],
  ];
  for (const [at, f0, pan] of calls) {
    const syllables = 3;
    for (let s = 0; s < syllables; s += 1) {
      addCall(
        l,
        r,
        {
          at: at + s * 0.34,
          dur: 0.3 - s * 0.04,
          f0: f0 * (1.08 - s * 0.07),
          f1: f0 * (0.56 - s * 0.04),
          pan,
          amp: 0.16 - s * 0.03,
          rasp: 0.16,
        },
        "gull",
      );
    }
  }
  for (let i = 0; i < tail; i += 1) {
    const w = i / tail;
    const a = Math.sqrt(w);
    const b = Math.sqrt(1 - w);
    l[i] = l[i]! * a + l[total + i]! * b;
    r[i] = r[i]! * a + r[total + i]! * b;
  }
  return [l.subarray(0, total), r.subarray(0, total)];
}

function buildFalls(): [Float32Array, Float32Array] {
  const seconds = 5.8;
  const total = Math.round(seconds * SAMPLE_RATE);
  const [l, r] = buildLoop(
    seconds,
    (left, right) => {
      const nl = new Noise(0x6a11);
      const nr = new Noise(0x8b22);
      let loL = 0;
      let loR = 0;
      let bpL = 0;
      let bpR = 0;
      let hpL = 0;
      let hpR = 0;
      const aLo = Math.exp((-2 * Math.PI * 180) / SAMPLE_RATE);
      const aBp = Math.exp((-2 * Math.PI * 1500) / SAMPLE_RATE);
      for (let i = 0; i < left.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const rush = 0.78 + 0.14 * Math.sin(t * 2.1 + 0.8) + 0.08 * Math.sin(t * 7.3);
        const xl = nl.next();
        const xr = nr.next();
        loL = aLo * loL + (1 - aLo) * xl;
        loR = aLo * loR + (1 - aLo) * xr;
        bpL = aBp * bpL + (1 - aBp) * xl;
        bpR = aBp * bpR + (1 - aBp) * xr;
        hpL = 0.9 * (hpL + xl - bpL);
        hpR = 0.9 * (hpR + xr - bpR);
        const flutter = 0.85 + 0.15 * Math.sin(t * 43 + Math.sin(t * 11));
        left[i] = (loL * 2.4 + (bpL - loL) * 0.8 + hpL * 0.35) * rush * flutter * 0.32;
        right[i] = (loR * 2.4 + (bpR - loR) * 0.8 + hpR * 0.35) * rush * flutter * 0.32;
      }
    },
    0.4,
  );
  return [l, r];
}

const LAYER_BUILDERS: Record<LayerName, () => [Float32Array, Float32Array]> = {
  surf: buildSurf,
  wind: buildWind,
  grove: buildGrove,
  gull: buildGull,
  falls: buildFalls,
};

export const AMBIENT_LAYER_NAMES: LayerName[] = ["surf", "wind", "grove", "gull", "falls"];

/** 合成一层环境循环（供 AudioContext 与单元测试共用；纯函数、确定性）。 */
export function buildAmbientLayer(name: LayerName): [Float32Array, Float32Array] {
  return LAYER_BUILDERS[name]();
}

const LAYER_BASE: Record<LayerName, number> = {
  surf: 0.5,
  wind: 0.9,
  grove: 1.9,
  gull: 2.2,
  falls: 0.46,
};

export class CoastAmbientAudio {
  private enabledState = true;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private layers = new Map<LayerName, Layer>();
  private started = false;
  private disposed = false;
  private updateClock = 0;
  private fallProximity = 1;

  get enabled(): boolean {
    return this.enabledState;
  }

  get state(): AmbientAudioState {
    if (!this.enabledState) return "off";
    if (!this.context || !this.started || this.context.state !== "running") return "locked";
    return "on";
  }

  private rampMaster(target: number, seconds = 0.6): void {
    const ctx = this.context;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const gain = master.gain;
    try {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(target, now + seconds);
    } catch {
      gain.value = target;
    }
  }

  private buildContext(): void {
    if (this.context || this.disposed) return;
    const win = typeof window !== "undefined" ? window : null;
    if (!win) return;
    const AudioCtor: typeof AudioContext | undefined =
      win.AudioContext ??
      (win as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    try {
      const ctx = new AudioCtor();
      this.context = ctx;
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      this.master = master;
      for (const name of Object.keys(LAYER_BUILDERS) as LayerName[]) {
        const [left, right] = LAYER_BUILDERS[name]();
        const buffer = ctx.createBuffer(2, left.length, SAMPLE_RATE);
        buffer.getChannelData(0).set(left);
        buffer.getChannelData(1).set(right);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(master);
        this.layers.set(name, { gain, source, base: LAYER_BASE[name] });
      }
    } catch {
      this.context = null;
      this.master = null;
      this.layers.clear();
    }
  }

  private startLayers(): void {
    const ctx = this.context;
    if (!ctx || this.started) return;
    this.started = true;
    for (const layer of this.layers.values()) {
      try {
        layer.source.start();
      } catch {
        // already started
      }
      layer.gain.gain.setValueAtTime(0, ctx.currentTime);
      layer.gain.gain.linearRampToValueAtTime(layer.base, ctx.currentTime + 1.4);
    }
  }

  /** 首次用户手势（pointerdown/keydown）调用；浏览器未解锁前不创建 AudioContext。 */
  unlock(): void {
    if (this.disposed || !this.enabledState) return;
    if (!this.context) this.buildContext();
    const ctx = this.context;
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    if (!this.started) this.startLayers();
    this.rampMaster(MASTER_LEVEL, 1.1);
    this.applyFallGain();
  }

  setEnabled(enabled: boolean): void {
    this.enabledState = enabled;
    if (enabled) {
      this.unlock();
    } else {
      this.rampMaster(0, 0.3);
    }
  }

  toggle(): boolean {
    this.setEnabled(!this.enabledState);
    return this.enabledState;
  }

  private applyFallGain(): void {
    const ctx = this.context;
    const falls = this.layers.get("falls");
    if (!ctx || !falls || !this.started) return;
    const target = falls.base * (0.72 + 0.55 * this.fallProximity);
    try {
      falls.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.4);
    } catch {
      falls.gain.gain.value = target;
    }
  }

  update(time: number, _dt: number, camera?: { x: number; y: number; z: number }): void {
    if (!this.started || !this.context || this.disposed) return;
    if (time - this.updateClock < 0.3) return;
    this.updateClock = time;
    if (!camera) return;
    const dx = camera.x - -22.55;
    const dz = camera.z - 23.7;
    const dist = Math.hypot(dx, dz);
    const next = Math.min(1, Math.max(0, 1 - (dist - 20) / 48));
    if (Math.abs(next - this.fallProximity) > 0.02) {
      this.fallProximity = next;
      this.applyFallGain();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const layer of this.layers.values()) {
      try {
        layer.source.stop();
      } catch {
        // already stopped
      }
      try {
        layer.source.disconnect();
        layer.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.layers.clear();
    try {
      this.master?.disconnect();
    } catch {
      // ignore
    }
    const ctx = this.context;
    this.context = null;
    this.master = null;
    this.started = false;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}
