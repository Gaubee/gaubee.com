/**
 * 休闲钓鱼模拟状态机（2026-12-16）：抛竿 → 等待 → 咬钩 → 收线 → 收获/逃脱 → 再等待。
 * 纯逻辑，可注入随机数；与书册阅读阶段独立，支持一边钓鱼一边看书。
 */

export type FishingPhase =
  | "idle"
  | "casting"
  | "waiting"
  | "bite"
  | "reeling"
  | "caught"
  | "escaped";

export interface FishSpecies {
  id: string;
  name: string;
  minCm: number;
  maxCm: number;
  /** Relative chance weight. */
  weight: number;
  accent: string;
}

export const FISH_SPECIES: readonly FishSpecies[] = [
  { id: "bluefin-trevally", name: "蓝鳍鲹", minCm: 28, maxCm: 62, weight: 30, accent: "#4f8fb5" },
  { id: "rainbow-runner", name: "彩虹鲹", minCm: 22, maxCm: 48, weight: 26, accent: "#d8a54a" },
  { id: "needlefish", name: "鹤鱵", minCm: 32, maxCm: 78, weight: 18, accent: "#7fb0b6" },
  { id: "yellowfin", name: "黄鳍金枪鱼", minCm: 55, maxCm: 128, weight: 9, accent: "#c9923b" },
  { id: "parrotfish", name: "鹦嘴鱼", minCm: 24, maxCm: 52, weight: 12, accent: "#3d9a85" },
  { id: "amberjack", name: "红甘鲹", minCm: 40, maxCm: 96, weight: 5, accent: "#b56545" },
];

export interface FishingCatch {
  species: FishSpecies;
  sizeCm: number;
  weightKg: number;
}

export type FishingEventType =
  | "cast"
  | "splash"
  | "bite"
  | "caught"
  | "escaped"
  | "early"
  | "reel"
  | "cancel";

export interface FishingEvent {
  type: FishingEventType;
  catch?: FishingCatch;
}

export interface FishingSimState {
  phase: FishingPhase;
  /** Milliseconds in current phase. */
  elapsed: number;
  /** Planned wait duration in ms for the current cast. */
  waitDuration: number;
  /** Duration of the current bite window in ms. */
  biteDuration: number;
  /** Current cast id; increments on each cast. */
  castCount: number;
  catches: number;
  lastCatch: FishingCatch | null;
  /** Bite result pending during reeling. */
  pendingCatch: FishingCatch | null;
  /** Extra wait penalty after an early strike (ms). */
  penalty: number;
}

export const FISHING_DURATIONS = {
  casting: 760,
  bite: 3600,
  reeling: 1050,
  caught: 1650,
  escaped: 1250,
  waitMin: 3600,
  waitMax: 7200,
  retryMin: 2600,
  retryMax: 4600,
} as const;

export function createFishingState(): FishingSimState {
  return {
    phase: "idle",
    elapsed: 0,
    waitDuration: 0,
    biteDuration: FISHING_DURATIONS.bite,
    castCount: 0,
    catches: 0,
    lastCatch: null,
    pendingCatch: null,
    penalty: 0,
  };
}

export function fishingActive(state: FishingSimState): boolean {
  return state.phase !== "idle";
}

function randomWait(rng: () => number, retry = false): number {
  const min = retry ? FISHING_DURATIONS.retryMin : FISHING_DURATIONS.waitMin;
  const max = retry ? FISHING_DURATIONS.retryMax : FISHING_DURATIONS.waitMax;
  const value = Math.min(1, Math.max(0, rng()));
  return Math.round(min + (max - min) * value);
}

export function rollFish(rng: () => number): FishingCatch {
  const total = FISH_SPECIES.reduce((sum, species) => sum + species.weight, 0);
  let roll = Math.min(0.9999, Math.max(0, rng())) * total;
  let species = FISH_SPECIES[0]!;
  for (const candidate of FISH_SPECIES) {
    roll -= candidate.weight;
    if (roll <= 0) {
      species = candidate;
      break;
    }
  }
  const sizeRoll = Math.min(1, Math.max(0, rng()));
  const sizeCm = Math.round(species.minCm + (species.maxCm - species.minCm) * sizeRoll);
  // Simple length–weight approximation (≈ condition factor 1.1e-5 kg/cm³).
  const weightKg = Number((Math.pow(sizeCm, 3) * 0.000011).toFixed(2));
  return { species, sizeCm, weightKg: Math.max(0.3, weightKg) };
}

export interface FishingAdvance {
  state: FishingSimState;
  events: FishingEvent[];
}

export function startFishing(state: FishingSimState): FishingAdvance {
  if (state.phase !== "idle") return { state, events: [] };
  return {
    state: {
      ...state,
      phase: "casting",
      elapsed: 0,
      castCount: state.castCount + 1,
      pendingCatch: null,
      penalty: 0,
    },
    events: [{ type: "cast" }],
  };
}

/** Advances the simulation; events are emitted for scene/audio/HUD. */
export function advanceFishing(
  state: FishingSimState,
  deltaMs: number,
  rng: () => number = Math.random,
): FishingAdvance {
  const delta = Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 0);
  if (state.phase === "idle") return { state, events: [] };
  let next: FishingSimState = { ...state, elapsed: state.elapsed + delta };
  const events: FishingEvent[] = [];
  switch (state.phase) {
    case "casting":
      if (next.elapsed >= FISHING_DURATIONS.casting) {
        const remaining = next.elapsed - FISHING_DURATIONS.casting;
        next = {
          ...next,
          phase: "waiting",
          elapsed: remaining,
          waitDuration: randomWait(rng) + state.penalty,
          penalty: 0,
        };
        events.push({ type: "splash" });
      }
      break;
    case "waiting":
      if (next.elapsed >= next.waitDuration) {
        const remaining = next.elapsed - next.waitDuration;
        next = { ...next, phase: "bite", elapsed: remaining, biteDuration: FISHING_DURATIONS.bite };
        events.push({ type: "bite" });
      }
      break;
    case "bite":
      if (next.elapsed >= state.biteDuration) {
        const remaining = next.elapsed - state.biteDuration;
        next = {
          ...next,
          phase: "escaped",
          elapsed: remaining,
          waitDuration: randomWait(rng, true),
        };
        events.push({ type: "escaped" });
      }
      break;
    case "reeling":
      if (next.elapsed >= FISHING_DURATIONS.reeling) {
        const remaining = next.elapsed - FISHING_DURATIONS.reeling;
        const caught = state.pendingCatch ?? rollFish(rng);
        next = {
          ...next,
          phase: "caught",
          elapsed: remaining,
          catches: state.catches + 1,
          lastCatch: caught,
          pendingCatch: null,
        };
        events.push({ type: "caught", catch: caught });
      }
      break;
    case "caught":
      if (next.elapsed >= FISHING_DURATIONS.caught) {
        const remaining = next.elapsed - FISHING_DURATIONS.caught;
        next = {
          ...next,
          phase: "waiting",
          elapsed: remaining,
          waitDuration: randomWait(rng, true),
          castCount: state.castCount + 1,
        };
        events.push({ type: "cast" }, { type: "splash" });
      }
      break;
    case "escaped":
      if (next.elapsed >= FISHING_DURATIONS.escaped) {
        const remaining = next.elapsed - FISHING_DURATIONS.escaped;
        next = {
          ...next,
          phase: "waiting",
          elapsed: remaining,
          waitDuration: randomWait(rng, true),
          castCount: state.castCount + 1,
        };
        events.push({ type: "cast" }, { type: "splash" });
      }
      break;
    default:
      break;
  }
  return { state: next, events };
}

/** Lift the rod. During a bite it hooks the fish; too early it just startles the water. */
export function strikeFishing(
  state: FishingSimState,
  rng: () => number = Math.random,
): FishingAdvance {
  if (state.phase === "bite") {
    return {
      state: {
        ...state,
        phase: "reeling",
        elapsed: 0,
        pendingCatch: rollFish(rng),
      },
      events: [{ type: "reel" }],
    };
  }
  if (state.phase === "waiting") {
    return {
      state: { ...state, penalty: Math.min(4000, state.penalty + 900) },
      events: [{ type: "early" }],
    };
  }
  return { state, events: [] };
}

export function cancelFishing(state: FishingSimState): FishingAdvance {
  if (state.phase === "idle") return { state, events: [] };
  return {
    state: {
      ...state,
      phase: "idle",
      elapsed: 0,
      pendingCatch: null,
      penalty: 0,
    },
    events: [{ type: "cancel" }],
  };
}
