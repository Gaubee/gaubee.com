/**
 * 瀑布自定义 WebGPU pass（2026-12-21）：左前海湾礁石崖上的水帘与水雾。
 *
 * 水帘网格贴在礁石前缘（岩面实测轮廓外侧 0.15–0.45 m），顶点着色器做轻微摆动，
 * 片元用流动的条纹/泡沫噪声做半透明自发光水体；底部为 14 片始终朝向相机的
 * 程序化水雾。全部挂在引擎 `postOpaque`（MSAA 4x，深度测试、不写深度，alpha 混合），
 * 复用 group 0 的主场景 FrameUniforms（viewProj / 相机基向量 / 时钟）。
 */
import { COMMON_WGSL } from "@gelatin/engine/gpu";
import type { ViewerHandle } from "@gelatin/engine/viewer";

import { SEA_LEVEL } from "./coast-terrain";
import { ROOM_FLOOR_Y } from "./room-layout";

export const COAST_WATERFALL = {
  centerX: -22.55,
  lipY: 7.5,
  lipZ: 25.02,
  width: 1.9,
  baseY: SEA_LEVEL,
  /** "看瀑布"导览视角（西侧露台转角，视线越过泳池与沙滩正对左前海湾水帘）。 */
  view: {
    position: [-10.8, ROOM_FLOOR_Y + 1.5, 13.05] as [number, number, number],
    target: [-22.55, 2.9, 23.7] as [number, number, number],
  },
} as const;

const Z_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [7.5, 25.02],
  [7.3, 25.08],
  [7.0, 24.5],
  [6.7, 23.98],
  [6.4, 23.66],
  [6.0, 23.56],
  [5.5, 23.52],
  [5.0, 23.51],
  [4.0, 23.39],
  [3.0, 23.21],
  [2.0, 23.15],
  [1.0, 23.03],
  [0, 23.14],
  [SEA_LEVEL, 23.2],
];

function curtainZ(y: number): number {
  if (y >= Z_PROFILE[0]![0]) return Z_PROFILE[0]![1];
  for (let i = 1; i < Z_PROFILE.length; i += 1) {
    const [y0, z0] = Z_PROFILE[i - 1]!;
    const [y1, z1] = Z_PROFILE[i]!;
    if (y >= y1) {
      const t = (y0 - y) / Math.max(1e-5, y0 - y1);
      return z0 + (z1 - z0) * t;
    }
  }
  return Z_PROFILE[Z_PROFILE.length - 1]![1];
}

export interface WaterfallMesh {
  /** 每顶点 8 float：pos.xyz, pad, uv.xy, kind, size。 */
  vertices: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
  curtainTriangles: number;
  mistTriangles: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

export function buildCoastWaterfallMesh(): WaterfallMesh {
  const { centerX, lipY, width, baseY } = COAST_WATERFALL;
  const rows = 26;
  const cols = 10;
  const verts: number[] = [];
  const indices: number[] = [];
  const push = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    kind: number,
    size: number,
  ): number => {
    const index = verts.length / 8;
    verts.push(x, y, z, 0, u, v, kind, size);
    return index;
  };
  // 水帘网格：v=0 岩唇，v=1 落入海面。
  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    const y = lipY + (baseY - lipY) * v;
    const z = curtainZ(y) - 0.05 * Math.sin(Math.PI * v);
    const half = width * 0.5 * (1 + 0.16 * v);
    for (let col = 0; col <= cols; col += 1) {
      const u = col / cols;
      push(centerX + (u * 2 - 1) * half, y, z, u, v, 0, 0);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = row * (cols + 1) + col;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const curtainTriangles = (indices.length / 3) | 0;
  // 底部水雾公告板：位置为中心点，顶点着色器按时钟/相机展开。
  const mistSeed = [
    [-24.1, 0.3, 22.75, 2.6],
    [-22.8, 0.15, 22.62, 3.4],
    [-21.4, 0.3, 22.8, 2.8],
    [-23.5, 1.1, 22.82, 2.7],
    [-22.5, 1.3, 22.7, 3.2],
    [-21.3, 1.2, 22.88, 2.4],
    [-23.2, 2.2, 22.88, 2.4],
    [-22.1, 2.5, 22.75, 2.9],
    [-21.0, 2.1, 22.94, 2.2],
    [-23.8, 3.0, 22.98, 2.0],
    [-22.6, 3.3, 22.9, 2.3],
    [-21.5, 3.1, 23.03, 1.9],
    [-22.7, 4.1, 23.18, 1.8],
    [-21.8, 4.3, 23.22, 1.6],
  ] as const;
  const corners: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (const [mx, my, mz, size] of mistSeed) {
    const first = verts.length / 8;
    for (const [u, v] of corners) push(mx, my, mz, u, v, 1, size);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const mistTriangles = mistSeed.length * 2;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i += 8) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = verts[i + axis]!;
      if (value < min[axis]!) min[axis] = value;
      if (value > max[axis]!) max[axis] = value;
    }
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(indices),
    vertexCount: verts.length / 8,
    triangleCount: indices.length / 3,
    curtainTriangles,
    mistTriangles,
    bounds: { min, max },
  };
}

export const WATERFALL_WGSL = /* wgsl */ `
${COMMON_WGSL}
@group(0) @binding(0) var<uniform> u_frame: FrameUniforms;

fn wfHash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn wfNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wfHash(i), wfHash(i + vec2f(1.0, 0.0)), u.x),
    mix(wfHash(i + vec2f(0.0, 1.0)), wfHash(i + vec2f(1.0, 1.0)), u.x),
    u.y
  );
}
fn wfFbm(p: vec2f) -> f32 {
  return 0.55 * wfNoise(p)
    + 0.3 * wfNoise(p * 2.03 + vec2f(17.3, 9.1))
    + 0.15 * wfNoise(p * 4.11 + vec2f(3.7, 21.4));
}

struct WfVIn {
  @location(0) pos: vec3f,
  @location(1) misc: vec4f,
}
struct WfVOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) uv: vec2f,
  @location(2) kind: f32,
  @location(3) seed: f32,
}

@vertex fn vs_wf(v: WfVIn) -> WfVOut {
  let time = u_frame.camPosTime.w;
  let uv = v.misc.xy;
  let kind = v.misc.z;
  let size = v.misc.w;
  var wp = v.pos;
  if (kind > 0.5) {
    let seed = wfHash(v.pos.xz + vec2f(v.pos.y * 3.7, 1.3));
    let right = safeNormalize(u_frame.camRightNear.xyz, vec3f(1.0, 0.0, 0.0));
    let up = safeNormalize(u_frame.camUpFar.xyz, vec3f(0.0, 1.0, 0.0));
    let rise = fract(seed + time * (0.05 + seed * 0.05));
    let cx = v.pos.x + sin(time * (0.4 + seed) + seed * 17.0) * 0.45;
    let cy = v.pos.y + rise * 1.25 - 0.35;
    let scale = size * (0.72 + 0.28 * sin(time * (0.5 + seed * 0.4) + seed * 23.0));
    wp = vec3f(cx, cy, v.pos.z) + right * ((uv.x - 0.5) * scale) + up * ((0.5 - uv.y) * scale * 0.82);
  } else {
    wp.x += sin(uv.y * 11.0 - time * 4.5 + uv.x * 3.0) * 0.045 * smoothstep(0.0, 0.35, uv.y);
    wp.z -= smoothstep(0.0, 0.8, uv.y) * 0.08;
  }
  var o: WfVOut;
  o.clip = u_frame.viewProj * vec4f(wp, 1.0);
  o.wpos = wp;
  o.uv = uv;
  o.kind = kind;
  o.seed = fract(sin(dot(v.pos.xz, vec2f(12.9898, 78.233))) * 43758.5453);
  return o;
}

@fragment fn fs_wf(i: WfVOut) -> @location(0) vec4f {
  let time = u_frame.camPosTime.w;
  if (i.kind > 0.5) {
    let n = wfFbm(i.uv * 2.2 + vec2f(time * 0.12 + i.seed * 5.0, -time * 0.2 + i.seed * 2.0));
    let wobble = wfNoise(i.uv * 4.0 + vec2f(-time * 0.24, time * 0.16));
    let d = length((i.uv - 0.5) * vec2f(2.3, 2.0));
    let a = smoothstep(1.0, 0.15, d + (wobble - 0.5) * 0.55) * (0.1 + 0.22 * n);
    let col = vec3f(0.86, 0.93, 0.97) * (0.9 + 0.5 * n);
    return vec4f(col, clamp(a, 0.0, 0.34));
  }
  let flow = i.uv.y;
  let n1 = wfFbm(vec2f(i.uv.x * 7.0 + 1.3, flow * 4.5 - time * 1.9));
  let n2 = wfFbm(vec2f(i.uv.x * 16.0, flow * 9.0 - time * 2.8 + 4.0));
  let strands = smoothstep(0.32, 0.72, n1 * 0.65 + n2 * 0.35);
  let edge = smoothstep(0.0, 0.1, i.uv.x) * (1.0 - smoothstep(0.9, 1.0, i.uv.x));
  let top = smoothstep(0.0, 0.035, flow);
  let bottomFade = 1.0 - smoothstep(0.88, 1.0, flow) * 0.35;
  let baseA = (0.32 + 0.58 * strands) * edge * top * bottomFade;
  let foamTop = smoothstep(0.16, 0.0, flow) * edge * 0.75;
  let foamBottom = smoothstep(0.72, 0.98, flow) * edge * 0.45 * (0.4 + 0.6 * n2);
  let a = clamp(baseA + foamTop + foamBottom, 0.0, 0.94);
  let deep = vec3f(0.38, 0.64, 0.71);
  let bright = vec3f(0.95, 0.985, 1.0);
  var col = mix(deep, bright, clamp(strands * 0.8 + foamTop + foamBottom, 0.0, 1.0));
  col *= 1.15 + 0.35 * n2;
  return vec4f(col, a);
}
`;

type GpuDevice = {
  createBuffer(desc: { label?: string; size: number; usage: number }): GpuBuffer;
  queue: {
    writeBuffer(buffer: GpuBuffer, offset: number, data: ArrayBufferView | ArrayBuffer): void;
  };
};
type GpuBuffer = { destroy(): void };
type PassCtx = {
  resources: Record<string, any>;
};
type PassHandle = {
  addRenderPass?: (desc: Record<string, unknown>) => unknown;
};
const GPU_BUFFER_VERTEX = 0x20;
const GPU_BUFFER_INDEX = 0x10;
const GPU_BUFFER_COPY_DST = 0x8;

export function attachWaterfallPass(viewer: ViewerHandle): void {
  const renderer = (
    viewer as unknown as {
      renderer?: { device?: GpuDevice };
    }
  ).renderer;
  const device = renderer?.device;
  if (!device) return;
  const mesh = buildCoastWaterfallMesh();
  const desc: Record<string, unknown> = {
    id: "coast-waterfall",
    stage: "postOpaque",
    depthWrite: false,
    blend: "alpha",
    includeMainSceneBindGroup: true,
    wgsl: WATERFALL_WGSL,
    vertexEntry: "vs_wf",
    fragmentEntry: "fs_wf",
    vertexBuffers: [
      {
        arrayStride: 32,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x3" },
          { shaderLocation: 1, offset: 16, format: "float32x4" },
        ],
      },
    ],
    createResources: ({ device: dev }: { device: GpuDevice }) => {
      const vertices = dev.createBuffer({
        label: "coast-waterfall-vertices",
        size: mesh.vertices.byteLength,
        usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(vertices, 0, mesh.vertices);
      const indices = dev.createBuffer({
        label: "coast-waterfall-indices",
        size: Math.max(2, mesh.indices.byteLength),
        usage: GPU_BUFFER_INDEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(indices, 0, mesh.indices);
      return {
        vertices,
        indices,
        destroy() {
          vertices.destroy();
          indices.destroy();
        },
      };
    },
    draw(
      pass: {
        setVertexBuffer(slot: number, buffer: GpuBuffer): void;
        setIndexBuffer(buffer: GpuBuffer, format: string): void;
        drawIndexed(count: number): void;
      },
      ctx: PassCtx,
    ) {
      const res = ctx.resources;
      if (!res?.vertices || !res?.indices) return;
      pass.setVertexBuffer(0, res.vertices);
      pass.setIndexBuffer(res.indices, "uint16");
      pass.drawIndexed(mesh.indices.length);
    },
  };
  (viewer as unknown as PassHandle).addRenderPass?.(desc);
}
