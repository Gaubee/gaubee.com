/**
 * 融合海岸地形：使用 Ultra Water（MIT，IanCadle/gelatin-ultra-water-native）的
 * 真实岛屿高度函数与沙滩细节，把书房露台直接建在夏威夷海滩上。
 *
 * 移植/改编自上游 commit bd84ec7 的 src/scene/{noise,islandHeight}.js 与
 * src/scene/terrainGeometry.js 的 beachRelief。坐标映射：
 *   rawX = SITE_X + localX, rawZ = SITE_Z + localZ
 *   localY = islandHeight(rawX, rawZ) + SEA_LEVEL（上游海平面 0 对应本场景 -0.62）
 */
import { BufferGeometry, Float32BufferAttribute } from "./gelatin-geometry";
import { Color } from "./gelatin-math";
import { BEACH_SAND_Y, VILLA_FOOTPRINT } from "./room-layout";

export const SEA_LEVEL = -0.62;
export const COAST_SITE = { x: -16, z: 128 } as const;
/** 别墅周边沙盘：覆盖别墅足迹并向两侧与前方留出干沙滩缓冲。 */
const SAND_PAD = {
  minX: VILLA_FOOTPRINT.minX - 3.1,
  maxX: VILLA_FOOTPRINT.maxX + 3.1,
  minZ: VILLA_FOOTPRINT.minZ - 0.8,
  /** 平盘延伸至 z=21，再向海面以 0.11 m/m 坡度下降。 */
  maxZ: 21,
  slopeEnd: 27,
  slope: 0.11,
} as const;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ---- Ultra Water noise (MIT) ------------------------------------------------
function hash2(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function valueNoise(x: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

export function fbm(x: number, z: number, octaves = 5, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise(x, z, seed + i * 17);
    norm += amp;
    const nx = 1.6 * x - 1.2 * z;
    const nz = 1.2 * x + 1.6 * z;
    x = nx;
    z = nz;
    amp *= 0.5;
  }
  return sum / norm;
}

export function ridged(x: number, z: number, octaves = 5, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(valueNoise(x, z, seed + i * 31));
    sum += amp * n * n;
    norm += amp;
    const nx = 1.6 * x - 1.2 * z;
    const nz = 1.2 * x + 1.6 * z;
    x = nx;
    z = nz;
    amp *= 0.5;
  }
  return sum / norm;
}

// ---- Ultra Water island height field (MIT) ---------------------------------
function ridge(a: number, b: number, width: number): number {
  const overlap = Math.max(width - Math.abs(a - b), 0);
  return Math.max(a, b) + (overlap * overlap) / (4 * width);
}

function oval(x: number, z: number, rx: number, rz: number): number {
  const u = x / rx;
  const v = z / rz;
  return (1 - Math.sqrt(u * u + v * v)) * Math.min(rx, rz);
}

function weatherBluff(
  x: number,
  z: number,
  span: number,
  h: number,
  relief: number,
  crags: number,
): number {
  const exposed =
    smooth(11, 31, h) * smooth(151, 172, span) * smooth(246, 216, span) * smooth(0, 77, z);
  if (!exposed) return h;
  const r = span - 185;
  const joint = valueNoise(x * 0.045, z * 0.039, 701);
  const seam = z + r * 0.23 + 5 * joint;
  const cleft = valueNoise(seam * 0.079, x * 0.018 + z * 0.013, 311);
  const pillar = valueNoise(seam * 0.043, x * 0.027, 177);
  const channel = 1 - smooth(0.02, 0.47, Math.abs(cleft));
  const fault = valueNoise(seam * 0.118 - r * 0.073, x * 0.071, 827);
  const crest = smooth(27, 61, h);
  const fluting = 2 * cleft - (channel - 0.28) * 10 + fault * 4.3;
  const wall =
    h + 4 * pillar + fluting * (1 - crest * 0.46) - crest * (0.71 * relief + 13 * (crags - 0.48));
  const layer = (wall + 4 * joint - 5 * pillar + 4 * fault) * 0.1;
  const lip = layer - Math.floor(layer);
  const chips = valueNoise(r * 0.174 - z * 0.081, seam * 0.158 + r * 0.027, 941);
  const weathered = wall + 6 * (smooth(0.3, 0.62, lip) - lip) + 2.1 * chips;
  let y = Math.max(11, h + exposed * (weathered - h));
  const flank =
    smooth(19, 31, y) *
    smooth(68, 47, y) *
    smooth(162, 175, -x) *
    smooth(225, 199, -x) *
    smooth(48, 76, z) *
    smooth(209, 179, z);
  if (flank) {
    const dip = z + 0.16 * x + 2.8 * joint + 1.8 * fault;
    const ribs = valueNoise(0.117 * dip, 0.019 * x, 831);
    const chutes = valueNoise(0.052 * dip, 0.035 * x, 658);
    const split = 1 - smooth(0.06, 0.46, Math.abs(ribs));
    const fracture = valueNoise(0.21 * x + 0.11 * z, 0.24 * dip, 117);
    const stones = valueNoise(dip * 0.24 + 0.14 * x, x * 0.26, 231);
    const cut = 3 * chutes + 2 * ribs - 6 * split + 3 * fracture + 2.1 * stones;
    const layers = (y + cut * 0.48 + 0.12 * z + 4.5 * chutes + 1.2 * fracture) / 11;
    const slab = layers - Math.floor(layers);
    y += Math.max(0.85 * (19 - y), flank * (cut + 7 * (smooth(0.28, 0.58, slab) - slab)));
  }
  const lipZone = smooth(29, 52, y) * exposed * smooth(35, 100, z);
  const profile =
    (x < 0 ? 59 - 25 * smooth(155, 236, z) : 57 - 24 * smooth(130, 282, z)) +
    8 * valueNoise(z * 0.032, r * 0.026, 516);
  y += 0.65 * lipZone * (-ridge(-y, -profile, 10) - y);
  return y;
}

function coastline(x: number, z: number): number {
  const u = x + 32 * fbm(x * 0.009, z * 0.009, 3, 8);
  const v = z + 26 * fbm(x * 0.011, z * 0.011, 3, 43);
  let d = oval(u + 20, v + 68, 338, 210);
  d = ridge(d, oval(u - 211, v - 82, 110, 241), 60);
  d = ridge(d, oval(u + 219, v - 96, 116, 193), 50);
  d = ridge(d, oval(u - 142, v + 161, 110, 188), 32);
  d = ridge(d, oval(u + 178, v + 154, 145, 170), 45);
  d = ridge(d, oval(u - 354, v - 186, 32, 57), 14);
  d = ridge(d, oval(u + 140, v - 324, 37, 26), 18);
  return d;
}

export function islandHeight(x: number, z: number): number {
  const d = coastline(x, z);
  const detail = valueNoise(x * 0.071, z * 0.071, 9);
  if (d < 0) {
    const shelf = Math.min(42, -d * 0.067 + 15 * smooth(135, 360, -d));
    const banks = valueNoise(x * 0.027, z * 0.027, 42);
    return -shelf + (0.33 * detail + 1.3 * banks * smooth(15, 120, -d)) * smooth(42, 18, shelf);
  }
  const mountain = smooth(28, 142, d);
  let h = d * 0.096 + 0.33 * detail;
  if (d > 3) {
    const crags = ridged(x * 0.013, z * 0.013, 4, 1);
    const west = Math.exp(-(((x + 103) / 110) ** 2 + ((z + 64) / 155) ** 2));
    const east = Math.exp(-(((x - 130) / 81) ** 2 + ((z + 101) / 143) ** 2));
    h += mountain * (9 + 74 * west + 51 * east + 54 * crags);
    const bluff = smooth(130, 194, Math.abs(x)) * smooth(-20, 212, z);
    h += smooth(3, 34, d) * (bluff * (11 + 26 * crags) + 6 * crags);
    if (h > 3) {
      const span = Math.abs(x);
      const shoulder = smooth(55, 160, z);
      const across = z + shoulder * (span - 185) * 0.36 + fbm(x * 0.018, z * 0.021, 2, 911) * 11;
      const face = valueNoise(across * 0.048, x * 0.015, 983);
      const ribs = ridged(across * 0.044, x * 0.013, 2, 614);
      const gully = 1 - smooth(0.02, 0.43, Math.abs(face));
      const strata = h + 3.2 * valueNoise(x * 0.025, z * 0.026, 517);
      const step = strata * 0.115 - Math.floor(strata * 0.115);
      const bench = (smooth(0.24, 0.69, step) - step) * 5.8;
      const relief = (ribs - 0.47) * 11.2 - gully * 4.8 + bench;
      h += Math.max(3 - h, smooth(3, 22, h) * relief);
      if (h > 11) h = weatherBluff(x, z, span, h, relief, crags);
    }
  }
  return h;
}

// ---- Ultra Water fine beach relief (MIT) -----------------------------------
function beachRelief(x: number, z: number, h: number): number {
  const weight = Math.min(
    1,
    (h - 0.09) * 4,
    (1.75 - h) * 2,
    (x + 43) * 0.4,
    (8 - x) * 0.4,
    (z - 124) * 0.5,
    (139 - z) * 0.5,
  );
  if (weight <= 0) return 0;
  const bar = valueNoise(0.36 * x, 0.58 * z, 821);
  const wash = z + 0.74 * valueNoise(0.21 * x, 0.15 * z, 822) + 0.21 * bar;
  const ridge = valueNoise(0.4 * x, 1.7 * wash, 823);
  const cut = valueNoise(1.21 * x + 0.38 * bar, 0.21 * z, 824);
  const notch = Math.max(0, 1 - 3.1 * Math.abs(cut + 0.11 * ridge));
  const fan = Math.max(0, 0.8 - 0.72 * bar);
  const dry = valueNoise(2.3 * x - 0.49 * z, 0.73 * x + 1.9 * z, 825);
  return (
    weight *
    weight *
    (3 - 2 * weight) *
    (0.031 * bar + 0.023 * ridge - 0.034 * notch * fan + 0.011 * dry)
  );
}

/** 场景本地坐标 -> 融合海岸实际高度（米，海平面 = SEA_LEVEL）。 */
export function coastHeightAt(x: number, z: number): number {
  const rawX = COAST_SITE.x + x;
  const rawZ = COAST_SITE.z + z;
  const raw = islandHeight(rawX, rawZ);
  let y = raw + SEA_LEVEL + beachRelief(rawX, rawZ, raw);
  // 别墅沙盘：足迹及其周边抬/削为平盘 BEACH_SAND_Y；前方的坡面过渡到浅海。
  const ex = Math.max(SAND_PAD.minX - x, x - SAND_PAD.maxX, 0);
  const ez = Math.max(SAND_PAD.minZ - z, z - SAND_PAD.slopeEnd, 0);
  const distance = Math.hypot(ex, ez);
  const weight = 1 - smooth(0, 10, distance);
  const target =
    z <= SAND_PAD.maxZ
      ? BEACH_SAND_Y
      : Math.max(SEA_LEVEL - 3.2, BEACH_SAND_Y - SAND_PAD.slope * (z - SAND_PAD.maxZ));
  y += (target - y) * weight;
  // 网格边界沉入海面以下，避免看到地形裁切边。
  const edge = Math.max(smooth(380, 430, Math.abs(x)), smooth(300, 380, z), smooth(-70, -150, z));
  if (edge > 0) y += (-8 - y) * edge;
  return y;
}

export interface CoastTerrainResult {
  geometry: BufferGeometry;
  vertexCount: number;
  triangleCount: number;
}

function axisCoordinate(
  index: number,
  segments: number,
  focus: number,
  min: number,
  max: number,
): number {
  const t = (index / segments) * 2 - 1;
  const u = Math.abs(t);
  const shape = 0.05 * u + 0.95 * Math.pow(u, 2.15);
  const extent = t < 0 ? focus - min : max - focus;
  return focus + Math.sign(t) * extent * shape;
}

export function buildCoastTerrain(software: boolean): CoastTerrainResult {
  // 上游默认 buildTerrain(segments=320)；这里取 256 平衡远景山脊平滑度与首屏生成耗时
  // （176 段时近景山坡轮廓可辨折线；256 段约 13 万三角形、生成 ~45ms）。
  const segments = software ? 112 : 256;
  const cols = segments + 1;
  const vertexCount = cols * cols;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const xs = new Float32Array(cols);
  const zs = new Float32Array(cols);
  for (let i = 0; i < cols; i += 1) {
    xs[i] = axisCoordinate(i, segments, 0, -430, 430);
    zs[i] = axisCoordinate(i, segments, 4, -150, 380);
  }
  const sandDry = new Color(0xdcc391);
  const sandLight = new Color(0xefd9ac);
  const sandWet = new Color(0x9c8763);
  const seaBed = new Color(0x516a5e);
  const rockDark = new Color(0x3e372f);
  const rockMid = new Color(0x6b5d4e);
  const grassDark = new Color(0x3b5a2f);
  const grassLight = new Color(0x63843c);
  const work = new Color();
  const work2 = new Color();

  for (let j = 0; j < cols; j += 1) {
    const z = zs[j]!;
    for (let i = 0; i < cols; i += 1) {
      const x = xs[i]!;
      const y = coastHeightAt(x, z);
      const index = j * cols + i;
      positions[index * 3] = x;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = z;
      uvs[index * 2] = x / 14;
      uvs[index * 2 + 1] = z / 14;

      const rawHeight = y - SEA_LEVEL;
      const jitter = valueNoise(x * 0.11, z * 0.11, 33) * 0.5 + 0.5;
      const slopeSample =
        Math.abs(coastHeightAt(x + 1.4, z) - y) + Math.abs(coastHeightAt(x, z + 1.4) - y);
      const slope = Math.min(1, slopeSample / 3.6);
      if (y < SEA_LEVEL + 0.02) {
        const depthT = Math.min(1, (SEA_LEVEL - y) / 7);
        work.copy(sandWet).lerp(seaBed, Math.min(1, depthT * 1.35));
      } else if (rawHeight < 0.9) {
        const wetT = 1 - Math.min(1, (rawHeight - 0.02) / 0.24);
        work.copy(sandDry).lerp(sandLight, jitter * 0.6);
        work.lerp(sandWet, Math.max(0, wetT) * 0.72);
      } else {
        const landT = Math.min(1, (rawHeight - 0.55) / 3.6);
        work.copy(sandDry).lerp(grassDark, Math.min(1, landT * 1.65));
        work.lerp(grassLight, Math.max(0, jitter - 0.22) * landT * 0.95);
        // 山坡整体保留热带绿意，仅在陡壁与高海拔山脊露出火山岩。
        const cliff = Math.min(1, Math.max(0, (slope - 0.62) / 0.34));
        const high = Math.min(1, Math.max(0, (rawHeight - 26) / 38));
        const rockMix = Math.min(1, cliff * (0.55 + 0.4 * jitter) + high * (0.25 + 0.3 * slope));
        work2.copy(rockDark).lerp(rockMid, Math.min(1, 0.2 + jitter * 0.8));
        work.lerp(work2, rockMix);
      }
      colors[index * 3] = work.r;
      colors[index * 3 + 1] = work.g;
      colors[index * 3 + 2] = work.b;
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let cursor = 0;
  for (let j = 0; j < segments; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[cursor++] = a;
      indices[cursor++] = c;
      indices[cursor++] = b;
      indices[cursor++] = b;
      indices[cursor++] = c;
      indices[cursor++] = d;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, vertexCount, triangleCount: segments * segments * 2 };
}
