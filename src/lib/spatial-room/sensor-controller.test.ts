import { describe, expect, test } from "vitest";

import { SensorController, type SensorTarget } from "./sensor-controller";

class FakeOrientationEvent extends Event {
  constructor(
    readonly alpha: number,
    readonly beta: number,
    readonly gamma: number,
  ) {
    super("deviceorientation");
  }
}

function fakeWindow(permission: "granted" | "denied" | "reject" | "unsupported" = "granted") {
  const target = new EventTarget();
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const deviceOrientation = {
    requestPermission: async () => {
      if (permission === "reject") throw new Error("denied");
      return permission === "denied" ? "denied" : "granted";
    },
  };
  const win = Object.assign(target, {
    DeviceOrientationEvent: permission === "unsupported" ? undefined : deviceOrientation,
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type === "deviceorientation") listeners.add(listener);
      add(type, listener);
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type === "deviceorientation") listeners.delete(listener);
      remove(type, listener);
    },
  }) as unknown as Window;
  return {
    win,
    emit(alpha: number, beta: number, gamma: number) {
      const event = new FakeOrientationEvent(alpha, beta, gamma);
      target.dispatchEvent(event);
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

describe("SensorController", () => {
  test("requires explicit permission, calibrates relative orientation and limits filtered motion", async () => {
    const source = fakeWindow();
    const targets: SensorTarget[] = [];
    const controller = new SensorController(source.win, {
      onTarget: (target) => targets.push(target),
    });
    expect(controller.state).toBe("off");
    expect(await controller.requestPermission()).toBe("active");
    expect(source.listenerCount).toBe(1);
    source.emit(355, 10, 0);
    source.emit(45, 80, 0);
    expect(targets.at(-1)?.yaw).toBeGreaterThan(0);
    expect(targets.at(-1)?.yaw).toBeLessThanOrEqual(0.42);
    expect(targets.at(-1)?.pitch).toBeLessThanOrEqual(0.3);
    controller.calibrate();
    expect(targets.at(-1)).toEqual({ yaw: 0, pitch: 0 });
    controller.destroy();
    expect(source.listenerCount).toBe(0);
  });

  test("hidden pages detach orientation input and recalibrate when visible", async () => {
    const source = fakeWindow();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    Object.assign(source.win, { document: doc });
    const targets: SensorTarget[] = [];
    const controller = new SensorController(source.win, {
      onTarget: (target) => targets.push(target),
    });
    await controller.requestPermission();
    expect(source.listenerCount).toBe(1);
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(source.listenerCount).toBe(0);
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(source.listenerCount).toBe(1);
    source.emit(90, 60, 0);
    expect(targets.at(-1)).toEqual({ yaw: 0, pitch: 0 });
    controller.stop();
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(source.listenerCount).toBe(0);
    controller.destroy();
  });

  test("landscape uses screen-relative tilt, ignores tiny jitter and resets on rotation", async () => {
    const source = fakeWindow();
    const orientation = Object.assign(new EventTarget(), { angle: 90 });
    Object.assign(source.win, { screen: { orientation } });
    const targets: SensorTarget[] = [];
    const controller = new SensorController(source.win, {
      onTarget: (target) => targets.push(target),
      smoothing: 1,
    });
    await controller.requestPermission();
    source.emit(0, 0, 0);
    source.emit(0, 0.1, 0.1);
    expect(targets.at(-1)).toEqual({ yaw: 0, pitch: 0 });
    source.emit(0, 0, 15);
    expect(Math.abs(targets.at(-1)?.pitch ?? 0)).toBeGreaterThan(0.1);
    orientation.angle = 0;
    orientation.dispatchEvent(new Event("change"));
    source.emit(120, 45, 0);
    expect(targets.at(-1)).toEqual({ yaw: 0, pitch: 0 });
    controller.destroy();
  });

  test("permission settling after destruction cannot attach listeners", async () => {
    const source = fakeWindow();
    let grant!: (value: "granted") => void;
    Object.assign(source.win, {
      DeviceOrientationEvent: {
        requestPermission: () =>
          new Promise<"granted">((resolve) => {
            grant = resolve;
          }),
      },
    });
    const controller = new SensorController(source.win, { onTarget: () => {} });
    const pending = controller.requestPermission();
    controller.destroy();
    grant("granted");
    expect(await pending).toBe("off");
    expect(source.listenerCount).toBe(0);
  });

  test("denial, rejected permission, and unsupported browsers remain graceful", async () => {
    for (const [permission, expected] of [
      ["denied", "denied"],
      ["reject", "denied"],
      ["unsupported", "unsupported"],
    ] as const) {
      const controller = new SensorController(fakeWindow(permission).win, { onTarget: () => {} });
      expect(await controller.requestPermission()).toBe(expected);
      controller.destroy();
    }
  });
});
