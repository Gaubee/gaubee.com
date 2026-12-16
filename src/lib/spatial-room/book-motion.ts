/**
 * Single-phase book motion state machine (2026-12).
 *
 * One shelf slot, one book, one timeline. The engine never runs two book animations at once:
 *
 *   shelf ──take──▶ taking ──▶ opening ──▶ reading ──close──▶ closing ──▶ returning ──▶ shelf
 *
 * Inputs can arrive while an animation is running (repeat taps, Escape during the pull-out,
 * HUD close immediately after open). This module makes them safe and deterministic:
 * - repeated takes of the same book are idempotent,
 * - takes of another book while anything is moving are rejected,
 * - a close during `taking` is queued and skips the open animation on arrival (returns directly),
 * - a close during `opening` is queued and reverses as soon as the cover is open,
 * - a close during `reading` starts `closing` immediately,
 * - closes during `closing`/`returning` are no-ops.
 */
export const BOOK_PHASES = [
  "shelf",
  "taking",
  "opening",
  "reading",
  "closing",
  "returning",
] as const;

export type BookPhase = (typeof BOOK_PHASES)[number];

export interface BookMotionState {
  phase: BookPhase;
  /** Book being pulled/read/returned; `null` only while shelved. */
  bookId: string | null;
  /** Milliseconds spent in the current phase. */
  elapsed: number;
  /** A close was requested while the book was still being taken/opened. */
  closeQueued: boolean;
}

export interface BookMotionDurations {
  taking: number;
  opening: number;
  closing: number;
  returning: number;
}

export const DEFAULT_BOOK_MOTION_DURATIONS: BookMotionDurations = {
  taking: 760,
  opening: 620,
  closing: 540,
  returning: 700,
};

export const SHELF_MOTION: BookMotionState = Object.freeze({
  phase: "shelf",
  bookId: null,
  elapsed: 0,
  closeQueued: false,
});

export function isBookMoving(phase: BookPhase): boolean {
  return phase !== "shelf" && phase !== "reading";
}

export function isBookOffShelf(phase: BookPhase): boolean {
  return phase !== "shelf";
}

/** Requests a take. Returns the same object when the request is a no-op/rejected. */
export function takeBook(state: BookMotionState, id: string): BookMotionState {
  const bookId = id.trim();
  if (!bookId) return state;
  if (state.phase !== "shelf") {
    // Idempotent for the same book while it is being taken/opened/read; a different book is
    // rejected so two volumes can never share one motion timeline.
    return state;
  }
  return { phase: "taking", bookId, elapsed: 0, closeQueued: false };
}

/** Requests a close. Reading closes immediately; taking/opening queues the close. */
export function closeBookMotion(state: BookMotionState): BookMotionState {
  switch (state.phase) {
    case "shelf":
    case "closing":
    case "returning":
      return state;
    case "reading":
      return { ...state, phase: "closing", elapsed: 0, closeQueued: false };
    case "taking":
    case "opening":
      if (state.closeQueued) return state;
      return { ...state, closeQueued: true };
    default:
      return state;
  }
}

export interface BookMotionAdvance {
  state: BookMotionState;
  /** True when the phase changed during this step. */
  changed: boolean;
  /** True when the book returned to its shelf slot during this step. */
  settled: boolean;
}

function durationOf(phase: BookPhase, durations: BookMotionDurations): number {
  switch (phase) {
    case "taking":
      return Math.max(0, durations.taking);
    case "opening":
      return Math.max(0, durations.opening);
    case "closing":
      return Math.max(0, durations.closing);
    case "returning":
      return Math.max(0, durations.returning);
    default:
      return 0;
  }
}

/**
 * Advances the timeline by `deltaMs`.
 *
 * The machine only ever switches once per call, even when the delta is larger than several
 * durations, so a stalled tab cannot skip an opening and land in reading with a closed cover.
 * The next tick continues from the new phase with the remaining time.
 */
export function advanceBookMotion(
  state: BookMotionState,
  deltaMs: number,
  durations: BookMotionDurations = DEFAULT_BOOK_MOTION_DURATIONS,
): BookMotionAdvance {
  const delta = Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 0);
  if (state.phase === "shelf" || state.phase === "reading") {
    return { state, changed: false, settled: false };
  }

  const elapsed = state.elapsed + delta;
  const duration = durationOf(state.phase, durations);
  if (elapsed < duration) {
    return { state: { ...state, elapsed }, changed: false, settled: false };
  }

  switch (state.phase) {
    case "taking":
      if (state.closeQueued) {
        return {
          state: { phase: "returning", bookId: state.bookId, elapsed: 0, closeQueued: false },
          changed: true,
          settled: false,
        };
      }
      return {
        state: { phase: "opening", bookId: state.bookId, elapsed: 0, closeQueued: false },
        changed: true,
        settled: false,
      };
    case "opening":
      if (state.closeQueued) {
        return {
          state: { phase: "closing", bookId: state.bookId, elapsed: 0, closeQueued: false },
          changed: true,
          settled: false,
        };
      }
      return {
        state: { phase: "reading", bookId: state.bookId, elapsed: 0, closeQueued: false },
        changed: true,
        settled: false,
      };
    case "closing":
      return {
        state: { phase: "returning", bookId: state.bookId, elapsed: 0, closeQueued: false },
        changed: true,
        settled: false,
      };
    case "returning":
      return {
        state: { phase: "shelf", bookId: null, elapsed: 0, closeQueued: false },
        changed: true,
        settled: true,
      };
    default:
      return { state, changed: false, settled: false };
  }
}

/** Eased 0..1 progress inside a transient phase. Reading is always 1, shelf always 0. */
export function bookPhaseProgress(
  state: BookMotionState,
  durations: BookMotionDurations = DEFAULT_BOOK_MOTION_DURATIONS,
): number {
  if (state.phase === "reading") return 1;
  if (state.phase === "shelf") return 0;
  const duration = durationOf(state.phase, durations);
  if (duration <= 0) return 1;
  const raw = Math.min(1, Math.max(0, state.elapsed / duration));
  return raw * raw * (3 - 2 * raw);
}

/** Cover pivot angle (0 closed, 1 fully open) for the current phase. */
export function bookCoverReveal(
  state: BookMotionState,
  durations: BookMotionDurations = DEFAULT_BOOK_MOTION_DURATIONS,
): number {
  switch (state.phase) {
    case "shelf":
    case "taking":
      return 0;
    case "opening":
      return bookPhaseProgress(state, durations);
    case "reading":
    case "closing":
      return state.phase === "closing" ? 1 - bookPhaseProgress(state, durations) : 1;
    case "returning":
      return 0;
    default:
      return 0;
  }
}
