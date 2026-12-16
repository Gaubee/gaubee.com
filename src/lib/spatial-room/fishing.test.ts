import { describe, expect, test } from "vitest";

import {
  advanceFishing,
  cancelFishing,
  createFishingState,
  FISHING_DURATIONS,
  rollFish,
  startFishing,
  strikeFishing,
} from "./fishing";

function rngSequence(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length] ?? 0.5;
}

describe("fishing simulation", () => {
  test("cast → splash → bite → reel → catch", () => {
    const rng = rngSequence([0.5, 0.4, 0.7]);
    let state = startFishing(createFishingState()).state;
    expect(state.phase).toBe("casting");
    let result = advanceFishing(state, FISHING_DURATIONS.casting + 1, rng);
    state = result.state;
    expect(state.phase).toBe("waiting");
    expect(result.events.map((event) => event.type)).toContain("splash");
    result = advanceFishing(state, state.waitDuration + 1, rng);
    state = result.state;
    expect(state.phase).toBe("bite");
    expect(result.events[0]?.type).toBe("bite");
    result = strikeFishing(state, rng);
    state = result.state;
    expect(state.phase).toBe("reeling");
    expect(state.pendingCatch).not.toBeNull();
    result = advanceFishing(state, FISHING_DURATIONS.reeling + 1, rng);
    state = result.state;
    expect(state.phase).toBe("caught");
    expect(state.catches).toBe(1);
    expect(state.lastCatch).not.toBeNull();
    expect(result.events[0]?.type).toBe("caught");
    result = advanceFishing(state, FISHING_DURATIONS.caught + 1, rng);
    expect(result.state.phase).toBe("waiting");
    expect(result.events.map((event) => event.type)).toContain("cast");
  });

  test("missing the bite window escapes and recasts", () => {
    const rng = rngSequence([0.2, 0.8]);
    let state = advanceFishing(
      startFishing(createFishingState()).state,
      FISHING_DURATIONS.casting + 1,
      rng,
    ).state;
    state = advanceFishing(state, state.waitDuration + 1, rng).state;
    expect(state.phase).toBe("bite");
    const missed = advanceFishing(state, FISHING_DURATIONS.bite + 1, rng);
    expect(missed.state.phase).toBe("escaped");
    expect(missed.events[0]?.type).toBe("escaped");
    const next = advanceFishing(missed.state, FISHING_DURATIONS.escaped + 1, rng);
    expect(next.state.phase).toBe("waiting");
    expect(next.events.map((event) => event.type)).toContain("cast");
  });

  test("early strike only adds a small wait penalty and cancel reels in", () => {
    const rng = rngSequence([0.5, 0.5]);
    let state = advanceFishing(
      startFishing(createFishingState()).state,
      FISHING_DURATIONS.casting + 1,
      rng,
    ).state;
    const early = strikeFishing(state, rng);
    expect(early.state.phase).toBe("waiting");
    expect(early.events[0]?.type).toBe("early");
    expect(early.state.penalty).toBeGreaterThan(0);
    const canceled = cancelFishing(state);
    expect(canceled.state.phase).toBe("idle");
    expect(canceled.events[0]?.type).toBe("cancel");
    expect(cancelFishing(canceled.state).events).toEqual([]);
  });

  test("rollFish yields valid species and deterministic sizes", () => {
    const fish = rollFish(rngSequence([0.99, 0.5]));
    expect(fish.sizeCm).toBeGreaterThanOrEqual(fish.species.minCm);
    expect(fish.sizeCm).toBeLessThanOrEqual(fish.species.maxCm);
    expect(fish.weightKg).toBeGreaterThan(0);
    expect(rollFish(rngSequence([0.99, 0.5]))).toEqual(fish);
  });
});
