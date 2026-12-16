import { describe, expect, test } from "vitest";

import {
  buildRoomShareUrl,
  isRoom3dHref,
  isRoom3dSearch,
  isRoom3dValue,
  isRoomBookPath,
  parseRoomPage,
  withRoomView,
  withoutRoomView,
} from "./room-link";

describe("room link", () => {
  test("accepts view=3d case-insensitively", () => {
    expect(isRoom3dValue("3d")).toBe(true);
    expect(isRoom3dValue("3D")).toBe(true);
    expect(isRoom3dValue(" 3D ")).toBe(true);
    expect(isRoom3dValue("2d")).toBe(false);
    expect(isRoom3dSearch("?view=3D&x=1")).toBe(true);
    expect(isRoom3dSearch("?x=1")).toBe(false);
    expect(isRoom3dHref("/pages/article/articles/x?view=3d")).toBe(true);
    expect(isRoom3dHref("https://bad.example/?view=3d")).toBe(true);
  });

  test("parses 1-based page and builds canonical 3d links", () => {
    expect(parseRoomPage("?view=3d&page=3")).toBe(2);
    expect(parseRoomPage("?page=0")).toBeNull();
    expect(parseRoomPage("?page=abc")).toBeNull();
    expect(parseRoomPage("")).toBeNull();
    expect(withRoomView("/pages/article/articles/x", true, "https://gaubee.com")).toBe(
      "https://gaubee.com/pages/article/articles/x?view=3d",
    );
    expect(withRoomView("/pages/article/articles/x?view=3D&page=4", false)).toBe(
      "https://gaubee.com/pages/article/articles/x",
    );
    expect(withoutRoomView("/?view=3D")).toBe("https://gaubee.com/");
  });

  test("share url always includes view=3d and uses open book path", () => {
    expect(
      buildRoomShareUrl({
        origin: "https://gaubee.com",
        pathname: "/",
        openBookPath: "/articles/year/2026",
      }),
    ).toBe("https://gaubee.com/articles/year/2026?view=3d");
    expect(
      buildRoomShareUrl({
        origin: "https://gaubee.com",
        pathname: "/",
        openBookPath: "/events/month/2026-12",
        pageIndex: 2,
      }),
    ).toBe("https://gaubee.com/events/month/2026-12?view=3d&page=3");
    expect(
      buildRoomShareUrl({
        origin: "http://127.0.0.1:43217",
        pathname: "/pages/article/articles/0061.5g6g-apps",
      }),
    ).toBe("http://127.0.0.1:43217/pages/article/articles/0061.5g6g-apps?view=3d");
    expect(
      buildRoomShareUrl({
        origin: "https://gaubee.com",
        pathname: "/",
        openBookPath: "javascript:alert(1)",
      }),
    ).toBe("https://gaubee.com/?view=3d");
    expect(
      buildRoomShareUrl({
        origin: "https://gaubee.com",
        pathname: "/",
        openBookPath: "/events/month/2026-12",
        sharePath: "/pages/article/articles/0061.5g6g-apps",
      }),
    ).toBe("https://gaubee.com/pages/article/articles/0061.5g6g-apps?view=3d");
  });

  test("recognizes canonical room book paths", () => {
    expect(isRoomBookPath("/pages/article/articles/x")).toBe(true);
    expect(isRoomBookPath("/events/month/2026-12")).toBe(true);
    expect(isRoomBookPath("/articles/year/2026")).toBe(true);
    expect(isRoomBookPath("/events")).toBe(false);
  });
});
