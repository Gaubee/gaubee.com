import {
  buildCoastBush,
  buildCoastCanopyTree,
  buildCoastPalm,
  type CoastPlantGeometry,
} from "./coast-flora";
import { buildCoastRock, type CoastRockGeometry } from "./coast-rocks";
import { buildCoastTerrain, coastHeightAt, SEA_LEVEL } from "./coast-terrain";
/**
 * 融合海岸世界（单一场景、单一 WebGPU 画布）：
 * 由 Ultra Water（MIT）真实岛屿地形、玄武岩礁石、棕榈与鱼群组成，
 * 与书房露台处于同一个 @gelatin/engine 场景。海面使用引擎内置三阶 iFFT 海面
 * + 岸线水深烘焙（破浪、浅水色、湿沙、焦散），不再使用 iframe/覆盖层。
 */
import { BufferGeometry, Float32BufferAttribute } from "./gelatin-geometry";
import {
  CanvasTexture,
  DoubleSide,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "./gelatin-materials";
import { Euler, Matrix4, Quaternion, Vector2, Vector3 } from "./gelatin-math";
import { Group, Mesh, type AnyMaterial } from "./gelatin-scene";

interface DisposableSet {
  geometries: BufferGeometry[];
  materials: AnyMaterial[];
  textures: Texture[];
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
  matrix?: Matrix4;
}

function normalMatrixFor(m: Matrix4): Float32Array {
  const e = m.elements;
  // upper-left 3x3 in column-major: columns [e0,e1,e2], [e4,e5,e6], [e8,e9,e10]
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
  // inverse-transpose, row-major storage into 3x3 array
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
  for (const part of parts) {
    vertexCount += part.positions.length / 3;
    indexCount += part.indices.length;
    if (part.colors) hasColors = true;
    if (part.uvs) hasUvs = true;
  }
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = hasColors ? new Float32Array(vertexCount * 3) : null;
  const uvs = hasUvs ? new Float32Array(vertexCount * 2) : null;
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
  // centre vertex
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

function createTerrainDetailTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(size, size);
    let state = 0x9e3779b9;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        const rnd = ((state >>> 0) % 1000) / 1000;
        const grain = 0.86 + rnd * 0.22;
        const o = (y * size + x) * 4;
        const v = Math.round(Math.min(1, grain) * 255);
        image.data[o] = v;
        image.data[o + 1] = Math.round(v * 0.99);
        image.data[o + 2] = Math.round(v * 0.96);
        image.data[o + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

function createTerrainNormalTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new CanvasTexture(canvas);
  const h = (x: number, y: number): number => {
    const px = ((x % size) + size) % size;
    const py = ((y % size) + size) % size;
    const u = (px / size) * 8;
    const v = (py / size) * 8;
    return (
      Math.sin(u * Math.PI * 2) * 0.35 +
      Math.cos(v * Math.PI * 2 + 0.7) * 0.28 +
      Math.sin((u + v) * Math.PI * 2 + 1.4) * 0.18 +
      Math.cos((u * 2 - v * 1.5) * Math.PI * 2) * 0.12
    );
  };
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const nx = -dx * 1.6;
      const ny = -dy * 1.6;
      const len = Math.hypot(nx, ny, 1) || 1;
      const o = (y * size + x) * 4;
      image.data[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      image.data[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      image.data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

// ---- Ultra Water fish geometry (MIT, src/scene/shoal.js) --------------------
function buildCoastFishGeometry(): BufferGeometry {
  type ProfileRow = [number, number, number, number];
  const profile: ProfileRow[] = [
    [0.46, -0.014, 0.014, 0.014],
    [0.417, -0.002, 0.059, 0.04],
    [0.302, 0.006, 0.103, 0.061],
    [0.19, 0.009, 0.128, 0.07],
    [0.05, 0.006, 0.127, 0.065],
    [-0.086, 0.007, 0.103, 0.048],
    [-0.21, 0.003, 0.058, 0.027],
    [-0.312, 0, 0.022, 0.014],
    [-0.36, 0, 0.023, 0.009],
  ];
  const verts: number[] = [];
  const indices: number[] = [];
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    const k = 1 / (Math.hypot(nx, ny, nz) || 1);
    verts.push(x, y, z, nx * k, ny * k, nz * k);
    return verts.length / 6 - 1;
  };
  const n = 12;
  profile.forEach(([x, y, h, w], j) => {
    const a = profile[Math.max(j - 1, 0)]!;
    const b = profile[Math.min(j + 1, profile.length - 1)]!;
    for (let i = 0; i < n; i += 1) {
      const t = (2 * Math.PI * i) / n;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const ny = c / h;
      const nz = s / w;
      const nx = (ny * (b[1] - a[1] + c * (b[2] - a[2])) + nz * s * (b[3] - a[3])) / (a[0] - b[0]);
      const p = vertex(x, y + h * c, w * s, nx, ny, nz);
      if (j) {
        const q = j * n + ((i + 1) % n);
        indices.push(p - n, p, q, p - n, q, q - n);
      }
    }
  });
  const end = (profile.length - 1) * n;
  for (let i = 1; i < n - 1; i += 1) indices.push(0, i, i + 1, end, end + i + 1, end + i);
  const fan = (points: Array<[number, number, number?]>, side = 1): void => {
    const start = verts.length / 6;
    for (const [x, y, z = 0] of points) {
      vertex(x, y, z * side, 0, 0, side);
    }
    for (let i = 2; i < points.length; i += 1) indices.push(start, start + i - 1, start + i);
  };
  for (const s of [1, -1]) {
    fan(
      [
        [-0.339, 0],
        [-0.362, s * 0.028],
        [-0.403, s * 0.071],
        [-0.459, s * 0.119],
        [-0.54, s * 0.158],
        [-0.476, s * 0.063],
        [-0.436, s * 0.016],
        [-0.428, 0],
      ],
      s,
    );
    fan(
      [
        [0.222, 0.002, 0.058],
        [0.187, -0.026, 0.076],
        [0.133, -0.044, 0.108],
        [0.035, -0.039, 0.139],
        [0.085, -0.018, 0.119],
        [0.17, 0.016, 0.065],
      ],
      s,
    );
    fan(
      [
        [0.13, -0.09, 0.027],
        [0.081, -0.116, 0.047],
        [0.018, -0.131, 0.057],
        [0.046, -0.096, 0.036],
      ],
      s,
    );
  }
  fan([
    [0.119, 0.105],
    [0.066, 0.195],
    [0.019, 0.168],
    [-0.023, 0.133],
    [-0.032, 0.103],
  ]);
  fan([
    [-0.015, 0.102],
    [-0.064, 0.158],
    [-0.128, 0.128],
    [-0.21, 0.078],
    [-0.247, 0.043],
    [-0.192, 0.022],
  ]);
  fan([
    [-0.072, -0.067],
    [-0.138, -0.121],
    [-0.21, -0.089],
    [-0.283, -0.049],
    [-0.211, -0.025],
  ]);
  const positions = new Float32Array((verts.length / 6) * 3);
  const normals = new Float32Array((verts.length / 6) * 3);
  for (let i = 0; i < verts.length / 6; i += 1) {
    positions[i * 3] = verts[i * 6]!;
    positions[i * 3 + 1] = verts[i * 6 + 1]!;
    positions[i * 3 + 2] = verts[i * 6 + 2]!;
    normals[i * 3] = verts[i * 6 + 3]!;
    normals[i * 3 + 1] = verts[i * 6 + 4]!;
    normals[i * 3 + 2] = verts[i * 6 + 5]!;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setIndex(new Uint32Array(indices));
  return geometry;
}

function transformPlant(data: CoastPlantGeometry): GeometryPart {
  return {
    positions: data.positions,
    normals: data.normals,
    colors: data.colors,
    indices: data.indices,
  };
}

function transformRock(data: CoastRockGeometry): GeometryPart {
  return {
    positions: data.positions,
    normals: data.normals,
    colors: data.colors,
    indices: data.indices,
  };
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
  const disposables: DisposableSet = { geometries: [], materials: [], textures: [] };
  const trackGeometry = <T extends BufferGeometry>(g: T): T => {
    disposables.geometries.push(g);
    return g;
  };
  const trackMaterial = <T extends AnyMaterial>(m: T): T => {
    disposables.materials.push(m);
    return m;
  };
  const trackTexture = <T extends Texture>(t: T): T => {
    disposables.textures.push(t);
    return t;
  };

  // ---- terrain + beach + volcanic mountains --------------------------------
  const terrainData = buildCoastTerrain(software);
  const terrainGeometry = trackGeometry(terrainData.geometry);
  const detailTexture = trackTexture(createTerrainDetailTexture());
  const terrainNormal = trackTexture(createTerrainNormalTexture());
  const terrainMaterial = trackMaterial(
    new MeshStandardMaterial({
      map: detailTexture,
      normalMap: terrainNormal,
      normalScale: new Vector2(0.55, 0.55),
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0,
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

  // ---- basalt sea stacks, reefs and shore boulders --------------------------
  const rockParts: GeometryPart[] = [];
  const rockHero = buildCoastRock(software ? 12 : 22, true);
  const rockMid = buildCoastRock(software ? 9 : 15, true);
  const rockSmall = buildCoastRock(software ? 7 : 12, true);
  const rockSpecs: Array<{
    x: number;
    z: number;
    yaw: number;
    sx: number;
    sy: number;
    sz: number;
    kind: "hero" | "mid" | "small";
  }> = [
    // Twin Mokulua-style sea stacks out in the bay (positioned inside the sea view).
    { x: 30, z: 70, yaw: 0.4, sx: 10.5, sy: 12.5, sz: 9.0, kind: "hero" },
    { x: 43, z: 78, yaw: 1.9, sx: 6.8, sy: 8.4, sz: 6.2, kind: "hero" },
    { x: -41, z: 63, yaw: 2.6, sx: 7.6, sy: 9.2, sz: 6.8, kind: "hero" },
    // Nearshore rocks in the surf.
    { x: 17, z: 27, yaw: 0.8, sx: 3.4, sy: 2.0, sz: 2.8, kind: "mid" },
    { x: -15.5, z: 31, yaw: 2.1, sx: 2.7, sy: 1.8, sz: 2.3, kind: "mid" },
    { x: 7.5, z: 17.5, yaw: 0.2, sx: 1.35, sy: 0.9, sz: 1.1, kind: "small" },
    { x: -8.5, z: 21, yaw: 1.1, sx: 1.2, sy: 0.8, sz: 1.0, kind: "small" },
    { x: 23, z: 34, yaw: 0.6, sx: 2.4, sy: 1.4, sz: 2.0, kind: "mid" },
    { x: -25, z: 44, yaw: 2.4, sx: 3.2, sy: 2.0, sz: 2.6, kind: "mid" },
    // Beach-edge boulders framing the pavilion.
    { x: -13.2, z: 4.5, yaw: 0.4, sx: 1.1, sy: 0.75, sz: 0.9, kind: "small" },
    { x: 14.4, z: 6.2, yaw: 1.7, sx: 1.3, sy: 0.85, sz: 1.0, kind: "small" },
  ];
  for (const spec of rockSpecs) {
    const base = spec.kind === "hero" ? rockHero : spec.kind === "mid" ? rockMid : rockSmall;
    // 让礁石下半部埋在海床/沙地中，上半部破水而出成为醒目的海蚀柱。
    const y = SEA_LEVEL + spec.sy * 0.32;
    const matrix = transformMatrix(spec.x, y, spec.z, spec.yaw, spec.sx, spec.sy, spec.sz);
    rockParts.push({ ...transformRock(base), matrix });
  }
  const rockGeometry = trackGeometry(mergeParts(rockParts));
  const rockMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.93,
      metalness: 0.01,
    }),
  );
  const rocks = new Mesh(rockGeometry, rockMaterial);
  rocks.name = "ultra-water-basalt-rocks";
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.frustumCulled = false;
  root.add(rocks);

  // ---- palms + tropical understory -----------------------------------------
  const palmDetailed = buildCoastPalm(true);
  const palmLow = buildCoastPalm(false);
  const detailedParts: GeometryPart[] = [];
  const lowParts: GeometryPart[] = [];
  const detailedSpots: Array<[number, number, number, number]> = [
    [-12.2, -3.4, 0.56, 0.55],
    [12.4, 0.6, 0.64, 2.35],
    [-14.2, 9.8, 0.5, 4.05],
    [13.4, 12.1, 0.54, 3.3],
    [-20.5, 1.4, 0.68, 1.75],
    [21.0, -4.2, 0.74, 4.7],
    [20.2, 14.2, 0.52, 0.25],
    [-23.0, 15.4, 0.5, 2.85],
    [10.2, -8.8, 0.62, 5.5],
    [-15.8, -9.8, 0.6, 4.4],
    [-8.6, 6.6, 0.5, 1.1],
    [9.0, 7.2, 0.52, 4.3],
  ];
  let palmCount = 0;
  for (const [x, z, scale, yaw] of detailedSpots) {
    const y = heightAt(x, z) - 0.06;
    // 露台占地内不放树；根部允许略嵌入沙面。
    if (x > -7.2 && x < 7.2 && z > -6.2 && z < 7.0) continue;
    detailedParts.push({
      ...transformPlant(palmDetailed),
      matrix: transformMatrix(x, y, z, yaw, scale, scale, scale),
    });
    palmCount += 1;
  }
  // Deterministic background grove on the dunes and lower slopes.
  let seed = 0x51f15e;
  const rand = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };
  const placed: Array<[number, number]> = detailedSpots.map(([x, z]) => [x, z]);
  for (let attempt = 0; attempt < 220 && palmCount < 30; attempt += 1) {
    const angle = rand() * Math.PI * 2;
    const distance = 18 + rand() * 48;
    const x = Math.cos(angle) * distance;
    const z = 2 + Math.sin(angle) * distance * 0.78;
    const ground = heightAt(x, z);
    if (ground < 0.35 || ground > 14) continue;
    if (x > -8 && x < 8 && z > -7 && z < 8) continue;
    if (placed.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < 36)) continue;
    const scale = 0.46 + rand() * 0.44;
    placed.push([x, z]);
    lowParts.push({
      ...transformPlant(palmLow),
      matrix: transformMatrix(x, ground - 0.08, z, rand() * Math.PI * 2, scale, scale, scale),
    });
    palmCount += 1;
  }
  const palmDetailedGeometry = trackGeometry(mergeParts(detailedParts));
  const palmLowGeometry = trackGeometry(mergeParts(lowParts));
  const palmMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0,
      side: DoubleSide,
    }),
  );
  const detailedPalms = new Mesh(palmDetailedGeometry, palmMaterial);
  detailedPalms.name = "ultra-water-palms-near";
  detailedPalms.castShadow = true;
  detailedPalms.receiveShadow = true;
  detailedPalms.frustumCulled = false;
  root.add(detailedPalms);
  const lowPalms = new Mesh(palmLowGeometry, palmMaterial);
  lowPalms.name = "ultra-water-palms-grove";
  lowPalms.castShadow = true;
  lowPalms.frustumCulled = false;
  root.add(lowPalms);

  const bushData = buildCoastBush();
  const bushParts: GeometryPart[] = [];
  let bushCount = 0;
  for (let attempt = 0; attempt < 360 && bushCount < 46; attempt += 1) {
    const angle = rand() * Math.PI * 2;
    const distance = 11 + rand() * 55;
    const x = Math.cos(angle) * distance;
    const z = 1 + Math.sin(angle) * distance * 0.72;
    if (x > -7.4 && x < 7.4 && z > -6.4 && z < 7.2) continue;
    const ground = heightAt(x, z);
    if (ground < 0.05 || ground > 11) continue;
    const scale = 0.55 + rand() * 0.85;
    bushParts.push({
      ...transformPlant(bushData),
      matrix: transformMatrix(
        x,
        ground - 0.02,
        z,
        rand() * Math.PI * 2,
        scale,
        scale * (0.75 + rand() * 0.4),
        scale,
      ),
    });
    bushCount += 1;
  }
  const bushGeometry = trackGeometry(mergeParts(bushParts));
  const bushMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0,
      side: DoubleSide,
    }),
  );
  const bushes = new Mesh(bushGeometry, bushMaterial);
  bushes.name = "ultra-water-understory";
  bushes.castShadow = true;
  bushes.frustumCulled = false;
  root.add(bushes);

  // ---- tropical cloud-forest canopy on the slopes -------------------------
  const nearTreeData = buildCoastCanopyTree(true);
  const farTreeData = buildCoastCanopyTree(false);
  const nearTreeParts: GeometryPart[] = [];
  const farTreeParts: GeometryPart[] = [];
  let treeCount = 0;
  const treeSpots: Array<[number, number]> = [];
  const tryTree = (
    x: number,
    z: number,
    scale: number,
    detailed: boolean,
    minGround = 1.1,
    maxGround = 36,
  ): void => {
    if (x > -9.5 && x < 9.5 && z > -8 && z < 9.5) return;
    if (treeSpots.some(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 < 9)) return;
    const ground = heightAt(x, z);
    if (ground < minGround || ground > maxGround) return;
    treeSpots.push([x, z]);
    const parts = detailed ? nearTreeParts : farTreeParts;
    parts.push({
      ...transformPlant(detailed ? nearTreeData : farTreeData),
      matrix: transformMatrix(x, ground - 0.14, z, rand() * Math.PI * 2, scale, scale, scale),
    });
    treeCount += 1;
  };
  for (const [x, z, sc] of [
    [-22, -13, 1.35],
    [24, -15, 1.45],
    [-12, -22, 1.25],
    [15, -24, 1.5],
    [-32, -26, 1.55],
    [33, -30, 1.6],
    [40, -14, 1.35],
    [-38, -8, 1.3],
  ] as Array<[number, number, number]>) {
    tryTree(x, z, sc, true, 1.0, 44);
  }
  for (let attempt = 0; attempt < 420 && treeCount < 48; attempt += 1) {
    const x = (rand() - 0.5) * 240;
    const z = -8 - rand() * 108;
    const sc = 1.1 + rand() * 1.25;
    const detailed = Math.abs(x) < 42 && z > -46 && treeCount < 40 && nearTreeParts.length < 14;
    tryTree(x, z, sc, detailed, 1.8, 40);
  }
  for (let attempt = 0; attempt < 160 && treeCount < 58; attempt += 1) {
    const side = rand() > 0.5 ? 1 : -1;
    const x = side * (28 + rand() * 95);
    const z = -6 + rand() * 32;
    tryTree(x, z, 1.2 + rand() * 1.1, false, 2.0, 34);
  }
  const nearTreeGeometry = trackGeometry(mergeParts(nearTreeParts));
  const farTreeGeometry = trackGeometry(mergeParts(farTreeParts));
  const treeMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0,
      side: DoubleSide,
    }),
  );
  const nearTrees = new Mesh(nearTreeGeometry, treeMaterial);
  nearTrees.name = "ultra-water-cloud-forest-near";
  nearTrees.castShadow = true;
  nearTrees.receiveShadow = false;
  nearTrees.frustumCulled = false;
  root.add(nearTrees);
  const farTrees = new Mesh(farTreeGeometry, treeMaterial);
  farTrees.name = "ultra-water-cloud-forest";
  farTrees.castShadow = true;
  farTrees.frustumCulled = false;
  root.add(farTrees);

  // ---- reef fish schools in the shallows -----------------------------------
  const fishGeometry = trackGeometry(buildCoastFishGeometry());
  const fishMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0x8fb7c0,
      roughness: 0.32,
      metalness: 0.45,
      side: DoubleSide,
    }),
  );
  const fishGoldMaterial = trackMaterial(
    new MeshStandardMaterial({
      color: 0xe0b75e,
      roughness: 0.38,
      metalness: 0.35,
      side: DoubleSide,
    }),
  );
  interface FishSpec {
    mesh: Mesh;
    centerX: number;
    centerZ: number;
    centerY: number;
    radiusX: number;
    radiusZ: number;
    phase: number;
    speed: number;
    scale: number;
    bob: number;
    leap?: {
      ax: number;
      az: number;
      bx: number;
      bz: number;
      period: number;
      offset: number;
      apex: number;
    };
  }
  const fish: FishSpec[] = [];
  const fishCountTotal = software ? 12 : 26;
  for (let i = 0; i < fishCountTotal; i += 1) {
    const school = i % 3;
    const mesh = new Mesh(fishGeometry, school === 2 ? fishGoldMaterial : fishMaterial);
    mesh.name = `ultra-water-fish-${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    root.add(mesh);
    const baseX = school === 0 ? 9.5 : school === 1 ? -11 : 15;
    const baseZ = school === 0 ? 22 : school === 1 ? 25 : 31;
    fish.push({
      mesh,
      centerX: baseX + Math.sin(i * 2.39996) * 2.4,
      centerZ: baseZ + Math.cos(i * 2.39996) * 1.8,
      centerY: SEA_LEVEL - 0.14 + (i % 4) * 0.035,
      radiusX: 1.5 + (i % 5) * 0.26,
      radiusZ: 1.05 + (i % 4) * 0.22,
      phase: i * 0.82 + school * 2.1,
      speed: 0.42 + (i % 3) * 0.07,
      scale: 0.38 + (i % 5) * 0.04,
      bob: i * 1.9,
    });
  }

  // 近岸跃出水面的鱼群：确保在浅水反光下也能清楚看到鱼的存在。
  const leapingFish: Array<[number, number, number, number, number, number, number, number]> = [
    [3.5, 14.0, 9.5, 17.2, 0.36, 3.6, 0.18, 0.9],
    [-6.2, 15.5, -1.2, 19.4, 0.33, 4.1, 0.62, 1.05],
    [10.5, 20.5, 15.8, 24.0, 0.38, 4.6, 0.15, 0.85],
    [-11.8, 21.0, -6.0, 25.0, 0.34, 4.9, 0.74, 0.95],
  ];
  for (let i = 0; i < leapingFish.length; i += 1) {
    const [ax, az, bx, bz, scale, period, offset, apex] = leapingFish[i]!;
    const mesh = new Mesh(fishGeometry, i % 2 === 0 ? fishMaterial : fishGoldMaterial);
    mesh.name = `ultra-water-leaping-fish-${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
    fish.push({
      mesh,
      centerX: ax,
      centerZ: az,
      centerY: SEA_LEVEL,
      radiusX: 0,
      radiusZ: 0,
      phase: 0,
      speed: 0,
      scale,
      bob: i,
      leap: { ax, az, bx, bz, period, offset, apex },
    });
  }

  const stats: CoastSceneStats = {
    terrainTriangles: terrainData.triangleCount,
    rockCount: rockSpecs.length,
    palmCount,
    bushCount,
    treeCount,
    fishCount: fish.length,
  };

  // Height-aware static transforms are baked above; per-frame only fish swim.
  function update(time: number, _dt: number): void {
    for (const f of fish) {
      if (f.leap) {
        const u = (((time / f.leap.period + f.leap.offset) % 1) + 1) % 1;
        const active = u < 0.22;
        f.mesh.visible = active;
        if (!active) continue;
        const t = u / 0.22;
        const x = f.leap.ax + (f.leap.bx - f.leap.ax) * t;
        const z = f.leap.az + (f.leap.bz - f.leap.az) * t;
        const y = SEA_LEVEL - 0.12 + Math.sin(t * Math.PI) * f.leap.apex;
        const dx = f.leap.bx - f.leap.ax;
        const dz = f.leap.bz - f.leap.az;
        const yaw = Math.atan2(-dz, dx);
        f.mesh.position.set(x, y, z);
        f.mesh.rotation.set(0, yaw, Math.sin(t * Math.PI) * -0.55 + (t - 0.5) * 0.3);
        f.mesh.scale.set(f.scale, f.scale, f.scale);
        continue;
      }
      const angle = f.phase + time * f.speed;
      const x = f.centerX + Math.cos(angle) * f.radiusX;
      const z = f.centerZ + Math.sin(angle) * f.radiusZ;
      const y = f.centerY + Math.sin(time * 1.3 + f.bob) * 0.08;
      const dx = -Math.sin(angle) * f.radiusX;
      const dz = Math.cos(angle) * f.radiusZ;
      const yaw = Math.atan2(-dz, dx);
      f.mesh.position.set(x, y, z);
      f.mesh.rotation.set(
        0,
        yaw + Math.sin(time * 3.2 + f.bob) * 0.14,
        Math.sin(time * 2.1 + f.bob) * 0.08,
      );
      f.mesh.scale.set(f.scale, f.scale, f.scale);
    }
  }

  function dispose(): void {
    root.removeFromParent();
    for (const geometry of disposables.geometries) geometry.dispose();
    for (const material of disposables.materials) material.dispose();
    for (const texture of disposables.textures) texture.dispose();
  }

  return { root, water, update, dispose, stats };
}
