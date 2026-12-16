import { describe, expect, test } from "vitest";

import { WindChimeSim } from "./wind-chime-physics";

describe("wind chime physics", () => {
  test("still air without nudges stays silent and stable", () => {
    const sim = new WindChimeSim({ windBase: 0, windGust: 0, damping: 1 });
    let events = 0;
    for (let index = 0; index < 120; index += 1) {
      events += sim.step(1 / 60).length;
    }
    expect(events).toBe(0);
    expect(Math.hypot(sim.state.clapper.x, sim.state.clapper.z)).toBeLessThan(0.001);
  });

  test("nudge drives the clapper into tubes and emits velocity events", () => {
    const sim = new WindChimeSim({ windBase: 0, windGust: 0 });
    sim.nudge(0.9, 0.15);
    const events = [];
    for (let index = 0; index < 180; index += 1) {
      events.push(...sim.step(1 / 60));
    }
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.velocity >= sim.hitThreshold)).toBe(true);
    expect(events.every((event) => event.tubeIndex >= 0 && event.tubeIndex < 7)).toBe(true);
    const keys = events.map((event) => `${event.tubeIndex}@${event.time.toFixed(3)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("wind gusts alone can ring the chime over time", () => {
    const sim = new WindChimeSim();
    let hits = 0;
    for (let index = 0; index < 60 * 20; index += 1) {
      hits += sim.step(1 / 60).length;
    }
    expect(hits).toBeGreaterThan(0);
  });

  test("deterministic for the same impulse sequence", () => {
    const run = () => {
      const sim = new WindChimeSim();
      sim.nudge(0.7, -0.2);
      const out = [];
      for (let index = 0; index < 240; index += 1) out.push(...sim.step(1 / 60));
      return out.map((event) => `${event.tubeIndex}:${event.velocity.toFixed(5)}`);
    };
    expect(run()).toEqual(run());
  });
});
