/** 书籍六阶段运动机与并发输入安全。 */
import { describe, expect, test } from "vitest";

import {
  advanceBookMotion,
  bookCoverReveal,
  bookPhaseProgress,
  closeBookMotion,
  DEFAULT_BOOK_MOTION_DURATIONS,
  isBookMoving,
  SHELF_MOTION,
  takeBook,
  type BookMotionState,
} from "./book-motion";

const durations = { taking: 100, opening: 80, closing: 60, returning: 90 };

function advance(state: BookMotionState, ms: number): BookMotionState {
  return advanceBookMotion(state, ms, durations).state;
}

function runUntil(state: BookMotionState, phase: string, maxSteps = 40): BookMotionState {
  let current = state;
  for (let step = 0; step < maxSteps; step += 1) {
    if (current.phase === phase) return current;
    current = advance(current, 1_000);
  }
  return current;
}

describe("book motion phases", () => {
  test("完整路径 shelf → taking → opening → reading → closing → returning → shelf", () => {
    let state = takeBook(SHELF_MOTION, "/article");
    expect(state.phase).toBe("taking");
    expect(state.bookId).toBe("/article");
    expect(isBookMoving(state.phase)).toBe(true);

    state = advance(state, durations.taking);
    expect(state.phase).toBe("opening");

    state = advance(state, durations.opening);
    expect(state.phase).toBe("reading");
    expect(isBookMoving(state.phase)).toBe(false);

    state = closeBookMotion(state);
    expect(state.phase).toBe("closing");
    state = advance(state, durations.closing);
    expect(state.phase).toBe("returning");
    state = advance(state, durations.returning);
    expect(state.phase).toBe("shelf");
    expect(state.bookId).toBeNull();
    expect(state.closeQueued).toBe(false);
  });

  test("Escape / 关闭在 taking 时排队，取书完成后直接归架，不闪开封面", () => {
    let state = takeBook(SHELF_MOTION, "/article");
    state = closeBookMotion(state);
    expect(state.phase).toBe("taking");
    expect(state.closeQueued).toBe(true);
    // 重复关闭保持幂等
    expect(closeBookMotion(state)).toBe(state);
    state = advance(state, durations.taking);
    expect(state.phase).toBe("returning");
    state = advance(state, durations.returning);
    expect(state.phase).toBe("shelf");
  });

  test("opening 时关闭排队，封面全开后再反向合上", () => {
    let state = advance(takeBook(SHELF_MOTION, "/article"), durations.taking);
    expect(state.phase).toBe("opening");
    state = closeBookMotion(state);
    expect(state.closeQueued).toBe(true);
    expect(bookCoverReveal(state, durations)).toBe(0);
    state = advance(state, durations.opening);
    expect(state.phase).toBe("closing");
    expect(bookCoverReveal(state, durations)).toBe(1);
    state = advance(state, durations.closing);
    expect(state.phase).toBe("returning");
  });

  test("reading 中重复 close 不会叠动画；closing/returning 中 close 是 no-op", () => {
    let state = runUntil(takeBook(SHELF_MOTION, "/a"), "reading");
    state = closeBookMotion(state);
    expect(state.phase).toBe("closing");
    expect(closeBookMotion(state)).toBe(state);
    state = advance(state, durations.closing);
    expect(state.phase).toBe("returning");
    expect(closeBookMotion(state)).toBe(state);
  });

  test("移动中取另一本书被拒绝；同一本书幂等", () => {
    const taking = takeBook(SHELF_MOTION, "/a");
    expect(takeBook(taking, "/b")).toBe(taking);
    expect(takeBook(taking, "/a")).toBe(taking);
    const reading = runUntil(taking, "reading");
    expect(takeBook(reading, "/b")).toBe(reading);
    expect(takeBook(reading, "/a")).toBe(reading);
  });

  test("超大 delta 每 tick 只推进一个阶段，不会跳过开封面", () => {
    let state = takeBook(SHELF_MOTION, "/a");
    state = advance(state, 10_000);
    expect(state.phase).toBe("opening");
    state = advance(state, 10_000);
    expect(state.phase).toBe("reading");
  });

  test("进度与封面开合角度单调且范围 0..1", () => {
    let state = takeBook(SHELF_MOTION, "/a");
    let last = 0;
    for (let index = 0; index < 10; index += 1) {
      state = advance(state, 10);
      const progress = bookPhaseProgress(state, durations);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(1);
      if (state.phase === "taking") {
        expect(progress).toBeGreaterThanOrEqual(last);
        last = progress;
      }
    }
    const opening = advance(takeBook(SHELF_MOTION, "/a"), durations.taking);
    expect(bookCoverReveal(opening, durations)).toBe(0);
    const opened = advance(opening, durations.opening);
    expect(bookCoverReveal(opened, durations)).toBe(1);
  });

  test("零时长阶段立即完成，仍保持单阶段推进", () => {
    const fast = { taking: 0, opening: 0, closing: 0, returning: 0 };
    let state = takeBook(SHELF_MOTION, "/a");
    state = advanceBookMotion(state, 1, fast).state;
    expect(state.phase).toBe("opening");
    state = advanceBookMotion(state, 1, fast).state;
    expect(state.phase).toBe("reading");
  });

  test("默认时长均为正数，避免动画瞬移", () => {
    for (const value of Object.values(DEFAULT_BOOK_MOTION_DURATIONS)) {
      expect(value).toBeGreaterThan(0);
    }
  });
});
