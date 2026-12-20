/**
 * 书页自定义 WebGPU pass（2026-12-21）：渲染书页内页与翻页纸叶。
 *
 * 起因：引擎的材质纹理统一走 2048² 纹理数组 + 三线性 mip；书页纹理由此被降 mip 采样，
 * 静止时由 HTML-in-canvas DOM 覆盖层保持锐利，一翻页覆盖层隐藏，WebGPU 页面就明显发糊。
 * 这里直接把页面画布（PAGE_CANVAS_SCALE=2）上传为独立单 mip 纹理，在片元着色器里用
 * 2×2 像素足迹四点采样（等效箱式抗锯齿），保持与 DOM 覆盖层接近的清晰度；
 * 阴影/后处理/色调映射仍走引擎 HDR 管线（postOpaque，MSAA 4x + 深度写入）。
 */
import { COMMON_WGSL } from "@gelatin/engine/gpu";
import type { ViewerHandle } from "@gelatin/engine/viewer";

export interface PageSurfaceSource {
  /** 页面画布（2D canvas，2× 布局尺寸）。 */
  canvas: HTMLCanvasElement;
  /** 页面网格（仍在场景图里更新 world matrix，主渲管线会跳过它）。 */
  mesh: unknown;
  /** 画布内容版本（每次重绘递增）。 */
  revision(): number;
}

type GpuDevice = {
  createBuffer(desc: { label?: string; size: number; usage: number }): GpuBuffer;
  createTexture(desc: {
    label?: string;
    size: number[];
    format: string;
    usage: number;
  }): GpuTexture;
  createSampler(desc: Record<string, unknown>): GpuSampler;
  createBindGroup(desc: { layout: unknown; entries: unknown[] }): unknown;
  queue: {
    writeBuffer(buffer: GpuBuffer, offset: number, data: ArrayBufferView | ArrayBuffer): void;
    copyExternalImageToTexture(
      source: { source: HTMLCanvasElement; flipY?: boolean },
      dest: { texture: GpuTexture },
      size: [number, number],
    ): void;
  };
};
type GpuBuffer = { destroy(): void };
type GpuTexture = {
  createView(desc?: Record<string, unknown>): unknown;
  destroy(): void;
};
type GpuSampler = object;
type PassCtx = {
  device?: GpuDevice;
  queue: GpuDevice["queue"];
  resources: Record<string, any>;
};
type PassHandle = {
  addRenderPass?: (desc: Record<string, unknown>) => unknown;
};

const GPU_BUFFER_VERTEX = 0x20;
const GPU_BUFFER_INDEX = 0x10;
const GPU_BUFFER_COPY_DST = 0x8;
const GPU_TEXTURE_BINDING = 0x4;
const GPU_TEXTURE_COPY_DST = 0x2;
const GPU_TEXTURE_RENDER_ATTACHMENT = 0x10;
const GPU_STAGE_FRAGMENT = 0x2;
const FLOATS_PER_VERTEX = 5;
const STRIDE = FLOATS_PER_VERTEX * 4;

export const PAGE_SURFACE_WGSL = /* wgsl */ `
${COMMON_WGSL}
@group(0) @binding(0) var<uniform> u_frame: FrameUniforms;
@group(1) @binding(0) var pageTex: texture_2d<f32>;
@group(1) @binding(1) var pageSmp: sampler;

struct PageVIn {
  @location(0) pos: vec3f,
  @location(1) uv: vec2f,
}
struct PageVOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vs_page(i: PageVIn) -> PageVOut {
  var o: PageVOut;
  o.pos = u_frame.viewProj * vec4f(i.pos, 1.0);
  // 画布图像顶行对应 v=0（flipY=false 上传），本地页面 UV 顶端为 1。
  o.uv = vec2f(i.uv.x, 1.0 - i.uv.y);
  return o;
}

@fragment fn fs_page(i: PageVOut) -> @location(0) vec4f {
  // 四点像素足迹采样：单 mip 纹理下同时抑制 1.3× 缩小与斜视时的闪烁/发糊。
  let dx = dpdx(i.uv) * 0.25;
  let dy = dpdy(i.uv) * 0.25;
  var c = textureSample(pageTex, pageSmp, i.uv + dx + dy);
  c += textureSample(pageTex, pageSmp, i.uv - dx + dy);
  c += textureSample(pageTex, pageSmp, i.uv + dx - dy);
  c += textureSample(pageTex, pageSmp, i.uv - dx - dy);
  c *= 0.25;
  return vec4f(c.rgb, 1.0);
}
`;

interface Slot {
  source: PageSurfaceSource;
  vertexOffset: number;
  vertexCount: number;
  indexFirst: number;
  indexCount: number;
}

interface SurfaceResource {
  texture: GpuTexture | null;
  width: number;
  height: number;
  revision: number;
  bindGroup: unknown;
}

interface PagePassResources {
  slots: Slot[];
  vertexArray: Float32Array;
  vertexBuffer: GpuBuffer;
  indexBuffer: GpuBuffer;
  sampler: GpuSampler;
  surfaces: SurfaceResource[];
  draws: Array<{ slot: Slot; bindGroup: unknown }>;
}

function isShown(object: unknown): boolean {
  let current = object as { visible?: boolean; parent?: unknown } | null;
  let visible = true;
  while (current) {
    if (current.visible === false) visible = false;
    current = current.parent as { visible?: boolean; parent?: unknown } | null;
  }
  return visible;
}

export function attachPageSurfacePass(viewer: ViewerHandle, sources: PageSurfaceSource[]): void {
  const handle = viewer as unknown as PassHandle;
  if (!handle.addRenderPass || !sources.length) return;
  const desc: Record<string, unknown> = {
    id: "spatial-page-surfaces",
    stage: "postOpaque",
    depthWrite: true,
    includeMainSceneBindGroup: true,
    wgsl: PAGE_SURFACE_WGSL,
    vertexEntry: "vs_page",
    fragmentEntry: "fs_page",
    vertexBuffers: [
      {
        arrayStride: STRIDE,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x3" },
          { shaderLocation: 1, offset: 12, format: "float32x2" },
        ],
      },
    ],
    bindGroupLayoutEntries: [
      {
        binding: 0,
        visibility: GPU_STAGE_FRAGMENT,
        texture: { sampleType: "float", viewDimension: "2d" },
      },
      { binding: 1, visibility: GPU_STAGE_FRAGMENT, sampler: { type: "filtering" } },
    ],
    createResources: ({
      device,
      bindGroupLayout,
    }: {
      device: GpuDevice;
      bindGroupLayout: unknown;
    }): PagePassResources => {
      const slots: Slot[] = [];
      let vertexOffset = 0;
      let indexFirst = 0;
      const indexChunks: Uint16Array[] = [];
      for (const source of sources) {
        const mesh = source.mesh as {
          geometry?: {
            getAttribute(name: string): { count: number };
            index?: { array: ArrayLike<number> } | null;
          };
        };
        const geometry = mesh.geometry;
        const posCount = geometry?.getAttribute("position")?.count ?? 0;
        const rawIndex = geometry?.index?.array ?? [];
        const indexCount = rawIndex.length;
        if (posCount <= 0 || indexCount <= 0) {
          slots.push({
            source,
            vertexOffset,
            vertexCount: 0,
            indexFirst,
            indexCount: 0,
          });
          continue;
        }
        const chunk = new Uint16Array(indexCount);
        for (let i = 0; i < indexCount; i += 1) chunk[i] = rawIndex[i]!;
        indexChunks.push(chunk);
        slots.push({
          source,
          vertexOffset,
          vertexCount: posCount,
          indexFirst,
          indexCount,
        });
        vertexOffset += posCount;
        indexFirst += indexCount;
      }
      const totalIndices = Math.max(1, indexFirst);
      const indices = new Uint16Array(totalIndices);
      let cursor = 0;
      for (const chunk of indexChunks) {
        indices.set(chunk, cursor);
        cursor += chunk.length;
      }
      const vertexArray = new Float32Array(Math.max(1, vertexOffset) * FLOATS_PER_VERTEX);
      const vertexBuffer = device.createBuffer({
        label: "spatial-page-vertices",
        size: vertexArray.byteLength,
        usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
      });
      const indexBuffer = device.createBuffer({
        label: "spatial-page-indices",
        size: Math.max(2, indices.byteLength),
        usage: GPU_BUFFER_INDEX | GPU_BUFFER_COPY_DST,
      });
      device.queue.writeBuffer(indexBuffer, 0, indices);
      const sampler = device.createSampler({
        magFilter: "linear",
        minFilter: "linear",
        addressModeU: "clamp-to-edge",
        addressModeV: "clamp-to-edge",
      });
      const surfaces: SurfaceResource[] = slots.map(() => ({
        texture: null,
        width: 0,
        height: 0,
        revision: -1,
        bindGroup: null,
      }));
      void bindGroupLayout;
      return {
        slots,
        vertexArray,
        vertexBuffer,
        indexBuffer,
        sampler,
        surfaces,
        draws: [],
        bindGroupLayout,
        device,
        destroy() {
          vertexBuffer.destroy();
          indexBuffer.destroy();
          for (const surface of surfaces) surface.texture?.destroy();
        },
      } as PagePassResources;
    },
    updateUniforms(ctx: PassCtx) {
      const res = ctx.resources as PagePassResources & {
        device: GpuDevice;
        bindGroupLayout: unknown;
      };
      if (!res?.slots || !ctx.queue) return;
      const device = ctx.device ?? res.device;
      if (!device) return;
      const draws: PagePassResources["draws"] = [];
      const array = res.vertexArray;
      for (let slotIndex = 0; slotIndex < res.slots.length; slotIndex += 1) {
        const slot = res.slots[slotIndex]!;
        const source = slot.source;
        if (!slot.indexCount || !source.canvas.width || !source.canvas.height) continue;
        const mesh = source.mesh as {
          geometry?: {
            getAttribute(name: string): { array: ArrayLike<number> } | undefined;
          };
          matrixWorld?: { elements: ArrayLike<number> };
        };
        if (!mesh.matrixWorld || !isShown(mesh)) continue;
        const geometry = mesh.geometry;
        const posAttr = geometry?.getAttribute("position");
        const uvAttr = geometry?.getAttribute("uv");
        if (!posAttr || !uvAttr || posAttr.array.length < slot.vertexCount * 3) continue;
        const m = mesh.matrixWorld.elements;
        const p = posAttr.array;
        const uv = uvAttr.array;
        for (let v = 0; v < slot.vertexCount; v += 1) {
          const x = p[v * 3]!;
          const y = p[v * 3 + 1]!;
          const z = p[v * 3 + 2]!;
          const dst = (slot.vertexOffset + v) * FLOATS_PER_VERTEX;
          array[dst] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
          array[dst + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
          array[dst + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
          array[dst + 3] = uv[v * 2]!;
          array[dst + 4] = uv[v * 2 + 1]!;
        }
        // 画布内容变化时重传纹理；尺寸变化时重建纹理与绑定组。
        const surface = res.surfaces[slotIndex]!;
        const width = source.canvas.width;
        const height = source.canvas.height;
        const revision = source.revision();
        if (!surface.texture || surface.width !== width || surface.height !== height) {
          surface.texture?.destroy();
          surface.texture = device.createTexture({
            label: `spatial-page-${slotIndex}`,
            size: [width, height, 1],
            format: "rgba8unorm-srgb",
            usage: GPU_TEXTURE_BINDING | GPU_TEXTURE_COPY_DST | GPU_TEXTURE_RENDER_ATTACHMENT,
          });
          surface.width = width;
          surface.height = height;
          surface.revision = -1;
          surface.bindGroup = device.createBindGroup({
            layout: res.bindGroupLayout,
            entries: [
              { binding: 0, resource: surface.texture.createView() },
              { binding: 1, resource: res.sampler },
            ],
          });
        }
        if (surface.revision !== revision) {
          device.queue.copyExternalImageToTexture(
            { source: source.canvas, flipY: false },
            { texture: surface.texture },
            [width, height],
          );
          surface.revision = revision;
        }
        draws.push({ slot, bindGroup: surface.bindGroup });
      }
      res.draws = draws;
      if (draws.length > 0) ctx.queue.writeBuffer(res.vertexBuffer, 0, array);
    },
    draw(
      pass: {
        setBindGroup(slot: number, group: unknown): void;
        setVertexBuffer(slot: number, buffer: GpuBuffer): void;
        setIndexBuffer(buffer: GpuBuffer, format: string): void;
        drawIndexed(
          count: number,
          instances?: number,
          firstIndex?: number,
          baseVertex?: number,
          firstInstance?: number,
        ): void;
      },
      ctx: PassCtx,
    ) {
      const res = ctx.resources as PagePassResources;
      if (!res?.draws?.length) return;
      pass.setVertexBuffer(0, res.vertexBuffer);
      pass.setIndexBuffer(res.indexBuffer, "uint16");
      for (const { slot, bindGroup } of res.draws) {
        pass.setBindGroup(1, bindGroup);
        pass.drawIndexed(slot.indexCount, 1, slot.indexFirst, slot.vertexOffset, 0);
      }
    },
  };
  handle.addRenderPass(desc);
}
