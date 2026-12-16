import { describe, expect, test } from "vitest";

import {
  CHIME_PARTIAL_RATIOS,
  chimeFrequenciesForLengths,
  midiToFrequency,
} from "./wind-chime-audio";

describe("wind chime tuning", () => {
  test("longer tubes get lower notes from the pentatonic scale", () => {
    const lengths = [0.22, 0.46, 0.36];
    const frequencies = chimeFrequenciesForLengths(lengths);
    expect(frequencies[1]).toBeLessThan(frequencies[2]!);
    expect(frequencies[2]).toBeLessThan(frequencies[0]!);
    expect(frequencies[1]).toBeCloseTo(midiToFrequency(72), 5);
    expect(frequencies[0]).toBeCloseTo(midiToFrequency(76), 5);
  });

  test("metal bar partials are inharmonic and ascending", () => {
    expect(CHIME_PARTIAL_RATIOS[0]).toBe(1);
    expect(CHIME_PARTIAL_RATIOS).toEqual([...CHIME_PARTIAL_RATIOS].sort((a, b) => a - b));
    expect(CHIME_PARTIAL_RATIOS.length).toBeGreaterThanOrEqual(4);
  });
});
