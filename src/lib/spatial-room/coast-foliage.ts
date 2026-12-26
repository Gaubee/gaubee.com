/**
 * 海岸写实植被卡片与实例化散射层（2026-12-26，阶段 1）：
 * - 叶片卡片模板：棕榈冠层（曲线羽状叶 18 片近景 / 10 片远景 LOD）、
 *   灌木/海葡萄/三角梅/海岸草簇（交叉叶片卡）。
 * - 实例记录：`packCompactScatterFlat` 打包（全向四元数 + bend/seed/tint），近/远 LOD 层共享同一
 *   份记录并用 `rangeFromOrigin` + `minDistance`/`maxDistance` 做精确距离环切换。
 * - 材质：引擎原生 `alphaMode:"MASK"` + `doubleSided` + `leafLighting`（4×MSAA 平滑 cutout、
 *   两向漫反射、透射阳光、CSM alpha-cutout 阴影、原生 wSway 风摆）。
 *
 * 叶片图集为共享 raw rgba 纹理源（512²，sRGB 解码），只占用外部纹理数组 1 层，不触发
 * 2048² 纹理数组的 32 层降档阈值。
 */
import { computeBounds, packCompactScatterFlat } from "@gelatin/engine/core";

import type { CoastFoliageAtlas, FoliageCellName } from "./coast-foliage-atlas";
import { foliageAtlasTextureSource } from "./coast-foliage-atlas";

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x,y,z,w

/** 引擎 MeshData 子集（scatter 模板网格）。 */
export interface FoliageMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  attributes: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  bounds: ReturnType<typeof computeBounds>;
  vertexCount: number;
  indexCount: number;
}

export function quatNormalize(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function quatAxisAngle(ax: number, ay: number, az: number, angle: number): Quat {
  const l = Math.hypot(ax, ay, az) || 1;
  const s = Math.sin(angle * 0.5);
  return [(ax / l) * s, (ay / l) * s, (az / l) * s, Math.cos(angle * 0.5)];
}

/** Hamilton 乘积：a ⊗ b 表示先施加 b 再施加 a。 */
export function quatMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return quatNormalize([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}

export function quatYawY(yaw: number): Quat {
  return quatAxisAngle(0, 1, 0, yaw);
}

export function quatEulerYawTilt(yaw: number, tiltX: number): Quat {
  // 先绕本地 X 倾斜（+Y 向 +Z 倾），再绕世界 Y 偏航。
  return quatMul(quatYawY(yaw), quatAxisAngle(1, 0, 0, tiltX));
}

export function quatRotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

// ---- mesh builder ------------------------------------------------------------

interface MeshBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  attributes: number[];
  colors: number[];
  indices: number[];
}

function createMeshBuilder(): MeshBuilder {
  return { positions: [], normals: [], uvs: [], attributes: [], colors: [], indices: [] };
}

interface AddCardOptions {
  cell: { u0: number; v0: number; u1: number; v1: number };
  /** 卡片高度（本地单位）。 */
  height: number;
  width: number;
  /** 沿高度分段数（1=单四边形 2 三角形；>1 用于弯曲/收腰/逐段法线）。 */
  segments: number;
  /** 卡片局部旋转 + 平移（局部 +Y 向上、+Z 前弯）。 */
  quat: Quat;
  position: Vec3;
  /** 沿高度的前弯量（本地 +Z；height 的倍数；t² 曲线）。 */
  forwardBend?: number;
  /** 沿高度的外倾（本地 +Z 线性项）。 */
  lean?: number;
  /** 顶部收窄比例（1=不收窄）。 */
  taperTop?: number;
  /** 中部收腰（0=不弯）。 */
  waist?: number;
  /** 宽度方向相对图集格宽高比的缩放（1 取整格比例）。 */
  aspect?: number;
  swayBase?: number;
  swayTip?: number;
  /** 法线向“上”混合比例（0..1）。 */
  upNormal?: number;
  /** 顶点色亮度（乘以 `shadeTip` 渐变）。 */
  shadeBase?: number;
  shadeTip?: number;
  /** 沿高度 UV 是否只取格内一段 [uvStart,uvEnd]（默认整格）。 */
  uvStart?: number;
  uvEnd?: number;
}

/** 向模板网格加入一张叶片卡（双面渲染由材质承担；法线为光滑混合法线）。 */
function addCard(builder: MeshBuilder, opts: AddCardOptions): void {
  const segments = Math.max(1, Math.round(opts.segments));
  const rings = segments + 1;
  const { cell, quat, position } = opts;
  const forwardBend = opts.forwardBend ?? 0;
  const lean = opts.lean ?? 0;
  const taperTop = opts.taperTop ?? 0.86;
  const waist = opts.waist ?? 0.1;
  const swayBase = opts.swayBase ?? 0.04;
  const swayTip = opts.swayTip ?? 0.95;
  const upNormal = opts.upNormal ?? 0.55;
  const shadeBase = opts.shadeBase ?? 0.62;
  const shadeTip = opts.shadeTip ?? 1.0;
  const uvStart = opts.uvStart ?? 0;
  const uvEnd = opts.uvEnd ?? 1;
  const base = builder.positions.length / 3;
  // 逐环法线：随弯曲切线方向倾转，避免整片卡法线单一导致光照平扁。
  // 叶片法线向“上”混合并略向正 Z（卡片正面），两面光照通过 doubleSided 翻转。
  const nBase: Vec3 = [0, upNormal * 0.85, 1 - upNormal * 0.45];
  const nLen = Math.hypot(nBase[0], nBase[1], nBase[2]) || 1;
  const nLocal: Vec3 = [nBase[0] / nLen, nBase[1] / nLen, nBase[2] / nLen];
  const nWorld = quatRotate(quat, nLocal);
  for (let r = 0; r < rings; r += 1) {
    const t = r / segments;
    const width = opts.width * (1 - (1 - taperTop) * t) * (1 - waist * Math.sin(Math.PI * t));
    const y = t * opts.height;
    const z = forwardBend * t * t * opts.height + lean * t * opts.height;
    const sway = swayBase + (swayTip - swayBase) * Math.pow(t, 1.2);
    const shade = shadeBase + (shadeTip - shadeBase) * Math.pow(t, 0.75);
    const uv = uvStart + (uvEnd - uvStart) * t;
    const vCoord = cell.v1 + (cell.v0 - cell.v1) * uv;
    for (let c = 0; c < 2; c += 1) {
      const side = c === 0 ? -1 : 1;
      const local: Vec3 = [side * width * 0.5, y, z];
      const p = quatRotate(quat, local);
      builder.positions.push(position[0] + p[0], position[1] + p[1], position[2] + p[2]);
      builder.normals.push(nWorld[0], nWorld[1], nWorld[2]);
      builder.uvs.push(c === 0 ? cell.u0 : cell.u1, vCoord);
      builder.attributes.push(0, 1, sway, 1);
      builder.colors.push(shade, shade * 0.985, shade * 0.94, 1);
    }
  }
  for (let r = 0; r < segments; r += 1) {
    const a = base + r * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    builder.indices.push(a, c, b, b, c, d);
  }
}

function finishMesh(builder: MeshBuilder): FoliageMeshData {
  const positions = new Float32Array(builder.positions);
  const normals = new Float32Array(builder.normals);
  const uvs = new Float32Array(builder.uvs);
  const attributes = new Float32Array(builder.attributes);
  const colors = new Float32Array(builder.colors);
  const indices = new Uint32Array(builder.indices);
  return {
    positions,
    normals,
    uvs,
    attributes,
    colors,
    indices,
    bounds: computeBounds(positions),
    vertexCount: positions.length / 3,
    indexCount: indices.length,
  };
}

// ---- deterministic PRNG ------------------------------------------------------

function rngStream(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---- template builders -------------------------------------------------------

export interface PalmCrownOptions {
  fronds: number;
  segments: number;
  /** 叶长基准（本地单位）。 */
  lengthScale?: number;
  /** 每片叶的最大外倾角（弧度，较小=更直立）。 */
  leanMax?: number;
  /** 叶线下垂弧度（较小=较平直）。 */
  droopMax?: number;
  seed?: number;
}

/**
 * 棕榈冠层模板：原点位于树干顶端；若干羽状叶卡片以黄金角围绕，年轻叶直立、老叶外倾下垂。
 * `segments` 控制每片叶弯曲分段（近景 4/远景 2）；叶片朝向本地 +Y→+Z 弯曲。
 */
export function buildPalmCrownTemplate(
  atlas: CoastFoliageAtlas,
  options: PalmCrownOptions,
): FoliageMeshData {
  const builder = createMeshBuilder();
  const cell = atlas.cells.palmFrond;
  const rng = rngStream(options.seed ?? 13076);
  const count = Math.max(1, Math.round(options.fronds));
  const segments = Math.max(1, Math.round(options.segments));
  const lengthScale = options.lengthScale ?? 4.2;
  const leanMax = options.leanMax ?? 1.08;
  const droopMax = options.droopMax ?? 1.12;
  for (let i = 0; i < count; i += 1) {
    const age = count === 1 ? 0.5 : i / (count - 1);
    const a = i * 2.39996 + (rng() - 0.5) * 0.5;
    const young = Math.pow(1 - age, 1.35);
    const length = lengthScale * (0.92 + 0.28 * young) + (rng() - 0.5) * 0.3;
    const width = length * (0.44 + 0.08 * young) * (0.9 + rng() * 0.2);
    // 外倾：年轻叶接近直立（lean 小、droop 小），老叶外展下垂（lean 大、droop 大）。
    const lean = leanMax * actAge(age, rng) * 0.72 + 0.12;
    const droop = droopMax * (0.35 + 0.65 * age) * (0.86 + rng() * 0.28);
    const q = quatMul(quatYawY(a), quatAxisAngle(1, 0, 0, lean));
    addCard(builder, {
      cell,
      height: length,
      width,
      segments,
      quat: q,
      position: [0, 0.06, 0],
      forwardBend: droop * 0.72,
      lean: 0,
      taperTop: 0.72,
      waist: 0.06,
      swayBase: 0.04 + 0.03 * age,
      swayTip: 0.68 + 0.32 * Math.sin(Math.PI * Math.min(1, 0.25 + age * 0.8)),
      upNormal: 0.42,
      shadeBase: 0.56 + 0.08 * (1 - age),
      shadeTip: 0.96 + 0.04 * young,
    });
  }
  return finishMesh(builder);
}

function actAge(age: number, rng: () => number): number {
  return Math.pow(age, 0.85) * (0.78 + rng() * 0.44);
}

export interface ClusterCardSpec {
  cell: FoliageCellName;
  yaw: number;
  /** 外倾角（弧度，顶部向本地 +Z 倾；0 竖直）。 */
  lean?: number;
  height: number;
  width: number;
  /** 沿高度的前弯（高度倍数）。 */
  forwardBend?: number;
  segments?: number;
  swayBase?: number;
  swayTip?: number;
  shadeBase?: number;
  shadeTip?: number;
  uvStart?: number;
  uvEnd?: number;
  /** 根部平面偏移。 */
  offsetX?: number;
  offsetZ?: number;
  upNormal?: number;
}

/** 交叉叶簇模板：多张卡片绕 Y 交叉（每张独立高度/朝向/明暗，营造蓬松灌丛）。 */
export function buildClusterTemplate(
  atlas: CoastFoliageAtlas,
  specs: ClusterCardSpec[],
): FoliageMeshData {
  const builder = createMeshBuilder();
  for (const spec of specs) {
    const cell = atlas.cells[spec.cell];
    const q = quatEulerYawTilt(spec.yaw, spec.lean ?? 0);
    addCard(builder, {
      cell,
      height: spec.height,
      width: spec.width,
      segments: spec.segments ?? 3,
      quat: q,
      position: [spec.offsetX ?? 0, -0.04, spec.offsetZ ?? 0],
      forwardBend: spec.forwardBend ?? 0.1,
      taperTop: 0.84,
      waist: 0.08,
      swayBase: spec.swayBase ?? 0.03,
      swayTip: spec.swayTip ?? 0.92,
      upNormal: spec.upNormal ?? 0.6,
      shadeBase: spec.shadeBase ?? 0.56,
      shadeTip: spec.shadeTip ?? 1.0,
      uvStart: spec.uvStart,
      uvEnd: spec.uvEnd,
    });
  }
  return finishMesh(builder);
}

/** 默认近/远叶簇模板集合（按物种）。 */
export function buildFoliageTemplates(atlas: CoastFoliageAtlas): Record<string, FoliageMeshData> {
  const rng = rngStream(54821);
  const jitterYaw = (base: number): number => base + (rng() - 0.5) * 0.36;
  const bushNear = buildClusterTemplate(atlas, [
    {
      cell: "bushSpray",
      yaw: jitterYaw(0.0),
      lean: 0.1,
      height: 1.15,
      width: 1.42,
      segments: 4,
      forwardBend: 0.16,
    },
    {
      cell: "bushSpray",
      yaw: jitterYaw(1.23),
      lean: 0.24,
      height: 1.0,
      width: 1.3,
      segments: 4,
      forwardBend: 0.2,
      shadeBase: 0.52,
    },
    {
      cell: "broadLeaf",
      yaw: jitterYaw(2.47),
      lean: 0.16,
      height: 0.92,
      width: 1.25,
      segments: 4,
      forwardBend: 0.14,
      shadeBase: 0.5,
    },
    {
      cell: "uplandTwig",
      yaw: jitterYaw(3.64),
      lean: 0.28,
      height: 1.08,
      width: 1.3,
      segments: 4,
      forwardBend: 0.18,
      shadeBase: 0.54,
    },
    {
      cell: "bougainvillea",
      yaw: jitterYaw(5.05),
      lean: 0.2,
      height: 0.82,
      width: 1.35,
      segments: 3,
      forwardBend: 0.16,
      shadeBase: 0.74,
      shadeTip: 1.08,
    },
  ]);
  const bushFar = buildClusterTemplate(atlas, [
    {
      cell: "bushSpray",
      yaw: 0.1,
      lean: 0.16,
      height: 1.12,
      width: 1.45,
      segments: 2,
      forwardBend: 0.16,
    },
    {
      cell: "bushSpray",
      yaw: 1.65,
      lean: 0.18,
      height: 1.0,
      width: 1.4,
      segments: 2,
      forwardBend: 0.16,
      shadeBase: 0.52,
    },
  ]);
  const seaGrapeNear = buildClusterTemplate(atlas, [
    {
      cell: "seaGrape",
      yaw: jitterYaw(0.1),
      lean: 0.12,
      height: 1.08,
      width: 1.42,
      segments: 4,
      forwardBend: 0.16,
    },
    {
      cell: "seaGrape",
      yaw: jitterYaw(1.31),
      lean: 0.26,
      height: 0.94,
      width: 1.32,
      segments: 4,
      forwardBend: 0.2,
      shadeBase: 0.52,
    },
    {
      cell: "seaGrape",
      yaw: jitterYaw(2.62),
      lean: 0.18,
      height: 0.86,
      width: 1.3,
      segments: 3,
      forwardBend: 0.18,
      shadeBase: 0.56,
    },
    {
      cell: "broadLeaf",
      yaw: jitterYaw(3.9),
      lean: 0.22,
      height: 0.8,
      width: 1.2,
      segments: 3,
      forwardBend: 0.14,
      shadeBase: 0.48,
    },
    {
      cell: "bougainvillea",
      yaw: jitterYaw(5.2),
      lean: 0.24,
      height: 0.78,
      width: 1.3,
      segments: 3,
      forwardBend: 0.16,
      shadeBase: 0.76,
      shadeTip: 1.1,
    },
  ]);
  const seaGrapeFar = buildClusterTemplate(atlas, [
    {
      cell: "seaGrape",
      yaw: 0.12,
      lean: 0.18,
      height: 1.06,
      width: 1.42,
      segments: 2,
      forwardBend: 0.16,
    },
    {
      cell: "seaGrape",
      yaw: 1.6,
      lean: 0.2,
      height: 0.92,
      width: 1.32,
      segments: 2,
      forwardBend: 0.16,
      shadeBase: 0.52,
    },
  ]);
  const grassNear = buildClusterTemplate(atlas, [
    {
      cell: "duneGrass",
      yaw: jitterYaw(0.0),
      lean: 0.14,
      height: 1.0,
      width: 0.78,
      segments: 4,
      forwardBend: 0.24,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.7,
      shadeTip: 1.08,
    },
    {
      cell: "duneGrass",
      yaw: jitterYaw(1.05),
      lean: 0.22,
      height: 0.88,
      width: 0.68,
      segments: 4,
      forwardBend: 0.28,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.66,
      shadeTip: 1.0,
    },
    {
      cell: "duneGrass",
      yaw: jitterYaw(2.1),
      lean: 0.18,
      height: 0.92,
      width: 0.72,
      segments: 4,
      forwardBend: 0.22,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.62,
      shadeTip: 0.96,
    },
    {
      cell: "duneGrass",
      yaw: jitterYaw(3.14),
      lean: 0.1,
      height: 0.8,
      width: 0.6,
      segments: 3,
      forwardBend: 0.2,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.68,
      shadeTip: 1.04,
    },
  ]);
  const grassFar = buildClusterTemplate(atlas, [
    {
      cell: "duneGrass",
      yaw: 0.1,
      lean: 0.16,
      height: 0.95,
      width: 0.88,
      segments: 2,
      forwardBend: 0.22,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.66,
      shadeTip: 1.0,
    },
    {
      cell: "duneGrass",
      yaw: 1.5,
      lean: 0.2,
      height: 0.85,
      width: 0.78,
      segments: 2,
      forwardBend: 0.22,
      swayBase: 0.03,
      swayTip: 0.98,
      shadeBase: 0.62,
      shadeTip: 0.96,
    },
  ]);
  const bougainvillea = buildClusterTemplate(atlas, [
    {
      cell: "bougainvillea",
      yaw: jitterYaw(0.0),
      lean: 0.12,
      height: 1.0,
      width: 1.38,
      segments: 3,
      forwardBend: 0.16,
      shadeBase: 0.8,
      shadeTip: 1.12,
    },
    {
      cell: "bougainvillea",
      yaw: jitterYaw(1.57),
      lean: 0.24,
      height: 0.9,
      width: 1.3,
      segments: 3,
      forwardBend: 0.18,
      shadeBase: 0.76,
      shadeTip: 1.06,
    },
    {
      cell: "broadLeaf",
      yaw: jitterYaw(3.14),
      lean: 0.16,
      height: 0.86,
      width: 1.22,
      segments: 3,
      forwardBend: 0.14,
      shadeBase: 0.56,
      shadeTip: 0.94,
    },
  ]);
  const bougainvilleaFar = buildClusterTemplate(atlas, [
    {
      cell: "bougainvillea",
      yaw: 0.1,
      lean: 0.2,
      height: 0.98,
      width: 1.34,
      segments: 2,
      forwardBend: 0.16,
      shadeBase: 0.78,
      shadeTip: 1.08,
    },
    {
      cell: "bougainvillea",
      yaw: 1.6,
      lean: 0.22,
      height: 0.86,
      width: 1.26,
      segments: 2,
      forwardBend: 0.16,
      shadeBase: 0.74,
      shadeTip: 1.02,
    },
  ]);
  const canopyNear = buildClusterTemplate(atlas, [
    {
      cell: "canopySpray",
      yaw: jitterYaw(0.0),
      lean: 0.2,
      height: 1.28,
      width: 1.5,
      segments: 4,
      forwardBend: 0.18,
    },
    {
      cell: "canopySpray",
      yaw: jitterYaw(1.45),
      lean: 0.3,
      height: 1.12,
      width: 1.4,
      segments: 4,
      forwardBend: 0.2,
      shadeBase: 0.52,
    },
    {
      cell: "canopySpray",
      yaw: jitterYaw(2.95),
      lean: 0.24,
      height: 1.0,
      width: 1.36,
      segments: 3,
      forwardBend: 0.16,
      shadeBase: 0.58,
    },
    {
      cell: "broadLeaf",
      yaw: jitterYaw(4.4),
      lean: 0.26,
      height: 1.04,
      width: 1.35,
      segments: 3,
      forwardBend: 0.16,
      shadeBase: 0.5,
    },
  ]);
  const canopyFar = buildClusterTemplate(atlas, [
    {
      cell: "canopySpray",
      yaw: 0.1,
      lean: 0.24,
      height: 1.3,
      width: 1.55,
      segments: 2,
      forwardBend: 0.18,
    },
    {
      cell: "canopySpray",
      yaw: 1.7,
      lean: 0.28,
      height: 1.1,
      width: 1.4,
      segments: 2,
      forwardBend: 0.18,
      shadeBase: 0.52,
    },
  ]);
  const uplandNear = buildClusterTemplate(atlas, [
    {
      cell: "uplandTwig",
      yaw: jitterYaw(0.05),
      lean: 0.14,
      height: 1.18,
      width: 1.3,
      segments: 4,
      forwardBend: 0.16,
    },
    {
      cell: "uplandTwig",
      yaw: jitterYaw(1.55),
      lean: 0.26,
      height: 1.0,
      width: 1.2,
      segments: 3,
      forwardBend: 0.18,
      shadeBase: 0.54,
    },
    {
      cell: "canopySpray",
      yaw: jitterYaw(3.1),
      lean: 0.18,
      height: 1.05,
      width: 1.25,
      segments: 3,
      forwardBend: 0.15,
      shadeBase: 0.6,
    },
  ]);
  const uplandFar = buildClusterTemplate(atlas, [
    {
      cell: "uplandTwig",
      yaw: 0.1,
      lean: 0.18,
      height: 1.14,
      width: 1.34,
      segments: 2,
      forwardBend: 0.16,
    },
    {
      cell: "uplandTwig",
      yaw: 1.6,
      lean: 0.2,
      height: 1.0,
      width: 1.22,
      segments: 2,
      forwardBend: 0.16,
      shadeBase: 0.54,
    },
  ]);
  return {
    bushNear,
    bushFar,
    seaGrapeNear,
    seaGrapeFar,
    grassNear,
    grassFar,
    uplandNear,
    uplandFar,
    bougainvilleaNear: bougainvillea,
    bougainvilleaFar,
    canopyNear,
    canopyFar,
  };
}

/** 棕榈冠层近/远两套 LOD 模板（共享实例记录）。 */
export function buildPalmCrownLods(atlas: CoastFoliageAtlas): {
  near: FoliageMeshData;
  far: FoliageMeshData;
} {
  return {
    near: buildPalmCrownTemplate(atlas, { fronds: 18, segments: 4, seed: 13076, lengthScale: 4.2 }),
    far: buildPalmCrownTemplate(atlas, {
      fronds: 10,
      segments: 2,
      seed: 13076,
      lengthScale: 4.3,
      leanMax: 1.1,
      droopMax: 1.1,
    }),
  };
}

// ---- instance packing --------------------------------------------------------

export interface FoliageInstanceInput {
  positions: number[];
  scales: number[];
  quats: number[];
  bends?: number[];
  seeds?: number[];
  tints?: number[];
}

/** 打包 CompactScatterRecord（32B/实例）：quat 全向旋转 + tint/bend8/seed8。 */
export function packFoliageInstances(input: FoliageInstanceInput): {
  records: ArrayBuffer;
  count: number;
} {
  const count = Math.floor(input.positions.length / 3);
  const tints =
    input.tints && input.tints.length >= count * 3
      ? Float32Array.from(input.tints.slice(0, count * 3))
      : null;
  const seeds =
    input.seeds && input.seeds.length >= count
      ? Float32Array.from(input.seeds.slice(0, count))
      : undefined;
  const bends =
    input.bends && input.bends.length >= count
      ? Float32Array.from(input.bends.slice(0, count))
      : 0.12;
  const records = packCompactScatterFlat({
    count,
    positions: Float32Array.from(input.positions.slice(0, count * 3)),
    scales: Float32Array.from(input.scales.slice(0, count)),
    quats: Float32Array.from(input.quats.slice(0, count * 4)),
    bends,
    seeds,
    tints,
  });
  return { records, count };
}

export interface FoliageMaterialOptions {
  id: string;
  wind?: number;
  windFreq?: number;
  roughness?: number;
  alphaCutoff?: number;
}

/** 引擎原生叶片材质输入：alpha-cutout 双面 + 共享叶片图集（raw rgba，sRGB）。 */
export function foliageMaterialInput(
  atlas: CoastFoliageAtlas,
  options: FoliageMaterialOptions,
): Record<string, unknown> {
  return {
    id: options.id,
    name: options.id,
    color: [1, 1, 1],
    roughness: options.roughness ?? 0.66,
    metallic: 0,
    opacity: 1,
    alphaMode: "MASK",
    alphaCutoff: options.alphaCutoff ?? 0.42,
    doubleSided: true,
    baseColorTexture: foliageAtlasTextureSource(atlas),
    wind: options.wind ?? 0.42,
    windFreq: options.windFreq ?? 1.15,
  };
}

export interface FoliageScatterLayerOptions {
  id: string;
  mesh: FoliageMeshData;
  material: Record<string, unknown>;
  records: ArrayBuffer;
  count: number;
  castShadow: boolean;
  minDistance?: number;
  maxDistance?: number;
  rangeFromOrigin?: boolean;
  leafLighting?: boolean;
  receiveSkyMap?: boolean;
  pickId?: number;
}

/** 组装 RenderScatterInput 条目（供 RoomRenderer 注入初始场景 scatterLayers）。 */
export function foliageScatterLayer(options: FoliageScatterLayerOptions): Record<string, unknown> {
  const layer: Record<string, unknown> = {
    id: options.id,
    name: options.id,
    mesh: options.mesh,
    material: options.material,
    records: options.records,
    count: options.count,
    castShadow: options.castShadow,
    leafLighting: options.leafLighting !== false,
    visible: true,
  };
  if (options.minDistance && options.minDistance > 0) layer.minDistance = options.minDistance;
  if (options.maxDistance !== undefined) layer.maxDistance = options.maxDistance;
  if (options.rangeFromOrigin) layer.rangeFromOrigin = true;
  if (options.receiveSkyMap === false) layer.receiveSkyMap = false;
  if (options.pickId !== undefined) layer.pickId = options.pickId;
  return layer;
}

/** 诊断统计快照（供 data-room-foliage 与测试使用）。 */
export interface CoastFoliageStats {
  layers: number;
  nearInstances: number;
  farInstances: number;
  instances: number;
  triangles: number;
  species: string;
}
