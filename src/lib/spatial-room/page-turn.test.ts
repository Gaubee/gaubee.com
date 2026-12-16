/** 纸叶翻页状态：页序、竖屏焦点、反向与快速输入收敛。 */
import { describe, expect, test } from "vitest";

import {
  advancePageTurn,
  beginPageTurn,
  createPageTurnState,
  DEFAULT_PAGE_TURN_DURATIONS,
  finishPageTurn,
  pageTurnWindow,
  seekPageTurn,
  syncPageTurnLayout,
  visiblePageIndex,
} from "./page-turn";

function landscape(cursor = 0, pageCount = 8) {
  return createPageTurnState(cursor, "left", pageCount, 2);
}

function portrait(cursor = 0, pageCount = 8) {
  return createPageTurnState(cursor, "left", pageCount, 1);
}

describe("landscape spread", () => {
  test("前进纸叶正面是当前右页，背面是目标左页", () => {
    const turning = beginPageTurn(landscape(0), 1, { pageCount: 8, perView: 2 });
    expect(turning.phase).toBe("turning");
    const window = pageTurnWindow(turning);
    expect(window.left).toBe(0);
    expect(window.right).toBe(3);
    expect(window.leafFront).toBe(1);
    expect(window.leafBack).toBe(2);
    expect(window.targetLeft).toBe(2);
    expect(window.targetRight).toBe(3);
    const done = finishPageTurn(turning);
    expect(done.cursor).toBe(2);
    expect(pageTurnWindow(done)).toMatchObject({ left: 2, right: 3 });
    expect(visiblePageIndex(done)).toBe(2);
  });

  test("后退纸叶正面（右面）是目标右页，背面（左面）是当前左页", () => {
    const turning = beginPageTurn(landscape(2), -1, { pageCount: 8, perView: 2 });
    const window = pageTurnWindow(turning);
    expect(window.left).toBe(0);
    expect(window.right).toBe(3);
    expect(window.leafFront).toBe(1);
    expect(window.leafBack).toBe(2);
    expect(window.targetLeft).toBe(0);
    expect(window.targetRight).toBe(1);
    expect(finishPageTurn(turning).cursor).toBe(0);
  });

  test("到达末页不再启动新的翻页", () => {
    const last = landscape(6);
    expect(beginPageTurn(last, 1, { pageCount: 8, perView: 2 })).toBe(last);
    expect(pageTurnWindow(last).right).toBe(7);
  });
});

describe("portrait focus", () => {
  test("先左→右焦点切换，再翻纸叶", () => {
    let state = portrait(0);
    state = beginPageTurn(state, 1, { pageCount: 8, perView: 1 });
    expect(state.phase).toBe("focus");
    expect(pageTurnWindow(state).leafFront).toBeNull();
    state = finishPageTurn(state);
    expect(state.focus).toBe("right");
    expect(visiblePageIndex(state)).toBe(1);

    state = beginPageTurn(state, 1, { pageCount: 8, perView: 1 });
    expect(state.phase).toBe("turning");
    expect(state.toCursor).toBe(2);
    expect(state.toFocus).toBe("left");
    const window = pageTurnWindow(state);
    expect(window.leafFront).toBe(1);
    expect(window.leafBack).toBe(2);
    state = finishPageTurn(state);
    expect(state.cursor).toBe(2);
    expect(visiblePageIndex(state)).toBe(2);
  });

  test("后退先从右页回到左页，再反向翻叶", () => {
    let state = portrait(2);
    state.focus = "right";
    state = beginPageTurn(state, -1, { pageCount: 8, perView: 1 });
    expect(state.phase).toBe("focus");
    state = finishPageTurn(state);
    expect(state.focus).toBe("left");
    expect(visiblePageIndex(state)).toBe(2);

    state = beginPageTurn(state, -1, { pageCount: 8, perView: 1 });
    expect(state.phase).toBe("turning");
    expect(state.direction).toBe(-1);
    const window = pageTurnWindow(state);
    expect(window.leafFront).toBe(1);
    expect(window.leafBack).toBe(2);
    state = finishPageTurn(state);
    expect(state.focus).toBe("right");
    expect(visiblePageIndex(state)).toBe(1);
  });

  test("seek 到奇数页保持右焦点", () => {
    const state = seekPageTurn(portrait(0), 3, { pageCount: 8, perView: 1 });
    expect(state.cursor).toBe(2);
    expect(state.focus).toBe("right");
    expect(visiblePageIndex(state)).toBe(3);
  });
});

describe("收敛与快速输入", () => {
  test("快速连续两次 next 会排队并在第一次完成后继续", () => {
    let state = beginPageTurn(landscape(0), 1, { pageCount: 8, perView: 2 });
    state = beginPageTurn(state, 1, { pageCount: 8, perView: 2 });
    expect(state.queued).toBe(1);

    const first = advancePageTurn(state, DEFAULT_PAGE_TURN_DURATIONS.turn + 10);
    expect(first.completed).toBe(true);
    expect(first.state.phase).toBe("turning");
    expect(first.state.fromCursor).toBe(2);
    expect(first.state.toCursor).toBe(4);

    const second = advancePageTurn(first.state, DEFAULT_PAGE_TURN_DURATIONS.turn + 10);
    expect(second.state.phase).toBe("idle");
    expect(second.state.cursor).toBe(4);
  });

  test("close/resize 用 finish 提交目标页，不留下半翻状态", () => {
    const turning = beginPageTurn(landscape(2), 1, { pageCount: 8, perView: 2 });
    turning.progress = 0.4;
    const finished = finishPageTurn(turning);
    expect(finished.phase).toBe("idle");
    expect(finished.cursor).toBe(4);
    expect(finished.queued).toBe(0);
  });

  test("布局变化时保留当前可见页并重新收敛", () => {
    const state = seekPageTurn(portrait(0), 5, { pageCount: 8, perView: 1 });
    const synced = syncPageTurnLayout(state, { pageCount: 8, perView: 2 });
    expect(synced.perView).toBe(2);
    expect(synced.cursor).toBe(4);
  });

  test("页码收缩后游标被夹紧", () => {
    const state = createPageTurnState(6, "left", 8, 2);
    const synced = syncPageTurnLayout(state, { pageCount: 3, perView: 2 });
    expect(synced.cursor).toBe(2);
    expect(visiblePageIndex(synced)).toBe(2);
  });

  test("到达末页时排队请求不会启动越界翻页", () => {
    let state = beginPageTurn(landscape(2), 1, { pageCount: 6, perView: 2 });
    state = beginPageTurn(state, 1, { pageCount: 6, perView: 2 });
    expect(state.queued).toBe(0);
    const done = advancePageTurn(state, DEFAULT_PAGE_TURN_DURATIONS.turn + 10);
    expect(done.state.phase).toBe("idle");
    expect(done.state.cursor).toBe(4);
  });
});
