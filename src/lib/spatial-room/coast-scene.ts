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

export interface CoastScene {
  root: Group;
  water: Mesh;
  update(time: number, dt: number): void;
  dispose(): void;
  stats: CoastSceneStats;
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

const PAD = { minX: -5.55, maxX: 5.55, minZ: -4.75, maxZ: 5.35 };
/** 亭体（墙+屋顶）水平投影：树冠与灌木不得穿入，避免枝叶从墙面/屋顶探进室内。 */
const PAVILION_BOX = { minX: -6.0, maxX: 6.0, minZ: -5.2, maxZ: 2.6 };

function pavilionConflict(x: number, z: number, radius: number): boolean {
  const dx = Math.max(0, PAVILION_BOX.minX - x, x - PAVILION_BOX.maxX);
  const dz = Math.max(0, PAVILION_BOX.minZ - z, z - PAVILION_BOX.maxZ);
  return Math.hypot(dx, dz) < radius;
}

function inPadZone(x: number, z: number, margin: number): boolean {
  return (
    x > PAD.minX - margin && x < PAD.maxX + margin && z > PAD.minZ - margin && z < PAD.maxZ + margin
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
  const terrain = new Mesh(terrainGeometry, terrainMaterial);
  terrain.name = "ultra-water-terrain";
  terrain.castShadow = false;
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  root.add(terrain);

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
  const rockGeometry = trackGeometry(mergeParts(rockParts));
  const rockMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-rock",
      roughness: 0.93,
      detail: { scale: 1.35, colorAmount: 0.3, roughness: 0.97, bump: 0.05 },
    }),
  );
  const rocks = new Mesh(rockGeometry, rockMaterial);
  rocks.name = "ultra-water-basalt-rocks";
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.frustumCulled = false;
  root.add(rocks);

  // ---- fishing pier (Ultra Water v2.0.3 pier blueprint, local curve) -------
  const pierData = buildCoastPier(heightAt, software);
  const pierGeometry = trackGeometry(
    mergeParts([
      {
        positions: pierData.positions,
        normals: pierData.normals,
        colors: pierData.colors,
        indices: pierData.indices,
      },
    ]),
  );
  const pierMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-pier",
      roughness: 0.78,
      metallic: 0.02,
      doubleSided: true,
    }),
  );
  const pier = new Mesh(pierGeometry, pierMaterial);
  pier.name = "ultra-water-fishing-pier";
  pier.castShadow = true;
  pier.receiveShadow = true;
  pier.frustumCulled = false;
  root.add(pier);

  // ---- dense tropical flora（ palms + understory + cloud forest ）----------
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
    const minAbove = opts.minAbove ?? 0.3;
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
  const foregroundClusters: Array<[number, number]> = [
    [-7.0, 6.0],
    [-8.2, 5.4],
    [7.1, 5.9],
    [8.0, 5.2],
    [-6.5, 4.4],
    [6.4, 4.4],
  ];
  const foregroundCount = software ? 3 : 5;
  for (const [cx, cz] of foregroundClusters) {
    for (let i = 0; i < foregroundCount; i += 1) {
      const x = cx + (rng() - 0.5) * 1.5;
      const z = cz + (rng() - 0.5) * 1.3;
      const scale = 0.48 + rng() * 0.42;
      const template = rng() < 0.55 ? bushNearData : seaGrapeNearData;
      placePlant(
        template,
        nearFloraParts,
        x,
        z,
        scale,
        rng() * Math.PI * 2,
        0.02,
        "bush",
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
  const uplandTarget = software ? 18 : 64;
  let uplandPlaced = 0;
  for (let attempt = 0; attempt < 1800 && uplandPlaced < uplandTarget; attempt += 1) {
    const x = (rng() - 0.5) * 120;
    const z = -56 + rng() * 48;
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
          minAbove: 1.2,
          maxAbove: 22,
          maxSlope: 1.15,
          padMargin: 0.5,
          pierMargin: 2.5,
          canopy: scale * 2.8,
        },
      )
    )
      uplandPlaced += 1;
  }
  // Dune grass clusters along the dry sand edge, clear of the deck and pier.
  const grassClusters: Array<[number, number]> = [
    [-7.2, 6.2],
    [-8.4, 5.6],
    [-6.6, 5.3],
    [7.2, 5.9],
    [8.1, 5.0],
    [6.6, 5.2],
    [-6.4, 3.0],
    [-6.4, 0.5],
    [-6.6, -2.4],
    [6.4, 2.8],
    [6.5, 0.2],
    [6.6, -2.6],
    [-9.4, 5.2],
    [-6.2, -4.0],
    [6.2, -4.2],
  ];
  const nearGrassClusters = software ? grassClusters.slice(0, 5) : grassClusters;
  const bladesPerCluster = software ? 3 : 6;
  for (const [cx, cz] of nearGrassClusters) {
    for (let i = 0; i < bladesPerCluster; i += 1) {
      const x = cx + (rng() - 0.5) * 1.8;
      const z = cz + (rng() - 0.5) * 1.5;
      const scale = 0.62 + rng() * 0.58;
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
          minAbove: 0.04,
          maxAbove: 1.6,
          maxSlope: 1.0,
          padMargin: 0.15,
          pierMargin: 2.0,
          rockMargin: 0.2,
          canopy: scale * 1.35,
        },
      );
    }
  }
  const farGrassTarget = software ? 45 : 120;
  let farGrassPlaced = 0;
  for (let attempt = 0; attempt < 2800 && farGrassPlaced < farGrassTarget; attempt += 1) {
    const x = (rng() - 0.5) * 120;
    const z = -30 + rng() * 42;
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
          minAbove: 0.06,
          maxAbove: 14,
          maxSlope: 1.1,
          padMargin: 0.2,
          pierMargin: 2.15,
          canopy: scale * 1.7,
        },
      )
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
  if (cloud2Data) {
    // Two hero cloud-forest crowns on the slopes visible either side of the bay.
    const heroCloud: Array<[number, number, number]> = [
      [-19.6, -12.8, 0.82],
      [21.4, -13.6, 0.86],
    ];
    for (const [x, z, scale] of heroCloud) {
      placePlant(cloud2Data, nearFloraParts, x, z, scale, 0.4 + rng(), 0.06, "tree", 2.7, true, {
        minAbove: 2.2,
        maxAbove: 16,
        maxSlope: 1.1,
        padMargin: 1.8,
        pierMargin: 3.2,
      });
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

  const floraMaterial = trackMaterial(
    new FieldMaterial({
      id: "coast-flora",
      roughness: 0.85,
      doubleSided: true,
      wind: 0.34,
      windFreq: 1.35,
    }),
  );
  const nearFloraGeometry = trackGeometry(mergeParts(nearFloraParts));
  const nearFlora = new Mesh(nearFloraGeometry, floraMaterial);
  nearFlora.name = "ultra-water-flora-near";
  nearFlora.castShadow = true;
  nearFlora.receiveShadow = true;
  nearFlora.frustumCulled = false;
  root.add(nearFlora);
  const farFloraGeometry = trackGeometry(mergeParts(farFloraParts));
  const farFlora = new Mesh(farFloraGeometry, floraMaterial);
  farFlora.name = "ultra-water-flora-far";
  farFlora.castShadow = false;
  farFlora.receiveShadow = true;
  farFlora.frustumCulled = false;
  root.add(farFlora);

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

  // 静态几何与海底鱼群变换均已烘焙；动态鱼群在 WebGPU 自定义 pass 中按引擎时钟推进。
  function update(_time: number, _dt: number): void {}

  function dispose(): void {
    root.removeFromParent();
    for (const geometry of disposables.geometries) geometry.dispose();
    for (const material of disposables.materials) material.dispose();
  }

  return { root, water, update, dispose, stats };
}
