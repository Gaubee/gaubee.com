/**
 * 加载等待小游戏「潮汐拾贝」：渲染与物理在 Worker + OffscreenCanvas 中运行，
 * 主线程仅转发输入并回显分数；不支持 Worker/OffscreenCanvas 时自动回退主线程 Canvas 2D。
 * 这样 WebGPU 管线编译与资源解码不会卡住等待期间的小游戏。
 */
export interface LoadingGameHandle {
  destroy(): void;
  score(): number;
}

interface Drop {
  x: number;
  y: number;
  vy: number;
  sway: number;
  phase: number;
  rot: number;
  kind: 0 | 1 | 2;
  caught: boolean;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/** 在 Worker 或主线程通用执行的游戏循环主体（会被 toString 注入 Worker）。 */
function runGame(
  canvas: OffscreenCanvas | HTMLCanvasElement,
  onScore: (score: number) => void,
  size?: { w: number; dpr: number },
): { input(keys: string[], targetX: number, w?: number, dpr?: number): void; stop(): void } {
  const ctx = canvas.getContext("2d") as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;
  if (!ctx) return { input() {}, stop() {} };
  let alive = true;
  let raf = 0;
  let last = 0;
  let time = 0;
  let spawn = 0.3;
  let playerX = 0.5;
  let targetX = 0.5;
  let prevX = 0.5;
  let score = 0;
  let combo = 0;
  let comboFlash = 0;
  let shake = 0;
  const drops: Drop[] = [];
  const sparks: Spark[] = [];
  const keys = new Set<string>();
  const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
  function resize(): void {
    const el = canvas as { getBoundingClientRect?: () => { width: number } };
    const rect =
      typeof el.getBoundingClientRect === "function"
        ? el.getBoundingClientRect()
        : { width: size?.w || canvas.width };
    const dpr =
      size?.dpr ?? Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
    const w = Math.max(320, Math.round((rect.width || 480) * dpr));
    const h = Math.max(180, Math.round(w * (9 / 16)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  resize();
  function spawnDrop(): void {
    const r = Math.random();
    const kind: Drop["kind"] = r < 0.09 ? 1 : r < 0.34 ? 2 : 0;
    drops.push({
      x: 0.07 + Math.random() * 0.86,
      y: -0.08,
      vy: (kind === 1 ? 0.3 : 0.24) + Math.random() * 0.17 + Math.min(0.12, time * 0.002),
      sway: 0.02 + Math.random() * 0.05,
      phase: Math.random() * 6.28,
      rot: (Math.random() - 0.5) * 0.8,
      kind,
      caught: false,
    });
  }
  function burst(x: number, y: number, kind: number): void {
    const colors =
      kind === 2
        ? ["#2c2233", "#493552", "#6a3f55"]
        : kind === 1
          ? ["#ffe08a", "#ffd45e", "#fff4c2"]
          : ["#fff3dd", "#f6d7b8", "#ffd0ab"];
    for (let i = 0; i < 10; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = 0.1 + Math.random() * 0.32;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 0.1,
        life: 0.55 + Math.random() * 0.3,
        color: colors[i % colors.length]!,
      });
    }
  }
  function finishDrop(d: Drop): void {
    const basketY = 0.84;
    const within = d.y + 0.045 >= basketY && Math.abs(d.x - playerX) < 0.125;
    if (within && !d.caught) {
      d.caught = true;
      if (d.kind === 2) {
        combo = 0;
        score = Math.max(0, score - 1);
        shake = 0.28;
        burst(d.x, d.y, 2);
      } else {
        combo += 1;
        score += (d.kind === 1 ? 3 : 1) + (combo % 5 === 0 ? 2 : 0);
        comboFlash = 0.45;
        burst(d.x, d.y, d.kind);
      }
      onScore(score);
    }
  }
  function drawShell(x: number, y: number, r: number, rot: number, gold: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const base = gold ? "#ffd35c" : "#fff1dc";
    const edge = gold ? "#c8881f" : "#d9ad8d";
    ctx.fillStyle = base;
    ctx.strokeStyle = edge;
    ctx.lineWidth = Math.max(1.2, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.85);
    ctx.arc(0, r * 0.85, r * 1.35, Math.PI * 1.18, Math.PI * 1.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = gold ? "#b7781a" : "#e5c3a5";
    ctx.lineWidth = Math.max(1, r * 0.075);
    for (let i = -2; i <= 2; i += 1) {
      const a = -Math.PI / 2 + i * 0.36;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.8);
      ctx.lineTo(Math.cos(a) * r * 1.05, r * 0.8 + Math.sin(a) * r * 1.05);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawUrchin(x: number, y: number, r: number, rot: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = "#3a263f";
    ctx.strokeStyle = "#221626";
    ctx.lineWidth = Math.max(1, r * 0.14);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
      ctx.lineTo(Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.45);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#5d3d63";
    ctx.beginPath();
    ctx.arc(-r * 0.24, -r * 0.22, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawBasket(x: number, y: number, w: number, h: number, vx: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(clamp(vx * 2.2, -0.14, 0.14));
    ctx.fillStyle = "#8d5a2b";
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, 0);
    ctx.lineTo(w * 0.5, 0);
    ctx.lineTo(w * 0.38, h);
    ctx.lineTo(-w * 0.38, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#5d3718";
    ctx.lineWidth = Math.max(2, w * 0.035);
    ctx.beginPath();
    ctx.arc(0, -h * 0.05, w * 0.42, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,224,171,0.42)";
    ctx.lineWidth = Math.max(1, w * 0.022);
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * w * 0.11, h * 0.12);
      ctx.lineTo(i * w * 0.085, h * 0.88);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-w * 0.44, h * 0.45);
    ctx.lineTo(w * 0.44, h * 0.45);
    ctx.stroke();
    ctx.restore();
  }
  function drawBackground(w: number, h: number): void {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#082737");
    sky.addColorStop(0.46, "#145869");
    sky.addColorStop(0.62, "#2b8f99");
    sky.addColorStop(0.76, "#e6c58d");
    sky.addColorStop(1, "#d4ab70");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(242,252,255,0.26)";
    ctx.lineWidth = Math.max(1, h * 0.006);
    for (let row = 0; row < 3; row += 1) {
      const baseY = h * (0.61 + row * 0.045);
      ctx.beginPath();
      for (let x = 0; x <= w; x += w / 24) {
        const y = baseY + Math.sin(x * 0.018 + time * (1.3 + row * 0.5) + row * 1.7) * h * 0.012;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  function frame(now: number): void {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000 || 0.016));
    last = now;
    time += dt;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) targetX = clamp(targetX - dt * 0.85, 0.07, 0.93);
    if (keys.has("ArrowRight") || keys.has("KeyD"))
      targetX = clamp(targetX + dt * 0.85, 0.07, 0.93);
    prevX = playerX;
    playerX += (targetX - playerX) * Math.min(1, dt * 14);
    const vx = (playerX - prevX) / dt;
    spawn -= dt;
    if (spawn <= 0) {
      spawnDrop();
      spawn = Math.max(0.28, 0.66 - time * 0.007) + Math.random() * 0.18;
    }
    for (let i = drops.length - 1; i >= 0; i -= 1) {
      const d = drops[i]!;
      d.y += d.vy * dt;
      d.x += Math.sin(time * 1.8 + d.phase) * d.sway * dt;
      d.rot += dt * 0.7;
      finishDrop(d);
      if (d.caught || d.y > 1.08) drops.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const s = sparks[i]!;
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += dt * 0.35;
      if (s.life <= 0) sparks.splice(i, 1);
    }
    comboFlash = Math.max(0, comboFlash - dt);
    shake = Math.max(0, shake - dt);
    const w = canvas.width;
    const h = canvas.height;
    ctx.save();
    if (shake > 0)
      ctx.translate(
        (Math.random() - 0.5) * shake * w * 0.035,
        (Math.random() - 0.5) * shake * h * 0.05,
      );
    drawBackground(w, h);
    for (const d of drops) {
      const px = d.x * w;
      const py = d.y * h;
      const r = h * (d.kind === 2 ? 0.032 : d.kind === 1 ? 0.037 : 0.034);
      if (d.kind === 2) drawUrchin(px, py, r, d.rot * 0.4);
      else {
        if (d.kind === 1) {
          ctx.fillStyle = "rgba(255,220,120,0.26)";
          ctx.beginPath();
          ctx.arc(px, py, r * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        drawShell(px, py, r, d.rot, d.kind === 1);
      }
    }
    const bw = w * 0.15;
    const bh = h * 0.095;
    const basketY = h * (0.84 + (comboFlash > 0 ? 0.012 : 0));
    drawBasket(playerX * w, basketY, bw, bh, vx);
    for (const s of sparks) {
      ctx.globalAlpha = clamp(s.life * 2, 0, 1);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, Math.max(1.5, h * 0.007), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (combo >= 2) {
      ctx.fillStyle = comboFlash > 0 ? "#fff2c2" : "rgba(255,244,214,0.7)";
      ctx.font = `600 ${Math.round(h * 0.05)}px ui-sans-serif, "PingFang SC", sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText(`连击 ×${combo}`, w * 0.96, h * 0.13);
    }
    ctx.restore();
  }
  onScore(score);
  raf = requestAnimationFrame((now) => {
    last = now;
    raf = requestAnimationFrame(frame);
  });
  return {
    input(nextKeys: string[], nextTargetX: number, w?: number, dpr?: number): void {
      keys.clear();
      for (const key of nextKeys) keys.add(key);
      targetX = clamp(nextTargetX, 0.07, 0.93);
      if (w !== undefined && dpr !== undefined) {
        if (size) {
          size.w = w;
          size.dpr = dpr;
        }
        resize();
      }
    },
    stop(): void {
      alive = false;
      cancelAnimationFrame(raf);
    },
  };
}

export function mountLoadingGame(
  container: HTMLElement,
  onScore?: (score: number) => void,
): LoadingGameHandle {
  const doc = container.ownerDocument;
  const canvas = doc.createElement("canvas");
  canvas.width = 720;
  canvas.height = 405;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "加载等待小游戏：移动篮子接住贝壳，避开海胆");
  canvas.style.cssText =
    "display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:12px;touch-action:none;cursor:pointer;background:#0b3142;outline:none;";
  container.append(canvas);
  const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
  let targetX = 0.5;
  let score = 0;
  let alive = true;
  const keys = new Set<string>();
  const handleScore = (next: number): void => {
    score = next;
    onScore?.(score);
  };
  const setTargetFromEvent = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    targetX = clamp((event.clientX - rect.left) / rect.width, 0.07, 0.93);
    canvas.focus({ preventScroll: true });
  };

  let worker: Worker | null = null;
  let stop: (() => void) | null = null;
  try {
    const Offscreen = (globalThis as { OffscreenCanvas?: typeof OffscreenCanvas }).OffscreenCanvas;
    if (
      Offscreen &&
      typeof canvas.transferControlToOffscreen === "function" &&
      typeof Worker !== "undefined"
    ) {
      const offscreen = canvas.transferControlToOffscreen();
      const src = `const runGame=${runGame.toString()};
let api=null;
self.onmessage=(e)=>{
  const d=e.data;
  if(d.type==='init'){ api=runGame(d.canvas,(s)=>self.postMessage(s),{w:d.w,dpr:d.dpr}); }
  else if(api){ api.input(d.keys,d.targetX,d.w,d.dpr); }
};`;
      const blobUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      worker = new Worker(blobUrl);
      URL.revokeObjectURL(blobUrl);
      worker.onmessage = (event: MessageEvent) => {
        if (typeof event.data === "number") handleScore(event.data);
      };
      const cssWidth = canvas.getBoundingClientRect().width || 480;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      worker.postMessage({ type: "init", canvas: offscreen, w: cssWidth, dpr }, [offscreen]);
      stop = () => worker?.terminate();
    }
  } catch {
    worker?.terminate();
    worker = null;
    stop = null;
  }
  const forward = (): void => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 480;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (worker) worker.postMessage({ type: "input", keys: [...keys], targetX, w, dpr });
    else mainApi?.input([...keys], targetX, w, dpr);
  };
  const mainApi = worker ? null : runGame(canvas, handleScore);
  if (mainApi) stop = () => mainApi.stop();

  const onPointer = (event: PointerEvent): void => {
    setTargetFromEvent(event);
    forward();
  };
  const onDown = (event: PointerEvent): void => {
    event.preventDefault();
    setTargetFromEvent(event);
    forward();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!alive) return;
    if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(event.code)) {
      keys.add(event.code);
      event.preventDefault();
      if (event.code === "ArrowLeft" || event.code === "KeyA")
        targetX = clamp(targetX - 0.07, 0.07, 0.93);
      else targetX = clamp(targetX + 0.07, 0.07, 0.93);
      forward();
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    keys.delete(event.code);
    if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(event.code)) {
      event.preventDefault();
      forward();
    }
  };
  canvas.addEventListener("pointermove", onPointer);
  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp, { passive: false });
  const observer =
    worker && typeof ResizeObserver !== "undefined" ? new ResizeObserver(forward) : null;
  observer?.observe(canvas);
  return {
    score: () => score,
    destroy() {
      if (!alive) return;
      alive = false;
      stop?.();
      observer?.disconnect();
      canvas.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.remove();
    },
  };
}
