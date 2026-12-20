/**
 * WebGPU 自定义渲染通道：程序化海鸥群（12 条航线，顶点着色器翼关节弯曲）
 * 与浅湾鱼群（3 群 45 尾，脊柱波动/胸鳍/尾鳍 + 鳞片/焦散/水体吸收）。
 *
 * 两者都挂在引擎的 `postOpaque`（depthWrite=true，位于天空之前）阶段，
 * 共享 group 0 的主场景帧 uniform/阴影/HDRI 绑定；自身数据放 group 1。
 */
import type { ViewerHandle } from "@gelatin/engine/viewer";

import { buildGullMesh } from "./coast-gull-mesh";
import { GULL_WGSL } from "./coast-gull-shader";
import { COAST_GULL_COUNT, sampleCoastGullFlights } from "./coast-gulls";
import { buildShoalMesh, COAST_SHOAL_COUNT, sampleCoastShoal } from "./coast-shoal";
import { SHOAL_WGSL } from "./coast-shoal-shader";

const GULL_INSTANCE_FLOATS = 16;
const SHOAL_INSTANCE_FLOATS = 8;
// 引擎 iFFT 默认级联长度 [187, 29, 4.7]；焦散图按 L2=4.7 展开。
const CAUSTIC_L2 = 4.7;
const CAUSTIC_L1 = 29.0;

type GpuDevice = {
  createBuffer(desc: { label?: string; size: number; usage: number }): GpuBuffer;
  createTexture(desc: { size: number[]; format: string; usage: number }): GpuTexture;
  createSampler(desc: Record<string, unknown>): GpuSampler;
  createBindGroup(desc: { layout: unknown; entries: unknown[] }): unknown;
  queue: {
    writeBuffer(
      buffer: GpuBuffer,
      offset: number,
      data: ArrayBufferView | ArrayBuffer,
      dataOffset?: number,
      size?: number,
    ): void;
    writeTexture(
      dest: { texture: GpuTexture },
      data: ArrayBufferView,
      layout: Record<string, unknown>,
      size: number[],
    ): void;
  };
};
type GpuBuffer = { destroy(): void };
type GpuTexture = { createView(desc: Record<string, unknown>): unknown; destroy(): void };
type GpuSampler = object;
type PassCtx = {
  device?: GpuDevice;
  queue: {
    writeBuffer(buffer: GpuBuffer, offset: number, data: ArrayBufferView | ArrayBuffer): void;
    writeTexture?: GpuDevice["queue"]["writeTexture"];
  };
  time?: number;
  pipeline?: unknown;
  resources: Record<string, any>;
};
type PassDrawCtx = PassCtx & { resources: Record<string, any> };
type PassHandle = {
  addRenderPass?: (desc: Record<string, unknown>) => unknown;
  renderer: {
    device?: GpuDevice;
    getOceanDebugViews?: () => { causticView?: unknown; cascadeLengths?: readonly number[] } | null;
  };
  getMsaaCount?: () => number;
};
const GPU_BUFFER_VERTEX = 0x20;
const GPU_BUFFER_INDEX = 0x10;
const GPU_BUFFER_UNIFORM = 0x40;
const GPU_BUFFER_COPY_DST = 0x8;
const GPU_TEXTURE_BINDING = 0x4;
const GPU_TEXTURE_COPY_DST = 0x2;
const GPU_STAGE_VERTEX = 0x1;
const GPU_STAGE_FRAGMENT = 0x2;

interface AnimalPassEnv {
  viewer: ViewerHandle;
  msaa: number;
}

let frameArray = new Float32Array(GULL_INSTANCE_FLOATS * COAST_GULL_COUNT);
let shoalArray = new Float32Array(SHOAL_INSTANCE_FLOATS * COAST_SHOAL_COUNT);
const fishParams = new Float32Array(8);
let lastTime = 0;

function floatStage(): number {
  return GPU_STAGE_FRAGMENT;
}

export function attachAnimalPasses(viewer: ViewerHandle): void {
  const renderer = (viewer as unknown as PassHandle).renderer;
  const device = renderer?.device;
  if (!device) return;
  const msaa = (viewer as unknown as PassHandle).getMsaaCount?.() ?? 4;
  registerGullPass(device, viewer, msaa);
  registerShoalPass(device, viewer, renderer.getOceanDebugViews?.() ?? null, msaa);
}

function registerGullPass(device: GpuDevice, viewer: ViewerHandle, msaa: number): void {
  const mesh = buildGullMesh();
  const desc: Record<string, unknown> = {
    id: "coast-gulls",
    stage: "postOpaque",
    depthWrite: true,
    includeMainSceneBindGroup: true,
    wgsl: GULL_WGSL,
    vertexEntry: "vs_gull",
    fragmentEntry: "fs_gull",
    vertexBuffers: [
      {
        arrayStride: 20,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "sint16x4" },
          { shaderLocation: 1, offset: 8, format: "snorm16x4" },
          { shaderLocation: 2, offset: 16, format: "unorm16x2" },
        ],
      },
    ],
    bindGroupLayoutEntries: [
      {
        binding: 0,
        visibility: GPU_STAGE_FRAGMENT | GPU_STAGE_VERTEX,
        buffer: { type: "uniform" },
      },
    ],
    createResources: ({
      device: dev,
      bindGroupLayout,
    }: {
      device: GpuDevice;
      bindGroupLayout: unknown;
    }) => {
      const vertices = dev.createBuffer({
        label: "coast-gull-vertices",
        size: mesh.vertices.byteLength,
        usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(vertices, 0, mesh.vertices);
      const indices = dev.createBuffer({
        label: "coast-gull-indices",
        size: Math.max(2, mesh.indices.byteLength),
        usage: GPU_BUFFER_INDEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(indices, 0, mesh.indices);
      const data = new Float32Array(COAST_GULL_COUNT * GULL_INSTANCE_FLOATS);
      const uniform = dev.createBuffer({
        label: "coast-gull-frame",
        size: data.byteLength,
        usage: GPU_BUFFER_UNIFORM | GPU_BUFFER_COPY_DST,
      });
      const bindGroup = dev.createBindGroup({
        layout: bindGroupLayout,
        entries: [{ binding: 0, resource: { buffer: uniform } }],
      });
      return {
        bindGroup,
        buffers: [vertices, indices, uniform],
        vertices,
        indices,
        uniform,
        data,
        destroy() {
          vertices.destroy();
          indices.destroy();
          uniform.destroy();
        },
      };
    },
    updateUniforms(ctx: PassCtx) {
      const time = Math.max(0, ctx.time ?? 0);
      sampleCoastGullFlights(time, frameArray);
      ctx.queue.writeBuffer(ctx.resources.uniform, 0, frameArray);
      void lastTime;
    },
    draw(
      pass: {
        setBindGroup(slot: number, group: unknown): void;
        setVertexBuffer(slot: number, buffer: GpuBuffer): void;
        setIndexBuffer(buffer: GpuBuffer, format: string): void;
        drawIndexed(count: number, instances: number): void;
      },
      ctx: PassDrawCtx,
    ) {
      const res = ctx.resources;
      if (!res?.uniform) return;
      pass.setBindGroup(1, res.bindGroup);
      pass.setVertexBuffer(0, res.vertices);
      pass.setIndexBuffer(res.indices, "uint16");
      pass.drawIndexed(mesh.indexCount, COAST_GULL_COUNT);
    },
  };
  void desc.id;
  (viewer as unknown as PassHandle).addRenderPass?.(desc);
}

function registerShoalPass(
  device: GpuDevice,
  viewer: ViewerHandle,
  debug: { causticView?: unknown; cascadeLengths?: readonly number[] } | null,
  msaa: number,
): void {
  const mesh = buildShoalMesh();
  const causticView = debug?.causticView ?? null;
  const L2 = debug?.cascadeLengths?.[2] ?? CAUSTIC_L2;
  const L1 = debug?.cascadeLengths?.[1] ?? CAUSTIC_L1;
  void msaa;
  const desc: Record<string, unknown> = {
    id: "coast-shoal",
    stage: "postOpaque",
    depthWrite: true,
    includeMainSceneBindGroup: true,
    wgsl: SHOAL_WGSL,
    vertexEntry: "vs_fish",
    fragmentEntry: "fs_fish",
    vertexBuffers: [
      {
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x4" },
          { shaderLocation: 1, offset: 16, format: "float32x3" },
        ],
      },
      {
        arrayStride: 32,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 2, offset: 0, format: "float32x4" },
          { shaderLocation: 3, offset: 16, format: "float32x4" },
        ],
      },
    ],
    bindGroupLayoutEntries: [
      { binding: 0, visibility: floatStage(), buffer: { type: "uniform" } },
      {
        binding: 1,
        visibility: floatStage(),
        texture: { sampleType: "float", viewDimension: "2d" },
      },
      { binding: 2, visibility: floatStage(), sampler: { type: "filtering" } },
    ],
    createResources: ({
      device: dev,
      bindGroupLayout,
    }: {
      device: GpuDevice;
      bindGroupLayout: unknown;
      pipeline?: unknown;
    }) => {
      const vertices = dev.createBuffer({
        label: "coast-shoal-vertices",
        size: mesh.vertices.byteLength,
        usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(vertices, 0, mesh.vertices);
      const instances = dev.createBuffer({
        label: "coast-shoal-instances",
        size: shoalArray.byteLength,
        usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
      });
      const indices = dev.createBuffer({
        label: "coast-shoal-indices",
        size: Math.max(2, mesh.indices.byteLength),
        usage: GPU_BUFFER_INDEX | GPU_BUFFER_COPY_DST,
      });
      dev.queue.writeBuffer(indices, 0, mesh.indices);
      const uniform = dev.createBuffer({
        label: "coast-shoal-params",
        size: 32,
        usage: GPU_BUFFER_UNIFORM | GPU_BUFFER_COPY_DST,
      });
      let textureView: unknown = causticView;
      if (!textureView) {
        const dummy = dev.createTexture({
          size: [1, 1, 1],
          format: "rgba16float",
          usage: GPU_TEXTURE_BINDING | GPU_TEXTURE_COPY_DST,
        });
        dev.queue.writeTexture(
          { texture: dummy },
          new Uint16Array([0x3c00, 0x3c00, 0x3c00, 0x3c00]),
          { bytesPerRow: 8, rowsPerImage: 1 },
          [1, 1, 1],
        );
        textureView = dummy.createView({ dimension: "2d" });
      }
      const sampler = dev.createSampler({
        magFilter: "linear",
        minFilter: "linear",
        mipmapFilter: "linear",
        addressModeU: "repeat",
        addressModeV: "repeat",
      });
      const bindGroup = dev.createBindGroup({
        layout: bindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 1, resource: textureView },
          { binding: 2, resource: sampler },
        ],
      });
      return {
        bindGroup,
        buffers: [vertices, indices, instances, uniform],
        vertices,
        instances,
        indices,
        uniform,
        destroy() {
          vertices.destroy();
          indices.destroy();
          instances.destroy();
          uniform.destroy();
        },
      };
    },
    updateUniforms(ctx: PassCtx) {
      const time = Math.max(0, ctx.time ?? 0);
      sampleCoastShoal(time, shoalArray);
      ctx.queue.writeBuffer(ctx.resources.instances, 0, shoalArray);
      fishParams[0] = 1 / Math.max(0.5, L2);
      fishParams[1] = 1 / Math.max(1, L1);
      fishParams[2] = 1;
      fishParams[3] = 0;
      // 引擎焦散纹理随世界坐标重复，RTE 原点为 0 时无需平移。
      fishParams[4] = 0;
      fishParams[5] = 0;
      fishParams[6] = 0;
      fishParams[7] = 0;
      ctx.queue.writeBuffer(ctx.resources.uniform, 0, fishParams);
      void lastTime;
    },
    draw(
      pass: {
        setBindGroup(slot: number, group: unknown): void;
        setVertexBuffer(slot: number, buffer: GpuBuffer): void;
        setIndexBuffer(buffer: GpuBuffer, format: string): void;
        drawIndexed(count: number, instances: number): void;
      },
      ctx: PassDrawCtx,
    ) {
      const res = ctx.resources;
      if (!res?.instances) return;
      pass.setBindGroup(1, res.bindGroup);
      pass.setVertexBuffer(0, res.vertices);
      pass.setVertexBuffer(1, res.instances);
      pass.setIndexBuffer(res.indices, "uint16");
      pass.drawIndexed(mesh.indexCount, COAST_SHOAL_COUNT);
    },
  };
  (viewer as unknown as PassHandle).addRenderPass?.(desc);
}
