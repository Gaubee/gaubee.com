import {
  buildCoastCloudForest,
  buildCoastCoastalTree,
  buildCoastPalmTrunk,
  coastPalmCrownAnchor,
  type CoastPlantGeometry,
} from "./coast-flora";
import {
  buildFoliageTemplates,
  buildPalmCrownLods,
  foliageMaterialInput,
  foliageScatterLayer,
  packFoliageInstances,
  quatEulerYawTilt,
  type CoastFoliageStats,
  type FoliageMeshData,
} from "./coast-foliage";
import { createCoastFoliageAtlas } from "./coast-foliage-atlas";
import { FieldMaterial } from "./coast-materials";
import { buildCoastPier, coastPierDistance } from "./coast-pier";
import { buildCoastRock, type CoastRockGeometry } from "./coast-rocks";
import { COAST_SHOAL_COUNT } from "./coast-shoal";
import { buildCoastTerrain, coastHeightAt, SEA_LEVEL } from "./coast-terrain";
import {
  boundsFromPositions,
  boxFromMinMax,
  extractFrustumPlanes,
  frustumIntersectsAabb,
  type FrustumBox,
} from "./frustum";
/**
 * 融合海岸世界（单一场景、单一 WebGPU 画布）：
 * 由 Ultra Water v2.0.3（MIT）真实岛屿地形、玄武岩礁石、瀑布岩柱、钓鱼栈桥、
 * 密植热带植被与鱼群组成，与书房露台处于同一个 @gelatin/engine 场景。
 * 海面使用引擎内置三阶 iFFT 海面 + 岸线水深烘焙（破浪、浅水色、湿沙、焦散）。
 * 顶点色经手写字段材质（FieldMaterial）进入 PBR 片元，风摆由 `sway` 属性驱动。
 */
import { BufferGeometry, Float32BufferAttribute } from "./gelatin-geometry";
import { MeshStandardMaterial } from "./gelatin-materials";
import { Euler, Matrix4, Quaternion, Vector3 } from "./gelatin-math";
import { Group, Mesh, type AnyMaterial } from "./gelatin-scene";
import { VILLA_FOOTPRINT } from "./room-layout";

interface DisposableSet {
  geometries: BufferGeometry[];
  materials: AnyMaterial[];
}

export interface CoastSceneStats {
  terrainTriangles: number;
  rockCount: number;
  palmCount: number;
  bushCount: number;
  treeCount: number;
  fishCount: number;
}

export interface CoastCullStats {
  chunkCount: number;
  visibleChunks: number;
  totalTriangles: number;
  visibleTriangles: number;
}

export interface CoastScene {
  root: Group;
  water: Mesh;
  update(time: number, dt: number): void;
  /** CPU 视锥分块剔除：按相机 viewProjection 更新各分块可见性（含阴影安全边距）。 */
  updateCull(viewProjection: ArrayLike<number>, margin?: number): void;
  dispose(): void;
  stats: CoastSceneStats;
  cull: CoastCullStats;
  /** 写实叶片卡片散射层（RenderScatterInput[]，供 RoomRenderer 注入初始场景）。 */
  scatterLayers: Record<string, unknown>[];
  /** 叶片散射统计（诊断 data-room-foliage）。 */
  foliage: CoastFoliageStats;
}

// ---- geometry merge helpers -------------------------------------------------
interface GeometryPart {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  colors?: ArrayLike<number>;
  uvs?: ArrayLike<number>;
  indices: ArrayLike<number>;
  /** 风摆权重（0..1），合并进 `sway` 属性。 */
  sway?: ArrayLike<number>;
  matrix?: Matrix4;
}

function normalMatrixFor(m: Matrix4): Float32Array {
  const e = m.elements;
  const a = e[0]!,
    b = e[4]!,
    c = e[8]!;
  const d = e[1]!,
    f = e[5]!,
    g = e[9]!;
  const h = e[2]!,
    i = e[6]!,
    j = e[10]!;
  const det = a * (f * j - g * i) - b * (d * j - g * h) + c * (d * i - f * h) || 1;
  const inv = 1 / det;
  return new Float32Array([
    (f * j - g * i) * inv,
    (g * h - d * j) * inv,
    (d * i - f * h) * inv,
    (c * i - b * j) * inv,
    (a * j - c * h) * inv,
    (b * h - a * i) * inv,
    (b * g - c * f) * inv,
    (c * d - a * g) * inv,
    (a * f - b * d) * inv,
  ]);
}

function mergeParts(parts: GeometryPart[]): BufferGeometry {
  let vertexCount = 0;
  let indexCount = 0;
  let hasColors = false;
  let hasUvs = false;
  let hasSway = false;
  for (const part of parts) {
    vertexCount += part.positions.length / 3;
    indexCount += part.indices.length;
    if (part.colors) hasColors = true;
    if (part.uvs) hasUvs = true;
    if (part.sway) hasSway = true;
  }
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = hasColors ? new Float32Array(vertexCount * 3) : null;
  const uvs = hasUvs ? new Float32Array(vertexCount * 2) : null;
  const sway = hasSway ? new Float32Array(vertexCount) : null;
  const indices = new Uint32Array(indexCount);
  let vOut = 0;
  let iOut = 0;
  for (const part of parts) {
    const count = part.positions.length / 3;
    const e = part.matrix?.elements;
    const nm = part.matrix ? normalMatrixFor(part.matrix) : null;
    for (let k = 0; k < count; k += 1) {
      const x = part.positions[k * 3]!;
      const y = part.positions[k * 3 + 1]!;
      const z = part.positions[k * 3 + 2]!;
      const dst = (vOut + k) * 3;
      if (e) {
        positions[dst] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
        positions[dst + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
        positions[dst + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
      } else {
        positions[dst] = x;
        positions[dst + 1] = y;
        positions[dst + 2] = z;
      }
      const nx = part.normals[k * 3]!;
      const ny = part.normals[k * 3 + 1]!;
      const nz = part.normals[k * 3 + 2]!;
      let tx = nx;
      let ty = ny;
      let tz = nz;
      if (nm) {
        tx = nm[0]! * nx + nm[1]! * ny + nm[2]! * nz;
        ty = nm[3]! * nx + nm[4]! * ny + nm[5]! * nz;
        tz = nm[6]! * nx + nm[7]! * ny + nm[8]! * nz;
        const l = Math.hypot(tx, ty, tz) || 1;
        tx /= l;
        ty /= l;
        tz /= l;
      }
      normals[dst] = tx;
      normals[dst + 1] = ty;
      normals[dst + 2] = tz;
      if (colors) {
        if (part.colors) {
          colors[dst] = part.colors[k * 3] ?? 1;
          colors[dst + 1] = part.colors[k * 3 + 1] ?? 1;
          colors[dst + 2] = part.colors[k * 3 + 2] ?? 1;
        } else {
          colors[dst] = 1;
          colors[dst + 1] = 1;
          colors[dst + 2] = 1;
        }
      }
      if (uvs) {
        uvs[(vOut + k) * 2] = part.uvs?.[k * 2] ?? 0;
        uvs[(vOut + k) * 2 + 1] = part.uvs?.[k * 2 + 1] ?? 0;
      }
      if (sway) sway[vOut + k] = part.sway?.[k] ?? 0;
    }
    for (let k = 0; k < part.indices.length; k += 1) {
      indices[iOut++] = part.indices[k]! + vOut;
    }
    vOut += count;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  if (uvs) geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  if (sway) geometry.setAttribute("sway", new Float32BufferAttribute(sway, 1));
  geometry.setIndex(indices);
  return geometry;
}

interface TilePartition {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array | null;
  uvs: Float32Array | null;
  sway: Float32Array | null;
  indices: Uint32Array;
}

function partitionGeometry(source: BufferGeometry, tileSize: number): TilePartition[] {
  const posAttr = source.getAttribute("position");
  const nrmAttr = source.getAttribute("normal");
  const colAttr = source.getAttribute("color");
  const uvAttr = source.getAttribute("uv");
  const swayAttr = source.getAttribute("sway");
  const indexAttr = source.index;
  if (!posAttr) return [];
  const pos = posAttr.array as Float32Array;
  const nrm = nrmAttr?.array as Float32Array | undefined;
  const col = colAttr?.array as Float32Array | undefined;
  const uv = uvAttr?.array as Float32Array | undefined;
  const sway = swayAttr?.array as Float32Array | undefined;
  const indices = indexAttr ? (indexAttr.array as Uint32Array | Uint16Array) : null;
  const vertexCount = posAttr.count;
  const triangleCount = indexAttr ? indexAttr.count / 3 : vertexCount / 3;
  const buckets = new Map<string, number[][]>();
  for (let t = 0; t < triangleCount; t += 1) {
    const ia = indices ? indices[t * 3]! : t * 3;
    const ib = indices ? indices[t * 3 + 1]! : t * 3 + 1;
    const ic = indices ? indices[t * 3 + 2]! : t * 3 + 2;
    const cx = (pos[ia * 3]! + pos[ib * 3]! + pos[ic * 3]!) / 3;
    const cz = (pos[ia * 3 + 2]! + pos[ib * 3 + 2]! + pos[ic * 3 + 2]!) / 3;
    const key = `${Math.floor(cx / tileSize)}:${Math.floor(cz / tileSize)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push([ia, ib, ic]);
  }
  const partitions: TilePartition[] = [];
  for (const tris of buckets.values()) {
    const remap = new Map<number, number>();
    const outPos: number[] = [];
    const outNrm: number[] = [];
    const outCol: number[] = col ? [] : [];
    const outUv: number[] = uv ? [] : [];
    const outSway: number[] = sway ? [] : [];
    const outIdx: number[] = [];
    for (const tri of tris) {
      for (const old of tri) {
        let mapped = remap.get(old);
        if (mapped === undefined) {
          mapped = outPos.length / 3;
          remap.set(old, mapped);
          outPos.push(pos[old * 3]!, pos[old * 3 + 1]!, pos[old * 3 + 2]!);
          if (nrm) outNrm.push(nrm[old * 3]!, nrm[old * 3 + 1]!, nrm[old * 3 + 2]!);
          else outNrm.push(0, 1, 0);
          if (col) outCol.push(col[old * 3]!, col[old * 3 + 1]!, col[old * 3 + 2]!);
          if (uv) outUv.push(uv[old * 2]!, uv[old * 2 + 1]!);
          if (sway) outSway.push(sway[old]!);
        }
        outIdx.push(mapped);
      }
    }
    partitions.push({
      positions: new Float32Array(outPos),
      normals: new Float32Array(outNrm),
      colors: col ? new Float32Array(outCol) : null,
      uvs: uv ? new Float32Array(outUv) : null,
      sway: sway ? new Float32Array(outSway) : null,
      indices: new Uint32Array(outIdx),
    });
  }
  return partitions;
}

function partBounds(part: GeometryPart): FrustumBox {
  if (!part.matrix) return boundsFromPositions(part.positions);
  const e = part.matrix.elements;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  const pos = part.positions;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]!,
      y = pos[i + 1]!,
      z = pos[i + 2]!;
    const wx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    const wy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    const wz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;
  }
  if (!Number.isFinite(minX)) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  return boxFromMinMax([minX, minY, minZ], [maxX, maxY, maxZ]);
}

function groupPartsByTile(parts: GeometryPart[], tileSize: number): GeometryPart[][] {
  const buckets = new Map<string, GeometryPart[]>();
  for (const part of parts) {
    const bounds = partBounds(part);
    const cx = (bounds.min.x + bounds.max.x) / 2;
    const cz = (bounds.min.z + bounds.max.z) / 2;
    const key = `${Math.floor(cx / tileSize)}:${Math.floor(cz / tileSize)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(part);
  }
  return [...buckets.values()];
}

function transformMatrix(
  x: number,
  y: number,
  z: number,
  yaw: number,
  sx: number,
  sy: number,
  sz: number,
): Matrix4 {
  const q = new Quaternion().setFromEuler(new Euler(0, yaw, 0, "YXZ"));
  return new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(sx, sy, sz));
}

// ---- ocean clipmap grid -----------------------------------------------------
/** 径向极坐标海面网格：近岸致密、远处平滑放大到地平线。 */
function buildOceanGrid(): BufferGeometry {
  const spokes = 96;
  const rings = 84;
  const inner = 1.25;
  const outer = 2300;
  const ratio = Math.pow(outer / inner, 1 / (rings - 1));
  const vertexCount = 1 + spokes * rings;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const radii: number[] = [];
  for (let r = 0; r < rings; r += 1) radii.push(inner * Math.pow(ratio, r));
  positions[2] = 0;
  normals[1] = 1;
  for (let r = 0; r < rings; r += 1) {
    const radius = radii[r]!;
    for (let s = 0; s < spokes; s += 1) {
      const a = (s / spokes) * Math.PI * 2;
      const index = 1 + r * spokes + s;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      positions[index * 3] = x;
      positions[index * 3 + 1] = 0;
      positions[index * 3 + 2] = z;
      normals[index * 3 + 1] = 1;
      uvs[index * 2] = x / 40;
      uvs[index * 2 + 1] = z / 40;
    }
  }
  const indices: number[] = [];
  for (let s = 0; s < spokes; s += 1) {
    const next = (s + 1) % spokes;
    indices.push(0, 1 + s, 1 + next);
  }
  for (let r = 0; r < rings - 1; r += 1) {
    for (let s = 0; s < spokes; s += 1) {
      const next = (s + 1) % spokes;
      const a = 1 + r * spokes + s;
      const b = 1 + r * spokes + next;
      const c = 1 + (r + 1) * spokes + s;
      const d = 1 + (r + 1) * spokes + next;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(new Uint32Array(indices));
  return geometry;
}

function plantPart(data: CoastPlantGeometry, matrix?: Matrix4): GeometryPart {
  return {
    positions: data.positions,
    normals: data.normals,
    colors: data.colors,
    sway: data.sway,
    indices: data.indices,
    matrix,
  };
}

function rockPart(data: CoastRockGeometry, matrix?: Matrix4): GeometryPart {
  return {
    positions: data.positions,
    normals: data.normals,
    colors: data.colors,
    indices: data.indices,
    matrix,
  };
}

// ---- deterministic scatter helpers -----------------------------------------
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

interface Spot {
  x: number;
  z: number;
  r: number;
}

/** 别墅（含泳池/海滩楼梯）水平投影：树冠、灌木与礁石不得穿入。 */
const VILLA_BOX = VILLA_FOOTPRINT;

function pavilionConflict(x: number, z: number, radius: number): boolean {
  const dx = Math.max(0, VILLA_BOX.minX - x, x - VILLA_BOX.maxX);
  const dz = Math.max(0, VILLA_BOX.minZ - z, z - VILLA_BOX.maxZ);
  return Math.hypot(dx, dz) < radius;
}

function inPadZone(x: number, z: number, margin: number): boolean {
  return (
    x > VILLA_BOX.minX - margin &&
    x < VILLA_BOX.maxX + margin &&
    z > VILLA_BOX.minZ - margin &&
    z < VILLA_BOX.maxZ + margin
  );
}

// ---- scene assembly ---------------------------------------------------------
export function createCoastScene(options: {
  software: boolean;
  heightAt?: (x: number, z: number) => number;
}): CoastScene {
  const software = options.software;
  const heightAt = options.heightAt ?? coastHeightAt;
  const root = new Group();
  root.name = "fused-coast-study";
  const disposables: DisposableSet = { geometries: [], materials: [] };
  const trackGeometry = <T extends BufferGeometry>(g: T): T => {
    disposables.geometries.push(g);
    return g;
  };
  const trackMaterial = <T extends AnyMaterial>(m: T): T => {
    disposables.materials.push(m);
    return m;
  };

  // ---- terrain + beach + volcanic mountains --------------------------------
  const terrainData = buildCoastTerrain(software);
  const terrainGeometry = trackGeometry(terrainData.geometry);
  const terrainMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-terrain",
      roughness: 0.94,
      detail: { scale: 0.46, colorAmount: 0.3, roughness: 0.985, bump: 0.045 },
    }),
  );
  const chunkMeshes: Array<{
    mesh: Mesh;
    bounds: FrustumBox;
    triangles: number;
    castShadow: boolean;
  }> = [];
  const addChunkMesh = (
    name: string,
    geometry: BufferGeometry,
    material: AnyMaterial,
    castShadow: boolean,
    receiveShadow: boolean,
    bounds?: FrustumBox,
  ): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    root.add(mesh);
    const index = geometry.index;
    const pos = geometry.getAttribute("position");
    const triangles = index ? index.count / 3 : pos ? pos.count / 3 : 0;
    const geometryBounds = bounds ?? boundsFromPositions((pos?.array as Float32Array) ?? []);
    chunkMeshes.push({ mesh, bounds: geometryBounds, triangles, castShadow });
    return mesh;
  };

  for (const partition of partitionGeometry(terrainGeometry, 70)) {
    const geometry = trackGeometry(
      mergeParts([
        {
          positions: partition.positions,
          normals: partition.normals,
          colors: partition.colors ?? undefined,
          uvs: partition.uvs ?? undefined,
          indices: partition.indices,
        },
      ]),
    );
    addChunkMesh("ultra-water-terrain", geometry, terrainMaterial, false, true);
  }

  // ---- iFFT ocean clipmap surface ------------------------------------------
  const oceanGeometry = trackGeometry(buildOceanGrid());
  const oceanMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0x1b94a8,
      roughness: 0.07,
      metalness: 0,
      layer: "water",
      ior: 1.333,
    }),
  );
  const water = new Mesh(oceanGeometry, oceanMaterial);
  water.name = "ultra-water-ocean";
  water.castShadow = false;
  water.receiveShadow = false;
  water.frustumCulled = false;
  root.add(water);

  // ---- basalt sea stacks, reefs, waterfall crag and shore boulders ---------
  const rockSpecs: Array<{
    x: number;
    z: number;
    yaw: number;
    sx: number;
    sy: number;
    sz: number;
    kind: "hero" | "mid" | "small";
    /** 近景大礁石走 refineJoints 细分网格（上游 v2.0.3 buildForegroundRock 同款）。 */
    foreground?: boolean;
  }> = [
    // Twin Mokulua-style sea stacks out in the bay.
    { x: 30, z: 70, yaw: 0.4, sx: 10.5, sy: 12.5, sz: 9.0, kind: "hero", foreground: true },
    { x: 43, z: 78, yaw: 1.9, sx: 6.8, sy: 8.4, sz: 6.2, kind: "hero" },
    { x: -41, z: 63, yaw: 2.6, sx: 7.6, sy: 9.2, sz: 6.8, kind: "hero" },
    // Waterfall crag（左前海湾，岩顶承接瀑布水帘）。
    { x: -21.2, z: 27.5, yaw: 0.9, sx: 4.4, sy: 6.4, sz: 4.6, kind: "hero", foreground: true },
    // Nearshore rocks in the surf.
    { x: 18.9, z: 29.6, yaw: 0.8, sx: 3.4, sy: 2.0, sz: 2.8, kind: "mid" },
    { x: -15.5, z: 31, yaw: 2.1, sx: 2.7, sy: 1.8, sz: 2.3, kind: "mid" },
    { x: 7.5, z: 17.5, yaw: 0.2, sx: 1.35, sy: 0.9, sz: 1.1, kind: "small" },
    { x: -8.5, z: 21, yaw: 1.1, sx: 1.2, sy: 0.8, sz: 1.0, kind: "small" },
    { x: 23, z: 34, yaw: 0.6, sx: 2.4, sy: 1.4, sz: 2.0, kind: "mid" },
    { x: -25, z: 44, yaw: 2.4, sx: 3.2, sy: 2.0, sz: 2.6, kind: "mid" },
    // Beach-edge boulders framing the pavilion.
    { x: -13.2, z: 4.5, yaw: 0.4, sx: 1.1, sy: 0.75, sz: 0.9, kind: "small" },
    { x: 14.4, z: 6.2, yaw: 1.7, sx: 1.3, sy: 0.85, sz: 1.0, kind: "small" },
  ];
  const rockParts: GeometryPart[] = [];
  // 30 段 + refineJoints：原 22 段在近景海蚀柱剪影与裂缝上明显棱角化；
  // 近景双礁/瀑布岩柱用高细分 + refine 风化（缺口/岩台/空洞），其余提至 26/19/14。
  const rockForeground = software ? null : buildCoastRock(30, true, true);
  const rockHero = buildCoastRock(software ? 12 : 26, true);
  const rockMid = buildCoastRock(software ? 9 : 19, true);
  const rockSmall = buildCoastRock(software ? 7 : 14, true);
  for (const spec of rockSpecs) {
    const base =
      spec.foreground && rockForeground
        ? rockForeground
        : spec.kind === "hero"
          ? rockHero
          : spec.kind === "mid"
            ? rockMid
            : rockSmall;
    // 让礁石下半部埋在海床/沙地中，上半部破水而出成为醒目的海蚀柱。
    const y = SEA_LEVEL + spec.sy * 0.32;
    const matrix = transformMatrix(spec.x, y, spec.z, spec.yaw, spec.sx, spec.sy, spec.sz);
    rockParts.push(rockPart(base, matrix));
  }
  const rockMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-rock",
      roughness: 0.93,
      detail: { scale: 1.35, colorAmount: 0.3, roughness: 0.97, bump: 0.05 },
    }),
  );
  for (const bucket of groupPartsByTile(rockParts, 32)) {
    const geometry = trackGeometry(mergeParts(bucket));
    addChunkMesh("ultra-water-basalt-rocks", geometry, rockMaterial, true, true);
  }

  // ---- fishing pier (Ultra Water v2.0.3 pier blueprint, local curve) -------
  const pierData = buildCoastPier(heightAt, software);
  const pierMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-pier",
      roughness: 0.78,
      metallic: 0.02,
      doubleSided: true,
    }),
  );
  for (const partition of partitionGeometry(
    mergeParts([
      {
        positions: pierData.positions,
        normals: pierData.normals,
        colors: pierData.colors,
        indices: pierData.indices,
      },
    ]),
    8,
  )) {
    const geometry = trackGeometry(
      mergeParts([
        {
          positions: partition.positions,
          normals: partition.normals,
          colors: partition.colors ?? undefined,
          indices: partition.indices,
        },
      ]),
    );
    addChunkMesh("ultra-water-fishing-pier", geometry, pierMaterial, true, true);
  }

  // ---- dense tropical flora（ palms + understory + cloud forest ）----------
  // 阶段 1（2026-12-26）：植被改为 alpha-cutout 叶片卡片 + compact scatter 实例（引擎 leafLighting +
  // 4×MSAA 平滑 cutout + 原生 wSway 风摆 + 近/远距离环 LOD）；树干/枝干保留顶点色 FieldMaterial。
  const rng = createRng(0x51f15e);
  const foliageAtlas = createCoastFoliageAtlas();
  const foliageTemplates = buildFoliageTemplates(foliageAtlas);
  const palmCrowns = buildPalmCrownLods(foliageAtlas);
  // 树干：仅棕榈干（带根系）/ 海岸树干 / 云林树干（无多边形叶片）。
  const palmTrunkClose = buildCoastPalmTrunk(true, true);
  const palmTrunkMid = buildCoastPalmTrunk(true, false);
  const palmTrunkLow = buildCoastPalmTrunk(false, false);
  const coastalTrunkNear = software ? null : buildCoastCoastalTree(true, false);
  const coastalTrunkFar = buildCoastCoastalTree(false, false);
  const cloudTrunk0 = buildCoastCloudForest(0, false);
  const cloudTrunk1 = buildCoastCloudForest(1, false);
  const cloudTrunk2 = software ? null : buildCoastCloudForest(2, false);

  const nearFloraParts: GeometryPart[] = [];
  const farFloraParts: GeometryPart[] = [];
  const palmCrownAnchor = coastPalmCrownAnchor();

  // 散射实例收集器：每物种一份（位置/缩放/四元数/bend/seed/tint），近/远模板共享同一份记录。
  interface InstanceBucket {
    positions: number[];
    scales: number[];
    quats: number[];
    bends: number[];
    seeds: number[];
    tints: number[];
  }
  const makeBucket = (): InstanceBucket => ({
    positions: [],
    scales: [],
    quats: [],
    bends: [],
    seeds: [],
    tints: [],
  });
  const buckets = {
    palmNear: makeBucket(),
    palmFar: makeBucket(),
    bushNear: makeBucket(),
    bushFar: makeBucket(),
    seaGrapeNear: makeBucket(),
    seaGrapeFar: makeBucket(),
    bougainvilleaNear: makeBucket(),
    bougainvilleaFar: makeBucket(),
    grassNear: makeBucket(),
    grassFar: makeBucket(),
    uplandNear: makeBucket(),
    uplandFar: makeBucket(),
    canopyNear: makeBucket(),
    canopyFar: makeBucket(),
  };
  const pushInstance = (
    bucket: InstanceBucket,
    x: number,
    y: number,
    z: number,
    scale: number,
    quat: [number, number, number, number],
    bend: number,
    seed: number,
    tint: [number, number, number],
  ): void => {
    bucket.positions.push(x, y, z);
    bucket.scales.push(scale);
    bucket.quats.push(quat[0], quat[1], quat[2], quat[3]);
    bucket.bends.push(bend);
    bucket.seeds.push(seed);
    bucket.tints.push(tint[0], tint[1], tint[2]);
  };
  /** 叶色自然变化（暖绿/冷绿/黄绿），供 compact scatter RGB555 tint。 */
  const leafTintFor = (rand: () => number): [number, number, number] => {
    const k = rand();
    return [0.82 + 0.16 * k, 0.86 + 0.16 * rand(), 0.74 + 0.2 * (1 - k)];
  };

  let palmCount = 0;
  let bushCount = 0;
  let treeCount = 0;
  const occupied: Spot[] = [];

  const rockBlocked = (x: number, z: number, margin: number): boolean => {
    for (const spec of rockSpecs) {
      const radius = Math.max(spec.sx, spec.sz) * 0.92 + margin;
      if ((spec.x - x) ** 2 + (spec.z - z) ** 2 < radius * radius) return true;
    }
    return false;
  };
  const spotFree = (x: number, z: number, radius: number): boolean => {
    for (const spot of occupied) {
      const r = spot.r + radius;
      if ((spot.x - x) ** 2 + (spot.z - z) ** 2 < r * r) return false;
    }
    return true;
  };
  const slopeAt = (x: number, z: number): number => {
    const dx = Math.abs(heightAt(x + 1.2, z) - heightAt(x - 1.2, z)) / 2.4;
    const dz = Math.abs(heightAt(x, z + 1.2) - heightAt(x, z - 1.2)) / 2.4;
    return Math.hypot(dx, dz);
  };

  interface PlantOptions {
    minAbove?: number;
    maxAbove?: number;
    maxSlope?: number;
    padMargin?: number;
    pierMargin?: number;
    rockMargin?: number;
    /** 水平树冠半径（米）；缺省按模板类型与缩放估算。 */
    canopy?: number;
  }
  interface PlantKind {
    kind: "palm" | "bush" | "tree";
    /** 树干几何（可选；叶簇/树冠全为叶片卡片的植物用 null）。 */
    trunk?: CoastPlantGeometry | null;
    /** 卡片实例目标：`near` 或 `far` LOD 桶。 */
    cards?: { near: InstanceBucket; far: InstanceBucket } | null;
    /** 卡片本地原点相对地面的高度（默认 0）。 */
    cardLift?: number;
    /** 卡片水平随机偏移范围（米，默认 0）。 */
    cardJitter?: number;
    /** 卡片实例 bend 值（wind 弹性，默认 0.14）。 */
    bend?: number;
  }
  const placePlant = (
    spec: PlantKind,
    x: number,
    z: number,
    scale: number,
    yaw: number,
    sink: number,
    spacing: number,
    spotlight: boolean,
    opts: PlantOptions = {},
  ): boolean => {
    const ground = heightAt(x, z);
    const above = ground - SEA_LEVEL;
    const minAbove = opts.minAbove ?? 0.3;
    const maxAbove = opts.maxAbove ?? 16;
    if (above < minAbove || above > maxAbove) return false;
    if (inPadZone(x, z, opts.padMargin ?? 0.45)) return false;
    if (coastPierDistance(x, z) < (opts.pierMargin ?? 2.15)) return false;
    if (rockBlocked(x, z, opts.rockMargin ?? 0.5)) return false;
    const canopy =
      opts.canopy ??
      (spec.kind === "palm" ? scale * 7.15 : spec.kind === "tree" ? scale * 3.1 : scale * 2.3);
    if (pavilionConflict(x, z, canopy)) return false;
    if (slopeAt(x, z) > (opts.maxSlope ?? 1.05)) return false;
    if (spacing > 0 && !spotFree(x, z, spacing)) return false;
    occupied.push({ x, z, r: spacing });
    const y = ground - sink * scale;
    const heightScale = spec.kind === "palm" ? scale * (0.86 + rng() * 0.3) : scale;
    const target = spotlight ? nearFloraParts : farFloraParts;
    if (spec.trunk) {
      target.push(plantPart(spec.trunk, transformMatrix(x, y, z, yaw, scale, heightScale, scale)));
    }
    if (spec.cards) {
      const bucket = spotlight ? spec.cards.near : spec.cards.far;
      const jitter = spec.cardJitter ?? 0;
      const lift = spec.cardLift ?? 0;
      const bend = spec.bend ?? 0.14;
      const tint = leafTintFor(rng);
      const seed = rng();
      let cx = x;
      let cy = y;
      let cz = z;
      if (spec.kind === "palm" && spec.cardLift) {
        // 棕榈树冠挂在弯曲树干顶端（随 yaw/scale/heightScale 变换）。
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const ax = palmCrownAnchor[0] * scale;
        const az = palmCrownAnchor[2] * scale;
        cx = x + cos * ax + sin * az;
        cz = z - sin * ax + cos * az;
        cy = y + palmCrownAnchor[1] * heightScale;
        pushInstance(bucket, cx, cy, cz, scale, quatEulerYawTilt(yaw, 0), bend, seed, tint);
      } else {
        if (jitter > 0) {
          cx += (rng() - 0.5) * 2 * jitter;
          cz += (rng() - 0.5) * 2 * jitter;
        }
        // 卡片模板内部已含 -0.04 的根部下沉，这里只叠加局部抬升量（随 heightScale 缩放）。
        cy = ground - sink * scale + lift * heightScale;
        pushInstance(bucket, cx, cy, cz, scale, quatEulerYawTilt(yaw, 0), bend, seed, tint);
      }
    }
    if (spec.kind === "palm") palmCount += 1;
    else if (spec.kind === "bush") bushCount += 1;
    else treeCount += 1;
    return true;
  };

  const palmCards: PlantKind = {
    kind: "palm",
    cards: { near: buckets.palmNear, far: buckets.palmFar },
    cardLift: 1,
    bend: 0.1,
  };
  const bushCards: PlantKind = {
    kind: "bush",
    cards: { near: buckets.bushNear, far: buckets.bushFar },
  };
  const seaGrapeCards: PlantKind = {
    kind: "bush",
    cards: { near: buckets.seaGrapeNear, far: buckets.seaGrapeFar },
  };
  const bougainvilleaCards: PlantKind = {
    kind: "bush",
    cards: { near: buckets.bougainvilleaNear, far: buckets.bougainvilleaFar },
    bend: 0.16,
  };
  const grassCards: PlantKind = {
    kind: "bush",
    cards: { near: buckets.grassNear, far: buckets.grassFar },
    bend: 0.24,
  };
  const uplandCards: PlantKind = {
    kind: "tree",
    cards: { near: buckets.uplandNear, far: buckets.uplandFar },
    cardLift: 1.15,
    bend: 0.17,
  };
  const canopyTreeCards: PlantKind = {
    kind: "tree",
    cards: { near: buckets.canopyNear, far: buckets.canopyFar },
    cardLift: 1.35,
    bend: 0.16,
  };
  const cloudTreeCards: PlantKind = {
    kind: "tree",
    cards: { near: buckets.canopyNear, far: buckets.canopyFar },
    cardLift: 1.75,
    bend: 0.16,
  };

  // 1) Hero close palms framing the terrace and beach.
  const closePalmSpots: Array<[number, number, number]> = software
    ? [
        [-9.4, 6.1, 0.54],
        [11.6, -1.6, 0.66],
      ]
    : [
        [-9.4, 6.1, 0.54],
        [-11.2, 5.6, 0.66],
        [6.7, 6.1, 0.46],
        [-11.5, -2.4, 0.7],
        [12.9, -1.8, 0.68],
        [-15.6, -5.2, 0.74],
        [16.2, -7.6, 0.78],
      ];
  for (const [x, z, scale] of closePalmSpots) {
    placePlant(
      { ...palmCards, trunk: palmTrunkClose },
      x,
      z,
      scale,
      rng() * Math.PI * 2,
      0.02,
      1.5,
      true,
      {
        minAbove: 0.04,
        maxAbove: 12,
        maxSlope: 1.5,
        padMargin: 0.3,
        pierMargin: 2.1,
      },
    );
  }

  // 2) Mid palm groves around the beach flanks and behind the pavilion.
  const midTarget = software ? 8 : 26;
  let midPlaced = 0;
  for (let attempt = 0; attempt < 3200 && midPlaced < midTarget; attempt += 1) {
    const x = (rng() - 0.5) * 66;
    const z = -28 + rng() * 38;
    const scale = 0.5 + rng() * 0.34;
    if (
      placePlant(
        { ...palmCards, trunk: palmTrunkMid },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.03,
        2.0,
        true,
        {
          minAbove: 0.06,
          maxAbove: 11,
          maxSlope: 1.3,
          padMargin: 0.35,
          pierMargin: 2.2,
        },
      )
    )
      midPlaced += 1;
  }

  // 3) Low-poly palm grove on distant dunes and lower slopes.
  const lowTarget = software ? 52 : 140;
  let lowPlaced = 0;
  for (let attempt = 0; attempt < 5200 && lowPlaced < lowTarget; attempt += 1) {
    const x = (rng() - 0.5) * 160;
    const z = -66 + rng() * 90;
    const scale = 0.5 + rng() * 0.5;
    if (
      placePlant(
        { ...palmCards, trunk: palmTrunkLow },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.05,
        1.55,
        false,
        {
          minAbove: 0.08,
          maxAbove: 18,
          maxSlope: 1.3,
          padMargin: 0.35,
          pierMargin: 2.4,
        },
      )
    )
      lowPlaced += 1;
  }

  // 4) Dense littoral understory: fan thickets, sea grape and dune grass.
  const bushTarget = software ? 90 : 190;
  let bushPlaced = 0;
  for (let attempt = 0; attempt < 4500 && bushPlaced < bushTarget; attempt += 1) {
    const x = (rng() - 0.5) * 90;
    const z = -36 + rng() * 48;
    const scale = 0.55 + rng() * 0.72;
    const useBush = rng() < 0.58;
    if (
      placePlant(
        useBush ? bushCards : seaGrapeCards,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        0.52,
        true,
        {
          minAbove: 0.06,
          maxAbove: 12,
          maxSlope: 1.35,
          padMargin: 0.22,
          pierMargin: 2.15,
          rockMargin: 0.3,
          canopy: scale * 2.2,
        },
      )
    )
      bushPlaced += 1;
  }
  // Ensure the visible beach edge beside the deck is framed with greenery.
  // 滨岸前景灌丛：位于别墅足迹（VILLA_FOOTPRINT x±13.4 / z -15.2..19.2）之外的沙滩前沿与两翼。
  const foregroundClusters: Array<[number, number]> = [
    [-11.8, 21.0],
    [-7.6, 20.9],
    [-3.4, 21.2],
    [3.2, 21.1],
    [7.8, 20.9],
    [12.0, 21.2],
    [-14.8, 6.2],
    [-15.2, 0.6],
    [14.9, 5.8],
    [15.3, 0.2],
    [-13.9, 12.4],
    [14.2, 11.8],
  ];
  const foregroundCount = software ? 3 : 5;
  for (const [cx, cz] of foregroundClusters) {
    for (let i = 0; i < foregroundCount; i += 1) {
      const x = cx + (rng() - 0.5) * 1.5;
      const z = cz + (rng() - 0.5) * 1.3;
      const scale = 0.48 + rng() * 0.42;
      placePlant(
        rng() < 0.55 ? bushCards : seaGrapeCards,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        0.32,
        true,
        {
          minAbove: 0.04,
          maxAbove: 1.3,
          maxSlope: 1.05,
          padMargin: 0.16,
          pierMargin: 2.0,
          rockMargin: 0.22,
          canopy: scale * 2.1,
        },
      );
    }
  }
  // 露台/沙滩前沿三角梅（开花灌木，补充生境色彩）。
  const bougainvilleaSpots: Array<[number, number, number]> = software
    ? [
        [-8.0, 21.6, 0.5],
        [8.0, 21.5, 0.52],
      ]
    : [
        [-8.2, 21.5, 0.52],
        [8.1, 21.4, 0.5],
        [-14.9, 8.2, 0.44],
        [15.0, 7.8, 0.46],
        [-18.4, -11.6, 0.75],
        [20.2, -12.4, 0.78],
      ];
  for (const [x, z, scale] of bougainvilleaSpots) {
    placePlant(bougainvilleaCards, x, z, scale, rng() * Math.PI * 2, 0.02, 0.42, true, {
      minAbove: 0.04,
      maxAbove: 14,
      maxSlope: 1.2,
      padMargin: 0.16,
      pierMargin: 2.05,
      rockMargin: 0.24,
      canopy: scale * 2.0,
    });
  }
  const uplandTarget = software ? 18 : 64;
  let uplandPlaced = 0;
  for (let attempt = 0; attempt < 1800 && uplandPlaced < uplandTarget; attempt += 1) {
    const x = (rng() - 0.5) * 120;
    const z = -56 + rng() * 48;
    const scale = 0.75 + rng() * 0.75;
    if (
      placePlant(uplandCards, x, z, scale, rng() * Math.PI * 2, 0.02, 1.0, false, {
        minAbove: 1.2,
        maxAbove: 22,
        maxSlope: 1.15,
        padMargin: 0.5,
        pierMargin: 2.5,
        canopy: scale * 2.8,
      })
    )
      uplandPlaced += 1;
  }
  // Dune grass clusters along the dry sand edge, clear of the deck and pier.
  const grassClusters: Array<[number, number]> = [
    [-13.0, 20.6],
    [-10.2, 21.4],
    [-6.0, 20.8],
    [-2.0, 21.4],
    [2.4, 21.0],
    [6.4, 20.7],
    [10.6, 21.3],
    [13.2, 20.8],
    [-14.2, 3.4],
    [-14.6, 10.2],
    [-14.4, 16.0],
    [-15.4, -3.0],
    [14.0, 3.0],
    [14.5, 9.6],
    [14.3, 15.8],
    [15.4, -3.2],
    [-14.6, 18.8],
    [14.8, 18.6],
  ];
  const nearGrassClusters = software ? grassClusters.slice(0, 5) : grassClusters;
  const bladesPerCluster = software ? 3 : 6;
  for (const [cx, cz] of nearGrassClusters) {
    for (let i = 0; i < bladesPerCluster; i += 1) {
      const x = cx + (rng() - 0.5) * 1.8;
      const z = cz + (rng() - 0.5) * 1.5;
      const scale = 0.62 + rng() * 0.58;
      placePlant(grassCards, x, z, scale, rng() * Math.PI * 2, 0.02, 0.22, true, {
        minAbove: 0.04,
        maxAbove: 1.6,
        maxSlope: 1.0,
        padMargin: 0.15,
        pierMargin: 2.0,
        rockMargin: 0.2,
        canopy: scale * 1.35,
      });
    }
  }
  const farGrassTarget = software ? 45 : 120;
  let farGrassPlaced = 0;
  for (let attempt = 0; attempt < 2800 && farGrassPlaced < farGrassTarget; attempt += 1) {
    const x = (rng() - 0.5) * 120;
    const z = -30 + rng() * 42;
    const scale = 0.65 + rng() * 0.85;
    if (
      placePlant(grassCards, x, z, scale, rng() * Math.PI * 2, 0.02, 0.55, false, {
        minAbove: 0.06,
        maxAbove: 14,
        maxSlope: 1.1,
        padMargin: 0.2,
        pierMargin: 2.15,
        canopy: scale * 1.7,
      })
    )
      farGrassPlaced += 1;
  }

  // 5) Coastal trees on slopes and the tropical cloud-forest canopy.
  const coastalNearTarget = software ? 4 : 14;
  let coastalNearPlaced = 0;
  for (let attempt = 0; attempt < 1600 && coastalNearPlaced < coastalNearTarget; attempt += 1) {
    const x = (rng() - 0.5) * 96;
    const z = -34 + rng() * 34;
    const scale = 0.95 + rng() * 0.55;
    if (
      placePlant(
        { ...canopyTreeCards, trunk: coastalTrunkNear },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.04,
        2.6,
        true,
        {
          minAbove: 1.4,
          maxAbove: 14,
          maxSlope: 1.15,
          padMargin: 1.3,
          pierMargin: 2.8,
        },
      )
    )
      coastalNearPlaced += 1;
  }
  const coastalFarTarget = software ? 12 : 30;
  let coastalFarPlaced = 0;
  for (let attempt = 0; attempt < 1800 && coastalFarPlaced < coastalFarTarget; attempt += 1) {
    const x = (rng() - 0.5) * 170;
    const z = -62 + rng() * 58;
    const scale = 1.05 + rng() * 0.75;
    if (
      placePlant(
        { ...canopyTreeCards, trunk: coastalTrunkFar },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.05,
        2.8,
        false,
        {
          minAbove: 1.8,
          maxAbove: 24,
          maxSlope: 1.25,
          padMargin: 1.4,
          pierMargin: 3.0,
        },
      )
    )
      coastalFarPlaced += 1;
  }
  if (cloudTrunk2) {
    // Two hero cloud-forest crowns on the slopes visible either side of the bay.
    const heroCloud: Array<[number, number, number]> = [
      [-19.6, -12.8, 0.82],
      [21.4, -13.6, 0.86],
    ];
    for (const [x, z, scale] of heroCloud) {
      placePlant(
        { ...cloudTreeCards, trunk: cloudTrunk2 },
        x,
        z,
        scale,
        0.4 + rng(),
        0.06,
        2.7,
        true,
        {
          minAbove: 2.2,
          maxAbove: 16,
          maxSlope: 1.1,
          padMargin: 1.8,
          pierMargin: 3.2,
        },
      );
    }
  }
  const cloud1Target = software ? 6 : 16;
  let cloud1Placed = 0;
  for (let attempt = 0; attempt < 1600 && cloud1Placed < cloud1Target; attempt += 1) {
    const x = (rng() - 0.5) * 150;
    const z = -64 + rng() * 50;
    const scale = 0.9 + rng() * 0.7;
    if (
      placePlant(
        { ...cloudTreeCards, trunk: cloudTrunk1 },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.07,
        3.0,
        true,
        {
          minAbove: 2.2,
          maxAbove: 28,
          maxSlope: 1.2,
          padMargin: 1.6,
          pierMargin: 3.1,
        },
      )
    )
      cloud1Placed += 1;
  }
  const cloud0Target = software ? 24 : 64;
  let cloud0Placed = 0;
  for (let attempt = 0; attempt < 2200 && cloud0Placed < cloud0Target; attempt += 1) {
    const x = (rng() - 0.5) * 240;
    const z = -88 + rng() * 84;
    const scale = 1.0 + rng() * 0.95;
    if (
      placePlant(
        { ...cloudTreeCards, trunk: cloudTrunk0 },
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.08,
        3.4,
        false,
        {
          minAbove: 2.4,
          maxAbove: 44,
          maxSlope: 1.35,
          padMargin: 1.8,
          pierMargin: 3.2,
        },
      )
    )
      cloud0Placed += 1;
  }

  // 树干/枝干合并网格仍用顶点色字段材质；叶片卡片走引擎 alpha-cutout + leafLighting 散射层。
  // 树皮纹理细节（噪声明暗/粗糙度/轻微凹凸）补回叶片卡片化后树干缺少的纵向纹理。
  const trunkMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-trunk",
      roughness: 0.9,
      detail: { scale: 3.4, colorAmount: 0.42, roughness: 0.96, bump: 0.018 },
    }),
  );
  for (const bucket of groupPartsByTile(nearFloraParts, 24)) {
    const geometry = trackGeometry(mergeParts(bucket));
    addChunkMesh("ultra-water-flora-near", geometry, trunkMaterial, true, true);
  }
  for (const bucket of groupPartsByTile(farFloraParts, 32)) {
    const geometry = trackGeometry(mergeParts(bucket));
    addChunkMesh("ultra-water-flora-far", geometry, trunkMaterial, false, true);
  }

  // ---- 写实叶片散射层（alpha-cutout + leafLighting + 距离环 LOD） --------------
  const leafMaterial = foliageMaterialInput(foliageAtlas, {
    id: "coast-foliage-leaf",
    wind: 0.42,
    windFreq: 1.15,
    roughness: 0.66,
    alphaCutoff: 0.42,
  });
  const scatterLayers: Record<string, unknown>[] = [];
  const LOD_RANGE = 38;
  const packedBuckets = new Map<InstanceBucket, { records: ArrayBuffer; count: number }>();
  const pushScatter = (
    id: string,
    mesh: FoliageMeshData,
    bucket: InstanceBucket,
    options: {
      castShadow: boolean;
      minDistance?: number;
      maxDistance?: number;
      rangeFromOrigin?: boolean;
      receiveSkyMap?: boolean;
    },
  ): number => {
    // 近层（无 minDistance 且未显式传 maxDistance=0）默认在 LOD_RANGE 处精确切换给同记录的远景层，避免重复实例。
    if (options.minDistance === undefined && options.maxDistance === undefined) {
      options = { ...options, maxDistance: LOD_RANGE, rangeFromOrigin: true };
    }
    if (bucket.positions.length === 0) return 0;
    let packed = packedBuckets.get(bucket);
    if (!packed) {
      packed = packFoliageInstances({
        positions: bucket.positions,
        scales: bucket.scales,
        quats: bucket.quats,
        bends: bucket.bends,
        seeds: bucket.seeds,
        tints: bucket.tints,
      });
      packedBuckets.set(bucket, packed);
    }
    scatterLayers.push(
      foliageScatterLayer({
        id,
        mesh,
        material: leafMaterial,
        records: packed.records,
        count: packed.count,
        castShadow: options.castShadow,
        minDistance: options.minDistance,
        maxDistance: options.maxDistance,
        rangeFromOrigin: options.rangeFromOrigin,
        receiveSkyMap: options.receiveSkyMap,
        leafLighting: true,
      }),
    );
    return packed.count;
  };
  // 近/远 LOD 共享同一份实例记录：近层 maxDistance = 远景层 minDistance（按实例原点精确切换）。
  // 棕榈冠层（two LODs）
  pushScatter("coast-palm-crown-near", palmCrowns.near, buckets.palmNear, {
    castShadow: true,
  });
  pushScatter("coast-palm-crown-far", palmCrowns.far, buckets.palmNear, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
    receiveSkyMap: false,
  });
  pushScatter("coast-palm-crown-far-all", palmCrowns.far, buckets.palmFar, {
    castShadow: false,
    maxDistance: 0,
    receiveSkyMap: false,
  });
  // 灌木 / 海葡萄 / 三角梅 / 沙丘草 / 高地灌木 / 冠层树冠（近/远 LOD）
  pushScatter("coast-bush-near", foliageTemplates.bushNear, buckets.bushNear, {
    castShadow: true,
  });
  pushScatter("coast-bush-far", foliageTemplates.bushFar, buckets.bushNear, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
  });
  pushScatter("coast-bush-far-all", foliageTemplates.bushFar, buckets.bushFar, {
    castShadow: false,
    maxDistance: 0,
  });
  pushScatter("coast-sea-grape-near", foliageTemplates.seaGrapeNear, buckets.seaGrapeNear, {
    castShadow: true,
  });
  pushScatter("coast-sea-grape-far", foliageTemplates.seaGrapeFar, buckets.seaGrapeNear, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
  });
  pushScatter("coast-sea-grape-far-all", foliageTemplates.seaGrapeFar, buckets.seaGrapeFar, {
    castShadow: false,
    maxDistance: 0,
  });
  pushScatter(
    "coast-bougainvillea-near",
    foliageTemplates.bougainvilleaNear,
    buckets.bougainvilleaNear,
    {
      castShadow: true,
    },
  );
  pushScatter(
    "coast-bougainvillea-far",
    foliageTemplates.bougainvilleaFar,
    buckets.bougainvilleaNear,
    {
      castShadow: false,
      minDistance: LOD_RANGE,
      rangeFromOrigin: true,
    },
  );
  pushScatter(
    "coast-bougainvillea-far-all",
    foliageTemplates.bougainvilleaFar,
    buckets.bougainvilleaFar,
    {
      castShadow: false,
      maxDistance: 0,
    },
  );
  pushScatter("coast-dune-grass-near", foliageTemplates.grassNear, buckets.grassNear, {
    castShadow: true,
  });
  pushScatter("coast-dune-grass-far", foliageTemplates.grassFar, buckets.grassNear, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
  });
  pushScatter("coast-dune-grass-far-all", foliageTemplates.grassFar, buckets.grassFar, {
    castShadow: false,
    maxDistance: 0,
  });
  // 高地灌木只投远景桶（spotlight=false）：按距离环 38m 内用中景模板、之外用远景模板。
  pushScatter("coast-upland-brush-near", foliageTemplates.uplandNear, buckets.uplandFar, {
    castShadow: false,
    rangeFromOrigin: true,
  });
  pushScatter("coast-upland-brush-far", foliageTemplates.uplandFar, buckets.uplandFar, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
  });
  pushScatter("coast-canopy-near", foliageTemplates.canopyNear, buckets.canopyNear, {
    castShadow: true,
  });
  pushScatter("coast-canopy-far", foliageTemplates.canopyFar, buckets.canopyNear, {
    castShadow: false,
    minDistance: LOD_RANGE,
    rangeFromOrigin: true,
    receiveSkyMap: false,
  });
  pushScatter("coast-canopy-far-all", foliageTemplates.canopyFar, buckets.canopyFar, {
    castShadow: false,
    maxDistance: 0,
    receiveSkyMap: false,
  });
  const bucketSize = (bucket: InstanceBucket): number => bucket.positions.length / 3;
  const nearInstances =
    bucketSize(buckets.palmNear) +
    bucketSize(buckets.bushNear) +
    bucketSize(buckets.seaGrapeNear) +
    bucketSize(buckets.bougainvilleaNear) +
    bucketSize(buckets.grassNear) +
    bucketSize(buckets.canopyNear);
  const farInstances =
    bucketSize(buckets.palmFar) +
    bucketSize(buckets.bushFar) +
    bucketSize(buckets.seaGrapeFar) +
    bucketSize(buckets.bougainvilleaFar) +
    bucketSize(buckets.grassFar) +
    bucketSize(buckets.uplandFar) +
    bucketSize(buckets.canopyFar);
  const foliageStats: CoastFoliageStats = {
    layers: scatterLayers.length,
    nearInstances,
    farInstances,
    instances: nearInstances + farInstances,
    triangles: scatterLayers.reduce((sum, layer) => {
      const mesh = layer.mesh as FoliageMeshData | undefined;
      return sum + (mesh ? mesh.indexCount / 3 : 0);
    }, 0),
    species: "palm-crown,fan-thicket,sea-grape,bougainvillea,dune-grass,upland-brush,canopy-spray",
  };

  // ---- reef fish schools（由 coast-animal-pass 自定义 WebGPU pass 绘制） ------
  const fishCount = COAST_SHOAL_COUNT;

  const stats: CoastSceneStats = {
    terrainTriangles: terrainData.triangleCount,
    rockCount: rockSpecs.length,
    palmCount,
    bushCount,
    treeCount,
    fishCount,
  };

  const cull: CoastCullStats = {
    chunkCount: chunkMeshes.length,
    visibleChunks: chunkMeshes.length,
    totalTriangles: chunkMeshes.reduce((sum, chunk) => sum + chunk.triangles, 0),
    visibleTriangles: chunkMeshes.reduce((sum, chunk) => sum + chunk.triangles, 0),
  };
  const frustumPlanes = new Float32Array(24);

  function updateCull(viewProjection: ArrayLike<number>, margin = 1.2): void {
    extractFrustumPlanes(viewProjection, frustumPlanes);
    let visibleChunks = 0;
    let visibleTriangles = 0;
    for (const chunk of chunkMeshes) {
      // 静态阴影投射者需要相机外保留安全边距，避免静态阴影贴图缺失可见阴影的投射者。
      const marginNow = chunk.castShadow ? Math.max(margin, 18) : margin;
      const visible = frustumIntersectsAabb(frustumPlanes, chunk.bounds, marginNow);
      chunk.mesh.visible = visible;
      if (visible) {
        visibleChunks += 1;
        visibleTriangles += chunk.triangles;
      }
    }
    cull.chunkCount = chunkMeshes.length;
    cull.visibleChunks = visibleChunks;
    cull.totalTriangles = chunkMeshes.reduce((sum, chunk) => sum + chunk.triangles, 0);
    cull.visibleTriangles = visibleTriangles;
  }

  // 静态几何与海底鱼群变换均已烘焙；动态鱼群在 WebGPU 自定义 pass 中按引擎时钟推进。
  function update(_time: number, _dt: number): void {}

  function dispose(): void {
    root.removeFromParent();
    for (const geometry of disposables.geometries) geometry.dispose();
    for (const material of disposables.materials) material.dispose();
  }

  return {
    root,
    water,
    update,
    updateCull,
    dispose,
    stats,
    cull,
    scatterLayers,
    foliage: foliageStats,
  };
}
