import {
  buildCoastBush,
  buildCoastCloudForest,
  buildCoastCoastalTree,
  buildCoastDuneGrass,
  buildCoastPalm,
  buildCoastSeaGrape,
  buildCoastUplandBrush,
  type CoastPlantGeometry,
} from "./coast-flora";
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
  // 2026-12-27 植被分布重排（用户反馈）：
  // - 沙滩（别墅沙盘、干沙滩与浅滩，高程 above < 1.5m）不再放置任何植物；
  // - 所有植被迁到别墅后方与两翼的内陆坡地（above >= 1.5m），并按高程加权：
  //   越高的坡面接受概率越大，高地灌木/云林密度明显高于低坡。
  const rng = createRng(0x51f15e);
  const palmClose = buildCoastPalm(true, true);
  const palmMid = buildCoastPalm(true, false);
  const palmLow = buildCoastPalm(false, false);
  const bushData = buildCoastBush(!software);
  const seaGrapeData = buildCoastSeaGrape(!software);
  // 上游 photo 版近景模板（detail=2）：露台边前景灌木/海葡萄使用密集分段与撕裂叶缘，避免低模观感。
  const bushNearData = software ? bushData : buildCoastBush(true, true);
  const seaGrapeNearData = software ? seaGrapeData : buildCoastSeaGrape(true, true);
  const grassNearData = buildCoastDuneGrass(true);
  const grassFarData = buildCoastDuneGrass(false);
  const uplandData = buildCoastUplandBrush(!software);
  const coastalNearData = buildCoastCoastalTree(true);
  const coastalFarData = buildCoastCoastalTree(false);
  const cloud1Data = buildCoastCloudForest(1);
  const cloud0Data = buildCoastCloudForest(0);
  const cloud2Data = software ? null : buildCoastCloudForest(2);

  const nearFloraParts: GeometryPart[] = [];
  const farFloraParts: GeometryPart[] = [];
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
  /** 海拔加权接受概率：低坡稀少，越高越密（0.16 → 1）。 */
  const altitudeBias = (above: number, minAbove: number, maxAbove: number): number => {
    const t = Math.min(1, Math.max(0, (above - minAbove) / Math.max(0.5, maxAbove - minAbove)));
    return 0.16 + 0.84 * Math.pow(t, 0.7);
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
  const placePlant = (
    template: CoastPlantGeometry,
    target: GeometryPart[],
    x: number,
    z: number,
    scale: number,
    yaw: number,
    sink: number,
    kind: "palm" | "bush" | "tree",
    spacing: number,
    spotlight: boolean,
    opts: PlantOptions = {},
  ): boolean => {
    const ground = heightAt(x, z);
    const above = ground - SEA_LEVEL;
    const minAbove = opts.minAbove ?? 1.5;
    const maxAbove = opts.maxAbove ?? 16;
    if (above < minAbove || above > maxAbove) return false;
    if (inPadZone(x, z, opts.padMargin ?? 0.45)) return false;
    if (coastPierDistance(x, z) < (opts.pierMargin ?? 2.15)) return false;
    if (rockBlocked(x, z, opts.rockMargin ?? 0.5)) return false;
    const canopy =
      opts.canopy ?? (kind === "palm" ? scale * 7.15 : kind === "tree" ? scale * 3.1 : scale * 2.3);
    if (pavilionConflict(x, z, canopy)) return false;
    if (slopeAt(x, z) > (opts.maxSlope ?? 1.05)) return false;
    if (spacing > 0 && !spotFree(x, z, spacing)) return false;
    const y = ground - sink * scale;
    const heightScale = kind === "palm" ? scale * (0.86 + rng() * 0.3) : scale;
    if (spotlight) {
      occupied.push({ x, z, r: spacing });
      nearFloraParts.push(
        plantPart(template, transformMatrix(x, y, z, yaw, scale, heightScale, scale)),
      );
    } else {
      occupied.push({ x, z, r: spacing });
      farFloraParts.push(
        plantPart(template, transformMatrix(x, y, z, yaw, scale, heightScale, scale)),
      );
    }
    if (kind === "palm") palmCount += 1;
    else if (kind === "bush") bushCount += 1;
    else treeCount += 1;
    return true;
  };

  /** 内陆坡地随机采样 + 海拔加权（zMin..zMax 位于别墅沙盘之后/山脚方向；两侧 xHalf 覆盖两翼坡地）。 */
  const sampleInland = (
    xHalf: number,
    zMin: number,
    zMax: number,
    minAbove: number,
    maxAbove: number,
  ): [number, number] | null => {
    const x = (rng() - 0.5) * 2 * xHalf;
    const z = zMin + rng() * (zMax - zMin);
    const above = heightAt(x, z) - SEA_LEVEL;
    if (above < minAbove || above > maxAbove) return null;
    if (rng() > altitudeBias(above, minAbove, maxAbove)) return null;
    return [x, z];
  };

  // 1) Hero close palms framing the terrace and hillside flanks (inland, above sand).
  const closePalmSpots: Array<[number, number, number]> = software
    ? [
        [-22, -14, 0.62],
        [22, -14, 0.62],
      ]
    : [
        [-22, -14, 0.62],
        [-24, -17, 0.68],
        [22, -14, 0.62],
        [24, -17, 0.68],
        [-28, -12, 0.72],
        [28, -12, 0.72],
        [-31, -21, 0.76],
      ];
  for (const [x, z, scale] of closePalmSpots) {
    placePlant(
      palmClose,
      nearFloraParts,
      x,
      z,
      scale,
      rng() * Math.PI * 2,
      0.02,
      "palm",
      1.5,
      true,
      {
        minAbove: 1.5,
        maxAbove: 14,
        maxSlope: 1.5,
        padMargin: 0.6,
        pierMargin: 2.1,
      },
    );
  }

  // 2) Mid palm groves on the inland slopes behind the villa and its flanks.
  const midTarget = software ? 8 : 28;
  let midPlaced = 0;
  for (let attempt = 0; attempt < 2600 && midPlaced < midTarget; attempt += 1) {
    const sample = sampleInland(72, -54, -16, 1.6, 15);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.5 + rng() * 0.34;
    if (
      placePlant(
        palmMid,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.03,
        "palm",
        2.0,
        true,
        {
          minAbove: 1.6,
          maxAbove: 15,
          maxSlope: 1.35,
          padMargin: 0.6,
          pierMargin: 2.2,
        },
      )
    )
      midPlaced += 1;
  }

  // 3) Low-poly palm grove on higher inland slopes (density rises with altitude).
  const lowTarget = software ? 50 : 132;
  let lowPlaced = 0;
  for (let attempt = 0; attempt < 3600 && lowPlaced < lowTarget; attempt += 1) {
    const sample = sampleInland(135, -98, -24, 2.2, 34);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.5 + rng() * 0.5;
    if (
      placePlant(
        palmLow,
        farFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.05,
        "palm",
        1.55,
        false,
        {
          minAbove: 2.2,
          maxAbove: 34,
          maxSlope: 1.35,
          padMargin: 0.5,
          pierMargin: 2.4,
        },
      )
    )
      lowPlaced += 1;
  }

  // 4) Dense littoral understory on the lower hillside just inland (never on the sand).
  const bushTarget = software ? 84 : 184;
  let bushPlaced = 0;
  for (let attempt = 0; attempt < 3600 && bushPlaced < bushTarget; attempt += 1) {
    const sample = sampleInland(76, -58, -16, 1.5, 13);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.55 + rng() * 0.72;
    const template = rng() < 0.58 ? bushData : seaGrapeData;
    if (
      placePlant(
        template,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        "bush",
        0.52,
        true,
        {
          minAbove: 1.5,
          maxAbove: 13,
          maxSlope: 1.35,
          padMargin: 0.5,
          pierMargin: 2.15,
          rockMargin: 0.3,
          canopy: scale * 2.2,
        },
      )
    )
      bushPlaced += 1;
  }

  // 5) Upland brush prefers higher slopes: alt-weighted sampling pushes density up-slope.
  const uplandTarget = software ? 22 : 82;
  let uplandPlaced = 0;
  for (let attempt = 0; attempt < 2400 && uplandPlaced < uplandTarget; attempt += 1) {
    const sample = sampleInland(118, -92, -22, 3.5, 38);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.75 + rng() * 0.75;
    if (
      placePlant(
        uplandData,
        farFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        "bush",
        1.0,
        false,
        {
          minAbove: 3.5,
          maxAbove: 38,
          maxSlope: 1.2,
          padMargin: 0.8,
          pierMargin: 2.5,
          canopy: scale * 2.8,
        },
      )
    )
      uplandPlaced += 1;
  }

  // 6) Dune grass only on the inland slope foot (no grass on the beach sand).
  const nearGrassTarget = software ? 18 : 56;
  let nearGrassPlaced = 0;
  for (let attempt = 0; attempt < 1200 && nearGrassPlaced < nearGrassTarget; attempt += 1) {
    const sample = sampleInland(62, -42, -16, 1.5, 7);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.62 + rng() * 0.58;
    if (
      placePlant(
        grassNearData,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        "bush",
        0.22,
        true,
        {
          minAbove: 1.5,
          maxAbove: 7,
          maxSlope: 1.1,
          padMargin: 0.45,
          pierMargin: 2.0,
          rockMargin: 0.2,
          canopy: scale * 1.35,
        },
      )
    )
      nearGrassPlaced += 1;
  }
  const farGrassTarget = software ? 45 : 120;
  let farGrassPlaced = 0;
  for (let attempt = 0; attempt < 2400 && farGrassPlaced < farGrassTarget; attempt += 1) {
    const sample = sampleInland(105, -78, -18, 1.8, 24);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.65 + rng() * 0.85;
    if (
      placePlant(
        grassFarData,
        farFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        "bush",
        0.55,
        false,
        {
          minAbove: 1.8,
          maxAbove: 24,
          maxSlope: 1.15,
          padMargin: 0.45,
          pierMargin: 2.15,
          canopy: scale * 1.7,
        },
      )
    )
      farGrassPlaced += 1;
  }

  // 7) Coastal trees on mid/high slopes, with altitude-weighted density.
  const coastalNearTarget = software ? 4 : 16;
  let coastalNearPlaced = 0;
  for (let attempt = 0; attempt < 1200 && coastalNearPlaced < coastalNearTarget; attempt += 1) {
    const sample = sampleInland(72, -46, -17, 2.4, 16);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.95 + rng() * 0.55;
    if (
      placePlant(
        coastalNearData,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.04,
        "tree",
        2.6,
        true,
        {
          minAbove: 2.4,
          maxAbove: 16,
          maxSlope: 1.2,
          padMargin: 1.0,
          pierMargin: 2.8,
        },
      )
    )
      coastalNearPlaced += 1;
  }
  const coastalFarTarget = software ? 12 : 32;
  let coastalFarPlaced = 0;
  for (let attempt = 0; attempt < 1500 && coastalFarPlaced < coastalFarTarget; attempt += 1) {
    const sample = sampleInland(122, -72, -20, 3.2, 30);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 1.05 + rng() * 0.75;
    if (
      placePlant(
        coastalFarData,
        farFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.05,
        "tree",
        2.8,
        false,
        {
          minAbove: 3.2,
          maxAbove: 30,
          maxSlope: 1.3,
          padMargin: 1.0,
          pierMargin: 3.0,
        },
      )
    )
      coastalFarPlaced += 1;
  }

  // 8) Cloud-forest canopy: hero crowns on the high flanks, then altitude-weighted fill.
  if (cloud2Data) {
    const heroCloud: Array<[number, number, number]> = [
      [-24, -18, 0.86],
      [25, -19, 0.9],
      [-33, -26, 0.82],
    ];
    for (const [x, z, scale] of heroCloud) {
      placePlant(cloud2Data, nearFloraParts, x, z, scale, 0.4 + rng(), 0.06, "tree", 2.7, true, {
        minAbove: 2.8,
        maxAbove: 24,
        maxSlope: 1.2,
        padMargin: 1.2,
        pierMargin: 3.2,
      });
    }
  }
  const cloud1Target = software ? 8 : 22;
  let cloud1Placed = 0;
  for (let attempt = 0; attempt < 1500 && cloud1Placed < cloud1Target; attempt += 1) {
    const sample = sampleInland(108, -80, -24, 4, 34);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 0.9 + rng() * 0.7;
    if (
      placePlant(
        cloud1Data,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.07,
        "tree",
        3.0,
        true,
        {
          minAbove: 4,
          maxAbove: 34,
          maxSlope: 1.25,
          padMargin: 1.2,
          pierMargin: 3.1,
        },
      )
    )
      cloud1Placed += 1;
  }
  const cloud0Target = software ? 28 : 78;
  let cloud0Placed = 0;
  for (let attempt = 0; attempt < 1900 && cloud0Placed < cloud0Target; attempt += 1) {
    const sample = sampleInland(170, -108, -34, 5, 52);
    if (!sample) continue;
    const [x, z] = sample;
    const scale = 1.0 + rng() * 0.95;
    if (
      placePlant(
        cloud0Data,
        farFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.08,
        "tree",
        3.4,
        false,
        {
          minAbove: 5,
          maxAbove: 52,
          maxSlope: 1.35,
          padMargin: 1.4,
          pierMargin: 3.2,
        },
      )
    )
      cloud0Placed += 1;
  }

  const floraMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-flora",
      roughness: 0.85,
      doubleSided: true,
      wind: 0.34,
      windFreq: 1.35,
    }),
  );
  for (const bucket of groupPartsByTile(nearFloraParts, 24)) {
    const geometry = trackGeometry(mergeParts(bucket));
    addChunkMesh("ultra-water-flora-near", geometry, floraMaterial, true, true);
  }
  for (const bucket of groupPartsByTile(farFloraParts, 32)) {
    const geometry = trackGeometry(mergeParts(bucket));
    addChunkMesh("ultra-water-flora-far", geometry, floraMaterial, false, true);
  }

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

  return { root, water, update, updateCull, dispose, stats, cull };
}
