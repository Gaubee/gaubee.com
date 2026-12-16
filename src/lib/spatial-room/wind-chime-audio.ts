/**
 * 风铃合成音（2026-12-16）：无外部音频文件，Web Audio 惰性创建。
 * 金属棒非谐波部分音（1 / 2.756 / 5.404 / 8.933）+ 指数衰减，
 * 基频按管长映射五声音阶；碰撞速度决定响度，管位决定声像。
 */

export const CHIME_PARTIAL_RATIOS = [1, 2.756, 5.404, 8.933] as const;
export const CHIME_PARTIAL_GAINS = [1, 0.42, 0.2, 0.09] as const;

const PENTATONIC_MIDI = [72, 74, 76, 79, 81, 84, 86] as const;

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Longer tubes get lower pentatonic notes; deterministic per tube count. */
export function chimeFrequenciesForLengths(lengths: readonly number[]): number[] {
  const order = lengths
    .map((length, index) => ({ length, index }))
    .sort((a, b) => b.length - a.length);
  const result = new Array<number>(lengths.length).fill(440);
  order.forEach((entry, rank) => {
    const midi =
      PENTATONIC_MIDI[Math.min(PENTATONIC_MIDI.length - 1, rank % PENTATONIC_MIDI.length)] ?? 72;
    result[entry.index] = midiToFrequency(midi);
  });
  return result;
}

type AudioContextCtor = typeof AudioContext;

export class WindChimeAudio {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly frequencies: number[];
  private activeVoices = 0;
  private readonly maxVoices = 18;

  constructor(lengths: readonly number[]) {
    this.frequencies = chimeFrequenciesForLengths(lengths);
  }

  get unlocked(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  /** Must be called from a user gesture (pointerdown/keydown). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return;
    }
    const win =
      typeof window === "undefined"
        ? null
        : (window as unknown as {
            AudioContext?: AudioContextCtor;
            webkitAudioContext?: AudioContextCtor;
          });
    const Ctor = win?.AudioContext ?? win?.webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.enabled ? 0.16 : 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -18;
      limiter.knee.value = 12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(enabled ? 0.16 : 0, now, 0.03);
    }
  }

  /** Plays a synthesized metal-bar strike for one tube. */
  trigger(tubeIndex: number, velocity: number, pan = 0): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.enabled || ctx.state !== "running") return;
    if (velocity <= 0.02 || this.activeVoices >= this.maxVoices) return;
    const index = Math.max(0, Math.min(this.frequencies.length - 1, tubeIndex));
    const fundamental = this.frequencies[index] ?? 523.25;
    const strength = Math.min(1, Math.max(0.12, velocity / 0.85));
    const now = ctx.currentTime;
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.9 * strength, now + 0.003);
    const decay = 1.5 + Math.max(0, 0.9 - fundamental / 1500);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      bodyGain.connect(panner);
      panner.connect(master);
    } else {
      bodyGain.connect(master);
    }
    this.activeVoices += 1;
    let remaining = CHIME_PARTIAL_RATIOS.length;
    for (let partial = 0; partial < CHIME_PARTIAL_RATIOS.length; partial += 1) {
      const ratio = CHIME_PARTIAL_RATIOS[partial]!;
      const frequency = fundamental * ratio;
      if (frequency > 16000) {
        remaining -= 1;
        continue;
      }
      const oscillator = ctx.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const partialGain = ctx.createGain();
      const partialLevel = (CHIME_PARTIAL_GAINS[partial] ?? 0.1) * strength;
      partialGain.gain.setValueAtTime(Math.max(0.0001, partialLevel), now);
      const partialDecay = decay / (1 + partial * 0.85);
      partialGain.gain.exponentialRampToValueAtTime(0.0001, now + partialDecay);
      oscillator.connect(partialGain);
      partialGain.connect(bodyGain);
      oscillator.start(now);
      oscillator.stop(now + partialDecay + 0.04);
      oscillator.onended = () => {
        oscillator.disconnect();
        partialGain.disconnect();
        remaining -= 1;
        if (remaining <= 0) {
          bodyGain.disconnect();
          panner?.disconnect();
          this.activeVoices = Math.max(0, this.activeVoices - 1);
        }
      };
    }
  }

  dispose(): void {
    this.activeVoices = 0;
    this.master?.disconnect();
    this.master = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => {});
  }
}
