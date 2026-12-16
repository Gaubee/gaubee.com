/**
 * Physical page-turn state for the seaside study (2026-12-15).
 *
 * The open book keeps a real spread cursor. A forward turn lifts the current right leaf and
 * flips it onto the left; a backward turn does the reverse. Portrait keeps the same physical
 * spread but only shows one page at a time: the first `next` moves camera focus from the left
 * page to the right page, the second flips the leaf. Every input is idempotent and rapid
 * input, closing, resize and DPR rebuilds converge to a committed cursor.
 *
 * Pure state machine; the engine owns meshes and textures, this module owns page order.
 */

export type PageFocus = "left" | "right";
export type PageTurnDirection = 1 | -1;
export type PageTurnPhase = "idle" | "focus" | "turning";

export interface PageTurnState {
  phase: PageTurnPhase;
  /** Start page of the physical spread (0-based). Always page 0 or an even neighbour. */
  cursor: number;
  /** Portrait focal page; landscape keeps `left` for deterministic data. */
  focus: PageFocus;
  /** Eased/un-eased progress inside `focus`/`turning`. */
  progress: number;
  direction: PageTurnDirection;
  fromCursor: number;
  toCursor: number;
  fromFocus: PageFocus;
  toFocus: PageFocus;
  /** One additional step requested during an animation. */
  queued: PageTurnDirection | 0;
  /** 1 in portrait, 2 in landscape. */
  perView: 1 | 2;
  pageCount: number;
}

export interface PageTurnDurations {
  turn: number;
  focus: number;
}

export const DEFAULT_PAGE_TURN_DURATIONS: PageTurnDurations = {
  turn: 520,
  focus: 280,
};

export interface PageTurnAdvance {
  state: PageTurnState;
  /** Phase/cursor/focus changed during this step. */
  changed: boolean;
  /** A leaf flip or focus move completed during this step. */
  completed: boolean;
  /** A queued leaf flip started during this step. */
  started: boolean;
}

export interface PageTurnOptions {
  pageCount: number;
  perView: 1 | 2;
}

export interface PageTurnWindow {
  /** Static page under the left half. */
  left: number | null;
  /** Static page under the right half. */
  right: number | null;
  /** Page printed on the moving leaf's front face. */
  leafFront: number | null;
  /** Page printed on the moving leaf's back face. */
  leafBack: number | null;
  /** Page that will be on the left after the turn commits. */
  targetLeft: number | null;
  /** Page that will be on the right after the turn commits. */
  targetRight: number | null;
  focus: PageFocus;
}

const EPSILON = 1e-6;

export function spreadStartOf(index: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  const clamped = Math.min(Math.max(0, Math.floor(index)), pageCount - 1);
  return clamped - (clamped % 2);
}

export function createPageTurnState(
  index = 0,
  focus: PageFocus = "left",
  pageCount = 0,
  perView: 1 | 2 = 2,
): PageTurnState {
  const cursor = spreadStartOf(index, pageCount);
  const normalizedFocus: PageFocus =
    perView === 1 && focus === "right" && cursor + 1 < pageCount ? "right" : "left";
  return {
    phase: "idle",
    cursor,
    focus: normalizedFocus,
    progress: 1,
    direction: 1,
    fromCursor: cursor,
    toCursor: cursor,
    fromFocus: normalizedFocus,
    toFocus: normalizedFocus,
    queued: 0,
    perView,
    pageCount: Math.max(0, pageCount),
  };
}

function pageAt(state: PageTurnState, index: number): number | null {
  return index >= 0 && index < state.pageCount ? index : null;
}

/** Page currently visible to the reader (portrait focus aware). */
export function visiblePageIndex(state: PageTurnState): number {
  if (state.phase === "turning") {
    return state.perView === 1
      ? state.toCursor + (state.toFocus === "right" ? 1 : 0)
      : state.toCursor;
  }
  if (state.perView === 1) {
    return state.cursor + (state.focus === "right" ? 1 : 0);
  }
  return state.cursor;
}

/** Pages painted on the two static halves and the moving leaf for the current state. */
export function pageTurnWindow(state: PageTurnState): PageTurnWindow {
  if (state.phase === "turning" && state.direction === 1) {
    return {
      left: pageAt(state, state.fromCursor),
      right: pageAt(state, state.fromCursor + 3),
      leafFront: pageAt(state, state.fromCursor + 1),
      leafBack: pageAt(state, state.fromCursor + 2),
      targetLeft: pageAt(state, state.toCursor),
      targetRight: pageAt(state, state.toCursor + 1),
      focus: state.toFocus,
    };
  }
  if (state.phase === "turning" && state.direction === -1) {
    return {
      left: pageAt(state, state.fromCursor - 2),
      right: pageAt(state, state.fromCursor + 1),
      // 物理正面（右面）是目标右页；物理背面（左面）是当前左页。
      leafFront: pageAt(state, state.fromCursor - 1),
      leafBack: pageAt(state, state.fromCursor),
      targetLeft: pageAt(state, state.toCursor),
      targetRight: pageAt(state, state.toCursor + 1),
      focus: state.toFocus,
    };
  }
  return {
    left: pageAt(state, state.cursor),
    right: pageAt(state, state.cursor + 1),
    leafFront: null,
    leafBack: null,
    targetLeft: pageAt(state, state.cursor),
    targetRight: pageAt(state, state.cursor + 1),
    focus: state.focus,
  };
}

function idleWith(state: PageTurnState, cursor: number, focus: PageFocus): PageTurnState {
  return {
    ...state,
    phase: "idle",
    cursor,
    focus,
    progress: 1,
    fromCursor: cursor,
    toCursor: cursor,
    fromFocus: focus,
    toFocus: focus,
    queued: 0,
  };
}

function canTurnForward(state: PageTurnState): boolean {
  return state.cursor + 2 < state.pageCount;
}

function canTurnBackward(state: PageTurnState): boolean {
  return state.cursor - 2 >= 0;
}

function startTurn(
  state: PageTurnState,
  direction: PageTurnDirection,
  cursor: number,
  focus: PageFocus,
): PageTurnState {
  return {
    ...state,
    phase: "turning",
    direction,
    progress: 0,
    cursor,
    focus,
    fromCursor: cursor,
    toCursor: cursor + direction * 2,
    fromFocus: focus,
    toFocus: focus,
    queued: 0,
  };
}

function startFocus(state: PageTurnState, direction: PageTurnDirection): PageTurnState {
  return {
    ...state,
    phase: "focus",
    direction,
    progress: 0,
    fromCursor: state.cursor,
    toCursor: state.cursor,
    fromFocus: "left",
    toFocus: "right",
    queued: 0,
  };
}

/**
 * Requests one readable step.
 *
 * Portrait: `left → right` focus first, then the physical leaf flip. Landscape: one spread
 * step. Requests while moving are either queued (same direction) or ignored, so a burst of
 * taps can never skip a leaf or leave the book half-turned.
 */
export function beginPageTurn(
  state: PageTurnState,
  direction: PageTurnDirection,
  options: PageTurnOptions,
): PageTurnState {
  const pageCount = Math.max(0, Math.floor(options.pageCount));
  const perView = options.perView;
  const base: PageTurnState = {
    ...state,
    perView,
    pageCount,
  };

  if (pageCount <= 0) return idleWith(base, 0, "left");

  if (base.phase !== "idle") {
    if (base.phase === "focus" && direction === 1 && base.queued === 0) {
      return { ...base, queued: direction };
    }
    if (
      base.phase === "turning" &&
      direction === base.direction &&
      base.queued === 0 &&
      (direction === 1 ? canTurnForwardAfter(base) : canTurnBackwardAfter(base))
    ) {
      return { ...base, queued: direction };
    }
    return state;
  }

  if (direction === 1) {
    if (perView === 1 && base.focus === "left" && base.cursor + 1 < pageCount) {
      return startFocus(base, 1);
    }
    if (!canTurnForward(base)) return state;
    return startTurn(base, 1, base.cursor, perView === 1 ? "left" : base.focus);
  }

  if (perView === 1 && base.focus === "right") {
    return startFocusBackward(base);
  }
  if (!canTurnBackward(base)) return state;
  return startTurn(base, -1, base.cursor, perView === 1 ? "right" : base.focus);
}

function startFocusBackward(state: PageTurnState): PageTurnState {
  return {
    ...state,
    phase: "focus",
    direction: -1,
    progress: 0,
    fromCursor: state.cursor,
    toCursor: state.cursor,
    fromFocus: "right",
    toFocus: "left",
    queued: 0,
  };
}

function canTurnForwardAfter(state: PageTurnState): boolean {
  if (state.perView === 1) return state.toCursor + 1 < state.pageCount;
  return state.toCursor + 2 < state.pageCount;
}

function canTurnBackwardAfter(state: PageTurnState): boolean {
  return state.toCursor - 2 >= 0;
}

/** Jumps to a logical page (0-based) and cancels any in-flight animation. */
export function seekPageTurn(
  state: PageTurnState,
  index: number,
  options: PageTurnOptions,
): PageTurnState {
  const pageCount = Math.max(0, Math.floor(options.pageCount));
  if (pageCount <= 0) return idleWith({ ...state, ...options }, 0, "left");
  const clamped = Math.min(Math.max(0, Math.floor(index)), pageCount - 1);
  const cursor = spreadStartOf(clamped, pageCount);
  const focus: PageFocus =
    options.perView === 1 && clamped % 2 === 1 && cursor + 1 < pageCount ? "right" : "left";
  return idleWith({ ...state, ...options }, cursor, focus);
}

/** Adopts a new page count / layout without losing the reader's visible page. */
export function syncPageTurnLayout(state: PageTurnState, options: PageTurnOptions): PageTurnState {
  const visible = visiblePageIndex(state);
  return seekPageTurn(state, visible, options);
}

/**
 * Advances the timeline. Only one phase transition is applied per call; leftover time is
 * intentionally dropped so a stalled tab cannot skip an entire leaf. A queued step starts on
 * the next call.
 */
export function advancePageTurn(
  state: PageTurnState,
  deltaMs: number,
  durations: PageTurnDurations = DEFAULT_PAGE_TURN_DURATIONS,
): PageTurnAdvance {
  if (state.phase === "idle") {
    return { state, changed: false, completed: false, started: false };
  }
  const delta = Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 0);
  const duration =
    state.phase === "turning" ? Math.max(0, durations.turn) : Math.max(0, durations.focus);
  const progress = state.progress + (duration <= EPSILON ? 1 : delta / duration);
  if (progress < 1 - EPSILON) {
    return { state: { ...state, progress }, changed: false, completed: false, started: false };
  }

  if (state.phase === "focus") {
    const focused = idleWith(state, state.cursor, state.toFocus);
    const queued = state.queued;
    if (queued !== 0) {
      const next = beginPageTurn(focused, queued, {
        pageCount: state.pageCount,
        perView: state.perView,
      });
      return { state: next, changed: true, completed: true, started: next.phase !== "idle" };
    }
    return { state: focused, changed: true, completed: true, started: false };
  }

  const committed = idleWith(state, state.toCursor, state.toFocus);
  if (state.queued !== 0) {
    const next = beginPageTurn(committed, state.queued, {
      pageCount: state.pageCount,
      perView: state.perView,
    });
    return { state: next, changed: true, completed: true, started: next.phase !== "idle" };
  }
  return { state: committed, changed: true, completed: true, started: false };
}

/**
 * Commits the in-flight turn immediately (close, resize or reduced-motion convergence).
 * Queued steps are dropped so closing never starts another leaf.
 */
export function finishPageTurn(state: PageTurnState): PageTurnState {
  if (state.phase === "focus") return idleWith(state, state.cursor, state.toFocus);
  if (state.phase === "turning") return idleWith(state, state.toCursor, state.toFocus);
  return state;
}

/** Starts a queued step from a freshly committed state (called by the engine after advance). */
export function takeQueuedPageTurn(state: PageTurnState, options: PageTurnOptions): PageTurnState {
  if (state.phase !== "idle" || state.queued === 0) return state;
  const direction = state.queued;
  const cleared = { ...state, queued: 0 as const };
  return beginPageTurn(cleared, direction, options);
}

/** Smoothstep progress for the leaf/focus animation. */
export function easedPageTurnProgress(state: PageTurnState): number {
  const raw = Math.min(1, Math.max(0, state.progress));
  return raw * raw * (3 - 2 * raw);
}
